import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Link2,
  ShieldCheck,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import type { WorkspaceRole } from '../types';
import {
  TeamApiError,
  inviteUrlFor,
  roleLabel,
  teamApi,
  type TeamAdminInvite,
  type TeamAdminOverview,
} from '../lib/team';
import { formatTimestamp } from '../lib/date';

interface GetTeamInPanelProps {
  overview: TeamAdminOverview;
  onRefresh: () => Promise<void>;
  onGoToServer: () => void;
  onGoToBackups: () => void;
}

const ROLES: WorkspaceRole[] = ['Admin', 'Member', 'Observer', 'Guest'];
const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check that it is running and try again.';
}

function formatWhen(iso: string): string {
  if (!iso) return '—';
  return formatTimestamp(iso, new Date()) || iso;
}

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

export function GetTeamInPanel({
  overview,
  onRefresh,
  onGoToServer,
  onGoToBackups,
}: GetTeamInPanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('Member');
  const [createdInvite, setCreatedInvite] = useState<TeamAdminInvite | null>(null);

  const signupOpen = overview.settings.signupOpen;
  const ent = overview.entitlements;
  const serverUrl = overview.server.serverUrl || window.location.origin;
  const inviteBase = overview.server.serverUrl;
  const lanUrls = overview.server.lanUrls ?? [];

  const run = async (key: string, action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      await onRefresh();
      if (message) setNotice(message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const setSignup = (open: boolean) => {
    if (open === signupOpen) return;
    void run('signup-mode', async () => {
      await teamApi.adminUpdateSettings({ signupOpen: open });
      return open
        ? 'Sign-up is open. Anyone with the server address can create an account.'
        : 'Sign-up is now invite-only. New people need a one-time invite link.';
    });
  };

  const createInvite = () => {
    void run('create-invite', async () => {
      const res = await teamApi.adminCreateInvite({ role: inviteRole });
      setCreatedInvite(res.invite);
      return 'Invite link created. Copy it and send it to one teammate — it works once and expires in 7 days.';
    });
  };

  const revokeInvite = (invite: TeamAdminInvite) => {
    void run(`revoke-${invite.token}`, async () => {
      await teamApi.adminDeleteInvite(invite.token);
      if (createdInvite?.token === invite.token) setCreatedInvite(null);
      return 'Invite link revoked. It no longer works.';
    });
  };

  const copy = async (text: string, key: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      setNotice(`${label} copied.`);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2500);
    } else {
      setNotice('Select the link and copy it with your keyboard.');
    }
  };

  return (
    <div data-testid="get-team-in-panel" className="space-y-4">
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

      {/* 1. Share the server address. */}
      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <Link2 size={16} aria-hidden="true" className="text-ember-strong" />
          Share the server address
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Teammates open this address in their browser. Keep this computer on and Kando running
          while your team works.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            readOnly
            aria-label="Server address"
            data-testid="get-team-in-server-url"
            value={serverUrl}
            onFocus={(event) => event.currentTarget.select()}
            className="h-10 min-w-0 flex-1 basis-[220px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink"
          />
          <button
            type="button"
            onClick={() => void copy(serverUrl, 'server', 'Server address')}
            className={BTN_PRIMARY}
          >
            {copiedKey === 'server' ? (
              <Check size={14} aria-hidden="true" />
            ) : (
              <Copy size={14} aria-hidden="true" />
            )}
            {copiedKey === 'server' ? 'Copied' : 'Copy address'}
          </button>
        </div>
        {lanUrls.length > 0 ? (
          <div className="mt-3 rounded-2xl border border-fern/25 bg-fern-soft p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink">
              On your local network
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
              Teammates on the same Wi-Fi or office network use one of these addresses:
            </p>
            <ul className="mt-2 space-y-2">
              {lanUrls.map((url, index) => (
                <li key={url} className="flex flex-wrap items-center gap-2">
                  <input
                    readOnly
                    aria-label={`Network address ${index + 1}`}
                    value={url}
                    onFocus={(event) => event.currentTarget.select()}
                    className="h-10 min-w-0 flex-1 basis-[200px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => void copy(url, `lan-${index}`, 'Network address')}
                    className={BTN_SECONDARY}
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
          </div>
        ) : null}
      </section>

      {/* 2. Open or close sign-up. */}
      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <UserPlus size={16} aria-hidden="true" className="text-ember-strong" />
          Who can create an account?
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Invite links work in both modes. Open sign-up lets anyone with the server address create
          an account.
        </p>
        <div
          role="radiogroup"
          aria-label="Sign-up mode"
          className="mt-3 grid gap-2.5 sm:grid-cols-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={signupOpen}
            data-testid="signup-mode-open"
            disabled={busy !== null && busy !== 'signup-mode'}
            onClick={() => setSignup(true)}
            className={`rounded-2xl border p-3.5 text-left transition disabled:opacity-60 ${
              signupOpen ? 'border-ink bg-surface shadow-card' : 'border-line bg-surface hover:bg-canvas'
            }`}
          >
            <span className="flex items-center gap-2 text-[13px] font-bold text-ink">
              <span
                aria-hidden="true"
                className={`grid h-4 w-4 place-items-center rounded-full border ${
                  signupOpen ? 'border-ink bg-ink' : 'border-line-strong'
                }`}
              >
                {signupOpen ? <span className="h-1.5 w-1.5 rounded-full bg-paper" /> : null}
              </span>
              Open sign-up
              {busy === 'signup-mode' && signupOpen ? (
                <span className="text-[11px] font-semibold text-muted">Saving…</span>
              ) : null}
            </span>
            <span className="mt-1.5 block text-[11.5px] leading-relaxed text-muted">
              Anyone with the server address can join as a Member.
            </span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!signupOpen}
            data-testid="signup-mode-invite"
            disabled={busy !== null && busy !== 'signup-mode'}
            onClick={() => setSignup(false)}
            className={`rounded-2xl border p-3.5 text-left transition disabled:opacity-60 ${
              !signupOpen ? 'border-ink bg-surface shadow-card' : 'border-line bg-surface hover:bg-canvas'
            }`}
          >
            <span className="flex items-center gap-2 text-[13px] font-bold text-ink">
              <span
                aria-hidden="true"
                className={`grid h-4 w-4 place-items-center rounded-full border ${
                  !signupOpen ? 'border-ink bg-ink' : 'border-line-strong'
                }`}
              >
                {!signupOpen ? <span className="h-1.5 w-1.5 rounded-full bg-paper" /> : null}
              </span>
              Invite only
              {busy === 'signup-mode' && !signupOpen ? (
                <span className="text-[11px] font-semibold text-muted">Saving…</span>
              ) : null}
            </span>
            <span className="mt-1.5 block text-[11.5px] leading-relaxed text-muted">
              New people need a one-time invite link from an Admin.
            </span>
          </button>
        </div>
      </section>

      {/* 3. One-time invite links. */}
      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <UserPlus size={16} aria-hidden="true" className="text-ember-strong" />
          Create a one-time invite link
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          This server sends no email. Copy the link and send it to one teammate. It works once and
          expires after 7 days.
        </p>
        <div className="mt-3 grid gap-2.5 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="block">
            <span className="text-[11.5px] font-bold text-ink-soft">Role</span>
            <select
              aria-label="Invite role"
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as WorkspaceRole)}
              className={`${FIELD} mt-1`}
            >
              {ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={createInvite}
            disabled={busy !== null}
            className={BTN_PRIMARY}
          >
            {busy === 'create-invite' ? 'Creating…' : 'Create invite link'}
          </button>
        </div>

        {createdInvite ? (
          <div
            data-testid="created-invite"
            className="mt-3 rounded-2xl border border-fern/30 bg-fern-soft p-4"
          >
            <p className="text-[12.5px] font-bold text-ink">
              New invite link for {roleLabel(createdInvite.role)} · anyone with the link
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                readOnly
                aria-label="New invite link"
                value={inviteUrlFor(createdInvite.path, inviteBase)}
                onFocus={(event) => event.currentTarget.select()}
                className="h-10 min-w-0 flex-1 basis-[220px] rounded-xl border border-line bg-surface px-3 text-[12px] font-semibold text-ink"
              />
              <button
                type="button"
                onClick={() =>
                  void copy(inviteUrlFor(createdInvite.path, inviteBase), `invite-${createdInvite.token}`, 'Invite link')
                }
                className={BTN_PRIMARY}
              >
                {copiedKey === `invite-${createdInvite.token}` ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                {copiedKey === `invite-${createdInvite.token}` ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <p className="mt-2 text-[11.5px] text-ink-soft">
              Works once · expires {formatWhen(createdInvite.expiresAt)}
            </p>
          </div>
        ) : null}

        <div className="mt-4">
          <h4 className="text-[12.5px] font-bold text-ink">
            Pending invite links ({overview.invites.length})
          </h4>
          {overview.invites.length === 0 ? (
            <p className="mt-2 rounded-2xl border border-line bg-surface px-4 py-4 text-center text-[12px] text-muted">
              No pending invite links. Create one above when you want to add someone.
            </p>
          ) : (
            <ul className="mt-2 space-y-2" aria-label="Pending invites">
              {overview.invites.map((invite) => (
                <li
                  key={invite.token}
                  data-testid="pending-invite"
                  className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-3"
                >
                  <div className="min-w-[180px] flex-1">
                    <p className="text-[12.5px] font-bold text-ink">
                      {roleLabel(invite.role)} ·{' '}
                      {invite.email || 'Anyone with the link'}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      Expires {formatWhen(invite.expiresAt)}
                    </p>
                    <p className="mt-1 break-words text-[11.5px] font-semibold text-ink-soft">
                      {inviteUrlFor(invite.path, inviteBase)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void copy(inviteUrlFor(invite.path, inviteBase), `invite-${invite.token}`, 'Invite link')
                      }
                      className={BTN_SECONDARY}
                    >
                      {copiedKey === `invite-${invite.token}` ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Copy size={14} aria-hidden="true" />
                      )}
                      {copiedKey === `invite-${invite.token}` ? 'Copied' : 'Copy link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => revokeInvite(invite)}
                      disabled={busy !== null}
                      className="inline-flex h-10 items-center rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ember-strong transition hover:bg-ember-soft/50 disabled:opacity-40"
                    >
                      {busy === `revoke-${invite.token}` ? 'Revoking…' : 'Revoke'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 4. Plain free plan note and the 10 active user limit. */}
      <section
        data-testid="get-team-in-free-note"
        className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
              <ShieldCheck size={16} aria-hidden="true" className="text-fern" />
              Free for up to {ent.freeLimit} active users
            </h3>
            <p className="mt-1 text-[13px] font-semibold text-ink-soft">
              <Users size={13} aria-hidden="true" className="mr-1 inline-block align-[-2px]" />
              {ent.activeUsers} of {ent.limit === 0 ? 'unlimited' : ent.limit} active users now
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-soft">
            {ent.licensed ? `Licensed · ${ent.customer}` : 'Free self-hosted plan'}
          </span>
        </div>
        {ent.limit > 0 ? (
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
            <div
              className={`h-full rounded-full ${ent.overLimit ? 'bg-ember-strong' : 'bg-fern'}`}
              style={{
                width: `${Math.min(100, Math.round((ent.activeUsers / Math.max(1, ent.limit)) * 100))}%`,
              }}
            />
          </div>
        ) : null}
        <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
          Self-hosted Kando is free for up to {ent.freeLimit} active users. Guests are free and
          read-only. Active means a non-Guest member who signed in in the last {ent.activeWindowDays}{' '}
          days. More than {ent.freeLimit} active users needs a Team license key at the same flat $30
          per month for unlimited active users.
        </p>
        <p className="mt-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-3 text-[12px] font-semibold leading-relaxed text-ink">
          Expiry never locks or deletes your data. If a license key expires or your team goes over
          the limit, boards and cards stay readable and exportable. Only new users pause until you
          free a user or add a Team license key.
        </p>
        {ent.licensed ? (
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            License: {ent.customer} ·{' '}
            {ent.limit === 0 ? 'Unlimited active users' : `${ent.limit} active users`}
            {ent.expires ? ` · valid through ${ent.expires}` : ' · no expiry date'}.
          </p>
        ) : null}
        {ent.notice ? (
          <p
            role="status"
            className="mt-2 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-[#71500A]"
          >
            <TriangleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {ent.notice}
          </p>
        ) : null}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={onGoToServer} className={BTN_SECONDARY}>
            <KeyRound size={14} aria-hidden="true" />
            {ent.licensed ? 'Manage license key' : 'Add a license key'}
          </button>
          <button type="button" onClick={onGoToBackups} className={BTN_SECONDARY}>
            <Download size={14} aria-hidden="true" />
            Backups &amp; restore
          </button>
        </div>
      </section>
    </div>
  );
}
