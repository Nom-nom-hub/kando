package server

import (
	"fmt"
	"net/http"
	"testing"

	"kando/internal/licensing"
)

func TestOwnerProSwitchOnTreatsSelfHostedWorkspaceAsTeam(t *testing.T) {
	t.Setenv("KANDO_OWNER_PRO", "1")
	env := newTestEnv(t, nil)
	if !env.srv.OwnerPro() {
		t.Fatal("OwnerPro() should be true when KANDO_OWNER_PRO=1")
	}
	admin := env.client()
	admin.signup("admin@example.com", "Admin One")

	ent := admin.sync().Entitlements
	if !ent.OwnerMode || !ent.Licensed || ent.Plan != "team" || ent.PlanName != "Team" {
		t.Fatalf("owner mode entitlements wrong: %+v", ent)
	}
	if ent.Limit != 0 || ent.OverLimit || !ent.CanAddSeat() || ent.Notice != "" {
		t.Fatalf("owner mode should have unlimited active users and no limit notice: %+v", ent)
	}
	for _, feature := range append(licensing.ProFeatures(), "unlimited-users") {
		if !ent.HasFeature(feature) {
			t.Errorf("owner mode missing feature %q: %+v", feature, ent.Features)
		}
	}

	// The whole single self-hosted workspace is treated as licensed Team, so
	// more than 10 active users can join and sign in with all Team features.
	for i := 0; i < 11; i++ {
		email := fmt.Sprintf("owner-member-%02d@example.com", i)
		env.addMember(admin, email, fmt.Sprintf("Owner Member %02d", i), "Member")
		env.client().login(email, "password123")
	}
	after := admin.sync().Entitlements
	if after.ActiveUsers != 12 || after.Limit != 0 || after.OverLimit || !after.OwnerMode {
		t.Fatalf("owner mode should allow more than 10 active users: %+v", after)
	}

	// The API exposes the owner flag so Plan & billing and Admin can label it.
	ov := decode[adminOverview](t, admin.must("GET", "/api/admin/overview", nil, http.StatusOK))
	if !ov.Entitlements.OwnerMode || ov.Entitlements.Limit != 0 || !ov.Server.OwnerPro {
		t.Fatalf("admin overview should show owner mode: %+v", ov.Entitlements)
	}
	bill := billingOf(t, admin)
	if !bill.Entitlements.OwnerMode || bill.Plan.ID != "team" || bill.Subscription.PlanName != "Team (owner)" {
		t.Fatalf("billing overview should show Team (owner): %+v", bill)
	}
}

func TestOwnerProSwitchOffKeepsFreeSelfHostedUnlimited(t *testing.T) {
	t.Setenv("KANDO_OWNER_PRO", "")
	env := newTestEnv(t, nil)
	if env.srv.OwnerPro() {
		t.Fatal("OwnerPro() should be false by default")
	}
	admin := env.client()
	admin.signup("admin@example.com", "Admin One")

	ent := admin.sync().Entitlements
	if ent.OwnerMode || ent.Licensed || ent.Plan != "free" || ent.Limit != 0 || ent.FreeLimit != 0 || ent.OverLimit {
		t.Fatalf("default self-hosted entitlements should be Free with no user limit: %+v", ent)
	}
	if ent.HasFeature("custom-themes") || ent.HasFeature("advanced-automation") || ent.HasFeature("unlimited-users") {
		t.Fatalf("default self-hosted entitlements must not include Pro/Team features: %+v", ent.Features)
	}

	// Free self-hosted Kando has no active-user limit: more than 10 active
	// users can join and sign in with owner mode off.
	for i := 0; i < 11; i++ {
		email := fmt.Sprintf("free-member-%02d@example.com", i)
		env.addMember(admin, email, fmt.Sprintf("Free Member %02d", i), "Member")
		env.client().login(email, "password123")
	}
	if after := admin.sync().Entitlements; after.ActiveUsers != 12 || after.Limit != 0 || after.FreeLimit != 0 || after.OverLimit || !after.CanAddSeat() {
		t.Fatalf("free self-hosted should have no active-user limit: %+v", after)
	}
	status, body := admin.do("POST", "/api/admin/members", map[string]string{
		"email": "twelfth@example.com", "displayName": "Twelve", "password": "password123", "role": "Member",
	})
	if status != http.StatusCreated {
		t.Fatalf("12th member with switch off: status %d body %s", status, body)
	}
}

func TestOwnerProSwitchIsIgnoredInHostedMode(t *testing.T) {
	t.Setenv("KANDO_OWNER_PRO", "1")
	env := hostedTestEnv(t, nil)
	if env.srv.OwnerPro() {
		t.Fatal("hosted mode must ignore KANDO_OWNER_PRO")
	}
	admin := env.client()
	hostedSignup(t, admin, "admin@acme.test", "Admin", "Acme Team")

	bill := billingOf(t, admin)
	if bill.Entitlements.OwnerMode || bill.Entitlements.Licensed || bill.Plan.ID != "free" {
		t.Fatalf("hosted workspace must stay Free when KANDO_OWNER_PRO=1: %+v", bill)
	}
	if bill.Entitlements.Limit != licensing.FreeHostedActiveUserLimit {
		t.Fatalf("hosted free limit should stay 3: %+v", bill.Entitlements)
	}
	if bill.Entitlements.HasFeature("custom-themes") || bill.Entitlements.HasFeature("unlimited-users") {
		t.Fatalf("hosted free workspace must not get owner features: %+v", bill.Entitlements.Features)
	}
	ov := decode[adminOverview](t, admin.must("GET", "/api/admin/overview", nil, http.StatusOK))
	if ov.Server.OwnerPro || ov.Entitlements.OwnerMode {
		t.Fatalf("hosted admin overview must not report owner mode: %+v", ov.Server)
	}
}
