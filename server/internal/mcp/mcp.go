// Package mcp implements the `kando mcp` stdio Model Context Protocol server.
// It speaks newline-delimited JSON-RPC 2.0 on stdin/stdout and calls the
// Kando server REST API with a workspace personal access token. The server
// enforces roles, board permissions and plan limits; this package only
// validates tool inputs, calls the API and formats compact results.
package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Config holds the connection settings for one MCP stdio session.
type Config struct {
	ServerURL  string
	Token      string
	Version    string
	HTTPClient *http.Client
}

// Server is one stdio MCP session.
type Server struct {
	baseURL string
	token   string
	version string
	client  *http.Client
}

// Run reads JSON-RPC messages from in and writes responses to out until in
// closes or a fatal read error occurs. Notifications never get a response.
func Run(ctx context.Context, cfg Config, in io.Reader, out io.Writer) error {
	s := &Server{
		baseURL: strings.TrimRight(strings.TrimSpace(cfg.ServerURL), "/"),
		token:   strings.TrimSpace(cfg.Token),
		version: strings.TrimSpace(cfg.Version),
		client:  cfg.HTTPClient,
	}
	if s.client == nil {
		s.client = &http.Client{Timeout: 30 * time.Second}
	}
	if s.version == "" {
		s.version = "dev"
	}
	if s.baseURL == "" {
		return errors.New("KANDO_URL is required")
	}
	if s.token == "" {
		return errors.New("KANDO_TOKEN is required")
	}
	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 64*1024), 8*1024*1024)
	writer := bufio.NewWriter(out)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		resp := s.handleLine(ctx, []byte(line))
		if resp == nil {
			continue
		}
		raw, err := json.Marshal(resp)
		if err != nil {
			continue
		}
		if _, err := writer.Write(append(raw, '\n')); err != nil {
			return err
		}
		if err := writer.Flush(); err != nil {
			return err
		}
	}
	return scanner.Err()
}

type rpcRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type rpcResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *rpcError       `json:"error,omitempty"`
}

func rpcErrorResponse(id json.RawMessage, code int, message string) *rpcResponse {
	if id == nil {
		id = json.RawMessage("null")
	}
	return &rpcResponse{JSONRPC: "2.0", ID: id, Error: &rpcError{Code: code, Message: message}}
}

func rpcResultResponse(id json.RawMessage, result any) *rpcResponse {
	return &rpcResponse{JSONRPC: "2.0", ID: id, Result: result}
}

func (s *Server) handleLine(ctx context.Context, line []byte) *rpcResponse {
	var req rpcRequest
	if err := json.Unmarshal(line, &req); err != nil {
		return rpcErrorResponse(nil, -32700, "Parse error: each stdin line must be one JSON-RPC 2.0 message.")
	}
	if req.JSONRPC != "2.0" || strings.TrimSpace(req.Method) == "" {
		if req.ID == nil {
			return nil
		}
		return rpcErrorResponse(req.ID, -32600, "Invalid Request: expected JSON-RPC 2.0 with a method.")
	}
	isNotification := req.ID == nil
	// Notifications (including notifications/initialized and cancelled) never
	// receive a response. Unknown notifications are ignored per JSON-RPC 2.0.
	if isNotification {
		return nil
	}
	switch req.Method {
	case "initialize":
		return rpcResultResponse(req.ID, s.handleInitialize(req.Params))
	case "ping":
		return rpcResultResponse(req.ID, map[string]any{})
	case "tools/list":
		return rpcResultResponse(req.ID, map[string]any{"tools": tools()})
	case "tools/call":
		return s.handleToolsCall(ctx, req.ID, req.Params)
	case "notifications/initialized":
		return rpcResultResponse(req.ID, map[string]any{})
	default:
		return rpcErrorResponse(req.ID, -32601, "Method not found: "+req.Method+". Supported methods: initialize, ping, tools/list, tools/call.")
	}
}

func (s *Server) handleInitialize(raw json.RawMessage) map[string]any {
	var params struct {
		ProtocolVersion string `json:"protocolVersion"`
	}
	if len(raw) > 0 {
		_ = json.Unmarshal(raw, &params)
	}
	// The tools/list + tools/call surface is stable across MCP revisions.
	// Echo the client's protocol version when it sends one, and fall back to a
	// widely supported revision for older clients.
	version := strings.TrimSpace(params.ProtocolVersion)
	if version == "" {
		version = "2025-06-18"
	}
	return map[string]any{
		"protocolVersion": version,
		"capabilities": map[string]any{
			"tools": map[string]any{"listChanged": false},
		},
		"serverInfo": map[string]any{
			"name":    "kando",
			"version": s.version,
		},
		"instructions": "Kando workspaces, boards, lists, cards, comments, checklists, labels and members through a workspace token. Tools act as the token's user and the server enforces workspace roles, board permissions and plan rules. Start with list_workspaces, list_boards, get_board and search_cards. Delete and archive tools exist; deletes are permanent and need editor or admin rights. Read-only roles can search and read but writes return a clear permission error.",
	}
}

type toolCallParams struct {
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}

func (s *Server) handleToolsCall(ctx context.Context, id json.RawMessage, raw json.RawMessage) *rpcResponse {
	var params toolCallParams
	if len(raw) == 0 {
		return rpcErrorResponse(id, -32602, "Invalid params: tools/call needs a tool name and arguments.")
	}
	if err := json.Unmarshal(raw, &params); err != nil {
		return rpcErrorResponse(id, -32602, "Invalid params: tools/call needs a JSON object with name and arguments.")
	}
	name := strings.TrimSpace(params.Name)
	if name == "" {
		return rpcErrorResponse(id, -32602, "Invalid params: tool name is required. Call tools/list to see available tools.")
	}
	if params.Arguments == nil {
		params.Arguments = map[string]any{}
	}
	if !knownTool(name) {
		return rpcErrorResponse(id, -32602, "Unknown tool: "+name+". Call tools/list to see available tools.")
	}
	data, err := s.callTool(ctx, name, params.Arguments)
	if err != nil {
		return rpcResultResponse(id, map[string]any{
			"content": []map[string]any{{"type": "text", "text": err.Error()}},
			"isError": true,
		})
	}
	rawResp, marshalErr := json.MarshalIndent(data, "", "  ")
	if marshalErr != nil {
		return rpcResultResponse(id, map[string]any{
			"content": []map[string]any{{"type": "text", "text": "Could not format the server response."}},
			"isError": true,
		})
	}
	return rpcResultResponse(id, map[string]any{
		"content": []map[string]any{{"type": "text", "text": string(rawResp)}},
		"isError": false,
	})
}

// ---------- REST client ----------

type apiError struct {
	Status  int
	Message string
}

func (e *apiError) Error() string {
	message := e.Message
	if e.Status == http.StatusUnauthorized {
		message += " Check that KANDO_URL points to your Kando server and KANDO_TOKEN is a current workspace token from Kando settings."
	}
	return fmt.Sprintf("Kando server error (HTTP %d): %s", e.Status, message)
}

func (s *Server) request(ctx context.Context, method, path string, query url.Values, body any) (map[string]any, error) {
	endpoint := s.baseURL + path
	if len(query) > 0 {
		endpoint += "?" + query.Encode()
	}
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, fmt.Errorf("could not encode request: %w", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, reader)
	if err != nil {
		return nil, fmt.Errorf("invalid Kando server URL %q: %w", s.baseURL, err)
	}
	req.Header.Set("Authorization", "Bearer "+s.token)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("could not reach the Kando server at %s: %v. Check KANDO_URL and that the server is running.", s.baseURL, err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, fmt.Errorf("could not read the Kando server response: %v", err)
	}
	var data map[string]any
	if len(bytes.TrimSpace(raw)) > 0 {
		if err := json.Unmarshal(raw, &data); err != nil {
			if resp.StatusCode >= 400 {
				return nil, &apiError{Status: resp.StatusCode, Message: strings.TrimSpace(string(raw))}
			}
			return nil, fmt.Errorf("Kando server returned non-JSON data (HTTP %d). Check that KANDO_URL points to the Kando server.", resp.StatusCode)
		}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		message := ""
		if data != nil {
			message, _ = data["error"].(string)
		}
		if message == "" {
			message = http.StatusText(resp.StatusCode)
		}
		return nil, &apiError{Status: resp.StatusCode, Message: message}
	}
	if data == nil {
		data = map[string]any{}
	}
	return data, nil
}

// ---------- tool arguments ----------

type inputError struct{ message string }

func (e *inputError) Error() string { return e.message }

func argString(args map[string]any, key string, required bool) (string, error) {
	raw, exists := args[key]
	if !exists || raw == nil {
		if required {
			return "", &inputError{message: fmt.Sprintf("Invalid arguments: %s is required.", key)}
		}
		return "", nil
	}
	str, ok := raw.(string)
	if !ok {
		return "", &inputError{message: fmt.Sprintf("Invalid arguments: %s must be a string.", key)}
	}
	str = strings.TrimSpace(str)
	if required && str == "" {
		return "", &inputError{message: fmt.Sprintf("Invalid arguments: %s cannot be empty.", key)}
	}
	return str, nil
}

func argInt(args map[string]any, key string) (int, bool, error) {
	raw, exists := args[key]
	if !exists || raw == nil {
		return 0, false, nil
	}
	switch v := raw.(type) {
	case float64:
		if v != float64(int(v)) {
			return 0, false, &inputError{message: fmt.Sprintf("Invalid arguments: %s must be a whole number.", key)}
		}
		return int(v), true, nil
	case int:
		return v, true, nil
	case int64:
		return int(v), true, nil
	default:
		return 0, false, &inputError{message: fmt.Sprintf("Invalid arguments: %s must be a whole number.", key)}
	}
}

func argBool(args map[string]any, key string) (bool, bool, error) {
	raw, exists := args[key]
	if !exists || raw == nil {
		return false, false, nil
	}
	b, ok := raw.(bool)
	if !ok {
		return false, false, &inputError{message: fmt.Sprintf("Invalid arguments: %s must be true or false.", key)}
	}
	return b, true, nil
}

func copyArgs(args map[string]any, skip ...string) map[string]any {
	skipSet := map[string]bool{}
	for _, key := range skip {
		skipSet[key] = true
	}
	out := map[string]any{}
	for k, v := range args {
		if !skipSet[k] {
			out[k] = v
		}
	}
	return out
}

func (s *Server) callTool(ctx context.Context, name string, args map[string]any) (map[string]any, error) {
	esc := url.PathEscape
	switch name {
	case "list_workspaces":
		return s.request(ctx, http.MethodGet, "/api/mcp/workspaces", nil, nil)
	case "get_workspace":
		return s.request(ctx, http.MethodGet, "/api/mcp/workspace", nil, nil)
	case "update_workspace":
		body := copyArgs(args)
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide at least one field to update (name, description, default_background or collections)."}
		}
		return s.request(ctx, http.MethodPatch, "/api/mcp/workspace", nil, body)
	case "list_members":
		return s.request(ctx, http.MethodGet, "/api/mcp/workspace/members", nil, nil)
	case "list_boards":
		q := url.Values{}
		include, has, err := argBool(args, "include_archived")
		if err != nil {
			return nil, err
		}
		if has && include {
			q.Set("include_archived", "true")
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/boards", q, nil)
	case "create_board":
		title, err := argString(args, "title", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args)
		body["title"] = title
		return s.request(ctx, http.MethodPost, "/api/mcp/boards", nil, body)
	case "get_board":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		q := url.Values{}
		include, has, err := argBool(args, "include_archived")
		if err != nil {
			return nil, err
		}
		if has && include {
			q.Set("include_archived", "true")
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/boards/"+esc(boardID), q, nil)
	case "update_board":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id")
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide at least one field to update (title, description or visibility)."}
		}
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID), nil, body)
	case "archive_board":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/archive", nil, map[string]any{})
	case "unarchive_board":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/unarchive", nil, map[string]any{})
	case "delete_board":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID), nil, nil)
	case "create_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		title, err := argString(args, "title", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id")
		body["title"] = title
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/lists", nil, body)
	case "update_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "list_id")
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide at least one field to update (title, description, is_done_list or color)."}
		}
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/lists/"+esc(listID), nil, body)
	case "move_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "list_id")
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide position (top or bottom) or index."}
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/lists/"+esc(listID)+"/move", nil, body)
	case "archive_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/lists/"+esc(listID)+"/archive", nil, map[string]any{})
	case "unarchive_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/lists/"+esc(listID)+"/unarchive", nil, map[string]any{})
	case "delete_list":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/lists/"+esc(listID), nil, nil)
	case "search_cards":
		query, err := argString(args, "query", true)
		if err != nil {
			return nil, err
		}
		q := url.Values{"query": {query}}
		if boardID, _ := argString(args, "board_id", false); boardID != "" {
			q.Set("board_id", boardID)
		}
		limit, has, err := argInt(args, "limit")
		if err != nil {
			return nil, err
		}
		if has {
			q.Set("limit", strconv.Itoa(limit))
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/search", q, nil)
	case "create_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id")
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards", nil, body)
	case "update_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id")
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide at least one field to update (title, description, priority, due_date, start_date, labels or members)."}
		}
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID), nil, body)
	case "move_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		listID, err := argString(args, "list_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id")
		body["list_id"] = listID
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/move", nil, body)
	case "complete_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/complete", nil, map[string]any{})
	case "archive_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/archive", nil, map[string]any{})
	case "unarchive_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/unarchive", nil, map[string]any{})
	case "delete_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID), nil, nil)
	case "assign_member":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id")
		if member, err := argString(args, "member", true); err != nil {
			return nil, err
		} else {
			body["member"] = member
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/members", nil, body)
	case "unassign_member":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		member, err := argString(args, "member", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/members/"+esc(member), nil, nil)
	case "add_comment":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		body := map[string]any{}
		if text, ok := args["text"]; ok {
			body["text"] = text
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/comments", nil, body)
	case "list_comments":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/comments", nil, nil)
	case "edit_comment":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		commentID, err := argString(args, "comment_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id", "comment_id")
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/comments/"+esc(commentID), nil, body)
	case "delete_comment":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		commentID, err := argString(args, "comment_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/comments/"+esc(commentID), nil, nil)
	case "add_checklist":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		body := map[string]any{}
		if items, ok := args["items"]; ok {
			body["items"] = items
		}
		if title, ok := args["title"]; ok {
			body["title"] = title
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists", nil, body)
	case "list_checklists":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists", nil, nil)
	case "update_checklist":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		checklistID, err := argString(args, "checklist_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id", "checklist_id")
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists/"+esc(checklistID), nil, body)
	case "delete_checklist":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		checklistID, err := argString(args, "checklist_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists/"+esc(checklistID), nil, nil)
	case "add_checklist_item":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		checklistID, err := argString(args, "checklist_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id", "checklist_id")
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists/"+esc(checklistID)+"/items", nil, body)
	case "update_checklist_item":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		checklistID, err := argString(args, "checklist_id", true)
		if err != nil {
			return nil, err
		}
		itemID, err := argString(args, "item_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "card_id", "checklist_id", "item_id")
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists/"+esc(checklistID)+"/items/"+esc(itemID), nil, body)
	case "delete_checklist_item":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		checklistID, err := argString(args, "checklist_id", true)
		if err != nil {
			return nil, err
		}
		itemID, err := argString(args, "item_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/cards/"+esc(cardID)+"/checklists/"+esc(checklistID)+"/items/"+esc(itemID), nil, nil)
	case "list_labels":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/boards/"+esc(boardID)+"/labels", nil, nil)
	case "create_label":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id")
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+esc(boardID)+"/labels", nil, body)
	case "update_label":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		labelID, err := argString(args, "label_id", true)
		if err != nil {
			return nil, err
		}
		body := copyArgs(args, "board_id", "label_id")
		if len(body) == 0 {
			return nil, &inputError{message: "Invalid arguments: provide at least one field to update (name or color)."}
		}
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+esc(boardID)+"/labels/"+esc(labelID), nil, body)
	case "delete_label":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		labelID, err := argString(args, "label_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodDelete, "/api/mcp/boards/"+esc(boardID)+"/labels/"+esc(labelID), nil, nil)
	case "list_inbox":
		q := url.Values{}
		limit, has, err := argInt(args, "limit")
		if err != nil {
			return nil, err
		}
		if has {
			q.Set("limit", strconv.Itoa(limit))
		}
		unread, has, err := argBool(args, "unread_only")
		if err != nil {
			return nil, err
		}
		if has && unread {
			q.Set("unread_only", "true")
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/inbox", q, nil)
	case "list_due":
		q := url.Values{}
		days, has, err := argInt(args, "days")
		if err != nil {
			return nil, err
		}
		if has {
			q.Set("days", strconv.Itoa(days))
		}
		if boardID, _ := argString(args, "board_id", false); boardID != "" {
			q.Set("board_id", boardID)
		}
		return s.request(ctx, http.MethodGet, "/api/mcp/due", q, nil)
	default:
		return nil, &inputError{message: "Unknown tool: " + name}
	}
}

// ---------- tool definitions ----------

func schemaObject(properties map[string]any, required []string) map[string]any {
	out := map[string]any{
		"type":                 "object",
		"properties":           properties,
		"additionalProperties": false,
	}
	if len(required) > 0 {
		out["required"] = required
	}
	return out
}

func strProp(description string) map[string]any {
	return map[string]any{"type": "string", "description": description}
}

func nullableDateProp(description string) map[string]any {
	return map[string]any{
		"type":        []string{"string", "null"},
		"description": description,
		"pattern":     `^\d{4}-\d{2}-\d{2}$`,
	}
}

func priorityProp() map[string]any {
	return map[string]any{
		"type":        "string",
		"description": "Priority: none, low, medium, high or urgent.",
		"enum":        []string{"none", "low", "medium", "high", "urgent"},
	}
}

func stringListProp(description string) map[string]any {
	return map[string]any{
		"type":        "array",
		"description": description,
		"items":       map[string]any{"type": "string"},
	}
}

func requiredBoardCard() map[string]any {
	return map[string]any{
		"board_id": strProp("Board ID. Use list_boards or get_board to find it."),
		"card_id":  strProp("Card ID. Use get_board or search_cards to find it."),
	}
}

type toolDef struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

func tools() []toolDef {
	tools := []toolDef{
		{
			Name:        "list_workspaces",
			Description: "List the workspace this token can access and the token user's role. A workspace token is scoped to one workspace.",
			InputSchema: schemaObject(map[string]any{}, nil),
		},
		{
			Name:        "get_workspace",
			Description: "Get the token's workspace details: name, description, default background, collections and your role.",
			InputSchema: schemaObject(map[string]any{}, nil),
		},
		{
			Name:        "update_workspace",
			Description: "Change basic workspace settings: name, description, default_background or collections. Requires a workspace Admin. Collections need Pro or Team.",
			InputSchema: schemaObject(map[string]any{
				"name":               strProp("New workspace name (1-80 characters)."),
				"description":        strProp("New workspace description."),
				"default_background": strProp("Default board background ID: sunset, grove, iris, citrus, tide, rose, ink, meadow, dusk, lagoon, sand, linen, aurora, terrazzo or mesh."),
				"collections":        map[string]any{"type": "array", "description": "Full collections list (portfolios). Needs Pro or Team.", "items": map[string]any{"type": "object"}},
			}, nil),
		},
		{
			Name:        "list_members",
			Description: "List members of the token's workspace with IDs, names, emails and roles. Use IDs or names to assign card members.",
			InputSchema: schemaObject(map[string]any{}, nil),
		},
		{
			Name:        "list_boards",
			Description: "List boards in the token's workspace that the token user can read, with list and card counts. Private boards of other users are not shown.",
			InputSchema: schemaObject(map[string]any{
				"include_archived": map[string]any{"type": "boolean", "description": "Include archived boards. Default false."},
			}, nil),
		},
		{
			Name:        "create_board",
			Description: "Create a board with the web app defaults: eight default labels with colors, sunset background and a default “To do” list. Pass lists or list_title to choose lists. Requires a Member or Admin workspace role.",
			InputSchema: schemaObject(map[string]any{
				"title":       strProp("Board title (required, 1-80 characters)."),
				"description": strProp("Optional board description."),
				"visibility":  map[string]any{"type": "string", "enum": []string{"workspace", "private", "public"}, "default": "workspace", "description": "Board visibility. Default workspace."},
				"background":  strProp("Board background ID. Default sunset."),
				"lists":       map[string]any{"type": "array", "description": "Optional list titles or objects {title, is_done_list}. When omitted, one list is created.", "items": map[string]any{"type": "string"}},
				"list_title":  strProp("Title for the default list when lists is omitted. Default “To do”."),
			}, []string{"title"}),
		},
		{
			Name:        "get_board",
			Description: "Get one readable board with its lists and active cards (IDs, titles, descriptions, priorities, due dates, labels, members, checklists and completion state). Use this before changing lists or cards to get current IDs.",
			InputSchema: schemaObject(map[string]any{
				"board_id":         strProp("Board ID from list_boards."),
				"include_archived": map[string]any{"type": "boolean", "description": "Include archived lists and cards. Default false."},
			}, []string{"board_id"}),
		},
		{
			Name:        "update_board",
			Description: "Rename a board or change its description or visibility. Changing visibility needs a workspace Admin or board Admin.",
			InputSchema: schemaObject(map[string]any{
				"board_id":    strProp("Board ID from list_boards."),
				"title":       strProp("New board title."),
				"description": strProp("New board description."),
				"visibility":  map[string]any{"type": "string", "enum": []string{"workspace", "private", "public"}, "description": "New visibility. Needs a workspace Admin or board Admin."},
			}, []string{"board_id"}),
		},
		{
			Name:        "archive_board",
			Description: "Archive a board. Archived boards stay readable with include_archived and can be restored.",
			InputSchema: schemaObject(map[string]any{"board_id": strProp("Board ID from list_boards.")}, []string{"board_id"}),
		},
		{
			Name:        "unarchive_board",
			Description: "Restore an archived board.",
			InputSchema: schemaObject(map[string]any{"board_id": strProp("Board ID from list_boards or list_boards with include_archived.")}, []string{"board_id"}),
		},
		{
			Name:        "delete_board",
			Description: "Permanently delete a board and all its lists and cards. Needs a workspace Admin or board Admin. This cannot be undone.",
			InputSchema: schemaObject(map[string]any{"board_id": strProp("Board ID from list_boards.")}, []string{"board_id"}),
		},
		{
			Name:        "create_list",
			Description: "Create a list at the end of a board. Requires edit access to the board.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"title":        strProp("List title (required)."),
				"description":  strProp("Optional list description."),
				"is_done_list": map[string]any{"type": "boolean", "description": "Cards moved here count as done. Default false."},
				"color":        strProp("Optional list palette hex color."),
			}, []string{"board_id", "title"}),
		},
		{
			Name:        "update_list",
			Description: "Rename a list or change its description, is_done_list flag or color.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"list_id":      strProp("List ID from get_board."),
				"title":        strProp("New list title."),
				"description":  strProp("New list description."),
				"is_done_list": map[string]any{"type": "boolean", "description": "Cards in this list count as done."},
				"color":        map[string]any{"type": []string{"string", "null"}, "description": "List palette hex color or null to clear."},
			}, []string{"board_id", "list_id"}),
		},
		{
			Name:        "move_list",
			Description: "Reorder a list within its board by position (top or bottom) or a zero-based index.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"list_id":  strProp("List ID from get_board."),
				"position": map[string]any{"description": "top, bottom or a zero-based index."},
				"index":    map[string]any{"type": "integer", "minimum": 0, "description": "Zero-based target position."},
			}, []string{"board_id", "list_id"}),
		},
		{
			Name:        "archive_list",
			Description: "Archive a list and keep its cards.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"list_id":  strProp("List ID from get_board."),
			}, []string{"board_id", "list_id"}),
		},
		{
			Name:        "unarchive_list",
			Description: "Restore an archived list.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"list_id":  strProp("List ID from get_board with include_archived."),
			}, []string{"board_id", "list_id"}),
		},
		{
			Name:        "delete_list",
			Description: "Permanently delete a list and all its cards. This cannot be undone.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"list_id":  strProp("List ID from get_board."),
			}, []string{"board_id", "list_id"}),
		},
		{
			Name:        "search_cards",
			Description: "Search readable boards by board title or description, and active cards by title, description, comment or checklist text. Returns compact matches with board, list, card and comment IDs.",
			InputSchema: schemaObject(map[string]any{
				"query":    map[string]any{"type": "string", "minLength": 1, "description": "Text to find (case-insensitive)."},
				"board_id": strProp("Optional board ID to search inside one board."),
				"limit":    map[string]any{"type": "integer", "minimum": 1, "maximum": 50, "default": 20, "description": "Maximum matches to return."},
			}, []string{"query"}),
		},
		{
			Name:        "create_card",
			Description: "Create a card at the bottom of an active list in a board the token user can edit. Requires an editor role; viewer tokens get a clear permission error.",
			InputSchema: schemaObject(map[string]any{
				"board_id":    strProp("Board ID from list_boards."),
				"list_id":     strProp("Target list ID from get_board."),
				"title":       strProp("Card title (required, non-empty)."),
				"description": strProp("Optional card description (Markdown)."),
				"priority":    priorityProp(),
				"due_date":    nullableDateProp("Optional due date (YYYY-MM-DD), or null to clear."),
				"start_date":  nullableDateProp("Optional start date (YYYY-MM-DD), or null to clear."),
				"labels":      stringListProp("Optional label IDs or label names already on the board."),
				"members":     stringListProp("Optional member IDs or names in the workspace."),
			}, []string{"board_id", "list_id", "title"}),
		},
		{
			Name:        "update_card",
			Description: "Update safe content fields on an active card. Only the fields you pass change. Use archive_card, unarchive_card or delete_card for archive state and removal.",
			InputSchema: schemaObject(map[string]any{
				"board_id":    strProp("Board ID from list_boards."),
				"card_id":     strProp("Card ID from get_board or search_cards."),
				"title":       strProp("New card title (must not be empty)."),
				"description": strProp("New card description (Markdown)."),
				"priority":    priorityProp(),
				"due_date":    nullableDateProp("New due date (YYYY-MM-DD), or null to clear."),
				"start_date":  nullableDateProp("New start date (YYYY-MM-DD), or null to clear."),
				"labels":      stringListProp("Replace labels with these label IDs or names."),
				"members":     stringListProp("Replace members with these member IDs or names."),
			}, []string{"board_id", "card_id"}),
		},
		{
			Name:        "move_card",
			Description: "Move an active card to another active list or reorder it in its current list. Target any list and position (top, bottom or zero-based index). Moving into a Done list completes the card; moving out reopens it.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"list_id":  strProp("Target active list ID from get_board."),
				"position": map[string]any{"description": "top, bottom or a zero-based index. Default bottom."},
				"index":    map[string]any{"type": "integer", "minimum": 0, "description": "Zero-based target position among active cards."},
			}, []string{"board_id", "card_id", "list_id"}),
		},
		{
			Name:        "complete_card",
			Description: "Complete a card: move it to the board's active Done list, or set its completion flag when the board has no Done list. Completing an already completed card is safe and reports already_completed.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "archive_card",
			Description: "Archive an active card. It moves to the end of its list and stays visible with get_board include_archived.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "unarchive_card",
			Description: "Restore an archived card to its list.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "delete_card",
			Description: "Permanently delete a card. This cannot be undone.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "assign_member",
			Description: "Assign a real workspace member to an active card by member ID or name.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"member":   strProp("Workspace member ID or name from list_members."),
			}, []string{"board_id", "card_id", "member"}),
		},
		{
			Name:        "unassign_member",
			Description: "Remove a workspace member from an active card by member ID or name.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"member":   strProp("Workspace member ID or name from list_members."),
			}, []string{"board_id", "card_id", "member"}),
		},
		{
			Name:        "add_comment",
			Description: "Add a comment as the token's user to an active card. @Name mentions notify teammates using the server's normal mention rules.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"text":     map[string]any{"type": "string", "minLength": 1, "maxLength": 20000, "description": "Comment text (Markdown)."},
			}, []string{"board_id", "card_id", "text"}),
		},
		{
			Name:        "list_comments",
			Description: "List comments on an active card with comment IDs, authors, text, edit times and reactions.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "edit_comment",
			Description: "Edit the text of a comment on an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":   strProp("Board ID from list_boards."),
				"card_id":    strProp("Card ID from get_board or search_cards."),
				"comment_id": strProp("Comment ID from list_comments or get_board."),
				"text":       map[string]any{"type": "string", "minLength": 1, "maxLength": 20000, "description": "New comment text."},
			}, []string{"board_id", "card_id", "comment_id", "text"}),
		},
		{
			Name:        "delete_comment",
			Description: "Delete a comment from an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":   strProp("Board ID from list_boards."),
				"card_id":    strProp("Card ID from get_board or search_cards."),
				"comment_id": strProp("Comment ID from list_comments or get_board."),
			}, []string{"board_id", "card_id", "comment_id"}),
		},
		{
			Name:        "list_checklists",
			Description: "List checklists and items on an active card with checklist and item IDs.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
		},
		{
			Name:        "add_checklist",
			Description: "Add a new checklist with unchecked items to an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"title":    map[string]any{"type": "string", "maxLength": 120, "default": "Checklist", "description": "Checklist title. Default “Checklist”."},
				"items":    map[string]any{"type": "array", "minItems": 1, "maxItems": 100, "items": map[string]any{"type": "string", "minLength": 1}, "description": "Checklist item texts (non-empty strings)."},
			}, []string{"board_id", "card_id", "items"}),
		},
		{
			Name:        "update_checklist",
			Description: "Rename a checklist on an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"card_id":      strProp("Card ID from get_board or search_cards."),
				"checklist_id": strProp("Checklist ID from list_checklists or get_board."),
				"title":        strProp("New checklist title."),
			}, []string{"board_id", "card_id", "checklist_id", "title"}),
		},
		{
			Name:        "delete_checklist",
			Description: "Delete a checklist from an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"card_id":      strProp("Card ID from get_board or search_cards."),
				"checklist_id": strProp("Checklist ID from list_checklists or get_board."),
			}, []string{"board_id", "card_id", "checklist_id"}),
		},
		{
			Name:        "add_checklist_item",
			Description: "Add an unchecked item to a checklist on an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"card_id":      strProp("Card ID from get_board or search_cards."),
				"checklist_id": strProp("Checklist ID from list_checklists or get_board."),
				"text":         strProp("Checklist item text."),
			}, []string{"board_id", "card_id", "checklist_id", "text"}),
		},
		{
			Name:        "update_checklist_item",
			Description: "Change the text of a checklist item and/or mark it done or not done.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"card_id":      strProp("Card ID from get_board or search_cards."),
				"checklist_id": strProp("Checklist ID from list_checklists or get_board."),
				"item_id":      strProp("Checklist item ID from list_checklists or get_board."),
				"text":         strProp("New item text."),
				"done":         map[string]any{"type": "boolean", "description": "True to mark the item done, false to reopen it."},
			}, []string{"board_id", "card_id", "checklist_id", "item_id"}),
		},
		{
			Name:        "delete_checklist_item",
			Description: "Remove an item from a checklist on an active card.",
			InputSchema: schemaObject(map[string]any{
				"board_id":     strProp("Board ID from list_boards."),
				"card_id":      strProp("Card ID from get_board or search_cards."),
				"checklist_id": strProp("Checklist ID from list_checklists or get_board."),
				"item_id":      strProp("Checklist item ID from list_checklists or get_board."),
			}, []string{"board_id", "card_id", "checklist_id", "item_id"}),
		},
		{
			Name:        "list_labels",
			Description: "List labels on a readable board with IDs, names and colors.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
			}, []string{"board_id"}),
		},
		{
			Name:        "create_label",
			Description: "Create a label on a board. Color is a #RRGGBB hex value; when omitted, the next default palette color is used.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"name":     strProp("Label name (unique on the board)."),
				"color":    strProp("Optional hex color like #E0653E."),
			}, []string{"board_id", "name"}),
		},
		{
			Name:        "update_label",
			Description: "Rename a label and/or change its color.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"label_id": strProp("Label ID from list_labels or get_board."),
				"name":     strProp("New label name."),
				"color":    strProp("New hex color like #E0653E."),
			}, []string{"board_id", "label_id"}),
		},
		{
			Name:        "delete_label",
			Description: "Delete a label and remove it from every card on the board.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"label_id": strProp("Label ID from list_labels or get_board."),
			}, []string{"board_id", "label_id"}),
		},
		{
			Name:        "list_inbox",
			Description: "List the token user's own inbox notifications (mentions and updates), newest first. Other users' notifications are never shown.",
			InputSchema: schemaObject(map[string]any{
				"limit":       map[string]any{"type": "integer", "minimum": 1, "maximum": 50, "default": 20, "description": "Maximum notifications to return."},
				"unread_only": map[string]any{"type": "boolean", "default": false, "description": "Only return unread notifications."},
			}, nil),
		},
		{
			Name:        "list_due",
			Description: "List incomplete cards with due dates from readable boards, sorted by due date. Includes overdue cards and cards due within the next N days. Completed cards and cards with due dates marked done are skipped.",
			InputSchema: schemaObject(map[string]any{
				"days":     map[string]any{"type": "integer", "minimum": 0, "maximum": 365, "default": 7, "description": "Include cards due today or within this many days. Overdue cards are always included."},
				"board_id": strProp("Optional board ID to check one board."),
			}, nil),
		},
	}
	return tools
}

func knownTool(name string) bool {
	for _, tool := range tools() {
		if tool.Name == name {
			return true
		}
	}
	return false
}
