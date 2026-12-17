package updater

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func downloadSuffix(platform string) string {
	if strings.HasPrefix(platform, "windows") {
		return ".zip"
	}
	return ".tar.gz"
}

func releaseDoc(version string) map[string]any {
	downloads := map[string]any{}
	for _, platform := range RequiredPlatforms {
		downloads[platform] = map[string]any{
			"url":    "https://example.com/kando-" + version + "-" + platform + downloadSuffix(platform),
			"sha256": strings.Repeat("a", 64),
			"size":   float64(1234),
		}
	}
	return map[string]any{
		"version":   version,
		"date":      "2026-12-17",
		"title":     "Kando " + version,
		"summary":   "A calmer board and safer updates.",
		"changes":   []any{"One honest change."},
		"downloads": downloads,
	}
}

func feedBytes(t *testing.T, releases ...any) []byte {
	t.Helper()
	data, err := json.Marshal(map[string]any{"schemaVersion": 1, "releases": releases})
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestParseFeedSortsAndReadsGroupedChanges(t *testing.T) {
	older := releaseDoc("1.1.1")
	newer := releaseDoc("1.2.0")
	newer["changes"] = []any{
		map[string]any{"heading": "Boards", "items": []any{"Colored list panels.", "Audio and video cards play inline."}},
		"Kando can update itself from Admin.",
	}
	feed, err := ParseFeed(feedBytes(t, older, newer))
	if err != nil {
		t.Fatalf("ParseFeed: %v", err)
	}
	if len(feed.Releases) != 2 || feed.Releases[0].Version != "1.2.0" || feed.Releases[1].Version != "1.1.1" {
		t.Fatalf("releases not sorted newest first: %+v", feed.Releases)
	}
	latest := feed.Latest()
	if latest == nil || latest.Version != "1.2.0" {
		t.Fatalf("latest = %+v", latest)
	}
	if len(latest.Changes) != 2 {
		t.Fatalf("changes = %+v", latest.Changes)
	}
	if latest.Changes[0].Heading != "Boards" || len(latest.Changes[0].Items) != 2 {
		t.Fatalf("grouped changes not parsed: %+v", latest.Changes[0])
	}
	if latest.Changes[1].Heading != "" || latest.Changes[1].Items[0] != "Kando can update itself from Admin." {
		t.Fatalf("plain change not parsed: %+v", latest.Changes[1])
	}
	if len(latest.Downloads) != 4 {
		t.Fatalf("downloads = %+v", latest.Downloads)
	}
}

func TestParseFeedRejectsBadDocuments(t *testing.T) {
	bad := func(name string, build func() []byte) {
		t.Run(name, func(t *testing.T) {
			if _, err := ParseFeed(build()); err == nil {
				t.Fatalf("expected an error")
			}
		})
	}
	bad("not json", func() []byte { return []byte("{") })
	bad("schema version", func() []byte {
		return []byte(`{"schemaVersion":2,"releases":[]}`)
	})
	bad("bad version", func() []byte {
		rel := releaseDoc("not-a-version")
		return feedBytes(t, rel)
	})
	bad("duplicate version", func() []byte {
		return feedBytes(t, releaseDoc("1.2.0"), releaseDoc("1.2.0"))
	})
	bad("missing title", func() []byte {
		rel := releaseDoc("1.2.0")
		rel["title"] = "  "
		return feedBytes(t, rel)
	})
	bad("missing summary", func() []byte {
		rel := releaseDoc("1.2.0")
		delete(rel, "summary")
		return feedBytes(t, rel)
	})
	bad("missing date", func() []byte {
		rel := releaseDoc("1.2.0")
		rel["date"] = "17/12/2026"
		return feedBytes(t, rel)
	})
	bad("missing changes", func() []byte {
		rel := releaseDoc("1.2.0")
		rel["changes"] = []any{}
		return feedBytes(t, rel)
	})
	bad("empty change sentence", func() []byte {
		rel := releaseDoc("1.2.0")
		rel["changes"] = []any{"Fine.", "  "}
		return feedBytes(t, rel)
	})
	bad("missing platform download", func() []byte {
		rel := releaseDoc("1.2.0")
		downloads := rel["downloads"].(map[string]any)
		delete(downloads, "darwin-arm64")
		return feedBytes(t, rel)
	})
	bad("bad checksum", func() []byte {
		rel := releaseDoc("1.2.0")
		downloads := rel["downloads"].(map[string]any)
		downloads["linux-amd64"].(map[string]any)["sha256"] = "abc123"
		return feedBytes(t, rel)
	})
	bad("bad download url", func() []byte {
		rel := releaseDoc("1.2.0")
		downloads := rel["downloads"].(map[string]any)
		downloads["linux-amd64"].(map[string]any)["url"] = "ftp://example.com/kando.tar.gz"
		return feedBytes(t, rel)
	})
	bad("bad migration name", func() []byte {
		rel := releaseDoc("1.2.0")
		rel["migrations"] = []any{"../escape"}
		return feedBytes(t, rel)
	})
}

func TestSemverComparison(t *testing.T) {
	cases := []struct {
		a, b string
		want int
	}{
		{"1.2.0", "1.2.0", 0},
		{"1.2.0", "v1.2.0", 0},
		{"1.10.0", "1.9.0", 1},
		{"1.9.0", "1.10.0", -1},
		{"2.0.0", "1.99.99", 1},
		{"1.2.1", "1.2.0", 1},
		{"1.2.0-rc.1", "1.2.0", -1},
		{"1.2.0", "1.2.0-rc.1", 1},
		{"1.2.0-beta.2", "1.2.0-beta.11", -1},
		{"1.2.0-alpha", "1.2.0-alpha.1", -1},
		{"1.2.0-alpha", "1.2.0-beta", -1},
		{"1.2.0+build.1", "1.2.0+build.2", 0},
	}
	for _, tc := range cases {
		got, err := CompareVersions(tc.a, tc.b)
		if err != nil {
			t.Fatalf("CompareVersions(%q, %q): %v", tc.a, tc.b, err)
		}
		if got != tc.want {
			t.Errorf("CompareVersions(%q, %q) = %d, want %d", tc.a, tc.b, got, tc.want)
		}
	}
	for _, bad := range []string{"", "1.2", "01.2.0", "1.2.x", "1.2.0-", "1.2.0+", "1.2.0-01"} {
		if _, err := ParseVersion(bad); err == nil {
			t.Errorf("ParseVersion(%q) succeeded, want error", bad)
		}
	}
	normalized, err := NormalizeVersion(" v1.2.0 ")
	if err != nil || normalized != "1.2.0" {
		t.Fatalf("NormalizeVersion = %q, %v", normalized, err)
	}
}

func TestIsNewer(t *testing.T) {
	if !IsNewer("1.1.0", "1.2.0") {
		t.Error("1.2.0 should be newer than 1.1.0")
	}
	if IsNewer("1.2.0", "1.2.0") {
		t.Error("same version is not newer")
	}
	if IsNewer("1.2.0", "1.1.0") {
		t.Error("older candidate is not newer")
	}
	if !IsNewer("1.9.0", "1.10.0") {
		t.Error("1.10.0 should be newer than 1.9.0")
	}
	if !IsNewer("dev", "1.2.0") {
		t.Error("a non-semver current build should still allow updates")
	}
	if IsNewer("1.1.0", "garbage") {
		t.Error("invalid candidate must never be newer")
	}
}

func TestFetchFeedUsesPlainGET(t *testing.T) {
	var gotMethod, gotPath, gotQuery, gotAuth, gotCookie string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod = r.Method
		gotPath = r.URL.Path
		gotQuery = r.URL.RawQuery
		gotAuth = r.Header.Get("Authorization")
		gotCookie = r.Header.Get("Cookie")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(feedBytes(t, releaseDoc("1.2.0")))
	}))
	defer srv.Close()
	feed, err := FetchFeed(context.Background(), srv.Client(), srv.URL+"/updates.json")
	if err != nil {
		t.Fatalf("FetchFeed: %v", err)
	}
	if feed.Latest().Version != "1.2.0" {
		t.Fatalf("latest = %+v", feed.Latest())
	}
	if gotMethod != http.MethodGet || gotPath != "/updates.json" || gotQuery != "" {
		t.Fatalf("request = %s %s?%s", gotMethod, gotPath, gotQuery)
	}
	if gotAuth != "" || gotCookie != "" {
		t.Fatalf("unexpected identifying headers: auth=%q cookie=%q", gotAuth, gotCookie)
	}
	if _, err := FetchFeed(context.Background(), srv.Client(), "not a url"); err == nil {
		t.Fatal("expected invalid URL error")
	}
	fail := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer fail.Close()
	if _, err := FetchFeed(context.Background(), fail.Client(), fail.URL); err == nil {
		t.Fatal("expected HTTP error")
	}
}

func TestDownloadAndVerifyChecksum(t *testing.T) {
	payload := []byte("kando release archive bytes")
	sum := sha256.Sum256(payload)
	checksum := hex.EncodeToString(sum[:])
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(payload)
	}))
	defer srv.Close()
	dir := t.TempDir()
	download := Download{URL: srv.URL + "/kando.tar.gz", SHA256: checksum, Size: int64(len(payload))}
	dest := filepath.Join(dir, "kando.tar.gz")
	if err := DownloadAndVerify(context.Background(), srv.Client(), download, dest); err != nil {
		t.Fatalf("good download failed: %v", err)
	}
	if err := VerifyFileSHA256(dest, checksum); err != nil {
		t.Fatalf("VerifyFileSHA256: %v", err)
	}
	if err := VerifyFileSHA256(dest, strings.Repeat("0", 64)); err == nil {
		t.Fatal("VerifyFileSHA256 accepted a bad checksum")
	}
	badSum := download
	badSum.SHA256 = strings.Repeat("0", 64)
	if err := DownloadAndVerify(context.Background(), srv.Client(), badSum, filepath.Join(dir, "bad.tar.gz")); err == nil || !strings.Contains(err.Error(), "checksum") {
		t.Fatalf("bad checksum error = %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "bad.tar.gz")); !os.IsNotExist(err) {
		t.Fatalf("bad download was not removed")
	}
	badSize := download
	badSize.Size = int64(len(payload) + 10)
	if err := DownloadAndVerify(context.Background(), srv.Client(), badSize, filepath.Join(dir, "size.tar.gz")); err == nil || !strings.Contains(err.Error(), "size") {
		t.Fatalf("bad size error = %v", err)
	}
}

func buildTarGz(t *testing.T, entries map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	for name, content := range entries {
		header := &tar.Header{
			Name: name,
			Mode: 0o755,
			Size: int64(len(content)),
		}
		if err := tw.WriteHeader(header); err != nil {
			t.Fatal(err)
		}
		if _, err := tw.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func buildZip(t *testing.T, entries map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range entries {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func fakeKandoScript(version string, markerPath string) string {
	return "#!/bin/sh\n" +
		"if [ \"$1\" = \"version\" ]; then\n" +
		"  echo \"Kando team server " + version + "\"\n" +
		"  exit 0\n" +
		"fi\n" +
		"if [ \"$1\" = \"migrate\" ]; then\n" +
		"  mkdir -p \"$(dirname \"" + markerPath + "\")\"\n" +
		"  echo \"migrated $3\" >> \"" + markerPath + "\"\n" +
		"  exit 0\n" +
		"fi\n" +
		"exit 1\n"
}

func serveArchive(t *testing.T, archive []byte, name string) (*httptest.Server, Download) {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(archive)
	}))
	t.Cleanup(srv.Close)
	sum := sha256.Sum256(archive)
	return srv, Download{
		URL:    srv.URL + "/" + name,
		SHA256: hex.EncodeToString(sum[:]),
		Size:   int64(len(archive)),
	}
}

func TestStageUpdateWithFakeBinaryAndMigration(t *testing.T) {
	dir := t.TempDir()
	binaryPath := filepath.Join(dir, "kando")
	if err := os.WriteFile(binaryPath, []byte("old binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	dataDir := filepath.Join(dir, "data")
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(dir, "migration-marker.txt")
	script := fakeKandoScript("1.2.0", marker)
	archive := buildTarGz(t, map[string]string{
		"kando-1.2.0-linux-amd64/kando":  script,
		"kando-1.2.0-linux-amd64/README": "notes",
	})
	srv, download := serveArchive(t, archive, "kando-1.2.0-linux-amd64.tar.gz")
	release := Release{
		Version:    "1.2.0",
		Title:      "A richer board",
		Changes:    Changes{{Items: []string{"One change."}}},
		Migrations: []string{"migrate"},
	}
	plan, err := StageUpdate(context.Background(), StageOptions{
		Release:    release,
		Download:   download,
		Platform:   "linux-amd64",
		BinaryPath: binaryPath,
		DataDir:    dataDir,
		Client:     srv.Client(),
	})
	if err != nil {
		t.Fatalf("StageUpdate: %v", err)
	}
	if plan.Version != "1.2.0" || plan.OldVersion != "" || plan.BinaryPath != binaryPath {
		t.Fatalf("unexpected plan: %+v", plan)
	}
	if filepath.Dir(plan.StagedBinary) != filepath.Join(dir, ".kando-update-1.2.0") {
		t.Fatalf("staging folder should be next to the binary: %s", plan.StagedBinary)
	}
	if data, err := os.ReadFile(plan.StagedBinary); err != nil || string(data) != script {
		t.Fatalf("staged binary mismatch: %v", err)
	}
	if data, err := os.ReadFile(binaryPath); err != nil || string(data) != "old binary" {
		t.Fatalf("old binary was changed during staging: %v", err)
	}
	markerData, err := os.ReadFile(marker)
	if err != nil || !strings.Contains(string(markerData), "migrated "+dataDir) {
		t.Fatalf("migration did not run: %q, %v", markerData, err)
	}
	if err := VerifyBinaryVersion(context.Background(), plan.StagedBinary, "1.2.0"); err != nil {
		t.Fatalf("VerifyBinaryVersion: %v", err)
	}
	if err := VerifyBinaryVersion(context.Background(), plan.StagedBinary, "1.3.0"); err == nil {
		t.Fatal("VerifyBinaryVersion accepted the wrong version")
	}
	CleanupStaging(plan.StagedBinary)
	if _, err := os.Stat(filepath.Join(dir, ".kando-update-1.2.0")); !os.IsNotExist(err) {
		t.Fatalf("staging folder was not cleaned up")
	}
}

func TestStageUpdateFailures(t *testing.T) {
	dir := t.TempDir()
	binaryPath := filepath.Join(dir, "kando")
	if err := os.WriteFile(binaryPath, []byte("old binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	dataDir := filepath.Join(dir, "data")
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	assertStagingCleaned := func(t *testing.T) {
		t.Helper()
		matches, _ := filepath.Glob(filepath.Join(dir, ".kando-update-*"))
		if len(matches) != 0 {
			t.Fatalf("staging folder left behind: %v", matches)
		}
		if data, _ := os.ReadFile(binaryPath); string(data) != "old binary" {
			t.Fatalf("old binary changed")
		}
	}

	t.Run("checksum mismatch", func(t *testing.T) {
		script := fakeKandoScript("1.2.0", filepath.Join(dir, "unused"))
		archive := buildTarGz(t, map[string]string{"kando": script})
		srv, download := serveArchive(t, archive, "kando-linux-amd64.tar.gz")
		download.SHA256 = strings.Repeat("0", 64)
		_, err := StageUpdate(context.Background(), StageOptions{
			Release: Release{Version: "1.2.0"}, Download: download, Platform: "linux-amd64",
			BinaryPath: binaryPath, DataDir: dataDir, Client: srv.Client(),
		})
		if err == nil || !strings.Contains(err.Error(), "checksum") {
			t.Fatalf("err = %v", err)
		}
		assertStagingCleaned(t)
	})

	t.Run("wrong binary version", func(t *testing.T) {
		script := fakeKandoScript("9.9.9", filepath.Join(dir, "unused"))
		archive := buildTarGz(t, map[string]string{"kando": script})
		srv, download := serveArchive(t, archive, "kando-linux-amd64.tar.gz")
		_, err := StageUpdate(context.Background(), StageOptions{
			Release: Release{Version: "1.2.0"}, Download: download, Platform: "linux-amd64",
			BinaryPath: binaryPath, DataDir: dataDir, Client: srv.Client(),
		})
		if err == nil || !strings.Contains(err.Error(), "instead of") {
			t.Fatalf("err = %v", err)
		}
		assertStagingCleaned(t)
	})

	t.Run("unsupported migration", func(t *testing.T) {
		marker := filepath.Join(dir, "unused-marker")
		script := fakeKandoScript("1.2.0", marker)
		archive := buildTarGz(t, map[string]string{"kando": script})
		srv, download := serveArchive(t, archive, "kando-linux-amd64.tar.gz")
		_, err := StageUpdate(context.Background(), StageOptions{
			Release:  Release{Version: "1.2.0", Migrations: []string{"drop-everything"}},
			Download: download, Platform: "linux-amd64", BinaryPath: binaryPath, DataDir: dataDir, Client: srv.Client(),
		})
		if err == nil || !strings.Contains(err.Error(), "unsupported migration") {
			t.Fatalf("err = %v", err)
		}
		assertStagingCleaned(t)
	})
}

func TestStageUpdateWindowsZip(t *testing.T) {
	dir := t.TempDir()
	binaryPath := filepath.Join(dir, "kando")
	if err := os.WriteFile(binaryPath, []byte("old"), 0o755); err != nil {
		t.Fatal(err)
	}
	dataDir := filepath.Join(dir, "data")
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		t.Fatal(err)
	}
	script := fakeKandoScript("1.2.0", filepath.Join(dir, "marker"))
	archive := buildZip(t, map[string]string{"kando.exe": script, "README.txt": "notes"})
	srv, download := serveArchive(t, archive, "kando-1.2.0-windows-amd64.zip")
	plan, err := StageUpdate(context.Background(), StageOptions{
		Release: Release{Version: "1.2.0"}, Download: download, Platform: "windows-amd64",
		BinaryPath: binaryPath, DataDir: dataDir, Client: srv.Client(),
	})
	if err != nil {
		t.Fatalf("StageUpdate zip: %v", err)
	}
	if filepath.Base(plan.StagedBinary) != "kando.exe" {
		t.Fatalf("staged binary = %s", plan.StagedBinary)
	}
	if data, _ := os.ReadFile(plan.StagedBinary); string(data) != script {
		t.Fatal("zip binary content mismatch")
	}
}

type fakeProcess struct {
	killed bool
	waited bool
}

func (p *fakeProcess) Kill() error {
	p.killed = true
	return nil
}

func (p *fakeProcess) Wait() error {
	p.waited = true
	return nil
}

func TestSwapAndRestartGoodUpdate(t *testing.T) {
	dir := t.TempDir()
	binaryPath := filepath.Join(dir, "kando")
	stageDir := filepath.Join(dir, ".kando-update-1.2.0")
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		t.Fatal(err)
	}
	stagedPath := filepath.Join(stageDir, "kando")
	rollbackPath := binaryPath + ".rollback"
	if err := os.WriteFile(binaryPath, []byte("old-binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stagedPath, []byte("new-binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	plan := Plan{
		Version: "1.2.0", OldVersion: "1.1.0", Title: "Richer board",
		BinaryPath: binaryPath, StagedBinary: stagedPath, RollbackPath: rollbackPath,
		DataDir: filepath.Join(dir, "data"), HealthURL: "http://127.0.0.1:1/api/health",
		BackupPath: filepath.Join(dir, "backup.json"),
	}
	var launchedWith []string
	var healthyVersions []string
	var recorded []HistoryEntry
	proc := &fakeProcess{}
	entry := SwapAndRestart(plan, RestartHooks{
		Launch: func(path string) (Process, error) {
			data, err := os.ReadFile(path)
			if err != nil {
				return nil, err
			}
			launchedWith = append(launchedWith, string(data))
			return proc, nil
		},
		WaitHealthy: func(ctx context.Context, healthURL, want string, p Process) error {
			healthyVersions = append(healthyVersions, want)
			return nil
		},
		Record: func(e HistoryEntry) error {
			recorded = append(recorded, e)
			return nil
		},
		Now: func() time.Time { return time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC) },
	})
	if entry.Status != "success" || entry.Message != "Updated to Kando 1.2.0." {
		t.Fatalf("entry = %+v", entry)
	}
	if len(recorded) != 1 || recorded[0].Status != "success" {
		t.Fatalf("recorded = %+v", recorded)
	}
	if len(launchedWith) != 1 || launchedWith[0] != "new-binary" {
		t.Fatalf("launched = %v", launchedWith)
	}
	if len(healthyVersions) != 1 || healthyVersions[0] != "1.2.0" {
		t.Fatalf("healthy versions = %v", healthyVersions)
	}
	if data, _ := os.ReadFile(binaryPath); string(data) != "new-binary" {
		t.Fatalf("binary after update = %q", data)
	}
	if data, _ := os.ReadFile(rollbackPath); string(data) != "old-binary" {
		t.Fatalf("rollback file = %q", data)
	}
	if _, err := os.Stat(stageDir); !os.IsNotExist(err) {
		t.Fatalf("staging folder should be removed after success")
	}
	if proc.killed {
		t.Fatal("new process should not be killed on success")
	}
}

func TestSwapAndRestartFailedUpdateRollsBack(t *testing.T) {
	dir := t.TempDir()
	binaryPath := filepath.Join(dir, "kando")
	stageDir := filepath.Join(dir, ".kando-update-1.2.0")
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		t.Fatal(err)
	}
	stagedPath := filepath.Join(stageDir, "kando")
	rollbackPath := binaryPath + ".rollback"
	if err := os.WriteFile(binaryPath, []byte("old-binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(stagedPath, []byte("new-binary"), 0o755); err != nil {
		t.Fatal(err)
	}
	plan := Plan{
		Version: "1.2.0", OldVersion: "1.1.0", Title: "Richer board",
		BinaryPath: binaryPath, StagedBinary: stagedPath, RollbackPath: rollbackPath,
		DataDir: filepath.Join(dir, "data"), HealthURL: "http://127.0.0.1:1/api/health",
	}
	var launchedWith []string
	var healthyVersions []string
	var recorded []HistoryEntry
	newProc := &fakeProcess{}
	oldProc := &fakeProcess{}
	SwapAndRestart(plan, RestartHooks{
		Launch: func(path string) (Process, error) {
			data, err := os.ReadFile(path)
			if err != nil {
				return nil, err
			}
			content := string(data)
			launchedWith = append(launchedWith, content)
			if content == "new-binary" {
				return newProc, nil
			}
			return oldProc, nil
		},
		WaitHealthy: func(ctx context.Context, healthURL, want string, p Process) error {
			healthyVersions = append(healthyVersions, want)
			if want == "1.2.0" {
				return errors.New("health check timed out")
			}
			return nil
		},
		Record: func(e HistoryEntry) error {
			recorded = append(recorded, e)
			return nil
		},
		Now: func() time.Time { return time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC) },
	})
	if len(recorded) != 1 {
		t.Fatalf("recorded = %+v", recorded)
	}
	entry := recorded[0]
	if entry.Status != "failed" {
		t.Fatalf("status = %s", entry.Status)
	}
	if !strings.HasPrefix(entry.Message, "Update failed, Kando is still on 1.1.0:") || !strings.Contains(entry.Message, "health check timed out") {
		t.Fatalf("message = %q", entry.Message)
	}
	if len(launchedWith) != 2 || launchedWith[0] != "new-binary" || launchedWith[1] != "old-binary" {
		t.Fatalf("launched = %v", launchedWith)
	}
	if len(healthyVersions) != 2 || healthyVersions[0] != "1.2.0" || healthyVersions[1] != "1.1.0" {
		t.Fatalf("healthy versions = %v", healthyVersions)
	}
	if data, _ := os.ReadFile(binaryPath); string(data) != "old-binary" {
		t.Fatalf("binary not rolled back: %q", data)
	}
	if _, err := os.Stat(rollbackPath); !os.IsNotExist(err) {
		t.Fatalf("rollback file should be moved back into place after rollback")
	}
	if !newProc.killed || !newProc.waited {
		t.Fatalf("new process was not stopped: %+v", newProc)
	}
	if oldProc.killed {
		t.Fatal("old process should stay running after rollback")
	}
}

func TestPlanWriteReadAndRejectIncomplete(t *testing.T) {
	dir := t.TempDir()
	path := PlanPath(filepath.Join(dir, "kando"))
	plan := Plan{
		Version: "1.2.0", OldVersion: "1.1.0", BinaryPath: filepath.Join(dir, "kando"),
		StagedBinary: filepath.Join(dir, ".kando-update-1.2.0", "kando"),
		RollbackPath: filepath.Join(dir, "kando.rollback"), DataDir: filepath.Join(dir, "data"),
		HealthURL: "http://127.0.0.1:8080/api/health",
	}
	if err := WritePlan(path, plan); err != nil {
		t.Fatalf("WritePlan: %v", err)
	}
	got, err := ReadPlan(path)
	if err != nil || got.Version != plan.Version || got.StagedBinary != plan.StagedBinary {
		t.Fatalf("ReadPlan = %+v, %v", got, err)
	}
	if err := os.WriteFile(path, []byte(`{"version":"1.2.0"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadPlan(path); err == nil {
		t.Fatal("ReadPlan accepted an incomplete plan")
	}
}

func TestFailureMessageIsShortAndPlain(t *testing.T) {
	msg := FailureMessage("1.1.0", "the download did not match the expected checksum\nwith extra details")
	if !strings.HasPrefix(msg, "Update failed, Kando is still on 1.1.0: ") {
		t.Fatalf("message = %q", msg)
	}
	if strings.Contains(msg, "\n") {
		t.Fatalf("message has a newline: %q", msg)
	}
	if !strings.HasSuffix(msg, ".") {
		t.Fatalf("message should end with a period: %q", msg)
	}
}
