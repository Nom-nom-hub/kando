package licensing

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestPlanTableMatchesApprovedPricing(t *testing.T) {
	if len(Plans) != 3 {
		t.Fatalf("expected 3 plans, got %d", len(Plans))
	}
	free, _ := PlanByID("free")
	pro, _ := PlanByID("pro")
	team, _ := PlanByID("team")
	if free.PriceCents != 0 || free.ActiveUserLimit != 3 || free.SelfHostedActiveUserLimit != 10 {
		t.Errorf("free plan: %+v", free)
	}
	if pro.PriceCents != 3900 || pro.Interval != "year" || pro.ActiveUserLimit != 3 || pro.SelfHostedActiveUserLimit != 10 {
		t.Errorf("pro plan: %+v", pro)
	}
	if team.PriceCents != 3000 || team.Interval != "month" || team.ActiveUserLimit != 0 || team.SelfHostedActiveUserLimit != 0 {
		t.Errorf("team plan: %+v", team)
	}
	if _, ok := PlanByID("business"); ok {
		t.Errorf("business plan must not exist")
	}
	if !hasFeature(free.Features, "basic-automation") || hasFeature(free.Features, "advanced-automation") {
		t.Errorf("free features: %v", free.Features)
	}
	for _, f := range ProFeatures() {
		if !hasFeature(pro.Features, f) || !hasFeature(team.Features, f) {
			t.Errorf("missing pro feature %q", f)
		}
	}
	if !hasFeature(team.Features, "unlimited-users") {
		t.Errorf("team features: %v", team.Features)
	}
}

func TestSignAndVerifyTeamKey(t *testing.T) {
	key, err := Sign(Claims{Customer: "Acme Ltd", Plan: "team", Expires: "2027-12-31", IssuedAt: "2026-12-17"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	if !strings.HasPrefix(key, "KANDO1.") || len(strings.Split(key, ".")) != 3 {
		t.Fatalf("key shape: %q", key)
	}
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	info := Verify(key, now)
	if !info.Valid || info.Customer != "Acme Ltd" || info.Plan != "team" || info.Seats != 0 || info.Expires != "2027-12-31" || info.Reason != "" {
		t.Fatalf("Verify: %+v", info)
	}
	key2, _ := Sign(Claims{Customer: "Acme Ltd", Plan: "team", Expires: "2027-12-31", IssuedAt: "2026-12-17"})
	if key != key2 {
		t.Errorf("Sign is not deterministic for the same claims")
	}
	if _, err := Sign(Claims{Customer: "Acme Ltd", Plan: "team", Seats: 5}); err == nil {
		t.Errorf("Team key with seats must be rejected")
	}
}

func TestLegacySeatKeyStillVerifies(t *testing.T) {
	key, err := Sign(Claims{Customer: "Legacy Co", Seats: 25, Expires: "2027-12-31", IssuedAt: "2026-12-17"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	info := Verify(key, now)
	if !info.Valid || info.Customer != "Legacy Co" || info.Plan != "" || info.Seats != 25 {
		t.Fatalf("Verify legacy: %+v", info)
	}
	ent := Compute(30, info, now)
	if !ent.Licensed || ent.Limit != 25 || !ent.OverLimit || !hasFeature(ent.Features, "advanced-automation") {
		t.Errorf("legacy entitlements: %+v", ent)
	}
}

func TestComputeOwnerProUnlocksTeamWithoutBilling(t *testing.T) {
	ent := ComputeOwnerPro(12)
	if !ent.OwnerMode || !ent.Licensed || ent.Plan != "team" || ent.PlanName != "Team" {
		t.Fatalf("owner mode plan wrong: %+v", ent)
	}
	if ent.Limit != 0 || ent.OverLimit || !ent.CanAddSeat() || ent.ActiveUsers != 12 {
		t.Fatalf("owner mode limits wrong: %+v", ent)
	}
	for _, f := range append(ProFeatures(), "unlimited-users") {
		if !hasFeature(ent.Features, f) {
			t.Errorf("owner mode missing feature %q", f)
		}
	}
	free := Compute(12, LicenseInfo{}, time.Now())
	if free.OwnerMode || free.Limit != FreeSelfHostedActiveUserLimit || hasFeature(free.Features, "custom-themes") {
		t.Fatalf("normal free self-hosted entitlements changed: %+v", free)
	}
}

func TestVerifyEmptyKeyMeansFreeLimit(t *testing.T) {
	info := Verify("", time.Now())
	if info.Valid || info.Reason != "" {
		t.Errorf("empty key should be valid=false with no problem message: %+v", info)
	}
	ent := Compute(3, info, time.Now())
	if ent.Licensed || ent.Limit != FreeSelfHostedActiveUserLimit || ent.LicenseProblem != "" || ent.OverLimit || ent.Notice != "" {
		t.Errorf("free entitlements: %+v", ent)
	}
}

func TestVerifyRejectsBadKeys(t *testing.T) {
	key, _ := Sign(Claims{Customer: "Acme Ltd", Plan: "team"})
	parts := strings.Split(key, ".")

	payload, _ := json.Marshal(Claims{V: 1, Customer: "Acme Ltd", Plan: "team", Seats: 5000})
	forged := "KANDO1." + base64.RawURLEncoding.EncodeToString(payload) + "." + parts[2]
	sig := []byte(parts[2])
	if sig[0] == 'A' {
		sig[0] = 'B'
	} else {
		sig[0] = 'A'
	}
	badSig := parts[0] + "." + parts[1] + "." + string(sig)

	cases := map[string]string{
		"garbage":       "not-a-key",
		"wrong prefix":  "KANDO2." + parts[1] + "." + parts[2],
		"two parts":     parts[0] + "." + parts[1],
		"tampered data": forged,
		"tampered sig":  badSig,
		"bad base64":    "KANDO1.!!!." + parts[2],
		"short sig":     parts[0] + "." + parts[1] + ".abc",
		"bad payload":   "KANDO1." + base64.RawURLEncoding.EncodeToString([]byte("not json")) + "." + parts[2],
		"empty":         "   ",
	}
	for name, k := range cases {
		info := Verify(k, time.Now())
		if name == "empty" {
			if info.Valid || info.Reason != "" {
				t.Errorf("%s: expected free-limit result, got %+v", name, info)
			}
			continue
		}
		if info.Valid || info.Reason == "" {
			t.Errorf("%s: expected invalid key with reason, got %+v", name, info)
		}
	}
}

func TestVerifyExpiryBoundary(t *testing.T) {
	key, err := Sign(Claims{Customer: "Acme Ltd", Plan: "team", Expires: "2027-03-31"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	lastSecond := time.Date(2027, 3, 31, 23, 59, 59, 0, time.UTC)
	if info := Verify(key, lastSecond); !info.Valid {
		t.Errorf("key should be valid on its expiry day: %+v", info)
	}
	nextDay := time.Date(2027, 4, 1, 0, 0, 0, 0, time.UTC)
	info := Verify(key, nextDay)
	if info.Valid || !strings.Contains(info.Reason, "expired") || !strings.Contains(info.Reason, "2027-03-31") {
		t.Errorf("expired key: %+v", info)
	}
	if info.Customer != "Acme Ltd" || info.Plan != "team" {
		t.Errorf("expired info should keep customer and plan: %+v", info)
	}
}

func TestPerpetualKeyNeverExpires(t *testing.T) {
	key, err := Sign(Claims{Customer: "Forever Co", Plan: "team"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	farFuture := time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC)
	info := Verify(key, farFuture)
	if !info.Valid || info.Plan != "team" || info.Seats != 0 || info.Expires != "" {
		t.Errorf("perpetual key: %+v", info)
	}
}

func TestSignValidatesClaims(t *testing.T) {
	bad := []Claims{
		{Customer: "", Plan: "team"},
		{Customer: "Acme", Plan: "team", Seats: 5},
		{Customer: "Acme", Plan: "pro"},
		{Customer: "Acme", Seats: 0},
		{Customer: "Acme", Seats: -3},
		{Customer: "Acme", Seats: MaxSeats + 1},
		{Customer: "Acme", Seats: 5, Expires: "31-12-2027"},
		{Customer: "Acme", Seats: 5, V: 2},
	}
	for i, c := range bad {
		if _, err := Sign(c); err == nil {
			t.Errorf("case %d: expected error for %+v", i, c)
		}
	}
}

func TestSelfHostedEntitlements(t *testing.T) {
	now := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)

	ent := Compute(9, LicenseInfo{}, now)
	if ent.Limit != 10 || ent.ActiveUsers != 9 || ent.OverLimit || !ent.CanAddSeat() || ent.ActiveWindowDays != 30 || ent.FreeLimit != 10 {
		t.Errorf("under limit: %+v", ent)
	}
	ent = Compute(10, LicenseInfo{}, now)
	if ent.OverLimit || ent.CanAddSeat() {
		t.Errorf("at limit: %+v", ent)
	}
	ent = Compute(12, LicenseInfo{}, now)
	if !ent.OverLimit || ent.CanAddSeat() || !strings.Contains(ent.Notice, "12") || !strings.Contains(ent.Notice, "10") ||
		!strings.Contains(ent.Notice, "readable") || !strings.Contains(ent.Notice, "exportable") {
		t.Errorf("over limit: %+v", ent)
	}
	// Team key: unlimited active users and all Pro features.
	ent = Compute(500, LicenseInfo{Valid: true, Customer: "Acme Ltd", Plan: "team", Expires: "2027-12-31"}, now)
	if !ent.Licensed || ent.Limit != 0 || ent.OverLimit || ent.Customer != "Acme Ltd" || ent.Expires != "2027-12-31" || !ent.CanAddSeat() {
		t.Errorf("team licensed: %+v", ent)
	}
	if !hasFeature(ent.Features, "advanced-automation") || !hasFeature(ent.Features, "unlimited-users") {
		t.Errorf("team features: %v", ent.Features)
	}
	// Legacy seat key keeps its cap.
	ent = Compute(30, LicenseInfo{Valid: true, Customer: "Acme Ltd", Seats: 25}, now)
	if !ent.OverLimit || !strings.Contains(ent.Notice, "30") || !strings.Contains(ent.Notice, "25") {
		t.Errorf("over legacy licensed limit: %+v", ent)
	}
	// Expired license falls back to the free limit and explains why.
	expired := Compute(12, LicenseInfo{Customer: "Acme Ltd", Plan: "team", Expires: "2026-01-01", Reason: "The license for Acme Ltd expired on 2026-01-01."}, now)
	if expired.Licensed || expired.Limit != 10 || !expired.OverLimit || !strings.Contains(expired.Notice, "expired") || !strings.Contains(expired.Notice, "readable") {
		t.Errorf("expired license: %+v", expired)
	}
	badKey := Compute(3, LicenseInfo{Reason: "This license key is not valid."}, now)
	if badKey.Licensed || badKey.Limit != 10 || badKey.OverLimit || !strings.Contains(badKey.Notice, "not valid") || badKey.LicenseProblem == "" {
		t.Errorf("bad key: %+v", badKey)
	}
}

func TestHostedEntitlementsAndProOverlay(t *testing.T) {
	now := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)
	free, _ := PlanByID("free")
	pro, _ := PlanByID("pro")
	team, _ := PlanByID("team")

	ent := ComputePlan(2, free, "active", now)
	if ent.Limit != 3 || ent.OverLimit || !ent.CanAddSeat() || ent.FreeLimit != 3 || hasFeature(ent.Features, "advanced-automation") {
		t.Errorf("hosted free under limit: %+v", ent)
	}
	ent = ComputePlan(3, free, "active", now)
	if ent.Limit != 3 || ent.OverLimit || ent.CanAddSeat() {
		t.Errorf("hosted free at limit: %+v", ent)
	}
	ent = ComputePlan(4, free, "active", now)
	if !ent.OverLimit || ent.CanAddSeat() || !strings.Contains(ent.Notice, "4") || !strings.Contains(ent.Notice, "3") {
		t.Errorf("hosted free over limit: %+v", ent)
	}
	// Pro is per person and never raises the workspace cap.
	ent = ComputePlan(4, pro, "active", now)
	if ent.Limit != 3 || !ent.OverLimit || !hasFeature(ent.Features, "advanced-automation") {
		t.Errorf("hosted pro plan cap: %+v", ent)
	}
	ent = ApplyUserPro(ComputePlan(4, free, "active", now), "pro", "active")
	if ent.Limit != 3 || !ent.OverLimit || !ent.ProActive || ent.UserPlan != "pro" || !hasFeature(ent.Features, "advanced-automation") {
		t.Errorf("pro overlay: %+v", ent)
	}
	// Canceled Pro stops adding features and keeps the workspace cap.
	ent = ApplyUserPro(ComputePlan(4, free, "active", now), "pro", "canceled")
	if ent.ProActive || hasFeature(ent.Features, "advanced-automation") || ent.Limit != 3 {
		t.Errorf("canceled pro overlay: %+v", ent)
	}
	// Team: unlimited active users and all features.
	ent = ComputePlan(500, team, "active", now)
	if ent.Limit != 0 || ent.OverLimit || !ent.CanAddSeat() || !hasFeature(ent.Features, "advanced-automation") || !hasFeature(ent.Features, "unlimited-users") {
		t.Errorf("hosted team: %+v", ent)
	}
	// Canceled Team falls back to Free limits without deleting data.
	ent = ComputePlan(4, team, "canceled", now)
	if ent.Limit != 3 || !ent.OverLimit || ent.Plan != "free" || !strings.Contains(ent.Notice, "ended") {
		t.Errorf("canceled team: %+v", ent)
	}
}

func TestPublicKeyIsStable(t *testing.T) {
	pk := PublicKey()
	if len(pk) != 32 {
		t.Fatalf("public key length: %d", len(pk))
	}
	if string(pk) != string(PublicKey()) {
		t.Errorf("PublicKey should be deterministic")
	}
}
