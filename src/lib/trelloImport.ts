import type {
  Attachment,
  BackgroundId,
  Board,
  BoardList,
  Card,
  CardComment,
  CardCover,
  Checklist,
  ChecklistItem,
  KandoState,
  LabelDef,
  Member,
  WorkspaceMember,
} from '../types';
import { formatSize } from './attachments';
import { addBoard } from './boardState';
import { toISODate } from './date';
import { makeId, normalizeTitle } from './ids';
import { makeInitials, nextMemberColor } from './labels';

/** Trello board exports above this size are rejected with a plain message. */
export const MAX_TRELLO_IMPORT_BYTES = 20 * 1024 * 1024;

export class TrelloImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrelloImportError';
  }
}

export interface TrelloLabel {
  id?: string;
  name?: string;
  color?: string | null;
}

export interface TrelloCheckItem {
  id?: string;
  name?: string;
  text?: string;
  state?: string;
  done?: boolean;
  pos?: number;
}

export interface TrelloChecklist {
  id?: string;
  idCard?: string;
  name?: string;
  title?: string;
  pos?: number;
  checkItems?: TrelloCheckItem[];
  items?: TrelloCheckItem[];
}

export interface TrelloAttachment {
  id?: string;
  name?: string;
  url?: string;
  isUpload?: boolean;
  mimeType?: string;
  bytes?: number;
  date?: string;
  previews?: Array<{ url?: string }>;
}

export interface TrelloCover {
  color?: string | null;
  idAttachment?: string | null;
  idUploadedBackground?: string | null;
  url?: string;
  imageUrl?: string;
}

export interface TrelloCard {
  id?: string;
  idList?: string;
  name?: string;
  desc?: string;
  closed?: boolean;
  pos?: number;
  due?: string | null;
  start?: string | null;
  dueComplete?: boolean;
  idLabels?: string[];
  idMembers?: string[];
  idChecklists?: string[];
  attachments?: TrelloAttachment[];
  cover?: TrelloCover | null;
  checklists?: TrelloChecklist[];
  dateLastActivity?: string;
}

export interface TrelloList {
  id?: string;
  name?: string;
  closed?: boolean;
  pos?: number;
}

export interface TrelloMember {
  id?: string;
  fullName?: string;
  username?: string;
  initials?: string;
}

export interface TrelloAction {
  id?: string;
  type?: string;
  date?: string;
  data?: {
    text?: string;
    card?: { id?: string };
  };
  memberCreator?: {
    id?: string;
    fullName?: string;
    username?: string;
  };
}

export interface TrelloBoard {
  id?: string;
  name: string;
  desc?: string;
  closed?: boolean;
  prefs?: {
    backgroundColor?: string;
    background?: string;
  };
  labels?: TrelloLabel[];
  labelNames?: Record<string, string>;
  lists: TrelloList[];
  cards: TrelloCard[];
  checklists?: TrelloChecklist[];
  members?: TrelloMember[];
  actions?: TrelloAction[];
}

export interface TrelloImportOptions {
  comments: boolean;
  attachments: boolean;
  checklists: boolean;
  members: boolean;
  archivedCards: boolean;
}

export const DEFAULT_TRELLO_IMPORT_OPTIONS: TrelloImportOptions = {
  comments: true,
  attachments: true,
  checklists: true,
  members: true,
  archivedCards: true,
};

export interface TrelloImportPreview {
  boardName: string;
  lists: number;
  cards: number;
  labels: number;
  checklists: number;
  checklistItems: number;
  members: number;
  attachments: number;
  comments: number;
  dueDates: number;
  covers: number;
  archivedCards: number;
  closedLists: number;
  skippedCards: number;
  uploadedFiles: number;
  notes: string[];
}

export interface TrelloImportStats {
  lists: number;
  cards: number;
  archivedCards: number;
  labels: number;
  checklists: number;
  comments: number;
  attachments: number;
  members: number;
}

export interface TrelloImportContext {
  existingTitles: readonly string[];
  workspaceMembers: readonly WorkspaceMember[];
  displayName: string;
  now?: Date;
}

export interface TrelloImportResult {
  board: Board;
  notes: string[];
  stats: TrelloImportStats;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validHttpUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function isoOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

function trelloDateToIsoDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return toISODate(date);
}

function capitalize(value: string): string {
  return value ? `${value.charAt(0).toUpperCase()}${value.slice(1)}` : '';
}

function sortByPos<T extends { pos?: unknown }>(items: T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aPos =
        typeof a.item.pos === 'number' && Number.isFinite(a.item.pos)
          ? a.item.pos
          : Number.MAX_SAFE_INTEGER;
      const bPos =
        typeof b.item.pos === 'number' && Number.isFinite(b.item.pos)
          ? b.item.pos
          : Number.MAX_SAFE_INTEGER;
      return aPos - bPos || a.index - b.index;
    })
    .map((entry) => entry.item);
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Trello label and cover colours mapped to the closest Kando palette colours. */
const TRELLO_COLOR_HEX: Record<string, string> = {
  green: '#2F8061',
  yellow: '#D99A1C',
  orange: '#E0653E',
  red: '#B4532A',
  purple: '#7462C9',
  blue: '#4A86C2',
  sky: '#1F8D97',
  lime: '#86A33A',
  pink: '#C55A83',
  black: '#5B6B7A',
  gray: '#8A8F8B',
  grey: '#8A8F8B',
};

const TRELLO_BOARD_BACKGROUNDS: Record<string, BackgroundId> = {
  blue: 'tide',
  orange: 'sunset',
  green: 'grove',
  red: 'rose',
  purple: 'iris',
  pink: 'rose',
  lime: 'meadow',
  sky: 'lagoon',
  grey: 'linen',
  gray: 'linen',
};

export function mapTrelloColor(color: string | null | undefined): string {
  const key = (color ?? '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/i.test(key)) return key.toUpperCase();
  return TRELLO_COLOR_HEX[key] ?? '#8A8F8B';
}

function mapTrelloBackground(board: TrelloBoard): BackgroundId {
  const prefs = isRecord(board.prefs) ? board.prefs : {};
  const raw =
    typeof prefs.backgroundColor === 'string'
      ? prefs.backgroundColor
      : typeof prefs.background === 'string'
        ? prefs.background
        : '';
  return TRELLO_BOARD_BACKGROUNDS[raw.trim().toLowerCase()] ?? 'sunset';
}

/** Converts Trello Markdown into the Markdown subset Kando renders. */
export function convertTrelloMarkdown(source: string): string {
  if (!source) return '';
  return source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      // Kando has no horizontal rule; keep a blank line instead of literal dashes.
      if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) return '';
      // Kando has no strikethrough; keep the words.
      return line.replace(/~~([^~\n]+)~~/g, '$1');
    })
    .join('\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Checks the picked file before reading it. Returns a plain error or null. */
export function validateTrelloFile(file: { name: string; size: number }): string | null {
  if (file.size === 0) {
    return `“${file.name}” is empty. Choose the JSON file from Trello's Export as JSON menu.`;
  }
  if (file.size > MAX_TRELLO_IMPORT_BYTES) {
    return `“${file.name}” is ${formatSize(file.size)}. Trello exports must be 20 MB or smaller.`;
  }
  return null;
}

/** Parses and checks the shape of a Trello board export. */
export function parseTrelloExport(text: string): TrelloBoard {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new TrelloImportError(
      "This file is not valid JSON. Choose the JSON file from Trello's Export as JSON menu.",
    );
  }
  if (
    !isRecord(raw) ||
    typeof raw.name !== 'string' ||
    !Array.isArray(raw.lists) ||
    !Array.isArray(raw.cards)
  ) {
    throw new TrelloImportError(
      "This file does not look like a Trello board export. In Trello, open the board menu, choose Export as JSON, and pick that file.",
    );
  }
  return raw as unknown as TrelloBoard;
}

export function uniqueTrelloBoardTitle(base: string, existingTitles: readonly string[]): string {
  const clean = normalizeTitle(base) || 'Imported Trello board';
  const taken = new Set(existingTitles.map((title) => normalizeTitle(title).toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  const first = `${clean} (Trello)`;
  if (!taken.has(first.toLowerCase())) return first;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${clean} (Trello ${index})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${clean} (Trello ${Date.now()})`;
}

function mapTrelloLabels(board: TrelloBoard): {
  labels: LabelDef[];
  byTrelloId: Map<string, string>;
} {
  const labels: LabelDef[] = [];
  const byTrelloId = new Map<string, string>();
  const seenIds = new Set<string>();
  const rawLabels = Array.isArray(board.labels) ? board.labels.filter(isRecord) : [];
  const labelNames = isRecord(board.labelNames) ? board.labelNames : {};

  rawLabels.forEach((raw, index) => {
    const colorKey = typeof raw.color === 'string' ? raw.color.trim().toLowerCase() : '';
    const legacyName =
      colorKey && typeof labelNames[colorKey] === 'string' ? labelNames[colorKey] : '';
    const name =
      normalizeTitle(typeof raw.name === 'string' ? raw.name : '') ||
      normalizeTitle(legacyName) ||
      capitalize(colorKey);
    if (!name && !colorKey) return;
    const trelloId = typeof raw.id === 'string' && raw.id ? raw.id : `label-${index + 1}`;
    if (seenIds.has(trelloId)) return;
    seenIds.add(trelloId);
    const id = `trello-label-${trelloId}`;
    labels.push({ id, name: name || 'Label', color: mapTrelloColor(colorKey) });
    byTrelloId.set(trelloId, id);
  });

  if (rawLabels.length === 0) {
    Object.entries(labelNames).forEach(([colorKey, rawName], index) => {
      const name = normalizeTitle(typeof rawName === 'string' ? rawName : '');
      if (!name) return;
      const trelloId = `label-${index + 1}`;
      const id = `trello-label-${trelloId}`;
      labels.push({ id, name, color: mapTrelloColor(colorKey) });
      byTrelloId.set(trelloId, id);
    });
  }

  return { labels, byTrelloId };
}

function mapTrelloMembers(
  board: TrelloBoard,
  workspaceMembers: readonly WorkspaceMember[],
  options: TrelloImportOptions,
): { members: Member[]; byTrelloId: Map<string, string> } {
  const members: Member[] = [];
  const byTrelloId = new Map<string, string>();
  if (!options.members) return { members, byTrelloId };
  const rawMembers = Array.isArray(board.members) ? board.members.filter(isRecord) : [];
  const seenTrelloIds = new Set<string>();

  rawMembers.forEach((raw, index) => {
    const name =
      normalizeTitle(typeof raw.fullName === 'string' ? raw.fullName : '') ||
      normalizeTitle(typeof raw.username === 'string' ? raw.username : '');
    if (!name) return;
    const trelloId = typeof raw.id === 'string' && raw.id ? raw.id : `member-${index + 1}`;
    if (seenTrelloIds.has(trelloId)) return;
    seenTrelloIds.add(trelloId);

    const existing = workspaceMembers.find(
      (member) => member.name.trim().toLowerCase() === name.toLowerCase(),
    );
    const member: Member = existing
      ? {
          id: existing.id,
          name: existing.name,
          color: existing.color,
          initials: existing.initials,
        }
      : {
          id: `trello-member-${trelloId}`,
          name,
          color: nextMemberColor(workspaceMembers.length + members.length),
          initials:
            normalizeTitle(typeof raw.initials === 'string' ? raw.initials : '') ||
            makeInitials(name),
        };
    const alreadyOnBoard = members.find((entry) => entry.id === member.id);
    if (alreadyOnBoard) {
      byTrelloId.set(trelloId, alreadyOnBoard.id);
      return;
    }
    members.push(member);
    byTrelloId.set(trelloId, member.id);
  });

  return { members, byTrelloId };
}

function mapTrelloCover(card: TrelloCard, attachments: TrelloAttachment[]): CardCover | null {
  const cover = isRecord(card.cover) ? card.cover : null;
  if (!cover) return null;
  const byId = new Map<string, TrelloAttachment>();
  for (const attachment of attachments) {
    if (isRecord(attachment) && typeof attachment.id === 'string') {
      byId.set(attachment.id, attachment);
    }
  }
  const findImage = (id: unknown): string | null => {
    if (typeof id !== 'string' || !id) return null;
    const attachment = byId.get(id);
    if (!attachment) return null;
    const direct = validHttpUrl(attachment.url);
    if (direct) return direct;
    if (Array.isArray(attachment.previews)) {
      for (const preview of attachment.previews) {
        if (isRecord(preview)) {
          const url = validHttpUrl(preview.url);
          if (url) return url;
        }
      }
    }
    return null;
  };
  const image =
    findImage(cover.idAttachment) ??
    findImage(cover.idUploadedBackground) ??
    validHttpUrl(cover.url) ??
    validHttpUrl(cover.imageUrl);
  if (image) return { type: 'image', value: image };
  if (typeof cover.color === 'string' && cover.color.trim()) {
    return { type: 'color', value: mapTrelloColor(cover.color) };
  }
  return null;
}

function mapTrelloAttachments(
  card: TrelloCard,
  cardDate: string,
  options: TrelloImportOptions,
): { attachments: Attachment[]; uploaded: number } {
  const attachments: Attachment[] = [];
  let uploaded = 0;
  const raw = Array.isArray(card.attachments) ? card.attachments.filter(isRecord) : [];
  raw.forEach((attachment) => {
    if (attachment.isUpload === true) {
      uploaded += 1;
      return;
    }
    if (!options.attachments) return;
    const url = validHttpUrl(attachment.url);
    if (!url) return;
    const name = normalizeTitle(typeof attachment.name === 'string' ? attachment.name : '') || url;
    const id =
      typeof attachment.id === 'string' && attachment.id
        ? `trello-attachment-${attachment.id}`
        : makeId('attachment');
    attachments.push({
      id,
      name,
      mime:
        typeof attachment.mimeType === 'string' && attachment.mimeType.trim()
          ? attachment.mimeType.trim()
          : 'text/uri-list',
      size: 0,
      dataUrl: url,
      url,
      createdAt: isoOr(attachment.date, cardDate),
    });
  });
  return { attachments, uploaded };
}

function mapTrelloChecklists(
  card: TrelloCard,
  boardChecklists: TrelloChecklist[],
  options: TrelloImportOptions,
): Checklist[] {
  if (!options.checklists) return [];
  const own = boardChecklists.filter((checklist) => checklist.idCard === card.id);
  const cardLevel = Array.isArray(card.checklists) ? card.checklists.filter(isRecord) : [];
  return sortByPos([...own, ...cardLevel]).map((checklist, index) => {
    const rawItems = Array.isArray(checklist.checkItems)
      ? checklist.checkItems
      : Array.isArray(checklist.items)
        ? checklist.items
        : [];
    const items: ChecklistItem[] = sortByPos(rawItems.filter(isRecord))
      .map((item) => {
        const text =
          normalizeTitle(typeof item.name === 'string' ? item.name : '') ||
          normalizeTitle(typeof item.text === 'string' ? item.text : '');
        if (!text) return null;
        const itemId =
          typeof item.id === 'string' && item.id ? `trello-item-${item.id}` : makeId('item');
        return {
          id: itemId,
          text,
          done: item.state === 'complete' || item.done === true,
        };
      })
      .filter((item): item is ChecklistItem => Boolean(item));
    const title =
      normalizeTitle(typeof checklist.name === 'string' ? checklist.name : '') ||
      normalizeTitle(typeof checklist.title === 'string' ? checklist.title : '') ||
      `Checklist ${index + 1}`;
    return {
      id:
        typeof checklist.id === 'string' && checklist.id
          ? `trello-checklist-${checklist.id}`
          : makeId('checklist'),
      title,
      items,
    };
  });
}

function mapTrelloComments(
  card: TrelloCard,
  actions: TrelloAction[],
  cardDate: string,
  options: TrelloImportOptions,
): CardComment[] {
  if (!options.comments) return [];
  const comments: CardComment[] = [];
  for (const action of actions) {
    if (action.type !== 'commentCard') continue;
    const data = isRecord(action.data) ? action.data : null;
    const target = data && isRecord(data.card) ? data.card : null;
    if (!target || target.id !== card.id) continue;
    const text = data && typeof data.text === 'string' ? data.text.trim() : '';
    if (!text) continue;
    const creator = isRecord(action.memberCreator) ? action.memberCreator : {};
    const author =
      normalizeTitle(typeof creator.fullName === 'string' ? creator.fullName : '') ||
      normalizeTitle(typeof creator.username === 'string' ? creator.username : '') ||
      'Trello member';
    comments.push({
      id:
        typeof action.id === 'string' && action.id
          ? `trello-comment-${action.id}`
          : makeId('comment'),
      author,
      text,
      createdAt: isoOr(action.date, cardDate),
      editedAt: null,
      reactions: {},
    });
  }
  return comments.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

interface CardBuildContext {
  now: Date;
  options: TrelloImportOptions;
  displayName: string;
  labelByTrelloId: Map<string, string>;
  memberByTrelloId: Map<string, string>;
  boardChecklists: TrelloChecklist[];
  actions: TrelloAction[];
}

function buildCard(card: TrelloCard, context: CardBuildContext): Card {
  const nowIso = context.now.toISOString();
  const cardDate = isoOr(card.dateLastActivity, nowIso);
  const title = normalizeTitle(typeof card.name === 'string' ? card.name : '') || 'Untitled card';
  const description = convertTrelloMarkdown(typeof card.desc === 'string' ? card.desc : '');
  const labelIds = (Array.isArray(card.idLabels) ? card.idLabels : [])
    .map((id) => context.labelByTrelloId.get(id))
    .filter((id): id is string => Boolean(id));
  const memberIds = context.options.members
    ? (Array.isArray(card.idMembers) ? card.idMembers : [])
        .map((id) => context.memberByTrelloId.get(id))
        .filter((id): id is string => Boolean(id))
    : [];
  const rawAttachments = Array.isArray(card.attachments) ? card.attachments : [];
  const { attachments } = mapTrelloAttachments(card, cardDate, context.options);
  const checklists = mapTrelloChecklists(card, context.boardChecklists, context.options);
  const comments = mapTrelloComments(card, context.actions, cardDate, context.options);
  const cover = mapTrelloCover(card, rawAttachments);
  const archived = card.closed === true;
  const id =
    typeof card.id === 'string' && card.id ? `trello-card-${card.id}` : makeId('card');

  return {
    id,
    title,
    description,
    labels: Array.from(new Set(labelIds)),
    members: Array.from(new Set(memberIds)),
    startDate: trelloDateToIsoDate(card.start),
    dueDate: trelloDateToIsoDate(card.due),
    dueDone: Boolean(card.dueComplete),
    priority: 'none',
    customFields: {},
    recurrence: { frequency: 'none', endDate: null },
    links: [],
    parentId: null,
    subtaskDone: false,
    votes: [],
    watchers: [],
    time: { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
    checklists,
    comments,
    attachments,
    cover,
    activity: [
      {
        id: makeId('activity'),
        type: 'created',
        message: 'created this card',
        author: context.displayName,
        createdAt: cardDate,
      },
    ],
    history: [],
    archived,
    archivedAt: archived ? cardDate : null,
    createdAt: cardDate,
    updatedAt: cardDate,
  };
}

function countClosedLists(board: TrelloBoard): number {
  return (Array.isArray(board.lists) ? board.lists : []).filter(
    (list) => isRecord(list) && list.closed === true,
  ).length;
}

function openListIdSet(board: TrelloBoard): Set<string> {
  const ids = new Set<string>();
  for (const list of Array.isArray(board.lists) ? board.lists : []) {
    if (isRecord(list) && list.closed !== true && typeof list.id === 'string' && list.id) {
      ids.add(list.id);
    }
  }
  return ids;
}

function buildNotes(board: TrelloBoard, options: TrelloImportOptions): string[] {
  const notes: string[] = [];
  const closedLists = countClosedLists(board);
  if (closedLists > 0) {
    notes.push(
      `${closedLists} closed ${closedLists === 1 ? 'list' : 'lists'} will be skipped.`,
    );
  }
  const openIds = openListIdSet(board);
  const cards = Array.isArray(board.cards) ? board.cards.filter(isRecord) : [];
  const skippedCards = cards.filter(
    (card) => typeof card.idList !== 'string' || !openIds.has(card.idList),
  ).length;
  if (skippedCards > 0) {
    notes.push(
      `${skippedCards} ${skippedCards === 1 ? 'card' : 'cards'} in closed or missing lists will be skipped.`,
    );
  }
  const openCards = cards.filter(
    (card) => typeof card.idList === 'string' && openIds.has(card.idList) && card.closed !== true,
  );
  const archivedCards = cards.filter(
    (card) => typeof card.idList === 'string' && openIds.has(card.idList) && card.closed === true,
  ).length;
  if (archivedCards > 0) {
    notes.push(
      options.archivedCards
        ? `${archivedCards} archived ${archivedCards === 1 ? 'card' : 'cards'} will be kept in the board archive.`
        : `${archivedCards} archived ${archivedCards === 1 ? 'card' : 'cards'} will be skipped.`,
    );
  }
  let uploadedFiles = 0;
  for (const card of openCards) {
    const attachments = Array.isArray(card.attachments) ? card.attachments : [];
    uploadedFiles += attachments.filter(
      (attachment) => isRecord(attachment) && attachment.isUpload === true,
    ).length;
  }
  if (uploadedFiles > 0) {
    notes.push(
      `${uploadedFiles} uploaded ${uploadedFiles === 1 ? 'file' : 'files'} will not be downloaded. Link attachments are kept.`,
    );
  }
  if (!options.attachments) notes.push('Link attachments will not be imported.');
  if (!options.comments) notes.push('Comments will not be imported.');
  if (!options.checklists) notes.push('Checklists will not be imported.');
  if (!options.members) notes.push('Members will not be imported.');
  if (openIds.size === 0) notes.push('This board has no open lists to import.');
  else if (openCards.length === 0) notes.push('This board has no open cards to import.');
  return notes;
}

/** Counts what an import will bring in, before anything is created. */
export function previewTrelloImport(board: TrelloBoard): TrelloImportPreview {
  const openIds = openListIdSet(board);
  const cards = Array.isArray(board.cards) ? board.cards.filter(isRecord) : [];
  const cardsInOpenLists = cards.filter(
    (card) => typeof card.idList === 'string' && openIds.has(card.idList),
  );
  const openCards = cardsInOpenLists.filter((card) => card.closed !== true);
  const archivedCards = cardsInOpenLists.length - openCards.length;
  const skippedCards = cards.length - cardsInOpenLists.length;
  const openCardIds = new Set(
    openCards.map((card) => card.id).filter((id): id is string => typeof id === 'string'),
  );
  const boardChecklists = Array.isArray(board.checklists)
    ? board.checklists.filter(isRecord)
    : [];
  const checklists = boardChecklists.filter(
    (checklist) => typeof checklist.idCard === 'string' && openCardIds.has(checklist.idCard),
  );
  const checklistItems = checklists.reduce(
    (sum, checklist) =>
      sum +
      (Array.isArray(checklist.checkItems)
        ? checklist.checkItems.length
        : Array.isArray(checklist.items)
          ? checklist.items.length
          : 0),
    0,
  );
  let attachments = 0;
  let uploadedFiles = 0;
  let dueDates = 0;
  let covers = 0;
  for (const card of openCards) {
    const rawAttachments = Array.isArray(card.attachments) ? card.attachments : [];
    for (const attachment of rawAttachments) {
      if (!isRecord(attachment)) continue;
      if (attachment.isUpload === true) uploadedFiles += 1;
      else if (validHttpUrl(attachment.url)) attachments += 1;
    }
    if (trelloDateToIsoDate(card.due)) dueDates += 1;
    if (mapTrelloCover(card as TrelloCard, rawAttachments as TrelloAttachment[])) covers += 1;
  }
  const actions = Array.isArray(board.actions) ? board.actions.filter(isRecord) : [];
  const comments = actions.filter((action) => {
    if (action.type !== 'commentCard') return false;
    const data = isRecord(action.data) ? action.data : null;
    const target = data && isRecord(data.card) ? data.card : null;
    return Boolean(
      target &&
        typeof target.id === 'string' &&
        openCardIds.has(target.id) &&
        data &&
        typeof data.text === 'string' &&
        data.text.trim(),
    );
  }).length;
  const labels = mapTrelloLabels(board).labels.length;
  const members = mapTrelloMembers(board, [], DEFAULT_TRELLO_IMPORT_OPTIONS).members.length;

  return {
    boardName: normalizeTitle(board.name) || 'Imported Trello board',
    lists: openIds.size,
    cards: openCards.length,
    labels,
    checklists: checklists.length,
    checklistItems,
    members,
    attachments,
    comments,
    dueDates,
    covers,
    archivedCards,
    closedLists: countClosedLists(board),
    skippedCards,
    uploadedFiles,
    notes: buildNotes(board, DEFAULT_TRELLO_IMPORT_OPTIONS),
  };
}

/**
 * Builds a normal Kando board from a Trello export. Yields to the browser
 * every 20 cards so large boards keep the UI responsive.
 */
export async function buildTrelloBoard(
  raw: TrelloBoard,
  options: TrelloImportOptions,
  context: TrelloImportContext,
  onProgress?: (done: number, total: number) => void,
): Promise<TrelloImportResult> {
  const now = context.now ?? new Date();
  const nowIso = now.toISOString();
  const displayName = normalizeTitle(context.displayName) || 'You';
  const boardName = normalizeTitle(raw.name) || 'Imported Trello board';
  const title = uniqueTrelloBoardTitle(boardName, context.existingTitles);
  const { labels, byTrelloId: labelByTrelloId } = mapTrelloLabels(raw);
  const { members, byTrelloId: memberByTrelloId } = mapTrelloMembers(
    raw,
    context.workspaceMembers,
    options,
  );

  const rawLists = sortByPos(
    (Array.isArray(raw.lists) ? raw.lists : []).filter(isRecord),
  ) as TrelloList[];
  const openLists = rawLists.filter((list) => list.closed !== true);
  const openIds = openListIdSet(raw);
  const rawCards = sortByPos(
    (Array.isArray(raw.cards) ? raw.cards : []).filter(isRecord),
  ) as TrelloCard[];
  const cardsByList = new Map<string, TrelloCard[]>();
  for (const card of rawCards) {
    if (typeof card.idList !== 'string' || !openIds.has(card.idList)) continue;
    if (card.closed === true && !options.archivedCards) continue;
    const bucket = cardsByList.get(card.idList) ?? [];
    bucket.push(card);
    cardsByList.set(card.idList, bucket);
  }
  const totalCards = Array.from(cardsByList.values()).reduce(
    (sum, list) => sum + list.length,
    0,
  );
  const boardChecklists = (Array.isArray(raw.checklists) ? raw.checklists : []).filter(
    isRecord,
  ) as TrelloChecklist[];
  const actions = (Array.isArray(raw.actions) ? raw.actions : []).filter(
    isRecord,
  ) as TrelloAction[];
  const buildContext: CardBuildContext = {
    now,
    options,
    displayName,
    labelByTrelloId,
    memberByTrelloId,
    boardChecklists,
    actions,
  };

  onProgress?.(0, totalCards);
  let done = 0;
  const lists: BoardList[] = [];
  for (const rawList of openLists) {
    const listId =
      typeof rawList.id === 'string' && rawList.id ? `trello-list-${rawList.id}` : makeId('list');
    const listTitle =
      normalizeTitle(typeof rawList.name === 'string' ? rawList.name : '') || 'Untitled list';
    const listCards: Card[] = [];
    for (const rawCard of cardsByList.get(rawList.id as string) ?? []) {
      listCards.push(buildCard(rawCard, buildContext));
      done += 1;
      if (done % 20 === 0) {
        onProgress?.(done, totalCards);
        await yieldToMain();
      }
    }
    lists.push({
      id: listId,
      title: listTitle,
      description: '',
      wipLimit: null,
      collapsed: false,
      isDoneList: /^(done|completed?|finished)$/i.test(listTitle),
      sort: null,
      cards: listCards,
      archived: false,
      archivedAt: null,
    });
  }
  if (done !== totalCards) onProgress?.(totalCards, totalCards);

  const description = normalizeTitle(typeof raw.desc === 'string' ? raw.desc : '').slice(0, 200);
  const board: Board = {
    id: makeId('board'),
    workspaceId: '',
    collectionId: null,
    title,
    description,
    visibility: 'workspace',
    background: mapTrelloBackground(raw),
    starred: false,
    labels,
    members,
    permissions: { roles: {} },
    customFields: [],
    cardTemplates: [],
    savedFilters: [],
    automation: { rules: [], log: [], scheduled: {}, fired: {} },
    importedFrom: 'trello',
    activity: [
      {
        id: makeId('activity'),
        type: 'board-created',
        message: 'created this board',
        author: displayName,
        createdAt: nowIso,
      },
      {
        id: makeId('activity'),
        type: 'board-imported',
        message: 'imported this board from Trello',
        author: displayName,
        createdAt: nowIso,
      },
    ],
    lists,
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const allCards = lists.flatMap((list) => list.cards);
  const stats: TrelloImportStats = {
    lists: lists.length,
    cards: allCards.filter((card) => !card.archived).length,
    archivedCards: allCards.filter((card) => card.archived).length,
    labels: labels.length,
    checklists: allCards.reduce((sum, card) => sum + card.checklists.length, 0),
    comments: allCards.reduce((sum, card) => sum + card.comments.length, 0),
    attachments: allCards.reduce((sum, card) => sum + card.attachments.length, 0),
    members: members.length,
  };

  return { board, notes: buildNotes(raw, options), stats };
}

/** Builds the board and adds it to the active workspace in one step. */
export async function importTrelloBoard(
  state: KandoState,
  raw: TrelloBoard,
  options: TrelloImportOptions = DEFAULT_TRELLO_IMPORT_OPTIONS,
  now: Date = new Date(),
  onProgress?: (done: number, total: number) => void,
): Promise<{ state: KandoState; board: Board; notes: string[]; stats: TrelloImportStats }> {
  const workspace =
    state.workspaces.find((entry) => entry.id === state.activeWorkspaceId) ?? state.workspaces[0];
  const result = await buildTrelloBoard(
    raw,
    options,
    {
      existingTitles: state.boards
        .filter((board) => board.workspaceId === workspace?.id)
        .map((board) => board.title),
      workspaceMembers: workspace?.members ?? [],
      displayName: state.settings.displayName,
      now,
    },
    onProgress,
  );
  const nextState = addBoard(state, result.board);
  return { state: nextState, ...result };
}
