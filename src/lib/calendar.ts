import type { Card, Priority } from '../types';
import { parseISODate, shiftISODate, toISODate } from './date';
import { PRIORITY_ORDER } from './listSort';
import type { VisibleCard } from './views';

export type CalendarViewMode = 'month' | 'week' | 'day';

export type DropTarget = string | 'no-date' | null;

/** A day starts to feel loaded at this many cards due. */
export const CALENDAR_LOAD_WARNING = 5;

const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Shifts a YYYY-MM-DD date by a number of local calendar days. */
export function addISODays(dateISO: string, days: number): string {
  const date = parseISODate(dateISO);
  if (!date) return dateISO;
  return shiftISODate(date, days);
}

/** Shifts a YYYY-MM-DD date by local calendar days (alias for calendar callers). */
export const shiftCalendarISO = addISODays;

/** Whole local calendar days from `fromISO` to `toISO` (negative when earlier). */
export function daysBetweenISO(fromISO: string, toISO: string): number | null {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

export function isWeekendDate(dateISO: string): boolean {
  const date = parseISODate(dateISO);
  if (!date) return false;
  const day = date.getDay();
  return day === 0 || day === 6;
}

export function isPastDate(dateISO: string, now: Date = new Date()): boolean {
  return dateISO < toISODate(now);
}

/**
 * Local midnight at the start of the week containing `anchor`.
 * Defaults to Sunday so the week view lines up with the month grid; pass 1 for
 * Monday (Planner's convention).
 */
export function startOfCalendarWeek(anchor: Date, weekStartsOn: 0 | 1 = 0): Date {
  const base = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const offset = (base.getDay() - weekStartsOn + 7) % 7;
  base.setDate(base.getDate() - offset);
  return base;
}

export interface CalendarWeekDay {
  date: string;
  day: number;
  weekday: string;
  weekdayShort: string;
  isToday: boolean;
  isWeekend: boolean;
  isPast: boolean;
}

/** Seven days for the week containing `anchor`. */
export function buildCalendarWeek(
  anchor: Date | string,
  now: Date = new Date(),
  weekStartsOn: 0 | 1 = 0,
): CalendarWeekDay[] {
  const anchorDate =
    typeof anchor === 'string' ? (parseISODate(anchor) ?? new Date(now)) : anchor;
  const start = startOfCalendarWeek(anchorDate, weekStartsOn);
  const today = toISODate(now);
  const days: CalendarWeekDay[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    const iso = toISODate(date);
    const weekdayIndex = date.getDay();
    days.push({
      date: iso,
      day: date.getDate(),
      weekday: WEEKDAYS_LONG[weekdayIndex],
      weekdayShort: WEEKDAYS_SHORT[weekdayIndex],
      isToday: iso === today,
      isWeekend: weekdayIndex === 0 || weekdayIndex === 6,
      isPast: iso < today,
    });
  }
  return days;
}

/** Reliable short title for a calendar week, e.g. "Dec 14 – 20, 2026". */
export function calendarWeekRangeLabel(anchor: Date | string): string {
  const anchorDate =
    typeof anchor === 'string' ? (parseISODate(anchor) ?? new Date()) : anchor;
  const start = startOfCalendarWeek(anchorDate, 0);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const startMonth = start.toLocaleDateString('en-US', { month: 'short' });
  const endMonth = end.toLocaleDateString('en-US', { month: 'short' });
  if (start.getFullYear() !== end.getFullYear()) {
    return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }
  if (start.getMonth() === end.getMonth()) {
    return `${startMonth} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`;
  }
  return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
}

/** Full readable day title, e.g. "Friday, December 19, 2026". */
export function calendarDayLabel(dateISO: string): string {
  const date = parseISODate(dateISO);
  if (!date) return dateISO;
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface CardDateSpan {
  startDate: string;
  endDate: string;
}

/** Start-to-due range for a card that really spans more than one day. */
export function getCardSpanRange(
  card: Pick<Card, 'startDate' | 'dueDate'>,
): CardDateSpan | null {
  if (!card.startDate || !card.dueDate) return null;
  if (!parseISODate(card.startDate) || !parseISODate(card.dueDate)) return null;
  if (card.startDate >= card.dueDate) return null;
  return { startDate: card.startDate, endDate: card.dueDate };
}

export function cardSpansDate(
  card: Pick<Card, 'startDate' | 'dueDate'>,
  dateISO: string,
): boolean {
  const span = getCardSpanRange(card);
  return Boolean(span && dateISO >= span.startDate && dateISO <= span.endDate);
}

export interface SpanSegment {
  date: string;
  isStart: boolean;
  isEnd: boolean;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface SpanSegmentEntry {
  item: VisibleCard;
  segment: SpanSegment;
}

/** Per-day segments for a multi-day card, only for dates inside the span. */
export function getSpanSegmentsForDates(
  card: Pick<Card, 'startDate' | 'dueDate'>,
  dates: readonly string[],
): Map<string, SpanSegment> {
  const result = new Map<string, SpanSegment>();
  const span = getCardSpanRange(card);
  if (!span) return result;
  for (const date of dates) {
    if (date < span.startDate || date > span.endDate) continue;
    result.set(date, {
      date,
      isStart: date === span.startDate,
      isEnd: date === span.endDate,
      continuesBefore: date > span.startDate,
      continuesAfter: date < span.endDate,
    });
  }
  return result;
}

/** Maps each visible date to the span bars that cover it. */
export function buildSpanSegmentsByDate(
  spans: readonly VisibleCard[],
  dates: readonly string[],
): Map<string, SpanSegmentEntry[]> {
  const result = new Map<string, SpanSegmentEntry[]>();
  for (const item of spans) {
    const segments = getSpanSegmentsForDates(item.card, dates);
    for (const [date, segment] of segments) {
      const bucket = result.get(date);
      if (bucket) bucket.push({ item, segment });
      else result.set(date, [{ item, segment }]);
    }
  }
  return result;
}

export interface SplitCalendarCards {
  /** Every card with a valid due date, grouped by due date. */
  byDue: Map<string, VisibleCard[]>;
  /** Only cards that do not span multiple days, grouped by due date. */
  singleByDue: Map<string, VisibleCard[]>;
  /** Cards with a start date before their due date. */
  spans: VisibleCard[];
  /** Cards with no due date. */
  undated: VisibleCard[];
}

export function sortCalendarCards<T extends { card: Card }>(cards: readonly T[]): T[] {
  return [...cards].sort(
    (a, b) =>
      Number(a.card.dueDone) - Number(b.card.dueDone) ||
      PRIORITY_ORDER[a.card.priority] - PRIORITY_ORDER[b.card.priority] ||
      a.card.title.localeCompare(b.card.title),
  );
}

/** Splits visible cards into due-date buckets, multi-day spans and undated cards. */
export function splitCalendarCards(cards: readonly VisibleCard[]): SplitCalendarCards {
  const byDue = new Map<string, VisibleCard[]>();
  const singleByDue = new Map<string, VisibleCard[]>();
  const spans: VisibleCard[] = [];
  const undated: VisibleCard[] = [];

  for (const item of cards) {
    const { card } = item;
    if (!card.dueDate || !parseISODate(card.dueDate)) {
      undated.push(item);
      continue;
    }
    const dueBucket = byDue.get(card.dueDate);
    if (dueBucket) dueBucket.push(item);
    else byDue.set(card.dueDate, [item]);

    if (getCardSpanRange(card)) {
      spans.push(item);
    } else {
      const singleBucket = singleByDue.get(card.dueDate);
      if (singleBucket) singleBucket.push(item);
      else singleByDue.set(card.dueDate, [item]);
    }
  }

  for (const bucket of byDue.values()) bucket.splice(0, bucket.length, ...sortCalendarCards(bucket));
  for (const bucket of singleByDue.values()) {
    bucket.splice(0, bucket.length, ...sortCalendarCards(bucket));
  }
  spans.sort(
    (a, b) =>
      (a.card.startDate ?? '').localeCompare(b.card.startDate ?? '') ||
      a.card.title.localeCompare(b.card.title),
  );
  undated.splice(0, undated.length, ...sortCalendarCards(undated));

  return { byDue, singleByDue, spans, undated };
}

/** Count of cards due on each date. */
export function buildDayLoads(cards: readonly Pick<VisibleCard, 'card'>[]): Map<string, number> {
  const loads = new Map<string, number>();
  for (const { card } of cards) {
    if (!card.dueDate || !parseISODate(card.dueDate)) continue;
    loads.set(card.dueDate, (loads.get(card.dueDate) ?? 0) + 1);
  }
  return loads;
}

export function isHeavyLoad(count: number): boolean {
  return count >= CALENDAR_LOAD_WARNING;
}

export function getDayLoadTone(count: number): 'none' | 'normal' | 'heavy' {
  if (count <= 0) return 'none';
  return isHeavyLoad(count) ? 'heavy' : 'normal';
}

export interface RescheduledDates {
  startDate: string | null;
  dueDate: string | null;
}

/**
 * New date fields when a card is dragged or moved to another day.
 * A multi-day card keeps its duration; an undated card simply gets the new due
 * date. Passing null clears the date and the start date.
 */
export function rescheduleCardDates(
  card: Pick<Card, 'startDate' | 'dueDate'>,
  nextDueDate: string | null,
): RescheduledDates {
  if (!nextDueDate) return { startDate: null, dueDate: null };
  if (!parseISODate(nextDueDate)) {
    return { startDate: card.startDate, dueDate: card.dueDate };
  }

  if (card.startDate && card.dueDate) {
    const span = daysBetweenISO(card.startDate, card.dueDate);
    if (span !== null && span >= 0) {
      return { startDate: addISODays(nextDueDate, -span), dueDate: nextDueDate };
    }
  }

  if (card.startDate && card.startDate > nextDueDate) {
    return { startDate: nextDueDate, dueDate: nextDueDate };
  }
  return { startDate: card.startDate, dueDate: nextDueDate };
}

/** Priority order for card sorting/tinting, kept alongside date helpers for callers. */
export const CALENDAR_PRIORITIES: readonly Priority[] = [
  'urgent',
  'high',
  'medium',
  'low',
  'none',
] as const;
