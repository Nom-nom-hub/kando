package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ExitRestartRequested is the exit code the worker uses to tell the
// supervisor that a staged update is ready to swap in.
const ExitRestartRequested = 75

// Plan is the handoff file written next to the binary by the worker after a
// staged update passes its checks. The supervisor reads it after the worker
// stops and swaps the binary.
type Plan struct {
	Version      string `json:"version"`
	OldVersion   string `json:"oldVersion"`
	Title        string `json:"title,omitempty"`
	BinaryPath   string `json:"binaryPath"`
	StagedBinary string `json:"stagedBinary"`
	RollbackPath string `json:"rollbackPath"`
	DataDir      string `json:"dataDir"`
	HealthURL    string `json:"healthUrl"`
	BackupPath   string `json:"backupPath,omitempty"`
	At           string `json:"at,omitempty"`
}

// HistoryEntry is one applied update result kept in workspace settings.
type HistoryEntry struct {
	Version string `json:"version"`
	Title   string `json:"title,omitempty"`
	At      string `json:"at"`
	Status  string `json:"status"`
	Message string `json:"message"`
	Reason  string `json:"reason,omitempty"`
	Backup  string `json:"backup,omitempty"`
}

// PlanPath returns the restart plan path next to the binary.
func PlanPath(binaryPath string) string {
	return binaryPath + ".update-plan.json"
}

// WritePlan writes the restart plan atomically next to the binary.
func WritePlan(planPath string, plan Plan) error {
	data, err := json.MarshalIndent(plan, "", "  ")
	if err != nil {
		return err
	}
	tmp := planPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, planPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// ReadPlan reads and validates a restart plan file.
func ReadPlan(planPath string) (Plan, error) {
	var plan Plan
	data, err := os.ReadFile(planPath)
	if err != nil {
		return plan, err
	}
	if err := json.Unmarshal(data, &plan); err != nil {
		return plan, err
	}
	if plan.Version == "" || plan.OldVersion == "" || plan.StagedBinary == "" || plan.DataDir == "" || plan.HealthURL == "" {
		return plan, errors.New("the update restart plan is incomplete")
	}
	return plan, nil
}

// ShortReason trims a failure reason to a short, single-line message.
func ShortReason(reason string) string {
	reason = strings.Join(strings.Fields(strings.TrimSpace(reason)), " ")
	if len(reason) > 180 {
		reason = strings.TrimSpace(reason[:177]) + "..."
	}
	if reason == "" {
		reason = "an unknown error occurred"
	}
	return reason
}

// FailureMessage is the plain message shown to the admin after a failed update.
func FailureMessage(oldVersion, reason string) string {
	reason = ShortReason(strings.TrimSuffix(strings.TrimSpace(reason), "."))
	return fmt.Sprintf("Update failed, Kando is still on %s: %s.", oldVersion, reason)
}

// SuccessEntry builds the history entry for an applied update.
func SuccessEntry(plan Plan, at time.Time) HistoryEntry {
	return HistoryEntry{
		Version: plan.Version,
		Title:   plan.Title,
		At:      at.UTC().Format(time.RFC3339),
		Status:  "success",
		Message: fmt.Sprintf("Updated to Kando %s.", plan.Version),
		Backup:  plan.BackupPath,
	}
}

// FailureEntry builds the history entry for a failed update that rolled back.
func FailureEntry(plan Plan, reason string, at time.Time) HistoryEntry {
	reason = ShortReason(reason)
	return HistoryEntry{
		Version: plan.Version,
		Title:   plan.Title,
		At:      at.UTC().Format(time.RFC3339),
		Status:  "failed",
		Reason:  reason,
		Message: FailureMessage(plan.OldVersion, reason),
		Backup:  plan.BackupPath,
	}
}

// SwapBinary moves the running binary aside as a rollback file and puts the
// staged binary in its place. If putting the new binary in place fails, the
// old binary is restored immediately.
func SwapBinary(binaryPath, stagedPath, rollbackPath string) error {
	if err := os.Remove(rollbackPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("Kando could not replace the old rollback file")
	}
	if err := os.Rename(binaryPath, rollbackPath); err != nil {
		return fmt.Errorf("Kando could not move the old binary aside. Check folder permissions")
	}
	if err := os.Rename(stagedPath, binaryPath); err != nil {
		_ = os.Rename(rollbackPath, binaryPath)
		return fmt.Errorf("Kando could not put the new binary in place")
	}
	return nil
}

// RollbackBinary restores the old binary from the rollback file.
func RollbackBinary(binaryPath, rollbackPath string) error {
	if err := os.Remove(binaryPath); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("Kando could not remove the failed binary")
	}
	if err := os.Rename(rollbackPath, binaryPath); err != nil {
		return fmt.Errorf("Kando could not restore the old binary")
	}
	return nil
}

// CleanupStaging removes a staging folder next to the binary after a
// successful swap. It only removes folders with Kando's staging prefix.
func CleanupStaging(stagedBinary string) {
	dir := filepath.Dir(stagedBinary)
	if strings.HasPrefix(filepath.Base(dir), ".kando-update-") {
		_ = os.RemoveAll(dir)
	}
}

// ProbeHealth calls /api/health on a local Kando server and returns the
// version it reports.
func ProbeHealth(ctx context.Context, client *http.Client, healthURL string) (string, error) {
	if client == nil {
		client = &http.Client{Timeout: 2 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, healthURL, nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("health check returned HTTP %d", resp.StatusCode)
	}
	var body struct {
		OK      bool   `json:"ok"`
		Version string `json:"version"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&body); err != nil {
		return "", err
	}
	if !body.OK {
		return "", errors.New("health check did not report ok")
	}
	return body.Version, nil
}

// ---------- testable swap + restart orchestration ----------

// Process is a launched Kando process used by SwapAndRestart.
type Process interface {
	Kill() error
	Wait() error
}

// RestartHooks lets tests (and the supervisor tests) drive the restart
// without touching real processes. Production code uses the helpers in this
// file directly from main.
type RestartHooks struct {
	Launch      func(binaryPath string) (Process, error)
	WaitHealthy func(ctx context.Context, healthURL, wantVersion string, proc Process) error
	Record      func(entry HistoryEntry) error
	Now         func() time.Time
	Timeout     time.Duration
}

// SwapAndRestart swaps in the staged binary, starts it, and confirms it serves
// the new version. On any failure it stops the new process, restores the old
// binary, starts it again, and records a plain failure history entry.
func SwapAndRestart(plan Plan, hooks RestartHooks) HistoryEntry {
	nowFn := hooks.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	timeout := hooks.Timeout
	if timeout <= 0 {
		timeout = 25 * time.Second
	}
	record := func(entry HistoryEntry) HistoryEntry {
		if hooks.Record != nil {
			_ = hooks.Record(entry)
		}
		return entry
	}
	launchOld := func(reason string) HistoryEntry {
		if hooks.Launch != nil {
			if oldProc, err := hooks.Launch(plan.BinaryPath); err == nil && oldProc != nil {
				if hooks.WaitHealthy != nil {
					ctx, cancel := context.WithTimeout(context.Background(), timeout)
					err = hooks.WaitHealthy(ctx, plan.HealthURL, plan.OldVersion, oldProc)
					cancel()
					if err != nil {
						_ = oldProc.Kill()
						_ = oldProc.Wait()
						reason += "; the old Kando did not come back up"
					}
				}
			} else {
				reason += "; the old Kando could not start"
			}
		}
		return record(FailureEntry(plan, reason, nowFn()))
	}
	failAndRollback := func(reason string) HistoryEntry {
		if rerr := RollbackBinary(plan.BinaryPath, plan.RollbackPath); rerr != nil {
			reason += "; " + rerr.Error()
		}
		return launchOld(reason)
	}

	if err := SwapBinary(plan.BinaryPath, plan.StagedBinary, plan.RollbackPath); err != nil {
		// SwapBinary restores the old binary itself if the second rename fails.
		return launchOld(err.Error())
	}
	if hooks.Launch == nil {
		return failAndRollback("the new Kando could not start")
	}
	proc, err := hooks.Launch(plan.BinaryPath)
	if err != nil || proc == nil {
		return failAndRollback("the new Kando could not start")
	}
	if hooks.WaitHealthy == nil {
		_ = proc.Kill()
		_ = proc.Wait()
		return failAndRollback("Kando could not confirm the new version is serving")
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	err = hooks.WaitHealthy(ctx, plan.HealthURL, plan.Version, proc)
	cancel()
	if err != nil {
		_ = proc.Kill()
		_ = proc.Wait()
		return failAndRollback(err.Error())
	}
	CleanupStaging(plan.StagedBinary)
	return record(SuccessEntry(plan, nowFn()))
}
