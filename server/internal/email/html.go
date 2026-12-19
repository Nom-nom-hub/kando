package email

import (
	"bytes"
	"html/template"
	"strings"
)

// HTMLTemplate describes the branded HTML version of one message template.
// Preheader, Heading and Body are Go html/template strings. Body is trusted
// markup; values from the data map are escaped by html/template.
type HTMLTemplate struct {
	Preheader string
	Eyebrow   string
	Heading   string
	Body      string
	// CTA is the button label. When it is empty, or when the data has no
	// "Link" value, the button and the fallback link line are not shown.
	CTA string
}

// HTMLTemplates holds the branded HTML version of every entry in Templates.
// Each one shares the layout below: cream paper, ink green, coral button.
var HTMLTemplates = map[string]HTMLTemplate{
	"verify_signup": {
		Preheader: "Confirm your email to finish setting up {{.Workspace}} on Kando.",
		Eyebrow:   "Verify email",
		Heading:   "Verify your email",
		Body: `<p style="margin:0 0 14px 0;">Hi {{.Name}},</p>
<p style="margin:0 0 14px 0;">Please verify your email address for <strong>{{.Workspace}}</strong> on Kando.</p>
<p style="margin:0;">This link works once and expires in 7 days. If you did not sign up, you can ignore this email.</p>`,
		CTA: "Verify email",
	},
	"welcome": {
		Preheader: "Your workspace {{.Workspace}} is ready on Kando.",
		Eyebrow:   "Workspace ready",
		Heading:   "Welcome to Kando, {{.Workspace}}",
		Body: `<p style="margin:0 0 14px 0;">Hi {{.Name}},</p>
<p style="margin:0 0 16px 0;">Your workspace <strong>{{.Workspace}}</strong> is ready. You are its Admin.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-box" style="margin:0 0 16px 0;background-color:#F4EFE5;border:1px solid #E4DCCB;border-radius:12px;">
  <tr>
    <td style="padding:12px 18px;font-size:13px;line-height:1.6;color:#6B756C;" class="email-muted">Plan</td>
    <td align="right" style="padding:12px 18px;font-size:14px;line-height:1.6;font-weight:700;color:#1B221D;" class="email-ink">{{.Plan}}</td>
  </tr>
</table>
<p style="margin:0;">Invite your team from Admin &rarr; Invites.</p>`,
		CTA: "Open your workspace",
	},
	"invite": {
		Preheader: "{{.Inviter}} invited you to join {{.Workspace}} on Kando.",
		Eyebrow:   "Invite",
		Heading:   "You are invited to {{.Workspace}}",
		Body: `<p style="margin:0 0 14px 0;">Hi,</p>
<p style="margin:0 0 14px 0;"><strong>{{.Inviter}}</strong> invited you to join <strong>{{.Workspace}}</strong> as {{.Role}} on Kando.</p>
<p style="margin:0;">This invite link works once and expires in 7 days.</p>`,
		CTA: "Join {{.Workspace}}",
	},
	"payment_succeeded": {
		Preheader: "We received your payment for the {{.Plan}} plan.",
		Eyebrow:   "Billing",
		Heading:   "Payment received",
		Body: `<p style="margin:0 0 14px 0;">Hi,</p>
<p style="margin:0 0 16px 0;">We received your payment for the {{.Plan}} plan ({{.Amount}}) for the workspace <strong>{{.Workspace}}</strong>.</p>
{{if .Detail}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-box" style="margin:0 0 16px 0;background-color:#F4EFE5;border:1px solid #E4DCCB;border-radius:12px;">
  <tr><td style="padding:12px 18px;font-size:14px;line-height:1.6;color:#1B221D;" class="email-ink">{{.Detail}}</td></tr>
</table>
{{end}}<p style="margin:0;">You can see invoices and manage billing in Plan &amp; billing.</p>`,
		CTA: "Open Plan & billing",
	},
	"payment_failed": {
		Preheader: "The last payment for {{.Workspace}} did not go through.",
		Eyebrow:   "Billing",
		Heading:   "Payment failed — action needed",
		Body: `<p style="margin:0 0 14px 0;">Hi,</p>
<p style="margin:0 0 14px 0;">The last payment for the {{.Plan}} plan on the workspace <strong>{{.Workspace}}</strong> did not go through.</p>
<p style="margin:0;">Your data stays safe and readable. Update your payment details in Plan &amp; billing.</p>`,
		CTA: "Update payment details",
	},
	"plan_cancelled": {
		Preheader: "The {{.Plan}} plan for {{.Workspace}} was cancelled.",
		Eyebrow:   "Billing",
		Heading:   "Your {{.Plan}} plan was cancelled",
		Body: `<p style="margin:0 0 14px 0;">Hi,</p>
<p style="margin:0 0 14px 0;">The {{.Plan}} plan for the workspace <strong>{{.Workspace}}</strong> was cancelled. The workspace is now on Free ({{.FreeLimit}} active users).</p>
<p style="margin:0 0 14px 0;">Nothing was deleted: boards, cards, comments and files stay readable and exportable.</p>
<p style="margin:0;">You can upgrade again at any time.</p>`,
		CTA: "Open Plan & billing",
	},
	"license_key_delivery": {
		Preheader: "Your Kando self-hosted license key for {{.Customer}}.",
		Eyebrow:   "License",
		Heading:   "Your Kando license key",
		Body: `<p style="margin:0 0 14px 0;">Hi,</p>
<p style="margin:0 0 16px 0;">Here is your Kando self-hosted license key for <strong>{{.Customer}}</strong>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-box" style="margin:0 0 12px 0;background-color:#F4EFE5;border:1px solid #E4DCCB;border-radius:12px;">
  <tr>
    <td style="padding:10px 18px;font-size:13px;line-height:1.6;color:#6B756C;" class="email-muted">Active users</td>
    <td align="right" style="padding:10px 18px;font-size:14px;line-height:1.6;font-weight:700;color:#1B221D;" class="email-ink">{{.Seats}}</td>
  </tr>
  <tr>
    <td style="padding:10px 18px;font-size:13px;line-height:1.6;color:#6B756C;" class="email-muted">Expires</td>
    <td align="right" style="padding:10px 18px;font-size:14px;line-height:1.6;font-weight:700;color:#1B221D;" class="email-ink">{{.Expires}}</td>
  </tr>
</table>
{{if .Key}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="email-code" style="margin:0 0 16px 0;background-color:#F4EFE5;border:1px solid #E4DCCB;border-radius:12px;">
  <tr><td style="padding:14px 18px;font-family:'Courier New',Courier,monospace;font-size:14px;line-height:1.5;color:#1B221D;word-break:break-all;">{{.Key}}</td></tr>
</table>
{{end}}<p style="margin:0 0 14px 0;">Paste this key into Admin &rarr; Server &rarr; License key on your Kando server. The server checks the key offline; no network call is made.</p>
<p style="margin:0;">Download a copy from your account or keep this email safe.</p>`,
	},
	"waiting_list_confirmation": {
		Preheader: "{{.Workspace}} is on the Kando waiting list.",
		Eyebrow:   "Waiting list",
		Heading:   "You are on the waiting list",
		Body: `<p style="margin:0 0 14px 0;">Hi {{.Name}},</p>
<p style="margin:0 0 14px 0;">Thanks for your interest in Kando. <strong>{{.Workspace}}</strong> is on the waiting list.</p>
<p style="margin:0;">We will email you when sign-ups open or when your workspace is approved. No account was created yet.</p>`,
	},
	"waiting_list_invite": {
		Preheader: "Sign-ups are open for {{.Workspace}} on Kando.",
		Eyebrow:   "Sign-ups open",
		Heading:   "Your Kando sign-up is open",
		Body: `<p style="margin:0 0 14px 0;">Hi {{.Name}},</p>
<p style="margin:0;">Good news: sign-ups are open for <strong>{{.Workspace}}</strong> on Kando. Create your workspace to get started.</p>`,
		CTA: "Create your workspace",
	},
	"password_reset": {
		Preheader: "Set a new password for your Kando account.",
		Eyebrow:   "Password reset",
		Heading:   "Reset your password",
		Body: `<p style="margin:0 0 14px 0;">Hi {{.Name}},</p>
<p style="margin:0 0 14px 0;">A password reset was requested for your Kando account. Open this link to set a new password.</p>
<p style="margin:0;">This link works once and expires in 60 minutes. If you did not ask for this, ignore this email and your password stays the same.</p>`,
		CTA: "Reset password",
	},
}

type layoutData struct {
	Preheader string
	Eyebrow   string
	Heading   template.HTML
	Body      template.HTML
	CTA       string
	Link      string
	HasCTA    bool
}

// RenderHTML renders the branded HTML version of a named template with data.
// It returns "" when the template has no HTML version. Missing fields render
// as empty strings and never panic.
func RenderHTML(name string, data map[string]string) string {
	tpl, ok := HTMLTemplates[name]
	if !ok {
		return ""
	}
	if data == nil {
		data = map[string]string{}
	}
	escape := func(text string) string {
		if strings.TrimSpace(text) == "" {
			return ""
		}
		t, err := template.New(name).Option("missingkey=zero").Parse(text)
		if err != nil {
			return ""
		}
		var buf bytes.Buffer
		if err := t.Execute(&buf, data); err != nil {
			return ""
		}
		return buf.String()
	}
	link := strings.TrimSpace(data["Link"])
	v := layoutData{
		Preheader: escape(tpl.Preheader),
		Eyebrow:   tpl.Eyebrow,
		Heading:   template.HTML(escape(tpl.Heading)),
		Body:      template.HTML(escape(tpl.Body)),
		CTA:       escape(tpl.CTA),
		Link:      link,
		HasCTA:    strings.TrimSpace(tpl.CTA) != "" && link != "",
	}
	var buf bytes.Buffer
	if err := layoutTemplate.Execute(&buf, v); err != nil {
		return ""
	}
	return buf.String()
}

// layoutTemplate is the shared Kando email layout. It is a table-based
// 600px layout with inline CSS. No external images are used: the K mark and
// the wordmark are text, so they render in every client and in dark mode.
var layoutTemplate = template.Must(template.New("layout").Parse(`<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Kando</title>
<style type="text/css">
  body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table, td { mso-table-lspace:0pt; mso-table-rspace:0pt; }
  table { border-collapse:collapse !important; }
  .email-btn a { text-decoration:none !important; }
  @media only screen and (max-width:620px) {
    .email-container { width:100% !important; max-width:100% !important; }
    .email-pad { padding:26px 22px 26px 22px !important; }
    .email-title { font-size:26px !important; line-height:1.2 !important; }
    .email-wrap { padding-top:20px !important; }
  }
  @media (prefers-color-scheme: dark) {
    .email-bg { background-color:#121712 !important; }
    .email-card { background-color:#1B221D !important; border-color:#2E3A31 !important; }
    .email-ink { color:#F4EFE5 !important; }
    .email-body { color:#D9DFD6 !important; }
    .email-muted { color:#A9B3A8 !important; }
    .email-mark { background-color:#F4EFE5 !important; color:#1B221D !important; }
    .email-link { color:#F4EFE5 !important; }
    .email-box, .email-code { background-color:#121712 !important; border-color:#2E3A31 !important; }
  }
  [data-ogsc] .email-bg, [data-ogsb] .email-bg { background-color:#121712 !important; }
  [data-ogsc] .email-card, [data-ogsb] .email-card { background-color:#1B221D !important; border-color:#2E3A31 !important; }
  [data-ogsc] .email-ink { color:#F4EFE5 !important; }
  [data-ogsc] .email-body { color:#D9DFD6 !important; }
  [data-ogsc] .email-muted { color:#A9B3A8 !important; }
  [data-ogsc] .email-mark, [data-ogsb] .email-mark { background-color:#F4EFE5 !important; color:#1B221D !important; }
  [data-ogsc] .email-link { color:#F4EFE5 !important; }
  [data-ogsc] .email-box, [data-ogsb] .email-box { background-color:#121712 !important; border-color:#2E3A31 !important; }
</style>
</head>
<body class="email-bg" style="margin:0;padding:0;width:100%;background-color:#F4EFE5;color:#1B221D;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">{{.Preheader}}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F4EFE5" class="email-bg" style="background-color:#F4EFE5;">
<tr><td align="center" class="email-wrap" style="padding:36px 12px 12px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="email-container" style="width:600px;max-width:600px;">
    <tr><td align="left" style="padding:0 8px 18px 8px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td width="40" height="40" align="center" valign="middle" bgcolor="#1B221D" class="email-mark" style="width:40px;height:40px;background-color:#1B221D;border-radius:11px;font-family:'Fraunces',Georgia,'Times New Roman',serif;font-size:23px;line-height:40px;font-weight:700;color:#F4EFE5;">K<span style="color:#C8583A;">.</span></td>
          <td class="email-ink" style="padding-left:12px;font-family:'Fraunces',Georgia,'Times New Roman',serif;font-size:25px;font-weight:600;letter-spacing:-0.2px;line-height:40px;color:#1B221D;">Kando</td>
        </tr>
      </table>
    </td></tr>
    <tr><td bgcolor="#FDFBF7" class="email-card email-pad" style="background-color:#FDFBF7;border:1px solid #E4DCCB;border-radius:20px;padding:40px 44px 40px 44px;">
      {{if .Eyebrow}}<p style="margin:0 0 14px 0;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:11px;line-height:1.4;letter-spacing:2px;text-transform:uppercase;font-weight:800;color:#B8412A;">{{.Eyebrow}}</p>{{end}}
      <h1 class="email-title email-ink" style="margin:0 0 18px 0;font-family:'Fraunces',Georgia,'Times New Roman',serif;font-size:31px;line-height:1.18;font-weight:500;letter-spacing:-0.4px;color:#1B221D;">{{.Heading}}</h1>
      <div class="email-body" style="font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.65;color:#1B221D;">{{.Body}}</div>
      {{if .HasCTA}}
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 0 0;">
        <tr><td align="center" bgcolor="#B8412A" class="email-btn" style="background-color:#B8412A;border-radius:12px;padding:15px 30px;">
          <a href="{{.Link}}" target="_blank" style="display:inline-block;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;line-height:1.2;color:#FFFFFF;text-decoration:none;">{{.CTA}}</a>
        </td></tr>
      </table>
      <p class="email-muted" style="margin:20px 0 4px 0;font-size:12.5px;line-height:1.5;color:#6B756C;">Or paste this link into your browser:</p>
      <p style="margin:0;font-size:13px;line-height:1.5;"><a href="{{.Link}}" target="_blank" class="email-link" style="color:#1B221D;text-decoration:underline;word-break:break-all;">{{.Link}}</a></p>
      {{end}}
    </td></tr>
    <tr><td align="center" style="padding:22px 16px 10px 16px;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.6;color:#6B756C;">
      <p class="email-muted" style="margin:0 0 4px 0;color:#6B756C;">Kando &middot; <a href="https://kando.here" target="_blank" class="email-link" style="color:#1B221D;text-decoration:underline;">kando.here</a></p>
      <p class="email-muted" style="margin:0;color:#6B756C;">The project tool you own, not rent.</p>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>
`))
