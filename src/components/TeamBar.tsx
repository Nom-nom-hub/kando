import { useState } from 'react';
import { Bell, CreditCard, LogOut, Plug, ShieldCheck } from 'lucide-react';
import type { TeamPresenceUser, TeamSnapshot } from '../lib/team';
import { roleLabel } from '../lib/team';
import { readableAvatarStyle } from '../lib/labels';
import { IntegrationsDialog } from './IntegrationsDialog';

interface TeamBarProps {
  snapshot: TeamSnapshot;
  boardId: string | null;
  onOpenNotifications: () => void;
  onOpenAdmin: () => void;
  onOpenBilling?: () => void;
  onSignOut?: () => void;
}

const AVATAR_COLORS = [
  '#2F6B55',
  '#A84627',
  '#345788',
  '#6A4586',
  '#80601F',
  '#28626D',
  '#843650',
  '#4B622E',
];

function avatarColor(id: string): string {
  let sum = 0;
  for (let index = 0; index < id.length; index += 1) {
    sum = (sum + id.charCodeAt(index) * (index + 3)) % 9973;
  }
  return AVATAR_COLORS[sum % AVATAR_COLORS.length];
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
}

export function TeamBar({
  snapshot,
  boardId,
  onOpenNotifications,
  onOpenAdmin,
  onOpenBilling,
  onSignOut,
}: TeamBarProps) {
  const { online, status, server, user, role, presence, unread } = snapshot;
  const [integrationsOpen, setIntegrationsOpen] = useState(false);

  const viewers: TeamPresenceUser[] =
    boardId !== null ? presence.filter((person) => person.boardId === boardId) : presence;
  if (boardId !== null && !viewers.some((person) => person.userId === user.id)) {
    viewers.push({ userId: user.id, name: user.displayName, boardId });
  }
  const people = boardId !== null ? viewers : presence;
  const count = people.length;
  const presenceText =
    boardId !== null
      ? count === 1
        ? '1 person viewing this board'
        : `${count} people viewing this board`
      : count === 0
        ? 'No one else online'
        : count === 1
          ? '1 person online'
          : `${count} people online`;
  const shown = people.slice(0, 4);
  const more = count - shown.length;
  const statusLabel =
    status === 'syncing' ? 'Syncing…' : online ? 'Online' : 'Offline — changes saved on this device';

  return (
    <div
      data-testid="team-bar"
      className="flex-none border-b border-line/80 bg-paper px-4 py-2 text-[12px] sm:px-6 lg:px-8"
    >
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-1.5">
        <span
          role="status"
          aria-live="polite"
          data-testid="team-status"
          className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-bold ${
            online
              ? 'border-fern/25 bg-fern-soft text-ink'
              : status === 'syncing'
                ? 'border-line bg-paper text-ink-soft'
                : 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              online ? 'bg-fern' : status === 'syncing' ? 'animate-pulse bg-muted' : 'bg-[#B07D2B]'
            }`}
          />
          {statusLabel}
        </span>

        <span className="hidden min-w-0 max-w-[200px] break-words text-[11.5px] font-semibold leading-snug text-muted md:inline">
          {server.name}
        </span>

        <div
          data-testid="team-presence"
          className="flex min-w-0 items-center gap-1.5"
          aria-label={presenceText}
        >
          {shown.length > 0 ? (
            <span className="flex -space-x-1.5" aria-hidden="true">
              {shown.map((person) => (
                <span
                  key={person.userId}
                  title={person.name}
                  className="grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ring-2 ring-surface"
                  style={readableAvatarStyle(avatarColor(person.userId))}
                >
                  {initialsFor(person.name)}
                </span>
              ))}
              {more > 0 ? (
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1 text-[9px] font-bold text-paper ring-2 ring-surface">
                  +{more}
                </span>
              ) : null}
            </span>
          ) : null}
          <span className="min-w-0 break-words text-[11.5px] font-semibold leading-snug text-ink-soft">{presenceText}</span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label={`Notifications, ${unread} unread`}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink transition hover:bg-paper"
          >
            <Bell size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Notifications</span>
            {unread > 0 ? (
              <span
                data-testid="team-unread"
                className="grid h-4 min-w-4 place-items-center rounded-full bg-ember-strong px-1 text-[9.5px] font-bold leading-none text-white"
              >
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </button>
          {server.mode === 'hosted' && onOpenBilling ? (
            <button
              type="button"
              onClick={onOpenBilling}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink transition hover:bg-paper"
            >
              <CreditCard size={14} aria-hidden="true" />
              Plan
            </button>
          ) : null}
          {user.operator ? (
            <a
              href="/owner"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink no-underline transition hover:bg-paper"
            >
              <ShieldCheck size={14} aria-hidden="true" />
              Owner
            </a>
          ) : null}
          {role === 'Admin' ? (
            <button
              type="button"
              onClick={() => setIntegrationsOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink transition hover:bg-paper"
            >
              <Plug size={14} aria-hidden="true" />
              <span className="hidden sm:inline">Integrations</span>
            </button>
          ) : null}
          {role === 'Admin' ? (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink transition hover:bg-paper"
            >
              <ShieldCheck size={14} aria-hidden="true" />
              Admin
            </button>
          ) : null}
          <span className="hidden items-center text-[11.5px] font-semibold text-ink-soft lg:inline-flex">
            {user.displayName} · {roleLabel(role)}
          </span>
          {onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              aria-label={`Sign out ${user.email}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/10 bg-surface px-2.5 text-[11.5px] font-bold text-ink-soft transition hover:bg-paper hover:text-ink"
            >
              <LogOut size={14} aria-hidden="true" />
              Sign out
            </button>
          ) : null}
        </div>
      </div>
      {integrationsOpen ? <IntegrationsDialog onClose={() => setIntegrationsOpen(false)} /> : null}
    </div>
  );
}
