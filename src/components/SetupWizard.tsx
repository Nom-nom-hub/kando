import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Globe,
  KeyRound,
  Link2,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  UserPlus,
  Users,
  Wifi,
} from 'lucide-react';
import {
  TeamApiError,
  teamApi,
  type TeamSetupStatus,
} from '../lib/team';
import { LogoMark, Wordmark } from './Brand';

interface SetupWizardProps {
  initial: TeamSetupStatus;
  onAuthed: () => Promise<boolean>;
  onFinished: () => Promise<void> | void;
}

type WizardStep = 'account' | 'signin' | 'details' | 'address' | 'done';
type SignupChoice = 'open' | 'invite';

const FIELD_CLASS =
  'mt-1.5 h-12 w-full rounded-2xl border border-line bg-paper px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-50';
const BTN_SECONDARY =
  'inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-50';

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check that it is running, then try again.';
}

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 'account', label: 'Admin account' },
  { id: 'details', label: 'Server name' },
  { id: 'address', label: 'Share address' },
  { id: 'done', label: 'Ready' },
];

const GUIDE_URL =
  'https://github.com/Nom-nom-hub/kando/blob/main/SELF-HOSTING.md#custom-domain-and-https';

export function SetupWizard({ initial, onAuthed, onFinished }: SetupWizardProps) {
  const [status, setStatus] = useState<TeamSetupStatus>(initial);
  const [step, setStep] = useState<WizardStep>(() => {
    if (initial.needsSetup) return 'account';
    if (initial.authenticated && initial.isAdmin) return 'details';
    return 'signin';
  });
  const defaultName = initial.serverName === 'Kando team server' ? '' : initial.serverName;
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [serverName, setServerName] = useState(defaultName);
  const [signupChoice, setSignupChoice] = useState<SignupChoice>(
    initial.signupOpen ? 'open' : 'invite',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [backupDone, setBackupDone] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);

  const go = (next: WizardStep) => {
    setStep(next);
    setError(null);
    setNotice(null);
  };

  const handleAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy('account');
    try {
      await teamApi.signup({
        email: email.trim(),
        displayName: displayName.trim(),
        password,
      });
      const ok = await onAuthed();
      if (!ok) {
        setError('The admin account was created, but the workspace could not be loaded. Try signing in.');
        setBusy(null);
        return;
      }
      setStatus((current) => ({
        ...current,
        needsSetup: false,
        authenticated: true,
        isAdmin: true,
      }));
      setPassword('');
      go('details');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const handleSignin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy('signin');
    try {
      await teamApi.login({ email: email.trim(), password });
      const ok = await onAuthed();
      if (!ok) {
        setError('Signed in, but the workspace could not be loaded. Try again.');
        return;
      }
      const fresh = await teamApi.setup();
      setStatus(fresh);
      if (fresh.setupComplete) {
        await onFinished();
        return;
      }
      setPassword('');
      if (fresh.serverName && fresh.serverName !== 'Kando team server') {
        setServerName(fresh.serverName);
      }
      setSignupChoice(fresh.signupOpen ? 'open' : 'invite');
      go('details');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!serverName.trim()) {
      setError('Enter a team or server name.');
      return;
    }
    setError(null);
    setBusy('details');
    try {
      const next = await teamApi.setupUpdate({
        serverName: serverName.trim(),
        signupOpen: signupChoice === 'open',
      });
      setStatus(next);
      setServerName(next.serverName);
      go('address');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const handleComplete = async () => {
    if (busy) return;
    setError(null);
    setBusy('complete');
    try {
      const next = await teamApi.setupUpdate({ complete: true });
      setStatus(next);
      go('done');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = async (text: string, key: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      setNotice(`${label} copied.`);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2500);
    } else {
      setNotice('Select the address and copy it with your keyboard.');
    }
  };

  const handleDownloadBackup = async () => {
    if (busy) return;
    setBusy('backup');
    setBackupError(null);
    try {
      const { blob, filename } = await teamApi.adminBackupBlob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setBackupDone(true);
      setNotice(`Backup downloaded: ${filename}`);
    } catch (err) {
      setBackupError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const activeIndex = STEPS.findIndex((item) => item.id === step);
  const progressIndex = activeIndex < 0 ? 0 : activeIndex;
  const serverUrl = status.serverUrl;
  const lanUrls = status.lanUrls ?? [];
  const heading =
    step === 'account'
      ? 'Set up your team server'
      : step === 'signin'
        ? 'Sign in to finish setup'
        : step === 'details'
          ? 'Name your server'
          : step === 'address'
            ? 'Share your server address'
            : 'Your server is ready';
  const subtitle =
    step === 'account'
      ? 'Create the first admin account. It becomes the workspace Admin and can invite the rest of the team. No cloud account or internet connection is needed.'
      : step === 'signin'
        ? 'The setup wizard needs the admin account on this server to finish.'
        : step === 'details'
          ? 'This name shows on the sign-in screen and in your team app. Then choose who can create an account.'
          : step === 'address'
            ? 'Send this address to your team. Teammates on the same network can use the network address.'
            : 'Setup is done. Here are a few things to finish before you start work.';

  return (
    <div
      data-testid="setup-wizard"
      className="grid min-h-dvh bg-canvas lg:grid-cols-[1.04fr_0.96fr]"
    >
      <aside className="relative hidden overflow-hidden bg-[#17362c] text-[#f8f4ec] lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 bottom-[-140px] h-[420px] w-[420px] rounded-full bg-[#2f6b55] opacity-60 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-80px] top-[-120px] h-[360px] w-[360px] rounded-full bg-[#d4522d] opacity-25 blur-3xl"
        />
        <div className="relative z-10 flex items-center gap-2.5">
          <LogoMark size={34} />
          <span className="font-display text-[28px] font-bold leading-none tracking-[-0.04em]">
            Kando
          </span>
        </div>
        <div className="relative z-10 max-w-[30rem]">
          <p className="text-[11.5px] font-bold uppercase tracking-[0.2em] text-[#f2b49c]">
            Self-hosted setup
          </p>
          <h1 className="mt-3 font-display text-[46px] font-semibold leading-[1.04] tracking-[-0.03em] xl:text-[54px]">
            Your own Kando server, ready in a few minutes.
          </h1>
          <p className="mt-4 max-w-[26rem] text-[15.5px] leading-relaxed text-[#f8f4ec]/75">
            Kando runs on your computer or your office network. Your boards stay in your hands, and
            nothing needs a cloud account.
          </p>
          <ul className="mt-8 space-y-3.5 text-[14px] text-[#f8f4ec]/90">
            <li className="flex items-start gap-3">
              <Users size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>Invite your team with one-time links or open sign-up.</span>
            </li>
            <li className="flex items-start gap-3">
              <Wifi size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>Works on your local network without an internet connection.</span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>Free with no active-user limit. Your data stays yours.</span>
            </li>
          </ul>
        </div>
        <p className="relative z-10 text-[11.5px] font-semibold uppercase tracking-[0.16em] text-[#f8f4ec]/45">
          Self-hosted · No telemetry · No external services
        </p>
      </aside>

      <main className="flex min-h-dvh flex-col px-5 py-7 sm:px-10 lg:justify-center lg:px-14 lg:py-12">
        <div className="mb-8 flex items-center justify-between gap-3 lg:hidden">
          <Wordmark />
          <span className="rounded-full border border-line bg-surface px-3 py-1.5 text-[11.5px] font-bold text-ink-soft">
            Setup
          </span>
        </div>

        <div className="mx-auto w-full max-w-[500px]">
          {step !== 'signin' ? (
            <div data-testid="setup-progress" className="mb-6">
              <p className="text-[11.5px] font-bold uppercase tracking-[0.18em] text-ember-strong">
                Step {progressIndex + 1} of {STEPS.length} · {STEPS[progressIndex].label}
              </p>
              <ol className="mt-2.5 flex items-center gap-1.5" aria-label="Setup steps">
                {STEPS.map((item, index) => {
                  const complete = index < progressIndex;
                  const current = index === progressIndex;
                  return (
                    <li key={item.id} className="min-w-0 flex-1">
                      <span
                        aria-hidden="true"
                        className={`block h-1.5 rounded-full ${
                          complete || current ? 'bg-ink' : 'bg-ink/10'
                        }`}
                      />
                      <span
                        className={`mt-1.5 hidden break-words text-[11px] font-bold leading-snug sm:block ${
                          current ? 'text-ink' : complete ? 'text-ink-soft' : 'text-muted'
                        }`}
                      >
                        {item.label}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}

          <h2
            data-testid="setup-title"
            className="font-display text-[32px] font-semibold leading-[1.08] tracking-[-0.025em] text-ink sm:text-[38px]"
          >
            {heading}
          </h2>
          <p className="mt-2.5 text-[14px] leading-relaxed text-muted">{subtitle}</p>

          <div className="mt-6 rounded-[28px] border border-line bg-surface p-5 shadow-card sm:p-7">
            {step === 'account' ? (
              <form
                data-testid="setup-step-account"
                onSubmit={handleAccount}
                className="space-y-4"
              >
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Your name</span>
                  <input
                    id="setup-name"
                    name="name"
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    required
                    maxLength={60}
                    autoComplete="name"
                    autoFocus
                    placeholder="Ada Lovelace"
                    className={FIELD_CLASS}
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Email</span>
                  <input
                    id="setup-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    className={FIELD_CLASS}
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Password</span>
                  <input
                    id="setup-password"
                    name="password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    minLength={8}
                    maxLength={200}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    className={FIELD_CLASS}
                  />
                </label>
                <p className="flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-3 text-[12px] font-semibold leading-relaxed text-ink">
                  <ShieldCheck size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                  <span>
                    This account is the workspace Admin. Passwords are stored hashed on this
                    computer only. No email is sent.
                  </span>
                </p>
                {error ? (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                  >
                    <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    {error}
                  </p>
                ) : null}
                <button type="submit" disabled={busy !== null} className={`${BTN_PRIMARY} w-full`}>
                  {busy === 'account' ? 'Creating account…' : 'Create admin account'}
                  {busy !== 'account' ? <ArrowRight size={16} aria-hidden="true" /> : null}
                </button>
              </form>
            ) : null}

            {step === 'signin' ? (
              <form
                data-testid="setup-step-signin"
                onSubmit={handleSignin}
                className="space-y-4"
              >
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Email</span>
                  <input
                    id="setup-signin-email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoComplete="email"
                    placeholder="you@company.com"
                    className={FIELD_CLASS}
                  />
                </label>
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Password</span>
                  <input
                    id="setup-signin-password"
                    name="password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Your password"
                    className={FIELD_CLASS}
                  />
                </label>
                {error ? (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                  >
                    <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    {error}
                  </p>
                ) : null}
                <button type="submit" disabled={busy !== null} className={`${BTN_PRIMARY} w-full`}>
                  {busy === 'signin' ? 'Signing in…' : 'Sign in and continue'}
                </button>
              </form>
            ) : null}

            {step === 'details' ? (
              <form
                data-testid="setup-step-details"
                onSubmit={handleDetails}
                className="space-y-5"
              >
                <label className="block">
                  <span className="text-[12px] font-bold text-ink-soft">Team or server name</span>
                  <input
                    id="setup-server-name"
                    name="serverName"
                    value={serverName}
                    onChange={(event) => setServerName(event.target.value)}
                    required
                    maxLength={80}
                    autoFocus
                    placeholder="Acme Studio"
                    className={FIELD_CLASS}
                  />
                </label>
                <div>
                  <p id="setup-signup-label" className="text-[12px] font-bold text-ink-soft">
                    Who can create an account?
                  </p>
                  <div
                    role="radiogroup"
                    aria-labelledby="setup-signup-label"
                    className="mt-2 grid gap-2.5 sm:grid-cols-2"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={signupChoice === 'open'}
                      data-testid="setup-signup-open"
                      onClick={() => setSignupChoice('open')}
                      className={`rounded-2xl border p-3.5 text-left transition ${
                        signupChoice === 'open'
                          ? 'border-ink bg-paper shadow-card'
                          : 'border-line bg-surface hover:bg-paper'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-[13px] font-bold text-ink">
                        <span
                          aria-hidden="true"
                          className={`grid h-4 w-4 place-items-center rounded-full border ${
                            signupChoice === 'open' ? 'border-ink bg-ink' : 'border-line-strong'
                          }`}
                        >
                          {signupChoice === 'open' ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-paper" />
                          ) : null}
                        </span>
                        Open sign-up
                      </span>
                      <span className="mt-1.5 block text-[11.5px] leading-relaxed text-muted">
                        Anyone with the server address can create an account. New accounts join as
                        Members.
                      </span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={signupChoice === 'invite'}
                      data-testid="setup-signup-invite"
                      onClick={() => setSignupChoice('invite')}
                      className={`rounded-2xl border p-3.5 text-left transition ${
                        signupChoice === 'invite'
                          ? 'border-ink bg-paper shadow-card'
                          : 'border-line bg-surface hover:bg-paper'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-[13px] font-bold text-ink">
                        <span
                          aria-hidden="true"
                          className={`grid h-4 w-4 place-items-center rounded-full border ${
                            signupChoice === 'invite' ? 'border-ink bg-ink' : 'border-line-strong'
                          }`}
                        >
                          {signupChoice === 'invite' ? (
                            <span className="h-1.5 w-1.5 rounded-full bg-paper" />
                          ) : null}
                        </span>
                        Invite only
                      </span>
                      <span className="mt-1.5 block text-[11.5px] leading-relaxed text-muted">
                        New people need a one-time invite link from an Admin. Best for private
                        teams. You can change this later.
                      </span>
                    </button>
                  </div>
                </div>
                {error ? (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                  >
                    <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    {error}
                  </p>
                ) : null}
                <button type="submit" disabled={busy !== null} className={`${BTN_PRIMARY} w-full`}>
                  {busy === 'details' ? 'Saving…' : 'Save and continue'}
                  {busy !== 'details' ? <ArrowRight size={16} aria-hidden="true" /> : null}
                </button>
              </form>
            ) : null}

            {step === 'address' ? (
              <div data-testid="setup-step-address" className="space-y-4">
                <div className="rounded-2xl border border-line bg-paper p-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                    Server address
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code
                      data-testid="setup-server-url"
                      className="min-w-0 flex-1 basis-[200px] break-all rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[12.5px] font-semibold text-ink"
                    >
                      {serverUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy(serverUrl, 'server', 'Server address')}
                      className={BTN_SECONDARY}
                      aria-label="Copy server address"
                    >
                      {copiedKey === 'server' ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                      {copiedKey === 'server' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                    This address works on this computer. Use it to open Kando and to sign in as
                    Admin.
                  </p>
                </div>

                {lanUrls.length > 0 ? (
                  <div
                    data-testid="setup-lan-urls"
                    className="rounded-2xl border border-fern/25 bg-fern-soft p-4"
                  >
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink">
                      <Wifi size={13} aria-hidden="true" className="text-fern" />
                      On your local network
                    </p>
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
                      Teammates on the same Wi-Fi or office network open this address in their
                      browser:
                    </p>
                    <ul className="mt-2.5 space-y-2">
                      {lanUrls.map((url, index) => (
                        <li key={url} className="flex flex-wrap items-center gap-2">
                          <code className="min-w-0 flex-1 basis-[200px] break-all rounded-xl border border-line bg-surface px-3 py-2.5 font-mono text-[12.5px] font-semibold text-ink">
                            {url}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopy(url, `lan-${index}`, 'Network address')}
                            className={BTN_SECONDARY}
                            aria-label={`Copy network address ${index + 1}`}
                          >
                            {copiedKey === `lan-${index}` ? (
                              <Check size={14} aria-hidden="true" />
                            ) : (
                              <Copy size={14} aria-hidden="true" />
                            )}
                            {copiedKey === `lan-${index}` ? 'Copied' : 'Copy'}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2.5 text-[11.5px] leading-relaxed text-ink-soft">
                      If a teammate cannot connect, allow port access in this computer&apos;s
                      firewall while Kando is running.
                    </p>
                  </div>
                ) : status.boundLocalOnly ? (
                  <div
                    data-testid="setup-localhost-only"
                    className="rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-4 py-3 text-[12px] leading-relaxed text-[#71500A]"
                  >
                    <p className="flex items-start gap-2 font-bold">
                      <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                      Only this computer can connect right now
                    </p>
                    <p className="mt-1.5">
                      Kando is bound to localhost only. To let phones and other computers on your
                      Wi-Fi connect, stop Kando and restart it with:
                    </p>
                    <code className="mt-2 block break-all rounded-xl border border-line bg-paper px-3 py-2 font-mono text-[11.5px] font-semibold text-ink">
                      {status.bindCommand ||
                        `kando serve --bind 0.0.0.0 --port ${status.listenPort || 8080}`}
                    </code>
                  </div>
                ) : (
                  <p className="rounded-2xl border border-line bg-paper px-4 py-3 text-[12px] leading-relaxed text-muted">
                    No local network address was found on this computer. Teammates on your network
                    can connect once it has a network address, or you can put Kando behind a custom
                    domain later.
                  </p>
                )}

                <div
                  data-testid="setup-remote-hint"
                  className="rounded-2xl border border-line bg-paper px-4 py-3 text-[11.5px] leading-relaxed text-muted"
                >
                  <p className="font-bold text-ink-soft">Want to use Kando outside your home?</p>
                  <p className="mt-1">
                    After setup, open <span className="font-bold text-ink-soft">Admin → Access</span>{' '}
                    for guided remote access steps. The recommended path is Tailscale (private, no
                    router ports). You can also use your own domain with HTTPS. Remote access
                    stays off until you set it up.
                  </p>
                </div>

                <div className="rounded-2xl border border-line bg-surface px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                  Keep this computer on and Kando running while your team works. Closing the server
                  window stops the server; your data stays in the data folder.
                </div>

                {error ? (
                  <p
                    role="alert"
                    className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                  >
                    <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    {error}
                  </p>
                ) : null}
                {notice ? (
                  <p
                    role="status"
                    className="flex items-start gap-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[12px] font-semibold text-ink"
                  >
                    <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                    {notice}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => go('details')}
                    disabled={busy !== null}
                    className={BTN_SECONDARY}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleComplete()}
                    disabled={busy !== null}
                    className={BTN_PRIMARY}
                  >
                    {busy === 'complete' ? 'Finishing…' : 'Finish setup'}
                    {busy !== 'complete' ? <ArrowRight size={16} aria-hidden="true" /> : null}
                  </button>
                </div>
              </div>
            ) : null}

            {step === 'done' ? (
              <div data-testid="setup-step-done" className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5">
                  <Link2 size={14} aria-hidden="true" className="shrink-0 text-ember-strong" />
                  <span className="min-w-0 flex-1 break-words font-mono text-[12px] font-semibold text-ink">
                    {serverUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(serverUrl, 'done', 'Server address')}
                    className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                    aria-label="Copy server address"
                  >
                    {copiedKey === 'done' ? (
                      <Check size={13} aria-hidden="true" />
                    ) : (
                      <Copy size={13} aria-hidden="true" />
                    )}
                    {copiedKey === 'done' ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <ul
                  data-testid="setup-checklist"
                  aria-label="Setup checklist"
                  className="space-y-2"
                >
                  <li className="rounded-2xl border border-line bg-paper px-4 py-3">
                    <div className="flex items-start gap-3">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-canvas text-ink">
                        <UserPlus size={15} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-ink">Invite your teammates</p>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">
                          Open <span className="font-bold text-ink-soft">Admin → Get your team in</span>{' '}
                          to create one-time invite links and copy them to your team. You can also
                          switch sign-up between open and invite-only there.
                        </p>
                      </div>
                    </div>
                  </li>
                  <li className="rounded-2xl border border-line bg-paper px-4 py-3">
                    <div className="flex items-start gap-3">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-canvas text-ink">
                        <Smartphone size={15} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-ink">Open Kando on another device</p>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">
                          Open <span className="font-bold text-ink-soft">Admin → Access</span> to
                          see this server&apos;s local network addresses and QR codes. The same
                          panel has remote access steps for Tailscale (recommended) and your own
                          domain with HTTPS.
                        </p>
                      </div>
                    </div>
                  </li>
                  <li className="rounded-2xl border border-line bg-paper px-4 py-3">
                    <div className="flex items-start gap-3">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-canvas text-ink">
                        {backupDone ? (
                          <Check size={15} aria-hidden="true" className="text-fern" />
                        ) : (
                          <Download size={15} aria-hidden="true" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-ink">Download a first backup</p>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">
                          The server writes a daily backup and keeps the newest 7. Keep a copy of
                          your first backup somewhere safe.
                        </p>
                        {backupError ? (
                          <p role="alert" className="mt-2 text-[12px] font-semibold text-ember-strong">
                            {backupError}
                          </p>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleDownloadBackup()}
                            disabled={busy !== null}
                            className={`${BTN_SECONDARY} mt-2.5 h-9 px-3.5 text-[12px]`}
                          >
                            <Download size={13} aria-hidden="true" />
                            {busy === 'backup'
                              ? 'Preparing…'
                              : backupDone
                                ? 'Download backup again'
                                : 'Download backup'}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                  <li className="rounded-2xl border border-line bg-paper px-4 py-3">
                    <div className="flex items-start gap-3">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-canvas text-ink">
                        <Globe size={15} aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-ink">
                          Connect a custom domain{' '}
                          <span className="font-semibold text-muted">(optional)</span>
                        </p>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted">
                          To reach Kando from outside your network, open{' '}
                          <span className="font-bold text-ink-soft">Admin → Access</span> and
                          follow the Tailscale steps (recommended), or put Kando behind HTTPS with
                          a reverse proxy such as Caddy or nginx and point a domain at it.
                        </p>
                        <a
                          href={GUIDE_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex text-[12px] font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 hover:text-ember-strong"
                        >
                          Read the domain and HTTPS guide
                        </a>
                      </div>
                    </div>
                  </li>
                </ul>

                <p className="flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-ink">
                  <KeyRound size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                  <span>
                    Self-hosted Kando is free with no active-user limit. If you want Team features
                    for everyone, add a Team license key later in Admin → Server at the same flat
                    $30 per month. An expired key never locks or deletes your data; boards stay
                    readable and exportable and active users stay unlimited.
                  </span>
                </p>

                {notice ? (
                  <p role="status" className="text-[12px] font-semibold text-ink-soft">
                    {notice}
                  </p>
                ) : null}

                <button
                  type="button"
                  onClick={() => void onFinished()}
                  className={`${BTN_PRIMARY} w-full`}
                >
                  Open my workspace
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <p className="mt-6 text-center text-[11.5px] leading-relaxed text-muted">
            Self-hosted Kando · No cloud account needed · No active-user limit
          </p>
        </div>
      </main>
    </div>
  );
}
