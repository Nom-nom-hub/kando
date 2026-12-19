package server

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

// Webhook event names. The same list is returned to the Admin UI so the event
// picker never drifts from what the server emits.
var webhookEventNames = []string{
	"card.created",
	"card.moved",
	"card.updated",
	"card.commented",
	"card.assigned",
	"card.due_soon",
	"board.created",
}

const (
	webhookUserAgent   = "Kando-Webhook/1.0"
	webhookMaxAttempts = 5
	webhookTimeout     = 10 * time.Second
)

var webhookBackoff = []time.Duration{
	5 * time.Second,
	30 * time.Second,
	2 * time.Minute,
	10 * time.Minute,
}

func validWebhookEvent(name string) bool {
	for _, ev := range webhookEventNames {
		if ev == name {
			return true
		}
	}
	return false
}

// normalizeWebhookEvents validates an event list and returns the stored form
// ("*" for all events, otherwise a comma-separated list).
func normalizeWebhookEvents(events []string) (string, error) {
	if len(events) == 0 {
		return "*", nil
	}
	seen := map[string]bool{}
	out := []string{}
	for _, raw := range events {
		name := strings.ToLower(strings.TrimSpace(raw))
		if name == "*" || name == "all" {
			return "*", nil
		}
		if name == "" {
			continue
		}
		if !validWebhookEvent(name) {
			return "", fmt.Errorf("Unknown webhook event %q.", name)
		}
		if !seen[name] {
			seen[name] = true
			out = append(out, name)
		}
	}
	if len(out) == 0 {
		return "*", nil
	}
	sort.Strings(out)
	return strings.Join(out, ","), nil
}

func webhookEventsForView(stored string) []string {
	if strings.TrimSpace(stored) == "*" || strings.TrimSpace(stored) == "" {
		out := make([]string, len(webhookEventNames))
		copy(out, webhookEventNames)
		return out
	}
	return store.ParseEventList(stored)
}

func webhookSubscribed(stored, event string) bool {
	if strings.TrimSpace(stored) == "*" || strings.TrimSpace(stored) == "" {
		return true
	}
	for _, part := range store.ParseEventList(stored) {
		if part == event {
			return true
		}
	}
	return false
}

func (s *Server) webhookClient() *http.Client {
	if s.webhookHTTP != nil {
		return s.webhookHTTP
	}
	return newSafeHTTPClient(webhookTimeout)
}

func (s *Server) kickIntegrations() {
	if s.integrationKick == nil {
		return
	}
	select {
	case s.integrationKick <- struct{}{}:
	default:
	}
}

// ---------- card event detection ----------

type boardEvent struct {
	Event         string
	BoardID       string
	BoardTitle    string
	CardID        string
	CardTitle     string
	ListID        string
	ListTitle     string
	FromListID    string
	FromListTitle string
	Extra         map[string]any
}

type cardSnapshot struct {
	card      map[string]any
	listID    string
	listTitle string
}

func snapshotBoardCards(board map[string]any) (map[string]cardSnapshot, []string) {
	out := map[string]cardSnapshot{}
	order := []string{}
	lists, _ := board["lists"].([]any)
	for _, rawList := range lists {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		listID := mapString(list, "id")
		listName := listTitle(list)
		cards, _ := list["cards"].([]any)
		for _, rawCard := range cards {
			card, ok := rawCard.(map[string]any)
			if !ok {
				continue
			}
			id := mapString(card, "id")
			if id == "" {
				continue
			}
			if _, exists := out[id]; !exists {
				order = append(order, id)
			}
			out[id] = cardSnapshot{card: card, listID: listID, listTitle: listName}
		}
	}
	return out, order
}

func stringSetFromAny(raw any) map[string]bool {
	out := map[string]bool{}
	arr, _ := raw.([]any)
	for _, item := range arr {
		if s, ok := item.(string); ok && s != "" {
			out[s] = true
		}
	}
	return out
}

func cardContentWithoutMeta(card map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range card {
		switch k {
		case "updatedAt", "comments", "members", "history":
			continue
		}
		out[k] = v
	}
	return out
}

func commentIDs(card map[string]any) map[string]bool {
	out := map[string]bool{}
	arr, _ := card["comments"].([]any)
	for _, raw := range arr {
		if m, ok := raw.(map[string]any); ok {
			if id := mapString(m, "id"); id != "" {
				out[id] = true
			}
		}
	}
	return out
}

// diffBoardEvents compares two board snapshots and returns the card events
// that the change caused. The list order of the new board decides the output
// order so deliveries are deterministic.
func (s *Server) diffBoardEvents(prev, next map[string]any, boardID string) []boardEvent {
	prevCards, _ := snapshotBoardCards(prev)
	nextCards, order := snapshotBoardCards(next)
	boardName := strings.TrimSpace(mapString(next, "title"))
	if boardName == "" {
		boardName = strings.TrimSpace(mapString(prev, "title"))
	}
	var out []boardEvent
	base := func(cardID string, nextSnap cardSnapshot) boardEvent {
		return boardEvent{
			BoardID:    boardID,
			BoardTitle: boardName,
			CardID:     cardID,
			CardTitle:  cardTitle(nextSnap.card),
			ListID:     nextSnap.listID,
			ListTitle:  nextSnap.listTitle,
		}
	}
	for _, id := range order {
		nextSnap := nextCards[id]
		if mapString(nextSnap.card, "archived") == "true" {
			continue
		}
		prevSnap, existed := prevCards[id]
		if !existed {
			ev := base(id, nextSnap)
			ev.Event = "card.created"
			out = append(out, ev)
			continue
		}
		if prevSnap.listID != nextSnap.listID {
			ev := base(id, nextSnap)
			ev.Event = "card.moved"
			ev.FromListID = prevSnap.listID
			ev.FromListTitle = prevSnap.listTitle
			out = append(out, ev)
		}
		prevComments := commentIDs(prevSnap.card)
		newComments := 0
		if arr, ok := nextSnap.card["comments"].([]any); ok {
			for _, raw := range arr {
				if m, ok := raw.(map[string]any); ok {
					cid := mapString(m, "id")
					if cid != "" && !prevComments[cid] {
						newComments++
					}
				}
			}
		}
		if newComments > 0 {
			ev := base(id, nextSnap)
			ev.Event = "card.commented"
			ev.Extra = map[string]any{"newComments": newComments}
			out = append(out, ev)
		}
		prevMembers := stringSetFromAny(prevSnap.card["members"])
		addedMembers := []string{}
		if arr, ok := nextSnap.card["members"].([]any); ok {
			for _, raw := range arr {
				if m, ok := raw.(string); ok && m != "" && !prevMembers[m] {
					addedMembers = append(addedMembers, m)
				}
			}
		}
		if len(addedMembers) > 0 {
			ev := base(id, nextSnap)
			ev.Event = "card.assigned"
			ev.Extra = map[string]any{"members": addedMembers}
			out = append(out, ev)
		}
		if !jsonEqual(cardContentWithoutMeta(prevSnap.card), cardContentWithoutMeta(nextSnap.card)) {
			ev := base(id, nextSnap)
			ev.Event = "card.updated"
			out = append(out, ev)
		}
	}
	return out
}

// emitBoardEvents fires integration events for a saved board change. It is
// called after the board is stored, with the previous and new snapshots.
func (s *Server) emitBoardEvents(ctx context.Context, wsID, boardID string, prev, next map[string]any, actor *store.User, nowStr string) {
	events := s.diffBoardEvents(prev, next, boardID)
	if len(events) == 0 {
		return
	}
	s.emitIntegrationEvents(ctx, wsID, events, actor, nowStr)
}

// integrationListener receives board events for one integration (Slack, push,
// ...). Each integration registers itself from its own file.
type integrationListener func(s *Server, ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string)

var integrationListeners []integrationListener

func (s *Server) emitIntegrationEvents(ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string) {
	s.enqueueWebhookEvent(ctx, wsID, events, actor, nowStr)
	for _, listener := range integrationListeners {
		listener(s, ctx, wsID, events, actor, nowStr)
	}
}

func (s *Server) buildEventPayload(wsID string, ev boardEvent, actor *store.User, nowStr string) map[string]any {
	data := map[string]any{
		"board": map[string]any{"id": ev.BoardID, "title": ev.BoardTitle},
		"card": map[string]any{
			"id":        ev.CardID,
			"title":     ev.CardTitle,
			"listId":    ev.ListID,
			"listTitle": ev.ListTitle,
		},
	}
	if ev.FromListID != "" {
		data["fromList"] = map[string]any{"id": ev.FromListID, "title": ev.FromListTitle}
	}
	if actor != nil {
		data["actor"] = map[string]any{"id": actor.ID, "name": actor.DisplayName, "email": actor.Email}
	}
	for k, v := range ev.Extra {
		data[k] = v
	}
	id, _ := auth.NewID("evt")
	if id == "" {
		id = "evt_" + strconv.FormatInt(time.Now().UnixNano(), 10)
	}
	return map[string]any{
		"id":          id,
		"event":       ev.Event,
		"createdAt":   nowStr,
		"workspaceId": wsID,
		"data":        data,
	}
}

// enqueueWebhookEvent stores one pending delivery per subscribed webhook for
// each event in the batch.
func (s *Server) enqueueWebhookEvent(ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string) {
	webhooks, err := s.store.ListWebhooks(ctx, wsID)
	if err != nil || len(webhooks) == 0 {
		return
	}
	queued := false
	for _, ev := range events {
		subscribed := make([]store.Webhook, 0, len(webhooks))
		for _, w := range webhooks {
			if w.Enabled && webhookSubscribed(w.Events, ev.Event) {
				subscribed = append(subscribed, w)
			}
		}
		if len(subscribed) == 0 {
			continue
		}
		payload := s.buildEventPayload(wsID, ev, actor, nowStr)
		body, err := json.Marshal(payload)
		if err != nil {
			continue
		}
		for _, w := range subscribed {
			id, _ := auth.NewID("whd")
			if id == "" {
				continue
			}
			d := &store.WebhookDelivery{
				ID:            id,
				WebhookID:     w.ID,
				WorkspaceID:   wsID,
				Event:         ev.Event,
				Payload:       string(body),
				Status:        "pending",
				NextAttemptAt: nowStr,
				CreatedAt:     nowStr,
			}
			if err := s.store.AddWebhookDelivery(ctx, d); err == nil {
				queued = true
			}
		}
	}
	if queued {
		s.kickIntegrations()
	}
}

// ---------- outbound delivery ----------

// signWebhookBody returns the HMAC-SHA256 signature over "<timestamp>.<body>".
func signWebhookBody(secret, timestamp string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp))
	mac.Write([]byte("."))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func (s *Server) sendWebhookRequest(ctx context.Context, targetURL, secret, event, deliveryID string, body []byte, now time.Time) (int, error) {
	if _, err := validateOutboundURL(targetURL, s.webhookAllowPrivate); err != nil {
		return 0, err
	}
	timestamp := strconv.FormatInt(now.Unix(), 10)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", webhookUserAgent)
	req.Header.Set("X-Kando-Event", event)
	req.Header.Set("X-Kando-Delivery", deliveryID)
	req.Header.Set("X-Kando-Timestamp", timestamp)
	req.Header.Set("X-Kando-Signature", signWebhookBody(secret, timestamp, body))
	resp, err := s.webhookClient().Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return resp.StatusCode, fmt.Errorf("receiver answered HTTP %d", resp.StatusCode)
	}
	return resp.StatusCode, nil
}

// processWebhookDeliveries sends every due pending delivery once and returns
// how many rows it handled. Retries are rescheduled with backoff.
func (s *Server) processWebhookDeliveries(ctx context.Context) int {
	now := s.now()
	nowStr := store.FormatTime(now)
	due, err := s.store.DueWebhookDeliveries(ctx, nowStr, 20)
	if err != nil {
		return 0
	}
	processed := 0
	for _, d := range due {
		processed++
		hook, err := s.store.GetWebhook(ctx, d.WorkspaceID, d.WebhookID)
		if err != nil || !hook.Enabled {
			d.Status = "failed"
			d.LastError = "Webhook was removed or disabled."
			d.Attempts++
			_ = s.store.FinishWebhookDelivery(ctx, &d)
			continue
		}
		secret, err := s.decryptSecret(hook.SecretCipher)
		if err != nil {
			d.Status = "failed"
			d.LastError = "The signing secret could not be read."
			d.Attempts++
			_ = s.store.FinishWebhookDelivery(ctx, &d)
			continue
		}
		status, sendErr := s.sendWebhookRequest(ctx, hook.URL, secret, d.Event, d.ID, []byte(d.Payload), now)
		d.Attempts++
		d.LastStatus = status
		if sendErr == nil {
			d.Status = "delivered"
			d.LastError = ""
			d.DeliveredAt = nowStr
		} else {
			d.LastError = sendErr.Error()
			if d.Attempts >= webhookMaxAttempts {
				d.Status = "failed"
			} else {
				backoff := webhookBackoff[len(webhookBackoff)-1]
				idx := d.Attempts - 1
				if idx < 0 {
					idx = 0
				}
				if idx < len(webhookBackoff) {
					backoff = webhookBackoff[idx]
				}
				d.Status = "pending"
				d.NextAttemptAt = store.FormatTime(now.Add(backoff))
			}
		}
		_ = s.store.FinishWebhookDelivery(ctx, &d)
		_ = s.store.UpdateWebhookStatus(ctx, hook.WorkspaceID, hook.ID, status, nowStr, d.LastError)
	}
	return processed
}

// RunDueSoonEvents emits card.due_soon for cards due today or tomorrow that
// were not yet announced for the same due date.
func (s *Server) RunDueSoonEvents(ctx context.Context) int {
	now := s.now().UTC()
	today := now.Format("2006-01-02")
	tomorrow := now.AddDate(0, 0, 1).Format("2006-01-02")
	workspaces, err := s.store.ListWorkspaces(ctx)
	if err != nil {
		return 0
	}
	wsIDs := map[string]bool{WorkspaceID: true}
	for _, w := range workspaces {
		wsIDs[w.ID] = true
	}
	sent := 0
	nowStr := store.FormatTime(now)
	for wsID := range wsIDs {
		boards, err := s.store.ListBoards(ctx, wsID)
		if err != nil {
			continue
		}
		for _, rec := range boards {
			var board map[string]any
			if json.Unmarshal([]byte(rec.Data), &board) != nil || board == nil {
				continue
			}
			cards, order := snapshotBoardCards(board)
			var events []boardEvent
			for _, cardID := range order {
				snap := cards[cardID]
				card := snap.card
				if mapString(card, "archived") == "true" {
					continue
				}
				if done, _ := card["dueDone"].(bool); done {
					continue
				}
				dueStr := strings.TrimSpace(mapString(card, "dueDate"))
				if dueStr == "" {
					continue
				}
				// "Due soon" means the card is due today or tomorrow. Overdue
				// cards are handled by the overdue filters and are not included.
				if dueStr != today && dueStr != tomorrow {
					continue
				}
				if already, _ := s.store.DueNotified(ctx, cardID, dueStr); already {
					continue
				}
				if err := s.store.MarkDueNotified(ctx, cardID, dueStr, nowStr); err != nil {
					continue
				}
				events = append(events, boardEvent{
					Event:      "card.due_soon",
					BoardID:    rec.ID,
					BoardTitle: strings.TrimSpace(mapString(board, "title")),
					CardID:     cardID,
					CardTitle:  cardTitle(card),
					ListID:     snap.listID,
					ListTitle:  snap.listTitle,
					Extra:      map[string]any{"dueDate": dueStr},
				})
				sent++
			}
			if len(events) > 0 {
				s.emitIntegrationEvents(ctx, wsID, events, nil, nowStr)
			}
		}
	}
	return sent
}

// runIntegrationLoop delivers queued webhooks and checks due dates while the
// server runs.
func (s *Server) runIntegrationLoop(ctx context.Context) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	ticks := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-s.integrationKick:
			s.processWebhookDeliveries(ctx)
		case <-ticker.C:
			s.processWebhookDeliveries(ctx)
			ticks++
			if ticks%12 == 0 {
				s.RunDueSoonEvents(ctx)
			}
		}
	}
}

// Routes are registered into the integration mux (see integrations_router.go),
// which the integration middleware checks before the core mux.
func init() {
	registerIntegrationRoutes(func(s *Server, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/admin/webhooks", s.handleListWebhooks)
		mux.HandleFunc("POST /api/admin/webhooks", s.handleCreateWebhook)
		mux.HandleFunc("PATCH /api/admin/webhooks/{id}", s.handleUpdateWebhook)
		mux.HandleFunc("DELETE /api/admin/webhooks/{id}", s.handleDeleteWebhook)
		mux.HandleFunc("GET /api/admin/webhooks/{id}/deliveries", s.handleListWebhookDeliveries)
		mux.HandleFunc("POST /api/admin/webhooks/{id}/test", s.handleTestWebhook)
	})
}

// ---------- HTTP handlers (workspace Admin only) ----------

type webhookView struct {
	ID             string   `json:"id"`
	URL            string   `json:"url"`
	Description    string   `json:"description"`
	Events         []string `json:"events"`
	Enabled        bool     `json:"enabled"`
	CreatedAt      string   `json:"createdAt"`
	LastStatus     int      `json:"lastStatus"`
	LastDeliveryAt string   `json:"lastDeliveryAt"`
	LastError      string   `json:"lastError,omitempty"`
}

func webhookViewOf(w store.Webhook) webhookView {
	return webhookView{
		ID:             w.ID,
		URL:            w.URL,
		Description:    w.Description,
		Events:         webhookEventsForView(w.Events),
		Enabled:        w.Enabled,
		CreatedAt:      w.CreatedAt,
		LastStatus:     w.LastStatus,
		LastDeliveryAt: w.LastDeliveryAt,
		LastError:      w.LastError,
	}
}

func (s *Server) handleListWebhooks(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	hooks, err := s.store.ListWebhooks(r.Context(), m.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load webhooks.")
		return
	}
	views := make([]webhookView, 0, len(hooks))
	for _, h := range hooks {
		views = append(views, webhookViewOf(h))
	}
	writeJSON(w, http.StatusOK, map[string]any{"webhooks": views, "events": webhookEventNames})
}

type createWebhookRequest struct {
	URL         string   `json:"url"`
	Description string   `json:"description"`
	Events      []string `json:"events"`
}

func (s *Server) handleCreateWebhook(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req createWebhookRequest
	if !readJSON(w, r, &req) {
		return
	}
	target, err := validateOutboundURL(req.URL, s.webhookAllowPrivate)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	events, err := normalizeWebhookEvents(req.Events)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	desc := strings.TrimSpace(req.Description)
	if len([]rune(desc)) > 120 {
		writeErr(w, http.StatusBadRequest, "Use 120 characters or fewer for the description.")
		return
	}
	secret, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the signing secret.")
		return
	}
	cipherText, err := s.encryptSecret(secret)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not store the signing secret.")
		return
	}
	id, _ := auth.NewID("whk")
	nowStr := store.FormatTime(s.now())
	hook := &store.Webhook{
		ID:           id,
		WorkspaceID:  m.WorkspaceID,
		URL:          target,
		Description:  desc,
		SecretCipher: cipherText,
		Events:       events,
		Enabled:      true,
		CreatedBy:    user.ID,
		CreatedAt:    nowStr,
	}
	if err := s.store.CreateWebhook(r.Context(), hook); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the webhook.")
		return
	}
	// The raw signing secret is returned only in this response.
	writeJSON(w, http.StatusCreated, map[string]any{"webhook": webhookViewOf(*hook), "secret": secret})
}

type updateWebhookRequest struct {
	URL         *string   `json:"url"`
	Description *string   `json:"description"`
	Events      *[]string `json:"events"`
	Enabled     *bool     `json:"enabled"`
}

func (s *Server) handleUpdateWebhook(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	hook, err := s.store.GetWebhook(r.Context(), m.WorkspaceID, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Webhook not found.")
		return
	}
	var req updateWebhookRequest
	if !readJSON(w, r, &req) {
		return
	}
	if req.URL != nil {
		target, err := validateOutboundURL(*req.URL, s.webhookAllowPrivate)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		hook.URL = target
	}
	if req.Description != nil {
		desc := strings.TrimSpace(*req.Description)
		if len([]rune(desc)) > 120 {
			writeErr(w, http.StatusBadRequest, "Use 120 characters or fewer for the description.")
			return
		}
		hook.Description = desc
	}
	if req.Events != nil {
		events, err := normalizeWebhookEvents(*req.Events)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		hook.Events = events
	}
	if req.Enabled != nil {
		hook.Enabled = *req.Enabled
	}
	if err := s.store.UpdateWebhook(r.Context(), hook); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the webhook.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"webhook": webhookViewOf(*hook)})
}

func (s *Server) handleDeleteWebhook(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if _, err := s.store.GetWebhook(r.Context(), m.WorkspaceID, r.PathValue("id")); err != nil {
		writeErr(w, http.StatusNotFound, "Webhook not found.")
		return
	}
	if err := s.store.DeleteWebhook(r.Context(), m.WorkspaceID, r.PathValue("id")); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not delete the webhook.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleListWebhookDeliveries(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	hook, err := s.store.GetWebhook(r.Context(), m.WorkspaceID, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Webhook not found.")
		return
	}
	deliveries, err := s.store.ListWebhookDeliveries(r.Context(), m.WorkspaceID, hook.ID, 50)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the delivery log.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deliveries": deliveries})
}

func (s *Server) handleTestWebhook(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	hook, err := s.store.GetWebhook(r.Context(), m.WorkspaceID, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Webhook not found.")
		return
	}
	secret, err := s.decryptSecret(hook.SecretCipher)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "The signing secret could not be read.")
		return
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	payload := map[string]any{
		"id":          "evt_test",
		"event":       "webhook.test",
		"createdAt":   nowStr,
		"workspaceId": m.WorkspaceID,
		"data": map[string]any{
			"message": "This is a test delivery from Kando.",
			"actor":   map[string]any{"id": user.ID, "name": user.DisplayName, "email": user.Email},
		},
	}
	body, _ := json.Marshal(payload)
	id, _ := auth.NewID("whd")
	delivery := &store.WebhookDelivery{
		ID:            id,
		WebhookID:     hook.ID,
		WorkspaceID:   m.WorkspaceID,
		Event:         "webhook.test",
		Payload:       string(body),
		Status:        "pending",
		Attempts:      1,
		NextAttemptAt: nowStr,
		CreatedAt:     nowStr,
	}
	status, sendErr := s.sendWebhookRequest(r.Context(), hook.URL, secret, "webhook.test", id, body, now)
	delivery.LastStatus = status
	if sendErr == nil {
		delivery.Status = "delivered"
		delivery.DeliveredAt = nowStr
	} else {
		delivery.Status = "failed"
		delivery.LastError = sendErr.Error()
	}
	_ = s.store.AddWebhookDelivery(r.Context(), delivery)
	_ = s.store.UpdateWebhookStatus(r.Context(), m.WorkspaceID, hook.ID, status, nowStr, delivery.LastError)
	response := map[string]any{
		"ok":         sendErr == nil,
		"status":     status,
		"deliveryId": id,
		"error":      "",
	}
	if sendErr != nil {
		response["error"] = sendErr.Error()
	}
	writeJSON(w, http.StatusOK, response)
}
