package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"kando/internal/store"
)

// newIntegrationEnv starts a test server with a signed-in workspace Admin.
// Tests that send to a local httptest receiver set webhookAllowPrivate=true
// themselves; the default keeps the SSRF guard active.
func newIntegrationEnv(t *testing.T, mode string) (*testEnv, *testClient) {
	t.Helper()
	env := newTestEnv(t, nil)
	env.srv.serverModeForTest(mode)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	return env, admin
}

// serverModeForTest flips the server mode for tests that check hosted-only
// behaviour. Existing suites only use the default self-hosted mode.
func (s *Server) serverModeForTest(mode string) {
	if mode == "" {
		return
	}
	s.mode = mode
}

type receivedWebhook struct {
	Event     string
	Delivery  string
	Timestamp string
	Signature string
	Body      []byte
}

func verifyWebhookSignature(secret string, r receivedWebhook) bool {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(r.Timestamp))
	mac.Write([]byte("."))
	mac.Write(r.Body)
	want := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(want), []byte(r.Signature))
}

func TestWebhookAdminCRUDSecretShownOnceAndSSRFBlocked(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	// Non-admins cannot manage webhooks.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member@example.com", "displayName": "Member", "password": "password123", "role": "Member",
	}, http.StatusCreated)
	memberClient := env.client()
	memberClient.login("member@example.com", "password123")
	memberClient.must("GET", "/api/admin/webhooks", nil, http.StatusForbidden)

	// Internal targets are refused.
	bad := []string{
		"http://127.0.0.1:8080/hook",
		"http://localhost/hook",
		"http://10.1.2.3/hook",
		"http://192.168.1.5/hook",
		"http://169.254.169.254/latest/meta-data",
		"http://[::1]/hook",
		"http://100.64.0.1/hook",
		"http://service.internal/hook",
		"ftp://example.com/hook",
		"https://user:pass@example.com/hook",
	}
	for _, raw := range bad {
		admin.must("POST", "/api/admin/webhooks", map[string]any{"url": raw}, http.StatusBadRequest)
	}

	created := admin.must("POST", "/api/admin/webhooks", map[string]any{
		"url":         "https://example.com/hooks/kando",
		"description": "My hook",
		"events":      []string{"card.created", "card.moved"},
	}, http.StatusCreated)
	var resp struct {
		Webhook webhookView `json:"webhook"`
		Secret  string      `json:"secret"`
	}
	if err := json.Unmarshal(created, &resp); err != nil {
		t.Fatalf("decode create: %v", err)
	}
	if resp.Secret == "" || len(resp.Secret) < 20 {
		t.Fatalf("secret should be shown once at creation: %q", resp.Secret)
	}
	if resp.Webhook.ID == "" || len(resp.Webhook.Events) != 2 {
		t.Fatalf("unexpected webhook view: %+v", resp.Webhook)
	}

	// The list never returns the secret.
	listRaw := admin.must("GET", "/api/admin/webhooks", nil, http.StatusOK)
	if strings.Contains(string(listRaw), resp.Secret) || strings.Contains(string(listRaw), "secretCipher") {
		t.Fatalf("list leaked the webhook secret: %s", string(listRaw))
	}
	// The stored secret is encrypted, not plain text.
	hooks, err := env.srv.Store().ListWebhooks(context.Background(), WorkspaceID)
	if err != nil || len(hooks) != 1 {
		t.Fatalf("stored webhooks: %v %v", hooks, err)
	}
	if hooks[0].SecretCipher == resp.Secret || strings.Contains(hooks[0].SecretCipher, resp.Secret) {
		t.Fatalf("secret stored in plain text")
	}

	// Unknown event names are refused.
	admin.must("POST", "/api/admin/webhooks", map[string]any{
		"url": "https://example.com/hook", "events": []string{"card.exploded"},
	}, http.StatusBadRequest)

	// Update, then delete.
	admin.must("PATCH", "/api/admin/webhooks/"+resp.Webhook.ID, map[string]any{
		"enabled": false, "events": []string{},
	}, http.StatusOK)
	updated, _ := env.srv.Store().GetWebhook(context.Background(), WorkspaceID, resp.Webhook.ID)
	if updated.Enabled || updated.Events != "*" {
		t.Fatalf("update did not apply: %+v", updated)
	}
	admin.must("DELETE", "/api/admin/webhooks/"+resp.Webhook.ID, nil, http.StatusOK)
	admin.must("GET", "/api/admin/webhooks/"+resp.Webhook.ID+"/deliveries", nil, http.StatusNotFound)
}

func TestValidateOutboundURLRejectsInternalHosts(t *testing.T) {
	for _, raw := range []string{
		"http://127.0.0.1/x", "http://10.0.0.1/x", "http://[::ffff:127.0.0.1]/x",
		"http://host.localhost/x", "http://0.0.0.0/x", "javascript:alert(1)", "",
	} {
		if _, err := validateOutboundURL(raw, false); err == nil {
			t.Errorf("expected %q to be rejected", raw)
		}
	}
	if got, err := validateOutboundURL("https://example.com/hook", false); err != nil || got != "https://example.com/hook" {
		t.Errorf("public URL rejected: %v %v", got, err)
	}
}

func TestWebhookDeliverySignsRetriesAndLogs(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true

	var mu sync.Mutex
	received := []receivedWebhook{}
	failFirst := true
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		received = append(received, receivedWebhook{
			Event:     r.Header.Get("X-Kando-Event"),
			Delivery:  r.Header.Get("X-Kando-Delivery"),
			Timestamp: r.Header.Get("X-Kando-Timestamp"),
			Signature: r.Header.Get("X-Kando-Signature"),
			Body:      body,
		})
		fail := failFirst
		failFirst = false
		mu.Unlock()
		if fail {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	created := admin.must("POST", "/api/admin/webhooks", map[string]any{
		"url": receiver.URL + "/hook", "events": []string{"card.created"},
	}, http.StatusCreated)
	var hookResp struct {
		Webhook webhookView `json:"webhook"`
		Secret  string      `json:"secret"`
	}
	_ = json.Unmarshal(created, &hookResp)

	// Create a board with no cards, then add a card through the board API.
	empty := boardFixture("board-1", "Roadmap", "workspace")
	first := empty["lists"].([]any)[0].(map[string]any)
	first["cards"] = []any{}
	admin.must("POST", "/api/boards", map[string]any{"board": empty}, http.StatusCreated)

	withCard := cloneMap(t, empty)
	withCard["lists"].([]any)[0].(map[string]any)["cards"] = []any{
		map[string]any{"id": "card-9", "title": "New card", "comments": []any{}, "activity": []any{}},
	}
	admin.must("PUT", "/api/boards/board-1", map[string]any{"board": withCard}, http.StatusOK)

	// First delivery fails with HTTP 500 and is scheduled for retry.
	if n := env.srv.processWebhookDeliveries(context.Background()); n != 1 {
		t.Fatalf("processed %d deliveries, want 1", n)
	}
	deliveries, err := env.srv.Store().ListWebhookDeliveries(context.Background(), WorkspaceID, hookResp.Webhook.ID, 10)
	if err != nil || len(deliveries) != 1 {
		t.Fatalf("deliveries: %v %v", deliveries, err)
	}
	if deliveries[0].Status != "pending" || deliveries[0].Attempts != 1 || deliveries[0].LastStatus != 500 {
		t.Fatalf("expected pending retry after 500: %+v", deliveries[0])
	}
	if deliveries[0].NextAttemptAt <= deliveries[0].CreatedAt {
		t.Fatalf("retry was not delayed: %+v", deliveries[0])
	}

	// Nothing is sent before the backoff passes.
	if n := env.srv.processWebhookDeliveries(context.Background()); n != 0 {
		t.Fatalf("processed %d deliveries before backoff, want 0", n)
	}
	env.clock.Advance(6 * time.Second)
	if n := env.srv.processWebhookDeliveries(context.Background()); n != 1 {
		t.Fatalf("processed %d deliveries after backoff, want 1", n)
	}
	deliveries, _ = env.srv.Store().ListWebhookDeliveries(context.Background(), WorkspaceID, hookResp.Webhook.ID, 10)
	if deliveries[0].Status != "delivered" || deliveries[0].Attempts != 2 || deliveries[0].LastStatus != 200 {
		t.Fatalf("expected delivered on retry: %+v", deliveries[0])
	}
	hook, _ := env.srv.Store().GetWebhook(context.Background(), WorkspaceID, hookResp.Webhook.ID)
	if hook.LastStatus != 200 {
		t.Fatalf("webhook last status = %d, want 200", hook.LastStatus)
	}

	mu.Lock()
	calls := append([]receivedWebhook{}, received...)
	mu.Unlock()
	if len(calls) != 2 {
		t.Fatalf("receiver got %d calls, want 2", len(calls))
	}
	firstCall := calls[0]
	if firstCall.Event != "card.created" {
		t.Fatalf("event header = %q", firstCall.Event)
	}
	if !verifyWebhookSignature(hookResp.Secret, firstCall) {
		t.Fatalf("signature did not verify")
	}
	if firstCall.Delivery == "" || firstCall.Timestamp == "" {
		t.Fatalf("missing delivery or timestamp header")
	}
	var payload struct {
		Event string `json:"event"`
		Data  struct {
			Card struct {
				ID    string `json:"id"`
				Title string `json:"title"`
			} `json:"card"`
		} `json:"data"`
	}
	if err := json.Unmarshal(firstCall.Body, &payload); err != nil || payload.Event != "card.created" || payload.Data.Card.ID != "card-9" {
		t.Fatalf("unexpected payload: %s", string(firstCall.Body))
	}

	// The test-send button delivers a synchronous test event and logs it.
	admin.must("POST", "/api/admin/webhooks/"+hookResp.Webhook.ID+"/test", nil, http.StatusOK)
	deliveries, _ = env.srv.Store().ListWebhookDeliveries(context.Background(), WorkspaceID, hookResp.Webhook.ID, 10)
	if len(deliveries) != 2 || deliveries[0].Event != "webhook.test" || deliveries[0].Status != "delivered" {
		t.Fatalf("test delivery not logged: %+v", deliveries)
	}
}

func TestDiffBoardEventsDetectsCardChanges(t *testing.T) {
	env := newTestEnv(t, nil)
	mkBoard := func(lists ...map[string]any) map[string]any {
		arr := make([]any, 0, len(lists))
		for _, l := range lists {
			arr = append(arr, l)
		}
		return map[string]any{"id": "b1", "title": "Board", "lists": arr}
	}
	todo := map[string]any{"id": "l1", "title": "To do", "cards": []any{
		map[string]any{"id": "c1", "title": "One", "updatedAt": "v1", "members": []any{}, "comments": []any{}},
		map[string]any{"id": "c2", "title": "Two", "updatedAt": "v1", "members": []any{}, "comments": []any{}},
	}}
	done := map[string]any{"id": "l2", "title": "Done", "cards": []any{}}
	prev := mkBoard(todo, done)

	next := mkBoard(
		map[string]any{"id": "l1", "title": "To do", "cards": []any{
			map[string]any{"id": "c1", "title": "One changed", "updatedAt": "v2", "members": []any{"u1"},
				"comments": []any{map[string]any{"id": "cm1", "text": "hi"}}},
			map[string]any{"id": "c3", "title": "Three", "updatedAt": "v2", "members": []any{}, "comments": []any{}},
		}},
		map[string]any{"id": "l2", "title": "Done", "cards": []any{
			map[string]any{"id": "c2", "title": "Two", "updatedAt": "v2", "members": []any{}, "comments": []any{}},
		}},
	)
	events := env.srv.diffBoardEvents(prev, next, "b1")
	got := map[string][]string{}
	for _, ev := range events {
		got[ev.Event] = append(got[ev.Event], ev.CardID)
	}
	if fmt.Sprint(got["card.created"]) != "[c3]" {
		t.Errorf("card.created = %v", got["card.created"])
	}
	if fmt.Sprint(got["card.moved"]) != "[c2]" {
		t.Errorf("card.moved = %v", got["card.moved"])
	}
	if fmt.Sprint(got["card.updated"]) != "[c1]" {
		t.Errorf("card.updated = %v", got["card.updated"])
	}
	if fmt.Sprint(got["card.commented"]) != "[c1]" {
		t.Errorf("card.commented = %v", got["card.commented"])
	}
	if fmt.Sprint(got["card.assigned"]) != "[c1]" {
		t.Errorf("card.assigned = %v", got["card.assigned"])
	}
	// No change means no events.
	if again := env.srv.diffBoardEvents(next, next, "b1"); len(again) != 0 {
		t.Errorf("unchanged board produced events: %+v", again)
	}
}

func TestDueSoonEventFiresOncePerDueDate(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	admin.must("POST", "/api/admin/webhooks", map[string]any{
		"url": receiver.URL + "/hook", "events": []string{"card.due_soon"},
	}, http.StatusCreated)

	// The test clock is 2026-12-17 09:00 UTC, so tomorrow is 2026-12-18.
	board := boardFixture("board-due", "Due board", "workspace")
	board["lists"].([]any)[0].(map[string]any)["cards"] = []any{
		map[string]any{"id": "card-due", "title": "Ship it", "dueDate": "2026-12-18", "comments": []any{}, "activity": []any{}},
		map[string]any{"id": "card-later", "title": "Later", "dueDate": "2026-12-30", "comments": []any{}, "activity": []any{}},
	}
	admin.must("POST", "/api/boards", map[string]any{"board": board}, http.StatusCreated)

	if n := env.srv.RunDueSoonEvents(context.Background()); n != 1 {
		t.Fatalf("due soon events = %d, want 1", n)
	}
	if n := env.srv.RunDueSoonEvents(context.Background()); n != 0 {
		t.Fatalf("due soon repeated: %d", n)
	}
	deliveries, _ := env.srv.Store().ListWebhooks(context.Background(), WorkspaceID)
	if len(deliveries) != 1 {
		t.Fatalf("webhooks = %d", len(deliveries))
	}
	log, _ := env.srv.Store().ListWebhookDeliveries(context.Background(), WorkspaceID, deliveries[0].ID, 10)
	if len(log) != 1 || log[0].Event != "card.due_soon" || !strings.Contains(log[0].Payload, `"dueDate":"2026-12-18"`) {
		t.Fatalf("unexpected due soon delivery: %+v", log)
	}
	// A new due date fires again.
	ok, err := env.srv.Store().DueNotified(context.Background(), "card-due", "2026-12-18")
	if err != nil || !ok {
		t.Fatalf("due marker missing: %v %v", ok, err)
	}
	if _, err := env.srv.Store().DB().Exec(`DELETE FROM due_notified`); err != nil {
		t.Fatalf("reset marker: %v", err)
	}
	if n := env.srv.RunDueSoonEvents(context.Background()); n != 1 {
		t.Fatalf("due soon after marker reset = %d, want 1", n)
	}
}

func TestWebhookEnvelopeHasAllEventTypes(t *testing.T) {
	// Guard that the published event list stays stable for API consumers.
	want := []string{"card.created", "card.moved", "card.updated", "card.commented", "card.assigned", "card.due_soon", "board.created"}
	if len(webhookEventNames) != len(want) {
		t.Fatalf("event list changed: %v", webhookEventNames)
	}
	for i, name := range want {
		if webhookEventNames[i] != name {
			t.Fatalf("event %d = %q, want %q", i, webhookEventNames[i], name)
		}
	}
}

var _ = store.Webhook{}
