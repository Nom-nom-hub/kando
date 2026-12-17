import type { Board, BoardList, Card } from '../types';

/** Finds the list that currently holds a card (active or archived list). */
export function getCardList(board: Board, cardId: string): BoardList | null {
  for (const list of board.lists) {
    if (list.cards.some((card) => card.id === cardId)) return list;
  }
  return null;
}

/** True when the board has at least one active Done list. */
export function boardHasDoneList(board: Board): boolean {
  return board.lists.some((list) => !list.archived && list.isDoneList);
}

/**
 * A card counts as completed when it sits in an active Done list. Boards
 * without a Done list fall back to the card completion flag.
 */
export function isCardCompleted(board: Board, card: Card): boolean {
  const list = getCardList(board, card.id);
  if (list && !list.archived && list.isDoneList) return true;
  return !boardHasDoneList(board) && card.subtaskDone;
}

/** Active, non-archived cards on active lists, with their list. */
export function getActiveCards(board: Board): Array<{ card: Card; list: BoardList }> {
  const result: Array<{ card: Card; list: BoardList }> = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (!card.archived) result.push({ card, list });
    }
  }
  return result;
}
