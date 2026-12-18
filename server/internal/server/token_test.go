package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"kando/internal/auth"
	"kando/internal/store"
)

type tokenCreateResp struct {
	Token   apiTokenView `json:"token"`
	Secret  string       `json:"secret"`
	Message string       `json:"message"`
}

type tokenListResp struct {
	Tokens      []apiTokenView `json:"tokens"`
	WorkspaceID string         `json:"workspaceId"`
	Role        string         `json:"role"`
}

func createWorkspaceToken(t *testing.T, c *testClient, name string) tokenCreateResp {
	t.Helper()
	data := c.must("POST", "/api/tokens", map[string]string{"name": name}, http.StatusCreated)
	var out tokenCreateResp
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("decode token create: %v; body: %s", err, string(data))
	}
	if !strings.HasPrefix(out.Secret, "kando_pat_") {
		t.Fatalf("secret prefix = %q, want kando_pat_", out.Secret)
	}
	return out
}

func listWorkspaceTokens(t *testing.T, c *testClient) tokenListResp {
	t.Helper()
	return decode[tokenListResp](t, c.must("GET", "/api/tokens", nil, http.StatusOK))
}

func mcpRaw(t *testing.T, base, secret, method, path string, body any) (int, http.Header, []byte) {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, base+path, reader)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	if secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return resp.StatusCode, resp.Header, data
}

func mcpDo(t *testing.T, base, secret, method, path string, body any, want int) map[string]any {
	t.Helper()
	status, _, data := mcpRaw(t, base, secret, method, path, body)
	if status != want {
		t.Fatalf("%s %s: status %d, want %d; body: %s", method, path, status, want, string(data))
	}
	if len(bytes.TrimSpace(data)) == 0 {
		return map[string]any{}
	}
	var out map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("decode %s %s: %v; body: %s", method, path, err, string(data))
	}
	return out
}

func mcpError(t *testing.T, base, secret, method, path string, body any, want int) string {
	t.Helper()
	status, _, data := mcpRaw(t, base, secret, method, path, body)
	if status != want {
		t.Fatalf("%s %s: status %d, want %d; body: %s", method, path, status, want, string(data))
	}
	var out struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("decode error: %v; body: %s", err, string(data))
	}
	if out.Error == "" {
		t.Fatalf("%s %s returned an empty error; body: %s", method, path, string(data))
	}
	return out.Error
}

func mcpBoardFixture(id, title, visibility, cardID, cardTitle string) map[string]any {
	return map[string]any{
		"id":         id,
		"title":      title,
		"visibility": visibility,
		"labels": []any{
			map[string]any{"id": "label-bug", "name": "Bug", "color": "#E0653E"},
			map[string]any{"id": "label-sky", "name": "Sky", "color": "#3B82F6"},
		},
		"lists": []any{
			map[string]any{
				"id":          "list-todo",
				"title":       "To do",
				"isDoneList":  false,
				"archived":    false,
				"description": "Work to do",
				"wipLimit":    nil,
				"collapsed":   false,
				"sort":        nil,
				"cards": []any{
					map[string]any{
						"id":          cardID,
						"title":       cardTitle,
						"description": "Initial searchable text",
						"labels":      []any{},
						"members":     []any{},
						"comments":    []any{},
						"checklists":  []any{},
						"activity":    []any{},
						"archived":    false,
						"priority":    "none",
						"dueDate":     nil,
						"startDate":   nil,
						"subtaskDone": false,
					},
				},
			},
			map[string]any{
				"id":          "list-done",
				"title":       "Done",
				"isDoneList":  true,
				"archived":    false,
				"description": "",
				"cards":       []any{},
			},
		},
		"activity":    []any{},
		"permissions": map[string]any{"roles": map[string]any{}},
	}
}

func TestWorkspaceTokensLifecycle(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	admin.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("board-1", "Launch", "workspace", "card-1", "First card")}, http.StatusCreated)

	// Token management needs a signed-in account.
	anon := env.client()
	anon.must("GET", "/api/tokens", nil, http.StatusUnauthorized)
	anon.must("POST", "/api/tokens", map[string]string{"name": "Claude Code"}, http.StatusUnauthorized)
	anon.must("DELETE", "/api/tokens/tok_missing", nil, http.StatusUnauthorized)

	admin.must("POST", "/api/tokens", map[string]string{"name": "   "}, http.StatusBadRequest)
	admin.must("POST", "/api/tokens", map[string]string{"name": strings.Repeat("x", 61)}, http.StatusBadRequest)

	created := createWorkspaceToken(t, admin, "Claude Code")
	if !strings.HasPrefix(created.Secret, "kando_pat_") || len(created.Secret) < len("kando_pat_")+32 {
		t.Fatalf("secret looks wrong: %q", created.Secret)
	}
	if created.Token.Name != "Claude Code" || !created.Token.Active || created.Token.CreatedAt == "" || created.Token.LastUsedAt != "" || created.Token.RevokedAt != "" {
		t.Fatalf("created token view: %+v", created.Token)
	}
	if !strings.HasPrefix(created.Token.Prefix, "kando_pat_") || !strings.HasSuffix(created.Token.Prefix, "…") || strings.Contains(created.Secret, "…") || created.Token.Prefix == created.Secret {
		t.Fatalf("prefix should be a short display prefix: %q", created.Token.Prefix)
	}

	// Only the hash is stored; the raw token is not in the DB and not listed.
	ctx := context.Background()
	if _, err := env.srv.Store().GetAPITokenByHash(ctx, created.Secret); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("raw secret must not be stored as a hash lookup key, got err=%v", err)
	}
	stored, err := env.srv.Store().GetAPITokenByHash(ctx, auth.HashToken(created.Secret))
	if err != nil || stored.ID != created.Token.ID || stored.TokenHash == created.Secret || stored.TokenHash != auth.HashToken(created.Secret) {
		t.Fatalf("stored token hash mismatch: %+v err=%v", stored, err)
	}
	rawList := admin.must("GET", "/api/tokens", nil, http.StatusOK)
	if strings.Contains(string(rawList), created.Secret) || strings.Contains(string(rawList), auth.HashToken(created.Secret)) {
		t.Fatalf("token list leaked secret or hash: %s", string(rawList))
	}
	list := decode[tokenListResp](t, rawList)
	if len(list.Tokens) != 1 || list.Role != "Admin" || list.WorkspaceID != WorkspaceID {
		t.Fatalf("token list: %+v", list)
	}

	// A second user cannot see or revoke the first user's tokens.
	env.addMember(admin, "bob@example.com", "Bob", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	bobList := listWorkspaceTokens(t, bob)
	if len(bobList.Tokens) != 0 {
		t.Fatalf("bob should not see admin tokens: %+v", bobList.Tokens)
	}
	bob.must("DELETE", "/api/tokens/"+created.Token.ID, nil, http.StatusNotFound)

	// The token works as its user and records last used time.
	env.clock.Advance(2 * time.Minute)
	workspaces := mcpDo(t, env.http.URL, created.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
	wsList, _ := workspaces["workspaces"].([]any)
	if len(wsList) != 1 {
		t.Fatalf("workspaces: %+v", workspaces)
	}
	ws := wsList[0].(map[string]any)
	if ws["id"] != WorkspaceID || ws["role"] != "Admin" || ws["name"] == "" {
		t.Fatalf("workspace view: %+v", ws)
	}
	list = listWorkspaceTokens(t, admin)
	if len(list.Tokens) != 1 || list.Tokens[0].LastUsedAt != store.FormatTime(env.clock.Now()) {
		t.Fatalf("lastUsedAt should update on MCP request: %+v", list.Tokens)
	}

	// MCP endpoints do not accept a browser cookie, and a PAT cannot manage tokens.
	admin.must("GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)
	mcpError(t, env.http.URL, "", "GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)
	mcpError(t, env.http.URL, "kando_pat_not-a-real-token", "GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)
	mcpError(t, env.http.URL, created.Secret, "GET", "/api/tokens", nil, http.StatusUnauthorized)
	mcpError(t, env.http.URL, created.Secret, "POST", "/api/tokens", map[string]string{"name": "Sneaky"}, http.StatusUnauthorized)

	// Revoke makes the token stop working and keeps history for the owner.
	revoked := admin.must("DELETE", "/api/tokens/"+created.Token.ID, nil, http.StatusOK)
	revokedResp := decode[struct {
		OK    bool         `json:"ok"`
		Token apiTokenView `json:"token"`
	}](t, revoked)
	if !revokedResp.OK || revokedResp.Token.Active || revokedResp.Token.RevokedAt == "" {
		t.Fatalf("revoke response: %+v", revokedResp)
	}
	list = listWorkspaceTokens(t, admin)
	if len(list.Tokens) != 1 || list.Tokens[0].Active || list.Tokens[0].RevokedAt == "" {
		t.Fatalf("revoked token should remain listed: %+v", list.Tokens)
	}
	msg := mcpError(t, env.http.URL, created.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)
	if !strings.Contains(strings.ToLower(msg), "revoked") {
		t.Fatalf("revoked token error should say revoked: %q", msg)
	}
	admin.must("DELETE", "/api/tokens/"+created.Token.ID, nil, http.StatusOK)
	admin.must("DELETE", "/api/tokens/tok_missing", nil, http.StatusNotFound)
}

func TestMCPTokenPermissionsAndDataScope(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	admin.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("board-1", "Launch", "workspace", "card-1", "First card")}, http.StatusCreated)
	admin.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("board-private", "Private roadmap", "private", "card-private", "Private plan zebra")}, http.StatusCreated)

	editorUser, _ := env.addMember(admin, "editor@example.com", "Editor", "Member")
	env.addMember(admin, "viewer@example.com", "Viewer", "Observer")
	env.addMember(admin, "guest@example.com", "Guest", "Guest")
	boardObsUser, _ := env.addMember(admin, "boardobserver@example.com", "Board Observer", "Member")

	// Give Board Observer an explicit read-only board role override.
	boardView := decode[struct {
		Board    map[string]any `json:"board"`
		Revision int            `json:"revision"`
	}](t, admin.must("GET", "/api/boards/board-1", nil, http.StatusOK))
	permissions, _ := boardView.Board["permissions"].(map[string]any)
	roles, _ := permissions["roles"].(map[string]any)
	roles[boardObsUser.ID] = "observer"
	admin.must("PUT", "/api/boards/board-1", map[string]any{
		"board": boardView.Board, "baseRevision": boardView.Revision,
	}, http.StatusOK)

	login := func(email string) *testClient {
		c := env.client()
		c.login(email, "password123")
		return c
	}
	editor := login("editor@example.com")
	viewer := login("viewer@example.com")
	guest := login("guest@example.com")
	boardObserver := login("boardobserver@example.com")

	adminTok := createWorkspaceToken(t, admin, "Admin agent")
	editorTok := createWorkspaceToken(t, editor, "Editor agent")
	viewerTok := createWorkspaceToken(t, viewer, "Viewer agent")
	guestTok := createWorkspaceToken(t, guest, "Guest agent")
	boardObsTok := createWorkspaceToken(t, boardObserver, "Board observer agent")

	// Viewer token sees the workspace board read-only and never sees private boards.
	ws := mcpDo(t, env.http.URL, viewerTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
	wsItem := ws["workspaces"].([]any)[0].(map[string]any)
	if wsItem["role"] != "Observer" {
		t.Fatalf("viewer role: %+v", wsItem)
	}
	boards := mcpDo(t, env.http.URL, viewerTok.Secret, "GET", "/api/mcp/boards", nil, http.StatusOK)
	boardItems := boards["boards"].([]any)
	if len(boardItems) != 1 || boardItems[0].(map[string]any)["id"] != "board-1" || boardItems[0].(map[string]any)["role"] != "observer" {
		t.Fatalf("viewer boards: %+v", boards)
	}
	viewerBoard := mcpDo(t, env.http.URL, viewerTok.Secret, "GET", "/api/mcp/boards/board-1", nil, http.StatusOK)
	if viewerBoard["board"].(map[string]any)["role"] != "observer" {
		t.Fatalf("viewer board role: %+v", viewerBoard)
	}

	// Viewer and Guest tokens cannot write any tool.
	viewerWrites := []struct {
		method string
		path   string
		body   any
	}{
		{"POST", "/api/mcp/boards/board-1/cards", map[string]any{"list_id": "list-todo", "title": "Nope"}},
		{"PATCH", "/api/mcp/boards/board-1/cards/card-1", map[string]any{"title": "Nope"}},
		{"POST", "/api/mcp/boards/board-1/cards/card-1/move", map[string]any{"list_id": "list-done"}},
		{"POST", "/api/mcp/boards/board-1/cards/card-1/complete", map[string]any{}},
		{"POST", "/api/mcp/boards/board-1/cards/card-1/comments", map[string]any{"text": "Nope"}},
		{"POST", "/api/mcp/boards/board-1/cards/card-1/checklists", map[string]any{"items": []string{"Nope"}}},
	}
	for _, tc := range viewerWrites {
		msg := mcpError(t, env.http.URL, viewerTok.Secret, tc.method, tc.path, tc.body, http.StatusForbidden)
		if !strings.Contains(strings.ToLower(msg), "view-only") {
			t.Fatalf("viewer write error should explain view-only access: %q", msg)
		}
		msg = mcpError(t, env.http.URL, guestTok.Secret, tc.method, tc.path, tc.body, http.StatusForbidden)
		if !strings.Contains(strings.ToLower(msg), "view-only") {
			t.Fatalf("guest write error should explain view-only access: %q", msg)
		}
	}
	// Board-level observer override blocks a workspace Member token too.
	msg := mcpError(t, env.http.URL, boardObsTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{"list_id": "list-todo", "title": "Nope"}, http.StatusForbidden)
	if !strings.Contains(msg, "board role is observer") {
		t.Fatalf("board observer error should name the board role: %q", msg)
	}

	// Workspace Member editor can read and write readable boards, but not the admin's private board.
	privateErr := mcpError(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/boards/board-private", nil, http.StatusNotFound)
	if !strings.Contains(strings.ToLower(privateErr), "not found") {
		t.Fatalf("private board should look missing: %q", privateErr)
	}
	mcpError(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/search?query=zebra&board_id=board-private", nil, http.StatusNotFound)
	privateSearch := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/search?query=zebra", nil, http.StatusOK)
	if len(privateSearch["matches"].([]any)) != 0 {
		t.Fatalf("editor search leaked private board: %+v", privateSearch)
	}
	editorBoards := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/boards", nil, http.StatusOK)
	for _, raw := range editorBoards["boards"].([]any) {
		if raw.(map[string]any)["id"] == "board-private" {
			t.Fatalf("editor list_boards leaked private board: %+v", editorBoards)
		}
	}
	// Admin token can read the private board.
	adminPrivate := mcpDo(t, env.http.URL, adminTok.Secret, "GET", "/api/mcp/boards/board-private", nil, http.StatusOK)
	if adminPrivate["board"].(map[string]any)["id"] != "board-private" {
		t.Fatalf("admin should read own private board: %+v", adminPrivate)
	}

	// Editor creates a card with labels, member, priority and due date.
	created := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "Token card", "description": "Searchable zebra text",
		"priority": "high", "due_date": "2026-12-20", "labels": []string{"Bug"}, "members": []string{editorUser.DisplayName},
	}, http.StatusCreated)
	card := created["card"].(map[string]any)
	cardID, _ := card["id"].(string)
	if cardID == "" || card["title"] != "Token card" || card["priority"] != "high" || card["due_date"] != "2026-12-20" {
		t.Fatalf("created card: %+v", card)
	}
	if labels := card["labels"].([]any); len(labels) != 1 || labels[0] != "label-bug" {
		t.Fatalf("created labels: %+v", card["labels"])
	}
	if members := card["members"].([]any); len(members) != 1 || members[0] != editorUser.ID {
		t.Fatalf("created members: %+v", card["members"])
	}
	if int(created["revision"].(float64)) < 1 {
		t.Fatalf("revision missing: %+v", created)
	}

	// Invalid card inputs produce plain, actionable errors and change nothing.
	badLabel := mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "Bad label", "labels": []string{"Missing"},
	}, http.StatusBadRequest)
	if !strings.Contains(badLabel, "Available labels: Bug, Sky") {
		t.Fatalf("bad label error should list available labels: %q", badLabel)
	}
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "Bad priority", "priority": "extreme",
	}, http.StatusBadRequest)
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "Bad date", "due_date": "20-12-2026",
	}, http.StatusBadRequest)
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "missing-list", "title": "No list",
	}, http.StatusNotFound)
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "   ",
	}, http.StatusBadRequest)
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards", map[string]any{
		"list_id": "list-todo", "title": "Archived field", "archived": true,
	}, http.StatusBadRequest)

	// Search and due list include the new card.
	search := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/search?query=zebra", nil, http.StatusOK)
	matches := search["matches"].([]any)
	if len(matches) != 1 || matches[0].(map[string]any)["card_id"] != cardID || matches[0].(map[string]any)["match"] != "description" {
		t.Fatalf("search matches: %+v", search)
	}
	due := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/due?days=7", nil, http.StatusOK)
	if len(due["cards"].([]any)) != 1 || due["cards"].([]any)[0].(map[string]any)["card_id"] != cardID {
		t.Fatalf("due cards: %+v", due)
	}
	// Viewer search works too (read-only access).
	viewerSearch := mcpDo(t, env.http.URL, viewerTok.Secret, "GET", "/api/mcp/search?query=Token", nil, http.StatusOK)
	if len(viewerSearch["matches"].([]any)) != 1 {
		t.Fatalf("viewer search should see readable board: %+v", viewerSearch)
	}

	// Update safe fields, including clearing due date with null.
	updated := mcpDo(t, env.http.URL, editorTok.Secret, "PATCH", "/api/mcp/boards/board-1/cards/"+cardID, map[string]any{
		"title": "Token card updated", "priority": "urgent", "due_date": nil,
	}, http.StatusOK)
	updatedCard := updated["card"].(map[string]any)
	if updatedCard["title"] != "Token card updated" || updatedCard["priority"] != "urgent" || updatedCard["due_date"] != nil {
		t.Fatalf("updated card: %+v", updatedCard)
	}
	// Unsafe board fields are rejected: MCP cannot bypass sharing or automation rules.
	mcpError(t, env.http.URL, editorTok.Secret, "PATCH", "/api/mcp/boards/board-1/cards/"+cardID, map[string]any{"automation": map[string]any{"rules": []any{}}}, http.StatusBadRequest)
	mcpError(t, env.http.URL, editorTok.Secret, "PATCH", "/api/mcp/boards/board-1/cards/"+cardID, map[string]any{"archived": true}, http.StatusBadRequest)
	mcpError(t, env.http.URL, editorTok.Secret, "PATCH", "/api/mcp/boards/board-1/cards/"+cardID, map[string]any{}, http.StatusBadRequest)

	// Move, reopen and complete.
	moved := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/move", map[string]any{"list_id": "list-done"}, http.StatusOK)
	if moved["list_id"] != "list-done" || moved["from_list_id"] != "list-todo" || moved["completed"] != true || moved["entered_done"] != true {
		t.Fatalf("move to done: %+v", moved)
	}
	reopened := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/move", map[string]any{"list_id": "list-todo", "position": "top"}, http.StatusOK)
	if reopened["completed"] != false || reopened["left_done"] != true {
		t.Fatalf("move back: %+v", reopened)
	}
	completed := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/complete", map[string]any{}, http.StatusOK)
	if completed["completed"] != true || completed["method"] != "done_list" || completed["list_id"] != "list-done" || completed["already_completed"] != false {
		t.Fatalf("complete card: %+v", completed)
	}
	again := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/complete", map[string]any{}, http.StatusOK)
	if again["already_completed"] != true || again["completed"] != true {
		t.Fatalf("complete again should be safe: %+v", again)
	}
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/card-missing/complete", map[string]any{}, http.StatusNotFound)
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/move", map[string]any{"list_id": "no-list"}, http.StatusNotFound)

	// Comment and checklist appear on the card and in search.
	commented := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/comments", map[string]any{"text": "Hello from the agent"}, http.StatusCreated)
	comment := commented["comment"].(map[string]any)
	if comment["author"] != "Editor" || comment["text"] != "Hello from the agent" || comment["id"] == "" {
		t.Fatalf("comment response: %+v", commented)
	}
	commentSearch := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/search?query=from%20the%20agent", nil, http.StatusOK)
	if len(commentSearch["matches"].([]any)) != 1 || commentSearch["matches"].([]any)[0].(map[string]any)["match"] != "comment" {
		t.Fatalf("comment search: %+v", commentSearch)
	}
	checklistResp := mcpDo(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/checklists", map[string]any{
		"title": "QA steps", "items": []string{"Check logs", "Verify UI"},
	}, http.StatusCreated)
	checklist := checklistResp["checklist"].(map[string]any)
	if checklist["title"] != "QA steps" || len(checklist["items"].([]any)) != 2 || checklist["items"].([]any)[0].(map[string]any)["done"] != false {
		t.Fatalf("checklist response: %+v", checklistResp)
	}
	mcpError(t, env.http.URL, editorTok.Secret, "POST", "/api/mcp/boards/board-1/cards/"+cardID+"/checklists", map[string]any{"items": []string{}}, http.StatusBadRequest)

	// The editor's card really is saved with the new comment and checklist.
	boardOut := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/boards/board-1", nil, http.StatusOK)
	boardMap := boardOut["board"].(map[string]any)
	foundCard := false
	for _, rawList := range boardMap["lists"].([]any) {
		list := rawList.(map[string]any)
		if list["id"] != "list-done" {
			continue
		}
		for _, rawCard := range list["cards"].([]any) {
			c := rawCard.(map[string]any)
			if c["id"] != cardID {
				continue
			}
			foundCard = true
			if len(c["checklists"].([]any)) != 1 || c["comment_count"].(float64) != 1 || c["completed"] != true {
				t.Fatalf("saved card details: %+v", c)
			}
		}
	}
	if !foundCard {
		t.Fatalf("completed card not found in Done list: %+v", boardOut)
	}

	// Mentions notify the mentioned user only; inbox is per token user.
	adminTokenComment := mcpDo(t, env.http.URL, adminTok.Secret, "POST", "/api/mcp/boards/board-1/cards/card-1/comments", map[string]any{"text": "@Editor please review"}, http.StatusCreated)
	if adminTokenComment["comment"].(map[string]any)["author"] != "Admin" {
		t.Fatalf("admin comment author: %+v", adminTokenComment)
	}
	editorInbox := mcpDo(t, env.http.URL, editorTok.Secret, "GET", "/api/mcp/inbox", nil, http.StatusOK)
	notes := editorInbox["notifications"].([]any)
	if len(notes) != 1 || notes[0].(map[string]any)["card_id"] != "card-1" || editorInbox["unread"].(float64) < 1 {
		t.Fatalf("editor inbox should have one mention: %+v", editorInbox)
	}
	adminInbox := mcpDo(t, env.http.URL, adminTok.Secret, "GET", "/api/mcp/inbox", nil, http.StatusOK)
	if len(adminInbox["notifications"].([]any)) != 0 {
		t.Fatalf("admin inbox leaked editor notification: %+v", adminInbox)
	}
	viewerInbox := mcpDo(t, env.http.URL, viewerTok.Secret, "GET", "/api/mcp/inbox", nil, http.StatusOK)
	if len(viewerInbox["notifications"].([]any)) != 0 {
		t.Fatalf("viewer inbox leaked editor notification: %+v", viewerInbox)
	}

	// No MCP write changed the board for the denied viewer attempts.
	var persisted struct {
		Board map[string]any `json:"board"`
	}
	persistedRaw := admin.must("GET", "/api/boards/board-1", nil, http.StatusOK)
	if err := json.Unmarshal(persistedRaw, &persisted); err != nil {
		t.Fatalf("decode board: %v", err)
	}
	// The board still has all lists; viewer/guest writes never added a card or changed card-1.
	for _, rawList := range persisted.Board["lists"].([]any) {
		list := rawList.(map[string]any)
		for _, rawCard := range list["cards"].([]any) {
			c := rawCard.(map[string]any)
			if c["title"] == "Nope" {
				t.Fatalf("denied viewer write was persisted: %+v", c)
			}
		}
	}
}

func TestMCPHostedWorkspaceScopeAndRoleChanges(t *testing.T) {
	env := hostedTestEnv(t, nil)
	alice := env.client()
	hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme")
	alice.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("acme-board", "Acme launch", "workspace", "card-acme", "Acme card")}, http.StatusCreated)

	bob := env.client()
	hostedSignup(t, bob, "bob@beta.test", "Bob", "Beta")
	bob.must("POST", "/api/boards", map[string]any{"board": mcpBoardFixture("beta-board", "Beta launch", "workspace", "card-beta", "Beta secret zebra")}, http.StatusCreated)

	aliceTok := createWorkspaceToken(t, alice, "Alice agent")
	bobTok := createWorkspaceToken(t, bob, "Bob agent")

	// Each token is scoped to its own workspace.
	aliceWS := mcpDo(t, env.http.URL, aliceTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)["workspaces"].([]any)
	if len(aliceWS) != 1 || aliceWS[0].(map[string]any)["id"] == "" || aliceWS[0].(map[string]any)["name"] != "Acme" {
		t.Fatalf("alice workspaces: %+v", aliceWS)
	}
	aliceWorkspaceID := aliceWS[0].(map[string]any)["id"].(string)
	bobWS := mcpDo(t, env.http.URL, bobTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)["workspaces"].([]any)
	if len(bobWS) != 1 || bobWS[0].(map[string]any)["name"] != "Beta" || bobWS[0].(map[string]any)["id"] == aliceWorkspaceID {
		t.Fatalf("bob workspaces: %+v", bobWS)
	}
	aliceBoards := mcpDo(t, env.http.URL, aliceTok.Secret, "GET", "/api/mcp/boards", nil, http.StatusOK)["boards"].([]any)
	if len(aliceBoards) != 1 || aliceBoards[0].(map[string]any)["id"] != "acme-board" {
		t.Fatalf("alice boards should only include Acme: %+v", aliceBoards)
	}
	mcpError(t, env.http.URL, aliceTok.Secret, "GET", "/api/mcp/boards/beta-board", nil, http.StatusNotFound)
	mcpError(t, env.http.URL, aliceTok.Secret, "POST", "/api/mcp/boards/beta-board/cards", map[string]any{"list_id": "list-todo", "title": "Cross workspace"}, http.StatusNotFound)
	mcpError(t, env.http.URL, aliceTok.Secret, "POST", "/api/mcp/boards/beta-board/cards/card-beta/complete", map[string]any{}, http.StatusNotFound)
	aliceSearch := mcpDo(t, env.http.URL, aliceTok.Secret, "GET", "/api/mcp/search?query=zebra", nil, http.StatusOK)
	if len(aliceSearch["matches"].([]any)) != 0 {
		t.Fatalf("alice search leaked Beta card: %+v", aliceSearch)
	}
	bobSearch := mcpDo(t, env.http.URL, bobTok.Secret, "GET", "/api/mcp/search?query=zebra", nil, http.StatusOK)
	if len(bobSearch["matches"].([]any)) != 1 {
		t.Fatalf("bob search should find Beta card: %+v", bobSearch)
	}

	// Another workspace's admin cannot revoke the token.
	alice.must("DELETE", "/api/tokens/"+bobTok.Token.ID, nil, http.StatusNotFound)
	bob.must("GET", "/api/tokens", nil, http.StatusOK)

	// Role changes apply to the next request with the same token.
	billUser, _ := env.addMember(bob, "bill@beta.test", "Bill", "Member")
	bill := env.client()
	bill.login("bill@beta.test", "password123")
	billTok := createWorkspaceToken(t, bill, "Bill agent")
	created := mcpDo(t, env.http.URL, billTok.Secret, "POST", "/api/mcp/boards/beta-board/cards", map[string]any{"list_id": "list-todo", "title": "Bill card"}, http.StatusCreated)
	if created["card"].(map[string]any)["title"] != "Bill card" {
		t.Fatalf("member create: %+v", created)
	}
	bob.must("PATCH", "/api/admin/members/"+billUser.ID, map[string]any{"role": "Observer"}, http.StatusOK)
	msg := mcpError(t, env.http.URL, billTok.Secret, "POST", "/api/mcp/boards/beta-board/cards", map[string]any{"list_id": "list-todo", "title": "After demotion"}, http.StatusForbidden)
	if !strings.Contains(strings.ToLower(msg), "view-only") {
		t.Fatalf("demoted member should become view-only: %q", msg)
	}
	readAfterDemotion := mcpDo(t, env.http.URL, billTok.Secret, "GET", "/api/mcp/boards", nil, http.StatusOK)
	if len(readAfterDemotion["boards"].([]any)) != 1 {
		t.Fatalf("observer token should still read boards: %+v", readAfterDemotion)
	}
	// Disabling the account makes its token stop working.
	bob.must("PATCH", "/api/admin/members/"+billUser.ID, map[string]any{"disabled": true}, http.StatusOK)
	mcpError(t, env.http.URL, billTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)

	// Revoking Alice's token does not affect Bob's token.
	alice.must("DELETE", "/api/tokens/"+aliceTok.Token.ID, nil, http.StatusOK)
	mcpError(t, env.http.URL, aliceTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusUnauthorized)
	mcpDo(t, env.http.URL, bobTok.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
}

func TestMCPRateLimitPerToken(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.mcpRateLimit = 2
	env.srv.mcpRateWindow = time.Minute
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	tokA := createWorkspaceToken(t, admin, "Agent A")
	tokB := createWorkspaceToken(t, admin, "Agent B")

	mcpDo(t, env.http.URL, tokA.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
	mcpDo(t, env.http.URL, tokA.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
	status, headers, data := mcpRaw(t, env.http.URL, tokA.Secret, "GET", "/api/mcp/workspaces", nil)
	if status != http.StatusTooManyRequests {
		t.Fatalf("third request status = %d, want 429; body: %s", status, string(data))
	}
	retry, err := strconv.Atoi(headers.Get("Retry-After"))
	if err != nil || retry < 1 {
		t.Fatalf("Retry-After = %q", headers.Get("Retry-After"))
	}
	if !strings.Contains(string(data), "Rate limit reached") {
		t.Fatalf("rate limit error should be clear: %s", string(data))
	}
	// A different token has its own bucket.
	mcpDo(t, env.http.URL, tokB.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
	// After the window, the first token works again.
	env.clock.Advance(time.Minute)
	mcpDo(t, env.http.URL, tokA.Secret, "GET", "/api/mcp/workspaces", nil, http.StatusOK)
}
