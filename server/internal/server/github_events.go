package server

import (
	"context"
	"fmt"
	"strings"

	"kando/internal/store"
)

// processGitHubPullRequest links a PR to matching cards and moves those cards
// to the review list when the PR is opened/reopened, or to the done list when
// it is merged. Matching checks the PR title and head branch name against
// each card's title or id.
func (s *Server) processGitHubPullRequest(ctx context.Context, l *store.GitHubLink, payload map[string]any, nowStr string) {
	pr, ok := payload["pull_request"].(map[string]any)
	if !ok || pr == nil {
		return
	}
	action := strings.ToLower(strings.TrimSpace(mapString(payload, "action")))
	number := mapIntValue(pr, "number")
	if number == 0 {
		return
	}
	title := strings.TrimSpace(mapString(pr, "title"))
	htmlURL := strings.TrimSpace(mapString(pr, "html_url"))
	merged, _ := pr["merged"].(bool)
	headRef := ""
	if head, ok := pr["head"].(map[string]any); ok {
		headRef = strings.TrimSpace(mapString(head, "ref"))
	}
	state := "open"
	switch {
	case merged:
		state = "merged"
	case strings.EqualFold(mapString(pr, "state"), "closed"):
		state = "closed"
	}
	texts := []string{title, headRef}
	ref := fmt.Sprintf("pr:%d", number)
	linkTitle := fmt.Sprintf("PR #%d: %s", number, title)
	if len([]rune(linkTitle)) > 160 {
		linkTitle = string([]rune(linkTitle)[:157]) + "…"
	}

	moveKind := ""
	switch action {
	case "opened", "reopened":
		moveKind = "review"
	case "closed":
		if merged {
			moveKind = "done"
		}
	}

	s.githubMutateBoard(ctx, l, func(board, _ map[string]any) bool {
		matched := githubMatchCards(board, texts)
		changed := false
		if moveKind != "" {
			for _, cardID := range matched {
				if githubMoveCard(board, cardID, moveKind, nowStr) {
					changed = true
				}
			}
		}
		s.githubRecordCards(ctx, l, board, matched, "pr", ref, linkTitle, htmlURL, state, nowStr)
		return changed
	})
}

// processGitHubPush links commits to cards whose title or id appears in the
// commit message or the pushed branch name.
func (s *Server) processGitHubPush(ctx context.Context, l *store.GitHubLink, payload map[string]any, nowStr string) {
	commits, _ := payload["commits"].([]any)
	if len(commits) == 0 {
		return
	}
	branch := strings.TrimPrefix(strings.TrimSpace(mapString(payload, "ref")), "refs/heads/")
	rec, err := s.store.GetBoard(ctx, l.BoardID)
	if err != nil || rec.WorkspaceID != l.WorkspaceID {
		return
	}
	var board map[string]any
	if jsonUnmarshalString(rec.Data, &board) != nil || board == nil {
		return
	}
	for _, raw := range commits {
		commit, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		sha := strings.TrimSpace(mapString(commit, "id"))
		if sha == "" {
			continue
		}
		message := ""
		if info, ok := commit["message"].(string); ok {
			message = info
		} else if c, ok := commit["commit"].(map[string]any); ok {
			message = mapString(c, "message")
		}
		firstLine := strings.TrimSpace(strings.SplitN(message, "\n", 2)[0])
		if firstLine == "" {
			firstLine = "Commit " + sha[:min(7, len(sha))]
		}
		title := firstLine
		if len([]rune(title)) > 120 {
			title = string([]rune(title)[:119]) + "…"
		}
		short := sha
		if len(short) > 7 {
			short = short[:7]
		}
		url := strings.TrimSpace(mapString(commit, "url"))
		matched := githubMatchCards(board, []string{message, branch})
		s.githubRecordCards(ctx, l, board, matched, "commit", "commit:"+short, title, url, "", nowStr)
	}
}
