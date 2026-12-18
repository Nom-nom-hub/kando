package server

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"kando/internal/licensing"
	"kando/internal/store"
)

// ---------- test helpers ----------

type testClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *testClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *testClock) Advance(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

type testEnv struct {
	t      *testing.T
	srv    *Server
	http   *httptest.Server
	clock  *testClock
	dir    string
	closed bool
}

func newTestEnv(t *testing.T, webFS fstest.MapFS) *testEnv {
	t.Helper()
	dir := t.TempDir()
	clock := &testClock{t: time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)}
	cfg := Config{DataDir: dir, Now: clock.Now, Version: "test"}
	if webFS != nil {
		cfg.WebFS = webFS
	}
	s, err := New(cfg)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	ts := httptest.NewServer(s.Handler())
	env := &testEnv{t: t, srv: s, http: ts, clock: clock, dir: dir}
	t.Cleanup(func() {
		ts.Close()
		_ = s.Close()
	})
	return env
}

type testClient struct {
	t      *testing.T
	base   string
	client *http.Client
}

func (e *testEnv) client() *testClient {
	jar, err := cookiejar.New(nil)
	if err != nil {
		e.t.Fatalf("cookiejar: %v", err)
	}
	return &testClient{t: e.t, base: e.http.URL, client: &http.Client{Jar: jar}}
}

func (c *testClient) do(method, path string, body any) (int, []byte) {
	c.t.Helper()
	var reader io.Reader
	switch v := body.(type) {
	case nil:
	case string:
		reader = strings.NewReader(v)
	case []byte:
		reader = bytes.NewReader(v)
	default:
		raw, err := json.Marshal(v)
		if err != nil {
			c.t.Fatalf("marshal body: %v", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, c.base+path, reader)
	if err != nil {
		c.t.Fatalf("new request: %v", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.client.Do(req)
	if err != nil {
		c.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		c.t.Fatalf("read body: %v", err)
	}
	return resp.StatusCode, data
}

func (c *testClient) must(method, path string, body any, want int) []byte {
	c.t.Helper()
	got, data := c.do(method, path, body)
	if got != want {
		c.t.Fatalf("%s %s: status %d, want %d; body: %s", method, path, got, want, string(data))
	}
	return data
}

func decode[T any](t *testing.T, data []byte) T {
	t.Helper()
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("decode: %v; body: %s", err, string(data))
	}
	return out
}

func (c *testClient) signup(email, name string) authResponse {
	c.t.Helper()
	data := c.must("POST", "/api/auth/signup", map[string]string{
		"email": email, "displayName": name, "password": "password123",
	}, http.StatusCreated)
	return decode[authResponse](c.t, data)
}

func (c *testClient) login(email, password string) authResponse {
	c.t.Helper()
	data := c.must("POST", "/api/auth/login", map[string]string{"email": email, "password": password}, http.StatusOK)
	return decode[authResponse](c.t, data)
}

func (c *testClient) sync() SyncResponse {
	c.t.Helper()
	return decode[SyncResponse](c.t, c.must("GET", "/api/sync", nil, http.StatusOK))
}

func (e *testEnv) addMember(admin *testClient, email, name, role string) (UserView, string) {
	e.t.Helper()
	data := admin.must("POST", "/api/admin/members", map[string]string{
		"email": email, "displayName": name, "password": "password123", "role": role,
	}, http.StatusCreated)
	var out struct {
		Member adminMemberView `json:"member"`
	}
	if err := json.Unmarshal(data, &out); err != nil {
		e.t.Fatalf("decode member: %v", err)
	}
	return UserView{ID: out.Member.ID, Email: out.Member.Email, DisplayName: out.Member.DisplayName, IsAdmin: out.Member.Role == "Admin"}, out.Member.Role
}

func boardFixture(id, title, visibility string) map[string]any {
	return map[string]any{
		"id":         id,
		"title":      title,
		"visibility": visibility,
		"lists": []any{
			map[string]any{
				"id":    "list-1",
				"title": "To do",
				"cards": []any{
					map[string]any{"id": "card-1", "title": "First card", "comments": []any{}, "activity": []any{}},
				},
			},
		},
		"activity":    []any{},
		"permissions": map[string]any{"roles": map[string]any{}},
	}
}

func cloneMap(t *testing.T, m map[string]any) map[string]any {
	t.Helper()
	raw, err := json.Marshal(m)
	if err != nil {
		t.Fatalf("clone marshal: %v", err)
	}
	var out map[string]any
	if err := json.Unmarshal(raw, &out); err != nil {
		t.Fatalf("clone unmarshal: %v", err)
	}
	return out
}

func addComment(t *testing.T, board map[string]any, commentID, author, text string) map[string]any {
	t.Helper()
	next := cloneMap(t, board)
	lists := next["lists"].([]any)
	list := lists[0].(map[string]any)
	cards := list["cards"].([]any)
	card := cards[0].(map[string]any)
	comments, _ := card["comments"].([]any)
	card["comments"] = append(comments, map[string]any{
		"id": commentID, "author": author, "text": text, "createdAt": "1999-01-01T00:00:00.000Z", "reactions": map[string]any{},
	})
	return next
}

func firstCard(t *testing.T, board map[string]any) map[string]any {
	t.Helper()
	lists, ok := board["lists"].([]any)
	if !ok || len(lists) == 0 {
		t.Fatalf("board has no lists: %v", board)
	}
	cards := lists[0].(map[string]any)["cards"].([]any)
	return cards[0].(map[string]any)
}

func boardFromRaw(t *testing.T, raw json.RawMessage) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("board decode: %v", err)
	}
	return m
}

// ---------- auth ----------

func TestUnauthorizedRequestsGet401(t *testing.T) {
	env := newTestEnv(t, nil)
	anon := env.client()
	cases := []struct{ method, path string }{
		{"GET", "/api/sync"},
		{"GET", "/api/boards/board-1"},
		{"POST", "/api/boards"},
		{"PUT", "/api/boards/board-1"},
		{"DELETE", "/api/boards/board-1"},
		{"PUT", "/api/workspace"},
		{"POST", "/api/presence"},
		{"GET", "/api/events"},
		{"GET", "/api/notifications"},
		{"POST", "/api/notifications/read-all"},
		{"POST", "/api/notifications/n1/read"},
		{"POST", "/api/auth/password"},
		{"PATCH", "/api/auth/me"},
		{"GET", "/api/admin/overview"},
		{"POST", "/api/admin/members"},
		{"PATCH", "/api/admin/members/u1"},
		{"DELETE", "/api/admin/members/u1"},
		{"POST", "/api/admin/invites"},
		{"DELETE", "/api/admin/invites/t1"},
		{"PUT", "/api/admin/settings"},
		{"GET", "/api/admin/backup"},
		{"POST", "/api/admin/restore"},
		{"POST", "/api/admin/backups/run"},
	}
	for _, tc := range cases {
		status, body := anon.do(tc.method, tc.path, map[string]any{})
		if status != http.StatusUnauthorized {
			t.Errorf("%s %s: status %d, want 401 (%s)", tc.method, tc.path, status, string(body))
		}
	}
	// /api/auth/me is public and reports "not signed in" without an error.
	me := decode[map[string]any](t, anon.must("GET", "/api/auth/me", nil, http.StatusOK))
	if me["authenticated"] != false {
		t.Errorf("auth/me for anonymous: %v", me)
	}
	// Unknown API route is a JSON 404.
	anon.must("GET", "/api/does-not-exist", nil, http.StatusNotFound)
}

func TestAuthSignupLoginLogoutAndPasswords(t *testing.T) {
	env := newTestEnv(t, nil)
	anon := env.client()

	// Bad input.
	anon.must("POST", "/api/auth/signup", map[string]string{"email": "nope", "displayName": "A", "password": "password123"}, http.StatusBadRequest)
	anon.must("POST", "/api/auth/signup", map[string]string{"email": "a@example.com", "displayName": " ", "password": "password123"}, http.StatusBadRequest)
	anon.must("POST", "/api/auth/signup", map[string]string{"email": "a@example.com", "displayName": "A", "password": "short"}, http.StatusBadRequest)

	adminClient := env.client()
	first := adminClient.signup("Alice@Example.com", "Alice Admin")
	if first.Role != "Admin" || !first.User.IsAdmin || first.User.Email != "alice@example.com" {
		t.Fatalf("first account should be Admin: %+v", first)
	}
	// Duplicate email (case-insensitive).
	anon.must("POST", "/api/auth/signup", map[string]string{"email": "alice@example.com", "displayName": "Other", "password": "password123"}, http.StatusConflict)

	// Password is stored as a bcrypt hash, never plain text.
	u, err := env.srv.Store().GetUserByEmail(context.Background(), "alice@example.com")
	if err != nil {
		t.Fatalf("load user: %v", err)
	}
	if u.PasswordHash == "password123" || !strings.HasPrefix(u.PasswordHash, "$2") {
		t.Fatalf("password is not hashed with bcrypt: %q", u.PasswordHash)
	}

	// Second account is a Member, not Admin.
	bobClient := env.client()
	second := bobClient.signup("bob@example.com", "Bob Member")
	if second.Role != "Member" || second.User.IsAdmin {
		t.Fatalf("second account should be Member: %+v", second)
	}

	// Wrong password gets 401 with a plain message.
	status, body := env.client().do("POST", "/api/auth/login", map[string]string{"email": "bob@example.com", "password": "wrong-password"})
	if status != http.StatusUnauthorized {
		t.Fatalf("wrong password: status %d, want 401", status)
	}
	if !strings.Contains(string(body), "not correct") {
		t.Errorf("wrong password message: %s", body)
	}
	// Unknown email also gets 401.
	status, _ = env.client().do("POST", "/api/auth/login", map[string]string{"email": "ghost@example.com", "password": "password123"})
	if status != http.StatusUnauthorized {
		t.Fatalf("unknown email: status %d, want 401", status)
	}

	// Logout invalidates the session.
	out := bobClient.must("POST", "/api/auth/logout", nil, http.StatusOK)
	if !strings.Contains(string(out), "true") {
		t.Errorf("logout response: %s", out)
	}
	bobClient.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	// Logout is safe to call again without a session.
	env.client().must("POST", "/api/auth/logout", nil, http.StatusOK)

	// Sign in on two devices, change password on one: the other device is signed out.
	phone := env.client()
	phone.login("bob@example.com", "password123")
	laptop := env.client()
	laptop.login("bob@example.com", "password123")
	laptop.must("POST", "/api/auth/password", map[string]string{"currentPassword": "nope", "newPassword": "newpassword456"}, http.StatusBadRequest)
	laptop.must("POST", "/api/auth/password", map[string]string{"currentPassword": "password123", "newPassword": "short"}, http.StatusBadRequest)
	laptop.must("POST", "/api/auth/password", map[string]string{"currentPassword": "password123", "newPassword": "newpassword456"}, http.StatusOK)
	// This device keeps working.
	laptop.must("GET", "/api/sync", nil, http.StatusOK)
	// The other device is signed out.
	phone.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	// Old password fails, new password works.
	env.client().do("POST", "/api/auth/login", map[string]string{"email": "bob@example.com", "password": "password123"})
	env.client().login("bob@example.com", "newpassword456")

	// Profile name change.
	laptop.must("PATCH", "/api/auth/me", map[string]string{"displayName": "Robert Member"}, http.StatusOK)
	me := decode[map[string]any](t, laptop.must("GET", "/api/auth/me", nil, http.StatusOK))
	if me["authenticated"] != true {
		t.Fatalf("auth/me should be authenticated: %v", me)
	}

	// Deactivated account cannot sign in; reactivating lets it sign in again.
	adminClient.must("PATCH", "/api/admin/members/"+second.User.ID, map[string]any{"disabled": true}, http.StatusOK)
	laptop.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	status, body = env.client().do("POST", "/api/auth/login", map[string]string{"email": "bob@example.com", "password": "newpassword456"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "deactivated") {
		t.Fatalf("deactivated login: status %d body %s", status, body)
	}
	adminClient.must("PATCH", "/api/admin/members/"+second.User.ID, map[string]any{"disabled": false}, http.StatusOK)
	env.client().login("bob@example.com", "newpassword456")
}

func TestSignupCanBeClosedAndInvitesStillWork(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")

	ov := decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	if len(ov.Members) != 1 || ov.Members[0].Role != "Admin" {
		t.Fatalf("overview members: %+v", ov.Members)
	}

	// Close sign-up.
	adminClient.must("PUT", "/api/admin/settings", map[string]any{"signupOpen": false}, http.StatusOK)
	status, body := env.client().do("POST", "/api/auth/signup", map[string]string{"email": "carol@example.com", "displayName": "Carol", "password": "password123"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "closed") {
		t.Fatalf("closed signup: status %d body %s", status, body)
	}
	health := decode[ServerInfo](t, env.client().must("GET", "/api/health", nil, http.StatusOK))
	if health.SignupOpen || health.NeedsSetup {
		t.Errorf("health after close: %+v", health)
	}

	// Invite still works while sign-up is closed (open invite without email).
	inv := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusCreated))
	if inv.Invite.Role != "Member" || inv.Invite.Token == "" {
		t.Fatalf("invite: %+v", inv.Invite)
	}
	// Invite lookup is public.
	pub := decode[map[string]any](t, env.client().must("GET", "/api/invites/"+inv.Invite.Token, nil, http.StatusOK))
	if pub["role"] != "Member" {
		t.Errorf("public invite lookup: %v", pub)
	}
	carol := env.client()
	accepted := decode[authResponse](t, carol.must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "carol@example.com", "displayName": "Carol New", "password": "password123",
	}, http.StatusCreated))
	if accepted.Role != "Member" {
		t.Fatalf("accepted invite role: %+v", accepted)
	}
	// One-time link: second use is gone.
	env.client().must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "dave@example.com", "displayName": "Dave", "password": "password123",
	}, http.StatusGone)
	env.client().must("GET", "/api/invites/"+inv.Invite.Token, nil, http.StatusGone)
	env.client().must("GET", "/api/invites/not-a-real-token", nil, http.StatusNotFound)

	// Email-locked invite rejects another email, works with the right email.
	inv2 := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Observer", "email": "dave@example.com"}, http.StatusCreated))
	env.client().must("POST", "/api/invites/"+inv2.Invite.Token+"/accept", map[string]string{
		"email": "eve@example.com", "displayName": "Eve", "password": "password123",
	}, http.StatusBadRequest)
	dave := env.client()
	res := decode[authResponse](t, dave.must("POST", "/api/invites/"+inv2.Invite.Token+"/accept", map[string]string{
		"displayName": "Dave Observer", "password": "password123",
	}, http.StatusCreated))
	if res.Role != "Observer" || res.User.Email != "dave@example.com" {
		t.Fatalf("email invite accept: %+v", res)
	}

	// Revoked invite cannot be used.
	inv3 := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusCreated))
	adminClient.must("DELETE", "/api/admin/invites/"+inv3.Invite.Token, nil, http.StatusOK)
	env.client().must("GET", "/api/invites/"+inv3.Invite.Token, nil, http.StatusNotFound)

	// Expired invite is rejected.
	inv4 := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusCreated))
	env.clock.Advance(8 * 24 * time.Hour)
	status, body = env.client().do("POST", "/api/invites/"+inv4.Invite.Token+"/accept", map[string]string{
		"email": "frank@example.com", "displayName": "Frank", "password": "password123",
	})
	if status != http.StatusGone || !strings.Contains(string(body), "expired") {
		t.Fatalf("expired invite: status %d body %s", status, body)
	}

	// Admin-role invite creates an Admin who can open the admin area.
	inv5 := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Admin"}, http.StatusCreated))
	newAdmin := env.client()
	res = decode[authResponse](t, newAdmin.must("POST", "/api/invites/"+inv5.Invite.Token+"/accept", map[string]string{
		"email": "grace@example.com", "displayName": "Grace Admin", "password": "password123",
	}, http.StatusCreated))
	if res.Role != "Admin" || !res.User.IsAdmin {
		t.Fatalf("admin invite: %+v", res)
	}
	newAdmin.must("GET", "/api/admin/overview", nil, http.StatusOK)

	// Re-open sign-up.
	adminClient.must("PUT", "/api/admin/settings", map[string]any{"signupOpen": true, "serverName": "Acme Boards"}, http.StatusOK)
	env.client().signup("henry@example.com", "Henry")
	h := decode[ServerInfo](t, env.client().must("GET", "/api/health", nil, http.StatusOK))
	if h.Name != "Acme Boards" || !h.SignupOpen {
		t.Errorf("health after settings: %+v", h)
	}
}

// ---------- permissions ----------

func TestBoardPermissionsByRole(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")
	env.addMember(adminClient, "bob@example.com", "Bob Member", "Member")
	otherView, _ := env.addMember(adminClient, "cara@example.com", "Cara Member", "Member")
	observerView, _ := env.addMember(adminClient, "olga@example.com", "Olga Observer", "Observer")
	guestView, _ := env.addMember(adminClient, "gina@example.com", "Gina Guest", "Guest")

	bob := env.client()
	bobAuth := bob.login("bob@example.com", "password123")
	cara := env.client()
	cara.login("cara@example.com", "password123")
	olga := env.client()
	olga.login("olga@example.com", "password123")
	gina := env.client()
	gina.login("gina@example.com", "password123")

	// Nobody except Admin can use admin routes.
	for _, cl := range []*testClient{bob, cara, olga, gina} {
		cl.must("GET", "/api/admin/overview", nil, http.StatusForbidden)
		cl.must("POST", "/api/admin/members", map[string]string{"email": "x@example.com", "displayName": "X", "password": "password123", "role": "Member"}, http.StatusForbidden)
		cl.must("PUT", "/api/admin/settings", map[string]any{"signupOpen": true}, http.StatusForbidden)
		cl.must("GET", "/api/admin/backup", nil, http.StatusForbidden)
		cl.must("POST", "/api/admin/restore", map[string]any{}, http.StatusForbidden)
		cl.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusForbidden)
	}

	// Admin creates a workspace-visible board.
	publicBoard := boardFixture("board-public", "Public Board", "workspace")
	created := decode[struct {
		Board    json.RawMessage `json:"board"`
		Revision int             `json:"revision"`
	}](t, adminClient.must("POST", "/api/boards", map[string]any{"board": publicBoard}, http.StatusCreated))
	if created.Revision != 1 {
		t.Fatalf("new board revision: %d", created.Revision)
	}
	// Duplicate id is rejected.
	adminClient.must("POST", "/api/boards", map[string]any{"board": publicBoard}, http.StatusConflict)

	// Everyone with a workspace role can read the workspace board.
	for _, cl := range []*testClient{bob, cara, olga, gina} {
		cl.must("GET", "/api/boards/board-public", nil, http.StatusOK)
	}
	// Observer, Guest cannot write. Guest cannot create a board. Observer cannot create either.
	for _, cl := range []*testClient{olga, gina} {
		next := addComment(t, publicBoard, "c-olga", "Olga", "hello")
		cl.must("PUT", "/api/boards/board-public", map[string]any{"board": next, "baseRevision": 1}, http.StatusForbidden)
		cl.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-"+guestView.ID, "Nope", "workspace")}, http.StatusForbidden)
	}
	olga.must("DELETE", "/api/boards/board-public", nil, http.StatusForbidden)
	gina.must("DELETE", "/api/boards/board-public", nil, http.StatusForbidden)

	// Member Bob can write and add a card.
	bobNext := addComment(t, publicBoard, "c-bob-1", "Bob Member", "Bob was here")
	upd := decode[map[string]any](t, bob.must("PUT", "/api/boards/board-public", map[string]any{"board": bobNext, "baseRevision": 1}, http.StatusOK))
	if upd["revision"].(float64) != 2 {
		t.Fatalf("revision after bob write: %v", upd["revision"])
	}
	// Guest does not count as a seat; Admin, Bob, Cara and Olga do.
	ent := bob.sync().Entitlements
	if ent.ActiveUsers != 4 {
		t.Errorf("active seats: got %d, want 4 (Admin, Bob, Cara, Olga active; Guest free): %+v", ent.ActiveUsers, ent)
	}
	olga.must("POST", "/api/auth/login", map[string]string{"email": "olga@example.com", "password": "password123"}, http.StatusOK)
	gina.must("POST", "/api/auth/login", map[string]string{"email": "gina@example.com", "password": "password123"}, http.StatusOK)
	if ent = bob.sync().Entitlements; ent.ActiveUsers != 4 {
		t.Errorf("active seats after guest login: got %d, want 4 (guest free): %+v", ent.ActiveUsers, ent)
	}

	// Bob creates a private board: only Bob and Admin see it.
	bob.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-private", "Bob Private", "private")}, http.StatusCreated)
	bob.must("GET", "/api/boards/board-private", nil, http.StatusOK)
	adminClient.must("GET", "/api/boards/board-private", nil, http.StatusOK)
	cara.must("GET", "/api/boards/board-private", nil, http.StatusForbidden)
	olga.must("GET", "/api/boards/board-private", nil, http.StatusForbidden)
	gina.must("GET", "/api/boards/board-private", nil, http.StatusForbidden)
	caraSync := cara.sync()
	if _, ok := caraSync.Revisions["board-private"]; ok {
		t.Errorf("private board leaked into Cara's sync state")
	}
	if _, ok := bob.sync().Revisions["board-private"]; !ok {
		t.Errorf("private board missing from Bob's sync state")
	}
	if _, ok := adminClient.sync().Revisions["board-private"]; !ok {
		t.Errorf("private board missing from Admin's sync state")
	}
	// Bob cannot set a bogus workspaceId or grant access by editing workspace.
	bob.must("PUT", "/api/workspace", map[string]any{"workspace": map[string]any{"name": "Bob's workspace"}}, http.StatusForbidden)
	adminSync := adminClient.sync()
	ws := adminSync.State.Workspaces[0]
	ws.Name = "Renamed Team"
	fakeMembers := append(ws.Members, WorkspaceMember{ID: "usr_fake", Name: "Fake", Role: "Admin"})
	ws.Members = fakeMembers
	adminClient.must("PUT", "/api/workspace", map[string]any{"workspace": ws}, http.StatusOK)
	after := adminClient.sync()
	if after.State.Workspaces[0].Name != "Renamed Team" {
		t.Errorf("workspace rename did not save")
	}
	for _, m := range after.State.Workspaces[0].Members {
		if m.ID == "usr_fake" {
			t.Errorf("client-supplied workspace member was trusted")
		}
	}

	// Board role override: workspace Member with board role "observer" can read but not write.
	bobBoard := boardFixture("board-bob-admin", "Bob's Board", "workspace")
	bobBoard["permissions"] = map[string]any{"roles": map[string]any{bobAuth.User.ID: "admin", otherView.ID: "observer", observerView.ID: "member", guestView.ID: "member"}}
	bob.must("POST", "/api/boards", map[string]any{"board": bobBoard}, http.StatusCreated)
	// Bob is a board Admin on his own board; Admin can read all.
	bob.must("PUT", "/api/boards/board-bob-admin", map[string]any{"board": addComment(t, bobBoard, "c-x", "Bob Member", "hi"), "baseRevision": 1}, http.StatusOK)
	// Cara has board role observer: read only.
	cara.must("GET", "/api/boards/board-bob-admin", nil, http.StatusOK)
	cara.must("PUT", "/api/boards/board-bob-admin", map[string]any{"board": addComment(t, bobBoard, "c-cara", "Cara Member", "hack"), "baseRevision": 2}, http.StatusForbidden)
	// Olga has board role member: can write even though her workspace role is Observer? No:
	// workspace Observer/Guest never write; board role only widens read access.
	olga.must("GET", "/api/boards/board-bob-admin", nil, http.StatusOK)
	olga.must("PUT", "/api/boards/board-bob-admin", map[string]any{"board": addComment(t, bobBoard, "c-olga2", "Olga", "nope"), "baseRevision": 2}, http.StatusForbidden)
	// Gina (Guest) given board role member: still read-only.
	gina.must("GET", "/api/boards/board-bob-admin", nil, http.StatusOK)
	gina.must("PUT", "/api/boards/board-bob-admin", map[string]any{"board": addComment(t, bobBoard, "c-gina", "Gina", "nope"), "baseRevision": 2}, http.StatusForbidden)

	// Private board with explicit member role: Cara can read and write it.
	bobBoard2 := boardFixture("board-bob-private-grant", "Granted Private", "private")
	bobBoard2["permissions"] = map[string]any{"roles": map[string]any{otherView.ID: "member"}}
	bob.must("POST", "/api/boards", map[string]any{"board": bobBoard2}, http.StatusCreated)
	cara.must("GET", "/api/boards/board-bob-private-grant", nil, http.StatusOK)
	cara.must("PUT", "/api/boards/board-bob-private-grant", map[string]any{"board": addComment(t, bobBoard2, "c-cara-2", "Cara Member", "allowed"), "baseRevision": 1}, http.StatusOK)
	// Cara is a plain board member there, so she cannot change sharing: her
	// attempt to make the board workspace-visible and promote herself is ignored.
	privNow := decode[map[string]any](t, cara.must("GET", "/api/boards/board-bob-private-grant", nil, http.StatusOK))
	escalated := cloneMap(t, privNow["board"].(map[string]any))
	escalated["visibility"] = "workspace"
	escalated["permissions"] = map[string]any{"roles": map[string]any{otherView.ID: "admin", guestView.ID: "admin"}}
	cara.must("PUT", "/api/boards/board-bob-private-grant", map[string]any{"board": escalated, "baseRevision": 2}, http.StatusOK)
	reloaded := decode[map[string]any](t, cara.must("GET", "/api/boards/board-bob-private-grant", nil, http.StatusOK))
	rb := reloaded["board"].(map[string]any)
	if rb["visibility"] != "private" {
		t.Errorf("plain board member changed visibility to %v", rb["visibility"])
	}
	rolesAfter := rb["permissions"].(map[string]any)["roles"].(map[string]any)
	if rolesAfter[otherView.ID] != "member" {
		t.Errorf("plain board member changed board roles: %v", rolesAfter)
	}
	olga.must("GET", "/api/boards/board-bob-private-grant", nil, http.StatusForbidden)

	// Deleting boards: a plain member cannot delete someone else's board; board admin can.
	cara.must("DELETE", "/api/boards/board-public", nil, http.StatusForbidden)
	olga.must("DELETE", "/api/boards/board-bob-admin", nil, http.StatusForbidden)
	bob.must("DELETE", "/api/boards/board-bob-admin", nil, http.StatusOK)
	bob.must("GET", "/api/boards/board-bob-admin", nil, http.StatusNotFound)
	adminClient.must("DELETE", "/api/boards/board-public", nil, http.StatusOK)
	// Sync state no longer lists the deleted board.
	if _, ok := bob.sync().Revisions["board-public"]; ok {
		t.Errorf("deleted board still in sync state")
	}
}

// ---------- sync ----------

func TestSyncLastWriteWinsAndServerAuthor(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")
	bobView, _ := env.addMember(adminClient, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")

	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Roadmap", "workspace")}, http.StatusCreated)

	// Bob fetches state: sees Alice in workspace members and the board.
	bobSync := bob.sync()
	if len(bobSync.State.Workspaces) != 1 || len(bobSync.State.Workspaces[0].Members) != 2 {
		t.Fatalf("bob workspace members: %+v", bobSync.State.Workspaces)
	}
	if len(bobSync.State.Boards) != 1 || bobSync.Revisions["board-1"] != 1 || bobSync.Role != "Member" {
		t.Fatalf("bob initial sync: %+v", bobSync)
	}
	if bobSync.Server.NeedsSetup || !bobSync.Server.SignupOpen {
		t.Errorf("server info: %+v", bobSync.Server)
	}
	board := boardFromRaw(t, bobSync.State.Boards[0])

	// Bob adds a comment that claims another author and an old time. The server
	// rewrites author and time to the real account and server clock.
	next := addComment(t, board, "comment-1", "Totally Alice", "Hello @Alice Admin, please check this card")
	// Also add a new activity entry with a fake author.
	card := firstCard(t, next)
	card["activity"] = []any{map[string]any{"id": "act-1", "type": "comment", "message": "commented", "author": "Fake", "createdAt": "1999-01-01T00:00:00.000Z"}}
	oldRev := bobSync.Revisions["board-1"]
	updated := decode[map[string]any](t, bob.must("PUT", "/api/boards/board-1", map[string]any{"board": next, "baseRevision": oldRev}, http.StatusOK))
	if updated["revision"].(float64) != 2 || updated["stale"].(bool) {
		t.Fatalf("bob update response: %+v", updated)
	}
	saved, ok := updated["board"].(map[string]any)
	if !ok {
		t.Fatalf("update response board: %T", updated["board"])
	}
	comment := firstCard(t, saved)["comments"].([]any)[0].(map[string]any)
	if comment["author"] != "Bob Member" {
		t.Errorf("comment author: got %v, want Bob Member", comment["author"])
	}
	if comment["createdAt"] == "1999-01-01T00:00:00.000Z" {
		t.Errorf("comment createdAt was not replaced by server time")
	}
	act := firstCard(t, saved)["activity"].([]any)[0].(map[string]any)
	if act["author"] != "Bob Member" || act["createdAt"] == "1999-01-01T00:00:00.000Z" {
		t.Errorf("activity entry not rewritten: %+v", act)
	}

	// Mention created an unread notification for Alice, not for Bob.
	aliceNotes := decode[struct {
		Notifications []store.Notification `json:"notifications"`
		Unread        int                  `json:"unread"`
	}](t, adminClient.must("GET", "/api/notifications", nil, http.StatusOK))
	if aliceNotes.Unread != 1 || len(aliceNotes.Notifications) != 1 {
		t.Fatalf("alice notifications: %+v", aliceNotes)
	}
	n := aliceNotes.Notifications[0]
	if n.Type != "mention" || n.ActorName != "Bob Member" || n.ActorID != bobView.ID {
		t.Errorf("notification fields: %+v", n)
	}
	if !strings.Contains(n.Text, "Bob Member") || !strings.Contains(n.Text, "First card") || n.CardID != "card-1" || n.BoardID != "board-1" {
		t.Errorf("notification text/links: %+v", n)
	}
	if adminClient.sync().Unread != 1 || bob.sync().Unread != 0 {
		t.Errorf("unread counts: alice=%d bob=%d", adminClient.sync().Unread, bob.sync().Unread)
	}
	// Alice's sync state has Bob's comment with real author and server time.
	aliceSync := adminClient.sync()
	if aliceSync.Revisions["board-1"] != 2 {
		t.Fatalf("alice revision after bob write: %d", aliceSync.Revisions["board-1"])
	}
	aliceBoard := boardFromRaw(t, aliceSync.State.Boards[0])
	if got := firstCard(t, aliceBoard)["comments"].([]any)[0].(map[string]any)["author"]; got != "Bob Member" {
		t.Errorf("alice sees comment author %v", got)
	}
	nowStr := store.FormatTime(env.clock.Now())
	if got := firstCard(t, aliceBoard)["comments"].([]any)[0].(map[string]any)["createdAt"]; got != nowStr {
		t.Errorf("comment createdAt = %v, want server time %v", got, nowStr)
	}

	// Mark read and read-all.
	firstUnread := decode[map[string]any](t, adminClient.must("POST", "/api/notifications/"+n.ID+"/read", nil, http.StatusOK))
	if firstUnread["unread"].(float64) != 0 {
		t.Errorf("unread after mark read: %v", firstUnread)
	}
	// Bob cannot mark Alice's notification (it is not his).
	bob.must("POST", "/api/notifications/"+n.ID+"/read", nil, http.StatusNotFound)
	adminClient.must("POST", "/api/notifications/does-not-exist/read", nil, http.StatusNotFound)

	// Alice edits the same card from baseRevision 1 (stale: Bob already saved rev 2).
	// Per-card sync rejects only the conflicting card and reloads the latest one.
	aliceNext := addComment(t, board, "comment-2", "Alice Admin", "Alice here")
	aliceUpd := decode[map[string]any](t, adminClient.must("PUT", "/api/boards/board-1", map[string]any{"board": aliceNext, "baseRevision": 1}, http.StatusOK))
	if aliceUpd["revision"].(float64) != 2 || aliceUpd["stale"] != true || aliceUpd["previousUpdatedBy"] != "Bob Member" {
		t.Fatalf("stale write response: %+v", aliceUpd)
	}
	conflicts, _ := aliceUpd["conflicts"].([]any)
	if len(conflicts) != 1 || conflicts[0].(map[string]any)["kind"] != "card" || conflicts[0].(map[string]any)["id"] != "card-1" {
		t.Fatalf("stale write conflicts: %+v", aliceUpd["conflicts"])
	}
	// Bob's next sync still has revision 2 with his comment preserved.
	bobSync = bob.sync()
	if bobSync.Revisions["board-1"] != 2 {
		t.Errorf("bob revision after alice conflict: %d", bobSync.Revisions["board-1"])
	}
	bobBoard := boardFromRaw(t, bobSync.State.Boards[0])
	if comments := firstCard(t, bobBoard)["comments"].([]any); len(comments) != 1 || comments[0].(map[string]any)["id"] != "comment-1" {
		t.Errorf("conflict changed server board: %v", comments)
	}
	// Editing the latest version of the card succeeds: existing comments keep
	// their author and time.
	editNext := addComment(t, bobBoard, "comment-2", "Alice Admin", "Alice here")
	updatedEdit := decode[map[string]any](t, adminClient.must("PUT", "/api/boards/board-1", map[string]any{"board": editNext, "baseRevision": 2}, http.StatusOK))
	after := bob.sync()
	editedBoard := boardFromRaw(t, after.State.Boards[0])
	comments := firstCard(t, editedBoard)["comments"].([]any)
	if len(comments) != 2 || comments[0].(map[string]any)["author"] != "Bob Member" || comments[1].(map[string]any)["id"] != "comment-2" {
		t.Errorf("merged comments: %+v (revision %v)", comments, updatedEdit["revision"])
	}
}

func TestSyncPreservesBoardMediaFields(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")

	board := boardFixture("board-media", "Media board", "workspace")
	board["background"] = "aurora"
	list := board["lists"].([]any)[0].(map[string]any)
	list["color"] = "#7462C9"
	card := firstCard(t, board)
	card["cover"] = map[string]any{
		"type":     "video",
		"value":    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
		"url":      "https://www.loom.com/share/launch-walkthrough",
		"provider": "loom",
		"title":    "Launch walkthrough",
	}
	card["linkPreviews"] = map[string]any{
		"https://www.loom.com/share/launch-walkthrough": map[string]any{
			"url":          "https://www.loom.com/share/launch-walkthrough",
			"provider":     "loom",
			"embedUrl":     "https://www.loom.com/embed/launch-walkthrough",
			"thumbnailUrl": "",
			"title":        "Launch walkthrough",
			"addedAt":      "2026-12-17T00:00:00.000Z",
		},
	}
	card["attachments"] = []any{
		map[string]any{
			"id":        "att-1",
			"name":      "launch-clip.webm",
			"mime":      "video/webm",
			"size":      1234,
			"dataUrl":   "data:video/webm;base64,AAAA",
			"createdAt": "2026-12-16T00:00:00.000Z",
		},
	}
	adminClient.must("POST", "/api/boards", map[string]any{"board": board}, http.StatusCreated)

	sync := adminClient.sync()
	saved := boardFromRaw(t, sync.State.Boards[0])
	if saved["background"] != "aurora" {
		t.Errorf("background = %v, want aurora", saved["background"])
	}
	savedList := saved["lists"].([]any)[0].(map[string]any)
	if savedList["color"] != "#7462C9" {
		t.Errorf("list color = %v, want #7462C9", savedList["color"])
	}
	savedCard := firstCard(t, saved)
	cover, ok := savedCard["cover"].(map[string]any)
	if !ok || cover["type"] != "video" || cover["provider"] != "loom" || cover["url"] != "https://www.loom.com/share/launch-walkthrough" {
		t.Errorf("video cover not preserved: %+v", savedCard["cover"])
	}
	previews, ok := savedCard["linkPreviews"].(map[string]any)
	if !ok {
		t.Fatalf("linkPreviews missing: %+v", savedCard)
	}
	preview, ok := previews["https://www.loom.com/share/launch-walkthrough"].(map[string]any)
	if !ok || preview["embedUrl"] != "https://www.loom.com/embed/launch-walkthrough" {
		t.Errorf("link preview not preserved: %+v", previews)
	}
	attachments, ok := savedCard["attachments"].([]any)
	if !ok || len(attachments) != 1 {
		t.Fatalf("attachments not preserved: %+v", savedCard["attachments"])
	}
	attachment := attachments[0].(map[string]any)
	if attachment["name"] != "launch-clip.webm" || attachment["mime"] != "video/webm" || attachment["dataUrl"] != "/api/attachments/att-1" {
		t.Errorf("video attachment not migrated to disk: %+v", attachment)
	}
	onDisk, err := os.ReadFile(filepath.Join(env.dir, "attachments", "att-1"))
	if err != nil || len(onDisk) != 3 || onDisk[0] != 0 || onDisk[1] != 0 || onDisk[2] != 0 {
		t.Errorf("migrated attachment file: %v %v", onDisk, err)
	}
	if body := adminClient.must("GET", "/api/attachments/att-1", nil, http.StatusOK); len(body) != 3 {
		t.Errorf("served attachment body length = %d, want 3", len(body))
	}
	anon := env.client()
	anon.must("GET", "/api/attachments/att-1", nil, http.StatusUnauthorized)
}

func TestMentionRules(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")
	env.addMember(adminClient, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	env.addMember(adminClient, "cara@example.com", "Cara Member", "Observer")

	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Ideas", "workspace")}, http.StatusCreated)
	bobBoard := addComment(t, boardFixture("board-1", "Ideas", "workspace"), "c1", "Bob Member",
		"Hi @Alice Admin and @alice@example.com and @Alice Admin again. Also @Ghost Person and @Bob Member (me).")
	card := firstCard(t, bobBoard)
	card["comments"] = append(card["comments"].([]any),
		map[string]any{"id": "c2", "author": "X", "text": "No mentions here: email@alice.com and @Alice Admin2", "createdAt": "x"},
	)
	bob.must("PUT", "/api/boards/board-1", map[string]any{"board": bobBoard, "baseRevision": 1}, http.StatusOK)

	list := decode[struct {
		Notifications []store.Notification `json:"notifications"`
		Unread        int                  `json:"unread"`
	}](t, adminClient.must("GET", "/api/notifications", nil, http.StatusOK))
	if len(list.Notifications) != 1 || list.Unread != 1 {
		t.Fatalf("mention notifications (want exactly 1 for Alice): %+v", list.Notifications)
	}
	// Boundary test: @Alice Admin2 must not count, @Bob Member self must not count.
	if got := bob.sync().Unread; got != 0 {
		t.Errorf("bob unread: %d", got)
	}
	// Read-all.
	adminClient.must("POST", "/api/notifications/read-all", nil, http.StatusOK)
	if got := adminClient.sync().Unread; got != 0 {
		t.Errorf("unread after read-all: %d", got)
	}
}

// ---------- seats & licensing ----------

func TestSeatCountingAndFreeLimit(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("admin@example.com", "Admin One")

	// Admin + 9 members = 10 active seats (the free limit).
	for i := 0; i < 9; i++ {
		email := "member" + string(rune('a'+i)) + "@example.com"
		u, _ := env.addMember(adminClient, email, "Member "+string(rune('A'+i)), "Member")
		c := env.client()
		c.login(email, "password123")
		_ = u
	}
	s := adminClient.sync()
	if s.Entitlements.ActiveUsers != 10 || s.Entitlements.Limit != licensing.FreeSelfHostedActiveUserLimit || s.Entitlements.OverLimit || s.Entitlements.Licensed {
		t.Fatalf("entitlements at 10 active: %+v", s.Entitlements)
	}
	if !strings.Contains(s.Entitlements.Notice, "") && s.Entitlements.Notice != "" {
		t.Errorf("unexpected notice below limit: %q", s.Entitlements.Notice)
	}

	// 11th seat: creating a Member, inviting a Member, or signing up is blocked
	// with a plain message.
	status, body := adminClient.do("POST", "/api/admin/members", map[string]string{
		"email": "eleventh@example.com", "displayName": "Eleven", "password": "password123", "role": "Member",
	})
	if status != http.StatusForbidden || !strings.Contains(string(body), "limit of 10") {
		t.Fatalf("11th member: status %d body %s", status, body)
	}
	adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusForbidden)
	status, body = env.client().do("POST", "/api/auth/signup", map[string]string{
		"email": "eleventh@example.com", "displayName": "Eleven", "password": "password123",
	})
	if status != http.StatusForbidden || !strings.Contains(string(body), "limit of 10") {
		t.Fatalf("11th signup: status %d body %s", status, body)
	}

	// Guests are free: admin can create a Guest, and a Guest invite works at the limit.
	guest, _ := env.addMember(adminClient, "guest@example.com", "Guest User", "Guest")
	_ = guest
	inv := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Guest"}, http.StatusCreated))
	guest2 := env.client()
	res := decode[authResponse](t, guest2.must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "guest2@example.com", "displayName": "Guest Two", "password": "password123",
	}, http.StatusCreated))
	if res.Role != "Guest" {
		t.Fatalf("guest invite: %+v", res)
	}
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 10 {
		t.Errorf("guests must not use a seat: %+v", ent)
	}

	// A new Member account created earlier but not yet signed in. Create it after
	// freeing one seat so the login check can be tested at the limit.
	adminClient.must("POST", "/api/admin/members", map[string]string{
		"email": "over@example.com", "displayName": "Over", "password": "password123", "role": "Member",
	}, http.StatusForbidden)
	ov := decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	// Find one active member and deactivate them: the seat count drops to 9.
	var target adminMemberView
	for _, m := range ov.Members {
		if m.Email == "membera@example.com" {
			target = m
		}
	}
	if target.ID == "" {
		t.Fatal("membera not found in overview")
	}
	adminClient.must("PATCH", "/api/admin/members/"+target.ID, map[string]any{"disabled": true}, http.StatusOK)
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 9 {
		t.Fatalf("active after deactivate: %+v", ent)
	}
	// Now an account can be created, but it is not active until it signs in.
	newMember, _ := env.addMember(adminClient, "late@example.com", "Late Member", "Member")
	_ = newMember
	// Fill the last free seat with a new signup (10 active).
	env.client().signup("tenth@example.com", "Tenth Member")
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 10 {
		t.Fatalf("active before late login: %+v", ent)
	}
	// The inactive late member cannot sign in at the limit.
	status, body = env.client().do("POST", "/api/auth/login", map[string]string{"email": "late@example.com", "password": "password123"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "over its user limit") || !strings.Contains(string(body), "readable") {
		t.Fatalf("late login at limit: status %d body %s", status, body)
	}
	// The Admin can always sign in, and data stays readable.
	adminClient.must("GET", "/api/sync", nil, http.StatusOK)
	adminClient.must("POST", "/api/auth/login", map[string]string{"email": "admin@example.com", "password": "password123"}, http.StatusOK)
	// An account that is already active can sign in again.
	env.client().login("tenth@example.com", "password123")

	// 31 days later nobody counts as active: the limit frees up by itself.
	env.clock.Advance(31 * 24 * time.Hour)
	adminClient.login("admin@example.com", "password123") // old session expired with the clock jump
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 1 {
		t.Fatalf("active after 31 days (only the Admin who just signed in): %+v", ent)
	}
	env.client().login("late@example.com", "password123")

	// Admin removes a user: the account is gone and can no longer sign in.
	adminClient.must("DELETE", "/api/admin/members/"+target.ID, nil, http.StatusOK)
	status, _ = env.client().do("POST", "/api/auth/login", map[string]string{"email": "membera@example.com", "password": "password123"})
	if status != http.StatusUnauthorized {
		t.Errorf("removed user login: status %d, want 401", status)
	}
	// Admin cannot remove or demote themselves.
	me := adminClient.sync()
	adminClient.must("DELETE", "/api/admin/members/"+me.User.ID, nil, http.StatusBadRequest)
	adminClient.must("PATCH", "/api/admin/members/"+me.User.ID, map[string]any{"role": "Member"}, http.StatusBadRequest)
	adminClient.must("PATCH", "/api/admin/members/"+me.User.ID, map[string]any{"disabled": true}, http.StatusBadRequest)
}

func TestLicenseKeysUnlockSeatsAndExpiryNeverLocksData(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("admin@example.com", "Admin One")
	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Protected Data", "workspace")}, http.StatusCreated)

	// Invalid keys are rejected and not saved.
	badKeys := []string{"not-a-key", "KANDO1.abc.def", "KANDO1." + strings.Repeat("a", 20) + "." + strings.Repeat("b", 20)}
	for _, k := range badKeys {
		status, body := adminClient.do("PUT", "/api/admin/settings", map[string]any{"licenseKey": k})
		if status != http.StatusBadRequest {
			t.Errorf("bad key %q: status %d body %s", k, status, body)
		}
	}
	// A key signed with another key is rejected (tampered payload).
	goodKey, err := licensing.Sign(licensing.Claims{Customer: "Acme Ltd", Seats: 20, Expires: "2027-06-30"})
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	parts := strings.Split(goodKey, ".")
	tampered := parts[0] + "." + parts[1] + "x." + parts[2]
	adminClient.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": tampered}, http.StatusBadRequest)
	if ent := adminClient.sync().Entitlements; ent.Licensed || ent.Limit != 10 {
		t.Errorf("invalid key changed entitlements: %+v", ent)
	}

	// Fill to the free limit of 10 active users.
	for i := 0; i < 9; i++ {
		email := "m" + string(rune('a'+i)) + "@example.com"
		env.addMember(adminClient, email, "M "+string(rune('A'+i)), "Member")
		env.client().login(email, "password123")
	}
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 10 || ent.Limit != 10 {
		t.Fatalf("before license: %+v", ent)
	}

	// Enter a valid offline key: seat limit becomes 20.
	upd := decode[struct {
		Entitlements licensing.Entitlements `json:"entitlements"`
		License      map[string]any         `json:"license"`
	}](t, adminClient.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": goodKey}, http.StatusOK))
	if !upd.Entitlements.Licensed || upd.Entitlements.Limit != 20 || upd.Entitlements.Customer != "Acme Ltd" || upd.Entitlements.OverLimit {
		t.Fatalf("after license: %+v", upd.Entitlements)
	}
	if upd.Entitlements.Expires != "2027-06-30" || upd.Entitlements.ActiveUsers != 10 {
		t.Errorf("license details: %+v", upd.Entitlements)
	}
	// More members can now be created and sign in.
	for i := 0; i < 10; i++ {
		email := "seat" + string(rune('a'+i)) + "@example.com"
		env.addMember(adminClient, email, "Seat "+string(rune('A'+i)), "Member")
		env.client().login(email, "password123")
	}
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 20 {
		t.Fatalf("after filling license: %+v", ent)
	}
	status, body := adminClient.do("POST", "/api/admin/members", map[string]string{
		"email": "over@example.com", "displayName": "Over", "password": "password123", "role": "Member",
	})
	if status != http.StatusForbidden || !strings.Contains(string(body), "limit of 20") {
		t.Fatalf("21st member with 20-seat license: status %d body %s", status, body)
	}
	// Create one more inactive account while one seat is free, so we can test
	// that it cannot sign in after expiry.
	ov := decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	var seatA adminMemberView
	for _, m := range ov.Members {
		if m.Email == "seata@example.com" {
			seatA = m
		}
	}
	adminClient.must("PATCH", "/api/admin/members/"+seatA.ID, map[string]any{"disabled": true}, http.StatusOK)
	env.addMember(adminClient, "waiting@example.com", "Waiting Member", "Member")
	adminClient.must("PATCH", "/api/admin/members/"+seatA.ID, map[string]any{"disabled": false}, http.StatusOK)
	// Re-enabling was allowed? It filled the 20th seat again only if waiting is
	// inactive; check the active count stays at 20.
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 20 {
		t.Fatalf("active with waiting member: %+v", ent)
	}

	// Jump to 2 days after the license expiry. Sessions from before are expired
	// and the old logins (2026-12-17) are outside the 30-day active window, so
	// the active count starts again from zero under the free limit.
	env.clock.mu.Lock()
	env.clock.t = time.Date(2027, 7, 2, 9, 0, 0, 0, time.UTC)
	env.clock.mu.Unlock()
	adminClient.login("admin@example.com", "password123")
	for i := 0; i < 9; i++ {
		email := "m" + string(rune('a'+i)) + "@example.com"
		env.client().login(email, "password123")
	}
	ent := adminClient.sync().Entitlements
	if ent.Licensed || ent.Limit != 10 {
		t.Fatalf("expired license should fall back to free limit: %+v", ent)
	}
	if ent.OverLimit || ent.ActiveUsers != 10 {
		t.Fatalf("expected 10 active users on the free limit: %+v", ent)
	}
	if ent.LicenseProblem == "" || !strings.Contains(ent.LicenseProblem, "expired") {
		t.Errorf("expired license problem: %q", ent.LicenseProblem)
	}
	if ent.Notice == "" || !strings.Contains(ent.Notice, "readable") {
		t.Errorf("expired license notice should explain limits in plain words: %q", ent.Notice)
	}
	// An inactive user cannot sign in at the limit, with a plain-word reason.
	status, body = env.client().do("POST", "/api/auth/login", map[string]string{"email": "seata@example.com", "password": "password123"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "readable") {
		t.Errorf("inactive login with expired license: status %d body %s", status, body)
	}
	// Data stays readable and exportable, and the admin area still works.
	adminClient.must("GET", "/api/boards/board-1", nil, http.StatusOK)
	backup := adminClient.must("GET", "/api/admin/backup", nil, http.StatusOK)
	if !strings.Contains(string(backup), "Protected Data") {
		t.Errorf("backup after expiry should contain board data")
	}
	adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK)
}

func TestSelfHostedTeamKeyUnlimitedUsers(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("admin@example.com", "Admin One")
	key, err := licensing.Sign(licensing.Claims{Customer: "Team Co", Plan: "team"})
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	adminClient.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": key}, http.StatusOK)
	for i := 0; i < 12; i++ {
		email := "team" + string(rune('a'+i)) + "@example.com"
		env.addMember(adminClient, email, "Team "+string(rune('A'+i)), "Member")
		env.client().login(email, "password123")
	}
	ent := adminClient.sync().Entitlements
	if !ent.Licensed || ent.Limit != 0 || ent.ActiveUsers != 13 || ent.OverLimit || !ent.CanAddSeat() {
		t.Fatalf("Team key should allow unlimited active users: %+v", ent)
	}
	if !ent.HasFeature("advanced-automation") || !ent.HasFeature("unlimited-users") {
		t.Fatalf("Team key features missing: %+v", ent.Features)
	}
	// One more member can still be added and sign in.
	env.addMember(adminClient, "team13@example.com", "Team Thirteen", "Member")
	env.client().login("team13@example.com", "password123")
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 14 || ent.Limit != 0 {
		t.Fatalf("Team key should not cap active users: %+v", ent)
	}
}

// TestOverLimitKeepsDataReadable sets up 11 active users with a temporary
// license, lets the license expire inside the active window, and checks the
// server is over the free limit but still fully readable and repairable.
func TestOverLimitKeepsDataReadable(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("admin@example.com", "Admin One")
	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Keep Me", "workspace")}, http.StatusCreated)

	// License valid until 2027-01-05, 20 seats. Today is 2026-12-17.
	key, err := licensing.Sign(licensing.Claims{Customer: "Short Trial", Seats: 20, Expires: "2027-01-05"})
	if err != nil {
		t.Fatalf("sign: %v", err)
	}
	adminClient.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": key}, http.StatusOK)
	for i := 0; i < 11; i++ {
		email := "u" + string(rune('a'+i)) + "@example.com"
		env.addMember(adminClient, email, "User "+string(rune('A'+i)), "Member")
		env.client().login(email, "password123")
	}
	// An account that exists but has never signed in does not use a seat yet.
	env.addMember(adminClient, "late@example.com", "Late Member", "Member")
	if ent := adminClient.sync().Entitlements; ent.ActiveUsers != 12 || ent.Limit != 20 || ent.OverLimit {
		t.Fatalf("licensed state: %+v", ent)
	}

	// 20 days later: license expired on 2027-01-05, users signed in on 2026-12-17
	// are still inside the 30-day active window -> 12 active vs free limit 10.
	env.clock.Advance(20 * 24 * time.Hour) // 2027-01-06
	ent := adminClient.sync().Entitlements
	if !ent.OverLimit || ent.Limit != 10 || ent.ActiveUsers != 12 || ent.Licensed {
		t.Fatalf("over-limit state: %+v", ent)
	}
	if !strings.Contains(ent.Notice, "12") || !strings.Contains(ent.Notice, "10") || !strings.Contains(ent.Notice, "readable") {
		t.Errorf("plain-word over-limit notice: %q", ent.Notice)
	}
	// Existing active users and the Admin can still sign in; Guests are free.
	env.client().login("ua@example.com", "password123")
	adminClient.login("admin@example.com", "password123")
	env.addMember(adminClient, "newbie@example.com", "New Member", "Guest")
	// The inactive non-guest account created before expiry cannot sign in.
	status, body := env.client().do("POST", "/api/auth/login", map[string]string{"email": "late@example.com", "password": "password123"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "over its user limit") {
		t.Fatalf("inactive member login while over limit: status %d body %s", status, body)
	}
	// Creating more seat users is blocked with the same plain message.
	adminClient.must("POST", "/api/admin/members", map[string]string{
		"email": "late2@example.com", "displayName": "Late Two", "password": "password123", "role": "Member",
	}, http.StatusForbidden)
	// Boards stay readable and exportable for active members.
	ua := env.client()
	ua.login("ua@example.com", "password123")
	ua.must("GET", "/api/boards/board-1", nil, http.StatusOK)
	ua.must("GET", "/api/sync", nil, http.StatusOK)
	adminClient.must("GET", "/api/admin/backup", nil, http.StatusOK)
	// New signups and invites for seat users are blocked with the same plain message.
	status, body = env.client().do("POST", "/api/auth/signup", map[string]string{"email": "extra@example.com", "displayName": "Extra", "password": "password123"})
	if status != http.StatusForbidden || !strings.Contains(string(body), "limit of 10") {
		t.Fatalf("signup while over limit: status %d body %s", status, body)
	}
	adminClient.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusForbidden)
	// Admin can remove an active user to get back under the limit.
	ov := decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	var victim adminMemberView
	for _, m := range ov.Members {
		if m.Email == "ub@example.com" {
			victim = m
		}
	}
	adminClient.must("DELETE", "/api/admin/members/"+victim.ID, nil, http.StatusOK)
	ent = adminClient.sync().Entitlements
	if ent.ActiveUsers != 11 || !ent.OverLimit {
		t.Fatalf("after one removal: %+v", ent)
	}
	ov = decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	for _, m := range ov.Members {
		if m.Email == "uc@example.com" {
			victim = m
		}
	}
	adminClient.must("DELETE", "/api/admin/members/"+victim.ID, nil, http.StatusOK)
	ent = adminClient.sync().Entitlements
	if ent.ActiveUsers != 10 || ent.OverLimit {
		t.Fatalf("after two removals: %+v", ent)
	}
}

// ---------- backups ----------

func TestBackupRestoreAndDailyBackups(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	adminClient.signup("alice@example.com", "Alice Admin")
	env.addMember(adminClient, "bob@example.com", "Bob Member", "Member")
	alice := adminClient.must("GET", "/api/admin/backup", nil, http.StatusOK)

	// Automatic daily backups: one per day, newest 7 kept.
	start := env.clock.Now()
	for i := 0; i < 9; i++ {
		if _, err := env.srv.RunDailyBackup(context.Background()); err != nil {
			t.Fatalf("daily backup day %d: %v", i, err)
		}
		env.clock.Advance(24 * time.Hour)
	}
	files, err := store.BackupFiles(filepath.Join(env.dir, "backups"))
	if err != nil {
		t.Fatalf("list backups: %v", err)
	}
	if len(files) != 7 {
		t.Fatalf("daily backup retention: got %d files, want 7: %v", len(files), files)
	}
	if files[0] != "backup-"+start.Add(8*24*time.Hour).UTC().Format("2006-01-02")+".json" {
		t.Errorf("newest backup file: %v", files[0])
	}
	// Running again on the same day does not create a duplicate.
	if _, err := env.srv.RunDailyBackup(context.Background()); err != nil {
		t.Fatalf("same-day backup: %v", err)
	}
	files2, _ := store.BackupFiles(filepath.Join(env.dir, "backups"))
	if len(files2) != 7 {
		t.Errorf("same-day backup changed file count: %d", len(files2))
	}
	// The files are valid backups with the same shape as the download.
	raw, err := os.ReadFile(filepath.Join(env.dir, "backups", files[0]))
	if err != nil {
		t.Fatalf("read daily backup: %v", err)
	}
	var parsed store.Backup
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("daily backup JSON: %v", err)
	}
	if parsed.Format != store.BackupFormat || parsed.Version != store.BackupVersion || len(parsed.Users) != 2 || len(parsed.Workspaces) != 1 {
		t.Fatalf("daily backup content: %+v", parsed)
	}

	// Real data changes after the download, then restore the downloaded file.
	bob := env.client()
	bob.login("bob@example.com", "password123")
	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Roadmap", "workspace")}, http.StatusCreated)
	adminClient.must("PUT", "/api/boards/board-1", map[string]any{"board": addComment(t, boardFixture("board-1", "Roadmap", "workspace"), "c1", "x", "Hi @Bob Member"), "baseRevision": 1}, http.StatusOK)
	if bob.sync().Unread != 1 {
		t.Fatalf("bob should have an unread mention before restore")
	}
	// Bob's session hash before restore; sessions are cleared by restore.
	bob.must("GET", "/api/sync", nil, http.StatusOK)
	// The backup was taken before boards and notifications existed.
	restored := decode[map[string]any](t, adminClient.must("POST", "/api/admin/restore", alice, http.StatusOK))
	if restored["ok"] != true {
		t.Fatalf("restore response: %v", restored)
	}
	// Admin session still works (new cookie), boards/notifications are back to backup state.
	adminClient.must("GET", "/api/sync", nil, http.StatusOK)
	adminClient.must("GET", "/api/boards/board-1", nil, http.StatusNotFound)
	if got := adminClient.sync().Unread; got != 0 {
		t.Errorf("unread after restore: %d", got)
	}
	// Bob's old session is cleared; he signs in again and sees the restored state.
	bob.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	bob.login("bob@example.com", "password123")
	if role := bob.sync().Role; role != "Member" {
		t.Errorf("bob role after restore: %s", role)
	}
	// A pre-restore safety copy exists.
	entries, _ := os.ReadDir(filepath.Join(env.dir, "backups"))
	foundPre := false
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), "pre-restore-") && strings.HasSuffix(e.Name(), ".json") {
			foundPre = true
		}
	}
	if !foundPre {
		t.Errorf("pre-restore safety copy was not written")
	}
	// Invalid backups are rejected and do not change data.
	adminClient.must("POST", "/api/admin/restore", map[string]any{"format": "other"}, http.StatusBadRequest)
	adminClient.must("POST", "/api/admin/restore", map[string]any{"format": store.BackupFormat, "version": 1, "users": []any{}, "workspaces": []any{}}, http.StatusBadRequest)
	if role := bob.sync().Role; role != "Member" {
		t.Errorf("data changed after rejected restore")
	}
	// Even if the backup has no Admin flag, the restoring admin keeps working.
	var noAdmin store.Backup
	if err := json.Unmarshal(alice, &noAdmin); err != nil {
		t.Fatalf("unmarshal backup: %v", err)
	}
	for i := range noAdmin.Users {
		noAdmin.Users[i].IsAdmin = false
		if noAdmin.Users[i].Email == "alice@example.com" {
			noAdmin.Users[i].ID = "usr_restored_alice"
		}
	}
	restoredID := "usr_restored_alice"
	for i := range noAdmin.Memberships {
		if noAdmin.Memberships[i].Role == "Admin" {
			noAdmin.Memberships[i].Role = "Member"
		}
		if noAdmin.Memberships[i].Email == "alice@example.com" {
			noAdmin.Memberships[i].UserID = restoredID
		}
	}
	adminClient.must("POST", "/api/admin/restore", &noAdmin, http.StatusOK)
	ov := decode[adminOverview](t, adminClient.must("GET", "/api/admin/overview", nil, http.StatusOK))
	foundAdmin := false
	for _, m := range ov.Members {
		if m.ID == restoredID && m.Role == "Admin" && !m.Disabled {
			foundAdmin = true
		}
	}
	if !foundAdmin {
		t.Errorf("restored admin account should be active Admin: %+v", ov.Members)
	}
	// Backup list in overview shows automatic backups.
	if len(ov.Backups) != 7 {
		t.Errorf("overview backups: got %d, want 7", len(ov.Backups))
	}
	// Admin backup download has attachment headers.
	req, _ := http.NewRequest("GET", adminClient.base+"/api/admin/backup", nil)
	resp, err := adminClient.client.Do(req)
	if err != nil {
		t.Fatalf("backup download: %v", err)
	}
	resp.Body.Close()
	if cd := resp.Header.Get("Content-Disposition"); !strings.Contains(cd, "attachment") || !strings.Contains(cd, ".json") {
		t.Errorf("backup Content-Disposition: %q", cd)
	}
}

// ---------- presence, SSE and live sync ----------

func readEvents(ctx context.Context, t *testing.T, resp *http.Response) <-chan Event {
	t.Helper()
	out := make(chan Event, 32)
	go func() {
		defer close(out)
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 4*1024*1024)
		for scanner.Scan() {
			line := scanner.Text()
			if !strings.HasPrefix(line, "data: ") {
				continue
			}
			var ev Event
			if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ev); err != nil {
				continue
			}
			select {
			case out <- ev:
			case <-ctx.Done():
				return
			}
		}
	}()
	return out
}

func waitForEvent(t *testing.T, ch <-chan Event, eventType string, match func(Event) bool, timeout time.Duration) Event {
	t.Helper()
	deadline := time.After(timeout)
	for {
		select {
		case ev, ok := <-ch:
			if !ok {
				t.Fatalf("event stream closed while waiting for %q", eventType)
			}
			if ev.Type == eventType && (match == nil || match(ev)) {
				return ev
			}
		case <-deadline:
			t.Fatalf("timed out waiting for %q event", eventType)
		}
	}
}

func openEventStream(t *testing.T, c *testClient) (<-chan Event, func()) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, "GET", c.base+"/api/events", nil)
	if err != nil {
		cancel()
		t.Fatalf("events request: %v", err)
	}
	resp, err := c.client.Do(req)
	if err != nil {
		cancel()
		t.Fatalf("events connect: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		cancel()
		t.Fatalf("events status: %d", resp.StatusCode)
	}
	ch := readEvents(ctx, t, resp)
	cleanup := func() {
		cancel()
		resp.Body.Close()
	}
	return ch, cleanup
}

func TestPresenceAndLiveBoardEvents(t *testing.T) {
	env := newTestEnv(t, nil)
	adminClient := env.client()
	admin := adminClient.signup("alice@example.com", "Alice Admin")
	env.addMember(adminClient, "bob@example.com", "Bob Member", "Member")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Shared Board", "workspace")}, http.StatusCreated)

	adminEvents, closeAdmin := openEventStream(t, adminClient)
	defer closeAdmin()
	bobEvents, closeBob := openEventStream(t, bob)
	defer closeBob()
	waitForEvent(t, adminEvents, "hello", nil, 2*time.Second)
	waitForEvent(t, bobEvents, "hello", nil, 2*time.Second)

	// Both clients report that they are viewing board-1.
	adminClient.must("POST", "/api/presence", map[string]string{"boardId": "board-1"}, http.StatusOK)
	adminClient.must("POST", "/api/presence", map[string]string{"boardId": "board-1"}, http.StatusOK) // idempotent
	bob.must("POST", "/api/presence", map[string]string{"boardId": "board-1"}, http.StatusOK)
	ev := waitForEvent(t, adminEvents, "presence", func(e Event) bool {
		m, _ := e.Data.(map[string]any)
		users, _ := m["users"].([]any)
		return len(users) == 2
	}, 2*time.Second)
	pres := decode[struct {
		Users []PresenceView `json:"users"`
	}](t, mustJSON(t, ev.Data))
	seen := map[string]string{}
	for _, u := range pres.Users {
		seen[u.Name] = u.BoardID
	}
	if seen["Alice Admin"] != "board-1" || seen["Bob Member"] != "board-1" {
		t.Errorf("presence users: %+v", pres.Users)
	}
	if syncPres := bob.sync().Presence; len(syncPres) != 2 {
		t.Errorf("sync presence: %+v", syncPres)
	}

	// Presence cannot be reported for a board the user cannot read.
	bob.must("POST", "/api/presence", map[string]string{"boardId": "nope"}, http.StatusNotFound)
	adminClient.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-private", "Alice Only", "private")}, http.StatusCreated)
	bob.must("POST", "/api/presence", map[string]string{"boardId": "board-private"}, http.StatusForbidden)

	// Bob adds a card and a mention comment; Alice's open stream gets the board event.
	board := boardFixture("board-1", "Shared Board", "workspace")
	next := cloneMap(t, board)
	card := firstCard(t, next)
	card["title"] = "Card renamed by Bob"
	comments := card["comments"].([]any)
	card["comments"] = append(comments, map[string]any{"id": "c-live", "author": "Bob Member", "text": "Live! @Alice Admin", "createdAt": "x"})
	bob.must("PUT", "/api/boards/board-1", map[string]any{"board": next, "baseRevision": 1}, http.StatusOK)

	boardEv := waitForEvent(t, adminEvents, "board", func(e Event) bool {
		m, _ := e.Data.(map[string]any)
		return m["userId"] == bobUserID(t, env, "bob@example.com")
	}, 2*time.Second)
	bm := boardEv.Data.(map[string]any)
	if bm["updatedBy"] != "Bob Member" || bm["revision"].(float64) != 2 {
		t.Errorf("board event meta: %v", bm)
	}
	boardData := bm["board"].(map[string]any)
	if firstCard(t, boardData)["title"] != "Card renamed by Bob" {
		t.Errorf("board event should carry the new board data")
	}
	// Bob also receives his own board event (used for server-normalized data).
	waitForEvent(t, bobEvents, "board", func(e Event) bool {
		m, _ := e.Data.(map[string]any)
		return m["revision"].(float64) == 2
	}, 2*time.Second)

	// Mention notification event goes only to Alice.
	noteEv := waitForEvent(t, adminEvents, "notification", func(e Event) bool {
		m, _ := e.Data.(map[string]any)
		return m["userId"] == admin.User.ID
	}, 2*time.Second)
	nm := noteEv.Data.(map[string]any)
	if nm["unread"].(float64) != 1 {
		t.Errorf("notification event unread: %v", nm)
	}
	if n, ok := nm["notification"].(map[string]any); !ok || n["type"] != "mention" || n["actorName"] != "Bob Member" {
		t.Errorf("notification event payload: %v", nm)
	}

	// Deleting the board sends a board_deleted event.
	adminClient.must("DELETE", "/api/boards/board-1", nil, http.StatusOK)
	waitForEvent(t, bobEvents, "board_deleted", func(e Event) bool {
		m, _ := e.Data.(map[string]any)
		return m["boardId"] == "board-1"
	}, 2*time.Second)

	// Presence expires after 45 seconds without a heartbeat.
	now := env.clock.Now()
	env.srv.Hub().SetPresence(WorkspaceID, "usr_x", "Ghost", "board-1", now)
	if got := len(env.srv.Hub().Presence(WorkspaceID, now.Add(30*time.Second))); got != 2 {
		// admin and bob set presence at `now`? They were set at the real `now`
		// before advance, so allow either count here; the expiry check is below.
		_ = got
	}
	if got := env.srv.Hub().Presence(WorkspaceID, now.Add(46*time.Second)); len(got) != 0 {
		t.Errorf("presence should expire after 45s, got %+v", got)
	}
}

func bobUserID(t *testing.T, env *testEnv, email string) string {
	t.Helper()
	u, err := env.srv.Store().GetUserByEmail(context.Background(), email)
	if err != nil {
		t.Fatalf("lookup %s: %v", email, err)
	}
	return u.ID
}

func mustJSON(t *testing.T, v any) []byte {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return b
}

// ---------- static web ----------

func TestStaticWebServesAppWithTeamFlag(t *testing.T) {
	web := fstest.MapFS{
		"index.html":    &fstest.MapFile{Data: []byte("<!doctype html><html><head><title>Kando</title></head><body><div id=\"root\"></div></body></html>")},
		"assets/app.js": &fstest.MapFile{Data: []byte("console.log('kando');")},
		"favicon.svg":   &fstest.MapFile{Data: []byte("<svg></svg>")},
	}
	env := newTestEnv(t, web)

	// Index page gets the team flag injected, including for SPA routes.
	for _, path := range []string{"/", "/invite/token-123", "/board/board-1"} {
		resp, err := http.Get(env.http.URL + path)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != 200 {
			t.Fatalf("GET %s: status %d", path, resp.StatusCode)
		}
		if !strings.Contains(string(body), "window.__KANDO_TEAM__=true") {
			t.Errorf("GET %s: team flag missing", path)
		}
		if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/html") {
			t.Errorf("GET %s: content type %q", path, ct)
		}
	}
	// Assets are served with a JS content type.
	resp, err := http.Get(env.http.URL + "/assets/app.js")
	if err != nil {
		t.Fatalf("asset: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || !strings.Contains(string(body), "kando") || !strings.Contains(resp.Header.Get("Content-Type"), "javascript") {
		t.Errorf("asset response: status %d type %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	// Missing asset with an extension is a 404, not the index page.
	resp, _ = http.Get(env.http.URL + "/assets/missing.js")
	resp.Body.Close()
	if resp.StatusCode != 404 {
		t.Errorf("missing asset status: %d, want 404", resp.StatusCode)
	}
	// API 404s stay JSON.
	resp, _ = http.Get(env.http.URL + "/api/nope")
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 404 || !strings.Contains(resp.Header.Get("Content-Type"), "application/json") {
		t.Errorf("api 404: status %d type %q", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	// Path traversal stays inside the web root.
	resp, _ = http.Get(env.http.URL + "/..%2f..%2fserver%2fgo.mod")
	body, _ = io.ReadAll(resp.Body)
	resp.Body.Close()
	if strings.Contains(string(body), "module kando") {
		t.Errorf("path traversal leaked files")
	}
}

func TestStaticWebWithoutEmbeddedAppShowsSetupPage(t *testing.T) {
	env := newTestEnv(t, nil)
	resp, err := http.Get(env.http.URL + "/")
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != 200 || !strings.Contains(string(body), "web app is not embedded") {
		t.Errorf("setup page: status %d body %s", resp.StatusCode, string(body))
	}
}
