import type {
  BackgroundId,
  Board,
  BoardFilters,
  BoardList,
  BoardRole,
  Card,
  CardLinkType,
  CardTemplate,
  Checklist,
  CustomField,
  CustomFieldType,
  CustomFieldValue,
  KandoState,
  ListSortKey,
  Priority,
  Recurrence,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';
import { BACKGROUND_BY_ID } from './backgrounds';
import {
  cloneBoardWithFreshIds,
  ensureWorkspaceMember,
  locateCard,
  logBoardActivity,
  logCard,
  makeId,
  mutateCard,
  normalizeTitle,
  updateBoard,
} from './boardState';
import { coerceCustomFieldValue, hasCustomFieldValue } from './customFields';
import { isValidISODate } from './date';
import { nextIso } from './ids';
import { isValidHexColor, makeInitials, nextMemberColor } from './labels';
import { getSubtasks, isSubtaskComplete, wouldCreateLinkCycle, LINK_TYPE_LABELS } from './links';
import { sortCardsBy } from './listSort';
import { getActiveWorkspace, getCurrentUserMember } from './roles';
import { formatMinutes } from './time';

function cleanAuthor(author: string): string {
  return author.trim() || 'You';
}

function cloneFilters(filters: BoardFilters): BoardFilters {
  return {
    labels: [...filters.labels],
    members: [...filters.members],
    due: filters.due,
    text: filters.text,
    priority: filters.priority ?? 'any',
    custom: { ...(filters.custom ?? {}) },
  };
}

function workspaceRoleToBoardRole(role: WorkspaceRole): BoardRole {
  if (role === 'Admin') return 'admin';
  if (role === 'Observer') return 'observer';
  if (role === 'Guest') return 'guest';
  return 'member';
}

function touch(state: KandoState): string {
  return nextIso(state.updatedAt);
}

/* -------------------------------------------------------------------------- */
/* Workspaces                                                                  */
/* -------------------------------------------------------------------------- */

export function createWorkspace(
  state: KandoState,
  name: string,
  description: string = '',
  defaultBackground: BackgroundId = 'sunset',
): KandoState {
  const title = normalizeTitle(name) || 'New workspace';
  const now = new Date().toISOString();
  const me = getCurrentUserMember(state);
  const admin: WorkspaceMember = me
    ? { ...me, role: 'Admin' }
    : {
        id: 'member-you',
        name: state.settings.displayName.trim() || 'You',
        color: '#2F6B55',
        initials: makeInitials(state.settings.displayName.trim() || 'You'),
        email: '',
        role: 'Admin',
      };
  const workspace: Workspace = {
    id: makeId('workspace'),
    name: title,
    description: description.trim(),
    defaultBackground: defaultBackground in BACKGROUND_BY_ID ? defaultBackground : 'sunset',
    members: [admin],
    collections: [],
    archived: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...state,
    workspaces: [...state.workspaces, workspace],
    activeWorkspaceId: workspace.id,
    settings: { ...state.settings, viewAsMemberId: null },
    updatedAt: touch(state),
  };
}

export function updateWorkspaceDetails(
  state: KandoState,
  workspaceId: string,
  patch: { name?: string; description?: string; defaultBackground?: BackgroundId },
): KandoState {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return state;
  const name = patch.name !== undefined ? normalizeTitle(patch.name) : workspace.name;
  if (!name) return state;
  const description =
    patch.description !== undefined ? patch.description.trim() : workspace.description;
  const defaultBackground =
    patch.defaultBackground && patch.defaultBackground in BACKGROUND_BY_ID
      ? patch.defaultBackground
      : workspace.defaultBackground;
  if (
    name === workspace.name &&
    description === workspace.description &&
    defaultBackground === workspace.defaultBackground
  ) {
    return state;
  }
  return {
    ...state,
    workspaces: state.workspaces.map((item) =>
      item.id === workspaceId
        ? { ...item, name, description, defaultBackground, updatedAt: new Date().toISOString() }
        : item,
    ),
    updatedAt: touch(state),
  };
}

export function renameWorkspace(state: KandoState, workspaceId: string, name: string): KandoState {
  return updateWorkspaceDetails(state, workspaceId, { name });
}

export function switchWorkspace(state: KandoState, workspaceId: string): KandoState {
  const target = state.workspaces.find((item) => item.id === workspaceId && !item.archived);
  if (!target || state.activeWorkspaceId === workspaceId) return state;
  const viewAs = state.settings.viewAsMemberId;
  const keepViewAs = viewAs && target.members.some((member) => member.id === viewAs);
  return {
    ...state,
    activeWorkspaceId: workspaceId,
    settings: { ...state.settings, viewAsMemberId: keepViewAs ? viewAs : null },
    updatedAt: touch(state),
  };
}

export function archiveWorkspace(
  state: KandoState,
  workspaceId: string,
  now: Date = new Date(),
): KandoState {
  const target = state.workspaces.find((item) => item.id === workspaceId);
  if (!target || target.archived) return state;
  const workspaces = state.workspaces.map((item) =>
    item.id === workspaceId
      ? { ...item, archived: true, archivedAt: now.toISOString() }
      : item,
  );
  let activeWorkspaceId = state.activeWorkspaceId;
  if (activeWorkspaceId === workspaceId) {
    const fallback = workspaces.find((item) => !item.archived);
    if (fallback) activeWorkspaceId = fallback.id;
  }
  return {
    ...state,
    workspaces,
    activeWorkspaceId,
    settings: activeWorkspaceId === state.activeWorkspaceId ? state.settings : { ...state.settings, viewAsMemberId: null },
    updatedAt: touch(state),
  };
}

export function restoreWorkspace(state: KandoState, workspaceId: string): KandoState {
  const target = state.workspaces.find((item) => item.id === workspaceId);
  if (!target || !target.archived) return state;
  return {
    ...state,
    workspaces: state.workspaces.map((item) =>
      item.id === workspaceId ? { ...item, archived: false, archivedAt: null } : item,
    ),
    updatedAt: touch(state),
  };
}

export function deleteWorkspace(state: KandoState, workspaceId: string): KandoState {
  const target = state.workspaces.find((item) => item.id === workspaceId);
  if (!target) return state;
  const removedBoardIds = new Set(
    state.boards.filter((board) => board.workspaceId === workspaceId).map((board) => board.id),
  );
  let workspaces = state.workspaces.filter((item) => item.id !== workspaceId);
  let boards = state.boards.filter((board) => board.workspaceId !== workspaceId);
  if (workspaces.length === 0) {
    const me = getCurrentUserMember(state);
    const now = new Date().toISOString();
    const admin: WorkspaceMember = me
      ? { ...me, role: 'Admin' }
      : {
          id: 'member-you',
          name: state.settings.displayName.trim() || 'You',
          color: '#2F6B55',
          initials: makeInitials(state.settings.displayName.trim() || 'You'),
          email: '',
          role: 'Admin',
        };
    workspaces = [
      {
        id: makeId('workspace'),
        name: 'My workspace',
        description: '',
        defaultBackground: 'sunset',
        members: [admin],
        collections: [],
        archived: false,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ];
    boards = [];
  }
  const activeWorkspaceId = workspaces.some((item) => item.id === state.activeWorkspaceId)
    ? state.activeWorkspaceId
    : (workspaces.find((item) => !item.archived) ?? workspaces[0]).id;
  return {
    ...state,
    workspaces,
    boards,
    activeWorkspaceId,
    recentBoardIds: state.recentBoardIds.filter((id) => !removedBoardIds.has(id)),
    settings:
      activeWorkspaceId === state.activeWorkspaceId
        ? state.settings
        : { ...state.settings, viewAsMemberId: null },
    updatedAt: touch(state),
  };
}

export function duplicateWorkspace(
  state: KandoState,
  workspaceId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const source = state.workspaces.find((item) => item.id === workspaceId);
  if (!source) return state;
  const iso = now.toISOString();
  const newWorkspaceId = makeId('workspace');
  const collectionMap = new Map<string, string>();
  const collections = source.collections.map((collection) => {
    const id = makeId('collection');
    collectionMap.set(collection.id, id);
    return { id, name: collection.name, boardIds: [] as string[] };
  });
  const copiedBoards: Board[] = [];
  for (const board of state.boards.filter((item) => item.workspaceId === workspaceId)) {
    const copy = cloneBoardWithFreshIds(board, {
      title: board.title,
      now,
      author,
      preserveStarred: true,
    });
    copy.workspaceId = newWorkspaceId;
    copy.collectionId = board.collectionId ? (collectionMap.get(board.collectionId) ?? null) : null;
    if (copy.collectionId) {
      const collection = collections.find((item) => item.id === copy.collectionId);
      collection?.boardIds.push(copy.id);
    }
    copiedBoards.push(copy);
  }
  const workspace: Workspace = {
    ...source,
    id: newWorkspaceId,
    name: `${source.name} (copy)`,
    members: source.members.map((member) => ({ ...member })),
    collections,
    archived: false,
    archivedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
  const index = state.workspaces.findIndex((item) => item.id === workspaceId);
  const workspaces = [...state.workspaces];
  workspaces.splice(index + 1, 0, workspace);
  return {
    ...state,
    workspaces,
    boards: [...state.boards, ...copiedBoards],
    activeWorkspaceId: newWorkspaceId,
    settings: { ...state.settings, viewAsMemberId: null },
    updatedAt: touch(state),
  };
}

/* -------------------------------------------------------------------------- */
/* Workspace members                                                           */
/* -------------------------------------------------------------------------- */

export function addWorkspaceMember(
  state: KandoState,
  workspaceId: string,
  input: { name: string; email?: string; role?: WorkspaceRole; color?: string },
): KandoState {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return state;
  const name = normalizeTitle(input.name);
  if (!name) return state;
  if (workspace.members.some((member) => member.name.toLowerCase() === name.toLowerCase())) {
    return state;
  }
  const member: WorkspaceMember = {
    id: makeId('member'),
    name,
    color:
      input.color && isValidHexColor(input.color)
        ? input.color
        : nextMemberColor(workspace.members.length),
    initials: makeInitials(name),
    email: (input.email ?? '').trim(),
    role: input.role ?? 'Member',
  };
  return {
    ...state,
    workspaces: state.workspaces.map((item) =>
      item.id === workspaceId
        ? { ...item, members: [...item.members, member], updatedAt: new Date().toISOString() }
        : item,
    ),
    updatedAt: touch(state),
  };
}

export function updateWorkspaceMember(
  state: KandoState,
  workspaceId: string,
  memberId: string,
  patch: { name?: string; email?: string; role?: WorkspaceRole; color?: string },
): KandoState {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return state;
  const target = workspace.members.find((member) => member.id === memberId);
  if (!target) return state;
  const name = patch.name !== undefined ? normalizeTitle(patch.name) : target.name;
  if (!name) return state;
  const color = patch.color && isValidHexColor(patch.color) ? patch.color : target.color;
  const email = patch.email !== undefined ? patch.email.trim() : target.email;
  const role = patch.role ?? target.role;
  const nextMember: WorkspaceMember = {
    ...target,
    name,
    color,
    email,
    role,
    initials: makeInitials(name),
  };
  const workspaces = state.workspaces.map((item) =>
    item.id === workspaceId
      ? {
          ...item,
          members: item.members.map((member) => (member.id === memberId ? nextMember : member)),
          updatedAt: new Date().toISOString(),
        }
      : item,
  );
  const boards = state.boards.map((board) => {
    if (board.workspaceId !== workspaceId) return board;
    const hasMember = board.members.some((member) => member.id === memberId);
    if (!hasMember) return board;
    const roles = { ...board.permissions.roles };
    if (patch.role !== undefined) roles[memberId] = workspaceRoleToBoardRole(role);
    return {
      ...board,
      members: board.members.map((member) =>
        member.id === memberId
          ? { ...member, name, color, initials: makeInitials(name) }
          : member,
      ),
      permissions: { roles },
    };
  });
  const currentUser = getCurrentUserMember(state);
  const settings =
    currentUser?.id === memberId && patch.name !== undefined
      ? { ...state.settings, displayName: name }
      : state.settings;
  return { ...state, workspaces, boards, settings, updatedAt: touch(state) };
}

export function removeWorkspaceMember(
  state: KandoState,
  workspaceId: string,
  memberId: string,
  now: Date = new Date(),
): KandoState {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return state;
  const target = workspace.members.find((member) => member.id === memberId);
  if (!target) return state;
  const workspaces = state.workspaces.map((item) =>
    item.id === workspaceId
      ? {
          ...item,
          members: item.members.filter((member) => member.id !== memberId),
          updatedAt: now.toISOString(),
        }
      : item,
  );
  const boards = state.boards.map((board) => {
    if (board.workspaceId !== workspaceId) return board;
    const roles = { ...board.permissions.roles };
    delete roles[memberId];
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        const hasMember = card.members.includes(memberId);
        const hasVote = card.votes.includes(memberId);
        const hasWatch = card.watchers.includes(memberId);
        if (!hasMember && !hasVote && !hasWatch) return card;
        return {
          ...card,
          members: card.members.filter((id) => id !== memberId),
          votes: card.votes.filter((id) => id !== memberId),
          watchers: card.watchers.filter((id) => id !== memberId),
          updatedAt: nextIso(card.updatedAt),
        };
      }),
    }));
    return {
      ...board,
      members: board.members.filter((member) => member.id !== memberId),
      permissions: { roles },
      lists,
    };
  });
  return {
    ...state,
    workspaces,
    boards,
    settings:
      state.settings.viewAsMemberId === memberId
        ? { ...state.settings, viewAsMemberId: null }
        : state.settings,
    updatedAt: touch(state),
  };
}

export function setViewAsMember(state: KandoState, memberId: string | null): KandoState {
  if (memberId === null) {
    if (state.settings.viewAsMemberId === null) return state;
    return {
      ...state,
      settings: { ...state.settings, viewAsMemberId: null },
      updatedAt: touch(state),
    };
  }
  const workspace = getActiveWorkspace(state);
  if (!workspace?.members.some((member) => member.id === memberId)) return state;
  if (state.settings.viewAsMemberId === memberId) return state;
  return {
    ...state,
    settings: { ...state.settings, viewAsMemberId: memberId },
    updatedAt: touch(state),
  };
}

/* -------------------------------------------------------------------------- */
/* Collections                                                                 */
/* -------------------------------------------------------------------------- */

export function createCollection(state: KandoState, workspaceId: string, name: string): KandoState {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const title = normalizeTitle(name);
  if (!workspace || !title) return state;
  if (workspace.collections.some((collection) => collection.name.toLowerCase() === title.toLowerCase())) {
    return state;
  }
  return {
    ...state,
    workspaces: state.workspaces.map((item) =>
      item.id === workspaceId
        ? {
            ...item,
            collections: [...item.collections, { id: makeId('collection'), name: title, boardIds: [] }],
            updatedAt: new Date().toISOString(),
          }
        : item,
    ),
    updatedAt: touch(state),
  };
}

export function renameCollection(
  state: KandoState,
  workspaceId: string,
  collectionId: string,
  name: string,
): KandoState {
  const title = normalizeTitle(name);
  if (!title) return state;
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId
        ? {
            ...workspace,
            collections: workspace.collections.map((collection) =>
              collection.id === collectionId ? { ...collection, name: title } : collection,
            ),
          }
        : workspace,
    ),
    updatedAt: touch(state),
  };
}

export function deleteCollection(
  state: KandoState,
  workspaceId: string,
  collectionId: string,
): KandoState {
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId
        ? {
            ...workspace,
            collections: workspace.collections.filter((collection) => collection.id !== collectionId),
          }
        : workspace,
    ),
    boards: state.boards.map((board) =>
      board.workspaceId === workspaceId && board.collectionId === collectionId
        ? { ...board, collectionId: null }
        : board,
    ),
    updatedAt: touch(state),
  };
}

export function setBoardCollection(
  state: KandoState,
  boardId: string,
  collectionId: string | null,
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const workspace = state.workspaces.find((item) => item.id === board.workspaceId);
  if (!workspace) return state;
  if (collectionId && !workspace.collections.some((collection) => collection.id === collectionId)) {
    return state;
  }
  if (board.collectionId === collectionId) return state;
  return {
    ...state,
    boards: state.boards.map((item) =>
      item.id === boardId ? { ...item, collectionId, updatedAt: nextIso(item.updatedAt) } : item,
    ),
    workspaces: state.workspaces.map((item) =>
      item.id === workspace.id
        ? {
            ...item,
            collections: item.collections.map((collection) => ({
              ...collection,
              boardIds:
                collection.id === collectionId
                  ? Array.from(new Set([...collection.boardIds, boardId]))
                  : collection.boardIds.filter((id) => id !== boardId),
            })),
          }
        : item,
    ),
    updatedAt: touch(state),
  };
}

/* -------------------------------------------------------------------------- */
/* Board permissions                                                           */
/* -------------------------------------------------------------------------- */

export function setBoardMemberRole(
  state: KandoState,
  boardId: string,
  memberId: string,
  role: BoardRole | null,
  author: string = 'You',
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const workspace = state.workspaces.find((item) => item.id === board.workspaceId);
  const wsMember = workspace?.members.find((member) => member.id === memberId);
  if (!wsMember) return state;
  return updateBoard(state, boardId, (current) => {
    const roles = { ...current.permissions.roles };
    if (role === null) {
      if (!roles[memberId] && !current.members.some((member) => member.id === memberId)) {
        return current;
      }
      delete roles[memberId];
      return logBoardActivity(
        {
          ...current,
          members: current.members.filter((member) => member.id !== memberId),
          permissions: { roles },
        },
        'permission',
        `removed ${wsMember.name} from this board`,
        author,
      );
    }
    const exists = current.members.some((member) => member.id === memberId);
    if (exists && roles[memberId] === role) return current;
    const members = exists
      ? current.members
      : [
          ...current.members,
          {
            id: wsMember.id,
            name: wsMember.name,
            color: wsMember.color,
            initials: wsMember.initials,
          },
        ];
    roles[memberId] = role;
    return logBoardActivity(
      { ...current, members, permissions: { roles } },
      'permission',
      `set ${wsMember.name} as ${role} on this board`,
      author,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Custom fields                                                               */
/* -------------------------------------------------------------------------- */

function cleanOptions(options: unknown): string[] {
  if (!Array.isArray(options)) return [];
  return Array.from(
    new Set(
      options
        .map((option) => normalizeTitle(String(option)))
        .filter((option) => option.length > 0),
    ),
  );
}

export function addCustomField(
  state: KandoState,
  boardId: string,
  input: { name: string; type: CustomFieldType; options?: string[] },
  author: string = 'You',
): KandoState {
  const name = normalizeTitle(input.name);
  if (!name) return state;
  const types: CustomFieldType[] = ['text', 'number', 'date', 'dropdown', 'checkbox'];
  const type = types.includes(input.type) ? input.type : 'text';
  return updateBoard(state, boardId, (board) => {
    if (board.customFields.some((field) => field.name.toLowerCase() === name.toLowerCase())) {
      return board;
    }
    const field: CustomField = {
      id: makeId('field'),
      name,
      type,
      options: type === 'dropdown' ? cleanOptions(input.options) : [],
    };
    return logBoardActivity(
      { ...board, customFields: [...board.customFields, field] },
      'field-added',
      `added custom field “${name}”`,
      author,
    );
  });
}

export function updateCustomField(
  state: KandoState,
  boardId: string,
  fieldId: string,
  patch: { name?: string; options?: string[] },
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.customFields.find((field) => field.id === fieldId);
    if (!target) return board;
    const name = patch.name !== undefined ? normalizeTitle(patch.name) : target.name;
    if (!name) return board;
    const options =
      target.type === 'dropdown' && patch.options !== undefined
        ? cleanOptions(patch.options)
        : target.options;
    if (name === target.name && JSON.stringify(options) === JSON.stringify(target.options)) {
      return board;
    }
    return {
      ...board,
      customFields: board.customFields.map((field) =>
        field.id === fieldId ? { ...field, name, options } : field,
      ),
    };
  });
}

export function deleteCustomField(
  state: KandoState,
  boardId: string,
  fieldId: string,
  author: string = 'You',
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.customFields.find((field) => field.id === fieldId);
    if (!target) return board;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!(fieldId in card.customFields)) return card;
        const customFields = { ...card.customFields };
        delete customFields[fieldId];
        return { ...card, customFields, updatedAt: nextIso(card.updatedAt) };
      }),
    }));
    const cardTemplates = board.cardTemplates.map((template) => {
      if (!(fieldId in template.customFields)) return template;
      const customFields = { ...template.customFields };
      delete customFields[fieldId];
      return { ...template, customFields };
    });
    const savedFilters = board.savedFilters.map((filter) => {
      if (!(fieldId in filter.filters.custom)) return filter;
      const custom = { ...filter.filters.custom };
      delete custom[fieldId];
      return { ...filter, filters: { ...filter.filters, custom } };
    });
    return logBoardActivity(
      {
        ...board,
        customFields: board.customFields.filter((field) => field.id !== fieldId),
        lists,
        cardTemplates,
        savedFilters,
      },
      'field-deleted',
      `deleted custom field “${target.name}”`,
      author,
    );
  });
}

export function setCardCustomField(
  state: KandoState,
  boardId: string,
  cardId: string,
  fieldId: string,
  value: CustomFieldValue,
  author: string = 'You',
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  const field = board?.customFields.find((item) => item.id === fieldId);
  if (!field) return state;
  let nextValue = value;
  if (field.type === 'checkbox') nextValue = Boolean(value);
  else if (field.type === 'number') {
    nextValue = coerceCustomFieldValue('number', value === null ? '' : String(value));
  } else if (field.type === 'date') {
    nextValue = isValidISODate(value) ? value : null;
  } else if (field.type === 'dropdown') {
    nextValue = value !== null && field.options.includes(String(value)) ? String(value) : null;
  } else {
    nextValue = value === null ? null : String(value);
  }
  return updateCardFields(state, boardId, cardId, { [fieldId]: nextValue }, author);
}

function updateCardFields(
  state: KandoState,
  boardId: string,
  cardId: string,
  patch: Record<string, CustomFieldValue>,
  author: string,
): KandoState {
  return mutateCard(state, boardId, cardId, (card, board) => {
    const cleaned: Record<string, CustomFieldValue> = {};
    for (const field of board.customFields) {
      const incoming = patch[field.id];
      if (incoming !== undefined) {
        if (incoming !== null && incoming !== '') cleaned[field.id] = incoming;
      } else if (card.customFields[field.id] !== undefined) {
        cleaned[field.id] = card.customFields[field.id];
      }
    }
    if (JSON.stringify(cleaned) === JSON.stringify(card.customFields)) return card;
    return logCard(
      { ...card, customFields: cleaned, updatedAt: nextIso(card.updatedAt) },
      'fields',
      'updated custom fields',
      author,
      new Date(),
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Card templates                                                              */
/* -------------------------------------------------------------------------- */

export function saveCardAsTemplate(
  state: KandoState,
  boardId: string,
  cardId: string,
  name?: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const card = location.card;
    const templateName = normalizeTitle(name ?? '') || card.title;
    const validLabels = new Set(board.labels.map((label) => label.id));
    const customFields: Record<string, CustomFieldValue> = {};
    for (const field of board.customFields) {
      const value = card.customFields[field.id];
      if (hasCustomFieldValue(value)) customFields[field.id] = value;
    }
    const template: CardTemplate = {
      id: makeId('template'),
      name: templateName,
      title: card.title,
      description: card.description,
      labels: card.labels.filter((id) => validLabels.has(id)),
      priority: card.priority,
      checklists: card.checklists.map((checklist) => ({
        title: checklist.title,
        items: checklist.items.map((item) => item.text),
      })),
      customFields,
      createdAt: now.toISOString(),
    };
    return logBoardActivity(
      { ...board, cardTemplates: [...board.cardTemplates, template] },
      'template-saved',
      `saved template “${templateName}”`,
      author,
      now,
    );
  });
}

export function deleteCardTemplate(
  state: KandoState,
  boardId: string,
  templateId: string,
  author: string = 'You',
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.cardTemplates.find((template) => template.id === templateId);
    if (!target) return board;
    return logBoardActivity(
      {
        ...board,
        cardTemplates: board.cardTemplates.filter((template) => template.id !== templateId),
      },
      'template-deleted',
      `deleted template “${target.name}”`,
      author,
    );
  });
}

export function createCardFromTemplate(
  state: KandoState,
  boardId: string,
  listId: string,
  templateId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const template = board.cardTemplates.find((item) => item.id === templateId);
    const listIndex = board.lists.findIndex((list) => list.id === listId);
    if (!template || listIndex < 0 || board.lists[listIndex].archived) return board;
    const iso = now.toISOString();
    const validLabels = new Set(board.labels.map((label) => label.id));
    const customFields: Record<string, CustomFieldValue> = {};
    for (const field of board.customFields) {
      const value = template.customFields[field.id];
      if (!hasCustomFieldValue(value)) continue;
      if (field.type === 'dropdown' && !field.options.includes(String(value))) continue;
      if (field.type === 'date' && !isValidISODate(value)) continue;
      if (field.type === 'number' && typeof value !== 'number') continue;
      if (field.type === 'checkbox' && typeof value !== 'boolean') continue;
      customFields[field.id] = value;
    }
    const checklists: Checklist[] = template.checklists.map((checklist) => ({
      id: makeId('checklist'),
      title: checklist.title,
      items: checklist.items.map((text) => ({ id: makeId('item'), text, done: false })),
    }));
    const card: Card = {
      id: makeId('card'),
      title: normalizeTitle(template.title) || template.name,
      description: template.description,
      labels: template.labels.filter((id) => validLabels.has(id)),
      members: [],
      startDate: null,
      dueDate: null,
      dueDone: false,
      priority: template.priority,
      customFields,
      recurrence: { frequency: 'none', endDate: null },
      links: [],
      parentId: null,
      subtaskDone: false,
      votes: [],
      watchers: [],
      time: { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
      checklists,
      comments: [],
      attachments: [],
      history: [],
      cover: null,
      activity: [
        {
          id: makeId('activity'),
          type: 'created',
          message: `created this card from template “${template.name}”`,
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
      `added card “${card.title}” from template “${template.name}” to “${board.lists[listIndex].title}”`,
      author,
      now,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Card links                                                                  */
/* -------------------------------------------------------------------------- */

function reverseLinkType(type: CardLinkType): CardLinkType {
  if (type === 'blocking') return 'blocked_by';
  if (type === 'blocked_by') return 'blocking';
  return 'related';
}

export function addCardLink(
  state: KandoState,
  boardId: string,
  sourceCardId: string,
  targetCardId: string,
  type: CardLinkType,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const source = locateCard(board, sourceCardId)?.card;
  const target = locateCard(board, targetCardId)?.card;
  if (!source || !target || source.id === target.id) return state;
  if (source.links.some((link) => link.cardId === targetCardId && link.type === type)) return state;
  if (wouldCreateLinkCycle(board, sourceCardId, targetCardId, type)) return state;
  const reverse = reverseLinkType(type);
  return updateBoard(state, boardId, (current) => {
    const lists = current.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (card.id === sourceCardId) {
          return logCard(
            {
              ...card,
              links: [...card.links, { id: makeId('link'), type, cardId: targetCardId }],
              updatedAt: nextIso(card.updatedAt),
            },
            'links',
            `linked “${target.title}” as ${LINK_TYPE_LABELS[type]}`,
            author,
            now,
          );
        }
        if (card.id === targetCardId) {
          return logCard(
            {
              ...card,
              links: [...card.links, { id: makeId('link'), type: reverse, cardId: sourceCardId }],
              updatedAt: nextIso(card.updatedAt),
            },
            'links',
            `linked “${source.title}” as ${LINK_TYPE_LABELS[reverse]}`,
            author,
            now,
          );
        }
        return card;
      }),
    }));
    return logBoardActivity(
      { ...current, lists },
      'card-linked',
      `linked “${source.title}” as ${LINK_TYPE_LABELS[type]} to “${target.title}”`,
      author,
      now,
    );
  });
}

export function removeCardLink(
  state: KandoState,
  boardId: string,
  sourceCardId: string,
  linkId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const source = locateCard(board, sourceCardId)?.card;
  const link = source?.links.find((item) => item.id === linkId);
  if (!source || !link) return state;
  const target = locateCard(board, link.cardId)?.card;
  const reverse = reverseLinkType(link.type);
  return updateBoard(state, boardId, (current) => {
    const lists = current.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (card.id === sourceCardId) {
          return logCard(
            {
              ...card,
              links: card.links.filter((item) => item.id !== linkId),
              updatedAt: nextIso(card.updatedAt),
            },
            'links',
            target ? `removed link to “${target.title}”` : 'removed a card link',
            author,
            now,
          );
        }
        if (target && card.id === target.id) {
          return logCard(
            {
              ...card,
              links: card.links.filter(
                (item) => !(item.cardId === sourceCardId && item.type === reverse),
              ),
              updatedAt: nextIso(card.updatedAt),
            },
            'links',
            `removed link to “${source.title}”`,
            author,
            now,
          );
        }
        return card;
      }),
    }));
    return { ...current, lists };
  });
}

/* -------------------------------------------------------------------------- */
/* Subtasks                                                                    */
/* -------------------------------------------------------------------------- */

export function addSubtask(
  state: KandoState,
  boardId: string,
  parentCardId: string,
  title: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const nextTitle = normalizeTitle(title);
  if (!nextTitle) return state;
  return updateBoard(state, boardId, (board) => {
    const parentLocation = locateCard(board, parentCardId);
    if (!parentLocation || parentLocation.card.archived) return board;
    const iso = now.toISOString();
    const child: Card = {
      id: makeId('card'),
      title: nextTitle,
      description: '',
      labels: [],
      members: [],
      startDate: null,
      dueDate: null,
      dueDone: false,
      priority: 'none',
      customFields: {},
      recurrence: { frequency: 'none', endDate: null },
      links: [],
      parentId: parentCardId,
      subtaskDone: false,
      votes: [],
      watchers: [],
      time: { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
      checklists: [],
      comments: [],
      attachments: [],
      history: [],
      cover: null,
      activity: [
        {
          id: makeId('activity'),
          type: 'created',
          message: `created as a subtask of “${parentLocation.card.title}”`,
          author: cleanAuthor(author),
          createdAt: iso,
        },
      ],
      archived: false,
      archivedAt: null,
      createdAt: iso,
      updatedAt: iso,
    };
    const lists = board.lists.map((list, index) => {
      if (index !== parentLocation.listIndex) return list;
      const cards = list.cards.map((card) =>
        card.id === parentCardId
          ? logCard(
              { ...card, updatedAt: nextIso(card.updatedAt) },
              'subtask',
              `added subtask “${nextTitle}”`,
              author,
              now,
            )
          : card,
      );
      const visible = cards.filter((card) => !card.archived);
      const archived = cards.filter((card) => card.archived);
      const parentIndex = visible.findIndex((card) => card.id === parentCardId);
      const insertAt = parentIndex >= 0 ? parentIndex + 1 : visible.length;
      return {
        ...list,
        cards: [...visible.slice(0, insertAt), child, ...visible.slice(insertAt), ...archived],
      };
    });
    return logBoardActivity(
      { ...board, lists },
      'subtask-added',
      `added subtask “${nextTitle}” to “${parentLocation.card.title}”`,
      author,
      now,
    );
  });
}

export function toggleSubtask(
  state: KandoState,
  boardId: string,
  childCardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const board = state.boards.find((item) => item.id === boardId);
  if (!board) return state;
  const childLocation = locateCard(board, childCardId);
  const child = childLocation?.card;
  if (!childLocation || !child || !child.parentId) return state;
  const parentLocation = locateCard(board, child.parentId);
  if (!parentLocation) return state;
  const complete = isSubtaskComplete(board, child);
  const doneList = board.lists.find((list) => !list.archived && list.isDoneList);

  return updateBoard(state, boardId, (current) => {
    const lists = current.lists.map((list) => ({ ...list, cards: [...list.cards] }));
    const fromList = lists.find((list) => list.id === childLocation.list.id);
    if (!fromList) return current;
    const index = fromList.cards.findIndex((card) => card.id === childCardId);
    if (index < 0) return current;
    const original = fromList.cards[index];

    if (!complete) {
      const updated = logCard(
        { ...original, subtaskDone: true, updatedAt: nextIso(original.updatedAt) },
        'subtask',
        'completed this subtask',
        author,
        now,
      );
      if (doneList && doneList.id !== fromList.id) {
        fromList.cards.splice(index, 1);
        const target = lists.find((list) => list.id === doneList.id)!;
        const visible = target.cards.filter((card) => !card.archived);
        const archived = target.cards.filter((card) => card.archived);
        target.cards = [...visible, updated, ...archived];
      } else {
        fromList.cards[index] = updated;
      }
    } else {
      const updated = logCard(
        { ...original, subtaskDone: false, updatedAt: nextIso(original.updatedAt) },
        'subtask',
        'reopened this subtask',
        author,
        now,
      );
      const currentList = current.lists.find((list) => list.id === fromList.id);
      if (currentList?.isDoneList) {
        fromList.cards.splice(index, 1);
        const target = lists.find((list) => list.id === parentLocation.list.id) ?? fromList;
        const visible = target.cards.filter((card) => !card.archived);
        const archived = target.cards.filter((card) => card.archived);
        target.cards = [...visible, updated, ...archived];
      } else {
        fromList.cards[index] = updated;
      }
    }
    return { ...current, lists };
  });
}

/* -------------------------------------------------------------------------- */
/* Votes, watching, time                                                       */
/* -------------------------------------------------------------------------- */

export function toggleVote(
  state: KandoState,
  boardId: string,
  cardId: string,
  voterKey: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const has = card.votes.includes(voterKey);
    const votes = has ? card.votes.filter((id) => id !== voterKey) : [...card.votes, voterKey];
    return logCard(
      { ...card, votes, updatedAt: nextIso(card.updatedAt) },
      'vote',
      has ? 'removed a vote' : 'voted for this card',
      author,
      now,
    );
  });
}

export function toggleWatch(
  state: KandoState,
  boardId: string,
  cardId: string,
  watcherKey: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    const has = card.watchers.includes(watcherKey);
    const watchers = has
      ? card.watchers.filter((id) => id !== watcherKey)
      : [...card.watchers, watcherKey];
    return logCard(
      { ...card, watchers, updatedAt: nextIso(card.updatedAt) },
      'watch',
      has ? 'stopped watching this card' : 'started watching this card',
      author,
      now,
    );
  });
}

export function startTimer(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    if (card.time.timerStartedAt) return card;
    return logCard(
      {
        ...card,
        time: { ...card.time, timerStartedAt: now.toISOString() },
        updatedAt: nextIso(card.updatedAt),
      },
      'time',
      'started the timer',
      author,
      now,
    );
  });
}

export function stopTimer(
  state: KandoState,
  boardId: string,
  cardId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  return mutateCard(state, boardId, cardId, (card) => {
    if (!card.time.timerStartedAt) return card;
    const started = Date.parse(card.time.timerStartedAt);
    const elapsed = Number.isFinite(started)
      ? Math.max(0, Math.round((now.getTime() - started) / 60_000))
      : 0;
    return logCard(
      {
        ...card,
        time: {
          ...card.time,
          trackedMinutes: card.time.trackedMinutes + elapsed,
          timerStartedAt: null,
        },
        updatedAt: nextIso(card.updatedAt),
      },
      'time',
      `stopped the timer (${formatMinutes(elapsed)})`,
      author,
      now,
    );
  });
}

export function addManualTime(
  state: KandoState,
  boardId: string,
  cardId: string,
  minutes: number,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  if (!Number.isFinite(minutes) || minutes <= 0) return state;
  const rounded = Math.round(minutes);
  if (rounded <= 0) return state;
  return mutateCard(state, boardId, cardId, (card) =>
    logCard(
      {
        ...card,
        time: { ...card.time, trackedMinutes: card.time.trackedMinutes + rounded },
        updatedAt: nextIso(card.updatedAt),
      },
      'time',
      `added ${formatMinutes(rounded)} manually`,
      author,
      now,
    ),
  );
}

export function setTimeEstimate(
  state: KandoState,
  boardId: string,
  cardId: string,
  minutes: number | null,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const estimate =
    minutes === null || !Number.isFinite(minutes) || minutes < 0 ? null : Math.round(minutes);
  return mutateCard(state, boardId, cardId, (card) => {
    if (card.time.estimateMinutes === estimate) return card;
    return logCard(
      {
        ...card,
        time: { ...card.time, estimateMinutes: estimate },
        updatedAt: nextIso(card.updatedAt),
      },
      'time',
      estimate === null ? 'cleared the time estimate' : `set the time estimate to ${formatMinutes(estimate)}`,
      author,
      now,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Bulk edit                                                                   */
/* -------------------------------------------------------------------------- */

function cardIdSet(cardIds: readonly string[]): Set<string> {
  return new Set(cardIds);
}

export function bulkMoveCards(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  targetListId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    const target = board.lists.find((list) => list.id === targetListId && !list.archived);
    if (!target) return board;
    const moved: Card[] = [];
    for (const list of board.lists) {
      for (const card of list.cards) {
        if (ids.has(card.id) && !card.archived && list.id !== targetListId) {
          moved.push(
            logCard(
              { ...card, updatedAt: nextIso(card.updatedAt) },
              'moved',
              `moved from “${list.title}” to “${target.title}”`,
              author,
              now,
            ),
          );
        }
      }
    }
    if (moved.length === 0) return board;
    const movedIds = new Set(moved.map((card) => card.id));
    const lists = board.lists.map((list) => {
      if (list.id === targetListId) {
        const visible = list.cards.filter((card) => !card.archived);
        const archived = list.cards.filter((card) => card.archived);
        return { ...list, cards: [...visible, ...moved, ...archived], sort: null };
      }
      if (list.cards.some((card) => movedIds.has(card.id))) {
        return { ...list, cards: list.cards.filter((card) => !movedIds.has(card.id)), sort: null };
      }
      return list;
    });
    return logBoardActivity(
      { ...board, lists },
      'cards-moved',
      `moved ${moved.length} ${moved.length === 1 ? 'card' : 'cards'} to “${target.title}”`,
      author,
      now,
    );
  });
}

export function bulkAddLabel(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  labelId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    const label = board.labels.find((item) => item.id === labelId);
    if (!label) return board;
    let count = 0;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!ids.has(card.id) || card.archived || card.labels.includes(labelId)) return card;
        count += 1;
        return logCard(
          { ...card, labels: [...card.labels, labelId], updatedAt: nextIso(card.updatedAt) },
          'labels',
          `added label “${label.name}”`,
          author,
          now,
        );
      }),
    }));
    if (count === 0) return board;
    return logBoardActivity(
      { ...board, lists },
      'cards-labeled',
      `added label “${label.name}” to ${count} ${count === 1 ? 'card' : 'cards'}`,
      author,
      now,
    );
  });
}

export function bulkAssign(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  memberId: string,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    const member = board.members.find((item) => item.id === memberId);
    if (!member) return board;
    let count = 0;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!ids.has(card.id) || card.archived || card.members.includes(memberId)) return card;
        count += 1;
        return logCard(
          { ...card, members: [...card.members, memberId], updatedAt: nextIso(card.updatedAt) },
          'members',
          `assigned ${member.name}`,
          author,
          now,
        );
      }),
    }));
    if (count === 0) return board;
    return logBoardActivity(
      { ...board, lists },
      'cards-assigned',
      `assigned ${member.name} to ${count} ${count === 1 ? 'card' : 'cards'}`,
      author,
      now,
    );
  });
}

export function bulkSetPriority(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  priority: Priority,
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    let count = 0;
    const lists = board.lists.map((list) => ({
      ...list,
      cards: list.cards.map((card) => {
        if (!ids.has(card.id) || card.archived || card.priority === priority) return card;
        count += 1;
        return logCard(
          { ...card, priority, updatedAt: nextIso(card.updatedAt) },
          'priority',
          `set priority to ${priority}`,
          author,
          now,
        );
      }),
    }));
    if (count === 0) return board;
    return logBoardActivity(
      { ...board, lists },
      'cards-priority',
      `set priority to ${priority} on ${count} ${count === 1 ? 'card' : 'cards'}`,
      author,
      now,
    );
  });
}

export function bulkArchiveCards(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    let count = 0;
    const lists = board.lists.map((list) => {
      const archivedNow: Card[] = [];
      const rest: Card[] = [];
      for (const card of list.cards) {
        if (ids.has(card.id) && !card.archived) {
          count += 1;
          archivedNow.push(
            logCard(
              {
                ...card,
                archived: true,
                archivedAt: now.toISOString(),
                updatedAt: nextIso(card.updatedAt),
              },
              'archive',
              'archived this card',
              author,
              now,
            ),
          );
        } else {
          rest.push(card);
        }
      }
      if (archivedNow.length === 0) return list;
      const visible = rest.filter((card) => !card.archived);
      const archived = rest.filter((card) => card.archived);
      return { ...list, cards: [...visible, ...archivedNow, ...archived] };
    });
    if (count === 0) return board;
    return logBoardActivity(
      { ...board, lists },
      'cards-archived',
      `archived ${count} ${count === 1 ? 'card' : 'cards'}`,
      author,
      now,
    );
  });
}

export function bulkDeleteCards(
  state: KandoState,
  boardId: string,
  cardIds: readonly string[],
  author: string = 'You',
  now: Date = new Date(),
): KandoState {
  const ids = cardIdSet(cardIds);
  if (ids.size === 0) return state;
  return updateBoard(state, boardId, (board) => {
    let count = 0;
    const lists = board.lists.map((list) => {
      const cards = list.cards.filter((card) => {
        if (ids.has(card.id)) {
          count += 1;
          return false;
        }
        return true;
      });
      return cards.length === list.cards.length ? list : { ...list, cards };
    });
    if (count === 0) return board;
    return logBoardActivity(
      { ...board, lists },
      'cards-deleted',
      `deleted ${count} ${count === 1 ? 'card' : 'cards'}`,
      author,
      now,
    );
  });
}

/* -------------------------------------------------------------------------- */
/* Saved filters                                                               */
/* -------------------------------------------------------------------------- */

export function saveBoardFilter(
  state: KandoState,
  boardId: string,
  name: string,
  filters: BoardFilters,
): KandoState {
  const title = normalizeTitle(name);
  if (!title) return state;
  return updateBoard(state, boardId, (board) => {
    const existing = board.savedFilters.find(
      (filter) => filter.name.toLowerCase() === title.toLowerCase(),
    );
    if (existing) {
      return {
        ...board,
        savedFilters: board.savedFilters.map((filter) =>
          filter.id === existing.id ? { ...filter, filters: cloneFilters(filters) } : filter,
        ),
      };
    }
    return {
      ...board,
      savedFilters: [
        ...board.savedFilters,
        {
          id: makeId('filter'),
          name: title,
          filters: cloneFilters(filters),
          createdAt: new Date().toISOString(),
        },
      ],
    };
  });
}

export function deleteSavedFilter(state: KandoState, boardId: string, filterId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const savedFilters = board.savedFilters.filter((filter) => filter.id !== filterId);
    return savedFilters.length === board.savedFilters.length ? board : { ...board, savedFilters };
  });
}

/* -------------------------------------------------------------------------- */
/* List upgrades                                                               */
/* -------------------------------------------------------------------------- */

function updateList(
  state: KandoState,
  boardId: string,
  listId: string,
  updater: (list: BoardList) => BoardList,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    let changed = false;
    const lists = board.lists.map((list) => {
      if (list.id !== listId) return list;
      const next = updater(list);
      if (next !== list) changed = true;
      return next;
    });
    return changed ? { ...board, lists } : board;
  });
}

export function setListDescription(
  state: KandoState,
  boardId: string,
  listId: string,
  description: string,
): KandoState {
  const next = description.trim();
  return updateList(state, boardId, listId, (list) =>
    list.description === next ? list : { ...list, description: next },
  );
}

export function setListWipLimit(
  state: KandoState,
  boardId: string,
  listId: string,
  limit: number | null,
): KandoState {
  const next =
    limit === null || !Number.isFinite(limit) || limit <= 0 ? null : Math.round(limit);
  return updateList(state, boardId, listId, (list) =>
    list.wipLimit === next ? list : { ...list, wipLimit: next },
  );
}

export function setListCollapsed(
  state: KandoState,
  boardId: string,
  listId: string,
  collapsed: boolean,
): KandoState {
  return updateList(state, boardId, listId, (list) =>
    list.collapsed === collapsed ? list : { ...list, collapsed },
  );
}

export function setListDone(
  state: KandoState,
  boardId: string,
  listId: string,
  isDoneList: boolean,
  author: string = 'You',
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const target = board.lists.find((list) => list.id === listId);
    if (!target || target.isDoneList === isDoneList) return board;
    return logBoardActivity(
      {
        ...board,
        lists: board.lists.map((list) =>
          list.id === listId ? { ...list, isDoneList } : list,
        ),
      },
      'list-done',
      isDoneList
        ? `marked “${target.title}” as a Done list`
        : `removed Done list status from “${target.title}”`,
      author,
    );
  });
}

export function sortList(
  state: KandoState,
  boardId: string,
  listId: string,
  key: ListSortKey | null,
): KandoState {
  return updateList(state, boardId, listId, (list) => {
    if (key === null) return list.sort === null ? list : { ...list, sort: null };
    const cards = sortCardsBy(list.cards, key);
    return { ...list, cards, sort: key };
  });
}

/* -------------------------------------------------------------------------- */
/* Recently viewed boards                                                      */
/* -------------------------------------------------------------------------- */

export function recordRecentBoard(state: KandoState, boardId: string): KandoState {
  const board = state.boards.find((item) => item.id === boardId && !item.archived);
  if (!board) return state;
  const next = [boardId, ...state.recentBoardIds.filter((id) => id !== boardId)].slice(0, 8);
  if (
    next.length === state.recentBoardIds.length &&
    next.every((id, index) => id === state.recentBoardIds[index])
  ) {
    return state;
  }
  return { ...state, recentBoardIds: next };
}

/* -------------------------------------------------------------------------- */
/* Helpers for UI                                                              */
/* -------------------------------------------------------------------------- */

export function getBoardSubtasks(board: Board, parentCardId: string): Card[] {
  return getSubtasks(board, parentCardId);
}

export function getCardSubtaskProgress(
  board: Board,
  parentCardId: string,
): { done: number; total: number } {
  const subtasks = getSubtasks(board, parentCardId);
  return {
    done: subtasks.filter((card) => isSubtaskComplete(board, card)).length,
    total: subtasks.length,
  };
}

export function setCardRecurrence(
  state: KandoState,
  boardId: string,
  cardId: string,
  recurrence: Recurrence,
  author: string = 'You',
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const location = locateCard(board, cardId);
    if (!location) return board;
    const endDate = recurrence.endDate && isValidISODate(recurrence.endDate) ? recurrence.endDate : null;
    if (
      location.card.recurrence.frequency === recurrence.frequency &&
      location.card.recurrence.endDate === endDate
    ) {
      return board;
    }
    const nextCard = logCard(
      {
        ...location.card,
        recurrence: { frequency: recurrence.frequency, endDate },
        updatedAt: nextIso(location.card.updatedAt),
      },
      'recurrence',
      recurrence.frequency === 'none'
        ? 'stopped repeating'
        : `set this card to repeat ${recurrence.frequency}`,
      author,
      new Date(),
    );
    return {
      ...board,
      lists: board.lists.map((list, index) =>
        index === location.listIndex
          ? {
              ...list,
              cards: list.cards.map((card) => (card.id === cardId ? nextCard : card)),
            }
          : list,
      ),
    };
  });
}

export function setCardParent(
  state: KandoState,
  boardId: string,
  cardId: string,
  parentId: string | null,
): KandoState {
  return mutateCard(state, boardId, cardId, (card) =>
    card.parentId === parentId ? card : { ...card, parentId, updatedAt: nextIso(card.updatedAt) },
  );
}

export function ensureWorkspaceMemberForBoard(state: KandoState, member: WorkspaceMember): KandoState {
  return ensureWorkspaceMember(state, member).state;
}

export { coerceCustomFieldValue };
