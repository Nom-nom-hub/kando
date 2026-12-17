import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  addCard,
  addChecklist,
  addChecklistItem,
  addList,
  createBoard,
  toggleChecklistItem,
  updateCard,
} from './boardState';
import { clearWorkspace, isValidState, loadWorkspace, saveWorkspace } from './storage';

function emptyState(): KandoState {
  const nowIso = new Date().toISOString();
  return {
    version: 4,
    workspaces: [
      {
        id: 'workspace-default',
        name: 'My workspace',
        description: '',
        defaultBackground: 'sunset',
        members: [
          {
            id: 'member-you',
            name: 'You',
            color: '#2F6B55',
            initials: 'YO',
            email: '',
            role: 'Admin',
          },
        ],
        collections: [],
        archived: false,
        archivedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    activeWorkspaceId: 'workspace-default',
    recentBoardIds: [],
    boards: [],
    settings: {
      displayName: 'You',
      appearance: { theme: 'light', density: 'comfortable' },
      viewAsMemberId: null,
    },
    updatedAt: nowIso,
  };
}

function buildState(): KandoState {
  let state = createBoard(emptyState(), {
    id: 'persist-board',
    title: 'Persisted board',
    background: 'tide',
  });
  state = addList(state, 'persist-board', 'Today', 'list-today');
  state = addCard(state, 'persist-board', 'list-today', 'Saved card', 'card-saved');
  state = updateCard(state, 'persist-board', 'card-saved', {
    description: 'This should survive a reload.',
    labels: ['fern', 'amber'],
    dueDate: '2026-12-24',
  });
  state = addChecklist(state, 'persist-board', 'card-saved', 'Checklist', 'You', 'cl-1');
  state = addChecklistItem(state, 'persist-board', 'card-saved', 'cl-1', 'Persist me', 'item-1');
  state = toggleChecklistItem(state, 'persist-board', 'card-saved', 'cl-1', 'item-1');
  return state;
}

describe('workspace persistence', () => {
  beforeEach(async () => {
    await clearWorkspace();
  });

  it('returns null before anything is saved', async () => {
    await expect(loadWorkspace()).resolves.toBeNull();
  });

  it('saves a state and loads an equal copy back', async () => {
    const state = buildState();
    await saveWorkspace(state);
    const loaded = await loadWorkspace();
    expect(loaded).toEqual(state);
    expect(loaded?.boards[0].lists[0].cards[0]).toMatchObject({
      title: 'Saved card',
      description: 'This should survive a reload.',
      labels: ['fern', 'amber'],
      dueDate: '2026-12-24',
    });
    expect(loaded?.boards[0].lists[0].cards[0].checklists[0].items[0]).toMatchObject({
      text: 'Persist me',
      done: true,
    });
  });

  it('serializes overlapping writes so the newest snapshot wins', async () => {
    const first = buildState();
    const second = addCard(first, 'persist-board', 'list-today', 'Newest card', 'card-newest');
    const third = updateCard(second, 'persist-board', 'card-newest', {
      description: 'Latest write',
    });

    await Promise.all([saveWorkspace(first), saveWorkspace(second), saveWorkspace(third)]);
    const loaded = await loadWorkspace();
    expect(loaded).toEqual(third);
    expect(loaded?.boards[0].lists[0].cards.map((card) => card.title)).toEqual([
      'Saved card',
      'Newest card',
    ]);
  });

  it('snapshots state at call time, so later mutations do not change the saved value', async () => {
    const state = buildState();
    const saving = saveWorkspace(state);
    const later = { ...state, settings: { ...state.settings, displayName: 'Changed later' } };
    await saving;
    expect((await loadWorkspace())?.settings.displayName).toBe('You');
    await saveWorkspace(later);
    expect((await loadWorkspace())?.settings.displayName).toBe('Changed later');
  });

  it('validates stored shapes defensively', () => {
    expect(isValidState(null)).toBe(false);
    expect(isValidState({ version: 3, boards: [], settings: { displayName: 'You' } })).toBe(true);
    expect(isValidState({ version: 9, boards: [], settings: { displayName: 'You' } })).toBe(false);
    expect(isValidState({ version: 2, boards: 'nope', settings: { displayName: 'You' } })).toBe(
      false,
    );
    expect(isValidState({ version: 2, boards: [], settings: {} })).toBe(false);
    expect(isValidState(buildState())).toBe(true);
  });

  it('migrates a version 1 workspace on load', async () => {
    const legacy = {
      version: 1,
      boards: [
        {
          id: 'legacy-board',
          title: 'Legacy board',
          description: 'Old data',
          background: 'sunset',
          starred: true,
          lists: [
            {
              id: 'legacy-list',
              title: 'Backlog',
              cards: [
                {
                  id: 'legacy-card',
                  title: 'Old card',
                  description: 'Old description',
                  labels: ['coral', 'teal'],
                  dueDate: '2026-12-20',
                  checklist: [{ id: 'step-1', text: 'Old step', done: true }],
                  comments: [
                    { id: 'note-1', author: 'You', text: 'Old comment', createdAt: '2026-12-01T10:00:00.000Z' },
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
      settings: { displayName: 'Teck' },
    };
    // Write the legacy record directly through the same store.
    await saveWorkspace(legacy as unknown as KandoState);
    const loaded = await loadWorkspace();
    expect(loaded?.version).toBe(4);
    expect(loaded?.workspaces[0].name).toBe('My workspace');
    expect(loaded?.boards[0].workspaceId).toBe(loaded?.workspaces[0].id);
    expect(loaded?.settings).toEqual({
      displayName: 'Teck',
      appearance: { theme: 'light', density: 'comfortable' },
      viewAsMemberId: null,
    });
    const board = loaded!.boards[0];
    expect(board.labels).toHaveLength(8);
    expect(board.members).toEqual([]);
    expect(board.view).toBe('board');
    const card = board.lists[0].cards[0];
    expect(card.labels).toEqual(['coral', 'teal']);
    expect(card.checklists).toHaveLength(1);
    expect(card.checklists[0].items[0]).toMatchObject({ text: 'Old step', done: true });
    expect(card.comments[0]).toMatchObject({ text: 'Old comment', reactions: {} });
    expect(card.activity.length).toBeGreaterThan(0);
    expect(card.archived).toBe(false);
  });
});
