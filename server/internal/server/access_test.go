package server

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"kando/internal/access"
)

func noTailscale(context.Context) access.TailscaleInfo {
	return access.TailscaleInfo{Addresses: []string{}, URLs: []string{}}
}

func TestAdminAccessReportsLANAddressesPortAndQR(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.listenHost = ""
	env.srv.listenPort = 9191
	env.srv.lanIPs = []string{"203.0.113.9", "192.168.1.20", "10.0.0.5"}
	env.srv.tailscaleProbe = noTailscale

	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	view := decode[AdminAccessView](t, admin.must("GET", "/api/admin/access", nil, http.StatusOK))
	if view.Hosted {
		t.Fatal("self-hosted access view says hosted")
	}
	if view.Listen.Port != 9191 || !view.Listen.AllInterfaces || view.Listen.LocalhostOnly {
		t.Fatalf("listen info: %+v", view.Listen)
	}
	if view.Listen.BindAddress != ":9191" || view.Listen.BindCommand != "kando serve --bind 0.0.0.0 --port 9191" {
		t.Fatalf("bind reporting: %+v", view.Listen)
	}
	if len(view.Addresses) != 3 {
		t.Fatalf("addresses = %+v, want 3", view.Addresses)
	}
	if !view.Addresses[0].Private || !view.Addresses[1].Private || view.Addresses[2].Private {
		t.Fatalf("private LAN addresses must come first: %+v", view.Addresses)
	}
	if view.Addresses[0].Label != "Private LAN" || view.Addresses[2].Label != "Other network" {
		t.Fatalf("address labels: %+v", view.Addresses)
	}
	for _, address := range view.Addresses {
		if address.Port != 9191 || !strings.HasSuffix(address.URL, ":9191") {
			t.Fatalf("address does not use actual port: %+v", address)
		}
		if !address.Reachable {
			t.Fatalf("address should be reachable: %+v", address)
		}
		if !strings.HasPrefix(address.QR, "data:image/png;base64,") {
			t.Fatalf("reachable address has no server QR code: %+v", address)
		}
	}
	if view.Remote.Status != "off" || view.Remote.Enabled || view.Remote.HTTPSBaseURL {
		t.Fatalf("remote access should be off by default: %+v", view.Remote)
	}
	if view.Remote.Summary != "" {
		t.Fatalf("remote summary should be empty while remote access is off: %q", view.Remote.Summary)
	}
	if view.Remote.Tailscale.CLIFound {
		t.Fatalf("tailscale should report missing CLI: %+v", view.Remote.Tailscale)
	}
	if !strings.Contains(view.FirewallNote, "Windows") || !strings.Contains(view.FirewallNote, "macOS") || !strings.Contains(view.FirewallNote, "Linux") {
		t.Fatalf("firewall note should mention Windows, macOS and Linux: %q", view.FirewallNote)
	}

	// A non-admin account cannot read the access panel.
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	member := env.client()
	member.login("bob@example.com", "password123")
	member.must("GET", "/api/admin/access", nil, http.StatusForbidden)
}

func TestAdminAccessLocalhostOnlyWarning(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.listenHost = "127.0.0.1"
	env.srv.listenPort = 9192
	env.srv.lanIPs = []string{"192.168.1.20"}
	env.srv.tailscaleProbe = noTailscale

	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	view := decode[AdminAccessView](t, admin.must("GET", "/api/admin/access", nil, http.StatusOK))
	if !view.Listen.LocalhostOnly || view.Listen.AllInterfaces {
		t.Fatalf("localhost-only listen info: %+v", view.Listen)
	}
	if view.Listen.BindAddress != "127.0.0.1:9192" {
		t.Fatalf("bind address = %q", view.Listen.BindAddress)
	}
	if !strings.Contains(view.Listen.Hint, "--bind 0.0.0.0") || !strings.Contains(view.Listen.Hint, "9192") {
		t.Fatalf("localhost hint = %q", view.Listen.Hint)
	}
	if len(view.Addresses) != 1 {
		t.Fatalf("localhost-only should still list detected addresses: %+v", view.Addresses)
	}
	address := view.Addresses[0]
	if address.URL != "http://192.168.1.20:9192" || address.Reachable || address.QR != "" {
		t.Fatalf("localhost-only address = %+v", address)
	}

	// The setup wizard hides unreachable LAN addresses and shows the bind hint.
	status := decode[SetupStatus](t, admin.must("GET", "/api/setup", nil, http.StatusOK))
	if !status.BoundLocalOnly || status.ListenPort != 9192 {
		t.Fatalf("setup localhost state: %+v", status)
	}
	if len(status.LanURLs) != 0 {
		t.Fatalf("setup lan urls should be empty when bound to localhost: %+v", status.LanURLs)
	}
	if status.BindCommand != "kando serve --bind 0.0.0.0 --port 9192" {
		t.Fatalf("setup bind command = %q", status.BindCommand)
	}
}

func TestAdminAccessTailscaleAndHTTPSBaseURL(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.listenHost = "127.0.0.1"
	env.srv.listenPort = 9193
	env.srv.baseURL = "https://kando.example.com"
	env.srv.tailscaleProbe = func(context.Context) access.TailscaleInfo {
		return access.TailscaleInfo{
			CLIFound:  true,
			Connected: true,
			Addresses: []string{"100.101.102.103"},
			DNSName:   "kando.tailnet.ts.net",
		}
	}

	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	view := decode[AdminAccessView](t, admin.must("GET", "/api/admin/access", nil, http.StatusOK))
	if view.Remote.Status != "configured" || !view.Remote.Enabled || !view.Remote.HTTPSBaseURL {
		t.Fatalf("HTTPS base URL should configure remote access status: %+v", view.Remote)
	}
	if view.CurrentURL != "https://kando.example.com" || view.Remote.BaseURL != "https://kando.example.com" {
		t.Fatalf("base URL reporting: current=%q remote=%q", view.CurrentURL, view.Remote.BaseURL)
	}
	ts := view.Remote.Tailscale
	if !ts.CLIFound || !ts.Connected || ts.DNSName != "kando.tailnet.ts.net" {
		t.Fatalf("tailscale info: %+v", ts)
	}
	if len(ts.URLs) != 1 || ts.URLs[0] != "http://100.101.102.103:9193" {
		t.Fatalf("tailscale URLs = %+v", ts.URLs)
	}
	if ts.HTTPSURL != "https://kando.tailnet.ts.net" || ts.MagicDNSURL != "http://kando.tailnet.ts.net:9193" {
		t.Fatalf("tailscale HTTPS/MagicDNS URLs: %+v", ts)
	}
}

func TestAdminAccessHostedIsForbidden(t *testing.T) {
	env := hostedTestEnv(t, nil)
	client := env.client()
	hostedSignup(t, client, "ada@acme.test", "Ada Admin", "Acme Studio")
	client.must("GET", "/api/admin/access", nil, http.StatusForbidden)
}
