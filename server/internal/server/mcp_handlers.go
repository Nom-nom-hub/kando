package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"kando/internal/auth"
	"kando/internal/store"
)

// The MCP REST API exposes workspace, board, list, card, comment, checklist,
// label and member operations for the `kando mcp` stdio server. Every request
// authenticates with a workspace personal access token, acts as the token's
// user, uses the live membership role, and checks workspace roles, board
// read/write permissions and plan gates on the server.

type mcpAPIError struct {
	Status  int
	Message string
}

func (e *mcpAPIError) Error() string { return e.Message }

func mcpErr(status int, msg string) *mcpAPIError {
	return &mcpAPIError{Status: status, Message: msg}
}

func mcpErrF(status int, format string, args ...any) *mcpAPIError {
	return &mcpAPIError{Status: status, Message: fmt.Sprintf(format, args...)}
}

func writeMCPErr(w http.ResponseWriter, err *mcpAPIError) {
	if err == nil {
		return
	}
	writeErr(w, err.Status, err.Message)
}

func mcpString(m map[string]any, key string) string {
	v, _ := m[key].(string)
	return v
}

func mcpBool(m map[string]any, key string) bool {
	v, _ := m[key].(bool)
	return v
}

func mcpSlice(m map[string]any, key string) []any {
	v, _ := m[key].([]any)
	return v
}

func mcpMapValue(m map[string]any, key string) map[string]any {
	v, _ := m[key].(map[string]any)
	return v
}

func mcpStringSlice(v any) []string {
	out := []string{}
	switch items := v.(type) {
	case []string:
		out = append(out, items...)
	case []any:
		for _, item := range items {
			if s, ok := item.(string); ok {
				out = append(out, s)
			}
		}
	}
	return out
}

func mcpNewID(prefix string) string {
	id, err := auth.NewID(prefix)
	if err != nil {
		return prefix + "_" + strconv.FormatInt(time.Now().UnixNano(), 36)
	}
	return id
}

func mcpAppendActivity(m map[string]any, typ, message string) {
	items := mcpSlice(m, "activity")
	items = append(items, map[string]any{
		"id":      mcpNewID("activity"),
		"type":    typ,
		"message": message,
	})
	m["activity"] = items
}

func mcpAppendBoardActivity(board map[string]any, typ, message string) {
	items := mcpSlice(board, "activity")
	items = append(items, map[string]any{
		"id":      mcpNewID("activity"),
		"type":    typ,
		"message": message,
	})
	if len(items) > 300 {
		items = items[len(items)-300:]
	}
	board["activity"] = items
}

func mcpHasDoneList(board map[string]any) bool {
	for _, raw := range mcpSlice(board, "lists") {
		list, ok := raw.(map[string]any)
		if !ok || mcpBool(list, "archived") {
			continue
		}
		if mcpBool(list, "isDoneList") {
			return true
		}
	}
	return false
}

func mcpCardCompleted(board, list, card map[string]any) bool {
	if list != nil && !mcpBool(list, "archived") && mcpBool(list, "isDoneList") {
		return true
	}
	return !mcpHasDoneList(board) && mcpBool(card, "subtaskDone")
}

func mcpCardSummary(board, list, card map[string]any, detailed bool) map[string]any {
	done, total := 0, 0
	checklists := []any{}
	rawChecklists := mcpSlice(card, "checklists")
	for _, raw := range rawChecklists {
		cl, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		itemsView := []any{}
		for _, rawItem := range mcpSlice(cl, "items") {
			item, ok := rawItem.(map[string]any)
			if !ok {
				continue
			}
			total++
			if mcpBool(item, "done") {
				done++
			}
			if detailed {
				itemsView = append(itemsView, map[string]any{
					"id":   mcpString(item, "id"),
					"text": mcpString(item, "text"),
					"done": mcpBool(item, "done"),
				})
			}
		}
		if detailed {
			view := map[string]any{
				"id":    mcpString(cl, "id"),
				"title": mcpString(cl, "title"),
				"items": itemsView,
			}
			checklists = append(checklists, view)
		}
	}
	labels := mcpStringSlice(card["labels"])
	members := mcpStringSlice(card["members"])
	summary := map[string]any{
		"id":                 mcpString(card, "id"),
		"title":              mcpString(card, "title"),
		"description":        mcpString(card, "description"),
		"priority":           mcpString(card, "priority"),
		"due_date":           card["dueDate"],
		"start_date":         card["startDate"],
		"labels":             labels,
		"members":            members,
		"completed":          mcpCardCompleted(board, list, card),
		"archived":           mcpBool(card, "archived"),
		"comment_count":      len(mcpSlice(card, "comments")),
		"checklist_progress": map[string]int{"done": done, "total": total},
		"updated_at":         mcpString(card, "updatedAt"),
	}
	if mcpString(summary, "priority") == "" {
		summary["priority"] = "none"
	}
	if detailed {
		summary["checklists"] = checklists
	}
	return summary
}

// mcpReadableBoards returns every board in the token's workspace that the
// token's user may read. Private boards of other users are omitted.
func (s *Server) mcpReadableBoards(ctx context.Context, a *mcpAuth) ([]store.BoardRecord, error) {
	recs, err := s.store.ListBoards(ctx, a.Membership.WorkspaceID)
	if err != nil {
		return nil, err
	}
	out := make([]store.BoardRecord, 0, len(recs))
	for _, rec := range recs {
		meta, err := parseBoardMeta([]byte(rec.Data))
		if err != nil {
			continue
		}
		if !canReadBoard(a.Membership.Role, meta, a.User.ID) {
			continue
		}
		out = append(out, rec)
	}
	return out, nil
}

// mcpLoadReadableBoard loads one board and checks workspace scope plus read
// access. A board in another workspace or a private board looks missing.
func (s *Server) mcpLoadReadableBoard(ctx context.Context, a *mcpAuth, boardID string) (*store.BoardRecord, map[string]any, boardMeta, *mcpAPIError) {
	rec, err := s.store.GetBoard(ctx, boardID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return nil, nil, boardMeta{}, mcpErr(http.StatusNotFound, "Board not found. Use list_boards to see boards this token can access.")
		}
		return nil, nil, boardMeta{}, mcpErr(http.StatusInternalServerError, "Could not load the board.")
	}
	if rec.WorkspaceID != a.Membership.WorkspaceID {
		return nil, nil, boardMeta{}, mcpErr(http.StatusNotFound, "Board not found. Use list_boards to see boards this token can access.")
	}
	meta, err := parseBoardMeta([]byte(rec.Data))
	if err != nil {
		return nil, nil, boardMeta{}, mcpErr(http.StatusInternalServerError, "Board data is damaged.")
	}
	if !canReadBoard(a.Membership.Role, meta, a.User.ID) {
		return nil, nil, boardMeta{}, mcpErr(http.StatusNotFound, "Board not found or you do not have access to it. Use list_boards to see boards this token can access.")
	}
	var board map[string]any
	if err := json.Unmarshal([]byte(rec.Data), &board); err != nil || board == nil {
		return nil, nil, boardMeta{}, mcpErr(http.StatusInternalServerError, "Board data is damaged.")
	}
	return rec, board, meta, nil
}

func mcpViewOnlyMessage(wsRole, boardRole string) string {
	if wsRole == "Observer" || wsRole == "Guest" {
		return fmt.Sprintf("View-only access: your workspace role is %s, so this workspace token cannot change boards. Ask a workspace Admin to give you Member or Admin access.", wsRole)
	}
	if boardRole == "observer" || boardRole == "guest" {
		return fmt.Sprintf("View-only access: your board role is %s, so this workspace token cannot change this board. Ask a board Admin for edit access.", boardRole)
	}
	return "View-only access: this workspace token cannot change this board. Ask an Admin for edit access."
}

// mcpCheckWrite loads a board and verifies the token's user can change it.
func (s *Server) mcpLoadWritableBoard(ctx context.Context, a *mcpAuth, boardID string) (*store.BoardRecord, map[string]any, boardMeta, *mcpAPIError) {
	rec, board, meta, apiErr := s.mcpLoadReadableBoard(ctx, a, boardID)
	if apiErr != nil {
		return nil, nil, boardMeta{}, apiErr
	}
	if !canWriteBoard(a.Membership.Role, meta, a.User.ID) {
		role, _ := effectiveBoardRole(a.Membership.Role, meta, a.User.ID)
		return nil, nil, boardMeta{}, mcpErr(http.StatusForbidden, mcpViewOnlyMessage(a.Membership.Role, role))
	}
	return rec, board, meta, nil
}

// mcpMutateBoard applies one board change with the same permission checks,
// normalization, realtime broadcast and mention notifications as a normal
// board save. The mutation function returns response fields to merge.
func (s *Server) mcpMutateBoard(r *http.Request, a *mcpAuth, boardID string, mutate func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError)) (map[string]any, *mcpAPIError) {
	s.boardMu.Lock()
	defer s.boardMu.Unlock()
	ctx := r.Context()
	rec, board, _, apiErr := s.mcpLoadWritableBoard(ctx, a, boardID)
	if apiErr != nil {
		return nil, apiErr
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	extra, apiErr := mutate(board, now, nowStr)
	if apiErr != nil {
		return nil, apiErr
	}
	prevRaw := []byte(rec.Data)
	if !s.canUseAutomation(ctx, a.Membership.WorkspaceID, a.User.ID, prevRaw, board) {
		return nil, mcpErr(http.StatusForbidden, "Advanced automation needs Pro or Team. Upgrade in Plan & billing to add this rule.")
	}
	if _, err := s.store.ExtractInlineAttachments(ctx, a.Membership.WorkspaceID, boardID, board); err != nil {
		return nil, mcpErr(http.StatusInternalServerError, "Could not save the attachments.")
	}
	normalized, newMeta, mentions, err := normalizeBoardWrite(prevRaw, board, a.User.DisplayName, nowStr)
	if err != nil {
		return nil, mcpErr(http.StatusBadRequest, "The board data is not valid.")
	}
	revision, err := s.store.UpdateBoard(ctx, boardID, a.Membership.WorkspaceID, string(normalized), a.User.DisplayName, nowStr)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			return nil, mcpErr(http.StatusNotFound, "Board not found.")
		}
		return nil, mcpErr(http.StatusInternalServerError, "Could not save the board.")
	}
	s.broadcastBoard(ctx, a.Membership.WorkspaceID, newMeta, Event{Type: "board", Data: map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  revision,
		"updatedBy": a.User.DisplayName,
		"userId":    a.User.ID,
		"updatedAt": nowStr,
	}}, nil)
	if len(mentions) > 0 {
		s.notifyMentions(ctx, a.Membership.WorkspaceID, boardID, mentions, a.User, nowStr)
	}
	resp := map[string]any{
		"ok":       true,
		"board_id": boardID,
		"revision": revision,
	}
	for k, v := range extra {
		resp[k] = v
	}
	return resp, nil
}

func mcpListByID(board map[string]any, listID string) ([]any, map[string]any, int, bool) {
	lists := mcpSlice(board, "lists")
	for i, raw := range lists {
		list, ok := raw.(map[string]any)
		if ok && mcpString(list, "id") == listID {
			return lists, list, i, true
		}
	}
	return lists, nil, -1, false
}

type mcpCardLocation struct {
	lists     []any
	list      map[string]any
	listIndex int
	cards     []any
	card      map[string]any
	cardIndex int
}

func mcpLocateCard(board map[string]any, cardID string) (*mcpCardLocation, bool) {
	lists := mcpSlice(board, "lists")
	for li, rawList := range lists {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		cards := mcpSlice(list, "cards")
		for ci, rawCard := range cards {
			card, ok := rawCard.(map[string]any)
			if ok && mcpString(card, "id") == cardID {
				return &mcpCardLocation{lists: lists, list: list, listIndex: li, cards: cards, card: card, cardIndex: ci}, true
			}
		}
	}
	return nil, false
}

// mcpMoveCard moves a card inside a loaded board. It is shared by move_card
// and complete_card. Position is "top" or "bottom" (default bottom). When
// index is 0 or more it is used as the zero-based position among active cards
// in the target list and takes precedence over position.
func mcpMoveCard(board map[string]any, cardID, targetListID, position string, index int) (loc *mcpCardLocation, fromListID string, enteringDone, leavingDone bool, apiErr *mcpAPIError) {
	loc, ok := mcpLocateCard(board, cardID)
	if !ok || loc.card == nil {
		return nil, "", false, false, mcpErr(http.StatusNotFound, "Card not found. Use get_board to see current card IDs.")
	}
	if mcpBool(loc.card, "archived") {
		return nil, "", false, false, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see active card IDs.")
	}
	_, targetList, _, found := mcpListByID(board, targetListID)
	if !found {
		return nil, "", false, false, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
	}
	if mcpBool(targetList, "archived") {
		return nil, "", false, false, mcpErr(http.StatusBadRequest, fmt.Sprintf("List “%s” is archived. Pick an active list.", mcpString(targetList, "title")))
	}
	fromListID = mcpString(loc.list, "id")
	sameList := fromListID == targetListID
	enteringDone = !sameList && mcpBool(targetList, "isDoneList") && !mcpBool(loc.list, "isDoneList")
	leavingDone = !sameList && !mcpBool(targetList, "isDoneList") && mcpBool(loc.list, "isDoneList")

	// Remove the card from its source list.
	sourceCards := make([]any, 0, len(loc.cards))
	for _, raw := range loc.cards {
		c, ok := raw.(map[string]any)
		if ok && mcpString(c, "id") == cardID {
			continue
		}
		sourceCards = append(sourceCards, raw)
	}
	loc.list["cards"] = sourceCards
	loc.list["sort"] = nil

	if sameList {
		targetList = loc.list
	}
	targetCards := mcpSlice(targetList, "cards")
	// Defensive: make sure the card is not also left in the target list.
	cleaned := make([]any, 0, len(targetCards)+1)
	for _, raw := range targetCards {
		c, ok := raw.(map[string]any)
		if ok && mcpString(c, "id") == cardID {
			continue
		}
		cleaned = append(cleaned, raw)
	}
	active := make([]any, 0, len(cleaned))
	archivedCards := []any{}
	for _, raw := range cleaned {
		if c, ok := raw.(map[string]any); ok && mcpBool(c, "archived") {
			archivedCards = append(archivedCards, raw)
			continue
		}
		active = append(active, raw)
	}
	insertAt := len(active)
	if position == "top" {
		insertAt = 0
	}
	if index >= 0 {
		insertAt = index
	}
	if insertAt < 0 {
		insertAt = 0
	}
	if insertAt > len(active) {
		insertAt = len(active)
	}
	nextCards := make([]any, 0, len(cleaned)+1)
	nextCards = append(nextCards, active[:insertAt]...)
	nextCards = append(nextCards, loc.card)
	nextCards = append(nextCards, active[insertAt:]...)
	nextCards = append(nextCards, archivedCards...)
	targetList["cards"] = nextCards
	targetList["sort"] = nil

	fromTitle := mcpString(loc.list, "title")
	toTitle := mcpString(targetList, "title")
	cardTitle := mcpString(loc.card, "title")
	if sameList {
		mcpAppendActivity(loc.card, "moved", fmt.Sprintf("reordered in “%s”", toTitle))
	} else {
		mcpAppendActivity(loc.card, "moved", fmt.Sprintf("moved from “%s” to “%s”", fromTitle, toTitle))
		mcpAppendBoardActivity(board, "card-moved", fmt.Sprintf("moved “%s” from “%s” to “%s”", cardTitle, fromTitle, toTitle))
	}
	if enteringDone {
		mcpAppendActivity(loc.card, "completed", fmt.Sprintf("completed this card in “%s”", toTitle))
		mcpAppendBoardActivity(board, "card-completed", fmt.Sprintf("completed “%s” in “%s”", cardTitle, toTitle))
	}
	if leavingDone {
		mcpAppendActivity(loc.card, "reopened", fmt.Sprintf("reopened this card from “%s”", fromTitle))
		mcpAppendBoardActivity(board, "card-reopened", fmt.Sprintf("reopened “%s”", cardTitle))
	}
	// Update list pointer to the target for callers that summarize the card.
	loc.list = targetList
	return loc, fromListID, enteringDone, leavingDone, nil
}

func mcpValidateTitle(raw string) (string, *mcpAPIError) {
	title := strings.TrimSpace(raw)
	if title == "" {
		return "", mcpErr(http.StatusBadRequest, "Enter a non-empty card title.")
	}
	if utf8.RuneCountInString(title) > 500 {
		return "", mcpErr(http.StatusBadRequest, "Use 500 characters or fewer for the card title.")
	}
	return title, nil
}

func mcpParseDate(raw any, field string) (any, *mcpAPIError) {
	if raw == nil {
		return nil, nil
	}
	s, ok := raw.(string)
	if !ok {
		return nil, mcpErrF(http.StatusBadRequest, "%s must be a YYYY-MM-DD date string or null.", field)
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, nil
	}
	if _, err := time.Parse("2006-01-02", s); err != nil {
		return nil, mcpErrF(http.StatusBadRequest, "%s must use YYYY-MM-DD, for example 2026-12-31.", field)
	}
	return s, nil
}

func mcpValidPriority(raw any) (string, *mcpAPIError) {
	s, ok := raw.(string)
	if !ok {
		return "", mcpErr(http.StatusBadRequest, "priority must be one of: none, low, medium, high, urgent.")
	}
	p := strings.ToLower(strings.TrimSpace(s))
	switch p {
	case "none", "low", "medium", "high", "urgent":
		return p, nil
	}
	return "", mcpErr(http.StatusBadRequest, "priority must be one of: none, low, medium, high, urgent.")
}

func mcpResolveLabels(board map[string]any, raw any) ([]string, *mcpAPIError) {
	items, ok := raw.([]any)
	if !ok {
		return nil, mcpErr(http.StatusBadRequest, "labels must be an array of label IDs or names.")
	}
	labels := mcpSlice(board, "labels")
	type labelDef struct{ id, name string }
	defs := make([]labelDef, 0, len(labels))
	for _, rawLabel := range labels {
		lm, ok := rawLabel.(map[string]any)
		if ok {
			defs = append(defs, labelDef{id: mcpString(lm, "id"), name: mcpString(lm, "name")})
		}
	}
	out := []string{}
	seen := map[string]bool{}
	for _, rawValue := range items {
		value, ok := rawValue.(string)
		value = strings.TrimSpace(value)
		if !ok || value == "" {
			return nil, mcpErr(http.StatusBadRequest, "Each label must be a non-empty label ID or name.")
		}
		matched := ""
		for _, def := range defs {
			if value == def.id || strings.EqualFold(value, def.name) {
				matched = def.id
				break
			}
		}
		if matched == "" {
			available := make([]string, 0, len(defs))
			for _, def := range defs {
				available = append(available, def.name)
			}
			if len(available) == 0 {
				return nil, mcpErrF(http.StatusBadRequest, "Unknown label “%s”. This board has no labels. Create labels in Kando first.", value)
			}
			return nil, mcpErrF(http.StatusBadRequest, "Unknown label “%s”. Available labels: %s. Use a label ID or name from get_board.", value, strings.Join(available, ", "))
		}
		if !seen[matched] {
			seen[matched] = true
			out = append(out, matched)
		}
	}
	return out, nil
}

func (s *Server) mcpResolveMembers(ctx context.Context, workspaceID string, raw any) ([]string, *mcpAPIError) {
	items, ok := raw.([]any)
	if !ok {
		return nil, mcpErr(http.StatusBadRequest, "members must be an array of member IDs or names.")
	}
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, mcpErr(http.StatusInternalServerError, "Could not load workspace members.")
	}
	out := []string{}
	seen := map[string]bool{}
	for _, rawValue := range items {
		value, ok := rawValue.(string)
		value = strings.TrimSpace(value)
		if !ok || value == "" {
			return nil, mcpErr(http.StatusBadRequest, "Each member must be a non-empty member ID or name.")
		}
		matched := ""
		available := make([]string, 0, len(ws.Members))
		for _, m := range ws.Members {
			available = append(available, m.Name)
			if value == m.ID || strings.EqualFold(value, m.Name) {
				matched = m.ID
				break
			}
		}
		if matched == "" {
			return nil, mcpErrF(http.StatusBadRequest, "Unknown member “%s”. Workspace members: %s. Use a member ID or name from get_board.", value, strings.Join(available, ", "))
		}
		if !seen[matched] {
			seen[matched] = true
			out = append(out, matched)
		}
	}
	return out, nil
}

var mcpCardInputFields = map[string]bool{
	"title": true, "description": true, "priority": true,
	"due_date": true, "start_date": true, "labels": true, "members": true,
}

// mcpApplyCardInput validates and applies the optional card fields shared by
// create_card and update_card. It only accepts safe content fields; sharing,
// permissions, archive state and deletion are never changed through MCP.
func (s *Server) mcpApplyCardInput(ctx context.Context, workspaceID string, board, card, req map[string]any) *mcpAPIError {
	for key := range req {
		if !mcpCardInputFields[key] {
			return mcpErrF(http.StatusBadRequest, "Unknown card field “%s”. Allowed fields: title, description, priority, due_date, start_date, labels, members.", key)
		}
	}
	if raw, ok := req["title"]; ok {
		str, isStr := raw.(string)
		if !isStr {
			return mcpErr(http.StatusBadRequest, "title must be a string.")
		}
		title, apiErr := mcpValidateTitle(str)
		if apiErr != nil {
			return apiErr
		}
		card["title"] = title
	}
	if raw, ok := req["description"]; ok {
		str, isStr := raw.(string)
		if !isStr {
			return mcpErr(http.StatusBadRequest, "description must be a string.")
		}
		if utf8.RuneCountInString(str) > 200000 {
			return mcpErr(http.StatusBadRequest, "description is too long. Use 200000 characters or fewer.")
		}
		card["description"] = str
	}
	if raw, ok := req["priority"]; ok {
		priority, apiErr := mcpValidPriority(raw)
		if apiErr != nil {
			return apiErr
		}
		card["priority"] = priority
	}
	if raw, ok := req["due_date"]; ok {
		value, apiErr := mcpParseDate(raw, "due_date")
		if apiErr != nil {
			return apiErr
		}
		card["dueDate"] = value
	}
	if raw, ok := req["start_date"]; ok {
		value, apiErr := mcpParseDate(raw, "start_date")
		if apiErr != nil {
			return apiErr
		}
		card["startDate"] = value
	}
	if raw, ok := req["labels"]; ok {
		labels, apiErr := mcpResolveLabels(board, raw)
		if apiErr != nil {
			return apiErr
		}
		card["labels"] = labels
	}
	if raw, ok := req["members"]; ok {
		members, apiErr := s.mcpResolveMembers(ctx, workspaceID, raw)
		if apiErr != nil {
			return apiErr
		}
		card["members"] = members
	}
	return nil
}

func mcpRequiredString(req map[string]any, field string) (string, *mcpAPIError) {
	raw, exists := req[field]
	if !exists || raw == nil {
		return "", mcpErrF(http.StatusBadRequest, "%s is required.", field)
	}
	s, ok := raw.(string)
	if !ok {
		return "", mcpErrF(http.StatusBadRequest, "%s must be a string.", field)
	}
	s = strings.TrimSpace(s)
	if s == "" {
		return "", mcpErrF(http.StatusBadRequest, "%s cannot be empty.", field)
	}
	return s, nil
}

func mcpQueryInt(r *http.Request, key string, def, min, max int) (int, *mcpAPIError) {
	raw := strings.TrimSpace(r.URL.Query().Get(key))
	if raw == "" {
		return def, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil {
		return 0, mcpErrF(http.StatusBadRequest, "%s must be a whole number.", key)
	}
	if n < min || n > max {
		return 0, mcpErrF(http.StatusBadRequest, "%s must be between %d and %d.", key, min, max)
	}
	return n, nil
}

func mcpQueryBool(r *http.Request, key string) bool {
	v := strings.ToLower(strings.TrimSpace(r.URL.Query().Get(key)))
	return v == "1" || v == "true" || v == "yes"
}

func mcpSnippet(text, query string) string {
	clean := strings.Join(strings.Fields(text), " ")
	if clean == "" {
		return ""
	}
	runes := []rune(clean)
	lower := []rune(strings.ToLower(clean))
	q := []rune(strings.ToLower(query))
	hit := -1
	if len(q) > 0 && len(q) <= len(lower) {
		for i := 0; i+len(q) <= len(lower); i++ {
			match := true
			for j := range q {
				if lower[i+j] != q[j] {
					match = false
					break
				}
			}
			if match {
				hit = i
				break
			}
		}
	}
	start := 0
	if hit > 40 {
		start = hit - 30
	}
	end := start + 140
	if end > len(runes) {
		end = len(runes)
	}
	snippet := string(runes[start:end])
	if start > 0 {
		snippet = "…" + snippet
	}
	if end < len(runes) {
		snippet += "…"
	}
	return snippet
}

// ---------- read handlers ----------

func (s *Server) handleMCPWorkspaces(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	name := a.Membership.WorkspaceID
	if ws, err := s.loadWorkspace(r.Context(), a.Membership.WorkspaceID); err == nil && ws.Name != "" {
		name = ws.Name
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"workspaces": []map[string]any{{
			"id":   a.Membership.WorkspaceID,
			"name": name,
			"role": a.Membership.Role,
		}},
	})
}

func (s *Server) handleMCPBoards(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	includeArchived := mcpQueryBool(r, "include_archived")
	recs, err := s.mcpReadableBoards(r.Context(), a)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load boards.")
		return
	}
	boards := []map[string]any{}
	for _, rec := range recs {
		meta, err := parseBoardMeta([]byte(rec.Data))
		if err != nil {
			continue
		}
		role, _ := effectiveBoardRole(a.Membership.Role, meta, a.User.ID)
		var board map[string]any
		if err := json.Unmarshal([]byte(rec.Data), &board); err != nil || board == nil {
			continue
		}
		if !includeArchived && mcpBool(board, "archived") {
			continue
		}
		activeLists, activeCards := 0, 0
		for _, rawList := range mcpSlice(board, "lists") {
			list, ok := rawList.(map[string]any)
			if !ok || mcpBool(list, "archived") {
				continue
			}
			activeLists++
			for _, rawCard := range mcpSlice(list, "cards") {
				card, ok := rawCard.(map[string]any)
				if ok && !mcpBool(card, "archived") {
					activeCards++
				}
			}
		}
		boards = append(boards, map[string]any{
			"id":          mcpString(board, "id"),
			"title":       mcpString(board, "title"),
			"description": mcpString(board, "description"),
			"visibility":  meta.Visibility,
			"role":        role,
			"archived":    mcpBool(board, "archived"),
			"list_count":  activeLists,
			"card_count":  activeCards,
			"updated_at":  mcpString(board, "updatedAt"),
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"boards": boards})
}

func (s *Server) handleMCPBoard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	includeArchived := mcpQueryBool(r, "include_archived")
	boardID := r.PathValue("id")
	_, board, meta, apiErr := s.mcpLoadReadableBoard(r.Context(), a, boardID)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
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
	if ws, err := s.loadWorkspace(r.Context(), a.Membership.WorkspaceID); err == nil {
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
			"archived":     mcpBool(list, "archived"),
			"cards":        cardsView,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"board": map[string]any{
		"id":          mcpString(board, "id"),
		"title":       mcpString(board, "title"),
		"description": mcpString(board, "description"),
		"visibility":  meta.Visibility,
		"role":        role,
		"archived":    mcpBool(board, "archived"),
		"labels":      labelsView,
		"members":     membersView,
		"lists":       listsView,
		"updated_at":  mcpString(board, "updatedAt"),
	}})
}

func (s *Server) handleMCPSearch(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("query"))
	if query == "" {
		writeErr(w, http.StatusBadRequest, "query is required. Pass search text in the “query” parameter.")
		return
	}
	limit, apiErr := mcpQueryInt(r, "limit", 20, 1, 50)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardFilter := strings.TrimSpace(r.URL.Query().Get("board_id"))
	if boardFilter != "" {
		if _, _, _, apiErr := s.mcpLoadReadableBoard(r.Context(), a, boardFilter); apiErr != nil {
			writeMCPErr(w, apiErr)
			return
		}
	}
	recs, err := s.mcpReadableBoards(r.Context(), a)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load boards.")
		return
	}
	needle := strings.ToLower(query)
	matches := []map[string]any{}
	truncated := false
searchBoards:
	for _, rec := range recs {
		if boardFilter != "" && rec.ID != boardFilter {
			continue
		}
		var board map[string]any
		if err := json.Unmarshal([]byte(rec.Data), &board); err != nil || mcpBool(board, "archived") {
			continue
		}
		boardMatch, boardSnippet := "", ""
		if strings.Contains(strings.ToLower(mcpString(board, "title")), needle) {
			boardMatch = "board_title"
		} else if strings.Contains(strings.ToLower(mcpString(board, "description")), needle) {
			boardMatch = "board_description"
			boardSnippet = mcpSnippet(mcpString(board, "description"), query)
		}
		if boardMatch != "" {
			if len(matches) >= limit {
				truncated = true
				break searchBoards
			}
			matches = append(matches, map[string]any{
				"type":        "board",
				"board_id":    mcpString(board, "id"),
				"board_title": mcpString(board, "title"),
				"title":       mcpString(board, "title"),
				"match":       boardMatch,
				"snippet":     boardSnippet,
			})
		}
		for _, rawList := range mcpSlice(board, "lists") {
			list, ok := rawList.(map[string]any)
			if !ok || mcpBool(list, "archived") {
				continue
			}
			for _, rawCard := range mcpSlice(list, "cards") {
				card, ok := rawCard.(map[string]any)
				if !ok || mcpBool(card, "archived") {
					continue
				}
				matchField, snippet := "", ""
				commentID, commentAuthor := "", ""
				if strings.Contains(strings.ToLower(mcpString(card, "title")), needle) {
					matchField = "title"
				} else if strings.Contains(strings.ToLower(mcpString(card, "description")), needle) {
					matchField = "description"
					snippet = mcpSnippet(mcpString(card, "description"), query)
				} else {
					for _, rawComment := range mcpSlice(card, "comments") {
						comment, ok := rawComment.(map[string]any)
						if ok && strings.Contains(strings.ToLower(mcpString(comment, "text")), needle) {
							matchField = "comment"
							snippet = mcpSnippet(mcpString(comment, "text"), query)
							commentID = mcpString(comment, "id")
							commentAuthor = mcpString(comment, "author")
							break
						}
					}
					if matchField == "" {
						for _, rawChecklist := range mcpSlice(card, "checklists") {
							checklist, ok := rawChecklist.(map[string]any)
							if !ok {
								continue
							}
							for _, rawItem := range mcpSlice(checklist, "items") {
								item, ok := rawItem.(map[string]any)
								if ok && strings.Contains(strings.ToLower(mcpString(item, "text")), needle) {
									matchField = "checklist"
									snippet = mcpSnippet(mcpString(item, "text"), query)
									break
								}
							}
							if matchField != "" {
								break
							}
						}
					}
				}
				if matchField == "" {
					continue
				}
				if len(matches) >= limit {
					truncated = true
					break searchBoards
				}
				match := map[string]any{
					"type":        "card",
					"board_id":    mcpString(board, "id"),
					"board_title": mcpString(board, "title"),
					"list_id":     mcpString(list, "id"),
					"list_title":  mcpString(list, "title"),
					"card_id":     mcpString(card, "id"),
					"title":       mcpString(card, "title"),
					"match":       matchField,
					"snippet":     snippet,
					"completed":   mcpCardCompleted(board, list, card),
					"due_date":    card["dueDate"],
				}
				if commentID != "" {
					match["comment_id"] = commentID
					match["comment_author"] = commentAuthor
				}
				matches = append(matches, match)
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"query":     query,
		"matches":   matches,
		"truncated": truncated,
	})
}

func (s *Server) handleMCPInbox(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	limit, apiErr := mcpQueryInt(r, "limit", 20, 1, 50)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	unreadOnly := mcpQueryBool(r, "unread_only")
	ctx := r.Context()
	wsID := a.Membership.WorkspaceID
	list, err := s.store.ListNotifications(ctx, wsID, a.User.ID, 200)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load your inbox.")
		return
	}
	notifications := []map[string]any{}
	for _, n := range list {
		if unreadOnly && n.ReadAt != "" {
			continue
		}
		if len(notifications) >= limit {
			break
		}
		notifications = append(notifications, map[string]any{
			"id":         n.ID,
			"type":       n.Type,
			"text":       n.Text,
			"board_id":   n.BoardID,
			"card_id":    n.CardID,
			"actor_id":   n.ActorID,
			"actor_name": n.ActorName,
			"created_at": n.CreatedAt,
			"read":       n.ReadAt != "",
		})
	}
	unread, _ := s.store.UnreadCount(ctx, wsID, a.User.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"unread":        unread,
		"notifications": notifications,
	})
}

func (s *Server) handleMCPDue(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	days, apiErr := mcpQueryInt(r, "days", 7, 0, 365)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardFilter := strings.TrimSpace(r.URL.Query().Get("board_id"))
	if boardFilter != "" {
		if _, _, _, apiErr := s.mcpLoadReadableBoard(r.Context(), a, boardFilter); apiErr != nil {
			writeMCPErr(w, apiErr)
			return
		}
	}
	recs, err := s.mcpReadableBoards(r.Context(), a)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load boards.")
		return
	}
	todayTime := s.now().UTC()
	today := todayTime.Format("2006-01-02")
	cutoff := todayTime.AddDate(0, 0, days).Format("2006-01-02")
	type dueCard struct {
		Due       string
		BoardID   string
		BoardName string
		CardTitle string
		View      map[string]any
	}
	due := []dueCard{}
	for _, rec := range recs {
		if boardFilter != "" && rec.ID != boardFilter {
			continue
		}
		var board map[string]any
		if err := json.Unmarshal([]byte(rec.Data), &board); err != nil || mcpBool(board, "archived") {
			continue
		}
		for _, rawList := range mcpSlice(board, "lists") {
			list, ok := rawList.(map[string]any)
			if !ok || mcpBool(list, "archived") {
				continue
			}
			for _, rawCard := range mcpSlice(list, "cards") {
				card, ok := rawCard.(map[string]any)
				if !ok || mcpBool(card, "archived") || mcpBool(card, "dueDone") {
					continue
				}
				if mcpCardCompleted(board, list, card) {
					continue
				}
				dueDate, _ := card["dueDate"].(string)
				if dueDate == "" || len(dueDate) < 10 {
					continue
				}
				if _, err := time.Parse("2006-01-02", dueDate[:10]); err != nil {
					continue
				}
				if dueDate > cutoff {
					continue
				}
				view := map[string]any{
					"board_id":    mcpString(board, "id"),
					"board_title": mcpString(board, "title"),
					"list_id":     mcpString(list, "id"),
					"list_title":  mcpString(list, "title"),
					"card_id":     mcpString(card, "id"),
					"title":       mcpString(card, "title"),
					"due_date":    dueDate,
					"priority":    mcpString(card, "priority"),
					"overdue":     dueDate < today,
				}
				if mcpString(view, "priority") == "" {
					view["priority"] = "none"
				}
				due = append(due, dueCard{Due: dueDate, BoardID: mcpString(board, "id"), BoardName: mcpString(board, "title"), CardTitle: mcpString(card, "title"), View: view})
			}
		}
	}
	sort.SliceStable(due, func(i, j int) bool {
		if due[i].Due != due[j].Due {
			return due[i].Due < due[j].Due
		}
		if due[i].BoardID != due[j].BoardID {
			return due[i].BoardID < due[j].BoardID
		}
		return due[i].CardTitle < due[j].CardTitle
	})
	if len(due) > 200 {
		due = due[:200]
	}
	cards := make([]map[string]any, 0, len(due))
	for _, item := range due {
		cards = append(cards, item.View)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"today": today,
		"days":  days,
		"cards": cards,
	})
}

// ---------- write handlers ----------

func (s *Server) handleMCPCreateCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	var req map[string]any
	if !readJSON(w, r, &req) {
		return
	}
	if req == nil {
		req = map[string]any{}
	}
	boardID := r.PathValue("id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		rawTitle, exists := req["title"]
		if !exists {
			return nil, mcpErr(http.StatusBadRequest, "title is required.")
		}
		titleStr, ok := rawTitle.(string)
		if !ok {
			return nil, mcpErr(http.StatusBadRequest, "title must be a string.")
		}
		title, apiErr := mcpValidateTitle(titleStr)
		if apiErr != nil {
			return nil, apiErr
		}
		listID, apiErr := mcpRequiredString(req, "list_id")
		if apiErr != nil {
			return nil, apiErr
		}
		_, list, _, found := mcpListByID(board, listID)
		if !found {
			return nil, mcpErr(http.StatusNotFound, "List not found. Use get_board to see current list IDs.")
		}
		if mcpBool(list, "archived") {
			return nil, mcpErrF(http.StatusBadRequest, "List “%s” is archived. Pick an active list.", mcpString(list, "title"))
		}
		cardID := mcpNewID("card")
		card := map[string]any{
			"id":           cardID,
			"title":        title,
			"description":  "",
			"labels":       []string{},
			"members":      []string{},
			"startDate":    nil,
			"dueDate":      nil,
			"dueDone":      false,
			"priority":     "none",
			"customFields": map[string]any{},
			"recurrence":   map[string]any{"frequency": "none", "endDate": nil},
			"links":        []any{},
			"parentId":     nil,
			"subtaskDone":  false,
			"votes":        []any{},
			"watchers":     []any{},
			"time":         map[string]any{"estimateMinutes": nil, "trackedMinutes": 0, "timerStartedAt": nil},
			"checklists":   []any{},
			"comments":     []any{},
			"attachments":  []any{},
			"cover":        nil,
			"linkPreviews": map[string]any{},
			"activity":     []any{},
			"history":      []any{},
			"archived":     false,
			"archivedAt":   nil,
			"createdAt":    nowStr,
			"updatedAt":    nowStr,
		}
		input := map[string]any{}
		for key, value := range req {
			if key != "list_id" {
				input[key] = value
			}
		}
		if apiErr := s.mcpApplyCardInput(r.Context(), a.Membership.WorkspaceID, board, card, input); apiErr != nil {
			return nil, apiErr
		}
		card["title"] = title
		mcpAppendActivity(card, "created", "created this card")
		list["cards"] = append(mcpSlice(list, "cards"), card)
		list["sort"] = nil
		mcpAppendBoardActivity(board, "card-added", fmt.Sprintf("added card “%s” to “%s”", title, mcpString(list, "title")))
		return map[string]any{
			"card":    mcpCardSummary(board, list, card, true),
			"list_id": listID,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleMCPUpdateCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	var req map[string]any
	if !readJSON(w, r, &req) {
		return
	}
	if req == nil {
		req = map[string]any{}
	}
	if len(req) == 0 {
		writeErr(w, http.StatusBadRequest, "Provide at least one field to update: title, description, priority, due_date, start_date, labels or members.")
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found || mcpBool(loc.card, "archived") {
			return nil, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see current card IDs.")
		}
		if apiErr := s.mcpApplyCardInput(r.Context(), a.Membership.WorkspaceID, board, loc.card, req); apiErr != nil {
			return nil, apiErr
		}
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "updated", "updated this card")
		return map[string]any{
			"card":    mcpCardSummary(board, loc.list, loc.card, true),
			"list_id": mcpString(loc.list, "id"),
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPMoveCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	var req map[string]any
	if !readJSON(w, r, &req) {
		return
	}
	if req == nil {
		req = map[string]any{}
	}
	listID, apiErr := mcpRequiredString(req, "list_id")
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	if apiErr := mcpCheckFields(req, "card move", "list_id,position,index"); apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	position, index, apiErr := mcpParsePosition(req)
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, fromListID, enteringDone, leavingDone, apiErr := mcpMoveCard(board, cardID, listID, position, index)
		if apiErr != nil {
			return nil, apiErr
		}
		loc.card["updatedAt"] = nowStr
		return map[string]any{
			"card":         mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":      listID,
			"from_list_id": fromListID,
			"completed":    mcpCardCompleted(board, loc.list, loc.card),
			"entered_done": enteringDone,
			"left_done":    leavingDone,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPCompleteCard(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found || mcpBool(loc.card, "archived") {
			return nil, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see current card IDs.")
		}
		doneListID := ""
		for _, rawList := range mcpSlice(board, "lists") {
			list, ok := rawList.(map[string]any)
			if ok && !mcpBool(list, "archived") && mcpBool(list, "isDoneList") {
				doneListID = mcpString(list, "id")
				break
			}
		}
		if doneListID == "" {
			already := mcpBool(loc.card, "subtaskDone")
			if !already {
				loc.card["subtaskDone"] = true
				loc.card["updatedAt"] = nowStr
				mcpAppendActivity(loc.card, "completed", "marked this card complete")
				mcpAppendBoardActivity(board, "card-completed", fmt.Sprintf("completed “%s”", mcpString(loc.card, "title")))
			}
			return map[string]any{
				"card":              mcpCardSummary(board, loc.list, loc.card, true),
				"list_id":           mcpString(loc.list, "id"),
				"method":            "flag",
				"completed":         true,
				"already_completed": already,
			}, nil
		}
		if mcpString(loc.list, "id") == doneListID {
			return map[string]any{
				"card":              mcpCardSummary(board, loc.list, loc.card, true),
				"list_id":           doneListID,
				"method":            "done_list",
				"completed":         true,
				"already_completed": true,
			}, nil
		}
		// Move to the bottom of the Done list so the board keeps the same
		// completion rule as the web app.
		loc, _, _, _, apiErr := mcpMoveCard(board, cardID, doneListID, "bottom", -1)
		if apiErr != nil {
			return nil, apiErr
		}
		loc.card["updatedAt"] = nowStr
		return map[string]any{
			"card":              mcpCardSummary(board, loc.list, loc.card, true),
			"list_id":           doneListID,
			"method":            "done_list",
			"completed":         true,
			"already_completed": false,
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleMCPAddComment(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	var req map[string]any
	if !readJSON(w, r, &req) {
		return
	}
	if req == nil {
		req = map[string]any{}
	}
	rawText, exists := req["text"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "text is required.")
		return
	}
	textStr, isStr := rawText.(string)
	if !isStr {
		writeErr(w, http.StatusBadRequest, "text must be a string.")
		return
	}
	text := strings.TrimSpace(textStr)
	if text == "" {
		writeErr(w, http.StatusBadRequest, "Comment text cannot be empty.")
		return
	}
	if utf8.RuneCountInString(text) > 20000 {
		writeErr(w, http.StatusBadRequest, "Comment text is too long. Use 20000 characters or fewer.")
		return
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found || mcpBool(loc.card, "archived") {
			return nil, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see current card IDs.")
		}
		comment := map[string]any{
			"id":        mcpNewID("comment"),
			"author":    a.User.DisplayName,
			"text":      text,
			"createdAt": nowStr,
			"editedAt":  nil,
			"reactions": map[string]any{},
		}
		loc.card["comments"] = append(mcpSlice(loc.card, "comments"), comment)
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "comment", "commented")
		return map[string]any{
			"card_id": cardID,
			"list_id": mcpString(loc.list, "id"),
			"comment": map[string]any{
				"id":         mcpString(comment, "id"),
				"author":     mcpString(comment, "author"),
				"text":       mcpString(comment, "text"),
				"created_at": mcpString(comment, "createdAt"),
			},
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}

func (s *Server) handleMCPAddChecklist(w http.ResponseWriter, r *http.Request) {
	a, ok := s.requireMCPToken(w, r)
	if !ok {
		return
	}
	var req map[string]any
	if !readJSON(w, r, &req) {
		return
	}
	if req == nil {
		req = map[string]any{}
	}
	rawItems, exists := req["items"]
	if !exists {
		writeErr(w, http.StatusBadRequest, "items is required. Provide at least one checklist item as a string.")
		return
	}
	itemsRaw, isSlice := rawItems.([]any)
	if !isSlice || len(itemsRaw) == 0 {
		writeErr(w, http.StatusBadRequest, "items must be a non-empty array of strings.")
		return
	}
	if len(itemsRaw) > 100 {
		writeErr(w, http.StatusBadRequest, "Use 100 checklist items or fewer.")
		return
	}
	itemTexts := make([]string, 0, len(itemsRaw))
	for _, raw := range itemsRaw {
		str, ok := raw.(string)
		str = strings.TrimSpace(str)
		if !ok || str == "" {
			writeErr(w, http.StatusBadRequest, "Each checklist item must be a non-empty string.")
			return
		}
		if utf8.RuneCountInString(str) > 500 {
			writeErr(w, http.StatusBadRequest, "Use 500 characters or fewer for each checklist item.")
			return
		}
		itemTexts = append(itemTexts, str)
	}
	title := "Checklist"
	if rawTitle, exists := req["title"]; exists && rawTitle != nil {
		str, ok := rawTitle.(string)
		if !ok {
			writeErr(w, http.StatusBadRequest, "title must be a string.")
			return
		}
		str = strings.TrimSpace(str)
		if str != "" {
			if utf8.RuneCountInString(str) > 120 {
				writeErr(w, http.StatusBadRequest, "Use 120 characters or fewer for the checklist title.")
				return
			}
			title = str
		}
	}
	boardID := r.PathValue("id")
	cardID := r.PathValue("card_id")
	resp, apiErr := s.mcpMutateBoard(r, a, boardID, func(board map[string]any, now time.Time, nowStr string) (map[string]any, *mcpAPIError) {
		loc, found := mcpLocateCard(board, cardID)
		if !found || mcpBool(loc.card, "archived") {
			return nil, mcpErr(http.StatusNotFound, "Card not found in active cards. Use get_board to see current card IDs.")
		}
		checklistID := mcpNewID("checklist")
		itemsView := make([]map[string]any, 0, len(itemTexts))
		items := make([]any, 0, len(itemTexts))
		for _, text := range itemTexts {
			item := map[string]any{
				"id":   mcpNewID("item"),
				"text": text,
				"done": false,
			}
			items = append(items, item)
			itemsView = append(itemsView, map[string]any{
				"id":   mcpString(item, "id"),
				"text": text,
				"done": false,
			})
		}
		checklist := map[string]any{
			"id":    checklistID,
			"title": title,
			"items": items,
		}
		loc.card["checklists"] = append(mcpSlice(loc.card, "checklists"), checklist)
		loc.card["updatedAt"] = nowStr
		mcpAppendActivity(loc.card, "checklist", fmt.Sprintf("added checklist “%s”", title))
		return map[string]any{
			"card_id": cardID,
			"list_id": mcpString(loc.list, "id"),
			"checklist": map[string]any{
				"id":    checklistID,
				"title": title,
				"items": itemsView,
			},
		}, nil
	})
	if apiErr != nil {
		writeMCPErr(w, apiErr)
		return
	}
	writeJSON(w, http.StatusCreated, resp)
}
