import type { TeamPresenceUser, TeamSnapshot } from '../lib/team';
import { roleLabel } from '../lib/team';

interface TeamBarProps {
  snapshot: TeamSnapshot;
  boardId: string | null;
}

/**
 * Compact team presence shown inline in the desktop header.
 * The full server, user and watcher text stays in the DOM for screen readers
 * and existing test/script hooks while the visible row stays short.
 */
export function TeamBar({ snapshot, boardId }: TeamBarProps) {
  const { online, status, server, user, role, presence } = snapshot;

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
  const shortPresenceText =
    boardId !== null
      ? `${count} viewing`
      : count === 0
        ? 'No one else'
        : `${count} online`;
  const statusLabel =
    status === 'syncing' ? 'Syncing…' : online ? 'Online' : 'Offline — changes saved on this device';
  const shortStatus = status === 'syncing' ? 'Syncing…' : online ? 'Online' : 'Offline';

  return (
    <span
      data-testid="team-bar"
      className="inline-flex min-w-0 shrink-0 items-center gap-2 text-[13px] font-semibold text-ink-soft"
    >
      <span
        role="status"
        aria-live="polite"
        data-testid="team-status"
        title={statusLabel}
        className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap"
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 rounded-full ${
            online
              ? 'bg-fern'
              : status === 'syncing'
                ? 'animate-pulse bg-muted'
                : 'bg-[#B07D2B]'
          }`}
        />
        <span className={online ? 'text-ink' : 'text-[#71500A]'}>{shortStatus}</span>
      </span>
      <span aria-hidden="true" className="h-3 w-px shrink-0 bg-ink/10" />
      <span
        data-testid="team-presence"
        aria-label={presenceText}
        title={presenceText}
        className="inline-flex min-w-0 shrink-0 items-center gap-1.5 whitespace-nowrap"
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-ember-strong" />
        <span>{shortPresenceText}</span>
        <span className="sr-only">
          {' '}
          — {presenceText}. {server.name}. {user.displayName} · {roleLabel(role)}
        </span>
      </span>
    </span>
  );
}
