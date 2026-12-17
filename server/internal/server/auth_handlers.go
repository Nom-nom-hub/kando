package server

import (
	"errors"
	"net/http"
	"strings"

	"kando/internal/auth"
	"kando/internal/store"
)

type authResponse struct {
	Authenticated bool       `json:"authenticated"`
	User          UserView   `json:"user"`
	Role          string     `json:"role"`
	Server        ServerInfo `json:"server"`
}

type signupRequest struct {
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Password    string `json:"password"`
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
		if ok, limitMsg := s.canCreateSeatUser(ctx, "Member"); !ok {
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
	if count > 0 {
		s.hub.Broadcast(WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-joined"}}, nil)
	}
	writeJSON(w, http.StatusCreated, authResponse{
		Authenticated: true,
		User:          userView(user),
		Role:          role,
		Server:        s.serverInfo(ctx),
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
	m, err := s.store.GetMembership(ctx, WorkspaceID, user.ID)
	if err != nil {
		writeErr(w, http.StatusForbidden, "Your account is not part of this workspace.")
		return
	}
	if ok, msg := s.canUserBecomeActive(ctx, user, m.Role); !ok {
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
		User:          userView(user),
		Role:          m.Role,
		Server:        s.serverInfo(ctx),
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
	s.hub.Broadcast(WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-updated"}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"user": userView(user)})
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
	if ws, err := s.loadWorkspace(r.Context()); err == nil {
		wsName = ws.Name
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"token":         inv.Token,
		"email":         inv.Email,
		"role":          inv.Role,
		"workspaceName": wsName,
		"server":        s.serverInfo(r.Context()),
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
	if ok, limitMsg := s.canCreateSeatUser(ctx, inv.Role); !ok {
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
	if err := s.ensureWorkspace(ctx, now); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not prepare the workspace.")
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
	if err := s.store.AddMembership(ctx, WorkspaceID, id, inv.Role, ts); err != nil {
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
	s.hub.Broadcast(WorkspaceID, Event{Type: "reload", Data: map[string]string{"reason": "member-joined"}}, nil)
	writeJSON(w, http.StatusCreated, authResponse{
		Authenticated: true,
		User:          userView(user),
		Role:          inv.Role,
		Server:        s.serverInfo(ctx),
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
