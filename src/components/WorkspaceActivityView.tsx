import { useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  Archive,
  ArrowRightLeft,
  Check,
  LayoutGrid,
  MessageSquare,
  Plus,
  User,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { KandoState } from '../types';
import { MobileChipsRow, MobileFilterButton, MobileSheet, MobileSheetFooter } from './MobileSheet';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import {
  ACTIVITY_CATEGORY_LABELS,
  activityBoardOptions,
  activityMemberOptions,
  buildWorkspaceActivity,
  type WorkspaceActivityCategory,
  type WorkspaceActivityEvent,
} from '../lib/workspaceActivity';

interface WorkspaceActivityViewProps {
  workspace: KandoState;
  now: Date;
  onJump: (boardId: string, cardId: string) => void;
}

const CATEGORY_STYLES: Record<
  WorkspaceActivityCategory,
  { icon: LucideIcon; iconWrap: string; badge: string }
> = {
  created: {
    icon: Plus,
    iconWrap: 'bg-[#E7F3EC] text-[#256449]',
    badge: 'bg-[#E7F3EC] text-[#256449]',
  },
  moved: {
    icon: ArrowRightLeft,
    iconWrap: 'bg-[#E8F0FA] text-[#2F5D8A]',
    badge: 'bg-[#E8F0FA] text-[#2F5D8A]',
  },
  completed: {
    icon: Check,
    iconWrap: 'bg-[#DFF1E7] text-[#1F6B4A]',
    badge: 'bg-[#DFF1E7] text-[#1F6B4A]',
  },
  archived: {
    icon: Archive,
    iconWrap: 'bg-canvas text-ink-soft',
    badge: 'border border-line bg-canvas text-ink-soft',
  },
  comment: {
    icon: MessageSquare,
    iconWrap: 'bg-[#FBF0D2] text-[#71500A]',
    badge: 'bg-[#FBF0D2] text-[#71500A]',
  },
  automation: {
    icon: Zap,
    iconWrap: 'bg-ember-soft text-ember-strong',
    badge: 'bg-ember-soft text-ember-strong',
  },
  other: {
    icon: Activity,
    iconWrap: 'bg-canvas text-ink-soft',
    badge: 'bg-canvas text-ink-soft',
  },
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function localDayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function localDayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function dayHeading(key: string, now: Date): string {
  if (key === 'unknown') return 'Unknown date';
  const [year, month, day] = key.split('-').map(Number);
  if (!year || !month || !day) return 'Unknown date';
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const start = date.getTime();
  if (start === localDayStart(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (start === yesterday.getTime()) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mt-6 rounded-[28px] border border-dashed border-ink/15 bg-surface/70 px-6 py-12 text-center shadow-card">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-muted">
        {icon}
      </div>
      <h2 className="mt-3 font-display text-[24px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
        {title}
      </h2>
      <p className="mx-auto mt-1.5 max-w-[420px] text-sm leading-relaxed text-muted">
        {description}
      </p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

function ActivityRow({
  event,
  now,
  onJump,
}: {
  event: WorkspaceActivityEvent;
  now: Date;
  onJump: (boardId: string, cardId: string) => void;
}) {
  const style = CATEGORY_STYLES[event.category] ?? CATEGORY_STYLES.other;
  const Icon = style.icon;
  const label = ACTIVITY_CATEGORY_LABELS[event.category] ?? 'Update';
  const timeLabel = formatTimestamp(event.createdAt, now);
  const fullTime = formatFullTimestamp(event.createdAt);
  const automationAuthor = event.author.trim().toLowerCase() === 'automation';

  return (
    <li>
      <article className="flex gap-3 rounded-[20px] border border-ink/[0.08] bg-surface p-3.5 shadow-card sm:gap-3.5 sm:p-4">
        <span
          className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${style.iconWrap}`}
          aria-hidden="true"
        >
          <Icon size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={`inline-flex h-6 items-center rounded-full px-2.5 text-[10.5px] font-bold uppercase tracking-[0.08em] ${style.badge}`}
            >
              {label}
            </span>
            <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-[11.5px] font-bold text-ink-soft">
              {automationAuthor ? (
                <Zap size={11} aria-hidden="true" className="shrink-0" />
              ) : (
                <User size={11} aria-hidden="true" className="shrink-0" />
              )}
              <span className="min-w-0 break-words">{event.author}</span>
            </span>
            <time
              dateTime={event.createdAt}
              title={fullTime}
              className="ml-auto shrink-0 text-[11px] font-semibold text-muted"
            >
              {timeLabel || fullTime}
            </time>
          </div>

          <div className="mt-2">
            {event.cardId ? (
              <button
                type="button"
                onClick={() => onJump(event.boardId, event.cardId as string)}
                aria-label={`Open card ${event.cardTitle}`}
                title={`Open card: ${event.cardTitle}`}
                className="min-h-11 max-w-full break-words py-1 text-left text-[13.5px] font-bold leading-snug text-ink underline-offset-2 transition hover:text-ember-strong hover:underline focus-visible:text-ember-strong focus-visible:underline"
              >
                {event.cardTitle}
              </button>
            ) : (
              <span className="block break-words text-[13.5px] font-bold leading-snug text-ink">
                {event.cardTitle}
              </span>
            )}
            <p className="mt-1 break-words text-[12.5px] leading-relaxed text-ink-soft">
              {event.message}
            </p>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-full border border-line bg-canvas/70 px-2.5 py-0.5 text-left text-[11px] font-semibold leading-snug text-ink-soft">
              <LayoutGrid size={11} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 break-words">{event.boardTitle}</span>
            </span>
          </div>
        </div>
      </article>
    </li>
  );
}

export function WorkspaceActivityView({ workspace, now, onJump }: WorkspaceActivityViewProps) {
  const [boardFilter, setBoardFilter] = useState('all');
  const [memberFilter, setMemberFilter] = useState('all');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const activeWorkspace =
    workspace.workspaces.find((item) => item.id === workspace.activeWorkspaceId) ??
    workspace.workspaces[0];
  const workspaceName = activeWorkspace?.name ?? 'Workspace';

  const boardOptions = useMemo(() => activityBoardOptions(workspace), [workspace]);
  const memberOptions = useMemo(() => activityMemberOptions(workspace), [workspace]);

  const effectiveBoardFilter = boardOptions.some((board) => board.id === boardFilter)
    ? boardFilter
    : 'all';
  const effectiveMemberFilter =
    memberFilter !== 'all' && memberOptions.includes(memberFilter) ? memberFilter : 'all';
  const filtersActive = effectiveBoardFilter !== 'all' || effectiveMemberFilter !== 'all';

  const events = useMemo(
    () =>
      buildWorkspaceActivity(workspace, {
        boardId: effectiveBoardFilter,
        member: effectiveMemberFilter,
        limit: 200,
      }),
    [workspace, effectiveBoardFilter, effectiveMemberFilter],
  );
  const hasAnyEvents = useMemo(
    () => (events.length > 0 ? true : buildWorkspaceActivity(workspace, { limit: 1 }).length > 0),
    [workspace, events.length],
  );
  const hasBoards = boardOptions.length > 0;

  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<
      string,
      { key: string; label: string; events: WorkspaceActivityEvent[] }
    >();
    for (const event of events) {
      const key = localDayKey(event.createdAt);
      let group = map.get(key);
      if (!group) {
        group = { key, label: dayHeading(key, now), events: [] };
        map.set(key, group);
        order.push(key);
      }
      group.events.push(event);
    }
    return order.map((key) => map.get(key)).filter((group): group is NonNullable<typeof group> => Boolean(group));
  }, [events, now]);

  const clearFilters = () => {
    setBoardFilter('all');
    setMemberFilter('all');
  };

  return (
    <main className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-0">
      <div className="mx-auto w-full max-w-[1000px] px-4 pb-6 pt-4 sm:px-6 sm:py-8 lg:px-8">
        <header>
          <p className="inline-flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
            Workspace
            <span className="mx-0.5 h-1 w-1 rounded-full bg-ink/25" aria-hidden="true" />
            <span className="text-muted">{workspaceName}</span>
          </p>
          <h1 className="mt-1.5 font-display text-[30px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-2 sm:text-[44px]">
            Activity
          </h1>
          <p className="mt-1.5 hidden max-w-[620px] text-sm leading-relaxed text-ink-soft sm:block sm:mt-2">
            Newest events across every board: created, moved, completed, archived, comments and
            automation runs. Click a card title to jump to it.
          </p>
        </header>

        <section aria-label="Activity filters" className="mt-3 md:mt-5">
          <div className="flex items-center justify-between gap-2 md:hidden">
            <MobileFilterButton
              label="Filter activity"
              activeCount={(effectiveBoardFilter !== 'all' ? 1 : 0) + (effectiveMemberFilter !== 'all' ? 1 : 0)}
              expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            />
            <p role="status" aria-live="polite" className="text-[13px] font-semibold text-muted">
              {events.length} {events.length === 1 ? 'event' : 'events'}
              {filtersActive ? ' · filtered' : ''}
            </p>
          </div>
          <div className="-mx-4">
            <MobileChipsRow
              items={[
                ...(effectiveBoardFilter !== 'all'
                  ? [{
                      key: 'board',
                      label: boardOptions.find((board) => board.id === effectiveBoardFilter)?.title ?? 'Board',
                      onRemove: () => setBoardFilter('all'),
                    }]
                  : []),
                ...(effectiveMemberFilter !== 'all'
                  ? [{
                      key: 'member',
                      label: effectiveMemberFilter,
                      onRemove: () => setMemberFilter('all'),
                    }]
                  : []),
              ]}
            />
          </div>
          <div className="hidden flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center md:flex">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 items-center gap-2 rounded-full border border-line bg-surface/80 py-1.5 pl-3 pr-2 text-[12px] font-bold text-ink-soft transition focus-within:border-ink/30">
              <LayoutGrid size={14} aria-hidden="true" className="shrink-0" />
              <span className="sr-only">Board filter</span>
              <select
                aria-label="Filter by board"
                value={effectiveBoardFilter}
                onChange={(event) => setBoardFilter(event.target.value)}
                className="h-7 min-w-0 max-w-[168px] rounded-full bg-transparent pr-1 text-[12.5px] font-bold text-ink outline-none sm:max-w-[220px]"
              >
                <option value="all">All boards</option>
                {boardOptions.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 items-center gap-2 rounded-full border border-line bg-surface/80 py-1.5 pl-3 pr-2 text-[12px] font-bold text-ink-soft transition focus-within:border-ink/30">
              <User size={14} aria-hidden="true" className="shrink-0" />
              <span className="sr-only">Member filter</span>
              <select
                aria-label="Filter by member"
                value={effectiveMemberFilter}
                onChange={(event) => setMemberFilter(event.target.value)}
                className="h-7 min-w-0 max-w-[150px] rounded-full bg-transparent pr-1 text-[12.5px] font-bold text-ink outline-none sm:max-w-[190px]"
              >
                <option value="all">All members</option>
                {memberOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            {filtersActive ? (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-strong"
              >
                <X size={13} aria-hidden="true" />
                Clear filters
              </button>
            ) : null}
          </div>
          <p
            role="status"
            aria-live="polite"
            className="text-[12px] font-semibold text-muted sm:ml-auto"
          >
            {events.length} {events.length === 1 ? 'event' : 'events'}
            {filtersActive ? ' · filtered' : ''}
          </p>
          </div>
        </section>

        {!hasBoards ? (
          <EmptyState
            icon={<LayoutGrid size={22} aria-hidden="true" />}
            title="No boards in this workspace yet"
            description="Create a board to see workspace activity here."
          />
        ) : !hasAnyEvents ? (
          <EmptyState
            icon={<Activity size={22} aria-hidden="true" />}
            title="No activity yet"
            description="Create, move, or complete cards to see events here."
          />
        ) : events.length === 0 ? (
          <EmptyState
            icon={<Activity size={22} aria-hidden="true" />}
            title="No activity matches these filters."
            description="Try another board or member, or clear the filters to see every event."
            action={
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2c3630] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember-strong"
              >
                <X size={14} aria-hidden="true" />
                Clear filters
              </button>
            }
          />
        ) : (
          <div className="mt-6 space-y-7">
            {groups.map((group) => (
              <section key={group.key} aria-labelledby={`activity-day-${group.key}`}>
                <div className="flex items-center gap-2.5">
                  <h2
                    id={`activity-day-${group.key}`}
                    className="text-[12px] font-bold uppercase tracking-[0.14em] text-muted"
                  >
                    {group.label}
                  </h2>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <span className="rounded-full border border-line bg-surface/70 px-2 py-0.5 text-[11px] font-bold text-ink-soft">
                    {group.events.length}
                  </span>
                </div>
                <ol className="mt-2.5 space-y-2">
                  {group.events.map((event) => (
                    <ActivityRow key={event.id} event={event} now={now} onJump={onJump} />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>
      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Filter activity"
          footer={
            <MobileSheetFooter
              onReset={clearFilters}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-4">
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Board</span>
              <select
                aria-label="Filter by board phone"
                value={effectiveBoardFilter}
                onChange={(event) => setBoardFilter(event.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                <option value="all">All boards</option>
                {boardOptions.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Member</span>
              <select
                aria-label="Filter by member phone"
                value={effectiveMemberFilter}
                onChange={(event) => setMemberFilter(event.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                <option value="all">All members</option>
                {memberOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </MobileSheet>
      ) : null}
    </main>
  );
}
