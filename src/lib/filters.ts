import type { Board, BoardFilters, Card, DueFilter, Priority } from '../types';
import { matchesCustomFieldFilter } from './customFields';
import { daysUntil, toISODate } from './date';
import { markdownToPlainText } from './markdown';

export const EMPTY_FILTERS: BoardFilters = {
  labels: [],
  members: [],
  due: 'any',
  text: '',
  priority: 'any',
  custom: {},
};

export function hasActiveFilters(filters: BoardFilters): boolean {
  return (
    filters.labels.length > 0 ||
    filters.members.length > 0 ||
    filters.due !== 'any' ||
    filters.text.trim().length > 0 ||
    filters.priority !== 'any' ||
    Object.values(filters.custom).some((value) => value.trim().length > 0)
  );
}

export function activeFilterCount(filters: BoardFilters): number {
  return (
    filters.labels.length +
    filters.members.length +
    (filters.due !== 'any' ? 1 : 0) +
    (filters.text.trim() ? 1 : 0) +
    (filters.priority !== 'any' ? 1 : 0) +
    Object.values(filters.custom).filter((value) => value.trim().length > 0).length
  );
}

export function clearFilters(): BoardFilters {
  return { labels: [], members: [], due: 'any', text: '', priority: 'any', custom: {} };
}

export function matchesDueFilter(
  card: Pick<Card, 'dueDate' | 'dueDone'>,
  due: DueFilter,
  now: Date = new Date(),
): boolean {
  if (due === 'any') return true;
  if (due === 'none') return !card.dueDate;
  if (!card.dueDate || card.dueDone) return false;
  const days = daysUntil(card.dueDate, now);
  if (days === null) return false;
  if (due === 'overdue') return days < 0;
  if (due === 'soon') return days >= 0 && days <= 3;
  if (due === 'week') return days >= 0 && days <= 6;
  return true;
}

/** Text searched by the board filter: title, description, comments, attachments, labels, members. */
export function buildCardHaystack(card: Card, board: Board): string {
  const labelNames = card.labels
    .map((id) => board.labels.find((label) => label.id === id)?.name ?? '')
    .join(' ');
  const memberNames = card.members
    .map((id) => board.members.find((member) => member.id === id)?.name ?? '')
    .join(' ');
  const comments = card.comments.map((comment) => comment.text).join(' ');
  const attachments = card.attachments.map((file) => file.name).join(' ');
  return `${card.title} ${markdownToPlainText(card.description)} ${comments} ${attachments} ${labelNames} ${memberNames}`.toLowerCase();
}

export function matchesFilters(
  card: Card,
  board: Board,
  filters: BoardFilters,
  now: Date = new Date(),
): boolean {
  if (card.archived) return false;
  if (filters.labels.length > 0 && !filters.labels.some((id) => card.labels.includes(id))) {
    return false;
  }
  if (filters.members.length > 0 && !filters.members.some((id) => card.members.includes(id))) {
    return false;
  }
  if (!matchesDueFilter(card, filters.due, now)) return false;
  if (filters.priority && filters.priority !== 'any' && card.priority !== filters.priority) {
    return false;
  }
  for (const [fieldId, filterValue] of Object.entries(filters.custom ?? {})) {
    if (!filterValue.trim()) continue;
    const field = board.customFields.find((item) => item.id === fieldId);
    if (!field) continue;
    if (!matchesCustomFieldFilter(field, card.customFields[fieldId], filterValue)) return false;
  }

  const query = filters.text.trim().toLowerCase();
  if (query && !buildCardHaystack(card, board).includes(query)) return false;
  return true;
}

export interface FilterChip {
  key: string;
  label: string;
  kind: 'label' | 'member' | 'due' | 'text' | 'priority' | 'custom';
  value: string;
}

const PRIORITY_NAMES: Record<Priority, string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export function describeFilterChips(board: Board, filters: BoardFilters): FilterChip[] {
  const chips: FilterChip[] = [];
  for (const id of filters.labels) {
    const label = board.labels.find((item) => item.id === id);
    chips.push({ key: `label-${id}`, label: label?.name ?? 'Label', kind: 'label', value: id });
  }
  for (const id of filters.members) {
    const member = board.members.find((item) => item.id === id);
    chips.push({ key: `member-${id}`, label: member?.name ?? 'Member', kind: 'member', value: id });
  }
  if (filters.due !== 'any') {
    const names: Record<DueFilter, string> = {
      any: '',
      overdue: 'Overdue',
      soon: 'Due soon',
      none: 'No date',
      week: 'Due this week',
    };
    chips.push({ key: `due-${filters.due}`, label: names[filters.due], kind: 'due', value: filters.due });
  }
  if (filters.priority && filters.priority !== 'any') {
    chips.push({
      key: `priority-${filters.priority}`,
      label: `Priority: ${PRIORITY_NAMES[filters.priority]}`,
      kind: 'priority',
      value: filters.priority,
    });
  }
  for (const [fieldId, value] of Object.entries(filters.custom ?? {})) {
    if (!value.trim()) continue;
    const field = board.customFields.find((item) => item.id === fieldId);
    if (!field) continue;
    const display = field.type === 'checkbox' ? (value === 'true' ? 'Yes' : 'No') : value;
    chips.push({
      key: `custom-${fieldId}`,
      label: `${field.name}: ${display}`,
      kind: 'custom',
      value: fieldId,
    });
  }
  if (filters.text.trim()) {
    chips.push({ key: 'text', label: `“${filters.text.trim()}”`, kind: 'text', value: filters.text.trim() });
  }
  return chips;
}

export function removeFilterChip(filters: BoardFilters, chip: FilterChip): BoardFilters {
  if (chip.kind === 'label') {
    return { ...filters, labels: filters.labels.filter((id) => id !== chip.value) };
  }
  if (chip.kind === 'member') {
    return { ...filters, members: filters.members.filter((id) => id !== chip.value) };
  }
  if (chip.kind === 'due') return { ...filters, due: 'any' };
  if (chip.kind === 'priority') return { ...filters, priority: 'any' };
  if (chip.kind === 'custom') {
    const custom = { ...filters.custom };
    delete custom[chip.value];
    return { ...filters, custom };
  }
  return { ...filters, text: '' };
}

/** True when a card is overdue or due in the next 3 days and not done. */
export function isDueSoonOrOverdue(
  card: Pick<Card, 'dueDate' | 'dueDone'>,
  now: Date = new Date(),
): boolean {
  if (!card.dueDate || card.dueDone) return false;
  const days = daysUntil(card.dueDate, now);
  return days !== null && days <= 3;
}

export function isOverdue(card: Pick<Card, 'dueDate' | 'dueDone'>, now: Date = new Date()): boolean {
  if (!card.dueDate || card.dueDone) return false;
  return card.dueDate < toISODate(now);
}
