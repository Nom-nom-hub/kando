package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"net/http"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/licensing"
	"kando/internal/store"
)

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

// ensureWorkspace creates the single self-hosted workspace if it is missing.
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

// createWorkspace makes a new customer workspace on a hosted server.
func (s *Server) createWorkspace(ctx context.Context, name, description string, now time.Time) (string, error) {
	id, err := auth.NewID("ws")
	if err != nil {
		return "", err
	}
	ts := store.FormatTime(now)
	ws := Workspace{
		ID:                id,
		Name:              name,
		Description:       description,
		DefaultBackground: "sunset",
		Members:           []WorkspaceMember{},
		Collections:       []json.RawMessage{},
		CreatedAt:         ts,
		UpdatedAt:         ts,
	}
	data, err := json.Marshal(ws)
	if err != nil {
		return "", err
	}
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	if err := s.store.UpsertWorkspace(ctx, id, string(data), ts); err != nil {
		return "", err
	}
	if err := s.store.SaveWorkspacePlan(ctx, &store.WorkspacePlan{
		WorkspaceID: id, Plan: "free", Status: "active", UpdatedAt: ts,
	}); err != nil {
		return "", err
	}
	return id, nil
}

type createWorkspaceRequest struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

// handleCreateWorkspace creates a new workspace owned by the signed-in user.
// It starts empty, with the caller as its Admin, and never changes the
// workspace the caller came from.
func (s *Server) handleCreateWorkspace(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	var req createWorkspaceRequest
	if !readJSON(w, r, &req) {
		return
	}
	name, msg := validateWorkspaceName(req.Name)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	description := strings.TrimSpace(req.Description)
	now := s.now()
	ts := store.FormatTime(now)
	wsID, err := s.createWorkspace(r.Context(), name, description, now)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the workspace.")
		return
	}
	if err := s.store.AddMembership(r.Context(), wsID, user.ID, "Admin", ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add you to the new workspace.")
		return
	}
	ws, err := s.loadWorkspace(r.Context(), wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the new workspace.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"workspace": ws, "role": "Admin"})
}

// loadWorkspace reads one workspace and rebuilds its members from accounts.
func (s *Server) loadWorkspace(ctx context.Context, workspaceID string) (*Workspace, error) {
	rec, err := s.store.GetWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	var ws Workspace
	if err := json.Unmarshal([]byte(rec.Data), &ws); err != nil {
		return nil, fmt.Errorf("workspace data is damaged: %w", err)
	}
	if ws.ID == "" {
		ws.ID = workspaceID
	}
	if ws.Collections == nil {
		ws.Collections = []json.RawMessage{}
	}
	if ws.DefaultBackground == "" {
		ws.DefaultBackground = "sunset"
	}
	members, err := s.store.ListMemberships(ctx, workspaceID)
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
