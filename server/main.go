// Command kando is the Kando team server: a Go + SQLite server that serves the
// Kando web app and syncs boards for a team. In the default self-hosted mode
// it runs one workspace; with KANDO_MODE=hosted it runs many customer
// workspaces with hosted sign-up and billing.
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
	"strconv"
	"strings"
	"syscall"
	"time"

	"kando/internal/access"
	"kando/internal/licensing"
	"kando/internal/server"
	"kando/internal/store"
)

// Version is printed by "kando version" and sent by /api/health. Release
// builds set it with -ldflags "-X main.Version=<version>".
var Version = "1.1.0"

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
  kando serve [--port 8080] [--bind 0.0.0.0] [--data-dir ./kando-data]
  kando backup [--data-dir ./kando-data]
  kando restore [--data-dir ./kando-data] <backup-file.json>
  kando seed
  kando version

Environment (self-hosted default):
  PORT          Port to listen on (default 8080)
  KANDO_BIND    Address to listen on (default all network interfaces; use 127.0.0.1 for this computer only)
  DATA_DIR      Data folder for kando.db and backups (default ./kando-data)
  KANDO_WEB_DIR Optional folder with a built web app to serve instead of the embedded one
  KANDO_SECURE_COOKIES Set to 1 to force Secure cookies when TLS ends at a proxy that does not set X-Forwarded-Proto
  KANDO_LICENSE_SEED   Signing seed for license keys (required in hosted mode or with KANDO_PRODUCTION=1)

Hosted mode (KANDO_MODE=hosted):
  KANDO_MODE=hosted        Run many separate customer workspaces on one server
  KANDO_BASE_URL           Public base URL used in email links (for example https://app.example.com)
  KANDO_OPERATOR_EMAILS    Comma-separated operator emails allowed into the owner console
  KANDO_PRODUCTION=1       Refuse to start without a real KANDO_LICENSE_SEED
  KANDO_BILLING_PROVIDER   test (default) or stripe
  STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_PRO, STRIPE_PRICE_TEAM
                           Stripe settings. Missing keys fall back to the built-in test provider.
  KANDO_SMTP_HOST, KANDO_SMTP_PORT, KANDO_SMTP_USER, KANDO_SMTP_PASS, KANDO_SMTP_FROM
                           SMTP sender. Without a host, email is logged to the console and the outbox.`)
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
	case "seed":
		return runSeed()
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

// runSeed prints a new random KANDO_LICENSE_SEED value. It never writes the
// seed into the project folder.
func runSeed() int {
	seed, err := licensing.GenerateSeed()
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not generate a seed:", err)
		return 1
	}
	fmt.Println(seed)
	fmt.Fprintln(os.Stderr, "Save this as KANDO_LICENSE_SEED in your server secrets. Keep it private: anyone with this seed can sign license keys.")
	return 0
}

func runServe(args []string) int {
	flags := flag.NewFlagSet("serve", flag.ContinueOnError)
	port := flags.String("port", envOr("PORT", "8080"), "port to listen on")
	bind := flags.String("bind", "", "address to listen on (default all network interfaces; use 127.0.0.1 for this computer only)")
	dataDir := flags.String("data-dir", envOr("DATA_DIR", "./kando-data"), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	listenHost, err := access.ResolveBind(*bind, os.Getenv(access.BindEnv))
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not start the server:", err)
		return 2
	}
	webDir := os.Getenv("KANDO_WEB_DIR")
	var webFS fs.FS
	sub, err := fs.Sub(embeddedWeb, "web")
	if err == nil {
		webFS = sub
	}
	addr := access.ListenAddr(listenHost, *port)
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Could not listen on %s: %v\n", addr, err)
		return 1
	}
	actualPort := 0
	if tcpAddr, ok := listener.Addr().(*net.TCPAddr); ok {
		actualPort = tcpAddr.Port
	}
	srv, err := server.New(server.Config{
		DataDir:    *dataDir,
		WebFS:      webFS,
		WebDir:     webDir,
		Version:    Version,
		ListenHost: listenHost,
		ListenPort: actualPort,
	})
	if err != nil {
		_ = listener.Close()
		fmt.Fprintln(os.Stderr, "Could not start the server:", err)
		return 1
	}
	defer srv.Close()

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	srv.StartBackground(ctx)

	httpServer := &http.Server{
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	absData := srv.Store().DataDir
	webMode := "embedded"
	if webDir != "" {
		webMode = "folder " + webDir
	}
	mode := srv.Mode()
	listen := access.BuildListenInfo(listenHost, actualPort)
	log.Printf("Kando team server %s (%s mode)", Version, mode)
	if listen.AllInterfaces || listen.LocalhostOnly {
		log.Printf("  Local:   %s", listen.LoopbackURL)
	} else {
		log.Printf("  Local:   http://%s", net.JoinHostPort(listen.Host, strconv.Itoa(actualPort)))
	}
	if listen.LocalhostOnly {
		log.Printf("  Access:  localhost only. Restart with --bind 0.0.0.0 (or KANDO_BIND=0.0.0.0) to let other devices on your Wi-Fi connect.")
	} else if listen.AllInterfaces {
		for _, network := range access.DetectAddresses(actualPort, listenHost) {
			if network.Reachable {
				log.Printf("  Network: %s", network.URL)
			}
		}
	} else {
		log.Printf("  Network: http://%s", net.JoinHostPort(listen.Host, strconv.Itoa(actualPort)))
	}
	log.Printf("  Data:    %s", absData)
	log.Printf("  Web:     %s", webMode)
	if mode == server.ModeHosted {
		provider := srv.BillingProvider()
		billingName := "test"
		if provider != nil {
			billingName = provider.Name()
		}
		log.Printf("  Billing: %s (test mode: %v)", billingName, provider != nil && provider.TestMode())
		mailerName := os.Getenv("KANDO_SMTP_HOST")
		if strings.TrimSpace(mailerName) == "" {
			log.Printf("  Email:   console + outbox (SMTP not configured)")
		} else {
			log.Printf("  Email:   SMTP host %s", strings.TrimSpace(mailerName))
		}
		if licensing.UsingDevSeed() {
			log.Printf("  Seed:    NOT configured")
		} else {
			log.Printf("  Seed:    configured from KANDO_LICENSE_SEED")
		}
		log.Printf("  Backups: %s/<workspace-id>/", filepath.Join(absData, "backups"))
	} else {
		log.Printf("  Backups: %s", filepath.Join(absData, "backups"))
	}
	if note := srv.BillingNote(); note != "" {
		log.Printf("  Note:    %s", note)
	}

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
	now := time.Now()
	if strings.EqualFold(strings.TrimSpace(os.Getenv("KANDO_MODE")), "hosted") {
		spaces, err := st.ListWorkspaces(context.Background())
		if err != nil {
			fmt.Fprintln(os.Stderr, "Backup failed:", err)
			return 1
		}
		for _, ws := range spaces {
			path, err := st.WriteWorkspaceDailyBackup(context.Background(), ws.ID, now)
			if err != nil {
				fmt.Fprintln(os.Stderr, "Backup failed:", err)
				return 1
			}
			fmt.Println("Backup is ready: " + path)
		}
		return 0
	}
	path, err := st.WriteDailyBackup(context.Background(), now)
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
