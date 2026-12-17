// Package server implements the Kando team server HTTP API: accounts,
// workspaces, board sync, presence, notifications, admin and backups.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"kando/internal/auth"
	"kando/internal/licensing"
	"kando/internal/store"
)

const (
	// WorkspaceID is the single workspace managed by this server.
	WorkspaceID = "workspace-team"
	cookieName  = "kando_session"

	settingServerName = "server_name"
	settingSignupOpen = "signup_open"
	settingLicenseKey = "license_key"
)

// Config holds server startup options.
type Config struct {
	DataDir string
	WebFS   fs.FS
	WebDir  string
	Version string
	Now     func() time.Time
}

// Server is the HTTP server and its dependencies.
type Server struct {
	store   *store.Store
	hub     *Hub
	dataDir string
	webFS   fs.FS
	webDir  string
	version string
	now     func() time.Time
	wsMu    sync.Mutex
}

// New opens the data folder and prepares the server.
func New(cfg Config) (*Server, error) {
	st, err := store.Open(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	version := cfg.Version
	if version == "" {
		version = "1.0.0"
	}
	return &Server{
		store:   st,
		hub:     NewHub(),
		dataDir: st.DataDir,
		webFS:   cfg.WebFS,
		webDir:  cfg.WebDir,
		version: version,
		now:     nowFn,
	}, nil
}

// Close releases the database.
func (s *Server) Close() error { return s.store.Close() }

// Store exposes the data layer for tests and maintenance commands.
func (s *Server) Store() *store.Store { return s.store }

// Hub exposes the realtime hub for tests.
func (s *Server) Hub() *Hub { return s.hub }

// Now returns the server clock.
func (s *Server) Now() time.Time { return s.now() }

// Handler wires every HTTP route, the API and the static web app.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/auth/me", s.handleMe)
	mux.HandleFunc("POST /api/auth/signup", s.handleSignup)
	mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/auth/logout", s.handleLogout)
	mux.HandleFunc("POST /api/auth/password", s.handleChangePassword)
	mux.HandleFunc("PATCH /api/auth/me", s.handleUpdateMe)
	mux.HandleFunc("GET /api/invites/{token}", s.handleGetInvite)
	mux.HandleFunc("POST /api/invites/{token}/accept", s.handleAcceptInvite)

	mux.HandleFunc("GET /api/sync", s.handleSync)
	mux.HandleFunc("POST /api/boards", s.handleCreateBoard)
	mux.HandleFunc("GET /api/boards/{id}", s.handleGetBoard)
	mux.HandleFunc("PUT /api/boards/{id}", s.handleUpdateBoard)
	mux.HandleFunc("DELETE /api/boards/{id}", s.handleDeleteBoard)
	mux.HandleFunc("PUT /api/workspace", s.handleUpdateWorkspace)
	mux.HandleFunc("POST /api/presence", s.handlePresence)
	mux.HandleFunc("GET /api/events", s.handleEvents)
	mux.HandleFunc("GET /api/notifications", s.handleListNotifications)
	mux.HandleFunc("POST /api/notifications/read-all", s.handleReadAllNotifications)
	mux.HandleFunc("POST /api/notifications/{id}/read", s.handleReadNotification)

	mux.HandleFunc("GET /api/admin/overview", s.handleAdminOverview)
	mux.HandleFunc("POST /api/admin/members", s.handleAdminCreateMember)
	mux.HandleFunc("PATCH /api/admin/members/{id}", s.handleAdminUpdateMember)
	mux.HandleFunc("DELETE /api/admin/members/{id}", s.handleAdminDeleteMember)
	mux.HandleFunc("POST /api/admin/invites", s.handleAdminCreateInvite)
	mux.HandleFunc("DELETE /api/admin/invites/{token}", s.handleAdminDeleteInvite)
	mux.HandleFunc("PUT /api/admin/settings", s.handleAdminUpdateSettings)
	mux.HandleFunc("GET /api/admin/backup", s.handleAdminBackup)
	mux.HandleFunc("POST /api/admin/restore", s.handleAdminRestore)
	mux.HandleFunc("POST /api/admin/backups/run", s.handleAdminRunBackup)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "API route not found.")
	})
	mux.HandleFunc("/api", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "API route not found.")
	})
	mux.HandleFunc("/", s.handleStatic)

	return securityHeaders(mux)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		w.Header().Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// ---------- JSON helpers ----------

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func writeErr(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func readJSONLimit(w http.ResponseWriter, r *http.Request, dst any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeErr(w, http.StatusRequestEntityTooLarge, "That file is too large for this server.")
			return false
		}
		if errors.Is(err, io.EOF) {
			writeErr(w, http.StatusBadRequest, "The request body is empty.")
			return false
		}
		writeErr(w, http.StatusBadRequest, "The request body is not valid JSON.")
		return false
	}
	return true
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	return readJSONLimit(w, r, dst, 24<<20)
}

// ---------- auth helpers ----------

type UserView struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	IsAdmin     bool   `json:"isAdmin"`
}

func userView(u *store.User) UserView {
	return UserView{ID: u.ID, Email: u.Email, DisplayName: u.DisplayName, IsAdmin: u.IsAdmin}
}

type ServerInfo struct {
	Name       string `json:"name"`
	SignupOpen bool   `json:"signupOpen"`
	NeedsSetup bool   `json:"needsSetup"`
	Version    string `json:"version"`
	Team       bool   `json:"team"`
}

func (s *Server) serverInfo(ctx context.Context) ServerInfo {
	name, _ := s.store.GetSetting(ctx, settingServerName)
	if strings.TrimSpace(name) == "" {
		name = "Kando team server"
	}
	signupOpen := true
	if raw, _ := s.store.GetSetting(ctx, settingSignupOpen); raw == "closed" || raw == "false" || raw == "0" {
		signupOpen = false
	}
	users, _ := s.store.CountUsers(ctx)
	return ServerInfo{
		Name:       name,
		SignupOpen: signupOpen,
		NeedsSetup: users == 0,
		Version:    s.version,
		Team:       true,
	}
}

func (s *Server) secureCookies(r *http.Request) bool {
	if os.Getenv("KANDO_SECURE_COOKIES") == "1" {
		return true
	}
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func (s *Server) setSessionCookie(w http.ResponseWriter, r *http.Request, userID string) (string, error) {
	token, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	now := s.now()
	hash := auth.HashToken(token)
	if err := s.store.CreateSession(r.Context(), hash, userID, store.FormatTime(now), store.FormatTime(now.Add(auth.SessionTTL))); err != nil {
		return "", err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookies(r),
		Expires:  now.Add(auth.SessionTTL),
	})
	return hash, nil
}

func (s *Server) clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookies(r),
		MaxAge:   -1,
	})
}

func (s *Server) sessionFromRequest(r *http.Request) (*store.User, string, bool) {
	token := ""
	if c, err := r.Cookie(cookieName); err == nil {
		token = c.Value
	}
	if token == "" {
		if header := r.Header.Get("Authorization"); strings.HasPrefix(header, "Bearer ") {
			token = strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		}
	}
	if token == "" {
		return nil, "", false
	}
	hash := auth.HashToken(token)
	now := s.now()
	user, err := s.store.SessionUser(r.Context(), hash, store.FormatTime(now))
	if err != nil || user.Disabled {
		return nil, "", false
	}
	if user.LastSeenAt < store.FormatTime(now.Add(-time.Minute)) {
		at := store.FormatTime(now)
		_ = s.store.TouchSeen(r.Context(), user.ID, at)
		user.LastSeenAt = at
	}
	return user, hash, true
}

func (s *Server) requireUser(w http.ResponseWriter, r *http.Request) (*store.User, string, bool) {
	user, hash, ok := s.sessionFromRequest(r)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "Please sign in to continue.")
		return nil, "", false
	}
	return user, hash, true
}

func (s *Server) requireMembership(w http.ResponseWriter, r *http.Request, user *store.User) (*store.Membership, bool) {
	m, err := s.store.GetMembership(r.Context(), WorkspaceID, user.ID)
	if err != nil {
		writeErr(w, http.StatusForbidden, "Your account is not part of this workspace.")
		return nil, false
	}
	return m, true
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) (*store.User, *store.Membership, string, bool) {
	user, hash, ok := s.requireUser(w, r)
	if !ok {
		return nil, nil, "", false
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return nil, nil, "", false
	}
	if m.Role != "Admin" {
		writeErr(w, http.StatusForbidden, "Only a workspace Admin can do this.")
		return nil, nil, "", false
	}
	return user, m, hash, true
}

// ---------- workspace ----------

// WorkspaceMember is a workspace member built from accounts and memberships.
type WorkspaceMember struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Color    string `json:"color"`
	Initials string `json:"initials"`
	Email    string `json:"email"`
	Role     string `json:"role"`
}

// Workspace mirrors the local Kando workspace shape.
type Workspace struct {
	ID                string            `json:"id"`
	Name              string            `json:"name"`
	Description       string            `json:"description"`
	DefaultBackground string            `json:"defaultBackground"`
	Members           []WorkspaceMember `json:"members"`
	Collections       []json.RawMessage `json:"collections"`
	Archived          bool              `json:"archived"`
	ArchivedAt        *string           `json:"archivedAt"`
	CreatedAt         string            `json:"createdAt"`
	UpdatedAt         string            `json:"updatedAt"`
}

var memberColors = []string{
	"#2F6B55", "#C65D3B", "#4C6FA8", "#8A5FA8", "#B07D2B", "#3D7F8C", "#A34A63", "#5F7A3D",
}

func colorForUser(id string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(id))
	return memberColors[int(h.Sum32())%len(memberColors)]
}

func initialsFor(name string) string {
	fields := strings.Fields(name)
	if len(fields) == 0 {
		return "?"
	}
	if len(fields) == 1 {
		r := []rune(fields[0])
		if len(r) >= 2 {
			return strings.ToUpper(string(r[:2]))
		}
		return strings.ToUpper(string(r))
	}
	r1 := []rune(fields[0])
	r2 := []rune(fields[1])
	return strings.ToUpper(string(r1[0]) + string(r2[0]))
}

func (s *Server) ensureWorkspace(ctx context.Context, now time.Time) error {
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	_, err := s.store.GetWorkspace(ctx, WorkspaceID)
	if err == nil {
		return nil
	}
	if !errors.Is(err, store.ErrNotFound) {
		return err
	}
	ts := store.FormatTime(now)
	ws := Workspace{
		ID:                WorkspaceID,
		Name:              "Team workspace",
		Description:       "Shared boards for your team.",
		DefaultBackground: "sunset",
		Members:           []WorkspaceMember{},
		Collections:       []json.RawMessage{},
		CreatedAt:         ts,
		UpdatedAt:         ts,
	}
	data, err := json.Marshal(ws)
	if err != nil {
		return err
	}
	return s.store.UpsertWorkspace(ctx, WorkspaceID, string(data), ts)
}

// loadWorkspace reads the workspace and rebuilds its members from accounts.
func (s *Server) loadWorkspace(ctx context.Context) (*Workspace, error) {
	rec, err := s.store.GetWorkspace(ctx, WorkspaceID)
	if err != nil {
		return nil, err
	}
	var ws Workspace
	if err := json.Unmarshal([]byte(rec.Data), &ws); err != nil {
		return nil, fmt.Errorf("workspace data is damaged: %w", err)
	}
	if ws.ID == "" {
		ws.ID = WorkspaceID
	}
	if ws.Collections == nil {
		ws.Collections = []json.RawMessage{}
	}
	if ws.DefaultBackground == "" {
		ws.DefaultBackground = "sunset"
	}
	members, err := s.store.ListMemberships(ctx, WorkspaceID)
	if err != nil {
		return nil, err
	}
	ws.Members = make([]WorkspaceMember, 0, len(members))
	for _, m := range members {
		if m.Disabled {
			continue
		}
		ws.Members = append(ws.Members, WorkspaceMember{
			ID:       m.UserID,
			Name:     m.DisplayName,
			Color:    colorForUser(m.UserID),
			Initials: initialsFor(m.DisplayName),
			Email:    m.Email,
			Role:     m.Role,
		})
	}
	return &ws, nil
}

// ---------- board metadata & permissions ----------

type boardMeta struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	Title       string `json:"title"`
	Visibility  string `json:"visibility"`
	Permissions struct {
		Roles map[string]string `json:"roles"`
	} `json:"permissions"`
}

func parseBoardMeta(raw []byte) (boardMeta, error) {
	var meta boardMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return meta, err
	}
	if meta.Permissions.Roles == nil {
		meta.Permissions.Roles = map[string]string{}
	}
	if meta.Visibility == "" {
		meta.Visibility = "workspace"
	}
	return meta, nil
}

func mapWorkspaceRole(role string) string {
	switch role {
	case "Admin":
		return "admin"
	case "Observer":
		return "observer"
	case "Guest":
		return "guest"
	default:
		return "member"
	}
}

func validBoardRole(role string) bool {
	switch role {
	case "admin", "member", "observer", "guest":
		return true
	}
	return false
}

// effectiveBoardRole returns the board role for a workspace member.
func effectiveBoardRole(wsRole string, meta boardMeta, userID string) (string, bool) {
	if wsRole == "Admin" {
		return "admin", true
	}
	if role, ok := meta.Permissions.Roles[userID]; ok && validBoardRole(role) {
		return role, true
	}
	if meta.Visibility == "private" {
		return "", false
	}
	return mapWorkspaceRole(wsRole), true
}

func canReadBoard(wsRole string, meta boardMeta, userID string) bool {
	_, ok := effectiveBoardRole(wsRole, meta, userID)
	return ok
}

func canWriteBoard(wsRole string, meta boardMeta, userID string) bool {
	if wsRole == "Admin" {
		return true
	}
	if wsRole != "Member" {
		return false
	}
	role, ok := effectiveBoardRole(wsRole, meta, userID)
	return ok && (role == "admin" || role == "member")
}

// ---------- sync state ----------

type StateSettings struct {
	DisplayName    string            `json:"displayName"`
	Appearance     map[string]string `json:"appearance"`
	ViewAsMemberID *string           `json:"viewAsMemberId"`
}

type StateOut struct {
	Version           int               `json:"version"`
	Workspaces        []Workspace       `json:"workspaces"`
	ActiveWorkspaceID string            `json:"activeWorkspaceId"`
	RecentBoardIDs    []string          `json:"recentBoardIds"`
	Boards            []json.RawMessage `json:"boards"`
	Settings          StateSettings     `json:"settings"`
	UpdatedAt         string            `json:"updatedAt"`
}

type SyncResponse struct {
	Authenticated bool                   `json:"authenticated"`
	User          UserView               `json:"user"`
	Role          string                 `json:"role"`
	Server        ServerInfo             `json:"server"`
	State         StateOut               `json:"state"`
	Revisions     map[string]int         `json:"revisions"`
	Unread        int                    `json:"unread"`
	Entitlements  licensing.Entitlements `json:"entitlements"`
	Presence      []PresenceView         `json:"presence"`
	ServerTime    string                 `json:"serverTime"`
}

func (s *Server) buildState(ctx context.Context, user *store.User, role string) (StateOut, map[string]int, error) {
	ws, err := s.loadWorkspace(ctx)
	if err != nil {
		return StateOut{}, nil, err
	}
	recs, err := s.store.ListBoards(ctx, WorkspaceID)
	if err != nil {
		return StateOut{}, nil, err
	}
	revisions := map[string]int{}
	boards := []json.RawMessage{}
	for _, rec := range recs {
		meta, err := parseBoardMeta([]byte(rec.Data))
		if err != nil {
			continue
		}
		if !canReadBoard(role, meta, user.ID) {
			continue
		}
		boards = append(boards, json.RawMessage(rec.Data))
		revisions[rec.ID] = rec.Revision
	}
	state := StateOut{
		Version:           5,
		Workspaces:        []Workspace{*ws},
		ActiveWorkspaceID: WorkspaceID,
		RecentBoardIDs:    []string{},
		Boards:            boards,
		Settings: StateSettings{
			DisplayName:    user.DisplayName,
			Appearance:     map[string]string{"theme": "light", "density": "comfortable"},
			ViewAsMemberID: nil,
		},
		UpdatedAt: store.FormatTime(s.now()),
	}
	return state, revisions, nil
}

func (s *Server) entitlements(ctx context.Context) (licensing.Entitlements, error) {
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	active, err := s.store.CountActiveSeats(ctx, cutoff)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	key, err := s.store.GetSetting(ctx, settingLicenseKey)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	info := licensing.Verify(key, now)
	return licensing.Compute(active, info, now), nil
}

// isActiveWithinWindow reports whether a user counts as active right now.
func isActiveWithinWindow(u *store.User, cutoff string) bool {
	return (u.LastLoginAt != "" && u.LastLoginAt >= cutoff) || (u.LastSeenAt != "" && u.LastSeenAt >= cutoff)
}

// canUserBecomeActive checks the seat limit for an account that is about to
// sign in. Existing active users, Admins and Guests always get in so a server
// that is over its limit stays repairable and data stays readable.
func (s *Server) canUserBecomeActive(ctx context.Context, u *store.User, role string) (bool, string) {
	if u.IsAdmin || role == "Admin" || role == "Guest" {
		return true, ""
	}
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	if isActiveWithinWindow(u, cutoff) {
		return true, ""
	}
	ent, err := s.entitlements(ctx)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This server is over its user limit (%d active users, limit %d). Boards stay readable. Ask an Admin to remove users or add a license key with more seats.",
			ent.ActiveUsers, ent.Limit,
		)
	}
	return true, ""
}

// canCreateSeatUser checks whether a new non-guest user fits under the limit.
func (s *Server) canCreateSeatUser(ctx context.Context, role string) (bool, string) {
	if role == "Guest" {
		return true, ""
	}
	ent, err := s.entitlements(ctx)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This server has reached its limit of %d active users. Add a license key for more seats, or remove an active user first. Boards stay readable.",
			ent.Limit,
		)
	}
	return true, ""
}

// ---------- public handlers ----------

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	info := s.serverInfo(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"name":       info.Name,
		"signupOpen": info.SignupOpen,
		"needsSetup": info.NeedsSetup,
		"version":    info.Version,
		"team":       true,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.sessionFromRequest(r)
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfo(r.Context()),
		})
		return
	}
	m, err := s.store.GetMembership(r.Context(), WorkspaceID, user.ID)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfo(r.Context()),
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"user":          userView(user),
		"role":          m.Role,
		"server":        s.serverInfo(r.Context()),
	})
}

func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	state, revisions, err := s.buildState(ctx, user, m.Role)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	ent, err := s.entitlements(ctx)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check the server limits.")
		return
	}
	unread, _ := s.store.UnreadCount(ctx, user.ID)
	writeJSON(w, http.StatusOK, SyncResponse{
		Authenticated: true,
		User:          userView(user),
		Role:          m.Role,
		Server:        s.serverInfo(ctx),
		State:         state,
		Revisions:     revisions,
		Unread:        unread,
		Entitlements:  ent,
		Presence:      s.hub.Presence(WorkspaceID, s.now()),
		ServerTime:    store.FormatTime(s.now()),
	})
}

// validateDisplayName returns a trimmed name or a plain-word error.
func validateDisplayName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", "Enter a display name."
	}
	if utf8.RuneCountInString(name) > 60 {
		return "", "Use 60 characters or fewer for the display name."
	}
	return name, ""
}

// ---------- startup maintenance ----------

// RunDailyBackup writes today's automatic backup if it is missing.
func (s *Server) RunDailyBackup(ctx context.Context) (string, error) {
	return s.store.WriteDailyBackup(ctx, s.now())
}

// StartBackground runs daily backups and presence cleanup until ctx is done.
func (s *Server) StartBackground(ctx context.Context) {
	_, _ = s.RunDailyBackup(ctx)
	go func() {
		backupTicker := time.NewTicker(6 * time.Hour)
		presenceTicker := time.NewTicker(10 * time.Second)
		cleanTicker := time.NewTicker(time.Hour)
		defer backupTicker.Stop()
		defer presenceTicker.Stop()
		defer cleanTicker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-backupTicker.C:
				_, _ = s.RunDailyBackup(ctx)
			case <-presenceTicker.C:
				s.cleanupPresence()
			case <-cleanTicker.C:
				_ = s.store.PurgeExpiredSessions(ctx, store.FormatTime(s.now()))
			}
		}
	}()
}

func (s *Server) cleanupPresence() {
	changed := s.hub.CleanupPresence(s.now())
	for _, wsID := range changed {
		s.broadcastPresence(wsID)
	}
}

func (s *Server) broadcastPresence(workspaceID string) {
	users := s.hub.Presence(workspaceID, s.now())
	s.hub.Broadcast(workspaceID, Event{Type: "presence", Data: map[string]any{"users": users}}, nil)
}

// RestoreFromFile loads a backup file into the data folder. Used by the CLI.
func RestoreFromFile(ctx context.Context, dataDir, file string) error {
	raw, err := os.ReadFile(file)
	if err != nil {
		return fmt.Errorf("read backup: %w", err)
	}
	var b store.Backup
	if err := json.Unmarshal(raw, &b); err != nil {
		return fmt.Errorf("The file is not valid JSON.")
	}
	st, err := store.Open(dataDir)
	if err != nil {
		return err
	}
	defer st.Close()
	return st.RestoreBackup(ctx, &b)
}
