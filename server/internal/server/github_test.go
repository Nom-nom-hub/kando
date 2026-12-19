package server

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func githubSign(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func githubBoardFixture() map[string]any {
	return map[string]any{
		"id":         "board-gh",
		"title":      "GitHub board",
		"visibility": "workspace",
		"lists": []any{
			map[string]any{"id": "l-todo", "title": "To do", "cards": []any{
				map[string]any{"id": "card-gh1", "title": "Fix login bug", "comments": []any{}, "activity": []any{}},
				map[string]any{"id": "card-gh2", "title": "Unrelated work", "comments": []any{}, "activity": []any{}},
			}},
			map[string]any{"id": "l-review", "title": "In Review", "cards": []any{}},
			map[string]any{"id": "l-done", "title": "Done", "cards": []any{}},
		},
		"activity":    []any{},
		"permissions": map[string]any{"roles": map[string]any{}},
	}
}

func postGitHubEvent(t *testing.T, baseURL, event, secret string, payload map[string]any, sign bool) (int, string) {
	t.Helper()
	body, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	req, err := http.NewRequest("POST", baseURL+"/api/github/events", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-GitHub-Event", event)
	if sign {
		req.Header.Set("X-Hub-Signature-256", githubSign(secret, body))
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("post github event: %v", err)
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(data)
}

func TestGitHubLinkConfigAdminOnlySecretAndTokenEncrypted(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	board := githubBoardFixture()
	admin.must("POST", "/api/boards", map[string]any{"board": board}, http.StatusCreated)

	// Non-admins cannot manage GitHub links.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member@example.com", "displayName": "Member", "password": "password123", "role": "Member",
	}, http.StatusCreated)
	member := env.client()
	member.login("member@example.com", "password123")
	member.must("GET", "/api/admin/github/links", nil, http.StatusForbidden)
	env.client().must("GET", "/api/admin/github/links", nil, http.StatusUnauthorized)

	// Bad repos and unknown boards are refused.
	for _, repo := range []string{"", "noslash", "acme/", "/repo", "acme/repo/extra", "ac me/repo", "../x/y"} {
		admin.must("POST", "/api/admin/github/links", map[string]any{"boardId": "board-gh", "repo": repo}, http.StatusBadRequest)
	}
	admin.must("POST", "/api/admin/github/links", map[string]any{"boardId": "missing", "repo": "acme/website"}, http.StatusBadRequest)

	saved := admin.must("POST", "/api/admin/github/links", map[string]any{
		"boardId": "board-gh", "repo": "https://github.com/acme/website.git", "token": "ghp_SUPERSECRETTOKEN",
	}, http.StatusOK)
	var saveResp struct {
		Link          gitHubLinkView `json:"link"`
		WebhookSecret string         `json:"webhookSecret"`
	}
	if err := json.Unmarshal(saved, &saveResp); err != nil {
		t.Fatalf("decode save: %v", err)
	}
	if saveResp.Link.Repo != "acme/website" || !saveResp.Link.TokenSet || saveResp.WebhookSecret == "" {
		t.Fatalf("unexpected link: %+v secret=%q", saveResp.Link, saveResp.WebhookSecret)
	}
	if strings.Contains(string(saved), "SUPERSECRETTOKEN") {
		t.Fatalf("save response leaked the token")
	}
	if !strings.HasSuffix(saveResp.Link.WebhookURL, "/api/github/events") {
		t.Fatalf("webhook url = %q", saveResp.Link.WebhookURL)
	}

	// The stored token is encrypted and the list never returns secrets.
	link, err := env.srv.Store().GetGitHubLink(context.Background(), WorkspaceID, "board-gh")
	if err != nil {
		t.Fatalf("stored link: %v", err)
	}
	if strings.Contains(link.TokenCipher, "SUPERSECRETTOKEN") || link.TokenCipher == "" {
		t.Fatalf("token stored in plain text")
	}
	if plain, err := env.srv.decryptSecret(link.TokenCipher); err != nil || plain != "ghp_SUPERSECRETTOKEN" {
		t.Fatalf("token does not decrypt: %q %v", plain, err)
	}
	if secret, err := env.srv.decryptSecret(link.WebhookSecretCipher); err != nil || secret != saveResp.WebhookSecret {
		t.Fatalf("webhook secret does not decrypt: %q %v", secret, err)
	}
	list := admin.must("GET", "/api/admin/github/links", nil, http.StatusOK)
	if strings.Contains(string(list), "SUPERSECRETTOKEN") || strings.Contains(string(list), saveResp.WebhookSecret) {
		t.Fatalf("list leaked a GitHub secret: %s", string(list))
	}
	var listResp struct {
		Links  []gitHubLinkView    `json:"links"`
		Boards []map[string]string `json:"boards"`
	}
	if err := json.Unmarshal(list, &listResp); err != nil || len(listResp.Links) != 1 || listResp.Links[0].BoardTitle != "GitHub board" {
		t.Fatalf("unexpected list: %s", string(list))
	}
	if len(listResp.Boards) != 1 || listResp.Boards[0]["id"] != "board-gh" {
		t.Fatalf("boards missing from list: %s", string(list))
	}

	// Updating without a token keeps the old token; the secret stays the same.
	again := admin.must("POST", "/api/admin/github/links", map[string]any{"boardId": "board-gh", "repo": "acme/other"}, http.StatusOK)
	if strings.Contains(string(again), `"webhookSecret":`) {
		t.Fatalf("secret shown again on update: %s", string(again))
	}
	link, _ = env.srv.Store().GetGitHubLink(context.Background(), WorkspaceID, "board-gh")
	if link.Repo != "acme/other" || link.TokenCipher == "" {
		t.Fatalf("update lost repo or token: %+v", link)
	}

	// Rotating the secret returns a new one once.
	rotated := admin.must("POST", "/api/admin/github/links/board-gh/rotate-secret", nil, http.StatusOK)
	var rot struct {
		WebhookSecret string `json:"webhookSecret"`
	}
	_ = json.Unmarshal(rotated, &rot)
	if rot.WebhookSecret == "" || rot.WebhookSecret == saveResp.WebhookSecret {
		t.Fatalf("secret not rotated: %s", string(rotated))
	}

	// Members who can read the board can read its card links (empty for now).
	member.must("GET", "/api/boards/board-gh/github-links?cardId=card-gh1", nil, http.StatusOK)

	// Deleting removes the link.
	admin.must("DELETE", "/api/admin/github/links/board-gh", nil, http.StatusOK)
	after := admin.must("GET", "/api/admin/github/links", nil, http.StatusOK)
	_ = json.Unmarshal(after, &listResp)
	if len(listResp.Links) != 0 {
		t.Fatalf("link not deleted: %s", string(after))
	}
}

func TestGitHubWebhookMovesCardsAndLinksPRsAndCommits(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	admin.must("POST", "/api/boards", map[string]any{"board": githubBoardFixture()}, http.StatusCreated)

	saved := admin.must("POST", "/api/admin/github/links", map[string]any{"boardId": "board-gh", "repo": "acme/website"}, http.StatusOK)
	var saveResp struct {
		WebhookSecret string `json:"webhookSecret"`
	}
	_ = json.Unmarshal(saved, &saveResp)
	secret := saveResp.WebhookSecret

	cardList := func(cardID string) string {
		t.Helper()
		raw := admin.must("GET", "/api/boards/board-gh", nil, http.StatusOK)
		var got struct {
			Board map[string]any `json:"board"`
		}
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatalf("decode board: %v", err)
		}
		for _, rawList := range got.Board["lists"].([]any) {
			list := rawList.(map[string]any)
			for _, rawCard := range list["cards"].([]any) {
				card := rawCard.(map[string]any)
				if card["id"] == cardID {
					return list["title"].(string)
				}
			}
		}
		return ""
	}
	cardLinks := func(cardID string) []map[string]any {
		t.Helper()
		raw := admin.must("GET", "/api/boards/board-gh/github-links?cardId="+cardID, nil, http.StatusOK)
		var got struct {
			Links []map[string]any `json:"links"`
		}
		if err := json.Unmarshal(raw, &got); err != nil {
			t.Fatalf("decode links: %v", err)
		}
		return got.Links
	}

	// Missing or wrong signature is refused.
	pullOpened := map[string]any{
		"action":     "opened",
		"repository": map[string]any{"full_name": "acme/website"},
		"pull_request": map[string]any{
			"number": float64(12), "title": "Fix login bug on Safari", "html_url": "https://github.com/acme/website/pull/12",
			"state": "open", "merged": false, "head": map[string]any{"ref": "fix-login"},
		},
	}
	if status, _ := postGitHubEvent(t, env.http.URL, "pull_request", secret, pullOpened, false); status != http.StatusUnauthorized {
		t.Fatalf("unsigned event status = %d, want 401", status)
	}
	if status, _ := postGitHubEvent(t, env.http.URL, "pull_request", "wrong-secret", pullOpened, true); status != http.StatusUnauthorized {
		t.Fatalf("wrong signature status = %d, want 401", status)
	}

	// Ping needs no handling but a valid signature.
	if status, body := postGitHubEvent(t, env.http.URL, "ping", secret, map[string]any{
		"repository": map[string]any{"full_name": "acme/website"},
	}, true); status != http.StatusOK || !strings.Contains(body, "pong") {
		t.Fatalf("ping failed: %d %s", status, body)
	}

	// Opened PR moves the matching card to In Review and links the PR.
	if status, body := postGitHubEvent(t, env.http.URL, "pull_request", secret, pullOpened, true); status != http.StatusOK {
		t.Fatalf("opened event failed: %d %s", status, body)
	}
	if got := cardList("card-gh1"); got != "In Review" {
		t.Fatalf("matching card in %q, want In Review", got)
	}
	if got := cardList("card-gh2"); got != "To do" {
		t.Fatalf("unrelated card moved to %q", got)
	}
	links := cardLinks("card-gh1")
	if len(links) != 1 || links[0]["kind"] != "pr" || links[0]["state"] != "open" ||
		!strings.Contains(links[0]["title"].(string), "PR #12") || links[0]["url"] != "https://github.com/acme/website/pull/12" {
		t.Fatalf("unexpected PR links: %+v", links)
	}
	if other := cardLinks("card-gh2"); len(other) != 0 {
		t.Fatalf("unrelated card got links: %+v", other)
	}

	// Merging the PR moves the card to Done and updates the link state.
	pullMerged := map[string]any{
		"action":     "closed",
		"repository": map[string]any{"full_name": "acme/website"},
		"pull_request": map[string]any{
			"number": float64(12), "title": "Fix login bug on Safari", "html_url": "https://github.com/acme/website/pull/12",
			"state": "closed", "merged": true, "head": map[string]any{"ref": "fix-login"},
		},
	}
	if status, body := postGitHubEvent(t, env.http.URL, "pull_request", secret, pullMerged, true); status != http.StatusOK {
		t.Fatalf("merged event failed: %d %s", status, body)
	}
	if got := cardList("card-gh1"); got != "Done" {
		t.Fatalf("merged card in %q, want Done", got)
	}
	links = cardLinks("card-gh1")
	if len(links) != 1 || links[0]["state"] != "merged" {
		t.Fatalf("PR state not updated: %+v", links)
	}

	// A push links commits that mention a card title.
	push := map[string]any{
		"ref":        "refs/heads/main",
		"repository": map[string]any{"full_name": "acme/website"},
		"commits": []any{
			map[string]any{"id": "abcdef1234567890", "url": "https://github.com/acme/website/commit/abcdef1234567890", "message": "Fix login bug: escape quotes\n\nDetails"},
			map[string]any{"id": "9999999abcdef", "url": "https://github.com/acme/website/commit/9999999abcdef", "message": "Unrelated cleanup"},
		},
	}
	if status, body := postGitHubEvent(t, env.http.URL, "push", secret, push, true); status != http.StatusOK {
		t.Fatalf("push event failed: %d %s", status, body)
	}
	links = cardLinks("card-gh1")
	foundCommit := false
	for _, link := range links {
		if link["kind"] == "commit" && link["ref"] == "commit:abcdef1" && strings.HasPrefix(link["title"].(string), "Fix login bug") {
			foundCommit = true
		}
		if link["kind"] == "commit" && strings.Contains(link["title"].(string), "Unrelated") {
			t.Fatalf("unrelated commit linked to card: %+v", link)
		}
	}
	if !foundCommit {
		t.Fatalf("commit link missing: %+v", links)
	}

	// A repo that is not linked is refused.
	if status, _ := postGitHubEvent(t, env.http.URL, "push", secret, map[string]any{
		"repository": map[string]any{"full_name": "someone/else"},
	}, true); status != http.StatusNotFound {
		t.Fatalf("unlinked repo status = %d, want 404", status)
	}
}

func TestGitHubSyncUsesTokenAndLinksFromAPI(t *testing.T) {
	env, admin := newIntegrationEnv(t, "")
	env.srv.webhookAllowPrivate = true
	admin.must("POST", "/api/boards", map[string]any{"board": githubBoardFixture()}, http.StatusCreated)

	oldBase := githubAPIBaseURL
	t.Cleanup(func() { githubAPIBaseURL = oldBase })
	authHeader := ""
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader = r.Header.Get("Authorization")
		w.Header().Set("Content-Type", "application/json")
		switch {
		case strings.HasSuffix(r.URL.Path, "/pulls"):
			_, _ = io.WriteString(w, `[{"number":7,"title":"Improve unrelated page","html_url":"https://github.com/acme/website/pull/7","state":"open","merged":false,"head":{"ref":"chore/page"}},`+
				`{"number":8,"title":"Fix login bug","html_url":"https://github.com/acme/website/pull/8","state":"closed","merged_at":"2026-12-16T10:00:00Z","head":{"ref":"fix-login"}}]`)
		case strings.HasSuffix(r.URL.Path, "/commits"):
			_, _ = io.WriteString(w, `[{"sha":"1234567890abcdef","html_url":"https://github.com/acme/website/commit/1234567890abcdef","commit":{"message":"Fix login bug again"}},`+
				`{"sha":"fedcba0987654321","html_url":"https://github.com/acme/website/commit/fedcba0987654321","commit":{"message":"Docs only"}}]`)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer api.Close()
	githubAPIBaseURL = api.URL
	env.srv.webhookHTTP = api.Client()

	admin.must("POST", "/api/admin/github/links", map[string]any{
		"boardId": "board-gh", "repo": "acme/website", "token": "ghp_synctoken",
	}, http.StatusOK)

	raw := admin.must("POST", "/api/admin/github/links/board-gh/sync", nil, http.StatusOK)
	var res struct {
		OK          bool           `json:"ok"`
		PRLinks     int            `json:"prLinks"`
		CommitLinks int            `json:"commitLinks"`
		Link        gitHubLinkView `json:"link"`
	}
	if err := json.Unmarshal(raw, &res); err != nil || !res.OK {
		t.Fatalf("sync response: %s", string(raw))
	}
	if authHeader != "Bearer ghp_synctoken" {
		t.Fatalf("GitHub API Authorization header = %q", authHeader)
	}
	if res.PRLinks != 1 || res.CommitLinks != 1 {
		t.Fatalf("sync counts = %d PR, %d commits; want 1 and 1", res.PRLinks, res.CommitLinks)
	}
	if res.Link.LastSyncAt == "" {
		t.Fatalf("last sync time not recorded: %+v", res.Link)
	}
	linksRaw := admin.must("GET", "/api/boards/board-gh/github-links?cardId=card-gh1", nil, http.StatusOK)
	var links struct {
		Links []map[string]any `json:"links"`
	}
	if err := json.Unmarshal(linksRaw, &links); err != nil || len(links.Links) != 2 {
		t.Fatalf("expected 2 links on card-gh1: %s", string(linksRaw))
	}
	for _, l := range links.Links {
		if l["kind"] == "pr" && (l["title"] != "PR #8: Fix login bug" || l["state"] != "merged") {
			t.Fatalf("unexpected PR link: %+v", l)
		}
	}

	// Sync is admin-only.
	env.client().must("POST", "/api/admin/github/links/board-gh/sync", nil, http.StatusUnauthorized)
}
