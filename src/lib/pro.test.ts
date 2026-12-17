import { describe, expect, it } from 'vitest';
import type { Board, KandoState } from '../types';
import {
  addCard,
  addChecklist,
  addChecklistItem,
  addComment,
  addLabel,
  addList,
  addMember,
  createBoard,
  locateCard,
  moveCard,
  renameBoard,
  toggleChecklistItem,
  updateCard,
} from './boardState';
import { addAttachment } from './boardState';
import { createEmptyState, migrateState } from './migration';
import {
  addCardLink,
  addCustomField,
  addManualTime,
  addSubtask,
  addWorkspaceMember,
  archiveWorkspace,
  bulkAddLabel,
  bulkArchiveCards,
  bulkAssign,
  bulkDeleteCards,
  bulkMoveCards,
  bulkSetPriority,
  createCardFromTemplate,
  createCollection,
  createWorkspace,
  deleteCardTemplate,
  deleteCollection,
  deleteCustomField,
  deleteSavedFilter,
  deleteWorkspace,
  duplicateWorkspace,
  getCardSubtaskProgress,
  recordRecentBoard,
  removeCardLink,
  removeWorkspaceMember,
  renameCollection,
  restoreWorkspace,
  saveBoardFilter,
  saveCardAsTemplate,
  setBoardCollection,
  setBoardMemberRole,
  setCardCustomField,
  setCardParent,
  setCardRecurrence,
  setListDone,
  setTimeEstimate,
  setViewAsMember,
  sortList,
  startTimer,
  stopTimer,
  switchWorkspace,
  toggleSubtask,
  toggleVote,
  toggleWatch,
  updateWorkspaceDetails,
  updateWorkspaceMember,
} from './pro';
import { getSubtasks as getBoardSubtasks, isSubtaskComplete } from './links';
import { getBlockingTargets, isCardBlocked, isCardBlocking, wouldCreateLinkCycle, wouldCreateSubtaskCycle } from './links';
import { matchesCustomFieldFilter } from './customFields';
import { EMPTY_FILTERS, matchesFilters } from './filters';
import { recordHistory, undoHistory, redoHistory, emptyHistory } from './history';
import { getActiveWorkspace, getViewerKey, isReadOnlyForViewer } from './roles';
import { nextOccurrence, nextRecurrenceDueDate } from './recurrence';
import { sortCardsBy } from './listSort';
import { groupMyCards } from './myCards';
import { searchCards } from './search';
import { getTrackedMinutes, isOvertime } from './time';
import { getBoardCardCount, addBoard } from './boardState';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function baseState(): KandoState {
  let state = createEmptyState();
  state = createBoard(state, { id: 'b1', title: 'Board One', background: 'grove' });
  state = addList(state, 'b1', 'Todo', 'l1');
  state = addList(state, 'b1', 'Doing', 'l2');
  state = addList(state, 'b1', 'Done', 'l3');
  state = addCard(state, 'b1', 'l1', 'Alpha', 'c1', 'You', NOW);
  state = addCard(state, 'b1', 'l1', 'Beta', 'c2', 'You', NOW);
  state = addCard(state, 'b1', 'l2', 'Gamma', 'c3', 'You', NOW);
  return state;
}

function getBoard(state: KandoState, boardId = 'b1'): Board {
  return state.boards.find((board) => board.id === boardId)!;
}

function getCard(state: KandoState, cardId: string, boardId = 'b1') {
  return locateCard(getBoard(state, boardId), cardId)!.card;
}

describe('workspace migration', () => {
  it('moves legacy boards into a default My workspace and keeps content', () => {
    const legacy = {
      version: 2,
      boards: [
        {
          id: 'legacy-board',
          title: 'Legacy board',
          description: 'Old notes',
          background: 'tide',
          starred: true,
          labels: [
            { id: 'coral', name: 'Coral', color: '#E86A4A' },
            { id: 'teal', name: 'Teal', color: '#2F7E7A' },
          ],
          members: [{ id: 'm1', name: 'You', color: '#2F6B55', initials: 'YO' }],
          lists: [
            {
              id: 'legacy-list',
              title: 'Backlog',
              cards: [
                {
                  id: 'legacy-card',
                  title: 'Old card',
                  description: 'Old description',
                  labels: ['coral'],
                  members: ['m1'],
                  dueDate: '2026-12-20',
                  cover: { type: 'color', value: '#123456' },
                  checklist: [{ id: 'step-1', text: 'Old step', done: true }],
                  comments: [],
                  attachments: [
                    {
                      id: 'att-1',
                      name: 'brief.pdf',
                      mime: 'application/pdf',
                      size: 1200,
                      dataUrl: 'data:application/pdf;base64,AAAA',
                      createdAt: '2026-12-01T10:00:00.000Z',
                    },
                  ],
                  createdAt: '2026-12-01T09:00:00.000Z',
                },
              ],
            },
          ],
          createdAt: '2026-12-01T09:00:00.000Z',
          updatedAt: '2026-12-02T09:00:00.000Z',
        },
      ],
      settings: { displayName: 'You', appearance: { theme: 'dark', density: 'compact' } },
    };
    const migrated = migrateState(legacy)!;
    expect(migrated.version).toBe(4);
    expect(migrated.workspaces).toHaveLength(1);
    expect(migrated.workspaces[0].name).toBe('My workspace');
    expect(migrated.activeWorkspaceId).toBe(migrated.workspaces[0].id);
    expect(migrated.workspaces[0].members[0]).toMatchObject({ name: 'You', role: 'Admin' });
    expect(migrated.boards[0].workspaceId).toBe(migrated.workspaces[0].id);
    expect(migrated.boards[0].labels).toHaveLength(2);
    expect(migrated.boards[0].members[0]).toMatchObject({ id: 'm1', name: 'You' });
    expect(migrated.boards[0].permissions.roles.m1).toBe('admin');
    expect(migrated.boards[0].visibility).toBe('workspace');
    const card = migrated.boards[0].lists[0].cards[0];
    expect(card.cover).toEqual({ type: 'color', value: '#123456' });
    expect(card.attachments[0].name).toBe('brief.pdf');
    expect(card.labels).toEqual(['coral']);
    expect(card.members).toEqual(['m1']);
    expect(migrated.settings).toMatchObject({
      displayName: 'You',
      appearance: { theme: 'dark', density: 'compact' },
      viewAsMemberId: null,
    });
    expect(migrated.boards[0].activity.length).toBeGreaterThan(0);
    expect(migrated.recentBoardIds).toEqual([]);

    // Version 3 data round-trips through migration and keeps its workspaces.
    const again = migrateState(migrated)!;
    expect(again.workspaces.map((item) => item.name)).toEqual(['My workspace']);
    expect(again.boards[0].workspaceId).toBe(again.workspaces[0].id);
  });
});

describe('workspaces', () => {
  it('creates, renames, updates details, archives, restores, duplicates and deletes', () => {
    let state = baseState();
    const firstId = getActiveWorkspace(state).id;

    state = createWorkspace(state, 'Client work', 'Projects for clients', 'tide');
    const created = getActiveWorkspace(state);
    expect(created.name).toBe('Client work');
    expect(created.description).toBe('Projects for clients');
    expect(created.defaultBackground).toBe('tide');
    expect(state.workspaces).toHaveLength(2);

    // New workspace starts empty; switching back shows the original board.
    expect(getActiveWorkspace(state).id).not.toBe(firstId);
    state = switchWorkspace(state, firstId);
    expect(getActiveWorkspace(state).id).toBe(firstId);
    expect(getBoard(state).workspaceId).toBe(firstId);

    state = updateWorkspaceDetails(state, firstId, {
      name: 'Studio',
      description: 'Design work',
      defaultBackground: 'iris',
    });
    expect(state.workspaces.find((item) => item.id === firstId)).toMatchObject({
      name: 'Studio',
      description: 'Design work',
      defaultBackground: 'iris',
    });

    state = duplicateWorkspace(state, firstId, 'You', NOW);
    const source = state.workspaces.find((item) => item.id === firstId)!;
    const copy = state.workspaces.find((item) => item.id !== firstId && item.name.includes('Studio'))!;
    expect(copy).toBeTruthy();
    expect(copy.id).not.toBe(source.id);
    const copiedBoards = state.boards.filter((board) => board.workspaceId === copy.id);
    expect(copiedBoards).toHaveLength(1);
    expect(copiedBoards[0].id).not.toBe('b1');
    expect(copiedBoards[0].title).toBe('Board One');
    expect(copiedBoards[0].lists[0].cards[0].title).toBe('Alpha');

    state = archiveWorkspace(state, copy.id);
    expect(state.workspaces.find((item) => item.id === copy.id)?.archived).toBe(true);
    state = restoreWorkspace(state, copy.id);
    expect(state.workspaces.find((item) => item.id === copy.id)?.archived).toBe(false);

    state = switchWorkspace(state, copy.id);
    state = deleteWorkspace(state, copy.id);
    expect(state.workspaces.some((item) => item.id === copy.id)).toBe(false);
    expect(state.boards.some((board) => board.workspaceId === copy.id)).toBe(false);
    expect(getActiveWorkspace(state).id).toBe(firstId);
    expect(getBoardCardCount(getBoard(state))).toBe(3);
  });

  it('records recently viewed boards without duplicates and keeps the newest first', () => {
    let state = baseState();
    state = addBoard(
      state,
      { ...getBoard(state), id: 'b2', title: 'Second', lists: [] },
    );
    state = recordRecentBoard(state, 'b1');
    state = recordRecentBoard(state, 'b2');
    state = recordRecentBoard(state, 'b1');
    expect(state.recentBoardIds).toEqual(['b1', 'b2']);
    expect(recordRecentBoard(state, 'missing')).toBe(state);
  });
});

describe('members, roles and read-only view', () => {
  it('adds workspace members with roles, edits them and enforces board read-only via View as', () => {
    let state = baseState();
    const workspaceId = getActiveWorkspace(state).id;
    state = addWorkspaceMember(state, workspaceId, {
      name: 'Mira',
      email: 'mira@example.com',
      role: 'Member',
    });
    state = addWorkspaceMember(state, workspaceId, { name: 'Riley', role: 'Observer' });
    const workspace = getActiveWorkspace(state);
    const mira = workspace.members.find((member) => member.name === 'Mira')!;
    const riley = workspace.members.find((member) => member.name === 'Riley')!;
    expect(mira.email).toBe('mira@example.com');
    expect(riley.role).toBe('Observer');

    state = updateWorkspaceMember(state, workspaceId, mira.id, { role: 'Admin', email: 'hi@example.com' });
    expect(getActiveWorkspace(state).members.find((member) => member.id === mira.id)).toMatchObject({
      role: 'Admin',
      email: 'hi@example.com',
    });

    // Board members can be granted per-board roles.
    state = setBoardMemberRole(state, 'b1', mira.id, 'member', 'You');
    state = setBoardMemberRole(state, 'b1', riley.id, 'observer', 'You');
    let board = getBoard(state);
    expect(board.permissions.roles[mira.id]).toBe('member');
    expect(board.permissions.roles[riley.id]).toBe('observer');
    expect(board.members.some((member) => member.id === riley.id)).toBe(true);

    // Current user (no View as) can edit.
    expect(isReadOnlyForViewer(state, board)).toBe(false);

    // Viewing as an observer makes the board read-only.
    state = setViewAsMember(state, riley.id);
    expect(isReadOnlyForViewer(state, getBoard(state))).toBe(true);
    expect(getViewerKey(state)).toBe(riley.id);

    // Viewing as a member stays editable.
    state = setViewAsMember(state, mira.id);
    expect(isReadOnlyForViewer(state, getBoard(state))).toBe(false);
    expect(getViewerKey(state)).toBe(mira.id);

    // Removing a board role also drops the member from the board and makes it read-only.
    state = setBoardMemberRole(state, 'b1', mira.id, null, 'You');
    board = getBoard(state);
    expect(board.permissions.roles[mira.id]).toBeUndefined();
    expect(board.members.some((member) => member.id === mira.id)).toBe(false);
    expect(isReadOnlyForViewer(state, board)).toBe(true);

    // Guests are view-only too.
    state = setViewAsMember(state, null);
    state = setBoardMemberRole(state, 'b1', mira.id, 'guest', 'You');
    state = setViewAsMember(state, mira.id);
    expect(isReadOnlyForViewer(state, getBoard(state))).toBe(true);

    // Removing a workspace member clears their board role.
    state = removeWorkspaceMember(state, workspaceId, riley.id);
    expect(getActiveWorkspace(state).members.some((member) => member.id === riley.id)).toBe(false);
    expect(getBoard(state).permissions.roles[riley.id]).toBeUndefined();
  });
});

describe('collections', () => {
  it('creates, renames, assigns boards and deletes collections', () => {
    let state = baseState();
    const workspaceId = getActiveWorkspace(state).id;
    state = createCollection(state, workspaceId, 'Product');
    state = createCollection(state, workspaceId, 'Studio');
    let workspace = getActiveWorkspace(state);
    const product = workspace.collections.find((item) => item.name === 'Product')!;
    const studio = workspace.collections.find((item) => item.name === 'Studio')!;

    state = setBoardCollection(state, 'b1', product.id);
    expect(getBoard(state).collectionId).toBe(product.id);
    workspace = getActiveWorkspace(state);
    expect(workspace.collections.find((item) => item.id === product.id)?.boardIds).toEqual(['b1']);

    // Moving to another collection replaces the old membership.
    state = setBoardCollection(state, 'b1', studio.id);
    workspace = getActiveWorkspace(state);
    expect(workspace.collections.find((item) => item.id === product.id)?.boardIds).toEqual([]);
    expect(workspace.collections.find((item) => item.id === studio.id)?.boardIds).toEqual(['b1']);

    state = renameCollection(state, workspaceId, studio.id, 'Operations');
    expect(
      getActiveWorkspace(state).collections.find((item) => item.id === studio.id)?.name,
    ).toBe('Operations');

    state = deleteCollection(state, workspaceId, studio.id);
    workspace = getActiveWorkspace(state);
    expect(workspace.collections.some((item) => item.id === studio.id)).toBe(false);
    expect(getBoard(state).collectionId).toBeNull();
  });
});

describe('custom fields', () => {
  it('adds typed fields, sets values, filters across them, and deletes with values', () => {
    let state = baseState();
    state = addCustomField(state, 'b1', { name: 'Effort', type: 'number' }, 'You');
    state = addCustomField(
      state,
      'b1',
      { name: 'Channel', type: 'dropdown', options: ['Blog', 'Email', 'Blog'] },
      'You',
    );
    state = addCustomField(state, 'b1', { name: 'Reviewed', type: 'checkbox' }, 'You');
    const boardFields = getBoard(state).customFields;
    expect(boardFields.map((field) => field.type)).toEqual(['number', 'dropdown', 'checkbox']);
    const effort = boardFields[0];
    const channel = boardFields[1];
    const reviewed = boardFields[2];
    expect(channel.options).toEqual(['Blog', 'Email']);

    state = setCardCustomField(state, 'b1', 'c1', effort.id, 5, 'You');
    state = setCardCustomField(state, 'b1', 'c1', channel.id, 'Blog', 'You');
    state = setCardCustomField(state, 'b1', 'c1', reviewed.id, true, 'You');
    state = setCardCustomField(state, 'b1', 'c2', effort.id, 2, 'You');
    expect(getCard(state, 'c1').customFields).toMatchObject({
      [effort.id]: 5,
      [channel.id]: 'Blog',
      [reviewed.id]: true,
    });

    const board = getBoard(state);
    const filters = { ...EMPTY_FILTERS, custom: { [channel.id]: 'Blog' } };
    expect(matchesFilters(getCard(state, 'c1'), board, filters, NOW)).toBe(true);
    expect(matchesFilters(getCard(state, 'c2'), board, filters, NOW)).toBe(false);
    expect(matchesCustomFieldFilter(channel, 'Blog', 'Blog')).toBe(true);
    expect(matchesCustomFieldFilter(channel, 'Blog', 'Email')).toBe(false);
    expect(
      matchesFilters(getCard(state, 'c2'), board, { ...EMPTY_FILTERS, custom: { [effort.id]: '2' } }, NOW),
    ).toBe(true);
    expect(
      matchesFilters(getCard(state, 'c1'), board, { ...EMPTY_FILTERS, custom: { [reviewed.id]: 'true' } }, NOW),
    ).toBe(true);

    state = deleteCustomField(state, 'b1', channel.id, 'You');
    expect(getBoard(state).customFields.some((field) => field.id === channel.id)).toBe(false);
    expect(getCard(state, 'c1').customFields[channel.id]).toBeUndefined();
    expect(getCard(state, 'c1').customFields[effort.id]).toBe(5);
  });
});

describe('templates', () => {
  it('saves a card as a template and creates cards from it with defaults', () => {
    let state = baseState();
    state = addCustomField(state, 'b1', { name: 'Channel', type: 'dropdown', options: ['Blog', 'Email'] }, 'You');
    const fieldId = getBoard(state).customFields[0].id;
    state = updateCard(
      state,
      'b1',
      'c1',
      {
        description: 'Launch steps',
        labels: ['coral', 'sky'],
        priority: 'high',
        customFields: { [fieldId]: 'Blog' },
      },
      'You',
      NOW,
    );
    state = setCardCustomField(state, 'b1', 'c1', fieldId, 'Blog', 'You');
    state = addChecklist(state, 'b1', 'c1', 'Launch', 'You', 'cl-1');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Write post', 'i-1');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Send email', 'i-2');
    state = toggleChecklistItem(state, 'b1', 'c1', 'cl-1', 'i-1', 'You');
    state = addComment(state, 'b1', 'c1', 'A comment', 'You');

    state = saveCardAsTemplate(state, 'b1', 'c1', 'Launch kit', 'You', NOW);
    const template = getBoard(state).cardTemplates[0];
    expect(template.name).toBe('Launch kit');
    expect(template.title).toBe('Alpha');
    expect(template.description).toBe('Launch steps');
    expect(template.labels).toEqual(['coral', 'sky']);
    expect(template.priority).toBe('high');
    expect(template.customFields[fieldId]).toBe('Blog');
    expect(template.checklists).toEqual([{ title: 'Launch', items: ['Write post', 'Send email'] }]);

    const before = getBoardCardCount(getBoard(state));
    state = createCardFromTemplate(state, 'b1', 'l2', template.id, 'You', NOW);
    const board = getBoard(state);
    expect(getBoardCardCount(board)).toBe(before + 1);
    const created = board.lists[1].cards[board.lists[1].cards.length - 1];
    expect(created.title).toBe('Alpha');
    expect(created.description).toBe('Launch steps');
    expect(created.labels).toEqual(['coral', 'sky']);
    expect(created.priority).toBe('high');
    expect(created.customFields[fieldId]).toBe('Blog');
    expect(created.checklists[0].title).toBe('Launch');
    expect(created.checklists[0].items.map((item) => item.text)).toEqual(['Write post', 'Send email']);
    expect(created.checklists[0].items.every((item) => !item.done)).toBe(true);
    expect(created.comments).toHaveLength(0);

    state = deleteCardTemplate(state, 'b1', template.id, 'You');
    expect(getBoard(state).cardTemplates).toHaveLength(0);
  });
});

describe('recurring cards', () => {
  it('calculates next dates for every frequency and respects end dates', () => {
    expect(nextOccurrence('2026-12-17', 'daily')).toBe('2026-12-18');
    // 2026-12-18 is a Friday, so weekdays moves to Monday.
    expect(nextOccurrence('2026-12-18', 'weekdays')).toBe('2026-12-21');
    expect(nextOccurrence('2026-12-17', 'weekly')).toBe('2026-12-24');
    expect(nextOccurrence('2027-01-31', 'monthly')).toBe('2027-02-28');
    expect(nextOccurrence('2026-12-17', 'none')).toBeNull();
    expect(nextOccurrence('bad', 'daily')).toBeNull();
    expect(
      nextRecurrenceDueDate({
        dueDate: '2026-12-17',
        recurrence: { frequency: 'weekly', endDate: '2026-12-20' },
      }),
    ).toBeNull();
    expect(
      nextRecurrenceDueDate({
        dueDate: '2026-12-17',
        recurrence: { frequency: 'weekly', endDate: '2026-12-31' },
      }),
    ).toBe('2026-12-24');
  });

  it('spawns the next copy with reset checklists when the due date is ticked or moved to Done', () => {
    let state = baseState();
    state = setCardRecurrence(state, 'b1', 'c1', { frequency: 'weekly', endDate: null }, 'You');
    state = updateCard(state, 'b1', 'c1', { dueDate: '2026-12-17' }, 'You', NOW);
    state = addChecklist(state, 'b1', 'c1', 'Steps', 'You', 'cl-1');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Step one', 'i-1');
    state = toggleChecklistItem(state, 'b1', 'c1', 'cl-1', 'i-1', 'You');
    const sourceBefore = getCard(state, 'c1');
    expect(sourceBefore.dueDone).toBe(false);

    state = updateCard(state, 'b1', 'c1', { dueDone: true }, 'You', NOW);
    let board = getBoard(state);
    const todo = board.lists[0].cards;
    // Source stays put; the next copy is inserted after it in the same list.
    expect(todo.map((card) => card.id).indexOf('c1')).toBeGreaterThanOrEqual(0);
    const copy = todo.find((card) => card.id !== 'c1' && card.title === 'Alpha')!;
    expect(copy).toBeTruthy();
    expect(copy.dueDate).toBe('2026-12-24');
    expect(copy.dueDone).toBe(false);
    expect(copy.recurrence.frequency).toBe('weekly');
    expect(copy.checklists[0].items[0].done).toBe(false);
    expect(getCard(state, 'c1').recurrence.frequency).toBe('none');

    // Done list: moving a recurring card into a list marked as Done spawns the next copy.
    state = updateCard(state, 'b1', 'c2', { dueDate: '2026-12-17' }, 'You', NOW);
    state = setCardRecurrence(state, 'b1', 'c2', { frequency: 'daily', endDate: null }, 'You');
    state = setListDone(state, 'b1', 'l3', true, 'You');
    state = moveCard(state, 'b1', 'c2', 'l3', 0, 'You', NOW);
    board = getBoard(state);
    const movedToDone = board.lists[2].cards.find((card) => card.id === 'c2')!;
    expect(movedToDone.recurrence.frequency).toBe('none');
    const nextCopy = board.lists[0].cards.find(
      (card) => card.title === 'Beta' && card.id !== 'c2' && card.dueDate === '2026-12-18',
    );
    expect(nextCopy).toBeTruthy();
  });
});

describe('card links and dependency cycles', () => {
  it('links cards symmetrically, prevents cycles and flags blocked or blocking cards', () => {
    let state = baseState();
    state = addCardLink(state, 'b1', 'c1', 'c2', 'blocking', 'You', NOW);
    let board = getBoard(state);
    expect(getCard(state, 'c1').links).toEqual([
      expect.objectContaining({ type: 'blocking', cardId: 'c2' }),
    ]);
    expect(getCard(state, 'c2').links).toEqual([
      expect.objectContaining({ type: 'blocked_by', cardId: 'c1' }),
    ]);
    expect(isCardBlocking(board, getCard(state, 'c1'))).toBe(true);
    expect(isCardBlocked(board, getCard(state, 'c2'))).toBe(true);
    expect(getBlockingTargets(board, 'c1').map((card) => card.id)).toEqual(['c2']);

    state = addCardLink(state, 'b1', 'c2', 'c3', 'blocking', 'You', NOW);
    board = getBoard(state);
    // Adding c3 -> c1 blocking would close a loop, so it is rejected.
    expect(wouldCreateLinkCycle(board, 'c3', 'c1', 'blocking')).toBe(true);
    const before = state;
    state = addCardLink(state, 'b1', 'c3', 'c1', 'blocking', 'You', NOW);
    expect(state).toBe(before);

    // Related links and blocked-by links are allowed in the other direction.
    state = addCardLink(state, 'b1', 'c3', 'c1', 'related', 'You', NOW);
    expect(getCard(state, 'c1').links.some((link) => link.type === 'related' && link.cardId === 'c3')).toBe(true);

    const c2LinkToC1 = getCard(state, 'c2').links.find((link) => link.cardId === 'c1')!;
    state = removeCardLink(state, 'b1', 'c2', c2LinkToC1.id, 'You');
    expect(getCard(state, 'c1').links.some((link) => link.cardId === 'c2')).toBe(false);
    expect(isCardBlocked(getBoard(state), getCard(state, 'c2'))).toBe(false);
  });
});

describe('subtasks', () => {
  it('creates real child cards, tracks progress and completes through the Done list', () => {
    let state = baseState();
    state = addCard(state, 'b1', 'l1', 'Existing child', 'c9', 'You', NOW);
    state = setCardParent(state, 'b1', 'c9', 'c1');
    state = addSubtask(state, 'b1', 'c1', 'First subtask', 'You', NOW);
    let board = getBoard(state);
    const children = getBoardSubtasks(board, 'c1');
    expect(children.map((card) => card.title).sort()).toEqual(['Existing child', 'First subtask']);
    expect(children.every((card) => card.parentId === 'c1')).toBe(true);
    expect(getCard(state, 'c9').parentId).toBe('c1');
    expect(getCardSubtaskProgress(getBoard(state), 'c1')).toEqual({ done: 0, total: 2 });

    // Subtask cycles are rejected.
    expect(wouldCreateSubtaskCycle(board, 'c9', 'c1')).toBe(true);
    expect(wouldCreateSubtaskCycle(board, 'c1', 'c3')).toBe(false);

    state = toggleSubtask(state, 'b1', 'c9', 'You', NOW);
    board = getBoard(state);
    expect(isSubtaskComplete(board, getCard(state, 'c9'))).toBe(true);
    expect(getCardSubtaskProgress(getBoard(state), 'c1')).toEqual({ done: 1, total: 2 });

    // With a Done list, completing moves the child card into it.
    state = setListDone(state, 'b1', 'l3', true, 'You');
    const firstSubtaskId = getBoardSubtasks(getBoard(state), 'c1').find(
      (card) => card.title === 'First subtask',
    )!.id;
    state = toggleSubtask(state, 'b1', firstSubtaskId, 'You', NOW);
    board = getBoard(state);
    expect(board.lists[2].cards.some((card) => card.id === firstSubtaskId)).toBe(true);
    expect(isSubtaskComplete(board, getCard(state, firstSubtaskId))).toBe(true);
    expect(getCardSubtaskProgress(getBoard(state), 'c1')).toEqual({ done: 2, total: 2 });

    // Toggling again reopens and moves it back to the open list.
    state = toggleSubtask(state, 'b1', firstSubtaskId, 'You', NOW);
    board = getBoard(state);
    expect(board.lists[2].cards.some((card) => card.id === firstSubtaskId)).toBe(false);
    expect(isSubtaskComplete(board, getCard(state, firstSubtaskId))).toBe(false);
    expect(getCardSubtaskProgress(getBoard(state), 'c1')).toEqual({ done: 1, total: 2 });
  });
});

describe('votes and watching', () => {
  it('toggles votes and watchers for the current viewer', () => {
    let state = baseState();
    state = toggleVote(state, 'b1', 'c1', 'member-you', 'You');
    state = toggleVote(state, 'b1', 'c1', 'member-mira', 'You');
    expect(getCard(state, 'c1').votes).toEqual(['member-you', 'member-mira']);
    state = toggleWatch(state, 'b1', 'c1', 'member-you', 'You');
    expect(getCard(state, 'c1').watchers).toEqual(['member-you']);
    state = toggleVote(state, 'b1', 'c1', 'member-you', 'You');
    state = toggleWatch(state, 'b1', 'c1', 'member-you', 'You');
    expect(getCard(state, 'c1').votes).toEqual(['member-mira']);
    expect(getCard(state, 'c1').watchers).toEqual([]);
  });
});

describe('time tracking', () => {
  it('tracks manual minutes, timer sessions, totals and overtime', () => {
    let state = baseState();
    state = setTimeEstimate(state, 'b1', 'c1', 60, 'You', NOW);
    state = addManualTime(state, 'b1', 'c1', 30, 'You', NOW);
    expect(getCard(state, 'c1').time.trackedMinutes).toBe(30);
    expect(getTrackedMinutes(getCard(state, 'c1').time, NOW)).toBe(30);

    state = startTimer(state, 'b1', 'c1', 'You', NOW);
    const tenLater = new Date(NOW.getTime() + 10 * 60_000);
    expect(getTrackedMinutes(getCard(state, 'c1').time, tenLater)).toBe(40);
    state = stopTimer(state, 'b1', 'c1', 'You', tenLater);
    expect(getCard(state, 'c1').time.timerStartedAt).toBeNull();
    expect(getCard(state, 'c1').time.trackedMinutes).toBe(40);
    expect(getTrackedMinutes(getCard(state, 'c1').time, tenLater)).toBe(40);
    expect(isOvertime(getCard(state, 'c1'), tenLater)).toBe(false);

    state = addManualTime(state, 'b1', 'c1', 25, 'You', tenLater);
    expect(getCard(state, 'c1').time.trackedMinutes).toBe(65);
    expect(isOvertime(getCard(state, 'c1'), tenLater)).toBe(true);
  });
});

describe('bulk operations and undo', () => {
  it('moves, labels, assigns, sets priority, archives and deletes cards in bulk, with undo', () => {
    let state = baseState();
    state = addLabel(state, 'b1', 'Focus', '#D4522D', 'lbl-focus');
    state = addMember(state, 'b1', 'Mira', '#C55A83', 'm-mira');
    let history = emptyHistory();
    const commit = (next: KandoState, label: string) => {
      history = recordHistory(history, state, label);
      state = next;
    };

    commit(bulkMoveCards(state, 'b1', ['c1', 'c2'], 'l2', 'You', NOW), 'Move 2 cards');
    let board = getBoard(state);
    expect(board.lists[1].cards.map((card) => card.id)).toEqual(['c3', 'c1', 'c2']);
    expect(board.lists[0].cards).toHaveLength(0);

    commit(bulkAddLabel(state, 'b1', ['c1', 'c2'], 'lbl-focus', 'You', NOW), 'Label cards');
    commit(bulkAssign(state, 'b1', ['c1', 'c2'], 'm-mira', 'You', NOW), 'Assign cards');
    commit(bulkSetPriority(state, 'b1', ['c1', 'c2'], 'urgent', 'You', NOW), 'Set priority');
    board = getBoard(state);
    for (const id of ['c1', 'c2']) {
      const card = locateCard(board, id)!.card;
      expect(card.labels).toContain('lbl-focus');
      expect(card.members).toContain('m-mira');
      expect(card.priority).toBe('urgent');
    }

    commit(bulkArchiveCards(state, 'b1', ['c1', 'c2'], 'You', NOW), 'Archive 2 cards');
    board = getBoard(state);
    expect(locateCard(board, 'c1')?.card.archived).toBe(true);
    expect(locateCard(board, 'c2')?.card.archived).toBe(true);

    const undone = undoHistory(history, state)!;
    expect(undone.label).toBe('Archive 2 cards');
    state = undone.state;
    history = undone.history;
    expect(locateCard(getBoard(state), 'c1')?.card.archived).toBe(false);

    const redone = redoHistory(history, state)!;
    state = redone.state;
    expect(locateCard(getBoard(state), 'c1')?.card.archived).toBe(true);

    state = bulkDeleteCards(state, 'b1', ['c3', 'does-not-exist'], 'You', NOW);
    board = getBoard(state);
    expect(locateCard(board, 'c3')).toBeNull();
    expect(board.lists.flatMap((list) => list.cards)).toHaveLength(2);
    expect(board.lists.flatMap((list) => list.cards).every((card) => card.archived)).toBe(true);
  });
});

describe('search, saved filters and sorting', () => {
  it('searches descriptions, comments and attachment names with match fields', () => {
    let state = baseState();
    state = updateCard(state, 'b1', 'c1', { description: 'Launch **email** copy' }, 'You', NOW);
    state = addComment(state, 'b1', 'c2', 'Waiting on the venue invoice', 'You');
    state = addCard(state, 'b1', 'l1', 'With file', 'c4', 'You', NOW);
    state = addAttachment(
      state,
      'b1',
      'c4',
      {
        name: 'brand-guide.pdf',
        mime: 'application/pdf',
        size: 2048,
        dataUrl: 'data:application/pdf;base64,AAAA',
      },
      'You',
    );
    const description = searchCards(state, 'EMAIL copy')[0];
    expect(description).toMatchObject({ cardId: 'c1', matchField: 'description' });
    expect(description.snippet).toContain('email');
    const comment = searchCards(state, 'venue invoice')[0];
    expect(comment).toMatchObject({ cardId: 'c2', matchField: 'comment' });
    const attachment = searchCards(state, 'brand-guide')[0];
    expect(attachment).toMatchObject({ cardId: 'c4', matchField: 'attachment' });
    expect(attachment.snippet).toContain('brand-guide.pdf');
    expect(searchCards(state, 'alpha')[0]).toMatchObject({ cardId: 'c1', matchField: 'title' });
    expect(searchCards(state, 'zzz')).toEqual([]);
  });

  it('saves, updates, applies and deletes board filters, including priority and custom fields', () => {
    let state = baseState();
    state = addCustomField(state, 'b1', { name: 'Effort', type: 'number' }, 'You');
    const fieldId = getBoard(state).customFields[0].id;
    state = updateCard(state, 'b1', 'c1', { priority: 'high' }, 'You', NOW);
    state = updateCard(state, 'b1', 'c2', { priority: 'low' }, 'You', NOW);
    state = setCardCustomField(state, 'b1', 'c1', fieldId, 5, 'You');

    const filters = { ...EMPTY_FILTERS, priority: 'high' as const, custom: { [fieldId]: '5' } };
    state = saveBoardFilter(state, 'b1', 'High effort', filters);
    state = saveBoardFilter(state, 'b1', 'Urgent only', { ...EMPTY_FILTERS, priority: 'urgent' as const });
    let board = getBoard(state);
    expect(board.savedFilters.map((filter) => filter.name)).toEqual(['High effort', 'Urgent only']);
    const saved = board.savedFilters[0];
    expect(saved.filters.priority).toBe('high');
    expect(saved.filters.custom).toEqual({ [fieldId]: '5' });
    expect(matchesFilters(getCard(state, 'c1'), board, saved.filters, NOW)).toBe(true);
    expect(matchesFilters(getCard(state, 'c2'), board, saved.filters, NOW)).toBe(false);

    // Saving under the same name updates instead of duplicating.
    state = saveBoardFilter(state, 'b1', 'High effort', { ...EMPTY_FILTERS, priority: 'low' as const });
    board = getBoard(state);
    expect(board.savedFilters).toHaveLength(2);
    expect(board.savedFilters[0].filters.priority).toBe('low');

    state = deleteSavedFilter(state, 'b1', saved.id);
    expect(getBoard(state).savedFilters.map((filter) => filter.name)).toEqual(['Urgent only']);
  });

  it('sorts cards by due date, priority, title or created order and shows the sorted state', () => {
    let state = baseState();
    const day = 24 * 60 * 60 * 1000;
    state = updateCard(state, 'b1', 'c1', { dueDate: '2026-12-20', priority: 'low' }, 'You', NOW);
    state = updateCard(state, 'b1', 'c2', { dueDate: '2026-12-18', priority: 'urgent' }, 'You', NOW);
    state = updateCard(
      state,
      'b1',
      'c3',
      { priority: 'medium' },
      'You',
      new Date(NOW.getTime() + day),
    );
    const cards = getBoard(state).lists[0].cards;

    expect(sortCardsBy(cards, 'due').map((card) => card.id)).toEqual(['c2', 'c1']);
    expect(sortCardsBy(cards, 'priority').map((card) => card.id)).toEqual(['c2', 'c1']);
    expect(sortCardsBy(cards, 'title').map((card) => card.title)).toEqual(['Alpha', 'Beta']);
    // Equal timestamps fall back to title order: Alpha, Beta, Gamma.
    expect(sortCardsBy(getBoard(state).lists[1].cards.concat(cards), 'created').slice(-1)[0].id).toBe('c3');

    state = sortList(state, 'b1', 'l1', 'due');
    let list = getBoard(state).lists[0];
    expect(list.cards.map((card) => card.id)).toEqual(['c2', 'c1']);
    expect(list.sort).toBe('due');

    // Manual drag is still allowed after sorting; sorting again re-applies the order.
    state = moveCard(state, 'b1', 'c1', 'l1', 0, 'You', NOW);
    list = getBoard(state).lists[0];
    expect(list.cards.map((card) => card.id)).toEqual(['c1', 'c2']);

    state = sortList(state, 'b1', 'l1', null);
    expect(getBoard(state).lists[0].sort).toBeNull();
    expect(getBoard(state).lists[0].cards.map((card) => card.id)).toEqual(['c1', 'c2']);
  });
});

describe('My cards grouping', () => {
  it('groups a member cards by due date and supports a board filter', () => {
    let state = baseState();
    state = addWorkspaceMember(state, getActiveWorkspace(state).id, { name: 'Mira', role: 'Member' });
    const mira = getActiveWorkspace(state).members.find((member) => member.name === 'Mira')!;
    state = addMember(state, 'b1', 'Mira', '#C55A83', mira.id);
    state = updateCard(state, 'b1', 'c1', { members: [mira.id], dueDate: '2026-12-10' }, 'You', NOW);
    state = updateCard(state, 'b1', 'c2', { members: [mira.id], dueDate: '2026-12-17' }, 'You', NOW);
    state = updateCard(state, 'b1', 'c3', { members: [mira.id], dueDate: '2026-12-22' }, 'You', NOW);
    // Far future card needs its own member card; reuse c3's id on a second board instead.
    state = addBoard(state, {
      ...getBoard(state),
      id: 'b2',
      title: 'Board Two',
      lists: [],
      members: [{ id: mira.id, name: 'Mira', color: '#C55A83', initials: 'MI' }],
      permissions: { roles: { [mira.id]: 'member' } },
    });
    state = addList(state, 'b2', 'Later', 'l2-1');
    state = addCard(state, 'b2', 'l2-1', 'Far future', 'c-far', 'You', NOW);
    state = updateCard(state, 'b2', 'c-far', { members: [mira.id] }, 'You', NOW);
    state = addCard(state, 'b2', 'l2-1', 'No date', 'c-none', 'You', NOW);
    state = updateCard(state, 'b2', 'c-none', { members: [mira.id], dueDate: '2027-02-01' }, 'You', NOW);
    state = addCard(state, 'b2', 'l2-1', 'Done but dated', 'c-done', 'You', NOW);
    state = updateCard(
      state,
      'b2',
      'c-done',
      { members: [mira.id], dueDate: '2026-12-16', dueDone: true },
      'You',
      NOW,
    );

    const groups = groupMyCards(state, mira.id, 'all', NOW);
    expect(groups.overdue.map((item) => item.cardId)).toEqual(['c1']);
    expect(groups.today.map((item) => item.cardId)).toEqual(['c2']);
    expect(groups.next7.map((item) => item.cardId)).toEqual(['c3']);
    expect(groups.later.map((item) => item.cardId).sort()).toEqual(['c-done', 'c-none']);
    expect(groups.noDate.map((item) => item.cardId)).toEqual(['c-far']);
    expect(groups.overdue[0]).toMatchObject({ boardId: 'b1', boardTitle: 'Board One', listTitle: 'Todo' });

    const onlyBoardOne = groupMyCards(state, mira.id, 'b1', NOW);
    expect(onlyBoardOne.next7.map((item) => item.cardId)).toEqual(['c3']);
    expect(onlyBoardOne.later).toHaveLength(0);
    const onlyBoardTwo = groupMyCards(state, mira.id, 'b2', NOW);
    expect(onlyBoardTwo.overdue).toHaveLength(0);
    expect(onlyBoardTwo.later.map((item) => item.cardId).sort()).toEqual(['c-done', 'c-none']);

    expect(groupMyCards(state, null, 'all', NOW).overdue).toHaveLength(0);
  });
});

describe('board activity log', () => {
  it('records board-level events for board, list, card, member, label and field changes', () => {
    let state = createEmptyState();
    state = createBoard(state, { id: 'b1', title: 'Board One', background: 'grove' });
    state = renameBoard(state, 'b1', 'Roadmap', 'You');
    state = addList(state, 'b1', 'Todo', 'l1');
    state = addList(state, 'b1', 'Doing', 'l2');
    state = addCard(state, 'b1', 'l1', 'Alpha', 'c1', 'You', NOW);
    state = addCard(state, 'b1', 'l1', 'Beta', 'c2', 'You', NOW);
    state = moveCard(state, 'b1', 'c1', 'l2', 0, 'You', NOW);
    state = addLabel(state, 'b1', 'Focus', '#D4522D', 'lbl-focus');
    state = addMember(state, 'b1', 'Mira', '#C55A83', 'm-mira');
    state = addCustomField(state, 'b1', { name: 'Effort', type: 'number' }, 'You');
    const beforePriority = state;
    state = updateCard(state, 'b1', 'c1', { priority: 'high' }, 'You', NOW);

    const board = getBoard(state);
    const types = board.activity.map((entry) => entry.type);
    expect(types).toContain('board-created');
    expect(types).toContain('board-renamed');
    expect(types).toContain('list-added');
    expect(types).toContain('card-added');
    expect(types).toContain('card-moved');
    expect(types).toContain('label-added');
    expect(types).toContain('member-added');
    expect(types).toContain('field-added');
    expect(board.activity.some((entry) => entry.message.includes('Roadmap'))).toBe(true);
    expect(board.activity.some((entry) => entry.message.includes('Focus'))).toBe(true);
    expect(board.activity.every((entry) => entry.author.length > 0)).toBe(true);

    // Undo restores the log along with the state.
    const restored = undoHistory(recordHistory(emptyHistory(), beforePriority, 'Set priority'), state)!.state;
    expect(getCard(restored, 'c1').priority).toBe('none');
  });
});
