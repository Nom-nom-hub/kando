import type { DigestCard, DigestResult, KandoState } from '../types';
import { daysUntil, toISODate } from './date';

function sortDigest(items: DigestCard[]): DigestCard[] {
  return [...items].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.cardTitle.localeCompare(b.cardTitle);
  });
}

/**
 * Builds the inbox digest across all active boards:
 * cards assigned to the local user, overdue cards, and cards due in the next 3 days.
 */
export function buildDigest(
  state: KandoState,
  now: Date = new Date(),
  displayName: string = state.settings.displayName,
): DigestResult {
  const today = toISODate(now);
  const assigned: DigestCard[] = [];
  const overdue: DigestCard[] = [];
  const dueSoon: DigestCard[] = [];
  const me = displayName.trim().toLowerCase();

  for (const board of state.boards) {
    if (board.archived) continue;
    const myMemberIds = new Set(
      board.members
        .filter((member) => member.name.trim().toLowerCase() === me && me.length > 0)
        .map((member) => member.id),
    );
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived) continue;
        const base = {
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          dueDate: card.dueDate,
        };
        if (card.members.some((id) => myMemberIds.has(id))) {
          assigned.push({ ...base, state: 'soon' });
        }
        if (card.dueDate && !card.dueDone) {
          const days = daysUntil(card.dueDate, now);
          if (days !== null) {
            if (card.dueDate < today || days < 0) {
              overdue.push({ ...base, state: 'overdue' });
            } else if (days <= 3) {
              dueSoon.push({ ...base, state: 'soon' });
            }
          }
        }
      }
    }
  }

  return {
    assigned: sortDigest(assigned),
    overdue: sortDigest(overdue),
    dueSoon: sortDigest(dueSoon),
  };
}

export function digestBadgeCount(digest: DigestResult): number {
  return digest.overdue.length + digest.dueSoon.length;
}
