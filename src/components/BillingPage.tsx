import { useEffect, useState } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { TeamApiError, teamApi, type TeamServerInfo, type TeamUser } from '../lib/team';
import type { WorkspaceRole } from '../types';
import { BillingPanel } from './BillingPanel';
import { LogoMark, Wordmark } from './Brand';

interface MeResponse {
  authenticated: boolean;
  server: TeamServerInfo;
  user?: TeamUser;
  role?: WorkspaceRole;
}

export function BillingPage() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await teamApi.me();
        if (!cancelled) setMe(res);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof TeamApiError
              ? err.message
              : 'Cannot reach the server. Check that it is running, then reload this page.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div data-testid="billing-page" className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-ink/[0.06] bg-surface/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1040px] items-center justify-between gap-3 px-5 sm:px-8">
          <a href="/" className="flex items-center gap-2.5 no-underline" aria-label="Kando home">
            <Wordmark />
          </a>
          <a
            href="/"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink no-underline transition hover:bg-paper"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back to boards
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1040px] px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
        <p className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.18em] text-ember-strong">
          <ShieldCheck size={14} aria-hidden="true" />
          Plan &amp; billing
        </p>
        <h1 className="mt-2 font-display text-[34px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[42px]">
          Plan &amp; billing
        </h1>
        <p className="mt-2 max-w-[640px] text-[14px] leading-relaxed text-ink-soft">
          {me?.authenticated && me.user
            ? `${me.server.mode === 'hosted' ? 'Workspace' : 'Server'} for ${me.user.email}. See the current plan, active users, your Pro plan, invoices and upgrade options in one place.`
            : 'See the current plan, active users, your Pro plan, invoices and upgrade options in one place.'}
        </p>

        <div className="mt-6">
          {error ? (
            <div className="rounded-[28px] border border-line bg-surface p-6 text-center shadow-card">
              <p role="alert" className="text-sm font-semibold text-ink-soft">
                {error}
              </p>
              <a
                href="/"
                className="mt-4 inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-sm font-bold text-paper no-underline"
              >
                Go to Kando
              </a>
            </div>
          ) : !me ? (
            <p role="status" className="py-10 text-center text-sm font-semibold text-muted">
              Opening Plan &amp; billing…
            </p>
          ) : !me.authenticated ? (
            <div className="rounded-[28px] border border-line bg-surface p-6 text-center shadow-card sm:p-8">
              <LogoMark size={40} className="mx-auto" />
              <h2 className="mt-3 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
                Sign in to see Plan &amp; billing
              </h2>
              <p className="mx-auto mt-2 max-w-[420px] text-[13.5px] leading-relaxed text-ink-soft">
                {me.server.mode === 'hosted'
                  ? 'Use your workspace account. A workspace Admin manages Team; each person can buy and manage Pro.'
                  : 'Sign in with your server account to continue.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <a
                  href="/"
                  className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-sm font-bold text-paper no-underline transition hover:bg-[#2b352f]"
                >
                  Sign in
                </a>
                <a
                  href="/pricing"
                  className="inline-flex h-11 items-center justify-center rounded-full border border-line-strong bg-surface px-6 text-sm font-bold text-ink no-underline transition hover:bg-paper"
                >
                  See pricing
                </a>
              </div>
            </div>
          ) : (
            <>
              {me.server.mode === 'hosted' && me.user?.operator ? (
                <p className="mb-4 text-[12px] font-semibold text-ink-soft">
                  Operator account:{' '}
                  <a href="/owner" className="font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-2">
                    open the owner console
                  </a>
                  .
                </p>
              ) : null}
              <BillingPanel canManage={me.role === 'Admin'} />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
