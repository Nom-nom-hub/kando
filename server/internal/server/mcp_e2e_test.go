package server

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func buildKandoBinary(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", ".."))
	if err != nil {
		t.Fatalf("resolve server module root: %v", err)
	}
	name := "kando"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	bin := filepath.Join(t.TempDir(), name)
	cmd := exec.Command("go", "build", "-o", bin, ".")
	cmd.Dir = root
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("build kando binary: %v; stderr: %s", err, stderr.String())
	}
	return bin
}

type mcpProc struct {
	t      *testing.T
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	reader *bufio.Reader
	stderr *bytes.Buffer
	nextID int
	closed bool
}

func startMCPProc(t *testing.T, bin, serverURL, token string) *mcpProc {
	t.Helper()
	cmd := exec.Command(bin, "mcp")
	cmd.Env = append(os.Environ(),
		"KANDO_URL="+serverURL,
		"KANDO_TOKEN="+token,
	)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		t.Fatalf("stdin pipe: %v", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatalf("stdout pipe: %v", err)
	}
	stderr := &bytes.Buffer{}
	cmd.Stderr = stderr
	if err := cmd.Start(); err != nil {
		t.Fatalf("start kando mcp: %v", err)
	}
	p := &mcpProc{t: t, cmd: cmd, stdin: stdin, reader: bufio.NewReaderSize(stdout, 1<<20), stderr: stderr}
	t.Cleanup(func() {
		if p.closed {
			return
		}
		_ = p.stdin.Close()
		_ = p.cmd.Process.Kill()
		_ = p.cmd.Wait()
	})
	return p
}

func (p *mcpProc) close() {
	p.t.Helper()
	if p.closed {
		return
	}
	p.closed = true
	_ = p.stdin.Close()
	done := make(chan error, 1)
	go func() { done <- p.cmd.Wait() }()
	select {
	case err := <-done:
		if err != nil {
			p.t.Fatalf("kando mcp exit error: %v; stderr: %s", err, p.stderr.String())
		}
	case <-time.After(10 * time.Second):
		_ = p.cmd.Process.Kill()
		p.t.Fatalf("kando mcp did not exit after stdin closed; stderr: %s", p.stderr.String())
	}
}

func (p *mcpProc) writeLine(msg map[string]any) {
	p.t.Helper()
	raw, err := json.Marshal(msg)
	if err != nil {
		p.t.Fatalf("marshal JSON-RPC message: %v", err)
	}
	if _, err := p.stdin.Write(append(raw, '\n')); err != nil {
		p.t.Fatalf("write to kando mcp: %v; stderr: %s", err, p.stderr.String())
	}
}

func (p *mcpProc) readResponse() map[string]any {
	p.t.Helper()
	type readResult struct {
		line []byte
		err  error
	}
	ch := make(chan readResult, 1)
	go func() {
		line, err := p.reader.ReadBytes('\n')
		ch <- readResult{line: line, err: err}
	}()
	select {
	case res := <-ch:
		if res.err != nil {
			p.t.Fatalf("read from kando mcp: %v; stderr: %s", res.err, p.stderr.String())
		}
		var msg map[string]any
		if err := json.Unmarshal(bytes.TrimSpace(res.line), &msg); err != nil {
			p.t.Fatalf("kando mcp wrote non-JSON: %q (%v); stderr: %s", string(res.line), err, p.stderr.String())
		}
		return msg
	case <-time.After(20 * time.Second):
		p.t.Fatalf("timed out waiting for kando mcp response; stderr: %s", p.stderr.String())
		return nil
	}
}

func (p *mcpProc) notify(method string, params any) {
	p.t.Helper()
	msg := map[string]any{"jsonrpc": "2.0", "method": method}
	if params != nil {
		msg["params"] = params
	}
	p.writeLine(msg)
}

func (p *mcpProc) request(method string, params any) map[string]any {
	p.t.Helper()
	id := p.nextID
	p.nextID++
	msg := map[string]any{"jsonrpc": "2.0", "id": id, "method": method}
	if params != nil {
		msg["params"] = params
	}
	p.writeLine(msg)
	resp := p.readResponse()
	if resp["jsonrpc"] != "2.0" {
		p.t.Fatalf("response jsonrpc = %v, want 2.0: %+v", resp["jsonrpc"], resp)
	}
	gotID, _ := resp["id"].(float64)
	if int(gotID) != id {
		p.t.Fatalf("response id = %v, want %d (a notification may have received a response): %+v", resp["id"], id, resp)
	}
	return resp
}

func (p *mcpProc) initialize() map[string]any {
	p.t.Helper()
	resp := p.request("initialize", map[string]any{
		"protocolVersion": "2025-06-18",
		"capabilities":    map[string]any{},
		"clientInfo":      map[string]any{"name": "kando-mcp-e2e", "version": "1.0.0"},
	})
	if errObj, ok := resp["error"]; ok {
		p.t.Fatalf("initialize returned error: %+v", errObj)
	}
	result, _ := resp["result"].(map[string]any)
	if result == nil {
		p.t.Fatalf("initialize has no result: %+v", resp)
	}
	p.notify("notifications/initialized", map[string]any{})
	return result
}

func (p *mcpProc) listTools() []map[string]any {
	p.t.Helper()
	resp := p.request("tools/list", map[string]any{})
	if errObj, ok := resp["error"]; ok {
		p.t.Fatalf("tools/list returned error: %+v", errObj)
	}
	result := resp["result"].(map[string]any)
	rawTools := result["tools"].([]any)
	out := make([]map[string]any, 0, len(rawTools))
	for _, raw := range rawTools {
		out = append(out, raw.(map[string]any))
	}
	return out
}

func (p *mcpProc) callTool(name string, args map[string]any) (string, bool) {
	p.t.Helper()
	if args == nil {
		args = map[string]any{}
	}
	resp := p.request("tools/call", map[string]any{"name": name, "arguments": args})
	if errObj, ok := resp["error"]; ok {
		p.t.Fatalf("tools/call %s returned protocol error: %+v", name, errObj)
	}
	result, ok := resp["result"].(map[string]any)
	if !ok {
		p.t.Fatalf("tools/call %s result is not an object: %+v", name, resp)
	}
	content, ok := result["content"].([]any)
	if !ok || len(content) == 0 {
		p.t.Fatalf("tools/call %s result has no content: %+v", name, result)
	}
	first, ok := content[0].(map[string]any)
	if !ok || first["type"] != "text" {
		p.t.Fatalf("tools/call %s content[0] is not text: %+v", name, content[0])
	}
	text, _ := first["text"].(string)
	isError, _ := result["isError"].(bool)
	return text, isError
}

func (p *mcpProc) callToolJSON(name string, args map[string]any) map[string]any {
	p.t.Helper()
	text, isError := p.callTool(name, args)
	if isError {
		p.t.Fatalf("tools/call %s returned isError: %s", name, text)
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		p.t.Fatalf("tools/call %s text is not JSON: %v; text: %s", name, err, text)
	}
	return out
}

func TestKandoMCPStdioEndToEnd(t *testing.T) {
	bin := buildKandoBinary(t)

	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("admin@example.com", "Admin")
	admin.must("POST", "/api/boards", map[string]any{
		"board": mcpBoardFixture("board-1", "Launch", "workspace", "card-1", "First card"),
	}, http.StatusCreated)
	env.addMember(admin, "viewer@example.com", "Viewer", "Observer")
	viewer := env.client()
	viewer.login("viewer@example.com", "password123")

	adminTok := createWorkspaceToken(t, admin, "Claude Code")
	viewerTok := createWorkspaceToken(t, viewer, "Viewer agent")

	proc := startMCPProc(t, bin, env.http.URL, adminTok.Secret)
	initResult := proc.initialize()
	if initResult["protocolVersion"] != "2025-06-18" {
		t.Fatalf("initialize protocolVersion = %v", initResult["protocolVersion"])
	}
	serverInfo := initResult["serverInfo"].(map[string]any)
	if serverInfo["name"] != "kando" || serverInfo["version"] == "" {
		t.Fatalf("initialize serverInfo: %+v", serverInfo)
	}
	caps := initResult["capabilities"].(map[string]any)
	if _, ok := caps["tools"]; !ok {
		t.Fatalf("initialize capabilities missing tools: %+v", caps)
	}

	// notifications/initialized gets no response: the next line must be the ping response.
	pingResp := proc.request("ping", map[string]any{})
	if pingResp["result"] == nil {
		t.Fatalf("ping result missing: %+v", pingResp)
	}

	// tools/list has every required tool with a clear object schema.
	toolList := proc.listTools()
	expectedTools := []string{
		"list_workspaces", "get_workspace", "update_workspace", "list_members",
		"list_boards", "create_board", "get_board", "update_board", "archive_board",
		"unarchive_board", "delete_board", "create_list", "update_list", "move_list",
		"archive_list", "unarchive_list", "delete_list", "search_cards", "create_card",
		"update_card", "move_card", "complete_card", "archive_card", "unarchive_card",
		"delete_card", "assign_member", "unassign_member", "add_comment", "list_comments",
		"edit_comment", "delete_comment", "list_checklists", "add_checklist",
		"update_checklist", "delete_checklist", "add_checklist_item", "update_checklist_item",
		"delete_checklist_item", "list_labels", "create_label", "update_label",
		"delete_label", "list_inbox", "list_due",
	}
	seen := map[string]map[string]any{}
	for _, tool := range toolList {
		name, _ := tool["name"].(string)
		seen[name] = tool
		if desc, _ := tool["description"].(string); strings.TrimSpace(desc) == "" {
			t.Fatalf("tool %s has no description", name)
		}
		schema, ok := tool["inputSchema"].(map[string]any)
		if !ok || schema["type"] != "object" {
			t.Fatalf("tool %s has no object inputSchema: %+v", name, tool)
		}
		if _, ok := schema["properties"].(map[string]any); !ok {
			t.Fatalf("tool %s schema has no properties: %+v", name, schema)
		}
	}
	for _, name := range expectedTools {
		if seen[name] == nil {
			t.Fatalf("tools/list is missing %s; got %d tools", name, len(toolList))
		}
	}
	if len(toolList) != len(expectedTools) {
		t.Fatalf("tools/list returned %d tools, want %d", len(toolList), len(expectedTools))
	}
	createSchema := seen["create_card"]["inputSchema"].(map[string]any)
	required := createSchema["required"].([]any)
	requiredSet := map[string]bool{}
	for _, raw := range required {
		requiredSet[raw.(string)] = true
	}
	for _, key := range []string{"board_id", "list_id", "title"} {
		if !requiredSet[key] {
			t.Fatalf("create_card schema should require %s: %+v", key, required)
		}
	}

	// list_workspaces and list_boards
	wsOut := proc.callToolJSON("list_workspaces", nil)
	workspaces := wsOut["workspaces"].([]any)
	if len(workspaces) != 1 || workspaces[0].(map[string]any)["role"] != "Admin" {
		t.Fatalf("list_workspaces: %+v", wsOut)
	}
	boardsOut := proc.callToolJSON("list_boards", nil)
	boards := boardsOut["boards"].([]any)
	if len(boards) != 1 {
		t.Fatalf("list_boards: %+v", boardsOut)
	}
	boardSummary := boards[0].(map[string]any)
	if boardSummary["id"] != "board-1" || boardSummary["title"] != "Launch" || boardSummary["list_count"].(float64) != 2 || boardSummary["card_count"].(float64) != 1 {
		t.Fatalf("list_boards summary: %+v", boardSummary)
	}

	// get_board
	boardOut := proc.callToolJSON("get_board", map[string]any{"board_id": "board-1"})
	board := boardOut["board"].(map[string]any)
	lists := board["lists"].([]any)
	if len(lists) != 2 {
		t.Fatalf("get_board lists: %+v", boardOut)
	}
	firstCardFound := false
	for _, rawList := range lists {
		list := rawList.(map[string]any)
		if list["id"] == "list-todo" {
			for _, rawCard := range list["cards"].([]any) {
				if rawCard.(map[string]any)["id"] == "card-1" {
					firstCardFound = true
				}
			}
		}
	}
	if !firstCardFound {
		t.Fatalf("get_board did not contain card-1: %+v", boardOut)
	}

	// search_cards
	searchOut := proc.callToolJSON("search_cards", map[string]any{"query": "First"})
	searchMatches := searchOut["matches"].([]any)
	if len(searchMatches) != 1 || searchMatches[0].(map[string]any)["card_id"] != "card-1" {
		t.Fatalf("search_cards: %+v", searchOut)
	}

	// create_card with fields
	createdOut := proc.callToolJSON("create_card", map[string]any{
		"board_id": "board-1", "list_id": "list-todo", "title": "MCP created card",
		"description": "Created through stdio", "priority": "high", "due_date": "2026-12-20",
		"labels": []string{"Bug"}, "members": []string{"Admin"},
	})
	card := createdOut["card"].(map[string]any)
	cardID, _ := card["id"].(string)
	if cardID == "" || card["title"] != "MCP created card" || card["priority"] != "high" || card["due_date"] != "2026-12-20" {
		t.Fatalf("create_card: %+v", createdOut)
	}
	if len(card["labels"].([]any)) != 1 || card["labels"].([]any)[0] != "label-bug" {
		t.Fatalf("create_card labels: %+v", card)
	}

	// list_due finds the new open card (due 2026-12-20, today is 2026-12-17).
	dueOut := proc.callToolJSON("list_due", map[string]any{"days": 7})
	dueCards := dueOut["cards"].([]any)
	if len(dueCards) != 1 || dueCards[0].(map[string]any)["card_id"] != cardID || dueCards[0].(map[string]any)["overdue"] != false {
		t.Fatalf("list_due: %+v", dueOut)
	}

	// update_card
	updatedOut := proc.callToolJSON("update_card", map[string]any{
		"board_id": "board-1", "card_id": cardID, "title": "MCP updated card", "priority": "urgent",
	})
	updatedCard := updatedOut["card"].(map[string]any)
	if updatedCard["title"] != "MCP updated card" || updatedCard["priority"] != "urgent" {
		t.Fatalf("update_card: %+v", updatedOut)
	}

	// move_card to Done
	movedOut := proc.callToolJSON("move_card", map[string]any{
		"board_id": "board-1", "card_id": cardID, "list_id": "list-done",
	})
	if movedOut["list_id"] != "list-done" || movedOut["completed"] != true || movedOut["entered_done"] != true {
		t.Fatalf("move_card: %+v", movedOut)
	}

	// complete_card moves card-1 to Done
	completedOut := proc.callToolJSON("complete_card", map[string]any{
		"board_id": "board-1", "card_id": "card-1",
	})
	if completedOut["completed"] != true || completedOut["list_id"] != "list-done" || completedOut["method"] != "done_list" {
		t.Fatalf("complete_card: %+v", completedOut)
	}

	// add_comment
	commentOut := proc.callToolJSON("add_comment", map[string]any{
		"board_id": "board-1", "card_id": cardID, "text": "@Viewer looks ready — nice work",
	})
	comment := commentOut["comment"].(map[string]any)
	if comment["author"] != "Admin" || !strings.Contains(comment["text"].(string), "looks ready") {
		t.Fatalf("add_comment: %+v", commentOut)
	}

	// add_checklist
	checklistOut := proc.callToolJSON("add_checklist", map[string]any{
		"board_id": "board-1", "card_id": cardID, "title": "QA",
		"items": []string{"Check logs", "Verify UI"},
	})
	checklist := checklistOut["checklist"].(map[string]any)
	if checklist["title"] != "QA" || len(checklist["items"].([]any)) != 2 || checklist["items"].([]any)[0].(map[string]any)["done"] != false {
		t.Fatalf("add_checklist: %+v", checklistOut)
	}

	// Verify the saved board through get_board: both cards are in Done and the new card has comment and checklist.
	afterOut := proc.callToolJSON("get_board", map[string]any{"board_id": "board-1"})
	afterBoard := afterOut["board"].(map[string]any)
	doneCards := map[string]map[string]any{}
	for _, rawList := range afterBoard["lists"].([]any) {
		list := rawList.(map[string]any)
		if list["id"] != "list-done" {
			continue
		}
		for _, rawCard := range list["cards"].([]any) {
			c := rawCard.(map[string]any)
			doneCards[c["id"].(string)] = c
		}
	}
	if doneCards["card-1"] == nil || doneCards[cardID] == nil {
		t.Fatalf("Done list should contain card-1 and %s: %+v", cardID, doneCards)
	}
	if doneCards[cardID]["completed"] != true || doneCards[cardID]["comment_count"].(float64) != 1 || len(doneCards[cardID]["checklists"].([]any)) != 1 {
		t.Fatalf("saved card details: %+v", doneCards[cardID])
	}

	// Admin inbox does not contain Viewer's mention notification.
	adminInbox := proc.callToolJSON("list_inbox", nil)
	if len(adminInbox["notifications"].([]any)) != 0 {
		t.Fatalf("admin inbox should be empty: %+v", adminInbox)
	}

	// Viewer token: read works, inbox has the mention, write is denied.
	viewerProc := startMCPProc(t, bin, env.http.URL, viewerTok.Secret)
	viewerProc.initialize()
	viewerBoards := viewerProc.callToolJSON("list_boards", nil)["boards"].([]any)
	if len(viewerBoards) != 1 || viewerBoards[0].(map[string]any)["role"] != "observer" {
		t.Fatalf("viewer list_boards: %+v", viewerBoards)
	}
	viewerInbox := viewerProc.callToolJSON("list_inbox", nil)
	viewerNotes := viewerInbox["notifications"].([]any)
	if len(viewerNotes) != 1 || !strings.Contains(viewerNotes[0].(map[string]any)["text"].(string), "mentioned you") {
		t.Fatalf("viewer inbox should contain one mention: %+v", viewerInbox)
	}
	deniedText, denied := viewerProc.callTool("create_card", map[string]any{
		"board_id": "board-1", "list_id": "list-todo", "title": "Viewer attempt",
	})
	if !denied {
		t.Fatalf("viewer create_card should be denied, got success: %s", deniedText)
	}
	if !strings.Contains(strings.ToLower(deniedText), "view-only") || !strings.Contains(deniedText, "Observer") {
		t.Fatalf("viewer denial should be clear and mention the role: %s", deniedText)
	}

	// Confirm the denied viewer write changed nothing.
	verifyOut := proc.callToolJSON("get_board", map[string]any{"board_id": "board-1"})
	verifyBoard := verifyOut["board"].(map[string]any)
	todoCards := 0
	for _, rawList := range verifyBoard["lists"].([]any) {
		list := rawList.(map[string]any)
		if list["id"] == "list-todo" {
			todoCards = len(list["cards"].([]any))
		}
		for _, rawCard := range list["cards"].([]any) {
			if rawCard.(map[string]any)["title"] == "Viewer attempt" {
				t.Fatalf("denied viewer write was saved: %+v", rawCard)
			}
		}
	}
	if todoCards != 0 {
		t.Fatalf("todo list should remain empty after denied viewer write, got %d cards", todoCards)
	}

	// Unknown tools return an actionable JSON-RPC error.
	unknownResp := proc.request("tools/call", map[string]any{"name": "delete_everything", "arguments": map[string]any{}})
	errObj, ok := unknownResp["error"].(map[string]any)
	if !ok || !strings.Contains(fmt.Sprint(errObj["message"]), "Unknown tool") {
		t.Fatalf("unknown tool error: %+v", unknownResp)
	}

	viewerProc.close()
	proc.close()
}
