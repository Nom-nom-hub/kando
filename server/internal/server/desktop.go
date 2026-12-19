package server

import (
	"context"
	"crypto/subtle"
	"errors"
	"net/http"

	"kando/internal/auth"
	"kando/internal/store"
)

const (
	desktopUserEmail = "you@kando.local"
	desktopTokenEnv  = "KANDO_DESKTOP_TOKEN"
	desktopHeader    = "X-Kando-Desktop-Token"
)

// IsDesktop reports whether the server runs inside the Kando desktop app.
func (s *Server) IsDesktop() bool { return s.desktop }

// ensureDesktopAccount creates the single local desktop account and workspace
// on first run, then keeps the first-run wizard closed.
func (s *Server) ensureDesktopAccount(ctx context.Context) (*store.User, error) {
	s.desktopMu.Lock()
	defer s.desktopMu.Unlock()

	now := s.now()
	ts := store.FormatTime(now)
	if err := s.ensureWorkspace(ctx, now); err != nil {
		return nil, err
	}

	user, err := s.store.GetUserByEmail(ctx, desktopUserEmail)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return nil, err
	}
	if user == nil {
		secret, tokenErr := auth.NewToken()
		if tokenErr != nil {
			return nil, tokenErr
		}
		hash, hashErr := auth.HashPassword(secret)
		if hashErr != nil {
			return nil, hashErr
		}
		id, idErr := auth.NewID("usr")
		if idErr != nil {
			return nil, idErr
		}
		user = &store.User{
			ID:            id,
			Email:         desktopUserEmail,
			DisplayName:   "You",
			PasswordHash:  hash,
			IsAdmin:       true,
			EmailVerified: true,
			CreatedAt:     ts,
			LastLoginAt:   ts,
			LastSeenAt:    ts,
		}
		if err := s.store.CreateUser(ctx, user); err != nil {
			return nil, err
		}
	}
	if err := s.store.AddMembership(ctx, WorkspaceID, user.ID, "Admin", ts); err != nil {
		return nil, err
	}
	if err := s.store.UpdateMembershipRole(ctx, WorkspaceID, user.ID, "Admin"); err != nil {
		return nil, err
	}
	if user.IsAdmin {
		// Already an Admin.
	} else {
		// Keep the desktop account as the workspace Admin even if the data
		// folder was copied from another self-hosted install.
		if err := s.store.SetUserAdmin(ctx, user.ID, true); err != nil {
			return nil, err
		}
		user.IsAdmin = true
	}

	settings := map[string]string{
		settingSetupComplete: "1",
		settingServerName:    "Kando",
		settingSignupOpen:    "closed",
	}
	for key, value := range settings {
		if err := s.store.SetSetting(ctx, key, value); err != nil {
			return nil, err
		}
	}
	return user, nil
}

func (s *Server) desktopTokenMatches(got string) bool {
	if s.desktopToken == "" || got == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(s.desktopToken)) == 1
}

// handleDesktopAuth signs the desktop window in with a short-lived token that
// the desktop shell passes to the sidecar at launch, then sends the window to
// the app. The token is never stored in the data folder.
func (s *Server) handleDesktopAuth(w http.ResponseWriter, r *http.Request) {
	if !s.desktop {
		http.NotFound(w, r)
		return
	}
	if !s.desktopTokenMatches(r.URL.Query().Get("token")) {
		writeErr(w, http.StatusForbidden, "This desktop sign-in link is not valid.")
		return
	}
	user, err := s.ensureDesktopAccount(r.Context())
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not open the Kando workspace.")
		return
	}
	if _, err := s.setSessionCookie(w, r, user.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start a session.")
		return
	}
	http.Redirect(w, r, "/", http.StatusFound)
}

// handleDesktopShutdown lets the desktop shell stop the sidecar cleanly so
// SQLite is closed before the process exits.
func (s *Server) handleDesktopShutdown(w http.ResponseWriter, r *http.Request) {
	if !s.desktop {
		http.NotFound(w, r)
		return
	}
	if !s.desktopTokenMatches(r.Header.Get(desktopHeader)) {
		writeErr(w, http.StatusForbidden, "This desktop request is not valid.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	if s.onDesktopShutdown != nil {
		go s.onDesktopShutdown()
	}
}
