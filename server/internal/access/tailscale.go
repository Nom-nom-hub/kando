package access

import (
	"context"
	"encoding/json"
	"net"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

// TailscaleInfo reports what the optional Tailscale CLI knows on this server.
type TailscaleInfo struct {
	CLIFound    bool     `json:"cliFound"`
	Connected   bool     `json:"connected"`
	Addresses   []string `json:"addresses"`
	DNSName     string   `json:"dnsName,omitempty"`
	URLs        []string `json:"urls"`
	MagicDNSURL string   `json:"magicDnsUrl,omitempty"`
	HTTPSURL    string   `json:"httpsUrl,omitempty"`
	Error       string   `json:"error,omitempty"`
}

// CommandRunner runs a command and returns its standard output.
type CommandRunner func(ctx context.Context, name string, args ...string) ([]byte, error)

func execRunner(ctx context.Context, name string, args ...string) ([]byte, error) {
	return exec.CommandContext(ctx, name, args...).Output()
}

func appendUnique(values []string, value string) []string {
	for _, existing := range values {
		if existing == value {
			return values
		}
	}
	return append(values, value)
}

func parseTailscaleIPv4(raw string) string {
	ip := net.ParseIP(strings.TrimSpace(raw))
	if ip == nil {
		return ""
	}
	ip4 := ip.To4()
	if ip4 == nil || ip4.IsLoopback() || ip4.IsUnspecified() || ip4.IsLinkLocalUnicast() || ip4.IsMulticast() {
		return ""
	}
	// Tailscale addresses normally live in 100.64.0.0/10. Accept any other
	// non-special IPv4 the CLI reports too.
	return ip4.String()
}

// ProbeTailscale detects Tailscale through an injected command layer so tests
// never need a real tailnet.
func ProbeTailscale(ctx context.Context, lookPath func(string) (string, error), run CommandRunner) TailscaleInfo {
	info := TailscaleInfo{Addresses: []string{}, URLs: []string{}}
	if lookPath == nil || run == nil {
		return info
	}
	if _, err := lookPath("tailscale"); err != nil {
		return info
	}
	info.CLIFound = true
	probeCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	statusOut, statusErr := run(probeCtx, "tailscale", "status", "--json")
	if statusErr == nil {
		var status struct {
			BackendState string `json:"BackendState"`
			Self         struct {
				DNSName      string   `json:"DNSName"`
				TailscaleIPs []string `json:"TailscaleIPs"`
			} `json:"Self"`
		}
		if json.Unmarshal(statusOut, &status) == nil {
			for _, raw := range status.Self.TailscaleIPs {
				if ip := parseTailscaleIPv4(raw); ip != "" {
					info.Addresses = appendUnique(info.Addresses, ip)
				}
			}
			info.DNSName = strings.TrimSuffix(strings.TrimSpace(status.Self.DNSName), ".")
		}
	}

	if len(info.Addresses) == 0 {
		ipOut, ipErr := run(probeCtx, "tailscale", "ip", "-4")
		if ipErr == nil {
			for _, line := range strings.Split(string(ipOut), "\n") {
				if ip := parseTailscaleIPv4(line); ip != "" {
					info.Addresses = appendUnique(info.Addresses, ip)
				}
			}
		}
	}

	if len(info.Addresses) > 0 || info.DNSName != "" {
		info.Connected = true
	} else if info.CLIFound {
		info.Error = "Tailscale is installed but not connected yet."
	}
	return info
}

// DetectTailscale checks the real Tailscale CLI. It returns CLIFound=false
// when Tailscale is not installed.
func DetectTailscale(ctx context.Context) TailscaleInfo {
	return ProbeTailscale(ctx, exec.LookPath, execRunner)
}

// WithTailscaleURLs fills in copyable addresses for the actual Kando port.
func WithTailscaleURLs(info TailscaleInfo, port int) TailscaleInfo {
	if info.Addresses == nil {
		info.Addresses = []string{}
	}
	info.URLs = make([]string, 0, len(info.Addresses))
	portText := strconv.Itoa(port)
	for _, address := range info.Addresses {
		info.URLs = append(info.URLs, "http://"+net.JoinHostPort(address, portText))
	}
	info.MagicDNSURL = ""
	info.HTTPSURL = ""
	if info.DNSName != "" {
		info.MagicDNSURL = "http://" + net.JoinHostPort(info.DNSName, portText)
		info.HTTPSURL = "https://" + info.DNSName
	}
	return info
}
