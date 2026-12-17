import { describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  restoreCardVersion,
  archiveBoard,
  archiveCard,
  addCard,
  addComment,
  addList,
  addMember,
  createBoard,
  getBoard,
  locateCard,
  moveCard,
  mutateCard,
  updateBoard,
  updateCard,
} from './boardState';
import { runAutomationPass, updateAutomationRule } from './automation';
import { createEmptyState, migrateState } from './migration';
import { switchWorkspace } from './pro';
import {
  activityBoardOptions,
  activityMemberOptions,
  buildWorkspaceActivity,
} from './workspaceActivity';

const T0 = new Date(2026, 11, 10, 9, 0, 0);

function blankState(): KandoState {
  const baseState = createEmptyState();
  return {
    ...baseState,
    workspaces: baseState.workspaces.map((workspace) => ({ ...workspace, members: [] })),
  };
}

function at(day: number, hour = 9, minute = 0): Date {
  return new Date(2026, 11, day, hour, minute, 0);
}

function historyBase(): KandoState {
  let state = createBoard(blankState(), { id: 'b1', title: 'History board', background: 'sunset' });
  state = addList(state, 'b1', 'To do', 'l-todo');
  state = addList(state, 'b1', 'Done', 'l-done');
  state = updateBoard(state, 'b1', (board) => ({
    ...board,
    lists: board.lists.map((list) => (list.id === 'l-done' ? { ...list, isDoneList: true } : list)),
  }));
  state = addCard(state, 'b1', 'l-todo', 'Original title', 'c1', 'Alice', T0);
  state = mutateCard(state, 'b1', 'c1', (card) => ({ ...card, description: 'Original description' }));
  return state;
}

function historyCard(state: KandoState) {
  const board = getBoard(state, 'b1');
  const location = board ? locateCard(board, 'c1') : null;
  if (!location) throw new Error('card missing');
  return location.card;
}

describe('card history versions and restore', () => {
  it('saves snapshots of the old title and description with author and time', () => {
    let state = historyBase();
    expect(historyCard(state).history).toEqual([]);

    state = updateCard(state, 'b1', 'c1', { title: 'Second title' }, 'Alice', at(11));
    let card = historyCard(state);
    expect(card.title).toBe('Second title');
    expect(card.history).toHaveLength(1);
    expect(card.history[0]).toMatchObject({
      title: 'Original title',
      description: 'Original description',
      author: 'Alice',
      savedAt: at(11).toISOString(),
    });
    expect(card.history[0].id).toBeTruthy();

    state = updateCard(state, 'b1', 'c1', { description: 'New description' }, 'Bob', at(12));
    card = historyCard(state);
    expect(card.title).toBe('Second title');
    expect(card.description).toBe('New description');
    expect(card.history).toHaveLength(2);
    expect(card.history[1]).toMatchObject({
      title: 'Second title',
      description: 'Original description',
      author: 'Bob',
      savedAt: at(12).toISOString(),
    });
    expect(card.history[0].savedAt).toBe(at(11).toISOString());
  });

  it('keeps a stable history for other edits and identical content', () => {
    let state = historyBase();
    state = updateCard(state, 'b1', 'c1', { title: 'Second title' }, 'Alice', at(11));
    const historyBefore = historyCard(state).history;
    state = updateCard(state, 'b1', 'c1', { priority: 'high', labels: [] }, 'Cara', at(12));
    expect(historyCard(state).history).toEqual(historyBefore);
    expect(historyCard(state).priority).toBe('high');

    const unchanged = updateCard(state, 'b1', 'c1', { title: 'Second title' }, 'Cara', at(13));
    expect(unchanged).toBe(state);
    expect(historyCard(unchanged).history).toHaveLength(1);
  });

  it('keeps at most the last 20 versions per card', () => {
    let state = historyBase();
    for (let index = 1; index <= 22; index += 1) {
      state = updateCard(state, 'b1', 'c1', { title: `Title ${index}` }, 'Alice', at(10, 9 + index));
    }
    const card = historyCard(state);
    expect(card.title).toBe('Title 22');
    expect(card.history).toHaveLength(20);
    expect(card.history[0].title).toBe('Title 2');
    expect(card.history[1].title).toBe('Title 3');
    expect(card.history[19].title).toBe('Title 21');
    expect(card.history[19].savedAt).toBe(at(10, 9 + 22).toISOString());
    // The two oldest snapshots ("Original title" and "Title 1") were dropped.
    expect(card.history.some((version) => version.title === 'Original title')).toBe(false);
    expect(card.history.some((version) => version.title === 'Title 1')).toBe(false);
  });

  it('restores a version, saves the replaced content as a new version, and can be undone', () => {
    let state = historyBase();
    state = updateCard(state, 'b1', 'c1', { title: 'Second title' }, 'Alice', at(11));
    state = updateCard(state, 'b1', 'c1', { description: 'New description' }, 'Bob', at(12));
    const firstVersion = historyCard(state).history[0];

    const restored = restoreCardVersion(state, 'b1', 'c1', firstVersion.id, 'Cara', at(13));
    let card = historyCard(restored);
    expect(card.title).toBe('Original title');
    expect(card.description).toBe('Original description');
    expect(card.history).toHaveLength(3);
    expect(card.history[2]).toMatchObject({
      title: 'Second title',
      description: 'New description',
      author: 'Cara',
      savedAt: at(13).toISOString(),
    });
    expect(card.activity.at(-1)?.author).toBe('Cara');

    // Restoring the snapshot that was just created brings the newer content back.
    const back = restoreCardVersion(restored, 'b1', 'c1', card.history[2].id, 'Alice', at(14));
    card = historyCard(back);
    expect(card.title).toBe('Second title');
    expect(card.description).toBe('New description');
    expect(card.history).toHaveLength(4);
    expect(card.history[3]).toMatchObject({
      title: 'Original title',
      description: 'Original description',
      author: 'Alice',
      savedAt: at(14).toISOString(),
    });
  });

  it('ignores missing versions and versions that match the current card', () => {
    let state = historyBase();
    state = updateCard(state, 'b1', 'c1', { title: 'Second title' }, 'Alice', at(11));
    const version = historyCard(state).history[0];

    expect(restoreCardVersion(state, 'b1', 'c1', 'missing-version', 'Bob', at(12))).toBe(state);
    expect(restoreCardVersion(state, 'b1', 'wrong-board', version.id, 'Bob', at(12))).toBe(state);

    const restored = restoreCardVersion(state, 'b1', 'c1', version.id, 'Bob', at(12));
    // The same version now matches the current card, so a second restore is a no-op.
    expect(restoreCardVersion(restored, 'b1', 'c1', version.id, 'Bob', at(13))).toBe(restored);
  });
});

describe('completion activity logging on moves', () => {
  it('logs completed entries when a card enters a Done list', () => {
    let state = historyBase();
    state = moveCard(state, 'b1', 'c1', 'l-done', 0, 'Alice', at(11));
    const board = getBoard(state, 'b1')!;
    const card = historyCard(state);

    expect(board.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'card-completed',
          message: 'completed “Original title” in “Done”',
          author: 'Alice',
          createdAt: at(11).toISOString(),
        }),
      ]),
    );
    expect(card.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'completed',
          message: 'completed this card in “Done”',
          author: 'Alice',
          createdAt: at(11).toISOString(),
        }),
        expect.objectContaining({ type: 'moved', message: 'moved from “To do” to “Done”' }),
      ]),
    );
  });

  it('logs reopened entries when a card leaves a Done list', () => {
    let state = historyBase();
    state = moveCard(state, 'b1', 'c1', 'l-done', 0, 'Alice', at(11));
    state = moveCard(state, 'b1', 'c1', 'l-todo', 0, 'Bob', at(12));
    const board = getBoard(state, 'b1')!;
    const card = historyCard(state);

    expect(board.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'card-reopened',
          message: 'reopened “Original title” from “Done”',
          author: 'Bob',
          createdAt: at(12).toISOString(),
        }),
      ]),
    );
    expect(card.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'reopened',
          message: 'reopened this card from “Done”',
          author: 'Bob',
          createdAt: at(12).toISOString(),
        }),
      ]),
    );
    expect(locateCard(board, 'c1')?.list.id).toBe('l-todo');
  });
});

describe('state migration to version 4', () => {
  it('migrates version 3 data and adds empty automation and card history', () => {
    const rawV3 = {
      version: 3,
      boards: [
        {
          id: 'legacy-board',
          workspaceId: 'workspace-default',
          title: 'Legacy board',
          lists: [
            {
              id: 'l1',
              title: 'To do',
              cards: [{ id: 'c1', title: 'Old card' }],
            },
          ],
        },
      ],
      settings: { displayName: 'You' },
    };
    const migrated = migrateState(rawV3);
    expect(migrated).not.toBeNull();
    expect(migrated?.version).toBe(4);
    expect(migrated?.workspaces).toHaveLength(1);
    const board = migrated?.boards[0];
    expect(board).toMatchObject({
      id: 'legacy-board',
      title: 'Legacy board',
      view: 'board',
      automation: { rules: [], log: [], scheduled: {}, fired: {} },
    });
    const card = board?.lists[0].cards[0];
    expect(card).toMatchObject({ id: 'c1', title: 'Old card', history: [] });
    expect(card?.activity.length).toBeGreaterThan(0);
  });

  it('migrates version 1 and 2 data as well and rejects unknown versions', () => {
    for (const version of [1, 2]) {
      const migrated = migrateState({ version, boards: [], settings: { displayName: 'You' } });
      expect(migrated?.version).toBe(4);
    }
    expect(migrateState({ version: 9, boards: [], settings: { displayName: 'You' } })).toBeNull();
    expect(migrateState(null)).toBeNull();
    expect(migrateState('nope')).toBeNull();
    expect(migrateState({ version: 4, boards: [], settings: {} })).toBeNull();
  });

  it('preserves valid version 4 rules, logs, history and maps while dropping invalid data', () => {
    let state = historyBase();
    state = updateCard(state, 'b1', 'c1', { title: 'Renamed once' }, 'Alice', at(11));
    const rule = {
      id: 'rule-keep',
      name: 'Keep me',
      enabled: true,
      trigger: { type: 'comment_posted' as const },
      conditions: [],
      match: 'all' as const,
      actions: [{ id: 'action-keep', type: 'add_comment' as const, text: 'Auto note' }],
      createdAt: at(10).toISOString(),
      updatedAt: at(10).toISOString(),
    };
    state = updateAutomationRule(state, 'b1', rule, at(10));
    state = runAutomationPass(state, 'b1', [{ type: 'comment_posted', cardId: 'c1', text: 'Trigger' }], at(12)).state;

    const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    const boards = raw.boards as Array<Record<string, unknown>>;
    const automation = boards[0].automation as Record<string, unknown>;
    const rules = automation.rules as Array<Record<string, unknown>>;
    rules.push(
      { id: 'bad-1', name: '   ', trigger: { type: 'nope' }, conditions: [], actions: [{ type: 'archive_card' }] },
      { id: 'bad-2', name: 'No actions', trigger: { type: 'card_created' }, conditions: [], actions: [] },
      {
        id: 'bad-3',
        name: 'Bad action',
        trigger: { type: 'card_created' },
        conditions: [],
        actions: [{ type: 'not-a-real-action' }],
      },
    );
    rules.push({ id: 'rule-imported', name: 'Imported style', enabled: true, trigger: { type: 'card_created' }, actions: [{ type: 'vote_card' }] });
    automation.scheduled = { 'rule-keep': '2026-12-17', broken: 42 };
    automation.fired = { 'rule-keep:c1': 'due:2026-12-20:overdue:2', broken: { nope: true } };

    const migrated = migrateState(raw);
    expect(migrated).not.toBeNull();
    expect(migrated?.version).toBe(4);
    const board = migrated!.boards[0];
    expect(board.automation.rules.map((entry) => entry.id)).toEqual(['rule-keep', 'rule-imported']);
    expect(board.automation.rules[0]).toMatchObject({
      name: 'Keep me',
      enabled: true,
      trigger: { type: 'comment_posted' },
      match: 'all',
      actions: [{ id: 'action-keep', type: 'add_comment', text: 'Auto note' }],
    });
    expect(board.automation.rules[1].actions).toEqual([
      expect.objectContaining({ type: 'vote_card' }),
    ]);
    expect(board.automation.log).toHaveLength(1);
    expect(board.automation.log[0]).toMatchObject({
      ruleId: 'rule-keep',
      ruleName: 'Keep me',
      cardId: 'c1',
      cardTitle: 'Renamed once',
      status: 'ok',
      actions: ['Added a comment'],
    });
    expect(board.automation.scheduled).toEqual({ 'rule-keep': '2026-12-17' });
    expect(board.automation.fired).toEqual({ 'rule-keep:c1': 'due:2026-12-20:overdue:2' });
    const card = board.lists[0].cards[0];
    expect(card.title).toBe('Renamed once');
    expect(card.history).toHaveLength(1);
    expect(card.history[0]).toMatchObject({ title: 'Original title', description: 'Original description', author: 'Alice' });
  });

  it('truncates very long automation logs to the last 300 runs', () => {
    const raw = JSON.parse(JSON.stringify(historyBase())) as Record<string, unknown>;
    const boards = raw.boards as Array<Record<string, unknown>>;
    const automation = boards[0].automation as Record<string, unknown>;
    automation.log = Array.from({ length: 305 }, (_, index) => ({
      id: `run-${index + 1}`,
      at: at(10).toISOString(),
      ruleId: 'r',
      ruleName: 'R',
      cardId: 'c1',
      cardTitle: 'Card',
      trigger: 'x',
      actions: [],
      status: 'ok',
    }));
    const migrated = migrateState(raw)!;
    const log = migrated.boards[0].automation.log;
    expect(log).toHaveLength(300);
    expect(log[0].id).toBe('run-6');
    expect(log[299].id).toBe('run-305');
  });
});

describe('workspace activity', () => {
  function activityFixture(): KandoState {
    let state = blankState();
    state = {
      ...state,
      workspaces: [
        ...state.workspaces,
        {
          id: 'ws-2',
          name: 'Second workspace',
          description: '',
          defaultBackground: 'grove',
          members: [],
          collections: [],
          archived: false,
          archivedAt: null,
          createdAt: at(1).toISOString(),
          updatedAt: at(1).toISOString(),
        },
      ],
    };

    state = createBoard(state, { id: 'board-a', title: 'Board A', background: 'sunset' });
    state = addList(state, 'board-a', 'Todo', 'l-a1');
    state = addList(state, 'board-a', 'Doing', 'l-a2');
    state = addList(state, 'board-a', 'Done', 'l-a3');
    state = updateBoard(state, 'board-a', (board) => ({
      ...board,
      lists: board.lists.map((list) => (list.id === 'l-a3' ? { ...list, isDoneList: true } : list)),
    }));
    state = addMember(state, 'board-a', 'Alice', '#2F6B55', 'm-alice');
    state = addMember(state, 'board-a', 'Bob', '#C55A83', 'm-bob');
    state = addCard(state, 'board-a', 'l-a1', 'Card A', 'c-a', 'Alice', at(1));

    state = createBoard(state, { id: 'board-b', title: 'Board B', background: 'grove' });
    state = addList(state, 'board-b', 'Queue', 'l-b1');
    state = addCard(state, 'board-b', 'l-b1', 'Card B', 'c-b', 'Cara', at(7));

    state = createBoard(state, { id: 'board-c', title: 'Board C', background: 'iris' });
    state = addList(state, 'board-c', 'Todo', 'l-c1');
    state = addCard(state, 'board-c', 'l-c1', 'Card C', 'c-c', 'Zed', at(8));
    state = archiveBoard(state, 'board-c', 'Alice', at(9));

    state = moveCard(state, 'board-a', 'c-a', 'l-a2', 0, 'Alice', at(2));
    state = moveCard(state, 'board-a', 'c-a', 'l-a3', 0, 'Bob', at(3));
    state = addComment(state, 'board-a', 'c-a', 'Hello there', 'Alice', at(4));
    state = archiveCard(state, 'board-a', 'c-a', 'Bob', at(5));
    state = updateAutomationRule(
      state,
      'board-a',
      {
        id: 'rule-reply',
        name: 'Auto reply',
        enabled: true,
        trigger: { type: 'comment_posted' },
        conditions: [],
        match: 'all',
        actions: [{ id: 'action-reply', type: 'add_comment', text: 'Auto reply' }],
        createdAt: at(1).toISOString(),
        updatedAt: at(1).toISOString(),
      },
      at(1),
    );
    state = runAutomationPass(
      state,
      'board-a',
      [{ type: 'comment_posted', cardId: 'c-a', text: 'Hello there' }],
      at(6),
    ).state;

    state = switchWorkspace(state, 'ws-2');
    state = createBoard(state, { id: 'board-d', title: 'Board D', background: 'citrus' });
    state = addList(state, 'board-d', 'Inbox', 'l-d1');
    state = addCard(state, 'board-d', 'l-d1', 'Card D', 'c-d', 'Dana', at(10));
    state = switchWorkspace(state, 'workspace-default');
    return state;
  }

  it('collects created, moved, completed, archived, comment and automation events across active boards', () => {
    const state = activityFixture();
    expect(state.activeWorkspaceId).toBe('workspace-default');
    const events = buildWorkspaceActivity(state);

    expect(events).toHaveLength(9);
    expect(events.every((event) => event.boardId === 'board-a' || event.boardId === 'board-b')).toBe(true);
    expect(events.some((event) => event.boardTitle === 'Board C' || event.cardTitle === 'Card C')).toBe(false);
    expect(events.some((event) => event.boardTitle === 'Board D' || event.cardTitle === 'Card D')).toBe(false);
    expect(events.every((event) => Date.parse(event.createdAt) <= at(7).getTime())).toBe(true);

    // Newest first.
    expect(events[0]).toMatchObject({
      boardId: 'board-b',
      boardTitle: 'Board B',
      cardId: 'c-b',
      cardTitle: 'Card B',
      category: 'created',
      author: 'Cara',
      createdAt: at(7).toISOString(),
    });
    for (let index = 1; index < events.length; index += 1) {
      expect(Date.parse(events[index - 1].createdAt)).toBeGreaterThanOrEqual(Date.parse(events[index].createdAt));
    }

    const counts = events.reduce<Record<string, number>>((acc, event) => {
      acc[event.category] = (acc[event.category] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({
      created: 2,
      moved: 2,
      completed: 1,
      comment: 2,
      archived: 1,
      automation: 1,
    });

    const createdA = events.find((event) => event.category === 'created' && event.cardId === 'c-a');
    expect(createdA).toMatchObject({
      boardId: 'board-a',
      boardTitle: 'Board A',
      cardId: 'c-a',
      cardTitle: 'Card A',
      author: 'Alice',
      createdAt: at(1).toISOString(),
      message: 'created this card',
    });
    const completed = events.find((event) => event.category === 'completed');
    expect(completed).toMatchObject({ cardId: 'c-a', author: 'Bob', createdAt: at(3).toISOString(), message: 'completed this card in “Done”' });
    const archived = events.find((event) => event.category === 'archived');
    expect(archived).toMatchObject({ cardId: 'c-a', author: 'Bob', createdAt: at(5).toISOString(), message: 'archived this card' });
    const automation = events.find((event) => event.category === 'automation');
    expect(automation).toMatchObject({
      boardId: 'board-a',
      cardId: 'c-a',
      author: 'Automation',
      createdAt: at(6).toISOString(),
    });
    expect(automation?.message).toContain('Auto reply');
    expect(events.every((event) => event.cardId !== null)).toBe(true);
  });

  it('filters events by board and by member author, including combined filters', () => {
    const state = activityFixture();
    const all = buildWorkspaceActivity(state);

    const boardB = buildWorkspaceActivity(state, { boardId: 'board-b' });
    expect(boardB).toHaveLength(1);
    expect(boardB[0]).toMatchObject({ boardId: 'board-b', cardId: 'c-b', category: 'created' });

    const boardA = buildWorkspaceActivity(state, { boardId: 'board-a' });
    expect(boardA).toHaveLength(8);
    expect(boardA.every((event) => event.boardId === 'board-a')).toBe(true);

    const alice = buildWorkspaceActivity(state, { member: 'alice' });
    expect(alice).toHaveLength(3);
    expect(alice.every((event) => event.author === 'Alice')).toBe(true);
    expect(alice.map((event) => event.category).sort()).toEqual(['comment', 'created', 'moved']);
    expect(alice.every((event) => event.cardId === 'c-a')).toBe(true);

    const bob = buildWorkspaceActivity(state, { member: 'Bob' });
    expect(bob).toHaveLength(3);
    expect(bob.map((event) => event.category).sort()).toEqual(['archived', 'completed', 'moved']);
    expect(bob.every((event) => event.author === 'Bob')).toBe(true);

    const automation = buildWorkspaceActivity(state, { member: 'Automation' });
    expect(automation).toHaveLength(2);
    expect(automation.every((event) => event.author === 'Automation')).toBe(true);
    expect(automation.map((event) => event.category).sort()).toEqual(['automation', 'comment']);

    const cara = buildWorkspaceActivity(state, { member: 'Cara' });
    expect(cara).toHaveLength(1);
    expect(cara[0]).toMatchObject({ boardId: 'board-b', cardId: 'c-b' });

    expect(buildWorkspaceActivity(state, { boardId: 'board-b', member: 'Alice' })).toEqual([]);
    expect(buildWorkspaceActivity(state, { member: 'Nobody' })).toEqual([]);
    expect(alice.map((event) => event.createdAt)).toEqual(
      all.filter((event) => event.author === 'Alice').map((event) => event.createdAt),
    );
  });

  it('respects the limit after sorting newest first', () => {
    const state = activityFixture();
    const all = buildWorkspaceActivity(state);
    const limited = buildWorkspaceActivity(state, { limit: 2 });
    expect(limited).toHaveLength(2);
    expect(limited.map((event) => event.id)).toEqual(all.slice(0, 2).map((event) => event.id));
    expect(buildWorkspaceActivity(state, { limit: 1 })[0].cardId).toBe('c-b');
    expect(buildWorkspaceActivity(state, { boardId: 'board-b', limit: 0 })).toEqual([]);
  });

  it('lists board and member filter options for the active workspace only', () => {
    const state = activityFixture();
    expect(activityBoardOptions(state)).toEqual([
      { id: 'board-b', title: 'Board B' },
      { id: 'board-a', title: 'Board A' },
    ]);
    const members = activityMemberOptions(state);
    expect(members).toEqual(expect.arrayContaining(['Alice', 'Bob', 'Cara', 'Automation']));
    expect(members).not.toContain('Zed');
    expect(members).not.toContain('Dana');
    expect(members).toEqual([...members].sort((a, b) => a.localeCompare(b)));
  });

  it('returns no events when the active workspace has no boards', () => {
    const state = createEmptyState();
    expect(buildWorkspaceActivity(state)).toEqual([]);
    expect(activityBoardOptions(state)).toEqual([]);
  });
});
