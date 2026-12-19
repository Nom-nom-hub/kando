package server

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"kando/internal/updater"
)

type feedStub struct {
	mu     sync.Mutex
	body   []byte
	status int
	hits   int
}

func (f *feedStub) set(body []byte, status int) {
	f.mu.Lock()
	f.body = append([]byte(nil), body...)
	f.status = status
	f.mu.Unlock()
}

func (f *feedStub) hitCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.hits
}

func (f *feedStub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	f.hits++
	status := f.status
	body := append([]byte(nil), f.body...)
	f.mu.Unlock()
	if status == 0 {
		status = http.StatusOK
	}
	if status == http.StatusOK {
		w.Header().Set("Content-Type", "application/json")
	}
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func serverTestFeed(t *testing.T, version, downloadURL string, sha string, size int) []byte {
	t.Helper()
	if sha == "" {
		sha = strings.Repeat("a", 64)
	}
	downloads := map[string]any{}
	for _, platform := range []string{"windows-amd64", "linux-amd64", "darwin-arm64", "darwin-amd64"} {
		ext := ".tar.gz"
		if platform == "windows-amd64" {
			ext = ".zip"
		}
		link := "https://example.com/kando-" + version + "-" + platform + ext
		if downloadURL != "" && platform == "linux-amd64" {
			link = downloadURL
		}
		downloads[platform] = map[string]any{"url": link, "sha256": sha, "size": size}
	}
	doc := map[string]any{
		"schemaVersion": 1,
		"releases": []any{
			map[string]any{
				"version":   version,
				"date":      "2026-12-17",
				"title":     "A calmer board and safer updates",
				"summary":   "Boards look better and Kando can update itself from Admin.",
				"changes":   []any{map[string]any{"heading": "Updates", "items": []any{"Kando can update itself.", "Boards feel calmer."}}},
				"downloads": downloads,
			},
		},
	}
	data, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func newUpdatesEnv(t *testing.T, tweak func(*Config)) (*testEnv, *feedStub) {
	t.Helper()
	dir := t.TempDir()
	clock := &testClock{t: time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)}
	stub := &feedStub{}
	stub.set(serverTestFeed(t, "1.2.0", "", "", 0), http.StatusOK)
	feedSrv := httptest.NewServer(stub)
	t.Cleanup(feedSrv.Close)
	cfg := Config{
		DataDir:          dir,
		Now:              clock.Now,
		Version:          "1.1.0",
		UpdateFeedURL:    feedSrv.URL + "/updates.json",
		UpdateHTTPClient: feedSrv.Client(),
		UpdatePlatform:   "linux-amd64",
	}
	if tweak != nil {
		tweak(&cfg)
	}
	if cfg.UpdateHTTPClient == nil {
		cfg.UpdateHTTPClient = feedSrv.Client()
	}
	s, err := New(cfg)
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	ts := httptest.NewServer(s.Handler())
	env := &testEnv{t: t, srv: s, http: ts, clock: clock, dir: dir}
	t.Cleanup(func() {
		ts.Close()
		_ = s.Close()
	})
	return env, stub
}

func TestUpdateSuppressionLogic(t *testing.T) {
	cases := []struct {
		later, candidate string
		want             bool
	}{
		{"", "1.2.0", false},
		{"1.2.0", "1.2.0", true},
		{"1.2.0", "1.2.1", false},
		{"1.2.0", "1.3.0", false},
		{"1.2.0", "1.10.0", false},
		{"1.9.0", "1.10.0", false},
		{"1.10.0", "1.9.0", true},
		{"1.2.0", "1.1.9", true},
		{"garbage", "1.2.0", false},
		{"1.2.0", "garbage", false},
	}
	for _, tc := range cases {
		if got := updateSuppressed(tc.later, tc.candidate); got != tc.want {
			t.Errorf("updateSuppressed(%q, %q) = %v, want %v", tc.later, tc.candidate, got, tc.want)
		}
	}
}

func TestAdminUpdateEndpointsRequireAdmin(t *testing.T) {
	env, _ := newUpdatesEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	member := env.client()
	member.login("bob@example.com", "password123")
	anon := env.client()

	endpoints := []struct {
		method string
		path   string
		body   any
	}{
		{"GET", "/api/admin/updates", nil},
		{"PUT", "/api/admin/updates/settings", map[string]any{"enabled": false}},
		{"POST", "/api/admin/updates/check", nil},
		{"POST", "/api/admin/updates/later", map[string]string{"version": "1.2.0"}},
		{"POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}},
	}
	for _, ep := range endpoints {
		status, _ := anon.do(ep.method, ep.path, ep.body)
		if status != http.StatusUnauthorized {
			t.Errorf("%s %s without login = %d, want 401", ep.method, ep.path, status)
		}
		status, _ = member.do(ep.method, ep.path, ep.body)
		if status != http.StatusForbidden {
			t.Errorf("%s %s as member = %d, want 403", ep.method, ep.path, status)
		}
	}
	status := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.Hosted || !status.Supported {
		t.Fatalf("self-hosted status flags: %+v", status)
	}
	if status.CurrentVersion != "1.1.0" || status.Platform != "linux-amd64" {
		t.Fatalf("status identity: %+v", status)
	}
	if !strings.HasSuffix(status.FeedURL, "/updates.json") {
		t.Fatalf("feed URL not shown for transparency: %q", status.FeedURL)
	}
	if !status.ChecksEnabled || status.FeedDisabled {
		t.Fatalf("update checks should be on by default: %+v", status)
	}
	if status.Latest != nil || status.Available || status.Dismissed {
		t.Fatalf("fresh status should have no available update: %+v", status)
	}
	if status.History == nil || len(status.History) != 0 {
		t.Fatalf("history should be an empty list: %+v", status.History)
	}
}

func TestUpdatesCheckLaterAndNewerRelease(t *testing.T) {
	env, stub := newUpdatesEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	checked := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if checked.CheckMessage != "" {
		t.Fatalf("check message = %q", checked.CheckMessage)
	}
	if !checked.Available || checked.Latest == nil || checked.Latest.Version != "1.2.0" {
		t.Fatalf("after check: %+v", checked)
	}
	if checked.Latest.Title != "A calmer board and safer updates" || len(checked.Latest.Changes) != 1 || len(checked.Latest.Changes[0].Items) != 2 {
		t.Fatalf("latest release details: %+v", checked.Latest)
	}
	wantChecked := "2026-12-17T09:00:00Z"
	if checked.LastCheckedAt != wantChecked {
		t.Fatalf("last paused = %q, want %q", checked.LastCheckedAt, wantChecked)
	}

	// A failed button check shows a plain message and keeps the earlier release.
	stub.set(nil, http.StatusBadGateway)
	env.clock.Advance(time.Hour)
	failed := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if failed.CheckMessage != "Could not check right now." {
		t.Fatalf("failed check message = %q", failed.CheckMessage)
	}
	if failed.LastCheckedAt != "2026-12-17T10:00:00Z" {
		t.Fatalf("failed check time = %q", failed.LastCheckedAt)
	}
	if failed.Latest == nil || failed.Latest.Version != "1.2.0" {
		t.Fatalf("failed check should keep the earlier feed: %+v", failed.Latest)
	}

	// Later hides 1.2.0 for this admin.
	later := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/later", map[string]string{"version": "1.2.0"}, http.StatusOK))
	if !later.Available || !later.Dismissed {
		t.Fatalf("after Later: %+v", later)
	}
	reloaded := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if !reloaded.Dismissed {
		t.Fatalf("Later did not persist: %+v", reloaded)
	}

	// A newer release appears again.
	stub.set(serverTestFeed(t, "1.3.0", "", "", 0), http.StatusOK)
	newer := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if newer.Latest == nil || newer.Latest.Version != "1.3.0" {
		t.Fatalf("newer release missing: %+v", newer)
	}
	if !newer.Available || newer.Dismissed {
		t.Fatalf("newer release must not stay hidden after Later: %+v", newer)
	}

	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	member := env.client()
	member.login("bob@example.com", "password123")
	member.must("POST", "/api/admin/updates/later", map[string]string{"version": "1.3.0"}, http.StatusForbidden)
	// Later is per admin, so Bob's forbidden attempt did not hide the banner for Alice.
	again := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if again.Dismissed {
		t.Fatalf("Later should be per admin: %+v", again)
	}
}

func TestUpdatesApplyValidationAndFailureHistory(t *testing.T) {
	badArchive := []byte("this archive does not match the checksum")
	downloadSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(badArchive)
	}))
	defer downloadSrv.Close()
	binDir := t.TempDir()
	binaryPath := filepath.Join(binDir, "kando")
	if err := os.WriteFile(binaryPath, []byte("old binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	var order []string
	var orderMu sync.Mutex
	backupCalls := 0
	restartCalls := 0
	backupStarted := make(chan struct{}, 1)
	releaseBackup := make(chan struct{})
	defer func() {
		select {
		case <-releaseBackup:
		default:
			close(releaseBackup)
		}
	}()
	var env *testEnv
	env, stub := newUpdatesEnv(t, func(cfg *Config) {
		cfg.UpdateBinaryPath = binaryPath
		cfg.UpdateBackup = func(ctx context.Context) (string, error) {
			orderMu.Lock()
			backupCalls++
			order = append(order, "backup")
			orderMu.Unlock()
			backupStarted <- struct{}{}
			<-releaseBackup
			return filepath.Join(binDir, "backup-pre-update.json"), nil
		}
		cfg.UpdateRestart = func(plan updater.Plan) {
			restartCalls++
		}
	})
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	// No feed loaded yet: apply is refused before doing anything.
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusConflict)

	// Feed points at an archive whose checksum will not match.
	stub.set(serverTestFeed(t, "1.2.0", downloadSrv.URL+"/kando-1.2.0-linux-amd64.tar.gz", strings.Repeat("0", 64), len(badArchive)), http.StatusOK)
	admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK)
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "9.9.9"}, http.StatusConflict)
	started := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusAccepted))
	if !started.Applying || started.ApplyingVersion != "1.2.0" {
		t.Fatalf("apply response should be applying: %+v", started)
	}
	select {
	case <-backupStarted:
	case <-time.After(2 * time.Second):
		t.Fatal("safety backup did not start")
	}
	// A second apply while the first is preparing is refused.
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusConflict)
	close(releaseBackup)

	deadline := time.Now().Add(5 * time.Second)
	var final updateStatusView
	for time.Now().Before(deadline) {
		final = decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
		if !final.Applying {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if final.Applying {
		t.Fatalf("update did not finish: %+v", final)
	}
	if final.LastResult == nil || final.LastResult.Status != "failed" {
		t.Fatalf("last result = %+v", final.LastResult)
	}
	if !strings.HasPrefix(final.LastResult.Message, "Update failed, Kando is still on 1.1.0:") {
		t.Fatalf("failure message = %q", final.LastResult.Message)
	}
	if !strings.Contains(final.LastResult.Message, "checksum") {
		t.Fatalf("failure reason missing: %q", final.LastResult.Message)
	}
	if len(final.History) != 1 || final.History[0].Status != "failed" {
		t.Fatalf("history = %+v", final.History)
	}
	if backupCalls != 1 {
		t.Fatalf("safety backup calls = %d, want 1", backupCalls)
	}
	if restartCalls != 0 {
		t.Fatalf("restart hook should not run after a failed checksum, got %d", restartCalls)
	}
	if len(order) != 1 || order[0] != "backup" {
		t.Fatalf("backup should run first: %v", order)
	}
	if data, _ := os.ReadFile(binaryPath); string(data) != "old binary" {
		t.Fatalf("binary changed after failed apply: %q", data)
	}
	// Still available so the admin can retry.
	if !final.Available {
		t.Fatalf("update should still be available after a failure: %+v", final)
	}
}

func TestUpdatesStaleFailureHiddenButKeptInHistory(t *testing.T) {
	env, _ := newUpdatesEnv(t, func(cfg *Config) { cfg.Version = "1.2.0" })
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	// A failure for the version that is now installed is not current.
	env.srv.recordUpdateResult(updater.HistoryEntry{
		Version: "1.2.0",
		At:      "2026-12-17T09:00:00Z",
		Status:  "failed",
		Message: "Update failed, Kando is still on 1.1.0: the update download failed with HTTP 404",
	})
	status := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.LastResult != nil {
		t.Fatalf("stale failure should be hidden as current: %+v", status.LastResult)
	}
	if len(status.History) != 1 || status.History[0].Version != "1.2.0" || status.History[0].Status != "failed" {
		t.Fatalf("stale failure must stay in history: %+v", status.History)
	}

	// A failure for a version newer than the running version stays current.
	env.clock.Advance(time.Minute)
	env.srv.recordUpdateResult(updater.HistoryEntry{
		Version: "1.3.0",
		At:      "2026-12-17T09:01:00Z",
		Status:  "failed",
		Message: "Update failed, Kando is still on 1.2.0: the update download failed with HTTP 410",
	})
	status = decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.LastResult == nil || status.LastResult.Version != "1.3.0" {
		t.Fatalf("newer failed version should be current: %+v", status.LastResult)
	}
	if len(status.History) != 2 {
		t.Fatalf("history should keep every entry: %+v", status.History)
	}

	// When the running version passes every failed entry, history still keeps
	// them but no failure is presented as current.
	env.srv.version = "1.4.0"
	status = decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.LastResult != nil {
		t.Fatalf("all failures are older than current: %+v", status.LastResult)
	}
	if len(status.History) != 2 {
		t.Fatalf("history should be unchanged: %+v", status.History)
	}
}

func TestUpdatesCheckClearsFailurePresentation(t *testing.T) {
	env, stub := newUpdatesEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	env.srv.recordUpdateResult(updater.HistoryEntry{
		Version: "1.2.0",
		At:      "2026-12-17T09:00:00Z",
		Status:  "failed",
		Message: "Update failed, Kando is still on 1.1.0: the update download failed with HTTP 404",
	})
	before := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if before.LastResult == nil || before.LastResult.Status != "failed" {
		t.Fatalf("failure should show before the check: %+v", before.LastResult)
	}

	checked := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if checked.LastResult != nil {
		t.Fatalf("successful check should clear the current failure: %+v", checked.LastResult)
	}
	if checked.Latest == nil || checked.Latest.Version != "1.2.0" || !checked.Available {
		t.Fatalf("fresh release should show cleanly: %+v", checked)
	}
	if len(checked.History) != 1 || checked.History[0].Status != "failed" {
		t.Fatalf("history should keep the past failure: %+v", checked.History)
	}

	// The cleared presentation is saved and survives another status read.
	again := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if again.LastResult != nil {
		t.Fatalf("cleared failure came back: %+v", again.LastResult)
	}

	// A new failure is shown again, even for the same version and clock.
	env.srv.recordUpdateResult(updater.HistoryEntry{
		Version: "1.2.0",
		At:      "2026-12-17T09:00:00Z",
		Status:  "failed",
		Message: "Update failed, Kando is still on 1.1.0: the download was interrupted",
	})
	newFailure := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if newFailure.LastResult == nil || newFailure.LastResult.Status != "failed" {
		t.Fatalf("a new failure should show again: %+v", newFailure.LastResult)
	}
	if len(newFailure.History) != 2 {
		t.Fatalf("history should have both failures: %+v", newFailure.History)
	}

	// A newer release also clears the failure presentation.
	env.clock.Advance(time.Hour)
	stub.set(serverTestFeed(t, "1.3.0", "", "", 0), http.StatusOK)
	newer := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if newer.LastResult != nil || newer.Latest == nil || newer.Latest.Version != "1.3.0" {
		t.Fatalf("newer check should clear the failure: %+v", newer)
	}
	if len(newer.History) != 2 {
		t.Fatalf("history should still keep past failures: %+v", newer.History)
	}
}

func serverUpdateArchive(t *testing.T, version string) []byte {
	t.Helper()
	script := "#!/bin/sh\n" +
		"if [ \"$1\" = \"version\" ]; then\n" +
		"  echo \"Kando team server " + version + "\"\n" +
		"  exit 0\n" +
		"fi\n" +
		"exit 1\n"
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	entry := "kando-" + version + "-linux-amd64/kando"
	if err := tw.WriteHeader(&tar.Header{Name: entry, Mode: 0o755, Size: int64(len(script))}); err != nil {
		t.Fatal(err)
	}
	if _, err := tw.Write([]byte(script)); err != nil {
		t.Fatal(err)
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestUpdatesApplyRefreshesMovedDownloadAndRetries(t *testing.T) {
	for _, movedStatus := range []int{http.StatusNotFound, http.StatusGone} {
		t.Run(http.StatusText(movedStatus), func(t *testing.T) {
			archive := serverUpdateArchive(t, "1.2.0")
			sum := sha256.Sum256(archive)
			sha := hex.EncodeToString(sum[:])
			freshURL := ""
			oldHits, freshHits := 0, 0
			var hitsMu sync.Mutex
			downloadSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hitsMu.Lock()
				defer hitsMu.Unlock()
				if r.URL.Path == "/fresh/kando-1.2.0-linux-amd64.tar.gz" {
					freshHits++
					_, _ = w.Write(archive)
					return
				}
				oldHits++
				w.WriteHeader(movedStatus)
			}))
			defer downloadSrv.Close()
			freshURL = downloadSrv.URL + "/fresh/kando-1.2.0-linux-amd64.tar.gz"
			oldURL := downloadSrv.URL + "/old/kando-1.2.0-linux-amd64.tar.gz"

			binDir := t.TempDir()
			binaryPath := filepath.Join(binDir, "kando")
			if err := os.WriteFile(binaryPath, []byte("old binary"), 0o755); err != nil {
				t.Fatal(err)
			}
			restartCalls := 0
			var restartMu sync.Mutex
			env, stub := newUpdatesEnv(t, func(cfg *Config) {
				cfg.UpdateBinaryPath = binaryPath
				cfg.UpdateBackup = func(ctx context.Context) (string, error) {
					return filepath.Join(binDir, "backup.json"), nil
				}
				cfg.UpdateRestart = func(plan updater.Plan) {
					restartMu.Lock()
					restartCalls++
					restartMu.Unlock()
				}
			})
			admin := env.client()
			admin.signup("alice@example.com", "Alice Admin")

			// The stored release points at the old URL and a dummy checksum.
			stub.set(serverTestFeed(t, "1.2.0", oldURL, strings.Repeat("0", 64), 0), http.StatusOK)
			admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK)
			// The fresh feed now lists the same version with a moved archive.
			stub.set(serverTestFeed(t, "1.2.0", freshURL, sha, len(archive)), http.StatusOK)
			feedBefore := stub.hitCount()
			admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusAccepted)

			deadline := time.Now().Add(5 * time.Second)
			gotRestarts := 0
			for time.Now().Before(deadline) {
				restartMu.Lock()
				gotRestarts = restartCalls
				restartMu.Unlock()
				if gotRestarts > 0 {
					break
				}
				time.Sleep(15 * time.Millisecond)
			}
			final := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
			hitsMu.Lock()
			gotOld, gotFresh := oldHits, freshHits
			hitsMu.Unlock()
			if gotOld != 1 || gotFresh != 1 {
				t.Fatalf("download attempts old=%d fresh=%d, want 1 and 1", gotOld, gotFresh)
			}
			if gotRestarts != 1 {
				t.Fatalf("restart calls = %d, want 1 after retry; last result = %+v", gotRestarts, final.LastResult)
			}
			if final.LastResult != nil {
				t.Fatalf("unexpected failure after successful retry: %+v", final.LastResult)
			}
			if feedDelta := stub.hitCount() - feedBefore; feedDelta < 1 {
				t.Fatalf("feed was not refetched during apply (delta %d)", feedDelta)
			}
			fresh := env.srv.loadLatestRelease(context.Background())
			if fresh == nil || fresh.Downloads["linux-amd64"].URL != freshURL {
				t.Fatalf("fresh release data was not saved: %+v", fresh)
			}
			planData, err := os.ReadFile(updater.PlanPath(binaryPath))
			if err != nil || !strings.Contains(string(planData), "\"version\": \"1.2.0\"") {
				t.Fatalf("restart plan missing after retry: %v %s", err, planData)
			}
		})
	}
}

func TestUpdatesApplyMovedDownloadRetryFailureIsRecorded(t *testing.T) {
	archive := serverUpdateArchive(t, "1.2.0")
	sum := sha256.Sum256(archive)
	sha := hex.EncodeToString(sum[:])
	oldHits, freshHits := 0, 0
	var hitsMu sync.Mutex
	downloadSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hitsMu.Lock()
		defer hitsMu.Unlock()
		if strings.Contains(r.URL.Path, "/fresh/") {
			freshHits++
		} else {
			oldHits++
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer downloadSrv.Close()
	oldURL := downloadSrv.URL + "/old/kando-1.2.0-linux-amd64.tar.gz"
	freshURL := downloadSrv.URL + "/fresh/kando-1.2.0-linux-amd64.tar.gz"
	binDir := t.TempDir()
	binaryPath := filepath.Join(binDir, "kando")
	if err := os.WriteFile(binaryPath, []byte("old binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	restartCalls := 0
	env, stub := newUpdatesEnv(t, func(cfg *Config) {
		cfg.UpdateBinaryPath = binaryPath
		cfg.UpdateBackup = func(ctx context.Context) (string, error) {
			return filepath.Join(binDir, "backup.json"), nil
		}
		cfg.UpdateRestart = func(plan updater.Plan) { restartCalls++ }
	})
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	stub.set(serverTestFeed(t, "1.2.0", oldURL, strings.Repeat("0", 64), 0), http.StatusOK)
	admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK)
	stub.set(serverTestFeed(t, "1.2.0", freshURL, sha, len(archive)), http.StatusOK)
	feedBefore := stub.hitCount()
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusAccepted)

	deadline := time.Now().Add(5 * time.Second)
	var final updateStatusView
	for time.Now().Before(deadline) {
		final = decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
		if !final.Applying {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}
	if final.Applying {
		t.Fatalf("update did not finish: %+v", final)
	}
	hitsMu.Lock()
	gotOld, gotFresh := oldHits, freshHits
	hitsMu.Unlock()
	if gotOld != 1 || gotFresh != 1 {
		t.Fatalf("download attempts old=%d fresh=%d, want 1 and 1", gotOld, gotFresh)
	}
	if feedDelta := stub.hitCount() - feedBefore; feedDelta < 1 {
		t.Fatalf("feed was not refetched during apply (delta %d)", feedDelta)
	}
	if restartCalls != 0 {
		t.Fatalf("restart calls = %d, want 0", restartCalls)
	}
	if final.LastResult == nil || final.LastResult.Status != "failed" || !strings.Contains(final.LastResult.Message, "HTTP 404") {
		t.Fatalf("failure after retry was not recorded: %+v", final.LastResult)
	}
	if len(final.History) != 1 {
		t.Fatalf("history = %+v", final.History)
	}
}

func TestHostedUpdatesAreDisabled(t *testing.T) {
	env := hostedTestEnv(t, func(cfg *Config) {
		cfg.Version = "1.1.0"
		cfg.UpdateRestart = func(plan updater.Plan) {}
		cfg.UpdateBackup = func(ctx context.Context) (string, error) { return "", nil }
	})
	admin := env.client()
	hostedSignup(t, admin, "alice@acme.test", "Alice", "Acme Team")

	status := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if !status.Hosted || status.Supported || status.ChecksEnabled || status.Available || status.FeedURL != "" || status.Latest != nil {
		t.Fatalf("hosted status should have updates disabled: %+v", status)
	}
	if status.History == nil || len(status.History) != 0 {
		t.Fatalf("hosted history = %+v", status.History)
	}
	admin.must("PUT", "/api/admin/updates/settings", map[string]any{"enabled": false}, http.StatusForbidden)
	admin.must("POST", "/api/admin/updates/check", nil, http.StatusForbidden)
	admin.must("POST", "/api/admin/updates/later", map[string]string{"version": "1.2.0"}, http.StatusForbidden)
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusForbidden)
}

func TestUpdatesCustomFeedFromEnv(t *testing.T) {
	body := serverTestFeed(t, "2.5.0", "", "", 0)
	hits := 0
	var mu sync.Mutex
	custom := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		hits++
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}))
	defer custom.Close()
	customURL := custom.URL + "/fork/updates.json"
	t.Setenv("KANDO_UPDATE_FEED", customURL)
	env, _ := newUpdatesEnv(t, func(cfg *Config) {
		cfg.UpdateFeedURL = ""
		cfg.UpdateHTTPClient = custom.Client()
	})
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	before := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if before.FeedURL != customURL || !before.ChecksEnabled {
		t.Fatalf("custom feed URL should be shown and enabled: %+v", before)
	}
	checked := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	mu.Lock()
	gotHits := hits
	mu.Unlock()
	if gotHits != 1 {
		t.Fatalf("custom feed hits = %d, want 1", gotHits)
	}
	if checked.Latest == nil || checked.Latest.Version != "2.5.0" || !checked.Available {
		t.Fatalf("custom feed release was not used: %+v", checked)
	}
}

func TestUpdatesDefaultFeedUnchanged(t *testing.T) {
	t.Setenv("KANDO_UPDATE_FEED", "")
	env, _ := newUpdatesEnv(t, func(cfg *Config) { cfg.UpdateFeedURL = "" })
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	status := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.FeedURL != updater.DefaultFeedURL || updater.DefaultFeedURL != "https://nom-nom-hub.github.io/kando-landing/updates.json" {
		t.Fatalf("default feed URL = %q", status.FeedURL)
	}
	if !status.ChecksEnabled || status.FeedDisabled || !status.Supported {
		t.Fatalf("default self-hosted update state changed: %+v", status)
	}
}

func TestUpdatesFeedEnvOffDisablesChecksCompletely(t *testing.T) {
	t.Setenv("KANDO_UPDATE_FEED", "off")
	env, stub := newUpdatesEnv(t, func(cfg *Config) { cfg.UpdateFeedURL = "" })
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	status := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if status.Supported || status.ChecksEnabled || !status.FeedDisabled || status.FeedURL != "" {
		t.Fatalf("KANDO_UPDATE_FEED=off status wrong: %+v", status)
	}
	if status.Latest != nil || status.Available {
		t.Fatalf("off feed must show no release: %+v", status)
	}
	// Manual check returns a plain message and makes no feed request.
	checked := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if stub.hitCount() != 0 {
		t.Fatalf("off feed made %d requests, want 0", stub.hitCount())
	}
	if checked.Latest != nil || checked.Available || checked.CheckMessage != errUpdateFeedDisabled.Error() {
		t.Fatalf("off feed check response wrong: %+v", checked)
	}
	// The Admin toggle cannot turn checks back on while the env disables them.
	admin.must("PUT", "/api/admin/updates/settings", map[string]any{"enabled": true}, http.StatusConflict)
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusConflict)
	if err := env.srv.checkForUpdates(context.Background()); err == nil || stub.hitCount() != 0 {
		t.Fatalf("background check should be off: err=%v hits=%d", err, stub.hitCount())
	}
}

func TestUpdatesToggleOffStopsChecksAndHidesNotice(t *testing.T) {
	env, stub := newUpdatesEnv(t, func(cfg *Config) { cfg.UpdateCheckInterval = 25 * time.Millisecond })
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")

	// First check stores a newer release and shows it.
	first := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if !first.ChecksEnabled || first.Latest == nil || !first.Available {
		t.Fatalf("default enabled check should find a release: %+v", first)
	}

	// Start the background loop, then switch the toggle off.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go env.srv.runUpdateLoop(ctx)
	// Wait for the startup background check to hit the feed.
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) && stub.hitCount() == 0 {
		time.Sleep(10 * time.Millisecond)
	}
	if stub.hitCount() == 0 {
		t.Fatal("background check did not run while enabled")
	}

	off := decode[updateStatusView](t, admin.must("PUT", "/api/admin/updates/settings", map[string]any{"enabled": false}, http.StatusOK))
	if off.ChecksEnabled || off.Latest != nil || off.Available || off.Dismissed || off.LastResult != nil {
		t.Fatalf("toggle off should hide every update notice: %+v", off)
	}
	hitsAfterOff := stub.hitCount()
	// Manual check makes no request and returns a plain message.
	manual := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if manual.CheckMessage != errUpdateChecksOff.Error() || manual.Latest != nil || manual.Available {
		t.Fatalf("manual check while off wrong: %+v", manual)
	}
	// Let several background timer ticks pass; none may touch the feed.
	time.Sleep(180 * time.Millisecond)
	if stub.hitCount() != hitsAfterOff {
		t.Fatalf("feed requests while off = %d, want %d", stub.hitCount(), hitsAfterOff)
	}
	// Apply is refused while checks are off.
	admin.must("POST", "/api/admin/updates/apply", map[string]string{"version": "1.2.0"}, http.StatusConflict)

	// A fresh status read stays hidden and the saved setting survives.
	reloaded := decode[updateStatusView](t, admin.must("GET", "/api/admin/updates", nil, http.StatusOK))
	if reloaded.ChecksEnabled || reloaded.Latest != nil || reloaded.Available || len(reloaded.History) != 0 {
		t.Fatalf("saved off setting did not persist: %+v", reloaded)
	}

	// Turning it back on restores checks and the stored release notice.
	on := decode[updateStatusView](t, admin.must("PUT", "/api/admin/updates/settings", map[string]any{"enabled": true}, http.StatusOK))
	if !on.ChecksEnabled || on.Latest == nil || on.Latest.Version != "1.2.0" || !on.Available {
		t.Fatalf("toggle on should restore checks and notice: %+v", on)
	}
	before := stub.hitCount()
	checked := decode[updateStatusView](t, admin.must("POST", "/api/admin/updates/check", nil, http.StatusOK))
	if stub.hitCount() <= before || checked.Latest == nil {
		t.Fatalf("check should work again when on: hits=%d status=%+v", stub.hitCount(), checked)
	}
}
