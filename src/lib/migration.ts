import type {
  ActivityEntry,
  Attachment,
  AutomationAction,
  AutomationActionType,
  AutomationCondition,
  AutomationConditionType,
  AutomationRule,
  AutomationRun,
  AutomationTrigger,
  AutomationTriggerType,
  BackgroundId,
  Board,
  BoardAutomation,
  BoardFilters,
  BoardList,
  BoardRole,
  BoardViewMode,
  BoardVisibility,
  Card,
  CardComment,
  CardCover,
  CardLink,
  CardLinkType,
  CardTemplate,
  CardVersion,
  Checklist,
  ChecklistItem,
  Collection,
  CustomField,
  CustomFieldType,
  CustomFieldValue,
  Density,
  KandoState,
  LabelDef,
  LinkPreview,
  ListSortKey,
  Member,
  Priority,
  RecurrenceFrequency,
  SavedFilter,
  ThemeMode,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';
import { BACKGROUND_BY_ID, normalizeListColor } from './backgrounds';
import { isValidISODate } from './date';
import { makeId, normalizeTitle } from './ids';
import { defaultLabels, isValidHexColor, makeInitials } from './labels';

export const DEFAULT_WORKSPACE_ID = 'workspace-default';
export const DEFAULT_WORKSPACE_NAME = 'My workspace';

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

const WORKSPACE_ROLES: WorkspaceRole[] = ['Admin', 'Member', 'Observer', 'Guest'];
const BOARD_ROLES: BoardRole[] = ['admin', 'member', 'observer', 'guest'];
const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];
const FREQUENCIES: RecurrenceFrequency[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
const FIELD_TYPES: CustomFieldType[] = ['text', 'number', 'date', 'dropdown', 'checkbox'];
const LINK_TYPES: CardLinkType[] = ['related', 'blocking', 'blocked_by'];
const SORT_KEYS: ListSortKey[] = ['due', 'priority', 'title', 'created'];
const VISIBILITIES: BoardVisibility[] = ['private', 'workspace', 'public'];

export function roleToBoardRole(role: WorkspaceRole): BoardRole {
  if (role === 'Admin') return 'admin';
  if (role === 'Observer') return 'observer';
  if (role === 'Guest') return 'guest';
  return 'member';
}

function normalizeWorkspaceMember(raw: unknown, index: number): WorkspaceMember | null {
  const base = normalizeMember(raw, index);
  if (!base || !isRecord(raw)) return null;
  const role = WORKSPACE_ROLES.includes(raw.role as WorkspaceRole)
    ? (raw.role as WorkspaceRole)
    : 'Member';
  return {
    ...base,
    email: text(raw.email).trim(),
    role,
  };
}

function normalizeCollection(raw: unknown, index: number): Collection | null {
  if (!isRecord(raw)) return null;
  const name = normalizeTitle(text(raw.name));
  if (!name) return null;
  const boardIds = Array.isArray(raw.boardIds)
    ? Array.from(new Set(raw.boardIds.filter((id): id is string => typeof id === 'string')))
    : [];
  return {
    id: text(raw.id) || `collection-${index + 1}`,
    name,
    boardIds,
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
  const rawUrl = text(raw.url).trim();
  const url = /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined;
  const dataUrl = text(raw.dataUrl) || url || '';
  if (!name || !dataUrl) return null;
  const attachment: Attachment = {
    id: text(raw.id) || `attachment-${index + 1}`,
    name,
    mime: text(raw.mime) || (url ? 'text/uri-list' : 'application/octet-stream'),
    size: typeof raw.size === 'number' && raw.size >= 0 ? raw.size : 0,
    dataUrl,
    createdAt: isoOr(raw.createdAt, fallbackDate),
  };
  if (url) attachment.url = url;
  return attachment;
}

function normalizeCover(raw: unknown): CardCover | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  const value = text(raw.value);
  if ((type === 'color' || type === 'gradient' || type === 'image') && value) {
    return { type, value };
  }
  if (type === 'video') {
    const url = text(raw.url).trim();
    if (!/^https?:\/\//i.test(url)) return null;
    const provider =
      raw.provider === 'youtube' ||
      raw.provider === 'vimeo' ||
      raw.provider === 'loom' ||
      raw.provider === 'direct'
        ? raw.provider
        : 'direct';
    const cover: CardCover = { type: 'video', value, url, provider };
    const title = text(raw.title).trim();
    if (title) cover.title = title;
    return cover;
  }
  return null;
}

function normalizeLinkPreviews(raw: unknown): Record<string, LinkPreview> {
  const result: Record<string, LinkPreview> = {};
  if (!isRecord(raw)) return result;
  for (const [url, item] of Object.entries(raw)) {
    if (!isRecord(item) || !/^https?:\/\//i.test(url)) continue;
    const provider =
      item.provider === 'youtube' ||
      item.provider === 'vimeo' ||
      item.provider === 'loom' ||
      item.provider === 'direct'
        ? item.provider
        : null;
    const embedUrl = text(item.embedUrl).trim();
    if (!provider || !/^https?:\/\//i.test(embedUrl)) continue;
    const thumbnailUrl = text(item.thumbnailUrl).trim();
    result[url] = {
      url,
      provider,
      embedUrl,
      thumbnailUrl: /^https?:\/\//i.test(thumbnailUrl) ? thumbnailUrl : '',
      title: text(item.title).trim() || 'Video',
      addedAt: isoOr(item.addedAt, new Date().toISOString()),
    };
  }
  return result;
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

function normalizeCustomFieldValue(raw: unknown, type: CustomFieldType): CustomFieldValue {
  if (type === 'checkbox') return Boolean(raw);
  if (type === 'number') {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) {
      return Number(raw);
    }
    return null;
  }
  if (type === 'date') return isValidISODate(raw) ? raw : null;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  return null;
}

function normalizeCustomFieldsRecord(
  raw: unknown,
  fields: CustomField[],
): Record<string, CustomFieldValue> {
  const result: Record<string, CustomFieldValue> = {};
  if (!isRecord(raw)) return result;
  for (const field of fields) {
    if (!(field.id in raw)) continue;
    const value = normalizeCustomFieldValue(raw[field.id], field.type);
    if (value === null || value === '') continue;
    if (field.type === 'dropdown' && !field.options.includes(String(value))) continue;
    result[field.id] = value;
  }
  return result;
}

function normalizeCustomField(raw: unknown, index: number): CustomField | null {
  if (!isRecord(raw)) return null;
  const name = normalizeTitle(text(raw.name));
  if (!name) return null;
  const type = FIELD_TYPES.includes(raw.type as CustomFieldType)
    ? (raw.type as CustomFieldType)
    : 'text';
  const options =
    type === 'dropdown' && Array.isArray(raw.options)
      ? Array.from(
          new Set(
            raw.options
              .map((option) => normalizeTitle(text(option)))
              .filter((option) => option.length > 0),
          ),
        )
      : [];
  return {
    id: text(raw.id) || `field-${index + 1}`,
    name,
    type,
    options,
  };
}

function normalizeCardTemplate(raw: unknown, index: number, fallbackDate: string): CardTemplate | null {
  if (!isRecord(raw)) return null;
  const name = normalizeTitle(text(raw.name)) || normalizeTitle(text(raw.title));
  if (!name) return null;
  const checklists = Array.isArray(raw.checklists)
    ? raw.checklists
        .map((item) => {
          if (!isRecord(item)) return null;
          const title = normalizeTitle(text(item.title)) || 'Checklist';
          const items = Array.isArray(item.items)
            ? item.items
                .map((entry) => normalizeTitle(text(entry)))
                .filter((entry) => entry.length > 0)
            : [];
          return { title, items };
        })
        .filter((item): item is { title: string; items: string[] } => Boolean(item))
    : [];
  const customFields: Record<string, CustomFieldValue> = {};
  if (isRecord(raw.customFields)) {
    for (const [key, value] of Object.entries(raw.customFields)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null
      ) {
        customFields[key] = value;
      }
    }
  }
  return {
    id: text(raw.id) || `template-${index + 1}`,
    name,
    title: normalizeTitle(text(raw.title)) || name,
    description: text(raw.description),
    labels: Array.isArray(raw.labels)
      ? Array.from(new Set(raw.labels.filter((label): label is string => typeof label === 'string')))
      : [],
    priority: PRIORITIES.includes(raw.priority as Priority) ? (raw.priority as Priority) : 'none',
    checklists,
    customFields,
    createdAt: isoOr(raw.createdAt, fallbackDate),
  };
}

function normalizeSavedFilters(raw: unknown, fallbackDate: string): SavedFilter[] {
  if (!Array.isArray(raw)) return [];
  const result: SavedFilter[] = [];
  raw.forEach((item, index) => {
    if (!isRecord(item)) return;
    const name = normalizeTitle(text(item.name));
    if (!name) return;
    result.push({
      id: text(item.id) || `filter-${index + 1}`,
      name,
      filters: normalizeFilters(item.filters),
      createdAt: isoOr(item.createdAt, fallbackDate),
    });
  });
  return result;
}

export function normalizeFilters(raw: unknown): BoardFilters {
  const source = isRecord(raw) ? raw : {};
  const labels = Array.isArray(source.labels)
    ? Array.from(new Set(source.labels.filter((id): id is string => typeof id === 'string')))
    : [];
  const members = Array.isArray(source.members)
    ? Array.from(new Set(source.members.filter((id): id is string => typeof id === 'string')))
    : [];
  const due = ['any', 'overdue', 'soon', 'none', 'week'].includes(String(source.due))
    ? (source.due as BoardFilters['due'])
    : 'any';
  const priority =
    source.priority === 'any' || PRIORITIES.includes(source.priority as Priority)
      ? (source.priority as Priority | 'any')
      : 'any';
  const custom: Record<string, string> = {};
  if (isRecord(source.custom)) {
    for (const [key, value] of Object.entries(source.custom)) {
      if (typeof value === 'string' && value.trim() !== '') custom[key] = value;
    }
  }
  return {
    labels,
    members,
    due,
    text: text(source.text),
    priority,
    custom,
  };
}

function normalizeCard(raw: unknown, now: string, fields: CustomField[]): Card | null {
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

  const links: CardLink[] = Array.isArray(raw.links)
    ? raw.links
        .map((item, index) => {
          if (!isRecord(item)) return null;
          const target = text(item.cardId);
          if (!target || !LINK_TYPES.includes(item.type as CardLinkType)) return null;
          return {
            id: text(item.id) || `link-${index + 1}`,
            type: item.type as CardLinkType,
            cardId: target,
          };
        })
        .filter((item): item is CardLink => Boolean(item))
    : [];

  const rawRecurrence = isRecord(raw.recurrence) ? raw.recurrence : {};
  const frequency = FREQUENCIES.includes(rawRecurrence.frequency as RecurrenceFrequency)
    ? (rawRecurrence.frequency as RecurrenceFrequency)
    : 'none';
  const rawTime = isRecord(raw.time) ? raw.time : {};
  const estimate =
    typeof rawTime.estimateMinutes === 'number' && Number.isFinite(rawTime.estimateMinutes) && rawTime.estimateMinutes >= 0
      ? Math.round(rawTime.estimateMinutes)
      : null;
  const tracked =
    typeof rawTime.trackedMinutes === 'number' && Number.isFinite(rawTime.trackedMinutes) && rawTime.trackedMinutes >= 0
      ? Math.round(rawTime.trackedMinutes)
      : 0;
  const timerStartedAt =
    typeof rawTime.timerStartedAt === 'string' && !Number.isNaN(Date.parse(rawTime.timerStartedAt))
      ? rawTime.timerStartedAt
      : null;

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
    priority: PRIORITIES.includes(raw.priority as Priority) ? (raw.priority as Priority) : 'none',
    customFields: normalizeCustomFieldsRecord(raw.customFields, fields),
    recurrence: {
      frequency,
      endDate: isValidISODate(rawRecurrence.endDate) ? rawRecurrence.endDate : null,
    },
    links,
    parentId: typeof raw.parentId === 'string' && raw.parentId ? raw.parentId : null,
    subtaskDone: Boolean(raw.subtaskDone),
    votes: Array.isArray(raw.votes)
      ? Array.from(new Set(raw.votes.filter((vote): vote is string => typeof vote === 'string')))
      : [],
    watchers: Array.isArray(raw.watchers)
      ? Array.from(new Set(raw.watchers.filter((watch): watch is string => typeof watch === 'string')))
      : [],
    time: { estimateMinutes: estimate, trackedMinutes: tracked, timerStartedAt },
    checklists,
    comments,
    attachments,
    cover: normalizeCover(raw.cover),
    linkPreviews: normalizeLinkPreviews(raw.linkPreviews),
    activity,
    history: normalizeHistory(raw.history, updatedAt),
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, createdAt) : null,
    createdAt,
    updatedAt,
  };
}

function normalizeList(raw: unknown, now: string, fields: CustomField[]): BoardList | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = normalizeTitle(text(raw.title));
  if (!id || !title) return null;
  const cards = Array.isArray(raw.cards)
    ? raw.cards
        .map((card) => normalizeCard(card, now, fields))
        .filter((card): card is Card => Boolean(card))
    : [];
  const wipLimit =
    typeof raw.wipLimit === 'number' && Number.isFinite(raw.wipLimit) && raw.wipLimit > 0
      ? Math.round(raw.wipLimit)
      : null;
  return {
    id,
    title,
    description: text(raw.description),
    wipLimit,
    color: normalizeListColor(raw.color),
    collapsed: Boolean(raw.collapsed),
    isDoneList: Boolean(raw.isDoneList),
    sort: SORT_KEYS.includes(raw.sort as ListSortKey) ? (raw.sort as ListSortKey) : null,
    cards,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, now) : null,
  };
}

const VIEW_MODES: BoardViewMode[] = ['board', 'list', 'calendar', 'dashboard', 'timeline', 'archive'];

const AUTOMATION_TRIGGER_TYPES: AutomationTriggerType[] = [
  'card_created',
  'card_moved_to_list',
  'card_moved_out_of_list',
  'label_added',
  'label_removed',
  'member_assigned',
  'priority_changed',
  'custom_field_changed',
  'checklist_completed',
  'comment_posted',
  'due_date_changed',
  'due_reached',
  'scheduled',
];
const AUTOMATION_CONDITION_TYPES: AutomationConditionType[] = [
  'has_label',
  'not_has_label',
  'in_list',
  'assigned_to',
  'priority_is',
  'due_within',
  'is_overdue',
  'has_incomplete_checklist',
  'field_equals',
  'title_contains',
];
const AUTOMATION_ACTION_TYPES: AutomationActionType[] = [
  'move_to_list',
  'add_label',
  'remove_label',
  'assign_member',
  'unassign_member',
  'set_priority',
  'set_due_days',
  'add_comment',
  'add_checklist',
  'archive_card',
  'duplicate_card',
  'create_card',
  'watch_card',
  'vote_card',
];

function optionalId(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

function optionalDays(value: unknown, fallback?: number): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.min(365, Math.round(value)));
  }
  return fallback;
}

function normalizeTrigger(raw: unknown): AutomationTrigger | null {
  if (!isRecord(raw) || !AUTOMATION_TRIGGER_TYPES.includes(raw.type as AutomationTriggerType)) {
    return null;
  }
  const trigger: AutomationTrigger = { type: raw.type as AutomationTriggerType };
  if (raw.listId !== undefined) trigger.listId = optionalId(raw.listId);
  if (raw.mode === 'overdue' || raw.mode === 'within') trigger.mode = raw.mode;
  if (raw.days !== undefined) trigger.days = optionalDays(raw.days);
  if (typeof raw.time === 'string' && /^\d{2}:\d{2}$/.test(raw.time)) trigger.time = raw.time;
  if (raw.labelId !== undefined) trigger.labelId = optionalId(raw.labelId);
  if (raw.memberId !== undefined) trigger.memberId = optionalId(raw.memberId);
  if (PRIORITIES.includes(raw.priority as Priority)) trigger.priority = raw.priority as Priority;
  if (raw.fieldId !== undefined) trigger.fieldId = optionalId(raw.fieldId);
  return trigger;
}

function normalizeCondition(raw: unknown, index: number): AutomationCondition | null {
  if (!isRecord(raw) || !AUTOMATION_CONDITION_TYPES.includes(raw.type as AutomationConditionType)) {
    return null;
  }
  return {
    id: text(raw.id) || `condition-${index + 1}`,
    type: raw.type as AutomationConditionType,
    labelId: raw.labelId !== undefined ? optionalId(raw.labelId) : undefined,
    listId: raw.listId !== undefined ? optionalId(raw.listId) : undefined,
    memberId: raw.memberId !== undefined ? optionalId(raw.memberId) : undefined,
    priority: PRIORITIES.includes(raw.priority as Priority) ? (raw.priority as Priority) : undefined,
    days: optionalDays(raw.days),
    fieldId: raw.fieldId !== undefined ? optionalId(raw.fieldId) : undefined,
    value: typeof raw.value === 'string' ? raw.value : undefined,
    text: typeof raw.text === 'string' ? raw.text : undefined,
  };
}

function normalizeAction(raw: unknown, index: number): AutomationAction | null {
  if (!isRecord(raw) || !AUTOMATION_ACTION_TYPES.includes(raw.type as AutomationActionType)) {
    return null;
  }
  const action: AutomationAction = {
    id: text(raw.id) || `action-${index + 1}`,
    type: raw.type as AutomationActionType,
  };
  if (raw.listId !== undefined) action.listId = optionalId(raw.listId);
  if (raw.labelId !== undefined) action.labelId = optionalId(raw.labelId);
  if (typeof raw.labelName === 'string') action.labelName = raw.labelName;
  if (typeof raw.labelColor === 'string' && isValidHexColor(raw.labelColor)) {
    action.labelColor = raw.labelColor;
  }
  if (raw.memberId !== undefined) action.memberId = optionalId(raw.memberId);
  if (PRIORITIES.includes(raw.priority as Priority)) action.priority = raw.priority as Priority;
  action.days = optionalDays(raw.days);
  if (typeof raw.text === 'string') action.text = raw.text;
  if (typeof raw.checklistTitle === 'string') action.checklistTitle = raw.checklistTitle;
  if (Array.isArray(raw.items)) {
    action.items = raw.items.filter((item): item is string => typeof item === 'string');
  }
  if (typeof raw.title === 'string') action.title = raw.title;
  return action;
}

function normalizeRule(raw: unknown, index: number, fallbackDate: string): AutomationRule | null {
  if (!isRecord(raw)) return null;
  const name = text(raw.name).trim();
  const trigger = normalizeTrigger(raw.trigger);
  if (!name || !trigger) return null;
  const conditions = Array.isArray(raw.conditions)
    ? raw.conditions
        .map((item, itemIndex) => normalizeCondition(item, itemIndex))
        .filter((item): item is AutomationCondition => Boolean(item))
    : [];
  const actions = Array.isArray(raw.actions)
    ? raw.actions
        .map((item, itemIndex) => normalizeAction(item, itemIndex))
        .filter((item): item is AutomationAction => Boolean(item))
    : [];
  if (actions.length === 0) return null;
  return {
    id: text(raw.id) || `rule-${index + 1}`,
    name: name.slice(0, 80),
    enabled: raw.enabled !== false,
    trigger,
    conditions,
    match: raw.match === 'any' ? 'any' : 'all',
    actions,
    createdAt: isoOr(raw.createdAt, fallbackDate),
    updatedAt: isoOr(raw.updatedAt, fallbackDate),
  };
}

function normalizeAutomation(raw: unknown, fallbackDate: string): BoardAutomation {
  const source = isRecord(raw) ? raw : {};
  const rules = Array.isArray(source.rules)
    ? source.rules
        .map((item, index) => normalizeRule(item, index, fallbackDate))
        .filter((item): item is AutomationRule => Boolean(item))
    : [];
  const log = Array.isArray(source.log)
    ? source.log
        .map((item, index) => {
          if (!isRecord(item)) return null;
          const status = item.status === 'error' ? 'error' : 'ok';
          const actions = Array.isArray(item.actions)
            ? item.actions.filter((action): action is string => typeof action === 'string')
            : [];
          const run: AutomationRun = {
            id: text(item.id) || `run-${index + 1}`,
            at: isoOr(item.at, fallbackDate),
            ruleId: text(item.ruleId),
            ruleName: text(item.ruleName),
            cardId: text(item.cardId) || null,
            cardTitle: text(item.cardTitle),
            trigger: text(item.trigger),
            actions,
            status,
          };
          if (typeof item.message === 'string' && item.message) run.message = item.message;
          return run;
        })
        .filter((item): item is AutomationRun => Boolean(item))
        .slice(-300)
    : [];
  const readMap = (value: unknown): Record<string, string> => {
    const result: Record<string, string> = {};
    if (!isRecord(value)) return result;
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === 'string') result[key] = entry;
    }
    return result;
  };
  return {
    rules,
    log,
    scheduled: readMap(source.scheduled),
    fired: readMap(source.fired),
  };
}

function normalizeHistory(raw: unknown, fallbackDate: string): CardVersion[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, index) => {
      if (!isRecord(item)) return null;
      const version: CardVersion = {
        id: text(item.id) || `version-${index + 1}`,
        title: text(item.title),
        description: text(item.description),
        savedAt: isoOr(item.savedAt, fallbackDate),
        author: text(item.author) || 'You',
      };
      return version;
    })
    .filter((item): item is CardVersion => Boolean(item))
    .slice(-20);
}

function normalizeBoard(
  raw: unknown,
  now: string,
  workspaceId: string,
  workspaceMembers: WorkspaceMember[],
  assignMemberRoles = true,
): Board | null {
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
  const customFields = Array.isArray(raw.customFields)
    ? raw.customFields
        .map((field, index) => normalizeCustomField(field, index))
        .filter((field): field is CustomField => Boolean(field))
    : [];
  const lists = raw.lists
    .map((list) => normalizeList(list, now, customFields))
    .filter((list): list is BoardList => Boolean(list));
  const background =
    typeof raw.background === 'string' && raw.background in BACKGROUND_BY_ID
      ? (raw.background as BackgroundId)
      : 'sunset';
  const view = VIEW_MODES.includes(raw.view as BoardViewMode)
    ? (raw.view as BoardViewMode)
    : 'board';
  const createdAt = isoOr(raw.createdAt, now);

  const roles: Record<string, BoardRole> = {};
  if (isRecord(raw.permissions) && isRecord(raw.permissions.roles)) {
    for (const [memberId, role] of Object.entries(raw.permissions.roles)) {
      if (BOARD_ROLES.includes(role as BoardRole)) roles[memberId] = role as BoardRole;
    }
  }
  // Every board member gets a role; old boards default to the workspace role.
  if (assignMemberRoles) {
    for (const member of members) {
      if (!roles[member.id]) {
        const wsMember = workspaceMembers.find((item) => item.id === member.id);
        roles[member.id] = wsMember ? roleToBoardRole(wsMember.role) : 'member';
      }
    }
  }
  // Keep the board member list in sync with the permission list.
  const memberIds = new Set(members.map((member) => member.id));
  if (!assignMemberRoles) {
    for (const memberId of Object.keys(roles)) memberIds.add(memberId);
  }
  if (assignMemberRoles)
  for (const memberId of Object.keys(roles)) {
    if (memberIds.has(memberId)) continue;
    const wsMember = workspaceMembers.find((item) => item.id === memberId);
    if (wsMember) {
      members.push({
        id: wsMember.id,
        name: wsMember.name,
        color: wsMember.color,
        initials: wsMember.initials,
      });
      memberIds.add(memberId);
    } else {
      delete roles[memberId];
    }
  }

  const activity = Array.isArray(raw.activity)
    ? raw.activity
        .map((item, index) => normalizeActivity(item, index, createdAt))
        .filter((item): item is ActivityEntry => Boolean(item))
    : [];
  if (activity.length === 0) {
    activity.push({
      id: makeId('activity'),
      type: 'board-created',
      message: 'created this board',
      author: 'You',
      createdAt,
    });
  }

  const cardTemplates = Array.isArray(raw.cardTemplates)
    ? raw.cardTemplates
        .map((item, index) => normalizeCardTemplate(item, index, createdAt))
        .filter((item): item is CardTemplate => Boolean(item))
    : [];

  return {
    id,
    workspaceId: text(raw.workspaceId) || workspaceId,
    collectionId: typeof raw.collectionId === 'string' && raw.collectionId ? raw.collectionId : null,
    title,
    description: text(raw.description),
    visibility: VISIBILITIES.includes(raw.visibility as BoardVisibility)
      ? (raw.visibility as BoardVisibility)
      : 'workspace',
    background,
    starred: Boolean(raw.starred),
    labels,
    members,
    permissions: { roles },
    customFields,
    cardTemplates,
    savedFilters: normalizeSavedFilters(raw.savedFilters, createdAt),
    automation: normalizeAutomation(raw.automation, createdAt),
    importedFrom: raw.importedFrom === 'trello' ? 'trello' : null,
    activity,
    lists,
    view,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, now) : null,
    createdAt,
    updatedAt: isoOr(raw.updatedAt, now),
  };
}

function normalizeWorkspace(raw: unknown, now: string): Workspace | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const name = normalizeTitle(text(raw.name));
  if (!id || !name) return null;
  const members = Array.isArray(raw.members)
    ? raw.members
        .map((member, index) => normalizeWorkspaceMember(member, index))
        .filter((member): member is WorkspaceMember => Boolean(member))
    : [];
  const collections = Array.isArray(raw.collections)
    ? raw.collections
        .map((collection, index) => normalizeCollection(collection, index))
        .filter((collection): collection is Collection => Boolean(collection))
    : [];
  const defaultBackground =
    typeof raw.defaultBackground === 'string' && raw.defaultBackground in BACKGROUND_BY_ID
      ? (raw.defaultBackground as BackgroundId)
      : 'sunset';
  return {
    id,
    name,
    description: text(raw.description),
    defaultBackground,
    members,
    collections,
    archived: Boolean(raw.archived),
    archivedAt: typeof raw.archivedAt === 'string' ? isoOr(raw.archivedAt, now) : null,
    createdAt: isoOr(raw.createdAt, now),
    updatedAt: isoOr(raw.updatedAt, now),
  };
}

/** Builds the default workspace and member list from legacy board data. */
function buildDefaultWorkspace(
  boards: Board[],
  displayName: string,
  now: string,
): Workspace {
  const members: WorkspaceMember[] = [];
  const seen = new Set<string>();
  const addMember = (member: Member, role: WorkspaceRole) => {
    if (seen.has(member.id)) return;
    seen.add(member.id);
    members.push({ ...member, email: '', role });
  };

  // The local user is always an Admin.
  const meName = displayName.trim() || 'You';
  const meLower = meName.toLowerCase();
  let me: Member | null = null;
  for (const board of boards) {
    for (const member of board.members) {
      if (!me && member.name.trim().toLowerCase() === meLower) me = member;
    }
  }
  if (!me) {
    me = { id: 'member-you', name: meName, color: '#2F6B55', initials: makeInitials(meName) };
  }
  addMember(me, 'Admin');

  for (const board of boards) {
    for (const member of board.members) {
      if (member.id === me.id) continue;
      addMember(member, 'Member');
    }
  }

  return {
    id: DEFAULT_WORKSPACE_ID,
    name: DEFAULT_WORKSPACE_NAME,
    description: '',
    defaultBackground: 'sunset',
    members,
    collections: [],
    archived: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Converts a saved version 1, 2, 3, 4, or 5 workspace into the current shape.
 * Returns null when the value is not a usable workspace.
 */
export function migrateState(raw: unknown): KandoState | null {
  if (!isRecord(raw)) return null;
  if (
    raw.version !== 1 &&
    raw.version !== 2 &&
    raw.version !== 3 &&
    raw.version !== 4 &&
    raw.version !== 5
  ) {
    return null;
  }
  if (!Array.isArray(raw.boards)) return null;
  if (!isRecord(raw.settings) || typeof raw.settings.displayName !== 'string') return null;

  const now = new Date().toISOString();
  const displayName = raw.settings.displayName.trim() || 'You';

  let workspaces: Workspace[] = [];
  if (raw.version >= 3 && Array.isArray(raw.workspaces)) {
    workspaces = raw.workspaces
      .map((workspace) => normalizeWorkspace(workspace, now))
      .filter((workspace): workspace is Workspace => Boolean(workspace));
  }

  // Normalize boards first with a provisional member list so legacy data can
  // seed the default workspace.
  const provisionalBoards: Board[] = [];
  for (const board of raw.boards) {
    const normalized = normalizeBoard(board, now, DEFAULT_WORKSPACE_ID, [], false);
    if (!normalized) return null;
    provisionalBoards.push(normalized);
  }

  if (workspaces.length === 0) {
    const workspace = buildDefaultWorkspace(provisionalBoards, displayName, now);
    workspaces = [workspace];
  }

  // Make sure the local user exists as an Admin in every workspace.
  for (const workspace of workspaces) {
    const meLower = displayName.toLowerCase();
    let me = workspace.members.find((member) => member.name.trim().toLowerCase() === meLower);
    if (!me) {
      me = workspace.members.find((member) => member.role === 'Admin');
    }
    if (!me) {
      me = {
        id: 'member-you',
        name: displayName,
        color: '#2F6B55',
        initials: makeInitials(displayName),
        email: '',
        role: 'Admin',
      };
      workspace.members = [me, ...workspace.members];
    } else if (me.role !== 'Admin') {
      me.role = 'Admin';
    }
  }

  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
  const boards: Board[] = [];
  for (const board of provisionalBoards) {
    const workspace = workspaceIds.has(board.workspaceId)
      ? workspaces.find((item) => item.id === board.workspaceId)!
      : workspaces[0];
    const normalized = normalizeBoard(board, now, workspace.id, workspace.members);
    if (!normalized) return null;
    // Boards keep their own workspace id; legacy boards go to the first workspace.
    normalized.workspaceId = workspace.id;
    if (
      normalized.collectionId &&
      !workspace.collections.some((collection) => collection.id === normalized.collectionId)
    ) {
      normalized.collectionId = null;
    }
    boards.push(normalized);
  }

  // Collections only keep board ids that exist in the same workspace.
  for (const workspace of workspaces) {
    const ids = new Set(
      boards.filter((board) => board.workspaceId === workspace.id).map((board) => board.id),
    );
    workspace.collections = workspace.collections.map((collection) => ({
      ...collection,
      boardIds: collection.boardIds.filter((id) => ids.has(id)),
    }));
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

  const activeWorkspaceId =
    typeof raw.activeWorkspaceId === 'string' && workspaceIds.has(raw.activeWorkspaceId)
      ? raw.activeWorkspaceId
      : workspaces[0].id;
  const viewAsMemberId =
    typeof raw.settings.viewAsMemberId === 'string' && raw.settings.viewAsMemberId
      ? raw.settings.viewAsMemberId
      : null;
  const recentBoardIds = Array.isArray(raw.recentBoardIds)
    ? raw.recentBoardIds.filter((id): id is string => typeof id === 'string').slice(0, 8)
    : [];

  return {
    version: 5,
    workspaces,
    activeWorkspaceId,
    recentBoardIds,
    boards,
    settings: {
      displayName,
      appearance: { theme, density },
      viewAsMemberId,
    },
    updatedAt: isoOr(raw.updatedAt, now),
  };
}

export function isValidState(value: unknown): value is KandoState {
  return migrateState(value) !== null;
}

export function createEmptyState(): KandoState {
  const now = new Date().toISOString();
  const workspace: Workspace = {
    id: DEFAULT_WORKSPACE_ID,
    name: DEFAULT_WORKSPACE_NAME,
    description: '',
    defaultBackground: 'sunset',
    members: [
      {
        id: 'member-you',
        name: 'You',
        color: '#2F6B55',
        initials: 'YO',
        email: '',
        role: 'Admin',
      },
    ],
    collections: [],
    archived: false,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  return {
    version: 5,
    workspaces: [workspace],
    activeWorkspaceId: workspace.id,
    recentBoardIds: [],
    boards: [],
    settings: { displayName: 'You', appearance: { theme: 'light', density: 'comfortable' }, viewAsMemberId: null },
    updatedAt: now,
  };
}
