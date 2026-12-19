package billing

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// StripeProvider talks to the Stripe API with plain HTTPS calls. It is
// configured only by environment variables (secret key, webhook secret, price
// ids, base URL). No Stripe SDK is needed.
type StripeProvider struct {
	SecretKey     string
	WebhookSecret string
	PricePro      string
	PriceTeam     string
	BaseURL       string
	APIBase       string
	Client        *http.Client
}

// Name returns "stripe".
func (p *StripeProvider) Name() string { return "stripe" }

// TestMode returns false.
func (p *StripeProvider) TestMode() bool { return false }

func (p *StripeProvider) httpClient() *http.Client {
	if p.Client != nil {
		return p.Client
	}
	return &http.Client{Timeout: 20 * time.Second}
}

func (p *StripeProvider) apiBase() string {
	if strings.TrimSpace(p.APIBase) != "" {
		return strings.TrimRight(p.APIBase, "/")
	}
	return "https://api.stripe.com"
}

func (p *StripeProvider) priceFor(planID string) string {
	switch strings.ToLower(planID) {
	case "pro":
		return p.PricePro
	case "team":
		return p.PriceTeam
	}
	return ""
}

func (p *StripeProvider) planForPrice(priceID string) string {
	switch strings.TrimSpace(priceID) {
	case p.PricePro:
		return "pro"
	case p.PriceTeam:
		return "team"
	}
	return ""
}

func (p *StripeProvider) postForm(ctx context.Context, path string, form url.Values) ([]byte, error) {
	if strings.TrimSpace(p.SecretKey) == "" {
		return nil, errors.New("STRIPE_SECRET_KEY is not set")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.apiBase()+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+p.SecretKey)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	return p.do(req)
}

func (p *StripeProvider) get(ctx context.Context, path string) ([]byte, error) {
	if strings.TrimSpace(p.SecretKey) == "" {
		return nil, errors.New("STRIPE_SECRET_KEY is not set")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.apiBase()+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+p.SecretKey)
	return p.do(req)
}

func (p *StripeProvider) do(req *http.Request) ([]byte, error) {
	resp, err := p.httpClient().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(body))
		if len(msg) > 300 {
			msg = msg[:300]
		}
		return nil, fmt.Errorf("Stripe returned status %d: %s", resp.StatusCode, msg)
	}
	return body, nil
}

// CreateCheckout creates a Stripe Checkout session in subscription mode.
func (p *StripeProvider) CreateCheckout(ctx context.Context, req CheckoutRequest) (CheckoutSession, error) {
	price := p.priceFor(req.PlanID)
	if price == "" {
		return CheckoutSession{}, fmt.Errorf("no Stripe price id is set for the %s plan", req.PlanID)
	}
	form := url.Values{}
	form.Set("mode", "subscription")
	form.Set("success_url", req.SuccessURL)
	form.Set("cancel_url", req.CancelURL)
	form.Set("client_reference_id", req.WorkspaceID)
	form.Set("line_items[0][price]", price)
	// Stripe requires a quantity on every line item. Team is one flat price for
	// the workspace and Pro is one seat for the buying user. No adjustable
	// quantity and no per-seat metadata.
	form.Set("line_items[0][quantity]", "1")
	form.Set("metadata[workspace_id]", req.WorkspaceID)
	form.Set("metadata[plan]", req.PlanID)
	form.Set("subscription_data[metadata][workspace_id]", req.WorkspaceID)
	form.Set("subscription_data[metadata][plan]", req.PlanID)
	if strings.TrimSpace(req.UserID) != "" {
		form.Set("metadata[user_id]", req.UserID)
		form.Set("subscription_data[metadata][user_id]", req.UserID)
	}
	if strings.TrimSpace(req.CustomerEmail) != "" {
		form.Set("customer_email", strings.TrimSpace(req.CustomerEmail))
	}
	body, err := p.postForm(ctx, "/v1/checkout/sessions", form)
	if err != nil {
		return CheckoutSession{}, err
	}
	var out struct {
		ID  string `json:"id"`
		URL string `json:"url"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return CheckoutSession{}, err
	}
	if out.URL == "" {
		return CheckoutSession{}, errors.New("Stripe did not return a checkout URL")
	}
	return CheckoutSession{ID: out.ID, URL: out.URL}, nil
}

// CreatePortal creates a Stripe customer portal session.
func (p *StripeProvider) CreatePortal(ctx context.Context, req PortalRequest) (PortalSession, error) {
	form := url.Values{}
	form.Set("customer", req.CustomerID)
	form.Set("return_url", req.ReturnURL)
	body, err := p.postForm(ctx, "/v1/billing_portal/sessions", form)
	if err != nil {
		return PortalSession{}, err
	}
	var out struct {
		URL string `json:"url"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return PortalSession{}, err
	}
	if out.URL == "" {
		return PortalSession{}, errors.New("Stripe did not return a portal URL")
	}
	return PortalSession{URL: out.URL}, nil
}

// Cancel asks Stripe to cancel the subscription at the end of the period.
func (p *StripeProvider) Cancel(ctx context.Context, subscriptionID string) error {
	form := url.Values{}
	form.Set("cancel_at_period_end", "true")
	_, err := p.postForm(ctx, "/v1/subscriptions/"+url.PathEscape(subscriptionID), form)
	return err
}

// ListInvoices lists the newest invoices for a Stripe customer.
func (p *StripeProvider) ListInvoices(ctx context.Context, customerID string) ([]Invoice, error) {
	if strings.TrimSpace(customerID) == "" {
		return []Invoice{}, nil
	}
	body, err := p.get(ctx, "/v1/invoices?limit=20&customer="+url.QueryEscape(customerID))
	if err != nil {
		return nil, err
	}
	var out struct {
		Data []struct {
			ID               string `json:"id"`
			Number           string `json:"number"`
			AmountPaid       int64  `json:"amount_paid"`
			AmountDue        int64  `json:"amount_due"`
			Currency         string `json:"currency"`
			Status           string `json:"status"`
			Description      string `json:"description"`
			PeriodStart      int64  `json:"period_start"`
			PeriodEnd        int64  `json:"period_end"`
			Created          int64  `json:"created"`
			HostedInvoiceURL string `json:"hosted_invoice_url"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &out); err != nil {
		return nil, err
	}
	list := make([]Invoice, 0, len(out.Data))
	for _, inv := range out.Data {
		amount := inv.AmountPaid
		if amount == 0 && inv.Status != "paid" {
			amount = inv.AmountDue
		}
		list = append(list, Invoice{
			ID:          inv.ID,
			Number:      inv.Number,
			AmountCents: amount,
			Currency:    inv.Currency,
			Status:      inv.Status,
			Description: inv.Description,
			PeriodStart: unixTime(inv.PeriodStart),
			PeriodEnd:   unixTime(inv.PeriodEnd),
			CreatedAt:   unixTime(inv.Created),
			URL:         inv.HostedInvoiceURL,
		})
	}
	return list, nil
}

func unixTime(sec int64) string {
	if sec <= 0 {
		return ""
	}
	return time.Unix(sec, 0).UTC().Format(time.RFC3339)
}

// VerifyStripeSignature checks the Stripe-Signature header against the raw
// payload. It returns an error for a missing or bad signature or a timestamp
// older than five minutes.
func VerifyStripeSignature(payload []byte, header, secret string, now time.Time, tolerance time.Duration) error {
	if strings.TrimSpace(secret) == "" {
		return errors.New("webhook secret is not configured")
	}
	if strings.TrimSpace(header) == "" {
		return errors.New("missing Stripe-Signature header")
	}
	var timestamp int64
	var signatures []string
	for _, part := range strings.Split(header, ",") {
		part = strings.TrimSpace(part)
		key, value, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		switch key {
		case "t":
			timestamp, _ = strconv.ParseInt(value, 10, 64)
		case "v1":
			if value != "" {
				signatures = append(signatures, value)
			}
		}
	}
	if timestamp == 0 || len(signatures) == 0 {
		return errors.New("the Stripe-Signature header is not valid")
	}
	if tolerance > 0 {
		age := now.Sub(time.Unix(timestamp, 0))
		if age < -tolerance || age > tolerance {
			return errors.New("the webhook timestamp is outside the allowed window")
		}
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(timestamp, 10)))
	mac.Write([]byte("."))
	mac.Write(payload)
	expected := mac.Sum(nil)
	for _, sig := range signatures {
		got, err := hex.DecodeString(sig)
		if err != nil {
			continue
		}
		if hmac.Equal(expected, got) {
			return nil
		}
	}
	return errors.New("the webhook signature is not valid")
}

type stripeEvent struct {
	ID   string `json:"id"`
	Type string `json:"type"`
	Data struct {
		Object map[string]any `json:"object"`
	} `json:"data"`
}

// ParseWebhook checks the signature and maps a Stripe event to a billing Event.
func (p *StripeProvider) ParseWebhook(payload []byte, signature string, now func() time.Time) (Event, error) {
	nowTime := time.Now()
	if now != nil {
		nowTime = now()
	}
	if err := VerifyStripeSignature(payload, signature, p.WebhookSecret, nowTime, 5*time.Minute); err != nil {
		return Event{}, err
	}
	var raw stripeEvent
	if err := json.Unmarshal(payload, &raw); err != nil {
		return Event{}, errors.New("the webhook payload is not valid JSON")
	}
	if raw.ID == "" || raw.Type == "" {
		return Event{}, errors.New("the webhook payload has no event id or type")
	}
	obj := raw.Data.Object
	ev := Event{ID: raw.ID, Type: raw.Type}
	meta := mapField(obj, "metadata")

	switch raw.Type {
	case "checkout.session.completed":
		ev.Type = "checkout.session.completed"
		ev.WorkspaceID = firstNonEmpty(str(meta, "workspace_id"), str(obj, "client_reference_id"))
		ev.UserID = str(meta, "user_id")
		ev.PlanID = strings.ToLower(str(meta, "plan"))
		ev.CustomerID = str(obj, "customer")
		ev.SubscriptionID = str(obj, "subscription")
		ev.Status = "active"
	case "invoice.paid", "invoice.payment_succeeded":
		ev.Type = "invoice.paid"
		ev.CustomerID = str(obj, "customer")
		ev.SubscriptionID = str(obj, "subscription")
		ev.Status = "active"
		inv := &Invoice{
			ID:          str(obj, "id"),
			Number:      str(obj, "number"),
			AmountCents: int64Field(obj, "amount_paid"),
			Currency:    firstNonEmpty(str(obj, "currency"), "usd"),
			Status:      firstNonEmpty(str(obj, "status"), "paid"),
			Description: str(obj, "description"),
			PeriodStart: unixTime(int64Field(obj, "period_start")),
			PeriodEnd:   unixTime(int64Field(obj, "period_end")),
			CreatedAt:   unixTime(int64Field(obj, "created")),
			URL:         str(obj, "hosted_invoice_url"),
		}
		if lines, ok := obj["lines"].(map[string]any); ok {
			if data, ok := lines["data"].([]any); ok && len(data) > 0 {
				if first, ok := data[0].(map[string]any); ok {
					if inv.Description == "" {
						inv.Description = str(first, "description")
					}
					if price := mapField(first, "price"); price != nil {
						if plan := p.planForPrice(str(price, "id")); plan != "" {
							ev.PlanID = plan
						}
					}
				}
			}
		}
		if ev.PlanID == "" {
			if price := mapField(obj, "price"); price != nil {
				ev.PlanID = p.planForPrice(str(price, "id"))
			}
		}
		if details := mapField(obj, "subscription_details"); details != nil {
			if m := mapField(details, "metadata"); m != nil {
				if ev.WorkspaceID == "" {
					ev.WorkspaceID = str(m, "workspace_id")
				}
				if ev.UserID == "" {
					ev.UserID = str(m, "user_id")
				}
			}
		}
		if ev.WorkspaceID == "" && meta != nil {
			ev.WorkspaceID = str(meta, "workspace_id")
		}
		if ev.UserID == "" && meta != nil {
			ev.UserID = str(meta, "user_id")
		}
		ev.Invoice = inv
	case "invoice.payment_failed":
		ev.Type = "invoice.payment_failed"
		ev.CustomerID = str(obj, "customer")
		ev.SubscriptionID = str(obj, "subscription")
		ev.Status = "past_due"
		inv := &Invoice{
			ID:          str(obj, "id"),
			Number:      str(obj, "number"),
			AmountCents: int64Field(obj, "amount_due"),
			Currency:    firstNonEmpty(str(obj, "currency"), "usd"),
			Status:      firstNonEmpty(str(obj, "status"), "open"),
			Description: str(obj, "description"),
			PeriodStart: unixTime(int64Field(obj, "period_start")),
			PeriodEnd:   unixTime(int64Field(obj, "period_end")),
			CreatedAt:   unixTime(int64Field(obj, "created")),
			URL:         str(obj, "hosted_invoice_url"),
		}
		if details := mapField(obj, "subscription_details"); details != nil {
			if m := mapField(details, "metadata"); m != nil {
				if ev.WorkspaceID == "" {
					ev.WorkspaceID = str(m, "workspace_id")
				}
				if ev.UserID == "" {
					ev.UserID = str(m, "user_id")
				}
			}
		}
		if ev.WorkspaceID == "" && meta != nil {
			ev.WorkspaceID = str(meta, "workspace_id")
		}
		if ev.UserID == "" && meta != nil {
			ev.UserID = str(meta, "user_id")
		}
		ev.Invoice = inv
	case "customer.subscription.updated", "customer.subscription.deleted":
		ev.CustomerID = str(obj, "customer")
		ev.SubscriptionID = str(obj, "id")
		ev.PlanID = strings.ToLower(str(meta, "plan"))
		ev.UserID = str(meta, "user_id")
		if items := mapField(obj, "items"); items != nil {
			if data, ok := items["data"].([]any); ok && len(data) > 0 {
				if first, ok := data[0].(map[string]any); ok {
					if price := mapField(first, "price"); price != nil {
						if plan := p.planForPrice(str(price, "id")); plan != "" && ev.PlanID == "" {
							ev.PlanID = plan
						}
					}
				}
			}
		}
		if meta != nil && ev.WorkspaceID == "" {
			ev.WorkspaceID = str(meta, "workspace_id")
		}
		if meta != nil && ev.UserID == "" {
			ev.UserID = str(meta, "user_id")
		}
		end := unixTime(int64Field(obj, "current_period_end"))
		ev.CurrentPeriodEnd = end
		ev.CancelAtPeriodEnd = boolField(obj, "cancel_at_period_end")
		if raw.Type == "customer.subscription.deleted" {
			ev.Type = "customer.subscription.deleted"
			ev.Status = "canceled"
		} else {
			ev.Type = "customer.subscription.updated"
			ev.Status = mapStripeStatus(str(obj, "status"))
		}
	}
	return ev, nil
}

func mapStripeStatus(status string) string {
	switch strings.ToLower(strings.TrimSpace(status)) {
	case "active", "trialing":
		return "active"
	case "past_due":
		return "past_due"
	case "canceled", "unpaid", "incomplete_expired":
		return "canceled"
	default:
		return "active"
	}
}

func str(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if v, ok := m[key].(string); ok {
		return strings.TrimSpace(v)
	}
	return ""
}

func mapField(m map[string]any, key string) map[string]any {
	if m == nil {
		return nil
	}
	if v, ok := m[key].(map[string]any); ok {
		return v
	}
	return nil
}

func intField(m map[string]any, key string) int {
	if m == nil {
		return 0
	}
	switch v := m[key].(type) {
	case string:
		n, _ := strconv.Atoi(strings.TrimSpace(v))
		return n
	case float64:
		return int(v)
	case int:
		return v
	}
	return 0
}

func int64Field(m map[string]any, key string) int64 {
	if m == nil {
		return 0
	}
	switch v := m[key].(type) {
	case float64:
		return int64(v)
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(v), 10, 64)
		return n
	case int64:
		return v
	}
	return 0
}

func boolField(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	if v, ok := m[key].(bool); ok {
		return v
	}
	return false
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
