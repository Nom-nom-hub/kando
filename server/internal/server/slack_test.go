package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestSlackConfigAdminOnlySecretEncryptedAndSSRFBlocked(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")

	// Non-admins and anonymous callers cannot read the Slack settings.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member@example.com", "displayName": "Member", "password": "password123", "role": "Member",
	}, http.StatusCreated)
	member := env.client()
	member.login("member@example.com", "password123")
	member.must("GET", "/api/admin/slack", nil, http.StatusForbidden)
	env.client().must("GET", "/api/admin/slack", nil, http.StatusUnauthorized)

	// Internal targets and non-http schemes are refused.
	for _, raw := range []string{
		"http://127.0.0.1:8080/services/x",
		"http://localhost/hook",
		"http://169.254.169.254/latest",
		"http://10.0.0.5/hook",
		"ftp://hooks.slack.com/x",
		"",
	} {
		admin.must("PUT", "/api/admin/slack", map[string]any{"webhookUrl": raw, "channel": "general"}, http.StatusBadRequest)
	}

	// Unknown Slack events are refused.
	admin.must("PUT", "/api/admin/slack", map[string]any{
		"webhookUrl": "https://hooks.slack.com/services/T000/B000/XXXX", "events": []string{"card.exploded"},
	}, http.StatusBadRequest)

	put := admin.must("PUT", "/api/admin/slack", map[string]any{
		"webhookUrl": "https://hooks.slack.com/services/T000/B000/SECRETPART",
		"channel":    "general",
		"events":     []string{"card.created", "card.assigned"},
	}, http.StatusOK)
	if strings.Contains(string(put), "SECRETPART") {
		t.Fatalf("PUT response leaked the webhook URL: %s", string(put))
	}

	// The list never returns the URL and the stored value is encrypted.
	list := admin.must("GET", "/api/admin/slack", nil, http.StatusOK)
	if strings.Contains(string(list), "SECRETPART") || strings.Contains(string(list), "webhookCipher") {
		t.Fatalf("GET leaked the Slack webhook: %s", string(list))
	}
	var view struct {
		Slack slackView `json:"slack"`
	}
	if err := json.Unmarshal(list, &view); err != nil {
		t.Fatalf("decode slack view: %v", err)
	}
	if !view.Slack.Connected || view.Slack.Channel != "general" || len(view.Slack.Events) != 2 {
		t.Fatalf("unexpected slack view: %+v", view.Slack)
	}
	stored, err := env.srv.Store().GetSlackIntegration(context.Background(), WorkspaceID)
	if err != nil {
		t.Fatalf("stored slack: %v", err)
	}
	if stored.WebhookCipher != "" && strings.Contains(stored.WebhookCipher, "SECRETPART") {
		t.Fatalf("Slack webhook stored in plain text")
	}
	if plain, err := env.srv.decryptSecret(stored.WebhookCipher); err != nil || !strings.HasSuffix(plain, "SECRETPART") {
		t.Fatalf("stored Slack webhook does not decrypt: %q %v", plain, err)
	}

	// Disconnect clears the connection.
	admin.must("DELETE", "/api/admin/slack", nil, http.StatusOK)
	after := admin.must("GET", "/api/admin/slack", nil, http.StatusOK)
	if strings.Contains(string(after), "webhookCipher") {
		t.Fatalf("unexpected response after delete: %s", string(after))
	}
	_ = json.Unmarshal(after, &view)
	if view.Slack.Connected {
		t.Fatalf("Slack still connected after delete: %+v", view.Slack)
	}
}

func TestSlackPostsCardActivityFiltersAndTestSend(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true

	var mu sync.Mutex
	var messages []string
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var payload struct {
			Text string `json:"text"`
		}
		_ = json.Unmarshal(body, &payload)
		mu.Lock()
		messages = append(messages, payload.Text)
		mu.Unlock()
		w.WriteHeader(http.StatusOK)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	// Connect Slack for card.created and card.assigned only.
	admin.must("PUT", "/api/admin/slack", map[string]any{
		"webhookUrl": receiver.URL + "/services/T/B/X",
		"channel":    "kando",
		"events":     []string{"card.created", "card.assigned"},
	}, http.StatusOK)

	// Create a board with no cards, then add a card and move it.
	empty := boardFixture("board-slack", "Roadmap", "workspace")
	empty["lists"].([]any)[0].(map[string]any)["cards"] = []any{}
	admin.must("POST", "/api/boards", map[string]any{"board": empty}, http.StatusCreated)

	withCard := cloneMap(t, empty)
	withCard["lists"].([]any)[0].(map[string]any)["cards"] = []any{
		map[string]any{"id": "card-s1", "title": "Slack card", "comments": []any{}, "activity": []any{}},
	}
	admin.must("PUT", "/api/boards/board-slack", map[string]any{"board": withCard}, http.StatusOK)

	waitFor := func(want int) []string {
		t.Helper()
		deadline := time.Now().Add(2 * time.Second)
		for {
			mu.Lock()
			got := append([]string(nil), messages...)
			mu.Unlock()
			if len(got) >= want || time.Now().After(deadline) {
				return got
			}
			time.Sleep(10 * time.Millisecond)
		}
	}
	got := waitFor(1)
	if len(got) != 1 || !strings.Contains(got[0], "Slack card") || !strings.Contains(got[0], "created") {
		t.Fatalf("Slack messages after create = %q", got)
	}

	// Moving the card is not subscribed, so nothing is posted.
	moved := cloneMap(t, withCard)
	moved["lists"] = append(moved["lists"].([]any), map[string]any{"id": "list-2", "title": "Done", "cards": []any{}})
	firstList := moved["lists"].([]any)[0].(map[string]any)
	card := firstList["cards"].([]any)[0].(map[string]any)
	firstList["cards"] = []any{}
	moved["lists"].([]any)[1].(map[string]any)["cards"] = []any{card}
	admin.must("PUT", "/api/boards/board-slack", map[string]any{"board": moved}, http.StatusOK)
	time.Sleep(100 * time.Millisecond)
	mu.Lock()
	afterMove := len(messages)
	mu.Unlock()
	if afterMove != 1 {
		t.Fatalf("unsubscribed move posted to Slack: %d messages", afterMove)
	}

	// The event filter helper: comments are off by default.
	if slackEventAllowed("", "card.commented") || !slackEventAllowed("", "card.due_soon") {
		t.Fatalf("default Slack event filter is wrong")
	}
	if !slackEventAllowed("*", "card.commented") {
		t.Fatalf("all-events filter should allow comments")
	}

	// Test send posts immediately and records the last status.
	admin.must("POST", "/api/admin/slack/test", nil, http.StatusOK)
	got = waitFor(2)
	if len(got) != 2 || !strings.Contains(got[1], "Kando test message") {
		t.Fatalf("test message missing: %q", got)
	}
	stored, err := env.srv.Store().GetSlackIntegration(context.Background(), WorkspaceID)
	if err != nil || stored.LastStatus != 200 || stored.LastDeliveryAt == "" {
		t.Fatalf("last status not recorded: %+v %v", stored, err)
	}
}

func TestSlackSlashCommandCreatesCard(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	receiver := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer receiver.Close()
	env.srv.webhookHTTP = receiver.Client()

	board := boardFixture("board-cmd", "Support", "workspace")
	board["lists"].([]any)[0].(map[string]any)["cards"] = []any{}
	admin.must("POST", "/api/boards", map[string]any{"board": board}, http.StatusCreated)

	// No token yet: command token creation needs a connected Slack.
	admin.must("POST", "/api/admin/slack/command-token", nil, http.StatusBadRequest)
	admin.must("PUT", "/api/admin/slack", map[string]any{
		"webhookUrl": receiver.URL + "/hook", "channel": "support",
	}, http.StatusOK)

	tokenResp := admin.must("POST", "/api/admin/slack/command-token", nil, http.StatusOK)
	var tok struct {
		Token      string `json:"token"`
		CommandURL string `json:"commandUrl"`
	}
	if err := json.Unmarshal(tokenResp, &tok); err != nil || tok.Token == "" || !strings.HasSuffix(tok.CommandURL, "/api/slack/commands") {
		t.Fatalf("bad command token response: %s", string(tokenResp))
	}
	// The token itself is never stored or listed; only a hash and a hint.
	stored, _ := env.srv.Store().GetSlackIntegration(context.Background(), WorkspaceID)
	if stored.CommandTokenHash == tok.Token || stored.CommandTokenHash == "" || stored.CommandTokenHash != slackTokenHash(tok.Token) {
		t.Fatalf("command token stored incorrectly")
	}
	viewRaw := admin.must("GET", "/api/admin/slack", nil, http.StatusOK)
	if strings.Contains(string(viewRaw), tok.Token) {
		t.Fatalf("GET leaked the command token: %s", string(viewRaw))
	}

	post := func(values url.Values) (int, string) {
		resp, err := http.PostForm(env.http.URL+"/api/slack/commands", values)
		if err != nil {
			t.Fatalf("post command: %v", err)
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		return resp.StatusCode, string(body)
	}

	// A wrong token is rejected.
	if status, _ := post(url.Values{"token": {"wrong-token"}, "text": {"Nope"}}); status != http.StatusUnauthorized {
		t.Fatalf("wrong token status = %d, want 401", status)
	}

	// A valid command creates a card in the first list of the chosen board.
	status, body := post(url.Values{"token": {tok.Token}, "text": {"From Slack | Support"}})
	if status != http.StatusOK || !strings.Contains(body, "Created card") {
		t.Fatalf("slash command failed: %d %s", status, body)
	}
	raw := admin.must("GET", "/api/boards/board-cmd", nil, http.StatusOK)
	var got struct {
		Board map[string]any `json:"board"`
	}
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatalf("decode board: %v", err)
	}
	cards := got.Board["lists"].([]any)[0].(map[string]any)["cards"].([]any)
	if len(cards) != 1 || cards[0].(map[string]any)["title"] != "From Slack" {
		t.Fatalf("card not created from Slack: %+v", cards)
	}

	// An unknown board name gets a friendly ephemeral reply, not an error.
	status, body = post(url.Values{"token": {tok.Token}, "text": {"Hello | Missing board"}})
	if status != http.StatusOK || !strings.Contains(body, "was not found") {
		t.Fatalf("unknown board reply: %d %s", status, body)
	}

	// Revoking the token stops the command.
	admin.must("DELETE", "/api/admin/slack/command-token", nil, http.StatusOK)
	if status, _ := post(url.Values{"token": {tok.Token}, "text": {"After revoke"}}); status != http.StatusUnauthorized {
		t.Fatalf("revoked token status = %d, want 401", status)
	}
}
