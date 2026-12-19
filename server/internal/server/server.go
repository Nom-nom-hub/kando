// Package server implements the Kando team server HTTP API: accounts,
// workspaces, board sync, presence, notifications, admin, backups, plans,
// billing and the owner console.
package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"text/template"
	"time"
	"unicode/utf8"

	"kando/internal/access"
	"kando/internal/auth"
	"kando/internal/billing"
	"kando/internal/email"
	"kando/internal/licensing"
	"kando/internal/store"
	"kando/internal/updater"
)

const (
	// WorkspaceID is the single workspace managed by a self-hosted server.
	WorkspaceID = "workspace-team"
	cookieName  = "kando_session"

	settingServerName    = "server_name"
	settingSignupOpen    = "signup_open"
	settingSignupMode    = "signup_mode"
	settingLicenseKey    = "license_key"
	settingSetupComplete = "setup_complete"

	// ModeSelfHosted is the default single-workspace server.
	ModeSelfHosted = "selfhosted"
	// ModeHosted runs many separate customer workspaces on one server.
	ModeHosted = "hosted"
)

// Config holds server startup options.
type Config struct {
	DataDir        string
	WebFS          fs.FS
	WebDir         string
	Version        string
	Now            func() time.Time
	Mode           string
	Production     bool
	OwnerPro       bool
	LicenseSeed    string
	OperatorEmails []string
	Billing        billing.Provider
	BillingNote    string
	EmailSender    email.Sender
	BaseURL        string
	// ListenHost and ListenPort report the address the server is bound to.
	// An empty ListenHost means all network interfaces.
	ListenHost string
	ListenPort int
	// LANIPs overrides the auto-detected local network addresses (tests only).
	LANIPs []string
	// TailscaleProbe overrides Tailscale detection (tests only).
	TailscaleProbe func(context.Context) access.TailscaleInfo
	// UpdateFeedURL overrides KANDO_UPDATE_FEED when set.
	UpdateFeedURL string
	// UpdateHTTPClient overrides the HTTP client used for update checks and downloads (tests).
	UpdateHTTPClient *http.Client
	// UpdateCheckInterval overrides the 6-hour background feed check (tests).
	UpdateCheckInterval time.Duration
	// UpdatePlatform overrides the current platform key (tests).
	UpdatePlatform string
	// UpdateBinaryPath overrides the running binary path next to which updates are staged (tests).
	UpdateBinaryPath string
	// UpdateBackup overrides the safety backup command (tests).
	UpdateBackup func(context.Context) (string, error)
	// UpdateRestart is called after a staged update is ready; the worker uses
	// it to hand the plan to the supervisor and shut down cleanly.
	UpdateRestart func(updater.Plan)
	// MCPRateLimit and MCPRateWindow override the per-token MCP request limit
	// (defaults: 120 requests per minute). Tests use small values.
	MCPRateLimit  int
	MCPRateWindow time.Duration
	// PasswordResetRateLimit and PasswordResetRateWindow override the password
	// reset request limit (defaults: 5 requests per 15 minutes).
	PasswordResetRateLimit  int
	PasswordResetRateWindow time.Duration
	// Desktop enables the single-user desktop shell: the local account and
	// workspace are created on first launch, and the web app gets the desktop
	// flag. DesktopToken guards the desktop sign-in and shutdown routes.
	Desktop           bool
	DesktopToken      string
	OnDesktopShutdown func()
}

// Server is the HTTP server and its dependencies.
type Server struct {
	store   *store.Store
	hub     *Hub
	dataDir string
	webFS   fs.FS
	webDir  string
	version string
	now     func() time.Time
	wsMu    sync.Mutex
	boardMu sync.Mutex

	mode           string
	production     bool
	ownerPro       bool
	operators      map[string]bool
	billing        billing.Provider
	billingNote    string
	testBilling    *billing.TestProvider
	mailer         email.Sender
	baseURL        string
	listenHost     string
	listenPort     int
	lanIPs         []string
	tailscaleProbe func(context.Context) access.TailscaleInfo

	updateFeedURL         string
	updateFeedDisabled    bool
	updateFeedHTTP        *http.Client
	updateDownloadHTTP    *http.Client
	updateInterval        time.Duration
	updatePlatform        string
	updateBinaryPath      string
	updateBackup          func(context.Context) (string, error)
	updateRestart         func(updater.Plan)
	updateCheckMu         sync.Mutex
	updateMu              sync.Mutex
	updateApplying        bool
	updateApplyingVersion string

	mcpRateLimit  int
	mcpRateWindow time.Duration
	mcpLimitsMu   sync.Mutex
	mcpLimits     map[string]mcpRateLimitState

	passwordResetLimit  int
	passwordResetWindow time.Duration
	passwordResetMu     sync.Mutex
	passwordResetLimits map[string]mcpRateLimitState

	desktop           bool
	desktopToken      string
	desktopMu         sync.Mutex
	onDesktopShutdown func()
}

func envTrue(key string) bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv(key)))
	return v == "1" || v == "true" || v == "yes" || v == "on"
}

func normalizeMode(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", ModeSelfHosted, "self-hosted", "single", "single-workspace":
		return ModeSelfHosted, nil
	case ModeHosted, "host":
		return ModeHosted, nil
	default:
		return "", fmt.Errorf("unknown KANDO_MODE %q. Use \"selfhosted\" or \"hosted\".", raw)
	}
}

func parseOperators(values []string) map[string]bool {
	out := map[string]bool{}
	for _, value := range values {
		for _, part := range strings.Split(value, ",") {
			email := strings.ToLower(strings.TrimSpace(part))
			if email != "" {
				out[email] = true
			}
		}
	}
	return out
}

// New opens the data folder and prepares the server.
func New(cfg Config) (*Server, error) {
	modeRaw := cfg.Mode
	if strings.TrimSpace(modeRaw) == "" {
		modeRaw = os.Getenv("KANDO_MODE")
	}
	mode, err := normalizeMode(modeRaw)
	if err != nil {
		return nil, err
	}
	production := cfg.Production || envTrue("KANDO_PRODUCTION")
	// KANDO_OWNER_PRO is an explicit owner/testing switch for a single
	// self-hosted server only. Hosted mode always ignores it.
	ownerPro := (cfg.OwnerPro || envTrue("KANDO_OWNER_PRO")) && mode == ModeSelfHosted
	seed := strings.TrimSpace(cfg.LicenseSeed)
	if seed == "" {
		seed = strings.TrimSpace(os.Getenv("KANDO_LICENSE_SEED"))
	}
	if mode == ModeHosted || production {
		if seed == "" {
			return nil, errors.New("KANDO_LICENSE_SEED is required in hosted mode or when KANDO_PRODUCTION=1. Generate one with: kando seed")
		}
		if err := licensing.ValidateSeed(seed); err != nil {
			return nil, err
		}
	}
	licensing.Configure(seed)

	operatorList := cfg.OperatorEmails
	if len(operatorList) == 0 {
		if v := os.Getenv("KANDO_OPERATOR_EMAILS"); v != "" {
			operatorList = append(operatorList, v)
		}
		if v := os.Getenv("KANDO_OPERATOR_EMAIL"); v != "" {
			operatorList = append(operatorList, v)
		}
	}
	operators := parseOperators(operatorList)

	baseURL := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/")
	if baseURL == "" {
		baseURL = strings.TrimRight(strings.TrimSpace(os.Getenv("KANDO_BASE_URL")), "/")
	}

	provider := cfg.Billing
	note := cfg.BillingNote
	if provider == nil {
		provider, note = billing.FromOptions(billing.Options{
			Provider:      os.Getenv("KANDO_BILLING_PROVIDER"),
			SecretKey:     os.Getenv("STRIPE_SECRET_KEY"),
			WebhookSecret: os.Getenv("STRIPE_WEBHOOK_SECRET"),
			PricePro:      os.Getenv("STRIPE_PRICE_PRO"),
			PriceTeam:     os.Getenv("STRIPE_PRICE_TEAM"),
			BaseURL:       baseURL,
			APIBase:       os.Getenv("STRIPE_API_BASE"),
		})
	}

	mailer := cfg.EmailSender
	if mailer == nil {
		mailer = email.FromConfig(email.FromEnv())
	}

	st, err := store.Open(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	version := cfg.Version
	if version == "" {
		version = "1.0.0"
	}
	updateFeedURL := strings.TrimSpace(cfg.UpdateFeedURL)
	if updateFeedURL == "" {
		updateFeedURL = strings.TrimSpace(os.Getenv("KANDO_UPDATE_FEED"))
	}
	updateFeedDisabled := false
	switch strings.ToLower(updateFeedURL) {
	case "off", "disabled", "none", "false", "0", "no":
		updateFeedDisabled = true
		updateFeedURL = ""
	}
	if updateFeedURL == "" && !updateFeedDisabled {
		updateFeedURL = updater.DefaultFeedURL
	}
	updateFeedHTTP := cfg.UpdateHTTPClient
	if updateFeedHTTP == nil {
		updateFeedHTTP = &http.Client{Timeout: updateCheckTimeout}
	}
	updateDownloadHTTP := cfg.UpdateHTTPClient
	if updateDownloadHTTP == nil {
		updateDownloadHTTP = &http.Client{Timeout: 10 * time.Minute}
	}
	updateInterval := cfg.UpdateCheckInterval
	if updateInterval <= 0 {
		updateInterval = updater.DefaultCheckInterval
	}
	updatePlatform := strings.TrimSpace(cfg.UpdatePlatform)
	if updatePlatform == "" {
		updatePlatform = updater.CurrentPlatform()
	}
	updateBinaryPath := strings.TrimSpace(cfg.UpdateBinaryPath)
	if updateBinaryPath == "" {
		if exe, exeErr := os.Executable(); exeErr == nil {
			updateBinaryPath = exe
		}
	}
	s := &Server{
		store:              st,
		hub:                NewHub(),
		dataDir:            st.DataDir,
		webFS:              cfg.WebFS,
		webDir:             cfg.WebDir,
		version:            version,
		now:                nowFn,
		mode:               mode,
		production:         production,
		ownerPro:           ownerPro,
		operators:          operators,
		billing:            provider,
		billingNote:        note,
		mailer:             mailer,
		baseURL:            baseURL,
		listenHost:         cfg.ListenHost,
		listenPort:         cfg.ListenPort,
		lanIPs:             cfg.LANIPs,
		tailscaleProbe:     cfg.TailscaleProbe,
		updateFeedURL:      updateFeedURL,
		updateFeedDisabled: updateFeedDisabled,
		updateFeedHTTP:     updateFeedHTTP,
		updateDownloadHTTP: updateDownloadHTTP,
		updateInterval:     updateInterval,
		updatePlatform:     updatePlatform,
		updateBinaryPath:   updateBinaryPath,
		updateBackup:       cfg.UpdateBackup,
		updateRestart:      cfg.UpdateRestart,
	}
	if tp, ok := provider.(*billing.TestProvider); ok {
		tp.ListInvoicesFn = func(ctx context.Context, customerID string) ([]billing.Invoice, error) {
			records, err := st.ListInvoicesByCustomer(ctx, customerID)
			if err != nil {
				return nil, err
			}
			out := make([]billing.Invoice, 0, len(records))
			for _, r := range records {
				out = append(out, billing.Invoice{
					ID: r.ID, Number: r.Number, AmountCents: r.AmountCents, Currency: r.Currency,
					Status: r.Status, Description: r.Description, PeriodStart: r.PeriodStart,
					PeriodEnd: r.PeriodEnd, CreatedAt: r.CreatedAt, URL: r.URL,
				})
			}
			return out, nil
		}
		s.testBilling = tp
	}
	desktop := (cfg.Desktop || envTrue("KANDO_DESKTOP")) && mode == ModeSelfHosted
	desktopToken := strings.TrimSpace(cfg.DesktopToken)
	if desktopToken == "" {
		desktopToken = strings.TrimSpace(os.Getenv(desktopTokenEnv))
	}
	s.desktop = desktop
	s.desktopToken = desktopToken
	s.onDesktopShutdown = cfg.OnDesktopShutdown

	s.mcpRateLimit = cfg.MCPRateLimit
	if s.mcpRateLimit <= 0 {
		s.mcpRateLimit = defaultMCPRateLimit
	}
	s.mcpRateWindow = cfg.MCPRateWindow
	if s.mcpRateWindow <= 0 {
		s.mcpRateWindow = defaultMCPRateWindow
	}
	s.mcpLimits = map[string]mcpRateLimitState{}
	s.passwordResetLimit = cfg.PasswordResetRateLimit
	if s.passwordResetLimit <= 0 {
		s.passwordResetLimit = defaultPasswordResetRateLimit
	}
	s.passwordResetWindow = cfg.PasswordResetRateWindow
	if s.passwordResetWindow <= 0 {
		s.passwordResetWindow = defaultPasswordResetRateWindow
	}
	s.passwordResetLimits = map[string]mcpRateLimitState{}
	return s, nil
}

// Close releases the database.
func (s *Server) Close() error { return s.store.Close() }

// Store exposes the data layer for tests and maintenance commands.
func (s *Server) Store() *store.Store { return s.store }

// Hub exposes the realtime hub for tests.
func (s *Server) Hub() *Hub { return s.hub }

// Now returns the server clock.
func (s *Server) Now() time.Time { return s.now() }

// Mode returns "hosted" or "selfhosted".
func (s *Server) Mode() string { return s.mode }

// IsHosted reports whether this server runs in hosted multi-workspace mode.
func (s *Server) IsHosted() bool { return s.mode == ModeHosted }

// OwnerPro reports whether the self-hosted owner/testing switch is active.
func (s *Server) OwnerPro() bool { return s.ownerPro }

// BillingProvider exposes the configured billing provider for tests.
func (s *Server) BillingProvider() billing.Provider { return s.billing }

// BillingNote explains a billing fallback, for example missing Stripe keys.
func (s *Server) BillingNote() string { return s.billingNote }

// Handler wires every HTTP route, the API and the static web app.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /__kando_desktop/auth", s.handleDesktopAuth)
	mux.HandleFunc("POST /__kando_desktop/shutdown", s.handleDesktopShutdown)
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("GET /api/setup", s.handleGetSetup)
	mux.HandleFunc("PUT /api/setup", s.handleUpdateSetup)
	mux.HandleFunc("GET /api/plans", s.handlePlans)
	mux.HandleFunc("GET /api/auth/me", s.handleMe)
	mux.HandleFunc("POST /api/auth/signup", s.handleSignup)
	mux.HandleFunc("POST /api/auth/login", s.handleLogin)
	mux.HandleFunc("POST /api/auth/logout", s.handleLogout)
	mux.HandleFunc("POST /api/auth/password", s.handleChangePassword)
	mux.HandleFunc("POST /api/auth/password-reset", s.handlePasswordResetRequest)
	mux.HandleFunc("POST /api/auth/password-reset/confirm", s.handlePasswordResetConfirm)
	mux.HandleFunc("PATCH /api/auth/me", s.handleUpdateMe)
	mux.HandleFunc("POST /api/auth/verify", s.handleVerifyEmail)
	mux.HandleFunc("POST /api/auth/verify/resend", s.handleResendVerification)
	mux.HandleFunc("GET /api/invites/{token}", s.handleGetInvite)
	mux.HandleFunc("POST /api/invites/{token}/accept", s.handleAcceptInvite)

	mux.HandleFunc("GET /api/tokens", s.handleListTokens)
	mux.HandleFunc("POST /api/tokens", s.handleCreateToken)
	mux.HandleFunc("DELETE /api/tokens/{id}", s.handleRevokeToken)

	// MCP REST API: authenticated with a workspace personal access token.
	mux.HandleFunc("GET /api/mcp/workspaces", s.handleMCPWorkspaces)
	mux.HandleFunc("GET /api/mcp/workspace", s.handleMCPGetWorkspace)
	mux.HandleFunc("PATCH /api/mcp/workspace", s.handleMCPUpdateWorkspace)
	mux.HandleFunc("GET /api/mcp/workspace/members", s.handleMCPWorkspaceMembers)

	mux.HandleFunc("GET /api/mcp/boards", s.handleMCPBoards)
	mux.HandleFunc("POST /api/mcp/boards", s.handleMCPCreateBoard)
	mux.HandleFunc("GET /api/mcp/boards/{id}", s.handleMCPBoard)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}", s.handleMCPUpdateBoard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/archive", s.handleMCPArchiveBoard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/unarchive", s.handleMCPUnarchiveBoard)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}", s.handleMCPDeleteBoard)

	mux.HandleFunc("POST /api/mcp/boards/{id}/lists", s.handleMCPCreateList)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/lists/{list_id}", s.handleMCPUpdateList)
	mux.HandleFunc("POST /api/mcp/boards/{id}/lists/{list_id}/move", s.handleMCPMoveList)
	mux.HandleFunc("POST /api/mcp/boards/{id}/lists/{list_id}/archive", s.handleMCPArchiveList)
	mux.HandleFunc("POST /api/mcp/boards/{id}/lists/{list_id}/unarchive", s.handleMCPUnarchiveList)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/lists/{list_id}", s.handleMCPDeleteList)

	mux.HandleFunc("POST /api/mcp/boards/{id}/cards", s.handleMCPCreateCard)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/cards/{card_id}", s.handleMCPUpdateCard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/move", s.handleMCPMoveCard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/complete", s.handleMCPCompleteCard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/archive", s.handleMCPArchiveCard)
	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/unarchive", s.handleMCPUnarchiveCard)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/cards/{card_id}", s.handleMCPDeleteCard)

	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/members", s.handleMCPAssignMember)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/cards/{card_id}/members/{member_id}", s.handleMCPUnassignMember)

	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/comments", s.handleMCPAddComment)
	mux.HandleFunc("GET /api/mcp/boards/{id}/cards/{card_id}/comments", s.handleMCPListComments)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}", s.handleMCPEditComment)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/cards/{card_id}/comments/{comment_id}", s.handleMCPDeleteComment)

	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/checklists", s.handleMCPAddChecklist)
	mux.HandleFunc("GET /api/mcp/boards/{id}/cards/{card_id}/checklists", s.handleMCPListChecklists)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}", s.handleMCPUpdateChecklist)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}", s.handleMCPDeleteChecklist)
	mux.HandleFunc("POST /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items", s.handleMCPAddChecklistItem)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}", s.handleMCPUpdateChecklistItem)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/cards/{card_id}/checklists/{checklist_id}/items/{item_id}", s.handleMCPDeleteChecklistItem)

	mux.HandleFunc("GET /api/mcp/boards/{id}/labels", s.handleMCPListLabels)
	mux.HandleFunc("POST /api/mcp/boards/{id}/labels", s.handleMCPCreateLabel)
	mux.HandleFunc("PATCH /api/mcp/boards/{id}/labels/{label_id}", s.handleMCPUpdateLabel)
	mux.HandleFunc("DELETE /api/mcp/boards/{id}/labels/{label_id}", s.handleMCPDeleteLabel)

	mux.HandleFunc("GET /api/mcp/search", s.handleMCPSearch)
	mux.HandleFunc("GET /api/mcp/inbox", s.handleMCPInbox)
	mux.HandleFunc("GET /api/mcp/due", s.handleMCPDue)

	mux.HandleFunc("GET /api/sync", s.handleSync)
	mux.HandleFunc("POST /api/boards", s.handleCreateBoard)
	mux.HandleFunc("POST /api/boards/{id}/attachments", s.handleUploadAttachment)
	mux.HandleFunc("GET /api/boards/{id}", s.handleGetBoard)
	mux.HandleFunc("PUT /api/boards/{id}", s.handleUpdateBoard)
	mux.HandleFunc("GET /api/attachments/{id}", s.handleGetAttachment)
	mux.HandleFunc("DELETE /api/boards/{id}", s.handleDeleteBoard)
	mux.HandleFunc("PUT /api/workspace", s.handleUpdateWorkspace)
	mux.HandleFunc("POST /api/presence", s.handlePresence)
	mux.HandleFunc("GET /api/events", s.handleEvents)
	mux.HandleFunc("GET /api/notifications", s.handleListNotifications)
	mux.HandleFunc("POST /api/notifications/read-all", s.handleReadAllNotifications)
	mux.HandleFunc("POST /api/notifications/{id}/read", s.handleReadNotification)

	mux.HandleFunc("GET /api/admin/overview", s.handleAdminOverview)
	mux.HandleFunc("GET /api/admin/access", s.handleAdminAccess)
	mux.HandleFunc("POST /api/admin/members", s.handleAdminCreateMember)
	mux.HandleFunc("PATCH /api/admin/members/{id}", s.handleAdminUpdateMember)
	mux.HandleFunc("DELETE /api/admin/members/{id}", s.handleAdminDeleteMember)
	mux.HandleFunc("POST /api/admin/invites", s.handleAdminCreateInvite)
	mux.HandleFunc("DELETE /api/admin/invites/{token}", s.handleAdminDeleteInvite)
	mux.HandleFunc("PUT /api/admin/settings", s.handleAdminUpdateSettings)
	mux.HandleFunc("GET /api/admin/backup", s.handleAdminBackup)
	mux.HandleFunc("POST /api/admin/restore", s.handleAdminRestore)
	mux.HandleFunc("POST /api/admin/backups/run", s.handleAdminRunBackup)
	mux.HandleFunc("GET /api/admin/updates", s.handleAdminUpdates)
	mux.HandleFunc("PUT /api/admin/updates/settings", s.handleAdminUpdatesSettings)
	mux.HandleFunc("POST /api/admin/updates/check", s.handleAdminUpdatesCheck)
	mux.HandleFunc("POST /api/admin/updates/later", s.handleAdminUpdatesLater)
	mux.HandleFunc("POST /api/admin/updates/apply", s.handleAdminUpdatesApply)

	// Billing (hosted plans).
	mux.HandleFunc("GET /api/billing", s.handleBillingOverview)
	mux.HandleFunc("POST /api/billing/checkout", s.handleBillingCheckout)
	mux.HandleFunc("POST /api/billing/portal", s.handleBillingPortal)
	mux.HandleFunc("POST /api/billing/cancel", s.handleBillingCancel)
	mux.HandleFunc("POST /api/billing/webhook", s.handleBillingWebhook)
	mux.HandleFunc("GET /api/billing/test/session/{id}", s.handleTestSession)
	mux.HandleFunc("POST /api/billing/test/session/{id}/complete", s.handleTestSessionComplete)
	mux.HandleFunc("POST /api/billing/test/session/{id}/fail", s.handleTestSessionFail)
	mux.HandleFunc("POST /api/billing/test/renew", s.handleTestRenew)
	mux.HandleFunc("POST /api/billing/test/fail", s.handleTestFail)
	mux.HandleFunc("POST /api/billing/test/cancel", s.handleTestCancel)
	mux.HandleFunc("GET /api/license/keys", s.handleMyLicenseKeys)

	// Owner console (operator account).
	mux.HandleFunc("GET /api/owner/overview", s.handleOwnerOverview)
	mux.HandleFunc("PUT /api/owner/settings", s.handleOwnerSettings)
	mux.HandleFunc("POST /api/owner/waitlist/{id}/approve", s.handleOwnerWaitlistApprove)
	mux.HandleFunc("POST /api/owner/waitlist/{id}/decline", s.handleOwnerWaitlistDecline)
	mux.HandleFunc("POST /api/owner/waitlist/{id}/invite", s.handleOwnerWaitlistInvite)
	mux.HandleFunc("POST /api/owner/keys", s.handleOwnerIssueKey)
	mux.HandleFunc("POST /api/owner/keys/{id}/revoke", s.handleOwnerRevokeKey)

	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "API route not found.")
	})
	mux.HandleFunc("/api", func(w http.ResponseWriter, r *http.Request) {
		writeErr(w, http.StatusNotFound, "API route not found.")
	})
	mux.HandleFunc("/", s.handleStatic)

	return securityHeaders(mux)
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		w.Header().Set("Referrer-Policy", "same-origin")
		next.ServeHTTP(w, r)
	})
}

// ---------- JSON helpers ----------

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if v != nil {
		_ = json.NewEncoder(w).Encode(v)
	}
}

func writeErr(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func readJSONLimit(w http.ResponseWriter, r *http.Request, dst any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(dst); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeErr(w, http.StatusRequestEntityTooLarge, "That file is too large for this server.")
			return false
		}
		if errors.Is(err, io.EOF) {
			writeErr(w, http.StatusBadRequest, "The request body is empty.")
			return false
		}
		writeErr(w, http.StatusBadRequest, "The request body is not valid JSON.")
		return false
	}
	return true
}

func readJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	return readJSONLimit(w, r, dst, 24<<20)
}

// ---------- auth helpers ----------

type UserView struct {
	ID            string `json:"id"`
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	IsAdmin       bool   `json:"isAdmin"`
	EmailVerified bool   `json:"emailVerified"`
	Operator      bool   `json:"operator,omitempty"`
}

func userView(u *store.User) UserView {
	return UserView{ID: u.ID, Email: u.Email, DisplayName: u.DisplayName, IsAdmin: u.IsAdmin, EmailVerified: u.EmailVerified}
}

func (s *Server) viewUser(u *store.User) UserView {
	v := userView(u)
	v.Operator = s.isOperator(u)
	return v
}

// ServerInfo is the public description of the server.
type ServerInfo struct {
	Name            string   `json:"name"`
	SignupOpen      bool     `json:"signupOpen"`
	SignupMode      string   `json:"signupMode"`
	NeedsSetup      bool     `json:"needsSetup"`
	Version         string   `json:"version"`
	Team            bool     `json:"team"`
	Mode            string   `json:"mode"`
	OwnerPro        bool     `json:"ownerPro,omitempty"`
	BillingProvider string   `json:"billingProvider"`
	TestMode        bool     `json:"testMode"`
	BillingNote     string   `json:"billingNote,omitempty"`
	SetupComplete   bool     `json:"setupComplete"`
	ServerURL       string   `json:"serverUrl,omitempty"`
	LanURLs         []string `json:"lanUrls,omitempty"`
	ListenPort      int      `json:"listenPort,omitempty"`
	BoundLocalOnly  bool     `json:"boundLocalOnly,omitempty"`
	BindCommand     string   `json:"bindCommand,omitempty"`
}

func (s *Server) signupMode(ctx context.Context) string {
	if s.IsHosted() {
		mode, _ := s.store.GetSetting(ctx, settingSignupMode)
		switch mode {
		case "closed", "waitlist", "open":
			return mode
		default:
			return "open"
		}
	}
	if raw, _ := s.store.GetSetting(ctx, settingSignupOpen); raw == "closed" || raw == "false" || raw == "0" {
		return "closed"
	}
	return "open"
}

func (s *Server) serverInfo(ctx context.Context) ServerInfo {
	name, _ := s.store.GetSetting(ctx, settingServerName)
	if strings.TrimSpace(name) == "" {
		if s.IsHosted() {
			name = "Kando"
		} else {
			name = "Kando team server"
		}
	}
	mode := s.signupMode(ctx)
	needsSetup := false
	setupComplete := true
	if !s.IsHosted() {
		users, _ := s.store.CountUsers(ctx)
		needsSetup = users == 0
		setupComplete = s.setupCompleteForCount(ctx, users)
	}
	provider := ""
	testMode := false
	if s.billing != nil {
		provider = s.billing.Name()
		testMode = s.billing.TestMode()
	}
	return ServerInfo{
		Name:            name,
		SignupOpen:      mode != "closed",
		SignupMode:      mode,
		NeedsSetup:      needsSetup,
		Version:         s.version,
		Team:            true,
		Mode:            s.mode,
		OwnerPro:        s.ownerPro,
		BillingProvider: provider,
		TestMode:        testMode,
		BillingNote:     s.billingNote,
		SetupComplete:   setupComplete,
	}
}

// setupCompleteForCount reports whether the first-run setup wizard is done.
// A fresh server without accounts is not complete. A server that already had
// accounts before the wizard existed (no saved marker) counts as complete.
func (s *Server) setupCompleteForCount(ctx context.Context, users int) bool {
	if s.IsHosted() {
		return true
	}
	if users == 0 {
		return false
	}
	marker, _ := s.store.GetSetting(ctx, settingSetupComplete)
	return marker != "0"
}

// listenPortForRequest returns the port Kando is actually listening on.
// When the server is created without a configured port (unit tests), it falls
// back to the port in the request address.
func (s *Server) listenPortForRequest(r *http.Request) int {
	if s.listenPort > 0 {
		return s.listenPort
	}
	if r != nil {
		if _, p, err := net.SplitHostPort(strings.TrimSpace(r.Host)); err == nil {
			if n, err := strconv.Atoi(p); err == nil && n > 0 {
				return n
			}
		}
		if r.TLS != nil {
			return 443
		}
	}
	return 80
}

func (s *Server) listenInfoForRequest(r *http.Request) access.ListenInfo {
	return access.BuildListenInfo(s.listenHost, s.listenPortForRequest(r))
}

// publicURL returns the address to share with the team: KANDO_BASE_URL when
// set, otherwise the address this request came in on.
func (s *Server) publicURL(r *http.Request) string {
	if s.baseURL != "" {
		return s.baseURL
	}
	scheme := "http"
	if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
		scheme = "https"
	}
	host := strings.TrimSpace(r.Host)
	if host == "" {
		host = fmt.Sprintf("localhost:%d", s.listenPortForRequest(r))
	}
	return scheme + "://" + host
}

// lanAddresses lists the addresses teammates on the same local network use.
// They are shown only when the server runs without a public base URL and is
// not bound to localhost only.
func (s *Server) lanAddresses(r *http.Request) []string {
	out := []string{}
	if s.IsHosted() || s.baseURL != "" || access.IsLoopbackHost(s.listenHost) {
		return out
	}
	port := s.listenPortForRequest(r)
	var addresses []access.Address
	if s.lanIPs != nil {
		addresses = access.AddressesFromIPList(s.lanIPs, port, s.listenHost)
	} else {
		addresses = access.DetectAddresses(port, s.listenHost)
	}
	for _, address := range addresses {
		if address.Reachable {
			out = append(out, address.URL)
		}
	}
	return out
}

// serverInfoFor adds the request-specific share addresses to ServerInfo.
func (s *Server) serverInfoFor(r *http.Request) ServerInfo {
	info := s.serverInfo(r.Context())
	info.ServerURL = s.publicURL(r)
	info.LanURLs = s.lanAddresses(r)
	listen := s.listenInfoForRequest(r)
	info.ListenPort = listen.Port
	info.BoundLocalOnly = listen.LocalhostOnly
	info.BindCommand = listen.BindCommand
	return info
}

// SetupStatus is the public state of the first-run setup wizard.
type SetupStatus struct {
	Hosted         bool     `json:"hosted"`
	NeedsSetup     bool     `json:"needsSetup"`
	SetupComplete  bool     `json:"setupComplete"`
	ServerName     string   `json:"serverName"`
	SignupOpen     bool     `json:"signupOpen"`
	ServerURL      string   `json:"serverUrl"`
	LanURLs        []string `json:"lanUrls"`
	ListenPort     int      `json:"listenPort,omitempty"`
	BoundLocalOnly bool     `json:"boundLocalOnly,omitempty"`
	BindCommand    string   `json:"bindCommand,omitempty"`
	Version        string   `json:"version"`
	Authenticated  bool     `json:"authenticated"`
	IsAdmin        bool     `json:"isAdmin"`
}

func (s *Server) setupStatus(r *http.Request) SetupStatus {
	ctx := r.Context()
	info := s.serverInfoFor(r)
	status := SetupStatus{
		Hosted:         s.IsHosted(),
		NeedsSetup:     info.NeedsSetup,
		SetupComplete:  info.SetupComplete,
		ServerName:     info.Name,
		SignupOpen:     info.SignupOpen,
		ServerURL:      info.ServerURL,
		LanURLs:        info.LanURLs,
		ListenPort:     info.ListenPort,
		BoundLocalOnly: info.BoundLocalOnly,
		BindCommand:    info.BindCommand,
		Version:        info.Version,
	}
	if status.LanURLs == nil {
		status.LanURLs = []string{}
	}
	if user, _, ok := s.sessionFromRequest(r); ok {
		status.Authenticated = true
		if m, err := s.membershipFor(ctx, user); err == nil && m.Role == "Admin" {
			status.IsAdmin = true
		}
	}
	return status
}

func (s *Server) handleGetSetup(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.setupStatus(r))
}

type setupUpdateRequest struct {
	ServerName *string `json:"serverName"`
	SignupOpen *bool   `json:"signupOpen"`
	Complete   *bool   `json:"complete"`
}

func (s *Server) handleUpdateSetup(w http.ResponseWriter, r *http.Request) {
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, "Setup is only for self-hosted servers.")
		return
	}
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req setupUpdateRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	if req.ServerName != nil {
		name := strings.TrimSpace(*req.ServerName)
		if name == "" {
			writeErr(w, http.StatusBadRequest, "Enter a server name.")
			return
		}
		if utf8.RuneCountInString(name) > 80 {
			writeErr(w, http.StatusBadRequest, "Use 80 characters or fewer for the server name.")
			return
		}
		if err := s.store.SetSetting(ctx, settingServerName, name); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the server name.")
			return
		}
	}
	if req.SignupOpen != nil {
		value := "closed"
		if *req.SignupOpen {
			value = "open"
		}
		if err := s.store.SetSetting(ctx, settingSignupOpen, value); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the sign-up setting.")
			return
		}
	}
	if req.Complete != nil {
		value := "0"
		if *req.Complete {
			value = "1"
		}
		if err := s.store.SetSetting(ctx, settingSetupComplete, value); err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not save the setup state.")
			return
		}
	}
	s.reloadWorkspace(m.WorkspaceID, "settings-updated")
	writeJSON(w, http.StatusOK, s.setupStatus(r))
}

func (s *Server) secureCookies(r *http.Request) bool {
	if os.Getenv("KANDO_SECURE_COOKIES") == "1" {
		return true
	}
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func (s *Server) setSessionCookie(w http.ResponseWriter, r *http.Request, userID string) (string, error) {
	token, err := auth.NewToken()
	if err != nil {
		return "", err
	}
	now := s.now()
	hash := auth.HashToken(token)
	if err := s.store.CreateSession(r.Context(), hash, userID, store.FormatTime(now), store.FormatTime(now.Add(auth.SessionTTL))); err != nil {
		return "", err
	}
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookies(r),
		Expires:  now.Add(auth.SessionTTL),
	})
	return hash, nil
}

func (s *Server) clearSessionCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     cookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   s.secureCookies(r),
		MaxAge:   -1,
	})
}

func (s *Server) sessionFromRequest(r *http.Request) (*store.User, string, bool) {
	token := ""
	if c, err := r.Cookie(cookieName); err == nil {
		token = c.Value
	}
	if token == "" {
		if header := r.Header.Get("Authorization"); strings.HasPrefix(header, "Bearer ") {
			token = strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
		}
	}
	if token == "" {
		return nil, "", false
	}
	hash := auth.HashToken(token)
	now := s.now()
	user, err := s.store.SessionUser(r.Context(), hash, store.FormatTime(now))
	if err != nil || user.Disabled {
		return nil, "", false
	}
	if user.LastSeenAt < store.FormatTime(now.Add(-time.Minute)) {
		at := store.FormatTime(now)
		_ = s.store.TouchSeen(r.Context(), user.ID, at)
		user.LastSeenAt = at
	}
	return user, hash, true
}

func (s *Server) requireUser(w http.ResponseWriter, r *http.Request) (*store.User, string, bool) {
	user, hash, ok := s.sessionFromRequest(r)
	if !ok {
		writeErr(w, http.StatusUnauthorized, "Please sign in to continue.")
		return nil, "", false
	}
	return user, hash, true
}

// membershipFor returns the caller's membership. Self-hosted servers have one
// workspace; hosted accounts belong to one workspace.
func (s *Server) membershipFor(ctx context.Context, user *store.User) (*store.Membership, error) {
	if s.IsHosted() {
		return s.store.GetMembershipForUser(ctx, user.ID)
	}
	return s.store.GetMembership(ctx, WorkspaceID, user.ID)
}

func (s *Server) requireMembership(w http.ResponseWriter, r *http.Request, user *store.User) (*store.Membership, bool) {
	m, err := s.membershipFor(r.Context(), user)
	if err != nil {
		writeErr(w, http.StatusForbidden, "Your account is not part of a workspace on this server.")
		return nil, false
	}
	return m, true
}

func (s *Server) requireMembershipUser(w http.ResponseWriter, r *http.Request) (*store.User, *store.Membership, string, bool) {
	user, hash, ok := s.requireUser(w, r)
	if !ok {
		return nil, nil, "", false
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return nil, nil, "", false
	}
	return user, m, hash, true
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) (*store.User, *store.Membership, string, bool) {
	user, hash, ok := s.requireUser(w, r)
	if !ok {
		return nil, nil, "", false
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return nil, nil, "", false
	}
	if m.Role != "Admin" {
		writeErr(w, http.StatusForbidden, "Only a workspace Admin can do this.")
		return nil, nil, "", false
	}
	return user, m, hash, true
}

// ---------- owner (operator) helpers ----------

func (s *Server) isOperator(user *store.User) bool {
	if user == nil {
		return false
	}
	if len(s.operators) == 0 {
		// Self-hosted servers have no operator list: the workspace Admin is the owner.
		return !s.IsHosted() && user.IsAdmin
	}
	return s.operators[strings.ToLower(user.Email)]
}

func (s *Server) requireOperator(w http.ResponseWriter, r *http.Request) (*store.User, string, bool) {
	user, hash, ok := s.requireUser(w, r)
	if !ok {
		return nil, "", false
	}
	if !s.isOperator(user) {
		writeErr(w, http.StatusForbidden, "The owner console is not available for this account.")
		return nil, "", false
	}
	return user, hash, true
}

// ---------- email layer helper ----------

// sendEmail renders a template, sends it through the email layer and stores a
// row in the outbox. When SMTP is not configured the console sender logs it.
func (s *Server) sendEmail(ctx context.Context, workspaceID, to, templateName string, data map[string]string) *store.EmailOutboxEntry {
	tpl, ok := email.Templates[templateName]
	if !ok {
		return nil
	}
	to = auth.NormalizeEmail(to)
	if to == "" {
		return nil
	}
	subject, err := renderTemplate("subject:"+templateName, tpl.Subject, data)
	if err != nil {
		subject = tpl.Subject
	}
	body, err := renderTemplate("body:"+templateName, tpl.Body, data)
	if err != nil {
		body = tpl.Body
	}
	id, _ := auth.NewID("eml")
	if id == "" {
		id = "eml_" + store.FormatTime(s.now())
	}
	entry := &store.EmailOutboxEntry{
		ID:          id,
		WorkspaceID: workspaceID,
		ToEmail:     to,
		Template:    templateName,
		Subject:     subject,
		Body:        body,
		Status:      "logged",
		CreatedAt:   store.FormatTime(s.now()),
	}
	htmlBody := email.RenderHTML(templateName, data)
	err = s.mailer.Send(ctx, email.Message{To: to, Subject: subject, Text: body, HTML: htmlBody})
	if err != nil {
		entry.Status = "failed"
		entry.Error = err.Error()
	} else {
		entry.SentAt = store.FormatTime(s.now())
		if s.mailer.Name() == "console" {
			entry.Status = "logged"
		} else {
			entry.Status = "sent"
		}
	}
	_ = s.store.AddEmailOutbox(ctx, entry)
	return entry
}

func renderTemplate(name, text string, data map[string]string) (string, error) {
	tpl, err := template.New(name).Option("missingkey=zero").Parse(text)
	if err != nil {
		return "", err
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, data); err != nil {
		return "", err
	}
	return buf.String(), nil
}

func (s *Server) emailLink(path string) string {
	if s.baseURL == "" {
		return path
	}
	if !strings.HasPrefix(path, "/") {
		path = "/" + path
	}
	return s.baseURL + path
}

// ---------- workspace ----------

// WorkspaceMember is a workspace member built from accounts and memberships.
type WorkspaceMember struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Color    string `json:"color"`
	Initials string `json:"initials"`
	Email    string `json:"email"`
	Role     string `json:"role"`
}

// Workspace mirrors the local Kando workspace shape.
type Workspace struct {
	ID                string            `json:"id"`
	Name              string            `json:"name"`
	Description       string            `json:"description"`
	DefaultBackground string            `json:"defaultBackground"`
	Members           []WorkspaceMember `json:"members"`
	Collections       []json.RawMessage `json:"collections"`
	Archived          bool              `json:"archived"`
	ArchivedAt        *string           `json:"archivedAt"`
	CreatedAt         string            `json:"createdAt"`
	UpdatedAt         string            `json:"updatedAt"`
}

var memberColors = []string{
	"#2F6B55", "#C65D3B", "#4C6FA8", "#8A5FA8", "#B07D2B", "#3D7F8C", "#A34A63", "#5F7A3D",
}

func colorForUser(id string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(id))
	return memberColors[int(h.Sum32())%len(memberColors)]
}

func initialsFor(name string) string {
	fields := strings.Fields(name)
	if len(fields) == 0 {
		return "?"
	}
	if len(fields) == 1 {
		r := []rune(fields[0])
		if len(r) >= 2 {
			return strings.ToUpper(string(r[:2]))
		}
		return strings.ToUpper(string(r))
	}
	r1 := []rune(fields[0])
	r2 := []rune(fields[1])
	return strings.ToUpper(string(r1[0]) + string(r2[0]))
}

// ensureWorkspace creates the single self-hosted workspace if it is missing.
func (s *Server) ensureWorkspace(ctx context.Context, now time.Time) error {
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	_, err := s.store.GetWorkspace(ctx, WorkspaceID)
	if err == nil {
		return nil
	}
	if !errors.Is(err, store.ErrNotFound) {
		return err
	}
	ts := store.FormatTime(now)
	ws := Workspace{
		ID:                WorkspaceID,
		Name:              "Team workspace",
		Description:       "Shared boards for your team.",
		DefaultBackground: "sunset",
		Members:           []WorkspaceMember{},
		Collections:       []json.RawMessage{},
		CreatedAt:         ts,
		UpdatedAt:         ts,
	}
	data, err := json.Marshal(ws)
	if err != nil {
		return err
	}
	return s.store.UpsertWorkspace(ctx, WorkspaceID, string(data), ts)
}

// createWorkspace makes a new customer workspace on a hosted server.
func (s *Server) createWorkspace(ctx context.Context, name, description string, now time.Time) (string, error) {
	id, err := auth.NewID("ws")
	if err != nil {
		return "", err
	}
	ts := store.FormatTime(now)
	ws := Workspace{
		ID:                id,
		Name:              name,
		Description:       description,
		DefaultBackground: "sunset",
		Members:           []WorkspaceMember{},
		Collections:       []json.RawMessage{},
		CreatedAt:         ts,
		UpdatedAt:         ts,
	}
	data, err := json.Marshal(ws)
	if err != nil {
		return "", err
	}
	s.wsMu.Lock()
	defer s.wsMu.Unlock()
	if err := s.store.UpsertWorkspace(ctx, id, string(data), ts); err != nil {
		return "", err
	}
	if err := s.store.SaveWorkspacePlan(ctx, &store.WorkspacePlan{
		WorkspaceID: id, Plan: "free", Status: "active", UpdatedAt: ts,
	}); err != nil {
		return "", err
	}
	return id, nil
}

// loadWorkspace reads one workspace and rebuilds its members from accounts.
func (s *Server) loadWorkspace(ctx context.Context, workspaceID string) (*Workspace, error) {
	rec, err := s.store.GetWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	var ws Workspace
	if err := json.Unmarshal([]byte(rec.Data), &ws); err != nil {
		return nil, fmt.Errorf("workspace data is damaged: %w", err)
	}
	if ws.ID == "" {
		ws.ID = workspaceID
	}
	if ws.Collections == nil {
		ws.Collections = []json.RawMessage{}
	}
	if ws.DefaultBackground == "" {
		ws.DefaultBackground = "sunset"
	}
	members, err := s.store.ListMemberships(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	ws.Members = make([]WorkspaceMember, 0, len(members))
	for _, m := range members {
		if m.Disabled {
			continue
		}
		ws.Members = append(ws.Members, WorkspaceMember{
			ID:       m.UserID,
			Name:     m.DisplayName,
			Color:    colorForUser(m.UserID),
			Initials: initialsFor(m.DisplayName),
			Email:    m.Email,
			Role:     m.Role,
		})
	}
	return &ws, nil
}

// ---------- board metadata & permissions ----------

type boardMeta struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	Title       string `json:"title"`
	Visibility  string `json:"visibility"`
	Permissions struct {
		Roles map[string]string `json:"roles"`
	} `json:"permissions"`
}

func parseBoardMeta(raw []byte) (boardMeta, error) {
	var meta boardMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return meta, err
	}
	if meta.Permissions.Roles == nil {
		meta.Permissions.Roles = map[string]string{}
	}
	if meta.Visibility == "" {
		meta.Visibility = "workspace"
	}
	return meta, nil
}

func mapWorkspaceRole(role string) string {
	switch role {
	case "Admin":
		return "admin"
	case "Observer":
		return "observer"
	case "Guest":
		return "guest"
	default:
		return "member"
	}
}

func validBoardRole(role string) bool {
	switch role {
	case "admin", "member", "observer", "guest":
		return true
	}
	return false
}

// effectiveBoardRole returns the board role for a workspace member.
func effectiveBoardRole(wsRole string, meta boardMeta, userID string) (string, bool) {
	if wsRole == "Admin" {
		return "admin", true
	}
	if role, ok := meta.Permissions.Roles[userID]; ok && validBoardRole(role) {
		return role, true
	}
	if meta.Visibility == "private" {
		return "", false
	}
	return mapWorkspaceRole(wsRole), true
}

func canReadBoard(wsRole string, meta boardMeta, userID string) bool {
	_, ok := effectiveBoardRole(wsRole, meta, userID)
	return ok
}

func canWriteBoard(wsRole string, meta boardMeta, userID string) bool {
	if wsRole == "Admin" {
		return true
	}
	if wsRole != "Member" {
		return false
	}
	role, ok := effectiveBoardRole(wsRole, meta, userID)
	return ok && (role == "admin" || role == "member")
}

// ---------- sync state ----------

type StateSettings struct {
	DisplayName    string            `json:"displayName"`
	Appearance     map[string]string `json:"appearance"`
	ViewAsMemberID *string           `json:"viewAsMemberId"`
}

type StateOut struct {
	Version           int               `json:"version"`
	Workspaces        []Workspace       `json:"workspaces"`
	ActiveWorkspaceID string            `json:"activeWorkspaceId"`
	RecentBoardIDs    []string          `json:"recentBoardIds"`
	Boards            []json.RawMessage `json:"boards"`
	Settings          StateSettings     `json:"settings"`
	UpdatedAt         string            `json:"updatedAt"`
}

type SyncResponse struct {
	Authenticated bool                   `json:"authenticated"`
	User          UserView               `json:"user"`
	Role          string                 `json:"role"`
	Server        ServerInfo             `json:"server"`
	State         StateOut               `json:"state"`
	Revisions     map[string]int         `json:"revisions"`
	Unread        int                    `json:"unread"`
	Entitlements  licensing.Entitlements `json:"entitlements"`
	Presence      []PresenceView         `json:"presence"`
	ServerTime    string                 `json:"serverTime"`
}

func (s *Server) buildState(ctx context.Context, workspaceID string, user *store.User, role string) (StateOut, map[string]int, error) {
	ws, err := s.loadWorkspace(ctx, workspaceID)
	if err != nil {
		return StateOut{}, nil, err
	}
	recs, err := s.store.ListBoards(ctx, workspaceID)
	if err != nil {
		return StateOut{}, nil, err
	}
	revisions := map[string]int{}
	boards := []json.RawMessage{}
	for _, rec := range recs {
		meta, err := parseBoardMeta([]byte(rec.Data))
		if err != nil {
			continue
		}
		if !canReadBoard(role, meta, user.ID) {
			continue
		}
		boards = append(boards, json.RawMessage(rec.Data))
		revisions[rec.ID] = rec.Revision
	}
	state := StateOut{
		Version:           5,
		Workspaces:        []Workspace{*ws},
		ActiveWorkspaceID: workspaceID,
		RecentBoardIDs:    []string{},
		Boards:            boards,
		Settings: StateSettings{
			DisplayName:    user.DisplayName,
			Appearance:     map[string]string{"theme": "light", "density": "comfortable"},
			ViewAsMemberID: nil,
		},
		UpdatedAt: store.FormatTime(s.now()),
	}
	return state, revisions, nil
}

// planFor returns the stored plan state and the effective plan table row for a
// workspace. Held in one place so every entitlement check uses the same rule.
func (s *Server) planFor(ctx context.Context, workspaceID string) (*store.WorkspacePlan, licensing.Plan, error) {
	wp, err := s.store.GetWorkspacePlan(ctx, workspaceID)
	if err != nil {
		return nil, licensing.Plan{}, err
	}
	plan, ok := licensing.PlanByID(wp.Plan)
	if !ok {
		plan, _ = licensing.PlanByID("free")
	}
	return wp, plan, nil
}

func (s *Server) entitlements(ctx context.Context, workspaceID string) (licensing.Entitlements, error) {
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	active, err := s.store.CountActiveSeats(ctx, workspaceID, cutoff)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	if s.IsHosted() {
		wp, plan, err := s.planFor(ctx, workspaceID)
		if err != nil {
			return licensing.Entitlements{}, err
		}
		return licensing.ComputePlan(active, plan, wp.Status, now), nil
	}
	if s.ownerPro {
		return licensing.ComputeOwnerPro(active), nil
	}
	key, err := s.store.GetSetting(ctx, settingLicenseKey)
	if err != nil {
		return licensing.Entitlements{}, err
	}
	info := licensing.Verify(key, now)
	return licensing.Compute(active, info, now), nil
}

// entitlementsForUser overlays a hosted user's per-person Pro plan on the
// workspace entitlements. Pro adds features for that person only and never
// raises the workspace active-user cap.
func (s *Server) entitlementsForUser(ctx context.Context, workspaceID, userID string) (licensing.Entitlements, error) {
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return ent, err
	}
	if !s.IsHosted() || userID == "" {
		return licensing.ApplyUserPro(ent, "", ""), nil
	}
	up, err := s.store.GetUserPlan(ctx, userID)
	if err != nil {
		return ent, err
	}
	return licensing.ApplyUserPro(ent, up.Plan, up.Status), nil
}

// isActiveWithinWindow reports whether a user counts as active right now.
func isActiveWithinWindow(u *store.User, cutoff string) bool {
	return (u.LastLoginAt != "" && u.LastLoginAt >= cutoff) || (u.LastSeenAt != "" && u.LastSeenAt >= cutoff)
}

// canUserBecomeActive checks the seat limit for an account that is about to
// sign in. Existing active users, Admins and Guests always get in so a
// workspace that is over its limit stays repairable and data stays readable.
func (s *Server) canUserBecomeActive(ctx context.Context, workspaceID string, u *store.User, role string) (bool, string) {
	if u.IsAdmin || role == "Admin" || role == "Guest" {
		return true, ""
	}
	now := s.now()
	cutoff := store.FormatTime(now.AddDate(0, 0, -licensing.ActiveWindowDays))
	if isActiveWithinWindow(u, cutoff) {
		return true, ""
	}
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This workspace is over its user limit (%d active users, limit %d). Boards stay readable. Ask an Admin to remove users or upgrade the plan.",
			ent.ActiveUsers, ent.Limit,
		)
	}
	return true, ""
}

// canCreateSeatUser checks whether a new non-guest user fits under the limit.
func (s *Server) canCreateSeatUser(ctx context.Context, workspaceID, role string) (bool, string) {
	if role == "Guest" {
		return true, ""
	}
	ent, err := s.entitlements(ctx, workspaceID)
	if err != nil {
		return true, ""
	}
	if !ent.CanAddSeat() {
		return false, fmt.Sprintf(
			"This workspace has reached its limit of %d active users. Upgrade the workspace plan for more active users, or remove an active user first. Boards stay readable.",
			ent.Limit,
		)
	}
	return true, ""
}

// ---------- public handlers ----------

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	info := s.serverInfoFor(r)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":              true,
		"name":            info.Name,
		"signupOpen":      info.SignupOpen,
		"signupMode":      info.SignupMode,
		"needsSetup":      info.NeedsSetup,
		"version":         info.Version,
		"team":            true,
		"mode":            info.Mode,
		"billingProvider": info.BillingProvider,
		"testMode":        info.TestMode,
		"billingNote":     info.BillingNote,
		"setupComplete":   info.SetupComplete,
		"serverUrl":       info.ServerURL,
		"lanUrls":         info.LanURLs,
	})
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.sessionFromRequest(r)
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfoFor(r),
		})
		return
	}
	m, err := s.membershipFor(r.Context(), user)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{
			"authenticated": false,
			"server":        s.serverInfoFor(r),
		})
		return
	}
	ent, _ := s.entitlementsForUser(r.Context(), m.WorkspaceID, user.ID)
	writeJSON(w, http.StatusOK, map[string]any{
		"authenticated": true,
		"user":          s.viewUser(user),
		"role":          m.Role,
		"workspaceId":   m.WorkspaceID,
		"server":        s.serverInfoFor(r),
		"entitlements":  ent,
	})
}

func (s *Server) handleSync(w http.ResponseWriter, r *http.Request) {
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
	state, revisions, err := s.buildState(ctx, wsID, user, m.Role)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the workspace.")
		return
	}
	ent, err := s.entitlementsForUser(ctx, wsID, user.ID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not check the workspace limits.")
		return
	}
	unread, _ := s.store.UnreadCount(ctx, wsID, user.ID)
	writeJSON(w, http.StatusOK, SyncResponse{
		Authenticated: true,
		User:          s.viewUser(user),
		Role:          m.Role,
		Server:        s.serverInfoFor(r),
		State:         state,
		Revisions:     revisions,
		Unread:        unread,
		Entitlements:  ent,
		Presence:      s.hub.Presence(wsID, s.now()),
		ServerTime:    store.FormatTime(s.now()),
	})
}

// validateDisplayName returns a trimmed name or a plain-word error.
func validateDisplayName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", "Enter a display name."
	}
	if utf8.RuneCountInString(name) > 60 {
		return "", "Use 60 characters or fewer for the display name."
	}
	return name, ""
}

// validateWorkspaceName returns a trimmed workspace name or a plain-word error.
func validateWorkspaceName(name string) (string, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", "Enter a workspace name."
	}
	if utf8.RuneCountInString(name) > 80 {
		return "", "Use 80 characters or fewer for the workspace name."
	}
	return name, ""
}

// ---------- startup maintenance ----------

// RunDailyBackup writes today's automatic backup if it is missing. In hosted
// mode every workspace gets its own folder and file.
func (s *Server) RunDailyBackup(ctx context.Context) (string, error) {
	if !s.IsHosted() {
		return s.store.WriteDailyBackup(ctx, s.now())
	}
	workspaces, err := s.store.ListWorkspaces(ctx)
	if err != nil {
		return "", err
	}
	last := ""
	for _, w := range workspaces {
		path, err := s.store.WriteWorkspaceDailyBackup(ctx, w.ID, s.now())
		if err != nil {
			return "", err
		}
		last = path
	}
	if last == "" {
		last = s.store.BackupDir()
	}
	return last, nil
}

// StartBackground runs daily backups and presence cleanup until ctx is done.
func (s *Server) StartBackground(ctx context.Context) {
	_, _ = s.RunDailyBackup(ctx)
	if !s.IsHosted() {
		go s.runUpdateLoop(ctx)
	}
	go func() {
		backupTicker := time.NewTicker(6 * time.Hour)
		presenceTicker := time.NewTicker(10 * time.Second)
		cleanTicker := time.NewTicker(time.Hour)
		defer backupTicker.Stop()
		defer presenceTicker.Stop()
		defer cleanTicker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-backupTicker.C:
				_, _ = s.RunDailyBackup(ctx)
			case <-presenceTicker.C:
				s.cleanupPresence()
			case <-cleanTicker.C:
				_ = s.store.PurgeExpiredSessions(ctx, store.FormatTime(s.now()))
			}
		}
	}()
}

func (s *Server) cleanupPresence() {
	changed := s.hub.CleanupPresence(s.now())
	for _, wsID := range changed {
		s.broadcastPresence(wsID)
	}
}

func (s *Server) broadcastPresence(workspaceID string) {
	users := s.hub.Presence(workspaceID, s.now())
	s.hub.Broadcast(workspaceID, Event{Type: "presence", Data: map[string]any{"users": users}}, nil)
}

// RestoreFromFile loads a backup file into the data folder. Used by the CLI.
func RestoreFromFile(ctx context.Context, dataDir, file string) error {
	raw, err := os.ReadFile(file)
	if err != nil {
		return fmt.Errorf("read backup: %w", err)
	}
	var b store.Backup
	if err := json.Unmarshal(raw, &b); err != nil {
		return fmt.Errorf("The file is not valid JSON.")
	}
	st, err := store.Open(dataDir)
	if err != nil {
		return err
	}
	defer st.Close()
	return st.RestoreBackup(ctx, &b)
}
