package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"strings"

	"kando/internal/store"
)

// integrationMiddleware watches board writes and turns them into integration
// events (webhooks, Slack, push) without changing the board handlers. It
// snapshots the stored board before the request and compares it with the saved
// board after a successful response.
func (s *Server) integrationMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Integration routes live in their own mux. If one matches, handle
		// the request here and skip the core mux.
		if routes := s.integrationRoutes(); routes != nil {
			if _, pattern := routes.Handler(r); pattern != "" {
				// ServeHTTP sets the {id} path values that Handler() alone skips.
				routes.ServeHTTP(w, r)
				return
			}
		}
		capture := s.prepareBoardEventCapture(r)
		if capture == nil {
			next.ServeHTTP(w, r)
			return
		}
		rec := &captureResponseWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(rec, r)
		if rec.status != http.StatusOK && rec.status != http.StatusCreated {
			return
		}
		s.finishBoardEventCapture(r, capture, rec.body.Bytes())
	})
}

type boardEventCapture struct {
	kind        string // "create", "update", "mcp"
	boardID     string
	workspaceID string
	prev        map[string]any
	actor       *store.User
}

type captureResponseWriter struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (c *captureResponseWriter) WriteHeader(status int) {
	c.status = status
	c.ResponseWriter.WriteHeader(status)
}

func (c *captureResponseWriter) Write(p []byte) (int, error) {
	c.body.Write(p)
	return c.ResponseWriter.Write(p)
}

func (s *Server) prepareBoardEventCapture(r *http.Request) *boardEventCapture {
	path := strings.TrimSuffix(r.URL.Path, "/")
	switch {
	case r.Method == http.MethodPost && path == "/api/boards":
		actor, _, _ := s.sessionFromRequest(r)
		return &boardEventCapture{kind: "create", actor: actor}
	case r.Method == http.MethodPut && strings.HasPrefix(path, "/api/boards/"):
		boardID := strings.TrimPrefix(path, "/api/boards/")
		if boardID == "" || strings.Contains(boardID, "/") {
			return nil
		}
		rec, err := s.store.GetBoard(r.Context(), boardID)
		if err != nil {
			return nil
		}
		var prev map[string]any
		if json.Unmarshal([]byte(rec.Data), &prev) != nil || prev == nil {
			return nil
		}
		actor, _, _ := s.sessionFromRequest(r)
		return &boardEventCapture{kind: "update", boardID: boardID, workspaceID: rec.WorkspaceID, prev: prev, actor: actor}
	case r.Method != http.MethodGet && strings.HasPrefix(path, "/api/mcp/boards/"):
		rest := strings.TrimPrefix(path, "/api/mcp/boards/")
		parts := strings.SplitN(rest, "/", 2)
		boardID := parts[0]
		if boardID == "" || len(parts) < 2 {
			return nil
		}
		rec, err := s.store.GetBoard(r.Context(), boardID)
		if err != nil {
			return nil
		}
		var prev map[string]any
		if json.Unmarshal([]byte(rec.Data), &prev) != nil || prev == nil {
			return nil
		}
		return &boardEventCapture{kind: "mcp", boardID: boardID, workspaceID: rec.WorkspaceID, prev: prev}
	}
	return nil
}

func (s *Server) finishBoardEventCapture(r *http.Request, capture *boardEventCapture, body []byte) {
	nowStr := store.FormatTime(s.now())
	wsID := capture.workspaceID
	switch capture.kind {
	case "create":
		var resp struct {
			Board json.RawMessage `json:"board"`
		}
		if json.Unmarshal(body, &resp) != nil || len(resp.Board) == 0 {
			return
		}
		var created map[string]any
		if json.Unmarshal(resp.Board, &created) != nil || created == nil {
			return
		}
		wsID = mapString(created, "workspaceId")
		boardID := mapString(created, "id")
		if wsID == "" || boardID == "" {
			return
		}
		s.emitIntegrationEvents(r.Context(), wsID, []boardEvent{{
			Event:      "board.created",
			BoardID:    boardID,
			BoardTitle: strings.TrimSpace(mapString(created, "title")),
		}}, capture.actor, nowStr)
	case "update":
		var resp struct {
			Board json.RawMessage `json:"board"`
		}
		if json.Unmarshal(body, &resp) != nil || len(resp.Board) == 0 {
			return
		}
		var next map[string]any
		if json.Unmarshal(resp.Board, &next) != nil || next == nil {
			return
		}
		s.emitBoardEvents(r.Context(), wsID, capture.boardID, capture.prev, next, capture.actor, nowStr)
	case "mcp":
		rec, err := s.store.GetBoard(r.Context(), capture.boardID)
		if err != nil {
			return
		}
		var next map[string]any
		if json.Unmarshal([]byte(rec.Data), &next) != nil || next == nil {
			return
		}
		s.emitBoardEvents(r.Context(), wsID, capture.boardID, capture.prev, next, capture.actor, nowStr)
	}
}
