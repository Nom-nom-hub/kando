import { describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  addCard,
  addChecklist,
  addChecklistItem,
  addComment,
  addList,
  createBoard,
  deleteBoard,
  deleteCard,
  deleteChecklistItem,
  deleteList,
  editChecklistItem,
  getBoardCardCount,
  getChecklistProgress,
  locateCard,
  moveCard,
  moveList,
  renameBoard,
  renameList,
  reorderChecklistItem,
  setBoardBackground,
  setDisplayName,
  shiftCard,
  shiftList,
  toggleBoardStar,
  toggleChecklistItem,
  updateCard,
} from './boardState';
import {
  describeDueDate,
  formatDueDate,
  formatTimestamp,
  getDueState,
  isValidISODate,
  shiftISODate,
} from './date';
import { createSampleWorkspace } from './sampleData';
import { searchCards } from './search';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function emptyState(): KandoState {
  const nowIso = NOW.toISOString();
  return {
    version: 5,
    workspaces: [
      {
        id: 'workspace-default',
        name: 'My workspace',
        description: '',
        defaultBackground: 'sunset',
        members: [],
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

function fixture() {
  let state = createBoard(emptyState(), {
    id: 'board-1',
    title: '  Launch   plan ',
    description: 'Ship the autumn release',
    background: 'iris',
  });
  state = addList(state, 'board-1', 'Backlog', 'list-a');
  state = addList(state, 'board-1', 'In progress', 'list-b');
  state = addList(state, 'board-1', 'Done', 'list-c');
  state = addCard(state, 'board-1', 'list-a', 'First card', 'card-1');
  state = addCard(state, 'board-1', 'list-a', 'Second card', 'card-2');
  state = addCard(state, 'board-1', 'list-a', 'Third card', 'card-3');
  state = addCard(state, 'board-1', 'list-b', 'Target card', 'card-4');
  return state;
}

function cardTitles(state: KandoState, boardId: string, listId: string): string[] {
  const board = state.boards.find((item) => item.id === boardId);
  const list = board?.lists.find((item) => item.id === listId);
  return list?.cards.map((card) => card.title) ?? [];
}

describe('boards', () => {
  it('creates a board with trimmed text, default flags, labels, and one of the presets', () => {
    const state = createBoard(emptyState(), {
      id: 'b1',
      title: '  Studio   reset ',
      description: '  A calmer week  ',
      background: 'grove',
    });
    expect(state.boards).toHaveLength(1);
    expect(state.boards[0]).toMatchObject({
      id: 'b1',
      title: 'Studio reset',
      description: 'A calmer week',
      background: 'grove',
      starred: false,
      lists: [],
      view: 'board',
      archived: false,
    });
    expect(state.boards[0].labels).toHaveLength(8);
    expect(Number.isNaN(Date.parse(state.boards[0].createdAt))).toBe(false);
  });

  it('ignores empty titles and falls back to a valid preset', () => {
    const base = emptyState();
    expect(createBoard(base, { title: '   ' })).toBe(base);
    const state = createBoard(base, { title: 'Board', background: 'hacker' as never });
    expect(state.boards[0].background).toBe('sunset');
  });

  it('renames, stars, changes cover, and deletes boards immutably', () => {
    const state = fixture();
    const renamed = renameBoard(state, 'board-1', 'Launch — Q4');
    expect(renamed.boards[0].title).toBe('Launch — Q4');
    expect(state.boards[0].title).toBe('Launch plan');

    const starred = toggleBoardStar(renamed, 'board-1');
    expect(starred.boards[0].starred).toBe(true);
    expect(toggleBoardStar(starred, 'board-1').boards[0].starred).toBe(false);

    const covered = setBoardBackground(starred, 'board-1', 'ink');
    expect(covered.boards[0].background).toBe('ink');
    expect(setBoardBackground(covered, 'board-1', 'ink')).toBe(covered);

    const deleted = deleteBoard(covered, 'board-1');
    expect(deleted.boards).toHaveLength(0);
    expect(deleteBoard(deleted, 'missing')).toBe(deleted);
    expect(covered.boards).toHaveLength(1);
  });

  it('does not rename a board to an empty title', () => {
    const state = fixture();
    expect(renameBoard(state, 'board-1', '   ')).toBe(state);
  });
});

describe('lists', () => {
  it('adds, renames, moves, shifts, and deletes lists', () => {
    let state = fixture();
    state = addList(state, 'board-1', '  Review  ', 'list-d');
    expect(state.boards[0].lists.map((list) => list.title)).toEqual([
      'Backlog',
      'In progress',
      'Done',
      'Review',
    ]);

    state = renameList(state, 'board-1', 'list-d', 'Ready');
    expect(state.boards[0].lists[3].title).toBe('Ready');

    state = moveList(state, 'board-1', 'list-c', 0);
    expect(state.boards[0].lists.map((list) => list.id)).toEqual([
      'list-c',
      'list-a',
      'list-b',
      'list-d',
    ]);

    state = shiftList(state, 'board-1', 'list-c', 'right');
    expect(state.boards[0].lists.map((list) => list.id)).toEqual([
      'list-a',
      'list-c',
      'list-b',
      'list-d',
    ]);

    const unchanged = shiftList(state, 'board-1', 'list-a', 'left');
    expect(unchanged).toBe(state);
    expect(shiftList(state, 'board-1', 'list-d', 'right')).toBe(state);

    state = deleteList(state, 'board-1', 'list-c');
    expect(state.boards[0].lists.map((list) => list.id)).toEqual(['list-a', 'list-b', 'list-d']);
  });

  it('clamps out-of-range list moves and treats no-op moves as unchanged', () => {
    const state = fixture();
    expect(moveList(state, 'board-1', 'list-a', -5)).toBe(state);
    expect(moveList(state, 'board-1', 'list-c', 99)).toBe(state);
    expect(moveList(state, 'board-1', 'list-a', 0)).toBe(state);
    expect(moveList(state, 'board-1', 'list-b', -5).boards[0].lists[0].id).toBe('list-b');
    expect(moveList(state, 'board-1', 'list-b', 99).boards[0].lists[2].id).toBe('list-b');
  });

  it('moves a list with its cards attached', () => {
    const state = fixture();
    const moved = moveList(state, 'board-1', 'list-a', 2);
    expect(moved.boards[0].lists.map((list) => list.id)).toEqual(['list-b', 'list-c', 'list-a']);
    expect(cardTitles(moved, 'board-1', 'list-a')).toEqual(['First card', 'Second card', 'Third card']);
    expect(cardTitles(moved, 'board-1', 'list-b')).toEqual(['Target card']);
  });

  it('rejects blank list titles', () => {
    const state = fixture();
    expect(addList(state, 'board-1', '   ')).toBe(state);
    expect(renameList(state, 'board-1', 'list-a', '  ')).toBe(state);
  });
});

describe('cards', () => {
  it('adds cards to the right list and counts them', () => {
    const state = fixture();
    expect(cardTitles(state, 'board-1', 'list-a')).toEqual([
      'First card',
      'Second card',
      'Third card',
    ]);
    expect(getBoardCardCount(state.boards[0])).toBe(4);
    expect(addCard(state, 'board-1', 'list-a', '   ')).toBe(state);
    expect(addCard(state, 'board-1', 'missing-list', 'Nope')).toBe(state);
  });

  it('updates title, description, labels and due date with validation', () => {
    const state = fixture();
    const updated = updateCard(state, 'board-1', 'card-1', {
      title: '  Renamed   card ',
      description: 'Line one\nLine two',
      labels: ['teal', 'coral', 'teal'],
      dueDate: '2026-12-20',
    });
    const card = locateCard(updated.boards[0], 'card-1')?.card;
    expect(card).toMatchObject({
      title: 'Renamed card',
      description: 'Line one\nLine two',
      labels: ['teal', 'coral'],
      dueDate: '2026-12-20',
    });
    expect(card?.activity.some((entry) => entry.type === 'renamed')).toBe(true);
    expect(card?.activity.some((entry) => entry.type === 'description')).toBe(true);

    const guarded = updateCard(updated, 'board-1', 'card-1', {
      title: '   ',
      dueDate: 'not-a-date',
      labels: ['nope' as never],
    });
    const guardedCard = locateCard(guarded.boards[0], 'card-1')?.card;
    expect(guardedCard?.title).toBe('Renamed card');
    expect(guardedCard?.dueDate).toBe('2026-12-20');
    // An invalid label list is filtered to an empty list.
    expect(guardedCard?.labels).toEqual([]);

    const cleared = updateCard(updated, 'board-1', 'card-1', { dueDate: null });
    expect(locateCard(cleared.boards[0], 'card-1')?.card.dueDate).toBeNull();
    expect(cardTitles(updated, 'board-1', 'list-a')[0]).toBe('Renamed card');
  });

  it('deletes a card from any list without touching the others', () => {
    const state = fixture();
    const next = deleteCard(state, 'board-1', 'card-2');
    expect(cardTitles(next, 'board-1', 'list-a')).toEqual(['First card', 'Third card']);
    expect(cardTitles(next, 'board-1', 'list-b')).toEqual(['Target card']);
    expect(deleteCard(next, 'board-1', 'missing')).toBe(next);
    expect(cardTitles(state, 'board-1', 'list-a')).toHaveLength(3);
  });

  it('reorders cards inside one list', () => {
    const state = fixture();
    const down = moveCard(state, 'board-1', 'card-1', 'list-a', 2);
    expect(cardTitles(down, 'board-1', 'list-a')).toEqual([
      'Second card',
      'Third card',
      'First card',
    ]);

    const up = moveCard(down, 'board-1', 'card-1', 'list-a', 1);
    expect(cardTitles(up, 'board-1', 'list-a')).toEqual([
      'Second card',
      'First card',
      'Third card',
    ]);

    expect(moveCard(up, 'board-1', 'card-1', 'list-a', 1)).toBe(up);
    // Indexes are clamped to the list bounds.
    expect(cardTitles(moveCard(up, 'board-1', 'card-1', 'list-a', 99), 'board-1', 'list-a')).toEqual([
      'Second card',
      'Third card',
      'First card',
    ]);
  });

  it('moves cards between lists at an exact index and logs the move', () => {
    const state = fixture();
    const moved = moveCard(state, 'board-1', 'card-2', 'list-b', 0);
    expect(cardTitles(moved, 'board-1', 'list-a')).toEqual(['First card', 'Third card']);
    expect(cardTitles(moved, 'board-1', 'list-b')).toEqual(['Second card', 'Target card']);
    expect(locateCard(moved.boards[0], 'card-2')?.list.id).toBe('list-b');
    expect(
      locateCard(moved.boards[0], 'card-2')?.card.activity.some((entry) => entry.type === 'moved'),
    ).toBe(true);

    const appended = moveCard(moved, 'board-1', 'card-1', 'list-c', 5);
    expect(cardTitles(appended, 'board-1', 'list-c')).toEqual(['First card']);
    expect(cardTitles(moved, 'board-1', 'list-a')).toEqual(['First card', 'Third card']);
  });

  it('moves cards with the keyboard-friendly shift helpers', () => {
    let state = fixture();
    state = shiftCard(state, 'board-1', 'card-1', 'down');
    expect(cardTitles(state, 'board-1', 'list-a')).toEqual([
      'Second card',
      'First card',
      'Third card',
    ]);
    state = shiftCard(state, 'board-1', 'card-1', 'up');
    expect(cardTitles(state, 'board-1', 'list-a')).toEqual([
      'First card',
      'Second card',
      'Third card',
    ]);

    const atTop = shiftCard(state, 'board-1', 'card-1', 'up');
    expect(atTop).toBe(state);

    state = shiftCard(state, 'board-1', 'card-1', 'right');
    expect(cardTitles(state, 'board-1', 'list-a')).toEqual(['Second card', 'Third card']);
    expect(cardTitles(state, 'board-1', 'list-b')).toEqual(['Target card', 'First card']);

    state = shiftCard(state, 'board-1', 'card-1', 'left');
    expect(cardTitles(state, 'board-1', 'list-a')).toEqual(['Second card', 'Third card', 'First card']);

    state = shiftCard(state, 'board-1', 'card-1', 'right');
    state = shiftCard(state, 'board-1', 'card-1', 'right');
    expect(cardTitles(state, 'board-1', 'list-c')).toEqual(['First card']);
    // No list to the right: no-op.
    expect(shiftCard(state, 'board-1', 'card-1', 'right')).toBe(state);
  });
});

describe('checklists', () => {
  it('supports several checklists with add, toggle, edit, reorder and delete', () => {
    let state = fixture();
    state = addChecklist(state, 'board-1', 'card-1', 'Prep', 'You', 'cl-1');
    state = addChecklist(state, 'board-1', 'card-1', 'Launch', 'You', 'cl-2');
    state = addChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'Write the brief', 'item-1');
    state = addChecklistItem(state, 'board-1', 'card-1', 'cl-1', '  Review   it ', 'item-2');
    state = addChecklistItem(state, 'board-1', 'card-1', 'cl-2', 'Send email', 'item-3');
    expect(addChecklistItem(state, 'board-1', 'card-1', 'cl-1', '   ')).toBe(state);

    let card = locateCard(state.boards[0], 'card-1')!.card;
    expect(card.checklists).toHaveLength(2);
    expect(card.checklists[0].items.map((item) => item.text)).toEqual(['Write the brief', 'Review it']);
    expect(getChecklistProgress(card)).toEqual({ done: 0, total: 3 });

    state = toggleChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'item-1');
    card = locateCard(state.boards[0], 'card-1')!.card;
    expect(getChecklistProgress(card)).toEqual({ done: 1, total: 3 });
    expect(card.checklists[0].items[0].done).toBe(true);

    state = editChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'item-2', 'Review with the team');
    card = locateCard(state.boards[0], 'card-1')!.card;
    expect(card.checklists[0].items[1].text).toBe('Review with the team');
    expect(editChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'item-2', '   ')).toBe(state);

    state = reorderChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'item-2', 'up');
    card = locateCard(state.boards[0], 'card-1')!.card;
    expect(card.checklists[0].items.map((item) => item.id)).toEqual(['item-2', 'item-1']);

    state = deleteChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'item-1');
    card = locateCard(state.boards[0], 'card-1')!.card;
    expect(getChecklistProgress(card)).toEqual({ done: 0, total: 2 });
    expect(deleteChecklistItem(state, 'board-1', 'card-1', 'cl-1', 'missing')).toBe(state);
  });

  it('ignores checklist actions for unknown items or cards', () => {
    const state = fixture();
    expect(toggleChecklistItem(state, 'board-1', 'card-1', 'missing', 'missing')).toBe(state);
    expect(addChecklistItem(state, 'board-1', 'missing', 'cl', 'Step')).toBe(state);
  });
});

describe('comments and settings', () => {
  it('adds comments with author name, timestamp and trimmed text', () => {
    const state = fixture();
    const added = addComment(state, 'board-1', 'card-1', '  Looks good to me. ', 'Teck', NOW);
    const comment = locateCard(added.boards[0], 'card-1')!.card.comments[0];
    expect(comment).toMatchObject({
      author: 'Teck',
      text: 'Looks good to me.',
      createdAt: NOW.toISOString(),
      reactions: {},
    });
    expect(comment.id).toMatch(/^comment_/);
    expect(addComment(added, 'board-1', 'card-1', '   ', 'Teck')).toBe(added);
  });

  it('defaults the local author name to "You" and only changes when set', () => {
    const state = fixture();
    expect(state.settings.displayName).toBe('You');
    const named = setDisplayName(state, '  Teck  ');
    expect(named.settings.displayName).toBe('Teck');
    expect(setDisplayName(named, '   ').settings.displayName).toBe('You');
    expect(setDisplayName(state, 'You')).toBe(state);
  });
});

describe('search and dates', () => {
  it('filters cards by title and description, in one board or everywhere', () => {
    let state = fixture();
    state = updateCard(state, 'board-1', 'card-1', {
      description: 'A quiet note about the launch email',
    });
    expect(searchCards(state, '  ')).toEqual([]);
    expect(searchCards(state, 'LAUNCH').map((result) => result.cardTitle)).toEqual(['First card']);
    expect(searchCards(state, 'first').map((result) => result.cardTitle)).toEqual(['First card']);
    expect(searchCards(state, 'launch', 'board-1')).toHaveLength(1);
    expect(searchCards(state, 'launch', 'other-board')).toEqual([]);
    expect(searchCards(state, 'zzz-nothing')).toEqual([]);

    const sample = createSampleWorkspace(NOW);
    const results = searchCards(sample, 'pricing');
    expect(results[0]).toMatchObject({
      boardTitle: 'Product launch',
      listTitle: 'Backlog',
      cardTitle: 'Refresh the pricing page',
      matchField: 'title',
    });
    const descriptionHit = searchCards(sample, 'plan comparison');
    expect(descriptionHit[0]).toMatchObject({
      cardTitle: 'Refresh the pricing page',
      matchField: 'description',
    });
    expect(descriptionHit[0].snippet).toContain('plan comparison');
  });

  it('computes due states and local due labels', () => {
    expect(isValidISODate('2026-12-17')).toBe(true);
    expect(isValidISODate('2026-02-30')).toBe(false);
    expect(isValidISODate('17-12-2026')).toBe(false);
    expect(getDueState('2026-12-16', NOW)).toBe('overdue');
    expect(getDueState('2026-12-17', NOW)).toBe('today');
    expect(getDueState('2026-12-18', NOW)).toBe('upcoming');
    expect(shiftISODate(NOW, -1)).toBe('2026-12-16');
    expect(formatDueDate('2026-12-16', NOW)).toBe('Yesterday');
    expect(formatDueDate('2026-12-17', NOW)).toBe('Today');
    expect(formatDueDate('2026-12-18', NOW)).toBe('Tomorrow');
    expect(formatDueDate('2026-12-24', NOW)).toBe('Dec 24');
    expect(formatDueDate('2027-01-05', NOW)).toBe('Jan 5, 2027');
    expect(describeDueDate('2026-12-16', NOW)).toEqual({
      label: 'Overdue · Dec 16',
      state: 'overdue',
    });
    expect(describeDueDate('2026-12-18', NOW).label).toBe('Due tomorrow');
  });

  it('formats readable comment timestamps', () => {
    expect(formatTimestamp(new Date(2026, 11, 17, 14, 5).toISOString(), NOW)).toBe(
      'Today, 2:05 PM',
    );
    expect(formatTimestamp(new Date(2026, 11, 16, 9, 7).toISOString(), NOW)).toBe(
      'Yesterday, 9:07 AM',
    );
    expect(formatTimestamp(new Date(2026, 11, 10, 9, 7).toISOString(), NOW)).toBe(
      'Dec 10, 9:07 AM',
    );
    expect(formatTimestamp('not-a-date', NOW)).toBe('');
  });
});

describe('sample workspace', () => {
  it('ships a friendly, valid first-run workspace with varied content', () => {
    const state = createSampleWorkspace(NOW);
    expect(state.version).toBe(5);
    expect(state.boards.length).toBeGreaterThanOrEqual(3);
    expect(state.boards.some((board) => board.starred)).toBe(true);
    expect(state.settings.displayName).toBe('You');
    expect(state.settings.appearance).toEqual({ theme: 'light', density: 'comfortable' });

    const launch = state.boards.find((board) => board.id === 'board-product-launch')!;
    expect(launch.lists).toHaveLength(4);
    expect(getBoardCardCount(launch)).toBe(12);
    expect(launch.labels).toHaveLength(8);
    expect(launch.members.length).toBeGreaterThan(0);

    const allCards = state.boards.flatMap((board) => board.lists.flatMap((list) => list.cards));
    expect(allCards.some((card) => card.dueDate && getDueState(card.dueDate, NOW) === 'overdue')).toBe(
      true,
    );
    expect(allCards.some((card) => card.labels.length > 0)).toBe(true);
    expect(
      allCards.some(
        (card) => card.checklists.some((cl) => cl.items.length > 0) && card.comments.length > 0,
      ),
    ).toBe(true);
    expect(allCards.some((card) => card.checklists.length === 0 && card.comments.length === 0)).toBe(
      true,
    );
    expect(allCards.every((card) => !Number.isNaN(Date.parse(card.createdAt)))).toBe(true);
    expect(allCards.some((card) => card.members.length > 0)).toBe(true);
  });
});
