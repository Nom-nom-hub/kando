package server

import (
	"bytes"
	"context"
	"errors"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"kando/internal/auth"
	"kando/internal/email"
	"kando/internal/store"
)

func tokenFromResetEmail(t *testing.T, msg email.Message) string {
	t.Helper()
	for _, field := range strings.Fields(msg.Text) {
		idx := strings.Index(field, "/reset-password?token=")
		if idx < 0 {
			continue
		}
		raw := strings.TrimRight(field[idx:], ".,\r\n")
		u, err := url.Parse(raw)
		if err != nil {
			continue
		}
		if token := u.Query().Get("token"); token != "" {
			return token
		}
	}
	t.Fatalf("reset email has no reset link: %s", msg.Text)
	return ""
}

func TestPasswordResetRequestNeverRevealsAccountsAndSendsOnce(t *testing.T) {
	env := newTestEnv(t, nil)
	capture := &email.CaptureSender{}
	env.srv.mailer = capture
	admin := env.client()
	admin.signup("alice@example.com", "Alice Admin")
	otherSession := env.client()
	otherSession.login("alice@example.com", "password123")

	anon := env.client()
	existingBody := anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	missingBody := anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "nobody@example.com"}, http.StatusOK)
	if string(existingBody) != string(missingBody) {
		t.Fatalf("reset response differs for existing vs missing account:\nexisting: %s\nmissing:  %s", existingBody, missingBody)
	}
	if len(capture.Messages) != 1 {
		t.Fatalf("captured emails = %d, want 1", len(capture.Messages))
	}
	msg := capture.Messages[0]
	if msg.To != "alice@example.com" || msg.Subject != "Reset your Kando password" {
		t.Fatalf("reset email envelope: %+v", msg)
	}
	token := tokenFromResetEmail(t, msg)
	if token == "" {
		t.Fatal("empty reset token")
	}
	ctx := context.Background()
	if _, err := env.srv.store.GetPasswordReset(ctx, token); !errors.Is(err, store.ErrNotFound) {
		t.Fatalf("raw token lookup error = %v, want ErrNotFound (token must be hashed at rest)", err)
	}
	rec, err := env.srv.store.GetPasswordReset(ctx, auth.HashToken(token))
	if err != nil {
		t.Fatalf("hashed token lookup: %v", err)
	}
	wantExpiry := store.FormatTime(env.clock.Now().Add(60 * time.Minute))
	if rec.ExpiresAt != wantExpiry || rec.UsedAt != "" {
		t.Fatalf("reset record expiry=%q used=%q, want expiry=%q", rec.ExpiresAt, rec.UsedAt, wantExpiry)
	}

	// Weak password is rejected and does not consume the token.
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": token, "password": "short"}, http.StatusBadRequest)
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": token, "password": "newpassword456"}, http.StatusOK)

	// Both earlier sessions are revoked and the old password stops working.
	admin.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	otherSession.must("GET", "/api/sync", nil, http.StatusUnauthorized)
	login := env.client()
	if status, _ := login.do("POST", "/api/auth/login", map[string]string{"email": "alice@example.com", "password": "password123"}); status != http.StatusUnauthorized {
		t.Fatalf("old password login status = %d, want 401", status)
	}
	login.login("alice@example.com", "newpassword456")

	// The link is single-use.
	reuse := env.client()
	reuse.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": token, "password": "anotherpass789"}, http.StatusGone)
}

func TestPasswordResetTokenExpiresAfterSixtyMinutes(t *testing.T) {
	env := newTestEnv(t, nil)
	capture := &email.CaptureSender{}
	env.srv.mailer = capture
	env.client().signup("alice@example.com", "Alice Admin")

	anon := env.client()
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	if len(capture.Messages) != 1 {
		t.Fatalf("captured emails = %d, want 1", len(capture.Messages))
	}
	token := tokenFromResetEmail(t, capture.Messages[0])
	env.clock.Advance(61 * time.Minute)
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": token, "password": "newpassword456"}, http.StatusGone)
	login := env.client()
	login.login("alice@example.com", "password123")
}

func TestPasswordResetNewRequestInvalidatesOlderLink(t *testing.T) {
	env := newTestEnv(t, nil)
	capture := &email.CaptureSender{}
	env.srv.mailer = capture
	env.client().signup("alice@example.com", "Alice Admin")
	anon := env.client()
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	if len(capture.Messages) != 2 {
		t.Fatalf("captured emails = %d, want 2", len(capture.Messages))
	}
	first := tokenFromResetEmail(t, capture.Messages[0])
	second := tokenFromResetEmail(t, capture.Messages[1])
	if first == second {
		t.Fatal("two reset links reused the same token")
	}
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": first, "password": "newpassword456"}, http.StatusGone)
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": second, "password": "newpassword456"}, http.StatusOK)
}

func TestPasswordResetRateLimit(t *testing.T) {
	env := newTestEnv(t, nil)
	env.srv.mailer = &email.CaptureSender{}
	env.srv.passwordResetLimit = 2
	env.srv.passwordResetWindow = 15 * time.Minute
	env.client().signup("alice@example.com", "Alice Admin")
	anon := env.client()
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusTooManyRequests)
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "other@example.com"}, http.StatusTooManyRequests)
	env.clock.Advance(16 * time.Minute)
	anon.must("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"}, http.StatusOK)
}

func TestPasswordResetWithoutSMTPLogsLinkAndReturns501(t *testing.T) {
	env := newTestEnv(t, nil)
	var logs bytes.Buffer
	env.srv.mailer = email.LogSender{Logger: log.New(&logs, "", 0)}
	env.client().signup("alice@example.com", "Alice Admin")

	anon := env.client()
	status, existingBody := anon.do("POST", "/api/auth/password-reset", map[string]string{"email": "alice@example.com"})
	if status != http.StatusNotImplemented {
		t.Fatalf("disabled SMTP status = %d, want 501; body: %s", status, existingBody)
	}
	status, missingBody := anon.do("POST", "/api/auth/password-reset", map[string]string{"email": "nobody@example.com"})
	if status != http.StatusNotImplemented || string(existingBody) != string(missingBody) {
		t.Fatalf("disabled SMTP responses differ or status wrong: %d %s / %d %s", status, existingBody, status, missingBody)
	}
	if !strings.Contains(string(existingBody), "Email sending is not set up") {
		t.Fatalf("501 body does not explain disabled email: %s", existingBody)
	}
	match := regexp.MustCompile(`/reset-password\?token=([A-Za-z0-9_\-]+)`).FindStringSubmatch(logs.String())
	if len(match) != 2 {
		t.Fatalf("console log has no reset link: %s", logs.String())
	}
	token := match[1]
	if strings.Count(logs.String(), "/reset-password?token=") != 1 {
		t.Fatalf("console log leaked a link for a missing account: %s", logs.String())
	}
	anon.must("POST", "/api/auth/password-reset/confirm", map[string]string{"token": token, "password": "newpassword456"}, http.StatusOK)
	env.client().login("alice@example.com", "newpassword456")
}
