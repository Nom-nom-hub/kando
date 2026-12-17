// Package store is the SQLite data layer for the Kando team server. It stores
// accounts, sessions, memberships, workspaces and boards using the same JSON
// shape as the local Kando app.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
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
	ID           string `json:"id"`
	Email        string `json:"email"`
	DisplayName  string `json:"displayName"`
	PasswordHash string `json:"passwordHash"`
	IsAdmin      bool   `json:"isAdmin"`
	Disabled     bool   `json:"disabled"`
	CreatedAt    string `json:"createdAt"`
	LastLoginAt  string `json:"lastLoginAt"`
	LastSeenAt   string `json:"lastSeenAt"`
}

// WorkspaceRecord is the stored Workspace JSON document.
type WorkspaceRecord struct {
	ID        string `json:"id"`
	Data      string `json:"data"`
	UpdatedAt string `json:"updatedAt"`
}

// Membership links a user to a workspace with a role.
type Membership struct {
	WorkspaceID string `json:"workspaceId"`
	UserID      string `json:"userId"`
	Role        string `json:"role"`
	CreatedAt   string `json:"createdAt"`
	// Joined user fields for listings.
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Disabled    bool   `json:"disabled"`
	LastLoginAt string `json:"lastLoginAt"`
	LastSeenAt  string `json:"lastSeenAt"`
	IsAdmin     bool   `json:"-"`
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

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  disabled INTEGER NOT NULL DEFAULT 0,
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
CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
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
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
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
	for _, sub := range []string{"backups", "uploads"} {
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
	return &Store{db: db, DataDir: abs, DBPath: dbPath}, nil
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }

// DB exposes the handle for backup and restore.
func (s *Store) DB() *sql.DB { return s.db }

// ---------- users ----------

// CreateUser inserts a new account. Email must already be normalized.
func (s *Store) CreateUser(ctx context.Context, u *User) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO users(id, email, display_name, password_hash, is_admin, disabled, created_at, last_login_at, last_seen_at)
		 VALUES(?,?,?,?,?,?,?,?,?)`,
		u.ID, u.Email, u.DisplayName, u.PasswordHash, boolInt(u.IsAdmin), boolInt(u.Disabled), u.CreatedAt, u.LastLoginAt, u.LastSeenAt)
	return err
}

func scanUser(row interface{ Scan(...any) error }) (*User, error) {
	var u User
	var admin, disabled int
	if err := row.Scan(&u.ID, &u.Email, &u.DisplayName, &u.PasswordHash, &admin, &disabled, &u.CreatedAt, &u.LastLoginAt, &u.LastSeenAt); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	u.IsAdmin = admin != 0
	u.Disabled = disabled != 0
	return &u, nil
}

// GetUserByEmail looks up an account by normalized email.
func (s *Store) GetUserByEmail(ctx context.Context, email string) (*User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		`SELECT id, email, display_name, password_hash, is_admin, disabled, created_at, last_login_at, last_seen_at
		 FROM users WHERE email = ?`, email))
}

// GetUserByID looks up an account by id.
func (s *Store) GetUserByID(ctx context.Context, id string) (*User, error) {
	return scanUser(s.db.QueryRowContext(ctx,
		`SELECT id, email, display_name, password_hash, is_admin, disabled, created_at, last_login_at, last_seen_at
		 FROM users WHERE id = ?`, id))
}

// ListUsers returns every account, oldest first.
func (s *Store) ListUsers(ctx context.Context) ([]User, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, email, display_name, password_hash, is_admin, disabled, created_at, last_login_at, last_seen_at
		 FROM users ORDER BY created_at, id`)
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
		`SELECT u.id, u.email, u.display_name, u.password_hash, u.is_admin, u.disabled, u.created_at, u.last_login_at, u.last_seen_at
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
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.last_login_at, u.last_seen_at, u.is_admin
		 FROM memberships m JOIN users u ON u.id = m.user_id
		 WHERE m.workspace_id = ? AND m.user_id = ?`, workspaceID, userID)
	return scanMembership(row)
}

// ListMemberships returns every member of a workspace.
func (s *Store) ListMemberships(ctx context.Context, workspaceID string) ([]Membership, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT m.workspace_id, m.user_id, m.role, m.created_at, u.email, u.display_name, u.disabled, u.last_login_at, u.last_seen_at, u.is_admin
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
	var disabled, admin int
	err := row.Scan(&m.WorkspaceID, &m.UserID, &m.Role, &m.CreatedAt, &m.Email, &m.DisplayName, &disabled, &m.LastLoginAt, &m.LastSeenAt, &admin)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	m.Disabled = disabled != 0
	m.IsAdmin = admin != 0
	return &m, nil
}

// CountActiveSeats counts non-guest, enabled users seen since cutoff.
func (s *Store) CountActiveSeats(ctx context.Context, cutoff string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(DISTINCT u.id) FROM users u JOIN memberships m ON m.user_id = u.id
		 WHERE u.disabled = 0 AND m.role != 'Guest'
		   AND ((u.last_login_at != '' AND u.last_login_at >= ?) OR (u.last_seen_at != '' AND u.last_seen_at >= ?))`,
		cutoff, cutoff).Scan(&n)
	return n, err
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

// InsertBoard creates a board at revision 1.
func (s *Store) InsertBoard(ctx context.Context, b *BoardRecord) error {
	if b.Revision == 0 {
		b.Revision = 1
	}
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO boards(id, workspace_id, data, revision, updated_by, updated_at) VALUES(?,?,?,?,?,?)`,
		b.ID, b.WorkspaceID, b.Data, b.Revision, b.UpdatedBy, b.UpdatedAt)
	return err
}

// UpdateBoard stores new board data and bumps the revision.
func (s *Store) UpdateBoard(ctx context.Context, id, data, updatedBy, updatedAt string) (int, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var rev int
	if err := tx.QueryRowContext(ctx, `SELECT revision FROM boards WHERE id = ?`, id).Scan(&rev); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, ErrNotFound
		}
		return 0, err
	}
	rev++
	if _, err := tx.ExecContext(ctx, `UPDATE boards SET data = ?, revision = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
		data, rev, updatedBy, updatedAt, id); err != nil {
		return 0, err
	}
	if err := tx.Commit(); err != nil {
		return 0, err
	}
	return rev, nil
}

// DeleteBoard removes a board.
func (s *Store) DeleteBoard(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM boards WHERE id = ?`, id)
	return err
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

// DeleteInvitation revokes an invite.
func (s *Store) DeleteInvitation(ctx context.Context, token string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM invitations WHERE token = ?`, token)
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

// ListNotifications returns the newest notifications first.
func (s *Store) ListNotifications(ctx context.Context, userID string, limit int) ([]Notification, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at
		 FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`, userID, limit)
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

// UnreadCount returns how many unread notifications a user has.
func (s *Store) UnreadCount(ctx context.Context, userID string) (int, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at = ''`, userID).Scan(&n)
	return n, err
}

// MarkNotificationRead marks one notification as read for its owner.
func (s *Store) MarkNotificationRead(ctx context.Context, userID, id, at string) error {
	res, err := s.db.ExecContext(ctx,
		`UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at = ''`, at, id, userID)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		if _, err := s.getNotification(ctx, userID, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) getNotification(ctx context.Context, userID, id string) (*Notification, error) {
	var n Notification
	err := s.db.QueryRowContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at
		 FROM notifications WHERE id = ? AND user_id = ?`, id, userID).
		Scan(&n.ID, &n.WorkspaceID, &n.UserID, &n.Type, &n.Text, &n.BoardID, &n.CardID, &n.ActorID, &n.ActorName, &n.CreatedAt, &n.ReadAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &n, nil
}

// MarkAllNotificationsRead marks every notification of a user as read.
func (s *Store) MarkAllNotificationsRead(ctx context.Context, userID, at string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at = ''`, at, userID)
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

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
