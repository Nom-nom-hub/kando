// Package billing is the single billing layer for hosted Kando. It defines one
// Provider interface with two implementations: Stripe (configured only by
// environment variables) and a built-in test provider used when keys are
// missing so the whole flow works with zero external accounts.
package billing

import (
	"context"
	"errors"
	"strings"
	"time"
)

// CheckoutRequest asks the provider for a hosted checkout session.
type CheckoutRequest struct {
	WorkspaceID   string
	UserID        string
	PlanID        string
	PlanName      string
	CustomerEmail string
	SuccessURL    string
	CancelURL     string
}

// CheckoutSession is the provider's hosted checkout page.
type CheckoutSession struct {
	ID  string `json:"id"`
	URL string `json:"url"`
}

// PortalRequest asks the provider for a customer billing portal session.
type PortalRequest struct {
	CustomerID string
	ReturnURL  string
}

// PortalSession is the provider's customer portal page.
type PortalSession struct {
	URL string `json:"url"`
}

// Invoice is one invoice shown on the billing page.
type Invoice struct {
	ID          string `json:"id"`
	Number      string `json:"number"`
	AmountCents int64  `json:"amountCents"`
	Currency    string `json:"currency"`
	Status      string `json:"status"`
	Description string `json:"description"`
	PeriodStart string `json:"periodStart"`
	PeriodEnd   string `json:"periodEnd"`
	CreatedAt   string `json:"createdAt"`
	URL         string `json:"url,omitempty"`
}

// Event is one normalized billing event. Stripe webhooks and the test
// provider both produce these, and the server handles them with one function.
type Event struct {
	ID                string
	Type              string
	WorkspaceID       string
	UserID            string
	PlanID            string
	CustomerID        string
	SubscriptionID    string
	Status            string
	CurrentPeriodEnd  string
	CancelAtPeriodEnd bool
	Invoice           *Invoice
}

// Provider is the single billing interface.
type Provider interface {
	// Name is "stripe" or "test".
	Name() string
	// TestMode is true for the built-in test provider.
	TestMode() bool
	CreateCheckout(ctx context.Context, req CheckoutRequest) (CheckoutSession, error)
	CreatePortal(ctx context.Context, req PortalRequest) (PortalSession, error)
	ListInvoices(ctx context.Context, customerID string) ([]Invoice, error)
	Cancel(ctx context.Context, subscriptionID string) error
	ParseWebhook(payload []byte, signature string, now func() time.Time) (Event, error)
}

// ErrUnknownWorkspace is returned when a webhook event cannot be matched to a
// workspace yet. The webhook handler answers 500 so the provider retries.
var ErrUnknownWorkspace = errors.New("billing event workspace is not known yet")

// Options are read from environment variables by the server.
type Options struct {
	Provider      string
	SecretKey     string
	WebhookSecret string
	PricePro      string
	PriceTeam     string
	BaseURL       string
	APIBase       string
}

// FromOptions picks the billing provider. Stripe needs a secret key, a webhook
// secret and both price ids; when any is missing the built-in test provider
// runs instead and the note explains why.
func FromOptions(o Options) (Provider, string) {
	base := strings.TrimRight(strings.TrimSpace(o.BaseURL), "/")
	name := strings.ToLower(strings.TrimSpace(o.Provider))
	if name == "" {
		name = "test"
	}
	if name == "stripe" {
		missing := []string{}
		if strings.TrimSpace(o.SecretKey) == "" {
			missing = append(missing, "STRIPE_SECRET_KEY")
		}
		if strings.TrimSpace(o.WebhookSecret) == "" {
			missing = append(missing, "STRIPE_WEBHOOK_SECRET")
		}
		if strings.TrimSpace(o.PricePro) == "" {
			missing = append(missing, "STRIPE_PRICE_PRO")
		}
		if strings.TrimSpace(o.PriceTeam) == "" {
			missing = append(missing, "STRIPE_PRICE_TEAM")
		}
		if len(missing) > 0 {
			return NewTestProvider(base), "Stripe keys are missing (" + strings.Join(missing, ", ") + "). Using the built-in test provider."
		}
		apiBase := strings.TrimRight(strings.TrimSpace(o.APIBase), "/")
		if apiBase == "" {
			apiBase = "https://api.stripe.com"
		}
		return &StripeProvider{
			SecretKey:     strings.TrimSpace(o.SecretKey),
			WebhookSecret: strings.TrimSpace(o.WebhookSecret),
			PricePro:      strings.TrimSpace(o.PricePro),
			PriceTeam:     strings.TrimSpace(o.PriceTeam),
			BaseURL:       base,
			APIBase:       apiBase,
		}, ""
	}
	if name != "test" {
		return NewTestProvider(base), "Unknown billing provider " + name + ". Using the built-in test provider."
	}
	return NewTestProvider(base), ""
}
