package server

import (
	"sync"
	"time"
)

// Event is one server-sent event.
type Event struct {
	Type string `json:"type"`
	Data any    `json:"data"`
}

// PresenceView is one person online in a workspace.
type PresenceView struct {
	UserID  string `json:"userId"`
	Name    string `json:"name"`
	BoardID string `json:"boardId"`
}

type presenceEntry struct {
	UserID  string
	Name    string
	BoardID string
	Seen    time.Time
}

type sseClient struct {
	userID      string
	workspaceID string
	ch          chan Event
}

// Hub keeps SSE connections and in-memory presence for one server process.
type Hub struct {
	mu       sync.Mutex
	clients  map[*sseClient]struct{}
	presence map[string]map[string]*presenceEntry
	conns    map[string]int
	// broadcastHook runs before an event is fanned out. The web push
	// integration sets it to mirror inbox notifications to browsers.
	broadcastHook func(workspaceID string, ev Event)
}

// NewHub creates an empty hub.
func NewHub() *Hub {
	return &Hub{
		clients:  map[*sseClient]struct{}{},
		presence: map[string]map[string]*presenceEntry{},
		conns:    map[string]int{},
	}
}

func connKey(workspaceID, userID string) string { return workspaceID + "|" + userID }

// Register adds an SSE client and returns it.
func (h *Hub) Register(workspaceID, userID string) *sseClient {
	c := &sseClient{userID: userID, workspaceID: workspaceID, ch: make(chan Event, 64)}
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.conns[connKey(workspaceID, userID)]++
	h.mu.Unlock()
	return c
}

// Unregister removes an SSE client. It reports whether the user's presence was
// removed because their last open connection closed.
func (h *Hub) Unregister(c *sseClient) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, c)
	key := connKey(c.workspaceID, c.userID)
	if h.conns[key] > 0 {
		h.conns[key]--
	}
	if h.conns[key] <= 0 {
		delete(h.conns, key)
		if users, ok := h.presence[c.workspaceID]; ok {
			delete(users, c.userID)
			return true
		}
	}
	return false
}

// pushBroadcastHook is set by the web-push integration (push.go) so new
// in-app notifications can also be mirrored to browser push subscriptions.
var pushBroadcastHook func(workspaceID string, ev Event)

// Broadcast sends an event to workspace connections. When only is non-nil,
// just those user ids receive it.
func (h *Hub) Broadcast(workspaceID string, ev Event, only map[string]bool) {
	if pushBroadcastHook != nil {
		pushBroadcastHook(workspaceID, ev)
	}
	if h.broadcastHook != nil {
		h.broadcastHook(workspaceID, ev)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.workspaceID != workspaceID {
			continue
		}
		if only != nil && !only[c.userID] {
			continue
		}
		select {
		case c.ch <- ev:
		default:
			// Slow client: drop the event; the client's polling fallback catches up.
		}
	}
}

// SetPresence records that a user is online and which board they view.
func (h *Hub) SetPresence(workspaceID, userID, name, boardID string, now time.Time) {
	h.mu.Lock()
	defer h.mu.Unlock()
	users, ok := h.presence[workspaceID]
	if !ok {
		users = map[string]*presenceEntry{}
		h.presence[workspaceID] = users
	}
	users[userID] = &presenceEntry{UserID: userID, Name: name, BoardID: boardID, Seen: now}
}

// ClearPresence removes a user from presence.
func (h *Hub) ClearPresence(workspaceID, userID string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if users, ok := h.presence[workspaceID]; ok {
		delete(users, userID)
	}
}

// Presence lists online users seen in the last 45 seconds.
func (h *Hub) Presence(workspaceID string, now time.Time) []PresenceView {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := []PresenceView{}
	for _, entry := range h.presence[workspaceID] {
		if now.Sub(entry.Seen) <= 45*time.Second {
			out = append(out, PresenceView{UserID: entry.UserID, Name: entry.Name, BoardID: entry.BoardID})
		}
	}
	return out
}

// CleanupPresence drops stale entries and returns workspace ids that changed.
func (h *Hub) CleanupPresence(now time.Time) []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	changed := map[string]bool{}
	for wsID, users := range h.presence {
		for id, entry := range users {
			if now.Sub(entry.Seen) > 45*time.Second {
				delete(users, id)
				changed[wsID] = true
			}
		}
	}
	out := make([]string, 0, len(changed))
	for wsID := range changed {
		out = append(out, wsID)
	}
	return out
}

// OnlineUserIDs returns the set of users with an open SSE connection.
func (h *Hub) OnlineUserIDs(workspaceID string) map[string]bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := map[string]bool{}
	for c := range h.clients {
		if c.WorkspaceID == workspaceID {
			out[c.userID] = true
		}
	}
	return out
}
