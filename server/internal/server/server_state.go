package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"
	"unicode/utf8"

	"kando/internal/licensing"
	"kando/internal/store"
)

func (s *Server) buildState(ctx context.Context, workspaceID string, user *store.User, role string) (StateOut, map[string]int, error) {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return StateOut{}, nil, err
	}
	recs, err := s.store.ListBoards(ctx, workspaceID)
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
	memberships, err := s.store.ListMembershipsForUser(ctx, user.ID)
	if err != nil {
		return StateOut{}, nil, err
	}
	workspaces := make([]Workspace, 0, len(memberships)+1)
	seen := map[string]bool{}
	for _, m := range memberships {
		if seen[m.WorkspaceID] {
			continue
		}
		memberWs, loadErr := s.loadWorkspace(ctx, m.WorkspaceID)
		if loadErr != nil {
			continue
		}
		seen[m.WorkspaceID] = true
		workspaces = append(workspaces, *memberWs)
	}
	if !seen[workspaceID] {
		workspaces = append(workspaces, *ws)
	}
	state := StateOut{
		Version:           5,
		Workspaces:        workspaces,
		ActiveWorkspaceID: workspaceID,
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

// planFor returns the stored plan state and the effective plan table row for a
// workspace. Held in one place so every entitlement check uses the same rule.
func (s *Server) planFor(ctx context.Context, workspaceID string) (*store.WorkspacePlan, licensing.Plan, error) {
	wp, err := s.store.GetWorkspacePlan(ctx, workspaceID)
	if err != nil {
		return nil, licensing.Plan{}, err
	}
	plan, ok := licensing.PlanByID(wp.Plan)
	if !ok {
		plan, _ = licensing.PlanByID("free")
	}
	return wp, plan, nil
}

func (s *Server) entitlements(ctx context.Context, workspaceID string) (licensing.Entitlements, error) {
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	active, err := s.store.CountActiveSeats(ctx, workspaceID, cutoff)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	if s.IsHosted() {
		wp, plan, err := s.planFor(ctx, workspaceID)
		if err != nil {
			return licensing.Entitlements{}, err
		}
		return licensing.ComputePlan(active, plan, wp.Status, now), nil
	}
	if s.ownerPro {
		return licensing.ComputeOwnerPro(active), nil
	}
	key, err := s.store.GetSetting(ctx, settingLicenseKey)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	info := licensing.Verify(key, now)
	return licensing.Compute(active, info, now), nil
}

// entitlementsForUser overlays a hosted user's per-person Pro plan on the
// workspace entitlements. Pro adds features for that person only and never
// raises the workspace active-user cap.
func (s *Server) entitlementsForUser(ctx context.Context, workspaceID, userID string) (licensing.Entitlements, error) {
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return ent, err
	}
	if !s.IsHosted() || userID == "" {
		return licensing.ApplyUserPro(ent, "", ""), nil
	}
	up, err := s.store.GetUserPlan(ctx, userID)
	if err != nil {
		return ent, err
	}
	return licensing.ApplyUserPro(ent, up.Plan, up.Status), nil
}

// isActiveWithinWindow reports whether a user counts as active right now.
func isActiveWithinWindow(u *store.User, cutoff string) bool {
	return (u.LastLoginAt != "" && u.LastLoginAt >= cutoff) || (u.LastSeenAt != "" && u.LastSeenAt >= cutoff)
}

// canUserBecomeActive checks the seat limit for an account that is about to
// sign in. Existing active users, Admins and Guests always get in so a
// workspace that is over its limit stays repairable and data stays readable.
func (s *Server) canUserBecomeActive(ctx context.Context, workspaceID string, u *store.User, role string) (bool, string) {
	if u.IsAdmin || role == "Admin" || role == "Guest" {
		return true, ""
	}
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	if isActiveWithinWindow(u, cutoff) {
		return true, ""
	}
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This workspace is over its user limit (%d active users, limit %d). Boards stay readable. Ask an Admin to remove users or upgrade the plan.",
			ent.ActiveUsers, ent.Limit,
		)
	}
	return true, ""
}

// canCreateSeatUser checks whether a new non-guest user fits under the limit.
func (s *Server) canCreateSeatUser(ctx context.Context, workspaceID, role string) (bool, string) {
	if role == "Guest" {
		return true, ""
	}
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This workspace has reached its limit of %d active users. Upgrade the workspace plan for more active users, or remove an active user first. Boards stay readable.",
			ent.Limit,
		)
	}
	return true, ""
}

// ---------- public handlers ----------

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	info := s.serverInfoFor(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"name":            info.Name,
		"signupOpen":      info.SignupOpen,
		"signupMode":      info.SignupMode,
		"needsSetup":      info.NeedsSetup,
		"version":         info.Version,
		"team":            true,
		"mode":            info.Mode,
		"billingProvider": info.BillingProvider,
		"testMode":        info.TestMode,
		"billingNote":     info.BillingNote,
		"setupComplete":   info.SetupComplete,
		"serverUrl":       info.ServerURL,
		"lanUrls":         info.LanURLs,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.sessionFromRequest(r)
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfoFor(r),
		})
		return
	}
	m, err := s.membershipFor(r.Context(), user)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfoFor(r),
		})
		return
	}
	ent, _ := s.entitlementsForUser(r.Context(), m.WorkspaceID, user.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"user":          s.viewUser(user),
		"role":          m.Role,
		"workspaceId":   m.WorkspaceID,
		"server":        s.serverInfoFor(r),
		"entitlements":  ent,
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
	wsID := m.WorkspaceID
	state, revisions, err := s.buildState(ctx, wsID, user, m.Role)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	ent, err := s.entitlementsForUser(ctx, wsID, user.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check the workspace limits.")
		return
	}
	unread, _ := s.store.UnreadCount(ctx, wsID, user.ID)
	writeJSON(w, http.StatusOK, SyncResponse{
		Authenticated: true,
		User:          s.viewUser(user),
		Role:          m.Role,
		Server:        s.serverInfoFor(r),
		State:         state,
		Revisions:     revisions,
		Unread:        unread,
		Entitlements:  ent,
		Presence:      s.hub.Presence(wsID, s.now()),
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

// validateWorkspaceName returns a trimmed workspace name or a plain-word error.
func validateWorkspaceName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", "Enter a workspace name."
	}
	if utf8.RuneCountInString(name) > 80 {
		return "", "Use 80 characters or fewer for the workspace name."
	}
	return name, ""
}

// ---------- startup maintenance ----------

// RunDailyBackup writes today's automatic backup if it is missing. In hosted
// mode every workspace gets its own folder and file.
func (s *Server) RunDailyBackup(ctx context.Context) (string, error) {
	if !s.IsHosted() {
		return s.store.WriteDailyBackup(ctx, s.now())
	}
	workspaces, err := s.store.ListWorkspaces(ctx)
	if err != nil {
		return "", err
	}
	last := ""
	for _, w := range workspaces {
		path, err := s.store.WriteWorkspaceDailyBackup(ctx, w.ID, s.now())
		if err != nil {
			return "", err
		}
		last = path
	}
	if last == "" {
		last = s.store.BackupDir()
	}
	return last, nil
}

// StartBackground runs daily backups and presence cleanup until ctx is done.
func (s *Server) StartBackground(ctx context.Context) {
	_, _ = s.RunDailyBackup(ctx)
	if !s.IsHosted() {
		go s.runUpdateLoop(ctx)
	}
	go s.runIntegrationLoop(ctx)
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
