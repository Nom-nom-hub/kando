// Package store is the SQLite data layer for the Kando server. It stores
// accounts, sessions, memberships, workspaces, boards, plans, billing records,
// email outbox entries and license keys. Board JSON uses the same shape as the
// local Kando app.
package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// ErrNotFound is returned when a row does not exist.
var ErrNotFound = errors.New("not found")

// TimeLayout is a fixed-width UTC timestamp so text ordering matches time order.
const TimeLayout = "2006-01-02T15:04:05.000Z"

// FormatTime formats a time for storage and JSON.
func FormatTime(t time.Time) string {
	return t.UTC().Format(TimeLayout)
}

// Now returns the current time in storage format.
func Now() string {
	return FormatTime(time.Now())
}

// Store wraps the SQLite database and the data folder.
type Store struct {
	db      *sql.DB
	DataDir string
	DBPath  string
}

// User is an account on this server.
type User struct {
	ID            string `json:"id"`
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	PasswordHash  string `json:"passwordHash"`
	IsAdmin       bool   `json:"isAdmin"`
	Disabled      bool   `json:"disabled"`
	EmailVerified bool   `json:"emailVerified"`
	CreatedAt     string `json:"createdAt"`
	LastLoginAt   string `json:"lastLoginAt"`
	LastSeenAt    string `json:"lastSeenAt"`
}

// APIToken is a personal access token for one user in one workspace. Raw
// tokens are never stored; only a SHA-256 hash and a short display prefix.
type APIToken struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	UserID      string `json:"userId"`
	Name        string `json:"name"`
	Prefix      string `json:"prefix"`
	TokenHash   string `json:"-"`
	CreatedAt   string `json:"createdAt"`
	LastUsedAt  string `json:"lastUsedAt"`
	RevokedAt   string `json:"revokedAt"`
}

// WorkspaceRecord is the stored Workspace JSON document.
type WorkspaceRecord struct {
	ID        string `json:"id"`
	Data      string `json:"data"`
	UpdatedAt string `json:"updatedAt"`
}

// WorkspacePlan is the plan and subscription state of one workspace.
type WorkspacePlan struct {
	WorkspaceID       string `json:"workspaceId"`
	Plan              string `json:"plan"`
	Status            string `json:"status"`
	Provider          string `json:"provider"`
	CustomerID        string `json:"customerId"`
	SubscriptionID    string `json:"subscriptionId"`
	Seats             int    `json:"seats"`
	CurrentPeriodEnd  string `json:"currentPeriodEnd"`
	CancelAtPeriodEnd bool   `json:"cancelAtPeriodEnd"`
	UpdatedAt         string `json:"updatedAt"`
}

// UserPlan is the per-person Pro subscription state of one account. Pro is
// separate from the workspace plan and never raises a workspace user cap.
type UserPlan struct {
	UserID            string `json:"userId"`
	Plan              string `json:"plan"`
	Status            string `json:"status"`
	Provider          string `json:"provider"`
	CustomerID        string `json:"customerId"`
	SubscriptionID    string `json:"subscriptionId"`
	CurrentPeriodEnd  string `json:"currentPeriodEnd"`
	CancelAtPeriodEnd bool   `json:"cancelAtPeriodEnd"`
	UpdatedAt         string `json:"updatedAt"`
}

// Membership links a user to a workspace with a role.
type Membership struct {
	WorkspaceID string `json:"workspaceId"`
	UserID      string `json:"userId"`
	Role        string `json:"role"`
	CreatedAt   string `json:"createdAt"`
	// Joined user fields for listings.
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	Disabled      bool   `json:"disabled"`
	EmailVerified bool   `json:"emailVerified"`
	LastLoginAt   string `json:"lastLoginAt"`
	LastSeenAt    string `json:"lastSeenAt"`
	IsAdmin       bool   `json:"-"`
}

// BoardRecord is a board JSON document plus sync metadata.
type BoardRecord struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	Data        string `json:"data"`
	Revision    int    `json:"revision"`
	UpdatedBy   string `json:"updatedBy"`
	UpdatedAt   string `json:"updatedAt"`
}

// Invitation is a one-time shareable invite link.
type Invitation struct {
	Token          string `json:"token"`
	WorkspaceID    string `json:"workspaceId"`
	Email          string `json:"email"`
	Role           string `json:"role"`
	InvitedBy      string `json:"invitedBy"`
	CreatedAt      string `json:"createdAt"`
	ExpiresAt      string `json:"expiresAt"`
	AcceptedAt     string `json:"acceptedAt"`
	AcceptedUserID string `json:"acceptedUserId"`
}

// Notification is an inbox entry for one user.
type Notification struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	UserID      string `json:"userId"`
	Type        string `json:"type"`
	Text        string `json:"text"`
	BoardID     string `json:"boardId"`
	CardID      string `json:"cardId"`
	ActorID     string `json:"actorId"`
	ActorName   string `json:"actorName"`
	CreatedAt   string `json:"createdAt"`
	ReadAt      string `json:"readAt"`
}

// EmailOutboxEntry is one email the server tried to send or logged.
type EmailOutboxEntry struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	ToEmail     string `json:"toEmail"`
	Template    string `json:"template"`
	Subject     string `json:"subject"`
	Body        string `json:"body"`
	Status      string `json:"status"`
	Error       string `json:"error,omitempty"`
	CreatedAt   string `json:"createdAt"`
	SentAt      string `json:"sentAt,omitempty"`
}

// EmailVerification is a one-time email verification token (hashed).
type EmailVerification struct {
	TokenHash string `json:"tokenHash"`
	UserID    string `json:"userId"`
	Email     string `json:"email"`
	CreatedAt string `json:"createdAt"`
	ExpiresAt string `json:"expiresAt"`
	UsedAt    string `json:"usedAt"`
}

// AttachmentRecord is metadata for one uploaded file stored on disk under
// DATA_DIR/attachments. The file bytes never live in the board JSON.
type AttachmentRecord struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	BoardID     string `json:"boardId"`
	CardID      string `json:"cardId"`
	Name        string `json:"name"`
	Mime        string `json:"mime"`
	Size        int64  `json:"size"`
	CreatedAt   string `json:"createdAt"`
}

// PasswordReset is a one-time password reset token (hashed).
type PasswordReset struct {
	TokenHash string `json:"tokenHash"`
	UserID    string `json:"userId"`
	CreatedAt string `json:"createdAt"`
	ExpiresAt string `json:"expiresAt"`
	UsedAt    string `json:"usedAt"`
}

// SignupRequest is a hosted sign-up stored in waiting-list mode.
type SignupRequest struct {
	ID            string `json:"id"`
	Email         string `json:"email"`
	DisplayName   string `json:"displayName"`
	WorkspaceName string `json:"workspaceName"`
	PasswordHash  string `json:"passwordHash"`
	Status        string `json:"status"` // waiting, approved, declined, invited
	CreatedAt     string `json:"createdAt"`
	DecidedAt     string `json:"decidedAt"`
	DecidedBy     string `json:"decidedBy"`
}

// BillingEvent records a processed billing event for idempotency.
type BillingEvent struct {
	ID          string `json:"id"`
	Provider    string `json:"provider"`
	Type        string `json:"type"`
	WorkspaceID string `json:"workspaceId"`
	ReceivedAt  string `json:"receivedAt"`
}

// InvoiceRecord is one stored invoice for the billing page.
type InvoiceRecord struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	CustomerID  string `json:"customerId,omitempty"`
	Provider    string `json:"provider"`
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

// LicenseKey is an offline license key issued by the owner console.
type LicenseKey struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId,omitempty"`
	Customer    string `json:"customer"`
	Email       string `json:"email,omitempty"`
	Seats       int    `json:"seats"`
	Expires     string `json:"expires,omitempty"`
	Key         string `json:"key"`
	Status      string `json:"status"` // active or revoked
	CreatedAt   string `json:"createdAt"`
	RevokedAt   string `json:"revokedAt,omitempty"`
}

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL DEFAULT '',
  last_seen_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  prefix TEXT NOT NULL DEFAULT '',
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL DEFAULT '',
  revoked_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_hash ON api_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_api_tokens_owner ON api_tokens(workspace_id, user_id, created_at);
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workspace_plans (
  workspace_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  subscription_id TEXT NOT NULL DEFAULT '',
  seats INTEGER NOT NULL DEFAULT 0,
  current_period_end TEXT NOT NULL DEFAULT '',
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workspace_plans_customer ON workspace_plans(customer_id);
CREATE INDEX IF NOT EXISTS idx_workspace_plans_subscription ON workspace_plans(subscription_id);
CREATE TABLE IF NOT EXISTS user_plans (
  user_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active',
  provider TEXT NOT NULL DEFAULT '',
  customer_id TEXT NOT NULL DEFAULT '',
  subscription_id TEXT NOT NULL DEFAULT '',
  current_period_end TEXT NOT NULL DEFAULT '',
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_plans_customer ON user_plans(customer_id);
CREATE INDEX IF NOT EXISTS idx_user_plans_subscription ON user_plans(subscription_id);
CREATE TABLE IF NOT EXISTS memberships (
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships(user_id);
CREATE TABLE IF NOT EXISTS boards (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  data TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_boards_workspace ON boards(workspace_id);
CREATE TABLE IF NOT EXISTS board_revisions (
  board_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (board_id, revision)
);
CREATE TABLE IF NOT EXISTS invitations (
  token TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  invited_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  accepted_at TEXT NOT NULL DEFAULT '',
  accepted_user_id TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  text TEXT NOT NULL,
  board_id TEXT NOT NULL DEFAULT '',
  card_id TEXT NOT NULL DEFAULT '',
  actor_id TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  read_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(workspace_id, user_id, read_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_verifications (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  card_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachments_workspace ON attachments(workspace_id);
CREATE INDEX IF NOT EXISTS idx_attachments_board ON attachments(board_id);
CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT '',
  to_email TEXT NOT NULL,
  template TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_email_outbox_created ON email_outbox(created_at);
CREATE TABLE IF NOT EXISTS signup_requests (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  workspace_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at TEXT NOT NULL,
  decided_at TEXT NOT NULL DEFAULT '',
  decided_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_signup_requests_status ON signup_requests(status, created_at);
CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  type TEXT NOT NULL,
  workspace_id TEXT NOT NULL DEFAULT '',
  received_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  customer_id TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  number TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL DEFAULT 'paid',
  description TEXT NOT NULL DEFAULT '',
  period_start TEXT NOT NULL DEFAULT '',
  period_end TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  url TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_invoices_workspace ON invoices(workspace_id, created_at);
CREATE TABLE IF NOT EXISTS license_keys (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL DEFAULT '',
  customer TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  seats INTEGER NOT NULL,
  expires TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_license_keys_email ON license_keys(email);
`

// Open creates the data folders and opens (or creates) kando.db.
func Open(dataDir string) (*Store, error) {
	if dataDir == "" {
		dataDir = "./kando-data"
	}
	abs, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(abs, 0o755); err != nil {
		return nil, fmt.Errorf("create data folder: %w", err)
	}
	for _, sub := range []string{"backups", "uploads", "attachments"} {
		if err := os.MkdirAll(filepath.Join(abs, sub), 0o755); err != nil {
			return nil, fmt.Errorf("create %s folder: %w", sub, err)
		}
	}
	dbPath := filepath.Join(abs, "kando.db")
	dsn := "file:" + dbPath + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)&_pragma=synchronous(NORMAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// One connection keeps writes simple and avoids SQLITE_BUSY for a small team.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("create schema: %w", err)
	}
	if err := ensureColumn(db, "users", "email_verified", "INTEGER NOT NULL DEFAULT 0"); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate users: %w", err)
	}
	if _, err := db.Exec(`INSERT OR IGNORE INTO board_revisions(board_id, revision, data) SELECT id, revision, data FROM boards`); err != nil {
		db.Close()
		return nil, fmt.Errorf("backfill board revisions: %w", err)
	}
	st := &Store{db: db, DataDir: abs, DBPath: dbPath}
	// Move any legacy inline base64 attachments from board JSON onto disk.
	if _, err := st.MigrateInlineAttachments(context.Background()); err != nil {
		db.Close()
		return nil, fmt.Errorf("migrate attachments: %w", err)
	}
	return st, nil
}

func ensureColumn(db *sql.DB, table, column, definition string) error {
	rows, err := db.Query(`PRAGMA table_info(` + table + `)`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt any
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return err
		}
		if name == column {
			return nil
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	_, err = db.Exec(`ALTER TABLE ` + table + ` ADD COLUMN ` + column + ` ` + definition)
	return err
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// DB exposes the handle for backup and restore.
func (s *Store) DB() *sql.DB { return s.db }

// ---------- users ----------

const userColumns = `id, email, display_name, password_hash, is_admin, disabled, email_verified, created_at, last_login_at, last_seen_at`

// CreateUser inserts a new account. Email must already be normalized.
func (s *Store) CreateUser(ctx context.Context, u *User) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO users(id, email, display_name, password_hash, is_admin, disabled, email_verified, created_at, last_login_at, last_seen_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?)`,
		u.ID, u.Email, u.DisplayName, u.PasswordHash, boolInt(u.IsAdmin), boolInt(u.Disabled), boolInt(u.EmailVerified), u.CreatedAt, u.LastLoginAt, u.LastSeenAt)
	return err
}

func scanUser(row interface{ Scan(...any) error }) (*User, error) {
	var u User
	var admin, disabled, verified int
	if err := row.Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &admin, &disabled, &verified, &u.CreatedAt, &u.LastLoginAt, &u.LastSeenAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.IsAdmin = admin != 0
	u.Disabled = disabled != 0
	u.EmailVerified = verified != 0
	return &u, nil
}

// GetUserByEmail looks up an account by normalized email.
func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		`SELECT `+userColumns+` FROM users WHERE email = ?`, email))
}

// GetUserByID looks up an account by id.
func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		`SELECT `+userColumns+` FROM users WHERE id = ?`, id))
}

// ListUsers returns every account, oldest first.
func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+userColumns+` FROM users ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var users []User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, *u)
	}
	return users, rows.Err()
}

// ListUsersInWorkspace returns the accounts that are members of a workspace.
func (s *Store) ListUsersInWorkspace(ctx context.Context, workspaceID string) ([]User, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT u.id, u.email, u.display_name, u.password_hash, u.is_admin, u.disabled, u.email_verified, u.created_at, u.last_login_at, u.last_seen_at
		 FROM users u JOIN memberships m ON m.user_id = u.id
		 WHERE m.workspace_id = ? ORDER BY u.created_at, u.id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var users []User
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		users = append(users, *u)
	}
	return users, rows.Err()
}

// CountUsers returns the total number of accounts.
func (s *Store) CountUsers(ctx context.Context) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM users`).Scan(&n)
	return n, err
}

// CountUsersInWorkspace counts the accounts in one workspace.
func (s *Store) CountUsersInWorkspace(ctx context.Context, workspaceID string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM memberships WHERE workspace_id = ?`, workspaceID).Scan(&n)
	return n, err
}

// UpdateDisplayName changes an account's display name.
func (s *Store) UpdateDisplayName(ctx context.Context, id, name string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET display_name = ? WHERE id = ?`, name, id)
	return err
}

// SetUserPassword updates the password hash.
func (s *Store) SetUserPassword(ctx context.Context, id, hash string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET password_hash = ? WHERE id = ?`, hash, id)
	return err
}

// SetUserDisabled enables or disables an account.
func (s *Store) SetUserDisabled(ctx context.Context, id string, disabled bool) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET disabled = ? WHERE id = ?`, boolInt(disabled), id)
	return err
}

// SetUserAdmin updates the account admin flag.
func (s *Store) SetUserAdmin(ctx context.Context, id string, admin bool) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET is_admin = ? WHERE id = ?`, boolInt(admin), id)
	return err
}

// SetUserEmailVerified marks an account's email address as verified.
func (s *Store) SetUserEmailVerified(ctx context.Context, id string, verified bool) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET email_verified = ? WHERE id = ?`, boolInt(verified), id)
	return err
}

// TouchLogin records a sign-in.
func (s *Store) TouchLogin(ctx context.Context, id, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET last_login_at = ?, last_seen_at = ? WHERE id = ?`, at, at, id)
	return err
}

// TouchSeen records recent activity without changing last_login_at.
func (s *Store) TouchSeen(ctx context.Context, id, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE users SET last_seen_at = ? WHERE id = ?`, at, id)
	return err
}

// DeleteUser removes an account row.
func (s *Store) DeleteUser(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id)
	return err
}

// ---------- sessions ----------

// CreateSession stores a hashed session token.
func (s *Store) CreateSession(ctx context.Context, tokenHash, userID, createdAt, expiresAt string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES(?,?,?,?)`,
		tokenHash, userID, createdAt, expiresAt)
	return err
}

// SessionUser returns the account for a valid, unexpired session.
func (s *Store) SessionUser(ctx context.Context, tokenHash, now string) (*User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		`SELECT u.id, u.email, u.display_name, u.password_hash, u.is_admin, u.disabled, u.email_verified, u.created_at, u.last_login_at, u.last_seen_at
		 FROM sessions s JOIN users u ON u.id = s.user_id
		 WHERE s.token_hash = ? AND s.expires_at > ?`, tokenHash, now))
}

// DeleteSession removes one session token hash.
func (s *Store) DeleteSession(ctx context.Context, tokenHash string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE token_hash = ?`, tokenHash)
	return err
}

// DeleteSessionsForUser removes all sessions for a user except one hash.
func (s *Store) DeleteSessionsForUser(ctx context.Context, userID, exceptHash string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ? AND token_hash != ?`, userID, exceptHash)
	return err
}

// PurgeExpiredSessions removes sessions past their expiry.
func (s *Store) PurgeExpiredSessions(ctx context.Context, now string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM sessions WHERE expires_at <= ?`, now)
	return err
}

// ---------- workspaces & memberships ----------

// GetWorkspace loads a workspace JSON document.
func (s *Store) GetWorkspace(ctx context.Context, id string) (*WorkspaceRecord, error) {
	var w WorkspaceRecord
	err := s.db.QueryRowContext(ctx, `SELECT id, data, updated_at FROM workspaces WHERE id = ?`, id).
		Scan(&w.ID, &w.Data, &w.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &w, nil
}

// ListWorkspaces returns every workspace, oldest first.
func (s *Store) ListWorkspaces(ctx context.Context) ([]WorkspaceRecord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, data, updated_at FROM workspaces ORDER BY updated_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []WorkspaceRecord
	for rows.Next() {
		var w WorkspaceRecord
		if err := rows.Scan(&w.ID, &w.Data, &w.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, w)
	}
	return list, rows.Err()
}

// UpsertWorkspace writes a workspace JSON document.
func (s *Store) UpsertWorkspace(ctx context.Context, id, data, updatedAt string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO workspaces(id, data, updated_at) VALUES(?,?,?)
		 ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
		id, data, updatedAt)
	return err
}

// AddMembership adds a user to a workspace with a role.
func (s *Store) AddMembership(ctx context.Context, workspaceID, userID, role, createdAt string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO memberships(workspace_id, user_id, role, created_at) VALUES(?,?,?,?)
		 ON CONFLICT(workspace_id, user_id) DO UPDATE SET role = excluded.role`,
		workspaceID, userID, role, createdAt)
	return err
}

// UpdateMembershipRole changes a member's workspace role.
func (s *Store) UpdateMembershipRole(ctx context.Context, workspaceID, userID, role string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE memberships SET role = ? WHERE workspace_id = ? AND user_id = ?`, role, workspaceID, userID)
	return err
}

// DeleteMembership removes a user from a workspace.
func (s *Store) DeleteMembership(ctx context.Context, workspaceID, userID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM memberships WHERE workspace_id = ? AND user_id = ?`, workspaceID, userID)
	return err
}

// GetMembership returns one membership including joined user fields.
func (s *Store) GetMembership(ctx context.Context, workspaceID, userID string) (*Membership, error) {
	row := s.db.QueryRowContext(ctx,
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.email_verified, u.last_login_at, u.last_seen_at, u.is_admin
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.workspace_id = ? AND m.user_id = ?`, workspaceID, userID)
	return scanMembership(row)
}

// GetMembershipForUser returns the membership of a user. Hosted accounts belong
// to one workspace; the oldest membership is used.
func (s *Store) GetMembershipForUser(ctx context.Context, userID string) (*Membership, error) {
	row := s.db.QueryRowContext(ctx,
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.email_verified, u.last_login_at, u.last_seen_at, u.is_admin
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.user_id = ? ORDER BY m.created_at, m.workspace_id LIMIT 1`, userID)
	return scanMembership(row)
}

// ListMembershipsForUser returns every workspace membership of a user, oldest first.
func (s *Store) ListMembershipsForUser(ctx context.Context, userID string) ([]Membership, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.email_verified, u.last_login_at, u.last_seen_at, u.is_admin
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.user_id = ? ORDER BY m.created_at, m.workspace_id`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Membership
	for rows.Next() {
		m, err := scanMembership(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *m)
	}
	return list, rows.Err()
}

// ListMemberships returns every member of a workspace.
func (s *Store) ListMemberships(ctx context.Context, workspaceID string) ([]Membership, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.email_verified, u.last_login_at, u.last_seen_at, u.is_admin
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.workspace_id = ? ORDER BY m.created_at, m.user_id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Membership
	for rows.Next() {
		m, err := scanMembership(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *m)
	}
	return list, rows.Err()
}

func scanMembership(row interface{ Scan(...any) error }) (*Membership, error) {
	var m Membership
	var disabled, verified, admin int
	err := row.Scan(&m.WorkspaceID, &m.UserID, &m.Role, &m.CreatedAt, &m.Email, &m.DisplayName, &disabled, &verified, &m.LastLoginAt, &m.LastSeenAt, &admin)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	m.Disabled = disabled != 0
	m.EmailVerified = verified != 0
	m.IsAdmin = admin != 0
	return &m, nil
}

// CountActiveSeats counts non-guest, enabled users seen since cutoff in one
// workspace.
func (s *Store) CountActiveSeats(ctx context.Context, workspaceID, cutoff string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(DISTINCT u.id) FROM users u JOIN memberships m ON m.user_id = u.id
		 WHERE m.workspace_id = ? AND u.disabled = 0 AND m.role != 'Guest'
		   AND ((u.last_login_at != '' AND u.last_login_at >= ?) OR (u.last_seen_at != '' AND u.last_seen_at >= ?))`,
		workspaceID, cutoff, cutoff).Scan(&n)
	return n, err
}

// ---------- workspace plans ----------

func scanWorkspacePlan(row interface{ Scan(...any) error }) (*WorkspacePlan, error) {
	var p WorkspacePlan
	var cancel int
	err := row.Scan(&p.WorkspaceID, &p.Plan, &p.Status, &p.Provider, &p.CustomerID, &p.SubscriptionID, &p.Seats, &p.CurrentPeriodEnd, &cancel, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	p.CancelAtPeriodEnd = cancel != 0
	return &p, nil
}

// GetWorkspacePlan returns the plan for a workspace. A missing row means the
// workspace is on the Free plan with an active status.
func (s *Store) GetWorkspacePlan(ctx context.Context, workspaceID string) (*WorkspacePlan, error) {
	p, err := scanWorkspacePlan(s.db.QueryRowContext(ctx,
		`SELECT workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at
		 FROM workspace_plans WHERE workspace_id = ?`, workspaceID))
	if errors.Is(err, ErrNotFound) {
		return &WorkspacePlan{WorkspaceID: workspaceID, Plan: "free", Status: "active"}, nil
	}
	return p, err
}

// SaveWorkspacePlan inserts or updates a workspace plan.
func (s *Store) SaveWorkspacePlan(ctx context.Context, p *WorkspacePlan) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO workspace_plans(workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(workspace_id) DO UPDATE SET
		   plan = excluded.plan, status = excluded.status, provider = excluded.provider,
		   customer_id = excluded.customer_id, subscription_id = excluded.subscription_id,
		   seats = excluded.seats, current_period_end = excluded.current_period_end,
		   cancel_at_period_end = excluded.cancel_at_period_end, updated_at = excluded.updated_at`,
		p.WorkspaceID, p.Plan, p.Status, p.Provider, p.CustomerID, p.SubscriptionID, p.Seats, p.CurrentPeriodEnd, boolInt(p.CancelAtPeriodEnd), p.UpdatedAt)
	return err
}

// ListWorkspacePlans returns every stored workspace plan.
func (s *Store) ListWorkspacePlans(ctx context.Context) ([]WorkspacePlan, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at
		 FROM workspace_plans ORDER BY workspace_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []WorkspacePlan
	for rows.Next() {
		p, err := scanWorkspacePlan(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *p)
	}
	return list, rows.Err()
}

// FindWorkspacePlanByCustomer finds a workspace plan by billing customer id.
func (s *Store) FindWorkspacePlanByCustomer(ctx context.Context, customerID string) (*WorkspacePlan, error) {
	if customerID == "" {
		return nil, ErrNotFound
	}
	return scanWorkspacePlan(s.db.QueryRowContext(ctx,
		`SELECT workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at
		 FROM workspace_plans WHERE customer_id = ? LIMIT 1`, customerID))
}

// FindWorkspacePlanBySubscription finds a workspace plan by subscription id.
func (s *Store) FindWorkspacePlanBySubscription(ctx context.Context, subscriptionID string) (*WorkspacePlan, error) {
	if subscriptionID == "" {
		return nil, ErrNotFound
	}
	return scanWorkspacePlan(s.db.QueryRowContext(ctx,
		`SELECT workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at
		 FROM workspace_plans WHERE subscription_id = ? LIMIT 1`, subscriptionID))
}

// ---------- user plans (per-person Pro) ----------

func scanUserPlan(row interface{ Scan(...any) error }) (*UserPlan, error) {
	var p UserPlan
	var cancel int
	err := row.Scan(&p.UserID, &p.Plan, &p.Status, &p.Provider, &p.CustomerID, &p.SubscriptionID, &p.CurrentPeriodEnd, &cancel, &p.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	p.CancelAtPeriodEnd = cancel != 0
	return &p, nil
}

// GetUserPlan returns the per-person plan for a user. A missing row means Free.
func (s *Store) GetUserPlan(ctx context.Context, userID string) (*UserPlan, error) {
	p, err := scanUserPlan(s.db.QueryRowContext(ctx,
		`SELECT user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at
		 FROM user_plans WHERE user_id = ?`, userID))
	if errors.Is(err, ErrNotFound) {
		return &UserPlan{UserID: userID, Plan: "free", Status: "active"}, nil
	}
	return p, err
}

// SaveUserPlan inserts or updates a per-person plan.
func (s *Store) SaveUserPlan(ctx context.Context, p *UserPlan) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO user_plans(user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(user_id) DO UPDATE SET
		   plan = excluded.plan, status = excluded.status, provider = excluded.provider,
		   customer_id = excluded.customer_id, subscription_id = excluded.subscription_id,
		   current_period_end = excluded.current_period_end,
		   cancel_at_period_end = excluded.cancel_at_period_end, updated_at = excluded.updated_at`,
		p.UserID, p.Plan, p.Status, p.Provider, p.CustomerID, p.SubscriptionID, p.CurrentPeriodEnd, boolInt(p.CancelAtPeriodEnd), p.UpdatedAt)
	return err
}

// ListUserPlans returns every stored per-person plan.
func (s *Store) ListUserPlans(ctx context.Context) ([]UserPlan, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at
		 FROM user_plans ORDER BY user_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []UserPlan
	for rows.Next() {
		p, err := scanUserPlan(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *p)
	}
	return list, rows.Err()
}

// FindUserPlanByCustomer finds a per-person plan by billing customer id.
func (s *Store) FindUserPlanByCustomer(ctx context.Context, customerID string) (*UserPlan, error) {
	if customerID == "" {
		return nil, ErrNotFound
	}
	return scanUserPlan(s.db.QueryRowContext(ctx,
		`SELECT user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at
		 FROM user_plans WHERE customer_id = ? LIMIT 1`, customerID))
}

// FindUserPlanBySubscription finds a per-person plan by subscription id.
func (s *Store) FindUserPlanBySubscription(ctx context.Context, subscriptionID string) (*UserPlan, error) {
	if subscriptionID == "" {
		return nil, ErrNotFound
	}
	return scanUserPlan(s.db.QueryRowContext(ctx,
		`SELECT user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at
		 FROM user_plans WHERE subscription_id = ? LIMIT 1`, subscriptionID))
}

// ---------- boards ----------

// ListBoards returns all boards of a workspace.
func (s *Store) ListBoards(ctx context.Context, workspaceID string) ([]BoardRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, data, revision, updated_by, updated_at FROM boards WHERE workspace_id = ? ORDER BY id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []BoardRecord
	for rows.Next() {
		var b BoardRecord
		if err := rows.Scan(&b.ID, &b.WorkspaceID, &b.Data, &b.Revision, &b.UpdatedBy, &b.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, b)
	}
	return list, rows.Err()
}

// GetBoard loads one board record.
func (s *Store) GetBoard(ctx context.Context, id string) (*BoardRecord, error) {
	var b BoardRecord
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, data, revision, updated_by, updated_at FROM boards WHERE id = ?`, id).
		Scan(&b.ID, &b.WorkspaceID, &b.Data, &b.Revision, &b.UpdatedBy, &b.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &b, nil
}

// InsertBoard creates a board at revision 1 and records that revision snapshot.
func (s *Store) InsertBoard(ctx context.Context, b *BoardRecord) error {
	if b.Revision == 0 {
		b.Revision = 1
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO boards(id, workspace_id, data, revision, updated_by, updated_at) VALUES(?,?,?,?,?,?)`,
		b.ID, b.WorkspaceID, b.Data, b.Revision, b.UpdatedBy, b.UpdatedAt); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT OR REPLACE INTO board_revisions(board_id, revision, data) VALUES(?,?,?)`,
		b.ID, b.Revision, b.Data); err != nil {
		return err
	}
	return tx.Commit()
}

// UpdateBoard stores new board data, bumps the revision and keeps the snapshot.
func (s *Store) UpdateBoard(ctx context.Context, id, workspaceID, data, updatedBy, updatedAt string) (int, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var rev int
	if err := tx.QueryRowContext(ctx, `SELECT revision FROM boards WHERE id = ? AND workspace_id = ?`, id, workspaceID).Scan(&rev); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, ErrNotFound
		}
		return 0, err
	}
	rev++
	if _, err := tx.ExecContext(ctx, `UPDATE boards SET data = ?, revision = ?, updated_by = ?, updated_at = ? WHERE id = ? AND workspace_id = ?`,
		data, rev, updatedBy, updatedAt, id, workspaceID); err != nil {
		return 0, err
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT OR REPLACE INTO board_revisions(board_id, revision, data) VALUES(?,?,?)`,
		id, rev, data); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return rev, nil
}

// GetBoardRevision returns the stored board JSON at one earlier revision.
func (s *Store) GetBoardRevision(ctx context.Context, id string, revision int) (string, error) {
	var data string
	err := s.db.QueryRowContext(ctx,
		`SELECT data FROM board_revisions WHERE board_id = ? AND revision = ?`, id, revision).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return "", ErrNotFound
	}
	if err != nil {
		return "", err
	}
	return data, nil
}

// DeleteBoard removes a board and its revision snapshots in one workspace.
func (s *Store) DeleteBoard(ctx context.Context, id, workspaceID string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `DELETE FROM boards WHERE id = ? AND workspace_id = ?`, id, workspaceID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM board_revisions WHERE board_id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// ---------- invitations ----------

// CreateInvitation stores a one-time invite.
func (s *Store) CreateInvitation(ctx context.Context, inv *Invitation) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO invitations(token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id)
		 VALUES(?,?,?,?,?,?,?,?,?)`,
		inv.Token, inv.WorkspaceID, inv.Email, inv.Role, inv.InvitedBy, inv.CreatedAt, inv.ExpiresAt, inv.AcceptedAt, inv.AcceptedUserID)
	return err
}

// GetInvitation loads an invite by token.
func (s *Store) GetInvitation(ctx context.Context, token string) (*Invitation, error) {
	var inv Invitation
	err := s.db.QueryRowContext(ctx,
		`SELECT token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id
		 FROM invitations WHERE token = ?`, token).
		Scan(&inv.Token, &inv.WorkspaceID, &inv.Email, &inv.Role, &inv.InvitedBy, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedUserID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &inv, nil
}

// ListInvitations returns pending, unexpired invites for a workspace.
func (s *Store) ListInvitations(ctx context.Context, workspaceID, now string) ([]Invitation, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id
		 FROM invitations WHERE workspace_id = ? AND accepted_at = '' AND expires_at > ? ORDER BY created_at DESC`, workspaceID, now)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Invitation
	for rows.Next() {
		var inv Invitation
		if err := rows.Scan(&inv.Token, &inv.WorkspaceID, &inv.Email, &inv.Role, &inv.InvitedBy, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedUserID); err != nil {
			return nil, err
		}
		list = append(list, inv)
	}
	return list, rows.Err()
}

// AcceptInvitation marks an invite as used.
func (s *Store) AcceptInvitation(ctx context.Context, token, userID, at string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE invitations SET accepted_at = ?, accepted_user_id = ? WHERE token = ?`, at, userID, token)
	return err
}

// DeleteInvitation revokes an invite in one workspace.
func (s *Store) DeleteInvitation(ctx context.Context, token, workspaceID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM invitations WHERE token = ? AND workspace_id = ?`, token, workspaceID)
	return err
}

// ---------- notifications ----------

// AddNotification inserts a notification.
func (s *Store) AddNotification(ctx context.Context, n *Notification) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO notifications(id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
		n.ID, n.WorkspaceID, n.UserID, n.Type, n.Text, n.BoardID, n.CardID, n.ActorID, n.ActorName, n.CreatedAt, n.ReadAt)
	return err
}

// ListNotifications returns the newest notifications of one user in one workspace.
func (s *Store) ListNotifications(ctx context.Context, workspaceID, userID string, limit int) ([]Notification, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at
		 FROM notifications WHERE workspace_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`, workspaceID, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Notification{}
	for rows.Next() {
		var n Notification
		if err := rows.Scan(&n.ID, &n.WorkspaceID, &n.UserID, &n.Type, &n.Text, &n.BoardID, &n.CardID, &n.ActorID, &n.ActorName, &n.CreatedAt, &n.ReadAt); err != nil {
			return nil, err
		}
		list = append(list, n)
	}
	return list, rows.Err()
}

// UnreadCount returns how many unread notifications a user has in a workspace.
func (s *Store) UnreadCount(ctx context.Context, workspaceID, userID string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM notifications WHERE workspace_id = ? AND user_id = ? AND read_at = ''`, workspaceID, userID).Scan(&n)
	return n, err
}

// MarkNotificationRead marks one notification as read for its owner.
func (s *Store) MarkNotificationRead(ctx context.Context, workspaceID, userID, id, at string) error {
	res, err := s.db.ExecContext(ctx,
		`UPDATE notifications SET read_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ? AND read_at = ''`, at, id, workspaceID, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		if _, err := s.getNotification(ctx, workspaceID, userID, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) getNotification(ctx context.Context, workspaceID, userID, id string) (*Notification, error) {
	var n Notification
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at
		 FROM notifications WHERE id = ? AND workspace_id = ? AND user_id = ?`, id, workspaceID, userID).
		Scan(&n.ID, &n.WorkspaceID, &n.UserID, &n.Type, &n.Text, &n.BoardID, &n.CardID, &n.ActorID, &n.ActorName, &n.CreatedAt, &n.ReadAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &n, nil
}

// MarkAllNotificationsRead marks every notification of a user in a workspace as read.
func (s *Store) MarkAllNotificationsRead(ctx context.Context, workspaceID, userID, at string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE notifications SET read_at = ? WHERE workspace_id = ? AND user_id = ? AND read_at = ''`, at, workspaceID, userID)
	return err
}

// ---------- settings ----------

// GetSetting returns a setting value or "" when unset.
func (s *Store) GetSetting(ctx context.Context, key string) (string, error) {
	var v string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM settings WHERE key = ?`, key).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

// SetSetting writes a setting value.
func (s *Store) SetSetting(ctx context.Context, key, value string) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO settings(key, value) VALUES(?,?)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value)
	return err
}

// ---------- email verification & password reset hooks ----------

// CreateEmailVerification stores a hashed verification token.
func (s *Store) CreateEmailVerification(ctx context.Context, v *EmailVerification) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO email_verifications(token_hash, user_id, email, created_at, expires_at, used_at) VALUES(?,?,?,?,?,?)`,
		v.TokenHash, v.UserID, v.Email, v.CreatedAt, v.ExpiresAt, v.UsedAt)
	return err
}

// GetEmailVerification loads a verification token by hash.
func (s *Store) GetEmailVerification(ctx context.Context, tokenHash string) (*EmailVerification, error) {
	var v EmailVerification
	err := s.db.QueryRowContext(ctx,
		`SELECT token_hash, user_id, email, created_at, expires_at, used_at FROM email_verifications WHERE token_hash = ?`, tokenHash).
		Scan(&v.TokenHash, &v.UserID, &v.Email, &v.CreatedAt, &v.ExpiresAt, &v.UsedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &v, nil
}

// MarkEmailVerificationUsed marks a verification token as used.
func (s *Store) MarkEmailVerificationUsed(ctx context.Context, tokenHash, at string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE email_verifications SET used_at = ? WHERE token_hash = ? AND used_at = ''`, at, tokenHash)
	return err
}

// CreatePasswordReset stores a hashed password reset token (hook for later).
func (s *Store) CreatePasswordReset(ctx context.Context, p *PasswordReset) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO password_resets(token_hash, user_id, created_at, expires_at, used_at) VALUES(?,?,?,?,?)`,
		p.TokenHash, p.UserID, p.CreatedAt, p.ExpiresAt, p.UsedAt)
	return err
}

// GetPasswordReset loads a password reset token by hash.
func (s *Store) GetPasswordReset(ctx context.Context, tokenHash string) (*PasswordReset, error) {
	var p PasswordReset
	err := s.db.QueryRowContext(ctx,
		`SELECT token_hash, user_id, created_at, expires_at, used_at FROM password_resets WHERE token_hash = ?`, tokenHash).
		Scan(&p.TokenHash, &p.UserID, &p.CreatedAt, &p.ExpiresAt, &p.UsedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

// ---------- attachments (files on disk) ----------

// AttachmentsDir returns the folder where attachment files are stored.
func (s *Store) AttachmentsDir() string {
	return filepath.Join(s.DataDir, "attachments")
}

func validAttachmentID(id string) bool {
	if len(id) == 0 || len(id) > 120 {
		return false
	}
	for _, r := range id {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '_' || r == '-' {
			continue
		}
		return false
	}
	return true
}

func newAttachmentID() (string, error) {
	buf := make([]byte, 12)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return "att_" + hex.EncodeToString(buf), nil
}

// AttachmentFilePath returns the safe on-disk path for one attachment.
func (s *Store) AttachmentFilePath(id string) (string, error) {
	if !validAttachmentID(id) {
		return "", fmt.Errorf("invalid attachment id")
	}
	return filepath.Join(s.AttachmentsDir(), id), nil
}

func (s *Store) uniqueAttachmentID(ctx context.Context, preferred string) (string, error) {
	if validAttachmentID(preferred) {
		if _, err := s.GetAttachment(ctx, preferred); errors.Is(err, ErrNotFound) {
			if _, statErr := os.Stat(filepath.Join(s.AttachmentsDir(), preferred)); os.IsNotExist(statErr) {
				return preferred, nil
			}
		}
	}
	for i := 0; i < 20; i++ {
		id, err := newAttachmentID()
		if err != nil {
			return "", err
		}
		if _, err := s.GetAttachment(ctx, id); errors.Is(err, ErrNotFound) {
			if _, statErr := os.Stat(filepath.Join(s.AttachmentsDir(), id)); os.IsNotExist(statErr) {
				return id, nil
			}
		}
	}
	return "", fmt.Errorf("could not allocate attachment id")
}

// SaveAttachment writes the file bytes under DATA_DIR/attachments and upserts
// the attachment metadata row.
func (s *Store) SaveAttachment(ctx context.Context, rec *AttachmentRecord, data []byte) error {
	if rec == nil {
		return fmt.Errorf("attachment is missing")
	}
	if !validAttachmentID(rec.ID) {
		return fmt.Errorf("invalid attachment id")
	}
	dir := s.AttachmentsDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	path := filepath.Join(dir, rec.ID)
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if _, err := s.db.ExecContext(ctx,
		`INSERT OR REPLACE INTO attachments(id, workspace_id, board_id, card_id, name, mime, size, created_at) VALUES(?,?,?,?,?,?,?,?)`,
		rec.ID, rec.WorkspaceID, rec.BoardID, rec.CardID, rec.Name, rec.Mime, rec.Size, rec.CreatedAt); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// GetAttachment loads one attachment metadata row.
func (s *Store) GetAttachment(ctx context.Context, id string) (*AttachmentRecord, error) {
	var a AttachmentRecord
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, board_id, card_id, name, mime, size, created_at FROM attachments WHERE id = ?`, id).
		Scan(&a.ID, &a.WorkspaceID, &a.BoardID, &a.CardID, &a.Name, &a.Mime, &a.Size, &a.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

// ListAttachmentsByWorkspace returns attachment metadata, optionally for one workspace.
func (s *Store) ListAttachmentsByWorkspace(ctx context.Context, workspaceID string) ([]AttachmentRecord, error) {
	query := `SELECT id, workspace_id, board_id, card_id, name, mime, size, created_at FROM attachments`
	args := []any{}
	if workspaceID != "" {
		query += ` WHERE workspace_id = ?`
		args = append(args, workspaceID)
	}
	query += ` ORDER BY created_at, id`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []AttachmentRecord{}
	for rows.Next() {
		var a AttachmentRecord
		if err := rows.Scan(&a.ID, &a.WorkspaceID, &a.BoardID, &a.CardID, &a.Name, &a.Mime, &a.Size, &a.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, rows.Err()
}

func parseAttachmentDataURL(raw string) (mime string, data []byte, ok bool) {
	if !strings.HasPrefix(raw, "data:") {
		return "", nil, false
	}
	comma := strings.Index(raw, ",")
	if comma < 0 {
		return "", nil, false
	}
	meta := raw[5:comma]
	payload := raw[comma+1:]
	isBase64 := false
	lower := strings.ToLower(meta)
	if strings.HasSuffix(lower, ";base64") {
		isBase64 = true
		meta = meta[:len(meta)-len(";base64")]
	}
	if semi := strings.Index(meta, ";"); semi >= 0 {
		meta = meta[:semi]
	}
	mime = strings.TrimSpace(meta)
	if isBase64 {
		decoded, err := base64.StdEncoding.DecodeString(payload)
		if err != nil {
			decoded, err = base64.RawStdEncoding.DecodeString(payload)
		}
		if err != nil {
			return "", nil, false
		}
		data = decoded
	} else {
		decoded, err := url.QueryUnescape(payload)
		if err != nil {
			return "", nil, false
		}
		data = []byte(decoded)
	}
	if mime == "" {
		mime = "application/octet-stream"
	}
	return mime, data, true
}

// ExtractInlineAttachments moves legacy data-URL attachments from one board map
// onto disk and replaces their dataUrl with the authenticated attachment URL.
func (s *Store) ExtractInlineAttachments(ctx context.Context, workspaceID, boardID string, board map[string]any) (int, error) {
	lists, _ := board["lists"].([]any)
	moved := 0
	for _, rawList := range lists {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		cards, _ := list["cards"].([]any)
		for _, rawCard := range cards {
			card, ok := rawCard.(map[string]any)
			if !ok {
				continue
			}
			cardID, _ := card["id"].(string)
			atts, ok := card["attachments"].([]any)
			if !ok {
				continue
			}
			for _, rawAtt := range atts {
				att, ok := rawAtt.(map[string]any)
				if !ok {
					continue
				}
				if link, _ := att["url"].(string); strings.HasPrefix(link, "http://") || strings.HasPrefix(link, "https://") {
					continue
				}
				rawURL, _ := att["dataUrl"].(string)
				if !strings.HasPrefix(rawURL, "data:") {
					continue
				}
				decodedMime, data, ok := parseAttachmentDataURL(rawURL)
				if !ok {
					continue
				}
				mime, _ := att["mime"].(string)
				if strings.TrimSpace(mime) == "" {
					mime = decodedMime
				}
				name, _ := att["name"].(string)
				name = strings.TrimSpace(name)
				if name == "" {
					name = "attachment"
				}
				createdAt, _ := att["createdAt"].(string)
				if createdAt == "" {
					createdAt = FormatTime(time.Now())
				}
				preferred, _ := att["id"].(string)
				id, err := s.uniqueAttachmentID(ctx, preferred)
				if err != nil {
					return moved, err
				}
				rec := &AttachmentRecord{
					ID:          id,
					WorkspaceID: workspaceID,
					BoardID:     boardID,
					CardID:      cardID,
					Name:        name,
					Mime:        mime,
					Size:        int64(len(data)),
					CreatedAt:   createdAt,
				}
				if err := s.SaveAttachment(ctx, rec, data); err != nil {
					return moved, err
				}
				att["id"] = id
				att["mime"] = mime
				att["size"] = int64(len(data))
				att["dataUrl"] = "/api/attachments/" + id
				if _, ok := att["createdAt"]; !ok {
					att["createdAt"] = createdAt
				}
				moved++
			}
		}
	}
	return moved, nil
}

// MigrateInlineAttachments scans all boards once and moves legacy inline
// base64 attachment data to disk. Board revisions and update times stay as-is.
func (s *Store) MigrateInlineAttachments(ctx context.Context) (int, error) {
	type boardRow struct{ id, workspaceID, data string }
	rows, err := s.db.QueryContext(ctx, `SELECT id, workspace_id, data FROM boards ORDER BY id`)
	if err != nil {
		return 0, err
	}
	var boards []boardRow
	for rows.Next() {
		var b boardRow
		if err := rows.Scan(&b.id, &b.workspaceID, &b.data); err != nil {
			rows.Close()
			return 0, err
		}
		boards = append(boards, b)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	rows.Close()
	total := 0
	for _, b := range boards {
		var board map[string]any
		if err := json.Unmarshal([]byte(b.data), &board); err != nil || board == nil {
			continue
		}
		n, err := s.ExtractInlineAttachments(ctx, b.workspaceID, b.id, board)
		if err != nil {
			return total, err
		}
		if n == 0 {
			continue
		}
		encoded, err := json.Marshal(board)
		if err != nil {
			return total, err
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE boards SET data = ? WHERE id = ? AND workspace_id = ?`, string(encoded), b.id, b.workspaceID); err != nil {
			return total, err
		}
		total += n
	}
	return total, nil
}

// MarkPasswordResetUsed marks a password reset token as used.
func (s *Store) MarkPasswordResetUsed(ctx context.Context, tokenHash, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at = ''`, at, tokenHash)
	return err
}

// Errors returned when a password reset token cannot be used.
var (
	ErrPasswordResetUsed    = errors.New("password reset already used")
	ErrPasswordResetExpired = errors.New("password reset expired")
)

// InvalidatePasswordResets marks every unused reset token for a user as used.
func (s *Store) InvalidatePasswordResets(ctx context.Context, userID, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at = ''`, at, userID)
	return err
}

// UsePasswordReset consumes a single-use reset token, sets the new password
// hash and revokes every session for that user in one transaction.
func (s *Store) UsePasswordReset(ctx context.Context, tokenHash, passwordHash, now string) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	var userID, expiresAt, usedAt string
	if err := tx.QueryRowContext(ctx,
		`SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`, tokenHash).
		Scan(&userID, &expiresAt, &usedAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return "", ErrNotFound
		}
		return "", err
	}
	if usedAt != "" {
		return "", ErrPasswordResetUsed
	}
	if expiresAt <= now {
		return "", ErrPasswordResetExpired
	}
	if _, err := tx.ExecContext(ctx, `UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at = ''`, now, tokenHash); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE users SET password_hash = ? WHERE id = ?`, passwordHash, userID); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, userID); err != nil {
		return "", err
	}
	if err := tx.Commit(); err != nil {
		return "", err
	}
	return userID, nil
}

// ---------- email outbox ----------

// AddEmailOutbox stores one email row.
func (s *Store) AddEmailOutbox(ctx context.Context, e *EmailOutboxEntry) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO email_outbox(id, workspace_id, to_email, template, subject, body, status, error, created_at, sent_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?)`,
		e.ID, e.WorkspaceID, e.ToEmail, e.Template, e.Subject, e.Body, e.Status, e.Error, e.CreatedAt, e.SentAt)
	return err
}

// ListEmailOutbox returns the newest outbox rows.
func (s *Store) ListEmailOutbox(ctx context.Context, limit int) ([]EmailOutboxEntry, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, to_email, template, subject, body, status, error, created_at, sent_at
		 FROM email_outbox ORDER BY created_at DESC, id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []EmailOutboxEntry{}
	for rows.Next() {
		var e EmailOutboxEntry
		if err := rows.Scan(&e.ID, &e.WorkspaceID, &e.ToEmail, &e.Template, &e.Subject, &e.Body, &e.Status, &e.Error, &e.CreatedAt, &e.SentAt); err != nil {
			return nil, err
		}
		list = append(list, e)
	}
	return list, rows.Err()
}

// ---------- waiting list (hosted sign-up requests) ----------

// CreateSignupRequest stores a waiting-list sign-up.
func (s *Store) CreateSignupRequest(ctx context.Context, r *SignupRequest) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO signup_requests(id, email, display_name, workspace_name, password_hash, status, created_at, decided_at, decided_by)
		 VALUES(?,?,?,?,?,?,?,?,?)`,
		r.ID, r.Email, r.DisplayName, r.WorkspaceName, r.PasswordHash, r.Status, r.CreatedAt, r.DecidedAt, r.DecidedBy)
	return err
}

func scanSignupRequest(row interface{ Scan(...any) error }) (*SignupRequest, error) {
	var r SignupRequest
	err := row.Scan(&r.ID, &r.Email, &r.DisplayName, &r.WorkspaceName, &r.PasswordHash, &r.Status, &r.CreatedAt, &r.DecidedAt, &r.DecidedBy)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// GetSignupRequest loads one waiting-list row.
func (s *Store) GetSignupRequest(ctx context.Context, id string) (*SignupRequest, error) {
	return scanSignupRequest(s.db.QueryRowContext(ctx,
		`SELECT id, email, display_name, workspace_name, password_hash, status, created_at, decided_at, decided_by
		 FROM signup_requests WHERE id = ?`, id))
}

// GetWaitingSignupByEmail finds a waiting row for an email address.
func (s *Store) GetWaitingSignupByEmail(ctx context.Context, email string) (*SignupRequest, error) {
	return scanSignupRequest(s.db.QueryRowContext(ctx,
		`SELECT id, email, display_name, workspace_name, password_hash, status, created_at, decided_at, decided_by
		 FROM signup_requests WHERE email = ? AND status = 'waiting' ORDER BY created_at DESC LIMIT 1`, email))
}

// ListSignupRequests returns waiting-list rows, newest first. An empty status
// lists every row.
func (s *Store) ListSignupRequests(ctx context.Context, status string) ([]SignupRequest, error) {
	query := `SELECT id, email, display_name, workspace_name, password_hash, status, created_at, decided_at, decided_by FROM signup_requests`
	args := []any{}
	if status != "" {
		query += ` WHERE status = ?`
		args = append(args, status)
	}
	query += ` ORDER BY created_at DESC, id DESC`
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []SignupRequest{}
	for rows.Next() {
		r, err := scanSignupRequest(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *r)
	}
	return list, rows.Err()
}

// UpdateSignupRequestStatus changes the status of a waiting-list row.
func (s *Store) UpdateSignupRequestStatus(ctx context.Context, id, status, decidedBy, at string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE signup_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?`, status, decidedBy, at, id)
	return err
}

// ---------- billing events & invoices ----------

// RecordBillingEvent stores an event id once. It reports whether the event was
// new (true) or already processed (false), which makes webhooks idempotent.
func (s *Store) RecordBillingEvent(ctx context.Context, id, provider, eventType, workspaceID, at string) (bool, error) {
	res, err := s.db.ExecContext(ctx,
		`INSERT OR IGNORE INTO billing_events(id, provider, type, workspace_id, received_at) VALUES(?,?,?,?,?)`,
		id, provider, eventType, workspaceID, at)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n > 0, nil
}

// HasBillingEvent reports whether an event id was already processed.
func (s *Store) HasBillingEvent(ctx context.Context, id string) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM billing_events WHERE id = ?`, id).Scan(&n)
	return n > 0, err
}

// AddInvoice stores an invoice. Duplicate ids are ignored.
func (s *Store) AddInvoice(ctx context.Context, inv *InvoiceRecord) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT OR IGNORE INTO invoices(id, workspace_id, customer_id, provider, number, amount_cents, currency, status, description, period_start, period_end, created_at, url)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		inv.ID, inv.WorkspaceID, inv.CustomerID, inv.Provider, inv.Number, inv.AmountCents, inv.Currency, inv.Status, inv.Description, inv.PeriodStart, inv.PeriodEnd, inv.CreatedAt, inv.URL)
	return err
}

// ListInvoices returns one workspace's invoices, newest first.
func (s *Store) ListInvoices(ctx context.Context, workspaceID string) ([]InvoiceRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, customer_id, provider, number, amount_cents, currency, status, description, period_start, period_end, created_at, url
		 FROM invoices WHERE workspace_id = ? ORDER BY created_at DESC, id DESC`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanInvoices(rows)
}

// ListInvoicesByCustomer returns invoices for a billing customer id.
func (s *Store) ListInvoicesByCustomer(ctx context.Context, customerID string) ([]InvoiceRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, customer_id, provider, number, amount_cents, currency, status, description, period_start, period_end, created_at, url
		 FROM invoices WHERE customer_id = ? ORDER BY created_at DESC, id DESC`, customerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanInvoices(rows)
}

func scanInvoices(rows *sql.Rows) ([]InvoiceRecord, error) {
	list := []InvoiceRecord{}
	for rows.Next() {
		var inv InvoiceRecord
		if err := rows.Scan(&inv.ID, &inv.WorkspaceID, &inv.CustomerID, &inv.Provider, &inv.Number, &inv.AmountCents, &inv.Currency, &inv.Status, &inv.Description, &inv.PeriodStart, &inv.PeriodEnd, &inv.CreatedAt, &inv.URL); err != nil {
			return nil, err
		}
		list = append(list, inv)
	}
	return list, rows.Err()
}

// ---------- license keys (owner console) ----------

// CreateLicenseKey stores an issued offline license key.
func (s *Store) CreateLicenseKey(ctx context.Context, k *LicenseKey) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO license_keys(id, workspace_id, customer, email, seats, expires, key, status, created_at, revoked_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?)`,
		k.ID, k.WorkspaceID, k.Customer, k.Email, k.Seats, k.Expires, k.Key, k.Status, k.CreatedAt, k.RevokedAt)
	return err
}

func scanLicenseKey(row interface{ Scan(...any) error }) (*LicenseKey, error) {
	var k LicenseKey
	err := row.Scan(&k.ID, &k.WorkspaceID, &k.Customer, &k.Email, &k.Seats, &k.Expires, &k.Key, &k.Status, &k.CreatedAt, &k.RevokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &k, nil
}

// GetLicenseKey loads one issued key by id.
func (s *Store) GetLicenseKey(ctx context.Context, id string) (*LicenseKey, error) {
	return scanLicenseKey(s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, customer, email, seats, expires, key, status, created_at, revoked_at FROM license_keys WHERE id = ?`, id))
}

// ListLicenseKeys returns every issued key, newest first.
func (s *Store) ListLicenseKeys(ctx context.Context) ([]LicenseKey, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, customer, email, seats, expires, key, status, created_at, revoked_at FROM license_keys ORDER BY created_at DESC, id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []LicenseKey{}
	for rows.Next() {
		k, err := scanLicenseKey(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *k)
	}
	return list, rows.Err()
}

// ListLicenseKeysByEmail returns keys issued to one email address.
func (s *Store) ListLicenseKeysByEmail(ctx context.Context, email string) ([]LicenseKey, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, customer, email, seats, expires, key, status, created_at, revoked_at FROM license_keys WHERE lower(email) = lower(?) ORDER BY created_at DESC, id DESC`, email)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []LicenseKey{}
	for rows.Next() {
		k, err := scanLicenseKey(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *k)
	}
	return list, rows.Err()
}

// RevokeLicenseKey marks a key as revoked.
func (s *Store) RevokeLicenseKey(ctx context.Context, id, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE license_keys SET status = 'revoked', revoked_at = ? WHERE id = ?`, at, id)
	return err
}

// CreateAPIToken stores a personal access token. Only the hash is kept.
func (s *Store) CreateAPIToken(ctx context.Context, t *APIToken) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO api_tokens(id, workspace_id, user_id, name, prefix, token_hash, created_at, last_used_at, revoked_at)
		 VALUES(?,?,?,?,?,?,?,?,?)`,
		t.ID, t.WorkspaceID, t.UserID, t.Name, t.Prefix, t.TokenHash, t.CreatedAt, t.LastUsedAt, t.RevokedAt)
	return err
}

// GetAPIToken loads one token by id.
func (s *Store) GetAPIToken(ctx context.Context, id string) (*APIToken, error) {
	var t APIToken
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, user_id, name, prefix, token_hash, created_at, last_used_at, revoked_at FROM api_tokens WHERE id = ?`, id).
		Scan(&t.ID, &t.WorkspaceID, &t.UserID, &t.Name, &t.Prefix, &t.TokenHash, &t.CreatedAt, &t.LastUsedAt, &t.RevokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// GetAPITokenByHash loads a token by its stored hash, including revoked rows.
func (s *Store) GetAPITokenByHash(ctx context.Context, hash string) (*APIToken, error) {
	var t APIToken
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, user_id, name, prefix, token_hash, created_at, last_used_at, revoked_at FROM api_tokens WHERE token_hash = ?`, hash).
		Scan(&t.ID, &t.WorkspaceID, &t.UserID, &t.Name, &t.Prefix, &t.TokenHash, &t.CreatedAt, &t.LastUsedAt, &t.RevokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &t, nil
}

// ListAPITokens returns the user's tokens in one workspace, active first.
func (s *Store) ListAPITokens(ctx context.Context, workspaceID, userID string) ([]APIToken, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, name, prefix, token_hash, created_at, last_used_at, revoked_at
		 FROM api_tokens WHERE workspace_id = ? AND user_id = ?
		 ORDER BY CASE WHEN revoked_at = '' THEN 0 ELSE 1 END, created_at DESC, id DESC`, workspaceID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []APIToken{}
	for rows.Next() {
		var t APIToken
		if err := rows.Scan(&t.ID, &t.WorkspaceID, &t.UserID, &t.Name, &t.Prefix, &t.TokenHash, &t.CreatedAt, &t.LastUsedAt, &t.RevokedAt); err != nil {
			return nil, err
		}
		list = append(list, t)
	}
	return list, rows.Err()
}

// RevokeAPIToken marks one of the user's tokens as revoked. Revoking an
// already revoked token succeeds; another user's token looks missing.
func (s *Store) RevokeAPIToken(ctx context.Context, id, workspaceID, userID, at string) error {
	res, err := s.db.ExecContext(ctx,
		`UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND user_id = ? AND revoked_at = ''`,
		at, id, workspaceID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n > 0 {
		return nil
	}
	var exists int
	err = s.db.QueryRowContext(ctx,
		`SELECT 1 FROM api_tokens WHERE id = ? AND workspace_id = ? AND user_id = ?`, id, workspaceID, userID).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// TouchAPIToken records the last time a token was used.
func (s *Store) TouchAPIToken(ctx context.Context, id, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE api_tokens SET last_used_at = ? WHERE id = ?`, at, id)
	return err
}

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
