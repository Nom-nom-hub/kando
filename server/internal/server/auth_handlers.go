package server

import (
	"context"
	"errors"
	"math"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

// WorkspaceRef is the small workspace summary returned with auth responses.
type WorkspaceRef struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type authResponse struct {
	Authenticated    bool          `json:"authenticated"`
	User             UserView      `json:"user"`
	Role             string        `json:"role"`
	Server           ServerInfo    `json:"server"`
	Workspace        *WorkspaceRef `json:"workspace,omitempty"`
	VerificationSent bool          `json:"verificationSent,omitempty"`
	Waitlisted       bool          `json:"waitlisted,omitempty"`
	Message          string        `json:"message,omitempty"`
}

type signupRequest struct {
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	Password      string `json:"password"`
	WorkspaceName string `json:"workspaceName"`
}

func (s *Server) workspaceRef(ctx context.Context, workspaceID string) *WorkspaceRef {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return &WorkspaceRef{ID: workspaceID}
	}
	return &WorkspaceRef{ID: workspaceID, Name: ws.Name}
}

func (s *Server) handleSignup(w http.ResponseWriter, r *http.Request) {
	var req signupRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	email := auth.NormalizeEmail(req.Email)
	if !auth.ValidEmail(email) {
		writeErr(w, http.StatusBadRequest, "Enter a valid email address.")
		return
	}
	name, msg := validateDisplayName(req.DisplayName)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if s.IsHosted() {
		s.hostedSignup(w, r, email, name, req.Password, req.WorkspaceName)
		return
	}
	count, err := s.store.CountUsers(ctx)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check accounts.")
		return
	}
	if count > 0 {
		info := s.serverInfo(ctx)
		if !info.SignupOpen {
			writeErr(w, http.StatusForbidden, "Sign-up is closed on this server. Ask an Admin for an invite link.")
			return
		}
		if ok, limitMsg := s.canCreateSeatUser(ctx, WorkspaceID, "Member"); !ok {
			writeErr(w, http.StatusForbidden, limitMsg)
			return
		}
	}
	if existing, err := s.store.GetUserByEmail(ctx, email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	} else if err != nil && !errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusInternalServerError, "Could not check accounts.")
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	id, err := auth.NewID("usr")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	now := s.now()
	ts := store.FormatTime(now)
	role := "Member"
	isAdmin := false
	if count == 0 {
		role = "Admin"
		isAdmin = true
	}
	if err := s.ensureWorkspace(ctx, now); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not prepare the workspace.")
		return
	}
	user := &store.User{
		ID:           id,
		Email:        email,
		DisplayName:  name,
		PasswordHash: hash,
		IsAdmin:      isAdmin,
		CreatedAt:    ts,
		LastLoginAt:  ts,
		LastSeenAt:   ts,
	}
	if err := s.store.CreateUser(ctx, user); err != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	}
	if err := s.store.AddMembership(ctx, WorkspaceID, id, role, ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add the account to the workspace.")
		return
	}
	if _, err := s.setSessionCookie(w, r, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start a session.")
		return
	}
	if count == 0 {
		// The first account starts the setup wizard; it is marked complete by PUT /api/setup.
		_ = s.store.SetSetting(ctx, settingSetupComplete, "0")
	}
	if count > 0 {
		s.hub.Broadcast(WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-joined"}}, nil)
	}
	writeJSON(w, http.StatusCreated, authResponse{
		Authenticated: true,
		User:          s.viewUser(user),
		Role:          role,
		Server:        s.serverInfoFor(r),
		Workspace:     s.workspaceRef(ctx, WorkspaceID),
	})
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	email := auth.NormalizeEmail(req.Email)
	user, err := s.store.GetUserByEmail(ctx, email)
	if err != nil || !auth.CheckPassword(user.PasswordHash, req.Password) {
		writeErr(w, http.StatusUnauthorized, "Email or password is not correct.")
		return
	}
	if user.Disabled {
		writeErr(w, http.StatusForbidden, "This account is deactivated. Ask an Admin to turn it back on.")
		return
	}
	m, err := s.membershipFor(ctx, user)
	if err != nil {
		writeErr(w, http.StatusForbidden, "Your account is not part of a workspace on this server.")
		return
	}
	if ok, msg := s.canUserBecomeActive(ctx, m.WorkspaceID, user, m.Role); !ok {
		writeErr(w, http.StatusForbidden, msg)
		return
	}
	now := s.now()
	ts := store.FormatTime(now)
	if err := s.store.TouchLogin(ctx, user.ID, ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not sign in.")
		return
	}
	if _, err := s.setSessionCookie(w, r, user.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start a session.")
		return
	}
	writeJSON(w, http.StatusOK, authResponse{
		Authenticated: true,
		User:          s.viewUser(user),
		Role:          m.Role,
		Server:        s.serverInfoFor(r),
		Workspace:     s.workspaceRef(ctx, m.WorkspaceID),
	})
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	if _, hash, ok := s.sessionFromRequest(r); ok {
		_ = s.store.DeleteSession(r.Context(), hash)
	}
	s.clearSessionCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type changePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	user, hash, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	var req changePasswordRequest
	if !readJSON(w, r, &req) {
		return
	}
	if !auth.CheckPassword(user.PasswordHash, req.CurrentPassword) {
		writeErr(w, http.StatusBadRequest, "Your current password is not correct.")
		return
	}
	if err := auth.ValidatePassword(req.NewPassword); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	newHash, err := auth.HashPassword(req.NewPassword)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not change the password.")
		return
	}
	if err := s.store.SetUserPassword(r.Context(), user.ID, newHash); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not change the password.")
		return
	}
	// Keep this session, sign out every other device.
	_ = s.store.DeleteSessionsForUser(r.Context(), user.ID, hash)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type updateMeRequest struct {
	DisplayName string `json:"displayName"`
}

func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	var req updateMeRequest
	if !readJSON(w, r, &req) {
		return
	}
	name, msg := validateDisplayName(req.DisplayName)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if err := s.store.UpdateDisplayName(r.Context(), user.ID, name); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the display name.")
		return
	}
	user.DisplayName = name
	s.hub.Broadcast(m.WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-updated"}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"user": s.viewUser(user)})
}

// passwordResetTTL is how long a password reset link works.
const passwordResetTTL = 60 * time.Minute

const (
	passwordResetGenericMessage  = "If an account exists for that email, we sent a password reset link that works once and expires in 60 minutes."
	passwordResetDisabledMessage = "Email sending is not set up on this server. If this account exists, its password reset link was written to the server console."
)

func (s *Server) passwordResetEmailEnabled() bool {
	return s.mailer != nil && s.mailer.Name() != "console"
}

func (s *Server) allowPasswordReset(key string) (bool, time.Duration) {
	now := s.now()
	limit := s.passwordResetLimit
	if limit <= 0 {
		limit = defaultPasswordResetRateLimit
	}
	window := s.passwordResetWindow
	if window <= 0 {
		window = defaultPasswordResetRateWindow
	}
	s.passwordResetMu.Lock()
	defer s.passwordResetMu.Unlock()
	if s.passwordResetLimits == nil {
		s.passwordResetLimits = map[string]mcpRateLimitState{}
	}
	state := s.passwordResetLimits[key]
	if state.WindowStart.IsZero() || now.Before(state.WindowStart) || now.Sub(state.WindowStart) >= window {
		state = mcpRateLimitState{WindowStart: now}
	}
	if state.Count >= limit {
		retry := window - now.Sub(state.WindowStart)
		if retry < 0 {
			retry = 0
		}
		s.passwordResetLimits[key] = state
		return false, retry
	}
	state.Count++
	s.passwordResetLimits[key] = state
	return true, 0
}

func clientIP(r *http.Request) string {
	addr := strings.TrimSpace(r.RemoteAddr)
	if host, _, err := net.SplitHostPort(addr); err == nil && host != "" {
		return host
	}
	if addr != "" {
		return addr
	}
	return "unknown"
}

func (s *Server) absoluteLink(r *http.Request, path string) string {
	if s.baseURL != "" {
		return s.emailLink(path)
	}
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	host := strings.TrimSpace(r.Host)
	if host == "" {
		return path
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	return scheme + "://" + host + path
}

func (s *Server) issuePasswordReset(r *http.Request, user *store.User) {
	ctx := r.Context()
	token, err := auth.NewToken()
	if err != nil {
		return
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	if err := s.store.InvalidatePasswordResets(ctx, user.ID, nowStr); err != nil {
		return
	}
	if err := s.store.CreatePasswordReset(ctx, &store.PasswordReset{
		TokenHash: auth.HashToken(token),
		UserID:    user.ID,
		CreatedAt: nowStr,
		ExpiresAt: store.FormatTime(now.Add(passwordResetTTL)),
	}); err != nil {
		return
	}
	wsID := ""
	if m, err := s.membershipFor(ctx, user); err == nil {
		wsID = m.WorkspaceID
	}
	link := s.absoluteLink(r, "/reset-password?token="+url.QueryEscape(token))
	s.sendEmail(ctx, wsID, user.Email, "password_reset", map[string]string{
		"Name": user.DisplayName,
		"Link": link,
	})
}

type passwordResetRequest struct {
	Email string `json:"email"`
}

// handlePasswordResetRequest starts the password reset flow. It never reveals
// whether an email exists. Without SMTP configured it logs the link to the
// server console and returns 501 so the UI can explain the disabled email path.
func (s *Server) handlePasswordResetRequest(w http.ResponseWriter, r *http.Request) {
	var req passwordResetRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	email := auth.NormalizeEmail(req.Email)
	if !auth.ValidEmail(email) {
		writeErr(w, http.StatusBadRequest, "Enter a valid email address.")
		return
	}
	if ok, retry := s.allowPasswordReset("ip:" + clientIP(r)); !ok {
		seconds := int(math.Ceil(retry.Seconds()))
		if seconds < 1 {
			seconds = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		writeErr(w, http.StatusTooManyRequests, "Too many password reset requests. Try again in a few minutes.")
		return
	}
	if ok, retry := s.allowPasswordReset("email:" + email); !ok {
		seconds := int(math.Ceil(retry.Seconds()))
		if seconds < 1 {
			seconds = 1
		}
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		writeErr(w, http.StatusTooManyRequests, "Too many password reset requests. Try again in a few minutes.")
		return
	}
	enabled := s.passwordResetEmailEnabled()
	if user, err := s.store.GetUserByEmail(ctx, email); err == nil && user != nil && !user.Disabled {
		s.issuePasswordReset(r, user)
	}
	if !enabled {
		writeErr(w, http.StatusNotImplemented, passwordResetDisabledMessage)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "message": passwordResetGenericMessage})
}

type passwordResetConfirmRequest struct {
	Token    string `json:"token"`
	Password string `json:"password"`
}

// handlePasswordResetConfirm consumes a single-use token, sets the new
// password and revokes every existing session for the account.
func (s *Server) handlePasswordResetConfirm(w http.ResponseWriter, r *http.Request) {
	var req passwordResetConfirmRequest
	if !readJSON(w, r, &req) {
		return
	}
	token := strings.TrimSpace(req.Token)
	if token == "" {
		writeErr(w, http.StatusBadRequest, "This password reset link is missing its token. Request a new one.")
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	newHash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not update the password.")
		return
	}
	nowStr := store.FormatTime(s.now())
	_, err = s.store.UsePasswordReset(r.Context(), auth.HashToken(token), newHash, nowStr)
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeErr(w, http.StatusBadRequest, "This password reset link is not valid. Request a new one.")
		return
	case errors.Is(err, store.ErrPasswordResetUsed):
		writeErr(w, http.StatusGone, "This password reset link was already used. Request a new one.")
		return
	case errors.Is(err, store.ErrPasswordResetExpired):
		writeErr(w, http.StatusGone, "This password reset link has expired. Request a new one.")
		return
	case err != nil:
		writeErr(w, http.StatusInternalServerError, "Could not update the password.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"message": "Your password was updated. Sign in with your new password.",
	})
}

// ---------- invites (public) ----------

func (s *Server) handleGetInvite(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	inv, err := s.store.GetInvitation(r.Context(), token)
	if err != nil {
		writeErr(w, http.StatusNotFound, "This invite link is not valid.")
		return
	}
	if inv.AcceptedAt != "" {
		writeErr(w, http.StatusGone, "This invite link was already used. Ask an Admin for a new one.")
		return
	}
	if inv.ExpiresAt <= store.FormatTime(s.now()) {
		writeErr(w, http.StatusGone, "This invite link has expired. Ask an Admin for a new one.")
		return
	}
	wsName := ""
	if ws, err := s.loadWorkspace(r.Context(), inv.WorkspaceID); err == nil {
		wsName = ws.Name
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":         inv.Token,
		"email":         inv.Email,
		"role":          inv.Role,
		"workspaceName": wsName,
		"server":        s.serverInfoFor(r),
	})
}

type acceptInviteRequest struct {
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Password    string `json:"password"`
}

func (s *Server) handleAcceptInvite(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	ctx := r.Context()
	inv, err := s.store.GetInvitation(ctx, token)
	if err != nil {
		writeErr(w, http.StatusNotFound, "This invite link is not valid.")
		return
	}
	if inv.AcceptedAt != "" {
		writeErr(w, http.StatusGone, "This invite link was already used. Ask an Admin for a new one.")
		return
	}
	now := s.now()
	if inv.ExpiresAt <= store.FormatTime(now) {
		writeErr(w, http.StatusGone, "This invite link has expired. Ask an Admin for a new one.")
		return
	}
	var req acceptInviteRequest
	if !readJSON(w, r, &req) {
		return
	}
	email := auth.NormalizeEmail(req.Email)
	if inv.Email != "" {
		if email != "" && email != auth.NormalizeEmail(inv.Email) {
			writeErr(w, http.StatusBadRequest, "This invite is for "+inv.Email+". Use that email address.")
			return
		}
		email = auth.NormalizeEmail(inv.Email)
	}
	if !auth.ValidEmail(email) {
		writeErr(w, http.StatusBadRequest, "Enter a valid email address.")
		return
	}
	name, msg := validateDisplayName(req.DisplayName)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if existing, err := s.store.GetUserByEmail(ctx, email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	}
	wsID := inv.WorkspaceID
	if wsID == "" {
		wsID = WorkspaceID
	}
	if !s.IsHosted() {
		if err := s.ensureWorkspace(ctx, now); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not prepare the workspace.")
			return
		}
	} else {
		if _, err := s.loadWorkspace(ctx, wsID); err != nil {
			writeErr(w, http.StatusGone, "This invite link is no longer valid. Ask an Admin for a new one.")
			return
		}
	}
	if ok, limitMsg := s.canCreateSeatUser(ctx, wsID, inv.Role); !ok {
		writeErr(w, http.StatusForbidden, limitMsg)
		return
	}
	hash, err := auth.HashPassword(req.Password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	id, err := auth.NewID("usr")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	ts := store.FormatTime(now)
	user := &store.User{
		ID:           id,
		Email:        email,
		DisplayName:  name,
		PasswordHash: hash,
		IsAdmin:      inv.Role == "Admin",
		CreatedAt:    ts,
		LastLoginAt:  ts,
		LastSeenAt:   ts,
	}
	if err := s.store.CreateUser(ctx, user); err != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	}
	if err := s.store.AddMembership(ctx, wsID, id, inv.Role, ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add the account to the workspace.")
		return
	}
	if err := s.store.AcceptInvitation(ctx, token, id, ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not use the invite.")
		return
	}
	if _, err := s.setSessionCookie(w, r, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start a session.")
		return
	}
	verificationSent := false
	if s.IsHosted() {
		wsName := wsID
		if ws, err := s.loadWorkspace(ctx, wsID); err == nil {
			wsName = ws.Name
		}
		verificationSent = s.sendVerificationEmail(ctx, wsID, user, wsName)
		s.sendEmail(ctx, wsID, user.Email, "welcome", map[string]string{
			"Name": user.DisplayName, "Workspace": wsName, "Plan": "Free", "Link": s.emailLink("/"),
		})
	}
	s.hub.Broadcast(wsID, Event{Type: "reload", Data: map[string]string{"reason": "member-joined"}}, nil)
	writeJSON(w, http.StatusCreated, authResponse{
		Authenticated:    true,
		User:             s.viewUser(user),
		Role:             inv.Role,
		Server:           s.serverInfoFor(r),
		Workspace:        s.workspaceRef(ctx, wsID),
		VerificationSent: verificationSent,
	})
}

// validRole returns true for the four workspace roles.
func validRole(role string) bool {
	switch role {
	case "Admin", "Member", "Observer", "Guest":
		return true
	}
	return false
}

// cleanEmail is a small helper for admin forms.
func cleanEmail(raw string) string { return strings.ToLower(strings.TrimSpace(raw)) }

// verificationTTL is how long an email verification link works.
const verificationTTL = 7 * 24 * time.Hour

// createVerificationToken stores a hashed verification token and returns the
// raw token for the email link.
func (s *Server) createVerificationToken(ctx context.Context, user *store.User) (string, error) {
	token, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	now := s.now()
	if err := s.store.CreateEmailVerification(ctx, &store.EmailVerification{
		TokenHash: auth.HashToken(token),
		UserID:    user.ID,
		Email:     user.Email,
		CreatedAt: store.FormatTime(now),
		ExpiresAt: store.FormatTime(now.Add(verificationTTL)),
	}); err != nil {
		return "", err
	}
	return token, nil
}

func (s *Server) sendVerificationEmail(ctx context.Context, workspaceID string, user *store.User, workspaceName string) bool {
	token, err := s.createVerificationToken(ctx, user)
	if err != nil {
		return false
	}
	entry := s.sendEmail(ctx, workspaceID, user.Email, "verify_signup", map[string]string{
		"Name": user.DisplayName, "Workspace": workspaceName, "Link": s.emailLink("/verify?token=" + token),
	})
	return entry != nil
}

type verifyEmailRequest struct {
	Token string `json:"token"`
}

func (s *Server) handleVerifyEmail(w http.ResponseWriter, r *http.Request) {
	var req verifyEmailRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	token := strings.TrimSpace(req.Token)
	if token == "" {
		writeErr(w, http.StatusBadRequest, "This verification link is missing its token.")
		return
	}
	hash := auth.HashToken(token)
	v, err := s.store.GetEmailVerification(ctx, hash)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "This verification link is not valid. Ask for a new one.")
		return
	}
	if v.UsedAt != "" {
		writeErr(w, http.StatusGone, "This verification link was already used.")
		return
	}
	nowStr := store.FormatTime(s.now())
	if v.ExpiresAt <= nowStr {
		writeErr(w, http.StatusGone, "This verification link has expired. Ask for a new one.")
		return
	}
	if err := s.store.MarkEmailVerificationUsed(ctx, hash, nowStr); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not verify the email address.")
		return
	}
	if err := s.store.SetUserEmailVerified(ctx, v.UserID, true); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not verify the email address.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "verified": true})
}

func (s *Server) handleResendVerification(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	if !s.IsHosted() {
		writeErr(w, http.StatusBadRequest, "Email verification is only used on hosted Kando.")
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	if user.EmailVerified {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "alreadyVerified": true})
		return
	}
	wsName := m.WorkspaceID
	if ws, err := s.loadWorkspace(r.Context(), m.WorkspaceID); err == nil {
		wsName = ws.Name
	}
	if !s.sendVerificationEmail(r.Context(), m.WorkspaceID, user, wsName) {
		writeErr(w, http.StatusInternalServerError, "Could not send the verification email.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sent": true})
}
