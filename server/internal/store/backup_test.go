package store

import (
	"context"
	"testing"
	"time"
)

func TestWriteLabeledBackupAlwaysTakesUniqueFreshSnapshot(t *testing.T) {
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	defer st.Close()
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)
	ctx := context.Background()
	first, err := st.WriteLabeledBackup(ctx, "pre-update", now)
	if err != nil {
		t.Fatalf("first backup: %v", err)
	}
	second, err := st.WriteLabeledBackup(ctx, "pre-update", now)
	if err != nil {
		t.Fatalf("second backup: %v", err)
	}
	if first == second {
		t.Fatalf("two safety backups in the same second reused filename %q", first)
	}
	files, err := BackupFiles(st.BackupDir())
	if err != nil {
		t.Fatalf("BackupFiles: %v", err)
	}
	if len(files) != 2 {
		t.Fatalf("backup files = %v, want 2 files", files)
	}
}
