import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, MailCheck, TriangleAlert } from 'lucide-react';
import { TeamApiError, teamApi } from '../lib/team';
import { LogoMark } from './Brand';

const FIELD_CLASS =
  'mt-1.5 h-12 w-full rounded-2xl border border-line bg-paper px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong';

export function ResetPasswordPage() {
  const [token] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('token') ?? '';
  });
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [status, setStatus] = useState<'form' | 'working' | 'done'>('form');
  const [message, setMessage] = useState('');
  const [error, setError] = useState(
    token ? null : 'This password reset link is missing its token. Request a new one from the sign-in screen.',
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'working') return;
    setError(null);
    setMessage('');
    if (password.length < 8) {
      setError('Use at least 8 characters for the new password.');
      return;
    }
    if (password !== confirm) {
      setError('The two passwords do not match.');
      return;
    }
    setStatus('working');
    try {
      const res = await teamApi.confirmPasswordReset(token, password);
      setMessage(res.message || 'Your password was updated. Sign in with your new password.');
      setStatus('done');
      setPassword('');
      setConfirm('');
    } catch (err) {
      setStatus('form');
      setError(
        err instanceof TeamApiError
          ? err.message
          : 'Could not reach the server. Check that it is running, then try again.',
      );
    }
  };

  return (
    <div data-testid="reset-password-page" className="grid min-h-dvh place-items-center bg-canvas px-5 py-10">
      <div className="w-full max-w-[460px] rounded-[28px] border border-line bg-surface p-7 text-center shadow-card sm:p-8">
        <LogoMark size={42} className="mx-auto" />
        {status === 'done' ? (
          <>
            <span className="mx-auto mt-4 grid h-12 w-12 place-items-center rounded-full bg-fern-soft text-fern">
              <MailCheck size={24} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Password updated
            </h1>
            <p role="status" className="mt-2 text-sm leading-relaxed text-ink-soft">
              {message}
            </p>
            <a
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper no-underline transition hover:bg-[#2b352f]"
            >
              Sign in
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </>
        ) : (
          <>
            <span className="mx-auto mt-4 grid h-12 w-12 place-items-center rounded-full bg-ember-soft text-ember-strong">
              <KeyRound size={24} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Set a new password
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Choose a new password with at least 8 characters. After you save it, every signed-in
              device is signed out.
            </p>
            <form onSubmit={submit} className="mt-6 space-y-4 text-left" noValidate>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">New password</span>
                <input
                  id="reset-password"
                  name="new-password"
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
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Confirm new password</span>
                <input
                  id="reset-password-confirm"
                  name="confirm-password"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  required
                  minLength={8}
                  maxLength={200}
                  autoComplete="new-password"
                  placeholder="Type it again"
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
              <button
                type="submit"
                disabled={status === 'working' || !token}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-60"
              >
                {status === 'working' ? 'Saving…' : 'Set new password'}
                {status !== 'working' ? <ArrowRight size={16} aria-hidden="true" /> : null}
              </button>
            </form>
            <p className="mt-5 text-center text-[13px] font-semibold text-ink-soft">
              <a
                href="/"
                className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-4 transition hover:text-ember-strong"
              >
                Back to sign in
              </a>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
