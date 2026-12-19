package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

// integrationsSchema holds the tables for the v1.3 integrations: outbound
// webhooks, their delivery log and the due-soon marker.
const integrationsSchema = `
CREATE TABLE IF NOT EXISTS webhooks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  secret_cipher TEXT NOT NULL,
  events TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_status INTEGER NOT NULL DEFAULT 0,
  last_delivery_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_webhooks_workspace ON webhooks(workspace_id);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_status INTEGER NOT NULL DEFAULT 0,
  last_error TEXT NOT NULL DEFAULT '',
  next_attempt_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  delivered_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_webhook ON webhook_deliveries(webhook_id, created_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_pending ON webhook_deliveries(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS due_notified (
  card_id TEXT NOT NULL,
  due_date TEXT NOT NULL,
  notified_at TEXT NOT NULL,
  PRIMARY KEY (card_id, due_date)
);
`

// EnsureIntegrationsSchema creates the integration tables if they are missing.
// It is safe to call on every start.
func (s *Store) EnsureIntegrationsSchema(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, integrationsSchema)
	return err
}

// Webhook is one outbound webhook registration. SecretCipher holds the signing
// secret encrypted at rest; the raw secret is shown only once at creation.
type Webhook struct {
	ID             string `json:"id"`
	WorkspaceID    string `json:"workspaceId"`
	URL            string `json:"url"`
	Description    string `json:"description"`
	SecretCipher   string `json:"-"`
	Events         string `json:"-"`
	Enabled        bool   `json:"enabled"`
	CreatedBy      string `json:"createdBy"`
	CreatedAt      string `json:"createdAt"`
	LastStatus     int    `json:"lastStatus"`
	LastDeliveryAt string `json:"lastDeliveryAt"`
	LastError      string `json:"lastError"`
}

// WebhookDelivery is one delivery attempt record in the webhook log.
type WebhookDelivery struct {
	ID            string `json:"id"`
	WebhookID     string `json:"webhookId"`
	WorkspaceID   string `json:"workspaceId"`
	Event         string `json:"event"`
	Payload       string `json:"-"`
	Status        string `json:"status"`
	Attempts      int    `json:"attempts"`
	LastStatus    int    `json:"lastStatus"`
	LastError     string `json:"lastError,omitempty"`
	NextAttemptAt string `json:"nextAttemptAt"`
	CreatedAt     string `json:"createdAt"`
	DeliveredAt   string `json:"deliveredAt,omitempty"`
}

const webhookColumns = `id, workspace_id, url, description, secret_cipher, events, enabled, created_by, created_at, last_status, last_delivery_at, last_error`

func scanWebhook(row interface{ Scan(...any) error }) (*Webhook, error) {
	var w Webhook
	var enabled int
	err := row.Scan(&w.ID, &w.WorkspaceID, &w.URL, &w.Description, &w.SecretCipher, &w.Events, &enabled, &w.CreatedBy, &w.CreatedAt, &w.LastStatus, &w.LastDeliveryAt, &w.LastError)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	w.Enabled = enabled != 0
	return &w, nil
}

// CreateWebhook inserts a new webhook registration.
func (s *Store) CreateWebhook(ctx context.Context, w *Webhook) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO webhooks(id, workspace_id, url, description, secret_cipher, events, enabled, created_by, created_at, last_status, last_delivery_at, last_error)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		w.ID, w.WorkspaceID, w.URL, w.Description, w.SecretCipher, w.Events, boolInt(w.Enabled), w.CreatedBy, w.CreatedAt, w.LastStatus, w.LastDeliveryAt, w.LastError)
	return err
}

// GetWebhook loads one webhook, scoped to its workspace.
func (s *Store) GetWebhook(ctx context.Context, workspaceID, id string) (*Webhook, error) {
	return scanWebhook(s.db.QueryRowContext(ctx,
		`SELECT `+webhookColumns+` FROM webhooks WHERE workspace_id = ? AND id = ?`, workspaceID, id))
}

// ListWebhooks returns the workspace webhooks, oldest first.
func (s *Store) ListWebhooks(ctx context.Context, workspaceID string) ([]Webhook, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+webhookColumns+` FROM webhooks WHERE workspace_id = ? ORDER BY created_at, id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Webhook
	for rows.Next() {
		w, err := scanWebhook(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *w)
	}
	return out, rows.Err()
}

// UpdateWebhook saves editable webhook fields.
func (s *Store) UpdateWebhook(ctx context.Context, w *Webhook) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE webhooks SET url = ?, description = ?, events = ?, enabled = ? WHERE workspace_id = ? AND id = ?`,
		w.URL, w.Description, w.Events, boolInt(w.Enabled), w.WorkspaceID, w.ID)
	return err
}

// DeleteWebhook removes a webhook and its delivery log.
func (s *Store) DeleteWebhook(ctx context.Context, workspaceID, id string) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM webhook_deliveries WHERE workspace_id = ? AND webhook_id = ?`, workspaceID, id); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM webhooks WHERE workspace_id = ? AND id = ?`, workspaceID, id)
	return err
}

// AddWebhookDelivery stores a queued delivery.
func (s *Store) AddWebhookDelivery(ctx context.Context, d *WebhookDelivery) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO webhook_deliveries(id, webhook_id, workspace_id, event, payload, status, attempts, last_status, last_error, next_attempt_at, created_at, delivered_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
		d.ID, d.WebhookID, d.WorkspaceID, d.Event, d.Payload, d.Status, d.Attempts, d.LastStatus, d.LastError, d.NextAttemptAt, d.CreatedAt, d.DeliveredAt)
	return err
}

// ListWebhookDeliveries returns the newest deliveries for one webhook.
func (s *Store) ListWebhookDeliveries(ctx context.Context, workspaceID, webhookID string, limit int) ([]WebhookDelivery, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, webhook_id, workspace_id, event, payload, status, attempts, last_status, last_error, next_attempt_at, created_at, delivered_at
		 FROM webhook_deliveries WHERE workspace_id = ? AND webhook_id = ? ORDER BY created_at DESC, id DESC LIMIT ?`,
		workspaceID, webhookID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []WebhookDelivery{}
	for rows.Next() {
		var d WebhookDelivery
		if err := rows.Scan(&d.ID, &d.WebhookID, &d.WorkspaceID, &d.Event, &d.Payload, &d.Status, &d.Attempts, &d.LastStatus, &d.LastError, &d.NextAttemptAt, &d.CreatedAt, &d.DeliveredAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// DueWebhookDeliveries returns queued deliveries whose next attempt is due.
func (s *Store) DueWebhookDeliveries(ctx context.Context, now string, limit int) ([]WebhookDelivery, error) {
	if limit <= 0 {
		limit = 20
	}
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, webhook_id, workspace_id, event, payload, status, attempts, last_status, last_error, next_attempt_at, created_at, delivered_at
		 FROM webhook_deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY next_attempt_at, created_at LIMIT ?`,
		now, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []WebhookDelivery
	for rows.Next() {
		var d WebhookDelivery
		if err := rows.Scan(&d.ID, &d.WebhookID, &d.WorkspaceID, &d.Event, &d.Payload, &d.Status, &d.Attempts, &d.LastStatus, &d.LastError, &d.NextAttemptAt, &d.CreatedAt, &d.DeliveredAt); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// FinishWebhookDelivery updates a delivery after an attempt. When status is
// "pending" the row stays queued for a later retry.
func (s *Store) FinishWebhookDelivery(ctx context.Context, d *WebhookDelivery) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE webhook_deliveries SET status = ?, attempts = ?, last_status = ?, last_error = ?, next_attempt_at = ?, delivered_at = ? WHERE id = ?`,
		d.Status, d.Attempts, d.LastStatus, d.LastError, d.NextAttemptAt, d.DeliveredAt, d.ID)
	return err
}

// UpdateWebhookStatus records the latest delivery result on the webhook row.
func (s *Store) UpdateWebhookStatus(ctx context.Context, workspaceID, id string, status int, at, lastError string) error {
	_, err := s.db.ExecContext(ctx,
		`UPDATE webhooks SET last_status = ?, last_delivery_at = ?, last_error = ? WHERE workspace_id = ? AND id = ?`,
		status, at, lastError, workspaceID, id)
	return err
}

// DueNotified reports whether a due-soon event was already sent for this
// card and due date.
func (s *Store) DueNotified(ctx context.Context, cardID, dueDate string) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM due_notified WHERE card_id = ? AND due_date = ?`, cardID, dueDate).Scan(&n)
	return n > 0, err
}

// MarkDueNotified records a sent due-soon event.
func (s *Store) MarkDueNotified(ctx context.Context, cardID, dueDate, at string) error {
	_, err := s.db.ExecContext(ctx, `INSERT OR REPLACE INTO due_notified(card_id, due_date, notified_at) VALUES(?,?,?)`, cardID, dueDate, at)
	return err
}

// ParseEventList splits the stored comma-separated webhook event list.
func ParseEventList(raw string) []string {
	out := []string{}
	for _, part := range strings.Split(raw, ",") {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}
