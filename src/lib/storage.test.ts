import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  addCard,
  addChecklistItem,
  addList,
  createBoard,
  toggleChecklistItem,
  updateCard,
} from './boardState';
import { clearWorkspace, isValidState, loadWorkspace, saveWorkspace } from './storage';

function emptyState(): KandoState {
  return { version: 1, boards: [], settings: { displayName: 'You' } };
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
  state = addChecklistItem(state, 'persist-board', 'card-saved', 'Persist me', 'item-1');
  state = toggleChecklistItem(state, 'persist-board', 'card-saved', 'item-1');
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
    expect(loaded?.boards[0].lists[0].cards[0].checklist[0]).toMatchObject({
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
    const later = { ...state, settings: { displayName: 'Changed later' } };
    await saving;
    expect((await loadWorkspace())?.settings.displayName).toBe('You');
    await saveWorkspace(later);
    expect((await loadWorkspace())?.settings.displayName).toBe('Changed later');
  });

  it('validates stored shapes defensively', () => {
    expect(isValidState(null)).toBe(false);
    expect(isValidState({ version: 2, boards: [], settings: { displayName: 'You' } })).toBe(false);
    expect(isValidState({ version: 1, boards: 'nope', settings: { displayName: 'You' } })).toBe(
      false,
    );
    expect(isValidState({ version: 1, boards: [], settings: {} })).toBe(false);
    expect(isValidState(buildState())).toBe(true);
  });
});
