package server

import (
	"bytes"
	"context"
	"fmt"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"text/template"
	"time"
	"unicode/utf8"

	"kando/internal/access"
	"kando/internal/auth"
	"kando/internal/email"
	"kando/internal/store"
)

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

// workspaceIDFromRequest returns the workspace chosen by the client, if any.
// The header is used by API calls and the query parameter by the event stream.
func workspaceIDFromRequest(r *http.Request) string {
	if id := strings.TrimSpace(r.Header.Get("X-Kando-Workspace")); id != "" {
		return id
	}
	return strings.TrimSpace(r.URL.Query().Get("workspace"))
}

// membershipFor returns the caller's default membership. Self-hosted servers
// default to their main workspace; hosted accounts default to their oldest
// workspace. Request-scoped handlers use requireMembership so a client can
// select any workspace it belongs to.
func (s *Server) membershipFor(ctx context.Context, user *store.User) (*store.Membership, error) {
	if s.IsHosted() {
		return s.store.GetMembershipForUser(ctx, user.ID)
	}
	return s.store.GetMembership(ctx, WorkspaceID, user.ID)
}

func (s *Server) requireMembership(w http.ResponseWriter, r *http.Request, user *store.User) (*store.Membership, bool) {
	if wsID := workspaceIDFromRequest(r); wsID != "" {
		m, err := s.store.GetMembership(r.Context(), wsID, user.ID)
		if err != nil {
			writeErr(w, http.StatusForbidden, "You do not have access to this workspace.")
			return nil, false
		}
		return m, true
	}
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
