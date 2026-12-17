import type {
  ActivityEntry,
  Attachment,
  BackgroundId,
  Board,
  BoardList,
  BoardViewMode,
  Card,
  CardComment,
  CardCover,
  Checklist,
  ChecklistItem,
  Density,
  KandoState,
  LabelDef,
  Member,
  ThemeMode,
} from '../types';
import { BACKGROUND_BY_ID } from './backgrounds';
import { isValidISODate } from './date';
import { makeId, normalizeTitle } from './ids';
import { defaultLabels, isValidHexColor, makeInitials } from './labels';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function isoOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : fallback;
}

function normalizeLabel(raw: unknown, index: number): LabelDef | null {
  if (!isRecord(raw)) return null;
  const name = normalizeTitle(text(raw.name));
  if (!name) return null;
  const color = isValidHexColor(text(raw.color)) ? text(raw.color) : '#8A8F8B';
  return {
    id: text(raw.id) || `label-${index + 1}`,
    name,
    color,
  };
}

function normalizeMember(raw: unknown, index: number): Member | null {
  if (!isRecord(raw)) return null;
  const name = normalizeTitle(text(raw.name));
  if (!name) return null;
  const color = isValidHexColor(text(raw.color)) ? text(raw.color) : '#2F6B55';
  return {
    id: text(raw.id) || `member-${index + 1}`,
    name,
    color,
    initials: text(raw.initials) || makeInitials(name),
  };
}

function normalizeChecklistItem(raw: unknown, index: number): ChecklistItem | null {
  if (!isRecord(raw)) return null;
  const itemText = normalizeTitle(text(raw.text));
  if (!itemText) return null;
  return {
    id: text(raw.id) || `item-${index + 1}`,
    text: itemText,
    done: Boolean(raw.done),
  };
}

function normalizeChecklist(raw: unknown, index: number): Checklist | null {
  if (!isRecord(raw)) return null;
  const items = Array.isArray(raw.items)
    ? raw.items
        .map((item, itemIndex) => normalizeChecklistItem(item, itemIndex))
        .filter((item): item is ChecklistItem => Boolean(item))
    : [];
  return {
    id: text(raw.id) || `checklist-${index + 1}`,
    title: normalizeTitle(text(raw.title)) || `Checklist ${index + 1}`,
    items,
  };
}

function normalizeComment(raw: unknown, index: number, fallbackDate: string): CardComment | null {
  if (!isRecord(raw)) return null;
  const body = text(raw.text).trim();
  if (!body) return null;
  const reactions: Record<string, string[]> = {};
  if (isRecord(raw.reactions)) {
    for (const [emoji, names] of Object.entries(raw.reactions)) {
      if (Array.isArray(names)) {
        reactions[emoji] = names.filter((name): name is string => typeof name === 'string');
      }
    }
  }
  return {
    id: text(raw.id) || `comment-${index + 1}`,
    author: normalizeTitle(text(raw.author)) || 'You',
    text: body,
    createdAt: isoOr(raw.createdAt, fallbackDate),
    editedAt: typeof raw.editedAt === 'string' ? isoOr(raw.editedAt, fallbackDate) : null,
    reactions,
  };
}

function normalizeAttachment(raw: unknown, index: number, fallbackDate: string): Attachment | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name).trim();
  const dataUrl = text(raw.dataUrl);
  if (!name || !dataUrl) return null;
  return {
    id: text(raw.id) || `attachment-${index + 1}`,
    name,
    mime: text(raw.mime) || 'application/octet-stream',
    size: typeof raw.size === 'number' && raw.size >= 0 ? raw.size : 0,
    dataUrl,
    createdAt: isoOr(raw.createdAt, fallbackDate),
  };
}

function normalizeCover(raw: unknown): CardCover | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  const value = text(raw.value);
  if ((type === 'color' || type === 'gradient' || type === 'image') && value) {
    return { type, value };
  }
  return null;
}

function normalizeActivity(raw: unknown, index: number, fallbackDate: string): ActivityEntry | null {
  if (!isRecord(raw)) return null;
  const message = text(raw.message).trim();
  if (!message) return null;
  return {
    id: text(raw.id) || `activity-${index + 1}`,
    type: text(raw.type) || 'edit',
    message,
    author: normalizeTitle(text(raw.author)) || 'You',
    createdAt: isoOr(raw.createdAt, fallbackDate),
  };
}

function normalizeCard(raw: unknown, now: string): Card | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = normalizeTitle(text(raw.title));
  if (!id || !title) return null;
  const createdAt = isoOr(raw.createdAt, now);
  const updatedAt = isoOr(raw.updatedAt, createdAt);

  const checklists: Checklist[] = [];
  if (Array.isArray(raw.checklists)) {
    raw.checklists.forEach((item, index) => {
      const checklist = normalizeChecklist(item, index);
      if (checklist) checklists.push(checklist);
    });
  } else if (Array.isArray(raw.checklist)) {
    // Version 1 stored one flat checklist array.
    const items = raw.checklist
      .map((item, index) => normalizeChecklistItem(item, index))
      .filter((item): item is ChecklistItem => Boolean(item));
    if (items.length > 0) {
      checklists.push({ id: makeId('checklist'), title: 'Checklist', items });
    }
  }

  const comments = Array.isArray(raw.comments)
    ? raw.comments
        .map((item, index) => normalizeComment(item, index, createdAt))
        .filter((item): item is CardComment => Boolean(item))
    : [];
  const attachments = Array.isArray(raw.attachments)
    ? raw.attachments
        .map((item, index) => normalizeAttachment(item, index, createdAt))
        .filter((item): item is Attachment => Boolean(item))
    : [];
  const activity = Array.isArray(raw.activity)
    ? raw.activity
        .map((item, index) => normalizeActivity(item, index, createdAt))
        .filter((item): item is ActivityEntry => Boolean(item))
    : [];
  if (activity.length === 0) {
    activity.push({
      id: makeId('activity'),
      type: 'created',
      message: 'created this card',
      author: 'You',
      createdAt,
    });
  }

  return {
    id,
    title,
    description: text(raw.description),
    labels: Array.isArray(raw.labels)
      ? Array.from(new Set(raw.labels.filter((label): label is string => typeof label === 'string')))
      : [],
    members: Array.isArray(raw.members)
      ? Array.from(new Set(raw.members.filter((member): member is string => typeof member === 'string')))
      : [],
    startDate: isValidISODate(raw.startDate) ? raw.startDate : null,
    dueDate: isValidISODate(raw.dueDate) ? raw.dueDate : null,
    dueDone: Boolean(raw.dueDone),
    checklists,
    comments,
    attachments,
    cover: normalizeCover(raw.cover),
    activity,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, createdAt) : null,
    createdAt,
    updatedAt,
  };
}

function normalizeList(raw: unknown, now: string): BoardList | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = normalizeTitle(text(raw.title));
  if (!id || !title) return null;
  const cards = Array.isArray(raw.cards)
    ? raw.cards
        .map((card) => normalizeCard(card, now))
        .filter((card): card is Card => Boolean(card))
    : [];
  return {
    id,
    title,
    cards,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, now) : null,
  };
}

const VIEW_MODES: BoardViewMode[] = ['board', 'list', 'calendar', 'archive'];

function normalizeBoard(raw: unknown, now: string): Board | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = normalizeTitle(text(raw.title));
  if (!id || !title || !Array.isArray(raw.lists)) return null;

  const labels = Array.isArray(raw.labels)
    ? raw.labels
        .map((label, index) => normalizeLabel(label, index))
        .filter((label): label is LabelDef => Boolean(label))
    : defaultLabels();
  const members = Array.isArray(raw.members)
    ? raw.members
        .map((member, index) => normalizeMember(member, index))
        .filter((member): member is Member => Boolean(member))
    : [];
  const lists = raw.lists
    .map((list) => normalizeList(list, now))
    .filter((list): list is BoardList => Boolean(list));
  const background =
    typeof raw.background === 'string' && raw.background in BACKGROUND_BY_ID
      ? (raw.background as BackgroundId)
      : 'sunset';
  const view = VIEW_MODES.includes(raw.view as BoardViewMode)
    ? (raw.view as BoardViewMode)
    : 'board';

  return {
    id,
    title,
    description: text(raw.description),
    background,
    starred: Boolean(raw.starred),
    labels,
    members,
    lists,
    view,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, now) : null,
    createdAt: isoOr(raw.createdAt, now),
    updatedAt: isoOr(raw.updatedAt, now),
  };
}

/**
 * Converts a saved version 1 or version 2 workspace into the current shape.
 * Returns null when the value is not a usable workspace.
 */
export function migrateState(raw: unknown): KandoState | null {
  if (!isRecord(raw)) return null;
  if (raw.version !== 1 && raw.version !== 2) return null;
  if (!Array.isArray(raw.boards)) return null;
  if (!isRecord(raw.settings) || typeof raw.settings.displayName !== 'string') return null;

  const now = new Date().toISOString();
  const boards: Board[] = [];
  for (const board of raw.boards) {
    const normalized = normalizeBoard(board, now);
    if (!normalized) return null;
    boards.push(normalized);
  }

  const rawAppearance = isRecord(raw.settings.appearance) ? raw.settings.appearance : {};
  const theme: ThemeMode =
    rawAppearance.theme === 'dark' || rawAppearance.theme === 'system' || rawAppearance.theme === 'light'
      ? rawAppearance.theme
      : 'light';
  const density: Density =
    rawAppearance.density === 'compact' || rawAppearance.density === 'comfortable'
      ? rawAppearance.density
      : 'comfortable';

  return {
    version: 2,
    boards,
    settings: {
      displayName: raw.settings.displayName.trim() || 'You',
      appearance: { theme, density },
    },
    updatedAt: isoOr(raw.updatedAt, now),
  };
}

export function isValidState(value: unknown): value is KandoState {
  return migrateState(value) !== null;
}

export function createEmptyState(): KandoState {
  return {
    version: 2,
    boards: [],
    settings: { displayName: 'You', appearance: { theme: 'light', density: 'comfortable' } },
    updatedAt: new Date().toISOString(),
  };
}
