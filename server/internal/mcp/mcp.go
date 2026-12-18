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
		"instructions": "Kando workspace boards through a workspace token. Tools act as the token's user and the server enforces roles and board permissions. Start with list_workspaces, list_boards, get_board and search_cards. There are no delete or archive tools. Read-only roles can search and read but writes return a clear permission error.",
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
	switch name {
	case "list_workspaces":
		return s.request(ctx, http.MethodGet, "/api/mcp/workspaces", nil, nil)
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
		return s.request(ctx, http.MethodGet, "/api/mcp/boards/"+url.PathEscape(boardID), q, nil)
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
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards", nil, body)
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
		return s.request(ctx, http.MethodPatch, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards/"+url.PathEscape(cardID), nil, body)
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
		body := map[string]any{"list_id": listID}
		if position, _ := argString(args, "position", false); position != "" {
			body["position"] = position
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards/"+url.PathEscape(cardID)+"/move", nil, body)
	case "complete_card":
		boardID, err := argString(args, "board_id", true)
		if err != nil {
			return nil, err
		}
		cardID, err := argString(args, "card_id", true)
		if err != nil {
			return nil, err
		}
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards/"+url.PathEscape(cardID)+"/complete", nil, map[string]any{})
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
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards/"+url.PathEscape(cardID)+"/comments", nil, body)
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
		return s.request(ctx, http.MethodPost, "/api/mcp/boards/"+url.PathEscape(boardID)+"/cards/"+url.PathEscape(cardID)+"/checklists", nil, body)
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
			Name:        "list_boards",
			Description: "List boards in the token's workspace that the token user can read, with list and card counts. Private boards of other users are not shown.",
			InputSchema: schemaObject(map[string]any{
				"include_archived": map[string]any{"type": "boolean", "description": "Include archived boards. Default false."},
			}, nil),
		},
		{
			Name:        "get_board",
			Description: "Get one readable board with its lists and active cards (IDs, titles, descriptions, priorities, due dates, labels, members, checklists and completion state). Use this before changing cards to get current list and card IDs.",
			InputSchema: schemaObject(map[string]any{
				"board_id":         strProp("Board ID from list_boards."),
				"include_archived": map[string]any{"type": "boolean", "description": "Include archived lists and cards. Default false."},
			}, []string{"board_id"}),
		},
		{
			Name:        "search_cards",
			Description: "Search active cards in readable boards by title, description, comment or checklist text. Returns compact matches with board, list and card IDs.",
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
			Description: "Update safe content fields on an active card. Only the fields you pass change. Sharing, permissions and archive state cannot be changed with MCP.",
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
			Description: "Move an active card to another active list (or reorder it in its current list). Moving into a Done list completes the card; moving out reopens it.",
			InputSchema: schemaObject(map[string]any{
				"board_id": strProp("Board ID from list_boards."),
				"card_id":  strProp("Card ID from get_board or search_cards."),
				"list_id":  strProp("Target active list ID from get_board."),
				"position": map[string]any{"type": "string", "enum": []string{"top", "bottom"}, "default": "bottom", "description": "Insert at the top or bottom of the target list. Default bottom."},
			}, []string{"board_id", "card_id", "list_id"}),
		},
		{
			Name:        "complete_card",
			Description: "Complete a card: move it to the board's active Done list, or set its completion flag when the board has no Done list. Completing an already completed card is safe and reports already_completed.",
			InputSchema: schemaObject(requiredBoardCard(), []string{"board_id", "card_id"}),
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
