import { describe, expect, it } from 'vitest';
import type { Board, KandoState } from '../types';
import {
  archiveCard,
  addCard,
  addLabel,
  addList,
  addMember,
  createBoard,
  getBoard,
  logBoardActivity,
  mutateCard,
  updateBoard,
  updateCard,
} from './boardState';
import { buildDashboard, dashboardSummary } from './dashboard';
import { shiftISODate } from './date';
import { createEmptyState } from './migration';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function blankState(): KandoState {
  const baseState = createEmptyState();
  return {
    ...baseState,
    workspaces: baseState.workspaces.map((workspace) => ({ ...workspace, members: [] })),
  };
}

function at(day: number, hour = 9): Date {
  return new Date(2026, 11, day, hour, 0, 0);
}

function dashboardFixture(): { state: KandoState; board: Board } {
  let state = createBoard(blankState(), { id: 'b1', title: 'Dashboard board', background: 'sunset' });
  state = addList(state, 'b1', 'Backlog', 'l-backlog');
  state = addList(state, 'b1', 'Doing', 'l-doing');
  state = addList(state, 'b1', 'Done', 'l-done');
  state = addList(state, 'b1', 'Old list', 'l-arch');
  state = addMember(state, 'b1', 'Alice', '#2F6B55', 'm-alice');
  state = addMember(state, 'b1', 'Bob', '#C55A83', 'm-bob');
  state = addLabel(state, 'b1', 'Urgent', '#D9482B', 'lbl-urgent');
  state = addLabel(state, 'b1', 'Bug', '#4A86C2', 'lbl-bug');

  state = addCard(state, 'b1', 'l-arch', 'In archived list', 'c6', 'Alice', at(10));
  state = addCard(state, 'b1', 'l-backlog', 'Open soon', 'c1', 'Alice', at(14));
  state = addCard(state, 'b1', 'l-backlog', 'Overdue open', 'c2', 'Alice', at(13));
  state = addCard(state, 'b1', 'l-doing', 'Doing card', 'c3', 'Alice', at(12));
  state = addCard(state, 'b1', 'l-done', 'Completed card', 'c4', 'Alice', at(11));
  state = addCard(state, 'b1', 'l-backlog', 'Archived card', 'c5', 'Alice', at(10));

  state = updateBoard(state, 'b1', (board) => ({
    ...board,
    customFields: [
      { id: 'cf-effort', name: 'Effort', type: 'number', options: [] },
      { id: 'cf-channel', name: 'Channel', type: 'dropdown', options: ['Blog', 'Email'] },
      { id: 'cf-ready', name: 'Ready', type: 'checkbox', options: [] },
      { id: 'cf-notes', name: 'Notes', type: 'text', options: [] },
    ],
    lists: board.lists.map((list) => {
      if (list.id === 'l-done') return { ...list, isDoneList: true };
      if (list.id === 'l-arch') return { ...list, archived: true };
      return list;
    }),
  }));

  state = updateCard(
    state,
    'b1',
    'c1',
    {
      members: ['m-alice'],
      priority: 'high',
      labels: ['lbl-urgent'],
      dueDate: shiftISODate(NOW, 2),
      customFields: { 'cf-effort': 5, 'cf-channel': 'Blog', 'cf-ready': true, 'cf-notes': 'Hello' },
    },
    'Alice',
    at(14, 10),
  );
  state = mutateCard(state, 'b1', 'c1', (card) => ({
    ...card,
    time: { ...card.time, trackedMinutes: 30 },
  }));
  state = updateCard(
    state,
    'b1',
    'c2',
    {
      members: ['m-alice', 'm-bob'],
      priority: 'urgent',
      labels: [],
      dueDate: shiftISODate(NOW, -3),
      customFields: { 'cf-channel': 'Email', 'cf-ready': false },
    },
    'Alice',
    at(13, 10),
  );
  state = updateCard(
    state,
    'b1',
    'c3',
    {
      priority: 'medium',
      labels: ['lbl-urgent', 'lbl-bug'],
      dueDate: shiftISODate(NOW, 10),
      customFields: { 'cf-effort': 8, 'cf-channel': 'Blog' },
    },
    'Alice',
    at(12, 10),
  );
  state = updateCard(
    state,
    'b1',
    'c4',
    {
      members: ['m-bob'],
      priority: 'low',
      labels: ['lbl-bug'],
      dueDate: shiftISODate(NOW, -1),
      customFields: { 'cf-ready': true },
    },
    'Alice',
    at(11, 10),
  );
  state = archiveCard(state, 'b1', 'c5', 'Alice', at(15));
  state = updateBoard(state, 'b1', (board) =>
    logBoardActivity(board, 'note', 'custom event', 'Alice', at(17, 10)),
  );

  const board = getBoard(state, 'b1');
  if (!board) throw new Error('fixture board missing');
  return { state, board };
}

describe('dashboard aggregation', () => {
  it('computes the six stat cards from active, non-archived cards', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.stats).toEqual({
      total: 4,
      open: 3,
      completed: 1,
      overdue: 1,
      dueThisWeek: 1,
      completionPercent: 25,
    });
  });

  it('breaks cards down per list and skips archived lists and cards', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.lists.map((row) => row.title)).toEqual(['Backlog', 'Doing', 'Done']);
    expect(data.lists[0]).toMatchObject({
      listId: 'l-backlog',
      title: 'Backlog',
      total: 2,
      open: 2,
      completed: 0,
      overdue: 1,
      isDoneList: false,
    });
    expect(data.lists[1]).toMatchObject({ title: 'Doing', total: 1, open: 1, completed: 0, overdue: 0 });
    expect(data.lists[2]).toMatchObject({ title: 'Done', total: 1, open: 0, completed: 1, overdue: 0, isDoneList: true });
    expect(data.lists.some((row) => row.title === 'Old list')).toBe(false);
  });

  it('builds member workload including unassigned cards and completion split', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.members.map((row) => row.name)).toEqual(['Alice', 'Bob', 'Unassigned']);
    expect(data.members[0]).toMatchObject({ memberId: 'm-alice', name: 'Alice', total: 2, open: 2, completed: 0, overdue: 1 });
    expect(data.members[1]).toMatchObject({ memberId: 'm-bob', name: 'Bob', total: 2, open: 1, completed: 1, overdue: 1 });
    expect(data.members[2]).toMatchObject({ memberId: null, name: 'Unassigned', total: 1, open: 1, completed: 0, overdue: 0 });
    expect(data.members[0].color).toBe('#2F6B55');
  });

  it('breaks cards down by priority', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.priorities.map((slice) => [slice.key, slice.label, slice.count])).toEqual([
      ['urgent', 'Urgent', 1],
      ['high', 'High', 1],
      ['medium', 'Medium', 1],
      ['low', 'Low', 1],
      ['none', 'No priority', 0],
    ]);
    expect(data.priorities[0].color).toBeTruthy();
  });

  it('breaks cards down by label and adds a No label bucket', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.labels.filter((slice) => slice.count > 0).map((slice) => [slice.label, slice.count])).toEqual([
      ['Bug', 2],
      ['Urgent', 2],
      ['No label', 1],
    ]);
    const positions = data.labels.map((slice) => slice.label);
    expect(positions.indexOf('Bug')).toBeLessThan(positions.indexOf('Urgent'));
    expect(positions.indexOf('Urgent')).toBeLessThan(positions.indexOf('No label'));
    expect(data.labels.filter((slice) => slice.count === 0).map((slice) => slice.label)).toEqual([
      'Amber',
      'Coral',
      'Fern',
      'Iris',
      'Lime',
      'Rose',
      'Sky',
      'Teal',
    ]);
    expect(data.labels.find((slice) => slice.label === 'Urgent')?.color).toBe('#D9482B');
    expect(data.labels.find((slice) => slice.label === 'No label')?.color).toBe('#B9BDB8');
  });

  it('breaks down custom field values for every field type', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.customFields.map((field) => field.name)).toEqual(['Effort', 'Channel', 'Ready', 'Notes']);

    const [effort, channel, ready, notes] = data.customFields;
    expect(effort.type).toBe('number');
    expect(effort.values.map((value) => [value.label, value.count])).toEqual([
      ['5', 1],
      ['8', 1],
    ]);
    expect(effort.empty).toBe(2);

    expect(channel.values.map((value) => [value.label, value.count])).toEqual([
      ['Blog', 2],
      ['Email', 1],
    ]);
    expect(channel.empty).toBe(1);

    // Unchecked checkboxes count as empty values.
    expect(ready.values.map((value) => [value.label, value.count])).toEqual([['Yes', 2]]);
    expect(ready.empty).toBe(2);

    expect(notes.values.map((value) => [value.label, value.count])).toEqual([['Hello', 1]]);
    expect(notes.empty).toBe(3);
  });

  it('returns recent board activity newest first, capped at eight entries', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(data.recentActivity).toHaveLength(8);
    expect(data.recentActivity[0].message).toBe('custom event');
    expect(data.recentActivity[0].author).toBe('Alice');
    expect(data.recentActivity).not.toBe(board.activity);

    let state = createBoard(blankState(), { id: 'b-act', title: 'Activity', background: 'sunset' });
    for (let index = 1; index <= 9; index += 1) {
      state = updateBoard(state, 'b-act', (current) =>
        logBoardActivity(current, 'note', `event ${index}`, 'Alice', new Date(NOW.getTime() + index * 60_000)),
      );
    }
    const ordered = buildDashboard(getBoard(state, 'b-act')!, NOW);
    expect(ordered.recentActivity).toHaveLength(8);
    expect(ordered.recentActivity.map((entry) => entry.message)).toEqual([
      'event 9',
      'event 8',
      'event 7',
      'event 6',
      'event 5',
      'event 4',
      'event 3',
      'event 2',
    ]);
  });

  it('writes a plain-text summary for chart alternatives', () => {
    const { board } = dashboardFixture();
    const data = buildDashboard(board, NOW);
    expect(dashboardSummary(data)).toBe(
      '4 cards: 3 open, 1 completed (25%), 1 overdue, 1 due in the next 7 days.',
    );
  });

  it('handles an empty board and treats it as zeroed', () => {
    const state = createBoard(blankState(), { id: 'b2', title: 'Empty', background: 'sunset' });
    const board = getBoard(state, 'b2')!;
    const data = buildDashboard(board, NOW);
    expect(data.stats).toEqual({ total: 0, open: 0, completed: 0, overdue: 0, dueThisWeek: 0, completionPercent: 0 });
    expect(data.lists).toEqual([]);
    expect(data.members).toEqual([]);
    expect(data.customFields).toEqual([]);
    expect(data.priorities.every((slice) => slice.count === 0)).toBe(true);
    expect(data.labels.every((slice) => slice.count === 0)).toBe(true);
    expect(data.recentActivity.length).toBeGreaterThan(0);
    expect(dashboardSummary(data)).toBe('0 cards: 0 open, 0 completed (0%), 0 overdue, 0 due in the next 7 days.');
  });

  it('treats a board without a Done list as using the completion flag', () => {
    let state = createBoard(blankState(), { id: 'b3', title: 'No done list', background: 'sunset' });
    state = addList(state, 'b3', 'Todo', 'l-todo');
    state = addCard(state, 'b3', 'l-todo', 'Flag done', 'c1', 'Alice', at(10));
    state = addCard(state, 'b3', 'l-todo', 'Still open', 'c2', 'Alice', at(10));
    state = mutateCard(state, 'b3', 'c1', (card) => ({ ...card, subtaskDone: true }));
    const data = buildDashboard(getBoard(state, 'b3')!, NOW);
    expect(data.stats).toMatchObject({ total: 2, open: 1, completed: 1, completionPercent: 50 });
    expect(data.lists[0]).toMatchObject({ total: 2, open: 1, completed: 1 });
  });
});
