package server

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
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

// slackEventNames are the board events that can be posted to Slack. The
// default (no selection) is created, assigned, moved and due soon; comments
// are opt-in to keep the channel quiet.
var slackEventNames = []string{
	"card.created",
	"card.assigned",
	"card.moved",
	"card.due_soon",
	"card.commented",
}

var slackDefaultEvents = map[string]bool{
	"card.created":  true,
	"card.assigned": true,
	"card.moved":    true,
	"card.due_soon": true,
}

const slackTestMessage = ":wave: Kando test message. Your Slack connection works."

func slackEventAllowed(stored, event string) bool {
	known := false
	for _, name := range slackEventNames {
		if name == event {
			known = true
			break
		}
	}
	if !known {
		return false
	}
	raw := strings.TrimSpace(stored)
	if raw == "" {
		return slackDefaultEvents[event]
	}
	if raw == "*" {
		return true
	}
	for _, part := range store.ParseEventList(raw) {
		if part == event {
			return true
		}
	}
	return false
}

func slackEventsForView(stored string) []string {
	raw := strings.TrimSpace(stored)
	if raw == "" {
		out := []string{}
		for _, name := range slackEventNames {
			if slackDefaultEvents[name] {
				out = append(out, name)
			}
		}
		return out
	}
	if raw == "*" {
		out := make([]string, len(slackEventNames))
		copy(out, slackEventNames)
		return out
	}
	return store.ParseEventList(raw)
}

func normalizeSlackEvents(events []string) (string, error) {
	if len(events) == 0 {
		return "", nil
	}
	seen := map[string]bool{}
	out := []string{}
	for _, raw := range events {
		name := strings.ToLower(strings.TrimSpace(raw))
		if name == "" {
			continue
		}
		ok := false
		for _, allowed := range slackEventNames {
			if allowed == name {
				ok = true
				break
			}
		}
		if !ok {
			return "", fmt.Errorf("Unknown Slack event %q.", name)
		}
		if !seen[name] {
			seen[name] = true
			out = append(out, name)
		}
	}
	if len(out) == len(slackEventNames) {
		return "*", nil
	}
	if len(out) == 0 {
		return "", nil
	}
	return strings.Join(out, ","), nil
}

// slackMessageText formats one board event as a short Slack message.
func slackMessageText(ev boardEvent, actor *store.User) string {
	who := ""
	if actor != nil && strings.TrimSpace(actor.DisplayName) != "" {
		who = " by " + actor.DisplayName
	}
	card := ev.CardTitle
	if card == "" {
		card = ev.CardID
	}
	board := ev.BoardTitle
	if board == "" {
		board = ev.BoardID
	}
	switch ev.Event {
	case "card.created":
		return fmt.Sprintf(":card_index: *%s* was created in _%s_%s — %s", card, ev.ListTitle, who, board)
	case "card.assigned":
		return fmt.Sprintf(":bust_in_silhouette: *%s* was assigned%s — %s", card, who, board)
	case "card.moved":
		return fmt.Sprintf(":arrow_right: *%s* moved from _%s_ to _%s_%s — %s", card, ev.FromListTitle, ev.ListTitle, who, board)
	case "card.due_soon":
		due := ""
		if ev.Extra != nil {
			if d, ok := ev.Extra["dueDate"].(string); ok && d != "" {
				due = " (due " + d + ")"
			}
		}
		return fmt.Sprintf(":alarm_clock: *%s* is due soon%s — %s", card, due, board)
	case "card.commented":
		return fmt.Sprintf(":speech_balloon: New comment on *%s*%s — %s", card, who, board)
	case "board.created":
		return fmt.Sprintf(":sparkles: New board *%s* was created%s", board, who)
	}
	return fmt.Sprintf("*%s*: %s — %s", ev.Event, card, board)
}

func (s *Server) sendSlackMessage(ctx context.Context, targetURL, text string) (int, error) {
	if _, err := validateOutboundURL(targetURL, s.webhookAllowPrivate); err != nil {
		return 0, err
	}
	body, err := json.Marshal(map[string]string{"text": text})
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Kando-Slack/1.0")
	resp, err := s.webhookClient().Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("Slack answered HTTP %d", resp.StatusCode)
	}
	return resp.StatusCode, nil
}

// deliverSlackEvents posts each matching event to the workspace's Slack
// incoming webhook and records the last delivery result.
func (s *Server) deliverSlackEvents(ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string) {
	if len(events) == 0 {
		return
	}
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		return
	}
	sl, err := s.store.GetSlackIntegration(ctx, wsID)
	if err != nil || !sl.Enabled || sl.WebhookCipher == "" {
		return
	}
	target, err := s.decryptSecret(sl.WebhookCipher)
	if err != nil {
		_ = s.store.UpdateSlackStatus(ctx, wsID, 0, nowStr, "The Slack webhook could not be read.")
		return
	}
	var lastStatus int
	var lastErr error
	sent := 0
	for _, ev := range events {
		if !slackEventAllowed(sl.Events, ev.Event) {
			continue
		}
		status, sendErr := s.sendSlackMessage(ctx, target, slackMessageText(ev, actor))
		sent++
		lastStatus, lastErr = status, sendErr
		if sendErr != nil {
			break
		}
	}
	if sent == 0 {
		return
	}
	msg := ""
	if lastErr != nil {
		msg = lastErr.Error()
	}
	_ = s.store.UpdateSlackStatus(ctx, wsID, lastStatus, nowStr, msg)
}

// slackListener forwards board events to Slack in the background so a slow
// Slack endpoint never slows down a board save.
func slackListener(s *Server, ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string) {
	if !s.slackConfigured(wsID) {
		return
	}
	copied := append([]boardEvent(nil), events...)
	go func() {
		cctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		s.deliverSlackEvents(cctx, wsID, copied, actor, nowStr)
	}()
}

func (s *Server) slackConfigured(wsID string) bool {
	if err := s.store.EnsureSlackSchema(context.Background()); err != nil {
		return false
	}
	sl, err := s.store.GetSlackIntegration(context.Background(), wsID)
	return err == nil && sl.Enabled && sl.WebhookCipher != ""
}

func init() {
	integrationListeners = append(integrationListeners, slackListener)
	registerIntegrationRoutes(func(s *Server, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/admin/slack", s.handleGetSlack)
		mux.HandleFunc("PUT /api/admin/slack", s.handlePutSlack)
		mux.HandleFunc("DELETE /api/admin/slack", s.handleDeleteSlack)
		mux.HandleFunc("POST /api/admin/slack/test", s.handleTestSlack)
		mux.HandleFunc("POST /api/admin/slack/command-token", s.handleCreateSlackCommandToken)
		mux.HandleFunc("DELETE /api/admin/slack/command-token", s.handleDeleteSlackCommandToken)
		mux.HandleFunc("POST /api/slack/commands", s.handleSlackCommand)
	})
}

// ---------- admin handlers ----------

type slackView struct {
	Connected       bool     `json:"connected"`
	Channel         string   `json:"channel"`
	Events          []string `json:"events"`
	Enabled         bool     `json:"enabled"`
	LastStatus      int      `json:"lastStatus"`
	LastDeliveryAt  string   `json:"lastDeliveryAt"`
	LastError       string   `json:"lastError,omitempty"`
	CommandHint     string   `json:"commandTokenHint"`
	CommandURL      string   `json:"commandUrl"`
	AvailableEvents []string `json:"availableEvents"`
}

func commandURLFor(s *Server, r *http.Request) string {
	base := s.baseURL
	if base == "" {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		base = scheme + "://" + r.Host
	}
	return base + "/api/slack/commands"
}

func (s *Server) handleGetSlack(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
		return
	}
	view := slackView{Events: slackEventsForView(""), AvailableEvents: slackEventNames, CommandURL: commandURLFor(s, r)}
	sl, err := s.store.GetSlackIntegration(ctx, m.WorkspaceID)
	if err == nil {
		view.Connected = sl.WebhookCipher != ""
		view.Channel = sl.Channel
		view.Events = slackEventsForView(sl.Events)
		view.Enabled = sl.Enabled
		view.LastStatus = sl.LastStatus
		view.LastDeliveryAt = sl.LastDeliveryAt
		view.LastError = sl.LastError
		view.CommandHint = sl.CommandTokenHint
	} else if !errors.Is(err, store.ErrNotFound) {
		writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"slack": view})
}

type putSlackRequest struct {
	WebhookURL string   `json:"webhookUrl"`
	Channel    string   `json:"channel"`
	Events     []string `json:"events"`
	Enabled    *bool    `json:"enabled"`
}

func (s *Server) handlePutSlack(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req putSlackRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the Slack connection.")
		return
	}
	sl, err := s.store.GetSlackIntegration(ctx, m.WorkspaceID)
	if err != nil {
		if !errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
			return
		}
		sl = &store.SlackIntegration{WorkspaceID: m.WorkspaceID, Events: "", Enabled: true}
	}
	rawURL := strings.TrimSpace(req.WebhookURL)
	if rawURL != "" {
		target, err := validateOutboundURL(rawURL, s.webhookAllowPrivate)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		cipherText, err := s.encryptSecret(target)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not store the Slack webhook.")
			return
		}
		sl.WebhookCipher = cipherText
		if sl.CreatedAt == "" {
			sl.CreatedAt = store.FormatTime(s.now())
		}
		sl.CreatedBy = user.ID
	}
	if sl.WebhookCipher == "" {
		writeErr(w, http.StatusBadRequest, "Enter your Slack incoming webhook URL.")
		return
	}
	channel := strings.TrimSpace(req.Channel)
	if len([]rune(channel)) > 80 {
		writeErr(w, http.StatusBadRequest, "Use 80 characters or fewer for the channel name.")
		return
	}
	sl.Channel = channel
	events, err := normalizeSlackEvents(req.Events)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	sl.Events = events
	if req.Enabled != nil {
		sl.Enabled = *req.Enabled
	}
	if sl.CreatedAt == "" {
		sl.CreatedAt = store.FormatTime(s.now())
	}
	if err := s.store.SaveSlackIntegration(ctx, sl); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the Slack connection.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"slack": s.slackViewOf(r, sl)})
}

func (s *Server) slackViewOf(r *http.Request, sl *store.SlackIntegration) slackView {
	return slackView{
		Connected:       sl.WebhookCipher != "",
		Channel:         sl.Channel,
		Events:          slackEventsForView(sl.Events),
		Enabled:         sl.Enabled,
		LastStatus:      sl.LastStatus,
		LastDeliveryAt:  sl.LastDeliveryAt,
		LastError:       sl.LastError,
		CommandHint:     sl.CommandTokenHint,
		CommandURL:      commandURLFor(s, r),
		AvailableEvents: slackEventNames,
	}
}

func (s *Server) handleDeleteSlack(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if err := s.store.EnsureSlackSchema(r.Context()); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not disconnect Slack.")
		return
	}
	if err := s.store.DeleteSlackIntegration(r.Context(), m.WorkspaceID); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not disconnect Slack.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleTestSlack(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
		return
	}
	sl, err := s.store.GetSlackIntegration(ctx, m.WorkspaceID)
	if err != nil || sl.WebhookCipher == "" {
		writeErr(w, http.StatusBadRequest, "Connect Slack before sending a test message.")
		return
	}
	target, err := s.decryptSecret(sl.WebhookCipher)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "The Slack webhook could not be read.")
		return
	}
	nowStr := store.FormatTime(s.now())
	status, sendErr := s.sendSlackMessage(ctx, target, slackTestMessage)
	errText := ""
	if sendErr != nil {
		errText = sendErr.Error()
	}
	_ = s.store.UpdateSlackStatus(ctx, m.WorkspaceID, status, nowStr, errText)
	resp := map[string]any{"ok": sendErr == nil, "status": status, "error": errText}
	writeJSON(w, http.StatusOK, resp)
}

func slackTokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func (s *Server) handleCreateSlackCommandToken(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the command token.")
		return
	}
	sl, err := s.store.GetSlackIntegration(ctx, m.WorkspaceID)
	if err != nil {
		if !errors.Is(err, store.ErrNotFound) {
			writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
			return
		}
		writeErr(w, http.StatusBadRequest, "Connect Slack before creating a command token.")
		return
	}
	token, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the command token.")
		return
	}
	hash := slackTokenHash(token)
	sl.CommandTokenHash = hash
	sl.CommandTokenHint = token[:4] + "…" + token[len(token)-4:]
	if err := s.store.SaveSlackIntegration(ctx, sl); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the command token.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"token": token, "commandUrl": commandURLFor(s, r)})
}

func (s *Server) handleDeleteSlackCommandToken(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not revoke the command token.")
		return
	}
	sl, err := s.store.GetSlackIntegration(ctx, m.WorkspaceID)
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
		writeErr(w, http.StatusInternalServerError, "Could not load the Slack connection.")
		return
	}
	sl.CommandTokenHash = ""
	sl.CommandTokenHint = ""
	if err := s.store.SaveSlackIntegration(ctx, sl); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not revoke the command token.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// ---------- inbound slash command ----------

func slackReply(w http.ResponseWriter, text string) {
	writeJSON(w, http.StatusOK, map[string]any{"response_type": "ephemeral", "text": text})
}

func constantTimeHashEqual(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1
}

// handleSlackCommand creates a card from a Slack slash command. Slack posts a
// form with `text` (the card title) and `token`. The workspace is found from
// the token hash; the card goes to the first list of the chosen board (by id
// or title, else the first board in the workspace).
func (s *Server) handleSlackCommand(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		writeErr(w, http.StatusBadRequest, "Could not read the Slack command.")
		return
	}
	token := strings.TrimSpace(r.FormValue("token"))
	if token == "" {
		token = strings.TrimSpace(r.Header.Get("X-Kando-Slack-Token"))
	}
	ctx := r.Context()
	if err := s.store.EnsureSlackSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Slack commands are not available right now.")
		return
	}
	hash := slackTokenHash(token)
	sl, err := s.store.FindSlackByCommandTokenHash(ctx, hash)
	if err != nil || sl == nil || !constantTimeHashEqual(sl.CommandTokenHash, hash) {
		writeErr(w, http.StatusUnauthorized, "Invalid Slack command token.")
		return
	}
	title := strings.TrimSpace(r.FormValue("text"))
	if title == "" {
		slackReply(w, "Type a card title: /kando <title> [| board name]")
		return
	}
	boardQuery := strings.TrimSpace(r.FormValue("board"))
	if idx := strings.Index(title, "|"); idx > 0 {
		if boardQuery == "" {
			boardQuery = strings.TrimSpace(title[idx+1:])
		}
		title = strings.TrimSpace(title[:idx])
	}
	if title == "" {
		slackReply(w, "Type a card title: /kando <title> [| board name]")
		return
	}
	runes := []rune(title)
	if len(runes) > 200 {
		title = string(runes[:200])
	}
	recs, err := s.store.ListBoards(ctx, sl.WorkspaceID)
	if err != nil || len(recs) == 0 {
		slackReply(w, "No boards found in this workspace. Create a board in Kando first.")
		return
	}
	var chosen *store.BoardRecord
	firstReadable := (*store.BoardRecord)(nil)
	for i := range recs {
		rec := &recs[i]
		var meta boardMeta
		if json.Unmarshal([]byte(rec.Data), &meta) != nil {
			continue
		}
		if firstReadable == nil && meta.Visibility != "private" {
			firstReadable = rec
		}
		if boardQuery != "" && (strings.EqualFold(meta.ID, boardQuery) || strings.EqualFold(strings.TrimSpace(meta.Title), boardQuery)) {
			chosen = rec
			break
		}
	}
	if chosen == nil && boardQuery == "" {
		chosen = firstReadable
	}
	if chosen == nil {
		slackReply(w, fmt.Sprintf("Board “%s” was not found.", boardQuery))
		return
	}

	s.boardMu.Lock()
	defer s.boardMu.Unlock()
	fresh, err := s.store.GetBoard(ctx, chosen.ID)
	if err != nil || fresh.WorkspaceID != sl.WorkspaceID {
		slackReply(w, "Board not found.")
		return
	}
	var prevMap, board map[string]any
	if json.Unmarshal([]byte(fresh.Data), &prevMap) != nil || prevMap == nil {
		slackReply(w, "Board data is damaged.")
		return
	}
	if json.Unmarshal([]byte(fresh.Data), &board) != nil || board == nil {
		slackReply(w, "Board data is damaged.")
		return
	}
	lists, _ := board["lists"].([]any)
	var targetList map[string]any
	for _, raw := range lists {
		list, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		if archived, _ := list["archived"].(bool); archived {
			continue
		}
		targetList = list
		break
	}
	if targetList == nil {
		slackReply(w, "This board has no open list to add the card to.")
		return
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	cardID, _ := auth.NewID("card")
	if cardID == "" {
		cardID = fmt.Sprintf("card-%d", now.UnixNano())
	}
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
		"links":        []any{},
		"parentId":     nil,
		"checklists":   []any{},
		"comments":     []any{},
		"attachments":  []any{},
		"activity":     []any{},
		"history":      []any{},
		"archived":     false,
		"archivedAt":   nil,
		"createdAt":    nowStr,
		"updatedAt":    nowStr,
	}
	cards, _ := targetList["cards"].([]any)
	targetList["cards"] = append(cards, card)
	targetList["sort"] = nil
	prevRaw := []byte(fresh.Data)
	normalized, newMeta, _, err := normalizeBoardWrite(prevRaw, board, "Slack", nowStr)
	if err != nil {
		slackReply(w, "The card could not be created.")
		return
	}
	revision, err := s.store.UpdateBoard(ctx, chosen.ID, sl.WorkspaceID, string(normalized), "Slack", nowStr)
	if err != nil {
		slackReply(w, "The card could not be saved.")
		return
	}
	s.broadcastBoard(ctx, sl.WorkspaceID, newMeta, Event{Type: "board", Data: map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  revision,
		"updatedBy": "Slack",
		"updatedAt": nowStr,
	}}, nil)
	s.emitBoardEvents(ctx, sl.WorkspaceID, chosen.ID, prevMap, board, nil, nowStr)
	listTitle := strings.TrimSpace(mapString(targetList, "title"))
	boardTitle := strings.TrimSpace(mapString(board, "title"))
	slackReply(w, fmt.Sprintf("Created card “%s” in %s → %s.", title, boardTitle, listTitle))
}
