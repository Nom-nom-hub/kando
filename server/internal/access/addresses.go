package access

import (
	"bytes"
	"net"
	"sort"
	"strconv"
)

// InterfaceEntry is one IPv4 address on a network interface.
type InterfaceEntry struct {
	Interface string
	IP        string
}

// Address is one local network address where other devices may open Kando.
type Address struct {
	URL       string `json:"url"`
	IP        string `json:"ip"`
	Port      int    `json:"port"`
	Interface string `json:"interface"`
	Label     string `json:"label"`
	Private   bool   `json:"private"`
	Reachable bool   `json:"reachable"`
	QR        string `json:"qr,omitempty"`
}

func usableIPv4(ip net.IP) net.IP {
	ip4 := ip.To4()
	if ip4 == nil {
		return nil
	}
	if ip4.IsLoopback() || ip4.IsUnspecified() || ip4.IsLinkLocalUnicast() ||
		ip4.IsLinkLocalMulticast() || ip4.IsMulticast() {
		return nil
	}
	// Tailscale addresses live in 100.64.0.0/10. They are reported by the
	// Tailscale panel, not in the local Wi-Fi address list.
	if ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
		return nil
	}
	return ip4
}

// IsTailscaleIP reports whether ip is in Tailscale's 100.64.0.0/10 range.
func IsTailscaleIP(ip net.IP) bool {
	ip4 := ip.To4()
	return ip4 != nil && ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127
}

// AddressesFromEntries builds sorted, labelled addresses for the entries.
// Private LAN addresses come first. QR codes are added separately with
// AttachQR so status endpoints that do not need images stay cheap.
func AddressesFromEntries(entries []InterfaceEntry, port int, bindHost string) []Address {
	portText := strconv.Itoa(port)
	allInterfaces := IsAllInterfacesHost(bindHost)
	localOnly := IsLoopbackHost(bindHost)
	normalizedBind, _ := NormalizeBindHost(bindHost)
	out := make([]Address, 0, len(entries))
	seen := map[string]bool{}
	for _, entry := range entries {
		ip := usableIPv4(net.ParseIP(entry.IP))
		if ip == nil {
			continue
		}
		ipText := ip.String()
		if seen[ipText] {
			continue
		}
		seen[ipText] = true
		private := ip.IsPrivate()
		label := "Other network"
		if private {
			label = "Private LAN"
		}
		reachable := false
		if !localOnly {
			reachable = allInterfaces || normalizedBind == ipText
		}
		iface := entry.Interface
		if iface == "" {
			iface = "network"
		}
		out = append(out, Address{
			URL:       "http://" + net.JoinHostPort(ipText, portText),
			IP:        ipText,
			Port:      port,
			Interface: iface,
			Label:     label,
			Private:   private,
			Reachable: reachable,
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Private != out[j].Private {
			return out[i].Private
		}
		a := net.ParseIP(out[i].IP).To4()
		b := net.ParseIP(out[j].IP).To4()
		if cmp := bytes.Compare(a, b); cmp != 0 {
			return cmp < 0
		}
		return out[i].Interface < out[j].Interface
	})
	return out
}

// AddressesFromIPList builds addresses when the caller supplies IPs, for
// example from server config in tests.
func AddressesFromIPList(ips []string, port int, bindHost string) []Address {
	entries := make([]InterfaceEntry, 0, len(ips))
	for _, ip := range ips {
		entries = append(entries, InterfaceEntry{Interface: "network", IP: ip})
	}
	return AddressesFromEntries(entries, port, bindHost)
}

// DetectAddresses finds the usable IPv4 addresses on this computer.
func DetectAddresses(port int, bindHost string) []Address {
	entries := []InterfaceEntry{}
	interfaces, err := net.Interfaces()
	if err != nil {
		return AddressesFromEntries(entries, port, bindHost)
	}
	for _, iface := range interfaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, err := iface.Addrs()
		if err != nil {
			continue
		}
		for _, addr := range addrs {
			var ip net.IP
			switch value := addr.(type) {
			case *net.IPNet:
				ip = value.IP
			case *net.IPAddr:
				ip = value.IP
			}
			if ip4 := usableIPv4(ip); ip4 != nil {
				entries = append(entries, InterfaceEntry{Interface: iface.Name, IP: ip4.String()})
			}
		}
	}
	return AddressesFromEntries(entries, port, bindHost)
}

// DetectIPs returns sorted usable IPv4 addresses of this computer.
func DetectIPs() []string {
	addresses := DetectAddresses(8080, "")
	out := make([]string, 0, len(addresses))
	for _, address := range addresses {
		out = append(out, address.IP)
	}
	return out
}

// AttachQR adds a server-generated PNG data URL for every reachable address.
func AttachQR(addresses []Address) []Address {
	for i := range addresses {
		if !addresses[i].Reachable || addresses[i].URL == "" || addresses[i].QR != "" {
			continue
		}
		if dataURL, err := QRDataURL(addresses[i].URL); err == nil {
			addresses[i].QR = dataURL
		}
	}
	return addresses
}
