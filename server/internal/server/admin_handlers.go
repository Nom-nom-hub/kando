package server

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/licensing"
	"kando/internal/store"
)

type adminMemberView struct {
	ID          string `json:"id"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Role        string `json:"role"`
	Disabled    bool   `json:"disabled"`
	Active      bool   `json:"active"`
	Online      bool   `json:"online"`
	CreatedAt   string `json:"createdAt"`
	LastLoginAt string `json:"lastLoginAt"`
	LastSeenAt  string `json:"lastSeenAt"`
}

type adminInviteView struct {
	Token       string `json:"token"`
	Email       string `json:"email"`
	Role        string `json:"role"`
	CreatedAt   string `json:"createdAt"`
	ExpiresAt   string `json:"expiresAt"`
	Path        string `json:"path"`
	InvitedByID string `json:"invitedById"`
}

type adminBackupView struct {
	Name       string `json:"name"`
	Size       int64  `json:"size"`
	ModifiedAt string `json:"modifiedAt"`
}

type adminOverview struct {
	Server       ServerInfo             `json:"server"`
	Settings     map[string]any         `json:"settings"`
	Members      []adminMemberView      `json:"members"`
	Invites      []adminInviteView      `json:"invites"`
	Entitlements licensing.Entitlements `json:"entitlements"`
	License      map[string]any         `json:"license"`
	Backups      []adminBackupView      `json:"backups"`
	You          map[string]string      `json:"you"`
	Hosted       bool                   `json:"hosted"`
	Workspace    WorkspaceRef           `json:"workspace"`
}

func (s *Server) memberView(ctx context.Context, m store.Membership, online map[string]bool) adminMemberView {
	cutoff := store.FormatTime(s.now().AddDate(0, 0, -licensing.ActiveWindowDays))
	active := !m.Disabled && m.Role != "Guest" &&
		((m.LastLoginAt != "" && m.LastLoginAt >= cutoff) || (m.LastSeenAt != "" && m.LastSeenAt >= cutoff))
	return adminMemberView{
		ID:          m.UserID,
		Email:       m.Email,
		DisplayName: m.DisplayName,
		Role:        m.Role,
		Disabled:    m.Disabled,
		Active:      active,
		Online:      online[m.UserID],
		CreatedAt:   m.CreatedAt,
		LastLoginAt: m.LastLoginAt,
		LastSeenAt:  m.LastSeenAt,
	}
}

func (s *Server) backupDirFor(workspaceID string) string {
	if s.IsHosted() {
		return s.store.WorkspaceBackupDir(workspaceID)
	}
	return s.store.BackupDir()
}

func (s *Server) adminOverview(ctx context.Context, workspaceID string) (*adminOverview, error) {
	now := s.now()
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	info := s.serverInfo(ctx)
	memberships, err := s.store.ListMemberships(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	online := s.hub.OnlineUserIDs(workspaceID)
	members := make([]adminMemberView, 0, len(memberships))
	for _, m := range memberships {
		members = append(members, s.memberView(ctx, m, online))
	}
	invites, err := s.store.ListInvitations(ctx, workspaceID, store.FormatTime(now))
	if err != nil {
		return nil, err
	}
	inviteViews := make([]adminInviteView, 0, len(invites))
	for _, inv := range invites {
		inviteViews = append(inviteViews, adminInviteView{
			Token:       inv.Token,
			Email:       inv.Email,
			Role:        inv.Role,
			CreatedAt:   inv.CreatedAt,
			ExpiresAt:   inv.ExpiresAt,
			Path:        "/invite/" + inv.Token,
			InvitedByID: inv.InvitedBy,
		})
	}
	backups := []adminBackupView{}
	dir := s.backupDirFor(workspaceID)
	if names, err := store.BackupFiles(dir); err == nil {
		for _, name := range names {
			stat, statErr := os.Stat(filepath.Join(dir, name))
			if statErr != nil {
				continue
			}
			backups = append(backups, adminBackupView{
				Name:       name,
				Size:       stat.Size(),
				ModifiedAt: stat.ModTime().UTC().Format(time.RFC3339),
			})
		}
	}
	wsRef := s.workspaceRef(ctx, workspaceID)
	settings := map[string]any{"serverName": info.Name, "signupOpen": info.SignupOpen}
	if s.IsHosted() {
		wsRef = &WorkspaceRef{ID: workspaceID, Name: info.Name}
		if ws, err := s.loadWorkspace(ctx, workspaceID); err == nil {
			wsRef.Name = ws.Name
			settings = map[string]any{"workspaceName": ws.Name, "signupOpen": info.SignupOpen, "signupMode": info.SignupMode}
		}
	}
	license := map[string]any{"key": "", "info": licensing.LicenseInfo{}}
	if !s.IsHosted() {
		key, _ := s.store.GetSetting(ctx, settingLicenseKey)
		license = map[string]any{"key": key, "info": licensing.Verify(key, now)}
	}
	view := &adminOverview{
		Server:       info,
		Settings:     settings,
		Members:      members,
		Invites:      inviteViews,
		Entitlements: ent,
		License:      license,
		Backups:      backups,
		You:          map[string]string{"id": ""},
		Hosted:       s.IsHosted(),
	}
	if wsRef != nil {
		view.Workspace = *wsRef
	}
	return view, nil
}

func (s *Server) handleAdminOverview(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ov, err := s.adminOverview(r.Context(), m.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the admin overview.")
		return
	}
	ov.Server = s.serverInfoFor(r)
	ov.You = map[string]string{"id": user.ID}
	writeJSON(w, http.StatusOK, ov)
}

func (s *Server) reloadWorkspace(workspaceID, reason string) {
	s.hub.Broadcast(workspaceID, Event{Type: "reload", Data: map[string]string{"reason": reason}}, nil)
}

type createMemberRequest struct {
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Password    string `json:"password"`
	Role        string `json:"role"`
}

func (s *Server) handleAdminCreateMember(w http.ResponseWriter, r *http.Request) {
	admin, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req createMemberRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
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
	if req.Role == "" {
		req.Role = "Member"
	}
	if !validRole(req.Role) {
		writeErr(w, http.StatusBadRequest, "Pick a role: Admin, Member, Observer or Guest.")
		return
	}
	if err := auth.ValidatePassword(req.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if ok, limitMsg := s.canCreateSeatUser(ctx, wsID, req.Role); !ok {
		writeErr(w, http.StatusForbidden, limitMsg)
		return
	}
	if existing, err := s.store.GetUserByEmail(ctx, email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists.")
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
	if !s.IsHosted() {
		if err := s.ensureWorkspace(ctx, now); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not prepare the workspace.")
			return
		}
	}
	u := &store.User{
		ID:           id,
		Email:        email,
		DisplayName:  name,
		PasswordHash: hash,
		IsAdmin:      req.Role == "Admin",
		CreatedAt:    ts,
	}
	if err := s.store.CreateUser(ctx, u); err != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists.")
		return
	}
	if err := s.store.AddMembership(ctx, wsID, id, req.Role, ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add the account to the workspace.")
		return
	}
	if s.IsHosted() {
		wsName := wsID
		if ws, err := s.loadWorkspace(ctx, wsID); err == nil {
			wsName = ws.Name
		}
		s.sendEmail(ctx, wsID, u.Email, "welcome", map[string]string{
			"Name": u.DisplayName, "Workspace": wsName, "Plan": "Free", "Link": s.emailLink("/"),
		})
	}
	s.reloadWorkspace(wsID, "member-added")
	member, _ := s.store.GetMembership(ctx, wsID, id)
	view := s.memberView(ctx, *member, s.hub.OnlineUserIDs(wsID))
	_ = admin
	writeJSON(w, http.StatusCreated, map[string]any{"member": view})
}

type updateMemberRequest struct {
	Role     *string `json:"role"`
	Disabled *bool   `json:"disabled"`
}

func (s *Server) handleAdminUpdateMember(w http.ResponseWriter, r *http.Request) {
	admin, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req updateMemberRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	targetID := r.PathValue("id")
	target, err := s.store.GetMembership(ctx, wsID, targetID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "Member not found.")
		return
	}
	memberships, err := s.store.ListMemberships(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load members.")
		return
	}
	admins := 0
	for _, mm := range memberships {
		if mm.Role == "Admin" && !mm.Disabled {
			admins++
		}
	}
	newRole := target.Role
	newDisabled := target.Disabled
	if req.Role != nil {
		if !validRole(*req.Role) {
			writeErr(w, http.StatusBadRequest, "Pick a role: Admin, Member, Observer or Guest.")
			return
		}
		newRole = *req.Role
	}
	if req.Disabled != nil {
		newDisabled = *req.Disabled
	}
	if targetID == admin.ID {
		if newRole != "Admin" {
			writeErr(w, http.StatusBadRequest, "You cannot remove your own Admin role. Ask another Admin to do it.")
			return
		}
		if newDisabled {
			writeErr(w, http.StatusBadRequest, "You cannot deactivate your own account.")
			return
		}
	}
	if target.Role == "Admin" && !target.Disabled && (newRole != "Admin" || newDisabled) && admins <= 1 {
		writeErr(w, http.StatusBadRequest, "A workspace needs at least one active Admin.")
		return
	}
	currentlyCounts := !target.Disabled && target.Role != "Guest"
	willCount := !newDisabled && newRole != "Guest"
	if !currentlyCounts && willCount {
		if ok, limitMsg := s.canCreateSeatUser(ctx, wsID, newRole); !ok {
			writeErr(w, http.StatusForbidden, limitMsg)
			return
		}
	}
	if newRole != target.Role {
		if err := s.store.UpdateMembershipRole(ctx, wsID, targetID, newRole); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not update the role.")
			return
		}
		_ = s.store.SetUserAdmin(ctx, targetID, newRole == "Admin")
	}
	if newDisabled != target.Disabled {
		if err := s.store.SetUserDisabled(ctx, targetID, newDisabled); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not update the account.")
			return
		}
		if newDisabled {
			_ = s.store.DeleteSessionsForUser(ctx, targetID, "")
			s.hub.ClearPresence(wsID, targetID)
			s.hub.Broadcast(wsID, Event{Type: "reload", Data: map[string]string{"reason": "account-deactivated"}}, map[string]bool{targetID: true})
		}
	}
	if newDisabled && !target.Disabled {
		s.broadcastPresence(wsID)
	}
	s.reloadWorkspace(wsID, "member-updated")
	updated, err := s.store.GetMembership(ctx, wsID, targetID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the member.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"member": s.memberView(ctx, *updated, s.hub.OnlineUserIDs(wsID))})
}

func (s *Server) handleAdminDeleteMember(w http.ResponseWriter, r *http.Request) {
	admin, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	targetID := r.PathValue("id")
	if targetID == admin.ID {
		writeErr(w, http.StatusBadRequest, "You cannot remove your own account. Ask another Admin to do it.")
		return
	}
	target, err := s.store.GetMembership(ctx, wsID, targetID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "Member not found.")
		return
	}
	if target.Role == "Admin" && !target.Disabled {
		memberships, _ := s.store.ListMemberships(ctx, wsID)
		admins := 0
		for _, mm := range memberships {
			if mm.Role == "Admin" && !mm.Disabled {
				admins++
			}
		}
		if admins <= 1 {
			writeErr(w, http.StatusBadRequest, "A workspace needs at least one active Admin.")
			return
		}
	}
	if err := s.store.DeleteMembership(ctx, wsID, targetID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not remove the member.")
		return
	}
	_ = s.store.DeleteSessionsForUser(ctx, targetID, "")
	if s.IsHosted() {
		// Hosted accounts belong to one workspace; remove the account row too.
		_ = s.store.DeleteUser(ctx, targetID)
	} else {
		_ = s.store.DeleteUser(ctx, targetID)
	}
	s.hub.ClearPresence(wsID, targetID)
	s.hub.Broadcast(wsID, Event{Type: "reload", Data: map[string]string{"reason": "member-removed"}}, map[string]bool{targetID: true})
	s.reloadWorkspace(wsID, "member-removed")
	s.broadcastPresence(wsID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type createInviteRequest struct {
	Email string `json:"email"`
	Role  string `json:"role"`
}

func (s *Server) handleAdminCreateInvite(w http.ResponseWriter, r *http.Request) {
	admin, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req createInviteRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	email := auth.NormalizeEmail(req.Email)
	if email != "" && !auth.ValidEmail(email) {
		writeErr(w, http.StatusBadRequest, "Enter a valid email address, or leave it empty for a link anyone can use once.")
		return
	}
	if req.Role == "" {
		req.Role = "Member"
	}
	if !validRole(req.Role) {
		writeErr(w, http.StatusBadRequest, "Pick a role: Admin, Member, Observer or Guest.")
		return
	}
	if ok, limitMsg := s.canCreateSeatUser(ctx, wsID, req.Role); !ok {
		writeErr(w, http.StatusForbidden, limitMsg)
		return
	}
	token, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the invite.")
		return
	}
	now := s.now()
	inv := &store.Invitation{
		Token:       token,
		WorkspaceID: wsID,
		Email:       email,
		Role:        req.Role,
		InvitedBy:   admin.ID,
		CreatedAt:   store.FormatTime(now),
		ExpiresAt:   store.FormatTime(now.Add(7 * 24 * time.Hour)),
	}
	if err := s.store.CreateInvitation(ctx, inv); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the invite.")
		return
	}
	if s.IsHosted() && email != "" {
		wsName := wsID
		if ws, err := s.loadWorkspace(ctx, wsID); err == nil {
			wsName = ws.Name
		}
		s.sendEmail(ctx, wsID, email, "invite", map[string]string{
			"Inviter": admin.DisplayName, "Workspace": wsName, "Role": req.Role, "Link": s.emailLink("/invite/" + token),
		})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"invite": adminInviteView{
		Token:       inv.Token,
		Email:       inv.Email,
		Role:        inv.Role,
		CreatedAt:   inv.CreatedAt,
		ExpiresAt:   inv.ExpiresAt,
		Path:        "/invite/" + inv.Token,
		InvitedByID: inv.InvitedBy,
	}})
}

func (s *Server) handleAdminDeleteInvite(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	token := r.PathValue("token")
	inv, err := s.store.GetInvitation(r.Context(), token)
	if err != nil || inv.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Invite not found.")
		return
	}
	if err := s.store.DeleteInvitation(r.Context(), token, m.WorkspaceID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not revoke the invite.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type adminSettingsRequest struct {
	ServerName *string `json:"serverName"`
	SignupOpen *bool   `json:"signupOpen"`
	LicenseKey *string `json:"licenseKey"`
}

func (s *Server) handleAdminUpdateSettings(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req adminSettingsRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, "Server settings are managed by the Kando operator in hosted mode. Use Plan & billing for your plan.")
		return
	}
	if req.ServerName != nil {
		name := strings.TrimSpace(*req.ServerName)
		if name == "" {
			writeErr(w, http.StatusBadRequest, "Enter a server name.")
			return
		}
		if len([]rune(name)) > 80 {
			writeErr(w, http.StatusBadRequest, "Use 80 characters or fewer for the server name.")
			return
		}
		if err := s.store.SetSetting(ctx, settingServerName, name); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the server name.")
			return
		}
	}
	if req.SignupOpen != nil {
		value := "closed"
		if *req.SignupOpen {
			value = "open"
		}
		if err := s.store.SetSetting(ctx, settingSignupOpen, value); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the sign-up setting.")
			return
		}
	}
	if req.LicenseKey != nil {
		key := strings.TrimSpace(*req.LicenseKey)
		if key != "" {
			info := licensing.Verify(key, s.now())
			if !info.Valid {
				reason := info.Reason
				if reason == "" {
					reason = "This license key is not valid."
				}
				writeErr(w, http.StatusBadRequest, reason)
				return
			}
		}
		if err := s.store.SetSetting(ctx, settingLicenseKey, key); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the license key.")
			return
		}
	}
	s.reloadWorkspace(wsID, "settings-updated")
	ov, err := s.adminOverview(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the settings.")
		return
	}
	ov.Server = s.serverInfoFor(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"server":       ov.Server,
		"settings":     ov.Settings,
		"entitlements": ov.Entitlements,
		"license":      ov.License,
	})
}

func (s *Server) handleAdminBackup(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	now := s.now()
	var backup *store.Backup
	var err error
	if s.IsHosted() {
		backup, err = s.store.ExportWorkspaceBackup(r.Context(), m.WorkspaceID, now)
	} else {
		backup, err = s.store.ExportBackup(r.Context(), now)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the backup.")
		return
	}
	data, err := json.MarshalIndent(backup, "", "  ")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the backup.")
		return
	}
	filename := "kando-backup-" + now.UTC().Format("2006-01-02-150405") + ".json"
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func (s *Server) handleAdminRunBackup(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	var path string
	var err error
	if s.IsHosted() {
		path, err = s.store.WriteWorkspaceDailyBackup(ctx, wsID, s.now())
	} else {
		path, err = s.RunDailyBackup(ctx)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not write the backup.")
		return
	}
	name := filepath.Base(path)
	ov, err := s.adminOverview(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the backups.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"name": name, "backups": ov.Backups})
}

type restoreResponse struct {
	OK         bool           `json:"ok"`
	SignedInAs UserView       `json:"signedInAs"`
	Role       string         `json:"role"`
	Server     ServerInfo     `json:"server"`
	Counts     map[string]int `json:"counts"`
}

func (s *Server) handleAdminRestore(w http.ResponseWriter, r *http.Request) {
	admin, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var backup store.Backup
	if !readJSONLimit(w, r, &backup, 128<<20) {
		return
	}
	if err := store.ValidateBackup(&backup); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	now := s.now()
	if s.IsHosted() {
		if backup.WorkspaceID != "" && backup.WorkspaceID != wsID {
			writeErr(w, http.StatusBadRequest, "This backup belongs to another workspace.")
			return
		}
		found := false
		for _, w := range backup.Workspaces {
			if w.ID == wsID {
				found = true
				break
			}
		}
		if !found {
			writeErr(w, http.StatusBadRequest, "This backup belongs to another workspace.")
			return
		}
	}
	// Keep a safety copy of the current state before replacing it.
	var current *store.Backup
	var exportErr error
	if s.IsHosted() {
		current, exportErr = s.store.ExportWorkspaceBackup(ctx, wsID, now)
	} else {
		current, exportErr = s.store.ExportBackup(ctx, now)
	}
	if exportErr == nil {
		if data, err := json.MarshalIndent(current, "", "  "); err == nil {
			dir := s.backupDirFor(wsID)
			if err := os.MkdirAll(dir, 0o755); err == nil {
				name := "pre-restore-" + now.UTC().Format("2006-01-02-150405") + ".json"
				_ = os.WriteFile(filepath.Join(dir, name), data, 0o600)
			}
		}
	}
	if s.IsHosted() {
		if err := s.store.RestoreWorkspaceBackup(ctx, wsID, &backup); err != nil {
			writeErr(w, http.StatusBadRequest, "The backup could not be restored. The current data was not changed. "+err.Error())
			return
		}
	} else if err := s.store.RestoreBackup(ctx, &backup); err != nil {
		writeErr(w, http.StatusBadRequest, "The backup could not be restored. The current data was not changed.")
		return
	}
	// Pick the account to sign in again: the current admin's email if it
	// exists in the backup, otherwise the first Admin, otherwise the first user.
	var users []store.User
	var err error
	if s.IsHosted() {
		users, err = s.store.ListUsersInWorkspace(ctx, wsID)
	} else {
		users, err = s.store.ListUsers(ctx)
	}
	if err != nil || len(users) == 0 {
		writeErr(w, http.StatusInternalServerError, "The backup was restored, but accounts could not be read.")
		return
	}
	if !s.IsHosted() {
		_ = s.ensureWorkspace(ctx, now)
	}
	var target *store.User
	for i := range users {
		if strings.EqualFold(users[i].Email, admin.Email) {
			target = &users[i]
			break
		}
	}
	if target == nil {
		for i := range users {
			if users[i].IsAdmin && !users[i].Disabled {
				target = &users[i]
				break
			}
		}
	}
	if target == nil {
		target = &users[0]
	}
	if target.Disabled {
		_ = s.store.SetUserDisabled(ctx, target.ID, false)
	}
	mm, err := s.store.GetMembership(ctx, wsID, target.ID)
	if err != nil {
		_ = s.store.AddMembership(ctx, wsID, target.ID, "Admin", store.FormatTime(now))
		_ = s.store.SetUserAdmin(ctx, target.ID, true)
		mm = &store.Membership{Role: "Admin"}
	}
	if mm.Role != "Admin" {
		_ = s.store.UpdateMembershipRole(ctx, wsID, target.ID, "Admin")
		_ = s.store.SetUserAdmin(ctx, target.ID, true)
		mm.Role = "Admin"
	}
	if _, err := s.setSessionCookie(w, r, target.ID); err != nil {
		writeErr(w, http.StatusInternalServerError, "The backup was restored, but a new session could not be started.")
		return
	}
	s.hub.Broadcast(wsID, Event{Type: "reload", Data: map[string]string{"reason": "restored"}}, nil)
	writeJSON(w, http.StatusOK, restoreResponse{
		OK:         true,
		SignedInAs: s.viewUser(target),
		Role:       "Admin",
		Server:     s.serverInfoFor(r),
		Counts: map[string]int{
			"users":   len(backup.Users),
			"boards":  len(backup.Boards),
			"invites": len(backup.Invitations),
		},
	})
}
