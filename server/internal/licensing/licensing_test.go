package licensing

import (
	"encoding/base64"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestSignAndVerifyValidKey(t *testing.T) {
	key, err := Sign(Claims{Customer: "Acme Ltd", Seats: 25, Expires: "2027-12-31", IssuedAt: "2026-12-17"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	if !strings.HasPrefix(key, "KANDO1.") || len(strings.Split(key, ".")) != 3 {
		t.Fatalf("key shape: %q", key)
	}
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	info := Verify(key, now)
	if !info.Valid || info.Customer != "Acme Ltd" || info.Seats != 25 || info.Expires != "2027-12-31" || info.Reason != "" {
		t.Fatalf("Verify: %+v", info)
	}
	// Keys are verified offline: signing twice gives the same payload and signature.
	key2, _ := Sign(Claims{Customer: "Acme Ltd", Seats: 25, Expires: "2027-12-31", IssuedAt: "2026-12-17"})
	if key != key2 {
		t.Errorf("Sign is not deterministic for the same claims")
	}
}

func TestVerifyEmptyKeyMeansFreeLimit(t *testing.T) {
	info := Verify("", time.Now())
	if info.Valid || info.Reason != "" {
		t.Errorf("empty key should be valid=false with no problem message: %+v", info)
	}
	ent := Compute(3, info, time.Now())
	if ent.Licensed || ent.Limit != FreeActiveUserLimit || ent.LicenseProblem != "" || ent.OverLimit || ent.Notice != "" {
		t.Errorf("free entitlements: %+v", ent)
	}
}

func TestVerifyRejectsBadKeys(t *testing.T) {
	key, _ := Sign(Claims{Customer: "Acme Ltd", Seats: 5})
	parts := strings.Split(key, ".")

	// Forged payload signed by a different key.
	payload, _ := json.Marshal(Claims{V: 1, Customer: "Acme Ltd", Seats: 5000})
	forged := "KANDO1." + base64.RawURLEncoding.EncodeToString(payload) + "." + parts[2]
	// Flip one character in the signature.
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
	key, err := Sign(Claims{Customer: "Acme Ltd", Seats: 15, Expires: "2027-03-31"})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	// Valid through the end of the expiry day (UTC).
	lastSecond := time.Date(2027, 3, 31, 23, 59, 59, 0, time.UTC)
	if info := Verify(key, lastSecond); !info.Valid {
		t.Errorf("key should be valid on its expiry day: %+v", info)
	}
	// Invalid at 00:00 UTC the next day.
	nextDay := time.Date(2027, 4, 1, 0, 0, 0, 0, time.UTC)
	info := Verify(key, nextDay)
	if info.Valid || !strings.Contains(info.Reason, "expired") || !strings.Contains(info.Reason, "2027-03-31") {
		t.Errorf("expired key: %+v", info)
	}
	if info.Seats != 15 || info.Customer != "Acme Ltd" {
		t.Errorf("expired info should keep customer and seats: %+v", info)
	}
}

func TestPerpetualKeyNeverExpires(t *testing.T) {
	key, err := Sign(Claims{Customer: "Forever Co", Seats: 50})
	if err != nil {
		t.Fatalf("Sign: %v", err)
	}
	farFuture := time.Date(2099, 1, 1, 0, 0, 0, 0, time.UTC)
	info := Verify(key, farFuture)
	if !info.Valid || info.Seats != 50 || info.Expires != "" {
		t.Errorf("perpetual key: %+v", info)
	}
}

func TestSignValidatesClaims(t *testing.T) {
	bad := []Claims{
		{Customer: "", Seats: 5},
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

func TestComputeEntitlements(t *testing.T) {
	now := time.Date(2026, 12, 17, 0, 0, 0, 0, time.UTC)

	// Under the free limit.
	ent := Compute(9, LicenseInfo{}, now)
	if ent.Limit != 10 || ent.ActiveUsers != 9 || ent.OverLimit || !ent.CanAddSeat() || ent.ActiveWindowDays != 30 || ent.FreeLimit != 10 {
		t.Errorf("under limit: %+v", ent)
	}
	// At the limit: no more seats, but not over.
	ent = Compute(10, LicenseInfo{}, now)
	if ent.OverLimit || ent.CanAddSeat() {
		t.Errorf("at limit: %+v", ent)
	}
	// Over the limit: plain-word notice, data stays readable.
	ent = Compute(12, LicenseInfo{}, now)
	if !ent.OverLimit || ent.CanAddSeat() || !strings.Contains(ent.Notice, "12") || !strings.Contains(ent.Notice, "10") ||
		!strings.Contains(ent.Notice, "readable") || !strings.Contains(ent.Notice, "exportable") {
		t.Errorf("over limit: %+v", ent)
	}
	// Licensed with enough seats.
	ent = Compute(12, LicenseInfo{Valid: true, Customer: "Acme Ltd", Seats: 25, Expires: "2027-12-31"}, now)
	if !ent.Licensed || ent.Limit != 25 || ent.OverLimit || ent.Customer != "Acme Ltd" || ent.Expires != "2027-12-31" || !ent.CanAddSeat() {
		t.Errorf("licensed: %+v", ent)
	}
	// Licensed but more active users than the license allows.
	ent = Compute(30, LicenseInfo{Valid: true, Customer: "Acme Ltd", Seats: 25}, now)
	if !ent.OverLimit || !strings.Contains(ent.Notice, "30") || !strings.Contains(ent.Notice, "25") {
		t.Errorf("over licensed limit: %+v", ent)
	}
	// Expired license falls back to the free limit and explains why.
	expired := Compute(12, LicenseInfo{Customer: "Acme Ltd", Seats: 25, Expires: "2026-01-01", Reason: "The license for Acme Ltd expired on 2026-01-01."}, now)
	if expired.Licensed || expired.Limit != 10 || !expired.OverLimit || !strings.Contains(expired.Notice, "expired") || !strings.Contains(expired.Notice, "readable") {
		t.Errorf("expired license: %+v", expired)
	}
	// Bad key: free limit applies and the problem is explained.
	badKey := Compute(3, LicenseInfo{Reason: "This license key is not valid."}, now)
	if badKey.Licensed || badKey.Limit != 10 || badKey.OverLimit || !strings.Contains(badKey.Notice, "not valid") || badKey.LicenseProblem == "" {
		t.Errorf("bad key: %+v", badKey)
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
