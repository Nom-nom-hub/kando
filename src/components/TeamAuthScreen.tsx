import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ShieldCheck,
  TriangleAlert,
  Users,
  WifiOff,
} from 'lucide-react';
import {
  TeamApiError,
  inviteTokenFromUrl,
  roleLabel,
  teamApi,
  type TeamInviteInfo,
  type TeamServerInfo,
} from '../lib/team';
import { LogoMark, Wordmark } from './Brand';
import { OidcSignInButton } from './OidcSignInButton';

interface TeamAuthScreenProps {
  initialMessage?: string | null;
  onAuthed: () => Promise<boolean>;
}

type AuthMode = 'signin' | 'signup' | 'invite';

const FIELD_CLASS =
  'mt-1.5 h-12 w-full rounded-2xl border border-line bg-paper px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong read-only:bg-canvas read-only:text-ink-soft';

function HeroBoardArt() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -right-16 top-1/2 hidden h-[440px] w-[380px] -translate-y-1/2 rotate-[-7deg] rounded-[32px] border border-white/10 bg-white/[0.045] p-4 xl:block"
    >
      <div className="grid h-full grid-cols-3 gap-3">
        {[0, 1, 2].map((column) => (
          <div key={column} className="space-y-2.5 rounded-2xl bg-white/[0.05] p-2.5">
            <div className="h-2.5 w-14 rounded-full bg-white/25" />
            <div className="h-14 rounded-xl bg-white/10" />
            <div
              className={`h-14 rounded-xl ${
                column === 1 ? 'bg-[#e07a55]/70' : column === 2 ? 'bg-[#74c7a4]/45' : 'bg-white/10'
              }`}
            />
            <div className="h-14 rounded-xl bg-white/10" />
            <div className="h-14 rounded-xl bg-white/[0.07]" />
            {column === 0 ? <div className="h-14 rounded-xl bg-white/[0.07]" /> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TeamAuthScreen({ initialMessage, onAuthed }: TeamAuthScreenProps) {
  const inviteToken = useMemo(() => inviteTokenFromUrl(), []);
  const [server, setServer] = useState<TeamServerInfo | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [invite, setInvite] = useState<TeamInviteInfo | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [mode, setMode] = useState<AuthMode>(inviteToken ? 'invite' : 'signin');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [waitlistedMessage, setWaitlistedMessage] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const [forgotNotice, setForgotNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const hosted = server?.mode === 'hosted';

  useEffect(() => {
    if (initialMessage) setSubmitError(initialMessage);
  }, [initialMessage]);

  // A failed single sign-on attempt returns here with a readable message.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oidcError = params.get('oidc_error');
    if (!oidcError) return;
    setSubmitError(oidcError);
    params.delete('oidc_error');
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (rest ? `?${rest}` : '') + window.location.hash,
    );
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const health = await teamApi.health();
        if (cancelled) return;
        setServer(health);
        if (!inviteToken) setMode(health.needsSetup ? 'signup' : 'signin');
      } catch {
        if (cancelled) return;
        setServerError(
          'Cannot reach the server. Check that it is running, then reload this page.',
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (inviteToken) {
        try {
          const info = await teamApi.getInvite(inviteToken);
          if (cancelled) return;
          setInvite(info);
          if (info.email) setEmail(info.email);
        } catch (error) {
          if (cancelled) return;
          setInviteError(
            error instanceof TeamApiError
              ? error.message
              : 'This invite link could not be loaded. Try again.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  useEffect(() => {
    if (!loading) firstFieldRef.current?.focus({ preventScroll: true });
  }, [loading, mode, forgot]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setForgot(false);
    setForgotNotice(null);
    setSubmitError(null);
    setWaitlistedMessage(null);
    setPassword('');
  };

  const startForgot = () => {
    setForgot(true);
    setForgotNotice(null);
    setSubmitError(null);
    setPassword('');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      if (forgot) {
        const res = await teamApi.requestPasswordReset(email.trim());
        setForgotNotice(
          res.message ||
            'If an account exists for that email, we sent a password reset link that works once and expires in 60 minutes.',
        );
        return;
      }
      if (mode === 'signin') {
        await teamApi.login({ email: email.trim(), password });
      } else if (mode === 'signup') {
        const res = await teamApi.signup({
          email: email.trim(),
          displayName: displayName.trim(),
          password,
          ...(hosted ? { workspaceName: workspaceName.trim() } : {}),
        });
        if (res.waitlisted) {
          setWaitlistedMessage(
            res.message ||
              'You are on the waiting list. We will email you when your workspace is ready.',
          );
          return;
        }
      } else {
        if (!inviteToken) {
          setSubmitError('This invite link is missing its token. Ask an Admin for a new link.');
          return;
        }
        await teamApi.acceptInvite(inviteToken, {
          email: email.trim() || undefined,
          displayName: displayName.trim(),
          password,
        });
        window.history.replaceState(null, '', '/');
        window.location.hash = '#/';
      }
      const ok = await onAuthed();
      if (!ok) {
        setSubmitError('Signed in, but the workspace could not be loaded. Try again.');
      }
    } catch (error) {
      setSubmitError(
        error instanceof TeamApiError
          ? error.message
          : 'Could not reach the server. Check your connection and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas px-6" role="status" aria-live="polite">
        <div className="flex flex-col items-center text-center">
          <LogoMark size={46} />
          <p className="mt-4 font-display text-[28px] font-semibold tracking-[-0.03em] text-ink">Kando</p>
          <p className="mt-1 text-sm text-muted">Opening your team server…</p>
        </div>
      </div>
    );
  }

  if (serverError) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas px-5 py-10">
        <div className="w-full max-w-[440px] rounded-[28px] border border-line bg-surface p-7 text-center shadow-card">
          <LogoMark size={44} className="mx-auto" />
          <h1 className="mt-4 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
            The server did not answer
          </h1>
          <p role="alert" className="mt-2 text-sm leading-relaxed text-ink-soft">
            {serverError}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-sm font-bold text-paper transition hover:bg-[#2b352f]"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const serverName = server?.name || invite?.server.name || 'Kando team server';
  const hostedMode = Boolean(hosted);
  const needsSetup = Boolean(server?.needsSetup && !invite && !hostedMode);
  const signupOpen = server?.signupOpen ?? true;
  const signupMode = server?.signupMode ?? (signupOpen ? 'open' : 'closed');
  const waitlistMode = hostedMode && signupMode === 'waitlist';
  const effectiveMode: AuthMode = mode === 'invite' && !inviteToken ? 'signin' : mode;

  const heading = forgot
    ? 'Reset your password'
    : effectiveMode === 'signin'
      ? `Sign in to ${serverName}`
      : effectiveMode === 'signup'
        ? needsSetup
          ? 'Set up your team server'
          : hostedMode
            ? waitlistMode
              ? 'Join the waiting list'
              : 'Create your workspace'
            : `Create your ${serverName} account`
        : `Join ${hostedMode ? invite?.workspaceName || 'the workspace' : serverName}`;
  const subtitle = forgot
    ? 'Enter the email for your account and we will send a single-use link that expires in 60 minutes.'
    : effectiveMode === 'signin'
      ? hostedMode
        ? 'Use the account you signed up with, or the one your workspace Admin created for you.'
        : 'Use the account your Admin created for you, or the one you signed up with.'
      : effectiveMode === 'signup'
        ? needsSetup
          ? 'Create the first account. It becomes the workspace Admin and can invite the rest of the team.'
          : hostedMode
            ? waitlistMode
              ? 'Sign-ups open in steps. Leave your details and we will email you when your workspace is ready. No account is created yet.'
              : 'Start free with up to 3 active users. No card needed. We will email you a verification link.'
            : 'Create a local account on this server. No email is sent and no cloud service is used.'
        : 'Create your account to join the workspace. This invite link works once.';

  const submitLabel = submitting
    ? forgot
      ? 'Sending…'
      : effectiveMode === 'signin'
        ? 'Signing in…'
        : effectiveMode === 'signup'
          ? waitlistMode
            ? 'Joining…'
            : 'Creating workspace…'
          : 'Joining…'
    : forgot
      ? 'Send reset link'
      : effectiveMode === 'signin'
        ? 'Sign in'
        : effectiveMode === 'signup'
          ? waitlistMode
            ? 'Join waiting list'
            : hostedMode
              ? 'Create workspace'
              : 'Create account'
          : 'Join workspace';

  const emailLocked = effectiveMode === 'invite' && Boolean(invite?.email);
  const passwordAutoComplete =
    effectiveMode === 'signin' ? 'current-password' : 'new-password';
  const showForm = !forgot || !forgotNotice;

  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[1.04fr_0.96fr]">
      <aside className="relative hidden overflow-hidden bg-[#17362c] text-[#f8f4ec] lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 bottom-[-140px] h-[420px] w-[420px] rounded-full bg-[#2f6b55] opacity-60 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-[-80px] top-[-120px] h-[360px] w-[360px] rounded-full bg-[#d4522d] opacity-25 blur-3xl"
        />
        <HeroBoardArt />
        <div className="relative z-10 flex items-center gap-2.5">
          <LogoMark size={34} />
          <span className="font-display text-[28px] font-bold leading-none tracking-[-0.04em]">
            Kando
          </span>
        </div>
        <div className="relative z-10 max-w-[30rem]">
          <p className="text-[11.5px] font-bold uppercase tracking-[0.2em] text-[#f2b49c]">
            {hostedMode ? 'Kando hosted' : 'Team server'}
          </p>
          <h1 className="mt-3 font-display text-[46px] font-semibold leading-[1.04] tracking-[-0.03em] xl:text-[54px]">
            {hostedMode
              ? "Your team's boards, ready in a minute."
              : "Your team's boards, on your own server."}
          </h1>
          <p className="mt-4 max-w-[26rem] text-[15.5px] leading-relaxed text-[#f8f4ec]/75">
            {hostedMode
              ? "Sign up free, invite your team, and see each other's changes in seconds. Upgrade to Pro ($39/year for one person) or Team ($30/month flat for the whole workspace) when you need more."
              : "Sign in, share boards, and see each other's changes in seconds. Runs on a computer in your office or a small VPS — no cloud needed."}
          </p>
          <ul className="mt-8 space-y-3.5 text-[14px] text-[#f8f4ec]/90">
            <li className="flex items-start gap-3">
              <Users size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>
                {hostedMode
                  ? 'One private workspace per team, with roles for Admins, Members and Guests.'
                  : 'Local accounts and roles for a team of any size.'}
              </span>
            </li>
            <li className="flex items-start gap-3">
              <WifiOff size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>Keeps working through short disconnects and syncs when back online.</span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[#f2b49c]" />
              <span>
                {hostedMode
                  ? 'Free for up to 3 active users. Pro $39 a year for one person, Team $30 a month flat for the whole workspace.'
                  : 'Free with no active-user limit. A Team license $30 a month flat adds Team features for everyone.'}
              </span>
            </li>
          </ul>
        </div>
        <p className="relative z-10 text-[11.5px] font-semibold uppercase tracking-[0.16em] text-[#f8f4ec]/45">
          {hostedMode
            ? 'Hosted by Kando · Free up to 3 active users · No card needed'
            : 'Self-hosted · No telemetry · No external services'}
        </p>
      </aside>

      <main className="relative flex min-h-dvh flex-col px-5 pb-7 pt-[calc(1.75rem+env(safe-area-inset-top))] sm:px-10 lg:justify-center lg:px-14 lg:py-12">
        <div className="mb-8 flex items-center justify-between gap-3 lg:hidden">
          <Wordmark />
          <span className="min-w-0 max-w-[46%] break-words rounded-full border border-line bg-surface px-3 py-1.5 text-left text-[11.5px] font-bold leading-snug text-ink-soft">
            {serverName}
          </span>
        </div>

        <div className="mx-auto w-full max-w-[432px]">
          <p className="hidden items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.18em] text-ember-strong lg:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-ember-strong" aria-hidden="true" />
            {serverName}
          </p>
          <h2
            data-testid="team-auth-title"
            className="mt-2 font-display text-[32px] font-semibold leading-[1.08] tracking-[-0.025em] text-ink sm:text-[38px]"
          >
            {heading}
          </h2>
          <p className="mt-2.5 text-[14px] leading-relaxed text-muted">{subtitle}</p>

          {needsSetup && effectiveMode === 'signup' ? (
            <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-fern/25 bg-fern-soft px-4 py-3 text-[12.5px] font-semibold leading-relaxed text-ink">
              <ShieldCheck size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
              <span>
                New server: the first account becomes the workspace Admin. You can invite the rest
                of the team from the Admin area after you sign in.
              </span>
            </div>
          ) : null}

          <div className="mt-6 rounded-[28px] border border-line bg-surface p-5 shadow-card sm:p-7">
            {waitlistedMessage ? (
              <div data-testid="waitlist-confirmation" role="status">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-fern-soft text-fern">
                  <ShieldCheck size={20} aria-hidden="true" />
                </span>
                <h3 className="mt-3 font-display text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                  You are on the waiting list
                </h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
                  {waitlistedMessage}
                </p>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  No account was created yet. We sent a confirmation email. When your workspace is
                  approved, we will email you a verification link.
                </p>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f]"
                >
                  Back to sign in
                </button>
              </div>
            ) : effectiveMode === 'invite' && inviteError ? (
              <div role="alert" className="rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-4 text-[13px] leading-relaxed text-[#71500A]">
                <p className="flex items-start gap-2 font-bold">
                  <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
                  {inviteError}
                </p>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="mt-3 inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                >
                  Sign in instead
                </button>
              </div>
            ) : (
              <>
                {!forgot && effectiveMode !== 'invite' ? <OidcSignInButton /> : null}
                {effectiveMode === 'invite' && invite ? (
                  <div className="mb-5 rounded-2xl border border-line bg-paper px-4 py-3 text-[12.5px] leading-relaxed text-ink-soft">
                    You were invited as{' '}
                    <span className="font-bold text-ink">{roleLabel(invite.role)}</span>
                    {invite.email ? (
                      <>
                        {' '}
                        for <span className="font-bold text-ink">{invite.email}</span>
                      </>
                    ) : null}
                    .
                  </div>
                ) : null}

                {!showForm ? (
                  <div data-testid="forgot-password-notice" role="status">
                    <span className="grid h-11 w-11 place-items-center rounded-full bg-fern-soft text-fern">
                      <ShieldCheck size={20} aria-hidden="true" />
                    </span>
                    <h3 className="mt-3 font-display text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                      Check your instructions
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">{forgotNotice}</p>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                      The link works once and expires in 60 minutes. Check the server console if this
                      server does not send email.
                    </p>
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f]"
                    >
                      Back to sign in
                    </button>
                  </div>
                ) : (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
                  {effectiveMode === 'signup' && hostedMode ? (
                    <label className="block">
                      <span className="text-[12px] font-bold text-ink-soft">Workspace name</span>
                      <input
                        ref={firstFieldRef}
                        id="auth-workspace-name"
                        name="workspaceName"
                        value={workspaceName}
                        onChange={(event) => setWorkspaceName(event.target.value)}
                        required
                        maxLength={80}
                        autoComplete="organization"
                        placeholder="Acme Team"
                        className={FIELD_CLASS}
                      />
                    </label>
                  ) : null}
                  {effectiveMode !== 'signin' ? (
                    <label className="block">
                      <span className="text-[12px] font-bold text-ink-soft">Display name</span>
                      <input
                        ref={
                          effectiveMode === 'invite' || (effectiveMode === 'signup' && !hostedMode)
                            ? firstFieldRef
                            : undefined
                        }
                        id="auth-display-name"
                        name="name"
                        value={displayName}
                        onChange={(event) => setDisplayName(event.target.value)}
                        required
                        maxLength={60}
                        autoComplete="name"
                        placeholder="Ada Lovelace"
                        className={FIELD_CLASS}
                      />
                    </label>
                  ) : null}

                  <label className="block">
                    <span className="text-[12px] font-bold text-ink-soft">Email</span>
                    <input
                      ref={effectiveMode === 'signin' ? firstFieldRef : undefined}
                      id="auth-email"
                      name="email"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      readOnly={emailLocked}
                      autoComplete="email"
                      placeholder="you@company.com"
                      className={FIELD_CLASS}
                    />
                  </label>

                  {!forgot ? (
                    <div className="block">
                      <div className="flex items-center justify-between gap-2 text-[12px] font-bold text-ink-soft">
                        <label htmlFor="auth-password">Password</label>
                        {effectiveMode === 'signin' ? (
                          <button
                            type="button"
                            onClick={startForgot}
                            className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
                          >
                            Forgot password?
                          </button>
                        ) : null}
                      </div>
                      <input
                        id="auth-password"
                        name="password"
                        type="password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                        minLength={effectiveMode === 'signin' ? undefined : 8}
                        maxLength={200}
                        autoComplete={passwordAutoComplete}
                        placeholder={effectiveMode === 'signin' ? 'Your password' : 'At least 8 characters'}
                        className={FIELD_CLASS}
                      />
                    </div>
                  ) : null}

                  {submitError ? (
                    <p
                      role="alert"
                      className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                    >
                      <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                      {submitError}
                    </p>
                  ) : null}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-60"
                  >
                    {submitLabel}
                    {!submitting ? <ArrowRight size={16} aria-hidden="true" /> : null}
                  </button>
                </form>
                )}
                {!forgot && effectiveMode !== 'signin' ? (
                  <p
                    data-testid="auth-terms"
                    className="mt-4 text-center text-[12.5px] leading-relaxed text-muted"
                  >
                    By creating an account you agree to the{' '}
                    <a
                      href="/terms.html"
                      className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-2 transition hover:text-ember-strong"
                    >
                      Terms
                    </a>{' '}
                    and{' '}
                    <a
                      href="/privacy.html"
                      className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-2 transition hover:text-ember-strong"
                    >
                      Privacy Policy
                    </a>
                    .
                  </p>
                ) : null}
              </>
            )}
          </div>

          <div className="mt-5 space-y-2 text-center text-[13px] font-semibold text-ink-soft">
            {forgot ? (
              <p>
                Remember your password?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
                >
                  Sign in
                </button>
              </p>
            ) : effectiveMode === 'signin' ? (
              signupOpen ? (
                <p>
                  {hostedMode ? (waitlistMode ? 'Want to try Kando?' : 'New to Kando?') : 'New to this server?'}{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
                  >
                    {hostedMode
                      ? waitlistMode
                        ? 'Join the waiting list'
                        : 'Create a free workspace'
                      : 'Create an account'}
                  </button>
                </p>
              ) : (
                <p className="text-muted">
                  {hostedMode
                    ? 'Sign-up is closed right now. Ask for an invite link or check back later.'
                    : 'Sign-up is closed on this server. Ask an Admin for an invite link.'}
                </p>
              )
            ) : (
              <p>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
                >
                  Sign in
                </button>
              </p>
            )}
            {inviteToken && effectiveMode !== 'invite' && !inviteError ? (
              <p>
                Have an invite link?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('invite')}
                  className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
                >
                  Join with your invite
                </button>
              </p>
            ) : null}
          </div>

          {hostedMode ? (
            <p className="mt-5 text-center text-[12.5px] font-semibold text-ink-soft">
              Free for up to 3 active users ·{' '}
              <a
                href="/pricing"
                className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
              >
                See plans and pricing
              </a>
            </p>
          ) : null}
          <p className="mt-8 text-center text-[11.5px] leading-relaxed text-muted">
            {hostedMode
              ? 'We send a verification email after sign-up. Trouble signing in? Use “Forgot password?” or ask a workspace Admin to help.'
              : 'Password reset email works when SMTP is configured. Trouble signing in? Use “Forgot password?” or ask a workspace Admin to help.'}
          </p>
        </div>
      </main>
    </div>
  );
}
