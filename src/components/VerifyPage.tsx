import { useEffect, useRef, useState } from 'react';
import { ArrowRight, MailCheck, TriangleAlert } from 'lucide-react';
import { TeamApiError, teamApi } from '../lib/team';
import { LogoMark } from './Brand';

export function VerifyPage() {
  const [token] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('token') ?? '';
  });
  const [status, setStatus] = useState<'working' | 'done' | 'error'>(token ? 'working' : 'error');
  const [message, setMessage] = useState(
    token ? '' : 'This verification link is missing its token. Open the link from your email again.',
  );
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (!token) return;
    (async () => {
      try {
        await teamApi.verifyEmail(token);
        setStatus('done');
      } catch (err) {
        setStatus('error');
        setMessage(
          err instanceof TeamApiError
            ? err.message
            : 'Could not reach the server. Check that it is running, then open the link again.',
        );
      }
    })();
  }, [token]);

  return (
    <div data-testid="verify-page" className="grid min-h-dvh place-items-center bg-canvas px-5 py-10">
      <div className="w-full max-w-[460px] rounded-[28px] border border-line bg-surface p-7 text-center shadow-card sm:p-8">
        <LogoMark size={42} className="mx-auto" />
        {status === 'working' ? (
          <>
            <h1 className="mt-4 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Verifying your email…
            </h1>
            <p role="status" className="mt-2 text-sm leading-relaxed text-ink-soft">
              One moment while we check your verification link.
            </p>
          </>
        ) : status === 'done' ? (
          <>
            <span className="mx-auto mt-4 grid h-12 w-12 place-items-center rounded-full bg-fern-soft text-fern">
              <MailCheck size={24} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              Email verified
            </h1>
            <p role="status" className="mt-2 text-sm leading-relaxed text-ink-soft">
              Thanks — your email address is confirmed. Your boards and your team are ready.
            </p>
            <a
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper no-underline transition hover:bg-[#2b352f]"
            >
              Open Kando
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </>
        ) : (
          <>
            <span className="mx-auto mt-4 grid h-12 w-12 place-items-center rounded-full bg-[#FBF0D2] text-[#71500A]">
              <TriangleAlert size={24} aria-hidden="true" />
            </span>
            <h1 className="mt-3 font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              This link did not work
            </h1>
            <p role="alert" className="mt-2 text-sm leading-relaxed text-ink-soft">
              {message}
            </p>
            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              Sign in and press &ldquo;Resend email&rdquo; in the banner at the top of your
              workspace to get a new verification link.
            </p>
            <a
              href="/"
              className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper no-underline transition hover:bg-[#2b352f]"
            >
              Go to Kando
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </>
        )}
      </div>
    </div>
  );
}
