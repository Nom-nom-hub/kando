import type { Board, BoardFilters, Card, Priority } from '../types';
import { EMPTY_FILTERS } from './filters';
import { toISODate } from './date';
import { getVisibleCards } from './views';

export type TimelineZoom = 'month' | 'quarter';

export const TIMELINE_WIDTH = 1008;
export const TIMELINE_HEADER_HEIGHT = 44;
export const TIMELINE_ROW_HEIGHT = 40;
export const TIMELINE_GROUP_HEIGHT = 34;

export interface TimelineRange {
  zoom: TimelineZoom;
  /** Local date YYYY-MM-DD of the first day. */
  start: string;
  /** Local date YYYY-MM-DD of the last day (inclusive). */
  end: string;
  days: number;
  dayWidth: number;
  width: number;
}

export interface TimelineColumn {
  key: string;
  label: string;
  x: number;
  width: number;
}

export interface TimelineBar {
  cardId: string;
  card: Card;
  listId: string;
  listTitle: string;
  startDate: string;
  endDate: string;
  x: number;
  width: number;
  rowTop: number;
  centerY: number;
  dueOnly: boolean;
  startOnly: boolean;
  clippedLeft: boolean;
  clippedRight: boolean;
  priority: Priority;
  blocks: boolean;
  blockedBy: boolean;
}

export interface TimelineLink {
  id: string;
  fromCardId: string;
  toCardId: string;
  path: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface TimelineGroup {
  listId: string;
  title: string;
  top: number;
  height: number;
  count: number;
  isDoneList: boolean;
}

export interface TimelineCardRef {
  cardId: string;
  title: string;
  listId: string;
  listTitle: string;
  dueDate: string | null;
  startDate: string | null;
}

export interface TimelineData {
  zoom: TimelineZoom;
  range: TimelineRange;
  columns: TimelineColumn[];
  groups: TimelineGroup[];
  bars: TimelineBar[];
  links: TimelineLink[];
  undated: TimelineCardRef[];
  outside: TimelineCardRef[];
  todayX: number | null;
  chartWidth: number;
  chartHeight: number;
  rangeLabel: string;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function startOfWeekMonday(date: Date): Date {
  const day = date.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  return addDays(startOfDay(date), offset);
}

function civilDay(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

function isoToDay(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime())) return null;
  return civilDay(date);
}

/** Calendar range for the chosen zoom. Month shows six weeks; quarter shows 13 weeks. */
export function getTimelineRange(zoom: TimelineZoom, now: Date = new Date()): TimelineRange {
  const monday = startOfWeekMonday(now);
  const start = zoom === 'month' ? addDays(monday, -7) : addDays(monday, -14);
  const days = zoom === 'month' ? 42 : 91;
  const end = addDays(start, days - 1);
  return {
    zoom,
    start: toISODate(start),
    end: toISODate(end),
    days,
    dayWidth: TIMELINE_WIDTH / days,
    width: TIMELINE_WIDTH,
  };
}

/** X position in pixels for the start of a date inside the range. */
export function dateToX(range: TimelineRange, iso: string): number | null {
  const day = isoToDay(iso);
  const startDay = isoToDay(range.start);
  if (day === null || startDay === null) return null;
  return (day - startDay) * range.dayWidth;
}

/** X position for the Today marker (centre of today's column), or null outside the range. */
export function getTodayX(range: TimelineRange, now: Date = new Date()): number | null {
  const today = toISODate(now);
  const day = isoToDay(today);
  const startDay = isoToDay(range.start);
  if (day === null || startDay === null) return null;
  const index = day - startDay;
  if (index < 0 || index >= range.days) return null;
  return index * range.dayWidth + range.dayWidth / 2;
}

export interface PlacedBar {
  x: number;
  width: number;
  startDay: number;
  endDay: number;
  clippedLeft: boolean;
  clippedRight: boolean;
  startDate: string;
  endDate: string;
  dueOnly: boolean;
  startOnly: boolean;
}

/**
 * Places a bar on the timeline. A card with only a due date (or only a start
 * date) becomes a one-day marker. Returns null when the card has no dates or
 * sits wholly outside the visible range.
 */
export function placeTimelineBar(
  range: TimelineRange,
  startDate: string | null,
  dueDate: string | null,
  cardId: string,
): PlacedBar | null {
  // cardId is accepted for callers that map over cards; placement depends on dates only.
  void cardId;
  if (!startDate && !dueDate) return null;
  const rawStart = startDate || dueDate;
  const rawEnd = dueDate || startDate;
  let startDay = isoToDay(rawStart as string);
  let endDay = isoToDay(rawEnd as string);
  if (startDay === null || endDay === null) return null;
  let normalizedStart = rawStart as string;
  let normalizedEnd = rawEnd as string;
  if (endDay < startDay) {
    [startDay, endDay] = [endDay, startDay];
    [normalizedStart, normalizedEnd] = [normalizedEnd, normalizedStart];
  }
  const rangeStart = isoToDay(range.start) as number;
  const rangeEnd = rangeStart + range.days - 1;
  if (endDay < rangeStart || startDay > rangeEnd) return null;
  const clippedLeft = startDay < rangeStart;
  const clippedRight = endDay > rangeEnd;
  const visibleStart = Math.max(startDay, rangeStart);
  const visibleEnd = Math.min(endDay, rangeEnd);
  const x = (visibleStart - rangeStart) * range.dayWidth;
  const rawWidth = (visibleEnd - visibleStart + 1) * range.dayWidth;
  const dueOnly = Boolean(dueDate) && !startDate;
  const startOnly = Boolean(startDate) && !dueDate;
  const minWidth = dueOnly || startOnly ? Math.max(range.dayWidth, 11) : 8;
  const width = Math.min(Math.max(rawWidth, minWidth), range.width - x);
  return {
    x,
    width: Math.max(width, 4),
    startDay,
    endDay,
    clippedLeft,
    clippedRight,
    startDate: normalizedStart,
    endDate: normalizedEnd,
    dueOnly,
    startOnly,
  };
}

function buildColumns(range: TimelineRange, now: Date): TimelineColumn[] {
  const startDate = new Date(Number(range.start.slice(0, 4)), Number(range.start.slice(5, 7)) - 1, Number(range.start.slice(8, 10)));
  const columns: TimelineColumn[] = [];
  if (range.zoom === 'month') {
    for (let index = 0; index < range.days; index += 7) {
      const weekStart = addDays(startDate, index);
      const label = weekStart.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      columns.push({
        key: `week-${index}`,
        label: index === 0 ? `Week of ${label}` : label,
        x: index * range.dayWidth,
        width: Math.min(7, range.days - index) * range.dayWidth,
      });
    }
    return columns;
  }
  let cursor = 0;
  while (cursor < range.days) {
    const date = addDays(startDate, cursor);
    const month = date.getMonth();
    const year = date.getFullYear();
    let length = 0;
    while (cursor + length < range.days) {
      const probe = addDays(startDate, cursor + length);
      if (probe.getMonth() !== month || probe.getFullYear() !== year) break;
      length += 1;
    }
    columns.push({
      key: `month-${year}-${month}`,
      label: date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      x: cursor * range.dayWidth,
      width: length * range.dayWidth,
    });
    cursor += length;
  }
  void now;
  return columns;
}

const SHORT_DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

function formatShort(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3) return iso;
  return SHORT_DATE.format(new Date(parts[0], parts[1] - 1, parts[2]));
}

/**
 * Builds the full Gantt layout: list groups, horizontal bars, dependency arrows,
 * the Today marker and the separate no-date and out-of-range lists.
 */
export function buildTimeline(
  board: Board,
  options: { zoom?: TimelineZoom; now?: Date; filters?: BoardFilters } = {},
): TimelineData {
  const zoom = options.zoom ?? 'month';
  const now = options.now ?? new Date();
  const range = getTimelineRange(zoom, now);
  const columns = buildColumns(range, now);
  const visible = getVisibleCards(board, options.filters ?? EMPTY_FILTERS, now);
  const listOrder = board.lists.filter((list) => !list.archived).map((list) => list.id);

  const undated: TimelineCardRef[] = [];
  const outside: TimelineCardRef[] = [];
  const allBars: TimelineBar[] = [];
  const groups: TimelineGroup[] = [];
  let cursor = 0;

  for (const listId of listOrder) {
    const list = board.lists.find((item) => item.id === listId);
    if (!list) continue;
    const rows: TimelineBar[] = [];
    for (const entry of visible.filter((item) => item.listId === listId)) {
      const card = entry.card;
      if (!card.startDate && !card.dueDate) {
        undated.push({
          cardId: card.id,
          title: card.title,
          listId: list.id,
          listTitle: list.title,
          dueDate: card.dueDate,
          startDate: card.startDate,
        });
        continue;
      }
      const placed = placeTimelineBar(range, card.startDate, card.dueDate, card.id);
      if (!placed) {
        outside.push({
          cardId: card.id,
          title: card.title,
          listId: list.id,
          listTitle: list.title,
          dueDate: card.dueDate,
          startDate: card.startDate,
        });
        continue;
      }
      rows.push({
        cardId: card.id,
        card,
        listId: list.id,
        listTitle: list.title,
        startDate: placed.startDate,
        endDate: placed.endDate,
        x: placed.x,
        width: placed.width,
        rowTop: 0,
        centerY: 0,
        dueOnly: placed.dueOnly,
        startOnly: placed.startOnly,
        clippedLeft: placed.clippedLeft,
        clippedRight: placed.clippedRight,
        priority: card.priority,
        blocks: false,
        blockedBy: false,
      });
    }
    if (rows.length === 0) continue;
    const groupTop = cursor;
    const headerHeight = TIMELINE_GROUP_HEIGHT;
    rows.forEach((bar, index) => {
      bar.rowTop = groupTop + headerHeight + index * TIMELINE_ROW_HEIGHT;
      bar.centerY = bar.rowTop + TIMELINE_ROW_HEIGHT / 2;
      allBars.push(bar);
    });
    const height = headerHeight + rows.length * TIMELINE_ROW_HEIGHT;
    groups.push({
      listId: list.id,
      title: list.title,
      top: groupTop,
      height,
      count: rows.length,
      isDoneList: list.isDoneList,
    });
    cursor += height;
  }

  const chartHeight = Math.max(cursor, 120);
  const barById = new Map(allBars.map((bar) => [bar.cardId, bar]));
  const links: TimelineLink[] = [];
  const seen = new Set<string>();
  for (const bar of allBars) {
    for (const link of bar.card.links) {
      let blockerId: string | null = null;
      let blockedId: string | null = null;
      if (link.type === 'blocking') {
        blockerId = bar.cardId;
        blockedId = link.cardId;
      } else if (link.type === 'blocked_by') {
        blockerId = link.cardId;
        blockedId = bar.cardId;
      }
      if (!blockerId || !blockedId) continue;
      const pairKey = `${blockerId}->${blockedId}`;
      if (seen.has(pairKey)) continue;
      const blocker = barById.get(blockerId);
      const blocked = barById.get(blockedId);
      if (!blocker || !blocked) continue;
      seen.add(pairKey);
      blocker.blocks = true;
      blocked.blockedBy = true;
      const fromX = Math.min(range.width - 3, blocker.x + blocker.width);
      const fromY = blocker.centerY;
      const toX = Math.max(5, blocked.x - 2);
      const toY = blocked.centerY;
      const bend = Math.max(28, Math.abs(toX - fromX) * 0.45);
      const path = `M ${fromX.toFixed(2)} ${fromY.toFixed(2)} C ${(fromX + bend).toFixed(2)} ${fromY.toFixed(2)}, ${(toX - bend).toFixed(2)} ${toY.toFixed(2)}, ${toX.toFixed(2)} ${toY.toFixed(2)}`;
      links.push({
        id: pairKey,
        fromCardId: blockerId,
        toCardId: blockedId,
        path,
        fromX,
        fromY,
        toX,
        toY,
      });
    }
  }

  const todayX = getTodayX(range, now);
  const rangeLabel = `${formatShort(range.start)} – ${formatShort(range.end)}`;
  return {
    zoom,
    range,
    columns,
    groups,
    bars: allBars,
    links,
    undated,
    outside,
    todayX,
    chartWidth: range.width,
    chartHeight,
    rangeLabel,
  };
}

/** Plain-text alternative describing the timeline bars and links. */
export function timelineSummary(data: TimelineData): string {
  const barText = data.bars
    .map((bar) => {
      const span = bar.dueOnly
        ? `due ${bar.endDate}`
        : bar.startOnly
          ? `starts ${bar.startDate}`
          : `${bar.startDate} to ${bar.endDate}`;
      return `${bar.card.title} (${bar.listTitle}): ${span}`;
    })
    .join('; ');
  const linkText =
    data.links.length > 0
      ? ` Blocking links: ${data.links
          .map((link) => {
            const from = data.bars.find((bar) => bar.cardId === link.fromCardId)?.card.title ?? 'card';
            const to = data.bars.find((bar) => bar.cardId === link.toCardId)?.card.title ?? 'card';
            return `${from} blocks ${to}`;
          })
          .join('; ')}.`
      : '';
  return `${data.rangeLabel}. ${data.bars.length} dated cards: ${barText || 'none'}. ${data.undated.length} cards without dates.${linkText}`;
}
