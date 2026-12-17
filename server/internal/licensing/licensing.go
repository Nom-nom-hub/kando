// Package licensing holds every entitlement rule for self-hosted Kando in one
// place: the free active-user limit, offline license key verification and the
// plain-word limit notices shown to admins.
package licensing

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

const (
	// FreeActiveUserLimit is the number of active non-guest users a server may
	// have without a license key.
	FreeActiveUserLimit = 10
	// ActiveWindowDays defines an active user: signed in or seen within 30 days.
	ActiveWindowDays = 30
	// TokenPrefix marks Kando license keys.
	TokenPrefix = "KANDO1"
	// MaxSeats is an upper bound so a malformed key cannot claim silly numbers.
	MaxSeats = 100000
)

// devSeed is the signing seed shipped with this stage so a license key can be
// generated with the keygen tool in this repo. Replace it with your own secret
// seed before selling licenses; keep the private seed out of public repos.
const devSeed = "kando-dev-license-signing-seed-v1"

func signingKey() ed25519.PrivateKey {
	seed := sha256.Sum256([]byte(devSeed))
	return ed25519.NewKeyFromSeed(seed[:])
}

// PublicKey returns the Ed25519 public key used to verify license keys.
func PublicKey() ed25519.PublicKey {
	return signingKey().Public().(ed25519.PublicKey)
}

// Claims is the signed payload inside a license key.
type Claims struct {
	V        int    `json:"v"`
	Customer string `json:"customer"`
	Seats    int    `json:"seats"`
	Expires  string `json:"expires,omitempty"`
	IssuedAt string `json:"issued_at,omitempty"`
}

// LicenseInfo is the offline verification result.
type LicenseInfo struct {
	Valid    bool   `json:"valid"`
	Reason   string `json:"reason,omitempty"`
	Customer string `json:"customer,omitempty"`
	Seats    int    `json:"seats,omitempty"`
	Expires  string `json:"expires,omitempty"`
}

// Sign creates a license key for the given claims. Used by the keygen tool and
// tests. The returned key verifies with Verify without any network access.
func Sign(claims Claims) (string, error) {
	if claims.V == 0 {
		claims.V = 1
	}
	if claims.V != 1 {
		return "", fmt.Errorf("unsupported license version %d", claims.V)
	}
	if strings.TrimSpace(claims.Customer) == "" {
		return "", fmt.Errorf("customer name is required")
	}
	if claims.Seats <= 0 || claims.Seats > MaxSeats {
		return "", fmt.Errorf("seats must be between 1 and %d", MaxSeats)
	}
	if claims.Expires != "" {
		if _, err := time.Parse("2006-01-02", claims.Expires); err != nil {
			return "", fmt.Errorf("expires must use YYYY-MM-DD")
		}
	}
	if claims.IssuedAt == "" {
		claims.IssuedAt = time.Now().UTC().Format("2006-01-02")
	}
	payload, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	payloadB64 := base64.RawURLEncoding.EncodeToString(payload)
	signed := TokenPrefix + "." + payloadB64
	sig := ed25519.Sign(signingKey(), []byte(signed))
	return signed + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

// Verify checks a license key offline. An empty key is not an error; it means
// the server runs on the free limit.
func Verify(key string, now time.Time) LicenseInfo {
	key = strings.TrimSpace(key)
	if key == "" {
		return LicenseInfo{}
	}
	parts := strings.Split(key, ".")
	if len(parts) != 3 || parts[0] != TokenPrefix {
		return LicenseInfo{Reason: "This license key is not valid. Check for missing characters, then paste it again."}
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return LicenseInfo{Reason: "This license key is damaged. Paste the full key again."}
	}
	sig, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil || len(sig) != ed25519.SignatureSize {
		return LicenseInfo{Reason: "This license key is damaged. Paste the full key again."}
	}
	if !ed25519.Verify(PublicKey(), []byte(TokenPrefix+"."+parts[1]), sig) {
		return LicenseInfo{Reason: "This license key was not signed by Kando. Check the key and try again."}
	}
	var claims Claims
	if err := json.Unmarshal(payload, &claims); err != nil {
		return LicenseInfo{Reason: "This license key has an unknown format."}
	}
	if claims.V != 1 || claims.Seats <= 0 || claims.Seats > MaxSeats {
		return LicenseInfo{Reason: "This license key has an unsupported seat count."}
	}
	if claims.Expires != "" {
		expires, err := time.Parse("2006-01-02", claims.Expires)
		if err != nil {
			return LicenseInfo{Reason: "This license key has an invalid expiry date."}
		}
		// Valid through the end of the expiry day (UTC).
		end := expires.Add(24 * time.Hour)
		if !now.Before(end) {
			return LicenseInfo{
				Customer: claims.Customer,
				Seats:    claims.Seats,
				Expires:  claims.Expires,
				Reason:   fmt.Sprintf("The license for %s expired on %s.", claims.Customer, claims.Expires),
			}
		}
	}
	return LicenseInfo{
		Valid:    true,
		Customer: claims.Customer,
		Seats:    claims.Seats,
		Expires:  claims.Expires,
	}
}

// Entitlements is the plain-word limit result for admins and the API.
type Entitlements struct {
	ActiveUsers      int    `json:"activeUsers"`
	Limit            int    `json:"limit"`
	FreeLimit        int    `json:"freeLimit"`
	ActiveWindowDays int    `json:"activeWindowDays"`
	Licensed         bool   `json:"licensed"`
	Customer         string `json:"customer,omitempty"`
	Expires          string `json:"expires,omitempty"`
	OverLimit        bool   `json:"overLimit"`
	Notice           string `json:"notice,omitempty"`
	LicenseProblem   string `json:"licenseProblem,omitempty"`
}

// Compute combines the active seat count and the license state. Over-limit
// never hides or deletes data: it only blocks new users and explains the limit.
func Compute(activeUsers int, info LicenseInfo, now time.Time) Entitlements {
	limit := FreeActiveUserLimit
	if info.Valid {
		limit = info.Seats
	}
	ent := Entitlements{
		ActiveUsers:      activeUsers,
		Limit:            limit,
		FreeLimit:        FreeActiveUserLimit,
		ActiveWindowDays: ActiveWindowDays,
		Licensed:         info.Valid && info.Customer != "",
		Customer:         info.Customer,
		Expires:          info.Expires,
		OverLimit:        activeUsers > limit,
	}
	if !info.Valid && info.Reason != "" {
		ent.LicenseProblem = info.Reason
	}
	if ent.OverLimit {
		lead := ""
		if ent.LicenseProblem != "" {
			lead = ent.LicenseProblem + " "
		}
		ent.Notice = lead + fmt.Sprintf(
			"This server has %d active users and its limit is %d. Boards and cards stay readable and exportable. Remove users in Admin, or add a license key with more seats.",
			activeUsers, limit,
		)
	} else if ent.LicenseProblem != "" {
		ent.Notice = fmt.Sprintf(
			"%s The free limit of %d active users applies. Boards and cards stay readable and exportable.",
			ent.LicenseProblem, FreeActiveUserLimit,
		)
	}
	return ent
}

// CanAddSeat reports whether one more active non-guest user is allowed. Admin
// users can always sign in, so a server that is over the limit can be fixed.
func (e Entitlements) CanAddSeat() bool {
	return e.ActiveUsers < e.Limit
}
