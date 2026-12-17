import type { Recurrence, RecurrenceFrequency } from '../types';
import { parseISODate, toISODate } from './date';

/**
 * Returns the next due date for a recurring card, or null when the frequency
 * is "none" or the date is invalid. Monthly repeats clamp to the last day of
 * the next month (Jan 31 -> Feb 28/29).
 */
export function nextOccurrence(
  dateISO: string,
  frequency: RecurrenceFrequency,
): string | null {
  const date = parseISODate(dateISO);
  if (!date || frequency === 'none') return null;
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();

  if (frequency === 'daily') {
    return toISODate(new Date(year, month, day + 1));
  }
  if (frequency === 'weekdays') {
    const next = new Date(year, month, day + 1);
    while (next.getDay() === 0 || next.getDay() === 6) {
      next.setDate(next.getDate() + 1);
    }
    return toISODate(next);
  }
  if (frequency === 'weekly') {
    return toISODate(new Date(year, month, day + 7));
  }
  // Monthly: same day next month, clamped to the last day of that month.
  const firstOfNext = new Date(year, month + 1, 1);
  const lastDay = new Date(firstOfNext.getFullYear(), firstOfNext.getMonth() + 1, 0).getDate();
  return toISODate(
    new Date(firstOfNext.getFullYear(), firstOfNext.getMonth(), Math.min(day, lastDay)),
  );
}

/**
 * Next due date for a card's recurrence, respecting its optional end date.
 * Returns null when no copy should be created.
 */
export function nextRecurrenceDueDate(card: {
  dueDate: string | null;
  recurrence: Recurrence;
}): string | null {
  if (!card.dueDate || card.recurrence.frequency === 'none') return null;
  const next = nextOccurrence(card.dueDate, card.recurrence.frequency);
  if (!next) return null;
  if (card.recurrence.endDate && next > card.recurrence.endDate) return null;
  return next;
}

export const RECURRENCE_LABELS: Record<RecurrenceFrequency, string> = {
  none: 'Does not repeat',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};
