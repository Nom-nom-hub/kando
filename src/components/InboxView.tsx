import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlarmClock,
  CalendarClock,
  CalendarDays,
  Eye,
  Inbox as InboxIcon,
  Lock,
  MessageSquare,
  Plus,
  UserRound,
} from 'lucide-react';
import type { KandoState } from '../types';
import { formatDueDate, formatTimestamp, getDueBadgeState } from '../lib/date';
import { buildInbox, type InboxActivityItem, type InboxItem } from '../lib/inbox';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';

interface InboxViewProps {
  workspace: KandoState;
  now: Date;
  displayName: string;
  viewerKey: string;
  teamUserId?: string | null;
  readOnly: boolean;
  onJump: (boardId: string, cardId: string) => void;
  onCapture: (title: string, boardId: string, listId: string) => void;
  onOpenPlanner: () => void;
}

function DuePill({ item, now }: { item: InboxItem; now: Date }) {
  if (!item.dueDate) return null;
  const state = getDueBadgeState(item.dueDate, item.dueDone, now);
  const classes =
    state === 'overdue'
      ? 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]'
      : state === 'soon'
        ? 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]'
        : state === 'done'
          ? 'bg-fern-soft text-fern'
          : 'bg-canvas text-ink-soft';
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-bold ${classes}`}>
      <CalendarDays size={11} aria-hidden="true" />
      {formatDueDate(item.dueDate, now)}
    </span>
  );
}

function InboxCardList({
  items,
  now,
  onJump,
  emptyText,
  showReason,
}: {
  items: InboxItem[];
  now: Date;
  onJump: InboxViewProps['onJump'];
  emptyText: string;
  showReason?: boolean;
}) {
  if (items.length === 0) {
    return (
      <p className="mt-3 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-4 text-[12.5px] leading-relaxed text-muted">
        {emptyText}
      </p>
    );
  }
  return (
    <ul className="mt-3 grid gap-2 lg:grid-cols-2">
      {items.map((item) => (
        <li key={`${item.boardId}-${item.cardId}-${item.reasons.join('-')}`}>
          <button
            type="button"
            onClick={() => onJump(item.boardId, item.cardId)}
            aria-label={`Open card: ${item.cardTitle}`}
            className="group flex h-full w-full items-start gap-3 rounded-2xl border border-line bg-paper px-3.5 py-3 text-left shadow-[0_1px_2px_rgba(28,35,31,0.03)] transition hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface hover:shadow-card"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-bold text-ink">
                {item.cardTitle}
              </span>
              <span className="mt-0.5 block truncate text-[11.5px] font-semibold text-muted">
                {item.boardTitle} · {item.listTitle}
              </span>
              {showReason && item.reasons.length > 0 ? (
                <span className="mt-1.5 flex flex-wrap gap-1">
                  {item.reasons.map((reason) => (
                    <span
                      key={reason}
                      className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-muted"
                    >
                      {reason === 'watching' ? 'Watching' : 'Mentioned'}
                    </span>
                  ))}
                </span>
              ) : null}
            </span>
            <DuePill item={item} now={now} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function InboxSection({
  id,
  title,
  description,
  count,
  icon,
  tone,
  children,
}: {
  id: string;
  title: string;
  description: string;
  count: number;
  icon: React.ReactNode;
  tone: 'assigned' | 'watching' | 'overdue' | 'soon' | 'activity';
  children: React.ReactNode;
}) {
  const toneClass =
    tone === 'overdue'
      ? 'bg-[#FCE5DF] text-[#9F2C16]'
      : tone === 'soon'
        ? 'bg-[#FBF0D2] text-[#71500A]'
        : tone === 'watching'
          ? 'bg-[#E5E9FB] text-[#3F4B8A]'
          : tone === 'activity'
            ? 'bg-[#EAE7F8] text-[#574A8C]'
            : 'bg-fern-soft text-fern';
  return (
    <section aria-labelledby={`inbox-${id}`}>
      <div className="flex items-center gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${toneClass}`}>
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`inbox-${id}`} className="flex items-center gap-2 text-[15px] font-bold text-ink">
            {title}
            <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-bold text-ink-soft">
              {count}
            </span>
          </h2>
          <p className="text-[11.5px] text-muted">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function ActivityList({
  items,
  now,
  onJump,
}: {
  items: InboxActivityItem[];
  now: Date;
  onJump: InboxViewProps['onJump'];
}) {
  if (items.length === 0) {
    return (
      <p className="mt-3 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-4 text-[12.5px] leading-relaxed text-muted">
        No recent activity on your cards yet. Comments, moves, and edits will show up here.
      </p>
    );
  }
  return (
    <ol className="mt-3 space-y-2">
      {items.map((item) => (
        <li key={`${item.boardId}-${item.cardId}-${item.id}`}>
          <button
            type="button"
            onClick={() => onJump(item.boardId, item.cardId)}
            className="flex w-full items-start gap-3 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-left transition hover:border-line-strong hover:bg-surface"
          >
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-canvas text-ink-soft">
              <MessageSquare size={13} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[12.5px] leading-snug text-ink-soft">
                <span className="font-bold text-ink">{item.author}</span> {item.message}
              </span>
              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-muted">
                <span className="truncate font-bold text-ink">{item.cardTitle}</span>
                <span>{item.boardTitle}</span>
                <span>{formatTimestamp(item.createdAt, now)}</span>
              </span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function InboxView({
  workspace,
  now,
  displayName,
  viewerKey,
  teamUserId,
  readOnly,
  onJump,
  onCapture,
  onOpenPlanner,
}: InboxViewProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const inbox = useMemo(
    () =>
      buildInbox(workspace, now, {
        displayName,
        viewerKey,
        userId: teamUserId,
        workspaceId: activeWorkspace.id,
      }),
    [workspace, now, displayName, viewerKey, teamUserId, activeWorkspace.id],
  );
  const boards = useMemo(
    () => getWorkspaceBoards(workspace, activeWorkspace.id).filter((board) => !board.archived),
    [workspace, activeWorkspace.id],
  );
  const [boardId, setBoardId] = useState(boards[0]?.id ?? '');
  const [listId, setListId] = useState(
    () => boards[0]?.lists.find((list) => !list.archived)?.id ?? '',
  );
  const [title, setTitle] = useState('');
  const [captured, setCaptured] = useState<string | null>(null);
  const activeBoard = boards.find((board) => board.id === boardId) ?? boards[0] ?? null;
  const activeLists = activeBoard
    ? activeBoard.lists.filter((list) => !list.archived)
    : [];
  const selectedListId = activeLists.some((list) => list.id === listId)
    ? listId
    : (activeLists[0]?.id ?? '');
  const totalItems =
    inbox.assigned.length +
    inbox.watching.length +
    inbox.overdue.length +
    inbox.dueSoon.length +
    inbox.activity.length;

  const submitCapture = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = title.trim();
    if (!value || !activeBoard || !selectedListId) return;
    onCapture(value, activeBoard.id, selectedListId);
    setTitle('');
    setCaptured(value);
    captureInputRef.current?.focus();
  };

  return (
    <main
      data-testid="inbox-view"
      className="kando-scroll min-h-0 flex-1 overflow-y-auto pb-28 md:pb-12"
    >
      <div className="mx-auto w-full max-w-[1180px] px-4 pt-7 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              {activeWorkspace.name}
              <span className="mx-1 h-1 w-1 rounded-full bg-ink/25" aria-hidden="true" />
              <span className="inline-flex items-center gap-1 text-muted">
                <Lock size={11} aria-hidden="true" />
                Only you can see this
              </span>
            </p>
            <h1 className="mt-2 font-display text-[38px] font-semibold leading-none tracking-[-0.035em] text-ink sm:text-[46px]">
              Inbox
            </h1>
            <p className="mt-2 max-w-[580px] text-sm leading-relaxed text-ink-soft">
              Cards assigned to you, cards you watch or where you are mentioned, due dates, and
              recent activity on your cards.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface/85 px-4 text-[12.5px] font-bold text-ink transition hover:-translate-y-0.5 hover:bg-surface"
          >
            <CalendarDays size={15} aria-hidden="true" />
            Open planner
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 space-y-8">
            {totalItems === 0 ? (
              <div className="rounded-[28px] border border-dashed border-ink/15 bg-surface/70 px-6 py-10 text-center shadow-card">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-canvas text-ember-strong">
                  <InboxIcon size={24} aria-hidden="true" />
                </div>
                <h2 className="mt-4 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
                  Inbox zero. Nothing needs you yet.
                </h2>
                <p className="mx-auto mt-1.5 max-w-[420px] text-sm leading-relaxed text-muted">
                  Add a card to get started, or assign yourself on a board and it will appear here.
                </p>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => captureInputRef.current?.focus()}
                    className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f]"
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add a card
                  </button>
                ) : null}
              </div>
            ) : null}

            <InboxSection
              id="assigned"
              title="Assigned to you"
              description={`Cards assigned to ${displayName} on boards in this workspace.`}
              count={inbox.assigned.length}
              icon={<UserRound size={17} aria-hidden="true" />}
              tone="assigned"
            >
              <InboxCardList
                items={inbox.assigned}
                now={now}
                onJump={onJump}
                emptyText={`No cards are assigned to ${displayName} yet. Assign a card on a board, or add one with the quick add form.`}
              />
            </InboxSection>

            <InboxSection
              id="watching"
              title="Watching & mentions"
              description="Cards you watch, or where a comment mentions you with @name."
              count={inbox.watching.length}
              icon={<Eye size={17} aria-hidden="true" />}
              tone="watching"
            >
              <InboxCardList
                items={inbox.watching}
                now={now}
                onJump={onJump}
                emptyText="Nothing here yet. Watch a card to follow its changes, or ask a teammate to mention you with @yourname."
                showReason
              />
            </InboxSection>

            <InboxSection
              id="overdue"
              title="Overdue"
              description="Past the due date and not marked done."
              count={inbox.overdue.length}
              icon={<AlarmClock size={17} aria-hidden="true" />}
              tone="overdue"
            >
              <InboxCardList
                items={inbox.overdue}
                now={now}
                onJump={onJump}
                emptyText="Nothing is overdue. Nicely done."
              />
            </InboxSection>

            <InboxSection
              id="due-soon"
              title="Due in the next 3 days"
              description="Today through three days from now, not marked done."
              count={inbox.dueSoon.length}
              icon={<CalendarClock size={17} aria-hidden="true" />}
              tone="soon"
            >
              <InboxCardList
                items={inbox.dueSoon}
                now={now}
                onJump={onJump}
                emptyText="Nothing is due in the next three days."
              />
            </InboxSection>

            <InboxSection
              id="activity"
              title="Recent activity on your cards"
              description="The latest moves, edits, and comments on cards assigned to you."
              count={inbox.activity.length}
              icon={<MessageSquare size={17} aria-hidden="true" />}
              tone="activity"
            >
              <ActivityList items={inbox.activity} now={now} onJump={onJump} />
            </InboxSection>
          </div>

          <aside className="min-w-0 space-y-4" aria-label="Inbox quick capture">
            <div className="rounded-[24px] border border-ink/[0.08] bg-surface p-4 shadow-card">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-xl bg-ink text-paper">
                  <Plus size={16} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-[14px] font-bold text-ink">Add a card</h2>
                  <p className="text-[11.5px] text-muted">Send it to any list in this workspace.</p>
                </div>
              </div>
              {readOnly ? (
                <p className="mt-3 rounded-xl border border-dashed border-ink/10 bg-canvas/40 px-3 py-3 text-xs text-muted">
                  You have view-only access, so you cannot add cards here.
                </p>
              ) : boards.length === 0 ? (
                <p className="mt-3 rounded-xl border border-dashed border-ink/10 bg-canvas/40 px-3 py-3 text-xs text-muted">
                  Create a board and a list first. Then you can capture cards here.
                </p>
              ) : (
                <form onSubmit={submitCapture} className="mt-3 space-y-2.5">
                  <label className="block">
                    <span className="sr-only">Card title</span>
                    <input
                      ref={captureInputRef}
                      value={title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        setCaptured(null);
                      }}
                      maxLength={140}
                      placeholder="Card title…"
                      autoComplete="off"
                      className="h-10 w-full rounded-xl border border-line bg-paper px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="sr-only">Inbox board</span>
                      <select
                        aria-label="Inbox board"
                        value={activeBoard?.id ?? ''}
                        onChange={(event) => {
                          const nextBoardId = event.target.value;
                          setBoardId(nextBoardId);
                          const nextBoard = boards.find((board) => board.id === nextBoardId);
                          setListId(
                            nextBoard?.lists.find((list) => !list.archived)?.id ?? '',
                          );
                        }}
                        className="h-10 w-full rounded-xl border border-line bg-paper px-2.5 text-[12px] font-bold text-ink transition focus:border-ember-strong"
                      >
                        {boards.map((board) => (
                          <option key={board.id} value={board.id}>
                            {board.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="sr-only">Inbox list</span>
                      <select
                        aria-label="Inbox list"
                        value={selectedListId}
                        onChange={(event) => setListId(event.target.value)}
                        disabled={activeLists.length === 0}
                        className="h-10 w-full rounded-xl border border-line bg-paper px-2.5 text-[12px] font-bold text-ink transition focus:border-ember-strong disabled:opacity-50"
                      >
                        {activeLists.length === 0 ? (
                          <option value="">No lists</option>
                        ) : (
                          activeLists.map((list) => (
                            <option key={list.id} value={list.id}>
                              {list.title}
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={!title.trim() || !selectedListId}
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                  >
                    <Plus size={14} aria-hidden="true" />
                    Add to board
                  </button>
                  {captured ? (
                    <p role="status" className="text-[11.5px] font-semibold text-fern">
                      Added “{captured}” to {activeBoard?.title}. Keep typing to add another.
                    </p>
                  ) : null}
                </form>
              )}
            </div>

            <div className="rounded-[22px] border border-line bg-paper/80 p-4">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                <Lock size={12} aria-hidden="true" />
                Private to you
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed text-ink-soft">
                This inbox is built from your own assignments, watches, and mentions. Teammates do
                not see your inbox.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
