import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlarmClock,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Eye,
  Flag,
  Inbox as InboxIcon,
  Lock,
  MessageSquare,
  Plus,
  UserRound,
} from 'lucide-react';
import type { KandoState } from '../types';
import { formatDueDate, formatTimestamp, getDueBadgeState } from '../lib/date';
import { buildInbox, type InboxActivityItem, type InboxItem } from '../lib/inbox';
import { PRIORITY_LABELS } from '../lib/listSort';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';

import { MobileChipsRow, MobileFilterButton, MobileSheet, MobileSheetFooter } from './MobileSheet';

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
  compact?: boolean;
}

type InboxFilter = 'all' | 'assigned' | 'due' | 'mentions';
type InboxTone = 'assigned' | 'watching' | 'overdue' | 'soon' | 'activity';

const SECTION_LIMIT = 5;

function priorityTextClass(priority: InboxItem['priority']): string {
  if (priority === 'urgent') return 'inbox-tone-urgent';
  if (priority === 'high') return 'inbox-tone-high';
  if (priority === 'medium') return 'inbox-tone-warn';
  if (priority === 'low') return 'inbox-tone-low';
  return 'text-muted';
}

function dueTextClass(item: InboxItem, now: Date): string {
  const state = getDueBadgeState(item.dueDate, item.dueDone, now);
  if (state === 'overdue') return 'inbox-tone-urgent';
  if (state === 'soon') return 'inbox-tone-warn';
  if (state === 'done') return 'text-fern';
  return 'text-muted';
}

function InboxRows({
  items,
  now,
  onJump,
  showReason,
  compact = false,
}: {
  items: InboxItem[];
  now: Date;
  onJump: InboxViewProps['onJump'];
  showReason?: boolean;
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, SECTION_LIMIT);
  const hidden = items.length - visible.length;
  return (
    <>
      <ul className="mt-2 space-y-1.5">
        {visible.map((item) => {
          const dueState = item.dueDate ? getDueBadgeState(item.dueDate, item.dueDone, now) : null;
          return (
            <li key={`${item.boardId}-${item.cardId}-${item.reasons.join('-')}`}>
              <button
                type="button"
                onClick={() => onJump(item.boardId, item.cardId)}
                aria-label={`${compact ? 'Open inbox card' : 'Open card'}: ${item.cardTitle}`}
                className={`group flex w-full items-start gap-2.5 rounded-xl border border-line bg-paper text-left transition hover:border-line-strong hover:bg-surface ${
                  compact ? 'px-2.5 py-2' : 'px-3 py-2'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-left text-[13.5px] font-bold leading-snug text-ink">
                    {item.cardTitle}
                  </span>
                  <span
                    data-inbox-meta
                    className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] font-semibold leading-snug text-muted"
                  >
                    <span className="min-w-0 break-words">{item.boardTitle}</span>
                    {!compact ? (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="min-w-0 break-words">{item.listTitle}</span>
                      </>
                    ) : null}
                    {item.dueDate && dueState ? (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className={`inline-flex max-w-full items-center gap-1 ${dueTextClass(item, now)}`}>
                          <CalendarDays size={12} aria-hidden="true" className="shrink-0" />
                          <span className="min-w-0 break-words">
                            {formatDueDate(item.dueDate, now)}
                            {item.dueDone ? ' · done' : ''}
                          </span>
                        </span>
                      </>
                    ) : null}
                    {item.priority !== 'none' ? (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span
                          className={`inline-flex max-w-full items-center gap-1 ${priorityTextClass(item.priority)}`}
                        >
                          <Flag size={11} aria-hidden="true" className="shrink-0" />
                          {PRIORITY_LABELS[item.priority]}
                        </span>
                      </>
                    ) : null}
                    {showReason && item.reasons.length > 0 ? (
                      <>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="min-w-0 break-words text-ink-soft">
                          {item.reasons
                            .map((reason) => (reason === 'watching' ? 'Watching' : 'Mentioned'))
                            .join(', ')}
                        </span>
                      </>
                    ) : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {items.length > SECTION_LIMIT ? (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          className="mt-1 inline-flex h-11 items-center rounded-full px-3 text-[13px] font-bold text-ember-strong transition hover:bg-ember-soft"
        >
          {showAll ? 'Show less' : `Show ${hidden} more`}
        </button>
      ) : null}
    </>
  );
}

function InboxSection({
  id,
  title,
  description,
  count,
  icon,
  tone,
  className = '',
  children,
  compact = false,
}: {
  id: string;
  title: string;
  description: string;
  count: number;
  icon: React.ReactNode;
  tone: InboxTone;
  className?: string;
  children: React.ReactNode;
  compact?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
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
    <section
      aria-labelledby={`inbox-${id}`}
      className={`min-w-0 rounded-2xl border border-line bg-surface/80 shadow-card ${
        compact ? 'p-2.5' : `p-3 ${className}`
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`grid shrink-0 place-items-center rounded-xl ${toneClass} ${
            compact ? 'h-7 w-7' : 'h-8 w-8'
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id={`inbox-${id}`}>
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              aria-expanded={!collapsed}
              className={`flex min-h-11 w-full items-center gap-2 text-left font-bold text-ink ${
                compact ? 'text-[13.5px]' : 'text-[14px]'
              }`}
            >
              {collapsed ? (
                <ChevronRight size={16} aria-hidden="true" className="text-muted" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" className="text-muted" />
              )}
              <span className="min-w-0 flex-1 break-words text-left">{title}</span>
              <span className="rounded-full bg-ink/[0.07] px-2 py-0.5 text-[11px] font-bold text-ink-soft">
                {count}
              </span>
            </button>
          </h2>
          {!collapsed && !compact ? (
            <p className="mt-0.5 pl-6 text-[12px] leading-snug text-muted">{description}</p>
          ) : null}
        </div>
      </div>
      {!collapsed ? <div className={compact ? 'mt-1.5' : 'mt-1.5'}>{children}</div> : null}
    </section>
  );
}

function ActivityList({
  items,
  now,
  onJump,
  compact = false,
}: {
  items: InboxActivityItem[];
  now: Date;
  onJump: InboxViewProps['onJump'];
  compact?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  if (items.length === 0) {
    return (
      <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-3 text-[12.5px] leading-relaxed text-muted">
        No recent activity on your cards yet. Comments, moves, and edits will show up here.
      </p>
    );
  }
  const visible = showAll ? items : items.slice(0, SECTION_LIMIT);
  const hidden = items.length - visible.length;
  return (
    <>
      <div
        data-testid="inbox-activity-scroll"
        className={
          compact
            ? 'kando-scroll mt-2 max-h-[min(22rem,42vh)] overflow-y-auto overflow-x-hidden pr-1'
            : 'mt-2'
        }
      >
        <ol className={`grid gap-1.5 ${compact ? '' : 'md:grid-cols-2'}`}>
          {visible.map((item) => (
            <li key={`${item.boardId}-${item.cardId}-${item.id}`}>
              <button
                type="button"
                onClick={() => onJump(item.boardId, item.cardId)}
                aria-label={compact ? `Open inbox activity: ${item.cardTitle}` : undefined}
                className="flex w-full items-start gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-left transition hover:border-line-strong hover:bg-surface"
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-canvas text-ink-soft">
                  <MessageSquare size={13} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-left text-[12.5px] leading-snug text-ink-soft">
                    <span className="font-bold text-ink">{item.author}</span> {item.message}
                  </span>
                  <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-left text-[11px] font-semibold leading-snug text-muted">
                    <span className="min-w-0 break-words font-bold text-ink">{item.cardTitle}</span>
                    <span aria-hidden="true" className="shrink-0">·</span>
                    <span className="min-w-0 break-words">{item.boardTitle}</span>
                    <span aria-hidden="true" className="shrink-0">·</span>
                    <span className="shrink-0">{formatTimestamp(item.createdAt, now)}</span>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      {items.length > SECTION_LIMIT ? (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          className="mt-1 inline-flex h-11 items-center rounded-full px-3 text-[13px] font-bold text-ember-strong transition hover:bg-ember-soft"
        >
          {showAll ? 'Show less' : `Show ${hidden} more`}
        </button>
      ) : null}
    </>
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
  compact = false,
}: InboxViewProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const captureInputRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState<InboxFilter>('all');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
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
  const tabs: Array<{ id: InboxFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: totalItems },
    { id: 'assigned', label: 'Assigned', count: inbox.assigned.length },
    { id: 'due', label: 'Due', count: inbox.overdue.length + inbox.dueSoon.length },
    { id: 'mentions', label: 'Mentions', count: inbox.watching.length },
  ];
  const show = (section: 'assigned' | 'due' | 'mentions' | 'activity') =>
    filter === 'all' ||
    (filter === 'assigned' && section === 'assigned') ||
    (filter === 'due' && section === 'due') ||
    (filter === 'mentions' && section === 'mentions') ||
    (filter === 'assigned' && section === 'activity');

  const submitCapture = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = title.trim();
    if (!value || !activeBoard || !selectedListId) return;
    onCapture(value, activeBoard.id, selectedListId);
    setTitle('');
    setCaptured(value);
    captureInputRef.current?.focus();
  };

  if (compact) {
    return (
      <main
        data-testid="inbox-pane"
        className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-canvas"
      >
        <div className="relative z-20 flex-none border-b border-line bg-paper/95 px-3 py-2 backdrop-blur-md">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-ember-soft text-ember-strong">
                <InboxIcon size={15} aria-hidden="true" />
              </span>
              <h2 className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-ink">
                Inbox
              </h2>
              <span className="rounded-full bg-ink/[0.07] px-2 py-0.5 text-[13px] font-bold text-ink-soft">
                {totalItems}
              </span>
            </div>
            <span
              className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-muted"
              title="Only you can see this"
            >
              <Lock size={13} aria-hidden="true" />
              <span className="sr-only">Private to you</span>
            </span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-2.5">
          <aside
            aria-label="Inbox quick capture"
            className="shrink-0 rounded-2xl border border-line bg-surface p-2.5 shadow-card"
          >
            {readOnly ? (
              <p className="rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] leading-snug text-muted">
                View-only access. You cannot add cards here.
              </p>
            ) : boards.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] leading-snug text-muted">
                Create a board and list first to capture cards.
              </p>
            ) : (
              <form onSubmit={submitCapture} className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Card title</span>
                    <input
                      ref={captureInputRef}
                      value={title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        setCaptured(null);
                      }}
                      maxLength={140}
                      placeholder="Quick add a card…"
                      autoComplete="off"
                      className="h-9 w-full rounded-full border border-line bg-paper px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
                    />
                  </label>
                  <button
                    type="submit"
                    aria-label="Add to board"
                    disabled={!title.trim() || !selectedListId}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                  >
                    <Plus size={15} aria-hidden="true" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Inbox board</span>
                    <select
                      aria-label="Inbox board"
                      value={activeBoard?.id ?? ''}
                      onChange={(event) => {
                        const nextBoardId = event.target.value;
                        setBoardId(nextBoardId);
                        const nextBoard = boards.find((board) => board.id === nextBoardId);
                        setListId(nextBoard?.lists.find((list) => !list.archived)?.id ?? '');
                      }}
                      className="h-8 w-full rounded-full border border-line bg-paper px-2.5 text-[13px] font-bold text-ink transition focus:border-ember-strong"
                    >
                      {boards.map((board) => (
                        <option key={board.id} value={board.id}>
                          {board.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Inbox list</span>
                    <select
                      aria-label="Inbox list"
                      value={selectedListId}
                      onChange={(event) => setListId(event.target.value)}
                      disabled={activeLists.length === 0}
                      className="h-8 w-full rounded-full border border-line bg-paper px-2.5 text-[13px] font-bold text-ink transition focus:border-ember-strong disabled:opacity-50"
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
              </form>
            )}
            {captured ? (
              <p role="status" className="mt-1.5 text-[13px] font-semibold text-fern">
                Added “{captured}”. Keep typing to add another.
              </p>
            ) : null}
          </aside>

          <div
            role="tablist"
            aria-label="Inbox filters"
            className="flex shrink-0 flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1"
          >
            {tabs.map((tab) => {
              const selected = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[13px] font-bold transition ${
                    selected
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[13px] leading-none ${
                      selected ? 'bg-paper/20 text-paper' : 'bg-ink/[0.07] text-ink-soft'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            data-testid="inbox-content"
            className="kando-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto overflow-x-hidden pr-0.5"
          >
          {totalItems === 0 ? (
            <div className="rounded-2xl border border-dashed border-line-strong bg-surface/70 px-4 py-6 text-center shadow-card">
              <div className="mx-auto grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ember-strong">
                <InboxIcon size={19} aria-hidden="true" />
              </div>
              <h3 className="mt-2 font-display text-[18px] font-semibold tracking-[-0.02em] text-ink">
                Inbox zero
              </h3>
              <p className="mt-1 text-[13px] leading-snug text-muted">
                Nothing needs you yet. Add a card or assign yourself on a board.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {show('assigned') ? (
                <InboxSection
                  compact
                  id="assigned"
                  title="Assigned to you"
                  description=""
                  count={inbox.assigned.length}
                  icon={<UserRound size={15} aria-hidden="true" />}
                  tone="assigned"
                >
                  {inbox.assigned.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] leading-snug text-muted">
                      No cards assigned to {displayName} yet.
                    </p>
                  ) : (
                    <InboxRows compact items={inbox.assigned} now={now} onJump={onJump} />
                  )}
                </InboxSection>
              ) : null}

              {show('due') ? (
                <>
                  <InboxSection
                    compact
                    id="overdue"
                    title="Overdue"
                    description=""
                    count={inbox.overdue.length}
                    icon={<AlarmClock size={15} aria-hidden="true" />}
                    tone="overdue"
                  >
                    {inbox.overdue.length === 0 ? (
                      <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] text-muted">
                        Nothing is overdue.
                      </p>
                    ) : (
                      <InboxRows compact items={inbox.overdue} now={now} onJump={onJump} />
                    )}
                  </InboxSection>
                  <InboxSection
                    compact
                    id="due-soon"
                    title="Due in the next 3 days"
                    description=""
                    count={inbox.dueSoon.length}
                    icon={<CalendarClock size={15} aria-hidden="true" />}
                    tone="soon"
                  >
                    {inbox.dueSoon.length === 0 ? (
                      <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] text-muted">
                        Nothing due in the next three days.
                      </p>
                    ) : (
                      <InboxRows compact items={inbox.dueSoon} now={now} onJump={onJump} />
                    )}
                  </InboxSection>
                </>
              ) : null}

              {show('mentions') ? (
                <InboxSection
                  compact
                  id="watching"
                  title="Watching & mentions"
                  description=""
                  count={inbox.watching.length}
                  icon={<Eye size={15} aria-hidden="true" />}
                  tone="watching"
                >
                  {inbox.watching.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-2.5 py-2 text-[13px] leading-snug text-muted">
                      Nothing here yet.
                    </p>
                  ) : (
                    <InboxRows
                      compact
                      items={inbox.watching}
                      now={now}
                      onJump={onJump}
                      showReason
                    />
                  )}
                </InboxSection>
              ) : null}

              {show('activity') ? (
                <InboxSection
                  compact
                  id="activity"
                  title="Recent activity on your cards"
                  description=""
                  count={inbox.activity.length}
                  icon={<MessageSquare size={15} aria-hidden="true" />}
                  tone="activity"
                >
                  <ActivityList compact items={inbox.activity} now={now} onJump={onJump} />
                </InboxSection>
              ) : null}
            </div>
          )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main
      data-testid="inbox-view"
      className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-8"
    >
      <div className="mx-auto w-full max-w-[1320px] px-4 pt-3 sm:px-6 sm:pt-5 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="inline-flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              {activeWorkspace.name}
              <span className="hidden h-1 w-1 rounded-full bg-ink/25 sm:inline-block" aria-hidden="true" />
              <span className="hidden items-center gap-1 text-muted sm:inline-flex">
                <Lock size={11} aria-hidden="true" />
                Only you can see this
              </span>
            </p>
            <h1 className="mt-0.5 font-display text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-1 sm:text-[36px]">
              Inbox
            </h1>
            <p className="mt-1.5 hidden max-w-[680px] text-[13.5px] leading-snug text-ink-soft sm:block">
              Cards assigned to you, due dates, mentions, and recent activity on your cards.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="hidden h-11 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-bold text-ink transition hover:bg-canvas sm:inline-flex sm:h-9"
          >
            <CalendarDays size={15} aria-hidden="true" />
            Open planner
          </button>
        </div>

        <aside
          aria-label="Inbox quick capture"
          className="mt-3 rounded-2xl border border-line bg-surface p-3 shadow-card sm:mt-4"
        >
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-2">
            <div className="flex items-center gap-2">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink text-paper">
                <Plus size={16} aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[14px] font-bold text-ink">Quick capture</h2>
                <p className="hidden text-[12px] text-muted sm:block">Add a card to any list in this workspace.</p>
              </div>
            </div>
            {readOnly ? (
              <p className="rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-2 text-[12.5px] text-muted">
                You have view-only access, so you cannot add cards here.
              </p>
            ) : boards.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-2 text-[12.5px] text-muted">
                Create a board and a list first. Then you can capture cards here.
              </p>
            ) : (
              <form
                onSubmit={submitCapture}
                className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 sm:flex sm:flex-1 sm:flex-wrap"
              >
                <label className="col-span-3 min-w-0 sm:min-w-[180px] sm:flex-1 sm:basis-auto">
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
                    className="h-11 w-full rounded-2xl border border-line bg-paper px-3 text-[14px] font-semibold text-ink transition focus:border-ember-strong sm:h-9 sm:px-3.5 sm:rounded-full"
                  />
                </label>
                <label className="min-w-0 flex-1 sm:flex-none">
                  <span className="sr-only">Inbox board</span>
                  <select
                    aria-label="Inbox board"
                    value={activeBoard?.id ?? ''}
                    onChange={(event) => {
                      const nextBoardId = event.target.value;
                      setBoardId(nextBoardId);
                      const nextBoard = boards.find((board) => board.id === nextBoardId);
                      setListId(nextBoard?.lists.find((list) => !list.archived)?.id ?? '');
                    }}
                    className="h-11 w-full rounded-2xl border border-line bg-paper px-2 text-[13px] font-bold text-ink transition focus:border-ember-strong sm:h-9 sm:max-w-[180px] sm:rounded-full sm:px-3 sm:text-[12.5px]"
                  >
                    {boards.map((board) => (
                      <option key={board.id} value={board.id}>
                        {board.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 flex-1 sm:flex-none">
                  <span className="sr-only">Inbox list</span>
                  <select
                    aria-label="Inbox list"
                    value={selectedListId}
                    onChange={(event) => setListId(event.target.value)}
                    disabled={activeLists.length === 0}
                    className="h-11 w-full rounded-2xl border border-line bg-paper px-2 text-[13px] font-bold text-ink transition focus:border-ember-strong disabled:opacity-50 sm:h-9 sm:max-w-[160px] sm:rounded-full sm:px-3 sm:text-[12.5px]"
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
                <button
                  type="submit"
                  aria-label="Add to board"
                  disabled={!title.trim() || !selectedListId}
                  className="inline-flex h-11 w-auto shrink-0 items-center justify-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40 sm:h-9 sm:w-auto sm:px-4"
                >
                  <Plus size={14} aria-hidden="true" />
                  <span className="sm:hidden">Add</span>
                  <span className="hidden sm:inline">Add to board</span>
                </button>
              </form>
            )}
          </div>
          {captured ? (
            <p role="status" className="mt-2 text-[12px] font-semibold text-fern">
              Added “{captured}” to {activeBoard?.title}. Keep typing to add another.
            </p>
          ) : null}
        </aside>

        <div className="mt-3 md:mt-4">
          <div className="mb-2 flex items-center gap-2 md:hidden">
            <MobileFilterButton
              label="Filter inbox"
              activeCount={filter === 'all' ? 0 : 1}
              expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12px] font-bold text-muted">
              <Lock size={12} aria-hidden="true" />
              Private
            </span>
          </div>
          <MobileChipsRow
            items={
              filter === 'all'
                ? []
                : [
                    {
                      key: filter,
                      label: tabs.find((tab) => tab.id === filter)?.label ?? filter,
                      onRemove: () => setFilter('all'),
                    },
                  ]
            }
          />
          <div className="hidden flex-wrap items-center justify-between gap-3 md:flex">
          <div
            role="tablist"
            aria-label="Inbox filters"
            className="flex flex-wrap items-center gap-1 rounded-full border border-line bg-surface p-1"
          >
            {tabs.map((tab) => {
              const selected = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold transition ${
                    selected
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10.5px] leading-none ${
                      selected ? 'bg-paper/20 text-paper' : 'bg-ink/[0.07] text-ink-soft'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11.5px] font-bold text-muted">
            <Lock size={12} aria-hidden="true" />
            Private to you
          </span>
          </div>
        </div>

        {totalItems === 0 ? (
          <div className="mt-3 rounded-[24px] border border-dashed border-line-strong bg-surface/70 px-6 py-8 text-center shadow-card sm:mt-4">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-ember-strong">
              <InboxIcon size={22} aria-hidden="true" />
            </div>
            <h2 className="mt-3 font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">
              Inbox zero. Nothing needs you yet.
            </h2>
            <p className="mx-auto mt-1.5 max-w-[420px] text-sm leading-relaxed text-muted">
              Add a card to get started, or assign yourself on a board and it will appear here.
            </p>
          </div>
        ) : (
          <div className="mt-3 grid items-start gap-3 sm:mt-4 sm:gap-4 lg:grid-cols-2">
            {show('assigned') ? (
              <InboxSection
                id="assigned"
                title="Assigned to you"
                description={`Cards assigned to ${displayName} on boards in this workspace.`}
                count={inbox.assigned.length}
                icon={<UserRound size={16} aria-hidden="true" />}
                tone="assigned"
              >
                {inbox.assigned.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-3 text-[12.5px] leading-relaxed text-muted">
                    No cards are assigned to {displayName} yet. Assign a card on a board, or add one
                    with quick capture above.
                  </p>
                ) : (
                  <InboxRows items={inbox.assigned} now={now} onJump={onJump} />
                )}
              </InboxSection>
            ) : null}

            {show('due') ? (
              <div className="min-w-0 space-y-4">
                <InboxSection
                  id="overdue"
                  title="Overdue"
                  description="Past the due date and not marked done."
                  count={inbox.overdue.length}
                  icon={<AlarmClock size={16} aria-hidden="true" />}
                  tone="overdue"
                >
                  {inbox.overdue.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-3 text-[12.5px] text-muted">
                      Nothing is overdue. Nicely done.
                    </p>
                  ) : (
                    <InboxRows items={inbox.overdue} now={now} onJump={onJump} />
                  )}
                </InboxSection>
                <InboxSection
                  id="due-soon"
                  title="Due in the next 3 days"
                  description="Today through three days from now, not marked done."
                  count={inbox.dueSoon.length}
                  icon={<CalendarClock size={16} aria-hidden="true" />}
                  tone="soon"
                >
                  {inbox.dueSoon.length === 0 ? (
                    <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-3 text-[12.5px] text-muted">
                      Nothing is due in the next three days.
                    </p>
                  ) : (
                    <InboxRows items={inbox.dueSoon} now={now} onJump={onJump} />
                  )}
                </InboxSection>
              </div>
            ) : null}

            {show('mentions') ? (
              <InboxSection
                id="watching"
                title="Watching & mentions"
                description="Cards you watch, or where a comment mentions you with @name."
                count={inbox.watching.length}
                icon={<Eye size={16} aria-hidden="true" />}
                tone="watching"
              >
                {inbox.watching.length === 0 ? (
                  <p className="mt-2 rounded-xl border border-dashed border-line bg-canvas/40 px-3 py-3 text-[12.5px] leading-relaxed text-muted">
                    Nothing here yet. Watch a card to follow its changes, or ask a teammate to mention
                    you with @yourname.
                  </p>
                ) : (
                  <InboxRows items={inbox.watching} now={now} onJump={onJump} showReason />
                )}
              </InboxSection>
            ) : null}

            {show('activity') ? (
              <InboxSection
                id="activity"
                title="Recent activity on your cards"
                description="The latest moves, edits, and comments on cards assigned to you."
                count={inbox.activity.length}
                icon={<MessageSquare size={16} aria-hidden="true" />}
                tone="activity"
                className="lg:col-span-2"
              >
                <ActivityList items={inbox.activity} now={now} onJump={onJump} />
              </InboxSection>
            ) : null}
          </div>
        )}
      </div>
      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Filter inbox"
          footer={
            <MobileSheetFooter
              onReset={() => setFilter('all')}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="grid gap-2" role="group" aria-label="Inbox filter options">
            {tabs.map((tab) => {
              const selected = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setFilter(tab.id)}
                  className={`flex h-12 w-full items-center justify-between gap-3 rounded-2xl border px-4 text-[14px] font-bold transition ${
                    selected ? 'border-ink bg-ink text-paper' : 'border-line bg-surface text-ink'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[13px] leading-5 ${
                      selected ? 'bg-paper/20 text-paper' : 'bg-ink/[0.08] text-ink-soft'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        </MobileSheet>
      ) : null}
    </main>
  );
}
