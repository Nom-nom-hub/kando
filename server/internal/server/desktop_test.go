package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func newDesktopTestEnv(t *testing.T, token string) (*Server, *httptest.Server, chan struct{}) {
	t.Helper()
	dir := t.TempDir()
	webFS := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><html><head><title>Kando</title></head><body><div id=\"root\"></div></body></html>")},
	}
	shutdown := make(chan struct{}, 1)
	clock := &testClock{t: time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)}
	s, err := New(Config{
		DataDir:      dir,
		WebFS:        webFS,
		Now:          clock.Now,
		Version:      "test",
		Desktop:      true,
		DesktopToken: token,
		OnDesktopShutdown: func() {
			select {
			case shutdown <- struct{}{}:
			default:
			}
		},
	})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(func() {
		ts.Close()
		_ = s.Close()
	})
	return s, ts, shutdown
}

func TestDesktopAuthSignsInAndInjectsFlag(t *testing.T) {
	_, ts, _ := newDesktopTestEnv(t, "secret-token")
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}

	// A wrong token never creates a session.
	resp, err := client.Get(ts.URL + "/__kando_desktop/auth?token=wrong")
	if err != nil {
		t.Fatalf("GET auth: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("wrong token status = %d, want 403", resp.StatusCode)
	}

	resp, err = client.Get(ts.URL + "/__kando_desktop/auth?token=secret-token")
	if err != nil {
		t.Fatalf("GET auth: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("auth status = %d, want 200 after redirect", resp.StatusCode)
	}
	if !strings.Contains(string(body), "window.__KANDO_TEAM__=true") ||
		!strings.Contains(string(body), "window.__KANDO_DESKTOP__=true") {
		t.Fatalf("desktop index is missing the desktop flags: %s", body)
	}

	// The cookie stays signed in and the workspace is ready without a wizard.
	resp, err = client.Get(ts.URL + "/api/setup")
	if err != nil {
		t.Fatalf("GET setup: %v", err)
	}
	var setup SetupStatus
	_ = json.NewDecoder(resp.Body).Decode(&setup)
	_ = resp.Body.Close()
	if !setup.SetupComplete || !setup.Authenticated || !setup.IsAdmin || setup.ServerName != "Kando" {
		t.Fatalf("desktop setup = %+v", setup)
	}

	resp, err = client.Get(ts.URL + "/api/auth/me")
	if err != nil {
		t.Fatalf("GET me: %v", err)
	}
	var me struct {
		Authenticated bool `json:"authenticated"`
		Role          string
		Server        ServerInfo `json:"server"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&me)
	_ = resp.Body.Close()
	if !me.Authenticated || me.Server.Mode != ModeSelfHosted {
		t.Fatalf("desktop me = %+v", me)
	}
}

func TestDesktopAuthIsOnlyAvailableInDesktopMode(t *testing.T) {
	env := newTestEnv(t, nil)
	resp, err := http.Get(env.http.URL + "/__kando_desktop/auth?token=x")
	if err != nil {
		t.Fatalf("GET auth: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("self-hosted auth route status = %d, want 404", resp.StatusCode)
	}
}

func TestDesktopShutdownRequiresTokenAndCallsHandler(t *testing.T) {
	_, ts, shutdown := newDesktopTestEnv(t, "secret-token")

	req, _ := http.NewRequestWithContext(context.Background(), http.MethodPost, ts.URL+"/__kando_desktop/shutdown", bytes.NewReader(nil))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST shutdown without token: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusForbidden {
		t.Fatalf("shutdown without token status = %d, want 403", resp.StatusCode)
	}

	req, _ = http.NewRequestWithContext(context.Background(), http.MethodPost, ts.URL+"/__kando_desktop/shutdown", bytes.NewReader(nil))
	req.Header.Set(desktopHeader, "secret-token")
	resp, err = http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST shutdown: %v", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("shutdown status = %d, want 200", resp.StatusCode)
	}
	select {
	case <-shutdown:
	case <-time.After(time.Second):
		t.Fatal("desktop shutdown handler was not called")
	}
}
