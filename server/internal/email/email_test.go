package email

import (
	"io"
	"mime"
	"mime/multipart"
	"net/mail"
	"strings"
	"testing"
)

func TestFromEnvReadsSMTPConfiguration(t *testing.T) {
	t.Setenv("KANDO_SMTP_HOST", "smtp.example.test")
	t.Setenv("KANDO_SMTP_PORT", "465")
	t.Setenv("KANDO_SMTP_USER", "mailer")
	t.Setenv("KANDO_SMTP_PASS", "secret-pass")
	t.Setenv("KANDO_SMTP_FROM", "Kando <kando@example.test>")
	cfg := FromEnv()
	if cfg.Host != "smtp.example.test" || cfg.Port != 465 || cfg.User != "mailer" || cfg.Pass != "secret-pass" || cfg.From != "Kando <kando@example.test>" {
		t.Fatalf("FromEnv = %+v", cfg)
	}
	sender := FromConfig(cfg)
	smtp, ok := sender.(SMTPSender)
	if !ok {
		t.Fatalf("FromConfig with host = %T, want SMTPSender", sender)
	}
	if smtp.Name() != "smtp" || smtp.Host != "smtp.example.test" || smtp.Port != 465 {
		t.Fatalf("SMTP sender = %+v", smtp)
	}
	if console := FromConfig(Config{}); console.Name() != "console" {
		t.Fatalf("FromConfig without host = %T, want LogSender console", sender)
	}
}

// sampleData returns a full data map for one template, including a link.
func sampleData(name string) map[string]string {
	link := "https://kando.here/" + name + "/token"
	return map[string]string{
		"Name":      "Ada Lovelace",
		"Workspace": "Analytical Engines",
		"Inviter":   "Charles Babbage",
		"Role":      "Member",
		"Plan":      "Pro",
		"Amount":    "$12/month",
		"Detail":    "Invoice #1042 paid on 19 Dec 2026.",
		"FreeLimit": "3",
		"Customer":  "Analytical Engines Ltd",
		"Seats":     "25",
		"Expires":   "19 Dec 2027",
		"Key":       "KD-AAAA-BBBB-CCCC-DDDD",
		"Link":      link,
	}
}

func TestEveryTemplateHasBrandedHTML(t *testing.T) {
	if len(Templates) == 0 {
		t.Fatal("Templates is empty")
	}
	for name := range Templates {
		name := name
		t.Run(name, func(t *testing.T) {
			if _, ok := HTMLTemplates[name]; !ok {
				t.Fatalf("template %q has no HTML version", name)
			}
			data := sampleData(name)
			html := RenderHTML(name, data)
			if html == "" {
				t.Fatalf("RenderHTML(%q) returned empty string", name)
			}
			if !strings.HasPrefix(html, "<!DOCTYPE html>") {
				t.Fatalf("RenderHTML(%q) is not a full HTML document", name)
			}
			for _, want := range []string{
				"#F4EFE5", "background-color:#F4EFE5",
				"#1B221D",
				"#B8412A",
				"#FDFBF7",
				"Fraunces", "Georgia",
				"Manrope",
				"Kando",
				`https://kando.here`,
				"The project tool you own, not rent.",
				"kando.here",
				`max-width:600px`,
				`role="presentation"`,
			} {
				if !strings.Contains(html, want) {
					t.Errorf("RenderHTML(%q) missing %q", name, want)
				}
			}
			if strings.Contains(html, "<img") || strings.Contains(html, "<svg") {
				t.Errorf("RenderHTML(%q) must not use external images or inline SVG", name)
			}
			// Every template shows the workspace or a greeting; at least some
			// data value must reach the HTML.
			if !strings.Contains(html, "Ada Lovelace") && !strings.Contains(html, "Analytical Engines") {
				t.Errorf("RenderHTML(%q) does not include the recipient data", name)
			}
			link := data["Link"]
			if name == "license_key_delivery" || name == "waiting_list_confirmation" {
				// These templates have no link, so there is no button.
				if strings.Contains(html, "Or paste this link") {
					t.Errorf("RenderHTML(%q) shows a link fallback without a link", name)
				}
				return
			}
			if !strings.Contains(html, `href="`+link+`"`) {
				t.Errorf("RenderHTML(%q) missing button link %q", name, link)
			}
			if !strings.Contains(html, "Or paste this link into your browser:") {
				t.Errorf("RenderHTML(%q) missing fallback link line", name)
			}
			if !strings.Contains(html, ">"+link+"</a>") {
				t.Errorf("RenderHTML(%q) missing visible fallback link", name)
			}
			if !strings.Contains(html, `bgcolor="#B8412A"`) {
				t.Errorf("RenderHTML(%q) missing coral button cell", name)
			}
		})
	}
}

func TestRenderHTMLEmptyFieldsDoNotPanic(t *testing.T) {
	for name := range Templates {
		name := name
		t.Run(name, func(t *testing.T) {
			for _, data := range []map[string]string{nil, {}, {"Link": ""}} {
				html := RenderHTML(name, data)
				if html == "" {
					t.Fatalf("RenderHTML(%q, %v) returned empty string", name, data)
				}
				if !strings.Contains(html, "Kando") || !strings.Contains(html, "The project tool you own, not rent.") {
					t.Fatalf("RenderHTML(%q, %v) lost the brand", name, data)
				}
				if strings.Contains(html, "Or paste this link") {
					t.Fatalf("RenderHTML(%q, %v) shows a link fallback without a link", name, data)
				}
			}
		})
	}
	if got := RenderHTML("no_such_template", map[string]string{}); got != "" {
		t.Fatalf("RenderHTML(unknown) = %q, want empty", got)
	}
}

func TestRenderHTMLEscapesUserData(t *testing.T) {
	html := RenderHTML("verify_signup", map[string]string{
		"Name":      `<script>alert("x")</script>`,
		"Workspace": `A & B "Co"`,
		"Link":      `https://kando.here/verify?t=1&x=2`,
	})
	if strings.Contains(html, "<script>") {
		t.Fatal("RenderHTML did not escape the recipient name")
	}
	if !strings.Contains(html, "&lt;script&gt;") {
		t.Fatal("RenderHTML lost the escaped recipient name")
	}
	if !strings.Contains(html, "A &amp; B &#34;Co&#34;") {
		t.Fatalf("RenderHTML did not escape the workspace name")
	}
	if !strings.Contains(html, `href="https://kando.here/verify?t=1&amp;x=2"`) {
		t.Fatalf("RenderHTML did not escape the link attribute")
	}
}

func TestBuildMessageMultipartAlternative(t *testing.T) {
	text := "Hi Ada,\n\nVerify here: https://kando.here/verify?t=1\n\n— Kando\n"
	html := RenderHTML("verify_signup", sampleData("verify_signup"))
	raw := buildMessage("Kando <no-reply@kando.here>", "ada@example.test", "Verify your Kando email", text, html)

	msg, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatalf("mail.ReadMessage: %v", err)
	}
	if got := msg.Header.Get("From"); got != "Kando <no-reply@kando.here>" {
		t.Fatalf("From = %q", got)
	}
	if got := msg.Header.Get("Subject"); got != "Verify your Kando email" {
		t.Fatalf("Subject = %q", got)
	}
	mt, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if err != nil {
		t.Fatalf("ParseMediaType: %v", err)
	}
	if mt != "multipart/alternative" {
		t.Fatalf("Content-Type = %q, want multipart/alternative", mt)
	}
	if params["boundary"] == "" {
		t.Fatal("multipart boundary is empty")
	}
	reader := multipart.NewReader(msg.Body, params["boundary"])
	var parts []struct {
		mediaType string
		body      string
	}
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("NextPart: %v", err)
		}
		body, err := io.ReadAll(part)
		if err != nil {
			t.Fatalf("read part: %v", err)
		}
		parts = append(parts, struct {
			mediaType string
			body      string
		}{part.Header.Get("Content-Type"), string(body)})
	}
	if len(parts) != 2 {
		t.Fatalf("got %d parts, want 2", len(parts))
	}
	if !strings.HasPrefix(parts[0].mediaType, "text/plain") {
		t.Fatalf("first part Content-Type = %q, want text/plain", parts[0].mediaType)
	}
	if !strings.HasPrefix(parts[1].mediaType, "text/html") {
		t.Fatalf("second part Content-Type = %q, want text/html", parts[1].mediaType)
	}
	if !strings.Contains(parts[0].body, "Verify here: https://kando.here/verify?t=1") {
		t.Fatalf("plain text part lost its content: %q", parts[0].body)
	}
	if strings.Contains(parts[0].body, "<html") {
		t.Fatal("plain text part contains HTML")
	}
	if !strings.Contains(parts[1].body, "Kando") || !strings.Contains(parts[1].body, "#B8412A") {
		t.Fatal("HTML part is missing the brand")
	}
	if !strings.Contains(parts[1].body, `href="https://kando.here/verify_signup/token"`) {
		t.Fatal("HTML part is missing the CTA link")
	}
	if strings.Contains(raw, "\n") && strings.Contains(strings.ReplaceAll(raw, "\r\n", ""), "\n") {
		t.Fatal("message contains a bare LF line ending")
	}
}

func TestBuildMessageUsesUniqueBoundaries(t *testing.T) {
	a := buildMessage("a@example.test", "b@example.test", "s", "text", "<p>html</p>")
	b := buildMessage("a@example.test", "b@example.test", "s", "text", "<p>html</p>")
	header := func(s string) string { return strings.SplitN(s, "\r\n", 2)[0] }
	// The boundary is on the fifth header line.
	line := func(s string) string { return strings.Split(s, "\r\n")[5] }
	if header(a) == header(b) && line(a) == line(b) {
		t.Fatal("two messages got the same MIME boundary")
	}
}

func TestBuildMessagePlainTextWhenNoHTML(t *testing.T) {
	raw := buildMessage("a@example.test", "b@example.test", "Hello", "Line one\nLine two", "")
	if strings.Contains(raw, "multipart/alternative") {
		t.Fatal("message without HTML should stay text/plain")
	}
	if !strings.Contains(raw, "Content-Type: text/plain; charset=UTF-8") {
		t.Fatal("message without HTML is missing text/plain header")
	}
	if !strings.HasSuffix(raw, "Line one\r\nLine two") {
		t.Fatalf("plain text body = %q", raw)
	}
}
