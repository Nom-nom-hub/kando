package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

// canUseAutomation checks the plan feature gate for automation rules. Free
// includes basic rules (one basic trigger and one basic action, no
// conditions). Advanced rules need Pro or Team. Existing rules stay readable
// and editable after a downgrade, and no data is deleted.
func (s *Server) canUseAutomation(ctx context.Context, workspaceID, userID string, existingRaw []byte, incoming map[string]any) bool {
	ent, err := s.entitlementsForUser(ctx, workspaceID, userID)
	if err != nil || ent.HasFeature("advanced-automation") {
		return true
	}
	rules := automationRules(incoming)
	if len(rules) == 0 {
		return true
	}
	existingIDs := map[string]bool{}
	if len(existingRaw) > 0 {
		var prev map[string]any
		if err := json.Unmarshal(existingRaw, &prev); err == nil {
			for _, r := range automationRules(prev) {
				if id, _ := r["id"].(string); id != "" {
					existingIDs[id] = true
				}
			}
		}
	}
	for _, rule := range rules {
		id, _ := rule["id"].(string)
		if id != "" && existingIDs[id] {
			continue
		}
		if isAdvancedAutomationRule(rule) {
			return false
		}
	}
	return true
}

func automationRules(board map[string]any) []map[string]any {
	auto, _ := board["automation"].(map[string]any)
	if auto == nil {
		return nil
	}
	raw, _ := auto["rules"].([]any)
	out := make([]map[string]any, 0, len(raw))
	for _, r := range raw {
		if rm, ok := r.(map[string]any); ok {
			out = append(out, rm)
		}
	}
	return out
}

var basicAutomationTriggers = map[string]bool{
	"card_created": true, "card_moved_to_list": true, "label_added": true,
	"member_assigned": true, "checklist_completed": true,
}

var basicAutomationActions = map[string]bool{
	"move_to_list": true, "add_label": true, "assign_member": true,
	"set_priority": true, "add_comment": true, "archive_card": true,
}

// isAdvancedAutomationRule mirrors isAdvancedAutomationRule in the web app.
func isAdvancedAutomationRule(rule map[string]any) bool {
	if conditions, ok := rule["conditions"].([]any); ok && len(conditions) > 0 {
		return true
	}
	actions, ok := rule["actions"].([]any)
	if ok && len(actions) > 1 {
		return true
	}
	trigger, _ := rule["trigger"].(map[string]any)
	if trigger != nil {
		if t, _ := trigger["type"].(string); t != "" && !basicAutomationTriggers[t] {
			return true
		}
	}
	if ok && len(actions) == 1 {
		if action, ok := actions[0].(map[string]any); ok {
			if a, _ := action["type"].(string); a != "" && !basicAutomationActions[a] {
				return true
			}
		}
	}
	return false
}

// handleGetBoard returns one board after checking read access. Boards of
// another workspace are reported as not found.
func (s *Server) handleGetBoard(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	rec, err := s.store.GetBoard(r.Context(), r.PathValue("id"))
	if err != nil || rec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	meta, err := parseBoardMeta([]byte(rec.Data))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	if !canReadBoard(m.Role, meta, user.ID) {
		writeErr(w, http.StatusForbidden, "You do not have access to this board.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"board":     json.RawMessage(rec.Data),
		"revision":  rec.Revision,
		"updatedBy": rec.UpdatedBy,
		"updatedAt": rec.UpdatedAt,
	})
}

type createBoardRequest struct {
	Board json.RawMessage `json:"board"`
}

func (s *Server) handleCreateBoard(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	if m.Role != "Admin" && m.Role != "Member" {
		writeErr(w, http.StatusForbidden, "Observers and Guests cannot create boards.")
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	var req createBoardRequest
	if !readJSON(w, r, &req) {
		return
	}
	var board map[string]any
	if err := json.Unmarshal(req.Board, &board); err != nil || board == nil {
		writeErr(w, http.StatusBadRequest, "The board data is not valid.")
		return
	}
	id, _ := board["id"].(string)
	if id == "" {
		writeErr(w, http.StatusBadRequest, "The board needs an id.")
		return
	}
	title, _ := board["title"].(string)
	if strings.TrimSpace(title) == "" {
		writeErr(w, http.StatusBadRequest, "The board needs a title.")
		return
	}
	if !s.canUseAutomation(ctx, wsID, user.ID, nil, board) {
		writeErr(w, http.StatusForbidden, "Advanced automation needs Pro or Team. Upgrade in Plan & billing to add this rule.")
		return
	}
	if _, err := s.store.ExtractInlineAttachments(ctx, wsID, id, board); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the attachments.")
		return
	}
	if _, err := s.store.GetBoard(ctx, id); err == nil {
		writeErr(w, http.StatusConflict, "A board with this id already exists.")
		return
	} else if !errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusInternalServerError, "Could not check boards.")
		return
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	board["workspaceId"] = wsID
	ensurePermissions(board)
	roles, _ := nestedMap(board, "permissions", "roles")
	if roles != nil {
		if existing, ok := roles[user.ID].(string); !ok || !validBoardRole(existing) {
			roles[user.ID] = "admin"
		}
	}
	normalized, meta, _, err := normalizeBoardWrite(nil, board, user.DisplayName, nowStr)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "The board data is not valid.")
		return
	}
	rec := &store.BoardRecord{
		ID:          id,
		WorkspaceID: wsID,
		Data:        string(normalized),
		Revision:    1,
		UpdatedBy:   user.DisplayName,
		UpdatedAt:   nowStr,
	}
	if err := s.store.InsertBoard(ctx, rec); err != nil {
		writeErr(w, http.StatusConflict, "A board with this id already exists.")
		return
	}
	s.broadcastBoard(ctx, wsID, meta, Event{Type: "board", Data: map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  1,
		"updatedBy": user.DisplayName,
		"userId":    user.ID,
		"updatedAt": nowStr,
	}}, nil)
	writeJSON(w, http.StatusCreated, map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  rec.Revision,
		"updatedBy": user.DisplayName,
	})
}

type updateBoardRequest struct {
	Board        json.RawMessage `json:"board"`
	Changes      json.RawMessage `json:"changes"`
	BaseRevision int             `json:"baseRevision"`
}

func (s *Server) handleUpdateBoard(w http.ResponseWriter, r *http.Request) {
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
	boardID := r.PathValue("id")
	s.boardMu.Lock()
	defer s.boardMu.Unlock()
	existing, err := s.store.GetBoard(ctx, boardID)
	if err != nil || existing.WorkspaceID != wsID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	oldMeta, err := parseBoardMeta([]byte(existing.Data))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	if !canReadBoard(m.Role, oldMeta, user.ID) {
		writeErr(w, http.StatusForbidden, "You do not have access to this board.")
		return
	}
	if !canWriteBoard(m.Role, oldMeta, user.ID) {
		writeErr(w, http.StatusForbidden, "You have view-only access to this board.")
		return
	}
	var req updateBoardRequest
	if !readJSON(w, r, &req) {
		return
	}
	var existingMap map[string]any
	if err := json.Unmarshal([]byte(existing.Data), &existingMap); err != nil || existingMap == nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	effRole, _ := effectiveBoardRole(m.Role, oldMeta, user.ID)
	allowSharing := m.Role == "Admin" || effRole == "admin"

	rawChanges := bytes.TrimSpace(req.Changes)
	hasIncremental := len(rawChanges) > 0 && string(rawChanges) != "null"
	var candidate map[string]any
	var changes *boardChanges
	var conflicts []boardConflict
	changed := false
	stale := false
	previousUpdatedBy := ""

	if hasIncremental {
		changes = &boardChanges{}
		if err := json.Unmarshal(rawChanges, changes); err != nil {
			writeErr(w, http.StatusBadRequest, "The board changes are not valid.")
			return
		}
		candidate = deepCopyMap(existingMap)
		if candidate == nil {
			writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
			return
		}
		if !allowSharing && changes.Board != nil {
			delete(changes.Board, "visibility")
			delete(changes.Board, "permissions")
		}
		changed, conflicts = applyBoardChanges(candidate, changes, nowStr)
		candidate["id"] = boardID
		candidate["workspaceId"] = wsID
		if !allowSharing {
			for _, key := range []string{"visibility", "permissions"} {
				if v, ok := existingMap[key]; ok {
					candidate[key] = v
				} else {
					delete(candidate, key)
				}
			}
		}
		if n, err := s.store.ExtractInlineAttachments(ctx, wsID, boardID, candidate); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the attachments.")
			return
		} else if n > 0 {
			changed = true
		}
		stale = len(conflicts) > 0
		if req.BaseRevision != existing.Revision {
			previousUpdatedBy = existing.UpdatedBy
		}
	} else {
		var incoming map[string]any
		if err := json.Unmarshal(req.Board, &incoming); err != nil || incoming == nil {
			writeErr(w, http.StatusBadRequest, "The board data is not valid.")
			return
		}
		if id, _ := incoming["id"].(string); id != "" && id != boardID {
			writeErr(w, http.StatusBadRequest, "The board id does not match the address.")
			return
		}
		incoming["id"] = boardID
		incoming["workspaceId"] = wsID
		// Only a workspace Admin or a board Admin may change sharing. Keep the
		// stored sharing settings for other writers.
		if !allowSharing {
			if v, ok := existingMap["visibility"]; ok {
				incoming["visibility"] = v
			} else {
				delete(incoming, "visibility")
			}
			if p, ok := existingMap["permissions"]; ok {
				incoming["permissions"] = p
			} else {
				delete(incoming, "permissions")
			}
		}
		if req.BaseRevision > 0 && req.BaseRevision < existing.Revision {
			if snapshot, snapErr := s.store.GetBoardRevision(ctx, boardID, req.BaseRevision); snapErr == nil {
				var baseBoard map[string]any
				if json.Unmarshal([]byte(snapshot), &baseBoard) == nil && baseBoard != nil {
					changes = computeBoardChanges(baseBoard, incoming)
					candidate = deepCopyMap(existingMap)
					if candidate != nil {
						changed, conflicts = applyBoardChanges(candidate, changes, nowStr)
						candidate["id"] = boardID
						candidate["workspaceId"] = wsID
						if !allowSharing {
							for _, key := range []string{"visibility", "permissions"} {
								if v, ok := existingMap[key]; ok {
									candidate[key] = v
								} else {
									delete(candidate, key)
								}
							}
						}
						if n, err := s.store.ExtractInlineAttachments(ctx, wsID, boardID, candidate); err != nil {
							writeErr(w, http.StatusInternalServerError, "Could not save the attachments.")
							return
						} else if n > 0 {
							changed = true
						}
						stale = len(conflicts) > 0
						previousUpdatedBy = existing.UpdatedBy
					}
				}
			}
		}
		if candidate == nil {
			candidate = incoming
			if _, err := s.store.ExtractInlineAttachments(ctx, wsID, boardID, candidate); err != nil {
				writeErr(w, http.StatusInternalServerError, "Could not save the attachments.")
				return
			}
			changed = true
			stale = req.BaseRevision != existing.Revision
			if stale {
				previousUpdatedBy = existing.UpdatedBy
			}
		}
	}

	if !s.canUseAutomation(ctx, wsID, user.ID, []byte(existing.Data), candidate) {
		writeErr(w, http.StatusForbidden, "Advanced automation needs Pro or Team. Upgrade in Plan & billing to add this rule.")
		return
	}

	var normalized []byte
	var newMeta boardMeta
	var mentions []commentMention
	revision := existing.Revision
	responseUpdatedBy := existing.UpdatedBy
	responseUpdatedAt := existing.UpdatedAt
	if changed {
		var normErr error
		normalized, newMeta, mentions, normErr = normalizeBoardWrite([]byte(existing.Data), candidate, user.DisplayName, nowStr)
		if normErr != nil {
			writeErr(w, http.StatusBadRequest, "The board data is not valid.")
			return
		}
		revision, err = s.store.UpdateBoard(ctx, boardID, wsID, string(normalized), user.DisplayName, nowStr)
		if err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeErr(w, http.StatusNotFound, "Board not found.")
				return
			}
			writeErr(w, http.StatusInternalServerError, "Could not save the board.")
			return
		}
		responseUpdatedBy = user.DisplayName
		responseUpdatedAt = nowStr
		s.broadcastBoard(ctx, wsID, newMeta, Event{Type: "board", Data: map[string]any{
			"board":     json.RawMessage(normalized),
			"revision":  revision,
			"updatedBy": user.DisplayName,
			"userId":    user.ID,
			"updatedAt": nowStr,
		}}, nil)
		if sharingChanged(oldMeta, newMeta) {
			s.reloadWorkspace(wsID, "sharing-changed")
		}
		if len(mentions) > 0 {
			s.notifyMentions(ctx, wsID, boardID, mentions, user, nowStr)
		}
	} else {
		normalized = []byte(existing.Data)
		newMeta = oldMeta
	}
	if conflicts == nil {
		conflicts = []boardConflict{}
	}
	response := map[string]any{
		"board":       json.RawMessage(normalized),
		"revision":    revision,
		"updatedBy":   responseUpdatedBy,
		"updatedAt":   responseUpdatedAt,
		"stale":       stale,
		"conflicts":   conflicts,
		"baseChanged": req.BaseRevision != existing.Revision,
	}
	if previousUpdatedBy != "" {
		response["previousUpdatedBy"] = previousUpdatedBy
	}
	writeJSON(w, http.StatusOK, response)
}

// sharingChanged reports whether visibility or per-user role overrides differ.
func sharingChanged(a, b boardMeta) bool {
	if a.Visibility != b.Visibility {
		return true
	}
	if len(a.Permissions.Roles) != len(b.Permissions.Roles) {
		return true
	}
	for id, role := range a.Permissions.Roles {
		if b.Permissions.Roles[id] != role {
			return true
		}
	}
	return false
}

func (s *Server) handleDeleteBoard(w http.ResponseWriter, r *http.Request) {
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
	boardID := r.PathValue("id")
	existing, err := s.store.GetBoard(ctx, boardID)
	if err != nil || existing.WorkspaceID != wsID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	meta, _ := parseBoardMeta([]byte(existing.Data))
	allowed := m.Role == "Admin"
	if !allowed && m.Role == "Member" {
		role, has := effectiveBoardRole(m.Role, meta, user.ID)
		allowed = has && role == "admin"
	}
	if !allowed {
		writeErr(w, http.StatusForbidden, "Only a board Admin or a workspace Admin can delete this board.")
		return
	}
	if err := s.store.DeleteBoard(ctx, boardID, wsID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not delete the board.")
		return
	}
	s.broadcastBoard(ctx, wsID, meta, Event{Type: "board_deleted", Data: map[string]any{
		"boardId":  boardID,
		"userId":   user.ID,
		"userName": user.DisplayName,
	}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type updateWorkspaceRequest struct {
	Workspace Workspace `json:"workspace"`
}

func (s *Server) handleUpdateWorkspace(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	if m.Role != "Admin" {
		writeErr(w, http.StatusForbidden, "Only a workspace Admin can change workspace settings.")
		return
	}
	var req updateWorkspaceRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	current, err := s.loadWorkspace(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	name := strings.TrimSpace(req.Workspace.Name)
	if name == "" {
		writeErr(w, http.StatusBadRequest, "The workspace needs a name.")
		return
	}
	if len([]rune(name)) > 80 {
		writeErr(w, http.StatusBadRequest, "Use 80 characters or fewer for the workspace name.")
		return
	}
	current.Name = name
	current.Description = strings.TrimSpace(req.Workspace.Description)
	if req.Workspace.DefaultBackground != "" {
		current.DefaultBackground = req.Workspace.DefaultBackground
	}
	if req.Workspace.Collections != nil {
		current.Collections = req.Workspace.Collections
	}
	current.Archived = req.Workspace.Archived
	current.ArchivedAt = req.Workspace.ArchivedAt
	nowStr := store.FormatTime(s.now())
	current.UpdatedAt = nowStr
	data, err := json.Marshal(current)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the workspace.")
		return
	}
	if err := s.store.UpsertWorkspace(ctx, wsID, string(data), nowStr); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the workspace.")
		return
	}
	s.hub.Broadcast(wsID, Event{Type: "workspace", Data: map[string]any{
		"workspace": current,
		"updatedBy": user.DisplayName,
		"userId":    user.ID,
	}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"workspace": current})
}

// ---------- presence & events ----------

type presenceRequest struct {
	BoardID string `json:"boardId"`
}

func (s *Server) handlePresence(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	wsID := m.WorkspaceID
	var req presenceRequest
	if !readJSON(w, r, &req) {
		return
	}
	if req.BoardID != "" {
		rec, err := s.store.GetBoard(r.Context(), req.BoardID)
		if err != nil || rec.WorkspaceID != wsID {
			writeErr(w, http.StatusNotFound, "Board not found.")
			return
		}
		meta, err := parseBoardMeta([]byte(rec.Data))
		if err != nil || !canReadBoard(m.Role, meta, user.ID) {
			writeErr(w, http.StatusForbidden, "You do not have access to this board.")
			return
		}
	}
	s.hub.SetPresence(wsID, user.ID, user.DisplayName, req.BoardID, s.now())
	s.broadcastPresence(wsID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	wsID := m.WorkspaceID
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErr(w, http.StatusInternalServerError, "Streaming is not supported by this connection.")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	client := s.hub.Register(wsID, user.ID)
	defer func() {
		if s.hub.Unregister(client) {
			s.broadcastPresence(wsID)
		}
	}()
	_, _ = io.WriteString(w, "retry: 3000\n\n")
	if !writeEvent(w, Event{Type: "hello", Data: map[string]any{"userId": user.ID, "serverTime": store.FormatTime(s.now())}}) {
		return
	}
	flusher.Flush()
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case ev := <-client.ch:
			if !writeEvent(w, ev) {
				return
			}
			flusher.Flush()
		case <-ticker.C:
			if _, err := io.WriteString(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func writeEvent(w io.Writer, ev Event) bool {
	data, err := json.Marshal(ev)
	if err != nil {
		return false
	}
	_, err = fmt.Fprintf(w, "data: %s\n\n", data)
	return err == nil
}

// broadcastBoard sends an event only to workspace members who may read board.
func (s *Server) broadcastBoard(ctx context.Context, workspaceID string, meta boardMeta, ev Event, extra map[string]bool) {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return
	}
	only := map[string]bool{}
	if extra != nil {
		for id := range extra {
			only[id] = true
		}
	}
	for _, member := range ws.Members {
		if canReadBoard(member.Role, meta, member.ID) {
			only[member.ID] = true
		}
	}
	s.hub.Broadcast(workspaceID, ev, only)
}

// ---------- notifications ----------

func (s *Server) handleListNotifications(w http.ResponseWriter, r *http.Request) {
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
	list, err := s.store.ListNotifications(ctx, wsID, user.ID, 100)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load notifications.")
		return
	}
	unread, _ := s.store.UnreadCount(ctx, wsID, user.ID)
	writeJSON(w, http.StatusOK, map[string]any{"notifications": list, "unread": unread})
}

func (s *Server) handleReadNotification(w http.ResponseWriter, r *http.Request) {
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
	id := r.PathValue("id")
	if err := s.store.MarkNotificationRead(ctx, wsID, user.ID, id, store.FormatTime(s.now())); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusNotFound, "Notification not found.")
			return
		}
		writeErr(w, http.StatusInternalServerError, "Could not update the notification.")
		return
	}
	unread, _ := s.store.UnreadCount(ctx, wsID, user.ID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "unread": unread})
}

func (s *Server) handleReadAllNotifications(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.MarkAllNotificationsRead(ctx, m.WorkspaceID, user.ID, store.FormatTime(s.now())); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not update notifications.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "unread": 0})
}

// ---------- board normalization, mentions ----------

type commentMention struct {
	CommentID string
	CardID    string
	CardTitle string
	Text      string
}

func collectIDs(board map[string]any) (comments map[string]bool, activity map[string]bool) {
	comments = map[string]bool{}
	activity = map[string]bool{}
	if lists, ok := board["lists"].([]any); ok {
		for _, l := range lists {
			lm, ok := l.(map[string]any)
			if !ok {
				continue
			}
			cards, _ := lm["cards"].([]any)
			for _, c := range cards {
				cm, ok := c.(map[string]any)
				if !ok {
					continue
				}
				if arr, ok := cm["comments"].([]any); ok {
					for _, item := range arr {
						if m, ok := item.(map[string]any); ok {
							if id, _ := m["id"].(string); id != "" {
								comments[id] = true
							}
						}
					}
				}
				if arr, ok := cm["activity"].([]any); ok {
					for _, item := range arr {
						if m, ok := item.(map[string]any); ok {
							if id, _ := m["id"].(string); id != "" {
								activity[id] = true
							}
						}
					}
				}
			}
		}
	}
	if arr, ok := board["activity"].([]any); ok {
		for _, item := range arr {
			if m, ok := item.(map[string]any); ok {
				if id, _ := m["id"].(string); id != "" {
					activity[id] = true
				}
			}
		}
	}
	return comments, activity
}

// normalizeBoardWrite stamps real author names and server times on new
// comments and activity entries, and sets the board's updatedAt time.
func normalizeBoardWrite(prevRaw []byte, next map[string]any, authorName, nowStr string) ([]byte, boardMeta, []commentMention, error) {
	var prev map[string]any
	_ = json.Unmarshal(prevRaw, &prev)
	prevComments, prevActivity := collectIDs(prev)
	var mentions []commentMention

	if lists, ok := next["lists"].([]any); ok {
		for _, l := range lists {
			lm, ok := l.(map[string]any)
			if !ok {
				continue
			}
			cards, _ := lm["cards"].([]any)
			for _, c := range cards {
				cm, ok := c.(map[string]any)
				if !ok {
					continue
				}
				cardID, _ := cm["id"].(string)
				cardTitle, _ := cm["title"].(string)
				if arr, ok := cm["comments"].([]any); ok {
					for _, item := range arr {
						comment, ok := item.(map[string]any)
						if !ok {
							continue
						}
						id, _ := comment["id"].(string)
						if id != "" && !prevComments[id] {
							comment["author"] = authorName
							comment["createdAt"] = nowStr
							text, _ := comment["text"].(string)
							mentions = append(mentions, commentMention{CommentID: id, CardID: cardID, CardTitle: cardTitle, Text: text})
						}
					}
				}
				if arr, ok := cm["activity"].([]any); ok {
					for _, item := range arr {
						entry, ok := item.(map[string]any)
						if !ok {
							continue
						}
						id, _ := entry["id"].(string)
						if id != "" && !prevActivity[id] {
							entry["author"] = authorName
							entry["createdAt"] = nowStr
						}
					}
				}
			}
		}
	}
	if arr, ok := next["activity"].([]any); ok {
		for _, item := range arr {
			entry, ok := item.(map[string]any)
			if !ok {
				continue
			}
			id, _ := entry["id"].(string)
			if id != "" && !prevActivity[id] {
				entry["author"] = authorName
				entry["createdAt"] = nowStr
			}
		}
	}
	// Stamp per-card and per-list versions when their content or position
	// changed, so stale full-board writes can be diffed and conflicts caught.
	prevCards := map[string]map[string]any{}
	prevLists := map[string]map[string]any{}
	prevListIndex := map[string]int{}
	if prevListsRaw, ok := prev["lists"].([]any); ok {
		for i, rawL := range prevListsRaw {
			lm, ok := rawL.(map[string]any)
			if !ok {
				continue
			}
			listID, _ := lm["id"].(string)
			if listID != "" {
				prevLists[listID] = lm
				prevListIndex[listID] = i
			}
			if cards, ok := lm["cards"].([]any); ok {
				for _, rawC := range cards {
					cm, ok := rawC.(map[string]any)
					if !ok {
						continue
					}
					if id, _ := cm["id"].(string); id != "" {
						prevCards[id] = cm
					}
				}
			}
		}
	}
	if nextLists, ok := next["lists"].([]any); ok {
		for li, rawL := range nextLists {
			lm, ok := rawL.(map[string]any)
			if !ok {
				continue
			}
			listID, _ := lm["id"].(string)
			var nextCardIDs []string
			if cards, ok := lm["cards"].([]any); ok {
				for _, rawC := range cards {
					cm, ok := rawC.(map[string]any)
					if !ok {
						continue
					}
					cardID, _ := cm["id"].(string)
					if cardID != "" {
						nextCardIDs = append(nextCardIDs, cardID)
					}
					prevCard, existed := prevCards[cardID]
					if !existed || !jsonEqual(cm, prevCard) || cardUpdatedAt(cm) == "" {
						oldVersion := ""
						if existed {
							oldVersion = cardUpdatedAt(prevCard)
						}
						cm["updatedAt"] = nextBoardVersion(oldVersion, nowStr)
					} else if cardUpdatedAt(cm) != cardUpdatedAt(prevCard) && cardUpdatedAt(prevCard) != "" {
						cm["updatedAt"] = cardUpdatedAt(prevCard)
					}
				}
			}
			if listID == "" {
				continue
			}
			prevList, existed := prevLists[listID]
			var prevCardIDs []string
			if existed {
				if cards, ok := prevList["cards"].([]any); ok {
					for _, rawC := range cards {
						if cm, ok := rawC.(map[string]any); ok {
							if id, _ := cm["id"].(string); id != "" {
								prevCardIDs = append(prevCardIDs, id)
							}
						}
					}
				}
			}
			changed := !existed || !listShellEqual(lm, prevList) || !sameStringSlice(prevCardIDs, nextCardIDs) || prevListIndex[listID] != li
			if changed || listUpdatedAt(lm) == "" {
				oldVersion := ""
				if existed {
					oldVersion = listUpdatedAt(prevList)
				}
				lm["updatedAt"] = nextBoardVersion(oldVersion, nowStr)
			} else if listUpdatedAt(lm) != listUpdatedAt(prevList) {
				lm["updatedAt"] = listUpdatedAt(prevList)
			}
		}
	}
	next["updatedAt"] = nowStr
	normalized, err := json.Marshal(next)
	if err != nil {
		return nil, boardMeta{}, nil, err
	}
	meta, err := parseBoardMeta(normalized)
	if err != nil {
		return nil, boardMeta{}, nil, err
	}
	return normalized, meta, mentions, nil
}

func (s *Server) notifyMentions(ctx context.Context, workspaceID, boardID string, mentions []commentMention, author *store.User, nowStr string) {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return
	}
	seen := map[string]bool{}
	for _, cm := range mentions {
		for _, member := range matchMentions(cm.Text, ws.Members, author.ID) {
			key := cm.CommentID + "|" + member.ID
			if seen[key] {
				continue
			}
			seen[key] = true
			id, err := auth.NewID("ntf")
			if err != nil {
				continue
			}
			n := &store.Notification{
				ID:          id,
				WorkspaceID: workspaceID,
				UserID:      member.ID,
				Type:        "mention",
				Text:        fmt.Sprintf("%s mentioned you in “%s”", author.DisplayName, cm.CardTitle),
				BoardID:     boardID,
				CardID:      cm.CardID,
				ActorID:     author.ID,
				ActorName:   author.DisplayName,
				CreatedAt:   nowStr,
			}
			if err := s.store.AddNotification(ctx, n); err != nil {
				continue
			}
			unread, _ := s.store.UnreadCount(ctx, workspaceID, member.ID)
			s.hub.Broadcast(workspaceID, Event{Type: "notification", Data: map[string]any{
				"userId":       member.ID,
				"unread":       unread,
				"notification": n,
			}}, map[string]bool{member.ID: true})
		}
	}
}

func isMentionWordByte(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') || b == '_' || b == '-' || b == '.' || b >= 0x80
}

// matchMentions finds workspace members mentioned as @Name or @email.
func matchMentions(text string, members []WorkspaceMember, authorID string) []WorkspaceMember {
	lower := strings.ToLower(text)
	var out []WorkspaceMember
	for _, m := range members {
		if m.ID == authorID {
			continue
		}
		handles := []string{strings.ToLower(strings.TrimSpace(m.Name))}
		if m.Email != "" {
			handles = append(handles, strings.ToLower(m.Email))
		}
		matched := false
		for _, handle := range handles {
			if handle == "" {
				continue
			}
			needle := "@" + handle
			from := 0
			for {
				idx := strings.Index(lower[from:], needle)
				if idx < 0 {
					break
				}
				start := from + idx
				end := start + len(needle)
				beforeOK := start == 0 || !isMentionWordByte(lower[start-1])
				afterOK := end == len(lower) || !isMentionWordByte(lower[end])
				if beforeOK && afterOK {
					matched = true
					break
				}
				from = start + 1
			}
			if matched {
				break
			}
		}
		if matched {
			out = append(out, m)
		}
	}
	return out
}

func ensurePermissions(board map[string]any) {
	perms, ok := board["permissions"].(map[string]any)
	if !ok {
		perms = map[string]any{}
		board["permissions"] = perms
	}
	if _, ok := perms["roles"].(map[string]any); !ok {
		perms["roles"] = map[string]any{}
	}
}

func nestedMap(board map[string]any, keys ...string) (map[string]any, bool) {
	var cur map[string]any = board
	for i, key := range keys {
		next, ok := cur[key].(map[string]any)
		if !ok {
			return nil, false
		}
		if i == len(keys)-1 {
			return next, true
		}
		cur = next
	}
	return nil, false
}
