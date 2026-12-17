import type {
  ActivityEntry,
  Attachment,
  BackgroundId,
  Board,
  BoardList,
  BoardViewMode,
  Card,
  CardCover,
  CardLocation,
  CardPatch,
  Checklist,
  ChecklistItem,
  Density,
  KandoState,
  LabelDef,
  Member,
  ThemeMode,
} from '../types';
import { BACKGROUND_BY_ID } from './backgrounds';
import { isValidISODate } from './date';
import { makeId, nextIso, normalizeTitle } from './ids';
import {
  defaultLabels,
  isValidHexColor,
  makeInitials,
  nextMemberColor,
} from './labels';
import { MAX_FILE_BYTES } from './attachments';

export { makeId, normalizeTitle } from './ids';

export interface CreateBoardInput {
  title: string;
  description?: string;
  background?: BackgroundId;
  id?: string;
  labels?: LabelDef[];
  members?: Member[];
  lists?: BoardList[];
  starred?: boolean;
  view?: BoardViewMode;
}

export type MoveDirection = 'up' | 'down' | 'left' | 'right';

export const REACTION_EMOJIS = ['👍', '🎉', '❤️', '😄', '🤔', '👀'] as const;

const VIEW_MODES: BoardViewMode[] = ['board', 'list', 'calendar', 'archive'];

function cleanAuthor(author: string): string {
  return author.trim() || 'You';
}

function reorder<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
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
    return { ...draft, updatedAt: nextIso(board.updatedAt) };
  });
  return changed ? { ...state, boards, updatedAt: nextIso(state.updatedAt) } : state;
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
  updater: (card: Card, board: Board) => Card,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const nextCard = updater(location.card, board);
    if (nextCard === location.card) return board;
    return replaceCardInBoard(board, location.listIndex, location.cardIndex, nextCard);
  });
}

function appendActivities(
  card: Card,
  entries: Array<[type: string, message: string]>,
  author: string,
  now: Date,
): Card {
  if (entries.length === 0) return card;
  const name = cleanAuthor(author);
  const createdAt = now.toISOString();
  const additions: ActivityEntry[] = entries.map(([type, message]) => ({
    id: makeId('activity'),
    type,
    message,
    author: name,
    createdAt,
  }));
  return { ...card, activity: [...card.activity, ...additions] };
}

function logCard(
  card: Card,
  type: string,
  message: string,
  author: string,
  now: Date,
): Card {
  return appendActivities(card, [[type, message]], author, now);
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

export function getBoard(state: KandoState, boardId: string): Board | null {
  return state.boards.find((board) => board.id === boardId) ?? null;
}

/** Counts active cards in active lists. */
export function getBoardCardCount(board: Board): number {
  return board.lists.reduce(
    (total, list) =>
      total + (list.archived ? 0 : list.cards.filter((card) => !card.archived).length),
    0,
  );
}

export function getAllChecklistItems(card: Card): ChecklistItem[] {
  return card.checklists.flatMap((checklist) => checklist.items);
}

export function getChecklistProgress(card: Card): { done: number; total: number } {
  const items = getAllChecklistItems(card);
  return {
    done: items.filter((item) => item.done).length,
    total: items.length,
  };
}

export function getChecklistProgressFor(checklist: Checklist): { done: number; total: number } {
  return {
    done: checklist.items.filter((item) => item.done).length,
    total: checklist.items.length,
  };
}

export interface BoardChecklistRef {
  cardId: string;
  cardTitle: string;
  checklistId: string;
  checklistTitle: string;
  itemCount: number;
}

/** Lists every checklist on a board, for the "copy items from" picker. */
export function getBoardChecklists(board: Board, excludeCardId?: string): BoardChecklistRef[] {
  const refs: BoardChecklistRef[] = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (card.archived || card.id === excludeCardId) continue;
      for (const checklist of card.checklists) {
        refs.push({
          cardId: card.id,
          cardTitle: card.title,
          checklistId: checklist.id,
          checklistTitle: checklist.title,
          itemCount: checklist.items.length,
        });
      }
    }
  }
  return refs;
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
    starred: input.starred ?? false,
    labels: input.labels ? input.labels.map((label) => ({ ...label })) : defaultLabels(),
    members: input.members ? input.members.map((member) => ({ ...member })) : [],
    lists: input.lists ?? [],
    view: input.view && VIEW_MODES.includes(input.view) ? input.view : 'board',
    archived: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return { ...state, boards: [board, ...state.boards], updatedAt: nextIso(state.updatedAt) };
}

export function addBoard(state: KandoState, board: Board): KandoState {
  return { ...state, boards: [board, ...state.boards], updatedAt: nextIso(state.updatedAt) };
}

export function renameBoard(state: KandoState, boardId: string, title: string): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) =>
    board.title === nextTitle ? board : { ...board, title: nextTitle },
  );
}

export function setBoardDescription(
  state: KandoState,
  boardId: string,
  description: string,
): KandoState {
  const nextDescription = description.trim();
  return updateBoard(state, boardId, (board) =>
    board.description === nextDescription ? board : { ...board, description: nextDescription },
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

export function setBoardView(
  state: KandoState,
  boardId: string,
  view: BoardViewMode,
): KandoState {
  if (!VIEW_MODES.includes(view)) return state;
  return updateBoard(state, boardId, (board) => (board.view === view ? board : { ...board, view }));
}

export function archiveBoard(
  state: KandoState,
  boardId: string,
  _author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) =>
    board.archived ? board : { ...board, archived: true, archivedAt: now.toISOString() },
  );
}

export function restoreBoard(state: KandoState, boardId: string): KandoState {
  return updateBoard(state, boardId, (board) =>
    board.archived ? { ...board, archived: false, archivedAt: null } : board,
  );
}

/** Permanently removes a board. */
export function deleteBoard(state: KandoState, boardId: string): KandoState {
  const boards = state.boards.filter((board) => board.id !== boardId);
  return boards.length === state.boards.length
    ? state
    : { ...state, boards, updatedAt: nextIso(state.updatedAt) };
}

export function cloneCard(
  card: Card,
  options: {
    title?: string;
    now?: Date;
    activityMessage?: string;
    author?: string;
  } = {},
): Card {
  const now = options.now ?? new Date();
  const iso = now.toISOString();
  return {
    ...card,
    id: makeId('card'),
    title: options.title ?? card.title,
    labels: [...card.labels],
    members: [...card.members],
    checklists: card.checklists.map((checklist) => ({
      id: makeId('checklist'),
      title: checklist.title,
      items: checklist.items.map((item) => ({ ...item, id: makeId('item') })),
    })),
    comments: card.comments.map((comment) => ({
      ...comment,
      id: makeId('comment'),
      reactions: Object.fromEntries(
        Object.entries(comment.reactions).map(([emoji, names]) => [emoji, [...names]]),
      ),
    })),
    attachments: card.attachments.map((file) => ({ ...file, id: makeId('attachment') })),
    cover: card.cover ? { ...card.cover } : null,
    activity: [
      {
        id: makeId('activity'),
        type: 'created',
        message: options.activityMessage ?? 'created this card',
        author: cleanAuthor(options.author ?? 'You'),
        createdAt: iso,
      },
    ],
    archived: false,
    archivedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
}

function cloneList(list: BoardList, options: { title?: string; now?: Date; author?: string; sourceLabel?: string } = {}): BoardList {
  const now = options.now ?? new Date();
  return {
    id: makeId('list'),
    title: options.title ?? list.title,
    cards: list.cards.map((card) =>
      cloneCard(card, {
        now,
        author: options.author,
        activityMessage: options.sourceLabel
          ? `duplicated from list “${options.sourceLabel}”`
          : 'created this card',
      }),
    ),
    archived: false,
    archivedAt: null,
  };
}

/** Copies a board with fresh ids for the board, lists, cards, and nested items. */
export function cloneBoardWithFreshIds(
  board: Board,
  options: { title?: string; now?: Date; author?: string; preserveStarred?: boolean } = {},
): Board {
  const now = options.now ?? new Date();
  const iso = now.toISOString();
  return {
    ...board,
    id: makeId('board'),
    title: options.title ?? board.title,
    starred: options.preserveStarred ? board.starred : false,
    labels: board.labels.map((label) => ({ ...label })),
    members: board.members.map((member) => ({ ...member })),
    lists: board.lists.map((list) =>
      cloneList(list, { now, author: options.author, sourceLabel: board.title }),
    ),
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
}

export function duplicateBoard(
  state: KandoState,
  boardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const index = state.boards.findIndex((board) => board.id === boardId);
  if (index < 0) return state;
  const source = state.boards[index];
  const copy = cloneBoardWithFreshIds(source, {
    title: `${source.title} (copy)`,
    now,
    author,
  });
  const boards = [...state.boards];
  boards.splice(index + 1, 0, copy);
  return { ...state, boards, updatedAt: nextIso(state.updatedAt) };
}

/* -------------------------------------------------------------------------- */
/* Labels and members                                                          */
/* -------------------------------------------------------------------------- */

export function addLabel(
  state: KandoState,
  boardId: string,
  name: string,
  color: string,
  id: string = makeId('label'),
): KandoState {
  const nextName = normalizeTitle(name);
  if (!nextName) return state;
  const nextColor = isValidHexColor(color) ? color : '#8A8F8B';
  return updateBoard(state, boardId, (board) => {
    if (board.labels.some((label) => label.name.toLowerCase() === nextName.toLowerCase())) {
      return board;
    }
    return { ...board, labels: [...board.labels, { id, name: nextName, color: nextColor }] };
  });
}

export function renameLabel(
  state: KandoState,
  boardId: string,
  labelId: string,
  name: string,
): KandoState {
  const nextName = normalizeTitle(name);
  if (!nextName) return state;
  return updateBoard(state, boardId, (board) => {
    const target = board.labels.find((label) => label.id === labelId);
    if (!target || target.name === nextName) return board;
    if (
      board.labels.some(
        (label) => label.id !== labelId && label.name.toLowerCase() === nextName.toLowerCase(),
      )
    ) {
      return board;
    }
    return {
      ...board,
      labels: board.labels.map((label) =>
        label.id === labelId ? { ...label, name: nextName } : label,
      ),
    };
  });
}

export function recolorLabel(
  state: KandoState,
  boardId: string,
  labelId: string,
  color: string,
): KandoState {
  if (!isValidHexColor(color)) return state;
  return updateBoard(state, boardId, (board) => {
    const target = board.labels.find((label) => label.id === labelId);
    if (!target || target.color === color) return board;
    return {
      ...board,
      labels: board.labels.map((label) =>
        label.id === labelId ? { ...label, color } : label,
      ),
    };
  });
}

/** Deletes a label and removes it from every card on the board. */
export function deleteLabel(
  state: KandoState,
  boardId: string,
  labelId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.labels.find((label) => label.id === labelId);
    if (!target) return board;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!card.labels.includes(labelId)) return card;
        const next = logCard(
          {
            ...card,
            labels: card.labels.filter((id) => id !== labelId),
            updatedAt: nextIso(card.updatedAt),
          },
          'labels',
          `removed label “${target.name}”`,
          author,
          now,
        );
        return next;
      }),
    }));
    return { ...board, labels: board.labels.filter((label) => label.id !== labelId), lists };
  });
}

export function addMember(
  state: KandoState,
  boardId: string,
  name: string,
  color?: string,
  id: string = makeId('member'),
): KandoState {
  const nextName = normalizeTitle(name);
  if (!nextName) return state;
  return updateBoard(state, boardId, (board) => {
    if (board.members.some((member) => member.name.toLowerCase() === nextName.toLowerCase())) {
      return board;
    }
    const member: Member = {
      id,
      name: nextName,
      color: color && isValidHexColor(color) ? color : nextMemberColor(board.members.length),
      initials: makeInitials(nextName),
    };
    return { ...board, members: [...board.members, member] };
  });
}

export function renameMember(
  state: KandoState,
  boardId: string,
  memberId: string,
  name: string,
): KandoState {
  const nextName = normalizeTitle(name);
  if (!nextName) return state;
  return updateBoard(state, boardId, (board) => {
    const target = board.members.find((member) => member.id === memberId);
    if (!target || target.name === nextName) return board;
    return {
      ...board,
      members: board.members.map((member) =>
        member.id === memberId
          ? { ...member, name: nextName, initials: makeInitials(nextName) }
          : member,
      ),
    };
  });
}

export function recolorMember(
  state: KandoState,
  boardId: string,
  memberId: string,
  color: string,
): KandoState {
  if (!isValidHexColor(color)) return state;
  return updateBoard(state, boardId, (board) => {
    const target = board.members.find((member) => member.id === memberId);
    if (!target || target.color === color) return board;
    return {
      ...board,
      members: board.members.map((member) =>
        member.id === memberId ? { ...member, color } : member,
      ),
    };
  });
}

/** Deletes a member and unassigns them from every card on the board. */
export function deleteMember(
  state: KandoState,
  boardId: string,
  memberId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.members.find((member) => member.id === memberId);
    if (!target) return board;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!card.members.includes(memberId)) return card;
        return logCard(
          {
            ...card,
            members: card.members.filter((id) => id !== memberId),
            updatedAt: nextIso(card.updatedAt),
          },
          'members',
          `unassigned ${target.name}`,
          author,
          now,
        );
      }),
    }));
    return { ...board, members: board.members.filter((member) => member.id !== memberId), lists };
  });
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
    lists: [...board.lists, { id, title: nextTitle, cards: [], archived: false, archivedAt: null }],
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

/** Permanently removes a list and its cards. */
export function deleteList(state: KandoState, boardId: string, listId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const lists = board.lists.filter((list) => list.id !== listId);
    return lists.length === board.lists.length ? board : { ...board, lists };
  });
}

export function archiveList(
  state: KandoState,
  boardId: string,
  listId: string,
  _author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.lists.find((list) => list.id === listId);
    if (!target || target.archived) return board;
    return {
      ...board,
      lists: board.lists.map((list) =>
        list.id === listId ? { ...list, archived: true, archivedAt: now.toISOString() } : list,
      ),
    };
  });
}

export function restoreList(state: KandoState, boardId: string, listId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.lists.find((list) => list.id === listId);
    if (!target || !target.archived) return board;
    return {
      ...board,
      lists: board.lists.map((list) =>
        list.id === listId ? { ...list, archived: false, archivedAt: null } : list,
      ),
    };
  });
}

export function duplicateList(
  state: KandoState,
  boardId: string,
  listId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const index = board.lists.findIndex((list) => list.id === listId);
    if (index < 0) return board;
    const source = board.lists[index];
    const copy = cloneList(source, {
      title: `${source.title} (copy)`,
      now,
      author,
      sourceLabel: source.title,
    });
    const lists = [...board.lists];
    lists.splice(index + 1, 0, copy);
    return { ...board, lists };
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
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) => {
    const listIndex = board.lists.findIndex((list) => list.id === listId);
    if (listIndex < 0 || board.lists[listIndex].archived) return board;
    const iso = now.toISOString();
    const card: Card = {
      id,
      title: nextTitle,
      description: '',
      labels: [],
      members: [],
      startDate: null,
      dueDate: null,
      dueDone: false,
      checklists: [],
      comments: [],
      attachments: [],
      cover: null,
      activity: [
        {
          id: makeId('activity'),
          type: 'created',
          message: 'created this card',
          author: cleanAuthor(author),
          createdAt: iso,
        },
      ],
      archived: false,
      archivedAt: null,
      createdAt: iso,
      updatedAt: iso,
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
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card, board) => {
    let changed = false;
    const next: Card = { ...card };
    const logs: Array<[string, string]> = [];

    if (patch.title !== undefined) {
      const nextTitle = normalizeTitle(patch.title);
      if (nextTitle && nextTitle !== next.title) {
        next.title = nextTitle;
        changed = true;
        logs.push(['renamed', `renamed this card to “${nextTitle}”`]);
      }
    }

    if (patch.description !== undefined && patch.description !== next.description) {
      next.description = patch.description;
      changed = true;
      logs.push(['description', 'edited the description']);
    }

    if (patch.labels !== undefined) {
      const validIds = new Set(board.labels.map((label) => label.id));
      const unique = Array.from(new Set(patch.labels)).filter((label) => validIds.has(label));
      if (!sameStringArray(unique, next.labels)) {
        next.labels = unique;
        changed = true;
        logs.push([
          'labels',
          unique.length === 0 ? 'cleared labels' : 'updated labels',
        ]);
      }
    }

    if (patch.members !== undefined) {
      const validIds = new Set(board.members.map((member) => member.id));
      const unique = Array.from(new Set(patch.members)).filter((member) => validIds.has(member));
      if (!sameStringArray(unique, next.members)) {
        next.members = unique;
        changed = true;
        logs.push([
          'members',
          unique.length === 0 ? 'cleared members' : 'updated members',
        ]);
      }
    }

    if (patch.startDate !== undefined) {
      const value = patch.startDate;
      if (value === null) {
        if (next.startDate !== null) {
          next.startDate = null;
          changed = true;
          logs.push(['dates', 'cleared the start date']);
        }
      } else if (isValidISODate(value) && next.startDate !== value) {
        next.startDate = value;
        changed = true;
        logs.push(['dates', `set the start date to ${value}`]);
      }
    }

    if (patch.dueDate !== undefined) {
      const value = patch.dueDate;
      if (value === null) {
        if (next.dueDate !== null || next.dueDone) {
          next.dueDate = null;
          next.dueDone = false;
          changed = true;
          logs.push(['dates', 'cleared the due date']);
        }
      } else if (isValidISODate(value) && next.dueDate !== value) {
        next.dueDate = value;
        changed = true;
        logs.push(['dates', `set the due date to ${value}`]);
      }
    }

    if (patch.dueDone !== undefined && patch.dueDone !== next.dueDone) {
      if (patch.dueDone && !next.dueDate) {
        // A done tick needs a due date.
      } else {
        next.dueDone = patch.dueDone;
        changed = true;
        logs.push([
          'dates',
          patch.dueDone ? 'marked the due date done' : 'reopened the due date',
        ]);
      }
    }

    if (patch.cover !== undefined) {
      const incoming = patch.cover;
      let nextCover: CardCover | null = null;
      if (incoming !== null) {
        if (
          incoming &&
          (incoming.type === 'color' || incoming.type === 'gradient' || incoming.type === 'image') &&
          typeof incoming.value === 'string' &&
          incoming.value.length > 0
        ) {
          nextCover = { type: incoming.type, value: incoming.value };
        } else {
          nextCover = next.cover;
        }
      }
      const sameCover =
        (nextCover === null && next.cover === null) ||
        (nextCover !== null &&
          next.cover !== null &&
          nextCover.type === next.cover.type &&
          nextCover.value === next.cover.value);
      if (!sameCover) {
        next.cover = nextCover;
        changed = true;
        logs.push(['cover', nextCover ? 'changed the cover' : 'removed the cover']);
      }
    }

    if (!changed) return card;
    next.updatedAt = nextIso(card.updatedAt);
    return appendActivities(next, logs, author, now);
  });
}

/** Permanently removes a card. */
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

export function archiveCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location || location.card.archived) return board;
    const next: Card = logCard(
      {
        ...location.card,
        archived: true,
        archivedAt: now.toISOString(),
        updatedAt: nextIso(location.card.updatedAt),
      },
      'archive',
      'archived this card',
      author,
      now,
    );
    // Keep archived cards at the end of the list so visible card indexes stay stable.
    const lists = board.lists.map((list, index) =>
      index === location.listIndex
        ? { ...list, cards: [...list.cards.filter((card) => card.id !== cardId), next] }
        : list,
    );
    return { ...board, lists };
  });
}

export function restoreCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    if (!card.archived) return card;
    const next: Card = {
      ...card,
      archived: false,
      archivedAt: null,
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'archive', 'restored this card from the archive', author, now);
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
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location || location.card.archived) return board;
    const targetListIndex = board.lists.findIndex((list) => list.id === targetListId);
    if (targetListIndex < 0) return board;
    const targetList = board.lists[targetListIndex];
    if (targetList.archived) return board;

    if (location.listIndex === targetListIndex) {
      const visible = location.list.cards.filter((card) => !card.archived);
      const archived = location.list.cards.filter((card) => card.archived);
      const visibleIndex = visible.findIndex((card) => card.id === cardId);
      const finalIndex = Math.max(0, Math.min(Math.trunc(targetIndex), visible.length - 1));
      if (finalIndex === visibleIndex) return board;
      const nextCards = [...reorder(visible, visibleIndex, finalIndex), ...archived];
      const lists = board.lists.map((list, index) =>
        index === location.listIndex ? { ...list, cards: nextCards } : list,
      );
      return { ...board, lists };
    }

    const movedCard = logCard(
      {
        ...location.card,
        updatedAt: nextIso(location.card.updatedAt),
      },
      'moved',
      `moved from “${location.list.title}” to “${targetList.title}”`,
      author,
      now,
    );
    const sourceCards = location.list.cards.filter((card) => card.id !== cardId);
    const targetVisible = targetList.cards.filter((card) => !card.archived);
    const targetArchived = targetList.cards.filter((card) => card.archived);
    const insertAt = Math.max(0, Math.min(Math.trunc(targetIndex), targetVisible.length));
    const nextTargetCards = [
      ...targetVisible.slice(0, insertAt),
      movedCard,
      ...targetVisible.slice(insertAt),
      ...targetArchived,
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
  if (!location || location.card.archived) return state;
  const visible = location.list.cards.filter((card) => !card.archived);
  const visibleIndex = visible.findIndex((card) => card.id === cardId);
  if (visibleIndex < 0) return state;

  if (direction === 'up') {
    if (visibleIndex === 0) return state;
    return moveCard(state, boardId, cardId, location.list.id, visibleIndex - 1);
  }
  if (direction === 'down') {
    if (visibleIndex >= visible.length - 1) return state;
    return moveCard(state, boardId, cardId, location.list.id, visibleIndex + 1);
  }

  const targetListIndex = direction === 'left' ? location.listIndex - 1 : location.listIndex + 1;
  const targetList: BoardList | undefined = board.lists[targetListIndex];
  if (!targetList || targetList.archived) return state;
  return moveCard(
    state,
    boardId,
    cardId,
    targetList.id,
    targetList.cards.filter((card) => !card.archived).length,
  );
}

export function duplicateCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const copy = cloneCard(location.card, {
      title: `${location.card.title} (copy)`,
      now,
      author,
      activityMessage: `duplicated from “${location.card.title}”`,
    });
    const lists = board.lists.map((list, index) => {
      if (index !== location.listIndex) return list;
      const visible = list.cards.filter((card) => !card.archived);
      const archived = list.cards.filter((card) => card.archived);
      const visibleIndex = visible.findIndex((card) => card.id === cardId);
      const insertAt = visibleIndex >= 0 ? visibleIndex + 1 : visible.length;
      const cards = [...visible.slice(0, insertAt), copy, ...visible.slice(insertAt), ...archived];
      return { ...list, cards };
    });
    return { ...board, lists };
  });
}

/** Moves a card to another board (or another list on the same board). */
export function moveCardToBoard(
  state: KandoState,
  sourceBoardId: string,
  cardId: string,
  targetBoardId: string,
  targetListId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const sourceBoard = state.boards.find((board) => board.id === sourceBoardId);
  const targetBoard = state.boards.find((board) => board.id === targetBoardId);
  if (!sourceBoard || !targetBoard) return state;
  const sourceLocation = locateCard(sourceBoard, cardId);
  if (!sourceLocation) return state;
  const targetList = targetBoard.lists.find((list) => list.id === targetListId);
  if (!targetList || targetList.archived) return state;

  if (sourceBoardId === targetBoardId) {
    return moveCard(state, sourceBoardId, cardId, targetListId, targetList.cards.length, author, now);
  }

  const mapLabels = (ids: string[]): string[] => {
    const mapped: string[] = [];
    for (const id of ids) {
      const sourceLabel = sourceBoard.labels.find((label) => label.id === id);
      if (!sourceLabel) continue;
      const targetLabel =
        targetBoard.labels.find((label) => label.id === id) ??
        targetBoard.labels.find(
          (label) => label.name.toLowerCase() === sourceLabel.name.toLowerCase(),
        );
      if (targetLabel && !mapped.includes(targetLabel.id)) mapped.push(targetLabel.id);
    }
    return mapped;
  };
  const mapMembers = (ids: string[]): string[] => {
    const mapped: string[] = [];
    for (const id of ids) {
      const sourceMember = sourceBoard.members.find((member) => member.id === id);
      if (!sourceMember) continue;
      const targetMember =
        targetBoard.members.find((member) => member.id === id) ??
        targetBoard.members.find(
          (member) => member.name.toLowerCase() === sourceMember.name.toLowerCase(),
        );
      if (targetMember && !mapped.includes(targetMember.id)) mapped.push(targetMember.id);
    }
    return mapped;
  };

  const moved = cloneCard(sourceLocation.card, {
    now,
    author,
    activityMessage: `moved from board “${sourceBoard.title}”`,
  });
  moved.labels = mapLabels(sourceLocation.card.labels);
  moved.members = mapMembers(sourceLocation.card.members);

  const boards = state.boards.map((board) => {
    if (board.id === sourceBoardId) {
      return {
        ...board,
        lists: board.lists.map((list) =>
          list.id === sourceLocation.list.id
            ? { ...list, cards: list.cards.filter((card) => card.id !== cardId) }
            : list,
        ),
        updatedAt: nextIso(board.updatedAt),
      };
    }
    if (board.id === targetBoardId) {
      return {
        ...board,
        lists: board.lists.map((list) =>
          list.id === targetListId
            ? {
                ...list,
                cards: [
                  ...list.cards.filter((card) => !card.archived),
                  moved,
                  ...list.cards.filter((card) => card.archived),
                ],
              }
            : list,
        ),
        updatedAt: nextIso(board.updatedAt),
      };
    }
    return board;
  });
  return { ...state, boards, updatedAt: nextIso(state.updatedAt) };
}

/* -------------------------------------------------------------------------- */
/* Checklists                                                                  */
/* -------------------------------------------------------------------------- */

export function addChecklist(
  state: KandoState,
  boardId: string,
  cardId: string,
  title: string = 'Checklist',
  author: string = 'You',
  id: string = makeId('checklist'),
  now: Date = new Date(),
): KandoState {
  const nextTitle = normalizeTitle(title) || 'Checklist';
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist: Checklist = { id, title: nextTitle, items: [] };
    const next: Card = {
      ...card,
      checklists: [...card.checklists, checklist],
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `added checklist “${nextTitle}”`, author, now);
  });
}

export function renameChecklist(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  title: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.checklists.find((checklist) => checklist.id === checklistId);
    if (!target || target.title === nextTitle) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((checklist) =>
        checklist.id === checklistId ? { ...checklist, title: nextTitle } : checklist,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `renamed checklist to “${nextTitle}”`, author, now);
  });
}

export function deleteChecklist(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.checklists.find((checklist) => checklist.id === checklistId);
    if (!target) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.filter((checklist) => checklist.id !== checklistId),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `deleted checklist “${target.title}”`, author, now);
  });
}

export function addChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  text: string,
  id: string = makeId('item'),
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const nextText = normalizeTitle(text);
  if (!nextText) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklists.find((item) => item.id === checklistId);
    if (!checklist) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((item) =>
        item.id === checklistId
          ? { ...item, items: [...item.items, { id, text: nextText, done: false }] }
          : item,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `added “${nextText}” to ${checklist.title}`, author, now);
  });
}

export function toggleChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  itemId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklists.find((item) => item.id === checklistId);
    const target = checklist?.items.find((item) => item.id === itemId);
    if (!checklist || !target) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((item) =>
        item.id === checklistId
          ? {
              ...item,
              items: item.items.map((entry) =>
                entry.id === itemId ? { ...entry, done: !entry.done } : entry,
              ),
            }
          : item,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(
      next,
      'checklist',
      target.done ? `unchecked “${target.text}”` : `checked off “${target.text}”`,
      author,
      now,
    );
  });
}

export function deleteChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  itemId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklists.find((item) => item.id === checklistId);
    const target = checklist?.items.find((item) => item.id === itemId);
    if (!checklist || !target) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((item) =>
        item.id === checklistId
          ? { ...item, items: item.items.filter((entry) => entry.id !== itemId) }
          : item,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `deleted checklist item “${target.text}”`, author, now);
  });
}

export function editChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  itemId: string,
  text: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const nextText = normalizeTitle(text);
  if (!nextText) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklists.find((item) => item.id === checklistId);
    const target = checklist?.items.find((item) => item.id === itemId);
    if (!checklist || !target || target.text === nextText) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((item) =>
        item.id === checklistId
          ? {
              ...item,
              items: item.items.map((entry) =>
                entry.id === itemId ? { ...entry, text: nextText } : entry,
              ),
            }
          : item,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', `renamed checklist item to “${nextText}”`, author, now);
  });
}

export function reorderChecklistItem(
  state: KandoState,
  boardId: string,
  cardId: string,
  checklistId: string,
  itemId: string,
  direction: 'up' | 'down',
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const checklist = card.checklists.find((item) => item.id === checklistId);
    if (!checklist) return card;
    const from = checklist.items.findIndex((item) => item.id === itemId);
    if (from < 0) return card;
    const to = direction === 'up' ? from - 1 : from + 1;
    if (to < 0 || to >= checklist.items.length) return card;
    const next: Card = {
      ...card,
      checklists: card.checklists.map((item) =>
        item.id === checklistId ? { ...item, items: reorder(item.items, from, to) } : item,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'checklist', 'reordered checklist items', author, now);
  });
}

/** Copies unchecked items from another checklist on the board into a checklist. */
export function copyChecklistItems(
  state: KandoState,
  boardId: string,
  targetCardId: string,
  targetChecklistId: string,
  sourceCardId: string,
  sourceChecklistId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const sourceLocation = locateCard(board, sourceCardId);
    const targetLocation = locateCard(board, targetCardId);
    if (!sourceLocation || !targetLocation) return board;
    if (sourceCardId === targetCardId && sourceChecklistId === targetChecklistId) return board;
    const sourceChecklist = sourceLocation.card.checklists.find(
      (checklist) => checklist.id === sourceChecklistId,
    );
    const targetChecklist = targetLocation.card.checklists.find(
      (checklist) => checklist.id === targetChecklistId,
    );
    if (!sourceChecklist || !targetChecklist || sourceChecklist.items.length === 0) return board;

    const copied: ChecklistItem[] = sourceChecklist.items.map((item) => ({
      id: makeId('item'),
      text: item.text,
      done: false,
    }));
    const nextCard: Card = logCard(
      {
        ...targetLocation.card,
        checklists: targetLocation.card.checklists.map((checklist) =>
          checklist.id === targetChecklistId
            ? { ...checklist, items: [...checklist.items, ...copied] }
            : checklist,
        ),
        updatedAt: nextIso(targetLocation.card.updatedAt),
      },
      'checklist',
      `copied ${copied.length} ${copied.length === 1 ? 'item' : 'items'} from “${sourceChecklist.title}”`,
      author,
      now,
    );
    return replaceCardInBoard(board, targetLocation.listIndex, targetLocation.cardIndex, nextCard);
  });
}

/* -------------------------------------------------------------------------- */
/* Comments, reactions, attachments                                            */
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
  const name = cleanAuthor(author);
  return mutateCard(state, boardId, cardId, (card) => {
    const next: Card = {
      ...card,
      comments: [
        ...card.comments,
        {
          id: makeId('comment'),
          author: name,
          text: body,
          createdAt: now.toISOString(),
          editedAt: null,
          reactions: {},
        },
      ],
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'comment', 'commented', name, now);
  });
}

export function editComment(
  state: KandoState,
  boardId: string,
  cardId: string,
  commentId: string,
  text: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const body = text.trim();
  if (!body) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.comments.find((comment) => comment.id === commentId);
    if (!target || target.text === body) return card;
    const next: Card = {
      ...card,
      comments: card.comments.map((comment) =>
        comment.id === commentId
          ? { ...comment, text: body, editedAt: now.toISOString() }
          : comment,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'comment', 'edited a comment', author, now);
  });
}

export function deleteComment(
  state: KandoState,
  boardId: string,
  cardId: string,
  commentId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    if (!card.comments.some((comment) => comment.id === commentId)) return card;
    const next: Card = {
      ...card,
      comments: card.comments.filter((comment) => comment.id !== commentId),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'comment', 'deleted a comment', author, now);
  });
}

export function toggleCommentReaction(
  state: KandoState,
  boardId: string,
  cardId: string,
  commentId: string,
  emoji: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const name = cleanAuthor(author);
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.comments.find((comment) => comment.id === commentId);
    if (!target) return card;
    const current = target.reactions[emoji] ?? [];
    const has = current.includes(name);
    const nextNames = has ? current.filter((item) => item !== name) : [...current, name];
    const reactions: Record<string, string[]> = { ...target.reactions };
    if (nextNames.length === 0) delete reactions[emoji];
    else reactions[emoji] = nextNames;
    const next: Card = {
      ...card,
      comments: card.comments.map((comment) =>
        comment.id === commentId ? { ...comment, reactions } : comment,
      ),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(
      next,
      'comment',
      has ? `removed ${emoji} from a comment` : `reacted ${emoji} to a comment`,
      name,
      now,
    );
  });
}

export function addAttachment(
  state: KandoState,
  boardId: string,
  cardId: string,
  input: { name: string; mime: string; size: number; dataUrl: string },
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const name = input.name.trim();
  if (!name || !input.dataUrl) return state;
  if (input.size > MAX_FILE_BYTES || input.size <= 0) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const attachment: Attachment = {
      id: makeId('attachment'),
      name,
      mime: input.mime || 'application/octet-stream',
      size: input.size,
      dataUrl: input.dataUrl,
      createdAt: now.toISOString(),
    };
    const next: Card = {
      ...card,
      attachments: [...card.attachments, attachment],
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'attachment', `attached “${name}”`, author, now);
  });
}

export function deleteAttachment(
  state: KandoState,
  boardId: string,
  cardId: string,
  attachmentId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const target = card.attachments.find((file) => file.id === attachmentId);
    if (!target) return card;
    const next: Card = {
      ...card,
      attachments: card.attachments.filter((file) => file.id !== attachmentId),
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'attachment', `removed attachment “${target.name}”`, author, now);
  });
}

/* -------------------------------------------------------------------------- */
/* Settings                                                                    */
/* -------------------------------------------------------------------------- */

export function setDisplayName(state: KandoState, name: string): KandoState {
  const nextName = name.trim() || 'You';
  if (nextName === state.settings.displayName) return state;
  return {
    ...state,
    settings: { ...state.settings, displayName: nextName },
    updatedAt: nextIso(state.updatedAt),
  };
}

export function setTheme(state: KandoState, theme: ThemeMode): KandoState {
  if (state.settings.appearance.theme === theme) return state;
  return {
    ...state,
    settings: {
      ...state.settings,
      appearance: { ...state.settings.appearance, theme },
    },
    updatedAt: nextIso(state.updatedAt),
  };
}

export function setDensity(state: KandoState, density: Density): KandoState {
  if (state.settings.appearance.density === density) return state;
  return {
    ...state,
    settings: {
      ...state.settings,
      appearance: { ...state.settings.appearance, density },
    },
    updatedAt: nextIso(state.updatedAt),
  };
}
