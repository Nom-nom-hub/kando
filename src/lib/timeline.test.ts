import { describe, expect, it } from 'vitest';
import type { Board, KandoState } from '../types';
import {
  addCard,
  addList,
  archiveCard,
  createBoard,
  getBoard,
  mutateCard,
  updateBoard,
  updateCard,
} from './boardState';
import { EMPTY_FILTERS } from './filters';
import { createEmptyState } from './migration';
import {
  TIMELINE_GROUP_HEIGHT,
  TIMELINE_ROW_HEIGHT,
  TIMELINE_WIDTH,
  buildTimeline,
  dateToX,
  getTimelineRange,
  getTodayX,
  placeTimelineBar,
  timelineSummary,
} from './timeline';

const NOW = new Date(2026, 11, 17, 10, 0, 0); // Thursday, Dec 17 2026

function timelineFixture(): { state: KandoState; board: Board } {
  let state = createBoard(createEmptyState(), { id: 'b1', title: 'Roadmap', background: 'sunset' });
  state = addList(state, 'b1', 'Backlog', 'l-a');
  state = addList(state, 'b1', 'Done', 'l-b');
  state = addList(state, 'b1', 'Old', 'l-arch');
  state = addCard(state, 'b1', 'l-a', 'Plan', 'a1', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-a', 'Review', 'a2', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-b', 'No dates', 'a3', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-b', 'Far future', 'a4', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-b', 'Start only', 'a5', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-a', 'Archived', 'a6', 'Alice', NOW);
  state = addCard(state, 'b1', 'l-arch', 'Old list card', 'a7', 'Alice', NOW);

  state = updateCard(state, 'b1', 'a1', { startDate: '2026-12-14', dueDate: '2026-12-18' }, 'Alice', NOW);
  state = updateCard(state, 'b1', 'a2', { dueDate: '2026-12-17' }, 'Alice', NOW);
  state = updateCard(state, 'b1', 'a4', { startDate: '2027-03-01', dueDate: '2027-03-01' }, 'Alice', NOW);
  state = updateCard(state, 'b1', 'a5', { startDate: '2026-12-15' }, 'Alice', NOW);
  state = updateCard(state, 'b1', 'a6', { startDate: '2026-12-14', dueDate: '2026-12-18' }, 'Alice', NOW);
  state = updateCard(state, 'b1', 'a7', { startDate: '2026-12-15', dueDate: '2026-12-16' }, 'Alice', NOW);
  state = mutateCard(state, 'b1', 'a1', (card) => ({
    ...card,
    links: [{ id: 'lk1', type: 'blocking', cardId: 'a2' }],
  }));
  state = mutateCard(state, 'b1', 'a2', (card) => ({
    ...card,
    links: [{ id: 'lk2', type: 'blocked_by', cardId: 'a1' }],
  }));
  state = archiveCard(state, 'b1', 'a6', 'Alice', NOW);
  state = updateBoard(state, 'b1', (board) => ({
    ...board,
    lists: board.lists.map((list) => (list.id === 'l-arch' ? { ...list, archived: true } : list)),
  }));

  return { state, board: getBoard(state, 'b1')! };
}

describe('timeline range and date scaling', () => {
  it('builds a six-week month range and a 13-week quarter range', () => {
    const month = getTimelineRange('month', NOW);
    expect(month.start).toBe('2026-12-07');
    expect(month.end).toBe('2027-01-17');
    expect(month.days).toBe(42);
    expect(month.width).toBe(TIMELINE_WIDTH);
    expect(month.dayWidth).toBe(24);

    const quarter = getTimelineRange('quarter', NOW);
    expect(quarter.start).toBe('2026-11-30');
    expect(quarter.end).toBe('2027-02-28');
    expect(quarter.days).toBe(91);
    expect(quarter.width).toBe(TIMELINE_WIDTH);
    expect(quarter.dayWidth).toBeCloseTo(TIMELINE_WIDTH / 91, 6);
  });

  it('scales dates to X positions and rejects bad dates', () => {
    const range = getTimelineRange('month', NOW);
    expect(dateToX(range, '2026-12-07')).toBe(0);
    expect(dateToX(range, '2026-12-17')).toBe(240);
    expect(dateToX(range, '2027-01-17')).toBe(41 * 24);
    expect(dateToX(range, 'not-a-date')).toBeNull();
    expect(dateToX(range, '2026-1-1')).toBeNull();
  });

  it('places the Today marker inside the range and returns null outside it', () => {
    const month = getTimelineRange('month', NOW);
    const quarter = getTimelineRange('quarter', NOW);
    expect(getTodayX(month, NOW)).toBe(10 * 24 + 12);
    expect(getTodayX(quarter, NOW)).toBeCloseTo(17.5 * quarter.dayWidth, 6);
    expect(getTodayX(month, new Date(2027, 5, 1))).toBeNull();
    expect(getTodayX(month, new Date(2026, 11, 7))).toBe(12);
  });
});

describe('placeTimelineBar', () => {
  const range = getTimelineRange('month', NOW);

  it('returns null when there are no dates or the card is fully outside the range', () => {
    expect(placeTimelineBar(range, null, null, 'c')).toBeNull();
    expect(placeTimelineBar(range, '2026-11-01', '2026-11-10', 'c')).toBeNull();
    expect(placeTimelineBar(range, null, '2027-02-01', 'c')).toBeNull();
  });

  it('places a normal bar from start date to due date', () => {
    const bar = placeTimelineBar(range, '2026-12-14', '2026-12-16', 'c');
    expect(bar).toMatchObject({
      x: 7 * 24,
      width: 3 * 24,
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      dueOnly: false,
      startOnly: false,
      clippedLeft: false,
      clippedRight: false,
    });
  });

  it('turns a due-only card into a one-day marker', () => {
    const bar = placeTimelineBar(range, null, '2026-12-17', 'c');
    expect(bar).toMatchObject({
      x: 10 * 24,
      width: 24,
      dueOnly: true,
      startOnly: false,
      startDate: '2026-12-17',
      endDate: '2026-12-17',
    });
    const quarterRange = getTimelineRange('quarter', NOW);
    const quarterBar = placeTimelineBar(quarterRange, null, '2026-12-17', 'c');
    expect(quarterBar?.dueOnly).toBe(true);
    expect(quarterBar?.width).toBeCloseTo(Math.max(quarterRange.dayWidth, 11), 6);
    expect(quarterBar?.x).toBeCloseTo(17 * quarterRange.dayWidth, 6);
  });

  it('places a start-only card as a one-day marker at the start date', () => {
    const bar = placeTimelineBar(range, '2026-12-17', null, 'c');
    expect(bar).toMatchObject({
      x: 10 * 24,
      width: 24,
      dueOnly: false,
      startOnly: true,
      startDate: '2026-12-17',
      endDate: '2026-12-17',
    });
  });

  it('normalizes reversed dates', () => {
    const bar = placeTimelineBar(range, '2026-12-16', '2026-12-14', 'c');
    expect(bar).toMatchObject({
      x: 7 * 24,
      width: 3 * 24,
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      dueOnly: false,
      startOnly: false,
    });
  });

  it('clips bars at both range edges', () => {
    const left = placeTimelineBar(range, '2026-12-01', '2026-12-10', 'c');
    expect(left).toMatchObject({ x: 0, width: 4 * 24, clippedLeft: true, clippedRight: false, startDate: '2026-12-01', endDate: '2026-12-10' });

    const right = placeTimelineBar(range, '2027-01-16', '2027-01-25', 'c');
    expect(right).toMatchObject({ x: 40 * 24, width: 2 * 24, clippedLeft: false, clippedRight: true, startDate: '2027-01-16', endDate: '2027-01-25' });

    const both = placeTimelineBar(range, '2026-11-20', '2027-03-01', 'c');
    expect(both).toMatchObject({ x: 0, width: TIMELINE_WIDTH, clippedLeft: true, clippedRight: true });
  });
});

describe('buildTimeline', () => {
  it('groups dated bars by list and places rows with header offsets', () => {
    const { board } = timelineFixture();
    const data = buildTimeline(board, { zoom: 'month', now: NOW });

    expect(data.zoom).toBe('month');
    expect(data.rangeLabel).toBe('Dec 7 – Jan 17');
    expect(data.columns).toHaveLength(6);
    expect(data.columns[0]).toMatchObject({ key: 'week-0', label: 'Week of Dec 7', x: 0, width: 7 * 24 });
    expect(data.columns[5].label).toBe('Jan 11');

    expect(data.groups).toEqual([
      { listId: 'l-a', title: 'Backlog', top: 0, height: TIMELINE_GROUP_HEIGHT + 2 * TIMELINE_ROW_HEIGHT, count: 2, isDoneList: false },
      {
        listId: 'l-b',
        title: 'Done',
        top: TIMELINE_GROUP_HEIGHT + 2 * TIMELINE_ROW_HEIGHT,
        height: TIMELINE_GROUP_HEIGHT + TIMELINE_ROW_HEIGHT,
        count: 1,
        isDoneList: false,
      },
    ]);
    expect(data.chartHeight).toBe(2 * TIMELINE_GROUP_HEIGHT + 3 * TIMELINE_ROW_HEIGHT);

    expect(data.bars.map((bar) => bar.cardId)).toEqual(['a1', 'a2', 'a5']);
    const [plan, review, startOnly] = data.bars;
    expect(plan).toMatchObject({
      cardId: 'a1',
      listId: 'l-a',
      listTitle: 'Backlog',
      startDate: '2026-12-14',
      endDate: '2026-12-18',
      x: 7 * 24,
      width: 5 * 24,
      rowTop: TIMELINE_GROUP_HEIGHT,
      centerY: TIMELINE_GROUP_HEIGHT + TIMELINE_ROW_HEIGHT / 2,
      dueOnly: false,
      startOnly: false,
    });
    expect(review).toMatchObject({
      cardId: 'a2',
      x: 10 * 24,
      width: 24,
      rowTop: TIMELINE_GROUP_HEIGHT + TIMELINE_ROW_HEIGHT,
      centerY: TIMELINE_GROUP_HEIGHT + TIMELINE_ROW_HEIGHT + TIMELINE_ROW_HEIGHT / 2,
      dueOnly: true,
      startOnly: false,
    });
    expect(startOnly).toMatchObject({
      cardId: 'a5',
      listId: 'l-b',
      x: 8 * 24,
      width: 24,
      rowTop: 2 * TIMELINE_GROUP_HEIGHT + 2 * TIMELINE_ROW_HEIGHT,
      centerY: 2 * TIMELINE_GROUP_HEIGHT + 2 * TIMELINE_ROW_HEIGHT + TIMELINE_ROW_HEIGHT / 2,
      dueOnly: false,
      startOnly: true,
    });
    expect(data.todayX).toBe(252);
  });

  it('separates undated cards and cards outside the range', () => {
    const { board } = timelineFixture();
    const data = buildTimeline(board, { zoom: 'month', now: NOW });
    expect(data.undated).toEqual([
      { cardId: 'a3', title: 'No dates', listId: 'l-b', listTitle: 'Done', dueDate: null, startDate: null },
    ]);
    expect(data.outside.map((card) => card.cardId)).toEqual(['a4']);
    expect(data.outside[0]).toMatchObject({ title: 'Far future', listTitle: 'Done', startDate: '2027-03-01', dueDate: '2027-03-01' });
    // Archived cards and archived lists are excluded from every list.
    const allIds = [...data.bars.map((bar) => bar.cardId), ...data.undated.map((card) => card.cardId), ...data.outside.map((card) => card.cardId)];
    expect(allIds).not.toContain('a6');
    expect(allIds).not.toContain('a7');
  });

  it('draws deduplicated blocking arrows and highlights both cards', () => {
    const { board } = timelineFixture();
    const data = buildTimeline(board, { zoom: 'month', now: NOW });
    expect(data.links).toHaveLength(1);
    const link = data.links[0];
    expect(link).toMatchObject({ id: 'a1->a2', fromCardId: 'a1', toCardId: 'a2', fromX: 7 * 24 + 5 * 24, fromY: 54, toX: 10 * 24 - 2, toY: 94 });
    expect(link.path).toMatch(/^M 288\.00 54\.00 C .* 238\.00 94\.00$/);
    const plan = data.bars.find((bar) => bar.cardId === 'a1')!;
    const review = data.bars.find((bar) => bar.cardId === 'a2')!;
    const startOnly = data.bars.find((bar) => bar.cardId === 'a5')!;
    expect(plan.blocks).toBe(true);
    expect(plan.blockedBy).toBe(false);
    expect(review.blocks).toBe(false);
    expect(review.blockedBy).toBe(true);
    expect(startOnly.blocks).toBe(false);
    expect(startOnly.blockedBy).toBe(false);
  });

  it('ignores blocking links when either card has no visible bar', () => {
    let { state, board } = timelineFixture();
    state = mutateCard(state, 'b1', 'a1', (card) => ({
      ...card,
      links: [...card.links, { id: 'lk3', type: 'blocking', cardId: 'a3' }],
    }));
    board = getBoard(state, 'b1')!;
    const data = buildTimeline(board, { zoom: 'month', now: NOW });
    expect(data.links.map((link) => link.toCardId)).toEqual(['a2']);
  });

  it('builds month columns for the quarter zoom', () => {
    const { board } = timelineFixture();
    const data = buildTimeline(board, { zoom: 'quarter', now: NOW });
    expect(data.columns.map((column) => column.label)).toEqual([
      'November 2026',
      'December 2026',
      'January 2027',
      'February 2027',
    ]);
    const total = data.columns.reduce((sum, column) => sum + column.width, 0);
    expect(total).toBeCloseTo(TIMELINE_WIDTH, 5);
    expect(data.columns[0].x).toBe(0);
    expect(data.columns.reduce((sum, column) => sum + column.width, 0) / data.range.dayWidth).toBeCloseTo(91, 5);
    expect(data.range.dayWidth).toBeCloseTo(TIMELINE_WIDTH / 91, 6);
    expect(data.outside.map((card) => card.cardId)).toEqual(['a4']);
    expect(data.todayX).toBeCloseTo(17.5 * (TIMELINE_WIDTH / 91), 6);
    expect(data.columns[1]).toMatchObject({ key: 'month-2026-11' });
    expect(data.columns[2]).toMatchObject({ key: 'month-2027-0' });
  });

  it('respects board filters for bars, undated cards and groups', () => {
    const { board } = timelineFixture();
    const filtered = buildTimeline(board, {
      zoom: 'month',
      now: NOW,
      filters: { ...EMPTY_FILTERS, text: 'No dates' },
    });
    expect(filtered.bars).toEqual([]);
    expect(filtered.groups).toEqual([]);
    expect(filtered.undated.map((card) => card.cardId)).toEqual(['a3']);
    expect(filtered.outside).toEqual([]);
    expect(filtered.chartHeight).toBe(120);
    expect(filtered.links).toEqual([]);

    const reviewOnly = buildTimeline(board, {
      zoom: 'month',
      now: NOW,
      filters: { ...EMPTY_FILTERS, text: 'Review' },
    });
    expect(reviewOnly.bars.map((bar) => bar.cardId)).toEqual(['a2']);
    expect(reviewOnly.groups.map((group) => group.title)).toEqual(['Backlog']);
    expect(reviewOnly.links).toEqual([]);
  });

  it('handles an empty board with an empty layout', () => {
    const state = createBoard(createEmptyState(), { id: 'b2', title: 'Empty', background: 'sunset' });
    const data = buildTimeline(getBoard(state, 'b2')!, { zoom: 'month', now: NOW });
    expect(data.bars).toEqual([]);
    expect(data.groups).toEqual([]);
    expect(data.undated).toEqual([]);
    expect(data.outside).toEqual([]);
    expect(data.links).toEqual([]);
    expect(data.chartHeight).toBe(120);
    expect(data.todayX).toBe(252);
  });

  it('writes a text alternative with bars, undated cards and links', () => {
    const { board } = timelineFixture();
    const data = buildTimeline(board, { zoom: 'month', now: NOW });
    const summary = timelineSummary(data);
    expect(summary).toContain('Dec 7 – Jan 17');
    expect(summary).toContain('3 dated cards');
    expect(summary).toContain('Plan (Backlog): 2026-12-14 to 2026-12-18');
    expect(summary).toContain('Review (Backlog): due 2026-12-17');
    expect(summary).toContain('Start only (Done): starts 2026-12-15');
    expect(summary).toContain('1 cards without dates');
    expect(summary).toContain('Blocking links: Plan blocks Review.');
  });
});
