import type { Board, BoardList, Card } from '../types';

/**
 * Incremental per-card / per-list board sync helpers.
 *
 * Every change carries the `updatedAt` version of the card or list it was based
 * on (`baseUpdatedAt`). The server merges changes onto the latest board and
 * rejects only changes whose card/list version is stale, so concurrent edits
 * to different cards do not overwrite each other.
 */

export interface BoardCardChange {
  id: string;
  op: 'upsert' | 'delete';
  card?: Card;
  listId?: string;
  index?: number;
  baseUpdatedAt?: string;
}

export interface BoardListChange {
  id: string;
  op: 'upsert' | 'delete' | 'reorder';
  list?: Record<string, unknown>;
  order?: string[];
  index?: number;
  baseUpdatedAt?: string;
}

export interface BoardChanges {
  board?: Record<string, unknown>;
  cards?: BoardCardChange[];
  lists?: BoardListChange[];
}

export interface BoardSyncConflict {
  kind: 'card' | 'list';
  id: string;
  title?: string;
  message: string;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
}

function same(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}

export function cloneBoard<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Stable content key used to decide whether a board has unsynced edits. */
export function boardKey(board: Board): string {
  return canonical(board);
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function listShell(list: BoardList): Record<string, unknown> {
  const shell: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(list)) {
    if (key === 'cards' || key === 'updatedAt') continue;
    shell[key] = value;
  }
  return shell;
}

interface CardLocation {
  listId: string;
  listIndex: number;
  cardIndex: number;
  card: Card;
}

function cardLocations(board: Board): Map<string, CardLocation> {
  const out = new Map<string, CardLocation>();
  board.lists.forEach((list, listIndex) => {
    list.cards.forEach((card, cardIndex) => {
      out.set(card.id, { listId: list.id, listIndex, cardIndex, card });
    });
  });
  return out;
}

function findList(board: Board, id: string): { list: BoardList; index: number } | null {
  const index = board.lists.findIndex((list) => list.id === id);
  if (index < 0) return null;
  return { list: board.lists[index], index };
}

function clampIndex(index: number, length: number): number {
  if (!Number.isFinite(index)) return length;
  return Math.max(0, Math.min(Math.trunc(index), length));
}

function moveListToIndex(board: Board, id: string, index: number): void {
  const from = board.lists.findIndex((list) => list.id === id);
  if (from < 0) return;
  const [list] = board.lists.splice(from, 1);
  const to = clampIndex(index, board.lists.length);
  board.lists.splice(to, 0, list);
}

function orderedCardsById(cards: Card[], order: string[]): Card[] {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const used = new Set<string>();
  const next: Card[] = [];
  for (const id of order) {
    if (used.has(id)) continue;
    const card = byId.get(id);
    if (card) {
      next.push(card);
      used.add(id);
    }
  }
  for (const card of cards) {
    if (used.has(card.id)) continue;
    next.push(card);
    used.add(card.id);
  }
  return next;
}

/**
 * Builds the smallest patch that turns `base` into `local`. Unchanged cards
 * and lists are left out; each changed entity carries the version it came from.
 */
export function computeBoardChanges(base: Board, local: Board): BoardChanges {
  const changes: BoardChanges = {};

  const boardPatch: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(local)]);
  for (const key of keys) {
    if (key === 'id' || key === 'workspaceId' || key === 'lists' || key === 'updatedAt') continue;
    const before = (base as unknown as Record<string, unknown>)[key];
    const after = (local as unknown as Record<string, unknown>)[key];
    if (!same(before, after)) boardPatch[key] = after;
  }
  if (Object.keys(boardPatch).length > 0) changes.board = boardPatch;

  const baseLists = new Map(base.lists.map((list, index) => [list.id, { list, index }]));
  const localLists = new Map(local.lists.map((list, index) => [list.id, { list, index }]));
  const listChanges: BoardListChange[] = [];

  for (const [id, entry] of baseLists) {
    if (localLists.has(id)) continue;
    listChanges.push({
      id,
      op: 'delete',
      baseUpdatedAt: entry.list.updatedAt ?? '',
    });
  }

  for (const [id, entry] of localLists) {
    const baseEntry = baseLists.get(id);
    if (!baseEntry) {
      listChanges.push({
        id,
        op: 'upsert',
        list: listShell(entry.list),
        index: entry.index,
        baseUpdatedAt: '',
      });
      continue;
    }
    const shellChanged = !same(listShell(baseEntry.list), listShell(entry.list));
    const indexChanged = baseEntry.index !== entry.index;
    const baseCardIds = new Set(baseEntry.list.cards.map((card) => card.id));
    const localCardIds = new Set(entry.list.cards.map((card) => card.id));
    const baseCommon = baseEntry.list.cards
      .map((card) => card.id)
      .filter((cardId) => localCardIds.has(cardId));
    const localCommon = entry.list.cards
      .map((card) => card.id)
      .filter((cardId) => baseCardIds.has(cardId));
    const orderChanged = !same(baseCommon, localCommon);
    if (!shellChanged && !indexChanged && !orderChanged) continue;
    const change: BoardListChange = {
      id,
      op: 'upsert',
      baseUpdatedAt: baseEntry.list.updatedAt ?? '',
    };
    if (shellChanged) change.list = listShell(entry.list);
    if (orderChanged) change.order = entry.list.cards.map((card) => card.id);
    if (indexChanged) change.index = entry.index;
    listChanges.push(change);
  }

  // New lists are inserted at their target index in ascending order.
  listChanges.sort((a, b) => {
    const aNew = !a.baseUpdatedAt ? 0 : 1;
    const bNew = !b.baseUpdatedAt ? 0 : 1;
    if (aNew !== bNew) return aNew - bNew;
    if (a.op === 'delete' && b.op !== 'delete') return 1;
    if (b.op === 'delete' && a.op !== 'delete') return -1;
    const ai = a.index ?? Number.MAX_SAFE_INTEGER;
    const bi = b.index ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.id.localeCompare(b.id);
  });
  if (listChanges.length > 0) changes.lists = listChanges;

  const baseCards = cardLocations(base);
  const localCards = cardLocations(local);
  const cardChanges: BoardCardChange[] = [];
  for (const [id, loc] of baseCards) {
    if (localCards.has(id)) continue;
    cardChanges.push({
      id,
      op: 'delete',
      baseUpdatedAt: loc.card.updatedAt ?? '',
    });
  }
  for (const [id, loc] of localCards) {
    const baseLoc = baseCards.get(id);
    if (!baseLoc) {
      cardChanges.push({
        id,
        op: 'upsert',
        card: cloneValue(loc.card),
        listId: loc.listId,
        index: loc.cardIndex,
      });
      continue;
    }
    if (same(baseLoc.card, loc.card) && baseLoc.listId === loc.listId) continue;
    cardChanges.push({
      id,
      op: 'upsert',
      card: cloneValue(loc.card),
      listId: loc.listId,
      index: loc.cardIndex,
      baseUpdatedAt: baseLoc.card.updatedAt ?? '',
    });
  }
  cardChanges.sort((a, b) => {
    if (a.op === 'delete' && b.op !== 'delete') return -1;
    if (b.op === 'delete' && a.op !== 'delete') return 1;
    const ai = a.index ?? Number.MAX_SAFE_INTEGER;
    const bi = b.index ?? Number.MAX_SAFE_INTEGER;
    if (ai !== bi) return ai - bi;
    return a.id.localeCompare(b.id);
  });
  if (cardChanges.length > 0) changes.cards = cardChanges;

  return changes;
}

export function hasBoardChanges(changes: BoardChanges): boolean {
  return (
    Object.keys(changes.board ?? {}).length > 0 ||
    (changes.cards?.length ?? 0) > 0 ||
    (changes.lists?.length ?? 0) > 0
  );
}

function removeCard(board: Board, cardId: string): void {
  for (const list of board.lists) {
    const index = list.cards.findIndex((card) => card.id === cardId);
    if (index >= 0) {
      list.cards.splice(index, 1);
      return;
    }
  }
}

function insertCard(board: Board, listId: string, card: Card, index: number): void {
  const target = findList(board, listId) ?? (board.lists[0] ? { list: board.lists[0], index: 0 } : null);
  if (!target) return;
  const at = clampIndex(index, target.list.cards.length);
  target.list.cards.splice(at, 0, card);
}

/**
 * Re-applies local edits made while a save request was in flight onto the
 * server's merged board. Conflicted cards/lists are skipped so the UI reloads
 * the server's version for them.
 */
export function applyLocalChanges(
  serverBoard: Board,
  delta: BoardChanges,
  conflicts: BoardSyncConflict[] = [],
): Board {
  const board = cloneBoard(serverBoard);
  const skipCards = new Set(
    conflicts.filter((item) => item.kind === 'card').map((item) => item.id),
  );
  const skipLists = new Set(
    conflicts.filter((item) => item.kind === 'list').map((item) => item.id),
  );

  for (const [key, value] of Object.entries(delta.board ?? {})) {
    if (key === 'id' || key === 'workspaceId' || key === 'lists' || key === 'updatedAt') continue;
    (board as unknown as Record<string, unknown>)[key] = cloneValue(value);
  }

  // 1. New lists.
  for (const change of delta.lists ?? []) {
    if (change.op !== 'upsert' || change.baseUpdatedAt) continue;
    if (skipLists.has(change.id)) continue;
    if (findList(board, change.id)) continue;
    if (!change.list) continue;
    const list: BoardList = {
      ...(cloneValue(change.list) as unknown as BoardList),
      id: change.id,
      cards: [],
      updatedAt: new Date().toISOString(),
    };
    const at = clampIndex(change.index ?? board.lists.length, board.lists.length);
    board.lists.splice(at, 0, list);
  }

  // 2. List deletes.
  for (const change of delta.lists ?? []) {
    if (change.op !== 'delete' || skipLists.has(change.id)) continue;
    board.lists = board.lists.filter((list) => list.id !== change.id);
  }

  // 3. Card deletes and upserts.
  for (const change of delta.cards ?? []) {
    if (change.op !== 'delete' || skipCards.has(change.id)) continue;
    removeCard(board, change.id);
  }
  for (const change of delta.cards ?? []) {
    if (change.op !== 'upsert' || skipCards.has(change.id) || !change.card) continue;
    removeCard(board, change.id);
    insertCard(
      board,
      change.listId ?? '',
      cloneValue(change.card),
      change.index ?? Number.MAX_SAFE_INTEGER,
    );
  }

  // 4. Existing list shell / index / card order changes.
  for (const change of delta.lists ?? []) {
    if (skipLists.has(change.id)) continue;
    if (change.op === 'upsert' && change.baseUpdatedAt) {
      const found = findList(board, change.id);
      if (!found) continue;
      if (change.list) {
        for (const [key, value] of Object.entries(change.list)) {
          if (key === 'cards' || key === 'updatedAt' || key === 'id') continue;
          (found.list as unknown as Record<string, unknown>)[key] = cloneValue(value);
        }
        if ((change.list as { updatedAt?: string }).updatedAt) {
          found.list.updatedAt = (change.list as { updatedAt?: string }).updatedAt;
        }
      }
      if (change.order) found.list.cards = orderedCardsById(found.list.cards, change.order);
      if (change.index !== undefined) moveListToIndex(board, change.id, change.index);
    } else if (change.op === 'reorder') {
      const found = findList(board, change.id);
      if (!found || !change.order) continue;
      found.list.cards = orderedCardsById(found.list.cards, change.order);
    }
  }

  return board;
}
