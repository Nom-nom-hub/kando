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
	"net/url"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"kando/internal/access"
	"kando/internal/licensing"
	"kando/internal/mcp"
	"kando/internal/server"
	"kando/internal/store"
	"kando/internal/updater"
)

// Version is printed by "kando version" and sent by /api/health. Release
// builds set it with -ldflags "-X main.Version=<version>".
var Version = "1.2.2"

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
  kando mcp [--url http://localhost:8080] [--token kando_pat_...]
  kando backup [--data-dir ./kando-data] [--label pre-update]
  kando restore [--data-dir ./kando-data] <backup-file.json>
  kando migrate [--data-dir ./kando-data]
  kando seed
  kando version

Environment (self-hosted default):
  PORT          Port to listen on (default 8080)
  KANDO_BIND    Address to listen on (default all network interfaces; use 127.0.0.1 for this computer only)
  DATA_DIR      Data folder for kando.db, backups and attachments (default ./kando-data)
  KANDO_DATA_DIR  Same as DATA_DIR but takes precedence when both are set
  KANDO_WEB_DIR Optional folder with a built web app to serve instead of the embedded one
  KANDO_SECURE_COOKIES Set to 1 to force Secure cookies when TLS ends at a proxy that does not set X-Forwarded-Proto
  KANDO_UPDATE_FEED    Update feed URL (default https://nom-nom-hub.github.io/kando-landing/updates.json).
                       Set off to disable all update checks and notices
  KANDO_URL, KANDO_TOKEN  Server URL and workspace token for "kando mcp"
  KANDO_LICENSE_SEED   Signing seed for license keys (required in hosted mode or with KANDO_PRODUCTION=1)
  KANDO_OWNER_PRO=1    Owner/testing switch for a self-hosted server: treat the workspace as Team (owner mode) with all Pro/Team features and no billing. Off by default; ignored in hosted mode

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
	case "mcp":
		return runMCP(args[1:])
	case "backup":
		return runBackup(args[1:])
	case "restore":
		return runRestore(args[1:])
	case "migrate":
		return runMigrate(args[1:])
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

// runMCP starts the stdio MCP server for AI agents. It reads newline-delimited
// JSON-RPC 2.0 on stdin, writes responses on stdout, and talks to a running
// Kando server with a workspace personal access token.
func runMCP(args []string) int {
	flags := flag.NewFlagSet("mcp", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	serverURL := flags.String("url", envOr("KANDO_URL", ""), "Kando server URL (or KANDO_URL)")
	token := flags.String("token", envOr("KANDO_TOKEN", ""), "workspace token (or KANDO_TOKEN)")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if flags.NArg() > 0 {
		fmt.Fprintln(os.Stderr, "Usage: kando mcp [--url http://localhost:8080] [--token kando_pat_...]")
		return 2
	}
	base := strings.TrimRight(strings.TrimSpace(*serverURL), "/")
	secret := strings.TrimSpace(*token)
	if base == "" {
		fmt.Fprintln(os.Stderr, "KANDO_URL is required. Set KANDO_URL=http://localhost:8080 or pass --url. Use the address of your running Kando server.")
		return 2
	}
	parsed, err := url.Parse(base)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		fmt.Fprintln(os.Stderr, "KANDO_URL must be an http:// or https:// address, for example http://localhost:8080.")
		return 2
	}
	if secret == "" {
		fmt.Fprintln(os.Stderr, "KANDO_TOKEN is required. Create a workspace token in Kando settings, then set KANDO_TOKEN or pass --token.")
		return 2
	}
	err = mcp.Run(context.Background(), mcp.Config{ServerURL: base, Token: secret, Version: Version}, os.Stdin, os.Stdout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "kando mcp stopped:", err)
		return 1
	}
	return 0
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

const updateWorkerEnv = "KANDO_UPDATE_WORKER"

func runServe(args []string) int {
	if os.Getenv(updateWorkerEnv) == "1" {
		return runWorker(args)
	}
	exe, err := os.Executable()
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not find the Kando binary:", err)
		return 1
	}
	exe, err = filepath.Abs(exe)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not find the Kando binary:", err)
		return 1
	}
	return runSupervisor(exe, append([]string{"serve"}, args...))
}

type workerProcess struct {
	cmd    *exec.Cmd
	wait   chan error
	exited bool
}

func startWorker(exe string, workerArgs []string) (*workerProcess, error) {
	cmd := exec.Command(exe, workerArgs...)
	cmd.Env = append(os.Environ(), updateWorkerEnv+"=1")
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		return nil, err
	}
	proc := &workerProcess{cmd: cmd, wait: make(chan error, 1)}
	go func() { proc.wait <- cmd.Wait() }()
	return proc, nil
}

func (p *workerProcess) stop() {
	if p == nil || p.exited {
		return
	}
	_ = p.cmd.Process.Kill()
	<-p.wait
	p.exited = true
}

func workerExitCode(err error) int {
	if err == nil {
		return 0
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return exitErr.ExitCode()
	}
	return 1
}

// waitForWorkerVersion polls /api/health until the worker reports wantVersion.
// It forwards termination signals to the worker and says whether the worker
// exited early (consuming its wait result).
func waitForWorkerVersion(proc *workerProcess, plan updater.Plan, wantVersion string, sigCh <-chan os.Signal) (err error, gotSignal bool, exitedEarly bool) {
	deadline := time.Now().Add(25 * time.Second)
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	for {
		select {
		case sig := <-sigCh:
			if proc != nil && !proc.exited {
				_ = proc.cmd.Process.Signal(sig)
				<-proc.wait
				proc.exited = true
			}
			return nil, true, false
		case <-proc.wait:
			proc.exited = true
			return errors.New("Kando stopped before it was ready"), false, true
		case <-ticker.C:
			probeCtx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
			version, probeErr := updater.ProbeHealth(probeCtx, client, plan.HealthURL)
			cancel()
			if probeErr == nil && version == wantVersion {
				return nil, false, false
			}
			if time.Now().After(deadline) {
				if probeErr != nil {
					return errors.New("Kando did not answer on the same port with the expected version"), false, false
				}
				return fmt.Errorf("Kando reported version %s instead of %s", version, wantVersion), false, false
			}
		}
	}
}

// runSupervisor keeps one worker running and applies staged updates after the
// worker shuts down cleanly. It swaps the binary, checks the new version over
// /api/health, and rolls back to the old binary and worker on any failure.
func runSupervisor(exe string, workerArgs []string) int {
	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(sigCh)
	proc, err := startWorker(exe, workerArgs)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not start Kando:", err)
		return 1
	}
	for {
		select {
		case sig := <-sigCh:
			if !proc.exited {
				_ = proc.cmd.Process.Signal(sig)
				<-proc.wait
				proc.exited = true
			}
			return 0
		case waitErr := <-proc.wait:
			proc.exited = true
			code := workerExitCode(waitErr)
			if code != updater.ExitRestartRequested {
				return code
			}
		}

		planPath := updater.PlanPath(exe)
		plan, planErr := updater.ReadPlan(planPath)
		_ = os.Remove(planPath)
		if planErr != nil {
			log.Printf("Kando update: could not read the restart plan: %v", planErr)
			proc, err = startWorker(exe, workerArgs)
			if err != nil {
				fmt.Fprintln(os.Stderr, "Could not start Kando after the update:", err)
				return 1
			}
			continue
		}
		// The supervisor owns the real binary path and rollback path.
		plan.BinaryPath = exe
		plan.RollbackPath = exe + ".rollback"
		failReason := ""
		swapErr := updater.SwapBinary(plan.BinaryPath, plan.StagedBinary, plan.RollbackPath)
		if swapErr != nil {
			// SwapBinary already put the old binary back if needed.
			failReason = swapErr.Error()
		} else {
			next, startErr := startWorker(exe, workerArgs)
			if startErr != nil {
				failReason = "the new Kando could not start"
				if rollbackErr := updater.RollbackBinary(plan.BinaryPath, plan.RollbackPath); rollbackErr != nil {
					failReason += "; " + rollbackErr.Error()
				}
			} else {
				readyErr, gotSignal, exitedEarly := waitForWorkerVersion(next, plan, plan.Version, sigCh)
				if gotSignal {
					return 0
				}
				if readyErr == nil {
					entry := updater.SuccessEntry(plan, time.Now())
					if err := server.RecordUpdateResult(plan.DataDir, entry); err != nil {
						log.Printf("Kando update: could not save update history: %v", err)
					}
					updater.CleanupStaging(plan.StagedBinary)
					log.Printf("Kando update: %s", entry.Message)
					proc = next
					continue
				}
				failReason = readyErr.Error()
				if !exitedEarly {
					next.stop()
				}
				if rollbackErr := updater.RollbackBinary(plan.BinaryPath, plan.RollbackPath); rollbackErr != nil {
					failReason += "; " + rollbackErr.Error()
				}
			}
		}

		// Bring the old version back up on the same port and data folder.
		oldProc, oldStartErr := startWorker(exe, workerArgs)
		if oldStartErr != nil {
			failReason += "; the old Kando could not start"
			entry := updater.FailureEntry(plan, failReason, time.Now())
			if err := server.RecordUpdateResult(plan.DataDir, entry); err != nil {
				log.Printf("Kando update: could not save update history: %v", err)
			}
			log.Printf("Kando update: %s", entry.Message)
			fmt.Fprintln(os.Stderr, "Start Kando again to bring the old version back.")
			return 1
		}
		oldReadyErr, gotSignal, _ := waitForWorkerVersion(oldProc, plan, plan.OldVersion, sigCh)
		if gotSignal {
			return 0
		}
		if oldReadyErr != nil {
			failReason += "; the old Kando did not answer on the same port"
		}
		updater.CleanupStaging(plan.StagedBinary)
		entry := updater.FailureEntry(plan, failReason, time.Now())
		if err := server.RecordUpdateResult(plan.DataDir, entry); err != nil {
			log.Printf("Kando update: could not save update history: %v", err)
		}
		log.Printf("Kando update: %s", entry.Message)
		proc = oldProc
	}
}

func runWorker(args []string) int {
	flags := flag.NewFlagSet("serve", flag.ContinueOnError)
	port := flags.String("port", envOr("PORT", "8080"), "port to listen on")
	bind := flags.String("bind", "", "address to listen on (default all network interfaces; use 127.0.0.1 for this computer only)")
	dataDir := flags.String("data-dir", envOr("KANDO_DATA_DIR", envOr("DATA_DIR", "./kando-data")), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	listenHost, err := access.ResolveBind(*bind, os.Getenv(access.BindEnv))
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not start the server:", err)
		return 2
	}
	desktopMode := os.Getenv("KANDO_DESKTOP") == "1"
	if desktopMode {
		// The desktop sidecar is only reachable from this computer.
		listenHost = "127.0.0.1"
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
	exePath, _ := os.Executable()
	if exePath != "" {
		exePath, _ = filepath.Abs(exePath)
	}
	restartCh := make(chan updater.Plan, 1)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	srv, err := server.New(server.Config{
		DataDir:          *dataDir,
		WebFS:            webFS,
		WebDir:           webDir,
		Version:          Version,
		ListenHost:       listenHost,
		ListenPort:       actualPort,
		UpdateBinaryPath: exePath,
		UpdateRestart: func(plan updater.Plan) {
			select {
			case restartCh <- plan:
			default:
			}
		},
		Desktop:           desktopMode,
		DesktopToken:      os.Getenv("KANDO_DESKTOP_TOKEN"),
		OnDesktopShutdown: stop,
	})
	if err != nil {
		_ = listener.Close()
		fmt.Fprintln(os.Stderr, "Could not start the server:", err)
		return 1
	}
	defer srv.Close()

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
		if srv.OwnerPro() {
			log.Printf("  Owner:   Team (owner) mode on from KANDO_OWNER_PRO=1 - all Pro/Team features, no billing")
		}
		log.Printf("  Backups: %s", filepath.Join(absData, "backups"))
	}
	if note := srv.BillingNote(); note != "" {
		log.Printf("  Note:    %s", note)
	}

	var pendingRestart atomic.Bool
	go func() {
		select {
		case <-ctx.Done():
		case <-restartCh:
			pendingRestart.Store(true)
		}
		shutdownCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		_ = httpServer.Shutdown(shutdownCtx)
	}()

	if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		fmt.Fprintln(os.Stderr, "Server stopped with an error:", err)
		return 1
	}
	if pendingRestart.Load() {
		log.Println("Kando is restarting to apply the update.")
		return updater.ExitRestartRequested
	}
	log.Println("Kando team server stopped.")
	return 0
}

func runBackup(args []string) int {
	flags := flag.NewFlagSet("backup", flag.ContinueOnError)
	dataDir := flags.String("data-dir", envOr("KANDO_DATA_DIR", envOr("DATA_DIR", "./kando-data")), "data folder")
	label := flags.String("label", "", "optional label for a fresh safety backup")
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
	var path string
	if strings.TrimSpace(*label) != "" {
		path, err = st.WriteLabeledBackup(context.Background(), *label, now)
	} else {
		path, err = st.WriteDailyBackup(context.Background(), now)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Backup failed:", err)
		return 1
	}
	fmt.Println("Backup is ready: " + path)
	return 0
}

// runMigrate opens the data folder so the store applies its schema migrations.
// Release manifests can list "migrate" so the staged binary runs this before
// the swap. Running it again later is safe.
func runMigrate(args []string) int {
	flags := flag.NewFlagSet("migrate", flag.ContinueOnError)
	dataDir := flags.String("data-dir", envOr("KANDO_DATA_DIR", envOr("DATA_DIR", "./kando-data")), "data folder")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	st, err := store.Open(*dataDir)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Migration failed:", err)
		return 1
	}
	defer st.Close()
	fmt.Println("Data folder is up to date.")
	return 0
}

func runRestore(args []string) int {
	flags := flag.NewFlagSet("restore", flag.ContinueOnError)
	dataDir := flags.String("data-dir", envOr("KANDO_DATA_DIR", envOr("DATA_DIR", "./kando-data")), "data folder")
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
