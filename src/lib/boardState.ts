import type {
  ActivityEntry,
  BoardAutomation,
  CardVersion,
  Attachment,
  BackgroundId,
  Board,
  BoardList,
  BoardRole,
  BoardViewMode,
  BoardVisibility,
  Card,
  CardCover,
  CardLocation,
  CardPatch,
  Checklist,
  ChecklistItem,
  CustomFieldValue,
  Density,
  KandoState,
  LabelDef,
  LinkPreview,
  Member,
  Priority,
  VideoProvider,
  ThemeMode,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';
import { BACKGROUND_BY_ID, normalizeListColor } from './backgrounds';
import { isValidISODate } from './date';
import { makeId, nextIso, normalizeTitle } from './ids';
import {
  defaultLabels,
  isValidHexColor,
  makeInitials,
  nextMemberColor,
} from './labels';
import { nextRecurrenceDueDate } from './recurrence';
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

const VIEW_MODES: BoardViewMode[] = ['board', 'list', 'calendar', 'dashboard', 'timeline', 'archive'];

function emptyAutomation(): BoardAutomation {
  return { rules: [], log: [], scheduled: {}, fired: {} };
}

function snapshotVersion(card: Card, author: string, now: Date): CardVersion {
  return {
    id: makeId('version'),
    title: card.title,
    description: card.description,
    savedAt: now.toISOString(),
    author: cleanAuthor(author),
  };
}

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

export function updateBoard(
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

export function mutateCard(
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

export function logCard(
  card: Card,
  type: string,
  message: string,
  author: string,
  now: Date,
): Card {
  return appendActivities(card, [[type, message]], author, now);
}

const BOARD_ACTIVITY_LIMIT = 300;

/** Appends one entry to a board's activity log. */
export function logBoardActivity(
  board: Board,
  type: string,
  message: string,
  author: string = 'You',
  now: Date = new Date(),
): Board {
  const entry: ActivityEntry = {
    id: makeId('activity'),
    type,
    message,
    author: cleanAuthor(author),
    createdAt: now.toISOString(),
  };
  const activity = [...board.activity, entry];
  if (activity.length > BOARD_ACTIVITY_LIMIT) {
    activity.splice(0, activity.length - BOARD_ACTIVITY_LIMIT);
  }
  return { ...board, activity };
}

function workspaceRoleToBoardRole(role: WorkspaceRole): BoardRole {
  if (role === 'Admin') return 'admin';
  if (role === 'Observer') return 'observer';
  if (role === 'Guest') return 'guest';
  return 'member';
}

function activeWorkspace(state: KandoState): Workspace | undefined {
  return state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId) ?? state.workspaces[0];
}

/** Makes sure a board member also exists in the workspace member list. */
export function ensureWorkspaceMember(
  state: KandoState,
  member: Member,
): { state: KandoState; member: WorkspaceMember } {
  const workspace = activeWorkspace(state);
  if (!workspace) {
    return {
      state,
      member: { ...member, email: '', role: 'Member' },
    };
  }
  const existing = workspace.members.find((item) => item.id === member.id);
  if (existing) return { state, member: existing };
  const displayLower = state.settings.displayName.trim().toLowerCase();
  const hasAdmin = workspace.members.some((item) => item.role === 'Admin');
  const role: WorkspaceRole =
    member.name.trim().toLowerCase() === displayLower || !hasAdmin ? 'Admin' : 'Member';
  const nextMember: WorkspaceMember = { ...member, email: '', role };
  const workspaces = state.workspaces.map((item) =>
    item.id === workspace.id ? { ...item, members: [...item.members, nextMember] } : item,
  );
  return { state: { ...state, workspaces }, member: nextMember };
}

function defaultCardFields(): Pick<
  Card,
  | 'priority'
  | 'customFields'
  | 'history'
  | 'recurrence'
  | 'links'
  | 'parentId'
  | 'subtaskDone'
  | 'votes'
  | 'watchers'
  | 'time'
  | 'linkPreviews'
> {
  return {
    priority: 'none',
    customFields: {},
    history: [],
    recurrence: { frequency: 'none', endDate: null },
    links: [],
    parentId: null,
    subtaskDone: false,
    votes: [],
    watchers: [],
    time: { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
    linkPreviews: {},
  };
}

function defaultListFields(): Pick<
  BoardList,
  'description' | 'wipLimit' | 'collapsed' | 'isDoneList' | 'sort' | 'color'
> {
  return { description: '', wipLimit: null, collapsed: false, isDoneList: false, sort: null, color: null };
}

const VIDEO_PROVIDERS: VideoProvider[] = ['youtube', 'vimeo', 'loom', 'direct'];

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
  const workspace = activeWorkspace(state);
  const background: BackgroundId =
    input.background && input.background in BACKGROUND_BY_ID ? input.background : 'sunset';
  const board: Board = {
    id: input.id ?? makeId('board'),
    workspaceId: workspace?.id ?? state.activeWorkspaceId,
    collectionId: null,
    title,
    description: input.description?.trim() ?? '',
    visibility: 'workspace',
    background,
    starred: input.starred ?? false,
    labels: input.labels ? input.labels.map((label) => ({ ...label })) : defaultLabels(),
    members: input.members ? input.members.map((member) => ({ ...member })) : [],
    permissions: { roles: {} },
    customFields: [],
    cardTemplates: [],
    savedFilters: [],
    automation: emptyAutomation(),
    importedFrom: null,
    activity: [
      {
        id: makeId('activity'),
        type: 'board-created',
        message: 'created this board',
        author: cleanAuthor(state.settings.displayName),
        createdAt: now,
      },
    ],
    lists: input.lists ?? [],
    view: input.view && VIEW_MODES.includes(input.view) ? input.view : 'board',
    archived: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return addBoard(state, board);
}

export function addBoard(state: KandoState, board: Board): KandoState {
  let nextState = state;
  const workspace = activeWorkspace(state);
  const workspaceId = workspace?.id ?? state.activeWorkspaceId;
  let members = board.members.map((member) => ({ ...member }));
  const roles: Record<string, BoardRole> = { ...board.permissions.roles };

  if (members.length === 0 && workspace) {
    const displayLower = state.settings.displayName.trim().toLowerCase();
    const me =
      workspace.members.find((member) => member.name.trim().toLowerCase() === displayLower) ??
      workspace.members.find((member) => member.role === 'Admin') ??
      workspace.members[0];
    if (me) {
      members = [{ id: me.id, name: me.name, color: me.color, initials: me.initials }];
      roles[me.id] = 'admin';
    }
  }
  for (const member of members) {
    const ensured = ensureWorkspaceMember(nextState, member);
    nextState = ensured.state;
    if (!roles[member.id]) roles[member.id] = workspaceRoleToBoardRole(ensured.member.role);
  }
  const memberIds = new Set(members.map((member) => member.id));
  for (const key of Object.keys(roles)) {
    if (!memberIds.has(key)) delete roles[key];
  }
  const nextBoard: Board = {
    ...board,
    workspaceId,
    members,
    permissions: { roles },
    activity:
      board.activity.length > 0
        ? board.activity
        : [
            {
              id: makeId('activity'),
              type: 'board-created',
              message: 'created this board',
              author: cleanAuthor(state.settings.displayName),
              createdAt: board.createdAt,
            },
          ],
  };
  return {
    ...nextState,
    boards: [nextBoard, ...nextState.boards],
    updatedAt: nextIso(nextState.updatedAt),
  };
}

export function renameBoard(
  state: KandoState,
  boardId: string,
  title: string,
  author: string = 'You',
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) =>
    board.title === nextTitle
      ? board
      : logBoardActivity({ ...board, title: nextTitle }, 'board-renamed', `renamed the board to “${nextTitle}”`, author),
  );
}

export function setBoardDescription(
  state: KandoState,
  boardId: string,
  description: string,
  author: string = 'You',
): KandoState {
  const nextDescription = description.trim();
  return updateBoard(state, boardId, (board) =>
    board.description === nextDescription
      ? board
      : logBoardActivity(
          { ...board, description: nextDescription },
          'board-description',
          nextDescription ? 'updated the board description' : 'cleared the board description',
          author,
        ),
  );
}

export function setBoardVisibility(
  state: KandoState,
  boardId: string,
  visibility: BoardVisibility,
  author: string = 'You',
): KandoState {
  if (visibility !== 'private' && visibility !== 'workspace' && visibility !== 'public') return state;
  const names: Record<BoardVisibility, string> = {
    private: 'Private',
    workspace: 'Workspace',
    public: 'Public link',
  };
  return updateBoard(state, boardId, (board) =>
    board.visibility === visibility
      ? board
      : logBoardActivity(
          { ...board, visibility },
          'board-visibility',
          `set visibility to ${names[visibility]}`,
          author,
        ),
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
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) =>
    board.archived
      ? board
      : logBoardActivity(
          { ...board, archived: true, archivedAt: now.toISOString() },
          'board-archived',
          'archived this board',
          author,
          now,
        ),
  );
}

export function restoreBoard(
  state: KandoState,
  boardId: string,
  author: string = 'You',
): KandoState {
  return updateBoard(state, boardId, (board) =>
    board.archived
      ? logBoardActivity({ ...board, archived: false, archivedAt: null }, 'board-restored', 'restored this board', author)
      : board,
  );
}

/** Permanently removes a board. */
export function deleteBoard(state: KandoState, boardId: string): KandoState {
  const boards = state.boards.filter((board) => board.id !== boardId);
  if (boards.length === state.boards.length) return state;
  const workspaces = state.workspaces.map((workspace) => ({
    ...workspace,
    collections: workspace.collections.map((collection) => ({
      ...collection,
      boardIds: collection.boardIds.filter((id) => id !== boardId),
    })),
  }));
  return {
    ...state,
    boards,
    workspaces,
    recentBoardIds: state.recentBoardIds.filter((id) => id !== boardId),
    updatedAt: nextIso(state.updatedAt),
  };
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
    ...defaultCardFields(),
    id: makeId('card'),
    title: options.title ?? card.title,
    labels: [...card.labels],
    members: [...card.members],
    priority: card.priority,
    customFields: { ...card.customFields },
    recurrence: { ...card.recurrence },
    time: {
      estimateMinutes: card.time.estimateMinutes,
      trackedMinutes: 0,
      timerStartedAt: null,
    },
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
    linkPreviews: card.linkPreviews
      ? Object.fromEntries(
          Object.entries(card.linkPreviews).map(([url, preview]) => [url, { ...preview }]),
        )
      : {},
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
    ...list,
    ...defaultListFields(),
    id: makeId('list'),
    title: options.title ?? list.title,
    description: list.description,
    wipLimit: list.wipLimit,
    color: list.color ?? null,
    isDoneList: list.isDoneList,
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
    collectionId: null,
    title: options.title ?? board.title,
    starred: options.preserveStarred ? board.starred : false,
    labels: board.labels.map((label) => ({ ...label })),
    members: board.members.map((member) => ({ ...member })),
    permissions: { roles: { ...board.permissions.roles } },
    customFields: board.customFields.map((field) => ({ ...field, options: [...field.options] })),
    cardTemplates: board.cardTemplates.map((template) => ({
      ...template,
      id: makeId('template'),
      labels: [...template.labels],
      checklists: template.checklists.map((checklist) => ({
        title: checklist.title,
        items: [...checklist.items],
      })),
      customFields: { ...template.customFields },
    })),
    savedFilters: board.savedFilters.map((filter) => ({
      ...filter,
      id: makeId('filter'),
      filters: {
        ...filter.filters,
        labels: [...filter.filters.labels],
        members: [...filter.filters.members],
        custom: { ...filter.filters.custom },
      },
    })),
    automation: emptyAutomation(),
    activity: [
      {
        id: makeId('activity'),
        type: 'board-created',
        message: `duplicated from “${board.title}”`,
        author: cleanAuthor(options.author ?? 'You'),
        createdAt: iso,
      },
    ],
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
    return logBoardActivity(
      { ...board, labels: [...board.labels, { id, name: nextName, color: nextColor }] },
      'label-added',
      `added label “${nextName}”`,
    );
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
    return logBoardActivity(
      { ...board, labels: board.labels.filter((label) => label.id !== labelId), lists },
      'label-removed',
      `removed label “${target.name}”`,
      author,
      now,
    );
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
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  if (board.members.some((member) => member.name.toLowerCase() === nextName.toLowerCase())) {
    return state;
  }
  const member: Member = {
    id,
    name: nextName,
    color: color && isValidHexColor(color) ? color : nextMemberColor(board.members.length),
    initials: makeInitials(nextName),
  };
  const ensured = ensureWorkspaceMember(state, member);
  const withMember = updateBoard(ensured.state, boardId, (current) => {
    if (current.members.some((item) => item.id === member.id)) return current;
    return logBoardActivity(
      {
        ...current,
        members: [...current.members, member],
        permissions: {
          roles: {
            ...current.permissions.roles,
            [member.id]: workspaceRoleToBoardRole(ensured.member.role),
          },
        },
      },
      'member-added',
      `added member ${nextName}`,
    );
  });
  return withMember;
}

export function renameMember(
  state: KandoState,
  boardId: string,
  memberId: string,
  name: string,
): KandoState {
  const nextName = normalizeTitle(name);
  if (!nextName) return state;
  const nextState = updateBoard(state, boardId, (board) => {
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
  if (nextState === state) return state;
  const workspaces = nextState.workspaces.map((workspace) => ({
    ...workspace,
    members: workspace.members.map((member) =>
      member.id === memberId
        ? { ...member, name: nextName, initials: makeInitials(nextName) }
        : member,
    ),
  }));
  return { ...nextState, workspaces };
}

export function recolorMember(
  state: KandoState,
  boardId: string,
  memberId: string,
  color: string,
): KandoState {
  if (!isValidHexColor(color)) return state;
  const nextState = updateBoard(state, boardId, (board) => {
    const target = board.members.find((member) => member.id === memberId);
    if (!target || target.color === color) return board;
    return {
      ...board,
      members: board.members.map((member) =>
        member.id === memberId ? { ...member, color } : member,
      ),
    };
  });
  if (nextState === state) return state;
  const workspaces = nextState.workspaces.map((workspace) => ({
    ...workspace,
    members: workspace.members.map((member) =>
      member.id === memberId ? { ...member, color } : member,
    ),
  }));
  return { ...nextState, workspaces };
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
    const roles = { ...board.permissions.roles };
    delete roles[memberId];
    return logBoardActivity(
      {
        ...board,
        members: board.members.filter((member) => member.id !== memberId),
        permissions: { roles },
        lists,
      },
      'member-removed',
      `removed member ${target.name}`,
      author,
      now,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Lists                                                                       */
/* -------------------------------------------------------------------------- */

export function setListColor(
  state: KandoState,
  boardId: string,
  listId: string,
  color: string | null,
): KandoState {
  const next = color === null ? null : normalizeListColor(color);
  if (color !== null && next === null) return state;
  return updateBoard(state, boardId, (board) => {
    let changed = false;
    const lists = board.lists.map((list) => {
      if (list.id !== listId) return list;
      if ((list.color ?? null) === next) return list;
      changed = true;
      return { ...list, color: next };
    });
    return changed ? { ...board, lists } : board;
  });
}

export function addList(
  state: KandoState,
  boardId: string,
  title: string,
  id: string = makeId('list'),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) =>
    logBoardActivity(
      {
        ...board,
        lists: [
          ...board.lists,
          {
            id,
            title: nextTitle,
            ...defaultListFields(),
            cards: [],
            archived: false,
            archivedAt: null,
          },
        ],
      },
      'list-added',
      `added list “${nextTitle}”`,
    ),
  );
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
    const target = board.lists.find((list) => list.id === listId);
    if (!target) return board;
    const lists = board.lists.filter((list) => list.id !== listId);
    return logBoardActivity({ ...board, lists }, 'list-removed', `removed list “${target.title}”`);
  });
}

export function archiveList(
  state: KandoState,
  boardId: string,
  listId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.lists.find((list) => list.id === listId);
    if (!target || target.archived) return board;
    return logBoardActivity(
      {
        ...board,
        lists: board.lists.map((list) =>
          list.id === listId ? { ...list, archived: true, archivedAt: now.toISOString() } : list,
        ),
      },
      'list-archived',
      `archived list “${target.title}”`,
      author,
      now,
    );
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
      ...defaultCardFields(),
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
    return logBoardActivity(
      { ...board, lists },
      'card-added',
      `added card “${nextTitle}” to “${board.lists[listIndex].title}”`,
      author,
      now,
    );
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
  const nextState = mutateCard(state, boardId, cardId, (card, board) => {
    const previousTitle = card.title;
    const previousDescription = card.description;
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
        if (incoming && incoming.type === 'video') {
          const videoUrl = typeof incoming.url === 'string' ? incoming.url.trim() : '';
          if (/^https?:\/\//i.test(videoUrl)) {
            const provider =
              incoming.provider && VIDEO_PROVIDERS.includes(incoming.provider)
                ? incoming.provider
                : 'direct';
            nextCover = {
              type: 'video',
              value: typeof incoming.value === 'string' ? incoming.value : '',
              url: videoUrl,
              provider,
              ...(typeof incoming.title === 'string' && incoming.title.trim()
                ? { title: incoming.title.trim() }
                : {}),
            };
          } else {
            nextCover = next.cover;
          }
        } else if (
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
          nextCover.value === next.cover.value &&
          nextCover.url === next.cover.url);
      if (!sameCover) {
        next.cover = nextCover;
        changed = true;
        logs.push(['cover', nextCover ? 'changed the cover' : 'removed the cover']);
      }
    }

    if (patch.linkPreviews !== undefined) {
      const cleaned: Record<string, LinkPreview> = {};
      for (const [url, preview] of Object.entries(patch.linkPreviews)) {
        if (!preview || !/^https?:\/\//i.test(url) || !/^https?:\/\//i.test(preview.embedUrl)) {
          continue;
        }
        cleaned[url] = { ...preview, url };
      }
      if (JSON.stringify(cleaned) !== JSON.stringify(next.linkPreviews ?? {})) {
        next.linkPreviews = cleaned;
        changed = true;
        logs.push(['link-preview', 'updated a video preview']);
      }
    }

    if (patch.subtaskDone !== undefined && patch.subtaskDone !== next.subtaskDone) {
      next.subtaskDone = patch.subtaskDone;
      changed = true;
      logs.push([
        'completion',
        patch.subtaskDone ? 'marked this card complete' : 'reopened this card',
      ]);
    }

    if (patch.priority !== undefined && patch.priority !== next.priority) {
      const priorities: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];
      if (priorities.includes(patch.priority)) {
        next.priority = patch.priority;
        changed = true;
        logs.push(['priority', `set priority to ${patch.priority}`]);
      }
    }

    if (patch.customFields !== undefined) {
      const cleaned: Record<string, CustomFieldValue> = {};
      for (const field of board.customFields) {
        const incoming = patch.customFields[field.id];
        if (incoming !== undefined) {
          if (incoming !== null && incoming !== '') cleaned[field.id] = incoming;
        } else if (next.customFields[field.id] !== undefined) {
          cleaned[field.id] = next.customFields[field.id];
        }
      }
      if (JSON.stringify(cleaned) !== JSON.stringify(next.customFields)) {
        next.customFields = cleaned;
        changed = true;
        logs.push(['fields', 'updated custom fields']);
      }
    }

    if (patch.recurrence !== undefined) {
      const frequency = patch.recurrence.frequency;
      const endDate =
        patch.recurrence.endDate && isValidISODate(patch.recurrence.endDate)
          ? patch.recurrence.endDate
          : null;
      if (frequency !== next.recurrence.frequency || endDate !== next.recurrence.endDate) {
        next.recurrence = { frequency, endDate };
        changed = true;
        logs.push([
          'recurrence',
          frequency === 'none' ? 'stopped repeating' : `set this card to repeat ${frequency}`,
        ]);
      }
    }

    if (!changed) return card;
    next.updatedAt = nextIso(card.updatedAt);
    const logged = appendActivities(next, logs, author, now);
    if (next.title !== previousTitle || next.description !== previousDescription) {
      return {
        ...logged,
        history: [...(card.history ?? []), snapshotVersion(card, author, now)].slice(-20),
      };
    }
    return logged;
  });
  if (nextState === state) return state;
  if (patch.dueDone === true) {
    const updated = findCard(nextState, boardId, cardId);
    if (updated && updated.dueDone && updated.recurrence.frequency !== 'none') {
      return spawnRecurringCopy(nextState, boardId, cardId, author, now);
    }
  }
  return nextState;
}

/**
 * Restores an earlier title and description from the card history. The current
 * values are saved as a new history version, so the restore can be undone.
 */
export function restoreCardVersion(
  state: KandoState,
  boardId: string,
  cardId: string,
  versionId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const location = locateCard(board, cardId);
  const version = location?.card.history.find((item) => item.id === versionId);
  if (!location || !version) return state;
  if (location.card.title === version.title && location.card.description === version.description) {
    return state;
  }
  return updateCard(
    state,
    boardId,
    cardId,
    { title: version.title, description: version.description },
    author,
    now,
  );
}

/**
 * Creates the next copy of a recurring card with the next due date and reset
 * checklists, then stops the source card from repeating.
 */
export function spawnRecurringCopy(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
  targetListId?: string,
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const location = locateCard(board, cardId);
  if (!location) return state;
  const source = location.card;
  const nextDue = nextRecurrenceDueDate(source);
  if (!nextDue) {
    if (source.recurrence.frequency === 'none') return state;
    return updateBoard(state, boardId, (current) => ({
      ...current,
      lists: current.lists.map((list) =>
        list.id === location.list.id
          ? {
              ...list,
              cards: list.cards.map((card) =>
                card.id === cardId
                  ? { ...card, recurrence: { ...card.recurrence, frequency: 'none' as const } }
                  : card,
              ),
            }
          : list,
      ),
    }));
  }
  const iso = now.toISOString();
  const copy: Card = {
    ...source,
    id: makeId('card'),
    startDate: null,
    dueDate: nextDue,
    dueDone: false,
    checklists: source.checklists.map((checklist) => ({
      ...checklist,
      id: makeId('checklist'),
      items: checklist.items.map((item) => ({ ...item, id: makeId('item'), done: false })),
    })),
    comments: [],
    attachments: [],
    history: [],
    links: [],
    parentId: null,
    subtaskDone: false,
    votes: [],
    watchers: [],
    customFields: { ...source.customFields },
    recurrence: { ...source.recurrence },
    time: {
      estimateMinutes: source.time.estimateMinutes,
      trackedMinutes: 0,
      timerStartedAt: null,
    },
    activity: [
      {
        id: makeId('activity'),
        type: 'created',
        message: 'created the next repeating card',
        author: cleanAuthor(author),
        createdAt: iso,
      },
    ],
    archived: false,
    archivedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
  const destinationListId = targetListId ?? location.list.id;
  return updateBoard(state, boardId, (current) => {
    const lists = current.lists.map((list) => {
      let cards = list.cards;
      if (list.id === location.list.id) {
        cards = cards.map((card) =>
          card.id === cardId
            ? {
                ...card,
                recurrence: { ...card.recurrence, frequency: 'none' as const },
                updatedAt: nextIso(card.updatedAt),
              }
            : card,
        );
      }
      if (list.id === destinationListId) {
        const visible = cards.filter((card) => !card.archived);
        const archived = cards.filter((card) => card.archived);
        const index = visible.findIndex((card) => card.id === cardId);
        const insertAt = index >= 0 ? index + 1 : visible.length;
        cards = [...visible.slice(0, insertAt), copy, ...visible.slice(insertAt), ...archived];
      }
      return { ...list, cards };
    });
    return logBoardActivity(
      { ...current, lists },
      'card-recurring',
      `created the next repeating card “${copy.title}” for ${nextDue}`,
      author,
      now,
    );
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
    return logBoardActivity(
      { ...board, lists },
      'card-deleted',
      `deleted card “${location.card.title}”`,
    );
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
    return logBoardActivity(
      { ...board, lists },
      'card-archived',
      `archived card “${location.card.title}”`,
      author,
      now,
    );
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
  let recurringSourceListId: string | null = null;
  const nextState = updateBoard(state, boardId, (board) => {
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
        index === location.listIndex ? { ...list, cards: nextCards, sort: null } : list,
      );
      return { ...board, lists };
    }

    const enteringDone = targetList.isDoneList && !location.list.isDoneList;
    const leavingDone = !targetList.isDoneList && location.list.isDoneList;
    let movedCard = logCard(
      {
        ...location.card,
        updatedAt: nextIso(location.card.updatedAt),
      },
      'moved',
      `moved from “${location.list.title}” to “${targetList.title}”`,
      author,
      now,
    );
    if (enteringDone) {
      movedCard = logCard(
        movedCard,
        'completed',
        `completed this card in “${targetList.title}”`,
        author,
        now,
      );
    } else if (leavingDone) {
      movedCard = logCard(
        movedCard,
        'reopened',
        `reopened this card from “${location.list.title}”`,
        author,
        now,
      );
    }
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
      if (index === location.listIndex) return { ...list, cards: sourceCards, sort: null };
      if (index === targetListIndex) return { ...list, cards: nextTargetCards, sort: null };
      return list;
    });
    if (targetList.isDoneList && movedCard.recurrence.frequency !== 'none') {
      recurringSourceListId = location.list.id;
    }
    const movedBoard = logBoardActivity(
      { ...board, lists },
      'card-moved',
      `moved “${location.card.title}” from “${location.list.title}” to “${targetList.title}”`,
      author,
      now,
    );
    if (enteringDone) {
      return logBoardActivity(
        movedBoard,
        'card-completed',
        `completed “${location.card.title}” in “${targetList.title}”`,
        author,
        now,
      );
    }
    if (leavingDone) {
      return logBoardActivity(
        movedBoard,
        'card-reopened',
        `reopened “${location.card.title}” from “${location.list.title}”`,
        author,
        now,
      );
    }
    return movedBoard;
  });
  if (nextState === state) return state;
  if (recurringSourceListId) {
    return spawnRecurringCopy(nextState, boardId, cardId, author, now, recurringSourceListId);
  }
  return nextState;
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
    return logBoardActivity(
      { ...board, lists },
      'card-duplicated',
      `duplicated card “${location.card.title}”`,
      author,
      now,
    );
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

  const mapCustomFields = (): Record<string, CustomFieldValue> => {
    const mapped: Record<string, CustomFieldValue> = {};
    for (const targetField of targetBoard.customFields) {
      const sourceField =
        sourceBoard.customFields.find((field) => field.id === targetField.id) ??
        sourceBoard.customFields.find(
          (field) => field.name.toLowerCase() === targetField.name.toLowerCase(),
        );
      if (!sourceField) continue;
      const value = sourceLocation.card.customFields[sourceField.id];
      if (value !== undefined && value !== null && value !== '') mapped[targetField.id] = value;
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
  moved.customFields = mapCustomFields();

  const boards = state.boards.map((board) => {
    if (board.id === sourceBoardId) {
      return logBoardActivity(
        {
          ...board,
          lists: board.lists.map((list) =>
            list.id === sourceLocation.list.id
              ? { ...list, cards: list.cards.filter((card) => card.id !== cardId) }
              : list,
          ),
          updatedAt: nextIso(board.updatedAt),
        },
        'card-moved-out',
        `moved “${sourceLocation.card.title}” to board “${targetBoard.title}”`,
        author,
        now,
      );
    }
    if (board.id === targetBoardId) {
      return logBoardActivity(
        {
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
        },
        'card-moved-in',
        `moved “${sourceLocation.card.title}” from board “${sourceBoard.title}”`,
        author,
        now,
      );
    }
    return board;
  });
  return { ...state, boards, updatedAt: nextIso(state.updatedAt) };
}

/** Copies a card to another board or list without removing the source card. */
export function copyCardToBoard(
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
  if (!sourceLocation || sourceLocation.card.archived) return state;
  const targetList = targetBoard.lists.find(
    (list) => list.id === targetListId && !list.archived,
  );
  if (!targetList) return state;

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
  const mappedFields: Record<string, CustomFieldValue> = {};
  for (const targetField of targetBoard.customFields) {
    const sourceField =
      sourceBoard.customFields.find((field) => field.id === targetField.id) ??
      sourceBoard.customFields.find(
        (field) => field.name.toLowerCase() === targetField.name.toLowerCase(),
      );
    if (!sourceField) continue;
    const value = sourceLocation.card.customFields[sourceField.id];
    if (value !== undefined && value !== null && value !== '') {
      mappedFields[targetField.id] = value;
    }
  }

  const copy = cloneCard(sourceLocation.card, {
    now,
    author,
    activityMessage:
      sourceBoardId === targetBoardId
        ? `copied from “${sourceLocation.list.title}”`
        : `copied from board “${sourceBoard.title}”`,
  });
  copy.labels = mapLabels(sourceLocation.card.labels);
  copy.members = mapMembers(sourceLocation.card.members);
  copy.customFields = mappedFields;

  const boards = state.boards.map((board) => {
    if (board.id !== targetBoardId) return board;
    const lists = board.lists.map((list) => {
      if (list.id !== targetListId) return list;
      return {
        ...list,
        cards: [
          ...list.cards.filter((card) => !card.archived),
          copy,
          ...list.cards.filter((card) => card.archived),
        ],
        sort: null,
      };
    });
    return logBoardActivity(
      { ...board, lists, updatedAt: nextIso(board.updatedAt) },
      'card-copied',
      `copied “${sourceLocation.card.title}” from board “${sourceBoard.title}”`,
      author,
      now,
    );
  });
  return { ...state, boards, updatedAt: nextIso(state.updatedAt) };
}

/** Marks a card complete by moving it to a Done list, or toggles its flag. */
export function toggleCardComplete(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const location = locateCard(board, cardId);
  if (!location || location.card.archived) return state;
  const doneList = board.lists.find((list) => !list.archived && list.isDoneList);
  if (!doneList) {
    return updateCard(
      state,
      boardId,
      cardId,
      { subtaskDone: !location.card.subtaskDone },
      author,
      now,
    );
  }
  if (location.list.id === doneList.id) {
    const target = board.lists.find((list) => !list.archived && !list.isDoneList);
    if (!target) return state;
    return moveCard(
      state,
      boardId,
      cardId,
      target.id,
      target.cards.filter((card) => !card.archived).length,
      author,
      now,
    );
  }
  return moveCard(
    state,
    boardId,
    cardId,
    doneList.id,
    doneList.cards.filter((card) => !card.archived).length,
    author,
    now,
  );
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

export function addLinkAttachment(
  state: KandoState,
  boardId: string,
  cardId: string,
  input: { name: string; url: string },
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const url = input.url.trim();
  if (!/^https?:\/\//i.test(url)) return state;
  let fallbackName = url;
  try {
    const parsed = new URL(url);
    fallbackName = parsed.hostname.replace(/^www\./, '') + parsed.pathname;
  } catch {
    // Use the URL text as the name.
  }
  const name = input.name.trim() || fallbackName || 'Link';
  return mutateCard(state, boardId, cardId, (card) => {
    const attachment: Attachment = {
      id: makeId('attachment'),
      name,
      mime: 'text/uri-list',
      size: 0,
      dataUrl: url,
      url,
      createdAt: now.toISOString(),
    };
    const next: Card = {
      ...card,
      attachments: [...card.attachments, attachment],
      updatedAt: nextIso(card.updatedAt),
    };
    return logCard(next, 'attachment', `attached link “${name}”`, author, now);
  });
}

export function addAttachment(
  state: KandoState,
  boardId: string,
  cardId: string,
  input: { id?: string; name: string; mime: string; size: number; dataUrl: string },
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const name = input.name.trim();
  if (!name || !input.dataUrl) return state;
  if (input.size > MAX_FILE_BYTES || input.size <= 0) return state;
  return mutateCard(state, boardId, cardId, (card) => {
    const attachment: Attachment = {
      id: input.id || makeId('attachment'),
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
  const oldLower = state.settings.displayName.trim().toLowerCase();
  const targetIds = new Set<string>();
  const workspaces = state.workspaces.map((workspace) => {
    const target =
      workspace.members.find((member) => member.name.trim().toLowerCase() === oldLower) ??
      workspace.members.find((member) => member.role === 'Admin');
    if (!target) return workspace;
    targetIds.add(target.id);
    return {
      ...workspace,
      members: workspace.members.map((member) =>
        member.id === target.id
          ? { ...member, name: nextName, initials: makeInitials(nextName) }
          : member,
      ),
    };
  });
  const boards = state.boards.map((board) =>
    board.members.some((member) => targetIds.has(member.id))
      ? {
          ...board,
          members: board.members.map((member) =>
            targetIds.has(member.id)
              ? { ...member, name: nextName, initials: makeInitials(nextName) }
              : member,
          ),
        }
      : board,
  );
  return {
    ...state,
    workspaces,
    boards,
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
