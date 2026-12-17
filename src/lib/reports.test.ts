import { describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  addCard,
  addComment,
  addList,
  addMember,
  archiveBoard,
  archiveCard,
  createBoard,
  getBoard,
  logCard,
  moveCard,
  mutateCard,
  updateBoard,
  updateCard,
} from './boardState';
import {
  BURNDOWN_NOTE,
  buildReports,
  formatAverageDays,
  formatTrackedMinutes,
  reportFileName,
  reportWindowLabel,
  reportsToCsv,
} from './reports';
import { createEmptyState } from './migration';

const NOW = new Date(2026, 11, 17, 10, 0, 0); // Thursday, Dec 17 2026

function blankState(): KandoState {
  const baseState = createEmptyState();
  return {
    ...baseState,
    workspaces: baseState.workspaces.map((workspace) => ({ ...workspace, members: [] })),
  };
}

function d(monthIndex: number, day: number, hour = 9): Date {
  return new Date(2026, monthIndex, day, hour, 0, 0);
}

function reportsFixture(): KandoState {
  let state = blankState();
  state = createBoard(state, { id: 'ba', title: 'Alpha', background: 'sunset' });
  state = createBoard(state, { id: 'bb', title: 'Beta', background: 'grove' });
  state = addList(state, 'ba', 'To do', 'l-todo');
  state = addList(state, 'ba', 'Doing', 'l-doing');
  state = addList(state, 'ba', 'Done', 'l-done');
  state = addList(state, 'bb', 'Queue', 'b-todo');
  state = addList(state, 'bb', 'Done', 'b-done');
  state = updateBoard(state, 'ba', (board) => ({
    ...board,
    lists: board.lists.map((list) => (list.id === 'l-done' ? { ...list, isDoneList: true } : list)),
  }));
  state = updateBoard(state, 'bb', (board) => ({
    ...board,
    lists: board.lists.map((list) => (list.id === 'b-done' ? { ...list, isDoneList: true } : list)),
  }));
  state = addMember(state, 'ba', 'Alice', '#2F6B55', 'm-alice');
  state = addMember(state, 'ba', 'Bob', '#C55A83', 'm-bob');
  state = addMember(state, 'bb', 'Alice', '#2F6B55', 'm-alice');
  state = addMember(state, 'bb', 'Carol', '#4A86C2', 'm-carol');

  // Alpha: completed and open cards with a mix of activity history.
  state = addCard(state, 'ba', 'l-todo', 'Done one', 'done1', 'Alice', d(10, 20, 9));
  state = moveCard(state, 'ba', 'done1', 'l-done', 0, 'Bob', d(11, 15, 9));
  state = updateCard(state, 'ba', 'done1', { members: ['m-bob'] }, 'Bob', d(11, 15, 10));

  state = addCard(state, 'ba', 'l-todo', 'Done two', 'done2', 'Alice', d(11, 10, 12));
  state = moveCard(state, 'ba', 'done2', 'l-done', 0, 'Alice', d(11, 16, 12));
  state = updateCard(state, 'ba', 'done2', { members: ['m-alice'] }, 'Alice', d(11, 16, 13));

  state = addCard(state, 'ba', 'l-done', 'Legacy done', 'doneLegacy', 'Alice', d(9, 1, 9));
  state = mutateCard(state, 'ba', 'doneLegacy', (card) =>
    logCard(card, 'moved', 'moved from “To do” to “Done”', 'Alice', d(11, 2, 10)),
  );

  state = addCard(state, 'ba', 'l-done', 'Ninety day done', 'oldDone3', 'Alice', d(8, 1, 9));
  state = mutateCard(state, 'ba', 'oldDone3', (card) =>
    logCard(card, 'completed', 'completed this card in “Done”', 'Alice', d(8, 25, 9)),
  );
  state = updateCard(state, 'ba', 'oldDone3', { members: ['m-alice'] }, 'Alice', d(8, 25, 10));

  state = addCard(state, 'ba', 'l-done', 'All time done', 'oldDone4', 'Alice', d(5, 1, 9));
  state = mutateCard(state, 'ba', 'oldDone4', (card) =>
    logCard(card, 'completed', 'completed this card in “Done”', 'Alice', d(5, 20, 9)),
  );

  state = addCard(state, 'ba', 'l-todo', 'Open overdue one', 'open1', 'Alice', d(11, 14, 9));
  state = updateCard(state, 'ba', 'open1', { members: ['m-alice'], dueDate: '2026-12-15' }, 'Alice', d(11, 14, 10));
  state = mutateCard(state, 'ba', 'open1', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 90, timerStartedAt: null } }));
  state = addComment(state, 'ba', 'open1', 'Please check this today.', 'Alice', d(11, 16, 8));

  state = addCard(state, 'ba', 'l-doing', 'Open shared', 'open2', 'Alice', d(11, 12, 9));
  state = updateCard(state, 'ba', 'open2', { members: ['m-alice', 'm-bob'], dueDate: '2026-12-17' }, 'Alice', d(11, 12, 10));
  state = mutateCard(state, 'ba', 'open2', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 30, timerStartedAt: null } }));

  state = addCard(state, 'ba', 'l-todo', 'Unassigned open', 'open3', 'Alice', d(11, 16, 9));
  state = updateCard(state, 'ba', 'open3', { dueDate: '2026-12-20' }, 'Alice', d(11, 16, 10));
  state = mutateCard(state, 'ba', 'open3', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 15, timerStartedAt: null } }));

  state = addCard(state, 'ba', 'l-doing', 'Overdue, "urgent" fix', 'overdue2', 'Alice', d(11, 1, 9));
  state = updateCard(state, 'ba', 'overdue2', { members: ['m-bob'], dueDate: '2026-12-10' }, 'Alice', d(11, 1, 10));
  state = mutateCard(state, 'ba', 'overdue2', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 60, timerStartedAt: null } }));

  state = addCard(state, 'ba', 'l-todo', 'Archived card', 'arch1', 'Alice', d(11, 13, 6));
  state = updateCard(state, 'ba', 'arch1', { dueDate: '2026-12-14' }, 'Alice', d(11, 13, 7));
  state = archiveCard(state, 'ba', 'arch1', 'Alice', d(11, 16, 10));

  state = addCard(state, 'ba', 'l-todo', 'Reopened card', 'reopen1', 'Alice', d(11, 10, 9));
  state = moveCard(state, 'ba', 'reopen1', 'l-done', 0, 'Alice', d(11, 12, 9));
  state = moveCard(state, 'ba', 'reopen1', 'l-todo', 0, 'Alice', d(11, 14, 9));

  // Beta: two members, one completed card and overdue work.
  state = addCard(state, 'bb', 'b-todo', 'Beta done', 'b1', 'Alice', d(11, 8, 9));
  state = moveCard(state, 'bb', 'b1', 'b-done', 0, 'Alice', d(11, 13, 9));
  state = updateCard(state, 'bb', 'b1', { members: ['m-alice'] }, 'Alice', d(11, 13, 10));

  state = addCard(state, 'bb', 'b-todo', 'Beta open', 'b2', 'Alice', d(11, 15, 9));
  state = updateCard(state, 'bb', 'b2', { members: ['m-carol'], dueDate: '2026-12-19' }, 'Alice', d(11, 15, 10));
  state = mutateCard(state, 'bb', 'b2', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 120, timerStartedAt: null } }));

  state = addCard(state, 'bb', 'b-todo', 'Beta overdue', 'b3', 'Alice', d(10, 10, 9));
  state = updateCard(state, 'bb', 'b3', { members: ['m-alice'], dueDate: '2026-11-20' }, 'Alice', d(10, 10, 10));

  state = addCard(state, 'bb', 'b-todo', 'Beta soon overdue', 'b4', 'Alice', d(11, 5, 9));
  state = updateCard(state, 'bb', 'b4', { members: ['m-carol'], dueDate: '2026-12-12' }, 'Alice', d(11, 5, 10));
  state = mutateCard(state, 'bb', 'b4', (card) => ({ ...card, time: { estimateMinutes: null, trackedMinutes: 45, timerStartedAt: null } }));

  return state;
}

describe('weekly trends and date ranges', () => {
  it('counts created and completed cards per week over 30 days, including legacy completions', () => {
    const state = reportsFixture();
    const data = buildReports(state, { range: 30, now: NOW });
    expect(data.range).toBe(30);
    expect(data.rangeLabel).toBe('Last 30 days');
    expect(data.boardId).toBe('all');
    expect(data.boardName).toBe('All boards');
    expect(data.generatedAt).toBe(NOW.toISOString());
    expect(data.totals).toEqual({ completed: 5, created: 11 });
    expect(data.hasTrendActivity).toBe(true);
    expect(data.weekly).toEqual([
      { weekStart: '2026-11-16', label: 'Nov 16', completed: 0, created: 1 },
      { weekStart: '2026-11-23', label: 'Nov 23', completed: 0, created: 0 },
      { weekStart: '2026-11-30', label: 'Nov 30', completed: 1, created: 2 },
      { weekStart: '2026-12-07', label: 'Dec 7', completed: 2, created: 5 },
      { weekStart: '2026-12-14', label: 'Dec 14', completed: 2, created: 3 },
    ]);
  });

  it('applies the 7, 90 day and all-time windows', () => {
    const state = reportsFixture();
    const week = buildReports(state, { range: 7, now: NOW });
    expect(week.rangeLabel).toBe('Last 7 days');
    expect(week.totals).toEqual({ completed: 4, created: 5 });
    expect(week.weekly.map((point) => [point.weekStart, point.created, point.completed])).toEqual([
      ['2026-12-07', 2, 2],
      ['2026-12-14', 3, 2],
    ]);

    const ninety = buildReports(state, { range: 90, now: NOW });
    expect(ninety.rangeLabel).toBe('Last 90 days');
    expect(ninety.totals).toEqual({ completed: 6, created: 13 });

    const all = buildReports(state, { range: 0, now: NOW });
    expect(all.rangeLabel).toBe('All time');
    expect(all.totals).toEqual({ completed: 7, created: 15 });
    expect(all.weekly.reduce((sum, point) => sum + point.created, 0)).toBe(15);
    expect(all.weekly.reduce((sum, point) => sum + point.completed, 0)).toBe(7);
    expect(all.weekly.at(-1)?.weekStart).toBe('2026-12-14');
  });

  it('filters by board and keeps archived boards out of the report', () => {
    let state = reportsFixture();
    const alpha = buildReports(state, { boardId: 'ba', range: 30, now: NOW });
    expect(alpha.boardName).toBe('Alpha');
    expect(alpha.totals).toEqual({ completed: 4, created: 8 });
    expect(alpha.boardCompletion).toHaveLength(1);
    expect(alpha.boardCompletion[0].boardId).toBe('ba');

    const beta = buildReports(state, { boardId: 'bb', range: 30, now: NOW });
    expect(beta.boardName).toBe('Beta');
    expect(beta.totals).toEqual({ completed: 1, created: 3 });

    state = archiveBoard(state, 'bb', 'Alice', NOW);
    const afterArchive = buildReports(state, { range: 30, now: NOW });
    expect(afterArchive.boardCompletion.map((row) => row.boardId)).toEqual(['ba']);
    expect(afterArchive.totals).toEqual({ completed: 4, created: 8 });
    expect(afterArchive.timeByBoard.map((row) => row.title)).toEqual(['Alpha']);
  });

  it('reports the current card count for the selected boards', () => {
    const state = reportsFixture();
    expect(buildReports(state, { range: 30, now: NOW }).cardCount).toBe(15);
    expect(buildReports(state, { boardId: 'ba', range: 30, now: NOW }).cardCount).toBe(11);
    expect(buildReports(state, { boardId: 'bb', range: 30, now: NOW }).cardCount).toBe(4);
  });
});

describe('current snapshot tables', () => {
  it('lists current overdue cards sorted by days overdue', () => {
    const data = buildReports(reportsFixture(), { range: 30, now: NOW });
    expect(data.overdue.map((row) => row.cardId)).toEqual(['b3', 'overdue2', 'b4', 'open1']);
    expect(data.overdue[0]).toMatchObject({
      boardId: 'bb',
      boardTitle: 'Beta',
      listTitle: 'Queue',
      cardTitle: 'Beta overdue',
      dueDate: '2026-11-20',
      daysOverdue: 27,
    });
    expect(data.overdue.map((row) => row.daysOverdue)).toEqual([27, 7, 5, 2]);
    expect(data.overdue.map((row) => row.cardTitle)).toEqual([
      'Beta overdue',
      'Overdue, "urgent" fix',
      'Beta soon overdue',
      'Open overdue one',
    ]);
    // Completed and archived cards are not overdue.
    expect(data.overdue.some((row) => row.cardId === 'c4' || row.cardId === 'arch1')).toBe(false);
  });

  it('computes workload per member, including unassigned work and tracked time', () => {
    const data = buildReports(reportsFixture(), { range: 30, now: NOW });
    expect(data.workload.map((row) => row.name)).toEqual(['Alice', 'Bob', 'Carol', 'Unassigned']);
    expect(data.workload[0]).toMatchObject({
      memberId: 'm-alice',
      name: 'Alice',
      total: 6,
      open: 3,
      completed: 3,
      overdue: 2,
      trackedMinutes: 120,
    });
    expect(data.workload[1]).toMatchObject({ memberId: 'm-bob', name: 'Bob', total: 3, open: 2, completed: 1, overdue: 1, trackedMinutes: 90 });
    expect(data.workload[2]).toMatchObject({ memberId: 'm-carol', name: 'Carol', total: 2, open: 2, completed: 0, overdue: 1, trackedMinutes: 165 });
    expect(data.workload[3]).toMatchObject({ memberId: null, name: 'Unassigned', total: 4, open: 2, completed: 2, overdue: 0, trackedMinutes: 15 });

    const alpha = buildReports(reportsFixture(), { boardId: 'ba', range: 30, now: NOW });
    expect(alpha.workload.map((row) => [row.name, row.total, row.open, row.completed, row.overdue, row.trackedMinutes])).toEqual([
      ['Alice', 4, 2, 2, 1, 120],
      ['Bob', 3, 2, 1, 1, 90],
      ['Unassigned', 4, 2, 2, 0, 15],
    ]);
    const beta = buildReports(reportsFixture(), { boardId: 'bb', range: 30, now: NOW });
    expect(beta.workload.map((row) => [row.name, row.total, row.open, row.completed, row.overdue, row.trackedMinutes])).toEqual([
      ['Alice', 2, 1, 1, 1, 0],
      ['Carol', 2, 2, 0, 1, 165],
    ]);
  });

  it('computes completion percentage and tracked time per board', () => {
    const data = buildReports(reportsFixture(), { range: 30, now: NOW });
    expect(data.boardCompletion).toEqual([
      {
        boardId: 'bb',
        title: 'Beta',
        total: 4,
        open: 3,
        completed: 1,
        completionPercent: 25,
        trackedMinutes: 165,
      },
      {
        boardId: 'ba',
        title: 'Alpha',
        total: 10,
        open: 5,
        completed: 5,
        completionPercent: 50,
        trackedMinutes: 195,
      },
    ]);
    expect(data.timeByBoard).toEqual([
      { boardId: 'bb', title: 'Beta', trackedMinutes: 165 },
      { boardId: 'ba', title: 'Alpha', trackedMinutes: 195 },
    ]);
  });
});

describe('cycle time and lead time', () => {
  it('averages created-to-done cycle time for completions in range', () => {
    const state = reportsFixture();
    expect(buildReports(state, { range: 7, now: NOW }).cycleTime).toEqual({ averageDays: 9.5, sampleCount: 4 });
    expect(buildReports(state, { range: 30, now: NOW }).cycleTime).toEqual({ averageDays: 20, sampleCount: 5 });
    expect(buildReports(state, { range: 90, now: NOW }).cycleTime).toEqual({ averageDays: 20.7, sampleCount: 6 });
    expect(buildReports(state, { range: 0, now: NOW }).cycleTime).toEqual({ averageDays: 20.4, sampleCount: 7 });
    const alpha = buildReports(state, { boardId: 'ba', range: 30, now: NOW });
    expect(alpha.cycleTime).toEqual({ averageDays: 23.8, sampleCount: 4 });
  });

  it('averages created-to-due lead time for cards created in range', () => {
    const state = reportsFixture();
    expect(buildReports(state, { range: 7, now: NOW }).leadTime).toEqual({ averageDays: 3, sampleCount: 5 });
    expect(buildReports(state, { range: 30, now: NOW }).leadTime).toEqual({ averageDays: 4.4, sampleCount: 7 });
    expect(buildReports(state, { range: 90, now: NOW }).leadTime).toEqual({ averageDays: 5.1, sampleCount: 8 });
    expect(buildReports(state, { range: 0, now: NOW }).leadTime).toEqual({ averageDays: 5.1, sampleCount: 8 });
    const alpha = buildReports(state, { boardId: 'ba', range: 30, now: NOW });
    expect(alpha.leadTime).toEqual({ averageDays: 4, sampleCount: 5 });
  });
});

describe('burndown', () => {
  it('replays open cards per day over the last 14 days from activity history', () => {
    const data = buildReports(reportsFixture(), { range: 30, now: NOW });
    expect(data.burndown.hasHistory).toBe(true);
    expect(data.burndown.note).toBe(BURNDOWN_NOTE);
    expect(data.burndown.days).toHaveLength(14);
    expect(data.burndown.days[0].date).toBe('2026-12-04');
    expect(data.burndown.days[13].date).toBe('2026-12-17');
    expect(data.burndown.days.map((day) => day.date)).toEqual([
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
    ]);
    expect(data.burndown.days.map((day) => day.open)).toEqual([3, 4, 4, 4, 5, 5, 7, 7, 7, 7, 9, 9, 8, 8]);
    expect(data.burndown.days[0].label).toBe('Dec 4');
  });

  it('replays burndown for a single board', () => {
    const beta = buildReports(reportsFixture(), { boardId: 'bb', range: 30, now: NOW });
    expect(beta.burndown.days.map((day) => day.open)).toEqual([1, 2, 2, 2, 3, 3, 3, 3, 3, 2, 2, 3, 3, 3]);
    expect(beta.burndown.days.at(-1)).toMatchObject({ date: '2026-12-17', open: 3 });
  });

  it('handles cards completed and archived on the same day', () => {
    let state = createEmptyState();
    state = createBoard(state, { id: 'bx', title: 'X', background: 'sunset' });
    state = addList(state, 'bx', 'Todo', 'l-todo');
    state = addCard(state, 'bx', 'l-todo', 'Archived only', 'cx', 'Alice', d(11, 15, 8));
    state = archiveCard(state, 'bx', 'cx', 'Alice', d(11, 16, 9));
    const data = buildReports(state, { boardId: 'bx', range: 7, now: NOW });
    expect(data.burndown.hasHistory).toBe(true);
    const lastThree = data.burndown.days.slice(-3).map((day) => day.open);
    expect(lastThree).toEqual([1, 0, 0]);
    expect(data.burndown.days[11]).toMatchObject({ date: '2026-12-15', open: 1 });
  });

  it('reports empty states when there is not enough history', () => {
    const empty = buildReports(createEmptyState(), { range: 30, now: NOW });
    expect(empty.cardCount).toBe(0);
    expect(empty.totals).toEqual({ completed: 0, created: 0 });
    expect(empty.hasTrendActivity).toBe(false);
    expect(empty.burndown.hasHistory).toBe(false);
    expect(empty.burndown.days).toHaveLength(14);
    expect(empty.burndown.days.every((day) => day.open === 0)).toBe(true);
    expect(empty.burndown.note).toBe(BURNDOWN_NOTE);
    expect(empty.cycleTime).toEqual({ averageDays: null, sampleCount: 0 });
    expect(empty.leadTime).toEqual({ averageDays: null, sampleCount: 0 });
    expect(empty.overdue).toEqual([]);
    expect(empty.workload).toEqual([]);
    expect(empty.boardCompletion).toEqual([]);
    expect(empty.timeByBoard).toEqual([]);

    let state = createBoard(createEmptyState(), { id: 'b-empty', title: 'Empty', background: 'sunset' });
    state = addList(state, 'b-empty', 'Todo', 'l-empty');
    const withBoard = buildReports(state, { boardId: 'b-empty', range: 7, now: NOW });
    expect(withBoard.cardCount).toBe(0);
    expect(withBoard.hasTrendActivity).toBe(false);
    expect(withBoard.burndown.hasHistory).toBe(false);
    expect(withBoard.boardCompletion).toEqual([
      { boardId: 'b-empty', title: 'Empty', total: 0, open: 0, completed: 0, completionPercent: 0, trackedMinutes: 0 },
    ]);
  });
});

describe('CSV export and formatting helpers', () => {
  it('exports every report table as CSV with escaped values', () => {
    const data = buildReports(reportsFixture(), { range: 30, now: NOW });
    const csv = reportsToCsv(data);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Kando report');
    expect(lines).toContain('Board filter,All boards');
    expect(lines).toContain('Date range,Last 30 days');
    expect(lines).toContain('Summary');
    expect(lines).toContain('Cards created,11');
    expect(lines).toContain('Cards completed,5');
    expect(lines).toContain('Average cycle time (days),20');
    expect(lines).toContain('Average lead time (days),4.4');
    expect(lines).toContain('Weekly trend');
    expect(lines).toContain('Week starting,Created,Completed');
    expect(lines).toContain('2026-11-16,1,0');
    expect(lines).toContain('2026-11-30,2,1');
    expect(lines).toContain('2026-12-07,5,2');
    expect(lines).toContain('2026-12-14,3,2');
    expect(lines).toContain('Completion by board');
    expect(lines).toContain('Alpha,10,5,5,50');
    expect(lines).toContain('Beta,4,3,1,25');
    expect(lines).toContain('Workload by member');
    expect(lines).toContain('Alice,6,3,3,2,120');
    expect(lines).toContain('Unassigned,4,2,2,0,15');
    expect(lines).toContain('Time tracked by board');
    expect(lines).toContain('Alpha,195');
    expect(lines).toContain('Beta,165');
    expect(lines).toContain('Overdue cards');
    expect(lines).toContain('Alpha,Doing,"Overdue, ""urgent"" fix",2026-12-10,7');
    expect(lines).toContain('Burndown (last 14 days)');
    expect(lines).toContain('2026-12-04,3');
    expect(lines).toContain('2026-12-17,8');
    expect(lines.some((line) => line.startsWith('Burndown note,"Open cards at the end of each day'))).toBe(true);
    expect(csv).toContain(BURNDOWN_NOTE.replace(/"/g, '""'));
  });

  it('exports a valid CSV even for empty reports', () => {
    const empty = buildReports(createEmptyState(), { range: 7, now: NOW });
    const csv = reportsToCsv(empty);
    expect(csv).toContain('Cards created,0');
    expect(csv).toContain('Cards completed,0');
    expect(csv).toContain('Burndown (last 14 days)');
    expect(csv.split('\r\n')).toContain('2026-12-17,0');
  });

  it('names report files and formats durations', () => {
    const state = reportsFixture();
    const all = buildReports(state, { range: 30, now: NOW });
    expect(reportFileName(all, NOW)).toBe('kando-report-all-boards-2026-12-17.csv');
    const alpha = buildReports(state, { boardId: 'ba', range: 7, now: NOW });
    expect(reportFileName(alpha, NOW)).toBe('kando-report-alpha-2026-12-17.csv');
    expect(reportFileName(buildReports(createEmptyState(), { now: NOW }), NOW)).toBe(
      'kando-report-all-boards-2026-12-17.csv',
    );

    expect(formatTrackedMinutes(0)).toBe('0m');
    expect(formatTrackedMinutes(45)).toBe('45m');
    expect(formatTrackedMinutes(60)).toBe('1h');
    expect(formatTrackedMinutes(90)).toBe('1h 30m');
    expect(formatTrackedMinutes(125)).toBe('2h 5m');
    expect(formatTrackedMinutes(-5)).toBe('0m');

    expect(formatAverageDays(null)).toBe('—');
    expect(formatAverageDays(1)).toBe('1.0 day');
    expect(formatAverageDays(2.5)).toBe('2.5 days');
    expect(formatAverageDays(0)).toBe('0.0 days');

    expect(reportWindowLabel(7, NOW)).toBe('2026-12-11 to 2026-12-17');
    expect(reportWindowLabel(0, NOW)).toBe('All time');
  });
});

describe('report fixture sanity', () => {
  it('keeps the fixture boards and members intact', () => {
    const state = reportsFixture();
    const alpha = getBoard(state, 'ba')!;
    expect(alpha.lists.find((list) => list.id === 'l-done')?.isDoneList).toBe(true);
    expect(getBoard(state, 'bb')!.members.map((member) => member.name)).toEqual(['Alice', 'Carol']);
    expect(state.boards).toHaveLength(2);
  });
});
