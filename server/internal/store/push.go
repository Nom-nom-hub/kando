package store

import (
	"context"
	"database/sql"
	"errors"
)

// pushSchema holds browser web-push subscriptions. Each browser is one row
// per user; the endpoint and keys are needed to encrypt each message.
const pushSchema = `
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_success_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  UNIQUE(user_id, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(workspace_id, user_id);
`

// PushSubscription is one browser push endpoint of a user.
type PushSubscription struct {
	ID            string `json:"id"`
	WorkspaceID   string `json:"-"`
	UserID        string `json:"-"`
	Endpoint      string `json:"endpoint"`
	P256dh        string `json:"-"`
	Auth          string `json:"-"`
	UserAgent     string `json:"userAgent,omitempty"`
	CreatedAt     string `json:"createdAt"`
	LastSuccessAt string `json:"lastSuccessAt,omitempty"`
	LastError     string `json:"lastError,omitempty"`
}

// EnsurePushSchema creates the push table if it is missing.
func (s *Store) EnsurePushSchema(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, pushSchema)
	return err
}

// SavePushSubscription stores or refreshes one browser subscription.
func (s *Store) SavePushSubscription(ctx context.Context, sub *PushSubscription) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO push_subscriptions(id, workspace_id, user_id, endpoint, p256dh, auth, user_agent, created_at)
		 VALUES(?,?,?,?,?,?,?,?)
		 ON CONFLICT(user_id, endpoint) DO UPDATE SET
		   p256dh = excluded.p256dh,
		   auth = excluded.auth,
		   user_agent = excluded.user_agent`,
		sub.ID, sub.WorkspaceID, sub.UserID, sub.Endpoint, sub.P256dh, sub.Auth, sub.UserAgent, sub.CreatedAt)
	return err
}

// DeletePushSubscription removes one browser subscription of a user. It
// matches the endpoint so unsubscribe only needs the browser's own endpoint.
func (s *Store) DeletePushSubscription(ctx context.Context, workspaceID, userID, endpoint string) error {
	_, err := s.db.ExecContext(ctx,
		`DELETE FROM push_subscriptions WHERE workspace_id = ? AND user_id = ? AND endpoint = ?`,
		workspaceID, userID, endpoint)
	return err
}

// DeletePushSubscriptionByEndpoint removes an expired endpoint for everyone.
func (s *Store) DeletePushSubscriptionByEndpoint(ctx context.Context, endpoint string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM push_subscriptions WHERE endpoint = ?`, endpoint)
	return err
}

// ListPushSubscriptionsByUser returns a user's browser subscriptions.
func (s *Store) ListPushSubscriptionsByUser(ctx context.Context, workspaceID, userID string) ([]PushSubscription, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, workspace_id, user_id, endpoint, p256dh, auth, user_agent, created_at, last_success_at, last_error
		 FROM push_subscriptions WHERE workspace_id = ? AND user_id = ? ORDER BY created_at`, workspaceID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PushSubscription{}
	for rows.Next() {
		var p PushSubscription
		if err := rows.Scan(&p.ID, &p.WorkspaceID, &p.UserID, &p.Endpoint, &p.P256dh, &p.Auth, &p.UserAgent, &p.CreatedAt, &p.LastSuccessAt, &p.LastError); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// MarkPushSubscriptionResult records the latest send result for a browser.
func (s *Store) MarkPushSubscriptionResult(ctx context.Context, id, lastSuccessAt, lastError string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE push_subscriptions SET last_success_at = CASE WHEN ? <> '' THEN ? ELSE last_success_at END, last_error = ? WHERE id = ?`,
		lastSuccessAt, lastSuccessAt, lastError, id)
	return err
}

var _ = sql.ErrNoRows
var _ = errors.Is
