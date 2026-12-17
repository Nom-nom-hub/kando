// Command kando is the Kando team server: a self-hosted Go + SQLite server
// that serves the Kando web app and syncs boards for a small team.
package main

import (
	"context"
	"embed"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"kando/internal/server"
	"kando/internal/store"
)

// Version is printed by "kando version" and sent by /api/health.
const Version = "1.0.0"

//go:embed all:web
var embeddedWeb embed.FS

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	os.Exit(run(os.Args[1:]))
}

func usage() {
	fmt.Fprintln(os.Stderr, `Kando team server

Usage:
  kando serve [--port 8080] [--data-dir ./kando-data]
  kando backup [--data-dir ./kando-data]
  kando restore [--data-dir ./kando-data] <backup-file.json>
  kando version

Environment:
  PORT          Port to listen on (default 8080)
  DATA_DIR      Data folder for kando.db and backups (default ./kando-data)
  KANDO_WEB_DIR Optional folder with a built web app to serve instead of the embedded one
  KANDO_SECURE_COOKIES Set to 1 to force Secure cookies when TLS ends at a proxy that does not set X-Forwarded-Proto`)
}

func run(args []string) int {
	if len(args) == 0 {
		usage()
		return 2
	}
	switch args[0] {
	case "serve":
		return runServe(args[1:])
	case "backup":
		return runBackup(args[1:])
	case "restore":
		return runRestore(args[1:])
	case "version", "--version", "-v":
		fmt.Println("Kando team server " + Version)
		return 0
	case "help", "--help", "-h":
		usage()
		return 0
	default:
		fmt.Fprintf(os.Stderr, "Unknown command: %s\n\n", args[0])
		usage()
		return 2
	}
}

func runServe(args []string) int {
	flags := flag.NewFlagSet("serve", flag.ContinueOnError)
	port := flags.String("port", envOr("PORT", "8080"), "port to listen on")
	dataDir := flags.String("data-dir", envOr("DATA_DIR", "./kando-data"), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	webDir := os.Getenv("KANDO_WEB_DIR")
	var webFS fs.FS
	sub, err := fs.Sub(embeddedWeb, "web")
	if err == nil {
		webFS = sub
	}
	srv, err := server.New(server.Config{
		DataDir: *dataDir,
		WebFS:   webFS,
		WebDir:  webDir,
		Version: Version,
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not start the server:", err)
		return 1
	}
	defer srv.Close()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	srv.StartBackground(ctx)

	addr := ":" + *port
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Could not listen on port %s: %v\n", *port, err)
		return 1
	}
	httpServer := &http.Server{
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	absData := srv.Store().DataDir
	webMode := "embedded"
	if webDir != "" {
		webMode = "folder " + webDir
	}
	log.Printf("Kando team server %s", Version)
	log.Printf("  Local:   http://localhost:%s", *port)
	for _, ip := range lanIPs() {
		log.Printf("  Network: http://%s:%s", ip, *port)
	}
	log.Printf("  Data:    %s", absData)
	log.Printf("  Web:     %s", webMode)
	log.Printf("  Backups: %s", filepath.Join(absData, "backups"))

	go func() {
		<-ctx.Done()
		shutdownCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		_ = httpServer.Shutdown(shutdownCtx)
	}()

	if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		fmt.Fprintln(os.Stderr, "Server stopped with an error:", err)
		return 1
	}
	log.Println("Kando team server stopped.")
	return 0
}

func runBackup(args []string) int {
	flags := flag.NewFlagSet("backup", flag.ContinueOnError)
	dataDir := flags.String("data-dir", envOr("DATA_DIR", "./kando-data"), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	st, err := store.Open(*dataDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not open the data folder:", err)
		return 1
	}
	defer st.Close()
	path, err := st.WriteDailyBackup(context.Background(), time.Now())
	if err != nil {
		fmt.Fprintln(os.Stderr, "Backup failed:", err)
		return 1
	}
	fmt.Println("Backup is ready: " + path)
	return 0
}

func runRestore(args []string) int {
	flags := flag.NewFlagSet("restore", flag.ContinueOnError)
	dataDir := flags.String("data-dir", envOr("DATA_DIR", "./kando-data"), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	if flags.NArg() < 1 {
		fmt.Fprintln(os.Stderr, "Usage: kando restore [--data-dir ./kando-data] <backup-file.json>")
		return 2
	}
	file := flags.Arg(0)
	if err := server.RestoreFromFile(context.Background(), *dataDir, file); err != nil {
		fmt.Fprintln(os.Stderr, "Restore failed:", err)
		return 1
	}
	abs, _ := filepath.Abs(*dataDir)
	fmt.Printf("Restored %s into %s\n", file, abs)
	fmt.Println("Start the server again with: kando serve")
	fmt.Println("All sessions were cleared, so everyone signs in again.")
	return 0
}

func lanIPs() []string {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return nil
	}
	var out []string
	for _, addr := range addrs {
		ipNet, ok := addr.(*net.IPNet)
		if !ok || ipNet.IP.IsLoopback() {
			continue
		}
		if ip4 := ipNet.IP.To4(); ip4 != nil && !ip4.IsLinkLocalUnicast() {
			out = append(out, ip4.String())
		}
	}
	return out
}
