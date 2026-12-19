// Package email is the single email layer for the Kando server. It has one
// Sender interface, a simple SMTP sender configured by environment variables,
// and a console sender used when SMTP is not configured. Every message is also
// stored in the server's outbox table by the caller.
package email

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"log"
	"net"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
)

// Message is one email. Text is always sent. HTML is optional: when it is set
// the message goes out as multipart/alternative with both parts.
type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

// Sender sends one email message.
type Sender interface {
	// Name describes the sender for logs and the owner console.
	Name() string
	// Send delivers one message. Tests use a capture sender and never send.
	Send(ctx context.Context, msg Message) error
}

// LogSender writes messages to the server console. Used when SMTP is not set.
type LogSender struct {
	Logger *log.Logger
}

// Name returns "console".
func (l LogSender) Name() string { return "console" }

// Send logs the message. No network call is made.
func (l LogSender) Send(ctx context.Context, msg Message) error {
	logger := l.Logger
	if logger == nil {
		logger = log.Default()
	}
	logger.Printf("[email] to=%s subject=%q\n%s", msg.To, msg.Subject, strings.TrimSpace(msg.Text))
	return nil
}

// SMTPSender sends mail through a plain SMTP server (STARTTLS when offered).
type SMTPSender struct {
	Host   string
	Port   int
	User   string
	Pass   string
	From   string
	Logger *log.Logger
}

// Name returns "smtp".
func (s SMTPSender) Name() string { return "smtp" }

// Send delivers the message through SMTP. It never logs the password.
func (s SMTPSender) Send(ctx context.Context, msg Message) error {
	if strings.TrimSpace(s.Host) == "" {
		return fmt.Errorf("SMTP host is not set")
	}
	from := strings.TrimSpace(s.From)
	if from == "" {
		from = "no-reply@kando.local"
	}
	port := s.Port
	if port == 0 {
		port = 587
	}
	addr := net.JoinHostPort(s.Host, strconv.Itoa(port))
	to := strings.TrimSpace(msg.To)
	if to == "" {
		return fmt.Errorf("email address is empty")
	}
	body := buildMessage(from, to, msg.Subject, msg.Text, msg.HTML)
	deadline := time.Now().Add(20 * time.Second)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	tlsConfig := &tls.Config{ServerName: s.Host, MinVersion: tls.VersionTLS12}
	var conn net.Conn
	var err error
	if port == 465 {
		// Implicit TLS (SMTPS) is the common setup on port 465.
		dialer := &net.Dialer{Timeout: time.Until(deadline)}
		conn, err = tls.DialWithDialer(dialer, "tcp", addr, tlsConfig)
	} else {
		conn, err = net.DialTimeout("tcp", addr, time.Until(deadline))
	}
	if err != nil {
		return fmt.Errorf("connect SMTP: %w", err)
	}
	_ = conn.SetDeadline(deadline)
	c, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		conn.Close()
		return fmt.Errorf("SMTP handshake: %w", err)
	}
	defer c.Close()
	if port != 465 {
		if ok, _ := c.Extension("STARTTLS"); ok {
			if err := c.StartTLS(tlsConfig); err != nil {
				return fmt.Errorf("SMTP STARTTLS: %w", err)
			}
		}
	}
	if s.User != "" {
		auth := smtp.PlainAuth("", s.User, s.Pass, s.Host)
		if ok, _ := c.Extension("AUTH"); ok {
			if err := c.Auth(auth); err != nil {
				return fmt.Errorf("SMTP auth: %w", err)
			}
		}
	}
	if err := c.Mail(from); err != nil {
		return fmt.Errorf("SMTP mail from: %w", err)
	}
	if err := c.Rcpt(to); err != nil {
		return fmt.Errorf("SMTP rcpt to: %w", err)
	}
	w, err := c.Data()
	if err != nil {
		return fmt.Errorf("SMTP data: %w", err)
	}
	if _, err := w.Write([]byte(body)); err != nil {
		return fmt.Errorf("SMTP write: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("SMTP close: %w", err)
	}
	_ = c.Quit()
	return nil
}

func buildMessage(from, to, subject, text, htmlBody string) string {
	headers := []string{
		"From: " + from,
		"To: " + to,
		"Subject: " + strings.ReplaceAll(strings.ReplaceAll(subject, "\r", " "), "\n", " "),
		"Date: " + time.Now().UTC().Format(time.RFC1123Z),
		"MIME-Version: 1.0",
	}
	textPart := toCRLF(text)
	if strings.TrimSpace(htmlBody) == "" {
		headers = append(headers,
			"Content-Type: text/plain; charset=UTF-8",
			"Content-Transfer-Encoding: 8bit",
		)
		return strings.Join(headers, "\r\n") + "\r\n\r\n" + textPart
	}
	htmlPart := toCRLF(htmlBody)
	boundary := newBoundary(textPart, htmlPart)
	headers = append(headers, "Content-Type: multipart/alternative; boundary=\""+boundary+"\"")
	var b strings.Builder
	b.WriteString(strings.Join(headers, "\r\n"))
	b.WriteString("\r\n\r\n")
	b.WriteString("--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/plain; charset=UTF-8\r\n")
	b.WriteString("Content-Transfer-Encoding: 8bit\r\n\r\n")
	b.WriteString(textPart)
	b.WriteString("\r\n--" + boundary + "\r\n")
	b.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
	b.WriteString("Content-Transfer-Encoding: 8bit\r\n\r\n")
	b.WriteString(htmlPart)
	b.WriteString("\r\n--" + boundary + "--\r\n")
	return b.String()
}

// toCRLF normalizes line endings to CRLF for mail transport.
func toCRLF(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	return strings.ReplaceAll(s, "\n", "\r\n")
}

// newBoundary returns a MIME boundary that is not present in either part.
func newBoundary(parts ...string) string {
	for i := 0; i < 10; i++ {
		raw := make([]byte, 12)
		if _, err := rand.Read(raw); err != nil {
			return fmt.Sprintf("kando_alt_%d_%d", time.Now().UnixNano(), i)
		}
		b := "kando_alt_" + hex.EncodeToString(raw)
		clash := false
		for _, p := range parts {
			if strings.Contains(p, b) {
				clash = true
				break
			}
		}
		if !clash {
			return b
		}
	}
	return fmt.Sprintf("kando_alt_%d", time.Now().UnixNano())
}

// Config holds SMTP settings read from environment variables.
type Config struct {
	Host string
	Port int
	User string
	Pass string
	From string
}

// FromEnv reads KANDO_SMTP_HOST, KANDO_SMTP_PORT, KANDO_SMTP_USER,
// KANDO_SMTP_PASS and KANDO_SMTP_FROM.
func FromEnv() Config {
	port, _ := strconv.Atoi(strings.TrimSpace(os.Getenv("KANDO_SMTP_PORT")))
	return Config{
		Host: strings.TrimSpace(os.Getenv("KANDO_SMTP_HOST")),
		Port: port,
		User: strings.TrimSpace(os.Getenv("KANDO_SMTP_USER")),
		Pass: os.Getenv("KANDO_SMTP_PASS"),
		From: strings.TrimSpace(os.Getenv("KANDO_SMTP_FROM")),
	}
}

// FromConfig builds the sender for a config. Without an SMTP host it returns
// the console sender.
func FromConfig(cfg Config) Sender {
	if cfg.Host == "" {
		return LogSender{}
	}
	return SMTPSender{Host: cfg.Host, Port: cfg.Port, User: cfg.User, Pass: cfg.Pass, From: cfg.From}
}

// CaptureSender records messages in memory. Used by tests; it never sends.
type CaptureSender struct {
	Messages []Message
}

// Name returns "capture".
func (c *CaptureSender) Name() string { return "capture" }

// Send appends the message to the capture list.
func (c *CaptureSender) Send(ctx context.Context, msg Message) error {
	c.Messages = append(c.Messages, msg)
	return nil
}

// Templates renders the plain-text emails Kando sends.
var Templates = map[string]struct {
	Subject string
	Body    string
}{
	"verify_signup": {
		Subject: "Verify your Kando email",
		Body: `Hi {{.Name}},

Please verify your email address for {{.Workspace}} on Kando:

{{.Link}}

This link works once and expires in 7 days. If you did not sign up, you can ignore this email.

— Kando
`,
	},
	"welcome": {
		Subject: "Welcome to Kando, {{.Workspace}}",
		Body: `Hi {{.Name}},

Your workspace "{{.Workspace}}" is ready. You are its Admin.

Plan: {{.Plan}}
Sign in here: {{.Link}}

Invite your team from Admin → Invites.

— Kando
`,
	},
	"invite": {
		Subject: "You are invited to {{.Workspace}} on Kando",
		Body: `Hi,

{{.Inviter}} invited you to join "{{.Workspace}}" as {{.Role}} on Kando.

Join here: {{.Link}}

This invite link works once and expires in 7 days.

— Kando
`,
	},
	"payment_succeeded": {
		Subject: "Payment received — {{.Plan}}",
		Body: `Hi,

We received your payment for the {{.Plan}} plan ({{.Amount}}) for the workspace "{{.Workspace}}".

{{.Detail}}

You can see invoices and manage billing in Plan & billing: {{.Link}}

— Kando
`,
	},
	"payment_failed": {
		Subject: "Payment failed — action needed",
		Body: `Hi,

The last payment for the {{.Plan}} plan on the workspace "{{.Workspace}}" did not go through.

Your data stays safe and readable. Update your payment details in Plan & billing: {{.Link}}

— Kando
`,
	},
	"plan_cancelled": {
		Subject: "Your {{.Plan}} plan was cancelled",
		Body: `Hi,

The {{.Plan}} plan for the workspace "{{.Workspace}}" was cancelled. The workspace is now on Free ({{.FreeLimit}} active users).

Nothing was deleted: boards, cards, comments and files stay readable and exportable.

You can upgrade again at any time: {{.Link}}

— Kando
`,
	},
	"license_key_delivery": {
		Subject: "Your Kando license key",
		Body: `Hi,

Here is your Kando self-hosted license key for {{.Customer}}.

Active users: {{.Seats}}
Expires: {{.Expires}}

{{.Key}}

Paste this key into Admin → Server → License key on your Kando server. The server checks the key offline; no network call is made. Download a copy from your account or keep this email safe.

— Kando
`,
	},
	"waiting_list_confirmation": {
		Subject: "You are on the Kando waiting list",
		Body: `Hi {{.Name}},

Thanks for your interest in Kando. "{{.Workspace}}" is on the waiting list.

We will email you when sign-ups open or when your workspace is approved. No account was created yet.

— Kando
`,
	},
	"waiting_list_invite": {
		Subject: "Your Kando sign-up is open",
		Body: `Hi {{.Name}},

Good news: sign-ups are open for "{{.Workspace}}" on Kando.

Create your workspace here: {{.Link}}

— Kando
`,
	},
	"password_reset": {
		Subject: "Reset your Kando password",
		Body: `Hi {{.Name}},

A password reset was requested for your Kando account. Open this link to set a new password:

{{.Link}}

This link works once and expires in 60 minutes. If you did not ask for this, ignore this email and your password stays the same.

— Kando
`,
	},
}
