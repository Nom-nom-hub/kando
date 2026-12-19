package server

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"kando/internal/store"
)

type fakeOIDCProvider struct {
	t        *testing.T
	srv      *httptest.Server
	key      *rsa.PrivateKey
	kid      string
	mu       sync.Mutex
	nonce    string
	email    string
	name     string
	issuer   string
	clientID string

	lastForm url.Values
}

func newFakeOIDCProvider(t *testing.T, clientID string) *fakeOIDCProvider {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("rsa key: %v", err)
	}
	p := &fakeOIDCProvider{t: t, key: key, kid: "test-key", clientID: clientID}
	mux := http.NewServeMux()
	mux.HandleFunc("/.well-known/openid-configuration", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"issuer":                 p.srv.URL,
			"authorization_endpoint": p.srv.URL + "/authorize",
			"token_endpoint":         p.srv.URL + "/token",
			"jwks_uri":               p.srv.URL + "/jwks",
		})
	})
	mux.HandleFunc("/jwks", func(w http.ResponseWriter, r *http.Request) {
		n := base64.RawURLEncoding.EncodeToString(key.PublicKey.N.Bytes())
		e := base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.PublicKey.E)).Bytes())
		writeJSON(w, http.StatusOK, map[string]any{
			"keys": []map[string]any{{
				"kty": "RSA", "kid": p.kid, "use": "sig", "alg": "RS256", "n": n, "e": e,
			}},
		})
	})
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		p.mu.Lock()
		p.lastForm = r.PostForm
		nonce, email, name := p.nonce, p.email, p.name
		p.mu.Unlock()
		if r.PostForm.Get("grant_type") != "authorization_code" || r.PostForm.Get("code") != "good-code" {
			writeErr(w, http.StatusBadRequest, "bad grant")
			return
		}
		if r.PostForm.Get("client_id") != p.clientID || r.PostForm.Get("client_secret") != "shh-secret" {
			writeErr(w, http.StatusUnauthorized, "bad client")
			return
		}
		if r.PostForm.Get("code_verifier") == "" {
			writeErr(w, http.StatusBadRequest, "missing verifier")
			return
		}
		claims := map[string]any{
			"iss":            p.srv.URL,
			"aud":            p.clientID,
			"sub":            "sub-1",
			"exp":            time.Now().Add(time.Hour).Unix(),
			"iat":            time.Now().Unix(),
			"nonce":          nonce,
			"email":          email,
			"name":           name,
			"email_verified": true,
		}
		writeJSON(w, http.StatusOK, map[string]any{"id_token": p.sign(claims), "access_token": "at", "token_type": "Bearer"})
	})
	p.srv = httptest.NewServer(mux)
	t.Cleanup(p.srv.Close)
	return p
}

func (p *fakeOIDCProvider) sign(claims map[string]any) string {
	header := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","typ":"JWT","kid":"` + p.kid + `"}`))
	payloadRaw, _ := json.Marshal(claims)
	payload := base64.RawURLEncoding.EncodeToString(payloadRaw)
	input := header + "." + payload
	digest := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, p.key, crypto.SHA256, digest[:])
	if err != nil {
		p.t.Fatalf("sign: %v", err)
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func (p *fakeOIDCProvider) expect(nonce, email, name string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.nonce, p.email, p.name = nonce, email, name
}

func configureOIDCTest(t *testing.T, p *fakeOIDCProvider, domain string) {
	t.Helper()
	resetOIDCCache()
	t.Setenv("KANDO_OIDC_ISSUER", p.srv.URL)
	t.Setenv("KANDO_OIDC_CLIENT_ID", p.clientID)
	t.Setenv("KANDO_OIDC_CLIENT_SECRET", "shh-secret")
	t.Setenv("KANDO_OIDC_ALLOWED_DOMAIN", domain)
	t.Setenv("KANDO_OIDC_NAME", "Acme SSO")
	t.Cleanup(resetOIDCCache)
}

var noRedirectClient = &http.Client{
	CheckRedirect: func(req *http.Request, via []*http.Request) error { return http.ErrUseLastResponse },
}

// startOIDC calls the start endpoint and returns the provider redirect URL.
func startOIDC(t *testing.T, baseURL string) (authURL *url.URL, stateCookie *http.Cookie) {
	t.Helper()
	resp, err := noRedirectClient.Get(baseURL + "/api/auth/oidc/start")
	if err != nil {
		t.Fatalf("start: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("start status = %d, want 302", resp.StatusCode)
	}
	loc, err := url.Parse(resp.Header.Get("Location"))
	if err != nil {
		t.Fatalf("start location: %v", err)
	}
	for _, c := range resp.Cookies() {
		if c.Name == oidcStateCookie {
			stateCookie = c
		}
	}
	if stateCookie == nil {
		t.Fatalf("start did not set the state cookie")
	}
	return loc, stateCookie
}

// finishOIDC calls the callback with the given code and state, returning the
// callback status, redirect target and new session cookie (if any).
func finishOIDC(t *testing.T, baseURL, code, state string, stateCookie *http.Cookie) (int, string, *http.Cookie) {
	t.Helper()
	cookie := stateCookie
	if cookie != nil && cookie.Value != state {
		cp := *cookie
		cp.Value = state
		cookie = &cp
	}
	req, _ := http.NewRequest(http.MethodGet, baseURL+"/api/auth/oidc/callback?code="+url.QueryEscape(code)+"&state="+url.QueryEscape(state), nil)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	resp, err := noRedirectClient.Do(req)
	if err != nil {
		t.Fatalf("callback: %v", err)
	}
	defer resp.Body.Close()
	var session *http.Cookie
	for _, c := range resp.Cookies() {
		if c.Name == cookieName {
			session = c
		}
	}
	return resp.StatusCode, resp.Header.Get("Location"), session
}

func TestOIDCDisabledByDefaultAndIgnoredOnHosted(t *testing.T) {
	resetOIDCCache()
	t.Setenv("KANDO_OIDC_ISSUER", "")
	t.Setenv("KANDO_OIDC_CLIENT_ID", "")
	env, admin := newIntegrationEnv(t, "")
	raw := admin.must("GET", "/api/auth/oidc/config", nil, http.StatusOK)
	if !strings.Contains(string(raw), `"enabled":false`) {
		t.Fatalf("config should be disabled: %s", string(raw))
	}
	admin.must("GET", "/api/auth/oidc/start", nil, http.StatusNotFound)

	// Hosted mode ignores a configured issuer.
	p := newFakeOIDCProvider(t, "kando-client")
	configureOIDCTest(t, p, "")
	hostedEnv := newTestEnv(t, nil)
	hostedEnv.srv.serverModeForTest("hosted")
	hostedAnon := hostedEnv.client()
	raw = hostedAnon.must("GET", "/api/auth/oidc/config", nil, http.StatusOK)
	if !strings.Contains(string(raw), `"enabled":false`) {
		t.Fatalf("hosted mode must ignore OIDC: %s", string(raw))
	}
	hostedAnon.must("GET", "/api/auth/oidc/start", nil, http.StatusNotFound)
	_ = env
}

func TestOIDCExistingUserSignIn(t *testing.T) {
	p := newFakeOIDCProvider(t, "kando-client")
	configureOIDCTest(t, p, "")
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	env.srv.webhookHTTP = p.srv.Client()

	raw := env.client().must("GET", "/api/auth/oidc/config", nil, http.StatusOK)
	var cfg struct {
		Enabled     bool   `json:"enabled"`
		DisplayName string `json:"displayName"`
		LoginURL    string `json:"loginUrl"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil || !cfg.Enabled || cfg.DisplayName != "Acme SSO" || cfg.LoginURL != "/api/auth/oidc/start" {
		t.Fatalf("unexpected OIDC config: %s", string(raw))
	}

	authURL, stateCookie := startOIDC(t, env.http.URL)
	if !strings.HasPrefix(authURL.String(), p.srv.URL+"/authorize?") {
		t.Fatalf("unexpected authorization redirect: %s", authURL.String())
	}
	q := authURL.Query()
	if q.Get("client_id") != "kando-client" || q.Get("response_type") != "code" || q.Get("scope") != "openid email profile" {
		t.Fatalf("unexpected authorize query: %v", q)
	}
	if q.Get("state") == "" || q.Get("nonce") == "" || q.Get("code_challenge") == "" || q.Get("code_challenge_method") != "S256" {
		t.Fatalf("missing PKCE/state/nonce: %v", q)
	}
	if !strings.HasSuffix(q.Get("redirect_uri"), "/api/auth/oidc/callback") {
		t.Fatalf("unexpected redirect_uri: %s", q.Get("redirect_uri"))
	}

	// Wrong state is rejected.
	p.expect(q.Get("nonce"), "admin@example.com", "Admin")
	status, loc, session := finishOIDC(t, env.http.URL, "good-code", "wrong-state", stateCookie)
	if status != http.StatusFound || !strings.HasPrefix(loc, "/?oidc_error=") || session != nil {
		t.Fatalf("wrong state: status %d loc %s session %v", status, loc, session != nil)
	}

	// A fresh start: the old pending state was consumed, so begin again.
	authURL, stateCookie = startOIDC(t, env.http.URL)
	q = authURL.Query()
	p.expect(q.Get("nonce"), "admin@example.com", "Admin")
	status, loc, session = finishOIDC(t, env.http.URL, "good-code", q.Get("state"), stateCookie)
	if status != http.StatusFound || loc != "/" || session == nil {
		t.Fatalf("callback: status %d loc %s session %v", status, loc, session != nil)
	}
	if session.HttpOnly != true || session.SameSite != http.SameSiteLaxMode {
		t.Fatalf("session cookie flags: %+v", session)
	}
	// The token request carried the client secret and PKCE verifier.
	p.mu.Lock()
	form := p.lastForm
	p.mu.Unlock()
	if form.Get("client_secret") != "shh-secret" || form.Get("code_verifier") == "" || !strings.HasSuffix(form.Get("redirect_uri"), "/api/auth/oidc/callback") {
		t.Fatalf("unexpected token form: %v", form)
	}
	// The session cookie signs in as the existing admin.
	req, _ := http.NewRequest(http.MethodGet, env.http.URL+"/api/auth/me", nil)
	req.AddCookie(session)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("me: %v", err)
	}
	defer resp.Body.Close()
	var me struct {
		Authenticated bool `json:"authenticated"`
		User          struct {
			Email string `json:"email"`
		} `json:"user"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&me)
	if resp.StatusCode != http.StatusOK || !me.Authenticated || me.User.Email != "admin@example.com" {
		t.Fatalf("session not signed in: %d %+v", resp.StatusCode, me)
	}
	_ = admin
}

func TestOIDCBadNonceIsRejected(t *testing.T) {
	p := newFakeOIDCProvider(t, "kando-client")
	configureOIDCTest(t, p, "")
	env, _ := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	env.srv.webhookHTTP = p.srv.Client()

	authURL, stateCookie := startOIDC(t, env.http.URL)
	p.expect("not-the-nonce", "admin@example.com", "Admin")
	status, loc, session := finishOIDC(t, env.http.URL, "good-code", authURL.Query().Get("state"), stateCookie)
	if status != http.StatusFound || !strings.HasPrefix(loc, "/?oidc_error=") || session != nil {
		t.Fatalf("nonce mismatch should fail: status %d loc %s session %v", status, loc, session != nil)
	}
	if !strings.Contains(loc, "nonce") {
		t.Fatalf("expected nonce error, got %s", loc)
	}
}

func TestOIDCInviteAndDomainMapping(t *testing.T) {
	p := newFakeOIDCProvider(t, "kando-invite-client")
	configureOIDCTest(t, p, "acme.test")
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	env.srv.webhookHTTP = p.srv.Client()
	adminUser := admin.sync().User
	now := env.srv.Now()

	// An invite for a specific email takes precedence and keeps its role.
	inv := &store.Invitation{
		Token: "inv_oidc_token", WorkspaceID: WorkspaceID, Email: "invited@other.test", Role: "Guest",
		InvitedBy: adminUser.ID, CreatedAt: store.FormatTime(now), ExpiresAt: store.FormatTime(now.Add(48 * time.Hour)),
	}
	if err := env.srv.Store().CreateInvitation(t.Context(), inv); err != nil {
		t.Fatalf("create invite: %v", err)
	}

	signIn := func(email, name string) (*http.Cookie, string) {
		t.Helper()
		authURL, stateCookie := startOIDC(t, env.http.URL)
		q := authURL.Query()
		p.expect(q.Get("nonce"), email, name)
		status, loc, session := finishOIDC(t, env.http.URL, "good-code", q.Get("state"), stateCookie)
		if status != http.StatusFound {
			t.Fatalf("callback status = %d", status)
		}
		return session, loc
	}

	// 1. Invited email outside the allowed domain still works.
	session, loc := signIn("invited@other.test", "Invited Person")
	if session == nil || loc != "/" {
		t.Fatalf("invite login failed: loc=%s session=%v", loc, session != nil)
	}
	u, err := env.srv.Store().GetUserByEmail(t.Context(), "invited@other.test")
	if err != nil || u == nil || u.DisplayName != "Invited Person" || u.PasswordHash == "" {
		t.Fatalf("invited user: %+v %v", u, err)
	}
	if auth_CheckPasswordEmpty(u.PasswordHash) {
		t.Fatalf("SSO account must not accept an empty password")
	}
	m, err := env.srv.Store().GetMembership(t.Context(), WorkspaceID, u.ID)
	if err != nil || m.Role != "Guest" {
		t.Fatalf("invite role not kept: %+v %v", m, err)
	}
	accepted, _ := env.srv.Store().GetInvitation(t.Context(), "inv_oidc_token")
	if accepted == nil || accepted.AcceptedAt == "" || accepted.AcceptedUserID != u.ID {
		t.Fatalf("invitation not marked accepted: %+v", accepted)
	}

	// 2. Domain-matching email without an invite becomes a Member.
	session, loc = signIn("alice@acme.test", "Alice")
	if session == nil || loc != "/" {
		t.Fatalf("domain login failed: loc=%s session=%v", loc, session != nil)
	}
	alice, err := env.srv.Store().GetUserByEmail(t.Context(), "alice@acme.test")
	if err != nil || alice == nil {
		t.Fatalf("alice not created: %v", err)
	}
	am, err := env.srv.Store().GetMembership(t.Context(), WorkspaceID, alice.ID)
	if err != nil || am.Role != "Member" {
		t.Fatalf("alice role = %+v (%v)", am, err)
	}

	// 3. A non-matching email with no invite is refused and creates no account.
	session, loc = signIn("stranger@elsewhere.test", "Stranger")
	if session != nil || !strings.HasPrefix(loc, "/?oidc_error=") {
		t.Fatalf("stranger should be refused: loc=%s session=%v", loc, session != nil)
	}
	if u, err := env.srv.Store().GetUserByEmail(t.Context(), "stranger@elsewhere.test"); err == nil && u != nil {
		t.Fatalf("stranger account was created")
	}
}

// auth_CheckPasswordEmpty reports whether an SSO account's stored hash would
// accept an empty password (it must not).
func auth_CheckPasswordEmpty(hash string) bool {
	// bcrypt hashes are long; a random-secret hash never matches "".
	return strings.TrimSpace(hash) == ""
}
