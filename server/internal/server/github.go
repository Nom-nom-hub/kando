package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"

	"kando/internal/auth"
	"kando/internal/store"
)

// GitHub integration: each board can be linked to one repository
// (owner/name). A personal access token (PAT) is optional and only needed to
// sync PRs and commits from the GitHub API; repo webhooks deliver PR and push
// events without a token. Tokens and webhook secrets are encrypted at rest
// and no secret ships in the repo.

var githubRepoPattern = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)

// githubAPIBaseURL is overridden in tests; production uses the public API.
var githubAPIBaseURL = "https://api.github.com"

const githubWebhookUserAgent = "Kando-GitHub/1.0"

func validGitHubRepo(repo string) bool {
	repo = strings.TrimSpace(repo)
	if repo == "" || len(repo) > 140 || !githubRepoPattern.MatchString(repo) {
		return false
	}
	parts := strings.SplitN(repo, "/", 2)
	return parts[0] != "." && parts[0] != ".." && parts[1] != "." && parts[1] != ".."
}

func githubWebhookURL(s *Server, r *http.Request) string {
	base := s.baseURL
	if base == "" {
		scheme := "http"
		if r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") {
			scheme = "https"
		}
		base = scheme + "://" + r.Host
	}
	return base + "/api/github/events"
}

// verifyGitHubSignature checks the X-Hub-Signature-256 header.
func verifyGitHubSignature(secret string, body []byte, signature string) bool {
	signature = strings.TrimSpace(signature)
	if secret == "" || !strings.HasPrefix(signature, "sha256=") {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	want := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(want), []byte(strings.ToLower(signature)))
}

type gitHubLinkView struct {
	BoardID           string `json:"boardId"`
	BoardTitle        string `json:"boardTitle"`
	Repo              string `json:"repo"`
	TokenSet          bool   `json:"tokenSet"`
	WebhookSecretHint string `json:"webhookSecretHint"`
	WebhookURL        string `json:"webhookUrl"`
	LastSyncAt        string `json:"lastSyncAt"`
	LastEventAt       string `json:"lastEventAt"`
	CreatedAt         string `json:"createdAt"`
}

func (s *Server) githubLinkView(ctx interface{ Done() <-chan struct{} }, r *http.Request, l store.GitHubLink) gitHubLinkView {
	view := gitHubLinkView{
		BoardID:           l.BoardID,
		Repo:              l.Repo,
		TokenSet:          l.TokenCipher != "",
		WebhookSecretHint: l.WebhookSecretHint,
		WebhookURL:        githubWebhookURL(s, r),
		LastSyncAt:        l.LastSyncAt,
		LastEventAt:       l.LastEventAt,
		CreatedAt:         l.CreatedAt,
	}
	if rec, err := s.store.GetBoard(r.Context(), l.BoardID); err == nil {
		if meta, err := parseBoardMeta([]byte(rec.Data)); err == nil {
			view.BoardTitle = strings.TrimSpace(meta.Title)
		}
	}
	return view
}

func init() {
	registerIntegrationRoutes(func(s *Server, mux *http.ServeMux) {
		mux.HandleFunc("GET /api/admin/github/links", s.handleListGitHubLinks)
		mux.HandleFunc("POST /api/admin/github/links", s.handleSaveGitHubLink)
		mux.HandleFunc("DELETE /api/admin/github/links/{boardId}", s.handleDeleteGitHubLink)
		mux.HandleFunc("POST /api/admin/github/links/{boardId}/rotate-secret", s.handleRotateGitHubSecret)
		mux.HandleFunc("POST /api/admin/github/links/{boardId}/sync", s.handleSyncGitHubLink)
		mux.HandleFunc("GET /api/boards/{id}/github-links", s.handleGetBoardGitHubLinks)
		mux.HandleFunc("POST /api/github/events", s.handleGitHubEvent)
	})
}

func (s *Server) handleListGitHubLinks(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load GitHub links.")
		return
	}
	links, err := s.store.ListGitHubLinks(ctx, m.WorkspaceID)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load GitHub links.")
		return
	}
	views := make([]gitHubLinkView, 0, len(links))
	for _, l := range links {
		views = append(views, s.githubLinkView(ctx, r, l))
	}
	boards := []map[string]string{}
	recs, _ := s.store.ListBoards(ctx, m.WorkspaceID)
	for _, rec := range recs {
		if meta, err := parseBoardMeta([]byte(rec.Data)); err == nil {
			boards = append(boards, map[string]string{"id": rec.ID, "title": strings.TrimSpace(meta.Title)})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"links": views, "boards": boards})
}

type saveGitHubLinkRequest struct {
	BoardID string `json:"boardId"`
	Repo    string `json:"repo"`
	Token   string `json:"token"`
}

func (s *Server) handleSaveGitHubLink(w http.ResponseWriter, r *http.Request) {
	user, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	var req saveGitHubLinkRequest
	if !readJSON(w, r, &req) {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the GitHub link.")
		return
	}
	repo := strings.TrimSpace(req.Repo)
	repo = strings.TrimPrefix(strings.TrimPrefix(repo, "https://github.com/"), "http://github.com/")
	repo = strings.TrimSuffix(repo, ".git")
	repo = strings.Trim(repo, "/")
	if !validGitHubRepo(repo) {
		writeErr(w, http.StatusBadRequest, "Enter a repository as owner/name, for example acme/website.")
		return
	}
	boardID := strings.TrimSpace(req.BoardID)
	rec, err := s.store.GetBoard(ctx, boardID)
	if err != nil || rec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusBadRequest, "Choose a board from this workspace.")
		return
	}
	link, err := s.store.GetGitHubLink(ctx, m.WorkspaceID, boardID)
	if err != nil {
		link = nil
	}
	newSecret := ""
	nowStr := store.FormatTime(s.now())
	if link == nil {
		secret, err := auth.NewToken()
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not create the webhook secret.")
			return
		}
		secretCipher, err := s.encryptSecret(secret)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not store the webhook secret.")
			return
		}
		newSecret = secret
		link = &store.GitHubLink{
			WorkspaceID:         m.WorkspaceID,
			BoardID:             boardID,
			CreatedBy:           user.ID,
			CreatedAt:           nowStr,
			WebhookSecretCipher: secretCipher,
			WebhookSecretHint:   secret[:4] + "…" + secret[len(secret)-4:],
		}
	}
	link.Repo = repo
	token := strings.TrimSpace(req.Token)
	if token != "" {
		if len(token) > 500 {
			writeErr(w, http.StatusBadRequest, "The token is too long.")
			return
		}
		cipherText, err := s.encryptSecret(token)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, "Could not store the token.")
			return
		}
		link.TokenCipher = cipherText
	}
	if err := s.store.SaveGitHubLink(ctx, link); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the GitHub link.")
		return
	}
	resp := map[string]any{"link": s.githubLinkView(ctx, r, *link)}
	if newSecret != "" {
		resp["webhookSecret"] = newSecret
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) handleDeleteGitHubLink(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not delete the GitHub link.")
		return
	}
	if err := s.store.DeleteGitHubLink(ctx, m.WorkspaceID, r.PathValue("boardId")); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not delete the GitHub link.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) handleRotateGitHubSecret(w http.ResponseWriter, r *http.Request) {
	_, m, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not rotate the webhook secret.")
		return
	}
	link, err := s.store.GetGitHubLink(ctx, m.WorkspaceID, r.PathValue("boardId"))
	if err != nil {
		writeErr(w, http.StatusNotFound, "GitHub link not found.")
		return
	}
	secret, err := auth.NewToken()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not create the webhook secret.")
		return
	}
	cipherText, err := s.encryptSecret(secret)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not store the webhook secret.")
		return
	}
	link.WebhookSecretCipher = cipherText
	link.WebhookSecretHint = secret[:4] + "…" + secret[len(secret)-4:]
	if err := s.store.SaveGitHubLink(ctx, link); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the webhook secret.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"webhookSecret": secret,
		"webhookUrl":    githubWebhookURL(s, r),
		"link":          s.githubLinkView(ctx, r, *link),
	})
}

// handleGetBoardGitHubLinks serves the PR and commit links of a board, or of
// one card when ?cardId= is given. Any workspace member who may read the
// board can call it; the card modal uses it to show linked PRs and commits.
func (s *Server) handleGetBoardGitHubLinks(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	boardID := r.PathValue("id")
	rec, err := s.store.GetBoard(ctx, boardID)
	if err != nil || rec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	meta, err := parseBoardMeta([]byte(rec.Data))
	if err != nil || !canReadBoard(m.Role, meta, user.ID) {
		writeErr(w, http.StatusForbidden, "You do not have access to this board.")
		return
	}
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load GitHub links.")
		return
	}
	links := []store.GitHubCardLink{}
	if cardID := strings.TrimSpace(r.URL.Query().Get("cardId")); cardID != "" {
		links, err = s.store.ListGitHubCardLinks(ctx, m.WorkspaceID, boardID, cardID)
	} else {
		links, err = s.store.ListGitHubBoardCardLinks(ctx, m.WorkspaceID, boardID)
	}
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not load GitHub links.")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"links": links})
}

// ---------- incoming repo webhooks ----------

func (s *Server) handleGitHubEvent(w http.ResponseWriter, r *http.Request) {
	event := strings.TrimSpace(r.Header.Get("X-GitHub-Event"))
	signature := r.Header.Get("X-Hub-Signature-256")
	body, err := io.ReadAll(io.LimitReader(r.Body, 3<<20))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Could not read the GitHub event.")
		return
	}
	if event == "" || len(body) == 0 {
		writeErr(w, http.StatusBadRequest, "Missing GitHub event.")
		return
	}
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil || payload == nil {
		writeErr(w, http.StatusBadRequest, "The GitHub event is not valid JSON.")
		return
	}
	ctx := r.Context()
	if err := s.store.EnsureGitHubSchema(ctx); err != nil {
		writeErr(w, http.StatusInternalServerError, "GitHub events are not available right now.")
		return
	}
	repo := ""
	if rm, ok := payload["repository"].(map[string]any); ok {
		repo = strings.TrimSpace(mapString(rm, "full_name"))
	}
	if repo == "" {
		writeErr(w, http.StatusBadRequest, "The GitHub event has no repository.")
		return
	}
	links, err := s.store.ListGitHubLinksByRepo(ctx, repo)
	if err != nil || len(links) == 0 {
		writeErr(w, http.StatusNotFound, "No board is linked to this repository.")
		return
	}
	// Verify the signature against the webhook secret of the linked board(s).
	verified := []store.GitHubLink{}
	for _, l := range links {
		secret, err := s.decryptSecret(l.WebhookSecretCipher)
		if err != nil {
			continue
		}
		if verifyGitHubSignature(secret, body, signature) {
			verified = append(verified, l)
		}
	}
	if len(verified) == 0 {
		writeErr(w, http.StatusUnauthorized, "Invalid GitHub webhook signature.")
		return
	}
	nowStr := store.FormatTime(s.now())
	if event == "ping" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "pong": true})
		return
	}
	for i := range verified {
		l := &verified[i]
		switch event {
		case "pull_request":
			s.processGitHubPullRequest(ctx, l, payload, nowStr)
		case "push":
			s.processGitHubPush(ctx, l, payload, nowStr)
		}
		_ = s.store.TouchGitHubLink(ctx, l.WorkspaceID, l.BoardID, "last_event_at", nowStr)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// cardTitleOf returns a card's trimmed title.
func githubCardTitle(card map[string]any) string {
	return strings.TrimSpace(cardTitle(card))
}

// githubTextsMatchCard reports whether a card's title or id appears in one of
// the given texts (PR title, branch name, commit message).
func githubTextsMatchCard(card map[string]any, texts []string) bool {
	id := strings.ToLower(strings.TrimSpace(mapString(card, "id")))
	title := strings.ToLower(githubCardTitle(card))
	for _, raw := range texts {
		text := strings.ToLower(raw)
		if text == "" {
			continue
		}
		if len(id) >= 3 && strings.Contains(text, id) {
			return true
		}
		if len([]rune(title)) >= 4 && strings.Contains(text, title) {
			return true
		}
	}
	return false
}

// githubMatchCards returns the ids of cards on the board whose title or id
// appears in any of the texts.
func githubMatchCards(board map[string]any, texts []string) []string {
	cards, order := snapshotBoardCards(board)
	out := []string{}
	for _, id := range order {
		snap := cards[id]
		if archived, _ := snap.card["archived"].(bool); archived {
			continue
		}
		if githubTextsMatchCard(snap.card, texts) {
			out = append(out, id)
		}
	}
	return out
}

func githubListMatches(kind, title string) bool {
	lower := strings.ToLower(strings.TrimSpace(title))
	switch kind {
	case "review":
		return strings.Contains(lower, "review")
	case "done":
		for _, word := range []string{"done", "complete", "completed", "merged", "closed"} {
			if strings.Contains(lower, word) {
				return true
			}
		}
	}
	return false
}

// githubMoveCard moves a card to the review or done list when the board has a
// list that matches. It reports whether the card moved.
func githubMoveCard(board map[string]any, cardID, kind, nowStr string) bool {
	lists, _ := board["lists"].([]any)
	fromIndex, cardIndex := -1, -1
	var card map[string]any
	for li, rawList := range lists {
		list, ok := rawList.(map[string]any)
		if !ok {
			continue
		}
		cards, _ := list["cards"].([]any)
		for ci, rawCard := range cards {
			c, ok := rawCard.(map[string]any)
			if ok && mapString(c, "id") == cardID {
				fromIndex, cardIndex, card = li, ci, c
				break
			}
		}
		if card != nil {
			break
		}
	}
	if card == nil || fromIndex < 0 {
		return false
	}
	// Never move a card back out of a done list on "opened".
	fromList := lists[fromIndex].(map[string]any)
	fromTitle := strings.TrimSpace(mapString(fromList, "title"))
	if kind == "review" && githubListMatches("done", fromTitle) {
		return false
	}
	targetIndex := -1
	for li, rawList := range lists {
		list, ok := rawList.(map[string]any)
		if !ok || li == fromIndex {
			continue
		}
		if archived, _ := list["archived"].(bool); archived {
			continue
		}
		if githubListMatches(kind, mapString(list, "title")) {
			targetIndex = li
			break
		}
	}
	if targetIndex < 0 {
		return false
	}
	sourceList := lists[fromIndex].(map[string]any)
	sourceCards, _ := sourceList["cards"].([]any)
	sourceList["cards"] = append(sourceCards[:cardIndex], sourceCards[cardIndex+1:]...)
	sourceList["sort"] = nil
	targetList := lists[targetIndex].(map[string]any)
	targetCards, _ := targetList["cards"].([]any)
	targetList["cards"] = append(targetCards, card)
	targetList["sort"] = nil
	card["updatedAt"] = nowStr
	return true
}

// githubRecordCards stores a PR or commit link on every matching card.
func (s *Server) githubRecordCards(ctx context.Context, l *store.GitHubLink, board map[string]any, cardIDs []string, kind, ref, title, url, state, nowStr string) {
	for _, cardID := range cardIDs {
		_ = s.store.UpsertGitHubCardLink(ctx, &store.GitHubCardLink{
			WorkspaceID: l.WorkspaceID,
			BoardID:     l.BoardID,
			CardID:      cardID,
			Kind:        kind,
			Ref:         ref,
			Title:       title,
			URL:         url,
			State:       state,
			UpdatedAt:   nowStr,
		})
	}
}

// githubMutateBoard loads the board under the board lock, lets fn change it,
// then saves, broadcasts and emits integration events when something changed.
func (s *Server) githubMutateBoard(ctx context.Context, l *store.GitHubLink, fn func(board, prev map[string]any) bool) {
	s.boardMu.Lock()
	defer s.boardMu.Unlock()
	nowStr := store.FormatTime(s.now())
	rec, err := s.store.GetBoard(ctx, l.BoardID)
	if err != nil || rec.WorkspaceID != l.WorkspaceID {
		return
	}
	var prev, board map[string]any
	if json.Unmarshal([]byte(rec.Data), &prev) != nil || prev == nil {
		return
	}
	if json.Unmarshal([]byte(rec.Data), &board) != nil || board == nil {
		return
	}
	if !fn(board, prev) {
		return
	}
	prevRaw := []byte(rec.Data)
	normalized, newMeta, _, err := normalizeBoardWrite(prevRaw, board, "GitHub", nowStr)
	if err != nil {
		return
	}
	revision, err := s.store.UpdateBoard(ctx, l.BoardID, l.WorkspaceID, string(normalized), "GitHub", nowStr)
	if err != nil {
		return
	}
	s.broadcastBoard(ctx, l.WorkspaceID, newMeta, Event{Type: "board", Data: map[string]any{
		"board":     json.RawMessage(normalized),
		"revision":  revision,
		"updatedBy": "GitHub",
		"updatedAt": nowStr,
	}}, nil)
	s.emitBoardEvents(ctx, l.WorkspaceID, l.BoardID, prev, board, nil, nowStr)
}

// mapIntValue reads a JSON number (float64) or string as an int.
func mapIntValue(m map[string]any, key string) int {
	switch v := m[key].(type) {
	case float64:
		return int(v)
	case int:
		return v
	case json.Number:
		n, _ := v.Int64()
		return int(n)
	case string:
		n := 0
		_, _ = fmt.Sscanf(v, "%d", &n)
		return n
	}
	return 0
}
