package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"

	"kando/internal/store"
)

// jsonUnmarshalString decodes a JSON string into out.
func jsonUnmarshalString(raw string, out any) error {
	return json.Unmarshal([]byte(raw), out)
}

// githubAPIGet calls the GitHub REST API for the linked repo. The optional
// PAT is sent as a Bearer token; public repos work without one. The request
// goes through the SSRF-safe client so a test or misconfigured API base can
// never reach internal hosts in production.
func (s *Server) githubAPIGet(ctx context.Context, token, path string, out any) error {
	target := strings.TrimRight(githubAPIBaseURL, "/") + path
	if _, err := validateOutboundURL(target, s.webhookAllowPrivate); err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", githubWebhookUserAgent)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := s.webhookClient().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		switch resp.StatusCode {
		case http.StatusUnauthorized, http.StatusForbidden:
			return fmt.Errorf("GitHub refused the token (HTTP %d). Check the token and its repo access.", resp.StatusCode)
		case http.StatusNotFound:
			return fmt.Errorf("Repository not found on GitHub (HTTP 404). Check the owner/name and token access.")
		default:
			return fmt.Errorf("GitHub API answered HTTP %d.", resp.StatusCode)
		}
	}
	if err := json.Unmarshal(body, out); err != nil {
		return fmt.Errorf("GitHub returned data Kando could not read.")
	}
	return nil
}

type githubPull struct {
	Number   int     `json:"number"`
	Title    string  `json:"title"`
	HTMLURL  string  `json:"html_url"`
	State    string  `json:"state"`
	Merged   bool    `json:"merged"`
	MergedAt *string `json:"merged_at"`
	Head     struct {
		Ref string `json:"ref"`
	} `json:"head"`
}

type githubCommit struct {
	SHA     string `json:"sha"`
	HTMLURL string `json:"html_url"`
	Commit  struct {
		Message string `json:"message"`
	} `json:"commit"`
}

// handleSyncGitHubLink pulls recent PRs and commits from the GitHub API and
// links them to cards whose title or id appears in them. Cards are not moved
// by a sync; moves happen on PR webhooks.
func (s *Server) handleSyncGitHubLink(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load the GitHub link.")
		return
	}
	link, err := s.store.GetGitHubLink(ctx, m.WorkspaceID, r.PathValue("boardId"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "GitHub link not found.")
		return
	}
	rec, err := s.store.GetBoard(ctx, link.BoardID)
	if err != nil || rec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	var board map[string]any
	if err := json.Unmarshal([]byte(rec.Data), &board); err != nil || board == nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	token := ""
	if link.TokenCipher != "" {
		if token, err = s.decryptSecret(link.TokenCipher); err != nil {
			writeErr(w, http.StatusInternalServerError, "The GitHub token could not be read.")
			return
		}
	}
	ownerRepo := strings.SplitN(link.Repo, "/", 2)
	if len(ownerRepo) != 2 {
		writeErr(w, http.StatusBadRequest, "The linked repository is not valid.")
		return
	}
	var pulls []githubPull
	if err := s.githubAPIGet(ctx, token, fmt.Sprintf("/repos/%s/%s/pulls?state=all&per_page=50&sort=updated", ownerRepo[0], ownerRepo[1]), &pulls); err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	var commits []githubCommit
	if err := s.githubAPIGet(ctx, token, fmt.Sprintf("/repos/%s/%s/commits?per_page=50", ownerRepo[0], ownerRepo[1]), &commits); err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	nowStr := store.FormatTime(s.now())
	prCount, commitCount := 0, 0
	for _, pr := range pulls {
		ref := fmt.Sprintf("pr:%d", pr.Number)
		title := fmt.Sprintf("PR #%d: %s", pr.Number, strings.TrimSpace(pr.Title))
		if len([]rune(title)) > 160 {
			title = string([]rune(title)[:157]) + "…"
		}
		state := strings.ToLower(pr.State)
		if pr.Merged || pr.MergedAt != nil {
			state = "merged"
		}
		matched := githubMatchCards(board, []string{pr.Title, pr.Head.Ref})
		if len(matched) == 0 {
			continue
		}
		s.githubRecordCards(ctx, link, board, matched, "pr", ref, title, pr.HTMLURL, state, nowStr)
		prCount += len(matched)
	}
	for _, commit := range commits {
		sha := strings.TrimSpace(commit.SHA)
		if len(sha) < 7 {
			continue
		}
		short := sha[:7]
		message := commit.Commit.Message
		title := strings.TrimSpace(strings.SplitN(message, "\n", 2)[0])
		if title == "" {
			title = "Commit " + short
		}
		if len([]rune(title)) > 120 {
			title = string([]rune(title)[:119]) + "…"
		}
		matched := githubMatchCards(board, []string{message})
		if len(matched) == 0 {
			continue
		}
		s.githubRecordCards(ctx, link, board, matched, "commit", "commit:"+short, title, commit.HTMLURL, "", nowStr)
		commitCount += len(matched)
	}
	_ = s.store.TouchGitHubLink(ctx, m.WorkspaceID, link.BoardID, "last_sync_at", nowStr)
	link.LastSyncAt = nowStr
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"prLinks":     prCount,
		"commitLinks": commitCount,
		"link":        s.githubLinkView(ctx, r, *link),
	})
}
