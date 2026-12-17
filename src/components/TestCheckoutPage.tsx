import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock, ShieldCheck, TriangleAlert } from 'lucide-react';
import { TeamApiError, teamApi, type TeamTestSession } from '../lib/team';
import { LogoMark } from './Brand';

function formatMoney(cents: number, currency = 'usd'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: 2,
    }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Cannot reach the server. Check that it is running, then try again.';
}

export function TestCheckoutPage() {
  const [sessionId] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('session') ?? '';
  });
  const [session, setSession] = useState<TeamTestSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    if (!sessionId) {
      setError('This test checkout link is missing its session. Start again from Plan & billing.');
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const res = await teamApi.testSession(sessionId);
        setSession(res.session);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
      }
    })();
  }, [sessionId]);

  const pay = async () => {
    if (busy || !session) return;
    setBusy('pay');
    setError(null);
    try {
      const res = await teamApi.testSessionComplete(session.id);
      window.location.assign(res.url || session.successUrl || '/billing?checkout=success');
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  };

  const failPayment = async () => {
    if (busy || !session) return;
    setBusy('fail');
    setError(null);
    try {
      await teamApi.testSessionFail(session.id);
      setFailed(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const cancel = () => {
    window.location.assign(session?.cancelUrl || '/billing?checkout=cancel');
  };

  return (
    <div data-testid="test-checkout-page" className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-ink/[0.06] bg-surface/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[960px] items-center justify-between gap-3 px-5 sm:px-8">
          <span className="flex items-center gap-2.5">
            <LogoMark size={28} />
            <span className="font-display text-[22px] font-bold tracking-[-0.03em]">Kando</span>
            <span className="rounded-full border border-[#F0D79A] bg-[#FBF0D2] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.08em] text-[#71500A]">
              Test checkout
            </span>
          </span>
          <button
            type="button"
            onClick={cancel}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-paper"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Cancel and return
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[520px] px-5 pb-16 pt-10 sm:px-8">
        <div className="rounded-[28px] border border-line bg-surface p-6 shadow-card sm:p-7">
          <div className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.16em] text-[#71500A]">
            <ShieldCheck size={14} aria-hidden="true" />
            Test mode · no real charge
          </div>

          {loading ? (
            <p role="status" className="mt-6 text-center text-sm font-semibold text-muted">
              Loading the test checkout…
            </p>
          ) : !session ? (
            <div className="mt-5">
              <p
                role="alert"
                className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
              >
                <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                {error || 'This test checkout session was not found.'}
              </p>
              <a
                href="/billing"
                className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-full bg-ink px-5 text-sm font-bold text-paper no-underline"
              >
                Back to Plan &amp; billing
              </a>
            </div>
          ) : (
            <>
              <p className="mt-4 text-[12px] font-bold uppercase tracking-[0.14em] text-muted">
                Subscribe to
              </p>
              <h1 className="mt-1 font-display text-[30px] font-semibold leading-tight tracking-[-0.025em] text-ink">
                Kando {session.planName}
              </h1>
              <p className="mt-1 text-[13px] font-semibold text-ink-soft">
                Workspace: {session.workspace}
              </p>

              <div className="mt-5 rounded-2xl border border-line bg-paper p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-bold text-ink">{session.planName} plan</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
                      {session.plan === 'team'
                        ? `${session.seats} ${session.seats === 1 ? 'seat' : 'seats'} · billed monthly · ${session.priceLabel}`
                        : `Billed yearly · ${session.priceLabel}`}
                    </p>
                  </div>
                  <p className="font-display text-[22px] font-semibold leading-none tracking-[-0.02em] text-ink">
                    {formatMoney(session.amountCents, session.currency)}
                  </p>
                </div>
              </div>

              <div className="mt-4 rounded-2xl border border-line bg-paper px-3.5 py-3 text-[12px] leading-relaxed text-ink-soft">
                <p className="flex items-start gap-2">
                  <Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
                  <span>
                    This is Kando&apos;s built-in test provider. It uses the same billing endpoints
                    and events as Stripe, but no card is asked for and no money moves.
                  </span>
                </p>
              </div>

              {error ? (
                <p
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                >
                  <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                  {error}
                </p>
              ) : null}

              {failed ? (
                <div
                  role="alert"
                  data-testid="test-checkout-failed"
                  className="mt-4 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] leading-relaxed text-[#71500A]"
                >
                  <p className="flex items-start gap-2 font-bold">
                    <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                    Payment failed (test). No money moved.
                  </p>
                  <p className="mt-1">
                    Kando marked the workspace as past due and sent a payment-failed email. You can
                    go back to Plan &amp; billing or try the payment again.
                  </p>
                </div>
              ) : null}

              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => void pay()}
                  disabled={busy !== null}
                  data-testid="test-checkout-pay"
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-60"
                >
                  {busy === 'pay' ? 'Completing test payment…' : `Pay ${formatMoney(session.amountCents, session.currency)} (test)`}
                </button>
                <button
                  type="button"
                  onClick={() => void failPayment()}
                  disabled={busy !== null}
                  data-testid="test-checkout-fail"
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-[13px] font-bold text-ink transition hover:bg-paper disabled:opacity-60"
                >
                  {busy === 'fail' ? 'Simulating failure…' : 'Simulate failed payment'}
                </button>
                <button
                  type="button"
                  onClick={cancel}
                  disabled={busy !== null}
                  data-testid="test-checkout-cancel"
                  className="inline-flex h-11 w-full items-center justify-center rounded-full px-5 text-[13px] font-bold text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-60"
                >
                  Cancel checkout
                </button>
              </div>

              {failed ? (
                <a
                  href="/billing"
                  className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-[13px] font-bold text-ink no-underline transition hover:bg-paper"
                >
                  <Check size={15} aria-hidden="true" />
                  Back to Plan &amp; billing
                </a>
              ) : null}
            </>
          )}
        </div>
        <p className="mt-5 text-center text-[11.5px] leading-relaxed text-muted">
          Test provider · No external account · No real charges
        </p>
      </main>
    </div>
  );
}
