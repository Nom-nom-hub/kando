package server

import (
	"errors"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"kando/internal/auth"
	"kando/internal/store"
)

const (
	apiTokenPrefix                 = "kando_pat_"
	defaultMCPRateLimit            = 120
	defaultMCPRateWindow           = time.Minute
	defaultPasswordResetRateLimit  = 5
	defaultPasswordResetRateWindow = 15 * time.Minute
)

type apiTokenView struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Prefix     string `json:"prefix"`
	CreatedAt  string `json:"createdAt"`
	LastUsedAt string `json:"lastUsedAt"`
	RevokedAt  string `json:"revokedAt"`
	Active     bool   `json:"active"`
}

func apiTokenViewFrom(t store.APIToken) apiTokenView {
	return apiTokenView{
		ID:         t.ID,
		Name:       t.Name,
		Prefix:     t.Prefix,
		CreatedAt:  t.CreatedAt,
		LastUsedAt: t.LastUsedAt,
		RevokedAt:  t.RevokedAt,
		Active:     t.RevokedAt == "",
	}
}

// handleListTokens returns the signed-in user's own workspace tokens. It never
// returns the token secret or its hash.
func (s *Server) handleListTokens(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireMembershipUser(w, r)
	if !ok {
		return
	}
	list, err := s.store.ListAPITokens(r.Context(), m.WorkspaceID, user.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load workspace tokens.")
		return
	}
	views := make([]apiTokenView, 0, len(list))
	for _, t := range list {
		views = append(views, apiTokenViewFrom(t))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"tokens":      views,
		"workspaceId": m.WorkspaceID,
		"role":        m.Role,
	})
}

type createTokenRequest struct {
	Name string `json:"name"`
}

// handleCreateToken creates a personal access token for the signed-in user in
// their current workspace. The raw secret is returned once and never stored.
func (s *Server) handleCreateToken(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireMembershipUser(w, r)
	if !ok {
		return
	}
	var req createTokenRequest
	if !readJSON(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if name == "" {
		writeErr(w, http.StatusBadRequest, "Enter a name for the token, for example “Claude Code”.")
		return
	}
	if utf8.RuneCountInString(name) > 60 {
		writeErr(w, http.StatusBadRequest, "Use 60 characters or fewer for the token name.")
		return
	}
	raw, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the token.")
		return
	}
	id, err := auth.NewID("tok")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the token.")
		return
	}
	secret := apiTokenPrefix + raw
	displayLen := len(apiTokenPrefix) + 6
	if displayLen > len(secret) {
		displayLen = len(secret)
	}
	now := store.FormatTime(s.now())
	t := &store.APIToken{
		ID:          id,
		WorkspaceID: m.WorkspaceID,
		UserID:      user.ID,
		Name:        name,
		Prefix:      secret[:displayLen] + "…",
		TokenHash:   auth.HashToken(secret),
		CreatedAt:   now,
	}
	if err := s.store.CreateAPIToken(r.Context(), t); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the token.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"token":   apiTokenViewFrom(*t),
		"secret":  secret,
		"message": "Copy this token now. It will not be shown again.",
	})
}

// handleRevokeToken revokes one of the signed-in user's own tokens.
func (s *Server) handleRevokeToken(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireMembershipUser(w, r)
	if !ok {
		return
	}
	id := r.PathValue("id")
	now := s.now()
	if err := s.store.RevokeAPIToken(r.Context(), id, m.WorkspaceID, user.ID, store.FormatTime(now)); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "Token not found. It may belong to another account or workspace.")
			return
		}
		writeErr(w, http.StatusInternalServerError, "Could not revoke the token.")
		return
	}
	t, err := s.store.GetAPIToken(r.Context(), id)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the token.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "token": apiTokenViewFrom(*t)})
}

// mcpAuth is the authenticated identity for one MCP API request. The
// workspace comes from the token, and the role comes from the live membership
// so role changes take effect on the next request.
type mcpAuth struct {
	Token      *store.APIToken
	User       *store.User
	Membership *store.Membership
}

type mcpRateLimitState struct {
	WindowStart time.Time
	Count       int
}

func (s *Server) allowMCPRequest(tokenID string) (bool, time.Duration) {
	now := s.now()
	limit := s.mcpRateLimit
	if limit <= 0 {
		limit = defaultMCPRateLimit
	}
	window := s.mcpRateWindow
	if window <= 0 {
		window = defaultMCPRateWindow
	}
	s.mcpLimitsMu.Lock()
	defer s.mcpLimitsMu.Unlock()
	if s.mcpLimits == nil {
		s.mcpLimits = map[string]mcpRateLimitState{}
	}
	state := s.mcpLimits[tokenID]
	if state.WindowStart.IsZero() || now.Before(state.WindowStart) || now.Sub(state.WindowStart) >= window {
		state = mcpRateLimitState{WindowStart: now}
	}
	if state.Count >= limit {
		retry := window - now.Sub(state.WindowStart)
		if retry < 0 {
			retry = 0
		}
		s.mcpLimits[tokenID] = state
		return false, retry
	}
	state.Count++
	s.mcpLimits[tokenID] = state
	return true, 0
}

// requireMCPToken authenticates an MCP API request with a workspace personal
// access token. Cookies and session tokens are not accepted here.
func (s *Server) requireMCPToken(w http.ResponseWriter, r *http.Request) (*mcpAuth, bool) {
	header := strings.TrimSpace(r.Header.Get("Authorization"))
	if !strings.HasPrefix(header, "Bearer ") {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "Missing workspace token. Send “Authorization: Bearer <token>” with a Kando token.")
		return nil, false
	}
	secret := strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	if secret == "" {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "Missing workspace token. Send “Authorization: Bearer <token>” with a Kando token.")
		return nil, false
	}
	ctx := r.Context()
	t, err := s.store.GetAPITokenByHash(ctx, auth.HashToken(secret))
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
			writeErr(w, http.StatusUnauthorized, "This workspace token is invalid or was revoked. Create a new token in Kando settings.")
			return nil, false
		}
		writeErr(w, http.StatusInternalServerError, "Could not check the workspace token.")
		return nil, false
	}
	if t.RevokedAt != "" {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "This workspace token was revoked. Create a new token in Kando settings.")
		return nil, false
	}
	user, err := s.store.GetUserByID(ctx, t.UserID)
	if err != nil || user.Disabled {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "This workspace token is no longer active because its account is not available.")
		return nil, false
	}
	// A token is scoped to the workspace it was created in. In self-hosted
	// mode that is also the only workspace.
	m, err := s.store.GetMembership(ctx, t.WorkspaceID, user.ID)
	if err != nil || m.Disabled {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "This workspace token is not valid for the workspace anymore. Ask an Admin to check your membership.")
		return nil, false
	}
	if !s.IsHosted() && t.WorkspaceID != WorkspaceID {
		w.Header().Set("WWW-Authenticate", `Bearer realm="kando-mcp"`)
		writeErr(w, http.StatusUnauthorized, "This workspace token is not valid for this server.")
		return nil, false
	}
	now := s.now()
	if ok, retry := s.allowMCPRequest(t.ID); !ok {
		secs := int(math.Ceil(retry.Seconds()))
		if secs < 1 {
			secs = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(secs))
		writeJSON(w, http.StatusTooManyRequests, map[string]any{
			"error":      "Rate limit reached for this workspace token. Wait " + strconv.Itoa(secs) + " seconds and try again.",
			"retryAfter": secs,
		})
		return nil, false
	}
	lastUsed := store.FormatTime(now)
	if err := s.store.TouchAPIToken(ctx, t.ID, lastUsed); err == nil {
		t.LastUsedAt = lastUsed
	}
	return &mcpAuth{Token: t, User: user, Membership: m}, true
}
