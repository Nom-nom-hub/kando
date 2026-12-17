import type {
  AutomationAction,
  AutomationActionType,
  AutomationCondition,
  AutomationConditionType,
  AutomationRule,
  AutomationRun,
  AutomationTrigger,
  AutomationTriggerType,
  Board,
  BoardAutomation,
  BoardList,
  Card,
  KandoState,
  Priority,
} from '../types';
import {
  addCard,
  addChecklist,
  addChecklistItem,
  addComment,
  archiveCard,
  duplicateCard,
  getBoard,
  locateCard,
  logBoardActivity,
  logCard,
  mutateCard,
  moveCard,
  updateBoard,
  updateCard,
} from './boardState';
import { isCardCompleted } from './completion';
import { daysUntil, shiftISODate, toISODate } from './date';
import { makeId, normalizeTitle } from './ids';
import { toggleVote, toggleWatch } from './pro';

export const AUTOMATION_AUTHOR = 'Automation';

export const BASIC_AUTOMATION_TRIGGERS = new Set<AutomationTriggerType>([
  'card_created',
  'card_moved_to_list',
  'label_added',
  'member_assigned',
  'checklist_completed',
]);

export const BASIC_AUTOMATION_ACTIONS = new Set<AutomationActionType>([
  'move_to_list',
  'add_label',
  'assign_member',
  'set_priority',
  'add_comment',
  'archive_card',
]);

/** Mirrors isAdvancedAutomationRule in the Go server. Free includes basic
 * rules: no conditions, one basic trigger and one basic action. */
export function isAdvancedAutomationRule(rule: AutomationRule): boolean {
  if (rule.conditions.length > 0) return true;
  if (rule.actions.length > 1) return true;
  if (!BASIC_AUTOMATION_TRIGGERS.has(rule.trigger.type)) return true;
  if (rule.actions.length === 1 && !BASIC_AUTOMATION_ACTIONS.has(rule.actions[0].type)) return true;
  return false;
}

export function templateIsAdvanced(templateId: string): boolean {
  return (
    templateId === 'done-archive' ||
    templateId === 'due-soon-label' ||
    templateId === 'requests-assign'
  );
}
export const MAX_CHAINED_RUNS = 10;
export const MAX_RUNS_PER_PASS = 100;
const LOG_LIMIT = 300;

const EMPTY_AUTOMATION: BoardAutomation = { rules: [], log: [], scheduled: {}, fired: {} };

function automationOf(board: Board): BoardAutomation {
  return board.automation ?? EMPTY_AUTOMATION;
}

const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

export const TRIGGER_OPTIONS: Array<{ value: AutomationTriggerType; label: string }> = [
  { value: 'card_created', label: 'Card created' },
  { value: 'card_moved_to_list', label: 'Card moved to a list' },
  { value: 'card_moved_out_of_list', label: 'Card moved out of a list' },
  { value: 'label_added', label: 'Label added' },
  { value: 'label_removed', label: 'Label removed' },
  { value: 'member_assigned', label: 'Member assigned' },
  { value: 'priority_changed', label: 'Priority changed' },
  { value: 'custom_field_changed', label: 'Custom field changed' },
  { value: 'checklist_completed', label: 'Checklist completed' },
  { value: 'comment_posted', label: 'Comment posted' },
  { value: 'due_date_changed', label: 'Due date set or changed' },
  { value: 'due_reached', label: 'Due date reached' },
  { value: 'scheduled', label: 'Scheduled rule' },
];

export const CONDITION_OPTIONS: Array<{ value: AutomationConditionType; label: string }> = [
  { value: 'has_label', label: 'Has label' },
  { value: 'not_has_label', label: 'Does not have label' },
  { value: 'in_list', label: 'In list' },
  { value: 'assigned_to', label: 'Assigned to member' },
  { value: 'priority_is', label: 'Priority is' },
  { value: 'due_within', label: 'Due within N days' },
  { value: 'is_overdue', label: 'Is overdue' },
  { value: 'has_incomplete_checklist', label: 'Has incomplete checklist' },
  { value: 'field_equals', label: 'Custom field equals' },
  { value: 'title_contains', label: 'Title contains text' },
];

export const ACTION_OPTIONS: Array<{ value: AutomationActionType; label: string }> = [
  { value: 'move_to_list', label: 'Move card to list' },
  { value: 'add_label', label: 'Add label' },
  { value: 'remove_label', label: 'Remove label' },
  { value: 'assign_member', label: 'Assign member' },
  { value: 'unassign_member', label: 'Unassign member' },
  { value: 'set_priority', label: 'Set priority' },
  { value: 'set_due_days', label: 'Set due date in N days' },
  { value: 'add_comment', label: 'Add a comment' },
  { value: 'add_checklist', label: 'Add a checklist with items' },
  { value: 'archive_card', label: 'Archive card' },
  { value: 'duplicate_card', label: 'Duplicate card' },
  { value: 'create_card', label: 'Create a new card in a list' },
  { value: 'watch_card', label: 'Watch card' },
  { value: 'vote_card', label: 'Vote on card' },
];

/* -------------------------------------------------------------------------- */
/* Descriptions                                                               */
/* -------------------------------------------------------------------------- */

function capitalize(value: string): string {
  return value.length > 0 ? value[0].toUpperCase() + value.slice(1) : value;
}

function listName(board: Board | undefined, listId: string | null | undefined): string {
  if (!listId) return 'a list';
  const list = board?.lists.find((item) => item.id === listId);
  return `“${list?.title ?? 'Missing list'}”`;
}

function labelName(board: Board | undefined, labelId: string | null | undefined): string {
  if (!labelId) return 'a label';
  const label = board?.labels.find((item) => item.id === labelId);
  return `“${label?.name ?? 'Missing label'}”`;
}

function memberName(board: Board | undefined, memberId: string | null | undefined): string {
  if (!memberId) return 'a member';
  const member = board?.members.find((item) => item.id === memberId);
  return member?.name ?? 'Missing member';
}

function fieldName(board: Board | undefined, fieldId: string | null | undefined): string {
  if (!fieldId) return 'a custom field';
  const field = board?.customFields.find((item) => item.id === fieldId);
  return `“${field?.name ?? 'Missing field'}”`;
}

function truncate(value: string, max = 42): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Short trigger clause without the leading "When". */
export function describeTrigger(trigger: AutomationTrigger, board?: Board): string {
  switch (trigger.type) {
    case 'card_created':
      return 'a card is created';
    case 'card_moved_to_list':
      return trigger.listId ? `a card moves to ${listName(board, trigger.listId)}` : 'a card moves to a list';
    case 'card_moved_out_of_list':
      return trigger.listId
        ? `a card moves out of ${listName(board, trigger.listId)}`
        : 'a card moves out of a list';
    case 'label_added':
      return trigger.labelId ? `label ${labelName(board, trigger.labelId)} is added` : 'a label is added';
    case 'label_removed':
      return trigger.labelId
        ? `label ${labelName(board, trigger.labelId)} is removed`
        : 'a label is removed';
    case 'member_assigned':
      return trigger.memberId ? `${memberName(board, trigger.memberId)} is assigned` : 'a member is assigned';
    case 'priority_changed':
      return trigger.priority
        ? `priority changes to ${capitalize(trigger.priority)}`
        : 'priority changes';
    case 'custom_field_changed':
      return trigger.fieldId
        ? `custom field ${fieldName(board, trigger.fieldId)} changes`
        : 'a custom field changes';
    case 'checklist_completed':
      return 'a checklist is completed';
    case 'comment_posted':
      return 'a comment is posted';
    case 'due_date_changed':
      return 'the due date is set or changed';
    case 'due_reached':
      return trigger.mode === 'within'
        ? `the due date is within ${trigger.days ?? 2} ${(trigger.days ?? 2) === 1 ? 'day' : 'days'}`
        : 'the due date is overdue';
    case 'scheduled':
      return `daily at ${trigger.time ?? '09:00'}`;
    default:
      return 'an event happens';
  }
}

/** Condition clause. */
export function describeCondition(condition: AutomationCondition, board?: Board): string {
  switch (condition.type) {
    case 'has_label':
      return `has label ${labelName(board, condition.labelId)}`;
    case 'not_has_label':
      return `does not have label ${labelName(board, condition.labelId)}`;
    case 'in_list':
      return `is in list ${listName(board, condition.listId)}`;
    case 'assigned_to':
      return `is assigned to ${memberName(board, condition.memberId)}`;
    case 'priority_is':
      return `priority is ${capitalize(condition.priority ?? 'none')}`;
    case 'due_within':
      return `is due within ${condition.days ?? 3} ${(condition.days ?? 3) === 1 ? 'day' : 'days'}`;
    case 'is_overdue':
      return 'is overdue';
    case 'has_incomplete_checklist':
      return 'has an incomplete checklist';
    case 'field_equals':
      return `custom field ${fieldName(board, condition.fieldId)} equals “${condition.value ?? ''}”`;
    case 'title_contains':
      return `title contains “${condition.text ?? ''}”`;
    default:
      return 'matches';
  }
}

/** Action clause. */
export function describeAction(action: AutomationAction, board?: Board): string {
  switch (action.type) {
    case 'move_to_list':
      return `Move card to list ${listName(board, action.listId)}`;
    case 'add_label': {
      const name = action.labelId ? labelName(board, action.labelId) : `“${action.labelName ?? 'Label'}”`;
      return `Add label ${name}`;
    }
    case 'remove_label':
      return `Remove label ${labelName(board, action.labelId)}`;
    case 'assign_member':
      return `Assign to ${memberName(board, action.memberId)}`;
    case 'unassign_member':
      return `Unassign ${memberName(board, action.memberId)}`;
    case 'set_priority':
      return `Set priority to ${capitalize(action.priority ?? 'none')}`;
    case 'set_due_days':
      return `Set due date in ${action.days ?? 0} ${(action.days ?? 0) === 1 ? 'day' : 'days'}`;
    case 'add_comment':
      return `Add comment “${truncate(action.text ?? '')}”`;
    case 'add_checklist': {
      const count = action.items?.length ?? 0;
      return `Add checklist “${action.checklistTitle?.trim() || 'Checklist'}” with ${count} ${count === 1 ? 'item' : 'items'}`;
    }
    case 'archive_card':
      return 'Archive card';
    case 'duplicate_card':
      return 'Duplicate card';
    case 'create_card':
      return `Create card “${truncate(action.title ?? 'New card', 30)}” in ${listName(board, action.listId)}`;
    case 'watch_card':
      return 'Watch card';
    case 'vote_card':
      return 'Vote on card';
    default:
      return 'Action';
  }
}

export function ruleTriggerSummary(rule: AutomationRule, board?: Board): string {
  return `When ${describeTrigger(rule.trigger, board)}`;
}

/* -------------------------------------------------------------------------- */
/* Validation                                                                 */
/* -------------------------------------------------------------------------- */

function isPriority(value: unknown): value is Priority {
  return PRIORITIES.includes(value as Priority);
}

function validDays(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 365;
}

function validTime(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59;
}

function validateTrigger(trigger: AutomationTrigger): string[] {
  const errors: string[] = [];
  if (!TRIGGER_OPTIONS.some((option) => option.value === trigger.type)) {
    return ['Choose a valid trigger.'];
  }
  if (trigger.type === 'card_moved_to_list' || trigger.type === 'card_moved_out_of_list') {
    if (!trigger.listId) errors.push('Choose a list for the move trigger.');
  }
  if (trigger.type === 'due_reached') {
    if (trigger.mode === 'within' && !validDays(trigger.days)) {
      errors.push('Due-reached days must be a whole number from 0 to 365.');
    }
  }
  if (trigger.type === 'scheduled' && !validTime(trigger.time)) {
    errors.push('Scheduled rules need a time in HH:MM form.');
  }
  return errors;
}

function validateCondition(condition: AutomationCondition): string[] {
  const errors: string[] = [];
  if (!CONDITION_OPTIONS.some((option) => option.value === condition.type)) {
    return ['Choose a valid condition.'];
  }
  switch (condition.type) {
    case 'has_label':
    case 'not_has_label':
      if (!condition.labelId) errors.push('Choose a label for the condition.');
      break;
    case 'in_list':
      if (!condition.listId) errors.push('Choose a list for the condition.');
      break;
    case 'assigned_to':
      if (!condition.memberId) errors.push('Choose a member for the condition.');
      break;
    case 'priority_is':
      if (!isPriority(condition.priority)) errors.push('Choose a priority for the condition.');
      break;
    case 'due_within':
      if (!validDays(condition.days)) errors.push('Condition days must be a whole number from 0 to 365.');
      break;
    case 'field_equals':
      if (!condition.fieldId) errors.push('Choose a custom field for the condition.');
      if (!condition.value || !condition.value.trim()) errors.push('Enter a value to compare.');
      break;
    case 'title_contains':
      if (!condition.text || !condition.text.trim()) errors.push('Enter text to find in the title.');
      break;
    default:
      break;
  }
  return errors;
}

function validateAction(action: AutomationAction): string[] {
  const errors: string[] = [];
  if (!ACTION_OPTIONS.some((option) => option.value === action.type)) {
    return ['Choose a valid action.'];
  }
  switch (action.type) {
    case 'move_to_list':
    case 'create_card':
      if (!action.listId) errors.push('Choose a target list for the action.');
      if (action.type === 'create_card' && !(action.title ?? '').trim()) {
        errors.push('Enter a title for the new card.');
      }
      break;
    case 'add_label':
      if (!action.labelId && !(action.labelName ?? '').trim()) errors.push('Choose or name a label.');
      break;
    case 'remove_label':
      if (!action.labelId) errors.push('Choose a label to remove.');
      break;
    case 'assign_member':
    case 'unassign_member':
      if (!action.memberId) errors.push('Choose a member for the action.');
      break;
    case 'set_priority':
      if (!isPriority(action.priority)) errors.push('Choose a priority for the action.');
      break;
    case 'set_due_days':
      if (!validDays(action.days)) errors.push('Due days must be a whole number from 0 to 365.');
      break;
    case 'add_comment':
      if (!(action.text ?? '').trim()) errors.push('Enter the comment text.');
      break;
    case 'add_checklist':
      if (!(action.items ?? []).some((item) => item.trim())) {
        errors.push('Add at least one checklist item.');
      }
      break;
    default:
      break;
  }
  return errors;
}

/** Shape validation used by the rule builder and by JSON import. */
export function validateAutomationRule(rule: AutomationRule): string[] {
  const errors: string[] = [];
  if (!rule.name || !rule.name.trim()) errors.push('Enter a rule name.');
  if (rule.name && rule.name.trim().length > 80) errors.push('Rule names can have at most 80 characters.');
  errors.push(...validateTrigger(rule.trigger));
  if (rule.conditions.length === 0) {
    // No conditions means always match.
  } else {
    for (const condition of rule.conditions) errors.push(...validateCondition(condition));
  }
  if (rule.actions.length === 0) errors.push('Add at least one action.');
  for (const action of rule.actions) errors.push(...validateAction(action));
  if (rule.match !== 'all' && rule.match !== 'any') errors.push('Match mode must be all or any.');
  return errors;
}

/* -------------------------------------------------------------------------- */
/* Events from manual edits                                                   */
/* -------------------------------------------------------------------------- */

export interface AutomationEvent {
  type: AutomationTriggerType;
  cardId: string;
  listId?: string;
  fromListId?: string;
  toListId?: string;
  labelId?: string;
  memberId?: string;
  priority?: Priority;
  fieldId?: string;
  value?: string;
  text?: string;
}

interface CardPlace {
  card: Card;
  listId: string;
}

function collectCards(board: Board): Map<string, CardPlace> {
  const map = new Map<string, CardPlace>();
  for (const list of board.lists) {
    for (const card of list.cards) map.set(card.id, { card, listId: list.id });
  }
  return map;
}

function checklistComplete(checklist: Card['checklists'][number]): boolean {
  return checklist.items.length > 0 && checklist.items.every((item) => item.done);
}

function valueKey(value: unknown): string {
  return typeof value === 'boolean' || typeof value === 'number' ? String(value) : JSON.stringify(value ?? null);
}

/** Compares two versions of one board and returns automation trigger events. */
export function diffBoardEvents(previous: Board, next: Board): AutomationEvent[] {
  const events: AutomationEvent[] = [];
  const before = collectCards(previous);
  const after = collectCards(next);

  for (const [cardId, place] of after) {
    const old = before.get(cardId);
    if (!old) {
      events.push({ type: 'card_created', cardId, listId: place.listId });
      continue;
    }
    const a = old.card;
    const b = place.card;

    if (old.listId !== place.listId) {
      events.push({
        type: 'card_moved_to_list',
        cardId,
        listId: place.listId,
        fromListId: old.listId,
      });
      events.push({
        type: 'card_moved_out_of_list',
        cardId,
        listId: old.listId,
        toListId: place.listId,
      });
    }

    for (const labelId of b.labels) {
      if (!a.labels.includes(labelId)) events.push({ type: 'label_added', cardId, labelId });
    }
    for (const labelId of a.labels) {
      if (!b.labels.includes(labelId)) events.push({ type: 'label_removed', cardId, labelId });
    }
    for (const memberId of b.members) {
      if (!a.members.includes(memberId)) events.push({ type: 'member_assigned', cardId, memberId });
    }
    if (a.priority !== b.priority) {
      events.push({ type: 'priority_changed', cardId, priority: b.priority });
    }

    const fieldIds = new Set([...Object.keys(a.customFields), ...Object.keys(b.customFields)]);
    for (const fieldId of fieldIds) {
      if (valueKey(a.customFields[fieldId]) !== valueKey(b.customFields[fieldId])) {
        events.push({
          type: 'custom_field_changed',
          cardId,
          fieldId,
          value: String(b.customFields[fieldId] ?? ''),
        });
      }
    }

    if (a.dueDate !== b.dueDate && b.dueDate) {
      events.push({ type: 'due_date_changed', cardId, value: b.dueDate });
    }

    const beforeChecklists = new Map(a.checklists.map((checklist) => [checklist.id, checklist]));
    for (const checklist of b.checklists) {
      const oldChecklist = beforeChecklists.get(checklist.id);
      if (!oldChecklist) continue;
      if (!checklistComplete(oldChecklist) && checklistComplete(checklist)) {
        events.push({ type: 'checklist_completed', cardId, text: checklist.title });
      }
    }

    if (b.comments.length > a.comments.length) {
      for (let index = a.comments.length; index < b.comments.length; index += 1) {
        events.push({ type: 'comment_posted', cardId, text: b.comments[index].text });
      }
    }
  }
  return events;
}

export function triggerMatches(trigger: AutomationTrigger, event: AutomationEvent): boolean {
  if (trigger.type !== event.type) return false;
  switch (trigger.type) {
    case 'card_moved_to_list':
      return !trigger.listId || trigger.listId === event.listId;
    case 'card_moved_out_of_list':
      return !trigger.listId || trigger.listId === event.listId;
    case 'label_added':
    case 'label_removed':
      return !trigger.labelId || trigger.labelId === event.labelId;
    case 'member_assigned':
      return !trigger.memberId || trigger.memberId === event.memberId;
    case 'priority_changed':
      return !trigger.priority || trigger.priority === event.priority;
    case 'custom_field_changed':
      return !trigger.fieldId || trigger.fieldId === event.fieldId;
    case 'due_reached':
    case 'scheduled':
      return false;
    default:
      return true;
  }
}

/* -------------------------------------------------------------------------- */
/* Condition evaluation                                                       */
/* -------------------------------------------------------------------------- */

function fieldValueString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value).trim();
}

export function evaluateCondition(
  condition: AutomationCondition,
  card: Card,
  board: Board,
  now: Date,
): boolean {
  switch (condition.type) {
    case 'has_label':
      return Boolean(condition.labelId) && card.labels.includes(condition.labelId as string);
    case 'not_has_label':
      return !condition.labelId || !card.labels.includes(condition.labelId);
    case 'in_list': {
      if (!condition.listId) return false;
      const location = locateCard(board, card.id);
      return Boolean(location && location.list.id === condition.listId);
    }
    case 'assigned_to':
      return Boolean(condition.memberId) && card.members.includes(condition.memberId as string);
    case 'priority_is':
      return card.priority === (condition.priority ?? 'none');
    case 'due_within': {
      if (!card.dueDate || card.dueDone) return false;
      const remaining = daysUntil(card.dueDate, now);
      if (remaining === null) return false;
      return remaining >= 0 && remaining <= (condition.days ?? 3);
    }
    case 'is_overdue': {
      if (!card.dueDate || card.dueDone) return false;
      const remaining = daysUntil(card.dueDate, now);
      return remaining !== null && remaining < 0;
    }
    case 'has_incomplete_checklist':
      return card.checklists.some((checklist) => checklist.items.some((item) => !item.done));
    case 'field_equals': {
      if (!condition.fieldId) return false;
      return fieldValueString(card.customFields[condition.fieldId]) === (condition.value ?? '').trim();
    }
    case 'title_contains': {
      const needle = (condition.text ?? '').trim().toLowerCase();
      if (!needle) return false;
      return card.title.toLowerCase().includes(needle);
    }
    default:
      return false;
  }
}

export function evaluateConditions(
  rule: Pick<AutomationRule, 'conditions' | 'match'>,
  card: Card,
  board: Board,
  now: Date,
): boolean {
  if (rule.conditions.length === 0) return true;
  const results = rule.conditions.map((condition) => evaluateCondition(condition, card, board, now));
  return rule.match === 'any' ? results.some(Boolean) : results.every(Boolean);
}

/* -------------------------------------------------------------------------- */
/* Rule actions                                                               */
/* -------------------------------------------------------------------------- */

function findLabel(
  board: Board,
  action: { labelId?: string | null; labelName?: string },
): Board['labels'][number] | null {
  if (action.labelId) {
    const byId = board.labels.find((label) => label.id === action.labelId);
    if (byId) return byId;
  }
  const name = (action.labelName ?? '').trim().toLowerCase();
  if (!name) return null;
  return board.labels.find((label) => label.name.trim().toLowerCase() === name) ?? null;
}

function applyAutomationAction(
  state: KandoState,
  boardId: string,
  cardId: string,
  action: AutomationAction,
  now: Date,
): { state: KandoState; summary: string } {
  const board = getBoard(state, boardId);
  if (!board) throw new Error('Board was not found.');
  const card = locateCard(board, cardId)?.card;

  switch (action.type) {
    case 'move_to_list': {
      const list = board.lists.find((item) => item.id === action.listId && !item.archived);
      if (!list) throw new Error('Target list was not found.');
      const location = locateCard(board, cardId);
      if (!location) throw new Error('Card was not found.');
      if (location.list.id === list.id) return { state, summary: `Already in “${list.title}”` };
      const targetIndex = list.cards.filter((item) => !item.archived).length;
      return {
        state: moveCard(state, boardId, cardId, list.id, targetIndex, AUTOMATION_AUTHOR, now),
        summary: `Moved to “${list.title}”`,
      };
    }
    case 'add_label': {
      if (!card) throw new Error('Card was not found.');
      const existing = findLabel(board, action);
      let working = state;
      let label = existing;
      if (!label) {
        const name = normalizeTitle(action.labelName ?? '');
        if (!name) throw new Error('Label was not found.');
        const newId = action.labelId || makeId('label');
        const color =
          action.labelColor && /^#[0-9a-f]{6}$/i.test(action.labelColor) ? action.labelColor : '#E0653E';
        working = updateBoard(working, boardId, (current) =>
          current.labels.some((item) => item.name.toLowerCase() === name.toLowerCase())
            ? current
            : { ...current, labels: [...current.labels, { id: newId, name, color }] },
        );
        const updatedBoard = getBoard(working, boardId)!;
        label =
          updatedBoard.labels.find((item) => item.id === newId) ??
          updatedBoard.labels.find((item) => item.name.toLowerCase() === name.toLowerCase()) ??
          null;
      }
      if (!label) throw new Error('Label could not be added.');
      if (card.labels.includes(label.id)) {
        return { state: working, summary: `Already has label “${label.name}”` };
      }
      return {
        state: updateCard(
          working,
          boardId,
          cardId,
          { labels: [...card.labels, label.id] },
          AUTOMATION_AUTHOR,
          now,
        ),
        summary: `Added label “${label.name}”`,
      };
    }
    case 'remove_label': {
      if (!card) throw new Error('Card was not found.');
      const label = findLabel(board, action);
      if (!label) throw new Error('Label was not found.');
      if (!card.labels.includes(label.id)) {
        return { state, summary: `Label “${label.name}” was not on the card` };
      }
      return {
        state: updateCard(
          state,
          boardId,
          cardId,
          { labels: card.labels.filter((id) => id !== label.id) },
          AUTOMATION_AUTHOR,
          now,
        ),
        summary: `Removed label “${label.name}”`,
      };
    }
    case 'assign_member':
    case 'unassign_member': {
      if (!card) throw new Error('Card was not found.');
      const member = board.members.find((item) => item.id === action.memberId);
      if (!member) throw new Error('Member was not found.');
      const has = card.members.includes(member.id);
      if (action.type === 'assign_member' && has) {
        return { state, summary: `${member.name} is already assigned` };
      }
      if (action.type === 'unassign_member' && !has) {
        return { state, summary: `${member.name} was not assigned` };
      }
      const members =
        action.type === 'assign_member'
          ? [...card.members, member.id]
          : card.members.filter((id) => id !== member.id);
      return {
        state: updateCard(state, boardId, cardId, { members }, AUTOMATION_AUTHOR, now),
        summary:
          action.type === 'assign_member'
            ? `Assigned ${member.name}`
            : `Unassigned ${member.name}`,
      };
    }
    case 'set_priority': {
      if (!card) throw new Error('Card was not found.');
      const priority = action.priority;
      if (!isPriority(priority)) throw new Error('Priority was not set.');
      if (card.priority === priority) {
        return { state, summary: `Priority is already ${capitalize(priority)}` };
      }
      return {
        state: updateCard(state, boardId, cardId, { priority }, AUTOMATION_AUTHOR, now),
        summary: `Set priority to ${capitalize(priority)}`,
      };
    }
    case 'set_due_days': {
      if (!card) throw new Error('Card was not found.');
      const days = action.days;
      if (typeof days !== 'number' || !Number.isInteger(days) || days < 0 || days > 365) {
        throw new Error('Due days were not set.');
      }
      const dueDate = shiftISODate(now, days);
      return {
        state: updateCard(state, boardId, cardId, { dueDate }, AUTOMATION_AUTHOR, now),
        summary: `Set due date to ${dueDate}`,
      };
    }
    case 'add_comment': {
      if (!card) throw new Error('Card was not found.');
      const text = (action.text ?? '').trim();
      if (!text) throw new Error('Comment text is empty.');
      return {
        state: addComment(state, boardId, cardId, text, AUTOMATION_AUTHOR, now),
        summary: 'Added a comment',
      };
    }
    case 'add_checklist': {
      if (!card) throw new Error('Card was not found.');
      const title = normalizeTitle(action.checklistTitle ?? '') || 'Checklist';
      const items = (action.items ?? []).map((item) => item.trim()).filter(Boolean);
      if (items.length === 0) throw new Error('Checklist has no items.');
      const checklistId = makeId('checklist');
      let working = addChecklist(state, boardId, cardId, title, AUTOMATION_AUTHOR, checklistId, now);
      for (const item of items) {
        working = addChecklistItem(working, boardId, cardId, checklistId, item, undefined, AUTOMATION_AUTHOR, now);
      }
      return {
        state: working,
        summary: `Added checklist “${title}” with ${items.length} ${items.length === 1 ? 'item' : 'items'}`,
      };
    }
    case 'archive_card': {
      if (!card) throw new Error('Card was not found.');
      if (card.archived) return { state, summary: 'Card was already archived' };
      return {
        state: archiveCard(state, boardId, cardId, AUTOMATION_AUTHOR, now),
        summary: 'Archived card',
      };
    }
    case 'duplicate_card': {
      if (!card) throw new Error('Card was not found.');
      return {
        state: duplicateCard(state, boardId, cardId, AUTOMATION_AUTHOR, now),
        summary: 'Duplicated card',
      };
    }
    case 'create_card': {
      const list = board.lists.find((item) => item.id === action.listId && !item.archived);
      if (!list) throw new Error('Target list was not found.');
      const title = normalizeTitle(action.title ?? '');
      if (!title) throw new Error('New card title is empty.');
      const newCardId = makeId('card');
      let working = addCard(state, boardId, list.id, title, newCardId, AUTOMATION_AUTHOR, now);
      const description = (action.text ?? '').trim();
      if (description) {
        working = updateCard(working, boardId, newCardId, { description }, AUTOMATION_AUTHOR, now);
      }
      return { state: working, summary: `Created card “${title}” in “${list.title}”` };
    }
    case 'watch_card': {
      if (!card) throw new Error('Card was not found.');
      if (card.watchers.includes('automation')) return { state, summary: 'Already watching card' };
      return {
        state: toggleWatch(state, boardId, cardId, 'automation', AUTOMATION_AUTHOR, now),
        summary: 'Started watching card',
      };
    }
    case 'vote_card': {
      if (!card) throw new Error('Card was not found.');
      if (card.votes.includes('automation')) return { state, summary: 'Already voted on card' };
      return {
        state: toggleVote(state, boardId, cardId, 'automation', AUTOMATION_AUTHOR, now),
        summary: 'Added a vote',
      };
    }
    default:
      throw new Error('Unknown action.');
  }
}

function appendRun(state: KandoState, boardId: string, run: AutomationRun): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    const log = [...automation.log, run].slice(-LOG_LIMIT);
    const withLog: Board = { ...board, automation: { ...automation, log } };
    const at = new Date(run.at);
    return logBoardActivity(
      withLog,
      'automation',
      run.status === 'ok'
        ? `rule “${run.ruleName}” ran on “${run.cardTitle}”: ${run.actions.join(', ')}`
        : `rule “${run.ruleName}” failed on “${run.cardTitle}”: ${run.message ?? 'Unknown error'}`,
      AUTOMATION_AUTHOR,
      Number.isNaN(at.getTime()) ? new Date() : at,
    );
  });
}

interface WorkItem {
  kind: 'event';
  event: AutomationEvent;
}

interface DirectItem {
  kind: 'direct';
  ruleId: string;
  cardId: string;
}

type EngineItem = WorkItem | DirectItem;

interface EngineResult {
  state: KandoState;
  runs: AutomationRun[];
}

function executeRule(
  state: KandoState,
  boardId: string,
  rule: AutomationRule,
  cardId: string,
  now: Date,
): { state: KandoState; run: AutomationRun; generated: AutomationEvent[] } {
  const board = getBoard(state, boardId)!;
  const card = locateCard(board, cardId)?.card;
  const cardTitle = card?.title ?? 'Unknown card';
  const triggerLabel = describeTrigger(rule.trigger, board);
  let working = state;
  const summaries: string[] = [];
  let errorMessage: string | null = null;

  for (const action of rule.actions) {
    try {
      const result = applyAutomationAction(working, boardId, cardId, action, now);
      working = result.state;
      summaries.push(result.summary);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Action failed.';
      summaries.push(`Failed: ${describeAction(action, board)}`);
      break;
    }
  }

  const afterBoard = getBoard(working, boardId);
  const generated = afterBoard ? diffBoardEvents(board, afterBoard) : [];
  const run: AutomationRun = {
    id: makeId('run'),
    at: now.toISOString(),
    ruleId: rule.id,
    ruleName: rule.name,
    cardId,
    cardTitle,
    trigger: triggerLabel,
    actions: summaries,
    status: errorMessage ? 'error' : 'ok',
  };
  if (errorMessage) run.message = errorMessage;

  if (!errorMessage) {
    working = mutateCard(working, boardId, cardId, (current) =>
      logCard(
        current,
        'automation',
        `automation rule “${rule.name}” ran: ${summaries.join('; ')}`,
        AUTOMATION_AUTHOR,
        now,
      ),
    );
  }
  working = appendRun(working, boardId, run);
  return { state: working, run, generated };
}

function runEngine(
  initialState: KandoState,
  boardId: string,
  initialQueue: EngineItem[],
  now: Date,
): EngineResult {
  let current = initialState;
  const queue: EngineItem[] = [...initialQueue];
  const runs: AutomationRun[] = [];
  const fired = new Set<string>();
  const counts = new Map<string, number>();
  const cardCapLogged = new Set<string>();
  let totalRuns = 0;
  let passCapLogged = false;

  const logCap = (rule: AutomationRule | null, cardId: string, message: string, board: Board) => {
    const currentBoard = getBoard(current, boardId) ?? board;
    const card = locateCard(currentBoard, cardId)?.card;
    const run: AutomationRun = {
      id: makeId('run'),
      at: now.toISOString(),
      ruleId: rule?.id ?? 'cap',
      ruleName: rule?.name ?? 'Automation',
      cardId,
      cardTitle: card?.title ?? 'Unknown card',
      trigger: rule ? describeTrigger(rule.trigger, currentBoard) : 'cap',
      actions: [],
      status: 'error',
      message,
    };
    runs.push(run);
    current = appendRun(current, boardId, run);
  };

  while (queue.length > 0) {
    const item = queue.shift()!;
    const board = getBoard(current, boardId);
    if (!board || board.archived) break;
    const automation = automationOf(board);

    let candidates: Array<{ rule: AutomationRule; cardId: string }> = [];
    if (item.kind === 'event') {
      candidates = automation.rules
        .filter((rule) => rule.enabled && triggerMatches(rule.trigger, item.event))
        .map((rule) => ({ rule, cardId: item.event.cardId }));
    } else {
      const rule = automation.rules.find((entry) => entry.id === item.ruleId);
      if (!rule || !rule.enabled) continue;
      candidates = [{ rule, cardId: item.cardId }];
    }

    for (const candidate of candidates) {
      const liveBoard = getBoard(current, boardId);
      if (!liveBoard) break;
      const rule = liveBoard.automation?.rules.find((entry) => entry.id === candidate.rule.id) ?? null;
      const cardId = candidate.cardId;
      if (!rule || !rule.enabled) continue;
      const key = `${rule.id}:${cardId}`;
      if (fired.has(key)) continue;
      const card = locateCard(liveBoard, cardId)?.card;
      if (!card) continue;

      if (totalRuns >= MAX_RUNS_PER_PASS) {
        if (!passCapLogged) {
          passCapLogged = true;
          logCap(
            null,
            cardId,
            `Run cap reached: at most ${MAX_RUNS_PER_PASS} rule runs per automation pass. Further runs were skipped.`,
            liveBoard,
          );
        }
        queue.length = 0;
        break;
      }
      if ((counts.get(cardId) ?? 0) >= MAX_CHAINED_RUNS) {
        if (!cardCapLogged.has(cardId)) {
          cardCapLogged.add(cardId);
          logCap(
            rule,
            cardId,
            `Run cap reached: at most ${MAX_CHAINED_RUNS} chained rule runs per card per event. Further rules were skipped.`,
            liveBoard,
          );
        }
        continue;
      }
      if (!evaluateConditions(rule, card, liveBoard, now)) continue;

      fired.add(key);
      counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
      totalRuns += 1;
      const result = executeRule(current, boardId, rule, cardId, now);
      current = result.state;
      runs.push(result.run);
      for (const event of result.generated) queue.push({ kind: 'event', event });
    }
  }

  return { state: current, runs };
}

export interface AutomationPassResult {
  state: KandoState;
  runs: AutomationRun[];
  changed: boolean;
}

/** Runs event-based rules for one board. Actions can chain other rules. */
export function runAutomationPass(
  state: KandoState,
  boardId: string,
  events: AutomationEvent[],
  now: Date = new Date(),
): AutomationPassResult {
  if (events.length === 0) return { state, runs: [], changed: false };
  const result = runEngine(
    state,
    boardId,
    events.map((event) => ({ kind: 'event' as const, event })),
    now,
  );
  return { state: result.state, runs: result.runs, changed: result.state !== state };
}

/** Diffs manual edits and runs automation for every board that changed. */
export function runAfterManualChange(
  previous: KandoState,
  next: KandoState,
  now: Date = new Date(),
): KandoState {
  let current = next;
  for (const oldBoard of previous.boards) {
    const newBoard = current.boards.find((board) => board.id === oldBoard.id);
    if (!newBoard) continue;
    if (!(newBoard.automation?.rules?.length)) continue;
    const events = diffBoardEvents(oldBoard, newBoard);
    if (events.length === 0) continue;
    current = runAutomationPass(current, oldBoard.id, events, now).state;
  }
  return current;
}

function parseTime(value: string | undefined): number | null {
  if (!validTime(value)) return null;
  const [hours, minutes] = (value as string).split(':').map(Number);
  return hours * 60 + minutes;
}

/**
 * Checks due-reached and scheduled rules for every board. Due rules run once
 * per card and due date; scheduled rules run once per local day at or after
 * their time while Kando is open.
 */
export function runTimedAutomation(state: KandoState, now: Date = new Date()): AutomationPassResult {
  let current = state;
  const allRuns: AutomationRun[] = [];
  const today = toISODate(now);
  const minutesNow = now.getHours() * 60 + now.getMinutes();

  for (const board of state.boards) {
    if (board.archived) continue;
    const automation = automationOf(board);
    if (!automation.rules.some((rule) => rule.enabled && (rule.trigger.type === 'due_reached' || rule.trigger.type === 'scheduled'))) {
      continue;
    }
    const queue: DirectItem[] = [];
    const firedUpdates: Record<string, string> = {};
    const scheduledUpdates: Record<string, string> = {};
    const cards = board.lists
      .filter((list) => !list.archived)
      .flatMap((list) => list.cards.filter((card) => !card.archived));

    for (const rule of automation.rules) {
      if (!rule.enabled) continue;
      if (rule.trigger.type === 'due_reached') {
        const mode = rule.trigger.mode === 'within' ? 'within' : 'overdue';
        const days = Math.max(0, Math.round(rule.trigger.days ?? 2));
        for (const card of cards) {
          if (!card.dueDate || card.dueDone) continue;
          if (isCardCompleted(board, card)) continue;
          const remaining = daysUntil(card.dueDate, now);
          if (remaining === null) continue;
          const matched = mode === 'overdue' ? remaining < 0 : remaining >= 0 && remaining <= days;
          if (!matched) continue;
          const mapKey = `${rule.id}:${card.id}`;
          const eventKey = `due:${card.dueDate}:${mode}:${days}`;
          if (automation.fired[mapKey] === eventKey) continue;
          firedUpdates[mapKey] = eventKey;
          queue.push({ kind: 'direct', ruleId: rule.id, cardId: card.id });
        }
      } else if (rule.trigger.type === 'scheduled') {
        const time = parseTime(rule.trigger.time);
        if (time === null) continue;
        if (automation.scheduled[rule.id] === today) continue;
        if (minutesNow < time) continue;
        scheduledUpdates[rule.id] = today;
        for (const card of cards) queue.push({ kind: 'direct', ruleId: rule.id, cardId: card.id });
      }
    }

    if (Object.keys(firedUpdates).length === 0 && Object.keys(scheduledUpdates).length === 0) continue;
    current = updateBoard(current, board.id, (entry) => {
      const auto = automationOf(entry);
      return {
        ...entry,
        automation: {
          ...auto,
          fired: { ...auto.fired, ...firedUpdates },
          scheduled: { ...auto.scheduled, ...scheduledUpdates },
        },
      };
    });
    if (queue.length > 0) {
      const result = runEngine(current, board.id, queue, now);
      current = result.state;
      allRuns.push(...result.runs);
    }
  }

  return { state: current, runs: allRuns, changed: current !== state };
}

/* -------------------------------------------------------------------------- */
/* Rule CRUD                                                                  */
/* -------------------------------------------------------------------------- */

function stamp(now: Date): string {
  return now.toISOString();
}

export function updateAutomationRule(
  state: KandoState,
  boardId: string,
  rule: AutomationRule,
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    const existing = automation.rules.find((item) => item.id === rule.id);
    const nextRule: AutomationRule = { ...rule, updatedAt: stamp(now) };
    const rules = existing
      ? automation.rules.map((item) => (item.id === rule.id ? nextRule : item))
      : [...automation.rules, nextRule];
    return { ...board, automation: { ...automation, rules } };
  });
}

export function setAutomationRuleEnabled(
  state: KandoState,
  boardId: string,
  ruleId: string,
  enabled: boolean,
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    if (!automation.rules.some((rule) => rule.id === ruleId)) return board;
    return {
      ...board,
      automation: {
        ...automation,
        rules: automation.rules.map((rule) =>
          rule.id === ruleId ? { ...rule, enabled, updatedAt: stamp(now) } : rule,
        ),
      },
    };
  });
}

export function deleteAutomationRule(
  state: KandoState,
  boardId: string,
  ruleId: string,
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    if (!automation.rules.some((rule) => rule.id === ruleId)) return board;
    const scheduled = { ...automation.scheduled };
    const fired: Record<string, string> = {};
    delete scheduled[ruleId];
    for (const [key, value] of Object.entries(automation.fired)) {
      if (!key.startsWith(`${ruleId}:`)) fired[key] = value;
    }
    return {
      ...board,
      automation: {
        ...automation,
        rules: automation.rules.filter((rule) => rule.id !== ruleId),
        scheduled,
        fired,
      },
    };
  });
}

export function duplicateAutomationRule(
  state: KandoState,
  boardId: string,
  ruleId: string,
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    const source = automation.rules.find((rule) => rule.id === ruleId);
    if (!source) return board;
    const iso = stamp(now);
    const baseName = `${source.name} (copy)`;
    const copy: AutomationRule = {
      ...source,
      id: makeId('rule'),
      name: baseName.slice(0, 80),
      trigger: { ...source.trigger },
      conditions: source.conditions.map((condition) => ({ ...condition, id: makeId('condition') })),
      actions: source.actions.map((action) => ({
        ...action,
        id: makeId('action'),
        items: action.items ? [...action.items] : undefined,
      })),
      createdAt: iso,
      updatedAt: iso,
    };
    const index = automation.rules.findIndex((rule) => rule.id === ruleId);
    const rules = [...automation.rules];
    rules.splice(index + 1, 0, copy);
    return { ...board, automation: { ...automation, rules } };
  });
}

export function clearAutomationLog(state: KandoState, boardId: string): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    if (automation.log.length === 0) return board;
    return { ...board, automation: { ...automation, log: [] } };
  });
}

/* -------------------------------------------------------------------------- */
/* Templates                                                                  */
/* -------------------------------------------------------------------------- */

export interface AutomationTemplateDef {
  id: string;
  name: string;
  description: string;
}

export const AUTOMATION_TEMPLATES: AutomationTemplateDef[] = [
  {
    id: 'done-archive',
    name: 'Moved to Done: archive after adding comment',
    description: 'When a card moves to a Done list, add a short comment and archive it.',
  },
  {
    id: 'urgent-label',
    name: 'Label Urgent: set priority Urgent',
    description: 'When the Urgent label is added, raise the card priority to Urgent.',
  },
  {
    id: 'assigned-comment',
    name: 'Assigned to someone: add comment',
    description: 'When a member is assigned, post a reminder comment to check the next step.',
  },
  {
    id: 'due-soon-label',
    name: 'Due in 2 days: add label Due soon',
    description: 'When a card is two days or less from its due date, add the Due soon label.',
  },
  {
    id: 'checklist-review',
    name: 'Checklist complete: move to Review',
    description: 'When a checklist is completed, move the card to the Review list.',
  },
  {
    id: 'requests-assign',
    name: 'New card in Requests: assign member',
    description: 'When a card is created in Requests, assign the first board member.',
  },
];

export function templateUnavailableReason(board: Board, templateId: string): string | null {
  const lists = board.lists.filter((list) => !list.archived);
  if (lists.length === 0) return 'Add a list to this board first.';
  if (templateId === 'requests-assign' && board.members.length === 0) {
    return 'Add a board member first.';
  }
  return null;
}

function findListByPattern(board: Board, pattern: RegExp, fallbackIndex: number): BoardList | null {
  const lists = board.lists.filter((list) => !list.archived);
  if (lists.length === 0) return null;
  return lists.find((list) => pattern.test(list.title)) ?? lists[Math.min(fallbackIndex, lists.length - 1)] ?? null;
}

function newRule(
  name: string,
  now: Date,
  partial: Omit<AutomationRule, 'id' | 'name' | 'createdAt' | 'updatedAt' | 'conditions' | 'match' | 'enabled'> &
    Partial<Pick<AutomationRule, 'conditions' | 'match' | 'enabled'>>,
): AutomationRule {
  const iso = now.toISOString();
  return {
    id: makeId('rule'),
    name,
    enabled: partial.enabled ?? true,
    trigger: partial.trigger,
    conditions: partial.conditions ?? [],
    match: partial.match ?? 'all',
    actions: partial.actions,
    createdAt: iso,
    updatedAt: iso,
  };
}

/** Adds a ready-made template rule in one step. Returns the same state if it cannot run. */
export function addTemplateRule(
  state: KandoState,
  boardId: string,
  templateId: string,
  now: Date = new Date(),
): KandoState {
  const template = AUTOMATION_TEMPLATES.find((item) => item.id === templateId);
  if (!template) return state;
  return updateBoard(state, boardId, (board) => {
    if (templateUnavailableReason(board, templateId)) return board;
    if (automationOf(board).rules.some((rule) => rule.name === template.name)) return board;
    let labels = board.labels;
    let rule: AutomationRule | null = null;

    if (templateId === 'done-archive') {
      const doneList =
        board.lists.find((list) => !list.archived && list.isDoneList) ??
        findListByPattern(board, /done|complete|finished/i, board.lists.length - 1);
      if (!doneList) return board;
      rule = newRule(template.name, now, {
        trigger: { type: 'card_moved_to_list', listId: doneList.id },
        actions: [
          { id: makeId('action'), type: 'add_comment', text: 'Moved to Done — archived by automation.' },
          { id: makeId('action'), type: 'archive_card' },
        ],
      });
    } else if (templateId === 'urgent-label') {
      let label = labels.find((item) => item.name.toLowerCase() === 'urgent');
      if (!label) {
        label = { id: makeId('label'), name: 'Urgent', color: '#D9482B' };
        labels = [...labels, label];
      }
      rule = newRule(template.name, now, {
        trigger: { type: 'label_added', labelId: label.id },
        actions: [{ id: makeId('action'), type: 'set_priority', priority: 'urgent' }],
      });
    } else if (templateId === 'assigned-comment') {
      rule = newRule(template.name, now, {
        trigger: { type: 'member_assigned' },
        actions: [
          {
            id: makeId('action'),
            type: 'add_comment',
            text: 'Assigned — please review the details and confirm the next step.',
          },
        ],
      });
    } else if (templateId === 'due-soon-label') {
      let label = labels.find((item) => item.name.toLowerCase() === 'due soon');
      if (!label) {
        label = { id: makeId('label'), name: 'Due soon', color: '#C98A2B' };
        labels = [...labels, label];
      }
      rule = newRule(template.name, now, {
        trigger: { type: 'due_reached', mode: 'within', days: 2 },
        actions: [{ id: makeId('action'), type: 'add_label', labelId: label.id }],
      });
    } else if (templateId === 'checklist-review') {
      const reviewList = findListByPattern(board, /review|check|qa/i, 1);
      if (!reviewList) return board;
      rule = newRule(template.name, now, {
        trigger: { type: 'checklist_completed' },
        actions: [{ id: makeId('action'), type: 'move_to_list', listId: reviewList.id }],
      });
    } else if (templateId === 'requests-assign') {
      const member = board.members[0];
      const requestList = findListByPattern(board, /request|intake|inbox/i, 0);
      if (!member || !requestList) return board;
      rule = newRule(template.name, now, {
        trigger: { type: 'card_created' },
        conditions: [{ id: makeId('condition'), type: 'in_list', listId: requestList.id }],
        actions: [{ id: makeId('action'), type: 'assign_member', memberId: member.id }],
      });
    }
    if (!rule) return board;
    const automation = automationOf(board);
    return {
      ...board,
      labels,
      automation: { ...automation, rules: [...automation.rules, rule] },
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Import and export                                                          */
/* -------------------------------------------------------------------------- */

export function exportAutomationRules(board: Board): string {
  const automation = automationOf(board);
  const rules = automation.rules.map((rule) => ({
    name: rule.name,
    enabled: rule.enabled,
    trigger: rule.trigger,
    conditions: rule.conditions.map(({ id: _id, ...rest }) => rest),
    match: rule.match,
    actions: rule.actions.map(({ id: _id, ...rest }) => rest),
  }));
  return JSON.stringify(
    {
      format: 'kando-automation-rules',
      version: 1,
      exportedAt: new Date().toISOString(),
      board: board.title,
      rules,
    },
    null,
    2,
  );
}

export type AutomationImportResult =
  | { ok: true; rules: AutomationRule[] }
  | { ok: false; error: string };

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Parses and validates automation rules JSON. Ids are created fresh. */
export function parseAutomationImport(text: string, now: Date = new Date()): AutomationImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  let rawRules: unknown;
  if (Array.isArray(parsed)) {
    rawRules = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    if (record.format !== undefined && record.format !== 'kando-automation-rules') {
      return { ok: false, error: 'This file is not a Kando automation rules export.' };
    }
    if (record.version !== undefined && record.version !== 1) {
      return { ok: false, error: 'Unsupported automation rules version.' };
    }
    rawRules = record.rules;
  } else {
    return { ok: false, error: 'The file does not contain automation rules.' };
  }
  if (!Array.isArray(rawRules)) {
    return { ok: false, error: 'The file does not contain a rules list.' };
  }
  if (rawRules.length === 0) {
    return { ok: false, error: 'The rules list is empty.' };
  }
  if (rawRules.length > 200) {
    return { ok: false, error: 'Too many rules in one file (limit 200).' };
  }

  const iso = now.toISOString();
  const rules: AutomationRule[] = [];
  const errors: string[] = [];

  rawRules.forEach((rawRule, index) => {
    const label = `Rule ${index + 1}`;
    if (!rawRule || typeof rawRule !== 'object' || Array.isArray(rawRule)) {
      errors.push(`${label}: not an object.`);
      return;
    }
    const record = rawRule as Record<string, unknown>;
    const rawTrigger = record.trigger;
    const trigger: AutomationTrigger =
      rawTrigger && typeof rawTrigger === 'object' && !Array.isArray(rawTrigger)
        ? ({
            type: (rawTrigger as Record<string, unknown>).type as AutomationTriggerType,
            listId: (rawTrigger as Record<string, unknown>).listId as string | null | undefined,
            mode: (rawTrigger as Record<string, unknown>).mode as 'overdue' | 'within' | undefined,
            days: (rawTrigger as Record<string, unknown>).days as number | undefined,
            time: readString((rawTrigger as Record<string, unknown>).time),
            labelId: (rawTrigger as Record<string, unknown>).labelId as string | null | undefined,
            memberId: (rawTrigger as Record<string, unknown>).memberId as string | null | undefined,
            priority: (rawTrigger as Record<string, unknown>).priority as Priority | undefined,
            fieldId: (rawTrigger as Record<string, unknown>).fieldId as string | null | undefined,
          } as AutomationTrigger)
        : ({ type: 'card_created' } as AutomationTrigger);

    const rawConditions = Array.isArray(record.conditions) ? record.conditions : [];
    const conditions: AutomationCondition[] = rawConditions.map((rawCondition) => {
      const item =
        rawCondition && typeof rawCondition === 'object' && !Array.isArray(rawCondition)
          ? (rawCondition as Record<string, unknown>)
          : {};
      return {
        id: makeId('condition'),
        type: item.type as AutomationConditionType,
        labelId: item.labelId as string | null | undefined,
        listId: item.listId as string | null | undefined,
        memberId: item.memberId as string | null | undefined,
        priority: item.priority as Priority | undefined,
        days: item.days as number | undefined,
        fieldId: item.fieldId as string | null | undefined,
        value: readString(item.value),
        text: readString(item.text),
      };
    });
    if (rawConditions.length > 0 && conditions.some((condition) => !condition.type)) {
      errors.push(`${label}: a condition is missing its type.`);
    }

    const rawActions = Array.isArray(record.actions) ? record.actions : [];
    const actions: AutomationAction[] = rawActions.map((rawAction) => {
      const item =
        rawAction && typeof rawAction === 'object' && !Array.isArray(rawAction)
          ? (rawAction as Record<string, unknown>)
          : {};
      const action: AutomationAction = {
        id: makeId('action'),
        type: item.type as AutomationActionType,
      };
      if (typeof item.listId === 'string' || item.listId === null) action.listId = item.listId;
      if (typeof item.labelId === 'string' || item.labelId === null) action.labelId = item.labelId;
      if (typeof item.labelName === 'string') action.labelName = item.labelName;
      if (typeof item.labelColor === 'string') action.labelColor = item.labelColor;
      if (typeof item.memberId === 'string' || item.memberId === null) action.memberId = item.memberId;
      if (typeof item.priority === 'string') action.priority = item.priority as Priority;
      if (typeof item.days === 'number') action.days = item.days;
      if (typeof item.text === 'string') action.text = item.text;
      if (typeof item.checklistTitle === 'string') action.checklistTitle = item.checklistTitle;
      if (Array.isArray(item.items)) {
        action.items = item.items.filter((entry): entry is string => typeof entry === 'string');
      }
      if (typeof item.title === 'string') action.title = item.title;
      return action;
    });

    const candidate: AutomationRule = {
      id: makeId('rule'),
      name: typeof record.name === 'string' ? record.name.trim() : '',
      enabled: record.enabled !== false,
      trigger,
      conditions,
      match: record.match === 'any' ? 'any' : 'all',
      actions,
      createdAt: iso,
      updatedAt: iso,
    };
    const ruleErrors = validateAutomationRule(candidate);
    if (typeof record.enabled !== 'undefined' && typeof record.enabled !== 'boolean') {
      ruleErrors.push('Enabled must be true or false.');
    }
    if (ruleErrors.length > 0) {
      errors.push(`${label} (“${candidate.name || 'unnamed'}”): ${ruleErrors[0]}`);
      return;
    }
    rules.push(candidate);
  });

  if (errors.length > 0) {
    return { ok: false, error: errors.slice(0, 4).join(' ') };
  }
  return { ok: true, rules };
}

export function importAutomationRules(
  state: KandoState,
  boardId: string,
  rules: AutomationRule[],
  mode: 'merge' | 'replace' = 'merge',
  now: Date = new Date(),
): KandoState {
  return updateBoard(state, boardId, (board) => {
    const automation = automationOf(board);
    const iso = now.toISOString();
    const fresh = rules.map((rule) => ({
      ...rule,
      id: makeId('rule'),
      conditions: rule.conditions.map((condition) => ({ ...condition, id: makeId('condition') })),
      actions: rule.actions.map((action) => ({
        ...action,
        id: makeId('action'),
        items: action.items ? [...action.items] : undefined,
      })),
      createdAt: iso,
      updatedAt: iso,
    }));
    if (mode === 'replace') {
      return {
        ...board,
        automation: { rules: fresh, log: automation.log, scheduled: {}, fired: {} },
      };
    }
    return { ...board, automation: { ...automation, rules: [...automation.rules, ...fresh] } };
  });
}

/** Count of runs in the last 24 hours, optionally for one rule. */
export function runsLast24Hours(automation: BoardAutomation | undefined, ruleId?: string, now: Date = new Date()): number {
  if (!automation) return 0;
  const cutoff = now.getTime() - 24 * 60 * 60 * 1000;
  return automation.log.filter((run) => {
    if (ruleId && run.ruleId !== ruleId) return false;
    const time = Date.parse(run.at);
    return Number.isFinite(time) && time >= cutoff && time <= now.getTime() + 60_000;
  }).length;
}

/** Default rule skeleton for the builder. */
export function createRuleDraft(board: Board, now: Date = new Date()): AutomationRule {
  const firstList = board.lists.find((list) => !list.archived);
  const iso = now.toISOString();
  return {
    id: makeId('rule'),
    name: '',
    enabled: true,
    trigger: { type: 'card_created' },
    conditions: [],
    match: 'all',
    actions: [
      firstList
        ? { id: makeId('action'), type: 'move_to_list', listId: firstList.id }
        : { id: makeId('action'), type: 'add_comment', text: '' },
    ],
    createdAt: iso,
    updatedAt: iso,
  };
}

