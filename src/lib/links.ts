import type { Board, Card, CardLinkType } from '../types';

function allCards(board: Board): Card[] {
  const cards: Card[] = [];
  for (const list of board.lists) {
    for (const card of list.cards) cards.push(card);
  }
  return cards;
}

export function getBoardCard(board: Board, cardId: string): Card | null {
  for (const list of board.lists) {
    const found = list.cards.find((card) => card.id === cardId);
    if (found) return found;
  }
  return null;
}

/** Cards that this card blocks (direct links in either direction). */
export function getBlockingTargets(board: Board, cardId: string): Card[] {
  const card = getBoardCard(board, cardId);
  if (!card) return [];
  const ids = new Set<string>();
  for (const link of card.links) {
    if (link.type === 'blocking') ids.add(link.cardId);
  }
  for (const other of allCards(board)) {
    if (other.id === cardId || other.archived) continue;
    if (other.links.some((link) => link.type === 'blocked_by' && link.cardId === cardId)) {
      ids.add(other.id);
    }
  }
  const result: Card[] = [];
  for (const id of ids) {
    const target = getBoardCard(board, id);
    if (target && !target.archived) result.push(target);
  }
  return result;
}

/** Cards that block this card (direct links in either direction). */
export function getBlockedByCards(board: Board, cardId: string): Card[] {
  const card = getBoardCard(board, cardId);
  if (!card) return [];
  const ids = new Set<string>();
  for (const link of card.links) {
    if (link.type === 'blocked_by') ids.add(link.cardId);
  }
  for (const other of allCards(board)) {
    if (other.id === cardId || other.archived) continue;
    if (other.links.some((link) => link.type === 'blocking' && link.cardId === cardId)) {
      ids.add(other.id);
    }
  }
  const result: Card[] = [];
  for (const id of ids) {
    const target = getBoardCard(board, id);
    if (target && !target.archived) result.push(target);
  }
  return result;
}

export function isCardBlocked(board: Board, card: Card): boolean {
  return getBlockedByCards(board, card.id).length > 0;
}

export function isCardBlocking(board: Board, card: Card): boolean {
  return getBlockingTargets(board, card.id).length > 0;
}

/** True when `from` blocks `to` directly or through a chain of blocking links. */
export function blocksTransitively(board: Board, fromId: string, toId: string): boolean {
  if (fromId === toId) return true;
  const visited = new Set<string>();
  const queue = [fromId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const target of getBlockingTargets(board, current)) {
      if (target.id === toId) return true;
      if (!visited.has(target.id)) queue.push(target.id);
    }
  }
  return false;
}

/**
 * Prevents dependency cycles when linking two cards.
 * - "blocking": source blocks target. Invalid when target already blocks source.
 * - "blocked_by": source is blocked by target. Invalid when source already blocks target.
 */
export function wouldCreateLinkCycle(
  board: Board,
  sourceId: string,
  targetId: string,
  type: CardLinkType,
): boolean {
  if (sourceId === targetId) return true;
  if (type === 'related') return false;
  if (type === 'blocking') return blocksTransitively(board, targetId, sourceId);
  return blocksTransitively(board, sourceId, targetId);
}

/** True when making `childId` a subtask of `parentId` would create a loop. */
export function wouldCreateSubtaskCycle(
  board: Board,
  parentId: string,
  childId: string,
): boolean {
  if (parentId === childId) return true;
  let current: string | null = parentId;
  const visited = new Set<string>();
  while (current) {
    if (current === childId) return true;
    if (visited.has(current)) return false;
    visited.add(current);
    current = getBoardCard(board, current)?.parentId ?? null;
  }
  return false;
}

export const LINK_TYPE_LABELS: Record<CardLinkType, string> = {
  related: 'Related',
  blocking: 'Blocking',
  blocked_by: 'Blocked by',
};

export interface ResolvedCardLink {
  linkId: string;
  type: CardLinkType;
  card: Card;
}

/** Resolves a card's links to existing cards on the same board. */
export function resolveCardLinks(board: Board, card: Card): ResolvedCardLink[] {
  const result: ResolvedCardLink[] = [];
  for (const link of card.links) {
    const target = getBoardCard(board, link.cardId);
    if (!target) continue;
    result.push({ linkId: link.id, type: link.type, card: target });
  }
  return result;
}

/** Active subtasks of a parent card. */
export function getSubtasks(board: Board, parentCardId: string): Card[] {
  const result: Card[] = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (!card.archived && card.parentId === parentCardId) result.push(card);
    }
  }
  return result;
}

/** True when a subtask counts as complete: ticked, or sitting in a Done list. */
export function isSubtaskComplete(board: Board, card: Card): boolean {
  if (card.subtaskDone) return true;
  for (const list of board.lists) {
    if (list.archived) continue;
    if (list.isDoneList && list.cards.some((item) => item.id === card.id)) return true;
  }
  return false;
}

export function getSubtaskProgress(board: Board, parentCardId: string): { done: number; total: number } {
  const subtasks = getSubtasks(board, parentCardId);
  return {
    done: subtasks.filter((card) => isSubtaskComplete(board, card)).length,
    total: subtasks.length,
  };
}
