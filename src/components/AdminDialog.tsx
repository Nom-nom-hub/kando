import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Link2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { WorkspaceRole } from '../types';
import {
  TeamApiError,
  inviteUrlFor,
  roleLabel,
  teamApi,
  type TeamAdminInvite,
  type TeamAdminMember,
  type TeamAdminOverview,
  type TeamSession,
} from '../lib/team';
import { formatBytes, formatTimestamp } from '../lib/date';
import { readableAvatarStyle } from '../lib/labels';
import { Modal } from './Modal';
import { AccessPanel } from './AccessPanel';
import { BillingPanel } from './BillingPanel';
import { GetTeamInPanel } from './GetTeamInPanel';
import { UpdatesPanel } from './UpdatesPanel';
import type { AdminUpdatesController } from './UpdateNotice';

interface AdminDialogProps {
  session: TeamSession;
  updates: AdminUpdatesController;
  onClose: () => void;
  onOpenWhatsNew: () => void;
  initialTab?: AdminTab;
}

export type AdminTab =
  | 'members'
  | 'team'
  | 'access'
  | 'invites'
  | 'billing'
  | 'server'
  | 'updates'
  | 'backups';

const ROLES: WorkspaceRole[] = ['Admin', 'Member', 'Observer', 'Guest'];
const TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'members', label: 'Members' },
  { id: 'team', label: 'Get your team in' },
  { id: 'access', label: 'Access' },
  { id: 'invites', label: 'Invites' },
  { id: 'billing', label: 'Plan & billing' },
  { id: 'server', label: 'Server' },
  { id: 'updates', label: 'Updates' },
  { id: 'backups', label: 'Backups' },
];
const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';
const AVATAR_COLORS = ['#2F6B55', '#C65D3B', '#4C6FA8', '#8A5FA8', '#B07D2B', '#3D7F8C', '#A34A63', '#5F7A3D'];

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check that it is running and try again.';
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

function colorFor(id: string): string {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) sum = (sum + id.charCodeAt(index) * (index + 3)) % 9973;
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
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

export function AdminDialog({
  session,
  updates,
  onClose,
  onOpenWhatsNew,
  initialTab = 'members',
}: AdminDialogProps) {
  const [overview, setOverview] = useState<TeamAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Members tab
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<WorkspaceRole>('Member');
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // Invites tab
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<WorkspaceRole>('Member');
  const [createdInvite, setCreatedInvite] = useState<TeamAdminInvite | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Server tab
  const [serverName, setServerName] = useState('');
  const [signupOpen, setSignupOpen] = useState(true);
  const [licenseKey, setLicenseKey] = useState('');

  // Backups tab
  const [restoreFile, setRestoreFile] = useState<{ name: string; data: unknown } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const loadOverview = async (): Promise<TeamAdminOverview | null> => {
    try {
      const data = await teamApi.adminOverview();
      setOverview(data);
      setLoadError(null);
      return data;
    } catch (err) {
      if (overview) setError(errorText(err));
      else setLoadError(errorText(err));
      return null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await teamApi.adminOverview();
        if (!cancelled) {
          setOverview(data);
          setLoadError(null);
        }
      } catch (err) {
        if (!cancelled) setLoadError(errorText(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!overview) return;
    setServerName(overview.settings.serverName);
    setSignupOpen(overview.settings.signupOpen);
    setLicenseKey(overview.license.key ?? '');
  }, [overview?.settings.serverName, overview?.settings.signupOpen, overview?.license.key]);

  const run = async (key: string, action: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const message = await action();
      const data = await teamApi.adminOverview();
      setOverview(data);
      if (message) setNotice(message);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const switchTab = (next: AdminTab) => {
    setTab(next);
    setError(null);
    setNotice(null);
  };

  /* ---------- action handlers ---------- */

  const handleCreateMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('create-member', async () => {
      const res = await teamApi.adminCreateMember({
        email: newEmail.trim(),
        displayName: newName.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('Member');
      return overview?.hosted
        ? `Account created for ${res.member.email}. A welcome email was sent; share the temporary password with them directly.`
        : `Account created for ${res.member.email}. Share the password with them directly — this server sends no email.`;
    });
  };

  const changeRole = (member: TeamAdminMember, role: WorkspaceRole) => {
    if (role === member.role) return;
    void run(`role-${member.id}`, async () => {
      await teamApi.adminUpdateMember(member.id, { role });
      return `${member.displayName} is now ${role}.`;
    });
  };

  const toggleDisabled = (member: TeamAdminMember) => {
    void run(`disabled-${member.id}`, async () => {
      await teamApi.adminUpdateMember(member.id, { disabled: !member.disabled });
      return member.disabled
        ? `${member.displayName} can sign in again.`
        : `${member.displayName} is deactivated and signed out. Their boards and comments are kept.`;
    });
  };

  const removeMember = (member: TeamAdminMember) => {
    void run(`remove-${member.id}`, async () => {
      await teamApi.adminDeleteMember(member.id);
      setConfirmRemoveId(null);
      return `${member.displayName} was removed from the server.`;
    });
  };

  const handleCreateInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('create-invite', async () => {
      const res = await teamApi.adminCreateInvite({
        email: inviteEmail.trim() || undefined,
        role: inviteRole,
      });
      setCreatedInvite(res.invite);
      setInviteEmail('');
      setInviteRole('Member');
      return overview?.hosted && res.invite.email
        ? `Invite link created and emailed to ${res.invite.email}. It works once and expires in 7 days.`
        : 'Invite link created. It works once and expires in 7 days.';
    });
  };

  const revokeInvite = (invite: TeamAdminInvite) => {
    void run(`revoke-${invite.token}`, async () => {
      await teamApi.adminDeleteInvite(invite.token);
      if (createdInvite?.token === invite.token) setCreatedInvite(null);
      return 'Invite link revoked. It no longer works.';
    });
  };

  const inviteBase = overview?.server.serverUrl;

  const copyInvite = async (invite: TeamAdminInvite) => {
    const ok = await copyText(inviteUrlFor(invite.path, inviteBase));
    if (ok) {
      setCopiedToken(invite.token);
      setNotice('Invite link copied.');
      window.setTimeout(() => setCopiedToken((current) => (current === invite.token ? null : current)), 2500);
    } else {
      setNotice('Select the link and copy it with your keyboard.');
    }
  };

  const saveServerSettings = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('save-server', async () => {
      await teamApi.adminUpdateSettings({ serverName: serverName.trim(), signupOpen });
      await session.reloadFromServer();
      return 'Server settings saved.';
    });
  };

  const saveLicense = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('save-license', async () => {
      await teamApi.adminUpdateSettings({ licenseKey: licenseKey.trim() });
      await session.reloadFromServer();
      return 'License key saved. It is checked offline by this server.';
    });
  };

  const removeLicense = () => {
    void run('remove-license', async () => {
      await teamApi.adminUpdateSettings({ licenseKey: '' });
      setLicenseKey('');
      await session.reloadFromServer();
      return 'License key removed. The free limit of 10 active users applies again.';
    });
  };

  const downloadBackup = async () => {
    if (busy) return;
    setBusy('download');
    setError(null);
    setNotice(null);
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
      setNotice(`Backup downloaded: ${filename}`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const runBackupNow = () => {
    void run('run-backup', async () => {
      const res = await teamApi.adminRunBackup();
      return `Backup written to the data folder: ${res.name}`;
    });
  };

  const handleRestoreFile = async (file: File | undefined) => {
    setError(null);
    setNotice(null);
    setRestoreFile(null);
    if (!file) return;
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setError('That file is not valid JSON. Pick a Kando server backup file.');
        return;
      }
      const format = (parsed as { format?: unknown } | null)?.format;
      if (!parsed || typeof parsed !== 'object' || format !== 'kando-server-backup') {
        setError('That file is not a Kando server backup. Pick a backup from Admin → Backups or the server data folder.');
        return;
      }
      setRestoreFile({ name: file.name, data: parsed });
    } catch {
      setError('Could not read that file. Try again.');
    }
  };

  const confirmRestore = () => {
    if (!restoreFile) return;
    void run('restore', async () => {
      const res = await teamApi.adminRestore(restoreFile.data);
      setRestoreFile(null);
      await session.reloadFromServer();
      const counts = res.counts ?? {};
      return `Backup restored: ${counts.users ?? '?'} accounts and ${counts.boards ?? '?'} boards. Everyone signs in again with their existing password.`;
    });
  };

  /* ---------- render ---------- */

  return (
    <Modal
      onClose={onClose}
      labelledBy="admin-title"
      overlayClassName="max-sm:p-2"
      panelClassName="max-w-[840px] max-sm:max-h-[96dvh] max-sm:rounded-[22px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <ShieldCheck size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Workspace Admin
              </p>
              <h2
                id="admin-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                {overview?.hosted
                  ? overview.workspace?.name || overview.settings.workspaceName || 'Workspace'
                  : overview?.settings.serverName || 'Admin'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Admin sections"
          className="kando-scroll mt-3 flex flex-none gap-1 overflow-x-auto border-b border-line px-5 sm:px-7"
        >
          {(overview?.hosted
            ? TABS.filter(
                (item) =>
                  item.id !== 'server' &&
                  item.id !== 'team' &&
                  item.id !== 'access' &&
                  item.id !== 'updates',
              )
            : TABS.filter((item) => item.id !== 'invites')
          ).map((item) => {
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => switchTab(item.id)}
                className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-[12.5px] font-bold transition ${
                  selected
                    ? 'border-ember-strong text-ink'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-6">
          {error ? (
            <p
              role="alert"
              className="mb-3.5 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
            >
              <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
              {error}
            </p>
          ) : null}
          {notice ? (
            <p
              role="status"
              className="mb-3.5 flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-ink"
            >
              <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
              {notice}
            </p>
          ) : null}

          {loading ? (
            <p role="status" className="py-8 text-center text-sm font-semibold text-muted">
              Loading the admin area…
            </p>
          ) : loadError && !overview ? (
            <div className="rounded-[22px] border border-line bg-paper p-5 text-center">
              <p role="alert" className="text-sm font-semibold text-ink-soft">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  void loadOverview().finally(() => setLoading(false));
                }}
                className={`${BTN_PRIMARY} mt-4`}
              >
                Try again
              </button>
            </div>
          ) : overview ? (
            <>
              {/* ------------------------------ Members ------------------------------ */}
              {tab === 'members' ? (
                <div className="space-y-4">
                  <div
                    data-testid="entitlements-card"
                    className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                          Active users
                        </p>
                        <p className="mt-1 font-display text-[32px] font-semibold leading-none tracking-[-0.02em] text-ink">
                          {overview.entitlements.activeUsers}{' '}
                          <span className="text-[18px] font-medium text-muted">
                            of{' '}
                            {overview.entitlements.limit === 0 ? 'unlimited' : overview.entitlements.limit}
                          </span>
                        </p>
                      </div>
                      <span className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-bold text-ink-soft">
                        {overview.hosted
                          ? `${overview.entitlements.planName || 'Free'} plan`
                          : overview.entitlements.ownerMode
                            ? 'Team (owner)'
                            : overview.entitlements.licensed
                              ? `Licensed · ${overview.entitlements.customer}`
                              : 'Free self-hosted plan'}
                      </span>
                    </div>
                    {overview.entitlements.limit > 0 ? (
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                        <div
                          className={`h-full rounded-full ${
                            overview.entitlements.overLimit ? 'bg-ember-strong' : 'bg-fern'
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (overview.entitlements.activeUsers /
                                  Math.max(1, overview.entitlements.limit)) *
                                  100,
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    ) : null}
                    <p className="mt-2.5 text-xs leading-relaxed text-muted">
                      {overview.hosted
                        ? `${overview.entitlements.planName || 'Free'} sets the active-user limit for this workspace. Pro is per person and does not raise the workspace cap. `
                        : overview.entitlements.ownerMode
                          ? 'Owner mode is on (KANDO_OWNER_PRO=1). This self-hosted workspace is treated as Team with unlimited active users and all Pro/Team features. '
                          : `Free self-hosted Kando allows up to ${overview.entitlements.freeLimit} active users. `}
                      Active means a non-Guest member who signed in within the last{' '}
                      {overview.entitlements.activeWindowDays} days. Guests are free and always
                      read-only.
                      {overview.hosted
                        ? overview.entitlements.planStatus === 'past_due'
                          ? ' The last payment did not go through; update billing to keep paid features.'
                          : ''
                        : overview.entitlements.ownerMode
                          ? ' Owner mode: Team (owner), no license key or billing needed.'
                          : overview.entitlements.licensed
                            ? ` License: ${overview.entitlements.customer} · ${
                                overview.entitlements.limit === 0
                                  ? 'Unlimited active users'
                                  : `${overview.entitlements.limit} active users`
                              }${
                                overview.entitlements.expires
                                  ? ` · valid through ${overview.entitlements.expires}`
                                  : ' · no expiry'
                              }.`
                            : ''}
                    </p>
                    {overview.hosted ? (
                      <button
                        type="button"
                        onClick={() => switchTab('billing')}
                        className={`${BTN_SECONDARY} mt-3`}
                      >
                        Open Plan &amp; billing
                      </button>
                    ) : null}
                    {overview.entitlements.notice ? (
                      <p
                        role="status"
                        className="mt-2.5 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
                      >
                        <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                        {overview.entitlements.notice}
                      </p>
                    ) : null}
                  </div>

                  <form
                    onSubmit={handleCreateMember}
                    className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
                    aria-label="Create an account"
                  >
                    <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
                      <UserPlus size={16} aria-hidden="true" className="text-ember-strong" />
                      Add a team member
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      Creates a local account with a password you share directly. No email is sent.
                    </p>
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">Display name</span>
                        <input
                          aria-label="New member display name"
                          value={newName}
                          onChange={(event) => setNewName(event.target.value)}
                          required
                          maxLength={60}
                          placeholder="Ada Lovelace"
                          className={`${FIELD} mt-1`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">Email</span>
                        <input
                          aria-label="New member email"
                          type="email"
                          value={newEmail}
                          onChange={(event) => setNewEmail(event.target.value)}
                          required
                          placeholder="ada@company.com"
                          className={`${FIELD} mt-1`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">Temporary password</span>
                        <input
                          aria-label="New member password"
                          type="password"
                          value={newPassword}
                          onChange={(event) => setNewPassword(event.target.value)}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          className={`${FIELD} mt-1`}
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">Role</span>
                        <select
                          aria-label="New member role"
                          value={newRole}
                          onChange={(event) => setNewRole(event.target.value as WorkspaceRole)}
                          className={`${FIELD} mt-1`}
                        >
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11.5px] leading-relaxed text-muted">
                        Observer and Guest accounts are read-only. Guests do not use a seat.
                      </p>
                      <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                        {busy === 'create-member' ? 'Creating…' : 'Create account'}
                      </button>
                    </div>
                  </form>

                  <div>
                    <h3 className="text-[13.5px] font-bold text-ink">
                      Members ({overview.members.length})
                    </h3>
                    <ul className="mt-2 space-y-2" aria-label="Workspace members">
                      {overview.members.map((member) => {
                        const isSelf = member.id === overview.you.id;
                        const statusLabel = member.disabled
                          ? 'Deactivated'
                          : member.role === 'Guest'
                            ? 'Guest · free seat'
                            : member.active
                              ? 'Active'
                              : 'Inactive';
                        return (
                          <li
                            key={member.id}
                            data-testid="admin-member-row"
                            className={`rounded-2xl border border-line bg-paper p-3.5 ${
                              member.disabled ? 'opacity-75' : ''
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-3">
                              <span
                                aria-hidden="true"
                                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                                style={readableAvatarStyle(colorFor(member.id))}
                              >
                                {initialsFor(member.displayName)}
                              </span>
                              <div className="min-w-[160px] flex-1">
                                <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-bold text-ink">
                                  <span className="min-w-0 break-words">{member.displayName}</span>
                                  {isSelf ? (
                                    <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-paper">
                                      You
                                    </span>
                                  ) : null}
                                  {member.disabled ? (
                                    <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-bold text-muted">
                                      Deactivated
                                    </span>
                                  ) : null}
                                </p>
                                <p className="break-words text-[12px] text-muted">{member.email}</p>
                                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[11.5px] font-semibold text-ink-soft">
                                  <span
                                    aria-hidden="true"
                                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                                      member.disabled
                                        ? 'bg-muted'
                                        : member.role === 'Guest' || !member.active
                                          ? 'bg-[#B07D2B]'
                                          : 'bg-fern'
                                    }`}
                                  />
                                  {statusLabel}
                                  {member.online && !member.disabled ? ' · online now' : ''}
                                  {' · '}
                                  {member.lastLoginAt
                                    ? `last sign-in ${formatWhen(member.lastLoginAt)}`
                                    : 'never signed in'}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <label className="sr-only" htmlFor={`role-${member.id}`}>
                                  Role for {member.displayName}
                                </label>
                                <select
                                  id={`role-${member.id}`}
                                  aria-label={`Role for ${member.displayName}`}
                                  value={member.role}
                                  disabled={busy !== null}
                                  onChange={(event) =>
                                    changeRole(member, event.target.value as WorkspaceRole)
                                  }
                                  className="h-9 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition focus:border-ember-strong"
                                >
                                  {ROLES.map((role) => (
                                    <option key={role} value={role}>
                                      {role}
                                    </option>
                                  ))}
                                </select>
                                {!isSelf ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => toggleDisabled(member)}
                                      disabled={busy !== null}
                                      className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
                                    >
                                      {member.disabled ? 'Activate' : 'Deactivate'}
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Remove ${member.displayName}`}
                                      onClick={() => setConfirmRemoveId(member.id)}
                                      disabled={busy !== null}
                                      className="inline-flex h-9 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ember-strong transition hover:bg-ember-soft/50 disabled:opacity-40"
                                    >
                                      <Trash2 size={13} aria-hidden="true" />
                                      Remove
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </div>
                            {confirmRemoveId === member.id ? (
                              <div
                                role="alertdialog"
                                aria-label={`Confirm remove ${member.displayName}`}
                                className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3"
                              >
                                <p className="text-[12.5px] font-bold text-[#71500A]">
                                  Remove {member.displayName} from this server?
                                </p>
                                <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
                                  Their account is deleted and they are signed out. Comments and cards
                                  they wrote stay on the boards.
                                </p>
                                <div className="mt-2.5 flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => removeMember(member)}
                                    disabled={busy !== null}
                                    className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                                  >
                                    {busy === `remove-${member.id}` ? 'Removing…' : 'Remove member'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRemoveId(null)}
                                    className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-2.5 text-[11.5px] leading-relaxed text-muted">
                      Deactivating signs the person out and keeps their boards and comments. Removing
                      deletes the login account; their comments stay on boards. Active users are
                      non-Guest members who signed in in the last{' '}
                      {overview.entitlements.activeWindowDays} days.
                    </p>
                  </div>
                </div>
              ) : null}

              {/* ------------------------------ Get your team in ------------------------------ */}
              {tab === 'team' && !overview.hosted ? (
                <GetTeamInPanel
                  overview={overview}
                  onRefresh={async () => {
                    await loadOverview();
                  }}
                  onGoToServer={() => switchTab('server')}
                  onGoToBackups={() => switchTab('backups')}
                />
              ) : null}

              {/* ------------------------------ Access ------------------------------ */}
              {tab === 'access' && !overview.hosted ? <AccessPanel /> : null}

              {/* ------------------------------ Invites ------------------------------ */}
              {tab === 'invites' && overview.hosted ? (
                <div className="space-y-4">
                  <form
                    onSubmit={handleCreateInvite}
                    className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
                    aria-label="Create an invite link"
                  >
                    <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
                      <Link2 size={16} aria-hidden="true" className="text-ember-strong" />
                      Create a one-time invite link
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      Share the link with one person. It creates their account, works once, and
                      expires after 7 days. Sign-up open or closed does not affect invite links.
                      {overview.hosted
                        ? ' If you enter an email address, Kando sends the invite email for you.'
                        : ''}
                    </p>
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-[1.4fr_0.8fr_auto] sm:items-end">
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">
                          Email (optional)
                        </span>
                        <input
                          aria-label="Invite email"
                          type="email"
                          value={inviteEmail}
                          onChange={(event) => setInviteEmail(event.target.value)}
                          placeholder="Leave empty for a link anyone can use once"
                          className={`${FIELD} mt-1`}
                        />
                      </label>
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
                      <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                        {busy === 'create-invite' ? 'Creating…' : 'Create invite link'}
                      </button>
                    </div>
                  </form>

                  {createdInvite ? (
                    <div
                      data-testid="created-invite"
                      className="rounded-[22px] border border-fern/30 bg-fern-soft p-4 sm:p-5"
                    >
                      <p className="text-[12.5px] font-bold text-ink">
                        New invite link for {roleLabel(createdInvite.role)}
                        {createdInvite.email ? ` · ${createdInvite.email}` : ' · anyone with the link'}
                      </p>
                      {createdInvite.email ? (
                        <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
                          Only {createdInvite.email} can accept this link.
                        </p>
                      ) : null}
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
                          onClick={() => void copyInvite(createdInvite)}
                          className={BTN_PRIMARY}
                        >
                          {copiedToken === createdInvite.token ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copiedToken === createdInvite.token ? 'Copied' : 'Copy link'}
                        </button>
                      </div>
                      <p className="mt-2 text-[11.5px] text-ink-soft">
                        Works once · expires {formatWhen(createdInvite.expiresAt)}
                      </p>
                    </div>
                  ) : null}

                  <div>
                    <h3 className="text-[13.5px] font-bold text-ink">
                      Pending invites ({overview.invites.length})
                    </h3>
                    {overview.invites.length === 0 ? (
                      <p className="mt-2 rounded-2xl border border-line bg-paper px-4 py-5 text-center text-[12.5px] text-muted">
                        No pending invites. Create a link above when you want to add someone.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2" aria-label="Pending invites">
                        {overview.invites.map((invite) => (
                          <li
                            key={invite.token}
                            className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-paper p-3.5"
                          >
                            <div className="min-w-[180px] flex-1">
                              <p className="text-[13px] font-bold text-ink">
                                {roleLabel(invite.role)} ·{' '}
                                {invite.email || 'Anyone with the link'}
                              </p>
                              <p className="mt-0.5 text-[11.5px] text-muted">
                                Created {formatWhen(invite.createdAt)} · expires{' '}
                                {formatWhen(invite.expiresAt)}
                              </p>
                              <p className="mt-1 break-words text-[11.5px] font-semibold text-ink-soft">
                                {inviteUrlFor(invite.path, inviteBase)}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void copyInvite(invite)}
                                className={BTN_SECONDARY}
                              >
                                {copiedToken === invite.token ? (
                                  <Check size={14} aria-hidden="true" />
                                ) : (
                                  <Copy size={14} aria-hidden="true" />
                                )}
                                {copiedToken === invite.token ? 'Copied' : 'Copy link'}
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
                </div>
              ) : null}

              {/* ------------------------------ Server ------------------------------ */}
              {tab === 'server' ? (
                <div className="space-y-4">
                  <form
                    onSubmit={saveServerSettings}
                    className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
                    aria-label="Server settings"
                  >
                    <h3 className="text-[13.5px] font-bold text-ink">Server settings</h3>
                    <div className="mt-3 grid gap-2.5 sm:grid-cols-[1.2fr_1fr] sm:items-end">
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">Server name</span>
                        <input
                          aria-label="Server name"
                          value={serverName}
                          onChange={(event) => setServerName(event.target.value)}
                          required
                          maxLength={80}
                          className={`${FIELD} mt-1`}
                        />
                      </label>
                      <label className="flex h-11 cursor-pointer items-center gap-2.5 rounded-2xl border border-line bg-surface px-3.5">
                        <input
                          type="checkbox"
                          checked={signupOpen}
                          onChange={(event) => setSignupOpen(event.target.checked)}
                          className="h-4 w-4 accent-[#2f6b55]"
                        />
                        <span className="text-[12.5px] font-bold text-ink">
                          Sign-up open to anyone with the address
                        </span>
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="max-w-[460px] text-[11.5px] leading-relaxed text-muted">
                        When sign-up is closed, new people need a one-time invite link. The first
                        account on a fresh server always becomes the workspace Admin.
                      </p>
                      <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                        {busy === 'save-server' ? 'Saving…' : 'Save server settings'}
                      </button>
                    </div>
                  </form>

                  <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
                    <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
                      <KeyRound size={16} aria-hidden="true" className="text-ember-strong" />
                      License key
                    </h3>
                    {overview.entitlements.ownerMode ? (
                      <div
                        data-testid="admin-owner-mode"
                        className="mt-2.5 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-3 text-[12.5px] leading-relaxed text-ink"
                      >
                        <p>
                          <span className="font-bold">Team (owner)</span> · Owner mode is on
                          (KANDO_OWNER_PRO=1). This self-hosted workspace has all Team/Pro features
                          and unlimited active users without billing. No license key is needed.
                        </p>
                      </div>
                    ) : (
                      <div
                        className={`mt-2.5 rounded-2xl border px-3.5 py-3 text-[12.5px] leading-relaxed ${
                          overview.license.info.valid
                            ? 'border-fern/25 bg-fern-soft text-ink'
                            : overview.license.key
                              ? 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
                              : 'border-line bg-surface text-ink-soft'
                        }`}
                      >
                        {overview.license.info.valid ? (
                          <p>
                            <span className="font-bold">Licensed to {overview.license.info.customer}</span>{' '}
                            ·{' '}
                            {overview.license.info.plan === 'team' || !overview.license.info.seats
                              ? 'Unlimited active users'
                              : `${overview.license.info.seats} active users`}
                            {overview.license.info.expires
                              ? ` · valid through ${overview.license.info.expires}`
                              : ' · no expiry date'}
                            . Warnings or expiry never lock data: boards and cards stay readable and
                            exportable.
                          </p>
                        ) : overview.license.key ? (
                          <p className="font-semibold">
                            {overview.license.info.reason ||
                              overview.entitlements.licenseProblem ||
                              'The saved license key is not valid.'}{' '}
                            The free limit of {overview.entitlements.freeLimit} active users applies;
                            boards and cards stay readable and exportable.
                          </p>
                        ) : (
                          <p>
                            No license key saved. The free plan allows up to{' '}
                            {overview.entitlements.freeLimit} active users (non-Guest members signed
                            in in the last {overview.entitlements.activeWindowDays} days).
                          </p>
                        )}
                      </div>
                    )}

                    <form onSubmit={saveLicense} className="mt-3">
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">License key</span>
                        <textarea
                          aria-label="License key"
                          value={licenseKey}
                          onChange={(event) => setLicenseKey(event.target.value)}
                          rows={3}
                          spellCheck={false}
                          placeholder="KANDO1.…"
                          className="mt-1 w-full resize-y break-all rounded-2xl border border-line bg-surface px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-ink transition focus:border-ember-strong"
                        />
                      </label>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <button type="submit" disabled={busy !== null} className={BTN_PRIMARY}>
                          {busy === 'save-license' ? 'Saving…' : 'Save license key'}
                        </button>
                        {overview.license.key ? (
                          <button
                            type="button"
                            onClick={removeLicense}
                            disabled={busy !== null}
                            className={BTN_SECONDARY}
                          >
                            {busy === 'remove-license' ? 'Removing…' : 'Remove key'}
                          </button>
                        ) : null}
                      </div>
                    </form>

                    <div className="mt-4 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                      Keys are generated and checked offline — no activation server is called. Make
                      one in the <code className="rounded bg-canvas px-1 py-0.5">server</code> folder:
                      <code className="mt-1.5 block break-all rounded-xl bg-canvas px-2.5 py-2 font-mono text-[11px] text-ink-soft">
                        go run ./cmd/kando-keygen -customer &quot;Acme Ltd&quot; -expires 2027-12-31
                      </code>
                      Team keys unlock unlimited active users and every Pro feature for every
                      member. If a key expires or the server is over its limit, nothing is deleted:
                      new users are blocked, boards stay readable and exportable, and Admins can
                      remove users to get back under the limit.
                    </div>
                    <p className="mt-3 text-[11.5px] text-muted">
                      Server version {overview.server.version}. Data folder, backups and HTTPS setup
                      are described in the README server section.
                    </p>
                  </div>
                </div>
              ) : null}

              {/* ------------------------------ Updates ------------------------------ */}
              {tab === 'updates' && !overview.hosted ? (
                <UpdatesPanel
                  updates={updates}
                  currentVersion={overview.server.version}
                  onOpenWhatsNew={onOpenWhatsNew}
                />
              ) : null}

              {/* ------------------------------ Plan & billing ------------------------------ */}
              {tab === 'billing' ? (
                <BillingPanel
                  canManage
                  embedded
                  onChanged={() => session.reloadFromServer()}
                />
              ) : null}

              {/* ------------------------------ Backups ------------------------------ */}
              {tab === 'backups' ? (
                <div className="space-y-4">
                  <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
                    <h3 className="text-[13.5px] font-bold text-ink">Download a backup</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      One JSON file with every account, membership, workspace, board, invite and
                      notification. Password hashes are included so a restore keeps every sign-in
                      working. Keep the file somewhere safe.
                    </p>
                    <button
                      type="button"
                      onClick={() => void downloadBackup()}
                      disabled={busy !== null}
                      className={`${BTN_PRIMARY} mt-3`}
                    >
                      <Download size={14} aria-hidden="true" />
                      {busy === 'download' ? 'Preparing…' : 'Download backup'}
                    </button>
                  </div>

                  <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-[13.5px] font-bold text-ink">Automatic daily backups</h3>
                        <p className="mt-1 text-xs leading-relaxed text-muted">
                          The server writes one backup each day to{' '}
                          <code className="rounded bg-canvas px-1 py-0.5">DATA_DIR/backups</code> and
                          keeps the newest 7.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={runBackupNow}
                        disabled={busy !== null}
                        className={BTN_SECONDARY}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        {busy === 'run-backup' ? 'Writing…' : "Run today's backup"}
                      </button>
                    </div>
                    {overview.backups.length === 0 ? (
                      <p className="mt-3 rounded-2xl border border-line bg-surface px-4 py-4 text-center text-[12.5px] text-muted">
                        No automatic backups yet. One is written on the first day the server runs.
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-1.5" aria-label="Automatic backups">
                        {overview.backups.map((backup) => (
                          <li
                            key={backup.name}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[12px]"
                          >
                            <span className="font-mono font-semibold text-ink">{backup.name}</span>
                            <span className="text-[11.5px] font-semibold text-muted">
                              {formatBytes(backup.size)} · {formatWhen(backup.modifiedAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
                    <h3 className="text-[13.5px] font-bold text-ink">Restore from a backup</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      Choose a backup file (from Download backup or{' '}
                      <code className="rounded bg-canvas px-1 py-0.5">DATA_DIR/backups</code>). This
                      replaces all accounts, boards and settings on this server. A safety copy of
                      the current data is written first, and everyone signs in again.
                    </p>
                    <input
                      ref={restoreInputRef}
                      type="file"
                      accept="application/json,.json"
                      aria-label="Choose backup file to restore"
                      tabIndex={-1}
                      className="sr-only"
                      onChange={(event) => {
                        void handleRestoreFile(event.target.files?.[0]);
                        event.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => restoreInputRef.current?.click()}
                      disabled={busy !== null}
                      className={`${BTN_SECONDARY} mt-3`}
                    >
                      <Upload size={14} aria-hidden="true" />
                      Choose backup file
                    </button>

                    {restoreFile ? (
                      <div
                        role="alertdialog"
                        aria-label="Confirm backup restore"
                        className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3.5"
                      >
                        <p className="break-all text-[12.5px] font-bold text-[#71500A]">
                          Restore “{restoreFile.name}”?
                        </p>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
                          Every account, board and setting on this server is replaced with the
                          backup. A safety copy is saved in the backups folder first. Everyone signs
                          in again with their existing password.
                        </p>
                        <div className="mt-2.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={confirmRestore}
                            disabled={busy !== null}
                            className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                          >
                            {busy === 'restore' ? 'Restoring…' : 'Restore backup'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRestoreFile(null)}
                            className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-4 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
                      Restore from the command line (stop the server first):
                      <code className="mt-1.5 block break-all rounded-xl bg-canvas px-2.5 py-2 font-mono text-[11px] text-ink-soft">
                        kando restore --data-dir ./kando-data backups/backup-YYYY-MM-DD.json
                      </code>
                      Then start the server again with <code className="rounded bg-canvas px-1 py-0.5">kando serve</code>.
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
