package server

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"kando/internal/billing"
	"kando/internal/email"
	"kando/internal/licensing"
	"kando/internal/store"
)

const hostedTestSeed = "kando-seed-test-0123456789abcdef0123456789abcdef"

// ---------- hosted test helpers ----------

func hostedTestEnv(t *testing.T, tweak func(*Config)) *testEnv {
	t.Helper()
	for _, k := range []string{
		"KANDO_MODE", "KANDO_PRODUCTION", "KANDO_LICENSE_SEED",
		"KANDO_OPERATOR_EMAILS", "KANDO_OPERATOR_EMAIL", "KANDO_BASE_URL",
		"KANDO_BILLING_PROVIDER", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET",
		"STRIPE_PRICE_PRO", "STRIPE_PRICE_TEAM", "STRIPE_API_BASE",
	} {
		t.Setenv(k, "")
	}
	clock := &testClock{t: time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)}
	cfg := Config{
		DataDir:        t.TempDir(),
		Now:            clock.Now,
		Version:        "test",
		Mode:           ModeHosted,
		LicenseSeed:    hostedTestSeed,
		OperatorEmails: []string{"owner@kando.test"},
		EmailSender:    &email.CaptureSender{},
		BaseURL:        "https://app.kando.test",
	}
	if tweak != nil {
		tweak(&cfg)
	}
	s, err := New(cfg)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	ts := httptest.NewServer(s.Handler())
	env := &testEnv{t: t, srv: s, http: ts, clock: clock, dir: cfg.DataDir}
	t.Cleanup(func() {
		ts.Close()
		_ = s.Close()
	})
	return env
}

func (c *testClient) doRaw(method, path string, body []byte, headers map[string]string) (int, []byte) {
	c.t.Helper()
	req, err := http.NewRequest(method, c.base+path, bytes.NewReader(body))
	if err != nil {
		c.t.Fatalf("new request: %v", err)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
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

func (c *testClient) mustWorkspace(method, path, workspaceID string, body any, want int) []byte {
	c.t.Helper()
	headers := map[string]string{}
	if workspaceID != "" {
		headers["X-Kando-Workspace"] = workspaceID
	}
	var raw []byte
	if body != nil {
		var err error
		raw, err = json.Marshal(body)
		if err != nil {
			c.t.Fatalf("marshal body: %v", err)
		}
		headers["Content-Type"] = "application/json"
	}
	status, data := c.doRaw(method, path, raw, headers)
	if status != want {
		c.t.Fatalf("%s %s (workspace %q): status %d, want %d; body: %s", method, path, workspaceID, status, want, string(data))
	}
	return data
}

func hostedSignup(t *testing.T, c *testClient, emailAddr, name, workspace string) authResponse {
	t.Helper()
	data := c.must("POST", "/api/auth/signup", map[string]string{
		"email": emailAddr, "displayName": name, "password": "password123", "workspaceName": workspace,
	}, http.StatusCreated)
	return decode[authResponse](t, data)
}

func (e *testEnv) capturedEmails() []email.Message {
	capture, ok := e.srv.mailer.(*email.CaptureSender)
	if !ok {
		e.t.Fatalf("test server does not use the capture email sender")
	}
	return capture.Messages
}

func (e *testEnv) outboxTemplates() map[string]int {
	e.t.Helper()
	entries, err := e.srv.Store().ListEmailOutbox(context.Background(), 1000)
	if err != nil {
		e.t.Fatalf("list outbox: %v", err)
	}
	out := map[string]int{}
	for _, entry := range entries {
		out[entry.Template]++
	}
	return out
}

func tokenFromEmail(t *testing.T, env *testEnv, to, subjectPrefix string) string {
	t.Helper()
	for _, msg := range env.capturedEmails() {
		if msg.To != to || !strings.HasPrefix(msg.Subject, subjectPrefix) {
			continue
		}
		for _, field := range strings.Fields(msg.Text) {
			if i := strings.Index(field, "token="); i >= 0 {
				token := field[i+len("token="):]
				token = strings.TrimRight(token, ".,\r\n")
				if token != "" {
					return token
				}
			}
		}
	}
	t.Fatalf("no email to %s with subject %q", to, subjectPrefix)
	return ""
}

func inviteLinkFromEmail(t *testing.T, env *testEnv, to string) string {
	t.Helper()
	for _, msg := range env.capturedEmails() {
		if msg.To != to || !strings.HasPrefix(msg.Subject, "You are invited to ") {
			continue
		}
		for _, field := range strings.Fields(msg.Text) {
			if i := strings.Index(field, "/invite/"); i >= 0 {
				return strings.TrimRight(field[i:], ".,\r\n")
			}
		}
	}
	t.Fatalf("no invite email to %s", to)
	return ""
}

type checkoutResp struct {
	URL       string `json:"url"`
	SessionID string `json:"sessionId"`
	Provider  string `json:"provider"`
}

type testSessionResp struct {
	Session struct {
		ID          string `json:"id"`
		Plan        string `json:"plan"`
		PlanName    string `json:"planName"`
		AmountCents int64  `json:"amountCents"`
		Workspace   string `json:"workspace"`
		SuccessURL  string `json:"successUrl"`
		CancelURL   string `json:"cancelUrl"`
	} `json:"session"`
}

func billingOf(t *testing.T, c *testClient) billingOverview {
	t.Helper()
	return decode[billingOverview](t, c.must("GET", "/api/billing", nil, http.StatusOK))
}

func periodEndTime(t *testing.T, raw string) time.Time {
	t.Helper()
	parsed, err := time.Parse(store.TimeLayout, raw)
	if err != nil {
		t.Fatalf("period end %q is not a server time: %v", raw, err)
	}
	return parsed
}

// ---------- plan table ----------

func TestPlanTableIsExact(t *testing.T) {
	if len(licensing.Plans) != 3 {
		t.Fatalf("want 3 plans, got %d", len(licensing.Plans))
	}
	cases := []struct {
		id        string
		cents     int
		interval  string
		hostedCap int
		selfCap   int
		avail     bool
	}{
		{"free", 0, "", 3, 0, true},
		{"pro", 3900, "year", 3, 0, true},
		{"team", 3000, "month", 0, 0, true},
	}
	for _, tc := range cases {
		plan, ok := licensing.PlanByID(tc.id)
		if !ok {
			t.Fatalf("plan %s missing", tc.id)
		}
		if plan.PriceCents != tc.cents || plan.Interval != tc.interval ||
			plan.ActiveUserLimit != tc.hostedCap || plan.SelfHostedActiveUserLimit != tc.selfCap || plan.Available != tc.avail {
			t.Fatalf("plan %s = %+v, want %+v", tc.id, plan, tc)
		}
	}
	if _, ok := licensing.PlanByID("business"); ok {
		t.Fatalf("business plan must not exist")
	}
}

// ---------- workspace isolation ----------

func TestHostedWorkspaceIsolation(t *testing.T) {
	env := hostedTestEnv(t, nil)
	alice := env.client()
	bob := env.client()
	a := hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme Team")
	b := hostedSignup(t, bob, "bob@beta.test", "Bob", "Beta Team")
	if a.Workspace == nil || b.Workspace == nil || a.Workspace.ID == "" || b.Workspace.ID == "" {
		t.Fatalf("signup did not return workspaces: %+v %+v", a.Workspace, b.Workspace)
	}
	if a.Workspace.ID == b.Workspace.ID {
		t.Fatalf("two sign-ups share workspace %s", a.Workspace.ID)
	}
	if a.Role != "Admin" || b.Role != "Admin" || !a.User.IsAdmin {
		t.Fatalf("first user of a workspace must be its Admin: %+v", a)
	}
	if a.Workspace.Name != "Acme Team" || b.Workspace.Name != "Beta Team" {
		t.Fatalf("workspace names wrong: %+v %+v", a.Workspace, b.Workspace)
	}

	// Boards: Alice creates one, Bob can neither read nor change nor delete it.
	alice.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-a", "Acme roadmap", "workspace")}, http.StatusCreated)
	bob.must("GET", "/api/boards/board-a", nil, http.StatusNotFound)
	hacked := boardFixture("board-a", "Hacked by Bob", "workspace")
	bob.must("PUT", "/api/boards/board-a", map[string]any{"board": hacked, "baseRevision": 1}, http.StatusNotFound)
	bob.must("DELETE", "/api/boards/board-a", nil, http.StatusNotFound)
	after := decode[struct {
		Board    map[string]any `json:"board"`
		Revision int            `json:"revision"`
	}](t, alice.must("GET", "/api/boards/board-a", nil, http.StatusOK))
	if after.Board["title"] != "Acme roadmap" || after.Revision != 1 {
		t.Fatalf("Bob changed Alice's board: %+v rev %d", after.Board["title"], after.Revision)
	}
	// Bob cannot plant a board inside Alice's workspace id either.
	planted := boardFixture("board-b", "Beta roadmap", "workspace")
	planted["workspaceId"] = a.Workspace.ID
	bob.must("POST", "/api/boards", map[string]any{"board": planted}, http.StatusCreated)
	rec, err := env.srv.Store().GetBoard(context.Background(), "board-b")
	if err != nil || rec.WorkspaceID != b.Workspace.ID {
		t.Fatalf("board workspace id must be forced to the caller's workspace, got %+v (%v)", rec, err)
	}
	// Sync lists only the caller's boards and workspace.
	as := alice.sync()
	if as.State.ActiveWorkspaceID != a.Workspace.ID || len(as.State.Boards) != 1 || as.State.Workspaces[0].ID != a.Workspace.ID {
		t.Fatalf("Alice sync leaked data: active=%s boards=%d", as.State.ActiveWorkspaceID, len(as.State.Boards))
	}
	bs := bob.sync()
	if bs.State.ActiveWorkspaceID != b.Workspace.ID || len(bs.State.Boards) != 1 || bs.State.Workspaces[0].ID != b.Workspace.ID {
		t.Fatalf("Bob sync leaked data: active=%s boards=%d", bs.State.ActiveWorkspaceID, len(bs.State.Boards))
	}
	if strings.Contains(string(mustJSON(t, bs.State)), "board-a") {
		t.Fatalf("Bob's sync contains Alice's board")
	}

	// Members and admin overviews are separate.
	ovA := decode[adminOverview](t, alice.must("GET", "/api/admin/overview", nil, http.StatusOK))
	ovB := decode[adminOverview](t, bob.must("GET", "/api/admin/overview", nil, http.StatusOK))
	if len(ovA.Members) != 1 || ovA.Members[0].Email != "alice@acme.test" || ovA.Workspace.ID != a.Workspace.ID {
		t.Fatalf("Alice's admin overview wrong: %+v", ovA.Members)
	}
	if len(ovB.Members) != 1 || ovB.Members[0].Email != "bob@beta.test" || ovB.Workspace.ID != b.Workspace.ID {
		t.Fatalf("Bob's admin overview leaked members: %+v", ovB.Members)
	}
	// Bob cannot change or remove Alice's account.
	bob.must("PATCH", "/api/admin/members/"+a.User.ID, map[string]any{"role": "Guest"}, http.StatusNotFound)
	bob.must("PATCH", "/api/admin/members/"+a.User.ID, map[string]any{"disabled": true}, http.StatusNotFound)
	bob.must("DELETE", "/api/admin/members/"+a.User.ID, nil, http.StatusNotFound)
	alice.must("GET", "/api/sync", nil, http.StatusOK)

	// Exports: each backup holds only its own workspace; foreign restore is refused.
	backupAJSON := alice.must("GET", "/api/admin/backup", nil, http.StatusOK)
	backupA := decode[store.Backup](t, backupAJSON)
	if backupA.WorkspaceID != a.Workspace.ID || len(backupA.Boards) != 1 || backupA.Boards[0].ID != "board-a" {
		t.Fatalf("Alice's backup wrong: ws=%s boards=%d", backupA.WorkspaceID, len(backupA.Boards))
	}
	if len(backupA.Users) != 1 || backupA.Users[0].Email != "alice@acme.test" {
		t.Fatalf("Alice's backup leaked users: %+v", backupA.Users)
	}
	if backupA.Plan == nil || backupA.Plan.WorkspaceID != a.Workspace.ID || len(backupA.WorkspacePlans) != 0 {
		t.Fatalf("Alice's backup has plans of other workspaces: %+v / %+v", backupA.Plan, backupA.WorkspacePlans)
	}
	if strings.Contains(string(backupAJSON), "bob@beta.test") || strings.Contains(string(backupAJSON), "board-b") {
		t.Fatalf("Alice's backup contains Beta data")
	}
	backupB := decode[store.Backup](t, bob.must("GET", "/api/admin/backup", nil, http.StatusOK))
	if backupB.WorkspaceID != b.Workspace.ID || len(backupB.Boards) != 1 || backupB.Boards[0].ID != "board-b" {
		t.Fatalf("Bob's backup wrong: ws=%s boards=%d", backupB.WorkspaceID, len(backupB.Boards))
	}
	// Bob cannot restore Alice's backup into his workspace, nor Alice Bob's.
	bob.must("POST", "/api/admin/restore", backupA, http.StatusBadRequest)
	alice.must("POST", "/api/admin/restore", backupB, http.StatusBadRequest)
	// Bob can restore his own backup; Alice's data is untouched.
	bob.must("POST", "/api/admin/restore", backupB, http.StatusOK)
	alice.must("GET", "/api/boards/board-a", nil, http.StatusOK)
	bob.must("GET", "/api/boards/board-b", nil, http.StatusOK)
	bob.must("GET", "/api/boards/board-a", nil, http.StatusNotFound)

	// Notifications and invites are scoped too.
	invResp := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, alice.must("POST", "/api/admin/invites", map[string]string{"email": "carol@acme.test", "role": "Member"}, http.StatusCreated))
	bob.must("DELETE", "/api/admin/invites/"+invResp.Invite.Token, nil, http.StatusNotFound)
	carol := env.client()
	joined := decode[authResponse](t, carol.must("POST", "/api/invites/"+invResp.Invite.Token+"/accept", map[string]string{
		"email": "carol@acme.test", "displayName": "Carol", "password": "password123",
	}, http.StatusCreated))
	if joined.Workspace == nil || joined.Workspace.ID != a.Workspace.ID || joined.Role != "Member" {
		t.Fatalf("invite did not join the inviter's workspace: %+v", joined.Workspace)
	}
	board := boardFixture("board-a", "Acme roadmap", "workspace")
	board["lists"].([]any)[0].(map[string]any)["cards"].([]any)[0].(map[string]any)["comments"] = []any{
		map[string]any{"id": "comment-1", "author": "Spoofed", "text": "@Carol please check this card"},
	}
	alice.must("PUT", "/api/boards/board-a", map[string]any{"board": board, "baseRevision": 1}, http.StatusOK)
	notes := decode[struct {
		Notifications []store.Notification `json:"notifications"`
		Unread        int                  `json:"unread"`
	}](t, carol.must("GET", "/api/notifications", nil, http.StatusOK))
	if notes.Unread != 1 || len(notes.Notifications) != 1 {
		t.Fatalf("Carol should have one notification: %+v", notes)
	}
	if notes.Notifications[0].WorkspaceID != a.Workspace.ID || notes.Notifications[0].ActorName != "Alice" {
		t.Fatalf("notification not scoped to Acme: %+v", notes.Notifications[0])
	}
	bobNotes := decode[struct {
		Notifications []store.Notification `json:"notifications"`
		Unread        int                  `json:"unread"`
	}](t, bob.must("GET", "/api/notifications", nil, http.StatusOK))
	if bobNotes.Unread != 0 || len(bobNotes.Notifications) != 0 {
		t.Fatalf("Bob received Alice's workspace notification: %+v", bobNotes)
	}
	bob.must("POST", "/api/notifications/"+notes.Notifications[0].ID+"/read", nil, http.StatusNotFound)
	bob.must("POST", "/api/notifications/read-all", nil, http.StatusOK)
	carolStill := decode[struct {
		Unread int `json:"unread"`
	}](t, carol.must("GET", "/api/notifications", nil, http.StatusOK))
	if carolStill.Unread != 1 {
		t.Fatalf("Bob marked Alice's workspace notifications read")
	}
	// Admin overview is closed to non-admins and scoped to admins.
	carol.must("GET", "/api/admin/overview", nil, http.StatusForbidden)
	// Bob cannot change workspace settings of Acme; his own PUT only touches Beta.
	bob.must("PUT", "/api/workspace", map[string]any{"workspace": map[string]any{"name": "Beta Renamed", "description": ""}}, http.StatusOK)
	acmeWS := decode[Workspace](t, alice.must("GET", "/api/sync", nil, http.StatusOK))
	_ = acmeWS
	gotBeta := bob.sync()
	if gotBeta.State.Workspaces[0].Name != "Beta Renamed" || gotBeta.State.ActiveWorkspaceID != b.Workspace.ID {
		t.Fatalf("Bob rename failed or leaked: %+v", gotBeta.State.Workspaces[0])
	}
	gotAcme := alice.sync()
	if gotAcme.State.Workspaces[0].Name != "Acme Team" {
		t.Fatalf("Bob renamed Alice's workspace: %q", gotAcme.State.Workspaces[0].Name)
	}
}

func TestHostedCreateWorkspace(t *testing.T) {
	env := hostedTestEnv(t, nil)
	alice := env.client()
	auth := hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme Team")
	originalID := auth.Workspace.ID
	alice.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-old", "Old board", "workspace")}, http.StatusCreated)

	created := decode[struct {
		Workspace Workspace `json:"workspace"`
		Role      string    `json:"role"`
	}](t, alice.mustWorkspace("POST", "/api/workspaces", "", map[string]string{"name": "Client work"}, http.StatusCreated))
	newID := created.Workspace.ID
	if newID == "" || newID == originalID || created.Workspace.Name != "Client work" || created.Role != "Admin" {
		t.Fatalf("new workspace wrong: %+v role=%q", created.Workspace, created.Role)
	}

	boardIDs := func(state StateOut) []string {
		ids := make([]string, 0, len(state.Boards))
		for _, raw := range state.Boards {
			var meta struct {
				ID string `json:"id"`
			}
			if err := json.Unmarshal(raw, &meta); err != nil {
				t.Fatalf("decode board: %v", err)
			}
			ids = append(ids, meta.ID)
		}
		return ids
	}

	newSync := decode[SyncResponse](t, alice.mustWorkspace("GET", "/api/sync", newID, nil, http.StatusOK))
	if newSync.State.ActiveWorkspaceID != newID || newSync.Role != "Admin" {
		t.Fatalf("sync did not switch to the new workspace: active=%s role=%s", newSync.State.ActiveWorkspaceID, newSync.Role)
	}
	if len(newSync.State.Workspaces) != 2 {
		t.Fatalf("new workspace list has %d workspaces, want 2", len(newSync.State.Workspaces))
	}
	foundOriginal, foundNew := false, false
	for _, ws := range newSync.State.Workspaces {
		if ws.ID == originalID && ws.Name == "Acme Team" {
			foundOriginal = true
		}
		if ws.ID == newID && ws.Name == "Client work" {
			foundNew = true
		}
	}
	if !foundOriginal || !foundNew {
		t.Fatalf("workspace list missing original or new: %+v", newSync.State.Workspaces)
	}
	if len(newSync.State.Boards) != 0 {
		t.Fatalf("new workspace must start empty, got %d boards", len(newSync.State.Boards))
	}

	oldSync := decode[SyncResponse](t, alice.mustWorkspace("GET", "/api/sync", originalID, nil, http.StatusOK))
	oldBoards := boardIDs(oldSync.State)
	if oldSync.State.ActiveWorkspaceID != originalID || len(oldBoards) != 1 || oldBoards[0] != "board-old" {
		t.Fatalf("old workspace changed during create: active=%s boards=%v", oldSync.State.ActiveWorkspaceID, oldBoards)
	}

	// A board created while the new workspace is selected belongs to it, not
	// to the workspace the user came from.
	alice.mustWorkspace("POST", "/api/boards", newID, map[string]any{"board": boardFixture("board-new", "New board", "workspace")}, http.StatusCreated)
	newAfter := decode[SyncResponse](t, alice.mustWorkspace("GET", "/api/sync", newID, nil, http.StatusOK))
	if got := boardIDs(newAfter.State); len(got) != 1 || got[0] != "board-new" {
		t.Fatalf("board created in new workspace went elsewhere: %v", got)
	}
	oldAfter := decode[SyncResponse](t, alice.mustWorkspace("GET", "/api/sync", originalID, nil, http.StatusOK))
	if got := boardIDs(oldAfter.State); len(got) != 1 || got[0] != "board-old" {
		t.Fatalf("new board leaked into the old workspace: %v", got)
	}

	// A fresh sign-in sees the new workspace and its board again.
	phone := env.client()
	phone.login("alice@acme.test", "password123")
	phoneSync := decode[SyncResponse](t, phone.mustWorkspace("GET", "/api/sync", newID, nil, http.StatusOK))
	if phoneSync.State.ActiveWorkspaceID != newID || len(phoneSync.State.Workspaces) != 2 {
		t.Fatalf("new workspace did not persist: active=%s workspaces=%d", phoneSync.State.ActiveWorkspaceID, len(phoneSync.State.Workspaces))
	}
	if got := boardIDs(phoneSync.State); len(got) != 1 || got[0] != "board-new" {
		t.Fatalf("new workspace board did not persist: %v", got)
	}

	// A bad name fails clearly and adds no workspace.
	alice.mustWorkspace("POST", "/api/workspaces", "", map[string]string{"name": "   "}, http.StatusBadRequest)
	latest := alice.sync()
	if len(latest.State.Workspaces) != 2 {
		t.Fatalf("failed create changed the workspace list: %d", len(latest.State.Workspaces))
	}

	// Another account cannot select or write to Alice's new workspace.
	bob := env.client()
	hostedSignup(t, bob, "bob@beta.test", "Bob", "Beta Team")
	bob.mustWorkspace("GET", "/api/sync", newID, nil, http.StatusForbidden)
	bob.mustWorkspace("POST", "/api/boards", newID, map[string]any{"board": boardFixture("board-hack", "Hack", "workspace")}, http.StatusForbidden)
}

// ---------- sign-up, verification, invites, waiting list ----------

func TestHostedSignupVerificationAndWaitlist(t *testing.T) {
	env := hostedTestEnv(t, nil)
	owner := env.client()
	ownerAuth := hostedSignup(t, owner, "owner@kando.test", "Owner", "Kando HQ")
	if !ownerAuth.User.Operator {
		t.Fatalf("operator email should be marked as operator: %+v", ownerAuth.User)
	}
	if ownerAuth.VerificationSent != true || ownerAuth.User.EmailVerified {
		t.Fatalf("signup should send verification and start unverified: %+v", ownerAuth)
	}
	if ownerAuth.Server.Mode != ModeHosted || ownerAuth.Server.SignupMode != "open" {
		t.Fatalf("server info wrong: %+v", ownerAuth.Server)
	}

	// Duplicate email is refused.
	dup := env.client()
	dup.must("POST", "/api/auth/signup", map[string]string{
		"email": "owner@kando.test", "displayName": "Copy", "password": "password123", "workspaceName": "Other",
	}, http.StatusConflict)

	// Verification token arrives by email and works once.
	token := tokenFromEmail(t, env, "owner@kando.test", "Verify your Kando email")
	if token == "" {
		t.Fatal("no verification token")
	}
	env.client().must("POST", "/api/auth/verify", map[string]string{"token": "wrong-token"}, http.StatusBadRequest)
	verify := env.client()
	verify.must("POST", "/api/auth/verify", map[string]string{"token": token}, http.StatusOK)
	verify.must("POST", "/api/auth/verify", map[string]string{"token": token}, http.StatusGone)
	owner.must("GET", "/api/auth/me", nil, http.StatusOK)
	me := decode[authResponse](t, owner.must("GET", "/api/auth/me", nil, http.StatusOK))
	if !me.User.EmailVerified {
		t.Fatalf("email should be verified after the token is used")
	}
	resend := decode[map[string]any](t, owner.must("POST", "/api/auth/verify/resend", nil, http.StatusOK))
	if resend["alreadyVerified"] != true {
		t.Fatalf("resend on a verified account should say alreadyVerified: %+v", resend)
	}
	tpl := env.outboxTemplates()
	if tpl["verify_signup"] < 1 || tpl["welcome"] < 1 {
		t.Fatalf("signup emails missing from outbox: %+v", tpl)
	}

	// Invite adds the new account to the inviter's workspace, not a new one.
	alice := env.client()
	aliceAuth := hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme Team")
	inv := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, alice.must("POST", "/api/admin/invites", map[string]string{"email": "dave@acme.test", "role": "Member"}, http.StatusCreated))
	inviteLink := inviteLinkFromEmail(t, env, "dave@acme.test")
	if inviteLink != "/invite/"+inv.Invite.Token {
		t.Fatalf("invite email link %q does not match token %q", inviteLink, inv.Invite.Token)
	}
	// The email link uses the public base URL; the email body must contain it.
	foundBase := false
	for _, msg := range env.capturedEmails() {
		if msg.To == "dave@acme.test" && strings.Contains(msg.Text, "https://app.kando.test/invite/"+inv.Invite.Token) {
			foundBase = true
		}
	}
	if !foundBase {
		t.Fatalf("invite email does not use KANDO_BASE_URL")
	}
	env.client().must("GET", "/api/invites/"+inv.Invite.Token, nil, http.StatusOK)
	dave := env.client()
	dave.must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "wrong@acme.test", "displayName": "Wrong", "password": "password123",
	}, http.StatusBadRequest)
	joined := decode[authResponse](t, dave.must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "dave@acme.test", "displayName": "Dave", "password": "password123",
	}, http.StatusCreated))
	if joined.Workspace == nil || joined.Workspace.ID != aliceAuth.Workspace.ID {
		t.Fatalf("invite did not join Acme: %+v", joined.Workspace)
	}
	if joined.User.EmailVerified || !joined.VerificationSent {
		t.Fatalf("invited user should get a verification email: %+v", joined)
	}
	// The same invite token cannot be used twice.
	env.client().must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "eve@acme.test", "displayName": "Eve", "password": "password123",
	}, http.StatusGone)

	// Waiting-list mode stores the request and sends a confirmation.
	owner.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "banana"}, http.StatusBadRequest)
	set := decode[map[string]any](t, owner.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "waitlist"}, http.StatusOK))
	if set["signupMode"] != "waitlist" {
		t.Fatalf("waitlist mode was not saved: %+v", set)
	}
	health := decode[ServerInfo](t, env.client().must("GET", "/api/health", nil, http.StatusOK))
	if health.SignupMode != "waitlist" || !health.SignupOpen {
		t.Fatalf("health should show waitlist mode: %+v", health)
	}
	waitClient := env.client()
	waitData := waitClient.must("POST", "/api/auth/signup", map[string]string{
		"email": "wanda@wait.test", "displayName": "Wanda", "password": "password123", "workspaceName": "Wanda Works",
	}, http.StatusAccepted)
	waitResp := decode[authResponse](t, waitData)
	if waitResp.Authenticated || !waitResp.Waitlisted || waitResp.Workspace != nil {
		t.Fatalf("waitlist signup must not create an account or session: %+v", waitResp)
	}
	waitClient.must("POST", "/api/auth/login", map[string]string{"email": "wanda@wait.test", "password": "password123"}, http.StatusUnauthorized)
	env.client().must("POST", "/api/auth/signup", map[string]string{
		"email": "wanda@wait.test", "displayName": "Wanda", "password": "password123", "workspaceName": "Wanda Works",
	}, http.StatusConflict)
	if env.outboxTemplates()["waiting_list_confirmation"] != 1 {
		t.Fatalf("waiting-list confirmation email missing")
	}
	// The owner sees the waiting list without password hashes.
	ovJSON := owner.must("GET", "/api/owner/overview", nil, http.StatusOK)
	if strings.Contains(string(ovJSON), "passwordHash") || strings.Contains(string(ovJSON), "$2a$") || strings.Contains(string(ovJSON), "$2b$") {
		t.Fatalf("owner overview leaked password hashes")
	}
	ov := decode[struct {
		WaitingList []ownerSignupView        `json:"waitingList"`
		Outbox      []store.EmailOutboxEntry `json:"outbox"`
		Totals      map[string]any           `json:"totals"`
	}](t, ovJSON)
	if len(ov.WaitingList) != 1 || ov.WaitingList[0].Email != "wanda@wait.test" || ov.WaitingList[0].Status != "waiting" {
		t.Fatalf("waiting list wrong: %+v", ov.WaitingList)
	}
	if len(ov.Outbox) == 0 || ov.Outbox[0].Subject == "" {
		t.Fatalf("owner outbox is empty")
	}
	approve := decode[map[string]any](t, owner.must("POST", "/api/owner/waitlist/"+ov.WaitingList[0].ID+"/approve", nil, http.StatusOK))
	if approve["ok"] != true || approve["workspaceId"] == "" {
		t.Fatalf("approve failed: %+v", approve)
	}
	owner.must("POST", "/api/owner/waitlist/"+ov.WaitingList[0].ID+"/approve", nil, http.StatusConflict)
	wanda := env.client()
	login := wanda.login("wanda@wait.test", "password123")
	if login.Role != "Admin" || login.Workspace == nil || login.Workspace.Name != "Wanda Works" {
		t.Fatalf("approved user login wrong: %+v", login)
	}
	// Verification and welcome emails are sent on approval, the token works.
	tokenFromEmail(t, env, "wanda@wait.test", "Verify your Kando email")
	// Approving uses a fresh workspace separate from the others.
	if login.Workspace.ID == aliceAuth.Workspace.ID || login.Workspace.ID == ownerAuth.Workspace.ID {
		t.Fatalf("approved workspace id collided: %s", login.Workspace.ID)
	}

	// Decline marks the request and no account exists.
	env.client().must("POST", "/api/auth/signup", map[string]string{
		"email": "walt@wait.test", "displayName": "Walt", "password": "password123", "workspaceName": "Walt Works",
	}, http.StatusAccepted)
	ov = decode[struct {
		WaitingList []ownerSignupView        `json:"waitingList"`
		Outbox      []store.EmailOutboxEntry `json:"outbox"`
		Totals      map[string]any           `json:"totals"`
	}](t, owner.must("GET", "/api/owner/overview", nil, http.StatusOK))
	var waltID string
	for _, w := range ov.WaitingList {
		if w.Email == "walt@wait.test" {
			waltID = w.ID
		}
	}
	if waltID == "" {
		t.Fatalf("walt not in waiting list")
	}
	owner.must("POST", "/api/owner/waitlist/"+waltID+"/decline", nil, http.StatusOK)
	env.client().must("POST", "/api/auth/login", map[string]string{"email": "walt@wait.test", "password": "password123"}, http.StatusUnauthorized)
	owner.must("POST", "/api/owner/waitlist/"+waltID+"/approve", nil, http.StatusBadRequest)

	// Invite from the waiting list sends an email and marks the request invited.
	env.client().must("POST", "/api/auth/signup", map[string]string{
		"email": "wendy@wait.test", "displayName": "Wendy", "password": "password123", "workspaceName": "Wendy Works",
	}, http.StatusAccepted)
	ov = decode[struct {
		WaitingList []ownerSignupView        `json:"waitingList"`
		Outbox      []store.EmailOutboxEntry `json:"outbox"`
		Totals      map[string]any           `json:"totals"`
	}](t, owner.must("GET", "/api/owner/overview", nil, http.StatusOK))
	var wendyID string
	for _, w := range ov.WaitingList {
		if w.Email == "wendy@wait.test" {
			wendyID = w.ID
		}
	}
	owner.must("POST", "/api/owner/waitlist/"+wendyID+"/invite", nil, http.StatusOK)
	if env.outboxTemplates()["waiting_list_invite"] != 1 {
		t.Fatalf("waiting-list invite email missing")
	}
	ov = decode[struct {
		WaitingList []ownerSignupView        `json:"waitingList"`
		Outbox      []store.EmailOutboxEntry `json:"outbox"`
		Totals      map[string]any           `json:"totals"`
	}](t, owner.must("GET", "/api/owner/overview", nil, http.StatusOK))
	for _, w := range ov.WaitingList {
		if w.ID == wendyID && w.Status != "invited" {
			t.Fatalf("wendy status = %s, want invited", w.Status)
		}
	}

	// Closed mode refuses public sign-up.
	owner.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "closed"}, http.StatusOK)
	env.client().must("POST", "/api/auth/signup", map[string]string{
		"email": "nora@closed.test", "displayName": "Nora", "password": "password123", "workspaceName": "Nora Works",
	}, http.StatusForbidden)
	owner.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "open"}, http.StatusOK)
	hostedSignup(t, env.client(), "nora@open.test", "Nora", "Nora Works")
}

// ---------- plan limits, automation gate, downgrade, test billing ----------

func TestHostedPlanLimitsAndDowngrade(t *testing.T) {
	env := hostedTestEnv(t, nil)
	admin := env.client()
	signupResp := hostedSignup(t, admin, "admin@acme.test", "Admin", "Acme Team")
	wsID := signupResp.Workspace.ID

	// Free plan: $0, 3 active users hosted.
	initial := billingOf(t, admin)
	if initial.Plan.ID != "free" || initial.Plan.PriceCents != 0 || initial.Entitlements.Limit != 3 {
		t.Fatalf("new workspace should be Free with limit 3: %+v", initial)
	}
	if initial.Subscription.Status != "active" || initial.Provider != "test" || !initial.TestMode || initial.Note != "" {
		t.Fatalf("billing overview wrong: %+v", initial.Subscription)
	}
	if !initial.CanManage || !initial.CanManagePro || len(initial.Invoices) != 0 {
		t.Fatalf("new workspace billing page wrong: canManage=%v canManagePro=%v invoices=%d", initial.CanManage, initial.CanManagePro, len(initial.Invoices))
	}

	// Admin counts as active; add and sign in 2 more members to reach 3.
	for i := 1; i <= 2; i++ {
		email := fmt.Sprintf("member%02d@acme.test", i)
		env.addMember(admin, email, fmt.Sprintf("Member %02d", i), "Member")
		env.client().login(email, "password123")
	}
	atLimit := billingOf(t, admin)
	if atLimit.Entitlements.ActiveUsers != 3 || atLimit.Entitlements.Limit != 3 || atLimit.Entitlements.OverLimit {
		t.Fatalf("active user count wrong at the free limit: %+v", atLimit.Entitlements)
	}
	// 4th active user is refused; a guest still fits.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member03@acme.test", "displayName": "Member Three", "password": "password123", "role": "Member",
	}, http.StatusForbidden)
	admin.must("POST", "/api/admin/invites", map[string]string{"email": "member03@acme.test", "role": "Member"}, http.StatusForbidden)
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "guest@acme.test", "displayName": "Guest User", "password": "password123", "role": "Guest",
	}, http.StatusCreated)

	basicRule := map[string]any{
		"id": "rule-basic", "name": "Basic move",
		"trigger": map[string]any{"type": "card_created"},
		"actions": []any{map[string]any{"type": "move_to_list"}},
	}
	advancedRule := map[string]any{
		"id": "rule-adv", "name": "Advanced rule",
		"trigger":    map[string]any{"type": "card_created"},
		"conditions": []any{map[string]any{"field": "priority", "op": "is", "value": "High"}},
		"actions":    []any{map[string]any{"type": "move_to_list"}},
	}
	// Free includes basic automation but blocks advanced rules.
	basicBoard := boardFixture("board-basic", "Basic board", "workspace")
	basicBoard["automation"] = map[string]any{"rules": []any{basicRule}}
	admin.must("POST", "/api/boards", map[string]any{"board": basicBoard}, http.StatusCreated)
	advBoard := boardFixture("board-adv", "Advanced board", "workspace")
	advBoard["automation"] = map[string]any{"rules": []any{advancedRule}}
	admin.must("POST", "/api/boards", map[string]any{"board": advBoard}, http.StatusForbidden)
	delete(advBoard, "automation")
	admin.must("POST", "/api/boards", map[string]any{"board": advBoard}, http.StatusCreated)

	// The workspace admin of another team cannot read this checkout session.
	other := env.client()
	hostedSignup(t, other, "other@beta.test", "Other", "Beta Team")
	checkoutData := admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "team"}, http.StatusOK)
	co := decode[checkoutResp](t, checkoutData)
	if co.Provider != "test" || co.SessionID == "" || !strings.HasPrefix(co.URL, "https://app.kando.test/billing/test-checkout?session=") {
		t.Fatalf("checkout response wrong: %+v", co)
	}
	other.must("GET", "/api/billing/test/session/"+co.SessionID, nil, http.StatusNotFound)
	other.must("POST", "/api/billing/test/session/"+co.SessionID+"/complete", nil, http.StatusNotFound)

	// Business is gone; free is not a checkout plan.
	admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "business"}, http.StatusBadRequest)
	admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "free"}, http.StatusBadRequest)

	sess := decode[testSessionResp](t, admin.must("GET", "/api/billing/test/session/"+co.SessionID, nil, http.StatusOK))
	if sess.Session.Plan != "team" || sess.Session.AmountCents != 3000 || sess.Session.Workspace != "Acme Team" {
		t.Fatalf("test checkout session wrong: %+v", sess.Session)
	}
	// Complete the checkout. Clicking it twice must not create two invoices.
	complete := decode[map[string]any](t, admin.must("POST", "/api/billing/test/session/"+co.SessionID+"/complete", nil, http.StatusOK))
	if complete["ok"] != true || complete["url"] != "https://app.kando.test/billing?checkout=success" {
		t.Fatalf("complete response wrong: %+v", complete)
	}
	admin.must("POST", "/api/billing/test/session/"+co.SessionID+"/complete", nil, http.StatusOK)
	team := billingOf(t, admin)
	if team.Plan.ID != "team" || team.Subscription.Status != "active" || team.Entitlements.Plan != "team" || team.Entitlements.Limit != 0 {
		t.Fatalf("Team upgrade not applied: %+v / %+v", team.Plan, team.Entitlements)
	}
	if team.Subscription.CustomerID != billing.TestCustomerID(wsID) || team.Subscription.SubscriptionID != billing.TestSubscriptionID(wsID) {
		t.Fatalf("Team subscription wrong: %+v", team.Subscription)
	}
	if len(team.Invoices) != 1 || team.Invoices[0].AmountCents != 3000 || team.Invoices[0].Status != "paid" || team.Invoices[0].Description != "Team plan" {
		t.Fatalf("Team invoice wrong: %+v", team.Invoices)
	}
	if !team.Entitlements.HasFeature("advanced-automation") || !team.Entitlements.HasFeature("unlimited-users") {
		t.Fatalf("Team features missing: %+v", team.Entitlements.Features)
	}
	wantEnd := env.clock.Now().AddDate(0, 1, 0)
	if got := periodEndTime(t, team.Subscription.CurrentPeriodEnd); !got.Equal(wantEnd) {
		t.Fatalf("Team period end = %s, want %s", got, wantEnd)
	}
	// Team allows the 4th active user and advanced rules.
	env.addMember(admin, "member03@acme.test", "Member Three", "Member")
	env.client().login("member03@acme.test", "password123")
	advBoard["automation"] = map[string]any{"rules": []any{advancedRule}}
	admin.must("PUT", "/api/boards/board-adv", map[string]any{"board": advBoard, "baseRevision": 1}, http.StatusOK)
	over := billingOf(t, admin)
	if over.Entitlements.ActiveUsers != 4 || over.Entitlements.Limit != 0 || over.Entitlements.OverLimit {
		t.Fatalf("Team should allow 4 active users with no limit: %+v", over.Entitlements)
	}

	// Cancel: data stays, the workspace falls back to Free limits.
	cancel := decode[map[string]any](t, admin.must("POST", "/api/billing/test/cancel", nil, http.StatusOK))
	if cancel["canceled"] != true {
		t.Fatalf("cancel response wrong: %+v", cancel)
	}
	admin.must("POST", "/api/billing/test/cancel", nil, http.StatusBadRequest)
	afterCancel := billingOf(t, admin)
	if afterCancel.Plan.ID != "free" || afterCancel.Entitlements.Plan != "free" || afterCancel.Entitlements.PlanName != "Free" {
		t.Fatalf("canceled plan should be effective Free: %+v / %+v", afterCancel.Plan, afterCancel.Entitlements)
	}
	if afterCancel.Subscription.Status != "canceled" || afterCancel.Subscription.Plan != "team" {
		t.Fatalf("subscription should record the canceled Team plan: %+v", afterCancel.Subscription)
	}
	if afterCancel.Entitlements.Limit != 3 || afterCancel.Entitlements.ActiveUsers != 4 || !afterCancel.Entitlements.OverLimit {
		t.Fatalf("canceled workspace should be over the Free limit: %+v", afterCancel.Entitlements)
	}
	if !strings.Contains(afterCancel.Entitlements.Notice, "ended") || !strings.Contains(afterCancel.Entitlements.Notice, "4 active users") {
		t.Fatalf("canceled notice wrong: %q", afterCancel.Entitlements.Notice)
	}
	// Nothing is locked or deleted: the advanced board and all members remain.
	still := decode[struct {
		Board map[string]any `json:"board"`
	}](t, admin.must("GET", "/api/boards/board-adv", nil, http.StatusOK))
	if still.Board["automation"] == nil {
		t.Fatalf("automation rules were lost on downgrade")
	}
	syncAfter := admin.sync()
	if len(syncAfter.State.Boards) != 2 {
		t.Fatalf("boards disappeared after downgrade: %d", len(syncAfter.State.Boards))
	}
	// Existing advanced rules can be kept while editing another field.
	kept := cloneMap(t, advBoard)
	kept["title"] = "Advanced board (renamed)"
	admin.must("PUT", "/api/boards/board-adv", map[string]any{"board": kept, "baseRevision": 1}, http.StatusOK)
	// A new advanced rule is blocked, but a new basic rule is allowed.
	added := cloneMap(t, kept)
	added["automation"] = map[string]any{"rules": []any{advancedRule, map[string]any{
		"id": "rule-adv-2", "name": "New paid rule",
		"trigger":    map[string]any{"type": "card_created"},
		"conditions": []any{map[string]any{"field": "priority", "op": "is", "value": "Low"}},
		"actions":    []any{map[string]any{"type": "move_to_list"}},
	}}}
	admin.must("PUT", "/api/boards/board-adv", map[string]any{"board": added, "baseRevision": 2}, http.StatusForbidden)
	basicAdded := cloneMap(t, basicBoard)
	basicAdded["automation"] = map[string]any{"rules": []any{basicRule, map[string]any{
		"id": "rule-basic-2", "name": "Second basic rule",
		"trigger": map[string]any{"type": "card_created"},
		"actions": []any{map[string]any{"type": "add_label"}},
	}}}
	admin.must("PUT", "/api/boards/board-basic", map[string]any{"board": basicAdded, "baseRevision": 1}, http.StatusOK)
	// No new seat is allowed while over the Free limit.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member04@acme.test", "displayName": "Member Four", "password": "password123", "role": "Member",
	}, http.StatusForbidden)
	// Existing active members can still sign in while over the limit.
	member := env.client()
	memberAuth := member.login("member01@acme.test", "password123")

	// Pro is per person: a member buys Pro, the workspace stays Free and the cap stays 3.
	member.must("POST", "/api/billing/checkout", map[string]any{"plan": "team"}, http.StatusForbidden)
	member.must("POST", "/api/billing/portal", nil, http.StatusForbidden)
	member.must("POST", "/api/billing/cancel", nil, http.StatusForbidden)
	proCheckout := decode[checkoutResp](t, member.must("POST", "/api/billing/checkout", map[string]any{"plan": "pro"}, http.StatusOK))
	admin.must("GET", "/api/billing/test/session/"+proCheckout.SessionID, nil, http.StatusNotFound)
	proSess := decode[testSessionResp](t, member.must("GET", "/api/billing/test/session/"+proCheckout.SessionID, nil, http.StatusOK))
	if proSess.Session.Plan != "pro" || proSess.Session.AmountCents != 3900 {
		t.Fatalf("Pro test session wrong: %+v", proSess.Session)
	}
	member.must("POST", "/api/billing/test/session/"+proCheckout.SessionID+"/complete", nil, http.StatusOK)
	pro := billingOf(t, member)
	if pro.Plan.ID != "free" || pro.UserSubscription.Plan != "pro" || pro.UserSubscription.Status != "active" ||
		!pro.Entitlements.ProActive || pro.Entitlements.Limit != 3 || pro.Entitlements.ActiveUsers != 4 || !pro.Entitlements.OverLimit ||
		!pro.Entitlements.HasFeature("advanced-automation") {
		t.Fatalf("Pro upgrade wrong: %+v / %+v / %+v", pro.Plan, pro.UserSubscription, pro.Entitlements)
	}
	proEnd := periodEndTime(t, pro.UserSubscription.CurrentPeriodEnd)
	if want := env.clock.Now().AddDate(1, 0, 0); !proEnd.Equal(want) {
		t.Fatalf("Pro period end = %s, want %s", proEnd, want)
	}
	// The admin is still Free and does not get the member's Pro features.
	adminView := billingOf(t, admin)
	if adminView.Plan.ID != "free" || adminView.UserSubscription.Plan != "free" || adminView.Entitlements.ProActive ||
		adminView.Entitlements.HasFeature("advanced-automation") || adminView.Entitlements.Limit != 3 || !adminView.Entitlements.OverLimit {
		t.Fatalf("Pro leaked to the admin: %+v / %+v", adminView.UserSubscription, adminView.Entitlements)
	}
	// Pro does not raise the workspace cap: the 5th active user is still refused.
	admin.must("POST", "/api/admin/members", map[string]string{
		"email": "member04@acme.test", "displayName": "Member Four", "password": "password123", "role": "Member",
	}, http.StatusForbidden)

	// Pro renewal, failed payment and recovery work for the member.
	member.must("POST", "/api/billing/test/renew", map[string]any{"scope": "pro"}, http.StatusOK)
	renewedPro := billingOf(t, member)
	if got, want := periodEndTime(t, renewedPro.UserSubscription.CurrentPeriodEnd), proEnd.AddDate(1, 0, 0); !got.Equal(want) {
		t.Fatalf("Pro renewal period end = %s, want %s", got, want)
	}
	if renewedPro.UserSubscription.Status != "active" || len(renewedPro.Invoices) != 3 {
		t.Fatalf("Pro renewal wrong: %+v invoices=%d", renewedPro.UserSubscription, len(renewedPro.Invoices))
	}
	member.must("POST", "/api/billing/test/fail", map[string]any{"scope": "pro"}, http.StatusOK)
	failedPro := billingOf(t, member)
	if failedPro.UserSubscription.Status != "past_due" || !failedPro.Entitlements.ProActive ||
		!strings.Contains(failedPro.Entitlements.Notice, "last payment did not go through") || len(failedPro.Invoices) != 4 {
		t.Fatalf("Pro past_due wrong: %+v / %+v invoices=%d", failedPro.UserSubscription, failedPro.Entitlements, len(failedPro.Invoices))
	}
	member.must("POST", "/api/billing/test/renew", map[string]any{"scope": "pro"}, http.StatusOK)
	recoveredPro := billingOf(t, member)
	if recoveredPro.UserSubscription.Status != "active" || strings.Contains(recoveredPro.Entitlements.Notice, "last payment did not go through") || len(recoveredPro.Invoices) != 5 {
		t.Fatalf("Pro recovery wrong: %+v %q invoices=%d", recoveredPro.UserSubscription, recoveredPro.Entitlements.Notice, len(recoveredPro.Invoices))
	}
	// The admin cannot cancel the member's Pro plan.
	admin.must("POST", "/api/billing/cancel", map[string]any{"scope": "pro"}, http.StatusBadRequest)

	// Admin upgrades the workspace to Team: flat $30/month, unlimited active users.
	teamCheckout := decode[checkoutResp](t, admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "team"}, http.StatusOK))
	teamSess := decode[testSessionResp](t, admin.must("GET", "/api/billing/test/session/"+teamCheckout.SessionID, nil, http.StatusOK))
	if teamSess.Session.Plan != "team" || teamSess.Session.AmountCents != 3000 {
		t.Fatalf("Team test session wrong: %+v", teamSess.Session)
	}
	admin.must("POST", "/api/billing/test/session/"+teamCheckout.SessionID+"/complete", nil, http.StatusOK)
	team2 := billingOf(t, admin)
	if team2.Plan.ID != "team" || team2.Entitlements.Limit != 0 || team2.Entitlements.ActiveUsers != 4 || team2.Entitlements.OverLimit ||
		!team2.Entitlements.HasFeature("advanced-automation") {
		t.Fatalf("Team upgrade wrong: %+v / %+v", team2.Plan, team2.Entitlements)
	}
	teamEnd := periodEndTime(t, team2.Subscription.CurrentPeriodEnd)
	if want := env.clock.Now().AddDate(0, 1, 0); !teamEnd.Equal(want) {
		t.Fatalf("Team period end = %s, want %s", teamEnd, want)
	}
	admin.must("POST", "/api/billing/test/renew", nil, http.StatusOK)
	renewedTeam := billingOf(t, admin)
	if got, want := periodEndTime(t, renewedTeam.Subscription.CurrentPeriodEnd), teamEnd.AddDate(0, 1, 0); !got.Equal(want) {
		t.Fatalf("Team renewal period end = %s, want %s", got, want)
	}
	admin.must("POST", "/api/billing/test/fail", nil, http.StatusOK)
	failedTeam := billingOf(t, admin)
	if failedTeam.Subscription.Status != "past_due" || failedTeam.Entitlements.Plan != "team" || !strings.Contains(failedTeam.Entitlements.Notice, "last payment did not go through") {
		t.Fatalf("Team past_due wrong: %+v / %+v", failedTeam.Subscription, failedTeam.Entitlements)
	}
	admin.must("POST", "/api/billing/test/renew", nil, http.StatusOK)
	recoveredTeam := billingOf(t, admin)
	if recoveredTeam.Subscription.Status != "active" || strings.Contains(recoveredTeam.Entitlements.Notice, "last payment did not go through") {
		t.Fatalf("Team recovery wrong: %+v %q", recoveredTeam.Subscription, recoveredTeam.Entitlements.Notice)
	}
	admin.must("POST", "/api/billing/test/cancel", nil, http.StatusOK)
	canceledTeam := billingOf(t, admin)
	if canceledTeam.Plan.ID != "free" || canceledTeam.Entitlements.Limit != 3 || canceledTeam.Entitlements.ActiveUsers != 4 || !canceledTeam.Entitlements.OverLimit ||
		!strings.Contains(canceledTeam.Entitlements.Notice, "ended") {
		t.Fatalf("Team cancel wrong: %+v / %+v", canceledTeam.Plan, canceledTeam.Entitlements)
	}
	// The member's Pro plan survives the workspace Team cancellation.
	memberAfter := billingOf(t, member)
	if memberAfter.UserSubscription.Plan != "pro" || !memberAfter.Entitlements.ProActive || memberAfter.Entitlements.Limit != 3 || !memberAfter.Entitlements.OverLimit {
		t.Fatalf("member Pro after Team cancel wrong: %+v / %+v", memberAfter.UserSubscription, memberAfter.Entitlements)
	}
	// No test checkout session exists for a second workspace, and no cross-workspace cancel.
	other.must("POST", "/api/billing/test/cancel", nil, http.StatusBadRequest)

	// Emails went out through the layer and were stored in the outbox.
	tpl := env.outboxTemplates()
	if tpl["payment_succeeded"] < 7 || tpl["payment_failed"] != 2 || tpl["plan_cancelled"] != 2 {
		t.Fatalf("billing emails missing: %+v", tpl)
	}
	if tpl["verify_signup"] < 2 || tpl["welcome"] < 2 || tpl["invite"] != 0 {
		t.Fatalf("signup emails missing: %+v", tpl)
	}
	foundProPaid, foundTeamPaid := false, false
	for _, msg := range env.capturedEmails() {
		if msg.To == "member01@acme.test" && strings.Contains(msg.Subject, "Payment received") && strings.Contains(msg.Text, "Pro") && strings.Contains(msg.Text, "Acme Team") {
			foundProPaid = true
		}
		if msg.To == "admin@acme.test" && strings.Contains(msg.Subject, "Payment received") && strings.Contains(msg.Text, "Team") && strings.Contains(msg.Text, "Acme Team") {
			foundTeamPaid = true
		}
	}
	if !foundProPaid || !foundTeamPaid {
		t.Fatalf("payment emails missing: pro=%v team=%v", foundProPaid, foundTeamPaid)
	}

	// Billing events are idempotent: replaying an event id is a no-op.
	beforeEvents := len(billingOf(t, member).Invoices)
	wp, _, err := env.srv.planFor(context.Background(), wsID)
	if err != nil {
		t.Fatalf("planFor: %v", err)
	}
	dupEvent := billing.Event{
		ID: "test_checkout_" + proCheckout.SessionID, Type: "checkout.session.completed",
		WorkspaceID: wsID, UserID: memberAuth.User.ID, PlanID: "pro",
		Invoice: &billing.Invoice{ID: "inv_should_not_exist", AmountCents: 3900, Currency: "usd", Status: "paid"},
	}
	if err := env.srv.handleBillingEvent(context.Background(), dupEvent); err != nil {
		t.Fatalf("replay event: %v", err)
	}
	if again := billingOf(t, member); len(again.Invoices) != beforeEvents || again.UserSubscription.Plan != "pro" || wp.WorkspaceID != wsID {
		t.Fatalf("replayed event changed state: invoices %d -> %d", beforeEvents, len(again.Invoices))
	}
}

// ---------- webhooks with Stripe signature check ----------

func stripeSignature(payload []byte, secret string, at time.Time) string {
	ts := strconv.FormatInt(at.Unix(), 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(ts + "."))
	mac.Write(payload)
	return "t=" + ts + ",v1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestWebhookSignatureAndIdempotency(t *testing.T) {
	const webhookSecret = "whsec_test_secret_value"
	var env *testEnv
	env = hostedTestEnv(t, func(cfg *Config) {
		provider, note := billing.FromOptions(billing.Options{
			Provider: "stripe", SecretKey: "sk_test_fake", WebhookSecret: webhookSecret,
			PricePro: "price_pro", PriceTeam: "price_team", BaseURL: "https://app.kando.test",
		})
		cfg.Billing = provider
		cfg.BillingNote = note
	})
	if env.srv.BillingProvider().Name() != "stripe" || env.srv.BillingProvider().TestMode() {
		t.Fatalf("stripe provider not active: %+v", env.srv.BillingProvider())
	}
	admin := env.client()
	signupResp := hostedSignup(t, admin, "admin@acme.test", "Admin", "Acme Team")
	wsID := signupResp.Workspace.ID
	anon := env.client()
	now := env.clock.Now()

	post := func(payload []byte, sig string) (int, []byte) {
		headers := map[string]string{"Content-Type": "application/json"}
		if sig != "" {
			headers["Stripe-Signature"] = sig
		}
		return anon.doRaw("POST", "/api/billing/webhook", payload, headers)
	}

	checkoutEvent := func(id string) []byte {
		return mustJSON(t, map[string]any{
			"id": id, "type": "checkout.session.completed",
			"data": map[string]any{"object": map[string]any{
				"id": "cs_live_1", "customer": "cus_live_1", "subscription": "sub_live_1",
				"metadata": map[string]any{"workspace_id": wsID, "plan": "team"},
			}},
		})
	}

	// Bad signatures are refused and change nothing.
	payload := checkoutEvent("evt_checkout_1")
	if status, _ := post(payload, ""); status != http.StatusBadRequest {
		t.Fatalf("missing signature: status %d, want 400", status)
	}
	if status, _ := post(payload, "t="+strconv.FormatInt(now.Unix(), 10)+",v1=deadbeef"); status != http.StatusBadRequest {
		t.Fatalf("bad signature: status %d, want 400", status)
	}
	if status, _ := post(payload, stripeSignature(payload, "whsec_wrong", now)); status != http.StatusBadRequest {
		t.Fatalf("wrong secret: status %d, want 400", status)
	}
	if status, _ := post(payload, stripeSignature(payload, webhookSecret, now.Add(-10*time.Minute))); status != http.StatusBadRequest {
		t.Fatalf("stale signature: status %d, want 400", status)
	}
	tampered := bytes.Replace(payload, []byte(`"plan":"team"`), []byte(`"plan":"pro"`), 1)
	if bytes.Equal(tampered, payload) {
		t.Fatalf("test payload has no plan field to tamper with: %s", payload)
	}
	if status, _ := post(tampered, stripeSignature(payload, webhookSecret, now)); status != http.StatusBadRequest {
		t.Fatalf("tampered payload: status %d, want 400", status)
	}
	if st := billingOf(t, admin); st.Plan.ID != "free" || len(st.Invoices) != 0 {
		t.Fatalf("a rejected webhook changed the plan: %+v", st.Plan)
	}

	// A valid signature applies the event.
	if status, body := post(payload, stripeSignature(payload, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("valid webhook: status %d body %s", status, body)
	}
	team := billingOf(t, admin)
	if team.Plan.ID != "team" || team.Subscription.Status != "active" ||
		team.Subscription.CustomerID != "cus_live_1" || team.Subscription.SubscriptionID != "sub_live_1" {
		t.Fatalf("webhook checkout not applied: %+v / %+v", team.Plan, team.Subscription)
	}
	if team.Provider != "stripe" {
		t.Fatalf("billing provider should be stripe: %+v", team.Provider)
	}
	if len(team.Invoices) != 0 {
		t.Fatalf("checkout without invoice should not add one")
	}

	// Replaying the same event id is a no-op.
	if status, _ := post(payload, stripeSignature(payload, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("replayed webhook should answer 200")
	}
	if again := billingOf(t, admin); len(again.Invoices) != 0 || again.Subscription.Status != "active" {
		t.Fatalf("replayed webhook changed state")
	}

	// invoice.paid records an invoice, extends the month and sends an email.
	before := billingOf(t, admin)
	base := periodEndTime(t, before.Subscription.CurrentPeriodEnd)
	invoicePaid := mustJSON(t, map[string]any{
		"id": "evt_invoice_paid_1", "type": "invoice.paid",
		"data": map[string]any{"object": map[string]any{
			"id": "in_live_1", "customer": "cus_live_1", "subscription": "sub_live_1",
			"amount_paid": 3000, "currency": "usd", "status": "paid", "number": "INV-001",
			"description": "Team plan", "created": now.Unix(), "period_start": now.Unix(), "period_end": base.Unix(),
			"lines": map[string]any{"data": []any{map[string]any{"price": map[string]any{"id": "price_team"}}}},
		}},
	})
	if status, body := post(invoicePaid, stripeSignature(invoicePaid, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("invoice.paid: status %d body %s", status, body)
	}
	paid := billingOf(t, admin)
	if len(paid.Invoices) != 1 || paid.Invoices[0].AmountCents != 3000 || paid.Invoices[0].Status != "paid" || paid.Invoices[0].Number != "INV-001" {
		t.Fatalf("invoice not recorded: %+v", paid.Invoices)
	}
	if got, want := periodEndTime(t, paid.Subscription.CurrentPeriodEnd), base.AddDate(0, 1, 0); !got.Equal(want) {
		t.Fatalf("invoice.paid period end = %s, want %s", got, want)
	}
	// Replay invoice.paid: still one invoice.
	if status, _ := post(invoicePaid, stripeSignature(invoicePaid, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("replayed invoice.paid should answer 200")
	}
	if again := billingOf(t, admin); len(again.Invoices) != 1 || !periodEndTime(t, again.Subscription.CurrentPeriodEnd).Equal(base.AddDate(0, 1, 0)) {
		t.Fatalf("replayed invoice.paid changed state")
	}
	if env.outboxTemplates()["payment_succeeded"] != 1 {
		t.Fatalf("payment_succeeded email count wrong: %+v", env.outboxTemplates())
	}

	// Failed payment sets past_due and sends payment_failed.
	invoiceFailed := mustJSON(t, map[string]any{
		"id": "evt_invoice_failed_1", "type": "invoice.payment_failed",
		"data": map[string]any{"object": map[string]any{
			"id": "in_live_2", "customer": "cus_live_1", "subscription": "sub_live_1",
			"amount_due": 3000, "currency": "usd", "status": "open", "number": "INV-002",
			"description": "Team plan", "created": now.Unix(),
		}},
	})
	if status, body := post(invoiceFailed, stripeSignature(invoiceFailed, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("invoice.payment_failed: status %d body %s", status, body)
	}
	pastDue := billingOf(t, admin)
	if pastDue.Subscription.Status != "past_due" || pastDue.Entitlements.Plan != "team" || !strings.Contains(pastDue.Entitlements.Notice, "last payment did not go through") {
		t.Fatalf("past_due not applied: %+v / %+v", pastDue.Subscription, pastDue.Entitlements)
	}
	if len(pastDue.Invoices) != 2 {
		t.Fatalf("failed payment invoice count wrong: %+v", pastDue.Invoices)
	}
	failedSeen := false
	for _, inv := range pastDue.Invoices {
		if inv.ID == "in_live_2" && inv.Status == "open" && inv.AmountCents == 3000 {
			failedSeen = true
		}
	}
	if !failedSeen {
		t.Fatalf("failed invoice wrong: %+v", pastDue.Invoices)
	}
	if env.outboxTemplates()["payment_failed"] != 1 {
		t.Fatalf("payment_failed email missing: %+v", env.outboxTemplates())
	}

	// Subscription update: status, cancel flag and period end follow Stripe.
	newEnd := base.AddDate(0, 1, 0).AddDate(0, 2, 0)
	subUpdated := mustJSON(t, map[string]any{
		"id": "evt_sub_updated_1", "type": "customer.subscription.updated",
		"data": map[string]any{"object": map[string]any{
			"id": "sub_live_1", "customer": "cus_live_1", "status": "active", "current_period_end": newEnd.Unix(),
			"cancel_at_period_end": true,
			"metadata":             map[string]any{"workspace_id": wsID, "plan": "team"},
			"items":                map[string]any{"data": []any{map[string]any{"quantity": 7, "price": map[string]any{"id": "price_team"}}}},
		}},
	})
	if status, body := post(subUpdated, stripeSignature(subUpdated, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("subscription.updated: status %d body %s", status, body)
	}
	updated := billingOf(t, admin)
	if updated.Subscription.Status != "active" || !updated.Subscription.CancelAtPeriodEnd ||
		!periodEndTime(t, updated.Subscription.CurrentPeriodEnd).Equal(newEnd) {
		t.Fatalf("subscription.updated not applied: %+v", updated.Subscription)
	}

	// Unknown workspace: answer 500 so the provider retries, and nothing is recorded.
	unknown := mustJSON(t, map[string]any{
		"id": "evt_unknown_ws", "type": "invoice.paid",
		"data": map[string]any{"object": map[string]any{"id": "in_unknown", "customer": "cus_nobody", "amount_paid": 100, "currency": "usd", "status": "paid"}},
	})
	if status, _ := post(unknown, stripeSignature(unknown, webhookSecret, now)); status != http.StatusInternalServerError {
		t.Fatalf("unknown workspace webhook: status %d, want 500", status)
	}
	if fresh, err := env.srv.Store().RecordBillingEvent(context.Background(), "evt_unknown_ws", "stripe", "invoice.paid", "", now.Format(store.TimeLayout)); err != nil || !fresh {
		t.Fatalf("unknown workspace event should not have been recorded: fresh=%v err=%v", fresh, err)
	}

	// Cancellation: workspace falls back to Free, data stays, email is sent.
	subDeleted := mustJSON(t, map[string]any{
		"id": "evt_sub_deleted_1", "type": "customer.subscription.deleted",
		"data": map[string]any{"object": map[string]any{
			"id": "sub_live_1", "customer": "cus_live_1", "status": "canceled",
			"metadata": map[string]any{"workspace_id": wsID, "plan": "team"},
		}},
	})
	if status, body := post(subDeleted, stripeSignature(subDeleted, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("subscription.deleted: status %d body %s", status, body)
	}
	canceled := billingOf(t, admin)
	if canceled.Plan.ID != "free" || canceled.Subscription.Status != "canceled" || canceled.Entitlements.Plan != "free" {
		t.Fatalf("cancellation not applied: %+v / %+v", canceled.Plan, canceled.Subscription)
	}
	if !strings.Contains(canceled.Entitlements.Notice, "Team plan has ended") {
		t.Fatalf("canceled notice wrong: %q", canceled.Entitlements.Notice)
	}
	if env.outboxTemplates()["plan_cancelled"] != 1 {
		t.Fatalf("plan_cancelled email missing: %+v", env.outboxTemplates())
	}
	// The workspace and its data still exist after cancellation.
	admin.must("GET", "/api/admin/overview", nil, http.StatusOK)
	admin.must("GET", "/api/sync", nil, http.StatusOK)

	// Pro is per person: a member's Pro checkout webhook adds Pro features for
	// that member only and never changes the workspace plan or cap.
	env.addMember(admin, "pro@acme.test", "Pro Member", "Member")
	proMember := env.client()
	proAuth := proMember.login("pro@acme.test", "password123")
	proCheckout := mustJSON(t, map[string]any{
		"id": "evt_pro_checkout", "type": "checkout.session.completed",
		"data": map[string]any{"object": map[string]any{
			"id": "cs_pro_1", "customer": "cus_pro_1", "subscription": "sub_pro_1",
			"metadata": map[string]any{"workspace_id": wsID, "plan": "pro", "user_id": proAuth.User.ID},
		}},
	})
	if status, body := post(proCheckout, stripeSignature(proCheckout, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("pro checkout webhook: status %d body %s", status, body)
	}
	proView := billingOf(t, proMember)
	if proView.Plan.ID != "free" || proView.UserSubscription.Plan != "pro" || !proView.Entitlements.ProActive || proView.Entitlements.Limit != 3 ||
		!proView.Entitlements.HasFeature("advanced-automation") {
		t.Fatalf("pro webhook not applied: %+v / %+v / %+v", proView.Plan, proView.UserSubscription, proView.Entitlements)
	}
	proBase := periodEndTime(t, proView.UserSubscription.CurrentPeriodEnd)
	adminView := billingOf(t, admin)
	if adminView.Plan.ID != "free" || adminView.Entitlements.ProActive || adminView.Entitlements.HasFeature("advanced-automation") {
		t.Fatalf("pro webhook leaked to the admin: %+v / %+v", adminView.Plan, adminView.Entitlements)
	}
	// Pro invoice.paid is matched by customer/subscription id and extends one year.
	proInvoice := mustJSON(t, map[string]any{
		"id": "evt_pro_invoice", "type": "invoice.paid",
		"data": map[string]any{"object": map[string]any{
			"id": "in_pro_1", "customer": "cus_pro_1", "subscription": "sub_pro_1",
			"amount_paid": 3900, "currency": "usd", "status": "paid", "number": "PRO-001",
			"description": "Pro plan", "created": now.Unix(),
			"lines": map[string]any{"data": []any{map[string]any{"price": map[string]any{"id": "price_pro"}}}},
		}},
	})
	if status, body := post(proInvoice, stripeSignature(proInvoice, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("pro invoice.paid: status %d body %s", status, body)
	}
	proPaid := billingOf(t, proMember)
	if proPaid.UserSubscription.Status != "active" || !proPaid.Entitlements.ProActive || proPaid.Entitlements.Limit != 3 {
		t.Fatalf("pro invoice not applied: %+v / %+v", proPaid.UserSubscription, proPaid.Entitlements)
	}
	if got, want := periodEndTime(t, proPaid.UserSubscription.CurrentPeriodEnd), proBase.AddDate(1, 0, 0); !got.Equal(want) {
		t.Fatalf("pro period end = %s, want %s", got, want)
	}
	// Pro cancellation stops Pro features for that member only.
	proDeleted := mustJSON(t, map[string]any{
		"id": "evt_pro_deleted", "type": "customer.subscription.deleted",
		"data": map[string]any{"object": map[string]any{
			"id": "sub_pro_1", "customer": "cus_pro_1", "status": "canceled",
			"metadata": map[string]any{"workspace_id": wsID, "plan": "pro", "user_id": proAuth.User.ID},
		}},
	})
	if status, body := post(proDeleted, stripeSignature(proDeleted, webhookSecret, now)); status != http.StatusOK {
		t.Fatalf("pro subscription.deleted: status %d body %s", status, body)
	}
	proCanceled := billingOf(t, proMember)
	if proCanceled.UserSubscription.Status != "canceled" || proCanceled.Entitlements.ProActive || proCanceled.Entitlements.Limit != 3 {
		t.Fatalf("pro cancel not applied: %+v / %+v", proCanceled.UserSubscription, proCanceled.Entitlements)
	}
}

func TestBillingMissingKeysFallsBackToTestProvider(t *testing.T) {
	provider, note := billing.FromOptions(billing.Options{Provider: "stripe", PricePro: "price_pro"})
	if provider.Name() != "test" || !provider.TestMode() {
		t.Fatalf("missing Stripe keys should use the test provider, got %s", provider.Name())
	}
	if !strings.Contains(note, "STRIPE_SECRET_KEY") || !strings.Contains(note, "STRIPE_WEBHOOK_SECRET") || !strings.Contains(note, "STRIPE_PRICE_TEAM") {
		t.Fatalf("note should name the missing keys: %q", note)
	}
	unknown, unknownNote := billing.FromOptions(billing.Options{Provider: "paypal"})
	if unknown.Name() != "test" || !strings.Contains(unknownNote, "paypal") {
		t.Fatalf("unknown provider should fall back with a note: %s %q", unknown.Name(), unknownNote)
	}
	// The server exposes the fallback note on the public info and billing page.
	env := hostedTestEnv(t, func(cfg *Config) {
		provider, note := billing.FromOptions(billing.Options{Provider: "stripe"})
		cfg.Billing = provider
		cfg.BillingNote = note
	})
	client := env.client()
	hostedSignup(t, client, "admin@acme.test", "Admin", "Acme Team")
	info := decode[ServerInfo](t, client.must("GET", "/api/health", nil, http.StatusOK))
	if info.BillingProvider != "test" || !info.TestMode || info.BillingNote == "" {
		t.Fatalf("server info should explain the test fallback: %+v", info)
	}
	plans := decode[struct {
		Plans []licensing.Plan `json:"plans"`
		Note  string           `json:"note"`
	}](t, client.must("GET", "/api/plans", nil, http.StatusOK))
	if len(plans.Plans) != 3 || plans.Note == "" {
		t.Fatalf("public plans wrong: %+v", plans)
	}
}

// ---------- Stripe provider through a fake Stripe API ----------

func TestStripeProviderHTTPFlow(t *testing.T) {
	var mu sync.Mutex
	forms := map[string]url.Values{}
	var invoiceCustomer string
	stripeFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer sk_test_fake") {
			http.Error(w, `{"error":{"message":"bad auth"}}`, http.StatusUnauthorized)
			return
		}
		body, _ := io.ReadAll(r.Body)
		form, _ := url.ParseQuery(string(body))
		mu.Lock()
		key := r.Method + " " + r.URL.Path
		forms[key] = form
		if r.Method == "GET" && r.URL.Path == "/v1/invoices" {
			invoiceCustomer = r.URL.Query().Get("customer")
		}
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == "POST" && r.URL.Path == "/v1/checkout/sessions":
			fmt.Fprint(w, `{"id":"cs_live_fake","url":"https://checkout.stripe.com/c/pay/cs_live_fake"}`)
		case r.Method == "POST" && r.URL.Path == "/v1/billing_portal/sessions":
			fmt.Fprint(w, `{"url":"https://billing.stripe.com/p/session/bps_fake"}`)
		case r.Method == "POST" && strings.HasPrefix(r.URL.Path, "/v1/subscriptions/"):
			fmt.Fprint(w, `{"id":"sub_live_1","status":"active","cancel_at_period_end":true}`)
		case r.Method == "GET" && r.URL.Path == "/v1/invoices":
			fmt.Fprintf(w, `{"data":[{"id":"in_live_1","number":"STRIPE-001","amount_paid":1200,"amount_due":1200,"currency":"usd","status":"paid","description":"Team plan","period_start":%d,"period_end":%d,"created":%d,"hosted_invoice_url":"https://invoice.stripe.com/i/in_live_1"}]}`,
				time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix(), time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC).Unix(), time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC).Unix())
		default:
			http.Error(w, `{"error":{"message":"not found"}}`, http.StatusNotFound)
		}
	}))
	defer stripeFake.Close()

	provider, note := billing.FromOptions(billing.Options{
		Provider: "stripe", SecretKey: "sk_test_fake", WebhookSecret: "whsec_fake",
		PricePro: "price_pro", PriceTeam: "price_team", BaseURL: "https://app.kando.test", APIBase: stripeFake.URL,
	})
	if note != "" || provider.Name() != "stripe" {
		t.Fatalf("stripe provider not configured: %s %q", provider.Name(), note)
	}
	env := hostedTestEnv(t, func(cfg *Config) {
		cfg.Billing = provider
		cfg.BillingNote = note
	})
	admin := env.client()
	signupResp := hostedSignup(t, admin, "admin@acme.test", "Admin", "Acme Team")
	wsID := signupResp.Workspace.ID

	// Team is one flat monthly price per workspace, billed as quantity 1.
	co := decode[checkoutResp](t, admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "team"}, http.StatusOK))
	if co.Provider != "stripe" || co.URL != "https://checkout.stripe.com/c/pay/cs_live_fake" {
		t.Fatalf("stripe checkout response wrong: %+v", co)
	}
	mu.Lock()
	teamForm := forms["POST /v1/checkout/sessions"]
	mu.Unlock()
	if teamForm.Get("mode") != "subscription" || teamForm.Get("line_items[0][price]") != "price_team" ||
		teamForm.Get("line_items[0][quantity]") != "1" || teamForm.Has("line_items[0][adjustable_quantity]") ||
		teamForm.Get("metadata[workspace_id]") != wsID || teamForm.Get("metadata[plan]") != "team" ||
		teamForm.Has("metadata[seats]") || teamForm.Has("metadata[user_id]") ||
		teamForm.Get("customer_email") != "admin@acme.test" ||
		teamForm.Get("success_url") != "https://app.kando.test/billing?checkout=success" ||
		teamForm.Get("cancel_url") != "https://app.kando.test/billing?checkout=cancel" ||
		teamForm.Get("subscription_data[metadata][workspace_id]") != wsID {
		t.Fatalf("stripe Team checkout form wrong: %v", teamForm)
	}
	// Pro yearly is one seat for the buying user, billed as quantity 1.
	admin.must("POST", "/api/billing/checkout", map[string]any{"plan": "pro"}, http.StatusOK)
	mu.Lock()
	proForm := forms["POST /v1/checkout/sessions"]
	mu.Unlock()
	if proForm.Get("line_items[0][price]") != "price_pro" || proForm.Get("line_items[0][quantity]") != "1" ||
		proForm.Has("line_items[0][adjustable_quantity]") || proForm.Get("metadata[plan]") != "pro" ||
		proForm.Has("metadata[seats]") || proForm.Get("metadata[workspace_id]") != wsID ||
		proForm.Get("metadata[user_id]") == "" || proForm.Get("subscription_data[metadata][user_id]") == "" {
		t.Fatalf("stripe Pro checkout form wrong: %v", proForm)
	}

	// Portal needs a customer first; after the webhook creates one, it opens.
	admin.must("POST", "/api/billing/portal", nil, http.StatusBadRequest)
	wp := &store.WorkspacePlan{
		WorkspaceID: wsID, Plan: "team", Status: "active", Provider: "stripe",
		CustomerID: "cus_live_1", SubscriptionID: "sub_live_1", UpdatedAt: store.FormatTime(env.clock.Now()),
	}
	if err := env.srv.Store().SaveWorkspacePlan(context.Background(), wp); err != nil {
		t.Fatalf("save plan: %v", err)
	}
	portal := decode[map[string]string](t, admin.must("POST", "/api/billing/portal", nil, http.StatusOK))
	if portal["url"] != "https://billing.stripe.com/p/session/bps_fake" {
		t.Fatalf("portal url wrong: %+v", portal)
	}
	mu.Lock()
	portalForm := forms["POST /v1/billing_portal/sessions"]
	mu.Unlock()
	if portalForm.Get("customer") != "cus_live_1" || portalForm.Get("return_url") != "https://app.kando.test/billing" {
		t.Fatalf("stripe portal form wrong: %v", portalForm)
	}

	// Invoices come from Stripe for paid workspaces.
	overview := billingOf(t, admin)
	if len(overview.Invoices) != 1 || overview.Invoices[0].Number != "STRIPE-001" || overview.Invoices[0].AmountCents != 1200 ||
		overview.Invoices[0].URL != "https://invoice.stripe.com/i/in_live_1" {
		t.Fatalf("stripe invoices wrong: %+v", overview.Invoices)
	}
	mu.Lock()
	cust := invoiceCustomer
	mu.Unlock()
	if cust != "cus_live_1" {
		t.Fatalf("stripe invoices asked for customer %q", cust)
	}

	// Cancel asks Stripe to cancel at period end and records that state.
	admin.must("POST", "/api/billing/cancel", nil, http.StatusOK)
	mu.Lock()
	cancelForm := forms["POST /v1/subscriptions/sub_live_1"]
	mu.Unlock()
	if cancelForm.Get("cancel_at_period_end") != "true" {
		t.Fatalf("stripe cancel form wrong: %v", cancelForm)
	}
	afterCancel := billingOf(t, admin)
	if !afterCancel.Subscription.CancelAtPeriodEnd || afterCancel.Subscription.Status != "active" {
		t.Fatalf("cancel-at-period-end not saved: %+v", afterCancel.Subscription)
	}
	// Test-provider endpoints do not exist while Stripe is the provider.
	admin.must("POST", "/api/billing/test/renew", nil, http.StatusNotFound)
	admin.must("POST", "/api/billing/test/cancel", nil, http.StatusNotFound)
	admin.must("GET", "/api/billing/test/session/anything", nil, http.StatusNotFound)
}

// ---------- owner console access & license keys ----------

func TestOwnerConsoleAccessControl(t *testing.T) {
	env := hostedTestEnv(t, nil)
	owner := env.client()
	hostedSignup(t, owner, "owner@kando.test", "Owner", "Kando HQ")
	alice := env.client()
	aliceAuth := hostedSignup(t, alice, "alice@acme.test", "Alice", "Acme Team")

	// Not signed in: 401.
	anon := env.client()
	anon.must("GET", "/api/owner/overview", nil, http.StatusUnauthorized)

	// A workspace Admin who is not an operator: 403 on every owner endpoint.
	alice.must("GET", "/api/owner/overview", nil, http.StatusForbidden)
	alice.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "closed"}, http.StatusForbidden)
	alice.must("POST", "/api/owner/waitlist/anything/approve", nil, http.StatusForbidden)
	alice.must("POST", "/api/owner/waitlist/anything/decline", nil, http.StatusForbidden)
	alice.must("POST", "/api/owner/waitlist/anything/invite", nil, http.StatusForbidden)
	alice.must("POST", "/api/owner/keys", map[string]any{"customer": "Acme"}, http.StatusForbidden)
	alice.must("POST", "/api/owner/keys/anything/revoke", nil, http.StatusForbidden)
	// The non-operator admin cannot use self-hosted license settings in hosted mode.
	alice.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": "KANDO1.x.y"}, http.StatusForbidden)

	// The operator sees every workspace with plan, active users and status.
	ov := decode[struct {
		Mode       string                   `json:"mode"`
		SignupMode string                   `json:"signupMode"`
		Billing    map[string]any           `json:"billing"`
		Email      map[string]any           `json:"email"`
		Seed       map[string]any           `json:"seed"`
		Totals     map[string]any           `json:"totals"`
		Workspaces []ownerWorkspaceView     `json:"workspaces"`
		Outbox     []store.EmailOutboxEntry `json:"outbox"`
		Keys       []store.LicenseKey       `json:"keys"`
	}](t, owner.must("GET", "/api/owner/overview", nil, http.StatusOK))
	if ov.Mode != ModeHosted || ov.SignupMode != "open" || ov.Billing["provider"] != "test" || ov.Billing["testMode"] != true {
		t.Fatalf("owner overview header wrong: %+v %+v", ov.Mode, ov.Billing)
	}
	if ov.Email["sender"] != "capture" || ov.Seed["usingDevSeed"] != false {
		t.Fatalf("owner overview email/seed wrong: %+v %+v", ov.Email, ov.Seed)
	}
	if len(ov.Workspaces) != 2 || ov.Totals["workspaces"] != float64(2) {
		t.Fatalf("owner should see 2 workspaces: %+v", ov.Workspaces)
	}
	var acme *ownerWorkspaceView
	names := map[string]bool{}
	for i := range ov.Workspaces {
		names[ov.Workspaces[i].Name] = true
		if ov.Workspaces[i].ID == aliceAuth.Workspace.ID {
			acme = &ov.Workspaces[i]
		}
	}
	if !names["Kando HQ"] || !names["Acme Team"] || acme == nil {
		t.Fatalf("owner workspace names wrong: %+v", names)
	}
	if acme.Plan != "free" || acme.PlanName != "Free" || acme.Status != "active" || acme.ActiveUsers != 1 ||
		acme.Limit != 3 || acme.OwnerEmail != "alice@acme.test" || acme.Users != 1 || acme.CreatedAt == "" {
		t.Fatalf("owner workspace view wrong: %+v", *acme)
	}
	// Outbox shows signup emails, and the owner can see its content in test mode.
	foundVerify := false
	for _, entry := range ov.Outbox {
		if entry.ToEmail == "alice@acme.test" && entry.Template == "verify_signup" && strings.Contains(entry.Body, "/verify?token=") {
			foundVerify = true
		}
	}
	if !foundVerify {
		t.Fatalf("owner outbox should contain Alice's verification email")
	}

	// Operator changes the sign-up mode and it is visible in the overview.
	owner.must("PUT", "/api/owner/settings", map[string]string{"signupMode": "waitlist"}, http.StatusOK)
	info := decode[ServerInfo](t, env.client().must("GET", "/api/health", nil, http.StatusOK))
	if info.SignupMode != "waitlist" {
		t.Fatalf("signup mode not changed: %+v", info)
	}

	// A hosted server with no operator list has the owner console closed for everyone.
	envNoOps := hostedTestEnv(t, func(cfg *Config) { cfg.OperatorEmails = nil })
	admin := envNoOps.client()
	hostedSignup(t, admin, "admin@acme.test", "Admin", "Acme Team")
	admin.must("GET", "/api/owner/overview", nil, http.StatusForbidden)
	admin.must("POST", "/api/owner/keys", map[string]any{"customer": "Acme"}, http.StatusForbidden)
}

func TestOwnerLicenseKeysAndSelfHostedOperator(t *testing.T) {
	// Hosted operator issues a key, delivery email goes out, then revokes it.
	env := hostedTestEnv(t, nil)
	owner := env.client()
	hostedSignup(t, owner, "owner@kando.test", "Owner", "Kando HQ")
	owner.must("POST", "/api/owner/keys", map[string]any{"customer": ""}, http.StatusBadRequest)
	owner.must("POST", "/api/owner/keys", map[string]any{"customer": "Acme Ltd", "expires": "31/12/2027"}, http.StatusBadRequest)
	issued := decode[struct {
		Key store.LicenseKey `json:"key"`
	}](t, owner.must("POST", "/api/owner/keys", map[string]any{
		"customer": "Acme Ltd", "email": "buyer@acme.test", "expires": "2027-12-31",
	}, http.StatusCreated))
	key := issued.Key
	if key.ID == "" || key.Status != "active" || key.Seats != 0 || !strings.HasPrefix(key.Key, "KANDO1.") {
		t.Fatalf("issued key wrong: %+v", key)
	}
	info := licensing.Verify(key.Key, env.clock.Now())
	if !info.Valid || info.Customer != "Acme Ltd" || info.Plan != "team" || info.Seats != 0 || info.Expires != "2027-12-31" {
		t.Fatalf("issued key does not verify: %+v", info)
	}
	if env.outboxTemplates()["license_key_delivery"] != 1 {
		t.Fatalf("license key delivery email missing: %+v", env.outboxTemplates())
	}
	for _, msg := range env.capturedEmails() {
		if msg.To == "buyer@acme.test" && strings.Contains(msg.Text, key.Key) && strings.Contains(msg.Text, "Unlimited active users") {
			goto foundDelivery
		}
	}
	t.Fatalf("license key delivery email does not contain the key")
foundDelivery:
	// The buyer's account download lists keys for their email only.
	buyer := env.client()
	hostedSignup(t, buyer, "buyer@acme.test", "Buyer", "Buyer Works")
	mine := decode[struct {
		Keys []store.LicenseKey `json:"keys"`
	}](t, buyer.must("GET", "/api/license/keys", nil, http.StatusOK))
	if len(mine.Keys) != 1 || mine.Keys[0].ID != key.ID {
		t.Fatalf("buyer key download wrong: %+v", mine.Keys)
	}
	other := env.client()
	hostedSignup(t, other, "other@else.test", "Other", "Other Works")
	otherKeys := decode[struct {
		Keys []store.LicenseKey `json:"keys"`
	}](t, other.must("GET", "/api/license/keys", nil, http.StatusOK))
	if len(otherKeys.Keys) != 0 {
		t.Fatalf("other account sees someone else's keys: %+v", otherKeys.Keys)
	}
	// Revoke.
	owner.must("POST", "/api/owner/keys/nope/revoke", nil, http.StatusNotFound)
	rev := decode[struct {
		OK  bool             `json:"ok"`
		Key store.LicenseKey `json:"key"`
	}](t, owner.must("POST", "/api/owner/keys/"+key.ID+"/revoke", nil, http.StatusOK))
	if !rev.OK || rev.Key.Status != "revoked" || rev.Key.RevokedAt == "" {
		t.Fatalf("revoke wrong: %+v", rev)
	}
	ov := decode[struct {
		Keys []store.LicenseKey `json:"keys"`
	}](t, owner.must("GET", "/api/owner/overview", nil, http.StatusOK))
	if len(ov.Keys) != 1 || ov.Keys[0].Status != "revoked" {
		t.Fatalf("owner key list wrong: %+v", ov.Keys)
	}

	// Self-hosted: the Admin is the operator, keys work offline, members are not operators.
	selfEnv := newTestEnv(t, nil)
	admin := selfEnv.client()
	admin.signup("admin@self.test", "Admin")
	selfOv := decode[struct {
		Mode       string               `json:"mode"`
		Workspaces []ownerWorkspaceView `json:"workspaces"`
		Keys       []store.LicenseKey   `json:"keys"`
	}](t, admin.must("GET", "/api/owner/overview", nil, http.StatusOK))
	if selfOv.Mode != ModeSelfHosted || len(selfOv.Workspaces) != 1 || selfOv.Workspaces[0].Plan != "selfhosted" ||
		selfOv.Workspaces[0].Limit != 0 {
		t.Fatalf("self-hosted owner overview should have no user limit: %+v", selfOv)
	}
	selfKey := decode[struct {
		Key store.LicenseKey `json:"key"`
	}](t, admin.must("POST", "/api/owner/keys", map[string]any{
		"customer": "Self Hosted Co", "email": "admin@self.test",
	}, http.StatusCreated))
	selfInfo := licensing.Verify(selfKey.Key.Key, selfEnv.clock.Now())
	if !selfInfo.Valid || selfInfo.Plan != "team" || selfInfo.Seats != 0 || selfInfo.Customer != "Self Hosted Co" {
		t.Fatalf("self-hosted key does not verify: %+v", selfInfo)
	}
	if selfEnv.outboxTemplates()["license_key_delivery"] != 1 {
		t.Fatalf("self-hosted key email missing")
	}
	mineSelf := decode[struct {
		Keys []store.LicenseKey `json:"keys"`
	}](t, admin.must("GET", "/api/license/keys", nil, http.StatusOK))
	if len(mineSelf.Keys) != 1 || mineSelf.Keys[0].ID != selfKey.Key.ID {
		t.Fatalf("self-hosted account key download wrong: %+v", mineSelf.Keys)
	}
	// A normal member is not an operator on a self-hosted server.
	member := selfEnv.client()
	member.signup("member@self.test", "Member")
	member.must("GET", "/api/owner/overview", nil, http.StatusForbidden)
	member.must("POST", "/api/owner/keys", map[string]any{"customer": "Nope"}, http.StatusForbidden)
	// A self-hosted buyer can apply the key in Admin → Server to unlock Team features.
	admin.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": selfKey.Key.Key}, http.StatusOK)
	ent := decode[SyncResponse](t, admin.must("GET", "/api/sync", nil, http.StatusOK)).Entitlements
	if !ent.Licensed || ent.Limit != 0 || ent.Customer != "Self Hosted Co" || !ent.HasFeature("unlimited-users") {
		t.Fatalf("self-hosted key did not unlock Team features: %+v", ent)
	}
	// Hosted admins cannot change license settings on the server.
	envA := hostedTestEnv(t, nil)
	hAdmin := envA.client()
	hostedSignup(t, hAdmin, "admin@acme.test", "Admin", "Acme Team")
	hAdmin.must("PUT", "/api/admin/settings", map[string]any{"licenseKey": selfKey.Key.Key}, http.StatusForbidden)
	hAdmin.must("PUT", "/api/admin/settings", map[string]any{"signupOpen": false}, http.StatusForbidden)
}

// ---------- production signing seed ----------

func TestProductionSeedHandling(t *testing.T) {
	seed, err := licensing.GenerateSeed()
	if err != nil {
		t.Fatalf("GenerateSeed: %v", err)
	}
	if len(seed) < licensing.MinSeedLength || seed == licensing.DevSeed {
		t.Fatalf("generated seed is weak: %q", seed)
	}
	if err := licensing.ValidateSeed(seed); err != nil {
		t.Fatalf("generated seed does not validate: %v", err)
	}
	if err := licensing.ValidateSeed(licensing.DevSeed); err == nil {
		t.Fatalf("the development seed must never validate for production")
	}
	if err := licensing.ValidateSeed("too-short"); err == nil {
		t.Fatalf("a short seed must not validate")
	}

	for _, k := range []string{"KANDO_MODE", "KANDO_PRODUCTION", "KANDO_LICENSE_SEED", "KANDO_OPERATOR_EMAILS", "KANDO_OPERATOR_EMAIL"} {
		t.Setenv(k, "")
	}
	// Hosted mode without a seed refuses to start.
	if _, err := New(Config{DataDir: t.TempDir(), Mode: ModeHosted}); err == nil || !strings.Contains(err.Error(), "KANDO_LICENSE_SEED") {
		t.Fatalf("hosted without seed: err = %v, want refusal naming KANDO_LICENSE_SEED", err)
	}
	// The development seed is refused in hosted mode.
	if _, err := New(Config{DataDir: t.TempDir(), Mode: ModeHosted, LicenseSeed: licensing.DevSeed}); err == nil {
		t.Fatalf("hosted with the dev seed must refuse to start")
	}
	// Production without hosted mode also needs a real seed.
	if _, err := New(Config{DataDir: t.TempDir(), Production: true}); err == nil || !strings.Contains(err.Error(), "KANDO_LICENSE_SEED") {
		t.Fatalf("production without seed: err = %v, want refusal", err)
	}
	// KANDO_PRODUCTION=1 from the environment has the same effect.
	t.Setenv("KANDO_PRODUCTION", "1")
	if _, err := New(Config{DataDir: t.TempDir()}); err == nil {
		t.Fatalf("KANDO_PRODUCTION=1 without seed must refuse to start")
	}
	// A short seed is refused too.
	if _, err := New(Config{DataDir: t.TempDir(), Mode: ModeHosted, LicenseSeed: "short-seed"}); err == nil {
		t.Fatalf("hosted with a short seed must refuse to start")
	}
	// With a real seed hosted mode starts, and signing uses that seed.
	t.Setenv("KANDO_PRODUCTION", "")
	hosted, err := New(Config{DataDir: t.TempDir(), Mode: ModeHosted, LicenseSeed: seed})
	if err != nil {
		t.Fatalf("hosted with a generated seed: %v", err)
	}
	defer hosted.Close()
	if hosted.Mode() != ModeHosted || licensing.UsingDevSeed() {
		t.Fatalf("hosted server should use the configured seed")
	}
	// Keys signed with the generated seed verify; keys signed with the dev seed do not.
	licensing.Configure(seed)
	goodKey, err := licensing.Sign(licensing.Claims{Customer: "Real Co", Plan: "team"})
	if err != nil {
		t.Fatalf("sign with generated seed: %v", err)
	}
	licensing.Configure(licensing.DevSeed)
	devKey, err := licensing.Sign(licensing.Claims{Customer: "Dev Co", Plan: "team"})
	if err != nil {
		t.Fatalf("sign with dev seed: %v", err)
	}
	licensing.Configure(seed)
	if info := licensing.Verify(goodKey, time.Now()); !info.Valid || info.Customer != "Real Co" {
		t.Fatalf("key from the real seed should verify under the real seed: %+v", info)
	}
	if info := licensing.Verify(devKey, time.Now()); info.Valid {
		t.Fatalf("a key signed with the dev seed must not verify under a production seed")
	}
	if info := licensing.Verify(goodKey, time.Now().AddDate(3, 0, 0)); !info.Valid {
		t.Fatalf("a key without expiry should stay valid: %+v", info)
	}
	// KANDO_MODE=hosted and KANDO_LICENSE_SEED from the environment also start.
	t.Setenv("KANDO_MODE", "hosted")
	t.Setenv("KANDO_LICENSE_SEED", seed)
	envHosted, err := New(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("env-driven hosted start: %v", err)
	}
	defer envHosted.Close()
	if !envHosted.IsHosted() || licensing.UsingDevSeed() {
		t.Fatalf("env-driven hosted server wrong")
	}
	// The default stays self-hosted and starts without a seed.
	t.Setenv("KANDO_MODE", "")
	t.Setenv("KANDO_LICENSE_SEED", "")
	self, err := New(Config{DataDir: t.TempDir()})
	if err != nil {
		t.Fatalf("default self-hosted start without seed: %v", err)
	}
	defer self.Close()
	if self.IsHosted() || self.Mode() != ModeSelfHosted {
		t.Fatalf("default mode should be self-hosted")
	}
	licensing.Configure("")
}
