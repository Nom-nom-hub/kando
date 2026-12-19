package store

import (
	"context"
	"database/sql"
	"errors"
)

// slackSchema holds the Slack incoming-webhook configuration per workspace.
// The webhook URL is stored encrypted (webhook_cipher); the optional slash
// command token is stored only as a SHA-256 hash.
const slackSchema = `
CREATE TABLE IF NOT EXISTS slack_integrations (
  workspace_id TEXT PRIMARY KEY,
  webhook_cipher TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',
  events TEXT NOT NULL DEFAULT '*',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_status INTEGER NOT NULL DEFAULT 0,
  last_delivery_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  command_token_hash TEXT NOT NULL DEFAULT '',
  command_token_hint TEXT NOT NULL DEFAULT ''
);
`

// SlackIntegration is one workspace's Slack connection.
type SlackIntegration struct {
	WorkspaceID      string `json:"workspaceId"`
	WebhookCipher    string `json:"-"`
	Channel          string `json:"channel"`
	Events           string `json:"-"`
	Enabled          bool   `json:"enabled"`
	CreatedBy        string `json:"createdBy"`
	CreatedAt        string `json:"createdAt"`
	LastStatus       int    `json:"lastStatus"`
	LastDeliveryAt   string `json:"lastDeliveryAt"`
	LastError        string `json:"lastError"`
	CommandTokenHash string `json:"-"`
	CommandTokenHint string `json:"commandTokenHint"`
}

// EnsureSlackSchema creates the Slack table if it is missing.
func (s *Store) EnsureSlackSchema(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, slackSchema)
	return err
}

func scanSlack(row interface{ Scan(...any) error }) (*SlackIntegration, error) {
	var sl SlackIntegration
	var enabled int
	err := row.Scan(&sl.WorkspaceID, &sl.WebhookCipher, &sl.Channel, &sl.Events, &enabled, &sl.CreatedBy, &sl.CreatedAt,
		&sl.LastStatus, &sl.LastDeliveryAt, &sl.LastError, &sl.CommandTokenHash, &sl.CommandTokenHint)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	sl.Enabled = enabled != 0
	return &sl, nil
}

const slackColumns = `workspace_id, webhook_cipher, channel, events, enabled, created_by, created_at, last_status, last_delivery_at, last_error, command_token_hash, command_token_hint`

// GetSlackIntegration loads the Slack connection of one workspace.
func (s *Store) GetSlackIntegration(ctx context.Context, workspaceID string) (*SlackIntegration, error) {
	return scanSlack(s.db.QueryRowContext(ctx, `SELECT `+slackColumns+` FROM slack_integrations WHERE workspace_id = ?`, workspaceID))
}

// SaveSlackIntegration inserts or updates a workspace Slack connection.
func (s *Store) SaveSlackIntegration(ctx context.Context, sl *SlackIntegration) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO slack_integrations(`+slackColumns+`) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(workspace_id) DO UPDATE SET
		   webhook_cipher = excluded.webhook_cipher,
		   channel = excluded.channel,
		   events = excluded.events,
		   enabled = excluded.enabled,
		   last_status = excluded.last_status,
		   last_delivery_at = excluded.last_delivery_at,
		   last_error = excluded.last_error,
		   command_token_hash = excluded.command_token_hash,
		   command_token_hint = excluded.command_token_hint`,
		sl.WorkspaceID, sl.WebhookCipher, sl.Channel, sl.Events, boolInt(sl.Enabled), sl.CreatedBy, sl.CreatedAt,
		sl.LastStatus, sl.LastDeliveryAt, sl.LastError, sl.CommandTokenHash, sl.CommandTokenHint)
	return err
}

// DeleteSlackIntegration disconnects Slack for a workspace.
func (s *Store) DeleteSlackIntegration(ctx context.Context, workspaceID string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM slack_integrations WHERE workspace_id = ?`, workspaceID)
	return err
}

// UpdateSlackStatus records the last delivery result for the workspace.
func (s *Store) UpdateSlackStatus(ctx context.Context, workspaceID string, status int, at, lastError string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE slack_integrations SET last_status = ?, last_delivery_at = ?, last_error = ? WHERE workspace_id = ?`,
		status, at, lastError, workspaceID)
	return err
}

// FindSlackByCommandTokenHash returns the workspace whose slash-command token
// hash matches. When none matches it returns ErrNotFound.
func (s *Store) FindSlackByCommandTokenHash(ctx context.Context, hash string) (*SlackIntegration, error) {
	if hash == "" {
		return nil, ErrNotFound
	}
	return scanSlack(s.db.QueryRowContext(ctx, `SELECT `+slackColumns+` FROM slack_integrations WHERE command_token_hash = ?`, hash))
}
