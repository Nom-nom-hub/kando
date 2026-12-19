// Package server implements the Kando team server HTTP API: accounts,
// workspaces, board sync, presence, notifications, admin, backups, plans,
// billing and the owner console.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"kando/internal/access"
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
	// SecretKey overrides KANDO_SECRET_KEY for integration secret encryption
	// (tests only; production uses the env var or a generated key file).
	SecretKey string
	// WebhookAllowPrivate lets tests send webhooks to a local test server.
	// It is never set from the environment.
	WebhookAllowPrivate bool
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

	// v1.3 integrations: encrypted secrets, outbound HTTP and the wake channel
	// that faster delivery workers listen on.
	secretKey           string
	integrationKey      []byte
	webhookHTTP         *http.Client
	webhookAllowPrivate bool
	integrationKick     chan struct{}
	integrationMuxOnce  sync.Once
	integrationMux      *http.ServeMux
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
	s.secretKey = cfg.SecretKey
	s.webhookAllowPrivate = cfg.WebhookAllowPrivate
	s.webhookHTTP = newSafeHTTPClient(webhookTimeout)
	s.integrationKick = make(chan struct{}, 1)
	if err := st.EnsureIntegrationsSchema(context.Background()); err != nil {
		_ = st.Close()
		return nil, err
	}
	if err := s.loadIntegrationKey(); err != nil {
		_ = st.Close()
		return nil, err
	}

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
	mux.HandleFunc("POST /api/workspaces", s.handleCreateWorkspace)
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

	// Integration routes live in their own mux (integrations_router.go) and
	// are checked before this mux. Board writes are captured for events.
	return securityHeaders(s.integrationMiddleware(mux))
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
