package email

import "testing"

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
		t.Fatalf("FromConfig without host = %T, want LogSender console", console)
	}
}
