package updater

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxArchiveBytes = 1 << 30 // 1 GiB compressed archive limit
	maxBinaryBytes  = 512 << 20
)

// DownloadHTTPError reports a non-200 response from the update download URL.
type DownloadHTTPError struct {
	StatusCode int
}

func (e *DownloadHTTPError) Error() string {
	return fmt.Sprintf("the update download failed with HTTP %d", e.StatusCode)
}

// IsMovedDownload reports whether an update download failed because the
// stored archive URL is missing (404) or gone (410). The caller can refresh
// the update feed once and retry with the fresh release data.
func IsMovedDownload(err error) bool {
	var httpErr *DownloadHTTPError
	if !errors.As(err, &httpErr) {
		return false
	}
	return httpErr.StatusCode == http.StatusNotFound || httpErr.StatusCode == http.StatusGone
}

// StageOptions describes the update archive to stage next to the binary.
type StageOptions struct {
	Release    Release
	Download   Download
	Platform   string
	BinaryPath string
	DataDir    string
	Client     *http.Client
}

// StageUpdate downloads the archive next to the running binary, verifies its
// sha256 and size, extracts the new binary into a staging folder, checks its
// version, and runs any migration steps listed in the release.
func StageUpdate(ctx context.Context, opts StageOptions) (Plan, error) {
	if strings.TrimSpace(opts.BinaryPath) == "" {
		return Plan{}, errors.New("Kando could not find its own binary path")
	}
	absBinary, err := filepath.Abs(opts.BinaryPath)
	if err != nil {
		return Plan{}, errors.New("Kando could not find its own binary path")
	}
	if _, err := os.Stat(absBinary); err != nil {
		return Plan{}, errors.New("Kando could not find its own binary file")
	}
	if strings.TrimSpace(opts.Platform) == "" {
		return Plan{}, errors.New("Kando could not tell which platform it runs on")
	}
	if strings.TrimSpace(opts.Release.Version) == "" {
		return Plan{}, errors.New("the update is missing its version")
	}
	versionSafe := strings.NewReplacer("..", "", "/", "-", "\\", "-", " ", "-").Replace(opts.Release.Version)
	stageDir := filepath.Join(filepath.Dir(absBinary), ".kando-update-"+versionSafe)
	if err := os.RemoveAll(stageDir); err != nil {
		return Plan{}, errors.New("Kando cannot write to its own folder. Check that the server can write next to its binary")
	}
	if err := os.MkdirAll(stageDir, 0o755); err != nil {
		return Plan{}, errors.New("Kando cannot write to its own folder. Check that the server can write next to its binary")
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.RemoveAll(stageDir)
		}
	}()

	archiveName := archiveFileName(opts.Download.URL)
	archivePath := filepath.Join(stageDir, archiveName)
	if err := DownloadAndVerify(ctx, opts.Client, opts.Download, archivePath); err != nil {
		return Plan{}, err
	}
	binaryName := "kando"
	if strings.HasPrefix(opts.Platform, "windows") {
		binaryName = "kando.exe"
	}
	stagedBinary := filepath.Join(stageDir, binaryName)
	if err := ExtractBinary(archivePath, stagedBinary, binaryName); err != nil {
		return Plan{}, err
	}
	if err := os.Chmod(stagedBinary, 0o755); err != nil {
		return Plan{}, errors.New("Kando could not make the new binary runnable")
	}
	if err := VerifyBinaryVersion(ctx, stagedBinary, opts.Release.Version); err != nil {
		return Plan{}, err
	}
	absData, err := filepath.Abs(opts.DataDir)
	if err != nil {
		absData = opts.DataDir
	}
	if err := RunMigrations(ctx, stagedBinary, absData, opts.Release.Migrations); err != nil {
		return Plan{}, err
	}

	cleanup = false
	return Plan{
		Version:      opts.Release.Version,
		Title:        opts.Release.Title,
		BinaryPath:   absBinary,
		StagedBinary: stagedBinary,
		RollbackPath: absBinary + ".rollback",
		DataDir:      absData,
	}, nil
}

func archiveFileName(rawURL string) string {
	name := "update.tar.gz"
	if parsed, err := url.Parse(strings.TrimSpace(rawURL)); err == nil {
		if base := path.Base(parsed.Path); base != "" && base != "." && base != "/" {
			name = base
		}
	}
	name = filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	if name == "" || name == "." || name == ".." {
		name = "update.tar.gz"
	}
	return name
}

// DownloadAndVerify downloads the archive to destPath and verifies its size
// and sha256 checksum against the feed entry.
func DownloadAndVerify(ctx context.Context, client *http.Client, download Download, destPath string) error {
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Minute}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, download.URL, nil)
	if err != nil {
		return errors.New("the download URL in the update feed is not valid")
	}
	resp, err := client.Do(req)
	if err != nil {
		return errors.New("the update download failed. Check the connection and try again")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return &DownloadHTTPError{StatusCode: resp.StatusCode}
	}
	file, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return errors.New("Kando could not save the update download next to its binary")
	}
	hash := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(file, hash), io.LimitReader(resp.Body, maxArchiveBytes+1))
	closeErr := file.Close()
	if copyErr != nil {
		_ = os.Remove(destPath)
		return errors.New("the update download was interrupted. Try again")
	}
	if closeErr != nil {
		_ = os.Remove(destPath)
		return errors.New("Kando could not save the update download")
	}
	if written > maxArchiveBytes {
		_ = os.Remove(destPath)
		return errors.New("the update archive is larger than Kando allows")
	}
	if download.Size > 0 && written != download.Size {
		_ = os.Remove(destPath)
		return errors.New("the download size did not match the update feed")
	}
	got := hex.EncodeToString(hash.Sum(nil))
	if !strings.EqualFold(got, strings.TrimSpace(download.SHA256)) {
		_ = os.Remove(destPath)
		return errors.New("the download did not match the expected checksum")
	}
	return nil
}

// VerifyFileSHA256 checks a file's sha256 checksum.
func VerifyFileSHA256(filePath, expected string) error {
	file, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return err
	}
	if !strings.EqualFold(hex.EncodeToString(hash.Sum(nil)), strings.TrimSpace(expected)) {
		return errors.New("checksum mismatch")
	}
	return nil
}

// ExtractBinary extracts the Kando binary from a .tar.gz, .tgz, or .zip
// archive. Entries are matched by base name so a top-level folder in the
// archive is fine; paths inside the archive are never used for output paths.
func ExtractBinary(archivePath, destPath, binaryName string) error {
	lower := strings.ToLower(archivePath)
	switch {
	case strings.HasSuffix(lower, ".zip"):
		return extractFromZip(archivePath, destPath, binaryName)
	case strings.HasSuffix(lower, ".tar.gz"), strings.HasSuffix(lower, ".tgz"):
		return extractFromTarGz(archivePath, destPath, binaryName)
	default:
		return errors.New("the update archive type is not supported. Use .tar.gz or .zip")
	}
}

func extractFromTarGz(archivePath, destPath, binaryName string) error {
	file, err := os.Open(archivePath)
	if err != nil {
		return errors.New("Kando could not open the update archive")
	}
	defer file.Close()
	gz, err := gzip.NewReader(file)
	if err != nil {
		return errors.New("the update archive is not a valid .tar.gz file")
	}
	defer gz.Close()
	reader := tar.NewReader(gz)
	for {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return errors.New("the update archive could not be read")
		}
		if header.Typeflag != tar.TypeReg {
			continue
		}
		name := path.Base(strings.ReplaceAll(header.Name, "\\", "/"))
		if !strings.EqualFold(name, binaryName) {
			continue
		}
		return writeExtractedBinary(destPath, io.LimitReader(reader, maxBinaryBytes+1))
	}
	return fmt.Errorf("the update archive does not contain the %s binary", binaryName)
}

func extractFromZip(archivePath, destPath, binaryName string) error {
	reader, err := zip.OpenReader(archivePath)
	if err != nil {
		return errors.New("the update archive is not a valid .zip file")
	}
	defer reader.Close()
	for _, file := range reader.File {
		if file.FileInfo().IsDir() {
			continue
		}
		name := path.Base(strings.ReplaceAll(file.Name, "\\", "/"))
		if !strings.EqualFold(name, binaryName) {
			continue
		}
		rc, err := file.Open()
		if err != nil {
			return errors.New("the update archive could not be read")
		}
		err = writeExtractedBinary(destPath, io.LimitReader(rc, maxBinaryBytes+1))
		_ = rc.Close()
		return err
	}
	return fmt.Errorf("the update archive does not contain the %s binary", binaryName)
}

func writeExtractedBinary(destPath string, reader io.Reader) error {
	tmp := destPath + ".extracting"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return errors.New("Kando could not write the new binary into its staging folder")
	}
	written, copyErr := io.Copy(out, reader)
	closeErr := out.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(tmp)
		return errors.New("Kando could not extract the new binary from the update archive")
	}
	if written > maxBinaryBytes {
		_ = os.Remove(tmp)
		return errors.New("the new binary in the update archive is too large")
	}
	if err := os.Rename(tmp, destPath); err != nil {
		_ = os.Remove(tmp)
		return errors.New("Kando could not write the new binary into its staging folder")
	}
	return nil
}

// VerifyBinaryVersion runs "<binary> version" and checks that it reports the
// expected version.
func VerifyBinaryVersion(ctx context.Context, binaryPath, wantVersion string) error {
	runCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	cmd := exec.CommandContext(runCtx, binaryPath, "version")
	out, err := cmd.CombinedOutput()
	if err != nil {
		if errors.Is(runCtx.Err(), context.DeadlineExceeded) {
			return errors.New("the new binary's version check timed out")
		}
		return errors.New("the new binary could not run its version check")
	}
	got := strings.TrimSpace(string(out))
	want := "Kando team server " + wantVersion
	if got != want && got != wantVersion {
		short := got
		if len(short) > 80 {
			short = short[:80]
		}
		if short == "" {
			short = "no version"
		}
		return fmt.Errorf("the new binary reported %q instead of %s", short, want)
	}
	return nil
}

// ValidateMigrationStep checks a migration step name listed in a release.
func ValidateMigrationStep(step string) error {
	step = strings.TrimSpace(step)
	if step == "" {
		return errors.New("a migration step is empty")
	}
	for _, r := range step {
		if !((r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_') {
			return fmt.Errorf("the migration step %q has an invalid name", step)
		}
	}
	return nil
}

// RunMigrations runs the migration steps listed in the release manifest with
// the staged (new) binary. Unknown steps stop the update before it is applied.
func RunMigrations(ctx context.Context, binaryPath, dataDir string, steps []string) error {
	for _, raw := range steps {
		step := strings.TrimSpace(raw)
		if err := ValidateMigrationStep(step); err != nil {
			return err
		}
		switch step {
		case "migrate":
			runCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
			cmd := exec.CommandContext(runCtx, binaryPath, "migrate", "--data-dir", dataDir)
			out, err := cmd.CombinedOutput()
			cancel()
			if err != nil {
				reason := strings.TrimSpace(string(out))
				if len(reason) > 120 {
					reason = reason[len(reason)-120:]
				}
				if reason != "" {
					return fmt.Errorf("the data migration failed: %s", strings.ReplaceAll(reason, "\n", " "))
				}
				return errors.New("the data migration failed")
			}
		default:
			return fmt.Errorf("this release lists an unsupported migration step: %s", step)
		}
	}
	return nil
}
