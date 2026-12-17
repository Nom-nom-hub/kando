import type { ActivityEntry, Board, Card, Priority } from '../types';
import { getActiveCards, isCardCompleted } from './completion';
import { hasCustomFieldValue } from './customFields';
import { daysUntil } from './date';

export interface DashboardStats {
  total: number;
  open: number;
  completed: number;
  overdue: number;
  dueThisWeek: number;
  completionPercent: number;
}

export interface ListBreakdown {
  listId: string;
  title: string;
  total: number;
  open: number;
  completed: number;
  overdue: number;
  isDoneList: boolean;
}

export interface MemberWorkload {
  memberId: string | null;
  name: string;
  color: string;
  initials: string;
  total: number;
  open: number;
  completed: number;
  overdue: number;
}

export interface CountSlice {
  key: string;
  label: string;
  count: number;
  color?: string;
}

export interface CustomFieldBreakdown {
  fieldId: string;
  name: string;
  type: string;
  values: CountSlice[];
  empty: number;
}

export interface DashboardData {
  stats: DashboardStats;
  lists: ListBreakdown[];
  members: MemberWorkload[];
  priorities: CountSlice[];
  labels: CountSlice[];
  customFields: CustomFieldBreakdown[];
  /** Newest first. */
  recentActivity: ActivityEntry[];
}

function cardIsOverdue(board: Board, card: Card, now: Date): boolean {
  if (isCardCompleted(board, card)) return false;
  if (!card.dueDate || card.dueDone) return false;
  const remaining = daysUntil(card.dueDate, now);
  return remaining !== null && remaining < 0;
}

function cardDueThisWeek(board: Board, card: Card, now: Date): boolean {
  if (isCardCompleted(board, card)) return false;
  if (!card.dueDate || card.dueDone) return false;
  const remaining = daysUntil(card.dueDate, now);
  return remaining !== null && remaining >= 0 && remaining <= 6;
}

const PRIORITY_ORDER: Priority[] = ['urgent', 'high', 'medium', 'low', 'none'];
const PRIORITY_LABELS: Record<Priority, string> = {
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  none: 'No priority',
};
const PRIORITY_COLORS: Record<Priority, string> = {
  urgent: '#B83A1F',
  high: '#D9772B',
  medium: '#C9A227',
  low: '#4F8A6B',
  none: '#A8ADA6',
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('');
}

/** Builds every number and breakdown shown on the dashboard view. */
export function buildDashboard(board: Board, now: Date = new Date()): DashboardData {
  const activeLists = board.lists.filter((list) => !list.archived);
  const active = getActiveCards(board);
  const total = active.length;
  const completed = active.filter(({ card }) => isCardCompleted(board, card)).length;
  const open = total - completed;
  const overdue = active.filter(({ card }) => cardIsOverdue(board, card, now)).length;
  const dueThisWeek = active.filter(({ card }) => cardDueThisWeek(board, card, now)).length;
  const completionPercent = total === 0 ? 0 : Math.round((completed / total) * 100);

  const stats: DashboardStats = { total, open, completed, overdue, dueThisWeek, completionPercent };

  const lists: ListBreakdown[] = activeLists.map((list) => {
    const cards = list.cards.filter((card) => !card.archived);
    const doneCount = cards.filter((card) => isCardCompleted(board, card)).length;
    return {
      listId: list.id,
      title: list.title,
      total: cards.length,
      open: cards.length - doneCount,
      completed: doneCount,
      overdue: cards.filter((card) => cardIsOverdue(board, card, now)).length,
      isDoneList: list.isDoneList,
    };
  });

  const members: MemberWorkload[] = board.members.map((member) => {
    const assigned = active.filter(({ card }) => card.members.includes(member.id));
    const done = assigned.filter(({ card }) => isCardCompleted(board, card)).length;
    return {
      memberId: member.id,
      name: member.name,
      color: member.color,
      initials: member.initials || initialsOf(member.name),
      total: assigned.length,
      open: assigned.length - done,
      completed: done,
      overdue: assigned.filter(({ card }) => cardIsOverdue(board, card, now)).length,
    };
  });
  const unassigned = active.filter(({ card }) => card.members.length === 0);
  if (unassigned.length > 0) {
    const done = unassigned.filter(({ card }) => isCardCompleted(board, card)).length;
    members.push({
      memberId: null,
      name: 'Unassigned',
      color: '#A8ADA6',
      initials: '—',
      total: unassigned.length,
      open: unassigned.length - done,
      completed: done,
      overdue: unassigned.filter(({ card }) => cardIsOverdue(board, card, now)).length,
    });
  }

  const priorities: CountSlice[] = PRIORITY_ORDER.map((priority) => ({
    key: priority,
    label: PRIORITY_LABELS[priority],
    count: active.filter(({ card }) => card.priority === priority).length,
    color: PRIORITY_COLORS[priority],
  }));

  const labels: CountSlice[] = board.labels
    .map((label) => ({
      key: label.id,
      label: label.name,
      count: active.filter(({ card }) => card.labels.includes(label.id)).length,
      color: label.color,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const noLabel = active.filter(({ card }) => card.labels.length === 0).length;
  if (noLabel > 0) {
    labels.push({ key: '__none', label: 'No label', count: noLabel, color: '#B9BDB8' });
  }

  const customFields: CustomFieldBreakdown[] = board.customFields.map((field) => {
    const counts = new Map<string, number>();
    let empty = 0;
    for (const { card } of active) {
      const value = card.customFields[field.id];
      if (!hasCustomFieldValue(value)) {
        empty += 1;
        continue;
      }
      let display: string;
      if (field.type === 'checkbox') display = value === true ? 'Yes' : 'No';
      else display = String(value).trim() || 'Empty';
      counts.set(display, (counts.get(display) ?? 0) + 1);
    }
    const values = Array.from(counts.entries())
      .map(([label, count]) => ({ key: `${field.id}:${label}`, label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    return { fieldId: field.id, name: field.name, type: field.type, values, empty };
  });

  const recentActivity = [...board.activity].reverse().slice(0, 8);

  return { stats, lists, members, priorities, labels, customFields, recentActivity };
}

/** Plain-text summary for screen readers and chart alternatives. */
export function dashboardSummary(data: DashboardData): string {
  const { stats } = data;
  return `${stats.total} cards: ${stats.open} open, ${stats.completed} completed (${stats.completionPercent}%), ${stats.overdue} overdue, ${stats.dueThisWeek} due in the next 7 days.`;
}
