package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"kando/internal/auth"
	"kando/internal/billing"
	"kando/internal/licensing"
	"kando/internal/store"
)

// ---------- hosted sign-up ----------

func (s *Server) hostedSignup(w http.ResponseWriter, r *http.Request, email, name, password, workspaceNameRaw string) {
	ctx := r.Context()
	mode := s.signupMode(ctx)
	if mode == "closed" {
		writeErr(w, http.StatusForbidden, "Sign-up is closed on this server. Ask for an invite link.")
		return
	}
	wsName, msg := validateWorkspaceName(workspaceNameRaw)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if existing, err := s.store.GetUserByEmail(ctx, email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	}
	if mode == "waitlist" {
		if existing, err := s.store.GetWaitingSignupByEmail(ctx, email); err == nil && existing != nil {
			writeErr(w, http.StatusConflict, "This email is already on the waiting list. We will email you when sign-ups open.")
			return
		}
		hash, err := auth.HashPassword(password)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save your request.")
			return
		}
		id, err := auth.NewID("wait")
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save your request.")
			return
		}
		now := s.now()
		req := &store.SignupRequest{
			ID:            id,
			Email:         email,
			DisplayName:   name,
			WorkspaceName: wsName,
			PasswordHash:  hash,
			Status:        "waiting",
			CreatedAt:     store.FormatTime(now),
		}
		if err := s.store.CreateSignupRequest(ctx, req); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save your request.")
			return
		}
		s.sendEmail(ctx, "", email, "waiting_list_confirmation", map[string]string{
			"Name": name, "Workspace": wsName,
		})
		writeJSON(w, http.StatusAccepted, authResponse{
			Authenticated: false,
			Waitlisted:    true,
			Message:       "You are on the waiting list. We will email you when your workspace is ready.",
			Server:        s.serverInfoFor(r),
		})
		return
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	id, err := auth.NewID("usr")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the account.")
		return
	}
	now := s.now()
	ts := store.FormatTime(now)
	wsID, err := s.createWorkspace(ctx, wsName, "", now)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the workspace.")
		return
	}
	user := &store.User{
		ID:           id,
		Email:        email,
		DisplayName:  name,
		PasswordHash: hash,
		IsAdmin:      true,
		CreatedAt:    ts,
		LastLoginAt:  ts,
		LastSeenAt:   ts,
	}
	if err := s.store.CreateUser(ctx, user); err != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists. Sign in instead.")
		return
	}
	if err := s.store.AddMembership(ctx, wsID, id, "Admin", ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add the account to the workspace.")
		return
	}
	verificationSent := s.sendVerificationEmail(ctx, wsID, user, wsName)
	s.sendEmail(ctx, wsID, email, "welcome", map[string]string{
		"Name": name, "Workspace": wsName, "Plan": "Free", "Link": s.emailLink("/"),
	})
	if _, err := s.setSessionCookie(w, r, id); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not start a session.")
		return
	}
	writeJSON(w, http.StatusCreated, authResponse{
		Authenticated:    true,
		User:             s.viewUser(user),
		Role:             "Admin",
		Server:           s.serverInfoFor(r),
		Workspace:        &WorkspaceRef{ID: wsID, Name: wsName},
		VerificationSent: verificationSent,
	})
}

// ---------- plans (public) ----------

func (s *Server) handlePlans(w http.ResponseWriter, r *http.Request) {
	info := s.serverInfo(r.Context())
	writeJSON(w, http.StatusOK, map[string]any{
		"plans":    licensing.PlanList(),
		"provider": info.BillingProvider,
		"testMode": info.TestMode,
		"note":     info.BillingNote,
		"hosted":   s.IsHosted(),
	})
}

// ---------- billing ----------

type billingSubscriptionView struct {
	Plan              string `json:"plan"`
	PlanName          string `json:"planName"`
	Status            string `json:"status"`
	Provider          string `json:"provider"`
	Seats             int    `json:"seats"`
	CurrentPeriodEnd  string `json:"currentPeriodEnd"`
	CancelAtPeriodEnd bool   `json:"cancelAtPeriodEnd"`
	CustomerID        string `json:"customerId,omitempty"`
	SubscriptionID    string `json:"subscriptionId,omitempty"`
}

type billingOverview struct {
	Hosted       bool                    `json:"hosted"`
	Plan         licensing.Plan          `json:"plan"`
	Subscription billingSubscriptionView `json:"subscription"`
	Entitlements licensing.Entitlements  `json:"entitlements"`
	Plans        []licensing.Plan        `json:"plans"`
	Invoices     []billing.Invoice       `json:"invoices"`
	Provider     string                  `json:"provider"`
	TestMode     bool                    `json:"testMode"`
	Note         string                  `json:"note,omitempty"`
	CanManage    bool                    `json:"canManage"`
	License      map[string]any          `json:"license,omitempty"`
}

func (s *Server) storedInvoicesAsBilling(ctx context.Context, workspaceID string) []billing.Invoice {
	records, err := s.store.ListInvoices(ctx, workspaceID)
	if err != nil {
		return []billing.Invoice{}
	}
	out := make([]billing.Invoice, 0, len(records))
	for _, r := range records {
		out = append(out, billing.Invoice{
			ID: r.ID, Number: r.Number, AmountCents: r.AmountCents, Currency: r.Currency,
			Status: r.Status, Description: r.Description, PeriodStart: r.PeriodStart,
			PeriodEnd: r.PeriodEnd, CreatedAt: r.CreatedAt, URL: r.URL,
		})
	}
	return out
}

func (s *Server) handleBillingOverview(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	info := s.serverInfo(ctx)
	ent, err := s.entitlements(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check the workspace plan.")
		return
	}
	out := billingOverview{
		Hosted:       s.IsHosted(),
		Entitlements: ent,
		Plans:        licensing.PlanList(),
		Invoices:     []billing.Invoice{},
		Provider:     info.BillingProvider,
		TestMode:     info.TestMode,
		Note:         info.BillingNote,
		CanManage:    m.Role == "Admin",
	}
	if !s.IsHosted() {
		free, _ := licensing.PlanByID("free")
		out.Plan = free
		out.Subscription = billingSubscriptionView{Plan: "selfhosted", PlanName: "Self-hosted", Status: "active", Provider: "selfhosted"}
		key, _ := s.store.GetSetting(ctx, settingLicenseKey)
		out.License = map[string]any{"key": key, "info": licensing.Verify(key, s.now())}
		writeJSON(w, http.StatusOK, out)
		return
	}
	wp, plan, err := s.planFor(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check the workspace plan.")
		return
	}
	out.Plan = plan
	if effective, ok := licensing.PlanByID(ent.Plan); ok {
		// A canceled or expired subscription falls back to Free limits, so the
		// billing page shows the effective plan and explains the change.
		out.Plan = effective
	}
	out.Subscription = billingSubscriptionView{
		Plan: wp.Plan, PlanName: plan.Name, Status: wp.Status, Provider: wp.Provider,
		Seats: wp.Seats, CurrentPeriodEnd: wp.CurrentPeriodEnd, CancelAtPeriodEnd: wp.CancelAtPeriodEnd,
		CustomerID: wp.CustomerID, SubscriptionID: wp.SubscriptionID,
	}
	if s.billing != nil {
		if s.billing.TestMode() {
			out.Invoices = s.storedInvoicesAsBilling(ctx, wsID)
		} else if wp.CustomerID != "" {
			if list, err := s.billing.ListInvoices(ctx, wp.CustomerID); err == nil {
				out.Invoices = list
			} else {
				out.Invoices = s.storedInvoicesAsBilling(ctx, wsID)
			}
		}
	}
	writeJSON(w, http.StatusOK, out)
}

type checkoutRequest struct {
	Plan  string `json:"plan"`
	Seats int    `json:"seats"`
}

func (s *Server) handleBillingCheckout(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if !s.IsHosted() {
		writeErr(w, http.StatusBadRequest, "Plans and billing are for hosted Kando. This is a self-hosted server.")
		return
	}
	var req checkoutRequest
	if !readJSON(w, r, &req) {
		return
	}
	plan, ok := licensing.PlanByID(req.Plan)
	if !ok || plan.ID == "free" {
		writeErr(w, http.StatusBadRequest, "Pick Pro or Team to upgrade.")
		return
	}
	if !plan.Available {
		writeErr(w, http.StatusBadRequest, "The "+plan.Name+" plan is a later option and is not on sale yet.")
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	seats := 1
	if plan.PerSeat {
		seats = req.Seats
		if seats < 1 {
			ent, _ := s.entitlements(ctx, wsID)
			seats = ent.ActiveUsers
			if seats < 1 {
				seats = 1
			}
		}
		if seats > licensing.MaxSeats {
			writeErr(w, http.StatusBadRequest, "That seat count is too large.")
			return
		}
	}
	session, err := s.billing.CreateCheckout(ctx, billing.CheckoutRequest{
		WorkspaceID:   wsID,
		PlanID:        plan.ID,
		PlanName:      plan.Name,
		CustomerEmail: user.Email,
		Seats:         seats,
		SuccessURL:    s.emailLink("/billing?checkout=success"),
		CancelURL:     s.emailLink("/billing?checkout=cancel"),
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, "Could not start checkout: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"url":       session.URL,
		"sessionId": session.ID,
		"provider":  s.billing.Name(),
	})
}

func (s *Server) handleBillingPortal(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if !s.IsHosted() {
		writeErr(w, http.StatusBadRequest, "Billing is only used on hosted Kando.")
		return
	}
	wp, _, err := s.planFor(r.Context(), m.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the plan.")
		return
	}
	if wp.CustomerID == "" {
		writeErr(w, http.StatusBadRequest, "Choose a paid plan first. A billing account is created at checkout.")
		return
	}
	portal, err := s.billing.CreatePortal(r.Context(), billing.PortalRequest{
		CustomerID: wp.CustomerID,
		ReturnURL:  s.emailLink("/billing"),
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, "Could not open the billing portal: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"url": portal.URL})
}

func (s *Server) handleBillingCancel(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if !s.IsHosted() {
		writeErr(w, http.StatusBadRequest, "Billing is only used on hosted Kando.")
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	wp, _, err := s.planFor(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the plan.")
		return
	}
	if wp.Plan == "free" || wp.SubscriptionID == "" || wp.Status == "canceled" {
		writeErr(w, http.StatusBadRequest, "There is no paid plan to cancel.")
		return
	}
	if s.billing.TestMode() {
		eventID, _ := auth.NewID("evt")
		ev := billing.Event{
			ID:             eventID,
			Type:           "customer.subscription.deleted",
			WorkspaceID:    wsID,
			CustomerID:     wp.CustomerID,
			SubscriptionID: wp.SubscriptionID,
			Status:         "canceled",
		}
		if err := s.handleBillingEvent(ctx, ev); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not cancel the plan.")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "canceled": true})
		return
	}
	if err := s.billing.Cancel(ctx, wp.SubscriptionID); err != nil {
		writeErr(w, http.StatusBadGateway, "Could not cancel the plan: "+err.Error())
		return
	}
	wp.CancelAtPeriodEnd = true
	wp.UpdatedAt = store.FormatTime(s.now())
	if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the plan.")
		return
	}
	s.reloadWorkspace(wsID, "billing-updated")
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "cancelAtPeriodEnd": true})
}

// handleBillingWebhook receives Stripe webhooks. The signature is checked on
// the raw body before any JSON is trusted, and event ids make retries safe.
func (s *Server) handleBillingWebhook(w http.ResponseWriter, r *http.Request) {
	if !s.IsHosted() || s.billing == nil || s.billing.TestMode() {
		writeErr(w, http.StatusBadRequest, "Webhooks are only used with the Stripe billing provider.")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Could not read the webhook body.")
		return
	}
	signature := r.Header.Get("Stripe-Signature")
	ev, err := s.billing.ParseWebhook(body, signature, s.now)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "The webhook signature is not valid.")
		return
	}
	if err := s.handleBillingEvent(r.Context(), ev); err != nil {
		if errors.Is(err, billing.ErrUnknownWorkspace) {
			writeErr(w, http.StatusInternalServerError, "The workspace for this billing event is not known yet.")
			return
		}
		writeErr(w, http.StatusInternalServerError, "Could not process the billing event.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"received": true, "type": ev.Type})
}

// handleBillingEvent applies one normalized billing event. Stripe webhooks and
// the built-in test provider both come through here. Event ids are recorded so
// a repeated event is a no-op.
func (s *Server) handleBillingEvent(ctx context.Context, ev billing.Event) error {
	now := s.now()
	nowStr := store.FormatTime(now)
	providerName := "test"
	if s.billing != nil {
		providerName = s.billing.Name()
	}
	if ev.ID == "" {
		ev.ID = fmt.Sprintf("evt_%d", now.UnixNano())
	}
	needsWorkspace := ev.Type == "checkout.session.completed" ||
		ev.Type == "invoice.paid" ||
		ev.Type == "invoice.payment_failed" ||
		ev.Type == "customer.subscription.updated" ||
		ev.Type == "customer.subscription.deleted"

	wsID := strings.TrimSpace(ev.WorkspaceID)
	var wp *store.WorkspacePlan
	if wsID != "" {
		p, err := s.store.GetWorkspacePlan(ctx, wsID)
		if err != nil {
			return err
		}
		wp = p
	} else if needsWorkspace {
		if ev.SubscriptionID != "" {
			if p, err := s.store.FindWorkspacePlanBySubscription(ctx, ev.SubscriptionID); err == nil {
				wp = p
				wsID = p.WorkspaceID
			}
		}
		if wp == nil && ev.CustomerID != "" {
			if p, err := s.store.FindWorkspacePlanByCustomer(ctx, ev.CustomerID); err == nil {
				wp = p
				wsID = p.WorkspaceID
			}
		}
	}
	if needsWorkspace && wp == nil {
		return billing.ErrUnknownWorkspace
	}
	fresh, err := s.store.RecordBillingEvent(ctx, ev.ID, providerName, ev.Type, wsID, nowStr)
	if err != nil {
		return err
	}
	if !fresh {
		return nil
	}
	if !needsWorkspace {
		return nil
	}

	switch ev.Type {
	case "checkout.session.completed":
		planID := strings.ToLower(ev.PlanID)
		plan, ok := licensing.PlanByID(planID)
		if !ok || plan.ID == "free" {
			plan, _ = licensing.PlanByID(wp.Plan)
		}
		seats := ev.Seats
		if seats < 1 {
			seats = 1
		}
		wp.Plan = plan.ID
		wp.Status = "active"
		wp.Provider = providerName
		wp.Seats = seats
		wp.CancelAtPeriodEnd = false
		wp.CurrentPeriodEnd = store.FormatTime(advancePeriod(now, plan))
		wp.UpdatedAt = nowStr
		if ev.CustomerID != "" {
			wp.CustomerID = ev.CustomerID
		} else if providerName == "test" {
			wp.CustomerID = billing.TestCustomerID(wsID)
		}
		if ev.SubscriptionID != "" {
			wp.SubscriptionID = ev.SubscriptionID
		} else if providerName == "test" {
			wp.SubscriptionID = billing.TestSubscriptionID(wsID)
		}
		if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
			return err
		}
		if ev.Invoice != nil {
			s.recordInvoice(ctx, wsID, wp.CustomerID, providerName, *ev.Invoice, nowStr, plan)
			s.sendBillingEmail(ctx, wsID, "payment_succeeded", plan, *ev.Invoice)
		}
		s.reloadWorkspace(wsID, "billing-updated")
	case "invoice.paid":
		plan, ok := licensing.PlanByID(wp.Plan)
		if ev.PlanID != "" {
			if p, ok2 := licensing.PlanByID(ev.PlanID); ok2 && p.ID != "free" {
				plan = p
				wp.Plan = p.ID
			}
		}
		if !ok && plan.ID == "" {
			plan, _ = licensing.PlanByID("free")
		}
		base := now
		if t := parseStoredTime(wp.CurrentPeriodEnd); t.After(now) {
			base = t
		}
		wp.Status = "active"
		wp.CurrentPeriodEnd = store.FormatTime(advancePeriod(base, plan))
		wp.UpdatedAt = nowStr
		if ev.CustomerID != "" && wp.CustomerID == "" {
			wp.CustomerID = ev.CustomerID
		}
		if ev.SubscriptionID != "" && wp.SubscriptionID == "" {
			wp.SubscriptionID = ev.SubscriptionID
		}
		if plan.PerSeat && ev.Seats > 0 {
			wp.Seats = ev.Seats
		}
		if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
			return err
		}
		if ev.Invoice != nil {
			s.recordInvoice(ctx, wsID, wp.CustomerID, providerName, *ev.Invoice, nowStr, plan)
			s.sendBillingEmail(ctx, wsID, "payment_succeeded", plan, *ev.Invoice)
		}
		s.reloadWorkspace(wsID, "billing-updated")
	case "invoice.payment_failed":
		plan, _ := licensing.PlanByID(wp.Plan)
		wp.Status = "past_due"
		wp.UpdatedAt = nowStr
		if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
			return err
		}
		if ev.Invoice != nil {
			s.recordInvoice(ctx, wsID, wp.CustomerID, providerName, *ev.Invoice, nowStr, plan)
			s.sendBillingEmail(ctx, wsID, "payment_failed", plan, *ev.Invoice)
		}
		s.reloadWorkspace(wsID, "billing-updated")
	case "customer.subscription.updated":
		if ev.Status != "" {
			wp.Status = ev.Status
		}
		if ev.Seats > 0 {
			wp.Seats = ev.Seats
		}
		if ev.PlanID != "" {
			if p, ok := licensing.PlanByID(ev.PlanID); ok && p.ID != "free" {
				wp.Plan = p.ID
			}
		}
		if ev.CurrentPeriodEnd != "" {
			if t := parseStoredTime(ev.CurrentPeriodEnd); !t.IsZero() {
				wp.CurrentPeriodEnd = store.FormatTime(t)
			}
		}
		wp.CancelAtPeriodEnd = ev.CancelAtPeriodEnd
		if ev.CustomerID != "" {
			wp.CustomerID = ev.CustomerID
		}
		if ev.SubscriptionID != "" {
			wp.SubscriptionID = ev.SubscriptionID
		}
		wp.UpdatedAt = nowStr
		if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
			return err
		}
		s.reloadWorkspace(wsID, "billing-updated")
	case "customer.subscription.deleted":
		plan, _ := licensing.PlanByID(wp.Plan)
		wp.Status = "canceled"
		wp.CancelAtPeriodEnd = false
		wp.UpdatedAt = nowStr
		if err := s.store.SaveWorkspacePlan(ctx, wp); err != nil {
			return err
		}
		s.sendBillingEmail(ctx, wsID, "plan_cancelled", plan, billing.Invoice{})
		s.reloadWorkspace(wsID, "billing-updated")
	}
	return nil
}

func advancePeriod(base time.Time, plan licensing.Plan) time.Time {
	switch plan.Interval {
	case "year":
		return base.AddDate(1, 0, 0)
	default:
		return base.AddDate(0, 1, 0)
	}
}

func parseStoredTime(raw string) time.Time {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return time.Time{}
	}
	if t, err := time.Parse(store.TimeLayout, raw); err == nil {
		return t
	}
	if t, err := time.Parse(time.RFC3339, raw); err == nil {
		return t
	}
	return time.Time{}
}

func storeTimeOr(raw, fallback string) string {
	if t := parseStoredTime(raw); !t.IsZero() {
		return store.FormatTime(t)
	}
	return fallback
}

func formatMoney(cents int64, currency string) string {
	if currency == "" {
		currency = "usd"
	}
	return fmt.Sprintf("$%.2f %s", float64(cents)/100, strings.ToUpper(currency))
}

func (s *Server) recordInvoice(ctx context.Context, wsID, customerID, provider string, inv billing.Invoice, nowStr string, plan licensing.Plan) {
	id := inv.ID
	if id == "" {
		id, _ = auth.NewID("inv")
	}
	created := storeTimeOr(inv.CreatedAt, nowStr)
	rec := &store.InvoiceRecord{
		ID:          id,
		WorkspaceID: wsID,
		CustomerID:  customerID,
		Provider:    provider,
		Number:      inv.Number,
		AmountCents: inv.AmountCents,
		Currency:    inv.Currency,
		Status:      inv.Status,
		Description: inv.Description,
		PeriodStart: storeTimeOr(inv.PeriodStart, ""),
		PeriodEnd:   storeTimeOr(inv.PeriodEnd, ""),
		CreatedAt:   created,
		URL:         inv.URL,
	}
	if rec.Description == "" && plan.Name != "" {
		rec.Description = plan.Name + " plan"
	}
	if rec.Currency == "" {
		rec.Currency = "usd"
	}
	if rec.Status == "" {
		rec.Status = "paid"
	}
	_ = s.store.AddInvoice(ctx, rec)
	if tp, ok := s.billing.(*billing.TestProvider); ok && customerID != "" {
		tp.AddInvoice(customerID, inv)
	}
}

func (s *Server) workspaceAdminEmails(ctx context.Context, workspaceID string) []string {
	memberships, err := s.store.ListMemberships(ctx, workspaceID)
	if err != nil {
		return nil
	}
	seen := map[string]bool{}
	var out []string
	for _, m := range memberships {
		if m.Role != "Admin" || m.Disabled {
			continue
		}
		email := auth.NormalizeEmail(m.Email)
		if email == "" || seen[email] {
			continue
		}
		seen[email] = true
		out = append(out, email)
	}
	return out
}

func (s *Server) sendBillingEmail(ctx context.Context, workspaceID, templateName string, plan licensing.Plan, inv billing.Invoice) {
	wsName := workspaceID
	if ws, err := s.loadWorkspace(ctx, workspaceID); err == nil {
		wsName = ws.Name
	}
	data := map[string]string{
		"Workspace": wsName,
		"Plan":      plan.Name,
		"FreeLimit": fmt.Sprintf("%d", licensing.FreeActiveUserLimit),
		"Link":      s.emailLink("/billing"),
		"Amount":    formatMoney(inv.AmountCents, inv.Currency),
		"Detail":    "",
	}
	if inv.Number != "" {
		data["Detail"] = "Invoice " + inv.Number + "."
	}
	if plan.ID == "" {
		data["Plan"] = "Kando"
	}
	for _, email := range s.workspaceAdminEmails(ctx, workspaceID) {
		s.sendEmail(ctx, workspaceID, email, templateName, data)
	}
}

// ---------- test billing endpoints ----------

func (s *Server) requireTestBilling(w http.ResponseWriter) bool {
	if !s.IsHosted() || s.testBilling == nil {
		writeErr(w, http.StatusNotFound, "Test billing is only available with the built-in test provider.")
		return false
	}
	return true
}

func (s *Server) testSessionFor(w http.ResponseWriter, r *http.Request, workspaceID string) (billing.CheckoutRequest, bool) {
	if !s.requireTestBilling(w) {
		return billing.CheckoutRequest{}, false
	}
	req, ok := s.testBilling.Session(r.PathValue("id"))
	if !ok || req.WorkspaceID != workspaceID {
		writeErr(w, http.StatusNotFound, "Test checkout session not found.")
		return billing.CheckoutRequest{}, false
	}
	return req, true
}

func testAmount(req billing.CheckoutRequest) (int64, licensing.Plan) {
	plan, _ := licensing.PlanByID(req.PlanID)
	amount := int64(plan.PriceCents)
	if plan.PerSeat {
		qty := req.Seats
		if qty < 1 {
			qty = 1
		}
		amount = int64(plan.PriceCents) * int64(qty)
	}
	return amount, plan
}

func (s *Server) handleTestSession(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	req, ok := s.testSessionFor(w, r, m.WorkspaceID)
	if !ok {
		return
	}
	amount, plan := testAmount(req)
	wsName := m.WorkspaceID
	if ws, err := s.loadWorkspace(r.Context(), m.WorkspaceID); err == nil {
		wsName = ws.Name
	}
	sessionID := r.PathValue("id")
	writeJSON(w, http.StatusOK, map[string]any{
		"session": map[string]any{
			"id":          sessionID,
			"plan":        plan.ID,
			"planName":    plan.Name,
			"priceLabel":  plan.PriceLabel,
			"interval":    plan.Interval,
			"seats":       req.Seats,
			"amountCents": amount,
			"currency":    "usd",
			"workspace":   wsName,
			"successUrl":  req.SuccessURL,
			"cancelUrl":   req.CancelURL,
		},
	})
}

func (s *Server) handleTestSessionComplete(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	req, ok := s.testSessionFor(w, r, wsID)
	if !ok {
		return
	}
	sessionID := r.PathValue("id")
	amount, plan := testAmount(req)
	seats := req.Seats
	if seats < 1 {
		seats = 1
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	invID, _ := auth.NewID("inv")
	number := "TEST-" + now.UTC().Format("20060102-150405")
	ev := billing.Event{
		ID:             "test_checkout_" + sessionID,
		Type:           "checkout.session.completed",
		WorkspaceID:    wsID,
		PlanID:         plan.ID,
		CustomerID:     billing.TestCustomerID(wsID),
		SubscriptionID: billing.TestSubscriptionID(wsID),
		Status:         "active",
		Seats:          seats,
		Invoice: &billing.Invoice{
			ID:          invID,
			Number:      number,
			AmountCents: amount,
			Currency:    "usd",
			Status:      "paid",
			Description: plan.Name + " plan",
			PeriodStart: nowStr,
			PeriodEnd:   store.FormatTime(advancePeriod(now, plan)),
			CreatedAt:   nowStr,
		},
	}
	if err := s.handleBillingEvent(ctx, ev); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not complete the test checkout.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "url": req.SuccessURL})
}

func (s *Server) handleTestSessionFail(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	req, ok := s.testSessionFor(w, r, wsID)
	if !ok {
		return
	}
	sessionID := r.PathValue("id")
	amount, plan := testAmount(req)
	seats := req.Seats
	if seats < 1 {
		seats = 1
	}
	wp, _, err := s.planFor(ctx, wsID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the plan.")
		return
	}
	if wp.SubscriptionID == "" {
		// Create the subscription first (without an invoice), then fail its payment.
		if err := s.handleBillingEvent(ctx, billing.Event{
			ID:             "test_checkout_" + sessionID + "_failed",
			Type:           "checkout.session.completed",
			WorkspaceID:    wsID,
			PlanID:         plan.ID,
			CustomerID:     billing.TestCustomerID(wsID),
			SubscriptionID: billing.TestSubscriptionID(wsID),
			Status:         "active",
			Seats:          seats,
		}); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not simulate the failed payment.")
			return
		}
	}
	now := s.now()
	nowStr := store.FormatTime(now)
	invID, _ := auth.NewID("inv")
	evID, _ := auth.NewID("evt")
	if err := s.handleBillingEvent(ctx, billing.Event{
		ID:             evID,
		Type:           "invoice.payment_failed",
		WorkspaceID:    wsID,
		CustomerID:     billing.TestCustomerID(wsID),
		SubscriptionID: billing.TestSubscriptionID(wsID),
		Status:         "past_due",
		Invoice: &billing.Invoice{
			ID:          invID,
			Number:      "TEST-" + now.UTC().Format("20060102-150405"),
			AmountCents: amount,
			Currency:    "usd",
			Status:      "open",
			Description: plan.Name + " plan (failed payment)",
			CreatedAt:   nowStr,
		},
	}); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not simulate the failed payment.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "past_due"})
}

func (s *Server) currentPaidPlan(w http.ResponseWriter, r *http.Request) (*store.WorkspacePlan, licensing.Plan, bool) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return nil, licensing.Plan{}, false
	}
	if !s.requireTestBilling(w) {
		return nil, licensing.Plan{}, false
	}
	wp, plan, err := s.planFor(r.Context(), m.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the plan.")
		return nil, licensing.Plan{}, false
	}
	if wp.Plan == "free" || wp.SubscriptionID == "" || wp.Status == "canceled" {
		writeErr(w, http.StatusBadRequest, "Choose a paid plan first.")
		return nil, licensing.Plan{}, false
	}
	return wp, plan, true
}

func (s *Server) testInvoiceAmount(plan licensing.Plan, wp *store.WorkspacePlan) int64 {
	amount := int64(plan.PriceCents)
	if plan.PerSeat {
		seats := wp.Seats
		if seats < 1 {
			seats = 1
		}
		amount = int64(plan.PriceCents) * int64(seats)
	}
	return amount
}

func (s *Server) handleTestRenew(w http.ResponseWriter, r *http.Request) {
	wp, plan, ok := s.currentPaidPlan(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	now := s.now()
	nowStr := store.FormatTime(now)
	invID, _ := auth.NewID("inv")
	evID, _ := auth.NewID("evt")
	err := s.handleBillingEvent(ctx, billing.Event{
		ID:             evID,
		Type:           "invoice.paid",
		WorkspaceID:    wp.WorkspaceID,
		PlanID:         plan.ID,
		CustomerID:     wp.CustomerID,
		SubscriptionID: wp.SubscriptionID,
		Status:         "active",
		Invoice: &billing.Invoice{
			ID:          invID,
			Number:      "TEST-" + now.UTC().Format("20060102-150405"),
			AmountCents: s.testInvoiceAmount(plan, wp),
			Currency:    "usd",
			Status:      "paid",
			Description: plan.Name + " plan renewal",
			PeriodStart: nowStr,
			PeriodEnd:   store.FormatTime(advancePeriod(now, plan)),
			CreatedAt:   nowStr,
		},
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not simulate the renewal.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleTestFail(w http.ResponseWriter, r *http.Request) {
	wp, plan, ok := s.currentPaidPlan(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	now := s.now()
	nowStr := store.FormatTime(now)
	invID, _ := auth.NewID("inv")
	evID, _ := auth.NewID("evt")
	err := s.handleBillingEvent(ctx, billing.Event{
		ID:             evID,
		Type:           "invoice.payment_failed",
		WorkspaceID:    wp.WorkspaceID,
		CustomerID:     wp.CustomerID,
		SubscriptionID: wp.SubscriptionID,
		Status:         "past_due",
		Invoice: &billing.Invoice{
			ID:          invID,
			Number:      "TEST-" + now.UTC().Format("20060102-150405"),
			AmountCents: s.testInvoiceAmount(plan, wp),
			Currency:    "usd",
			Status:      "open",
			Description: plan.Name + " plan (failed payment)",
			CreatedAt:   nowStr,
		},
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not simulate the failed payment.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "past_due"})
}

func (s *Server) handleTestCancel(w http.ResponseWriter, r *http.Request) {
	wp, _, ok := s.currentPaidPlan(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	evID, _ := auth.NewID("evt")
	err := s.handleBillingEvent(ctx, billing.Event{
		ID:             evID,
		Type:           "customer.subscription.deleted",
		WorkspaceID:    wp.WorkspaceID,
		CustomerID:     wp.CustomerID,
		SubscriptionID: wp.SubscriptionID,
		Status:         "canceled",
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not simulate the cancellation.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "canceled": true})
}

// ---------- my license keys (self-hosted buyer account download) ----------

func (s *Server) handleMyLicenseKeys(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	keys, err := s.store.ListLicenseKeysByEmail(r.Context(), user.Email)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load license keys.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"keys": keys})
}

// ---------- owner console ----------

type ownerWorkspaceView struct {
	ID                string `json:"id"`
	Name              string `json:"name"`
	Plan              string `json:"plan"`
	PlanName          string `json:"planName"`
	Status            string `json:"status"`
	Seats             int    `json:"seats"`
	ActiveUsers       int    `json:"activeUsers"`
	Limit             int    `json:"limit"`
	Users             int    `json:"users"`
	OwnerEmail        string `json:"ownerEmail"`
	Provider          string `json:"provider,omitempty"`
	CustomerID        string `json:"customerId,omitempty"`
	SubscriptionID    string `json:"subscriptionId,omitempty"`
	CurrentPeriodEnd  string `json:"currentPeriodEnd,omitempty"`
	CancelAtPeriodEnd bool   `json:"cancelAtPeriodEnd"`
	CreatedAt         string `json:"createdAt"`
}

type ownerSignupView struct {
	ID            string `json:"id"`
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	WorkspaceName string `json:"workspaceName"`
	Status        string `json:"status"`
	CreatedAt     string `json:"createdAt"`
	DecidedAt     string `json:"decidedAt,omitempty"`
}

func (s *Server) ownerWorkspaceView(ctx context.Context, workspaceID string) (ownerWorkspaceView, error) {
	view := ownerWorkspaceView{ID: workspaceID}
	if ws, err := s.loadWorkspace(ctx, workspaceID); err == nil {
		view.Name = ws.Name
		view.CreatedAt = ws.CreatedAt
	}
	if s.IsHosted() {
		wp, plan, err := s.planFor(ctx, workspaceID)
		if err != nil {
			return view, err
		}
		view.Plan = plan.ID
		view.PlanName = plan.Name
		view.Status = wp.Status
		view.Seats = wp.Seats
		view.Provider = wp.Provider
		view.CustomerID = wp.CustomerID
		view.SubscriptionID = wp.SubscriptionID
		view.CurrentPeriodEnd = wp.CurrentPeriodEnd
		view.CancelAtPeriodEnd = wp.CancelAtPeriodEnd
		ent, err := s.entitlements(ctx, workspaceID)
		if err == nil {
			view.ActiveUsers = ent.ActiveUsers
			view.Limit = ent.Limit
		}
	} else {
		view.Plan = "selfhosted"
		view.PlanName = "Self-hosted"
		view.Status = "active"
		ent, _ := s.entitlements(ctx, WorkspaceID)
		view.ActiveUsers = ent.ActiveUsers
		view.Limit = ent.Limit
	}
	if memberships, err := s.store.ListMemberships(ctx, workspaceID); err == nil {
		view.Users = len(memberships)
		for _, m := range memberships {
			if m.Role == "Admin" && !m.Disabled {
				view.OwnerEmail = m.Email
				break
			}
		}
	}
	return view, nil
}

func (s *Server) handleOwnerOverview(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := s.requireOperator(w, r); !ok {
		return
	}
	ctx := r.Context()
	info := s.serverInfo(ctx)
	workspaces := []ownerWorkspaceView{}
	activeSeats := 0
	if s.IsHosted() {
		records, err := s.store.ListWorkspaces(ctx)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not load workspaces.")
			return
		}
		for _, rec := range records {
			view, err := s.ownerWorkspaceView(ctx, rec.ID)
			if err != nil {
				continue
			}
			workspaces = append(workspaces, view)
			activeSeats += view.ActiveUsers
		}
	} else {
		if _, err := s.store.GetWorkspace(ctx, WorkspaceID); err == nil {
			view, err := s.ownerWorkspaceView(ctx, WorkspaceID)
			if err == nil {
				workspaces = append(workspaces, view)
				activeSeats += view.ActiveUsers
			}
		}
	}
	waiting, err := s.store.ListSignupRequests(ctx, "")
	if err != nil {
		waiting = []store.SignupRequest{}
	}
	waitingViews := make([]ownerSignupView, 0, len(waiting))
	for _, item := range waiting {
		waitingViews = append(waitingViews, ownerSignupView{
			ID: item.ID, Email: item.Email, DisplayName: item.DisplayName,
			WorkspaceName: item.WorkspaceName, Status: item.Status, CreatedAt: item.CreatedAt, DecidedAt: item.DecidedAt,
		})
	}
	outbox, err := s.store.ListEmailOutbox(ctx, 100)
	if err != nil {
		outbox = []store.EmailOutboxEntry{}
	}
	keys, err := s.store.ListLicenseKeys(ctx)
	if err != nil {
		keys = []store.LicenseKey{}
	}
	users, _ := s.store.CountUsers(ctx)
	writeJSON(w, http.StatusOK, map[string]any{
		"mode":       info.Mode,
		"signupMode": info.SignupMode,
		"billing": map[string]any{
			"provider": info.BillingProvider,
			"testMode": info.TestMode,
			"note":     info.BillingNote,
		},
		"email": map[string]any{
			"sender": s.mailer.Name(),
		},
		"seed": map[string]any{
			"usingDevSeed": licensing.UsingDevSeed(),
		},
		"totals": map[string]any{
			"workspaces":  len(workspaces),
			"users":       users,
			"activeSeats": activeSeats,
			"waiting":     len(waitingViews),
		},
		"workspaces":  workspaces,
		"waitingList": waitingViews,
		"outbox":      outbox,
		"keys":        keys,
	})
}

type ownerSettingsRequest struct {
	SignupMode string `json:"signupMode"`
}

func (s *Server) handleOwnerSettings(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := s.requireOperator(w, r); !ok {
		return
	}
	var req ownerSettingsRequest
	if !readJSON(w, r, &req) {
		return
	}
	mode := strings.ToLower(strings.TrimSpace(req.SignupMode))
	if mode != "open" && mode != "closed" && mode != "waitlist" {
		writeErr(w, http.StatusBadRequest, "Pick open, closed or waitlist for the sign-up mode.")
		return
	}
	ctx := r.Context()
	if s.IsHosted() {
		if err := s.store.SetSetting(ctx, settingSignupMode, mode); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the sign-up mode.")
			return
		}
	} else {
		value := "open"
		if mode == "closed" {
			value = "closed"
		}
		if err := s.store.SetSetting(ctx, settingSignupOpen, value); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the sign-up mode.")
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "signupMode": s.signupMode(ctx)})
}

func (s *Server) handleOwnerWaitlistApprove(w http.ResponseWriter, r *http.Request) {
	operator, _, ok := s.requireOperator(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	req, err := s.store.GetSignupRequest(ctx, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Waiting-list request not found.")
		return
	}
	if req.Status == "approved" {
		writeErr(w, http.StatusConflict, "This request was already approved.")
		return
	}
	if req.Status == "declined" {
		writeErr(w, http.StatusBadRequest, "This request was declined. The person can sign up again when sign-ups open.")
		return
	}
	if existing, err := s.store.GetUserByEmail(ctx, req.Email); err == nil && existing != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists.")
		return
	}
	now := s.now()
	ts := store.FormatTime(now)
	var wsID string
	if s.IsHosted() {
		wsID, err = s.createWorkspace(ctx, req.WorkspaceName, "", now)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not create the workspace.")
			return
		}
	} else {
		if err := s.ensureWorkspace(ctx, now); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not prepare the workspace.")
			return
		}
		wsID = WorkspaceID
	}
	user := &store.User{
		ID:           req.ID,
		Email:        req.Email,
		DisplayName:  req.DisplayName,
		PasswordHash: req.PasswordHash,
		IsAdmin:      true,
		CreatedAt:    ts,
		LastLoginAt:  ts,
		LastSeenAt:   ts,
	}
	user.ID, _ = auth.NewID("usr")
	if err := s.store.CreateUser(ctx, user); err != nil {
		writeErr(w, http.StatusConflict, "An account with this email already exists.")
		return
	}
	if err := s.store.AddMembership(ctx, wsID, user.ID, "Admin", ts); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not add the account to the workspace.")
		return
	}
	_ = s.store.UpdateSignupRequestStatus(ctx, req.ID, "approved", operator.Email, ts)
	s.sendVerificationEmail(ctx, wsID, user, req.WorkspaceName)
	s.sendEmail(ctx, wsID, user.Email, "welcome", map[string]string{
		"Name": user.DisplayName, "Workspace": req.WorkspaceName, "Plan": "Free", "Link": s.emailLink("/"),
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "workspaceId": wsID, "email": user.Email})
}

func (s *Server) handleOwnerWaitlistDecline(w http.ResponseWriter, r *http.Request) {
	operator, _, ok := s.requireOperator(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	req, err := s.store.GetSignupRequest(ctx, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Waiting-list request not found.")
		return
	}
	if req.Status == "approved" {
		writeErr(w, http.StatusBadRequest, "This request was already approved.")
		return
	}
	if err := s.store.UpdateSignupRequestStatus(ctx, req.ID, "declined", operator.Email, store.FormatTime(s.now())); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not update the request.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleOwnerWaitlistInvite(w http.ResponseWriter, r *http.Request) {
	operator, _, ok := s.requireOperator(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	req, err := s.store.GetSignupRequest(ctx, r.PathValue("id"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "Waiting-list request not found.")
		return
	}
	if req.Status == "approved" || req.Status == "declined" {
		writeErr(w, http.StatusBadRequest, "This request was already decided.")
		return
	}
	if err := s.store.UpdateSignupRequestStatus(ctx, req.ID, "invited", operator.Email, store.FormatTime(s.now())); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not update the request.")
		return
	}
	s.sendEmail(ctx, "", req.Email, "waiting_list_invite", map[string]string{
		"Name": req.DisplayName, "Workspace": req.WorkspaceName, "Link": s.emailLink("/"),
	})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

type issueKeyRequest struct {
	Customer string `json:"customer"`
	Email    string `json:"email"`
	Seats    int    `json:"seats"`
	Expires  string `json:"expires"`
}

func (s *Server) handleOwnerIssueKey(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := s.requireOperator(w, r); !ok {
		return
	}
	var req issueKeyRequest
	if !readJSON(w, r, &req) {
		return
	}
	customer := strings.TrimSpace(req.Customer)
	if customer == "" {
		writeErr(w, http.StatusBadRequest, "Enter the customer name for the license key.")
		return
	}
	if req.Seats < 1 || req.Seats > licensing.MaxSeats {
		writeErr(w, http.StatusBadRequest, "Seats must be between 1 and 100000.")
		return
	}
	email := auth.NormalizeEmail(req.Email)
	if email != "" && !auth.ValidEmail(email) {
		writeErr(w, http.StatusBadRequest, "Enter a valid email address, or leave it empty.")
		return
	}
	expires := strings.TrimSpace(req.Expires)
	if expires != "" {
		if _, err := time.Parse("2006-01-02", expires); err != nil {
			writeErr(w, http.StatusBadRequest, "Expires must use YYYY-MM-DD, or leave it empty for no expiry.")
			return
		}
	}
	key, err := licensing.Sign(licensing.Claims{Customer: customer, Seats: req.Seats, Expires: expires})
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	id, err := auth.NewID("key")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not issue the key.")
		return
	}
	ctx := r.Context()
	nowStr := store.FormatTime(s.now())
	rec := &store.LicenseKey{
		ID:        id,
		Customer:  customer,
		Email:     email,
		Seats:     req.Seats,
		Expires:   expires,
		Key:       key,
		Status:    "active",
		CreatedAt: nowStr,
	}
	if err := s.store.CreateLicenseKey(ctx, rec); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the key.")
		return
	}
	if email != "" {
		expiresLabel := expires
		if expiresLabel == "" {
			expiresLabel = "never"
		}
		s.sendEmail(ctx, "", email, "license_key_delivery", map[string]string{
			"Customer": customer,
			"Seats":    fmt.Sprintf("%d", req.Seats),
			"Expires":  expiresLabel,
			"Key":      key,
		})
	}
	writeJSON(w, http.StatusCreated, map[string]any{"key": rec})
}

func (s *Server) handleOwnerRevokeKey(w http.ResponseWriter, r *http.Request) {
	if _, _, ok := s.requireOperator(w, r); !ok {
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	rec, err := s.store.GetLicenseKey(ctx, id)
	if err != nil {
		writeErr(w, http.StatusNotFound, "License key not found.")
		return
	}
	if rec.Status == "revoked" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "key": rec})
		return
	}
	nowStr := store.FormatTime(s.now())
	if err := s.store.RevokeLicenseKey(ctx, id, nowStr); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not revoke the key.")
		return
	}
	rec.Status = "revoked"
	rec.RevokedAt = nowStr
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "key": rec})
}

// keep json import used for future owner payloads.
var _ = json.Marshal
