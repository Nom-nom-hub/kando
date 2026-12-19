import { describe, expect, it } from 'vitest';
import {
  csvPreviewSummary,
  csvToTrelloBoard,
  detectCsvMapping,
  normalizeCsvDate,
  parseCsv,
  parseCsvCards,
} from './csvImport';

describe('CSV parser', () => {
  it('handles quotes, escaped quotes, embedded newlines and CRLF', () => {
    const rows = parseCsv('\uFEFFTitle,Description\r\n"Hello, world","Line one\nLine ""two"""\r\nPlain,Text\r\n');
    expect(rows).toEqual([
      ['Title', 'Description'],
      ['Hello, world', 'Line one\nLine "two"'],
      ['Plain', 'Text'],
    ]);
  });

  it('skips blank lines', () => {
    expect(parseCsv('a,b\n\n,\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('CSV column auto-detection', () => {
  it('detects Jira export headers', () => {
    const mapping = detectCsvMapping(['Issue key', 'Summary', 'Description', 'Status', 'Labels', 'Due Date', 'Assignee']);
    expect(mapping.title).toBe(1);
    expect(mapping.description).toBe(2);
    expect(mapping.list).toBe(3);
    expect(mapping.labels).toBe(4);
    expect(mapping.dueDate).toBe(5);
    expect(mapping.assigneeEmail).toBe(6);
  });

  it('detects Asana export headers', () => {
    const mapping = detectCsvMapping(['Name', 'Notes', 'Section/Column', 'Tags', 'Due Date', 'Assignee Email']);
    expect(mapping.title).toBe(0);
    expect(mapping.description).toBe(1);
    expect(mapping.list).toBe(2);
    expect(mapping.labels).toBe(3);
    expect(mapping.dueDate).toBe(4);
    expect(mapping.assigneeEmail).toBe(5);
  });

  it('detects Linear export headers', () => {
    const mapping = detectCsvMapping(['Identifier', 'Title', 'Description', 'Status', 'Labels', 'Due Date', 'Assignee']);
    expect(mapping.title).toBe(1);
    expect(mapping.description).toBe(2);
    expect(mapping.list).toBe(3);
    expect(mapping.labels).toBe(4);
    expect(mapping.dueDate).toBe(5);
    expect(mapping.assigneeEmail).toBe(6);
  });

  it('leaves unknown headers unmapped', () => {
    const mapping = detectCsvMapping(['Alpha', 'Beta']);
    expect(Object.values(mapping).every((v) => v === -1)).toBe(true);
  });
});

describe('CSV dates', () => {
  it('normalises the common export formats', () => {
    expect(normalizeCsvDate('2026-12-18')).toBe('2026-12-18');
    expect(normalizeCsvDate('2026-12-18T09:30:00Z')).toBe('2026-12-18');
    expect(normalizeCsvDate('12/18/2026')).toBe('2026-12-18');
    expect(normalizeCsvDate('2026/1/5')).toBe('2026-01-05');
    expect(normalizeCsvDate('2026-02-30')).toBeNull();
    expect(normalizeCsvDate('next week')).toBeNull();
  });
});

describe('CSV card validation and preview', () => {
  const csv = [
    'Summary,Description,Status,Labels,Due Date,Assignee',
    'Fix login,Users cannot log in,To do,"bug, urgent",2026-12-18,ana@example.com',
    ',Missing title,To do,,,',
    'Bad date,Row with a bad due date,To do,,not-a-date,',
    'Bad email,Row with a bad email,In Progress,ops,12/20/2026,not-an-email',
    'Empty list,Goes to the default list,,bug,2026-12-21,sam@example.com',
  ].join('\n');

  it('builds cards and a row-level error report', () => {
    const mapping = detectCsvMapping(csv.split('\n')[0].split(','));
    const result = parseCsvCards(csv, mapping);
    expect(result.totalRows).toBe(5);
    expect(result.cards.map((c) => c.title)).toEqual(['Fix login', 'Empty list']);
    expect(result.cards[0]).toMatchObject({
      row: 2,
      list: 'To do',
      labels: ['bug', 'urgent'],
      dueDate: '2026-12-18',
      assigneeEmail: 'ana@example.com',
    });
    expect(result.cards[1].list).toBe('Imported');
    expect(result.errors).toEqual([
      { row: 3, column: 'title', message: 'The title is empty.' },
      { row: 4, column: 'dueDate', message: '“not-a-date” is not a date. Use YYYY-MM-DD or M/D/YYYY.' },
      { row: 5, column: 'assigneeEmail', message: '“not-an-email” is not an email address.' },
    ]);
    const summary = csvPreviewSummary(result);
    expect(summary).toMatchObject({ rows: 5, cards: 2, errors: 3, labels: 2, dueDates: 2, assignees: 2 });
    expect(summary.lists).toEqual(['To do', 'Imported']);
  });

  it('requires a title column', () => {
    const mapping = detectCsvMapping(['Foo', 'Bar']);
    const result = parseCsvCards('Foo,Bar\n1,2\n', mapping);
    expect(result.cards).toEqual([]);
    expect(result.errors[0]).toMatchObject({ row: 1, column: 'title' });
  });

  it('reports an empty file clearly', () => {
    const mapping = detectCsvMapping([]);
    const result = parseCsvCards('', mapping);
    expect(result.errors[0].message).toBe('The file is empty.');
  });
});

describe('CSV to board conversion', () => {
  it('creates lists, labels, members and due dates in order', () => {
    const board = csvToTrelloBoard(
      [
        {
          row: 2,
          title: 'First',
          description: 'Desc',
          list: 'To do',
          labels: ['bug', 'Urgent'],
          dueDate: '2026-12-18',
          assigneeEmail: 'ana@example.com',
        },
        {
          row: 3,
          title: 'Second',
          description: '',
          list: 'Done',
          labels: ['bug'],
          dueDate: null,
          assigneeEmail: 'ana@example.com',
        },
      ],
      'Support tickets',
    );
    expect(board.name).toBe('Support tickets');
    expect(board.lists.map((l) => l.name)).toEqual(['To do', 'Done']);
    expect(board.labels?.map((l) => l.name)).toEqual(['bug', 'Urgent']);
    expect(board.members?.map((m) => m.fullName)).toEqual(['ana@example.com']);
    expect(board.cards).toHaveLength(2);
    expect(board.cards[0]).toMatchObject({
      name: 'First',
      desc: 'Desc',
      due: '2026-12-18T12:00:00.000Z',
      idList: 'csv-list-1',
      idLabels: ['csv-label-1', 'csv-label-2'],
      idMembers: ['csv-member-1'],
    });
    expect(board.cards[1]).toMatchObject({ idList: 'csv-list-2', idLabels: ['csv-label-1'], due: null });
  });
});
