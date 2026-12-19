package server

import (
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

// OIDC single sign-on for self-hosted servers.
//
// Configuration is read from the environment:
//
//	KANDO_OIDC_ISSUER          issuer URL, discovery is read from
//	                           {issuer}/.well-known/openid-configuration
//	KANDO_OIDC_CLIENT_ID       client id registered with the provider
//	KANDO_OIDC_CLIENT_SECRET   client secret (optional for public clients)
//	KANDO_OIDC_ALLOWED_DOMAIN  optional email domain; new accounts are created
//	                           as Members when their email matches it
//	KANDO_OIDC_SCOPES          optional override (default "openid email profile")
//	KANDO_OIDC_NAME            optional label shown on the login button
//
// Hosted mode ignores all of this: the routes report disabled and the login
// button is hidden. No identity provider code lives in this repo; the server
// is a standard authorization-code + PKCE client and verifies the ID token
// against the provider's JWKS.

const (
	oidcStateCookie = "kando_oidc_state"
	oidcStateTTL    = 10 * time.Minute
	oidcCacheTTL    = 10 * time.Minute
)

type oidcEnv struct {
	Issuer        string
	ClientID      string
	ClientSecret  string
	AllowedDomain string
	Scopes        string
	DisplayName   string
}

func oidcFromEnv() oidcEnv {
	env := oidcEnv{
		Issuer:        strings.TrimRight(strings.TrimSpace(os.Getenv("KANDO_OIDC_ISSUER")), "/"),
		ClientID:      strings.TrimSpace(os.Getenv("KANDO_OIDC_CLIENT_ID")),
		ClientSecret:  strings.TrimSpace(os.Getenv("KANDO_OIDC_CLIENT_SECRET")),
		AllowedDomain: strings.ToLower(strings.TrimPrefix(strings.TrimSpace(os.Getenv("KANDO_OIDC_ALLOWED_DOMAIN")), "@")),
		Scopes:        strings.TrimSpace(os.Getenv("KANDO_OIDC_SCOPES")),
		DisplayName:   strings.TrimSpace(os.Getenv("KANDO_OIDC_NAME")),
	}
	if env.Scopes == "" {
		env.Scopes = "openid email profile"
	}
	if env.DisplayName == "" {
		env.DisplayName = "Single sign-on"
	}
	return env
}

// oidcEnabled reports whether OIDC login is configured for this server. It is
// always off in hosted mode and needs an issuer and a client id.
func (s *Server) oidcEnabled() (oidcEnv, bool) {
	if s.IsHosted() {
		return oidcEnv{}, false
	}
	env := oidcFromEnv()
	if env.Issuer == "" || env.ClientID == "" {
		return oidcEnv{}, false
	}
	return env, true
}

type oidcDiscovery struct {
	Issuer                string `json:"issuer"`
	AuthorizationEndpoint string `json:"authorization_endpoint"`
	TokenEndpoint         string `json:"token_endpoint"`
	JWKSURI               string `json:"jwks_uri"`
}

type oidcJWK struct {
	Kty string `json:"kty"`
	Kid string `json:"kid"`
	Use string `json:"use"`
	Alg string `json:"alg"`
	N   string `json:"n"`
	E   string `json:"e"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
}

type oidcJWKS struct {
	Keys []oidcJWK `json:"keys"`
}

type oidcCacheEntry struct {
	doc       oidcDiscovery
	jwks      oidcJWKS
	fetchedAt time.Time
}

var (
	oidcCacheMu sync.Mutex
	oidcCache   = map[string]*oidcCacheEntry{}
)

func resetOIDCCache() {
	oidcCacheMu.Lock()
	oidcCache = map[string]*oidcCacheEntry{}
	oidcCacheMu.Unlock()
}

type oidcPending struct {
	Nonce       string
	Verifier    string
	RedirectURI string
	Expires     time.Time
}

var (
	oidcPendingMu     sync.Mutex
	oidcPendingStates = map[string]oidcPending{}
)

func putOIDCPending(state string, p oidcPending) {
	oidcPendingMu.Lock()
	defer oidcPendingMu.Unlock()
	now := time.Now()
	for key, item := range oidcPendingStates {
		if item.Expires.Before(now) {
			delete(oidcPendingStates, key)
		}
	}
	oidcPendingStates[state] = p
}

func takeOIDCPending(state string) (oidcPending, bool) {
	oidcPendingMu.Lock()
	defer oidcPendingMu.Unlock()
	p, ok := oidcPendingStates[state]
	if !ok {
		return oidcPending{}, false
	}
	delete(oidcPendingStates, state)
	if p.Expires.Before(time.Now()) {
		return oidcPending{}, false
	}
	return p, true
}

func (s *Server) oidcFetchJSON(ctx context.Context, method, rawURL string, body []byte, contentType string, out any) error {
	clean, err := validateOutboundURL(rawURL, s.webhookAllowPrivate || s.webhookHTTP != nil)
	if err != nil {
		return fmt.Errorf("OIDC endpoint URL is not valid: %w", err)
	}
	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	var reader io.Reader
	if body != nil {
		reader = strings.NewReader(string(body))
	}
	req, err := http.NewRequestWithContext(reqCtx, method, clean, reader)
	if err != nil {
		return err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	req.Header.Set("Accept", "application/json")
	resp, err := s.webhookClient().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("OIDC endpoint answered HTTP %d", resp.StatusCode)
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("OIDC endpoint returned invalid JSON")
	}
	return nil
}

// oidcProvider loads (and caches) discovery and JWKS for an issuer.
func (s *Server) oidcProvider(ctx context.Context, issuer string) (*oidcDiscovery, *oidcJWKS, error) {
	oidcCacheMu.Lock()
	if entry, ok := oidcCache[issuer]; ok && time.Since(entry.fetchedAt) < oidcCacheTTL {
		doc, jwks := entry.doc, entry.jwks
		oidcCacheMu.Unlock()
		return &doc, &jwks, nil
	}
	oidcCacheMu.Unlock()

	var doc oidcDiscovery
	if err := s.oidcFetchJSON(ctx, http.MethodGet, issuer+"/.well-known/openid-configuration", nil, "", &doc); err != nil {
		return nil, nil, err
	}
	if doc.AuthorizationEndpoint == "" || doc.TokenEndpoint == "" || doc.JWKSURI == "" {
		return nil, nil, errors.New("OIDC discovery document is incomplete")
	}
	if doc.Issuer == "" {
		doc.Issuer = issuer
	}
	var jwks oidcJWKS
	if err := s.oidcFetchJSON(ctx, http.MethodGet, doc.JWKSURI, nil, "", &jwks); err != nil {
		return nil, nil, err
	}
	if len(jwks.Keys) == 0 {
		return nil, nil, errors.New("OIDC provider returned no signing keys")
	}

	entry := &oidcCacheEntry{doc: doc, jwks: jwks, fetchedAt: time.Now()}
	oidcCacheMu.Lock()
	oidcCache[issuer] = entry
	oidcCacheMu.Unlock()
	return &entry.doc, &entry.jwks, nil
}

func init() {
	registerIntegrationRoutes(func(s *Server, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/auth/oidc/config", s.handleOIDCConfig)
		mux.HandleFunc("GET /api/auth/oidc/start", s.handleOIDCStart)
		mux.HandleFunc("GET /api/auth/oidc/callback", s.handleOIDCCallback)
	})
}

func (s *Server) handleOIDCConfig(w http.ResponseWriter, r *http.Request) {
	env, ok := s.oidcEnabled()
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "displayName": "", "loginUrl": ""})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":     true,
		"displayName": env.DisplayName,
		"loginUrl":    "/api/auth/oidc/start",
	})
}

func (s *Server) oidcFail(w http.ResponseWriter, r *http.Request, message string) {
	http.Redirect(w, r, "/?oidc_error="+url.QueryEscape(message), http.StatusFound)
}

func (s *Server) handleOIDCStart(w http.ResponseWriter, r *http.Request) {
	env, ok := s.oidcEnabled()
	if !ok {
		writeErr(w, http.StatusNotFound, "Single sign-on is not configured on this server.")
		return
	}
	ctx := r.Context()
	doc, _, err := s.oidcProvider(ctx, env.Issuer)
	if err != nil {
		writeErr(w, http.StatusBadGateway, "Could not reach the single sign-on provider.")
		return
	}
	state, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start single sign-on.")
		return
	}
	nonce, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start single sign-on.")
		return
	}
	verifier, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start single sign-on.")
		return
	}
	redirectURI := s.publicURL(r) + "/api/auth/oidc/callback"
	putOIDCPending(state, oidcPending{
		Nonce:       nonce,
		Verifier:    verifier,
		RedirectURI: redirectURI,
		Expires:     time.Now().Add(oidcStateTTL),
	})
	http.SetCookie(w, &http.Cookie{
		Name:     oidcStateCookie,
		Value:    state,
		Path:     "/api/auth/oidc/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookies(r),
		MaxAge:   int(oidcStateTTL.Seconds()),
	})

	challengeRaw := sha256.Sum256([]byte(verifier))
	q := url.Values{}
	q.Set("response_type", "code")
	q.Set("client_id", env.ClientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("scope", env.Scopes)
	q.Set("state", state)
	q.Set("nonce", nonce)
	q.Set("code_challenge", base64.RawURLEncoding.EncodeToString(challengeRaw[:]))
	q.Set("code_challenge_method", "S256")
	sep := "?"
	if strings.Contains(doc.AuthorizationEndpoint, "?") {
		sep = "&"
	}
	http.Redirect(w, r, doc.AuthorizationEndpoint+sep+q.Encode(), http.StatusFound)
}

func (s *Server) handleOIDCCallback(w http.ResponseWriter, r *http.Request) {
	env, ok := s.oidcEnabled()
	if !ok {
		writeErr(w, http.StatusNotFound, "Single sign-on is not configured on this server.")
		return
	}
	q := r.URL.Query()
	if providerErr := strings.TrimSpace(q.Get("error")); providerErr != "" {
		s.oidcFail(w, r, "The identity provider did not sign you in: "+providerErr)
		return
	}
	state := strings.TrimSpace(q.Get("state"))
	code := strings.TrimSpace(q.Get("code"))
	if state == "" || code == "" {
		s.oidcFail(w, r, "The single sign-on response is incomplete. Try signing in again.")
		return
	}
	cookie, err := r.Cookie(oidcStateCookie)
	if err != nil || cookie.Value == "" || cookie.Value != state {
		s.oidcFail(w, r, "The single sign-on session expired or did not match. Try signing in again.")
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: oidcStateCookie, Value: "", Path: "/api/auth/oidc/", HttpOnly: true,
		SameSite: http.SameSiteLaxMode, Secure: s.secureCookies(r), MaxAge: -1,
	})
	pending, ok := takeOIDCPending(state)
	if !ok {
		s.oidcFail(w, r, "The single sign-on session expired. Try signing in again.")
		return
	}
	ctx := r.Context()
	doc, jwks, err := s.oidcProvider(ctx, env.Issuer)
	if err != nil {
		s.oidcFail(w, r, "Could not reach the single sign-on provider.")
		return
	}

	form := url.Values{}
	form.Set("grant_type", "authorization_code")
	form.Set("code", code)
	form.Set("redirect_uri", pending.RedirectURI)
	form.Set("client_id", env.ClientID)
	form.Set("code_verifier", pending.Verifier)
	if env.ClientSecret != "" {
		form.Set("client_secret", env.ClientSecret)
	}
	var tokenResp struct {
		IDToken string `json:"id_token"`
	}
	if err := s.oidcFetchJSON(ctx, http.MethodPost, doc.TokenEndpoint, []byte(form.Encode()), "application/x-www-form-urlencoded", &tokenResp); err != nil {
		s.oidcFail(w, r, "The identity provider did not accept the sign-in. Try again.")
		return
	}
	if tokenResp.IDToken == "" {
		s.oidcFail(w, r, "The identity provider did not return an identity token.")
		return
	}
	claims, err := verifyOIDCIDToken(tokenResp.IDToken, jwks, doc.Issuer, env.ClientID, pending.Nonce, s.now())
	if err != nil {
		s.oidcFail(w, r, "The identity token could not be verified: "+err.Error())
		return
	}
	user, message := s.resolveOIDCUser(ctx, env, claims)
	if user == nil {
		s.oidcFail(w, r, message)
		return
	}
	if _, err := s.setSessionCookie(w, r, user.ID); err != nil {
		s.oidcFail(w, r, "Could not start a session.")
		return
	}
	http.Redirect(w, r, "/", http.StatusFound)
}

func oidcClaimString(claims map[string]any, key string) string {
	if v, ok := claims[key].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func emailDomain(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 0 || at == len(email)-1 {
		return ""
	}
	return strings.ToLower(email[at+1:])
}

// resolveOIDCUser maps verified claims to a workspace account: an existing
// account with that email, a pending invite for that email, or (when the
// allowed domain matches) a new Member account.
func (s *Server) resolveOIDCUser(ctx context.Context, env oidcEnv, claims map[string]any) (*store.User, string) {
	email := auth.NormalizeEmail(oidcClaimString(claims, "email"))
	if email == "" {
		email = auth.NormalizeEmail(oidcClaimString(claims, "preferred_username"))
	}
	if !auth.ValidEmail(email) {
		return nil, "The identity provider did not send a usable email address."
	}
	domain := emailDomain(email)
	domainAllowed := env.AllowedDomain == "" || domain == env.AllowedDomain
	now := s.now()
	ts := store.FormatTime(now)

	if existing, err := s.store.GetUserByEmail(ctx, email); err == nil && existing != nil {
		if !domainAllowed {
			return nil, "This server only allows single sign-on for " + env.AllowedDomain + " email addresses."
		}
		if existing.Disabled {
			return nil, "This account is deactivated. Ask an Admin to turn it back on."
		}
		m, err := s.membershipFor(ctx, existing)
		if err != nil {
			return nil, "Your account is not part of a workspace on this server."
		}
		if ok, msg := s.canUserBecomeActive(ctx, m.WorkspaceID, existing, m.Role); !ok {
			return nil, msg
		}
		if err := s.store.TouchLogin(ctx, existing.ID, ts); err != nil {
			return nil, "Could not sign in."
		}
		return existing, ""
	}

	// New account: first look for a pending invite for this email.
	invites, _ := s.store.ListInvitations(ctx, WorkspaceID, ts)
	var matched *store.Invitation
	for i := range invites {
		inv := invites[i]
		if inv.AcceptedAt == "" && strings.EqualFold(auth.NormalizeEmail(inv.Email), email) {
			matched = &invites[i]
			break
		}
	}
	role := ""
	if matched != nil {
		role = matched.Role
	} else if env.AllowedDomain != "" {
		if !domainAllowed {
			return nil, "This server only allows single sign-on for " + env.AllowedDomain + " email addresses."
		}
		count, err := s.store.CountUsers(ctx)
		if err != nil {
			return nil, "Could not check accounts."
		}
		if count == 0 {
			role = "Admin"
		} else {
			role = "Member"
		}
	} else {
		return nil, "No Kando account or invite matches " + email + ". Ask a workspace Admin for an invite."
	}
	if ok, msg := s.canCreateSeatUser(ctx, WorkspaceID, role); !ok {
		return nil, msg
	}

	name := oidcClaimString(claims, "name")
	if name == "" {
		name = oidcClaimString(claims, "preferred_username")
	}
	if name == "" {
		name = email
	}
	name, msg := validateDisplayName(truncateRunes(name, 60))
	if msg != "" {
		name, _ = validateDisplayName(email)
	}
	if err := s.ensureWorkspace(ctx, now); err != nil {
		return nil, "Could not prepare the workspace."
	}
	id, err := auth.NewID("usr")
	if err != nil {
		return nil, "Could not create the account."
	}
	// SSO accounts have no usable password: store a hash of a random secret so
	// password login can never match it.
	randomSecret, _ := auth.NewToken()
	passwordHash, err := auth.HashPassword(randomSecret)
	if err != nil {
		return nil, "Could not create the account."
	}
	emailVerified := true
	if v, ok := claims["email_verified"].(bool); ok {
		emailVerified = v
	}
	user := &store.User{
		ID:            id,
		Email:         email,
		DisplayName:   name,
		PasswordHash:  passwordHash,
		IsAdmin:       role == "Admin",
		EmailVerified: emailVerified,
		CreatedAt:     ts,
		LastLoginAt:   ts,
		LastSeenAt:    ts,
	}
	if err := s.store.CreateUser(ctx, user); err != nil {
		return nil, "Could not create the account."
	}
	if err := s.store.AddMembership(ctx, WorkspaceID, id, role, ts); err != nil {
		return nil, "Could not add the account to the workspace."
	}
	if matched != nil {
		_ = s.store.AcceptInvitation(ctx, matched.Token, id, ts)
	}
	s.hub.Broadcast(WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-joined"}}, nil)
	return user, ""
}

var oidcB64 = base64.RawURLEncoding

func verifyOIDCIDToken(token string, jwks *oidcJWKS, issuer, clientID, nonce string, now time.Time) (map[string]any, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed token")
	}
	headerRaw, err := oidcB64.DecodeString(parts[0])
	if err != nil {
		return nil, errors.New("malformed token header")
	}
	var header struct {
		Alg string `json:"alg"`
		Kid string `json:"kid"`
	}
	if err := json.Unmarshal(headerRaw, &header); err != nil {
		return nil, errors.New("malformed token header")
	}
	sig, err := oidcB64.DecodeString(parts[2])
	if err != nil {
		return nil, errors.New("malformed token signature")
	}
	signingInput := parts[0] + "." + parts[1]
	digest := sha256.Sum256([]byte(signingInput))

	verified := false
	for _, key := range jwks.Keys {
		if key.Kid != "" && header.Kid != "" && key.Kid != header.Kid {
			continue
		}
		if key.Use != "" && key.Use != "sig" {
			continue
		}
		switch header.Alg {
		case "RS256":
			if key.Kty != "RSA" {
				continue
			}
			nBytes, err1 := oidcB64.DecodeString(key.N)
			eBytes, err2 := oidcB64.DecodeString(key.E)
			if err1 != nil || err2 != nil || len(nBytes) == 0 || len(eBytes) == 0 {
				continue
			}
			pub := &rsa.PublicKey{N: new(big.Int).SetBytes(nBytes), E: int(new(big.Int).SetBytes(eBytes).Int64())}
			if rsa.VerifyPKCS1v15(pub, crypto.SHA256, digest[:], sig) == nil {
				verified = true
			}
		case "ES256":
			if key.Kty != "EC" || key.Crv != "P-256" || len(sig) != 64 {
				continue
			}
			xBytes, err1 := oidcB64.DecodeString(key.X)
			yBytes, err2 := oidcB64.DecodeString(key.Y)
			if err1 != nil || err2 != nil {
				continue
			}
			pub := &ecdsa.PublicKey{
				Curve: elliptic.P256(),
				X:     new(big.Int).SetBytes(xBytes),
				Y:     new(big.Int).SetBytes(yBytes),
			}
			r := new(big.Int).SetBytes(sig[:32])
			s := new(big.Int).SetBytes(sig[32:])
			if ecdsa.Verify(pub, digest[:], r, s) {
				verified = true
			}
		default:
			return nil, errors.New("unsupported signing algorithm " + header.Alg)
		}
		if verified {
			break
		}
	}
	if !verified {
		return nil, errors.New("signature does not match the provider keys")
	}

	payloadRaw, err := oidcB64.DecodeString(parts[1])
	if err != nil {
		return nil, errors.New("malformed token payload")
	}
	var claims map[string]any
	if err := json.Unmarshal(payloadRaw, &claims); err != nil {
		return nil, errors.New("malformed token payload")
	}
	if strings.TrimRight(oidcClaimString(claims, "iss"), "/") != strings.TrimRight(issuer, "/") {
		return nil, errors.New("issuer does not match")
	}
	audOK := false
	switch aud := claims["aud"].(type) {
	case string:
		audOK = aud == clientID
	case []any:
		for _, item := range aud {
			if s, ok := item.(string); ok && s == clientID {
				audOK = true
			}
		}
	}
	if !audOK {
		return nil, errors.New("token audience does not match this server")
	}
	exp, ok := claims["exp"].(float64)
	if !ok || now.Unix() >= int64(exp) {
		return nil, errors.New("token is expired")
	}
	if oidcClaimString(claims, "nonce") != nonce {
		return nil, errors.New("token nonce does not match")
	}
	return claims, nil
}
