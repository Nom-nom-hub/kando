import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  CreditCard,
  ExternalLink,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import { TeamApiError, teamApi, type TeamBillingInvoice, type TeamBillingOverview, type TeamPlan } from '../lib/team';

interface BillingPanelProps {
  canManage?: boolean;
  onChanged?: () => void | Promise<void>;
  embedded?: boolean;
  initialOverview?: TeamBillingOverview;
}

const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:cursor-not-allowed disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40';
const BTN_DANGER =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ember-strong transition hover:bg-ember-soft/50 disabled:cursor-not-allowed disabled:opacity-40';

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check your connection and try again.';
}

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

function formatDate(raw?: string): string {
  if (!raw) return '—';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function statusLabel(status: string): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'past_due':
      return 'Past due · grace period';
    case 'canceled':
      return 'Canceled';
    case 'expired':
      return 'Expired';
    default:
      return status || 'Not active';
  }
}

function planFeatures(plan: TeamPlan): string[] {
  if (plan.featureLabels && plan.featureLabels.length > 0) return plan.featureLabels;
  if (plan.id === 'free') {
    return [
      'Full local app, unlimited',
      `Hosted: up to ${plan.activeUserLimit || 3} active users`,
      'Self-hosted: unlimited active users',
      'All views, basic automation, custom fields, Trello import',
    ];
  }
  return plan.features;
}

export function BillingPanel({
  canManage = false,
  onChanged,
  embedded = false,
  initialOverview,
}: BillingPanelProps) {
  const [overview, setOverview] = useState<TeamBillingOverview | null>(initialOverview ?? null);
  const [loading, setLoading] = useState(!initialOverview);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmCancelPro, setConfirmCancelPro] = useState(false);

  const applyOverview = useCallback((data: TeamBillingOverview) => {
    setOverview(data);
  }, []);

  const load = useCallback(async () => {
    try {
      const data = await teamApi.billing();
      applyOverview(data);
      setLoadError(null);
      return data;
    } catch (err) {
      setLoadError(errorText(err));
      return null;
    } finally {
      setLoading(false);
    }
  }, [applyOverview]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await teamApi.billing();
        if (cancelled) return;
        applyOverview(data);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) setLoadError(errorText(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyOverview]);

  useEffect(() => {
    if (embedded || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    const portal = params.get('portal');
    if (checkout === 'success') {
      setNotice('Payment received. Your plan is updated.');
    } else if (checkout === 'cancel') {
      setNotice('Checkout was cancelled. No charge was made.');
    } else if (portal === 'test') {
      setNotice('Test billing has no separate portal: use the test actions on this page.');
    }
    if (checkout || portal) {
      params.delete('checkout');
      params.delete('portal');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
  }, [embedded]);

  const refresh = async (message?: string | null) => {
    const data = await teamApi.billing();
    applyOverview(data);
    if (message) setNotice(message);
    if (onChanged) await onChanged();
  };

  const run = async (key: string, action: () => Promise<string | null | void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const startCheckout = (planId: string) => {
    void run(`checkout-${planId}`, async () => {
      const res = await teamApi.billingCheckout({ plan: planId });
      window.location.assign(res.url);
      return null;
    });
  };

  const openPortal = (scope?: 'pro') => {
    void run(scope === 'pro' ? 'portal-pro' : 'portal', async () => {
      const res = await teamApi.billingPortal(scope);
      if (res.url.includes('portal=test')) {
        await refresh('Test billing has no separate portal: use the test actions on this page.');
        return null;
      }
      window.location.assign(res.url);
      return null;
    });
  };

  const cancelPlan = (scope?: 'pro') => {
    void run(scope === 'pro' ? 'cancel-pro' : 'cancel', async () => {
      const res = await teamApi.billingCancel(scope);
      if (scope === 'pro') {
        setConfirmCancelPro(false);
        await refresh(
          res.cancelAtPeriodEnd
            ? 'Pro cancellation scheduled. Pro stays active until the end of the billing period.'
            : 'Pro cancelled. Pro features stopped; nothing was deleted.',
        );
      } else {
        setConfirmCancel(false);
        await refresh(
          res.cancelAtPeriodEnd
            ? 'Cancellation scheduled. The plan stays active until the end of the billing period.'
            : 'Plan cancelled. This workspace is now on Free; nothing was deleted.',
        );
      }
      return null;
    });
  };

  const testAction = (kind: 'renew' | 'fail' | 'cancel', scope?: 'pro') => {
    const key = scope === 'pro' ? `test-pro-${kind}` : `test-${kind}`;
    void run(key, async () => {
      if (kind === 'renew') {
        await teamApi.testRenew(scope);
        await refresh(
          scope === 'pro'
            ? 'Test Pro renewal recorded: the period was extended and a paid invoice was added.'
            : 'Test renewal recorded: the period was extended and a paid invoice was added.',
        );
      } else if (kind === 'fail') {
        await teamApi.testFail(scope);
        await refresh(
          scope === 'pro'
            ? 'Test Pro failed payment recorded: Pro is past due and a notice is shown.'
            : 'Test failed payment recorded: the workspace is past due and a notice is shown.',
        );
      } else {
        await teamApi.testCancel(scope);
        await refresh(
          scope === 'pro'
            ? 'Test Pro cancellation recorded: Pro features stopped and nothing was deleted.'
            : 'Test cancellation recorded: the workspace is back on Free and nothing was deleted.',
        );
      }
      return null;
    });
  };

  const sortedPlans = useMemo(() => {
    if (!overview) return [];
    const order: Record<string, number> = { pro: 1, team: 2 };
    return overview.plans
      .filter((plan) => plan.id !== 'free')
      .slice()
      .sort((a, b) => (order[a.id] ?? 9) - (order[b.id] ?? 9));
  }, [overview]);

  if (loading) {
    return (
      <p role="status" className="py-8 text-center text-sm font-semibold text-muted">
        Loading plan and billing…
      </p>
    );
  }

  if (loadError && !overview) {
    return (
      <div className="rounded-[22px] border border-line bg-paper p-5 text-center">
        <p role="alert" className="text-sm font-semibold text-ink-soft">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            setLoadError(null);
            void load();
          }}
          className={`${BTN_PRIMARY} mt-4`}
        >
          Try again
        </button>
      </div>
    );
  }

  if (!overview) return null;

  if (!overview.hosted) {
    return (
      <div className="rounded-[22px] border border-line bg-paper p-5" data-testid="billing-selfhosted">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <ShieldCheck size={16} aria-hidden="true" className="text-ember-strong" />
          Self-hosted server
          {overview.entitlements?.ownerMode ? (
            <span
              data-testid="billing-owner-badge"
              className="ml-auto rounded-full border border-fern/25 bg-fern-soft px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink"
            >
              Owner mode
            </span>
          ) : null}
        </h3>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
          Plans and billing are for hosted Kando. This server is self-hosted: free with no active
          user limit. A Team license key at the same flat $30 per month adds every Pro/Team
          feature for every member; paste it in Admin → Server. Keys are checked offline and never
          lock or delete data.
        </p>
        {overview.entitlements?.ownerMode ? (
          <p
            data-testid="billing-owner-mode"
            className="mt-2.5 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12.5px] font-semibold text-ink"
          >
            <span className="font-bold">Team (owner)</span> · Owner mode is on
            (KANDO_OWNER_PRO=1). This self-hosted workspace has all Team/Pro features and
            unlimited active users without billing.
          </p>
        ) : overview.license?.info?.valid ? (
          <p className="mt-2.5 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12.5px] font-semibold text-ink">
            Licensed to {overview.license.info.customer} ·{' '}
            {overview.license.info.plan === 'team' || !overview.license.info.seats
              ? 'Unlimited active users'
              : `${overview.license.info.seats} active users`}
            {overview.license.info.expires ? ` · valid through ${overview.license.info.expires}` : ' · no expiry'}
          </p>
        ) : null}
      </div>
    );
  }

  const { plan, subscription, userSubscription, entitlements, invoices, testMode } = overview;
  const unpaid = plan.id === 'free' || subscription.status === 'canceled';
  const canceledPaid = subscription.status === 'canceled';
  const statusText =
    plan.id === 'free' && subscription.status === 'active'
      ? 'Free plan'
      : statusLabel(subscription.status);
  const limit = entitlements.limit;
  const unlimited = limit === 0;
  const usedPct = unlimited ? 0 : Math.min(100, Math.round((entitlements.activeUsers / Math.max(1, limit)) * 100));
  const isTeamCurrent = plan.id === 'team' && !unpaid;
  const proActive = userSubscription.plan === 'pro' && userSubscription.status !== 'canceled';
  const proStatusText =
    userSubscription.plan === 'pro' ? statusLabel(userSubscription.status) : 'Not active';
  const canManagePro = overview.canManagePro !== false;
  const proPriceLabel =
    overview.plans.find((item) => item.id === 'pro')?.priceLabel ?? '$39 / year';

  return (
    <div className="space-y-4" data-testid="billing-panel">
      {testMode ? (
        <div
          data-testid="billing-test-banner"
          className="flex items-start gap-2.5 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
        >
          <Sparkles size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            Test mode — no real charges. Stripe keys are not set, so Kando uses the built-in test
            provider. Checkout, invoices, renewal, failed payment and cancellation run through the
            same endpoints as live billing.
            {overview.note ? <span className="mt-1 block font-medium">{overview.note}</span> : null}
          </span>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
        >
          <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-ink"
        >
          <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
          {notice}
        </p>
      ) : null}

      {/* Current plan */}
      <section
        data-testid="billing-current-plan"
        className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              Current plan
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span
                data-testid="billing-plan-name"
                className="font-display text-[32px] font-semibold leading-none tracking-[-0.02em] text-ink"
              >
                {plan.name}
              </span>
              <span className="text-[13px] font-bold text-ink-soft">{plan.priceLabel}</span>
            </p>
          </div>
          <span
            data-testid="billing-status"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-bold ${
              subscription.status === 'active' && !unpaid
                ? 'border-fern/25 bg-fern-soft text-ink'
                : subscription.status === 'past_due'
                  ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                  : 'border-line bg-surface text-ink-soft'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                subscription.status === 'active' && !unpaid
                  ? 'bg-fern'
                  : subscription.status === 'past_due'
                    ? 'bg-[#B07D2B]'
                    : 'bg-muted'
              }`}
            />
            {statusText}
          </span>
        </div>

        <div className={`mt-4 grid gap-3 ${plan.id === 'free' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
          <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Active users</p>
            <p className="mt-1 text-[19px] font-bold leading-none text-ink">
              {entitlements.activeUsers}{' '}
              <span className="text-[12.5px] font-semibold text-muted">
                {unlimited ? 'active users · unlimited' : `of ${limit} active users`}
              </span>
            </p>
            {!unlimited ? (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                <div
                  className={`h-full rounded-full ${entitlements.overLimit ? 'bg-ember-strong' : 'bg-fern'}`}
                  style={{ width: `${usedPct}%` }}
                />
              </div>
            ) : (
              <p className="mt-2 text-[11.5px] font-semibold text-ink-soft">
                Team has no active-user limit.
              </p>
            )}
          </div>
          {plan.id !== 'free' ? (
            <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                {subscription.status === 'canceled' ? 'Ended on' : 'Renews'}
              </p>
              <p className="mt-1 text-[15px] font-bold leading-tight text-ink">
                {subscription.currentPeriodEnd ? formatDate(subscription.currentPeriodEnd) : '—'}
              </p>
              <p className="mt-1 text-[11.5px] leading-snug text-muted">
                {subscription.status === 'canceled'
                  ? 'The paid plan ended; Free limits apply and data stays safe.'
                  : subscription.cancelAtPeriodEnd
                    ? 'Cancellation is scheduled for the end of this period.'
                    : 'Flat monthly price for the whole workspace.'}
              </p>
            </div>
          ) : null}
          <div className="rounded-2xl border border-line bg-surface px-3.5 py-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Billing</p>
            <p className="mt-1 text-[15px] font-bold leading-tight text-ink">
              {testMode
                ? 'Built-in test provider'
                : subscription.customerId
                  ? 'Stripe'
                  : 'No billing account yet'}
            </p>
            <p className="mt-1 text-[11.5px] leading-snug text-muted">
              {testMode
                ? 'No external account, no real charges.'
                : subscription.customerId
                  ? 'Manage cards, receipts and details in the billing portal.'
                  : 'A billing account is created at your first checkout.'}
            </p>
          </div>
        </div>

        {entitlements.notice ? (
          <p
            role="status"
            data-testid="billing-notice"
            className="mt-3 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
          >
            <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            {entitlements.notice}
          </p>
        ) : null}
        {canceledPaid ? (
          <p className="mt-2.5 text-[12px] leading-relaxed text-ink-soft">
            Nothing was deleted: boards, cards, comments and files stay readable and exportable.
            Choose a plan below to get paid features back.
          </p>
        ) : null}

        {canManage ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {subscription.customerId && !unpaid ? (
              <button
                type="button"
                onClick={() => openPortal()}
                disabled={busy !== null}
                data-testid="billing-manage"
                className={BTN_PRIMARY}
              >
                <CreditCard size={14} aria-hidden="true" />
                {busy === 'portal' ? 'Opening…' : 'Manage billing'}
              </button>
            ) : null}
            {!unpaid ? (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                disabled={busy !== null || subscription.cancelAtPeriodEnd}
                data-testid="billing-cancel"
                className={BTN_DANGER}
              >
                <XCircle size={14} aria-hidden="true" />
                {subscription.cancelAtPeriodEnd ? 'Cancellation scheduled' : 'Cancel plan'}
              </button>
            ) : null}
            {!unpaid && subscription.customerId ? (
              <span className="text-[11.5px] font-semibold text-muted">
                {testMode
                  ? 'Test mode: Manage billing explains the test portal.'
                  : 'Opens the Stripe customer portal.'}
              </span>
            ) : null}
          </div>
        ) : (
          <p className="mt-3 text-[11.5px] font-semibold text-muted">
            Only a workspace Admin can change the Team plan or open workspace billing. You can
            manage your own Pro plan below.
          </p>
        )}

        {confirmCancel ? (
          <div
            role="alertdialog"
            aria-label="Confirm cancel plan"
            className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3.5"
          >
            <p className="text-[12.5px] font-bold text-[#71500A]">
              Cancel the {subscription.planName} plan?
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
              {testMode
                ? 'The test provider cancels now and the workspace returns to Free limits.'
                : 'The plan stays active until the end of the current period, then returns to Free limits.'}{' '}
              No boards, cards or users are deleted.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => cancelPlan()}
                disabled={busy !== null}
                className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                {busy === 'cancel' ? 'Cancelling…' : 'Yes, cancel plan'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
              >
                Keep plan
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {/* Personal Pro plan */}
      <section
        data-testid="billing-pro-plan"
        className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
              {proActive ? 'Your Pro plan' : 'Pro plan'}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <span
                data-testid="billing-pro-name"
                className="font-display text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink"
              >
                Pro
              </span>
              <span className="text-[13px] font-bold text-ink-soft">{proPriceLabel}</span>
            </p>
          </div>
          <span
            data-testid="billing-pro-status"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-bold ${
              proActive && userSubscription.status === 'active'
                ? 'border-fern/25 bg-fern-soft text-ink'
                : userSubscription.status === 'past_due'
                  ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                  : 'border-line bg-surface text-ink-soft'
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                proActive && userSubscription.status === 'active'
                  ? 'bg-fern'
                  : userSubscription.status === 'past_due'
                    ? 'bg-[#B07D2B]'
                    : 'bg-muted'
              }`}
            />
            {proStatusText}
          </span>
        </div>

        {proActive ? (
          <>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
              Pro is for one person. It works in the local app and any hosted workspace you join,
              and it does not raise a workspace user cap.
            </p>
            <p className="mt-2 text-[12px] font-semibold text-muted">
              {userSubscription.status === 'canceled'
                ? 'Pro ended. Pro features stopped; nothing was deleted.'
                : userSubscription.cancelAtPeriodEnd
                  ? 'Pro cancellation is scheduled for the end of this period.'
                  : `Renews ${userSubscription.currentPeriodEnd ? formatDate(userSubscription.currentPeriodEnd) : '—'} · billed once a year.`}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {userSubscription.customerId ? (
                <button
                  type="button"
                  onClick={() => openPortal('pro')}
                  disabled={busy !== null}
                  data-testid="billing-pro-manage"
                  className={BTN_PRIMARY}
                >
                  <CreditCard size={14} aria-hidden="true" />
                  {busy === 'portal-pro' ? 'Opening…' : 'Manage Pro billing'}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setConfirmCancelPro(true)}
                disabled={busy !== null || userSubscription.cancelAtPeriodEnd}
                data-testid="billing-pro-cancel"
                className={BTN_DANGER}
              >
                <XCircle size={14} aria-hidden="true" />
                {userSubscription.cancelAtPeriodEnd ? 'Pro cancellation scheduled' : 'Cancel Pro'}
              </button>
            </div>
            {testMode ? (
              <div className="mt-3 flex flex-wrap gap-2" data-testid="billing-pro-test-actions">
                <button
                  type="button"
                  onClick={() => testAction('renew', 'pro')}
                  disabled={busy !== null}
                  data-testid="test-pro-renew"
                  className={BTN_SECONDARY}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  {busy === 'test-pro-renew' ? 'Simulating…' : 'Simulate Pro renewal'}
                </button>
                <button
                  type="button"
                  onClick={() => testAction('fail', 'pro')}
                  disabled={busy !== null}
                  data-testid="test-pro-fail"
                  className={BTN_SECONDARY}
                >
                  <TriangleAlert size={14} aria-hidden="true" />
                  {busy === 'test-pro-fail' ? 'Simulating…' : 'Simulate Pro failed payment'}
                </button>
                <button
                  type="button"
                  onClick={() => testAction('cancel', 'pro')}
                  disabled={busy !== null}
                  data-testid="test-pro-cancel"
                  className={BTN_DANGER}
                >
                  <XCircle size={14} aria-hidden="true" />
                  {busy === 'test-pro-cancel' ? 'Simulating…' : 'Simulate Pro cancellation'}
                </button>
              </div>
            ) : null}
            {confirmCancelPro ? (
              <div
                role="alertdialog"
                aria-label="Confirm cancel Pro plan"
                className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3.5"
              >
                <p className="text-[12.5px] font-bold text-[#71500A]">Cancel your Pro plan?</p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
                  {testMode
                    ? 'The test provider cancels Pro now and Pro features stop.'
                    : 'Pro stays active until the end of the current period, then Pro features stop.'}{' '}
                  No boards, cards or files are deleted.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => cancelPlan('pro')}
                    disabled={busy !== null}
                    className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                  >
                    {busy === 'cancel-pro' ? 'Cancelling…' : 'Yes, cancel Pro'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelPro(false)}
                    className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
                  >
                    Keep Pro
                  </button>
                </div>
              </div>
            ) : null}
          </>
        ) : isTeamCurrent ? (
          <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
            Team includes every Pro feature for every member. You do not need a separate Pro plan.
          </p>
        ) : (
          <>
            <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
              Pro is an optional upgrade: {proPriceLabel} for one person. It adds advanced automation,
              time tracking, dependencies, workload, portfolios, saved filters, advanced export and
              custom themes. It works in the local app and any hosted workspace you join, and it
              does not raise a workspace user cap.
            </p>
            {userSubscription.plan === 'pro' && userSubscription.status === 'canceled' ? (
              <p className="mt-2 text-[12px] font-semibold text-muted">
                Pro ended. Pro features stopped; nothing was deleted.
              </p>
            ) : null}
            {canManagePro ? (
              <button
                type="button"
                onClick={() => startCheckout('pro')}
                disabled={busy !== null}
                data-testid="billing-pro-upgrade"
                className={`${BTN_PRIMARY} mt-3`}
              >
                {busy === 'checkout-pro' ? 'Starting checkout…' : 'Upgrade to Pro'}
                {busy === 'checkout-pro' ? null : <ArrowUpRight size={14} aria-hidden="true" />}
              </button>
            ) : null}
          </>
        )}
      </section>

      {/* Test actions */}
      {testMode && canManage && !unpaid ? (
        <section
          data-testid="billing-test-actions"
          className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
        >
          <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
            <Sparkles size={16} aria-hidden="true" className="text-ember-strong" />
            Test billing actions
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            These buttons use the same billing event handler as the Stripe webhook. No money moves.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => testAction('renew')}
              disabled={busy !== null}
              data-testid="test-renew"
              className={BTN_SECONDARY}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {busy === 'test-renew' ? 'Simulating…' : 'Simulate renewal'}
            </button>
            <button
              type="button"
              onClick={() => testAction('fail')}
              disabled={busy !== null}
              data-testid="test-fail"
              className={BTN_SECONDARY}
            >
              <TriangleAlert size={14} aria-hidden="true" />
              {busy === 'test-fail' ? 'Simulating…' : 'Simulate failed payment'}
            </button>
            <button
              type="button"
              onClick={() => testAction('cancel')}
              disabled={busy !== null}
              data-testid="test-cancel"
              className={BTN_DANGER}
            >
              <XCircle size={14} aria-hidden="true" />
              {busy === 'test-cancel' ? 'Simulating…' : 'Simulate cancellation'}
            </button>
          </div>
        </section>
      ) : null}

      {/* Plans */}
      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">Change plan</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Upgrades apply as soon as payment succeeds. Downgrades never lock or delete data; they
              only stop new users and new paid features above the plan.
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-soft">
            Free includes {entitlements.freeLimit} active users hosted
          </span>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          {sortedPlans.map((item) => {
            const isCurrent = (item.id === 'pro' && proActive) || (item.id === 'team' && isTeamCurrent);
            const available = item.available;
            const includedInTeam = item.id === 'pro' && isTeamCurrent;
            const canBuy = item.id === 'pro' ? canManagePro : canManage;
            return (
              <article
                key={item.id}
                data-testid={`billing-plan-${item.id}`}
                className={`flex flex-col rounded-[22px] border p-4 ${
                  isCurrent ? 'border-ink bg-surface ring-2 ring-ink/10' : 'border-line bg-surface'
                } ${available ? '' : 'opacity-80'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-[21px] font-semibold tracking-[-0.02em] text-ink">
                    {item.name}
                  </h4>
                  {isCurrent ? (
                    <span className="rounded-full bg-ink px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-paper">
                      Current
                    </span>
                  ) : !available ? (
                    <span className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wide text-muted">
                      Later option
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 font-display text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink">
                  {item.priceLabel}
                </p>
                <p className="mt-2 flex-1 text-[12px] leading-relaxed text-ink-soft">{item.tagline}</p>
                <ul className="mt-3 space-y-1.5 border-t border-line pt-3 text-[12px] leading-snug text-ink-soft">
                  {planFeatures(item).slice(0, 4).map((feature) => (
                    <li key={feature} className="flex items-start gap-1.5">
                      <Check size={13} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-3">
                  {isCurrent ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-10 w-full cursor-default items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-4 text-[12.5px] font-bold text-ink-soft"
                    >
                      <Check size={14} aria-hidden="true" /> Current plan
                    </button>
                  ) : includedInTeam ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-10 w-full cursor-default items-center justify-center gap-1.5 rounded-full border border-line bg-paper px-4 text-[12.5px] font-bold text-ink-soft"
                    >
                      <Check size={14} aria-hidden="true" /> Included in Team
                    </button>
                  ) : !available ? (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-10 w-full cursor-not-allowed items-center justify-center rounded-full border border-line bg-canvas px-4 text-[12.5px] font-bold text-muted"
                    >
                      Available later
                    </button>
                  ) : canBuy ? (
                    <button
                      type="button"
                      onClick={() => startCheckout(item.id)}
                      disabled={busy !== null}
                      data-testid={`billing-choose-${item.id}`}
                      className={`${BTN_PRIMARY} w-full`}
                    >
                      {busy === `checkout-${item.id}`
                        ? 'Starting checkout…'
                        : item.id === 'pro'
                          ? 'Upgrade to Pro'
                          : unpaid
                            ? 'Upgrade to Team'
                            : 'Switch to Team'}
                      {busy === `checkout-${item.id}` ? null : (
                        <ArrowUpRight size={14} aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <p className="text-center text-[11.5px] font-semibold text-muted">
                      {item.id === 'team' ? 'Admin only' : 'Sign in to buy Pro'}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Invoices */}
      <section
        data-testid="billing-invoices"
        className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
      >
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <ReceiptText size={16} aria-hidden="true" className="text-ember-strong" />
          Invoices
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          {testMode
            ? 'Invoices from the built-in test provider. They look like real invoices but no money moves.'
            : 'Invoices from Stripe for this workspace.'}
        </p>
        {invoices.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-5 text-center text-[12.5px] text-muted">
            No invoices yet. Invoices appear here after your first paid plan or renewal.
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5" aria-label="Invoices">
            {invoices.map((invoice: TeamBillingInvoice) => (
              <li
                key={invoice.id}
                data-testid="billing-invoice-row"
                className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[12px]"
              >
                <div className="min-w-[150px] flex-1">
                  <p className="font-bold text-ink">
                    {invoice.description || 'Kando plan'}
                    {invoice.number ? (
                      <span className="ml-2 font-mono text-[11px] font-semibold text-muted">
                        {invoice.number}
                      </span>
                    ) : null}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-muted">{formatDate(invoice.createdAt)}</p>
                </div>
                <span className="font-mono text-[12.5px] font-bold text-ink">
                  {formatMoney(invoice.amountCents, invoice.currency)}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${
                    invoice.status === 'paid'
                      ? 'border-fern/25 bg-fern-soft text-ink'
                      : 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                  }`}
                >
                  {invoice.status}
                </span>
                {invoice.url ? (
                  <a
                    href={invoice.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11.5px] font-bold text-ink underline decoration-ember/60 decoration-2 underline-offset-2"
                  >
                    View <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
