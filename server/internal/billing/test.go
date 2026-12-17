package billing

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
)

// TestProvider is the built-in billing provider for test mode. It needs no
// external account or key: checkout returns a local test-checkout page and the
// server simulates success, cancel, renewal, failed payment and cancellation
// through the same billing handlers the Stripe webhook uses.
type TestProvider struct {
	mu       sync.Mutex
	baseURL  string
	seq      int
	sessions map[string]CheckoutRequest
	invoices map[string][]Invoice
	// ListInvoicesFn, when set by the server, reads stored invoices so the
	// invoices list survives restarts.
	ListInvoicesFn func(ctx context.Context, customerID string) ([]Invoice, error)
}

// NewTestProvider creates a test provider. baseURL is used for local links.
func NewTestProvider(baseURL string) *TestProvider {
	return &TestProvider{
		baseURL:  strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		sessions: map[string]CheckoutRequest{},
		invoices: map[string][]Invoice{},
	}
}

// Name returns "test".
func (p *TestProvider) Name() string { return "test" }

// TestMode returns true.
func (p *TestProvider) TestMode() bool { return true }

// TestCustomerID is the customer id the test provider uses for a workspace.
func TestCustomerID(workspaceID string) string { return "test_cus_" + workspaceID }

// TestSubscriptionID is the subscription id the test provider uses.
func TestSubscriptionID(workspaceID string) string { return "test_sub_" + workspaceID }

// CreateCheckout stores a checkout request and returns the local test page.
func (p *TestProvider) CreateCheckout(ctx context.Context, req CheckoutRequest) (CheckoutSession, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.seq++
	id := fmt.Sprintf("test_cs_%d", p.seq)
	p.sessions[id] = req
	url := p.baseURL + "/billing/test-checkout?session=" + id
	return CheckoutSession{ID: id, URL: url}, nil
}

// Session returns a stored checkout request.
func (p *TestProvider) Session(id string) (CheckoutRequest, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	req, ok := p.sessions[id]
	return req, ok
}

// CreatePortal returns a local link back to the billing page. In test mode the
// billing page itself holds the "manage billing" test actions.
func (p *TestProvider) CreatePortal(ctx context.Context, req PortalRequest) (PortalSession, error) {
	url := req.ReturnURL
	if url == "" {
		url = p.baseURL + "/billing"
	}
	if strings.Contains(url, "?") {
		url += "&portal=test"
	} else {
		url += "?portal=test"
	}
	return PortalSession{URL: url}, nil
}

// ListInvoices returns the stored test invoices for a customer.
func (p *TestProvider) ListInvoices(ctx context.Context, customerID string) ([]Invoice, error) {
	if p.ListInvoicesFn != nil {
		return p.ListInvoicesFn(ctx, customerID)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	list := p.invoices[customerID]
	out := make([]Invoice, len(list))
	copy(out, list)
	return out, nil
}

// AddInvoice stores an invoice in memory as a fallback.
func (p *TestProvider) AddInvoice(customerID string, inv Invoice) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.invoices[customerID] = append(p.invoices[customerID], inv)
}

// Cancel is a no-op for the test provider: the server applies cancellation
// directly by handling the customer.subscription.deleted event.
func (p *TestProvider) Cancel(ctx context.Context, subscriptionID string) error {
	return nil
}

// ParseWebhook is not used by the test provider.
func (p *TestProvider) ParseWebhook(payload []byte, signature string, now func() time.Time) (Event, error) {
	return Event{}, errors.New("The test billing provider does not use webhooks. Use the test billing buttons.")
}
