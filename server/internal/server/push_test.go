package server

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func setTestVAPIDKeys(t *testing.T) {
	t.Helper()
	pub, priv, err := generateVAPIDKeys()
	if err != nil {
		t.Fatalf("generate VAPID keys: %v", err)
	}
	t.Setenv("KANDO_VAPID_PUBLIC_KEY", pub)
	t.Setenv("KANDO_VAPID_PRIVATE_KEY", priv)
	t.Setenv("KANDO_VAPID_SUBJECT", "mailto:test@example.com")
}

func newBrowserSubscription(t *testing.T) (p256dh, auth string) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatalf("browser key: %v", err)
	}
	pub := elliptic.Marshal(elliptic.P256(), key.X, key.Y)
	secret := make([]byte, 16)
	if _, err := rand.Read(secret); err != nil {
		t.Fatalf("auth secret: %v", err)
	}
	return base64.RawURLEncoding.EncodeToString(pub), base64.RawURLEncoding.EncodeToString(secret)
}

type pushRequest struct {
	Auth    string
	TTL     string
	Body    []byte
	Headers http.Header
}

func TestPushDisabledCleanlyWithoutVAPIDKeys(t *testing.T) {
	t.Setenv("KANDO_VAPID_PUBLIC_KEY", "")
	t.Setenv("KANDO_VAPID_PRIVATE_KEY", "")
	env, admin := newIntegrationEnv(t, "")
	raw := admin.must("GET", "/api/push/config", nil, http.StatusOK)
	var cfg struct {
		Enabled   bool   `json:"enabled"`
		PublicKey string `json:"publicKey"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		t.Fatalf("decode config: %v", err)
	}
	if cfg.Enabled || cfg.PublicKey != "" {
		t.Fatalf("push should be disabled without keys: %s", string(raw))
	}
	p256dh, auth := newBrowserSubscription(t)
	admin.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": "https://push.example.com/sub", "keys": map[string]string{"p256dh": p256dh, "auth": auth},
	}, http.StatusBadRequest)
	_ = env
}

func TestPushSubscribeVapidSendAndUnsubscribe(t *testing.T) {
	setTestVAPIDKeys(t)
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true

	var mu sync.Mutex
	requests := []pushRequest{}
	status := http.StatusCreated
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		mu.Lock()
		requests = append(requests, pushRequest{
			Auth: r.Header.Get("Authorization"), TTL: r.Header.Get("TTL"), Body: body, Headers: r.Header.Clone(),
		})
		code := status
		mu.Unlock()
		w.WriteHeader(code)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	raw := admin.must("GET", "/api/push/config", nil, http.StatusOK)
	var cfg struct {
		Enabled   bool   `json:"enabled"`
		PublicKey string `json:"publicKey"`
		Subject   string `json:"subject"`
	}
	if err := json.Unmarshal(raw, &cfg); err != nil || !cfg.Enabled || cfg.PublicKey == "" || cfg.Subject != "mailto:test@example.com" {
		t.Fatalf("unexpected push config: %s", string(raw))
	}

	// Invalid subscriptions are refused.
	admin.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": "http://127.0.0.1/sub", "keys": map[string]string{"p256dh": "bad", "auth": "bad"},
	}, http.StatusBadRequest)

	p256dh, auth := newBrowserSubscription(t)
	admin.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": receiver.URL + "/sub-admin", "keys": map[string]string{"p256dh": p256dh, "auth": auth},
		"userAgent": "TestBrowser/1.0",
	}, http.StatusOK)
	adminUser := admin.sync().User
	subs, err := env.srv.Store().ListPushSubscriptionsByUser(context.Background(), WorkspaceID, adminUser.ID)
	if err != nil || len(subs) != 1 || subs[0].UserAgent != "TestBrowser/1.0" {
		t.Fatalf("stored subscriptions: %+v %v", subs, err)
	}

	// Sending encrypts and signs the request.
	if sent := env.srv.sendPushToUser(context.Background(), WorkspaceID, adminUser.ID, pushPayload{
		Title: "Hello", Body: "World", URL: "/board/b1", Tag: "t1", Type: "mention",
	}); sent != 1 {
		t.Fatalf("sent = %d, want 1", sent)
	}
	mu.Lock()
	if len(requests) != 1 {
		mu.Unlock()
		t.Fatalf("push requests = %d, want 1", len(requests))
	}
	req := requests[0]
	mu.Unlock()
	if !strings.HasPrefix(req.Auth, "vapid t=") || !strings.Contains(req.Auth, ", k="+cfg.PublicKey) {
		t.Fatalf("bad VAPID Authorization header: %q", req.Auth)
	}
	if req.Headers.Get("Content-Encoding") != "aes128gcm" || req.TTL != "86400" {
		t.Fatalf("bad push headers: %v", req.Headers)
	}
	if len(req.Body) <= 86 || req.Body[20] != 65 {
		t.Fatalf("unexpected aes128gcm body (len %d, idlen %d)", len(req.Body), req.Body[20])
	}
	// The JWT claim audience is the push service origin.
	token := strings.TrimPrefix(strings.SplitN(req.Auth, ",", 2)[0], "vapid t=")
	claimsRaw, err := base64.RawURLEncoding.DecodeString(strings.SplitN(token, ".", 3)[1])
	if err != nil || !strings.Contains(string(claimsRaw), `"aud":"`+receiver.URL+`"`) {
		t.Fatalf("unexpected VAPID claims: %s (%v)", string(claimsRaw), err)
	}

	// A 410 Gone removes the expired subscription.
	status = http.StatusGone
	if sent := env.srv.sendPushToUser(context.Background(), WorkspaceID, adminUser.ID, pushPayload{Title: "Bye"}); sent != 0 {
		t.Fatalf("expired send reported %d", sent)
	}
	if subs, _ := env.srv.Store().ListPushSubscriptionsByUser(context.Background(), WorkspaceID, adminUser.ID); len(subs) != 0 {
		t.Fatalf("expired subscription not removed: %+v", subs)
	}

	// Unsubscribe removes only the caller's subscription.
	admin.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": receiver.URL + "/sub-admin", "keys": map[string]string{"p256dh": p256dh, "auth": auth},
	}, http.StatusOK)
	env.addMember(admin, "member@example.com", "Member", "Member")
	member := env.client()
	member.login("member@example.com", "password123")
	member.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": receiver.URL + "/sub-member", "keys": map[string]string{"p256dh": p256dh, "auth": auth},
	}, http.StatusOK)
	admin.must("DELETE", "/api/push/unsubscribe", map[string]any{"endpoint": receiver.URL + "/sub-admin"}, http.StatusOK)
	if subs, _ := env.srv.Store().ListPushSubscriptionsByUser(context.Background(), WorkspaceID, adminUser.ID); len(subs) != 0 {
		t.Fatalf("admin subscription not removed: %+v", subs)
	}
	if subs, _ := env.srv.Store().ListPushSubscriptionsByUser(context.Background(), WorkspaceID, member.sync().User.ID); len(subs) != 1 {
		t.Fatalf("member subscription should remain: %+v", subs)
	}
}

func TestPushNotifiesAssigneeMentionAndDueSoon(t *testing.T) {
	setTestVAPIDKeys(t)
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true

	var mu sync.Mutex
	count := 0
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		mu.Lock()
		count++
		mu.Unlock()
		w.WriteHeader(http.StatusCreated)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	env.addMember(admin, "member@example.com", "Member", "Member")
	member := env.client()
	member.login("member@example.com", "password123")
	memberID := member.sync().User.ID
	p256dh, auth := newBrowserSubscription(t)
	member.must("POST", "/api/push/subscribe", map[string]any{
		"endpoint": receiver.URL + "/sub-member", "keys": map[string]string{"p256dh": p256dh, "auth": auth},
	}, http.StatusOK)

	// Board with an unassigned card due tomorrow (test clock 2026-12-17).
	board := boardFixture("board-push", "Push board", "workspace")
	board["lists"].([]any)[0].(map[string]any)["cards"] = []any{
		map[string]any{"id": "card-p1", "title": "Push card", "dueDate": "2026-12-18", "members": []any{}, "comments": []any{}, "activity": []any{}},
	}
	admin.must("POST", "/api/boards", map[string]any{"board": board}, http.StatusCreated)

	waitFor := func(want int) int {
		t.Helper()
		deadline := time.Now().Add(2 * time.Second)
		for {
			mu.Lock()
			got := count
			mu.Unlock()
			if got >= want || time.Now().After(deadline) {
				return got
			}
			time.Sleep(10 * time.Millisecond)
		}
	}

	// Assignment: the member is added to the card.
	assigned := cloneMap(t, board)
	assigned["lists"].([]any)[0].(map[string]any)["cards"] = []any{
		map[string]any{"id": "card-p1", "title": "Push card", "dueDate": "2026-12-18", "members": []any{memberID}, "comments": []any{}, "activity": []any{}},
	}
	admin.must("PUT", "/api/boards/board-push", map[string]any{"board": assigned}, http.StatusOK)
	if got := waitFor(1); got < 1 {
		t.Fatalf("assignment push not sent (count %d)", got)
	}

	// Mention: a comment mentioning the member.
	mentioned := cloneMap(t, assigned)
	card := mentioned["lists"].([]any)[0].(map[string]any)["cards"].([]any)[0].(map[string]any)
	card["comments"] = []any{
		map[string]any{"id": "c-1", "author": "Admin", "text": "@Member please check", "createdAt": "2026-12-17T09:00:00.000Z", "reactions": map[string]any{}},
	}
	admin.must("PUT", "/api/boards/board-push", map[string]any{"board": mentioned}, http.StatusOK)
	if got := waitFor(2); got < 2 {
		t.Fatalf("mention push not sent (count %d)", got)
	}

	// Due soon: the due scan notifies the card member once.
	if n := env.srv.RunDueSoonEvents(context.Background()); n != 1 {
		t.Fatalf("due soon events = %d, want 1", n)
	}
	if got := waitFor(3); got < 3 {
		t.Fatalf("due soon push not sent (count %d)", got)
	}
	// Running the scan again does not repeat the notification.
	before := waitFor(3)
	_ = env.srv.RunDueSoonEvents(context.Background())
	time.Sleep(120 * time.Millisecond)
	mu.Lock()
	after := count
	mu.Unlock()
	if after != before {
		t.Fatalf("due soon push repeated: %d -> %d", before, after)
	}
}
