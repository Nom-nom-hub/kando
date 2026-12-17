export type DueState = 'overdue' | 'today' | 'upcoming';

export type DueBadgeState = 'overdue' | 'soon' | 'done' | 'upcoming';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Formats a Date as a local YYYY-MM-DD string (not UTC). */
export function toISODate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Returns a local YYYY-MM-DD date shifted by a number of days. */
export function shiftISODate(base: Date, days: number): string {
  return toISODate(new Date(base.getFullYear(), base.getMonth(), base.getDate() + days));
}

/** Parses YYYY-MM-DD as a local calendar date. Returns null when invalid. */
export function parseISODate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

export function isValidISODate(value: unknown): value is string {
  return typeof value === 'string' && parseISODate(value) !== null;
}

export function getDueState(dueDate: string, now: Date = new Date()): DueState {
  const today = toISODate(now);
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'today';
  return 'upcoming';
}

/** Days from today to the given date. Negative means overdue. */
export function daysUntil(dueDate: string, now: Date = new Date()): number | null {
  const date = parseISODate(dueDate);
  if (!date) return null;
  const today = parseISODate(toISODate(now));
  if (!today) return null;
  return Math.round((date.getTime() - today.getTime()) / 86_400_000);
}

/**
 * Badge state for a card due date:
 * done (green), overdue (red), soon = today through next 3 days (amber).
 */
export function getDueBadgeState(
  dueDate: string | null,
  dueDone: boolean,
  now: Date = new Date(),
): DueBadgeState | null {
  if (!dueDate) return null;
  if (dueDone) return 'done';
  const days = daysUntil(dueDate, now);
  if (days === null) return null;
  if (days < 0) return 'overdue';
  if (days <= 3) return 'soon';
  return 'upcoming';
}

export function formatShortDate(date: Date, now: Date): string {
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** Short label for a due date badge, e.g. "Today", "Tomorrow", "Dec 18". */
export function formatDueDate(dueDate: string, now: Date = new Date()): string {
  const date = parseISODate(dueDate);
  if (!date) return '';
  const today = toISODate(now);
  if (dueDate === today) return 'Today';
  if (dueDate === shiftISODate(now, 1)) return 'Tomorrow';
  if (dueDate === shiftISODate(now, -1)) return 'Yesterday';
  return formatShortDate(date, now);
}

/** Describes when a due date falls, including overdue wording. */
export function describeDueDate(
  dueDate: string,
  now: Date = new Date(),
): { label: string; state: DueState } {
  const date = parseISODate(dueDate);
  if (!date) return { label: '', state: 'upcoming' };
  const state = getDueState(dueDate, now);
  const short = formatShortDate(date, now);
  if (state === 'overdue') return { label: `Overdue · ${short}`, state };
  if (state === 'today') return { label: 'Due today', state };
  if (dueDate === shiftISODate(now, 1)) return { label: 'Due tomorrow', state };
  return { label: `Due ${short}`, state };
}

/** Readable local timestamp, e.g. "Today, 2:41 PM" or "Dec 15, 2:41 PM". */
export function formatTimestamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = toISODate(date);
  const today = toISODate(now);
  if (day === today) return `Today, ${time}`;
  if (day === shiftISODate(now, -1)) return `Yesterday, ${time}`;
  const datePart = formatShortDate(date, now);
  return `${datePart}, ${time}`;
}

/** Compact full timestamp for title attributes. */
export function formatFullTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
