package server

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func uploadAttachmentFile(t *testing.T, c *testClient, boardID, cardID, filename, contentType string, data []byte) (int, []byte) {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	if cardID != "" {
		if err := w.WriteField("cardId", cardID); err != nil {
			t.Fatalf("write cardId: %v", err)
		}
	}
	part, err := w.CreateFormFile("file", filename)
	if err != nil {
		t.Fatalf("create form file: %v", err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatalf("write file: %v", err)
	}
	_ = contentType
	if err := w.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}
	req, err := http.NewRequest("POST", c.base+"/api/boards/"+boardID+"/attachments", &buf)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp, err := c.client.Do(req)
	if err != nil {
		t.Fatalf("upload attachment: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, body
}

func TestAttachmentUploadServingPermissionsAndSizeLimit(t *testing.T) {
	env := newTestEnv(t, nil)
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	admin.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-1", "Files", "workspace")}, http.StatusCreated)
	admin.must("POST", "/api/boards", map[string]any{"board": boardFixture("board-private", "Private files", "private")}, http.StatusCreated)
	env.addMember(admin, "bob@example.com", "Bob Member", "Member")
	env.addMember(admin, "cara@example.com", "Cara Observer", "Observer")
	bob := env.client()
	bob.login("bob@example.com", "password123")
	cara := env.client()
	cara.login("cara@example.com", "password123")

	status, body := uploadAttachmentFile(t, admin, "board-1", "card-1", "../note.txt", "text/plain", []byte("hello attachment"))
	if status != http.StatusCreated {
		t.Fatalf("upload status = %d, body: %s", status, body)
	}
	var uploaded struct {
		Attachment struct {
			ID      string `json:"id"`
			Name    string `json:"name"`
			Mime    string `json:"mime"`
			Size    int64  `json:"size"`
			DataURL string `json:"dataUrl"`
		} `json:"attachment"`
	}
	if err := json.Unmarshal(body, &uploaded); err != nil {
		t.Fatalf("decode upload: %v", err)
	}
	att := uploaded.Attachment
	if !strings.HasPrefix(att.ID, "att_") || att.Name != "note.txt" || att.Size != int64(len("hello attachment")) || att.DataURL != "/api/attachments/"+att.ID {
		t.Fatalf("uploaded attachment: %+v", att)
	}
	onDisk, err := os.ReadFile(filepath.Join(env.dir, "attachments", att.ID))
	if err != nil || string(onDisk) != "hello attachment" {
		t.Fatalf("attachment file on disk: %q %v", onDisk, err)
	}
	rec, err := env.srv.store.GetAttachment(t.Context(), att.ID)
	if err != nil || rec.WorkspaceID != "workspace-team" || rec.BoardID != "board-1" || rec.CardID != "card-1" {
		t.Fatalf("attachment metadata: %+v %v", rec, err)
	}
	if served := admin.must("GET", "/api/attachments/"+att.ID, nil, http.StatusOK); string(served) != "hello attachment" {
		t.Fatalf("served bytes = %q", served)
	}
	if served := bob.must("GET", "/api/attachments/"+att.ID, nil, http.StatusOK); string(served) != "hello attachment" {
		t.Fatalf("member served bytes = %q", served)
	}
	// Observers can read the board, but cannot upload.
	if s, _ := uploadAttachmentFile(t, cara, "board-1", "card-1", "observer.txt", "text/plain", []byte("no")); s != http.StatusForbidden {
		t.Fatalf("observer upload status = %d, want 403", s)
	}

	// Anonymous users and members without board access are denied.
	anon := env.client()
	anon.must("GET", "/api/attachments/"+att.ID, nil, http.StatusUnauthorized)
	privateStatus, privateBody := uploadAttachmentFile(t, admin, "board-private", "card-1", "secret.txt", "text/plain", []byte("secret"))
	if privateStatus != http.StatusCreated {
		t.Fatalf("private upload status = %d body: %s", privateStatus, privateBody)
	}
	var privateUploaded struct {
		Attachment struct {
			ID string `json:"id"`
		} `json:"attachment"`
	}
	if err := json.Unmarshal(privateBody, &privateUploaded); err != nil {
		t.Fatalf("decode private upload: %v", err)
	}
	bob.must("GET", "/api/attachments/"+privateUploaded.Attachment.ID, nil, http.StatusForbidden)
	if s, _ := uploadAttachmentFile(t, bob, "board-private", "card-1", "bob.txt", "text/plain", []byte("no")); s != http.StatusForbidden {
		t.Fatalf("private board upload by member status = %d, want 403", s)
	}

	// Files larger than 10 MB are rejected.
	tooBig := bytes.Repeat([]byte("a"), (10<<20)+1)
	if s, b := uploadAttachmentFile(t, admin, "board-1", "card-1", "big.bin", "application/octet-stream", tooBig); s != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversize upload status = %d, want 413; body: %s", s, b)
	}
	if s, _ := uploadAttachmentFile(t, admin, "board-1", "card-1", "empty.txt", "text/plain", nil); s != http.StatusBadRequest {
		t.Fatalf("empty upload status = %d, want 400", s)
	}
}
