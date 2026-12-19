package server

import (
	"bytes"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"
	"time"
)

const teamFlagScript = `<script>window.__KANDO_TEAM__=true;</script>`
const desktopFlagScript = `<script>window.__KANDO_DESKTOP__=true;</script>`

var extraMimeTypes = map[string]string{
	".html":        "text/html; charset=utf-8",
	".js":          "text/javascript; charset=utf-8",
	".mjs":         "text/javascript; charset=utf-8",
	".css":         "text/css; charset=utf-8",
	".json":        "application/json; charset=utf-8",
	".svg":         "image/svg+xml",
	".png":         "image/png",
	".jpg":         "image/jpeg",
	".jpeg":        "image/jpeg",
	".webp":        "image/webp",
	".ico":         "image/x-icon",
	".woff":        "font/woff",
	".woff2":       "font/woff2",
	".ttf":         "font/ttf",
	".webmanifest": "application/manifest+json",
	".map":         "application/json; charset=utf-8",
	".txt":         "text/plain; charset=utf-8",
}

func contentTypeFor(name string) string {
	ext := strings.ToLower(path.Ext(name))
	if ct, ok := extraMimeTypes[ext]; ok {
		return ct
	}
	if ct := mime.TypeByExtension(ext); ct != "" {
		return ct
	}
	return "application/octet-stream"
}

func (s *Server) staticFS() fs.FS {
	if s.webDir != "" {
		return os.DirFS(s.webDir)
	}
	return s.webFS
}

// handleStatic serves the built web app from the embedded files or from a
// folder (KANDO_WEB_DIR). Unknown paths without a file extension fall back to
// index.html so links such as /invite/<token> open the app.
func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "Method not allowed.", http.StatusMethodNotAllowed)
		return
	}
	root := s.staticFS()
	if root == nil {
		s.writeSetupPage(w)
		return
	}
	upath := path.Clean("/" + r.URL.Path)
	rel := strings.TrimPrefix(upath, "/")
	if rel == "" || rel == "." || rel == "index.html" {
		s.serveIndex(w, r, root)
		return
	}
	info, err := fs.Stat(root, rel)
	if err == nil && !info.IsDir() {
		data, readErr := fs.ReadFile(root, rel)
		if readErr != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", contentTypeFor(rel))
		if strings.HasPrefix(rel, "assets/") {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		if r.Method == http.MethodHead {
			w.Header().Set("Content-Length", "")
			return
		}
		http.ServeContent(w, r, path.Base(rel), time.Time{}, bytes.NewReader(data))
		return
	}
	if err != nil && path.Ext(rel) != "" {
		http.NotFound(w, r)
		return
	}
	s.serveIndex(w, r, root)
}

func (s *Server) serveIndex(w http.ResponseWriter, r *http.Request, root fs.FS) {
	data, err := fs.ReadFile(root, "index.html")
	if err != nil {
		s.writeSetupPage(w)
		return
	}
	// Tell the web app that a team server serves it; local builds never get this flag.
	flags := []byte{}
	if !bytes.Contains(data, []byte("__KANDO_TEAM__")) {
		flags = append(flags, teamFlagScript...)
	}
	if s.desktop && !bytes.Contains(data, []byte("__KANDO_DESKTOP__")) {
		flags = append(flags, desktopFlagScript...)
	}
	if len(flags) > 0 {
		if idx := bytes.Index(data, []byte("</head>")); idx >= 0 {
			data = append(append(append([]byte{}, data[:idx]...), flags...), data[idx:]...)
		} else {
			data = append(flags, data...)
		}
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(data)
	}
}

func (s *Server) writeSetupPage(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kando team server</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1.25rem;line-height:1.5;color:#1d2a26}h1{font-size:1.5rem}code{background:#eef2ef;padding:.15rem .35rem;border-radius:.3rem}</style>
</head><body>
<h1>Kando team server is running</h1>
<p>The web app is not embedded in this binary yet.</p>
<p>Build the web app and copy it into <code>server/web</code>, then build the server again:</p>
<pre><code>npm install
npm run build
node scripts/sync-server-web.mjs
cd server &amp;&amp; go build -o kando .</code></pre>
<p>Or start the server with <code>KANDO_WEB_DIR=/path/to/dist</code> to serve a built folder.</p>
<p>The API is ready at <code>/api/health</code>.</p>
</body></html>`))
}
