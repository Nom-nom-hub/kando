// Package licensing holds every entitlement rule for Kando in one place:
// the plan table, the active-user rule, offline license key signing and
// verification, and the plain-word limit notices shown to admins.
package licensing

import (
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

const (
	// FreeActiveUserLimit is the number of active non-guest users the Free
	// plan allows. The same rule applies to self-hosted servers without a key.
	FreeActiveUserLimit = 10
	// ActiveWindowDays defines an active user: signed in or seen within 30 days.
	ActiveWindowDays = 30
	// TokenPrefix marks Kando license keys.
	TokenPrefix = "KANDO1"
	// MaxSeats is an upper bound so a malformed key cannot claim silly numbers.
	MaxSeats = 100000
	// DevSeed is the development signing seed shipped in this repo. Hosted
	// mode and KANDO_PRODUCTION=1 refuse to start without KANDO_LICENSE_SEED,
	// so real keys are never signed with this seed.
	DevSeed = "kando-dev-license-signing-seed-v1"
	// MinSeedLength is the shortest production signing seed the server accepts.
	MinSeedLength = 32
)

var (
	seedMu     sync.RWMutex
	seedText   = DevSeed
	seedSource = "dev"
)

// Configure sets the license signing seed. An empty seed falls back to the
// development seed (used only outside hosted/production mode).
func Configure(seed string) {
	seedMu.Lock()
	defer seedMu.Unlock()
	s := strings.TrimSpace(seed)
	if s == "" {
		seedText = DevSeed
		seedSource = "dev"
		return
	}
	seedText = s
	seedSource = "configured"
}

// UsingDevSeed reports whether license keys are currently signed with the
// development seed shipped in the repo.
func UsingDevSeed() bool {
	seedMu.RLock()
	defer seedMu.RUnlock()
	return seedSource == "dev"
}

// GenerateSeed returns a new random signing seed for KANDO_LICENSE_SEED.
func GenerateSeed() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "kando-seed-" + base64.RawURLEncoding.EncodeToString(buf), nil
}

// ValidateSeed checks a production signing seed.
func ValidateSeed(seed string) error {
	seed = strings.TrimSpace(seed)
	if len(seed) < MinSeedLength {
		return fmt.Errorf("KANDO_LICENSE_SEED must be at least %d characters. Generate one with: kando seed", MinSeedLength)
	}
	if seed == DevSeed {
		return errors.New("KANDO_LICENSE_SEED must not be the development seed. Generate a new one with: kando seed")
	}
	return nil
}

func signingKey() ed25519.PrivateKey {
	seedMu.RLock()
	text := seedText
	seedMu.RUnlock()
	sum := sha256.Sum256([]byte(text))
	return ed25519.NewKeyFromSeed(sum[:])
}

// PublicKey returns the Ed25519 public key used to verify license keys.
func PublicKey() ed25519.PublicKey {
	return signingKey().Public().(ed25519.PublicKey)
}

// ---------- plans ----------

// Plan is one row of the Kando plan table. One entitlement system reads it:
// ActiveUserLimit 0 means unlimited users, and Features lists paid features.
type Plan struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	PriceCents      int      `json:"priceCents"`
	PriceLabel      string   `json:"priceLabel"`
	Interval        string   `json:"interval"` // "", "year" or "month"
	PerSeat         bool     `json:"perSeat"`
	ActiveUserLimit int      `json:"activeUserLimit"` // 0 = unlimited
	Features        []string `json:"features"`
	FeatureLabels   []string `json:"featureLabels,omitempty"`
	Available       bool     `json:"available"`
	Tagline         string   `json:"tagline"`
}

// Plans is the approved Kando plan table. Business is kept as a later option.
var Plans = []Plan{
	{
		ID:              "free",
		Name:            "Free",
		PriceCents:      0,
		PriceLabel:      "$0",
		Interval:        "",
		PerSeat:         false,
		ActiveUserLimit: FreeActiveUserLimit,
		Features:        []string{"boards", "lists", "cards", "comments", "attachments", "checklists", "labels"},
		Available:       true,
		Tagline:         "Free forever for small teams. No card needed.",
	},
	{
		ID:              "pro",
		Name:            "Pro",
		PriceCents:      3900,
		PriceLabel:      "$39 / year",
		Interval:        "year",
		PerSeat:         false,
		ActiveUserLimit: FreeActiveUserLimit,
		Features: []string{
			"boards", "lists", "cards", "comments", "attachments", "checklists", "labels",
			"automations", "templates", "reports", "timeline", "dashboard",
		},
		FeatureLabels: []string{
			"Everything in Free, up to 10 active users",
			"Automations and rules",
			"Templates",
			"Reports, dashboard and timeline",
		},
		Available: true,
		Tagline:   "For one small team that wants the full board toolkit.",
	},
	{
		ID:              "team",
		Name:            "Team",
		PriceCents:      300,
		PriceLabel:      "$3 / user / month",
		Interval:        "month",
		PerSeat:         true,
		ActiveUserLimit: 0,
		Features: []string{
			"boards", "lists", "cards", "comments", "attachments", "checklists", "labels",
			"automations", "templates", "reports", "timeline", "dashboard",
			"unlimited-users", "priority-support",
		},
		FeatureLabels: []string{
			"Everything in Pro",
			"Unlimited active users",
			"Billed per active seat, monthly",
			"Priority support",
		},
		Available: true,
		Tagline:   "For growing teams. Pay only for the seats you use.",
	},
	{
		ID:              "business",
		Name:            "Business",
		PriceCents:      600,
		PriceLabel:      "$6 / user / month",
		Interval:        "month",
		PerSeat:         true,
		ActiveUserLimit: 0,
		Features: []string{
			"boards", "lists", "cards", "comments", "attachments", "checklists", "labels",
			"automations", "templates", "reports", "timeline", "dashboard",
			"unlimited-users", "priority-support", "sso", "audit-log",
		},
		FeatureLabels: []string{
			"Everything in Team",
			"Single sign-on (later option)",
			"Audit log (later option)",
		},
		Available: false,
		Tagline:   "Later option. Kept in the plan table, not on sale yet.",
	},
}

// PlanByID returns a plan from the plan table.
func PlanByID(id string) (Plan, bool) {
	id = strings.ToLower(strings.TrimSpace(id))
	for _, p := range Plans {
		if p.ID == id {
			return p, true
		}
	}
	return Plan{}, false
}

// PlanList returns a copy of the plan table.
func PlanList() []Plan {
	out := make([]Plan, len(Plans))
	copy(out, Plans)
	return out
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

// Sign creates a license key for the given claims. Used by the keygen tool,
// the owner console and tests. The returned key verifies with Verify without
// any network access.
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
	ActiveUsers      int      `json:"activeUsers"`
	Limit            int      `json:"limit"` // 0 means unlimited
	FreeLimit        int      `json:"freeLimit"`
	ActiveWindowDays int      `json:"activeWindowDays"`
	Licensed         bool     `json:"licensed"`
	Customer         string   `json:"customer,omitempty"`
	Expires          string   `json:"expires,omitempty"`
	OverLimit        bool     `json:"overLimit"`
	Notice           string   `json:"notice,omitempty"`
	LicenseProblem   string   `json:"licenseProblem,omitempty"`
	Plan             string   `json:"plan,omitempty"`
	PlanName         string   `json:"planName,omitempty"`
	PlanStatus       string   `json:"planStatus,omitempty"`
	PlanPriceLabel   string   `json:"planPriceLabel,omitempty"`
	Features         []string `json:"features,omitempty"`
}

// HasFeature reports whether the entitlement includes a paid feature.
func (e Entitlements) HasFeature(feature string) bool {
	for _, f := range e.Features {
		if f == feature {
			return true
		}
	}
	return false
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
		Plan:             "selfhosted",
		PlanName:         "Self-hosted",
		PlanStatus:       "active",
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

// ComputePlan combines the active seat count with a workspace's plan and
// subscription status. A canceled or expired plan falls back to Free limits
// without locking or deleting any data. past_due keeps the plan as a grace
// period and only adds a notice.
func ComputePlan(activeUsers int, plan Plan, status string, now time.Time) Entitlements {
	if plan.ID == "" {
		plan, _ = PlanByID("free")
	}
	if status == "" {
		status = "active"
	}
	effective := plan
	ended := status == "canceled" || status == "expired"
	if ended {
		effective, _ = PlanByID("free")
	}
	limit := effective.ActiveUserLimit
	features := make([]string, len(effective.Features))
	copy(features, effective.Features)
	ent := Entitlements{
		ActiveUsers:      activeUsers,
		Limit:            limit,
		FreeLimit:        FreeActiveUserLimit,
		ActiveWindowDays: ActiveWindowDays,
		Licensed:         effective.ID != "free",
		OverLimit:        limit > 0 && activeUsers > limit,
		Plan:             effective.ID,
		PlanName:         effective.Name,
		PlanStatus:       status,
		PlanPriceLabel:   effective.PriceLabel,
		Features:         features,
	}
	notes := []string{}
	if ended && plan.ID != "free" {
		notes = append(notes, fmt.Sprintf(
			"Your %s plan has ended. This workspace is on Free (%d active users). Boards and cards stay readable and exportable; new seats above the free limit need an upgrade.",
			plan.Name, FreeActiveUserLimit,
		))
	}
	if status == "past_due" {
		notes = append(notes, "The last payment did not go through. Update billing in Plan & billing to keep your paid features.")
	}
	if ent.OverLimit {
		notes = append(notes, fmt.Sprintf(
			"This workspace has %d active users and its limit is %d. Boards and cards stay readable and exportable. Remove users in Admin, or upgrade the plan.",
			activeUsers, limit,
		))
	}
	ent.Notice = strings.Join(notes, " ")
	return ent
}

// CanAddSeat reports whether one more active non-guest user is allowed. Admin
// users can always sign in, so a workspace that is over the limit can be fixed.
func (e Entitlements) CanAddSeat() bool {
	return e.Limit == 0 || e.ActiveUsers < e.Limit
}
