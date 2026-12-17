package access

import (
	"context"
	"encoding/base64"
	"errors"
	"image/png"
	"strings"
	"testing"
)

func TestResolveBindFlagAndEnv(t *testing.T) {
	cases := []struct {
		name    string
		flag    string
		env     string
		want    string
		wantErr bool
	}{
		{name: "default all interfaces", want: ""},
		{name: "star means all interfaces", flag: "*", want: ""},
		{name: "flag wins over env", flag: "127.0.0.1", env: "0.0.0.0", want: "127.0.0.1"},
		{name: "env fallback", env: "0.0.0.0", want: "0.0.0.0"},
		{name: "localhost maps to loopback", env: "localhost", want: "127.0.0.1"},
		{name: "host port form", flag: "192.168.1.5:8080", want: "192.168.1.5"},
		{name: "ipv6 loopback", env: "::1", want: "::1"},
		{name: "invalid bind", flag: "not-an-address", wantErr: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ResolveBind(tc.flag, tc.env)
			if tc.wantErr {
				if err == nil {
					t.Fatalf("ResolveBind(%q, %q) = %q, want error", tc.flag, tc.env, got)
				}
				return
			}
			if err != nil {
				t.Fatalf("ResolveBind(%q, %q): %v", tc.flag, tc.env, err)
			}
			if got != tc.want {
				t.Fatalf("ResolveBind(%q, %q) = %q, want %q", tc.flag, tc.env, got, tc.want)
			}
		})
	}
	if !IsLoopbackHost("127.0.0.1") || !IsLoopbackHost("localhost") || !IsLoopbackHost("::1") {
		t.Fatal("loopback hosts were not detected")
	}
	if IsLoopbackHost("") || IsLoopbackHost("192.168.1.5") {
		t.Fatal("non-loopback host was treated as loopback")
	}
}

func TestBuildListenInfo(t *testing.T) {
	all := BuildListenInfo("", 9090)
	if !all.AllInterfaces || all.LocalhostOnly {
		t.Fatalf("all interfaces flags: %+v", all)
	}
	if all.Port != 9090 || all.BindAddress != ":9090" || all.LoopbackURL != "http://localhost:9090" {
		t.Fatalf("actual port not reported: %+v", all)
	}
	if all.BindCommand != "kando serve --bind 0.0.0.0 --port 9090" {
		t.Fatalf("bind command = %q", all.BindCommand)
	}
	if all.Hint != "" {
		t.Fatalf("all interfaces should have no localhost hint: %q", all.Hint)
	}

	local := BuildListenInfo("127.0.0.1", 9191)
	if !local.LocalhostOnly || local.AllInterfaces {
		t.Fatalf("localhost flags: %+v", local)
	}
	if local.Port != 9191 || local.BindAddress != "127.0.0.1:9191" {
		t.Fatalf("localhost bind reporting: %+v", local)
	}
	if !strings.Contains(local.Hint, "--bind 0.0.0.0") || !strings.Contains(local.Hint, "9191") {
		t.Fatalf("localhost hint = %q", local.Hint)
	}
	if local.BindCommand != "kando serve --bind 0.0.0.0 --port 9191" {
		t.Fatalf("localhost bind command = %q", local.BindCommand)
	}

	lan := BuildListenInfo("192.168.1.50", 9090)
	if lan.AllInterfaces || lan.LocalhostOnly || lan.DisplayHost != "192.168.1.50" {
		t.Fatalf("lan bind info: %+v", lan)
	}
	if lan.BindAddress != "192.168.1.50:9090" {
		t.Fatalf("lan bind address = %q", lan.BindAddress)
	}
}

func pngSizeFromDataURL(t *testing.T, dataURL string) (int, int) {
	t.Helper()
	if !strings.HasPrefix(dataURL, "data:image/png;base64,") {
		t.Fatalf("QR is not a PNG data URL: %.40q", dataURL)
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(dataURL, "data:image/png;base64,"))
	if err != nil {
		t.Fatalf("decode QR base64: %v", err)
	}
	img, err := png.DecodeConfig(strings.NewReader(string(raw)))
	if err != nil {
		t.Fatalf("decode QR PNG: %v", err)
	}
	return img.Width, img.Height
}

func TestAddressesFromEntries(t *testing.T) {
	entries := []InterfaceEntry{
		{Interface: "lo", IP: "127.0.0.1"},
		{Interface: "eth0", IP: "169.254.10.20"},
		{Interface: "tailscale0", IP: "100.64.1.2"},
		{Interface: "wlan0", IP: "192.168.1.20"},
		{Interface: "eth0", IP: "10.0.0.5"},
		{Interface: "eth0", IP: "203.0.113.9"},
		{Interface: "wlan0", IP: "192.168.1.20"},
	}
	addresses := AddressesFromEntries(entries, 9191, "")
	if len(addresses) != 3 {
		t.Fatalf("addresses = %+v, want 3 usable addresses", addresses)
	}
	if !addresses[0].Private || !addresses[1].Private {
		t.Fatalf("private LAN addresses should come first: %+v", addresses)
	}
	if addresses[2].Private {
		t.Fatalf("public address should come last: %+v", addresses)
	}
	if addresses[0].Label != "Private LAN" || addresses[2].Label != "Other network" {
		t.Fatalf("labels: %+v", addresses)
	}
	for _, address := range addresses {
		if address.Port != 9191 || !strings.HasSuffix(address.URL, ":9191") {
			t.Fatalf("address does not use actual port 9191: %+v", address)
		}
		if !address.Reachable {
			t.Fatalf("address should be reachable on all interfaces: %+v", address)
		}
	}
	withQR := AttachQR(addresses)
	for _, address := range withQR {
		width, height := pngSizeFromDataURL(t, address.QR)
		if width != QRSize || height != QRSize {
			t.Fatalf("QR size = %dx%d, want %dx%d", width, height, QRSize, QRSize)
		}
	}
}

func TestAddressesLocalhostOnlyAndSpecificBind(t *testing.T) {
	entries := []InterfaceEntry{
		{Interface: "wlan0", IP: "192.168.1.20"},
		{Interface: "eth0", IP: "10.0.0.5"},
		{Interface: "eth0", IP: "203.0.113.9"},
	}
	localOnly := AttachQR(AddressesFromEntries(entries, 9191, "127.0.0.1"))
	if len(localOnly) != 3 {
		t.Fatalf("localhost-only should still list addresses: %+v", localOnly)
	}
	for _, address := range localOnly {
		if address.Reachable {
			t.Fatalf("address must not be reachable when bound to localhost: %+v", address)
		}
		if address.QR != "" {
			t.Fatalf("unreachable address should not get a QR code: %+v", address)
		}
	}

	specific := AddressesFromEntries(entries, 9191, "192.168.1.20")
	reachable := map[string]bool{}
	for _, address := range specific {
		reachable[address.IP] = address.Reachable
	}
	if !reachable["192.168.1.20"] || reachable["10.0.0.5"] || reachable["203.0.113.9"] {
		t.Fatalf("specific bind reachability = %+v", reachable)
	}
}

func TestDetectAddressesUsesActualPort(t *testing.T) {
	addresses := DetectAddresses(9321, "")
	for _, address := range addresses {
		if !strings.HasSuffix(address.URL, ":9321") || address.Port != 9321 {
			t.Fatalf("detected address does not use actual port: %+v", address)
		}
		if strings.HasPrefix(address.IP, "127.") || strings.HasPrefix(address.IP, "169.254.") || strings.HasPrefix(address.IP, "100.64.") {
			t.Fatalf("unexpected address in LAN list: %+v", address)
		}
	}
}

func TestQRDataURL(t *testing.T) {
	first, err := QRDataURL("http://192.168.1.20:9191")
	if err != nil {
		t.Fatalf("QRDataURL: %v", err)
	}
	width, height := pngSizeFromDataURL(t, first)
	if width != QRSize || height != QRSize {
		t.Fatalf("QR size = %dx%d", width, height)
	}
	second, err := QRDataURL("http://10.0.0.5:9191")
	if err != nil {
		t.Fatalf("QRDataURL second: %v", err)
	}
	if first == second {
		t.Fatal("different addresses should produce different QR codes")
	}
	if _, err := QRDataURL("   "); err == nil {
		t.Fatal("empty QR content should fail")
	}
}

func TestTailscaleProbe(t *testing.T) {
	missing := ProbeTailscale(context.Background(), func(string) (string, error) {
		return "", errors.New("not found")
	}, nil)
	if missing.CLIFound || missing.Connected {
		t.Fatalf("missing CLI: %+v", missing)
	}

	statusJSON := `{"BackendState":"Running","Self":{"DNSName":"kando.tailnet.ts.net.","TailscaleIPs":["100.101.102.103","fd7a:115c:a1e0::1"]}}`
	found := ProbeTailscale(
		context.Background(),
		func(string) (string, error) { return "/usr/bin/tailscale", nil },
		func(_ context.Context, name string, args ...string) ([]byte, error) {
			if name != "tailscale" || len(args) == 0 || args[0] != "status" {
				return nil, errors.New("unexpected command")
			}
			return []byte(statusJSON), nil
		},
	)
	if !found.CLIFound || !found.Connected {
		t.Fatalf("tailscale status: %+v", found)
	}
	if len(found.Addresses) != 1 || found.Addresses[0] != "100.101.102.103" {
		t.Fatalf("tailscale addresses: %+v", found.Addresses)
	}
	if found.DNSName != "kando.tailnet.ts.net" {
		t.Fatalf("tailscale DNS name = %q", found.DNSName)
	}
	withURLs := WithTailscaleURLs(found, 9191)
	if len(withURLs.URLs) != 1 || withURLs.URLs[0] != "http://100.101.102.103:9191" {
		t.Fatalf("tailscale URLs = %+v", withURLs.URLs)
	}
	if withURLs.HTTPSURL != "https://kando.tailnet.ts.net" {
		t.Fatalf("tailscale HTTPS URL = %q", withURLs.HTTPSURL)
	}
	if withURLs.MagicDNSURL != "http://kando.tailnet.ts.net:9191" {
		t.Fatalf("tailscale MagicDNS URL = %q", withURLs.MagicDNSURL)
	}

	fallback := ProbeTailscale(
		context.Background(),
		func(string) (string, error) { return "/usr/bin/tailscale", nil },
		func(_ context.Context, _ string, args ...string) ([]byte, error) {
			if len(args) > 0 && args[0] == "ip" {
				return []byte("100.64.0.9\n"), nil
			}
			return nil, errors.New("not running")
		},
	)
	if !fallback.Connected || len(fallback.Addresses) != 1 || fallback.Addresses[0] != "100.64.0.9" {
		t.Fatalf("tailscale ip fallback: %+v", fallback)
	}

	offline := ProbeTailscale(
		context.Background(),
		func(string) (string, error) { return "/usr/bin/tailscale", nil },
		func(_ context.Context, _ string, _ ...string) ([]byte, error) {
			return nil, errors.New("not running")
		},
	)
	if !offline.CLIFound || offline.Connected || offline.Error == "" {
		t.Fatalf("offline tailscale: %+v", offline)
	}
}
