package server

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"kando/internal/access"
)

// RemoteAccessView reports whether the admin has configured an HTTPS public
// address. Kando itself never opens router ports or changes firewall rules.
type RemoteAccessView struct {
	Status       string               `json:"status"`
	Enabled      bool                 `json:"enabled"`
	Summary      string               `json:"summary"`
	HTTPSBaseURL bool                 `json:"httpsBaseUrl"`
	BaseURL      string               `json:"baseUrl,omitempty"`
	Tailscale    access.TailscaleInfo `json:"tailscale"`
}

// AdminAccessView powers the "Access from other devices" and "Remote access"
// panels in the self-hosted admin area.
type AdminAccessView struct {
	Hosted       bool              `json:"hosted"`
	Listen       access.ListenInfo `json:"listen"`
	Addresses    []access.Address  `json:"addresses"`
	BaseURL      string            `json:"baseUrl,omitempty"`
	CurrentURL   string            `json:"currentUrl"`
	FirewallNote string            `json:"firewallNote"`
	InstallNote  string            `json:"installNote"`
	Remote       RemoteAccessView  `json:"remote"`
}

func isHTTPSBaseURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Scheme, "https")
}

func (s *Server) adminAccessView(r *http.Request) AdminAccessView {
	listen := s.listenInfoForRequest(r)
	var addresses []access.Address
	if s.lanIPs != nil {
		addresses = access.AddressesFromIPList(s.lanIPs, listen.Port, s.listenHost)
	} else {
		addresses = access.DetectAddresses(listen.Port, s.listenHost)
	}
	addresses = access.AttachQR(addresses)

	tailscale := access.TailscaleInfo{Addresses: []string{}, URLs: []string{}}
	if s.tailscaleProbe != nil {
		tailscale = s.tailscaleProbe(r.Context())
	} else {
		tailscale = access.DetectTailscale(r.Context())
	}
	tailscale = access.WithTailscaleURLs(tailscale, listen.Port)

	httpsBase := isHTTPSBaseURL(s.baseURL)
	status := "off"
	enabled := false
	summary := ""
	if httpsBase {
		status = "configured"
		enabled = true
		summary = "KANDO_BASE_URL is set to an HTTPS address. Make sure your Tailscale path or reverse proxy is running."
	} else if strings.TrimSpace(s.baseURL) != "" {
		summary = "Remote access is off. KANDO_BASE_URL is set, but it must start with https:// for remote access."
	}

	return AdminAccessView{
		Hosted:     s.IsHosted(),
		Listen:     listen,
		Addresses:  addresses,
		BaseURL:    s.baseURL,
		CurrentURL: s.publicURL(r),
		FirewallNote: fmt.Sprintf(
			"Firewall hint: if another device cannot connect, allow Kando in this computer's firewall. Windows may show a prompt the first time Kando starts — allow it on Private networks. On macOS allow incoming connections for Kando. On Linux allow TCP port %d (for example: sudo ufw allow %d/tcp).",
			listen.Port, listen.Port,
		),
		InstallNote: "Install Kando as an app: open this address in Chrome, Edge, or Safari and choose Install app or Add to Home screen. Browsers only offer app install on HTTPS addresses, so use Tailscale HTTPS or your own domain for phones and tablets outside this computer.",
		Remote: RemoteAccessView{
			Status:       status,
			Enabled:      enabled,
			Summary:      summary,
			HTTPSBaseURL: httpsBase,
			BaseURL:      s.baseURL,
			Tailscale:    tailscale,
		},
	}
}

func (s *Server) handleAdminAccess(w http.ResponseWriter, r *http.Request) {
	if _, _, _, ok := s.requireAdmin(w, r); !ok {
		return
	}
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, "This panel is for self-hosted servers.")
		return
	}
	writeJSON(w, http.StatusOK, s.adminAccessView(r))
}
