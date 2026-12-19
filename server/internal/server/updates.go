package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"kando/internal/store"
	"kando/internal/updater"
)

const (
	settingUpdateLastChecked   = "update_last_checked"
	settingUpdateLatest        = "update_latest"
	settingUpdateHistory       = "update_history"
	settingUpdateResultCleared = "update_result_cleared"
	settingUpdateLaterPrefix   = "update_later:"
	settingUpdateChecksEnabled = "update_checks_enabled"
	maxUpdateHistory           = 20
	updateCheckTimeout         = 20 * time.Second
	updatePrepareTimeout       = 15 * time.Minute
	updateStartupCheckDelay    = 500 * time.Millisecond
	updateBackupLabel          = "pre-update"
	hostedUpdatesErrorMessage  = "Updates are managed by the Kando operator in hosted mode."
)

type updateChangeView struct {
	Heading string   `json:"heading,omitempty"`
	Items   []string `json:"items"`
}

type updateReleaseView struct {
	Version    string             `json:"version"`
	Date       string             `json:"date"`
	Title      string             `json:"title"`
	Summary    string             `json:"summary"`
	Changes    []updateChangeView `json:"changes"`
	Migrations []string           `json:"migrations,omitempty"`
}

var (
	errUpdateChecksOff    = errors.New("Update checks are turned off.")
	errUpdateFeedDisabled = errors.New("Update checks are turned off by KANDO_UPDATE_FEED=off.")
)

type updateStatusView struct {
	Hosted          bool                   `json:"hosted"`
	Supported       bool                   `json:"supported"`
	ChecksEnabled   bool                   `json:"checksEnabled"`
	FeedDisabled    bool                   `json:"feedDisabled,omitempty"`
	CurrentVersion  string                 `json:"currentVersion"`
	Platform        string                 `json:"platform,omitempty"`
	FeedURL         string                 `json:"feedUrl"`
	LastCheckedAt   string                 `json:"lastCheckedAt"`
	Available       bool                   `json:"available"`
	Dismissed       bool                   `json:"dismissed"`
	Latest          *updateReleaseView     `json:"latest"`
	Applying        bool                   `json:"applying"`
	ApplyingVersion string                 `json:"applyingVersion,omitempty"`
	LastResult      *updater.HistoryEntry  `json:"lastResult"`
	History         []updater.HistoryEntry `json:"history"`
	CheckMessage    string                 `json:"checkMessage,omitempty"`
}

func releaseView(release updater.Release) *updateReleaseView {
	if release.Version == "" {
		return nil
	}
	view := &updateReleaseView{
		Version:    release.Version,
		Date:       release.Date,
		Title:      release.Title,
		Summary:    release.Summary,
		Migrations: release.Migrations,
	}
	for _, section := range release.Changes {
		items := append([]string(nil), section.Items...)
		view.Changes = append(view.Changes, updateChangeView{Heading: section.Heading, Items: items})
	}
	if view.Changes == nil {
		view.Changes = []updateChangeView{}
	}
	return view
}

// updateSuppressed reports whether an available version stays hidden for an
// admin who pressed "Later" for that version or a newer one.
func updateSuppressed(laterVersion, candidateVersion string) bool {
	laterVersion = strings.TrimSpace(laterVersion)
	candidateVersion = strings.TrimSpace(candidateVersion)
	if laterVersion == "" || candidateVersion == "" {
		return false
	}
	cmp, err := updater.CompareVersions(candidateVersion, laterVersion)
	return err == nil && cmp <= 0
}

func (s *Server) loadUpdateHistory(ctx context.Context) []updater.HistoryEntry {
	raw, err := s.store.GetSetting(ctx, settingUpdateHistory)
	if err != nil || strings.TrimSpace(raw) == "" {
		return []updater.HistoryEntry{}
	}
	var history []updater.HistoryEntry
	if err := json.Unmarshal([]byte(raw), &history); err != nil {
		return []updater.HistoryEntry{}
	}
	if history == nil {
		return []updater.HistoryEntry{}
	}
	return history
}

func (s *Server) loadLatestRelease(ctx context.Context) *updater.Release {
	raw, err := s.store.GetSetting(ctx, settingUpdateLatest)
	if err != nil || strings.TrimSpace(raw) == "" {
		return nil
	}
	var release updater.Release
	if err := json.Unmarshal([]byte(raw), &release); err != nil || release.Version == "" {
		return nil
	}
	return &release
}

// failedResultIsStale reports whether a failed history entry is for a version
// that is already installed. The entry stays in history, but is not current.
func failedResultIsStale(currentVersion string, entry updater.HistoryEntry) bool {
	if entry.Status != "failed" {
		return false
	}
	cmp, err := updater.CompareVersions(currentVersion, entry.Version)
	return err == nil && cmp >= 0
}

func updateResultFingerprint(entry updater.HistoryEntry) string {
	return entry.Version + "|" + entry.At + "|" + entry.Status + "|" + entry.Message
}

// updateChecksEnabled reports the Admin toggle from Admin -> Updates. The
// toggle is on by default when no value has been saved yet.
func (s *Server) updateChecksEnabled(ctx context.Context) bool {
	raw, err := s.store.GetSetting(ctx, settingUpdateChecksEnabled)
	if err != nil {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "0", "false", "off", "no":
		return false
	default:
		return true
	}
}

func (s *Server) updateStatus(ctx context.Context, userID string) updateStatusView {
	view := updateStatusView{
		Hosted:         s.IsHosted(),
		Supported:      !s.IsHosted(),
		CurrentVersion: s.version,
		History:        []updater.HistoryEntry{},
	}
	if s.IsHosted() {
		return view
	}
	view.Platform = s.updatePlatform
	view.FeedURL = s.updateFeedURL
	view.FeedDisabled = s.updateFeedDisabled
	if s.updateFeedDisabled {
		view.Supported = false
	}
	checksEnabled := !s.updateFeedDisabled && s.updateChecksEnabled(ctx)
	view.ChecksEnabled = checksEnabled
	if raw, err := s.store.GetSetting(ctx, settingUpdateLastChecked); err == nil {
		view.LastCheckedAt = strings.TrimSpace(raw)
	}
	history := s.loadUpdateHistory(ctx)
	view.History = history
	if checksEnabled && len(history) > 0 {
		last := history[0]
		cleared, _ := s.store.GetSetting(ctx, settingUpdateResultCleared)
		cleared = strings.TrimSpace(cleared)
		suppressedByCheck := last.Status == "failed" && cleared != "" && cleared == updateResultFingerprint(last)
		if !failedResultIsStale(s.version, last) && !suppressedByCheck {
			view.LastResult = &last
		}
	}
	if checksEnabled {
		if release := s.loadLatestRelease(ctx); release != nil {
			view.Latest = releaseView(*release)
			view.Available = updater.IsNewer(s.version, release.Version)
			if view.Available && userID != "" {
				if later, err := s.store.GetSetting(ctx, settingUpdateLaterPrefix+userID); err == nil {
					view.Dismissed = updateSuppressed(later, release.Version)
				}
			}
		}
	}
	s.updateMu.Lock()
	view.Applying = s.updateApplying
	view.ApplyingVersion = s.updateApplyingVersion
	s.updateMu.Unlock()
	return view
}

// checkForUpdates fetches the feed and saves the newest release and the
// check time. Failures are returned to the caller; the background timer
// ignores them silently. When checks are off or the feed is disabled, it
// returns before any network call or saved check time.
func (s *Server) checkForUpdates(ctx context.Context) error {
	if s.IsHosted() {
		return errors.New(hostedUpdatesErrorMessage)
	}
	if s.updateFeedDisabled {
		return errUpdateFeedDisabled
	}
	if !s.updateChecksEnabled(ctx) {
		return errUpdateChecksOff
	}
	s.updateCheckMu.Lock()
	defer s.updateCheckMu.Unlock()
	checkCtx, cancel := context.WithTimeout(ctx, updateCheckTimeout)
	defer cancel()
	feed, fetchErr := updater.FetchFeed(checkCtx, s.updateFeedHTTP, s.updateFeedURL)
	// Record the attempt time even when the feed cannot be reached.
	nowRaw := s.now().UTC().Format(time.RFC3339)
	_ = s.store.SetSetting(context.Background(), settingUpdateLastChecked, nowRaw)
	if fetchErr != nil {
		return fetchErr
	}
	latest := feed.Latest()
	if latest == nil {
		return errors.New("the update feed has no releases")
	}
	data, err := json.Marshal(latest)
	if err != nil {
		return err
	}
	if err := s.store.SetSetting(context.Background(), settingUpdateLatest, string(data)); err != nil {
		return err
	}
	// A successful check that finds a newer release clears the current failure
	// presentation. The failed entry stays in history for reference.
	if updater.IsNewer(s.version, latest.Version) {
		history := s.loadUpdateHistory(context.Background())
		marker := ""
		if len(history) > 0 && history[0].Status == "failed" {
			marker = updateResultFingerprint(history[0])
		}
		if err := s.store.SetSetting(context.Background(), settingUpdateResultCleared, marker); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) runUpdateLoop(ctx context.Context) {
	timer := time.NewTimer(updateStartupCheckDelay)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		// Silent background check: network errors never reach the admin UI.
		_ = s.checkForUpdates(ctx)
		timer.Reset(s.updateInterval)
	}
}

func (s *Server) handleAdminUpdates(w http.ResponseWriter, r *http.Request) {
	user, _, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, s.updateStatus(r.Context(), user.ID))
}

func (s *Server) handleAdminUpdatesCheck(w http.ResponseWriter, r *http.Request) {
	user, _, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, hostedUpdatesErrorMessage)
		return
	}
	if err := s.checkForUpdates(r.Context()); err != nil {
		status := s.updateStatus(r.Context(), user.ID)
		if errors.Is(err, errUpdateChecksOff) || errors.Is(err, errUpdateFeedDisabled) {
			status.CheckMessage = err.Error()
		} else {
			status.CheckMessage = "Could not check right now."
		}
		writeJSON(w, http.StatusOK, status)
		return
	}
	writeJSON(w, http.StatusOK, s.updateStatus(r.Context(), user.ID))
}

func (s *Server) handleAdminUpdatesSettings(w http.ResponseWriter, r *http.Request) {
	user, _, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, hostedUpdatesErrorMessage)
		return
	}
	if s.updateFeedDisabled {
		writeErr(w, http.StatusConflict, errUpdateFeedDisabled.Error())
		return
	}
	var body struct {
		Enabled *bool `json:"enabled"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil || body.Enabled == nil {
		writeErr(w, http.StatusBadRequest, "Send whether update checks are on or off.")
		return
	}
	value := "0"
	if *body.Enabled {
		value = "1"
	}
	if err := s.store.SetSetting(r.Context(), settingUpdateChecksEnabled, value); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the update check setting.")
		return
	}
	writeJSON(w, http.StatusOK, s.updateStatus(r.Context(), user.ID))
}

func (s *Server) handleAdminUpdatesLater(w http.ResponseWriter, r *http.Request) {
	user, _, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, hostedUpdatesErrorMessage)
		return
	}
	var body struct {
		Version string `json:"version"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "Send the version to hide.")
		return
	}
	version, err := updater.NormalizeVersion(body.Version)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Send a valid version like 1.2.0.")
		return
	}
	if err := s.store.SetSetting(r.Context(), settingUpdateLaterPrefix+user.ID, version); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the Later choice.")
		return
	}
	writeJSON(w, http.StatusOK, s.updateStatus(r.Context(), user.ID))
}

func (s *Server) handleAdminUpdatesApply(w http.ResponseWriter, r *http.Request) {
	user, _, _, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if s.IsHosted() {
		writeErr(w, http.StatusForbidden, hostedUpdatesErrorMessage)
		return
	}
	if s.updateFeedDisabled {
		writeErr(w, http.StatusConflict, errUpdateFeedDisabled.Error())
		return
	}
	if !s.updateChecksEnabled(r.Context()) {
		writeErr(w, http.StatusConflict, "Update checks are turned off. Turn them on in Admin -> Updates first.")
		return
	}
	var body struct {
		Version string `json:"version"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, "Send the version to install.")
		return
	}
	version, err := updater.NormalizeVersion(body.Version)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Send a valid version like 1.2.0.")
		return
	}
	release := s.loadLatestRelease(r.Context())
	if release == nil {
		writeErr(w, http.StatusConflict, "There is no update ready to install. Check for updates first.")
		return
	}
	if release.Version != version {
		writeErr(w, http.StatusConflict, "The update feed changed. Check for updates again.")
		return
	}
	if !updater.IsNewer(s.version, release.Version) {
		writeErr(w, http.StatusConflict, "Kando is already up to date.")
		return
	}
	if _, ok := release.Downloads[s.updatePlatform]; !ok {
		writeErr(w, http.StatusConflict, "This release has no download for "+s.updatePlatform+".")
		return
	}
	if s.updateRestart == nil {
		writeErr(w, http.StatusServiceUnavailable, "This server cannot restart itself. Start Kando with kando serve.")
		return
	}
	s.updateMu.Lock()
	if s.updateApplying {
		version := s.updateApplyingVersion
		s.updateMu.Unlock()
		msg := "An update is already in progress."
		if version != "" {
			msg = "An update to Kando " + version + " is already in progress."
		}
		writeErr(w, http.StatusConflict, msg)
		return
	}
	s.updateApplying = true
	s.updateApplyingVersion = release.Version
	s.updateMu.Unlock()
	status := s.updateStatus(r.Context(), user.ID)
	writeJSON(w, http.StatusAccepted, status)
	go s.runUpdateApply(*release)
}

func (s *Server) runUpdateApply(release updater.Release) {
	ctx, cancel := context.WithTimeout(context.Background(), updatePrepareTimeout)
	defer cancel()
	activeRelease := release
	fail := func(reason string) {
		reason = updater.ShortReason(reason)
		// Save the result before clearing the applying flag so a status poll never
		// sees "not applying" without the failure message already present.
		s.recordUpdateResult(updater.HistoryEntry{
			Version: activeRelease.Version,
			Title:   activeRelease.Title,
			At:      s.now().UTC().Format(time.RFC3339),
			Status:  "failed",
			Reason:  reason,
			Message: updater.FailureMessage(s.version, reason),
		})
		s.updateMu.Lock()
		s.updateApplying = false
		s.updateApplyingVersion = ""
		s.updateMu.Unlock()
	}
	download, ok := activeRelease.Downloads[s.updatePlatform]
	if !ok {
		fail("this release has no download for " + s.updatePlatform)
		return
	}
	var backupPath string
	if s.updateBackup != nil {
		path, err := s.updateBackup(ctx)
		if err != nil {
			fail("the safety backup failed. No files were changed")
			return
		}
		backupPath = path
	} else {
		path, err := s.runBackupCommand(ctx)
		if err != nil {
			fail("the safety backup failed. No files were changed")
			return
		}
		backupPath = path
	}
	stage := func(rel updater.Release, dl updater.Download) (updater.Plan, error) {
		return updater.StageUpdate(ctx, updater.StageOptions{
			Release:    rel,
			Download:   dl,
			Platform:   s.updatePlatform,
			BinaryPath: s.updateBinaryPath,
			DataDir:    s.dataDir,
			Client:     s.updateDownloadHTTP,
		})
	}
	plan, err := stage(activeRelease, download)
	if err != nil && updater.IsMovedDownload(err) {
		// The stored archive URL is gone (404/410). Refresh the feed once and
		// retry with the same version and its fresh sha256/size before failing.
		fresh, refreshErr := s.refreshReleaseAfterMovedDownload(ctx, activeRelease.Version)
		if refreshErr != nil {
			fail(refreshErr.Error())
			return
		}
		freshDownload, hasDownload := fresh.Downloads[s.updatePlatform]
		if !hasDownload {
			activeRelease = *fresh
			fail("this release has no download for " + s.updatePlatform)
			return
		}
		activeRelease = *fresh
		download = freshDownload
		plan, err = stage(activeRelease, download)
	}
	if err != nil {
		fail(err.Error())
		return
	}
	plan.OldVersion = s.version
	plan.BackupPath = backupPath
	plan.HealthURL = s.updateHealthURL()
	plan.Title = activeRelease.Title
	plan.At = s.now().UTC().Format(time.RFC3339)
	if err := updater.WritePlan(updater.PlanPath(plan.BinaryPath), plan); err != nil {
		updater.CleanupStaging(plan.StagedBinary)
		fail("Kando could not write the restart file next to its binary. Check folder permissions")
		return
	}
	if s.updateRestart != nil {
		s.updateRestart(plan)
	}
}

// refreshReleaseAfterMovedDownload fetches the feed once and returns the
// release with the same version, saving the fresh download data for retries.
func (s *Server) refreshReleaseAfterMovedDownload(ctx context.Context, version string) (*updater.Release, error) {
	if s.updateFeedDisabled {
		return nil, errUpdateFeedDisabled
	}
	if !s.updateChecksEnabled(ctx) {
		return nil, errUpdateChecksOff
	}
	fetchCtx, cancel := context.WithTimeout(ctx, updateCheckTimeout)
	defer cancel()
	feed, err := updater.FetchFeed(fetchCtx, s.updateFeedHTTP, s.updateFeedURL)
	if err != nil {
		return nil, err
	}
	var fresh *updater.Release
	for i := range feed.Releases {
		if feed.Releases[i].Version == version {
			candidate := feed.Releases[i]
			fresh = &candidate
			break
		}
	}
	if fresh == nil {
		return nil, fmt.Errorf("the update feed no longer lists Kando %s", version)
	}
	data, err := json.Marshal(fresh)
	if err != nil {
		return nil, err
	}
	if err := s.store.SetSetting(context.Background(), settingUpdateLatest, string(data)); err != nil {
		return nil, err
	}
	return fresh, nil
}

func (s *Server) runBackupCommand(ctx context.Context) (string, error) {
	exe := s.updateBinaryPath
	if strings.TrimSpace(exe) == "" {
		resolved, err := os.Executable()
		if err != nil {
			return "", errors.New("could not find the Kando binary for the safety backup")
		}
		exe = resolved
	}
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(runCtx, exe, "backup", "--data-dir", s.dataDir, "--label", updateBackupLabel)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", errors.New("the safety backup command failed")
	}
	line := ""
	for _, candidate := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		candidate = strings.TrimSpace(candidate)
		if candidate != "" {
			line = candidate
		}
	}
	path := strings.TrimSpace(strings.TrimPrefix(line, "Backup is ready:"))
	if path == "" {
		path = line
	}
	return path, nil
}

func (s *Server) updateHealthURL() string {
	port := s.listenPort
	if port <= 0 {
		port = 8080
	}
	host := strings.TrimSpace(s.listenHost)
	switch host {
	case "", "0.0.0.0", "::", "[::]":
		host = "127.0.0.1"
	}
	return "http://" + net.JoinHostPort(host, strconv.Itoa(port)) + "/api/health"
}

func appendUpdateHistory(ctx context.Context, st *store.Store, entry updater.HistoryEntry) error {
	raw, err := st.GetSetting(ctx, settingUpdateHistory)
	var history []updater.HistoryEntry
	if err == nil && strings.TrimSpace(raw) != "" {
		_ = json.Unmarshal([]byte(raw), &history)
	}
	history = append([]updater.HistoryEntry{entry}, history...)
	if len(history) > maxUpdateHistory {
		history = history[:maxUpdateHistory]
	}
	data, err := json.Marshal(history)
	if err != nil {
		return err
	}
	if err := st.SetSetting(ctx, settingUpdateHistory, string(data)); err != nil {
		return err
	}
	// Any new result becomes the current result again; clear an older
	// "failure was cleared by a check" marker.
	_ = st.SetSetting(ctx, settingUpdateResultCleared, "")
	return nil
}

func (s *Server) recordUpdateResult(entry updater.HistoryEntry) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := appendUpdateHistory(ctx, s.store, entry); err != nil {
		// Logging only: a history write failure must not crash the running server.
		fmt.Fprintf(os.Stderr, "Kando update: could not save update history: %v\n", err)
	}
}

// RecordUpdateResult saves an update result written by the supervisor after
// restarting the worker. The supervisor calls this from the main process.
func RecordUpdateResult(dataDir string, entry updater.HistoryEntry) error {
	st, err := store.Open(dataDir)
	if err != nil {
		return err
	}
	defer st.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return appendUpdateHistory(ctx, st, entry)
}
