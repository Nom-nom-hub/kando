import type {
  BackgroundId,
  Board,
  BoardList,
  Card,
  CardLocation,
  CardPatch,
  ChecklistItem,
  KandoState,
  LabelId,
} from '../types';
import { BACKGROUND_BY_ID } from './backgrounds';
import { isValidISODate } from './date';
import { LABEL_BY_ID } from './labels';

export interface CreateBoardInput {
  title: string;
  description?: string;
  background?: BackgroundId;
  id?: string;
}

export type MoveDirection = 'up' | 'down' | 'left' | 'right';

export function makeId(prefix: string): string {
  const cryptoApi = globalThis.crypto;
  const raw =
    cryptoApi && typeof cryptoApi.randomUUID === 'function'
      ? cryptoApi.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`;
}

export function normalizeTitle(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function reorder<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function updateBoard(
  state: KandoState,
  boardId: string,
  updater: (board: Board) => Board,
): KandoState {
  let changed = false;
  const boards = state.boards.map((board) => {
    if (board.id !== boardId) return board;
    const draft = updater(board);
    if (draft === board) return board;
    changed = true;
    return { ...draft, updatedAt: new Date().toISOString() };
  });
  return changed ? { ...state, boards } : state;
}

function replaceCardInBoard(
  board: Board,
  listIndex: number,
  cardIndex: number,
  nextCard: Card,
): Board {
  const lists = board.lists.map((list, index) => {
    if (index !== listIndex) return list;
    return {
      ...list,
      cards: list.cards.map((card, indexInList) => (indexInList === cardIndex ? nextCard : card)),
    };
  });
  return { ...board, lists };
}

function mutateCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  updater: (card: Card) => Card,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const nextCard = updater(location.card);
    if (nextCard === location.card) return board;
    return replaceCardInBoard(board, location.listIndex, location.cardIndex, nextCard);
  });
}

/** Finds a card in a board and returns its list and position. */
export function locateCard(board: Board, cardId: string): CardLocation | null {
  for (let listIndex = 0; listIndex < board.lists.length; listIndex += 1) {
    const list = board.lists[listIndex];
    const cardIndex = list.cards.findIndex((card) => card.id === cardId);
    if (cardIndex >= 0) {
      return { list, listIndex, cardIndex, card: list.cards[cardIndex] };
    }
  }
  return null;
}

/** Finds a card anywhere in the workspace. */
export function findCard(state: KandoState, boardId: string, cardId: string): Card | null {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return null;
  return locateCard(board, cardId)?.card ?? null;
}

export function getBoardCardCount(board: Board): number {
  return board.lists.reduce((total, list) => total + list.cards.length, 0);
}

export function getChecklistProgress(card: Card): { done: number; total: number } {
  return {
    done: card.checklist.filter((item) => item.done).length,
    total: card.checklist.length,
  };
}

/* -------------------------------------------------------------------------- */
/* Boards                                                                      */
/* -------------------------------------------------------------------------- */

export function createBoard(state: KandoState, input: CreateBoardInput): KandoState {
  const title = normalizeTitle(input.title);
  if (!title) return state;
  const now = new Date().toISOString();
  const background: BackgroundId =
    input.background && input.background in BACKGROUND_BY_ID ? input.background : 'sunset';
  const board: Board = {
    id: input.id ?? makeId('board'),
    title,
    description: input.description?.trim() ?? '',
    background,
    starred: false,
    lists: [],
    createdAt: now,
    updatedAt: now,
  };
  return { ...state, boards: [board, ...state.boards] };
}

export function renameBoard(state: KandoState, boardId: string, title: string): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) =>
    board.title === nextTitle ? board : { ...board, title: nextTitle },
  );
}

export function setBoardBackground(
  state: KandoState,
  boardId: string,
  background: BackgroundId,
): KandoState {
  if (!(background in BACKGROUND_BY_ID)) return state;
  return updateBoard(state, boardId, (board) =>
    board.background === background ? board : { ...board, background },
  );
}

export function toggleBoardStar(state: KandoState, boardId: string): KandoState {
  return updateBoard(state, boardId, (board) => ({ ...board, starred: !board.starred }));
}

export function deleteBoard(state: KandoState, boardId: string): KandoState {
  const boards = state.boards.filter((board) => board.id !== boardId);
  return boards.length === state.boards.length ? state : { ...state, boards };
}

/* -------------------------------------------------------------------------- */
/* Lists                                                                       */
/* -------------------------------------------------------------------------- */

export function addList(
  state: KandoState,
  boardId: string,
  title: string,
  id: string = makeId('list'),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) => ({
    ...board,
    lists: [...board.lists, { id, title: nextTitle, cards: [] }],
  }));
}

export function renameList(
  state: KandoState,
  boardId: string,
  listId: string,
  title: string,
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) => {
    const index = board.lists.findIndex((list) => list.id === listId);
    if (index < 0 || board.lists[index].title === nextTitle) return board;
    const lists = board.lists.map((list, i) =>
      i === index ? { ...list, title: nextTitle } : list,
    );
    return { ...board, lists };
  });
}

export function deleteList(state: KandoState, boardId: string, listId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const lists = board.lists.filter((list) => list.id !== listId);
    return lists.length === board.lists.length ? board : { ...board, lists };
  });
}

export function moveList(
  state: KandoState,
  boardId: string,
  listId: string,
  targetIndex: number,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const from = board.lists.findIndex((list) => list.id === listId);
    if (from < 0) return board;
    const to = Math.max(0, Math.min(Math.trunc(targetIndex), board.lists.length - 1));
    if (from === to) return board;
    return { ...board, lists: reorder(board.lists, from, to) };
  });
}

export function shiftList(
  state: KandoState,
  boardId: string,
  listId: string,
  direction: 'left' | 'right',
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const index = board.lists.findIndex((list) => list.id === listId);
  if (index < 0) return state;
  const nextIndex = direction === 'left' ? index - 1 : index + 1;
  if (nextIndex < 0 || nextIndex >= board.lists.length) return state;
  return moveList(state, boardId, listId, nextIndex);
}

/* -------------------------------------------------------------------------- */
/* Cards                                                                       */
/* -------------------------------------------------------------------------- */

export function addCard(
  state: KandoState,
  boardId: string,
  listId: string,
  title: string,
  id: string = makeId('card'),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) => {
    const listIndex = board.lists.findIndex((list) => list.id === listId);
    if (listIndex < 0) return board;
    const card: Card = {
      id,
      title: nextTitle,
      description: '',
      labels: [],
      dueDate: null,
      checklist: [],
      comments: [],
      createdAt: new Date().toISOString(),
    };
    const lists = board.lists.map((list, index) =>
      index === listIndex ? { ...list, cards: [...list.cards, card] } : list,
    );
    return { ...board, lists };
  });
}

export function updateCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  patch: CardPatch,
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    let changed = false;
    const next: Card = { ...card };

    if (patch.title !== undefined) {
      const nextTitle = normalizeTitle(patch.title);
      if (nextTitle && nextTitle !== next.title) {
        next.title = nextTitle;
        changed = true;
      }
    }

    if (patch.description !== undefined && patch.description !== next.description) {
      next.description = patch.description;
      changed = true;
    }

    if (patch.labels !== undefined) {
      const unique = Array.from(new Set(patch.labels)).filter(
        (label): label is LabelId => label in LABEL_BY_ID,
      );
      if (
        unique.length !== next.labels.length ||
        unique.some((label, index) => label !== next.labels[index])
      ) {
        next.labels = unique;
        changed = true;
      }
    }

    if (patch.dueDate !== undefined) {
      const value = patch.dueDate;
      if (value === null) {
        if (next.dueDate !== null) {
          next.dueDate = null;
          changed = true;
        }
      } else if (isValidISODate(value)) {
        if (next.dueDate !== value) {
          next.dueDate = value;
          changed = true;
        }
      }
    }

    return changed ? next : card;
  });
}

export function deleteCard(state: KandoState, boardId: string, cardId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const lists = board.lists.map((list, index) =>
      index === location.listIndex
        ? { ...list, cards: list.cards.filter((card) => card.id !== cardId) }
        : list,
    );
    return { ...board, lists };
  });
}

/**
 * Moves a card to a target list and final index.
 * `targetIndex` is the card's index after it has been removed from its old spot.
 */
export function moveCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  targetListId: string,
  targetIndex: number,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const targetListIndex = board.lists.findIndex((list) => list.id === targetListId);
    if (targetListIndex < 0) return board;

    if (location.listIndex === targetListIndex) {
      const cards = location.list.cards;
      const finalIndex = Math.max(0, Math.min(Math.trunc(targetIndex), cards.length - 1));
      if (finalIndex === location.cardIndex) return board;
      const nextCards = reorder(cards, location.cardIndex, finalIndex);
      const lists = board.lists.map((list, index) =>
        index === location.listIndex ? { ...list, cards: nextCards } : list,
      );
      return { ...board, lists };
    }

    const sourceCards = location.list.cards.filter((card) => card.id !== cardId);
    const targetCards = board.lists[targetListIndex].cards;
    const insertAt = Math.max(0, Math.min(Math.trunc(targetIndex), targetCards.length));
    const nextTargetCards = [
      ...targetCards.slice(0, insertAt),
      location.card,
      ...targetCards.slice(insertAt),
    ];

    const lists = board.lists.map((list, index) => {
      if (index === location.listIndex) return { ...list, cards: sourceCards };
      if (index === targetListIndex) return { ...list, cards: nextTargetCards };
      return list;
    });
    return { ...board, lists };
  });
}

/** Keyboard-friendly card moves: up/down inside a list, left/right across lists. */
export function shiftCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  direction: MoveDirection,
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const location = locateCard(board, cardId);
  if (!location) return state;

  if (direction === 'up') {
    if (location.cardIndex === 0) return state;
    return moveCard(state, boardId, cardId, location.list.id, location.cardIndex - 1);
  }
  if (direction === 'down') {
    if (location.cardIndex >= location.list.cards.length - 1) return state;
    return moveCard(state, boardId, cardId, location.list.id, location.cardIndex + 1);
  }

  const targetListIndex = direction === 'left' ? location.listIndex - 1 : location.listIndex + 1;
  const targetList: BoardList | undefined = board.lists[targetListIndex];
  if (!targetList) return state;
  return moveCard(state, boardId, cardId, targetList.id, targetList.cards.length);
}

/* -------------------------------------------------------------------------- */
/* Checklist                                                                   */
/* -------------------------------------------------------------------------- */

export function addChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  text: string,
  id: string = makeId('item'),
): KandoState {
  const nextText = normalizeTitle(text);
  if (!nextText) return state;
  return mutateCard(state, boardId, cardId, (card) => ({
    ...card,
    checklist: [...card.checklist, { id, text: nextText, done: false }],
  }));
}

export function toggleChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  itemId: string,
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    if (!card.checklist.some((item) => item.id === itemId)) return card;
    return {
      ...card,
      checklist: card.checklist.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item,
      ),
    };
  });
}

export function deleteChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  itemId: string,
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklist.filter((item) => item.id !== itemId);
    return checklist.length === card.checklist.length ? card : { ...card, checklist };
  });
}

export function editChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  itemId: string,
  text: string,
): KandoState {
  const nextText = normalizeTitle(text);
  if (!nextText) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.checklist.find((item) => item.id === itemId);
    if (!target || target.text === nextText) return card;
    return {
      ...card,
      checklist: card.checklist.map((item: ChecklistItem) =>
        item.id === itemId ? { ...item, text: nextText } : item,
      ),
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Comments & settings                                                         */
/* -------------------------------------------------------------------------- */

export function addComment(
  state: KandoState,
  boardId: string,
  cardId: string,
  text: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const body = text.trim();
  if (!body) return state;
  const name = author.trim() || 'You';
  return mutateCard(state, boardId, cardId, (card) => ({
    ...card,
    comments: [
      ...card.comments,
      {
        id: makeId('comment'),
        author: name,
        text: body,
        createdAt: now.toISOString(),
      },
    ],
  }));
}

export function setDisplayName(state: KandoState, name: string): KandoState {
  const nextName = name.trim() || 'You';
  if (nextName === state.settings.displayName) return state;
  return { ...state, settings: { ...state.settings, displayName: nextName } };
}
