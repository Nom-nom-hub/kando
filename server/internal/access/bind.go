// Package access holds the network helpers for self-hosted Kando: bind
// settings, local network address detection, server-side QR codes and
// Tailscale detection. It never changes firewall or router settings.
package access

import (
	"fmt"
	"net"
	"strconv"
	"strings"
)

// BindEnv is the environment variable that sets the listen host.
const BindEnv = "KANDO_BIND"

// DefaultDNSName is only used in help text and never resolved by this package.
const DefaultDNSName = "your-computer.your-tailnet.ts.net"

// NormalizeBindHost validates a bind host. An empty value or "*" means all
// network interfaces. "localhost" becomes 127.0.0.1.
func NormalizeBindHost(raw string) (string, error) {
	v := strings.TrimSpace(raw)
	if v == "" || v == "*" {
		return "", nil
	}
	if strings.EqualFold(v, "localhost") {
		return "127.0.0.1", nil
	}
	// Accept a host:port form too, but bind only to the host part.
	if host, _, err := net.SplitHostPort(v); err == nil && host != "" {
		v = host
	}
	ip := net.ParseIP(v)
	if ip == nil {
		return "", fmt.Errorf("invalid bind address %q. Use 0.0.0.0 for all network interfaces or 127.0.0.1 for this computer only.", raw)
	}
	if ip4 := ip.To4(); ip4 != nil {
		return ip4.String(), nil
	}
	return ip.String(), nil
}

// ResolveBind picks the flag value first, then the environment value, and
// returns a normalized listen host.
func ResolveBind(flagValue, envValue string) (string, error) {
	raw := flagValue
	if strings.TrimSpace(raw) == "" {
		raw = envValue
	}
	return NormalizeBindHost(raw)
}

// IsLoopbackHost reports whether host only accepts local connections.
func IsLoopbackHost(host string) bool {
	h := strings.TrimSpace(host)
	if strings.EqualFold(h, "localhost") {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

// IsAllInterfacesHost reports whether host listens on every interface.
func IsAllInterfacesHost(host string) bool {
	h := strings.TrimSpace(host)
	return h == "" || h == "0.0.0.0" || h == "::"
}

// ListenAddr builds the address passed to net.Listen.
func ListenAddr(host, port string) string {
	h := strings.TrimSpace(host)
	if h == "" {
		return ":" + port
	}
	return net.JoinHostPort(h, port)
}

// ListenInfo describes the address and port Kando is actually listening on.
type ListenInfo struct {
	Host           string `json:"host"`
	DisplayHost    string `json:"displayHost"`
	Port           int    `json:"port"`
	BindAddress    string `json:"bindAddress"`
	LocalhostOnly  bool   `json:"localhostOnly"`
	AllInterfaces  bool   `json:"allInterfaces"`
	LoopbackURL    string `json:"loopbackUrl"`
	BindCommand    string `json:"bindCommand"`
	EnvHint        string `json:"envHint"`
	WindowsEnvHint string `json:"windowsEnvHint"`
	Hint           string `json:"hint,omitempty"`
}

// BuildListenInfo reports the bound host and actual port in plain words.
func BuildListenInfo(host string, port int) ListenInfo {
	h := strings.TrimSpace(host)
	if strings.EqualFold(h, "localhost") {
		h = "127.0.0.1"
	}
	all := IsAllInterfacesHost(h)
	localOnly := IsLoopbackHost(h)
	display := h
	if all {
		display = "All network interfaces"
	} else if localOnly {
		display = h + " (this computer only)"
	}
	portText := strconv.Itoa(port)
	bindAddress := ListenAddr(h, portText)
	loopHost := "localhost"
	if localOnly && h != "" {
		loopHost = h
	}
	loopbackURL := "http://" + net.JoinHostPort(loopHost, portText)
	info := ListenInfo{
		Host:           h,
		DisplayHost:    display,
		Port:           port,
		BindAddress:    bindAddress,
		LocalhostOnly:  localOnly,
		AllInterfaces:  all,
		LoopbackURL:    loopbackURL,
		BindCommand:    fmt.Sprintf("kando serve --bind 0.0.0.0 --port %s", portText),
		EnvHint:        "KANDO_BIND=0.0.0.0",
		WindowsEnvHint: `$env:KANDO_BIND="0.0.0.0"; kando serve`,
	}
	if localOnly {
		info.Hint = fmt.Sprintf(
			"Kando is bound to %s, so only this computer can connect. To let other devices on your Wi-Fi reach it, stop Kando and start it again with: kando serve --bind 0.0.0.0 --port %s (or set KANDO_BIND=0.0.0.0).",
			h, portText,
		)
	}
	return info
}
