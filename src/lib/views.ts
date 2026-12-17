import type {
  Board,
  BoardFilters,
  Card,
  CustomField,
  CustomFieldValue,
  LabelDef,
  Member,
  Priority,
} from '../types';
import { formatCustomFieldValue, hasCustomFieldValue } from './customFields';
import { matchesFilters } from './filters';
import { parseISODate, toISODate } from './date';

export interface VisibleCard {
  listId: string;
  listTitle: string;
  card: Card;
}

/** Active cards in active lists that match the current filters. */
export function getVisibleCards(
  board: Board,
  filters: BoardFilters,
  now: Date = new Date(),
): VisibleCard[] {
  const result: VisibleCard[] = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (matchesFilters(card, board, filters, now)) {
        result.push({ listId: list.id, listTitle: list.title, card });
      }
    }
  }
  return result;
}

export interface ListRowField {
  field: CustomField;
  value: CustomFieldValue;
  label: string;
}

export interface ListRow {
  cardId: string;
  listId: string;
  title: string;
  listTitle: string;
  labels: LabelDef[];
  members: Member[];
  startDate: string | null;
  dueDate: string | null;
  dueDone: boolean;
  priority: Priority;
  fields: ListRowField[];
  archived: boolean;
}

export function buildListRows(
  board: Board,
  filters: BoardFilters,
  now: Date = new Date(),
): ListRow[] {
  return getVisibleCards(board, filters, now).map(({ listId, listTitle, card }) => ({
    cardId: card.id,
    listId,
    title: card.title,
    listTitle,
    labels: card.labels
      .map((id) => board.labels.find((label) => label.id === id))
      .filter((label): label is LabelDef => Boolean(label)),
    members: card.members
      .map((id) => board.members.find((member) => member.id === id))
      .filter((member): member is Member => Boolean(member)),
    startDate: card.startDate,
    dueDate: card.dueDate,
    dueDone: card.dueDone,
    priority: card.priority,
    fields: board.customFields
      .filter((field) => hasCustomFieldValue(card.customFields[field.id]))
      .map((field) => ({
        field,
        value: card.customFields[field.id],
        label: formatCustomFieldValue(field, card.customFields[field.id]),
      })),
    archived: card.archived,
  }));
}

export interface CalendarCell {
  date: string | null;
  day: number | null;
  inMonth: boolean;
  isToday: boolean;
}

/** Builds a 6-week (42 cell) month grid starting on Sunday. */
export function buildMonthGrid(year: number, month: number, now: Date = new Date()): CalendarCell[] {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay();
  const today = toISODate(now);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(year, month, 1 - startOffset + i);
    const iso = toISODate(date);
    cells.push({
      date: iso,
      day: date.getDate(),
      inMonth: date.getMonth() === month && date.getFullYear() === year,
      isToday: iso === today,
    });
  }
  return cells;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
}

export function monthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

/** Groups visible cards by due date (YYYY-MM-DD). Cards without a date are skipped. */
export function groupCardsByDueDate(cards: VisibleCard[]): Map<string, VisibleCard[]> {
  const map = new Map<string, VisibleCard[]>();
  for (const item of cards) {
    const due = item.card.dueDate;
    if (!due || !parseISODate(due)) continue;
    const bucket = map.get(due);
    if (bucket) bucket.push(item);
    else map.set(due, [item]);
  }
  return map;
}

export function getActiveBoardCards(board: Board): Card[] {
  const cards: Card[] = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (!card.archived) cards.push(card);
    }
  }
  return cards;
}

export function getArchivedCards(board: Board): Array<{ listId: string; listTitle: string; card: Card }> {
  const result: Array<{ listId: string; listTitle: string; card: Card }> = [];
  for (const list of board.lists) {
    if (list.archived) continue;
    for (const card of list.cards) {
      if (card.archived) result.push({ listId: list.id, listTitle: list.title, card });
    }
  }
  return result;
}

export function getArchivedLists(board: Board): Board['lists'] {
  return board.lists.filter((list) => list.archived);
}
