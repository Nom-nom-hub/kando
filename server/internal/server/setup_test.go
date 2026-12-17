package server

import (
	"context"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestFirstRunSetupWizardFlow(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.lanIPs = []string{"192.168.1.20"}
	parsed, err := url.Parse(env.http.URL)
	if err != nil {
		t.Fatalf("parse test url: %v", err)
	}
	port := parsed.Port()

	// A fresh server asks the web app to show the setup wizard.
	anon := env.client()
	status := decode[SetupStatus](t, anon.must("GET", "/api/setup", nil, http.StatusOK))
	if status.Hosted || !status.NeedsSetup || status.SetupComplete {
		t.Fatalf("fresh setup status: %+v", status)
	}
	if status.Authenticated || status.IsAdmin {
		t.Fatalf("fresh setup should be signed out: %+v", status)
	}
	if status.ServerURL != env.http.URL {
		t.Fatalf("server url = %q, want %q", status.ServerURL, env.http.URL)
	}
	if len(status.LanURLs) != 1 || status.LanURLs[0] != "http://192.168.1.20:"+port {
		t.Fatalf("lan urls = %v, want port %s", status.LanURLs, port)
	}
	health := decode[ServerInfo](t, anon.must("GET", "/api/health", nil, http.StatusOK))
	if health.SetupComplete || !health.NeedsSetup || health.ServerURL != env.http.URL {
		t.Fatalf("fresh health: %+v", health)
	}
	if len(health.LanURLs) != 1 {
		t.Fatalf("health lan urls: %v", health.LanURLs)
	}

	// Setup changes need an Admin.
	anon.must("PUT", "/api/setup", map[string]any{"serverName": "Nope"}, http.StatusUnauthorized)

	// The first account becomes Admin and starts the wizard in "pending" state.
	admin := env.client()
	created := admin.signup("alice@example.com", "Alice Admin")
	if created.Role != "Admin" || created.Server.SetupComplete {
		t.Fatalf("first signup: %+v", created)
	}
	health = decode[ServerInfo](t, anon.must("GET", "/api/health", nil, http.StatusOK))
	if health.NeedsSetup {
		t.Fatalf("needsSetup should be false after signup: %+v", health)
	}
	if health.SetupComplete {
		t.Fatalf("setup should stay pending until the wizard finishes: %+v", health)
	}
	status = decode[SetupStatus](t, admin.must("GET", "/api/setup", nil, http.StatusOK))
	if status.NeedsSetup || status.SetupComplete || !status.Authenticated || !status.IsAdmin {
		t.Fatalf("pending setup status: %+v", status)
	}

	// A non-admin account cannot finish setup.
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	member := env.client()
	member.login("bob@example.com", "password123")
	member.must("PUT", "/api/setup", map[string]any{"complete": true}, http.StatusForbidden)

	// Step 2: server name and invite-only sign-up.
	admin.must("PUT", "/api/setup", map[string]any{"serverName": "   "}, http.StatusBadRequest)
	admin.must("PUT", "/api/setup", map[string]any{"serverName": strings.Repeat("x", 81)}, http.StatusBadRequest)
	status = decode[SetupStatus](t, admin.must("PUT", "/api/setup", map[string]any{
		"serverName": "Acme Studio",
		"signupOpen": false,
	}, http.StatusOK))
	if status.ServerName != "Acme Studio" || status.SignupOpen || status.SetupComplete {
		t.Fatalf("after details: %+v", status)
	}
	closed := env.client()
	closed.must("POST", "/api/auth/signup", map[string]string{
		"email": "carol@example.com", "displayName": "Carol", "password": "password123",
	}, http.StatusForbidden)

	// Invite links still work while sign-up is invite-only.
	inv := decode[struct {
		Invite adminInviteView `json:"invite"`
	}](t, admin.must("POST", "/api/admin/invites", map[string]string{"role": "Member"}, http.StatusCreated))
	invited := env.client()
	res := decode[authResponse](t, invited.must("POST", "/api/invites/"+inv.Invite.Token+"/accept", map[string]string{
		"email": "carol@example.com", "displayName": "Carol", "password": "password123",
	}, http.StatusCreated))
	if res.Role != "Member" {
		t.Fatalf("invite join: %+v", res)
	}

	// Step 3: finish setup. Health, sync and the wizard agree it is done.
	status = decode[SetupStatus](t, admin.must("PUT", "/api/setup", map[string]any{"complete": true}, http.StatusOK))
	if !status.SetupComplete || status.NeedsSetup || status.ServerName != "Acme Studio" || status.SignupOpen {
		t.Fatalf("after complete: %+v", status)
	}
	if len(status.LanURLs) != 1 {
		t.Fatalf("setup status should keep the share address: %+v", status)
	}
	health = decode[ServerInfo](t, anon.must("GET", "/api/health", nil, http.StatusOK))
	if !health.SetupComplete || health.Name != "Acme Studio" || health.SignupOpen {
		t.Fatalf("health after complete: %+v", health)
	}
	syncRes := admin.sync()
	if !syncRes.Server.SetupComplete || syncRes.Server.Name != "Acme Studio" || syncRes.Server.ServerURL != env.http.URL {
		t.Fatalf("sync after complete: %+v", syncRes.Server)
	}

	// Admin overview carries the same share addresses for Get your team in.
	ov := decode[adminOverview](t, admin.must("GET", "/api/admin/overview", nil, http.StatusOK))
	if ov.Server.ServerURL != env.http.URL || len(ov.Server.LanURLs) != 1 {
		t.Fatalf("admin overview addresses: %+v", ov.Server)
	}
	if !ov.Server.SetupComplete {
		t.Fatalf("admin overview setup state: %+v", ov.Server)
	}
}

func TestLegacyServerWithAccountsSkipsSetupWizard(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	// Simulate a server from before the setup wizard: accounts exist, no marker.
	if err := env.srv.Store().SetSetting(context.Background(), settingSetupComplete, ""); err != nil {
		t.Fatalf("clear marker: %v", err)
	}
	status := decode[SetupStatus](t, env.client().must("GET", "/api/setup", nil, http.StatusOK))
	if !status.SetupComplete || status.NeedsSetup {
		t.Fatalf("legacy setup status: %+v", status)
	}
}

func TestSetupShareAddresses(t *testing.T) {
	// KANDO_BASE_URL wins and no LAN URL is offered.
	t.Setenv("KANDO_MODE", "")
	t.Setenv("KANDO_PRODUCTION", "")
	t.Setenv("KANDO_LICENSE_SEED", "")
	t.Setenv("KANDO_BASE_URL", "https://boards.example.com")
	t.Setenv("KANDO_OPERATOR_EMAILS", "")
	t.Setenv("KANDO_OPERATOR_EMAIL", "")
	cfg := Config{DataDir: t.TempDir(), Version: "test", LANIPs: []string{"10.0.0.5"}}
	srv, err := New(cfg)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer srv.Close()
	req, _ := http.NewRequest("GET", "http://localhost:8080/api/setup", nil)
	req.Host = "localhost:8080"
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	body := rec.Body.String()
	if !strings.Contains(body, `"serverUrl":"https://boards.example.com"`) {
		t.Fatalf("base url missing: %s", body)
	}
	if !strings.Contains(body, `"lanUrls":[]`) {
		t.Fatalf("base url should hide lan urls: %s", body)
	}

	// Without KANDO_BASE_URL the request host and LAN addresses are shown.
	t.Setenv("KANDO_BASE_URL", "")
	dir := t.TempDir()
	srv2, err := New(Config{DataDir: dir, Version: "test", LANIPs: []string{"10.0.0.5"}})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	defer srv2.Close()
	req2, _ := http.NewRequest("GET", "http://kando.local:9090/api/setup", nil)
	req2.Host = "kando.local:9090"
	rec2 := httptest.NewRecorder()
	srv2.Handler().ServeHTTP(rec2, req2)
	body2 := rec2.Body.String()
	if !strings.Contains(body2, `"serverUrl":"http://kando.local:9090"`) {
		t.Fatalf("request url missing: %s", body2)
	}
	if !strings.Contains(body2, `"lanUrls":["http://10.0.0.5:9090"]`) {
		t.Fatalf("lan url missing: %s", body2)
	}
}

func TestHostedModeDoesNotUseSetupWizard(t *testing.T) {
	env := hostedTestEnv(t, nil)
	status := decode[SetupStatus](t, env.client().must("GET", "/api/setup", nil, http.StatusOK))
	if !status.Hosted || !status.SetupComplete || status.NeedsSetup {
		t.Fatalf("hosted setup status: %+v", status)
	}
	if strings.Contains(status.ServerURL, "localhost") {
		t.Fatalf("hosted status should use the base url: %+v", status)
	}
	admin := env.client()
	hostedSignup(t, admin, "alice@acme.test", "Alice Admin", "Acme")
	admin.must("PUT", "/api/setup", map[string]any{"complete": true}, http.StatusForbidden)
	health := decode[ServerInfo](t, env.client().must("GET", "/api/health", nil, http.StatusOK))
	if !health.SetupComplete {
		t.Fatalf("hosted health should report setup complete: %+v", health)
	}
}
