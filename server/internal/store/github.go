package store

import (
	"context"
	"database/sql"
	"errors"
)

// githubSchema holds the GitHub repo links per board and the PR/commit links
// found on cards. Tokens and webhook secrets are stored encrypted.
const githubSchema = `
CREATE TABLE IF NOT EXISTS github_links (
  workspace_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  repo TEXT NOT NULL,
  token_cipher TEXT NOT NULL DEFAULT '',
  webhook_secret_cipher TEXT NOT NULL DEFAULT '',
  webhook_secret_hint TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_sync_at TEXT NOT NULL DEFAULT '',
  last_event_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (workspace_id, board_id)
);
CREATE INDEX IF NOT EXISTS idx_github_links_repo ON github_links(repo);
CREATE TABLE IF NOT EXISTS github_card_links (
  workspace_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (board_id, card_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_github_card_links_card ON github_card_links(board_id, card_id);
`

// GitHubLink connects one board to one GitHub repo (owner/name).
type GitHubLink struct {
	WorkspaceID         string `json:"workspaceId"`
	BoardID             string `json:"boardId"`
	Repo                string `json:"repo"`
	TokenCipher         string `json:"-"`
	WebhookSecretCipher string `json:"-"`
	WebhookSecretHint   string `json:"webhookSecretHint"`
	CreatedBy           string `json:"createdBy"`
	CreatedAt           string `json:"createdAt"`
	LastSyncAt          string `json:"lastSyncAt"`
	LastEventAt         string `json:"lastEventAt"`
}

// GitHubCardLink is one PR or commit linked to a card.
type GitHubCardLink struct {
	WorkspaceID string `json:"-"`
	BoardID     string `json:"-"`
	CardID      string `json:"cardId"`
	Kind        string `json:"kind"` // "pr" or "commit"
	Ref         string `json:"ref"`
	Title       string `json:"title"`
	URL         string `json:"url"`
	State       string `json:"state,omitempty"`
	UpdatedAt   string `json:"updatedAt"`
}

// EnsureGitHubSchema creates the GitHub tables if they are missing.
func (s *Store) EnsureGitHubSchema(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, githubSchema)
	return err
}

const githubLinkColumns = `workspace_id, board_id, repo, token_cipher, webhook_secret_cipher, webhook_secret_hint, created_by, created_at, last_sync_at, last_event_at`

func scanGitHubLink(row interface{ Scan(...any) error }) (*GitHubLink, error) {
	var l GitHubLink
	err := row.Scan(&l.WorkspaceID, &l.BoardID, &l.Repo, &l.TokenCipher, &l.WebhookSecretCipher, &l.WebhookSecretHint,
		&l.CreatedBy, &l.CreatedAt, &l.LastSyncAt, &l.LastEventAt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &l, nil
}

// GetGitHubLink loads the repo link of one board.
func (s *Store) GetGitHubLink(ctx context.Context, workspaceID, boardID string) (*GitHubLink, error) {
	return scanGitHubLink(s.db.QueryRowContext(ctx,
		`SELECT `+githubLinkColumns+` FROM github_links WHERE workspace_id = ? AND board_id = ?`, workspaceID, boardID))
}

// ListGitHubLinks returns every repo link of a workspace, oldest first.
func (s *Store) ListGitHubLinks(ctx context.Context, workspaceID string) ([]GitHubLink, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+githubLinkColumns+` FROM github_links WHERE workspace_id = ? ORDER BY created_at, board_id`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GitHubLink{}
	for rows.Next() {
		l, err := scanGitHubLink(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *l)
	}
	return out, rows.Err()
}

// ListGitHubLinksByRepo returns every board link that points at one repo.
func (s *Store) ListGitHubLinksByRepo(ctx context.Context, repo string) ([]GitHubLink, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT `+githubLinkColumns+` FROM github_links WHERE lower(repo) = lower(?) ORDER BY created_at`, repo)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []GitHubLink{}
	for rows.Next() {
		l, err := scanGitHubLink(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *l)
	}
	return out, rows.Err()
}

// SaveGitHubLink inserts or updates a board's repo link.
func (s *Store) SaveGitHubLink(ctx context.Context, l *GitHubLink) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO github_links(`+githubLinkColumns+`) VALUES(?,?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(workspace_id, board_id) DO UPDATE SET
		   repo = excluded.repo,
		   token_cipher = excluded.token_cipher,
		   webhook_secret_cipher = excluded.webhook_secret_cipher,
		   webhook_secret_hint = excluded.webhook_secret_hint,
		   last_sync_at = excluded.last_sync_at,
		   last_event_at = excluded.last_event_at`,
		l.WorkspaceID, l.BoardID, l.Repo, l.TokenCipher, l.WebhookSecretCipher, l.WebhookSecretHint,
		l.CreatedBy, l.CreatedAt, l.LastSyncAt, l.LastEventAt)
	return err
}

// TouchGitHubLink records the last sync or webhook event time.
func (s *Store) TouchGitHubLink(ctx context.Context, workspaceID, boardID, column, at string) error {
	if column != "last_sync_at" && column != "last_event_at" {
		return errors.New("unknown github link column")
	}
	_, err := s.db.ExecContext(ctx,
		`UPDATE github_links SET `+column+` = ? WHERE workspace_id = ? AND board_id = ?`, at, workspaceID, boardID)
	return err
}

// DeleteGitHubLink removes a board's repo link and its card links.
func (s *Store) DeleteGitHubLink(ctx context.Context, workspaceID, boardID string) error {
	if _, err := s.db.ExecContext(ctx, `DELETE FROM github_card_links WHERE workspace_id = ? AND board_id = ?`, workspaceID, boardID); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, `DELETE FROM github_links WHERE workspace_id = ? AND board_id = ?`, workspaceID, boardID)
	return err
}

// UpsertGitHubCardLink stores one PR/commit link on a card.
func (s *Store) UpsertGitHubCardLink(ctx context.Context, l *GitHubCardLink) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO github_card_links(workspace_id, board_id, card_id, kind, ref, title, url, state, updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?)
		 ON CONFLICT(board_id, card_id, kind, ref) DO UPDATE SET
		   title = excluded.title, url = excluded.url, state = excluded.state, updated_at = excluded.updated_at`,
		l.WorkspaceID, l.BoardID, l.CardID, l.Kind, l.Ref, l.Title, l.URL, l.State, l.UpdatedAt)
	return err
}

func scanGitHubCardLinks(rows *sql.Rows) ([]GitHubCardLink, error) {
	defer rows.Close()
	out := []GitHubCardLink{}
	for rows.Next() {
		var l GitHubCardLink
		if err := rows.Scan(&l.WorkspaceID, &l.BoardID, &l.CardID, &l.Kind, &l.Ref, &l.Title, &l.URL, &l.State, &l.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// ListGitHubCardLinks returns the PR/commit links of one card.
func (s *Store) ListGitHubCardLinks(ctx context.Context, workspaceID, boardID, cardID string) ([]GitHubCardLink, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT workspace_id, board_id, card_id, kind, ref, title, url, state, updated_at
		 FROM github_card_links WHERE workspace_id = ? AND board_id = ? AND card_id = ? ORDER BY kind, updated_at DESC`,
		workspaceID, boardID, cardID)
	if err != nil {
		return nil, err
	}
	return scanGitHubCardLinks(rows)
}

// ListGitHubBoardCardLinks returns every PR/commit link of a board.
func (s *Store) ListGitHubBoardCardLinks(ctx context.Context, workspaceID, boardID string) ([]GitHubCardLink, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT workspace_id, board_id, card_id, kind, ref, title, url, state, updated_at
		 FROM github_card_links WHERE workspace_id = ? AND board_id = ? ORDER BY updated_at DESC`,
		workspaceID, boardID)
	if err != nil {
		return nil, err
	}
	return scanGitHubCardLinks(rows)
}
