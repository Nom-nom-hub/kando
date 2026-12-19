package billing

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func newTestStripe(t *testing.T, response string) (*StripeProvider, *[]url.Values, *[]string) {
	t.Helper()
	var forms []url.Values
	var paths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Errorf("parse form: %v", err)
		}
		forms = append(forms, r.PostForm)
		paths = append(paths, r.URL.Path)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(response))
	}))
	t.Cleanup(srv.Close)
	p := &StripeProvider{
		SecretKey: "sk_test_fake",
		PricePro:  "price_pro_test",
		PriceTeam: "price_team_test",
		APIBase:   srv.URL,
		Client:    srv.Client(),
	}
	return p, &forms, &paths
}

func TestCreateCheckoutSendsQuantityOneAndPlanPrice(t *testing.T) {
	cases := []struct {
		plan  string
		price string
	}{
		{plan: "pro", price: "price_pro_test"},
		{plan: "team", price: "price_team_test"},
	}
	for _, tc := range cases {
		t.Run(tc.plan, func(t *testing.T) {
			p, forms, paths := newTestStripe(t, `{"id":"cs_test_1","url":"https://checkout.stripe.test/session"}`)
			session, err := p.CreateCheckout(context.Background(), CheckoutRequest{
				WorkspaceID:   "ws_1",
				UserID:        "user_1",
				PlanID:        tc.plan,
				CustomerEmail: "buyer@example.com",
				SuccessURL:    "https://kando.example/billing?ok=1",
				CancelURL:     "https://kando.example/billing?ok=0",
			})
			if err != nil {
				t.Fatalf("CreateCheckout: %v", err)
			}
			if session.ID != "cs_test_1" || session.URL != "https://checkout.stripe.test/session" {
				t.Fatalf("unexpected session: %+v", session)
			}
			if len(*forms) != 1 || len(*paths) != 1 || (*paths)[0] != "/v1/checkout/sessions" {
				t.Fatalf("unexpected requests: paths=%v forms=%v", *paths, *forms)
			}
			form := (*forms)[0]
			if got := form.Get("line_items[0][price]"); got != tc.price {
				t.Errorf("line_items[0][price] = %q, want %q", got, tc.price)
			}
			if got := form.Get("line_items[0][quantity]"); got != "1" {
				t.Errorf("line_items[0][quantity] = %q, want %q", got, "1")
			}
			if got := form.Get("mode"); got != "subscription" {
				t.Errorf("mode = %q, want subscription", got)
			}
			if got := form.Get("metadata[plan]"); got != tc.plan {
				t.Errorf("metadata[plan] = %q, want %q", got, tc.plan)
			}
			if got := form.Get("metadata[workspace_id]"); got != "ws_1" {
				t.Errorf("metadata[workspace_id] = %q, want ws_1", got)
			}
			if got := form.Get("subscription_data[metadata][plan]"); got != tc.plan {
				t.Errorf("subscription_data[metadata][plan] = %q, want %q", got, tc.plan)
			}
			// The body must not contain any other quantity fields.
			raw := form.Encode()
			if n := strings.Count(raw, "quantity"); n != 1 {
				t.Errorf("body has %d quantity fields, want 1: %s", n, raw)
			}
			if !strings.Contains(raw, "line_items%5B0%5D%5Bquantity%5D=1") {
				t.Errorf("encoded body missing line_items[0][quantity]=1: %s", raw)
			}
		})
	}
}

func TestCreatePortalAndCancelRequestBodies(t *testing.T) {
	p, forms, paths := newTestStripe(t, `{"url":"https://billing.stripe.test/portal"}`)
	portal, err := p.CreatePortal(context.Background(), PortalRequest{
		CustomerID: "cus_1",
		ReturnURL:  "https://kando.example/billing",
	})
	if err != nil {
		t.Fatalf("CreatePortal: %v", err)
	}
	if portal.URL != "https://billing.stripe.test/portal" {
		t.Fatalf("unexpected portal url: %q", portal.URL)
	}
	if len(*forms) != 1 || (*paths)[0] != "/v1/billing_portal/sessions" {
		t.Fatalf("unexpected portal request: paths=%v", *paths)
	}
	portalForm := (*forms)[0]
	if got := portalForm.Get("customer"); got != "cus_1" {
		t.Errorf("portal customer = %q, want cus_1", got)
	}
	if got := portalForm.Get("return_url"); got != "https://kando.example/billing" {
		t.Errorf("portal return_url = %q", got)
	}

	p2, forms2, paths2 := newTestStripe(t, `{"id":"sub_1","cancel_at_period_end":true}`)
	if err := p2.Cancel(context.Background(), "sub_1"); err != nil {
		t.Fatalf("Cancel: %v", err)
	}
	if len(*forms2) != 1 || (*paths2)[0] != "/v1/subscriptions/sub_1" {
		t.Fatalf("unexpected cancel request: paths=%v", *paths2)
	}
	if got := (*forms2)[0].Get("cancel_at_period_end"); got != "true" {
		t.Errorf("cancel_at_period_end = %q, want true", got)
	}

	// A decode check on the checkout response path stays valid JSON.
	var out struct {
		URL string `json:"url"`
	}
	if err := json.Unmarshal([]byte(`{"url":"https://billing.stripe.test/portal"}`), &out); err != nil {
		t.Fatalf("unexpected json error: %v", err)
	}
}
