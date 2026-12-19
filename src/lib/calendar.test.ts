import { describe, expect, it } from 'vitest';
import type { Card } from '../types';
import {
  addISODays,
  buildCalendarWeek,
  buildDayLoads,
  buildSpanSegmentsByDate,
  CALENDAR_LOAD_WARNING,
  calendarDayLabel,
  calendarWeekRangeLabel,
  cardSpansDate,
  daysBetweenISO,
  getCardSpanRange,
  getDayLoadTone,
  getSpanSegmentsForDates,
  isHeavyLoad,
  isPastDate,
  isWeekendDate,
  rescheduleCardDates,
  sortCalendarCards,
  splitCalendarCards,
  startOfCalendarWeek,
} from './calendar';
import { buildMonthGrid } from './views';
import type { VisibleCard } from './views';

const NOW = new Date(2026, 11, 17, 10, 0, 0); // Thursday, Dec 17 2026

function card(overrides: Partial<Card> = {}): Card {
  return {
    id: 'card-1',
    title: 'Card',
    description: '',
    labels: [],
    members: [],
    startDate: null,
    dueDate: null,
    dueDone: false,
    priority: 'none',
    archived: false,
    activity: [],
    checklists: [],
    comments: [],
    attachments: [],
    cover: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...overrides,
  } as Card;
}

function visible(overrides: Partial<Card> = {}): VisibleCard {
  return { listId: 'list-1', listTitle: 'Todo', card: card(overrides) };
}

describe('calendar month grid and week start', () => {
  it('builds the month grid and marks today and adjacent months', () => {
    const grid = buildMonthGrid(2026, 11, NOW);
    expect(grid).toHaveLength(42);
    expect(grid[0].date).toBe('2026-11-29');
    expect(grid.find((cell) => cell.date === '2026-12-17')?.isToday).toBe(true);
    expect(grid.find((cell) => cell.date === '2026-12-01')?.inMonth).toBe(true);
  });

  it('starts weeks on Sunday for the calendar and on Monday when asked', () => {
    const sunday = startOfCalendarWeek(NOW, 0);
    expect(sunday.getDay()).toBe(0);
    expect(sunday.getDate()).toBe(13);

    const monday = startOfCalendarWeek(NOW, 1);
    expect(monday.getDay()).toBe(1);
    expect(monday.getDate()).toBe(14);

    const days = buildCalendarWeek(NOW, NOW, 0);
    expect(days).toHaveLength(7);
    expect(days[0]).toMatchObject({ date: '2026-12-13', weekday: 'Sunday', isWeekend: true, isToday: false, isPast: true });
    expect(days[4]).toMatchObject({ date: '2026-12-17', weekday: 'Thursday', isToday: true, isPast: false });
    expect(days[6].date).toBe('2026-12-19');
    expect(calendarWeekRangeLabel(NOW)).toContain('Dec 13');
    expect(calendarDayLabel('2026-12-17')).toContain('Thursday');
  });

  it('knows weekends, past days and day arithmetic', () => {
    expect(isWeekendDate('2026-12-19')).toBe(true);
    expect(isWeekendDate('2026-12-20')).toBe(true);
    expect(isWeekendDate('2026-12-18')).toBe(false);
    expect(isPastDate('2026-12-16', NOW)).toBe(true);
    expect(isPastDate('2026-12-17', NOW)).toBe(false);
    expect(addISODays('2026-12-17', -17)).toBe('2026-11-30');
    expect(daysBetweenISO('2026-12-15', '2026-12-18')).toBe(3);
  });
});

describe('multi-day spans', () => {
  it('detects a start-to-due range only when it spans more than one day', () => {
    expect(getCardSpanRange(card({ startDate: '2026-12-15', dueDate: '2026-12-18' }))).toEqual({
      startDate: '2026-12-15',
      endDate: '2026-12-18',
    });
    expect(getCardSpanRange(card({ startDate: '2026-12-18', dueDate: '2026-12-18' }))).toBeNull();
    expect(getCardSpanRange(card({ dueDate: '2026-12-18' }))).toBeNull();
    expect(cardSpansDate(card({ startDate: '2026-12-15', dueDate: '2026-12-18' }), '2026-12-16')).toBe(true);
    expect(cardSpansDate(card({ startDate: '2026-12-15', dueDate: '2026-12-18' }), '2026-12-19')).toBe(false);
  });

  it('marks rounded ends and continued edges per day', () => {
    const segments = getSpanSegmentsForDates(
      card({ startDate: '2026-12-15', dueDate: '2026-12-17' }),
      ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'],
    );
    expect(Array.from(segments.keys())).toEqual(['2026-12-15', '2026-12-16', '2026-12-17']);
    expect(segments.get('2026-12-15')).toMatchObject({
      isStart: true,
      isEnd: false,
      continuesAfter: true,
    });
    expect(segments.get('2026-12-16')).toMatchObject({
      isStart: false,
      isEnd: false,
      continuesBefore: true,
      continuesAfter: true,
    });
    expect(segments.get('2026-12-17')).toMatchObject({
      isStart: false,
      isEnd: true,
      continuesBefore: true,
    });
  });

  it('keeps spans out of the single-day buckets and maps segments by date', () => {
    const multi = visible({ id: 'multi', startDate: '2026-12-15', dueDate: '2026-12-18' });
    const single = visible({ id: 'single', dueDate: '2026-12-16' });
    const undated = visible({ id: 'undated' });
    const split = splitCalendarCards([multi, single, undated]);

    expect(split.spans.map((item) => item.card.id)).toEqual(['multi']);
    expect(split.singleByDue.get('2026-12-16')?.map((item) => item.card.id)).toEqual(['single']);
    expect(split.byDue.get('2026-12-18')?.map((item) => item.card.id)).toEqual(['multi']);
    expect(split.undated.map((item) => item.card.id)).toEqual(['undated']);

    const dates = buildCalendarWeek(NOW, NOW, 0).map((day) => day.date);
    const mapped = buildSpanSegmentsByDate(split.spans, dates);
    expect(mapped.get('2026-12-15')?.[0].segment.isStart).toBe(true);
    expect(mapped.get('2026-12-18')?.[0].segment.isEnd).toBe(true);
    expect(mapped.has('2026-12-13')).toBe(false);
  });
});

describe('drag reschedule', () => {
  it('moves a single-day card to another date', () => {
    expect(rescheduleCardDates(card({ dueDate: '2026-12-18' }), '2026-12-21')).toEqual({
      startDate: null,
      dueDate: '2026-12-21',
    });
  });

  it('keeps the duration of a multi-day card when moved', () => {
    expect(
      rescheduleCardDates(
        card({ startDate: '2026-12-15', dueDate: '2026-12-18' }),
        '2026-12-22',
      ),
    ).toEqual({ startDate: '2026-12-19', dueDate: '2026-12-22' });
  });

  it('dates an undated card, moves a one-day range, and clears dates', () => {
    expect(rescheduleCardDates(card(), '2026-12-20')).toEqual({
      startDate: null,
      dueDate: '2026-12-20',
    });
    expect(
      rescheduleCardDates(card({ startDate: '2026-12-18', dueDate: '2026-12-18' }), '2026-12-20'),
    ).toEqual({ startDate: '2026-12-20', dueDate: '2026-12-20' });
    expect(
      rescheduleCardDates(card({ startDate: '2026-12-18', dueDate: '2026-12-20' }), '2026-12-17'),
    ).toEqual({ startDate: '2026-12-15', dueDate: '2026-12-17' });
    expect(
      rescheduleCardDates(card({ startDate: '2026-12-18', dueDate: '2026-12-20' }), null),
    ).toEqual({ startDate: null, dueDate: null });
  });
});

describe('day load and card ordering', () => {
  it('counts cards due per day and marks heavy days at the threshold', () => {
    const cards = [
      visible({ id: 'a', dueDate: '2026-12-17' }),
      visible({ id: 'b', dueDate: '2026-12-17' }),
      visible({ id: 'c', dueDate: '2026-12-18' }),
      visible({ id: 'd' }),
    ];
    const loads = buildDayLoads(cards);
    expect(loads.get('2026-12-17')).toBe(2);
    expect(loads.get('2026-12-18')).toBe(1);
    expect(loads.has('2026-12-19')).toBe(false);
    expect(CALENDAR_LOAD_WARNING).toBe(5);
    expect(isHeavyLoad(4)).toBe(false);
    expect(isHeavyLoad(5)).toBe(true);
    expect(getDayLoadTone(0)).toBe('none');
    expect(getDayLoadTone(2)).toBe('normal');
    expect(getDayLoadTone(5)).toBe('heavy');
  });

  it('sorts done cards last, then by priority and title', () => {
    const items: Array<Pick<VisibleCard, 'card'>> = [
      { card: card({ id: 'done', title: 'A done', dueDone: true, priority: 'urgent' }) },
      { card: card({ id: 'low', title: 'B low', priority: 'low' }) },
      { card: card({ id: 'urgent', title: 'Z urgent', priority: 'urgent' }) },
      { card: card({ id: 'medium', title: 'A medium', priority: 'medium' }) },
    ];
    expect(sortCalendarCards(items).map((item) => item.card.id)).toEqual([
      'urgent',
      'medium',
      'low',
      'done',
    ]);
  });
});
