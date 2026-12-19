/**
 * CSV card import: parser, Jira/Asana/Linear column auto-detection, field
 * mapper, validation with a row-level error report, and a converter to the
 * Trello import shape so the existing board builder does the heavy lifting.
 * The Trello import module itself is not changed.
 */
import type { TrelloBoard, TrelloCard, TrelloLabel, TrelloList, TrelloMember } from './trelloImport';

export type CsvField = 'title' | 'description' | 'list' | 'labels' | 'dueDate' | 'assigneeEmail';

export const CSV_FIELDS: CsvField[] = [
  'title',
  'description',
  'list',
  'labels',
  'dueDate',
  'assigneeEmail',
];

export const CSV_FIELD_LABELS: Record<CsvField, string> = {
  title: 'Title',
  description: 'Description',
  list: 'List',
  labels: 'Labels',
  dueDate: 'Due date',
  assigneeEmail: 'Assignee email',
};

export type CsvMapping = Record<CsvField, number>;

export interface CsvCard {
  row: number;
  title: string;
  description: string;
  list: string;
  labels: string[];
  dueDate: string | null;
  assigneeEmail: string;
}

export interface CsvRowError {
  row: number;
  column?: string;
  message: string;
}

export interface CsvParseResult {
  headers: string[];
  mapping: CsvMapping;
  cards: CsvCard[];
  errors: CsvRowError[];
  totalRows: number;
}

/** RFC 4180 CSV parser: quoted fields, escaped quotes, embedded newlines, CRLF and a BOM. */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      if (ch === '\r' && input[i + 1] === '\n') i += 2;
      else i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

function normalizeHeader(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_\-/]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim();
}

// Header candidates per field. Earlier entries win. Covers common Jira,
// Asana and Linear CSV exports (and plain Kando-ish headers).
const HEADER_CANDIDATES: Record<CsvField, string[]> = {
  title: ['title', 'summary', 'name', 'issue summary', 'card title', 'card'],
  description: ['description', 'notes', 'details', 'issue description', 'desc'],
  list: ['list', 'status', 'section column', 'section', 'column', 'state', 'workflow state', 'stage'],
  labels: ['labels', 'label', 'tags', 'tag', 'label names'],
  dueDate: ['due date', 'due', 'duedate', 'deadline', 'target date', 'due date utc'],
  assigneeEmail: [
    'assignee email',
    'assignee email address',
    'assignee e-mail',
    'assignee',
    'owner email',
    'owner',
    'assignee email addr',
  ],
};

export function detectCsvMapping(headers: string[]): CsvMapping {
  const normalized = headers.map(normalizeHeader);
  const used = new Set<number>();
  const mapping = {} as CsvMapping;
  for (const field of CSV_FIELDS) {
    mapping[field] = -1;
    for (const candidate of HEADER_CANDIDATES[field]) {
      const index = normalized.findIndex((header, i) => !used.has(i) && header === candidate);
      if (index >= 0) {
        mapping[field] = index;
        used.add(index);
        break;
      }
    }
  }
  return mapping;
}

const DATE_PATTERNS: Array<{ re: RegExp; toIso: (m: RegExpMatchArray) => string | null }> = [
  { re: /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/, toIso: (m) => validDate(Number(m[1]), Number(m[2]), Number(m[3])) },
  { re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, toIso: (m) => validDate(Number(m[1]), Number(m[2]), Number(m[3])) },
  { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, toIso: (m) => validDate(Number(m[3]), Number(m[1]), Number(m[2])) },
];

function validDate(year: number, month: number, day: number): string | null {
  if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Parses the due date formats found in Jira, Asana and Linear exports. Returns YYYY-MM-DD or null when invalid. */
export function normalizeCsvDate(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  for (const pattern of DATE_PATTERNS) {
    const match = value.match(pattern.re);
    if (match) return pattern.toIso(match);
  }
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function splitLabels(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[;,]/)) {
    const label = part.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

function cell(cells: string[], index: number): string {
  if (index < 0 || index >= cells.length) return '';
  return (cells[index] ?? '').trim();
}

/**
 * Applies a mapping to the parsed CSV rows and validates every card. Row
 * numbers are 1-based CSV lines including the header, so the error report
 * points at the exact row in the spreadsheet.
 */
export function parseCsvCards(text: string, mapping: CsvMapping, defaultList = 'Imported'): CsvParseResult {
  const rows = parseCsv(text);
  if (rows.length === 0) {
    return { headers: [], mapping, cards: [], errors: [{ row: 1, message: 'The file is empty.' }], totalRows: 0 };
  }
  const headers = rows[0].map((h) => h.trim());
  const cards: CsvCard[] = [];
  const errors: CsvRowError[] = [];
  const dataRows = rows.slice(1);
  if (mapping.title < 0 || mapping.title >= headers.length || headers[mapping.title] === '') {
    if (dataRows.length === 0 || mapping.title < 0 || mapping.title >= headers.length) {
      errors.push({ row: 1, column: 'title', message: 'Choose which column holds the card title.' });
      return { headers, mapping, cards, errors, totalRows: dataRows.length };
    }
  }
  dataRows.forEach((cells, index) => {
    const row = index + 2;
    const title = cell(cells, mapping.title);
    const rowErrors: CsvRowError[] = [];
    if (!title && mapping.title >= 0) {
      rowErrors.push({ row, column: 'title', message: 'The title is empty.' });
    } else if (title.length > 200) {
      rowErrors.push({ row, column: 'title', message: 'The title is longer than 200 characters.' });
    }
    const dueRaw = cell(cells, mapping.dueDate);
    let dueDate: string | null = null;
    if (dueRaw) {
      dueDate = normalizeCsvDate(dueRaw);
      if (!dueDate) {
        rowErrors.push({
          row,
          column: 'dueDate',
          message: `“${dueRaw}” is not a date. Use YYYY-MM-DD or M/D/YYYY.`,
        });
      }
    }
    const email = cell(cells, mapping.assigneeEmail);
    if (email && !isValidEmail(email)) {
      rowErrors.push({ row, column: 'assigneeEmail', message: `“${email}” is not an email address.` });
    }
    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      return;
    }
    cards.push({
      row,
      title,
      description: cell(cells, mapping.description),
      list: cell(cells, mapping.list) || defaultList,
      labels: splitLabels(cell(cells, mapping.labels)),
      dueDate,
      assigneeEmail: email,
    });
  });
  return { headers, mapping, cards, errors, totalRows: dataRows.length };
}

/** Summarises a parsed CSV for the preview step. */
export function csvPreviewSummary(result: CsvParseResult): {
  rows: number;
  cards: number;
  errors: number;
  lists: string[];
  labels: number;
  dueDates: number;
  assignees: number;
} {
  const lists: string[] = [];
  const labels = new Set<string>();
  const assignees = new Set<string>();
  let dueDates = 0;
  for (const card of result.cards) {
    if (!lists.includes(card.list)) lists.push(card.list);
    for (const label of card.labels) labels.add(label.toLowerCase());
    if (card.assigneeEmail) assignees.add(card.assigneeEmail.toLowerCase());
    if (card.dueDate) dueDates += 1;
  }
  return {
    rows: result.totalRows,
    cards: result.cards.length,
    errors: result.errors.length,
    lists,
    labels: labels.size,
    dueDates,
    assignees: assignees.size,
  };
}

/**
 * Converts valid CSV cards to the Trello import board shape so the existing
 * board builder creates the board, lists, labels, members and due dates.
 */
export function csvToTrelloBoard(cards: CsvCard[], boardName: string): TrelloBoard {
  const lists: TrelloList[] = [];
  const listIds = new Map<string, string>();
  const labels: TrelloLabel[] = [];
  const labelIds = new Map<string, string>();
  const members: TrelloMember[] = [];
  const memberIds = new Map<string, string>();
  const trelloCards: TrelloCard[] = [];

  cards.forEach((card, index) => {
    let listId = listIds.get(card.list);
    if (!listId) {
      listId = `csv-list-${lists.length + 1}`;
      listIds.set(card.list, listId);
      lists.push({ id: listId, name: card.list, closed: false, pos: lists.length + 1 });
    }
    const cardLabelIds: string[] = [];
    for (const label of card.labels) {
      const key = label.toLowerCase();
      let labelId = labelIds.get(key);
      if (!labelId) {
        labelId = `csv-label-${labels.length + 1}`;
        labelIds.set(key, labelId);
        labels.push({ id: labelId, name: label, color: null });
      }
      cardLabelIds.push(labelId);
    }
    const cardMemberIds: string[] = [];
    if (card.assigneeEmail) {
      const key = card.assigneeEmail.toLowerCase();
      let memberId = memberIds.get(key);
      if (!memberId) {
        memberId = `csv-member-${members.length + 1}`;
        memberIds.set(key, memberId);
        members.push({ id: memberId, fullName: card.assigneeEmail, username: card.assigneeEmail });
      }
      cardMemberIds.push(memberId);
    }
    trelloCards.push({
      id: `csv-card-${index + 1}`,
      idList: listId,
      name: card.title,
      desc: card.description,
      closed: false,
      pos: index + 1,
      due: card.dueDate ? `${card.dueDate}T12:00:00.000Z` : null,
      dueComplete: false,
      idLabels: cardLabelIds,
      idMembers: cardMemberIds,
    });
  });

  return {
    id: 'csv-import',
    name: boardName.trim() || 'Imported from CSV',
    desc: '',
    closed: false,
    labels,
    lists,
    cards: trelloCards,
    checklists: [],
    members,
    actions: [],
  };
}
