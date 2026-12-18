package store

import (
	"context"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// BackupFormat marks a full server backup file.
const BackupFormat = "kando-server-backup"

// BackupVersion is the current backup file shape.
const BackupVersion = 1

// BackupAttachment is one attachment file embedded in a backup as base64.
type BackupAttachment struct {
	ID          string `json:"id"`
	WorkspaceID string `json:"workspaceId"`
	BoardID     string `json:"boardId"`
	CardID      string `json:"cardId,omitempty"`
	Name        string `json:"name"`
	Mime        string `json:"mime"`
	Size        int64  `json:"size"`
	CreatedAt   string `json:"createdAt"`
	DataBase64  string `json:"dataBase64"`
}

// Backup is a complete, human-readable export of server data. For a hosted
// workspace backup, WorkspaceID is set and every row belongs to that workspace.
// Password hashes are included so a restore keeps every sign-in working.
type Backup struct {
	Format             string              `json:"format"`
	Version            int                 `json:"version"`
	ExportedAt         string              `json:"exportedAt"`
	WorkspaceID        string              `json:"workspaceId,omitempty"`
	Settings           map[string]string   `json:"settings"`
	Users              []User              `json:"users"`
	Workspaces         []WorkspaceRecord   `json:"workspaces"`
	Memberships        []Membership        `json:"memberships"`
	Boards             []BoardRecord       `json:"boards"`
	Invitations        []Invitation        `json:"invitations"`
	Notifications      []Notification      `json:"notifications"`
	Plan               *WorkspacePlan      `json:"plan,omitempty"`
	WorkspacePlans     []WorkspacePlan     `json:"workspacePlans,omitempty"`
	UserPlans          []UserPlan          `json:"userPlans,omitempty"`
	EmailVerifications []EmailVerification `json:"emailVerifications,omitempty"`
	EmailOutbox        []EmailOutboxEntry  `json:"emailOutbox,omitempty"`
	SignupRequests     []SignupRequest     `json:"signupRequests,omitempty"`
	Invoices           []InvoiceRecord     `json:"invoices,omitempty"`
	LicenseKeys        []LicenseKey        `json:"licenseKeys,omitempty"`
	BillingEvents      []BillingEvent      `json:"billingEvents,omitempty"`
	Attachments        []BackupAttachment  `json:"attachments,omitempty"`
}

// ExportBackup reads every table into a Backup value.
func (s *Store) ExportBackup(ctx context.Context, now time.Time) (*Backup, error) {
	b := &Backup{
		Format:        BackupFormat,
		Version:       BackupVersion,
		ExportedAt:    FormatTime(now),
		Settings:      map[string]string{},
		Users:         []User{},
		Workspaces:    []WorkspaceRecord{},
		Memberships:   []Membership{},
		Boards:        []BoardRecord{},
		Invitations:   []Invitation{},
		Notifications: []Notification{},
	}
	rows, err := s.db.QueryContext(ctx, `SELECT key, value FROM settings`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var k, v string
		if err := rows.Scan(&k, &v); err != nil {
			rows.Close()
			return nil, err
		}
		b.Settings[k] = v
	}
	rows.Close()

	users, err := s.ListUsers(ctx)
	if err != nil {
		return nil, err
	}
	b.Users = users

	wrows, err := s.db.QueryContext(ctx, `SELECT id, data, updated_at FROM workspaces ORDER BY id`)
	if err != nil {
		return nil, err
	}
	for wrows.Next() {
		var w WorkspaceRecord
		if err := wrows.Scan(&w.ID, &w.Data, &w.UpdatedAt); err != nil {
			wrows.Close()
			return nil, err
		}
		b.Workspaces = append(b.Workspaces, w)
	}
	wrows.Close()

	mrows, err := s.db.QueryContext(ctx,
		`SELECT workspace_id, user_id, role, created_at FROM memberships ORDER BY workspace_id, user_id`)
	if err != nil {
		return nil, err
	}
	for mrows.Next() {
		var m Membership
		if err := mrows.Scan(&m.WorkspaceID, &m.UserID, &m.Role, &m.CreatedAt); err != nil {
			mrows.Close()
			return nil, err
		}
		b.Memberships = append(b.Memberships, m)
	}
	mrows.Close()

	brows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, data, revision, updated_by, updated_at FROM boards ORDER BY id`)
	if err != nil {
		return nil, err
	}
	for brows.Next() {
		var br BoardRecord
		if err := brows.Scan(&br.ID, &br.WorkspaceID, &br.Data, &br.Revision, &br.UpdatedBy, &br.UpdatedAt); err != nil {
			brows.Close()
			return nil, err
		}
		b.Boards = append(b.Boards, br)
	}
	brows.Close()

	irows, err := s.db.QueryContext(ctx,
		`SELECT token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id FROM invitations ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	for irows.Next() {
		var inv Invitation
		if err := irows.Scan(&inv.Token, &inv.WorkspaceID, &inv.Email, &inv.Role, &inv.InvitedBy, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedUserID); err != nil {
			irows.Close()
			return nil, err
		}
		b.Invitations = append(b.Invitations, inv)
	}
	irows.Close()

	nrows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at FROM notifications ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	for nrows.Next() {
		var n Notification
		if err := nrows.Scan(&n.ID, &n.WorkspaceID, &n.UserID, &n.Type, &n.Text, &n.BoardID, &n.CardID, &n.ActorID, &n.ActorName, &n.CreatedAt, &n.ReadAt); err != nil {
			nrows.Close()
			return nil, err
		}
		b.Notifications = append(b.Notifications, n)
	}
	nrows.Close()

	if plans, err := s.ListWorkspacePlans(ctx); err == nil {
		b.WorkspacePlans = plans
	}
	if plans, err := s.ListUserPlans(ctx); err == nil {
		b.UserPlans = plans
	}
	if list, err := s.listEmailVerifications(ctx); err == nil {
		b.EmailVerifications = list
	}
	if list, err := s.ListEmailOutbox(ctx, 500); err == nil {
		b.EmailOutbox = list
	}
	if list, err := s.ListSignupRequests(ctx, ""); err == nil {
		b.SignupRequests = list
	}
	if list, err := s.listAllInvoices(ctx); err == nil {
		b.Invoices = list
	}
	if list, err := s.ListLicenseKeys(ctx); err == nil {
		b.LicenseKeys = list
	}
	if list, err := s.listBillingEvents(ctx); err == nil {
		b.BillingEvents = list
	}
	if list, err := s.exportBackupAttachments(ctx, ""); err == nil {
		b.Attachments = list
	}
	return b, nil
}

func (s *Store) exportBackupAttachments(ctx context.Context, workspaceID string) ([]BackupAttachment, error) {
	recs, err := s.ListAttachmentsByWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	var out []BackupAttachment
	for _, rec := range recs {
		path, err := s.AttachmentFilePath(rec.ID)
		if err != nil {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		out = append(out, BackupAttachment{
			ID: rec.ID, WorkspaceID: rec.WorkspaceID, BoardID: rec.BoardID, CardID: rec.CardID,
			Name: rec.Name, Mime: rec.Mime, Size: rec.Size, CreatedAt: rec.CreatedAt,
			DataBase64: base64.StdEncoding.EncodeToString(data),
		})
	}
	return out, nil
}

// ExportWorkspaceBackup reads only one workspace's rows. Hosted admin backups
// use this so a workspace never sees another workspace's data.
func (s *Store) ExportWorkspaceBackup(ctx context.Context, workspaceID string, now time.Time) (*Backup, error) {
	b := &Backup{
		Format:        BackupFormat,
		Version:       BackupVersion,
		ExportedAt:    FormatTime(now),
		WorkspaceID:   workspaceID,
		Settings:      map[string]string{},
		Users:         []User{},
		Workspaces:    []WorkspaceRecord{},
		Memberships:   []Membership{},
		Boards:        []BoardRecord{},
		Invitations:   []Invitation{},
		Notifications: []Notification{},
	}
	ws, err := s.GetWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	b.Workspaces = []WorkspaceRecord{*ws}

	users, err := s.ListUsersInWorkspace(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	if users == nil {
		users = []User{}
	}
	b.Users = users

	memberships, err := s.ListMemberships(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	for _, m := range memberships {
		b.Memberships = append(b.Memberships, Membership{
			WorkspaceID: m.WorkspaceID, UserID: m.UserID, Role: m.Role, CreatedAt: m.CreatedAt,
		})
	}

	boards, err := s.ListBoards(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	if boards != nil {
		b.Boards = boards
	}

	invites, err := s.listAllInvitations(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	b.Invitations = invites

	notifications, err := s.listAllNotifications(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	b.Notifications = notifications

	if plan, err := s.GetWorkspacePlan(ctx, workspaceID); err == nil {
		b.Plan = plan
	}
	if list, err := s.exportBackupAttachments(ctx, workspaceID); err == nil {
		b.Attachments = list
	}
	return b, nil
}

// ValidateBackup checks the format marker and basic shape.
func ValidateBackup(b *Backup) error {
	if b == nil {
		return fmt.Errorf("The backup file is empty.")
	}
	if b.Format != BackupFormat {
		return fmt.Errorf("This file is not a Kando server backup.")
	}
	if b.Version != BackupVersion {
		return fmt.Errorf("This backup uses an unsupported version (%d).", b.Version)
	}
	if len(b.Users) == 0 {
		return fmt.Errorf("This backup has no accounts.")
	}
	if len(b.Workspaces) == 0 {
		return fmt.Errorf("This backup has no workspace.")
	}
	return nil
}

type preparedBackupAttachment struct {
	rec  AttachmentRecord
	data []byte
}

func (s *Store) prepareBackupAttachments(list []BackupAttachment, workspaceID string) ([]preparedBackupAttachment, error) {
	var out []preparedBackupAttachment
	for _, a := range list {
		if workspaceID != "" && a.WorkspaceID != "" && a.WorkspaceID != workspaceID {
			continue
		}
		if !validAttachmentID(a.ID) {
			return nil, fmt.Errorf("attachment %q has an invalid id", a.ID)
		}
		data, err := base64.StdEncoding.DecodeString(a.DataBase64)
		if err != nil {
			return nil, fmt.Errorf("attachment %s is not valid base64", a.ID)
		}
		ws := a.WorkspaceID
		if workspaceID != "" {
			ws = workspaceID
		}
		out = append(out, preparedBackupAttachment{
			rec: AttachmentRecord{
				ID: a.ID, WorkspaceID: ws, BoardID: a.BoardID, CardID: a.CardID,
				Name: a.Name, Mime: a.Mime, Size: int64(len(data)), CreatedAt: a.CreatedAt,
			},
			data: data,
		})
	}
	return out, nil
}

func (s *Store) writePreparedAttachments(prepared []preparedBackupAttachment) error {
	dir := s.AttachmentsDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, a := range prepared {
		path := filepath.Join(dir, a.rec.ID)
		tmp := path + ".restore.tmp"
		if err := os.WriteFile(tmp, a.data, 0o600); err != nil {
			return err
		}
		if err := os.Rename(tmp, path); err != nil {
			_ = os.Remove(tmp)
			return err
		}
	}
	return nil
}

// RestoreBackup replaces all server data with a backup, in one transaction.
// Sessions are cleared; the caller signs the current admin in again.
func (s *Store) RestoreBackup(ctx context.Context, b *Backup) error {
	if err := ValidateBackup(b); err != nil {
		return err
	}
	prepared, err := s.prepareBackupAttachments(b.Attachments, "")
	if err != nil {
		return err
	}
	if err := s.writePreparedAttachments(prepared); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, table := range []string{
		"api_tokens", "sessions", "notifications", "invitations", "attachments", "boards", "memberships", "workspaces",
		"workspace_plans", "user_plans", "email_verifications", "password_resets", "email_outbox",
		"signup_requests", "billing_events", "invoices", "license_keys", "users", "settings",
	} {
		if _, err := tx.ExecContext(ctx, `DELETE FROM `+table); err != nil {
			return err
		}
	}
	for k, v := range b.Settings {
		if _, err := tx.ExecContext(ctx, `INSERT INTO settings(key, value) VALUES(?,?)`, k, v); err != nil {
			return err
		}
	}
	for _, u := range b.Users {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO users(id, email, display_name, password_hash, is_admin, disabled, email_verified, created_at, last_login_at, last_seen_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?)`,
			u.ID, u.Email, u.DisplayName, u.PasswordHash, boolInt(u.IsAdmin), boolInt(u.Disabled), boolInt(u.EmailVerified), u.CreatedAt, u.LastLoginAt, u.LastSeenAt); err != nil {
			return fmt.Errorf("restore user %s: %w", u.Email, err)
		}
	}
	for _, w := range b.Workspaces {
		if _, err := tx.ExecContext(ctx, `INSERT INTO workspaces(id, data, updated_at) VALUES(?,?,?)`, w.ID, w.Data, w.UpdatedAt); err != nil {
			return fmt.Errorf("restore workspace: %w", err)
		}
	}
	for _, m := range b.Memberships {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO memberships(workspace_id, user_id, role, created_at) VALUES(?,?,?,?)`,
			m.WorkspaceID, m.UserID, m.Role, m.CreatedAt); err != nil {
			return fmt.Errorf("restore membership: %w", err)
		}
	}
	for _, br := range b.Boards {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO boards(id, workspace_id, data, revision, updated_by, updated_at) VALUES(?,?,?,?,?,?)`,
			br.ID, br.WorkspaceID, br.Data, br.Revision, br.UpdatedBy, br.UpdatedAt); err != nil {
			return fmt.Errorf("restore board %s: %w", br.ID, err)
		}
	}
	for _, inv := range b.Invitations {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO invitations(token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			inv.Token, inv.WorkspaceID, inv.Email, inv.Role, inv.InvitedBy, inv.CreatedAt, inv.ExpiresAt, inv.AcceptedAt, inv.AcceptedUserID); err != nil {
			return fmt.Errorf("restore invitation: %w", err)
		}
	}
	for _, n := range b.Notifications {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO notifications(id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			n.ID, n.WorkspaceID, n.UserID, n.Type, n.Text, n.BoardID, n.CardID, n.ActorID, n.ActorName, n.CreatedAt, n.ReadAt); err != nil {
			return fmt.Errorf("restore notification: %w", err)
		}
	}
	for _, p := range b.WorkspacePlans {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO workspace_plans(workspace_id, plan, status, provider, customer_id, subscription_id, seats, current_period_end, cancel_at_period_end, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?)`,
			p.WorkspaceID, p.Plan, p.Status, p.Provider, p.CustomerID, p.SubscriptionID, p.Seats, p.CurrentPeriodEnd, boolInt(p.CancelAtPeriodEnd), p.UpdatedAt); err != nil {
			return fmt.Errorf("restore plan: %w", err)
		}
	}
	for _, p := range b.UserPlans {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO user_plans(user_id, plan, status, provider, customer_id, subscription_id, current_period_end, cancel_at_period_end, updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			p.UserID, p.Plan, p.Status, p.Provider, p.CustomerID, p.SubscriptionID, p.CurrentPeriodEnd, boolInt(p.CancelAtPeriodEnd), p.UpdatedAt); err != nil {
			return fmt.Errorf("restore user plan: %w", err)
		}
	}
	for _, v := range b.EmailVerifications {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO email_verifications(token_hash, user_id, email, created_at, expires_at, used_at) VALUES(?,?,?,?,?,?)`,
			v.TokenHash, v.UserID, v.Email, v.CreatedAt, v.ExpiresAt, v.UsedAt); err != nil {
			return fmt.Errorf("restore verification: %w", err)
		}
	}
	for _, e := range b.EmailOutbox {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO email_outbox(id, workspace_id, to_email, template, subject, body, status, error, created_at, sent_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
			e.ID, e.WorkspaceID, e.ToEmail, e.Template, e.Subject, e.Body, e.Status, e.Error, e.CreatedAt, e.SentAt); err != nil {
			return fmt.Errorf("restore outbox: %w", err)
		}
	}
	for _, r := range b.SignupRequests {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO signup_requests(id, email, display_name, workspace_name, password_hash, status, created_at, decided_at, decided_by) VALUES(?,?,?,?,?,?,?,?,?)`,
			r.ID, r.Email, r.DisplayName, r.WorkspaceName, r.PasswordHash, r.Status, r.CreatedAt, r.DecidedAt, r.DecidedBy); err != nil {
			return fmt.Errorf("restore signup request: %w", err)
		}
	}
	for _, inv := range b.Invoices {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO invoices(id, workspace_id, customer_id, provider, number, amount_cents, currency, status, description, period_start, period_end, created_at, url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			inv.ID, inv.WorkspaceID, inv.CustomerID, inv.Provider, inv.Number, inv.AmountCents, inv.Currency, inv.Status, inv.Description, inv.PeriodStart, inv.PeriodEnd, inv.CreatedAt, inv.URL); err != nil {
			return fmt.Errorf("restore invoice: %w", err)
		}
	}
	for _, k := range b.LicenseKeys {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO license_keys(id, workspace_id, customer, email, seats, expires, key, status, created_at, revoked_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
			k.ID, k.WorkspaceID, k.Customer, k.Email, k.Seats, k.Expires, k.Key, k.Status, k.CreatedAt, k.RevokedAt); err != nil {
			return fmt.Errorf("restore license key: %w", err)
		}
	}
	for _, e := range b.BillingEvents {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO billing_events(id, provider, type, workspace_id, received_at) VALUES(?,?,?,?,?)`,
			e.ID, e.Provider, e.Type, e.WorkspaceID, e.ReceivedAt); err != nil {
			return fmt.Errorf("restore billing event: %w", err)
		}
	}
	for _, a := range prepared {
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO attachments(id, workspace_id, board_id, card_id, name, mime, size, created_at) VALUES(?,?,?,?,?,?,?,?)`,
			a.rec.ID, a.rec.WorkspaceID, a.rec.BoardID, a.rec.CardID, a.rec.Name, a.rec.Mime, a.rec.Size, a.rec.CreatedAt); err != nil {
			return fmt.Errorf("restore attachment: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	// Remove files that are not part of the restored backup.
	keep := map[string]bool{}
	for _, a := range prepared {
		keep[a.rec.ID] = true
	}
	if entries, err := os.ReadDir(s.AttachmentsDir()); err == nil {
		for _, entry := range entries {
			if entry.IsDir() || keep[entry.Name()] {
				continue
			}
			_ = os.Remove(filepath.Join(s.AttachmentsDir(), entry.Name()))
		}
	}
	_, _ = s.MigrateInlineAttachments(ctx)
	return nil
}

// RestoreWorkspaceBackup replaces one workspace's data with a workspace backup
// in one transaction. Other workspaces, billing records and sessions of other
// users are left alone.
func (s *Store) RestoreWorkspaceBackup(ctx context.Context, workspaceID string, b *Backup) error {
	if err := ValidateBackup(b); err != nil {
		return err
	}
	found := false
	for _, w := range b.Workspaces {
		if w.ID == workspaceID {
			found = true
			break
		}
	}
	if !found {
		return fmt.Errorf("This backup belongs to another workspace.")
	}
	prepared, err := s.prepareBackupAttachments(b.Attachments, workspaceID)
	if err != nil {
		return err
	}
	if err := s.writePreparedAttachments(prepared); err != nil {
		return err
	}
	oldRows, err := s.db.QueryContext(ctx, `SELECT id FROM attachments WHERE workspace_id = ?`, workspaceID)
	if err != nil {
		return err
	}
	var oldAttachmentIDs []string
	for oldRows.Next() {
		var id string
		if err := oldRows.Scan(&id); err != nil {
			oldRows.Close()
			return err
		}
		oldAttachmentIDs = append(oldAttachmentIDs, id)
	}
	oldRows.Close()
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	currentUsers, err := usersOfWorkspace(ctx, tx, workspaceID)
	if err != nil {
		return err
	}
	currentEmails := map[string]bool{}
	for _, id := range currentUsers {
		if u, err := scanUser(tx.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE id = ?`, id)); err == nil {
			currentEmails[u.Email] = true
		}
	}
	for _, u := range b.Users {
		if currentEmails[strings.ToLower(u.Email)] {
			continue
		}
		if _, err := scanUser(tx.QueryRowContext(ctx, `SELECT `+userColumns+` FROM users WHERE email = ?`, strings.ToLower(u.Email))); err == nil {
			return fmt.Errorf("The account %s already belongs to another workspace.", u.Email)
		}
	}
	for _, id := range currentUsers {
		if _, err := tx.ExecContext(ctx, `DELETE FROM api_tokens WHERE user_id = ?`, id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id = ?`, id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM users WHERE id = ?`, id); err != nil {
			return err
		}
	}
	for _, stmt := range []string{
		`DELETE FROM notifications WHERE workspace_id = ?`,
		`DELETE FROM invitations WHERE workspace_id = ?`,
		`DELETE FROM attachments WHERE workspace_id = ?`,
		`DELETE FROM boards WHERE workspace_id = ?`,
		`DELETE FROM api_tokens WHERE workspace_id = ?`,
		`DELETE FROM memberships WHERE workspace_id = ?`,
		`DELETE FROM workspaces WHERE id = ?`,
	} {
		if _, err := tx.ExecContext(ctx, stmt, workspaceID); err != nil {
			return err
		}
	}
	for _, w := range b.Workspaces {
		if w.ID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO workspaces(id, data, updated_at) VALUES(?,?,?)`, w.ID, w.Data, w.UpdatedAt); err != nil {
			return fmt.Errorf("restore workspace: %w", err)
		}
	}
	for _, u := range b.Users {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO users(id, email, display_name, password_hash, is_admin, disabled, email_verified, created_at, last_login_at, last_seen_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?)`,
			u.ID, strings.ToLower(u.Email), u.DisplayName, u.PasswordHash, boolInt(u.IsAdmin), boolInt(u.Disabled), boolInt(u.EmailVerified), u.CreatedAt, u.LastLoginAt, u.LastSeenAt); err != nil {
			return fmt.Errorf("restore user %s: %w", u.Email, err)
		}
	}
	for _, m := range b.Memberships {
		if m.WorkspaceID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO memberships(workspace_id, user_id, role, created_at) VALUES(?,?,?,?)`,
			m.WorkspaceID, m.UserID, m.Role, m.CreatedAt); err != nil {
			return fmt.Errorf("restore membership: %w", err)
		}
	}
	for _, br := range b.Boards {
		if br.WorkspaceID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO boards(id, workspace_id, data, revision, updated_by, updated_at) VALUES(?,?,?,?,?,?)`,
			br.ID, br.WorkspaceID, br.Data, br.Revision, br.UpdatedBy, br.UpdatedAt); err != nil {
			return fmt.Errorf("restore board %s: %w", br.ID, err)
		}
	}
	for _, inv := range b.Invitations {
		if inv.WorkspaceID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO invitations(token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			inv.Token, inv.WorkspaceID, inv.Email, inv.Role, inv.InvitedBy, inv.CreatedAt, inv.ExpiresAt, inv.AcceptedAt, inv.AcceptedUserID); err != nil {
			return fmt.Errorf("restore invitation: %w", err)
		}
	}
	for _, n := range b.Notifications {
		if n.WorkspaceID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO notifications(id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
			n.ID, n.WorkspaceID, n.UserID, n.Type, n.Text, n.BoardID, n.CardID, n.ActorID, n.ActorName, n.CreatedAt, n.ReadAt); err != nil {
			return fmt.Errorf("restore notification: %w", err)
		}
	}
	for _, a := range prepared {
		if a.rec.WorkspaceID != workspaceID {
			continue
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT OR REPLACE INTO attachments(id, workspace_id, board_id, card_id, name, mime, size, created_at) VALUES(?,?,?,?,?,?,?,?)`,
			a.rec.ID, a.rec.WorkspaceID, a.rec.BoardID, a.rec.CardID, a.rec.Name, a.rec.Mime, a.rec.Size, a.rec.CreatedAt); err != nil {
			return fmt.Errorf("restore attachment: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	keep := map[string]bool{}
	for _, a := range prepared {
		keep[a.rec.ID] = true
	}
	for _, id := range oldAttachmentIDs {
		if keep[id] {
			continue
		}
		if path, err := s.AttachmentFilePath(id); err == nil {
			_ = os.Remove(path)
		}
	}
	_, _ = s.MigrateInlineAttachments(ctx)
	return nil
}

func usersOfWorkspace(ctx context.Context, tx *sql.Tx, workspaceID string) ([]string, error) {
	rows, err := tx.QueryContext(ctx, `SELECT user_id FROM memberships WHERE workspace_id = ?`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// BackupDir returns the backups folder inside the data folder.
func (s *Store) BackupDir() string { return filepath.Join(s.DataDir, "backups") }

// WorkspaceBackupDir returns the backup folder for one hosted workspace.
func (s *Store) WorkspaceBackupDir(workspaceID string) string {
	return filepath.Join(s.BackupDir(), workspaceID)
}

func writeBackupFile(dir string, b *Backup, now time.Time) (string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	path := filepath.Join(dir, "backup-"+now.UTC().Format("2006-01-02")+".json")
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	data, err := json.MarshalIndent(b, "", "  ")
	if err != nil {
		return "", err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, path); err != nil {
		return "", err
	}
	if err := PruneBackups(dir, 7); err != nil {
		return "", err
	}
	return path, nil
}

// WriteDailyBackup writes backups/backup-YYYY-MM-DD.json for the whole server.
// A backup for the same day is kept as-is. The newest 7 files are kept.
func (s *Store) WriteDailyBackup(ctx context.Context, now time.Time) (string, error) {
	path := filepath.Join(s.BackupDir(), "backup-"+now.UTC().Format("2006-01-02")+".json")
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	b, err := s.ExportBackup(ctx, now)
	if err != nil {
		return "", err
	}
	return writeBackupFile(s.BackupDir(), b, now)
}

// WriteLabeledBackup writes a fresh safety backup with a label and timestamp,
// for example backups/backup-pre-update-2026-12-17-150405.json. Unlike the
// daily backup it always takes a new snapshot, so an update never relies on an
// older backup from earlier the same day.
func (s *Store) WriteLabeledBackup(ctx context.Context, label string, now time.Time) (string, error) {
	safe := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			return r
		}
		return -1
	}, strings.TrimSpace(label))
	safe = strings.Trim(safe, "-_")
	if safe == "" {
		safe = "safety"
	}
	if len(safe) > 40 {
		safe = safe[:40]
	}
	b, err := s.ExportBackup(ctx, now)
	if err != nil {
		return "", err
	}
	dir := s.BackupDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	base := "backup-" + safe + "-" + now.UTC().Format("2006-01-02-150405")
	path := filepath.Join(dir, base+".json")
	for suffix := 2; ; suffix++ {
		if _, statErr := os.Stat(path); os.IsNotExist(statErr) {
			break
		}
		path = filepath.Join(dir, fmt.Sprintf("%s-%d.json", base, suffix))
	}
	data, err := json.MarshalIndent(b, "", "  ")
	if err != nil {
		return "", err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return path, nil
}

// WriteWorkspaceDailyBackup writes backups/<workspaceID>/backup-YYYY-MM-DD.json
// with only that workspace's data. A backup for the same day is kept as-is.
// The newest 7 files are kept.
func (s *Store) WriteWorkspaceDailyBackup(ctx context.Context, workspaceID string, now time.Time) (string, error) {
	dir := s.WorkspaceBackupDir(workspaceID)
	path := filepath.Join(dir, "backup-"+now.UTC().Format("2006-01-02")+".json")
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	b, err := s.ExportWorkspaceBackup(ctx, workspaceID, now)
	if err != nil {
		return "", err
	}
	return writeBackupFile(dir, b, now)
}

// BackupFiles lists automatic backup files, newest first.
func BackupFiles(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []string{}, nil
		}
		return nil, err
	}
	var names []string
	for _, entry := range entries {
		name := entry.Name()
		if !entry.IsDir() && strings.HasPrefix(name, "backup-") && strings.HasSuffix(name, ".json") && !strings.HasSuffix(name, ".tmp") {
			names = append(names, name)
		}
	}
	sort.Sort(sort.Reverse(sort.StringSlice(names)))
	return names, nil
}

// PruneBackups keeps only the newest keep automatic backup files.
func PruneBackups(dir string, keep int) error {
	names, err := BackupFiles(dir)
	if err != nil {
		return err
	}
	for i := keep; i < len(names); i++ {
		if err := os.Remove(filepath.Join(dir, names[i])); err != nil {
			return err
		}
	}
	return nil
}

// ---------- small list helpers for backups ----------

func (s *Store) listAllInvitations(ctx context.Context, workspaceID string) ([]Invitation, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT token, workspace_id, email, role, invited_by, created_at, expires_at, accepted_at, accepted_user_id
		 FROM invitations WHERE workspace_id = ? ORDER BY created_at`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Invitation{}
	for rows.Next() {
		var inv Invitation
		if err := rows.Scan(&inv.Token, &inv.WorkspaceID, &inv.Email, &inv.Role, &inv.InvitedBy, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt, &inv.AcceptedUserID); err != nil {
			return nil, err
		}
		list = append(list, inv)
	}
	return list, rows.Err()
}

func (s *Store) listAllNotifications(ctx context.Context, workspaceID string) ([]Notification, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, type, text, board_id, card_id, actor_id, actor_name, created_at, read_at
		 FROM notifications WHERE workspace_id = ? ORDER BY created_at`, workspaceID)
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

func (s *Store) listEmailVerifications(ctx context.Context) ([]EmailVerification, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT token_hash, user_id, email, created_at, expires_at, used_at FROM email_verifications ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []EmailVerification{}
	for rows.Next() {
		var v EmailVerification
		if err := rows.Scan(&v.TokenHash, &v.UserID, &v.Email, &v.CreatedAt, &v.ExpiresAt, &v.UsedAt); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	return list, rows.Err()
}

func (s *Store) listAllInvoices(ctx context.Context) ([]InvoiceRecord, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, customer_id, provider, number, amount_cents, currency, status, description, period_start, period_end, created_at, url
		 FROM invoices ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanInvoices(rows)
}

func (s *Store) listBillingEvents(ctx context.Context) ([]BillingEvent, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, provider, type, workspace_id, received_at FROM billing_events ORDER BY received_at, id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []BillingEvent{}
	for rows.Next() {
		var e BillingEvent
		if err := rows.Scan(&e.ID, &e.Provider, &e.Type, &e.WorkspaceID, &e.ReceivedAt); err != nil {
			return nil, err
		}
		list = append(list, e)
	}
	return list, rows.Err()
}
