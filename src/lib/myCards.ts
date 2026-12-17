import type { KandoState, Priority } from '../types';
import { daysUntil, toISODate } from './date';
import { getActiveWorkspace } from './roles';

export type MyCardsGroup = 'overdue' | 'today' | 'next7' | 'later' | 'noDate';

export interface MyCardItem {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  dueDate: string | null;
  dueDone: boolean;
  priority: Priority;
  group: MyCardsGroup;
}

export type MyCardsGroups = Record<MyCardsGroup, MyCardItem[]>;

export const MY_CARDS_GROUPS: Array<{ id: MyCardsGroup; label: string }> = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'next7', label: 'Next 7 days' },
  { id: 'later', label: 'Later' },
  { id: 'noDate', label: 'No date' },
];

export function classifyMyCard(
  card: { dueDate: string | null; dueDone: boolean },
  now: Date,
): MyCardsGroup {
  if (!card.dueDate) return 'noDate';
  if (card.dueDone) return 'later';
  const today = toISODate(now);
  if (card.dueDate < today) return 'overdue';
  if (card.dueDate === today) return 'today';
  const days = daysUntil(card.dueDate, now);
  if (days !== null && days <= 7) return 'next7';
  return 'later';
}

/**
 * Cards assigned to a member across the active workspace, grouped by due date.
 * `boardFilter` is a board id, or "all" for every board.
 */
export function groupMyCards(
  state: KandoState,
  memberId: string | null,
  boardFilter: string = 'all',
  now: Date = new Date(),
): MyCardsGroups {
  const groups: MyCardsGroups = {
    overdue: [],
    today: [],
    next7: [],
    later: [],
    noDate: [],
  };
  if (!memberId) return groups;
  const workspace = getActiveWorkspace(state);
  if (!workspace) return groups;

  for (const board of state.boards) {
    if (board.archived || board.workspaceId !== workspace.id) continue;
    if (boardFilter !== 'all' && board.id !== boardFilter) continue;
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived || !card.members.includes(memberId)) continue;
        const group = classifyMyCard(card, now);
        groups[group].push({
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          dueDate: card.dueDate,
          dueDone: card.dueDone,
          priority: card.priority,
          group,
        });
      }
    }
  }

  for (const key of Object.keys(groups) as MyCardsGroup[]) {
    groups[key].sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.cardTitle.localeCompare(b.cardTitle);
    });
  }
  return groups;
}

export function myCardsTotal(groups: MyCardsGroups): number {
  return MY_CARDS_GROUPS.reduce((total, group) => total + groups[group.id].length, 0);
}
