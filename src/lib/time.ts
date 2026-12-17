import type { Card, TimeTracking } from '../types';

/** Minutes tracked so far, including the running timer when started. */
export function getTrackedMinutes(
  time: TimeTracking,
  now: Date = new Date(),
): number {
  let total = time.trackedMinutes;
  if (time.timerStartedAt) {
    const started = Date.parse(time.timerStartedAt);
    if (Number.isFinite(started)) {
      total += Math.max(0, (now.getTime() - started) / 60_000);
    }
  }
  return Math.max(0, total);
}

export function isTimerRunning(card: Pick<Card, 'time'>): boolean {
  return Boolean(card.time.timerStartedAt);
}

export function isOvertime(card: Pick<Card, 'time'>, now: Date = new Date()): boolean {
  const estimate = card.time.estimateMinutes;
  if (estimate === null || estimate <= 0) return false;
  return getTrackedMinutes(card.time, now) > estimate;
}

/** Formats minutes as "1h 30m", "45m", or "0m". */
export function formatMinutes(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

/** Formats minutes as a decimal number of hours for inputs, e.g. 90 -> "1.5". */
export function minutesToHoursInput(minutes: number | null): string {
  if (minutes === null) return '';
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : String(Math.round(hours * 100) / 100);
}

export function hoursInputToMinutes(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hours = Number(trimmed);
  if (!Number.isFinite(hours) || hours < 0) return null;
  return Math.round(hours * 60);
}
