package server

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

// Browser web push. Opt-in per browser: the web app asks for Notification
// permission, subscribes through the browser's push service and posts the
// subscription here. Notifications go out for mentions (alone or in a
// comment), card assignment and cards due soon. Unsubscribing removes the
// browser row; a 404/410 from the push service removes it automatically.
//
// Disabled cleanly when VAPID keys are missing: /api/push/config returns
// enabled:false and the UI hides the opt-in.

func pushConfigured() (*vapidConfig, bool) {
	keys, err := loadVAPID()
	if err != nil {
		return nil, false
	}
	return keys, true
}

func init() {
	registerIntegrationRoutes(func(s *Server, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/push/config", s.handlePushConfig)
		mux.HandleFunc("POST /api/push/subscribe", s.handlePushSubscribe)
		mux.HandleFunc("DELETE /api/push/unsubscribe", s.handlePushUnsubscribe)
	})
	integrationListeners = append(integrationListeners, pushListener)
	pushBroadcastHook = pushMentionEvent
}

func (s *Server) handlePushConfig(w http.ResponseWriter, r *http.Request) {
	keys, ok := pushConfigured()
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "publicKey": "", "subject": ""})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":   true,
		"publicKey": keys.PublicKey,
		"subject":   keys.Subject,
	})
}

type pushSubscribeRequest struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
	UserAgent string `json:"userAgent"`
}

func (s *Server) handlePushSubscribe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	if _, enabled := pushConfigured(); !enabled {
		writeErr(w, http.StatusBadRequest, "Browser push is not configured on this server.")
		return
	}
	var req pushSubscribeRequest
	if !readJSON(w, r, &req) {
		return
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if _, err := validateOutboundURL(endpoint, s.webhookAllowPrivate); err != nil {
		writeErr(w, http.StatusBadRequest, "That push subscription endpoint is not valid.")
		return
	}
	p256dh := strings.TrimSpace(req.Keys.P256dh)
	authKey := strings.TrimSpace(req.Keys.Auth)
	pubBytes, err := decodeBase64URL(p256dh)
	if err != nil || len(pubBytes) != 65 || pubBytes[0] != 0x04 {
		writeErr(w, http.StatusBadRequest, "The push subscription public key is not valid.")
		return
	}
	authBytes, err := decodeBase64URL(authKey)
	if err != nil || len(authBytes) != 16 {
		writeErr(w, http.StatusBadRequest, "The push subscription auth secret is not valid.")
		return
	}
	ctx := r.Context()
	if err := s.store.EnsurePushSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the push subscription.")
		return
	}
	id, _ := auth.NewID("psh")
	if id == "" {
		id = "psh_" + user.ID
	}
	sub := &store.PushSubscription{
		ID:          id,
		WorkspaceID: m.WorkspaceID,
		UserID:      user.ID,
		Endpoint:    endpoint,
		P256dh:      p256dh,
		Auth:        authKey,
		UserAgent:   truncateRunes(strings.TrimSpace(req.UserAgent), 160),
		CreatedAt:   store.FormatTime(s.now()),
	}
	if err := s.store.SavePushSubscription(ctx, sub); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the push subscription.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type pushUnsubscribeRequest struct {
	Endpoint string `json:"endpoint"`
}

func (s *Server) handlePushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	var req pushUnsubscribeRequest
	if !readJSON(w, r, &req) {
		return
	}
	endpoint := strings.TrimSpace(req.Endpoint)
	if endpoint == "" {
		writeErr(w, http.StatusBadRequest, "Provide the subscription endpoint to remove.")
		return
	}
	ctx := r.Context()
	if err := s.store.EnsurePushSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not remove the push subscription.")
		return
	}
	if err := s.store.DeletePushSubscription(ctx, m.WorkspaceID, user.ID, endpoint); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not remove the push subscription.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func truncateRunes(value string, max int) string {
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
}

type pushPayload struct {
	Title  string `json:"title"`
	Body   string `json:"body"`
	URL    string `json:"url"`
	Tag    string `json:"tag"`
	Type   string `json:"type"`
	Board  string `json:"boardId,omitempty"`
	CardID string `json:"cardId,omitempty"`
}

// sendPushToUser encrypts payload for every browser subscription of a user
// and removes subscriptions the push service reports as gone.
func (s *Server) sendPushToUser(ctx context.Context, wsID, userID string, payload pushPayload) int {
	if _, ok := pushConfigured(); !ok || userID == "" {
		return 0
	}
	if err := s.store.EnsurePushSchema(ctx); err != nil {
		return 0
	}
	subs, err := s.store.ListPushSubscriptionsByUser(ctx, wsID, userID)
	if err != nil {
		return 0
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return 0
	}
	sent := 0
	for _, sub := range subs {
		res := s.sendWebPush(ctx, sub, raw)
		nowStr := store.FormatTime(s.now())
		switch {
		case res.Expired:
			_ = s.store.DeletePushSubscriptionByEndpoint(ctx, sub.Endpoint)
		case res.Err != nil:
			_ = s.store.MarkPushSubscriptionResult(ctx, sub.ID, "", res.Err.Error())
		default:
			_ = s.store.MarkPushSubscriptionResult(ctx, sub.ID, nowStr, "")
			sent++
		}
	}
	return sent
}

// pushMentionEvent mirrors a new in-app mention notification to browsers.
func pushMentionEvent(workspaceID string, ev Event) {
	if ev.Type != "notification" {
		return
	}
	data, ok := ev.Data.(map[string]any)
	if !ok {
		return
	}
	n, ok := data["notification"].(*store.Notification)
	if !ok || n == nil || n.Type != "mention" {
		return
	}
	userID := strings.TrimSpace(n.UserID)
	if userID == "" {
		return
	}
	payload := pushPayload{
		Title:  "You were mentioned",
		Body:   n.Text,
		URL:    "/board/" + n.BoardID,
		Tag:    n.ID,
		Type:   "mention",
		Board:  n.BoardID,
		CardID: n.CardID,
	}
	srv := mentionPushServer
	if srv == nil {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		srv.sendPushToUser(ctx, workspaceID, userID, payload)
	}()
}

// mentionPushServer is the active Server instance for the mention hook,
// which runs without a Server receiver. integrationRoutes() sets it on the
// first request.
var mentionPushServer *Server

// pushListener notifies assignees and card members when cards are assigned
// or become due soon.
func pushListener(s *Server, ctx context.Context, wsID string, events []boardEvent, actor *store.User, nowStr string) {
	if _, ok := pushConfigured(); !ok {
		return
	}
	if err := s.store.EnsurePushSchema(context.Background()); err != nil {
		return
	}
	var tasks []struct {
		userID  string
		payload pushPayload
	}
	for _, ev := range events {
		switch ev.Event {
		case "card.assigned":
			added, _ := ev.Extra["members"].([]string)
			for _, userID := range added {
				if actor != nil && actor.ID == userID {
					continue
				}
				tasks = append(tasks, struct {
					userID  string
					payload pushPayload
				}{userID, pushPayload{
					Title:  "Card assigned to you",
					Body:   ev.CardTitle,
					URL:    "/board/" + ev.BoardID,
					Tag:    "assign-" + ev.CardID,
					Type:   "assignment",
					Board:  ev.BoardID,
					CardID: ev.CardID,
				}})
			}
		case "card.due_soon":
			due := ""
			if ev.Extra != nil {
				due, _ = ev.Extra["dueDate"].(string)
			}
			for _, userID := range s.pushCardMembers(ctx, wsID, ev.BoardID, ev.CardID) {
				body := ev.CardTitle
				if due != "" {
					body = ev.CardTitle + " is due " + due
				}
				tasks = append(tasks, struct {
					userID  string
					payload pushPayload
				}{userID, pushPayload{
					Title:  "Card due soon",
					Body:   body,
					URL:    "/board/" + ev.BoardID,
					Tag:    "due-" + ev.CardID + "-" + due,
					Type:   "due_soon",
					Board:  ev.BoardID,
					CardID: ev.CardID,
				}})
			}
		}
	}
	if len(tasks) == 0 {
		return
	}
	go func() {
		cctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		for _, task := range tasks {
			s.sendPushToUser(cctx, wsID, task.userID, task.payload)
		}
	}()
}

// pushCardMembers returns the member ids of one card.
func (s *Server) pushCardMembers(ctx context.Context, wsID, boardID, cardID string) []string {
	rec, err := s.store.GetBoard(ctx, boardID)
	if err != nil || rec.WorkspaceID != wsID {
		return nil
	}
	var board map[string]any
	if err := json.Unmarshal([]byte(rec.Data), &board); err != nil {
		return nil
	}
	cards, _ := snapshotBoardCards(board)
	snap, ok := cards[cardID]
	if !ok {
		return nil
	}
	out := []string{}
	if arr, ok := snap.card["members"].([]any); ok {
		for _, raw := range arr {
			if m, ok := raw.(string); ok && m != "" {
				out = append(out, m)
			}
		}
	}
	return out
}
