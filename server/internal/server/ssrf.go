package server

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// isPublicIP reports whether an IP is a normal internet address. Loopback,
// private, link-local, multicast, unspecified and carrier-grade NAT ranges are
// rejected so outbound webhooks cannot reach internal services.
func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip4 := ip.To4(); ip4 != nil {
		if ip4.IsLoopback() || ip4.IsPrivate() || ip4.IsLinkLocalUnicast() || ip4.IsLinkLocalMulticast() || ip4.IsMulticast() || ip4.IsUnspecified() {
			return false
		}
		if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
			return false
		}
		if ip4[0] == 0 || (ip4[0] == 192 && ip4[1] == 0 && ip4[2] == 0) {
			return false
		}
		if ip4[0] == 198 && (ip4[1] == 18 || ip4[1] == 19) {
			return false
		}
		if ip4[0] >= 240 {
			return false
		}
		return true
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return false
	}
	return true
}

var blockedHostSuffixes = []string{".localhost", ".local", ".internal", ".home.arpa"}

// validateOutboundURL checks an admin-configured outbound URL (webhook or
// Slack incoming webhook). It refuses non-HTTP schemes and, unless
// allowPrivate is set (tests only), internal or unresolvable hosts.
func validateOutboundURL(raw string, allowPrivate bool) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errors.New("Enter a URL.")
	}
	if len(raw) > 2048 {
		return "", errors.New("That URL is too long.")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", errors.New("That URL is not valid.")
	}
	if u.Scheme != "https" && u.Scheme != "http" {
		return "", errors.New("The URL must start with https:// or http://.")
	}
	if u.User != nil {
		return "", errors.New("The URL must not contain a user name or password.")
	}
	host := strings.ToLower(strings.TrimSpace(u.Hostname()))
	if host == "" {
		return "", errors.New("The URL needs a host name.")
	}
	if allowPrivate {
		return u.String(), nil
	}
	if host == "localhost" {
		return "", errors.New("The URL must not point to a local or internal address.")
	}
	for _, suffix := range blockedHostSuffixes {
		if strings.HasSuffix(host, suffix) {
			return "", errors.New("The URL must not point to a local or internal address.")
		}
	}
	if ip := net.ParseIP(host); ip != nil {
		if !isPublicIP(ip) {
			return "", errors.New("The URL must not point to a local or internal address.")
		}
		return u.String(), nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(ips) == 0 {
		return "", errors.New("The host name could not be found.")
	}
	for _, addr := range ips {
		if !isPublicIP(addr.IP) {
			return "", errors.New("The URL must not point to a local or internal address.")
		}
	}
	return u.String(), nil
}

// safeDialContext resolves the host again at connect time and only dials a
// public IP. This closes the DNS-rebinding gap between URL validation and send.
func safeDialContext(ctx context.Context, network, addr string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	var lastErr error = errors.New("no public address for host")
	for _, addr := range ips {
		if !isPublicIP(addr.IP) {
			continue
		}
		conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(addr.IP.String(), port))
		if err == nil {
			return conn, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

// newSafeHTTPClient returns a client that follows a few redirects but never
// connects to internal addresses.
func newSafeHTTPClient(timeout time.Duration) *http.Client {
	transport := &http.Transport{
		Proxy:                 nil,
		DialContext:           safeDialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          10,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: time.Second,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 3 {
				return fmt.Errorf("too many redirects")
			}
			if req.URL.Scheme != "https" && req.URL.Scheme != "http" {
				return fmt.Errorf("redirect to a blocked scheme")
			}
			return nil
		},
	}
}
