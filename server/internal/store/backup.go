package store

import (
	"context"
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

// Backup is a complete, human-readable export of the server data. Password
// hashes are included so a restore keeps every sign-in working.
type Backup struct {
	Format        string            `json:"format"`
	Version       int               `json:"version"`
	ExportedAt    string            `json:"exportedAt"`
	Settings      map[string]string `json:"settings"`
	Users         []User            `json:"users"`
	Workspaces    []WorkspaceRecord `json:"workspaces"`
	Memberships   []Membership      `json:"memberships"`
	Boards        []BoardRecord     `json:"boards"`
	Invitations   []Invitation      `json:"invitations"`
	Notifications []Notification    `json:"notifications"`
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

// RestoreBackup replaces all server data with a backup, in one transaction.
// Sessions are cleared; the caller signs the current admin in again.
func (s *Store) RestoreBackup(ctx context.Context, b *Backup) error {
	if err := ValidateBackup(b); err != nil {
		return err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, table := range []string{"sessions", "notifications", "invitations", "boards", "memberships", "workspaces", "users", "settings"} {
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
			`INSERT INTO users(id, email, display_name, password_hash, is_admin, disabled, created_at, last_login_at, last_seen_at)
			 VALUES(?,?,?,?,?,?,?,?,?)`,
			u.ID, u.Email, u.DisplayName, u.PasswordHash, boolInt(u.IsAdmin), boolInt(u.Disabled), u.CreatedAt, u.LastLoginAt, u.LastSeenAt); err != nil {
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
	return tx.Commit()
}

// BackupDir returns the backups folder inside the data folder.
func (s *Store) BackupDir() string { return filepath.Join(s.DataDir, "backups") }

// WriteDailyBackup writes backups/backup-YYYY-MM-DD.json for the given day.
// A backup for the same day is kept as-is. The newest 7 files are kept.
func (s *Store) WriteDailyBackup(ctx context.Context, now time.Time) (string, error) {
	dir := s.BackupDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	path := filepath.Join(dir, "backup-"+now.UTC().Format("2006-01-02")+".json")
	if _, err := os.Stat(path); err == nil {
		return path, nil
	}
	b, err := s.ExportBackup(ctx, now)
	if err != nil {
		return "", err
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
