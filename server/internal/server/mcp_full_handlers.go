package server

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"kando/internal/store"
)

// This file extends the MCP REST API from card-focused tools to full
// workspace management: boards, lists, cards, comments, checklists, labels,
// members and workspace settings. Every route uses the same workspace token
// auth as mcp_handlers.go and enforces the same workspace roles, board roles
// and plan gates as the web app.

var mcpBackgrounds = map[string]bool{
	"sunset": true, "grove": true, "iris": true, "citrus": true, "tide": true,
	"rose": true, "ink": true, "meadow": true, "dusk": true, "lagoon": true,
	"sand": true, "linen": true, "aurora": true, "terrazzo": true, "mesh": true,
}

var mcpLabelColors = []string{
	"#E0653E", "#D99A1C", "#86A33A", "#2F8061", "#1F8D97", "#4A86C2",
	"#7462C9", "#C55A83", "#B4532A", "#5B6B7A", "#8A6A3B", "#3F7A8C",
}

var mcpListColors = []string{
	"#D4522D", "#D99A1C", "#86A33A", "#2F8061", "#1F8D97", "#4A86C2",
	"#7462C9", "#C55A83",
}

func mcpDefaultLabels() []any {
	defs := []struct{ id, name, color string }{
		{"coral", "Coral", "#E0653E"},
		{"amber", "Amber", "#D99A1C"},
		{"lime", "Lime", "#86A33A"},
		{"fern", "Fern", "#2F8061"},
		{"teal", "Teal", "#1F8D97"},
		{"sky", "Sky", "#4A86C2"},
		{"iris", "Iris", "#7462C9"},
		{"rose", "Rose", "#C55A83"},
	}
	out := make([]any, 0, len(defs))
	for _, d := range defs {
		out = append(out, map[string]any{"id": d.id, "name": d.name, "color": d.color})
	}
	return out
}

func mcpIsHexColor(value string) bool {
	if len(value) != 7 || value[0] != '#' {
		return false
	}
	for _, r := range value[1:] {
		if !((r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') || (r >= 'A' && r <= 'F')) {
			return false
		}
	}
	return true
}

func mcpCheckFields(req map[string]any, entity, allowedList string) *mcpAPIError {
	allowed := map[string]bool{}
	for _, key := range strings.Split(allowedList, ",") {
		key = strings.TrimSpace(key)
		if key != "" {
			allowed[key] = true
		}
	}
	for key := range req {
		if !allowed[key] {
			return mcpErrF(http.StatusBadRequest, "Unknown %s field “%s”. Allowed fields: %s.", entity, key, strings.ReplaceAll(allowedList, ",", ", "))
		}
	}
	return nil
}

func mcpValidateName(raw any, label string, max int) (string, *mcpAPIError) {
	str, ok := raw.(string)
	if !ok {
		return "", mcpErrF(http.StatusBadRequest, "%s must be a string.", label)
	}
	value := strings.TrimSpace(str)
	if value == "" {
		return "", mcpErrF(http.StatusBadRequest, "Enter a non-empty %s.", label)
	}
	if utf8.RuneCountInString(value) > max {
		return "", mcpErrF(http.StatusBadRequest, "Use %d characters or fewer for the %s.", max, label)
	}
	return value, nil
}

func mcpValidateText(raw any, label string, max int) (string, *mcpAPIError) {
	str, ok := raw.(string)
	if !ok {
		return "", mcpErrF(http.StatusBadRequest, "%s must be a string.", label)
	}
	value := strings.TrimSpace(str)
	if value == "" {
		return "", mcpErrF(http.StatusBadRequest, "Enter non-empty %s.", label)
	}
	if utf8.RuneCountInString(value) > max {
		return "", mcpErrF(http.StatusBadRequest, "Use %d characters or fewer for the %s.", max, label)
	}
	return value, nil
}

func mcpParseJSONBody(w http.ResponseWriter, r *http.Request) (map[string]any, bool) {
	var req map[string]any
	if !readJSON(w, r, &req) {
		return nil, false
	}
	if req == nil {
		req = map[string]any{}
	}
	return req, true
}

func mcpBoardMetaFromMap(board map[string]any) boardMeta {
	raw, err := json.Marshal(board)
	if err != nil {
		return boardMeta{}
	}
	meta, err := parseBoardMeta(raw)
	if err != nil {
		return boardMeta{}
	}
	return meta
}

func (s *Server) mcpBoardView(ctx context.Context, a *mcpAuth, board map[string]any, meta boardMeta, includeArchived bool) map[string]any {
	role, _ := effectiveBoardRole(a.Membership.Role, meta, a.User.ID)
	labelsView := []map[string]any{}
	for _, rawLabel := range mcpSlice(board, "labels") {
		lm, ok := rawLabel.(map[string]any)
		if ok {
			labelsView = append(labelsView, map[string]any{
				"id":    mcpString(lm, "id"),
				"name":  mcpString(lm, "name"),
				"color": mcpString(lm, "color"),
			})
		}
	}
	membersView := []map[string]any{}
	if ws, err := s.loadWorkspace(ctx, a.Membership.WorkspaceID); err == nil {
		for _, m := range ws.Members {
			membersView = append(membersView, map[string]any{"id": m.ID, "name": m.Name})
		}
	}
	listsView := []map[string]any{}
	for _, rawList := range mcpSlice(board, "lists") {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		if !includeArchived && mcpBool(list, "archived") {
			continue
		}
		cardsView := []map[string]any{}
		for _, rawCard := range mcpSlice(list, "cards") {
			card, ok := rawCard.(map[string]any)
			if !ok {
				continue
			}
			if !includeArchived && mcpBool(card, "archived") {
				continue
			}
			cardsView = append(cardsView, mcpCardSummary(board, list, card, true))
		}
		listsView = append(listsView, map[string]any{
			"id":           mcpString(list, "id"),
			"title":        mcpString(list, "title"),
			"description":  mcpString(list, "description"),
			"is_done_list": mcpBool(list, "isDoneList"),
			"color":        list["color"],
			"archived":     mcpBool(list, "archived"),
			"cards":        cardsView,
		})
	}
	return map[string]any{
		"id":          mcpString(board, "id"),
		"title":       mcpString(board, "title"),
		"description": mcpString(board, "description"),
		"visibility":  meta.Visibility,
		"background":  mcpString(board, "background"),
		"role":        role,
		"archived":    mcpBool(board, "archived"),
		"labels":      labelsView,
		"members":     membersView,
		"lists":       listsView,
		"created_at":  mcpString(board, "createdAt"),
		"updated_at":  mcpString(board, "updatedAt"),
	}
}

func mcpListView(list map[string]any) map[string]any {
	cards := mcpSlice(list, "cards")
	activeCards := 0
	for _, raw := range cards {
		if c, ok := raw.(map[string]any); ok && !mcpBool(c, "archived") {
			activeCards++
		}
	}
	return map[string]any{
		"id":           mcpString(list, "id"),
		"title":        mcpString(list, "title"),
		"description":  mcpString(list, "description"),
		"is_done_list": mcpBool(list, "isDoneList"),
		"color":        list["color"],
		"archived":     mcpBool(list, "archived"),
		"card_count":   activeCards,
	}
}

func mcpLabelView(label map[string]any) map[string]any {
	return map[string]any{
		"id":    mcpString(label, "id"),
		"name":  mcpString(label, "name"),
		"color": mcpString(label, "color"),
	}
}

func mcpCommentView(comment map[string]any) map[string]any {
	reactions := map[string]any{}
	if raw, ok := comment["reactions"].(map[string]any); ok {
		reactions = raw
	}
	return map[string]any{
		"id":         mcpString(comment, "id"),
		"author":     mcpString(comment, "author"),
		"text":       mcpString(comment, "text"),
		"created_at": mcpString(comment, "createdAt"),
		"edited_at":  comment["editedAt"],
		"reactions":  reactions,
	}
}

func mcpChecklistItemView(item map[string]any) map[string]any {
	return map[string]any{
		"id":   mcpString(item, "id"),
		"text": mcpString(item, "text"),
		"done": mcpBool(item, "done"),
	}
}

func mcpChecklistView(checklist map[string]any) map[string]any {
	itemsView := []map[string]any{}
	for _, raw := range mcpSlice(checklist, "items") {
		if item, ok := raw.(map[string]any); ok {
			itemsView = append(itemsView, mcpChecklistItemView(item))
		}
	}
	return map[string]any{
		"id":    mcpString(checklist, "id"),
		"title": mcpString(checklist, "title"),
		"items": itemsView,
	}
}

func (s *Server) mcpWorkspaceView(a *mcpAuth, ws *Workspace) map[string]any {
	return map[string]any{
		"id":                 ws.ID,
		"name":               ws.Name,
		"description":        ws.Description,
		"default_background": ws.DefaultBackground,
		"collections":        ws.Collections,
		"archived":           ws.Archived,
		"role":               a.Membership.Role,
		"member_count":       len(ws.Members),
		"created_at":         ws.CreatedAt,
		"updated_at":         ws.UpdatedAt,
	}
}

func mcpLocateComment(card map[string]any, commentID string) ([]any, map[string]any, int, bool) {
	comments := mcpSlice(card, "comments")
	for i, raw := range comments {
		if c, ok := raw.(map[string]any); ok && mcpString(c, "id") == commentID {
			return comments, c, i, true
		}
	}
	return comments, nil, -1, false
}

func mcpLocateChecklist(card map[string]any, checklistID string) ([]any, map[string]any, int, bool) {
	checklists := mcpSlice(card, "checklists")
	for i, raw := range checklists {
		if cl, ok := raw.(map[string]any); ok && mcpString(cl, "id") == checklistID {
			return checklists, cl, i, true
		}
	}
	return checklists, nil, -1, false
}

func mcpLocateChecklistItem(checklist map[string]any, itemID string) ([]any, map[string]any, int, bool) {
	items := mcpSlice(checklist, "items")
	for i, raw := range items {
		if item, ok := raw.(map[string]any); ok && mcpString(item, "id") == itemID {
			return items, item, i, true
		}
	}
	return items, nil, -1, false
}

func mcpLocateLabel(board map[string]any, labelID string) ([]any, map[string]any, int, bool) {
	labels := mcpSlice(board, "labels")
	for i, raw := range labels {
		if lm, ok := raw.(map[string]any); ok && mcpString(lm, "id") == labelID {
			return labels, lm, i, true
		}
	}
	return labels, nil, -1, false
}

func mcpLocateWorkspaceMember(ctx context.Context, s *Server, workspaceID, memberID string) (string, string, *mcpAPIError) {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return "", "", mcpErr(http.StatusInternalServerError, "Could not load workspace members.")
	}
	for _, m := range ws.Members {
		if m.ID == memberID || strings.EqualFold(m.Name, memberID) {
			return m.ID, m.Name, nil
		}
	}
	available := make([]string, 0, len(ws.Members))
	for _, m := range ws.Members {
		available = append(available, m.Name)
	}
	return "", "", mcpErrF(http.StatusBadRequest, "Unknown member “%s”. Workspace members: %s. Use a member ID or name from list_members.", memberID, strings.Join(available, ", "))
}

func mcpActiveCard(board map[string]any, cardID string) (*mcpCardLocation, *mcpAPIError) {
	loc, found := mcpLocateCard(board, cardID)
	if !found || mcpBool(loc.card, "archived") {
		return nil, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see current card IDs.")
	}
	return loc, nil
}

func mcpParsePosition(req map[string]any) (string, int, *mcpAPIError) {
	position := "bottom"
	index := -1
	if rawIndex, exists := req["index"]; exists && rawIndex != nil {
		n, ok := rawIndex.(float64)
		if !ok || n != float64(int(n)) || int(n) < 0 {
			return "", -1, mcpErr(http.StatusBadRequest, "index must be a whole number of 0 or more.")
		}
		index = int(n)
	}
	if rawPos, exists := req["position"]; exists && rawPos != nil {
		if index >= 0 {
			return "", -1, mcpErr(http.StatusBadRequest, "Use either position (top or bottom) or index, not both.")
		}
		switch v := rawPos.(type) {
		case string:
			p := strings.ToLower(strings.TrimSpace(v))
			if p != "top" && p != "bottom" {
				return "", -1, mcpErr(http.StatusBadRequest, "position must be “top”, “bottom” or a whole number index.")
			}
			position = p
		case float64:
			if v != float64(int(v)) || int(v) < 0 {
				return "", -1, mcpErr(http.StatusBadRequest, "position must be “top”, “bottom” or a whole number index.")
			}
			index = int(v)
		default:
			return "", -1, mcpErr(http.StatusBadRequest, "position must be “top”, “bottom” or a whole number index.")
		}
	}
	return position, index, nil
}

// ---------- workspace ----------

func (s *Server) handleMCPGetWorkspace(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	ws, err := s.loadWorkspace(r.Context(), a.Membership.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"workspace": s.mcpWorkspaceView(a, ws)})
}

func (s *Server) handleMCPUpdateWorkspace(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	if a.Membership.Role != "Admin" {
		writeErr(w, http.StatusForbidden, "Only a workspace Admin can change workspace settings.")
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "workspace", "name,description,default_background,collections"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: name, description, default_background or collections.")
		return
	}
	ctx := r.Context()
	wsID := a.Membership.WorkspaceID
	current, err := s.loadWorkspace(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	if raw, exists := req["name"]; exists {
		name, apiErr := mcpValidateName(raw, "workspace name", 80)
		if apiErr != nil {
			writeMCPErr(w, apiErr)
			return
		}
		current.Name = name
	}
	if raw, exists := req["description"]; exists {
		str, isStr := raw.(string)
		if !isStr {
			writeErr(w, http.StatusBadRequest, "description must be a string.")
			return
		}
		if utf8.RuneCountInString(str) > 1000 {
			writeErr(w, http.StatusBadRequest, "Use 1000 characters or fewer for the workspace description.")
			return
		}
		current.Description = strings.TrimSpace(str)
	}
	if raw, exists := req["default_background"]; exists {
		str, isStr := raw.(string)
		if !isStr {
			writeErr(w, http.StatusBadRequest, "default_background must be a string.")
			return
		}
		bg := strings.TrimSpace(str)
		if !mcpBackgrounds[bg] {
			writeErr(w, http.StatusBadRequest, "default_background must be one of: sunset, grove, iris, citrus, tide, rose, ink, meadow, dusk, lagoon, sand, linen, aurora, terrazzo, mesh.")
			return
		}
		current.DefaultBackground = bg
	}
	if raw, exists := req["collections"]; exists {
		ent, err := s.entitlementsForUser(ctx, wsID, a.User.ID)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not check the workspace plan.")
			return
		}
		if !ent.HasFeature("portfolios") {
			writeErr(w, http.StatusForbidden, "Portfolios need Pro or Team. Upgrade in Plan & billing to add collections.")
			return
		}
		items, ok := raw.([]any)
		if !ok {
			writeErr(w, http.StatusBadRequest, "collections must be an array of collection objects.")
			return
		}
		next := make([]json.RawMessage, 0, len(items))
		for _, item := range items {
			obj, ok := item.(map[string]any)
			if !ok {
				writeErr(w, http.StatusBadRequest, "Each collection must be an object with an id, name and boardIds array.")
				return
			}
			id, _ := obj["id"].(string)
			name, _ := obj["name"].(string)
			if strings.TrimSpace(id) == "" || strings.TrimSpace(name) == "" {
				writeErr(w, http.StatusBadRequest, "Each collection needs a non-empty id and name.")
				return
			}
			if _, hasBoardIDs := obj["boardIds"]; !hasBoardIDs {
				obj["boardIds"] = []any{}
			} else if _, ok := obj["boardIds"].([]any); !ok {
				writeErr(w, http.StatusBadRequest, "Each collection boardIds must be an array.")
				return
			}
			rawObj, err := json.Marshal(obj)
			if err != nil {
				writeErr(w, http.StatusBadRequest, "Each collection must be valid JSON.")
				return
			}
			next = append(next, json.RawMessage(rawObj))
		}
		current.Collections = next
	}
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
		"updatedBy": a.User.DisplayName,
		"userId":    a.User.ID,
	}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "workspace": s.mcpWorkspaceView(a, current)})
}

func (s *Server) handleMCPWorkspaceMembers(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	ws, err := s.loadWorkspace(r.Context(), a.Membership.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load workspace members.")
		return
	}
	members := make([]map[string]any, 0, len(ws.Members))
	for _, m := range ws.Members {
		members = append(members, map[string]any{
			"id":       m.ID,
			"name":     m.Name,
			"email":    m.Email,
			"role":     m.Role,
			"color":    m.Color,
			"initials": m.Initials,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"workspace_id": a.Membership.WorkspaceID,
		"members":      members,
	})
}

// ---------- boards ----------

func mcpBuildDefaultList(title string, isDone bool) map[string]any {
	return map[string]any{
		"id":          mcpNewID("list"),
		"title":       title,
		"description": "",
		"wipLimit":    nil,
		"color":       nil,
		"collapsed":   false,
		"isDoneList":  isDone,
		"sort":        nil,
		"cards":       []any{},
		"archived":    false,
		"archivedAt":  nil,
	}
}

func (s *Server) handleMCPCreateBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	if a.Membership.Role != "Admin" && a.Membership.Role != "Member" {
		writeErr(w, http.StatusForbidden, "Observers and Guests cannot create boards.")
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "board", "title,description,visibility,background,lists,list_title"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawTitle, exists := req["title"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "title is required.")
		return
	}
	title, apiErr := mcpValidateName(rawTitle, "board title", 80)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	description := ""
	if raw, exists := req["description"]; exists {
		str, isStr := raw.(string)
		if !isStr {
			writeErr(w, http.StatusBadRequest, "description must be a string.")
			return
		}
		description = strings.TrimSpace(str)
		if utf8.RuneCountInString(description) > 1000 {
			writeErr(w, http.StatusBadRequest, "Use 1000 characters or fewer for the board description.")
			return
		}
	}
	visibility := "workspace"
	if raw, exists := req["visibility"]; exists {
		str, isStr := raw.(string)
		if !isStr {
			writeErr(w, http.StatusBadRequest, "visibility must be one of: workspace, private, public.")
			return
		}
		visibility = strings.ToLower(strings.TrimSpace(str))
		if visibility != "workspace" && visibility != "private" && visibility != "public" {
			writeErr(w, http.StatusBadRequest, "visibility must be one of: workspace, private, public.")
			return
		}
	}
	background := "sunset"
	if raw, exists := req["background"]; exists {
		str, isStr := raw.(string)
		if !isStr {
			writeErr(w, http.StatusBadRequest, "background must be a string.")
			return
		}
		background = strings.TrimSpace(str)
		if !mcpBackgrounds[background] {
			writeErr(w, http.StatusBadRequest, "background must be one of: sunset, grove, iris, citrus, tide, rose, ink, meadow, dusk, lagoon, sand, linen, aurora, terrazzo, mesh.")
			return
		}
	}
	lists := []any{}
	if rawLists, exists := req["lists"]; exists {
		items, isSlice := rawLists.([]any)
		if !isSlice {
			writeErr(w, http.StatusBadRequest, "lists must be an array of list titles or objects with title and is_done_list.")
			return
		}
		if len(items) > 100 {
			writeErr(w, http.StatusBadRequest, "Use 100 lists or fewer when creating a board.")
			return
		}
		for _, item := range items {
			switch v := item.(type) {
			case string:
				listTitle, apiErr := mcpValidateName(v, "list title", 120)
				if apiErr != nil {
					writeMCPErr(w, apiErr)
					return
				}
				lists = append(lists, mcpBuildDefaultList(listTitle, false))
			case map[string]any:
				rawListTitle, hasTitle := v["title"]
				if !hasTitle {
					writeErr(w, http.StatusBadRequest, "Each list in lists needs a title.")
					return
				}
				listTitle, apiErr := mcpValidateName(rawListTitle, "list title", 120)
				if apiErr != nil {
					writeMCPErr(w, apiErr)
					return
				}
				isDone := false
				if rawDone, hasDone := v["is_done_list"]; hasDone && rawDone != nil {
					b, isBool := rawDone.(bool)
					if !isBool {
						writeErr(w, http.StatusBadRequest, "is_done_list must be true or false.")
						return
					}
					isDone = b
				}
				lists = append(lists, mcpBuildDefaultList(listTitle, isDone))
			default:
				writeErr(w, http.StatusBadRequest, "lists must be an array of list titles or objects with title and is_done_list.")
				return
			}
		}
	} else {
		listTitle := "To do"
		if raw, exists := req["list_title"]; exists {
			value, apiErr := mcpValidateName(raw, "list title", 120)
			if apiErr != nil {
				writeMCPErr(w, apiErr)
				return
			}
			listTitle = value
		}
		lists = append(lists, mcpBuildDefaultList(listTitle, false))
	}

	ctx := r.Context()
	wsID := a.Membership.WorkspaceID
	now := s.now()
	nowStr := store.FormatTime(now)
	boardID := mcpNewID("board")
	creator := map[string]any{
		"id":       a.User.ID,
		"name":     a.User.DisplayName,
		"color":    colorForUser(a.User.ID),
		"initials": initialsFor(a.User.DisplayName),
	}
	board := map[string]any{
		"id":            boardID,
		"workspaceId":   wsID,
		"collectionId":  nil,
		"title":         title,
		"description":   description,
		"visibility":    visibility,
		"background":    background,
		"starred":       false,
		"labels":        mcpDefaultLabels(),
		"members":       []any{creator},
		"permissions":   map[string]any{"roles": map[string]any{a.User.ID: "admin"}},
		"customFields":  []any{},
		"cardTemplates": []any{},
		"savedFilters":  []any{},
		"automation": map[string]any{
			"rules":     []any{},
			"log":       []any{},
			"scheduled": map[string]any{},
			"fired":     map[string]any{},
		},
		"importedFrom": nil,
		"activity": []any{map[string]any{
			"id":        mcpNewID("activity"),
			"type":      "board-created",
			"message":   "created this board",
			"author":    a.User.DisplayName,
			"createdAt": nowStr,
		}},
		"lists":      lists,
		"view":       "board",
		"archived":   false,
		"archivedAt": nil,
		"createdAt":  nowStr,
		"updatedAt":  nowStr,
	}
	if !s.canUseAutomation(ctx, wsID, a.User.ID, nil, board) {
		writeErr(w, http.StatusForbidden, "Advanced automation needs Pro or Team. Upgrade in Plan & billing to add this rule.")
		return
	}
	if _, err := s.store.ExtractInlineAttachments(ctx, wsID, boardID, board); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the attachments.")
		return
	}
	normalized, meta, _, err := normalizeBoardWrite(nil, board, a.User.DisplayName, nowStr)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "The board data is not valid.")
		return
	}
	rec := &store.BoardRecord{
		ID:          boardID,
		WorkspaceID: wsID,
		Data:        string(normalized),
		Revision:    1,
		UpdatedBy:   a.User.DisplayName,
		UpdatedAt:   nowStr,
	}
	if err := s.store.InsertBoard(ctx, rec); err != nil {
		writeErr(w, http.StatusConflict, "Could not create the board with this id.")
		return
	}
	s.broadcastBoard(ctx, wsID, meta, Event{Type: "board", Data: map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  1,
		"updatedBy": a.User.DisplayName,
		"userId":    a.User.ID,
		"updatedAt": nowStr,
	}}, nil)
	var finalBoard map[string]any
	if err := json.Unmarshal(normalized, &finalBoard); err != nil {
		finalBoard = board
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"ok":       true,
		"revision": 1,
		"board":    s.mcpBoardView(ctx, a, finalBoard, meta, true),
	})
}

func (s *Server) handleMCPUpdateBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "board", "title,description,visibility"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: title, description or visibility.")
		return
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		meta := mcpBoardMetaFromMap(board)
		if raw, exists := req["title"]; exists {
			title, apiErr := mcpValidateName(raw, "board title", 80)
			if apiErr != nil {
				return nil, apiErr
			}
			if mcpString(board, "title") != title {
				board["title"] = title
				mcpAppendBoardActivity(board, "board-renamed", fmt.Sprintf("renamed the board to “%s”", title))
			}
		}
		if raw, exists := req["description"]; exists {
			str, isStr := raw.(string)
			if !isStr {
				return nil, mcpErr(http.StatusBadRequest, "description must be a string.")
			}
			desc := strings.TrimSpace(str)
			if utf8.RuneCountInString(desc) > 1000 {
				return nil, mcpErr(http.StatusBadRequest, "Use 1000 characters or fewer for the board description.")
			}
			if mcpString(board, "description") != desc {
				board["description"] = desc
				if desc == "" {
					mcpAppendBoardActivity(board, "board-description", "cleared the board description")
				} else {
					mcpAppendBoardActivity(board, "board-description", "updated the board description")
				}
			}
		}
		if raw, exists := req["visibility"]; exists {
			str, isStr := raw.(string)
			if !isStr {
				return nil, mcpErr(http.StatusBadRequest, "visibility must be one of: workspace, private, public.")
			}
			vis := strings.ToLower(strings.TrimSpace(str))
			if vis != "workspace" && vis != "private" && vis != "public" {
				return nil, mcpErr(http.StatusBadRequest, "visibility must be one of: workspace, private, public.")
			}
			if vis != meta.Visibility {
				role, _ := effectiveBoardRole(a.Membership.Role, meta, a.User.ID)
				allowSharing := a.Membership.Role == "Admin" || role == "admin"
				if !allowSharing {
					return nil, mcpErr(http.StatusForbidden, "Only a workspace Admin or a board Admin can change board visibility.")
				}
				board["visibility"] = vis
				mcpAppendBoardActivity(board, "board-visibility", fmt.Sprintf("set visibility to %s", vis))
			}
		}
		newMeta := mcpBoardMetaFromMap(board)
		return map[string]any{"board": s.mcpBoardView(r.Context(), a, board, newMeta, true)}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPArchiveBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		already := mcpBool(board, "archived")
		if !already {
			board["archived"] = true
			board["archivedAt"] = nowStr
			mcpAppendBoardActivity(board, "board-archived", "archived this board")
		}
		meta := mcpBoardMetaFromMap(board)
		return map[string]any{
			"board":            s.mcpBoardView(r.Context(), a, board, meta, true),
			"archived":         true,
			"already_archived": already,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPUnarchiveBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		wasArchived := mcpBool(board, "archived")
		if wasArchived {
			board["archived"] = false
			board["archivedAt"] = nil
			mcpAppendBoardActivity(board, "board-restored", "restored this board")
		}
		meta := mcpBoardMetaFromMap(board)
		return map[string]any{
			"board":            s.mcpBoardView(r.Context(), a, board, meta, true),
			"archived":         false,
			"already_archived": !wasArchived,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	boardID := r.PathValue("id")
	_, _, meta, apiErr := s.mcpLoadReadableBoard(ctx, a, boardID)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	allowed := a.Membership.Role == "Admin"
	if !allowed && a.Membership.Role == "Member" {
		role, has := effectiveBoardRole(a.Membership.Role, meta, a.User.ID)
		allowed = has && role == "admin"
	}
	if !allowed {
		writeErr(w, http.StatusForbidden, "Only a board Admin or a workspace Admin can delete this board.")
		return
	}
	if err := s.store.DeleteBoard(ctx, boardID, a.Membership.WorkspaceID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not delete the board.")
		return
	}
	s.broadcastBoard(ctx, a.Membership.WorkspaceID, meta, Event{Type: "board_deleted", Data: map[string]any{
		"boardId":  boardID,
		"userId":   a.User.ID,
		"userName": a.User.DisplayName,
	}}, nil)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "board_id": boardID})
}

// ---------- lists ----------

func (s *Server) handleMCPCreateList(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "list", "title,description,is_done_list,color"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawTitle, exists := req["title"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "title is required.")
		return
	}
	title, apiErr := mcpValidateName(rawTitle, "list title", 120)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		list := mcpBuildDefaultList(title, false)
		if raw, exists := req["description"]; exists {
			str, isStr := raw.(string)
			if !isStr {
				return nil, mcpErr(http.StatusBadRequest, "description must be a string.")
			}
			if utf8.RuneCountInString(str) > 1000 {
				return nil, mcpErr(http.StatusBadRequest, "Use 1000 characters or fewer for the list description.")
			}
			list["description"] = strings.TrimSpace(str)
		}
		if raw, exists := req["is_done_list"]; exists {
			b, isBool := raw.(bool)
			if !isBool {
				return nil, mcpErr(http.StatusBadRequest, "is_done_list must be true or false.")
			}
			list["isDoneList"] = b
		}
		if raw, exists := req["color"]; exists && raw != nil {
			str, isStr := raw.(string)
			if !isStr {
				return nil, mcpErr(http.StatusBadRequest, "color must be a hex color from the list palette, or null.")
			}
			color, apiErr := mcpNormalizeListColor(str)
			if apiErr != nil {
				return nil, apiErr
			}
			list["color"] = color
		}
		board["lists"] = append(mcpSlice(board, "lists"), list)
		mcpAppendBoardActivity(board, "list-added", fmt.Sprintf("added list “%s”", title))
		return map[string]any{"list": mcpListView(list)}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func mcpNormalizeListColor(raw string) (string, *mcpAPIError) {
	value := strings.TrimSpace(raw)
	for _, color := range mcpListColors {
		if strings.EqualFold(color, value) {
			return color, nil
		}
	}
	return "", mcpErr(http.StatusBadRequest, "color must be one of the list palette colors: #D4522D, #D99A1C, #86A33A, #2F8061, #1F8D97, #4A86C2, #7462C9, #C55A83.")
}

func (s *Server) handleMCPUpdateList(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "list", "title,description,is_done_list,color"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: title, description, is_done_list or color.")
		return
	}
	boardID := r.PathValue("id")
	listID := r.PathValue("list_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		lists, list, _, found := mcpListByID(board, listID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
		}
		if raw, exists := req["title"]; exists {
			title, apiErr := mcpValidateName(raw, "list title", 120)
			if apiErr != nil {
				return nil, apiErr
			}
			if mcpString(list, "title") != title {
				list["title"] = title
				mcpAppendBoardActivity(board, "list-renamed", fmt.Sprintf("renamed list to “%s”", title))
			}
		}
		if raw, exists := req["description"]; exists {
			str, isStr := raw.(string)
			if !isStr {
				return nil, mcpErr(http.StatusBadRequest, "description must be a string.")
			}
			if utf8.RuneCountInString(str) > 1000 {
				return nil, mcpErr(http.StatusBadRequest, "Use 1000 characters or fewer for the list description.")
			}
			list["description"] = strings.TrimSpace(str)
		}
		if raw, exists := req["is_done_list"]; exists {
			b, isBool := raw.(bool)
			if !isBool {
				return nil, mcpErr(http.StatusBadRequest, "is_done_list must be true or false.")
			}
			list["isDoneList"] = b
		}
		if raw, exists := req["color"]; exists {
			if raw == nil {
				list["color"] = nil
			} else {
				str, isStr := raw.(string)
				if !isStr {
					return nil, mcpErr(http.StatusBadRequest, "color must be a hex color from the list palette, or null.")
				}
				color, apiErr := mcpNormalizeListColor(str)
				if apiErr != nil {
					return nil, apiErr
				}
				list["color"] = color
			}
		}
		_ = lists
		return map[string]any{"list": mcpListView(list)}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPMoveList(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "list move", "index,position"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	position, index, apiErr := mcpParsePosition(req)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if _, hasIndex := req["index"]; !hasIndex {
		if _, hasPos := req["position"]; !hasPos {
			writeErr(w, http.StatusBadRequest, "Provide position (top or bottom) or index.")
			return
		}
	}
	boardID := r.PathValue("id")
	listID := r.PathValue("list_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		lists, list, current, found := mcpListByID(board, listID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
		}
		target := len(lists) - 1
		if position == "top" {
			target = 0
		}
		if index >= 0 {
			target = index
		}
		if target < 0 {
			target = 0
		}
		if target > len(lists)-1 {
			target = len(lists) - 1
		}
		next := make([]any, 0, len(lists))
		for i, raw := range lists {
			if i != current {
				next = append(next, raw)
			}
		}
		next = append(next, nil)
		copy(next[target+1:], next[target:])
		next[target] = list
		board["lists"] = next
		mcpAppendBoardActivity(board, "list-moved", fmt.Sprintf("moved list “%s” to position %d", mcpString(list, "title"), target+1))
		return map[string]any{"list": mcpListView(list), "list_id": listID, "index": target}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPArchiveList(w http.ResponseWriter, r *http.Request) {
	s.mcpSetListArchived(w, r, true)
}

func (s *Server) handleMCPUnarchiveList(w http.ResponseWriter, r *http.Request) {
	s.mcpSetListArchived(w, r, false)
}

func (s *Server) mcpSetListArchived(w http.ResponseWriter, r *http.Request, archived bool) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	listID := r.PathValue("list_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		_, list, _, found := mcpListByID(board, listID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
		}
		already := mcpBool(list, "archived") == archived
		if !already {
			list["archived"] = archived
			if archived {
				list["archivedAt"] = nowStr
				mcpAppendBoardActivity(board, "list-archived", fmt.Sprintf("archived list “%s”", mcpString(list, "title")))
			} else {
				list["archivedAt"] = nil
				mcpAppendBoardActivity(board, "list-restored", fmt.Sprintf("restored list “%s”", mcpString(list, "title")))
			}
		}
		return map[string]any{
			"list":      mcpListView(list),
			"list_id":   listID,
			"archived":  archived,
			"unchanged": already,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteList(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	listID := r.PathValue("list_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		lists, list, _, found := mcpListByID(board, listID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
		}
		next := make([]any, 0, len(lists)-1)
		for _, raw := range lists {
			if lm, ok := raw.(map[string]any); ok && mcpString(lm, "id") == listID {
				continue
			}
			next = append(next, raw)
		}
		board["lists"] = next
		mcpAppendBoardActivity(board, "list-removed", fmt.Sprintf("removed list “%s”", mcpString(list, "title")))
		return map[string]any{
			"ok":            true,
			"list_id":       listID,
			"removed_cards": len(mcpSlice(list, "cards")),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ---------- cards ----------

func (s *Server) handleMCPDeleteCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Card not found. Use get_board to see current card IDs.")
		}
		next := make([]any, 0, len(loc.cards)-1)
		for _, raw := range loc.cards {
			if c, ok := raw.(map[string]any); ok && mcpString(c, "id") == cardID {
				continue
			}
			next = append(next, raw)
		}
		loc.list["cards"] = next
		loc.list["sort"] = nil
		mcpAppendBoardActivity(board, "card-deleted", fmt.Sprintf("deleted card “%s”", mcpString(loc.card, "title")))
		return map[string]any{
			"ok":      true,
			"card_id": cardID,
			"list_id": mcpString(loc.list, "id"),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPArchiveCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Card not found. Use get_board to see current card IDs.")
		}
		already := mcpBool(loc.card, "archived")
		if !already {
			loc.card["archived"] = true
			loc.card["archivedAt"] = nowStr
			loc.card["updatedAt"] = nowStr
			mcpAppendActivity(loc.card, "archive", "archived this card")
			next := make([]any, 0, len(loc.cards))
			for _, raw := range loc.cards {
				if c, ok := raw.(map[string]any); ok && mcpString(c, "id") == cardID {
					continue
				}
				next = append(next, raw)
			}
			next = append(next, loc.card)
			loc.list["cards"] = next
			loc.list["sort"] = nil
			mcpAppendBoardActivity(board, "card-archived", fmt.Sprintf("archived card “%s”", mcpString(loc.card, "title")))
		}
		return map[string]any{
			"card":             mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":          mcpString(loc.list, "id"),
			"archived":         true,
			"already_archived": already,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPUnarchiveCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Card not found. Use get_board to see current card IDs.")
		}
		wasArchived := mcpBool(loc.card, "archived")
		if wasArchived {
			loc.card["archived"] = false
			loc.card["archivedAt"] = nil
			loc.card["updatedAt"] = nowStr
			mcpAppendActivity(loc.card, "archive", "restored this card from the archive")
		}
		return map[string]any{
			"card":             mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":          mcpString(loc.list, "id"),
			"archived":         false,
			"already_archived": !wasArchived,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ---------- comments ----------

func (s *Server) handleMCPListComments(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	_, board, _, apiErr := s.mcpLoadReadableBoard(r.Context(), a, r.PathValue("id"))
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	loc, apiErr := mcpActiveCard(board, r.PathValue("card_id"))
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	commentsView := []map[string]any{}
	for _, raw := range mcpSlice(loc.card, "comments") {
		if c, ok := raw.(map[string]any); ok {
			commentsView = append(commentsView, mcpCommentView(c))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"card_id":  mcpString(loc.card, "id"),
		"list_id":  mcpString(loc.list, "id"),
		"comments": commentsView,
	})
}

func (s *Server) handleMCPEditComment(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "comment", "text"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawText, exists := req["text"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "text is required.")
		return
	}
	text, apiErr := mcpValidateText(rawText, "comment text", 20000)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	commentID := r.PathValue("comment_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		_, comment, _, found := mcpLocateComment(loc.card, commentID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Comment not found. Use list_comments to see current comment IDs.")
		}
		comment["text"] = text
		comment["editedAt"] = nowStr
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "comment", "edited a comment")
		return map[string]any{
			"card_id":    cardID,
			"list_id":    mcpString(loc.list, "id"),
			"comment":    mcpCommentView(comment),
			"comment_id": commentID,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteComment(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	commentID := r.PathValue("comment_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		comments, _, _, found := mcpLocateComment(loc.card, commentID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Comment not found. Use list_comments to see current comment IDs.")
		}
		next := make([]any, 0, len(comments)-1)
		for _, raw := range comments {
			if c, ok := raw.(map[string]any); ok && mcpString(c, "id") == commentID {
				continue
			}
			next = append(next, raw)
		}
		loc.card["comments"] = next
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "comment", "deleted a comment")
		return map[string]any{
			"ok":         true,
			"card_id":    cardID,
			"list_id":    mcpString(loc.list, "id"),
			"comment_id": commentID,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ---------- checklists ----------

func (s *Server) handleMCPListChecklists(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	_, board, _, apiErr := s.mcpLoadReadableBoard(r.Context(), a, r.PathValue("id"))
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	loc, apiErr := mcpActiveCard(board, r.PathValue("card_id"))
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	checklistsView := []map[string]any{}
	for _, raw := range mcpSlice(loc.card, "checklists") {
		if cl, ok := raw.(map[string]any); ok {
			checklistsView = append(checklistsView, mcpChecklistView(cl))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"card_id":    mcpString(loc.card, "id"),
		"list_id":    mcpString(loc.list, "id"),
		"checklists": checklistsView,
	})
}

func (s *Server) handleMCPUpdateChecklist(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "checklist", "title"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawTitle, exists := req["title"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "Provide the checklist title to update.")
		return
	}
	title, apiErr := mcpValidateName(rawTitle, "checklist title", 120)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	checklistID := r.PathValue("checklist_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		_, checklist, _, found := mcpLocateChecklist(loc.card, checklistID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist not found. Use list_checklists to see current checklist IDs.")
		}
		checklist["title"] = title
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("renamed checklist to “%s”", title))
		return map[string]any{
			"card_id":      cardID,
			"list_id":      mcpString(loc.list, "id"),
			"checklist_id": checklistID,
			"checklist":    mcpChecklistView(checklist),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteChecklist(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	checklistID := r.PathValue("checklist_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		checklists, checklist, _, found := mcpLocateChecklist(loc.card, checklistID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist not found. Use list_checklists to see current checklist IDs.")
		}
		next := make([]any, 0, len(checklists)-1)
		for _, raw := range checklists {
			if cl, ok := raw.(map[string]any); ok && mcpString(cl, "id") == checklistID {
				continue
			}
			next = append(next, raw)
		}
		loc.card["checklists"] = next
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("deleted checklist “%s”", mcpString(checklist, "title")))
		return map[string]any{
			"ok":           true,
			"card_id":      cardID,
			"list_id":      mcpString(loc.list, "id"),
			"checklist_id": checklistID,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPAddChecklistItem(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "checklist item", "text"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawText, exists := req["text"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "text is required.")
		return
	}
	text, apiErr := mcpValidateText(rawText, "checklist item text", 500)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	checklistID := r.PathValue("checklist_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		_, checklist, _, found := mcpLocateChecklist(loc.card, checklistID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist not found. Use list_checklists to see current checklist IDs.")
		}
		item := map[string]any{
			"id":   mcpNewID("item"),
			"text": text,
			"done": false,
		}
		checklist["items"] = append(mcpSlice(checklist, "items"), item)
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("added “%s” to %s", text, mcpString(checklist, "title")))
		return map[string]any{
			"card_id":      cardID,
			"list_id":      mcpString(loc.list, "id"),
			"checklist_id": checklistID,
			"item_id":      mcpString(item, "id"),
			"item":         mcpChecklistItemView(item),
			"checklist":    mcpChecklistView(checklist),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleMCPUpdateChecklistItem(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "checklist item", "text,done"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: text or done.")
		return
	}
	newText := ""
	hasText := false
	if raw, exists := req["text"]; exists {
		text, apiErr := mcpValidateText(raw, "checklist item text", 500)
		if apiErr != nil {
			writeMCPErr(w, apiErr)
			return
		}
		newText = text
		hasText = true
	}
	newDone := false
	hasDone := false
	if raw, exists := req["done"]; exists {
		b, isBool := raw.(bool)
		if !isBool {
			writeErr(w, http.StatusBadRequest, "done must be true or false.")
			return
		}
		newDone = b
		hasDone = true
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	checklistID := r.PathValue("checklist_id")
	itemID := r.PathValue("item_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		_, checklist, _, found := mcpLocateChecklist(loc.card, checklistID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist not found. Use list_checklists to see current checklist IDs.")
		}
		_, item, _, found := mcpLocateChecklistItem(checklist, itemID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist item not found. Use list_checklists to see current item IDs.")
		}
		if hasText {
			item["text"] = newText
		}
		if hasDone {
			item["done"] = newDone
		}
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("updated checklist item “%s”", mcpString(item, "text")))
		return map[string]any{
			"card_id":      cardID,
			"list_id":      mcpString(loc.list, "id"),
			"checklist_id": checklistID,
			"item_id":      itemID,
			"item":         mcpChecklistItemView(item),
			"checklist":    mcpChecklistView(checklist),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteChecklistItem(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	checklistID := r.PathValue("checklist_id")
	itemID := r.PathValue("item_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		_, checklist, _, found := mcpLocateChecklist(loc.card, checklistID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist not found. Use list_checklists to see current checklist IDs.")
		}
		items, item, _, found := mcpLocateChecklistItem(checklist, itemID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Checklist item not found. Use list_checklists to see current item IDs.")
		}
		next := make([]any, 0, len(items)-1)
		for _, raw := range items {
			if it, ok := raw.(map[string]any); ok && mcpString(it, "id") == itemID {
				continue
			}
			next = append(next, raw)
		}
		checklist["items"] = next
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("deleted checklist item “%s”", mcpString(item, "text")))
		return map[string]any{
			"ok":           true,
			"card_id":      cardID,
			"list_id":      mcpString(loc.list, "id"),
			"checklist_id": checklistID,
			"item_id":      itemID,
			"checklist":    mcpChecklistView(checklist),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ---------- labels ----------

func (s *Server) handleMCPListLabels(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	_, board, _, apiErr := s.mcpLoadReadableBoard(r.Context(), a, r.PathValue("id"))
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	labelsView := []map[string]any{}
	for _, raw := range mcpSlice(board, "labels") {
		if lm, ok := raw.(map[string]any); ok {
			labelsView = append(labelsView, mcpLabelView(lm))
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"board_id": mcpString(board, "id"),
		"labels":   labelsView,
	})
}

func mcpNextLabelColor(labels []any) string {
	used := map[string]bool{}
	for _, raw := range labels {
		if lm, ok := raw.(map[string]any); ok {
			used[strings.ToUpper(mcpString(lm, "color"))] = true
		}
	}
	for _, color := range mcpLabelColors {
		if !used[strings.ToUpper(color)] {
			return color
		}
	}
	return "#8A8F8B"
}

func (s *Server) handleMCPCreateLabel(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "label", "name,color"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawName, exists := req["name"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "name is required.")
		return
	}
	name, apiErr := mcpValidateName(rawName, "label name", 60)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	color := ""
	if raw, exists := req["color"]; exists && raw != nil {
		str, isStr := raw.(string)
		if !isStr || !mcpIsHexColor(strings.TrimSpace(str)) {
			writeErr(w, http.StatusBadRequest, "color must be a hex color like #E0653E.")
			return
		}
		color = strings.TrimSpace(str)
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		labels := mcpSlice(board, "labels")
		for _, raw := range labels {
			if lm, ok := raw.(map[string]any); ok && strings.EqualFold(mcpString(lm, "name"), name) {
				return nil, mcpErrF(http.StatusConflict, "A label named “%s” already exists on this board.", name)
			}
		}
		if color == "" {
			color = mcpNextLabelColor(labels)
		}
		label := map[string]any{
			"id":    mcpNewID("label"),
			"name":  name,
			"color": color,
		}
		board["labels"] = append(labels, label)
		mcpAppendBoardActivity(board, "label-added", fmt.Sprintf("added label “%s”", name))
		return map[string]any{"label": mcpLabelView(label)}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleMCPUpdateLabel(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "label", "name,color"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: name or color.")
		return
	}
	newName := ""
	hasName := false
	if raw, exists := req["name"]; exists {
		name, apiErr := mcpValidateName(raw, "label name", 60)
		if apiErr != nil {
			writeMCPErr(w, apiErr)
			return
		}
		newName = name
		hasName = true
	}
	newColor := ""
	hasColor := false
	if raw, exists := req["color"]; exists {
		str, isStr := raw.(string)
		if !isStr || !mcpIsHexColor(strings.TrimSpace(str)) {
			writeErr(w, http.StatusBadRequest, "color must be a hex color like #E0653E.")
			return
		}
		newColor = strings.TrimSpace(str)
		hasColor = true
	}
	boardID := r.PathValue("id")
	labelID := r.PathValue("label_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		labels, label, _, found := mcpLocateLabel(board, labelID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Label not found. Use list_labels to see current label IDs.")
		}
		if hasName {
			for _, raw := range labels {
				if lm, ok := raw.(map[string]any); ok && mcpString(lm, "id") != labelID && strings.EqualFold(mcpString(lm, "name"), newName) {
					return nil, mcpErrF(http.StatusConflict, "A label named “%s” already exists on this board.", newName)
				}
			}
			label["name"] = newName
		}
		if hasColor {
			label["color"] = newColor
		}
		return map[string]any{"label": mcpLabelView(label)}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPDeleteLabel(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	labelID := r.PathValue("label_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		labels, label, _, found := mcpLocateLabel(board, labelID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "Label not found. Use list_labels to see current label IDs.")
		}
		next := make([]any, 0, len(labels)-1)
		for _, raw := range labels {
			if lm, ok := raw.(map[string]any); ok && mcpString(lm, "id") == labelID {
				continue
			}
			next = append(next, raw)
		}
		board["labels"] = next
		labelName := mcpString(label, "name")
		for _, rawList := range mcpSlice(board, "lists") {
			list, ok := rawList.(map[string]any)
			if !ok {
				continue
			}
			for _, rawCard := range mcpSlice(list, "cards") {
				card, ok := rawCard.(map[string]any)
				if !ok {
					continue
				}
				cardLabels := mcpStringSlice(card["labels"])
				keep := make([]string, 0, len(cardLabels))
				removed := false
				for _, id := range cardLabels {
					if id == labelID {
						removed = true
						continue
					}
					keep = append(keep, id)
				}
				if removed {
					card["labels"] = keep
					mcpAppendActivity(card, "labels", fmt.Sprintf("removed label “%s”", labelName))
				}
			}
		}
		mcpAppendBoardActivity(board, "label-removed", fmt.Sprintf("removed label “%s”", labelName))
		return map[string]any{"ok": true, "label_id": labelID}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ---------- card members ----------

func (s *Server) handleMCPAssignMember(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	req, ok := mcpParseJSONBody(w, r)
	if !ok {
		return
	}
	if apiErr := mcpCheckFields(req, "member", "member"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	rawMember, exists := req["member"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "member is required. Pass a workspace member ID or name.")
		return
	}
	memberValue, apiErr := mcpRequiredString(map[string]any{"member": rawMember}, "member")
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		ids, apiErr := s.mcpResolveMembers(r.Context(), a.Membership.WorkspaceID, []any{memberValue})
		if apiErr != nil {
			return nil, apiErr
		}
		memberID := ids[0]
		members := mcpStringSlice(loc.card["members"])
		already := false
		for _, id := range members {
			if id == memberID {
				already = true
				break
			}
		}
		if !already {
			members = append(members, memberID)
			loc.card["members"] = members
			loc.card["updatedAt"] = nowStr
			_, memberName, _ := mcpLocateWorkspaceMember(r.Context(), s, a.Membership.WorkspaceID, memberID)
			mcpAppendActivity(loc.card, "members", fmt.Sprintf("assigned %s", memberName))
		}
		_, memberName, _ := mcpLocateWorkspaceMember(r.Context(), s, a.Membership.WorkspaceID, memberID)
		return map[string]any{
			"card":             mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":          mcpString(loc.list, "id"),
			"member_id":        memberID,
			"member_name":      memberName,
			"already_assigned": already,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPUnassignMember(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	rawMember := strings.TrimSpace(r.PathValue("member_id"))
	if rawMember == "" {
		writeErr(w, http.StatusBadRequest, "member_id is required.")
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, apiErr := mcpActiveCard(board, cardID)
		if apiErr != nil {
			return nil, apiErr
		}
		memberID, memberName, apiErr := mcpLocateWorkspaceMember(r.Context(), s, a.Membership.WorkspaceID, rawMember)
		if apiErr != nil {
			return nil, apiErr
		}
		members := mcpStringSlice(loc.card["members"])
		next := make([]string, 0, len(members))
		removed := false
		for _, id := range members {
			if id == memberID {
				removed = true
				continue
			}
			next = append(next, id)
		}
		if !removed {
			return nil, mcpErrF(http.StatusNotFound, "Member “%s” is not assigned to this card.", memberName)
		}
		loc.card["members"] = next
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "members", fmt.Sprintf("unassigned %s", memberName))
		return map[string]any{
			"card":        mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":     mcpString(loc.list, "id"),
			"member_id":   memberID,
			"member_name": memberName,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}
