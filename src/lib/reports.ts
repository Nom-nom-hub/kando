import type { Board, BoardList, Card, KandoState, Member } from '../types';
import { getActiveCards, isCardCompleted } from './completion';
import { csvEscape } from './csv';
import { daysUntil, parseISODate, shiftISODate, toISODate } from './date';

export type ReportRange = 7 | 30 | 90 | 0;

export interface ReportsOptions {
  /** Board id inside the active workspace, or 'all'. */
  boardId?: string | 'all';
  range?: ReportRange;
  now?: Date;
}

export interface WeeklyTrendPoint {
  weekStart: string;
  label: string;
  completed: number;
  created: number;
}

export interface BoardCompletionRow {
  boardId: string;
  title: string;
  total: number;
  open: number;
  completed: number;
  completionPercent: number;
  trackedMinutes: number;
}

export interface ReportMemberWorkload {
  memberId: string | null;
  name: string;
  color: string;
  initials: string;
  total: number;
  open: number;
  completed: number;
  overdue: number;
  trackedMinutes: number;
}

export interface ReportOverdueCard {
  boardId: string;
  boardTitle: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  dueDate: string;
  daysOverdue: number;
}

export interface ReportDuration {
  averageDays: number | null;
  sampleCount: number;
}

export interface BurndownDay {
  date: string;
  label: string;
  open: number;
}

export interface ReportBurndown {
  days: BurndownDay[];
  note: string;
  hasHistory: boolean;
}

export interface ReportsData {
  generatedAt: string;
  range: ReportRange;
  rangeLabel: string;
  boardId: string | 'all';
  boardName: string;
  boardCompletion: BoardCompletionRow[];
  timeByBoard: Array<{ boardId: string; title: string; trackedMinutes: number }>;
  weekly: WeeklyTrendPoint[];
  totals: { completed: number; created: number };
  overdue: ReportOverdueCard[];
  workload: ReportMemberWorkload[];
  cycleTime: ReportDuration;
  leadTime: ReportDuration;
  burndown: ReportBurndown;
  hasTrendActivity: boolean;
  cardCount: number;
}

export const REPORT_RANGES: Array<{ value: ReportRange; label: string }> = [
  { value: 7, label: 'Last 7 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
  { value: 0, label: 'All time' },
];

export const BURNDOWN_NOTE =
  'Open cards at the end of each day, replayed from card history: a card adds one when it is created and subtracts one when it is completed, archived, or reopened again. Only cards that still exist on the selected boards are counted.';

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function endOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 23, 59, 59, 999);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function weekMonday(date: Date): Date {
  const day = date.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  return addDays(startOfDay(date), offset);
}

function civilDay(iso: string): number | null {
  const date = parseISODate(iso);
  if (!date) return null;
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function formatDay(iso: string): string {
  const date = parseISODate(iso);
  if (!date) return iso;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function trackedMinutesOf(card: Card, now: Date): number {
  const base = card.time?.trackedMinutes ?? 0;
  const started = card.time?.timerStartedAt ? Date.parse(card.time.timerStartedAt) : NaN;
  if (Number.isFinite(started) && now.getTime() > started) {
    return base + Math.round((now.getTime() - started) / 60_000);
  }
  return base;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

interface CompletionEvent {
  boardId: string;
  cardId: string;
  cardTitle: string;
  at: string;
}

function listOfCard(board: Board, cardId: string): BoardList | null {
  for (const list of board.lists) {
    if (list.cards.some((card) => card.id === cardId)) return list;
  }
  return null;
}

function doneListTitles(board: Board): Set<string> {
  const titles = new Set<string>();
  for (const list of board.lists) {
    if (list.isDoneList || /done|complete|finished/i.test(list.title)) {
      titles.add(list.title.toLowerCase());
    }
  }
  return titles;
}

/**
 * Collects completion moments from card activity. Newer data logs an explicit
 * "completed" entry; older data falls back to "moved" entries into a Done list.
 * Cards that sit in a Done list with no matching entry use their update time.
 */
function collectCompletionEvents(board: Board): CompletionEvent[] {
  const events: CompletionEvent[] = [];
  const doneTitles = doneListTitles(board);
  for (const list of board.lists) {
    for (const card of list.cards) {
      const explicit = card.activity.filter((entry) => entry.type === 'completed');
      if (explicit.length > 0) {
        for (const entry of explicit) {
          events.push({ boardId: board.id, cardId: card.id, cardTitle: card.title, at: entry.createdAt });
        }
        continue;
      }
      const moves = card.activity.filter((entry) => {
        if (entry.type !== 'moved') return false;
        const match = /to “([^”]+)”/.exec(entry.message);
        return Boolean(match && doneTitles.has(match[1].trim().toLowerCase()));
      });
      if (moves.length > 0) {
        for (const entry of moves) {
          events.push({ boardId: board.id, cardId: card.id, cardTitle: card.title, at: entry.createdAt });
        }
        continue;
      }
      const isDone = (list.isDoneList && !list.archived) || (!board.lists.some((item) => item.isDoneList && !item.archived) && card.subtaskDone);
      if (isDone) {
        events.push({
          boardId: board.id,
          cardId: card.id,
          cardTitle: card.title,
          at: card.updatedAt || card.createdAt,
        });
      }
    }
  }
  return events;
}

function buildWeeklyBuckets(
  now: Date,
  createdEvents: Array<{ at: string }>,
  completedEvents: CompletionEvent[],
  windowStart: Date | null,
): WeeklyTrendPoint[] {
  const currentWeek = weekMonday(now);
  let firstWeek: Date;
  if (windowStart) {
    firstWeek = weekMonday(windowStart);
  } else {
    const stamps = [...createdEvents.map((item) => item.at), ...completedEvents.map((item) => item.at)]
      .map((at) => Date.parse(at))
      .filter((time) => Number.isFinite(time) && time <= endOfDay(now).getTime());
    if (stamps.length > 0) {
      firstWeek = weekMonday(new Date(Math.min(...stamps)));
      const oldest = addDays(currentWeek, -51 * 7);
      if (firstWeek < oldest) firstWeek = oldest;
    } else {
      firstWeek = currentWeek;
    }
  }
  if (firstWeek > currentWeek) firstWeek = currentWeek;

  const buckets: WeeklyTrendPoint[] = [];
  const index = new Map<string, WeeklyTrendPoint>();
  const cursor = new Date(firstWeek);
  while (cursor.getTime() <= currentWeek.getTime() && buckets.length < 53) {
    const weekStart = toISODate(cursor);
    const point: WeeklyTrendPoint = {
      weekStart,
      label: cursor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      completed: 0,
      created: 0,
    };
    buckets.push(point);
    index.set(weekStart, point);
    cursor.setDate(cursor.getDate() + 7);
  }
  for (const item of createdEvents) {
    const time = Date.parse(item.at);
    if (!Number.isFinite(time)) continue;
    const bucket = index.get(toISODate(weekMonday(new Date(time))));
    if (bucket) bucket.created += 1;
  }
  for (const item of completedEvents) {
    const time = Date.parse(item.at);
    if (!Number.isFinite(time)) continue;
    const bucket = index.get(toISODate(weekMonday(new Date(time))));
    if (bucket) bucket.completed += 1;
  }
  return buckets;
}

function computeBurndown(boards: Board[], now: Date): ReportBurndown {
  const deltas = new Map<string, number>();
  let cardCount = 0;
  const addDelta = (iso: string, delta: number) => {
    const time = Date.parse(iso);
    if (!Number.isFinite(time)) return;
    const key = toISODate(new Date(time));
    deltas.set(key, (deltas.get(key) ?? 0) + delta);
  };

  for (const board of boards) {
    const doneTitles = doneListTitles(board);
    const hasDone = board.lists.some((list) => !list.archived && list.isDoneList);
    for (const list of board.lists) {
      for (const card of list.cards) {
        cardCount += 1;
        let open = false;
        addDelta(card.createdAt, 1);
        open = true;

        const stream = card.activity
          .filter((entry) => entry.type !== 'created')
          .map((entry) => ({ at: entry.createdAt, type: entry.type, message: entry.message }))
          .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

        const hasCompletedEntry = stream.some((entry) => entry.type === 'completed');
        const hasReopenedEntry = stream.some((entry) => entry.type === 'reopened');
        if (!hasCompletedEntry) {
          const movedIntoDone = stream.filter((entry) => {
            if (entry.type !== 'moved') return false;
            const match = /to “([^”]+)”/.exec(entry.message);
            return Boolean(match && doneTitles.has(match[1].trim().toLowerCase()));
          });
          if (movedIntoDone.length > 0 && !hasReopenedEntry) {
            for (const entry of movedIntoDone) stream.push({ ...entry, type: 'completed' });
          } else {
            const isDone = (list.isDoneList && !list.archived) || (!hasDone && card.subtaskDone);
            if (isDone) {
              stream.push({
                at: card.updatedAt || card.createdAt,
                type: 'completed',
                message: 'completed',
              });
            }
          }
        }
        stream.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

        for (const entry of stream) {
          if (entry.type === 'completed') {
            if (open) {
              addDelta(entry.at, -1);
              open = false;
            }
          } else if (entry.type === 'reopened') {
            if (!open) {
              addDelta(entry.at, 1);
              open = true;
            }
          } else if (entry.type === 'archive') {
            if (/restor/i.test(entry.message)) {
              if (!open) {
                addDelta(entry.at, 1);
                open = true;
              }
            } else if (/archiv/i.test(entry.message)) {
              if (open) {
                addDelta(entry.at, -1);
                open = false;
              }
            }
          }
        }
        if (card.archived && card.archivedAt) {
          const hasArchiveEntry = stream.some((entry) => entry.type === 'archive');
          if (!hasArchiveEntry && open) {
            addDelta(card.archivedAt, -1);
            open = false;
          }
        }
      }
    }
  }

  const keys = Array.from(deltas.keys()).sort();
  const days: BurndownDay[] = [];
  for (let offset = 13; offset >= 0; offset -= 1) {
    const day = addDays(now, -offset);
    const date = toISODate(day);
    let total = 0;
    for (const key of keys) {
      if (key <= date) total += deltas.get(key) ?? 0;
      else break;
    }
    days.push({ date, label: formatDay(date), open: Math.max(0, total) });
  }
  return {
    days,
    note: BURNDOWN_NOTE,
    hasHistory: cardCount > 0,
  };
}

/** Builds every report table, trend, average and burndown for the workspace. */
export function buildReports(state: KandoState, options: ReportsOptions = {}): ReportsData {
  const now = options.now ?? new Date();
  const range: ReportRange = options.range ?? 30;
  const boardId = options.boardId ?? 'all';
  const workspace =
    state.workspaces.find((item) => item.id === state.activeWorkspaceId) ?? state.workspaces[0];
  const workspaceBoards = state.boards.filter(
    (board) => !board.archived && (!workspace || board.workspaceId === workspace.id),
  );
  const selectedBoards =
    boardId === 'all' ? workspaceBoards : workspaceBoards.filter((board) => board.id === boardId);
  const selectedBoard = boardId === 'all' ? null : (selectedBoards[0] ?? null);
  const rangeInfo = REPORT_RANGES.find((item) => item.value === range) ?? REPORT_RANGES[1];

  const windowStart =
    range === 0 ? null : addDays(startOfDay(now), -(range - 1));
  const windowEndMs = endOfDay(now).getTime();
  const inWindow = (iso: string): boolean => {
    const time = Date.parse(iso);
    if (!Number.isFinite(time) || time > windowEndMs) return false;
    return windowStart ? time >= windowStart.getTime() : true;
  };

  const allCards: Array<{ board: Board; list: BoardList; card: Card }> = [];
  for (const board of selectedBoards) {
    for (const list of board.lists) {
      for (const card of list.cards) allCards.push({ board, list, card });
    }
  }

  const createdEvents: Array<{ at: string; card: Card }> = [];
  for (const entry of allCards) {
    if (inWindow(entry.card.createdAt)) createdEvents.push({ at: entry.card.createdAt, card: entry.card });
  }
  const allCompletionEvents = selectedBoards.flatMap((board) => collectCompletionEvents(board));
  const completedEvents = allCompletionEvents.filter((event) => inWindow(event.at));

  const weekly = buildWeeklyBuckets(now, createdEvents, completedEvents, windowStart);

  const boardCompletion: BoardCompletionRow[] = selectedBoards.map((board) => {
    const active = getActiveCards(board).map((entry) => entry.card);
    const completed = active.filter((card) => isCardCompleted(board, card)).length;
    const total = active.length;
    const tracked = active.reduce((sum, card) => sum + trackedMinutesOf(card, now), 0);
    return {
      boardId: board.id,
      title: board.title,
      total,
      open: total - completed,
      completed,
      completionPercent: total === 0 ? 0 : Math.round((completed / total) * 100),
      trackedMinutes: tracked,
    };
  });
  const timeByBoard = boardCompletion.map((row) => ({
    boardId: row.boardId,
    title: row.title,
    trackedMinutes: row.trackedMinutes,
  }));

  const overdue: ReportOverdueCard[] = [];
  for (const board of selectedBoards) {
    for (const { card, list } of getActiveCards(board)) {
      if (isCardCompleted(board, card) || !card.dueDate || card.dueDone) continue;
      const remaining = daysUntil(card.dueDate, now);
      if (remaining === null || remaining >= 0) continue;
      overdue.push({
        boardId: board.id,
        boardTitle: board.title,
        listTitle: list.title,
        cardId: card.id,
        cardTitle: card.title,
        dueDate: card.dueDate,
        daysOverdue: -remaining,
      });
    }
  }
  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || a.cardTitle.localeCompare(b.cardTitle));

  const memberMap = new Map<string, ReportMemberWorkload>();
  const ensureMember = (member: Member | null): ReportMemberWorkload => {
    const key = member?.id ?? '__unassigned';
    let row = memberMap.get(key);
    if (!row) {
      row = {
        memberId: member?.id ?? null,
        name: member?.name ?? 'Unassigned',
        color: member?.color ?? '#A8ADA6',
        initials: member ? member.initials || initialsOf(member.name) : '—',
        total: 0,
        open: 0,
        completed: 0,
        overdue: 0,
        trackedMinutes: 0,
      };
      memberMap.set(key, row);
    }
    return row;
  };
  for (const board of selectedBoards) {
    for (const member of board.members) ensureMember(member);
  }
  for (const board of selectedBoards) {
    for (const { card } of getActiveCards(board)) {
      const done = isCardCompleted(board, card);
      const remaining = card.dueDate && !card.dueDone ? daysUntil(card.dueDate, now) : null;
      const isOverdue = !done && remaining !== null && remaining < 0;
      const minutes = trackedMinutesOf(card, now);
      if (card.members.length === 0) {
        const row = ensureMember(null);
        row.total += 1;
        if (done) row.completed += 1;
        else row.open += 1;
        if (isOverdue) row.overdue += 1;
        row.trackedMinutes += minutes;
      } else {
        for (const memberId of card.members) {
          const member = board.members.find((item) => item.id === memberId) ?? null;
          const row = ensureMember(member);
          row.total += 1;
          if (done) row.completed += 1;
          else row.open += 1;
          if (isOverdue) row.overdue += 1;
          row.trackedMinutes += minutes;
        }
      }
    }
  }
  const workload = Array.from(memberMap.values()).sort((a, b) => {
    if (a.memberId === null) return 1;
    if (b.memberId === null) return -1;
    return b.total - a.total || a.name.localeCompare(b.name);
  });

  // Cycle time: created -> completed, for completions inside the range.
  const cycleSamples: number[] = [];
  for (const event of completedEvents) {
    const board = selectedBoards.find((item) => item.id === event.boardId);
    if (!board) continue;
    const card = listOfCard(board, event.cardId)?.cards.find((item) => item.id === event.cardId);
    if (!card) continue;
    const created = Date.parse(card.createdAt);
    const done = Date.parse(event.at);
    if (!Number.isFinite(created) || !Number.isFinite(done)) continue;
    cycleSamples.push(Math.max(0, (done - created) / 86_400_000));
  }
  const cycleTime: ReportDuration = {
    averageDays:
      cycleSamples.length === 0
        ? null
        : Math.round((cycleSamples.reduce((sum, value) => sum + value, 0) / cycleSamples.length) * 10) / 10,
    sampleCount: cycleSamples.length,
  };

  // Lead time: created date -> due date, for cards created inside the range.
  const leadSamples: number[] = [];
  for (const { card } of allCards) {
    if (!card.dueDate) continue;
    if (!inWindow(card.createdAt)) continue;
    const created = civilDay(card.createdAt.slice(0, 10));
    const due = civilDay(card.dueDate);
    if (created === null || due === null) continue;
    leadSamples.push(Math.max(0, due - created));
  }
  const leadTime: ReportDuration = {
    averageDays:
      leadSamples.length === 0
        ? null
        : Math.round((leadSamples.reduce((sum, value) => sum + value, 0) / leadSamples.length) * 10) / 10,
    sampleCount: leadSamples.length,
  };

  const totals = {
    completed: completedEvents.length,
    created: createdEvents.length,
  };
  const hasTrendActivity = totals.completed > 0 || totals.created > 0;
  const burndown = computeBurndown(selectedBoards, now);

  return {
    generatedAt: now.toISOString(),
    range,
    rangeLabel: rangeInfo.label,
    boardId,
    boardName: selectedBoard ? selectedBoard.title : 'All boards',
    boardCompletion,
    timeByBoard,
    weekly,
    totals,
    overdue,
    workload,
    cycleTime,
    leadTime,
    burndown,
    hasTrendActivity,
    cardCount: allCards.length,
  };
}

/** Formats tracked minutes as "Xh Ym" (or "Ym"). */
export function formatTrackedMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hours = Math.floor(safe / 60);
  const rest = safe % 60;
  if (hours === 0) return `${rest}m`;
  if (rest === 0) return `${hours}h`;
  return `${hours}h ${rest}m`;
}

/** Formats an average in days, or a dash when there is no sample. */
export function formatAverageDays(value: number | null): string {
  if (value === null) return '—';
  return `${value.toFixed(1)} ${value === 1 ? 'day' : 'days'}`;
}

/** Current report as a CSV file with one readable block per table. */
export function reportsToCsv(data: ReportsData): string {
  const rows: string[] = [];
  const add = (...cells: Array<string | number>) => {
    rows.push(cells.map((cell) => csvEscape(String(cell ?? ''))).join(','));
  };
  add('Kando report');
  add('Generated', data.generatedAt);
  add('Board filter', data.boardName);
  add('Date range', data.rangeLabel);
  rows.push('');
  add('Summary');
  add('Metric', 'Value');
  add('Cards created', data.totals.created);
  add('Cards completed', data.totals.completed);
  add(`Average cycle time (days)`, data.cycleTime.averageDays ?? '');
  add(`Average lead time (days)`, data.leadTime.averageDays ?? '');
  rows.push('');
  add('Weekly trend');
  add('Week starting', 'Created', 'Completed');
  for (const point of data.weekly) add(point.weekStart, point.created, point.completed);
  rows.push('');
  add('Completion by board');
  add('Board', 'Total', 'Open', 'Completed', 'Completion %');
  for (const row of data.boardCompletion) {
    add(row.title, row.total, row.open, row.completed, row.completionPercent);
  }
  rows.push('');
  add('Workload by member');
  add('Member', 'Total', 'Open', 'Completed', 'Overdue', 'Time tracked (minutes)');
  for (const row of data.workload) {
    add(row.name, row.total, row.open, row.completed, row.overdue, row.trackedMinutes);
  }
  rows.push('');
  add('Time tracked by board');
  add('Board', 'Time tracked (minutes)');
  for (const row of data.timeByBoard) add(row.title, row.trackedMinutes);
  rows.push('');
  add('Overdue cards');
  add('Board', 'List', 'Card', 'Due date', 'Days overdue');
  for (const row of data.overdue) {
    add(row.boardTitle, row.listTitle, row.cardTitle, row.dueDate, row.daysOverdue);
  }
  rows.push('');
  add('Burndown (last 14 days)');
  add('Date', 'Open cards');
  for (const day of data.burndown.days) add(day.date, day.open);
  rows.push('');
  add('Burndown note', data.burndown.note);
  return rows.join('\r\n');
}

/** Export helper: file name for the current report. */
export function reportFileName(data: ReportsData, now: Date = new Date()): string {
  const board = data.boardName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace';
  return `kando-report-${board}-${toISODate(now)}.csv`;
}

/** Earliest and latest dates shown in a rolling window; small helper for UI labels. */
export function reportWindowLabel(range: ReportRange, now: Date = new Date()): string {
  if (range === 0) return 'All time';
  return `${shiftISODate(now, -(range - 1))} to ${toISODate(now)}`;
}
