import type { Board } from '../types';
import { markdownToPlainText } from './markdown';

export function csvEscape(value: string): string {
  const text = value ?? '';
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export const CSV_HEADERS = [
  'Title',
  'List',
  'Labels',
  'Members',
  'Start date',
  'Due date',
  'Due done',
  'Description',
  'Checklists',
  'Attachments',
  'Archived',
  'Created',
] as const;

/** Exports every card on one board (including archived items) as CSV text. */
export function boardToCsv(board: Board): string {
  const rows: string[][] = [[...CSV_HEADERS]];
  for (const list of board.lists) {
    for (const card of list.cards) {
      const labels = card.labels
        .map((id) => board.labels.find((label) => label.id === id)?.name ?? id)
        .join('; ');
      const members = card.members
        .map((id) => board.members.find((member) => member.id === id)?.name ?? id)
        .join('; ');
      const checklists = card.checklists
        .map((checklist) => {
          const items = checklist.items
            .map((item) => `${item.done ? '[x]' : '[ ]'} ${item.text}`)
            .join(' | ');
          return `${checklist.title}: ${items}`;
        })
        .join(' || ');
      const attachments = card.attachments.map((file) => file.name).join('; ');
      rows.push([
        card.title,
        list.title,
        labels,
        members,
        card.startDate ?? '',
        card.dueDate ?? '',
        card.dueDone ? 'Yes' : 'No',
        markdownToPlainText(card.description),
        checklists,
        attachments,
        card.archived || list.archived ? 'Yes' : 'No',
        card.createdAt,
      ]);
    }
  }
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}
