import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  Clock,
  Copy,
  KeyRound,
  Mail,
  ShieldCheck,
  TriangleAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  TeamApiError,
  teamApi,
  type TeamLicenseKey,
  type TeamOwnerOverview,
  type TeamOwnerSignup,
  type TeamOwnerWorkspace,
} from '../lib/team';
import { LogoMark, Wordmark } from './Brand';

const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:cursor-not-allowed disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40';
const BTN_DANGER =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ember-strong transition hover:bg-ember-soft/50 disabled:cursor-not-allowed disabled:opacity-40';

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check that it is running and try again.';
}

function formatWhen(raw?: string): string {
  if (!raw) return '—';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function shortId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 12)}…` : id;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through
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

function planTone(plan: string): string {
  switch (plan) {
    case 'team':
      return 'border-fern/30 bg-fern-soft text-ink';
    case 'pro':
      return 'border-ink/20 bg-paper text-ink';
    case 'business':
      return 'border-line bg-canvas text-ink-soft';
    default:
      return 'border-line bg-surface text-ink-soft';
  }
}

function statusTone(status: string): string {
  switch (status) {
    case 'active':
      return 'border-fern/25 bg-fern-soft text-ink';
    case 'past_due':
      return 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]';
    default:
      return 'border-line bg-canvas text-ink-soft';
  }
}

function WorkspaceRow({ ws }: { ws: TeamOwnerWorkspace }) {
  return (
    <li
      data-testid="owner-workspace-row"
      className="rounded-2xl border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-[180px] flex-1">
          <p className="flex flex-wrap items-center gap-2 text-[14px] font-bold text-ink">
            <span className="truncate">{ws.name}</span>
            <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${planTone(ws.plan)}`}>
              {ws.planName}
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${statusTone(ws.status)}`}>
              {ws.status.replace('_', ' ')}
            </span>
          </p>
          <p className="mt-1 text-[12px] text-muted">
            {ws.ownerEmail || 'No Admin yet'} · <span className="font-mono text-[11px]">{shortId(ws.id)}</span>
          </p>
        </div>
        <div className="grid grid-cols-2 gap-x-5 gap-y-1 text-[11.5px] sm:grid-cols-4 sm:text-right">
          <div>
            <p className="font-bold uppercase tracking-[0.1em] text-muted">Active seats</p>
            <p className="mt-0.5 font-bold text-ink">
              {ws.activeUsers} / {ws.limit === 0 ? '∞' : ws.limit}
            </p>
          </div>
          <div>
            <p className="font-bold uppercase tracking-[0.1em] text-muted">Paid seats</p>
            <p className="mt-0.5 font-bold text-ink">{ws.seats > 0 ? ws.seats : '—'}</p>
          </div>
          <div>
            <p className="font-bold uppercase tracking-[0.1em] text-muted">Users</p>
            <p className="mt-0.5 font-bold text-ink">{ws.users}</p>
          </div>
          <div>
            <p className="font-bold uppercase tracking-[0.1em] text-muted">
              {ws.status === 'canceled' ? 'Ended' : 'Renews'}
            </p>
            <p className="mt-0.5 font-bold text-ink">{formatWhen(ws.currentPeriodEnd)}</p>
          </div>
        </div>
      </div>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted">
        <span>Created {formatWhen(ws.createdAt)}</span>
        {ws.provider ? <span>Billing: {ws.provider}</span> : null}
        {ws.cancelAtPeriodEnd ? <span>Cancels at period end</span> : null}
        {ws.subscriptionId ? <span className="font-mono">{ws.subscriptionId}</span> : null}
      </p>
    </li>
  );
}

export function OwnerConsole() {
  const [overview, setOverview] = useState<TeamOwnerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [signupMode, setSignupMode] = useState<'open' | 'closed' | 'waitlist'>('open');

  const [keyCustomer, setKeyCustomer] = useState('');
  const [keyEmail, setKeyEmail] = useState('');
  const [keySeats, setKeySeats] = useState('25');
  const [keyExpires, setKeyExpires] = useState('');
  const [newKey, setNewKey] = useState<TeamLicenseKey | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const applyOverview = useCallback((data: TeamOwnerOverview) => {
    setOverview(data);
    if (data.signupMode === 'open' || data.signupMode === 'closed' || data.signupMode === 'waitlist') {
      setSignupMode(data.signupMode);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await teamApi.ownerOverview();
        if (!cancelled) applyOverview(data);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof TeamApiError && (err.status === 401 || err.status === 403)) {
          setAccessError(err.message);
        } else {
          setAccessError(errorText(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyOverview]);

  const reload = async () => {
    const data = await teamApi.ownerOverview();
    applyOverview(data);
  };

  const run = async (key: string, action: () => Promise<string | null | void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      await reload();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const saveSignupMode = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('signup-mode', async () => {
      await teamApi.ownerSetSignupMode(signupMode);
      return signupMode === 'open'
        ? 'Sign-up is open: anyone can create a workspace.'
        : signupMode === 'waitlist'
          ? 'Waiting-list mode is on: new sign-ups are stored for approval.'
          : 'Sign-up is closed: new people need an invite link.';
    });
  };

  const approveSignup = (item: TeamOwnerSignup) => {
    void run(`approve-${item.id}`, async () => {
      await teamApi.ownerWaitlistApprove(item.id);
      return `Workspace “${item.workspaceName}” was created for ${item.email}. Welcome and verification emails were sent.`;
    });
  };
  const declineSignup = (item: TeamOwnerSignup) => {
    void run(`decline-${item.id}`, async () => {
      await teamApi.ownerWaitlistDecline(item.id);
      return `${item.email} was declined. No account was created.`;
    });
  };
  const inviteSignup = (item: TeamOwnerSignup) => {
    void run(`invite-${item.id}`, async () => {
      await teamApi.ownerWaitlistInvite(item.id);
      return `Sign-up invitation email sent to ${item.email}.`;
    });
  };

  const issueKey = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const seats = Number(keySeats);
    if (!Number.isFinite(seats) || seats < 1) {
      setError('Seats must be a whole number of 1 or more.');
      return;
    }
    void run('issue-key', async () => {
      const res = await teamApi.ownerIssueKey({
        customer: keyCustomer.trim(),
        email: keyEmail.trim() || undefined,
        seats: Math.trunc(seats),
        expires: keyExpires.trim() || undefined,
      });
      setNewKey(res.key);
      setKeyCustomer('');
      setKeyEmail('');
      setKeySeats('25');
      setKeyExpires('');
      return keyEmail.trim()
        ? `License key issued for ${res.key.customer} and emailed to ${res.key.email}.`
        : `License key issued for ${res.key.customer}. Copy it now and send it to the buyer.`;
    });
  };

  const revokeKey = (key: TeamLicenseKey) => {
    void run(`revoke-${key.id}`, async () => {
      await teamApi.ownerRevokeKey(key.id);
      if (newKey?.id === key.id) setNewKey(null);
      return `License key for ${key.customer} was revoked. It stays in the list marked revoked.`;
    });
  };

  const copyKey = async (key: TeamLicenseKey) => {
    const ok = await copyText(key.key);
    if (ok) {
      setCopiedKey(key.id);
      setNotice('License key copied.');
      window.setTimeout(() => setCopiedKey((current) => (current === key.id ? null : current)), 2200);
    } else {
      setNotice('Select the key and copy it with your keyboard.');
    }
  };

  return (
    <div data-testid="owner-console" className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-ink/[0.06] bg-surface/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
          <a href="/" className="flex items-center gap-2.5 no-underline" aria-label="Kando home">
            <Wordmark />
            <span className="hidden rounded-full border border-ink/15 bg-paper px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink-soft sm:inline-flex">
              Owner console
            </span>
          </a>
          <a
            href="/"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line-strong bg-surface px-3 text-[12.5px] font-bold text-ink no-underline transition hover:bg-paper sm:px-4"
          >
            <ArrowLeft size={14} aria-hidden="true" />
            Back to Kando
          </a>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-8 sm:px-8 sm:pt-10">
        <p className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.18em] text-ember-strong">
          <ShieldCheck size={14} aria-hidden="true" />
          Operator account
        </p>
        <h1 className="mt-2 font-display text-[34px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[42px]">
          Owner console
        </h1>
        <p className="mt-2 max-w-[680px] text-[14px] leading-relaxed text-ink-soft">
          Every workspace, its plan and seats, the waiting list, license keys and the email outbox
          in one place. Only operator accounts can open this page.
        </p>

        {error ? (
          <p
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
          >
            <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="mt-5 flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-3 text-[12.5px] font-semibold leading-relaxed text-ink"
          >
            <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
            {notice}
          </p>
        ) : null}

        {loading ? (
          <p role="status" className="py-12 text-center text-sm font-semibold text-muted">
            Loading the owner console…
          </p>
        ) : accessError || !overview ? (
          <div className="mt-6 max-w-[520px] rounded-[28px] border border-line bg-surface p-6 text-center shadow-card sm:p-8">
            <LogoMark size={40} className="mx-auto" />
            <h2 className="mt-3 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
              Owner console is not open for this account
            </h2>
            <p role="alert" className="mt-2 text-[13.5px] leading-relaxed text-ink-soft">
              {accessError || 'Sign in with an operator account to continue.'}
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              Set KANDO_OPERATOR_EMAILS on the server to the operator email addresses, then sign in
              with one of them.
            </p>
            <a
              href="/"
              className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-sm font-bold text-paper no-underline transition hover:bg-[#2b352f]"
            >
              Go to Kando
            </a>
          </div>
        ) : (
          <div className="mt-6 space-y-5">
            {/* Stats */}
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Totals">
              {[
                { label: 'Workspaces', value: overview.totals.workspaces, icon: Building2 },
                { label: 'Users', value: overview.totals.users, icon: Users },
                { label: 'Active seats', value: overview.totals.activeSeats, icon: UserCheck },
                { label: 'Waiting list', value: overview.totals.waiting, icon: Clock },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-[22px] border border-line bg-surface p-4 shadow-card"
                  >
                    <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                      <Icon size={13} aria-hidden="true" />
                      {stat.label}
                    </p>
                    <p className="mt-1.5 font-display text-[30px] font-semibold leading-none tracking-[-0.02em] text-ink">
                      {stat.value}
                    </p>
                  </div>
                );
              })}
            </section>

            {/* Settings */}
            <section
              data-testid="owner-settings"
              className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[14px] font-bold text-ink">Server settings</h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Mode, billing, email and signing seed as configured by environment variables.
                    Secrets are never shown.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-soft">
                    Mode: {overview.mode === 'hosted' ? 'Hosted (multi-workspace)' : 'Self-hosted'}
                  </span>
                  <span
                    className={`rounded-full border px-3 py-1 text-[11.5px] font-bold ${
                      overview.billing.testMode
                        ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                        : 'border-fern/25 bg-fern-soft text-ink'
                    }`}
                  >
                    Billing: {overview.billing.provider}
                    {overview.billing.testMode ? ' · test mode' : ' · live'}
                  </span>
                  <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-soft">
                    Email: {overview.email.sender}
                  </span>
                  <span
                    className={`rounded-full border px-3 py-1 text-[11.5px] font-bold ${
                      overview.seed.usingDevSeed
                        ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                        : 'border-fern/25 bg-fern-soft text-ink'
                    }`}
                  >
                    Seed: {overview.seed.usingDevSeed ? 'development seed' : 'configured'}
                  </span>
                </div>
              </div>
              {overview.billing.note ? (
                <p className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-[#71500A]">
                  {overview.billing.note}
                </p>
              ) : null}
              {overview.seed.usingDevSeed ? (
                <p className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-[#71500A]">
                  The development seed is in use. Never issue real license keys with it: set
                  KANDO_LICENSE_SEED on the server first.
                </p>
              ) : null}

              <form onSubmit={saveSignupMode} className="mt-4 flex flex-wrap items-end gap-2.5">
                <label className="min-w-[220px] flex-1 sm:max-w-[320px]">
                  <span className="text-[11.5px] font-bold text-ink-soft">Sign-up mode</span>
                  <select
                    aria-label="Sign-up mode"
                    value={signupMode}
                    onChange={(event) =>
                      setSignupMode(event.target.value as 'open' | 'closed' | 'waitlist')
                    }
                    className={`${FIELD} mt-1`}
                  >
                    <option value="open">Open — anyone can create a workspace</option>
                    <option value="waitlist">Waiting list — store requests for approval</option>
                    <option value="closed">Closed — invite links only</option>
                  </select>
                </label>
                <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                  {busy === 'signup-mode' ? 'Saving…' : 'Save sign-up mode'}
                </button>
                <p className="basis-full text-[11.5px] leading-relaxed text-muted">
                  Waiting-list requests are stored with a hashed password. Approve one to create
                  its workspace and Admin account, or send an invitation email.
                </p>
              </form>
            </section>

            {/* Workspaces */}
            <section
              data-testid="owner-workspaces"
              className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-bold text-ink">
                    Workspaces ({overview.workspaces.length})
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Every customer team on this server with its plan, seats and status. Hosted
                    billing updates the workspace plan directly; license keys are for self-hosted
                    servers.
                  </p>
                </div>
              </div>
              {overview.workspaces.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-5 text-center text-[12.5px] text-muted">
                  No workspaces yet. They appear here as soon as someone signs up.
                </p>
              ) : (
                <ul className="mt-3 space-y-2" aria-label="Workspaces">
                  {overview.workspaces.map((ws) => (
                    <WorkspaceRow key={ws.id} ws={ws} />
                  ))}
                </ul>
              )}
            </section>

            {/* Waiting list */}
            <section
              data-testid="owner-waitlist"
              className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
            >
              <h2 className="text-[14px] font-bold text-ink">
                Waiting list ({overview.waitingList.filter((item) => item.status === 'waiting').length}{' '}
                waiting)
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Stored sign-ups. Approve creates the workspace and its first Admin; Invite sends an
                email that sign-ups are open; Decline keeps the record and creates nothing.
              </p>
              {overview.waitingList.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-5 text-center text-[12.5px] text-muted">
                  The waiting list is empty. Switch sign-up mode to “Waiting list” to collect
                  requests.
                </p>
              ) : (
                <ul className="mt-3 space-y-2" aria-label="Waiting list">
                  {overview.waitingList.map((item) => (
                    <li
                      key={item.id}
                      data-testid="owner-waitlist-row"
                      className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3.5"
                    >
                      <div className="min-w-[190px] flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-bold text-ink">
                          <span className="truncate">{item.email}</span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${
                              item.status === 'waiting'
                                ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                                : item.status === 'approved'
                                  ? 'border-fern/25 bg-fern-soft text-ink'
                                  : 'border-line bg-canvas text-ink-soft'
                            }`}
                          >
                            {item.status}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[12px] text-ink-soft">
                          {item.displayName} · {item.workspaceName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-muted">
                          Requested {formatWhen(item.createdAt)}
                          {item.decidedAt ? ` · decided ${formatWhen(item.decidedAt)}` : ''}
                        </p>
                      </div>
                      {item.status === 'waiting' || item.status === 'invited' ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.status === 'waiting' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => approveSignup(item)}
                                disabled={busy !== null}
                                data-testid="owner-approve"
                                className={BTN_PRIMARY}
                              >
                                {busy === `approve-${item.id}` ? 'Approving…' : 'Approve'}
                              </button>
                              <button
                                type="button"
                                onClick={() => inviteSignup(item)}
                                disabled={busy !== null}
                                className={BTN_SECONDARY}
                              >
                                {busy === `invite-${item.id}` ? 'Sending…' : 'Invite'}
                              </button>
                              <button
                                type="button"
                                onClick={() => declineSignup(item)}
                                disabled={busy !== null}
                                className={BTN_DANGER}
                              >
                                {busy === `decline-${item.id}` ? 'Declining…' : 'Decline'}
                              </button>
                            </>
                          ) : (
                            <span className="text-[11.5px] font-semibold text-muted">
                              Invitation sent {formatWhen(item.decidedAt)}
                            </span>
                          )}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* License keys */}
            <section
              data-testid="owner-keys"
              className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
            >
              <h2 className="flex items-center gap-2 text-[14px] font-bold text-ink">
                <KeyRound size={16} aria-hidden="true" className="text-ember-strong" />
                License keys
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Offline keys for self-hosted Kando buyers. Signing uses the server&apos;s
                KANDO_LICENSE_SEED; with an email address the key is also sent through the email
                layer and listed in the buyer&apos;s account.
              </p>

              {newKey ? (
                <div
                  data-testid="owner-new-key"
                  className="mt-3 rounded-2xl border border-fern/30 bg-fern-soft p-3.5"
                >
                  <p className="text-[12.5px] font-bold text-ink">
                    New key for {newKey.customer} · {newKey.seats} seats
                    {newKey.expires ? ` · expires ${newKey.expires}` : ' · no expiry'}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      readOnly
                      aria-label="New license key"
                      value={newKey.key}
                      onFocus={(event) => event.currentTarget.select()}
                      className="h-10 min-w-0 flex-1 basis-[240px] rounded-xl border border-line bg-surface px-3 font-mono text-[11.5px] font-semibold text-ink"
                    />
                    <button type="button" onClick={() => void copyKey(newKey)} className={BTN_PRIMARY}>
                      {copiedKey === newKey.id ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                      {copiedKey === newKey.id ? 'Copied' : 'Copy key'}
                    </button>
                  </div>
                </div>
              ) : null}

              <form
                onSubmit={issueKey}
                className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.2fr_0.6fr_0.8fr_auto] lg:items-end"
                aria-label="Issue a license key"
              >
                <label className="block">
                  <span className="text-[11.5px] font-bold text-ink-soft">Customer</span>
                  <input
                    aria-label="License customer"
                    value={keyCustomer}
                    onChange={(event) => setKeyCustomer(event.target.value)}
                    required
                    maxLength={80}
                    placeholder="Acme Ltd"
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className="text-[11.5px] font-bold text-ink-soft">Email (optional)</span>
                  <input
                    aria-label="License email"
                    type="email"
                    value={keyEmail}
                    onChange={(event) => setKeyEmail(event.target.value)}
                    placeholder="buyer@acme.com"
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className="text-[11.5px] font-bold text-ink-soft">Seats</span>
                  <input
                    aria-label="License seats"
                    type="number"
                    min={1}
                    max={100000}
                    value={keySeats}
                    onChange={(event) => setKeySeats(event.target.value)}
                    required
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className="text-[11.5px] font-bold text-ink-soft">Expires (optional)</span>
                  <input
                    aria-label="License expiry"
                    type="date"
                    value={keyExpires}
                    onChange={(event) => setKeyExpires(event.target.value)}
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                  {busy === 'issue-key' ? 'Issuing…' : 'Issue key'}
                </button>
              </form>

              {overview.keys.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-5 text-center text-[12.5px] text-muted">
                  No license keys issued yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-1.5" aria-label="Issued license keys">
                  {overview.keys.map((key) => (
                    <li
                      key={key.id}
                      data-testid="owner-key-row"
                      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-surface px-3.5 py-3"
                    >
                      <div className="min-w-[190px] flex-1">
                        <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-ink">
                          <span>{key.customer}</span>
                          <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10.5px] font-bold text-ink-soft">
                            {key.seats} seats
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${
                              key.status === 'active'
                                ? 'border-fern/25 bg-fern-soft text-ink'
                                : 'border-line bg-canvas text-ink-soft'
                            }`}
                          >
                            {key.status}
                          </span>
                        </p>
                        <p className="mt-0.5 text-[11.5px] text-muted">
                          {key.email || 'No email'} · issued {formatWhen(key.createdAt)}
                          {key.expires ? ` · expires ${key.expires}` : ' · no expiry'}
                          {key.revokedAt ? ` · revoked ${formatWhen(key.revokedAt)}` : ''}
                        </p>
                        <p className="mt-1 truncate font-mono text-[11px] text-ink-soft" title={key.key}>
                          {key.key.slice(0, 46)}…
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void copyKey(key)}
                          disabled={key.status !== 'active'}
                          className={BTN_SECONDARY}
                        >
                          {copiedKey === key.id ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copiedKey === key.id ? 'Copied' : 'Copy'}
                        </button>
                        {key.status === 'active' ? (
                          <button
                            type="button"
                            onClick={() => revokeKey(key)}
                            disabled={busy !== null}
                            className={BTN_DANGER}
                          >
                            {busy === `revoke-${key.id}` ? 'Revoking…' : 'Revoke'}
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Email outbox */}
            <section
              data-testid="owner-outbox"
              className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
            >
              <h2 className="flex items-center gap-2 text-[14px] font-bold text-ink">
                <Mail size={16} aria-hidden="true" className="text-ember-strong" />
                Email outbox ({overview.outbox.length})
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                The newest 100 emails. Without SMTP configured, messages are logged to the server
                console and kept here as “logged”. With SMTP they show “sent” or “failed”.
                Verification and password-reset tokens are stored hashed.
              </p>
              {overview.outbox.length === 0 ? (
                <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-5 text-center text-[12.5px] text-muted">
                  No emails yet. Sign-up and billing emails appear here.
                </p>
              ) : (
                <ul className="mt-3 space-y-1.5" aria-label="Email outbox">
                  {overview.outbox.map((entry) => (
                    <li
                      key={entry.id}
                      data-testid="owner-outbox-row"
                      className="rounded-2xl border border-line bg-surface px-3.5 py-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]">
                        <span className="font-bold text-ink">{entry.toEmail}</span>
                        <span className="w-full break-words font-semibold text-ink-soft sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate">
                          {entry.subject}
                        </span>
                        <span className="rounded-full border border-line bg-canvas px-2 py-0.5 text-[10.5px] font-bold text-ink-soft">
                          {entry.template}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${
                            entry.status === 'failed'
                              ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                              : entry.status === 'sent'
                                ? 'border-fern/25 bg-fern-soft text-ink'
                                : 'border-line bg-surface text-ink-soft'
                          }`}
                        >
                          {entry.status}
                        </span>
                        <span className="text-[11px] text-muted">{formatWhen(entry.createdAt)}</span>
                      </div>
                      {entry.error ? (
                        <p className="mt-1 text-[11.5px] font-semibold text-[#71500A]">
                          {entry.error}
                        </p>
                      ) : null}
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-[11.5px] font-bold text-ink-soft hover:text-ink">
                          View message
                        </summary>
                        <pre className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-canvas px-3 py-2.5 font-sans text-[11.5px] leading-relaxed text-ink-soft">
                          {entry.body}
                        </pre>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
