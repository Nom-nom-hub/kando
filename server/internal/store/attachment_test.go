package store

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLegacyInlineAttachmentMigratesOnOpen(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := Open(dir)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	board := map[string]any{
		"id": "board-1", "workspaceId": "ws-1", "title": "Legacy",
		"lists": []any{map[string]any{
			"id": "list-1", "title": "To do",
			"cards": []any{map[string]any{
				"id": "card-1", "title": "Old file",
				"attachments": []any{map[string]any{
					"id": "legacy-1", "name": "hello.txt", "mime": "text/plain", "size": 5,
					"dataUrl": "data:text/plain;base64,aGVsbG8=", "createdAt": "2026-12-16T00:00:00.000Z",
				}},
			}},
		}},
	}
	raw, err := json.Marshal(board)
	if err != nil {
		t.Fatalf("marshal board: %v", err)
	}
	if err := st.InsertBoard(ctx, &BoardRecord{
		ID: "board-1", WorkspaceID: "ws-1", Data: string(raw), Revision: 1,
		UpdatedBy: "Alice", UpdatedAt: "2026-12-17T00:00:00.000Z",
	}); err != nil {
		t.Fatalf("InsertBoard: %v", err)
	}
	if err := st.Close(); err != nil {
		t.Fatalf("close: %v", err)
	}

	// Opening the store migrates legacy inline attachments onto disk.
	st2, err := Open(dir)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	defer st2.Close()
	rec, err := st2.GetBoard(ctx, "board-1")
	if err != nil {
		t.Fatalf("GetBoard: %v", err)
	}
	if strings.Contains(rec.Data, "data:text/plain") {
		t.Fatalf("board still contains inline attachment data: %s", rec.Data)
	}
	var migrated map[string]any
	if err := json.Unmarshal([]byte(rec.Data), &migrated); err != nil {
		t.Fatalf("decode board: %v", err)
	}
	card := migrated["lists"].([]any)[0].(map[string]any)["cards"].([]any)[0].(map[string]any)
	attachment := card["attachments"].([]any)[0].(map[string]any)
	if attachment["dataUrl"] != "/api/attachments/legacy-1" || attachment["id"] != "legacy-1" {
		t.Fatalf("migrated attachment = %+v", attachment)
	}
	if attachment["size"].(float64) != 5 {
		t.Fatalf("migrated size = %v, want 5", attachment["size"])
	}
	data, err := os.ReadFile(filepath.Join(st2.AttachmentsDir(), "legacy-1"))
	if err != nil || string(data) != "hello" {
		t.Fatalf("migrated file = %q, %v", data, err)
	}
	meta, err := st2.GetAttachment(ctx, "legacy-1")
	if err != nil || meta.WorkspaceID != "ws-1" || meta.BoardID != "board-1" || meta.CardID != "card-1" || meta.Name != "hello.txt" || meta.Mime != "text/plain" {
		t.Fatalf("migrated metadata = %+v, %v", meta, err)
	}
	list, err := st2.ListAttachmentsByWorkspace(ctx, "ws-1")
	if err != nil || len(list) != 1 || list[0].ID != "legacy-1" {
		t.Fatalf("list attachments = %+v, %v", list, err)
	}
}

func TestBackupExportAndRestoreIncludesAttachments(t *testing.T) {
	ctx := context.Background()
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)
	src, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open source: %v", err)
	}
	defer src.Close()
	if err := src.CreateUser(ctx, &User{
		ID: "usr-1", Email: "alice@example.com", DisplayName: "Alice", PasswordHash: "hash", IsAdmin: true,
		CreatedAt: FormatTime(now), LastLoginAt: FormatTime(now), LastSeenAt: FormatTime(now),
	}); err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	if err := src.UpsertWorkspace(ctx, "ws-1", `{"name":"WS"}`, FormatTime(now)); err != nil {
		t.Fatalf("UpsertWorkspace: %v", err)
	}
	payload := []byte("backup attachment bytes")
	if err := src.SaveAttachment(ctx, &AttachmentRecord{
		ID: "att_backup_1", WorkspaceID: "ws-1", BoardID: "board-1", CardID: "card-1",
		Name: "note.txt", Mime: "text/plain", Size: int64(len(payload)), CreatedAt: FormatTime(now),
	}, payload); err != nil {
		t.Fatalf("SaveAttachment: %v", err)
	}
	backup, err := src.ExportBackup(ctx, now)
	if err != nil {
		t.Fatalf("ExportBackup: %v", err)
	}
	if len(backup.Attachments) != 1 {
		t.Fatalf("backup attachments = %+v, want 1", backup.Attachments)
	}
	embedded := backup.Attachments[0]
	if embedded.ID != "att_backup_1" || embedded.DataBase64 != base64.StdEncoding.EncodeToString(payload) || embedded.Name != "note.txt" || embedded.CardID != "card-1" {
		t.Fatalf("embedded attachment = %+v", embedded)
	}
	// The JSON backup file embeds the file bytes too.
	raw, err := json.Marshal(backup)
	if err != nil {
		t.Fatalf("marshal backup: %v", err)
	}
	var decoded Backup
	if err := json.Unmarshal(raw, &decoded); err != nil {
		t.Fatalf("decode backup: %v", err)
	}

	dstDir := t.TempDir()
	dst, err := Open(dstDir)
	if err != nil {
		t.Fatalf("open destination: %v", err)
	}
	defer dst.Close()
	if err := dst.RestoreBackup(ctx, &decoded); err != nil {
		t.Fatalf("RestoreBackup: %v", err)
	}
	meta, err := dst.GetAttachment(ctx, "att_backup_1")
	if err != nil || meta.BoardID != "board-1" || meta.CardID != "card-1" || meta.Size != int64(len(payload)) {
		t.Fatalf("restored metadata = %+v, %v", meta, err)
	}
	restored, err := os.ReadFile(filepath.Join(dst.AttachmentsDir(), "att_backup_1"))
	if err != nil || string(restored) != string(payload) {
		t.Fatalf("restored file = %q, %v", restored, err)
	}
	again, err := dst.ExportBackup(ctx, now)
	if err != nil || len(again.Attachments) != 1 || again.Attachments[0].DataBase64 != embedded.DataBase64 {
		t.Fatalf("re-exported backup attachments = %+v, %v", again.Attachments, err)
	}
}

func TestRestoreRejectsInvalidAttachmentBase64(t *testing.T) {
	ctx := context.Background()
	st, err := Open(t.TempDir())
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer st.Close()
	backup := &Backup{
		Format: BackupFormat, Version: BackupVersion, ExportedAt: "2026-12-17T10:00:00.000Z",
		Settings: map[string]string{},
		Users: []User{{
			ID: "usr-1", Email: "alice@example.com", DisplayName: "Alice", PasswordHash: "hash", IsAdmin: true,
			CreatedAt: "2026-12-17T10:00:00.000Z",
		}},
		Workspaces:  []WorkspaceRecord{{ID: "ws-1", Data: "{\"name\":\"WS\"}", UpdatedAt: "2026-12-17T10:00:00.000Z"}},
		Memberships: []Membership{}, Boards: []BoardRecord{}, Invitations: []Invitation{}, Notifications: []Notification{},
		Attachments: []BackupAttachment{{
			ID: "att_bad", WorkspaceID: "ws-1", BoardID: "b1", Name: "bad.bin", Mime: "application/octet-stream", DataBase64: "!!!not-base64!!!",
		}},
	}
	if err := st.RestoreBackup(ctx, backup); err == nil {
		t.Fatal("RestoreBackup accepted invalid attachment base64")
	}
	if _, err := st.GetAttachment(ctx, "att_bad"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("invalid attachment row was stored: %v", err)
	}
}
