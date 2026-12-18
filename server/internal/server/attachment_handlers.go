package server

import (
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"

	"kando/internal/auth"
	"kando/internal/store"
)

const maxAttachmentBytes = 10 << 20

// handleUploadAttachment stores one file on disk next to the database and
// returns the attachment metadata to put in the card JSON. Writing needs the
// same board permission as editing the card.
func (s *Server) handleUploadAttachment(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	wsID := m.WorkspaceID
	boardID := r.PathValue("id")
	existing, err := s.store.GetBoard(ctx, boardID)
	if err != nil || existing.WorkspaceID != wsID {
		writeErr(w, http.StatusNotFound, "Board not found.")
		return
	}
	meta, err := parseBoardMeta([]byte(existing.Data))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	if !canReadBoard(m.Role, meta, user.ID) {
		writeErr(w, http.StatusForbidden, "You do not have access to this board.")
		return
	}
	if !canWriteBoard(m.Role, meta, user.ID) {
		writeErr(w, http.StatusForbidden, "You have view-only access to this board.")
		return
	}
	if r.ContentLength > maxAttachmentBytes+(1<<20) {
		writeErr(w, http.StatusRequestEntityTooLarge, "Files must be 10 MB or smaller.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxAttachmentBytes+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeErr(w, http.StatusRequestEntityTooLarge, "Files must be 10 MB or smaller.")
			return
		}
		writeErr(w, http.StatusBadRequest, "Choose a file to upload.")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Choose a file to upload.")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxAttachmentBytes+1))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "Could not read the uploaded file.")
		return
	}
	if len(data) == 0 {
		writeErr(w, http.StatusBadRequest, "The file is empty. Choose a file with content.")
		return
	}
	if int64(len(data)) > maxAttachmentBytes {
		writeErr(w, http.StatusRequestEntityTooLarge, "Files must be 10 MB or smaller.")
		return
	}
	cardID := strings.TrimSpace(r.FormValue("cardId"))
	name := path.Base(strings.ReplaceAll(strings.TrimSpace(header.Filename), "\\", "/"))
	if name == "" || name == "." || name == "/" {
		name = "attachment"
	}
	runes := []rune(name)
	if len(runes) > 180 {
		name = string(runes[:180])
	}
	mimeType := strings.TrimSpace(header.Header.Get("Content-Type"))
	if mimeType == "" || strings.EqualFold(mimeType, "application/octet-stream") {
		mimeType = http.DetectContentType(data)
	}
	id, err := auth.NewID("att")
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the attachment.")
		return
	}
	createdAt := store.FormatTime(s.now())
	rec := &store.AttachmentRecord{
		ID:          id,
		WorkspaceID: wsID,
		BoardID:     boardID,
		CardID:      cardID,
		Name:        name,
		Mime:        mimeType,
		Size:        int64(len(data)),
		CreatedAt:   createdAt,
	}
	if err := s.store.SaveAttachment(ctx, rec, data); err != nil {
		writeErr(w, http.StatusInternalServerError, "Could not save the attachment.")
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"attachment": map[string]any{
			"id":        rec.ID,
			"name":      rec.Name,
			"mime":      rec.Mime,
			"size":      rec.Size,
			"dataUrl":   "/api/attachments/" + rec.ID,
			"createdAt": rec.CreatedAt,
		},
	})
}

// handleGetAttachment serves one attachment file only after the signed-in user
// passes the board read permission check for the board that owns it.
func (s *Server) handleGetAttachment(w http.ResponseWriter, r *http.Request) {
	user, _, ok := s.requireUser(w, r)
	if !ok {
		return
	}
	m, ok := s.requireMembership(w, r, user)
	if !ok {
		return
	}
	ctx := r.Context()
	rec, err := s.store.GetAttachment(ctx, r.PathValue("id"))
	if err != nil || rec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Attachment not found.")
		return
	}
	boardRec, err := s.store.GetBoard(ctx, rec.BoardID)
	if err != nil || boardRec.WorkspaceID != m.WorkspaceID {
		writeErr(w, http.StatusNotFound, "Attachment not found.")
		return
	}
	meta, err := parseBoardMeta([]byte(boardRec.Data))
	if err != nil {
		writeErr(w, http.StatusInternalServerError, "Board data is damaged.")
		return
	}
	if !canReadBoard(m.Role, meta, user.ID) {
		writeErr(w, http.StatusForbidden, "You do not have access to this attachment.")
		return
	}
	filePath, err := s.store.AttachmentFilePath(rec.ID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "Attachment not found.")
		return
	}
	f, err := os.Open(filePath)
	if err != nil {
		writeErr(w, http.StatusNotFound, "Attachment not found.")
		return
	}
	defer f.Close()
	stat, err := f.Stat()
	if err != nil || stat.IsDir() {
		writeErr(w, http.StatusNotFound, "Attachment not found.")
		return
	}
	contentType := rec.Mime
	if strings.TrimSpace(contentType) == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=60")
	if disposition := mime.FormatMediaType("inline", map[string]string{"filename": rec.Name}); disposition != "" {
		w.Header().Set("Content-Disposition", disposition)
	} else {
		w.Header().Set("Content-Disposition", "inline")
	}
	http.ServeContent(w, r, rec.Name, stat.ModTime(), f)
}
