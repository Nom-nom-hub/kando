import type { KandoState, Priority } from '../types';
import { toISODate } from './date';

export interface PlannerCard {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  startDate: string | null;
  dueDate: string;
  dueDone: boolean;
  priority: Priority;
  labelColors: string[];
}

export interface PlannerDay {
  date: string;
  weekday: string;
  dayLabel: string;
  isToday: boolean;
  cards: PlannerCard[];
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function dateAtLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Monday at local midnight for the week that contains `anchor`. */
export function startOfPlannerWeek(anchor: Date): Date {
  const base = dateAtLocalMidnight(anchor);
  const day = base.getDay();
  const offset = day === 0 ? -6 : 1 - day;
  base.setDate(base.getDate() + offset);
  return base;
}

export function shiftPlannerWeek(anchor: Date, weeks: number): Date {
  const next = dateAtLocalMidnight(anchor);
  next.setDate(next.getDate() + weeks * 7);
  return next;
}

export function buildPlannerWeek(
  state: KandoState,
  anchor: Date = new Date(),
  options: { workspaceId?: string } = {},
): PlannerDay[] {
  const workspaceId = options.workspaceId ?? state.activeWorkspaceId;
  const weekStart = startOfPlannerWeek(anchor);
  const today = toISODate(anchor);
  const days: PlannerDay[] = [];
  for (let index = 0; index < 7; index += 1) {
    const day = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + index);
    const date = toISODate(day);
    days.push({
      date,
      weekday: WEEKDAYS[index],
      dayLabel: WEEKDAY_SHORT[index],
      isToday: date === today,
      cards: [],
    });
  }
  const byDate = new Map(days.map((day) => [day.date, day]));

  for (const board of state.boards) {
    if (board.archived || board.workspaceId !== workspaceId) continue;
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived || !card.dueDate) continue;
        const target = byDate.get(card.dueDate);
        if (!target) continue;
        target.cards.push({
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          startDate: card.startDate,
          dueDate: card.dueDate,
          dueDone: card.dueDone,
          priority: card.priority,
          labelColors: card.labels
            .map((id) => board.labels.find((label) => label.id === id)?.color)
            .filter((color): color is string => Boolean(color)),
        });
      }
    }
  }

  for (const day of days) {
    day.cards.sort((a, b) => Number(a.dueDone) - Number(b.dueDone) || a.cardTitle.localeCompare(b.cardTitle));
  }
  return days;
}

export function plannerTotalCards(days: readonly PlannerDay[]): number {
  return days.reduce((total, day) => total + day.cards.length, 0);
}

export function plannerWeekRangeLabel(anchor: Date): string {
  const start = startOfPlannerWeek(anchor);
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const startMonth = start.toLocaleDateString(undefined, { month: 'short' });
  const endMonth = end.toLocaleDateString(undefined, { month: 'short' });
  if (start.getFullYear() !== end.getFullYear()) {
    return `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }
  if (start.getMonth() === end.getMonth()) {
    return `${startMonth} ${start.getDate()} – ${end.getDate()}, ${end.getFullYear()}`;
  }
  return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}, ${end.getFullYear()}`;
}
