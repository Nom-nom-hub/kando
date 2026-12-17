import type { Card, ListSortKey, Priority } from '../types';

export const PRIORITY_ORDER: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

export const LIST_SORT_LABELS: Record<ListSortKey, string> = {
  due: 'Due date',
  priority: 'Priority',
  title: 'Title',
  created: 'Created',
};

function compareDue(a: Card, b: Card): number {
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.dueDate && !b.dueDate) return -1;
  if (!a.dueDate && b.dueDate) return 1;
  return a.title.localeCompare(b.title);
}

/** Returns a new array sorted by the chosen key. Archived cards stay at the end. */
export function sortCardsBy(cards: readonly Card[], key: ListSortKey): Card[] {
  const active = cards.filter((card) => !card.archived);
  const archived = cards.filter((card) => card.archived);
  const sorted = [...active].sort((a, b) => {
    if (key === 'due') return compareDue(a, b);
    if (key === 'priority') {
      const diff = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      return diff !== 0 ? diff : compareDue(a, b);
    }
    if (key === 'title') return a.title.localeCompare(b.title);
    // created: oldest first, then title
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
  return [...sorted, ...archived];
}
