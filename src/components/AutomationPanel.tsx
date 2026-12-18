import { useMemo, useState, type ChangeEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  Download,
  Lock,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  AutomationAction,
  AutomationActionType,
  AutomationCondition,
  AutomationConditionType,
  AutomationRule,
  AutomationTrigger,
  AutomationTriggerType,
  Board,
  KandoState,
  Priority,
} from '../types';
import {
  ACTION_OPTIONS,
  AUTOMATION_TEMPLATES,
  BASIC_AUTOMATION_ACTIONS,
  BASIC_AUTOMATION_TRIGGERS,
  CONDITION_OPTIONS,
  TRIGGER_OPTIONS,
  addTemplateRule,
  clearAutomationLog,
  createRuleDraft,
  deleteAutomationRule,
  describeAction,
  describeCondition,
  describeTrigger,
  duplicateAutomationRule,
  exportAutomationRules,
  importAutomationRules,
  isAdvancedAutomationRule,
  parseAutomationImport,
  runsLast24Hours,
  setAutomationRuleEnabled,
  templateIsAdvanced,
  templateUnavailableReason,
  updateAutomationRule,
  validateAutomationRule,
} from '../lib/automation';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import { makeId } from '../lib/ids';
import { Modal } from './Modal';

interface AutomationPanelProps {
  board: Board;
  now: Date;
  readOnly?: boolean;
  canUseAdvanced?: boolean;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
}

type PanelView = 'list' | 'builder' | 'import';
type PanelTab = 'rules' | 'log';
type ImportMode = 'merge' | 'replace';

const PRIORITY_CHOICES: Array<{ value: Priority; label: string }> = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
  { value: 'none', label: 'No priority' },
];

const INPUT_CLASS =
  'h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] text-ink outline-none transition focus:border-ember-strong disabled:opacity-50';
const SELECT_CLASS = `${INPUT_CLASS} appearance-none pr-8`;
const PRIMARY_BUTTON =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const SECONDARY_BUTTON =
  'inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';
const SMALL_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';
const DANGER_BUTTON =
  'inline-flex h-8 items-center justify-center gap-1 rounded-full px-3 text-[11.5px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2] disabled:opacity-40';
const LABEL_CLASS = 'block text-[11px] font-bold uppercase tracking-[0.1em] text-muted';

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'board'
  );
}

function downloadRulesJson(board: Board): void {
  const blob = new Blob([exportAutomationRules(board)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `kando-automation-${slugify(board.title)}.json`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function activeLists(board: Board) {
  return board.lists.filter((list) => !list.archived);
}

function defaultTrigger(type: AutomationTriggerType): AutomationTrigger {
  switch (type) {
    case 'card_moved_to_list':
    case 'card_moved_out_of_list':
      return { type, listId: '' };
    case 'label_added':
    case 'label_removed':
      return { type, labelId: '' };
    case 'member_assigned':
      return { type, memberId: '' };
    case 'priority_changed':
      return { type };
    case 'custom_field_changed':
      return { type, fieldId: '' };
    case 'due_reached':
      return { type, mode: 'within', days: 2 };
    case 'scheduled':
      return { type, time: '09:00' };
    default:
      return { type };
  }
}

function defaultCondition(type: AutomationConditionType): AutomationCondition {
  const base: AutomationCondition = { id: makeId('condition'), type };
  switch (type) {
    case 'has_label':
    case 'not_has_label':
      return { ...base, labelId: '' };
    case 'in_list':
      return { ...base, listId: '' };
    case 'assigned_to':
      return { ...base, memberId: '' };
    case 'priority_is':
      return { ...base, priority: 'high' };
    case 'due_within':
      return { ...base, days: 3 };
    case 'field_equals':
      return { ...base, fieldId: '', value: '' };
    case 'title_contains':
      return { ...base, text: '' };
    default:
      return base;
  }
}

function defaultAction(type: AutomationActionType): AutomationAction {
  const base: AutomationAction = { id: makeId('action'), type };
  switch (type) {
    case 'move_to_list':
    case 'create_card':
      return { ...base, listId: '' };
    case 'add_label':
    case 'remove_label':
      return { ...base, labelId: '' };
    case 'assign_member':
    case 'unassign_member':
      return { ...base, memberId: '' };
    case 'set_priority':
      return { ...base, priority: 'high' };
    case 'set_due_days':
      return { ...base, days: 3 };
    case 'add_comment':
      return { ...base, text: '' };
    case 'add_checklist':
      return { ...base, checklistTitle: 'Checklist', items: [] };
    default:
      return base;
  }
}

function cloneRule(rule: AutomationRule): AutomationRule {
  return {
    ...rule,
    trigger: { ...rule.trigger },
    conditions: rule.conditions.map((condition) => ({ ...condition })),
    match: rule.match,
    actions: rule.actions.map((action) => ({
      ...action,
      items: action.items ? [...action.items] : undefined,
    })),
  };
}

/* -------------------------------------------------------------------------- */
/* Builder pieces                                                             */
/* -------------------------------------------------------------------------- */

function TriggerFields({
  trigger,
  board,
  restrictToBasic = false,
  onChange,
}: {
  trigger: AutomationTrigger;
  board: Board;
  restrictToBasic?: boolean;
  onChange: (trigger: AutomationTrigger) => void;
}) {
  const lists = activeLists(board);
  const triggerOptions = restrictToBasic
    ? TRIGGER_OPTIONS.filter((option) => BASIC_AUTOMATION_TRIGGERS.has(option.value))
    : TRIGGER_OPTIONS;
  return (
    <div className="space-y-3">
      <div>
        <label className={LABEL_CLASS} htmlFor="automation-trigger-type">
          When this happens
        </label>
        <select
          id="automation-trigger-type"
          aria-label="Trigger"
          value={trigger.type}
          onChange={(event) =>
            onChange(defaultTrigger(event.target.value as AutomationTriggerType))
          }
          className={`${SELECT_CLASS} mt-1.5`}
        >
          {triggerOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      {trigger.type === 'card_moved_to_list' || trigger.type === 'card_moved_out_of_list' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-list">
            List
          </label>
          <select
            id="automation-trigger-list"
            aria-label="Trigger list"
            value={trigger.listId ?? ''}
            onChange={(event) => onChange({ ...trigger, listId: event.target.value || null })}
            className={`${SELECT_CLASS} mt-1.5`}
          >
            <option value="">Choose a list…</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
              </option>
            ))}
          </select>
          {lists.length === 0 ? (
            <p className="mt-1 text-[11px] text-muted">Add a list to this board first.</p>
          ) : null}
        </div>
      ) : null}

      {trigger.type === 'label_added' || trigger.type === 'label_removed' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-label">
            Label (optional)
          </label>
          <select
            id="automation-trigger-label"
            aria-label="Trigger label"
            value={trigger.labelId ?? ''}
            onChange={(event) => onChange({ ...trigger, labelId: event.target.value || null })}
            className={`${SELECT_CLASS} mt-1.5`}
          >
            <option value="">Any label</option>
            {board.labels.map((label) => (
              <option key={label.id} value={label.id}>
                {label.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {trigger.type === 'member_assigned' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-member">
            Member (optional)
          </label>
          <select
            id="automation-trigger-member"
            aria-label="Trigger member"
            value={trigger.memberId ?? ''}
            onChange={(event) => onChange({ ...trigger, memberId: event.target.value || null })}
            className={`${SELECT_CLASS} mt-1.5`}
          >
            <option value="">Any member</option>
            {board.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {trigger.type === 'priority_changed' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-priority">
            Priority (optional)
          </label>
          <select
            id="automation-trigger-priority"
            aria-label="Trigger priority"
            value={trigger.priority ?? ''}
            onChange={(event) =>
              onChange({
                ...trigger,
                priority: (event.target.value || undefined) as Priority | undefined,
              })
            }
            className={`${SELECT_CLASS} mt-1.5`}
          >
            <option value="">Any priority</option>
            {PRIORITY_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {trigger.type === 'custom_field_changed' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-field">
            Custom field (optional)
          </label>
          <select
            id="automation-trigger-field"
            aria-label="Trigger custom field"
            value={trigger.fieldId ?? ''}
            onChange={(event) => onChange({ ...trigger, fieldId: event.target.value || null })}
            className={`${SELECT_CLASS} mt-1.5`}
          >
            <option value="">Any custom field</option>
            {board.customFields.map((field) => (
              <option key={field.id} value={field.id}>
                {field.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {trigger.type === 'due_reached' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL_CLASS} htmlFor="automation-trigger-due-mode">
              Due date reached
            </label>
            <select
              id="automation-trigger-due-mode"
              aria-label="Due-reached mode"
              value={trigger.mode === 'overdue' ? 'overdue' : 'within'}
              onChange={(event) =>
                onChange({
                  ...trigger,
                  mode: event.target.value as 'overdue' | 'within',
                  days: trigger.days ?? 2,
                })
              }
              className={`${SELECT_CLASS} mt-1.5`}
            >
              <option value="overdue">Is overdue</option>
              <option value="within">Is due within N days</option>
            </select>
          </div>
          {trigger.mode !== 'overdue' ? (
            <div>
              <label className={LABEL_CLASS} htmlFor="automation-trigger-days">
                Days before the due date
              </label>
              <input
                id="automation-trigger-days"
                type="number"
                min={0}
                max={365}
                aria-label="Due-reached days"
                value={trigger.days ?? 2}
                onChange={(event) =>
                  onChange({ ...trigger, days: Number(event.target.value) })
                }
                className={`${INPUT_CLASS} mt-1.5`}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {trigger.type === 'scheduled' ? (
        <div>
          <label className={LABEL_CLASS} htmlFor="automation-trigger-time">
            Time each day
          </label>
          <input
            id="automation-trigger-time"
            type="time"
            aria-label="Scheduled time"
            value={trigger.time ?? '09:00'}
            onChange={(event) => onChange({ ...trigger, time: event.target.value })}
            className={`${INPUT_CLASS} mt-1.5`}
          />
          <p className="mt-1 text-[11px] leading-relaxed text-muted">
            Runs once a day at this time, as soon as Kando is open.
          </p>
        </div>
      ) : null}

      {['card_created', 'checklist_completed', 'comment_posted', 'due_date_changed'].includes(
        trigger.type,
      ) ? (
        <p className="rounded-xl bg-canvas/70 px-3 py-2 text-[11.5px] leading-relaxed text-muted">
          {trigger.type === 'card_created'
            ? 'Fires when any new card is added to this board.'
            : trigger.type === 'checklist_completed'
              ? 'Fires when every item in a checklist is ticked.'
              : trigger.type === 'comment_posted'
                ? 'Fires when a comment is added to a card.'
                : 'Fires when a due date is set or changed.'}
        </p>
      ) : null}
    </div>
  );
}

function ConditionFields({
  condition,
  index,
  board,
  onChange,
  onRemove,
}: {
  condition: AutomationCondition;
  index: number;
  board: Board;
  onChange: (condition: AutomationCondition) => void;
  onRemove: () => void;
}) {
  const n = index + 1;
  const lists = activeLists(board);
  const selectedField = board.customFields.find((field) => field.id === condition.fieldId);
  const valuePlaceholder =
    selectedField?.type === 'checkbox'
      ? 'true or false'
      : selectedField?.type === 'dropdown' && selectedField.options.length > 0
        ? `One of: ${selectedField.options.join(', ')}`
        : selectedField?.type === 'number'
          ? 'Number'
          : selectedField?.type === 'date'
            ? 'YYYY-MM-DD'
            : 'Value';

  return (
    <div className="rounded-2xl border border-line bg-canvas/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">
          Condition {n}
        </span>
        <button
          type="button"
          aria-label={`Remove condition ${n}`}
          onClick={onRemove}
          className={DANGER_BUTTON}
        >
          <Trash2 size={13} aria-hidden="true" />
          Remove
        </button>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,230px)_minmax(0,1fr)]">
        <select
          aria-label={`Condition ${n} type`}
          value={condition.type}
          onChange={(event) =>
            onChange({
              ...defaultCondition(event.target.value as AutomationConditionType),
              id: condition.id,
            })
          }
          className={SELECT_CLASS}
        >
          {CONDITION_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <div>
          {condition.type === 'has_label' || condition.type === 'not_has_label' ? (
            <select
              aria-label={`Condition ${n} label`}
              value={condition.labelId ?? ''}
              onChange={(event) => onChange({ ...condition, labelId: event.target.value || null })}
              className={SELECT_CLASS}
            >
              <option value="">Choose a label…</option>
              {board.labels.map((label) => (
                <option key={label.id} value={label.id}>
                  {label.name}
                </option>
              ))}
            </select>
          ) : null}

          {condition.type === 'in_list' ? (
            <select
              aria-label={`Condition ${n} list`}
              value={condition.listId ?? ''}
              onChange={(event) => onChange({ ...condition, listId: event.target.value || null })}
              className={SELECT_CLASS}
            >
              <option value="">Choose a list…</option>
              {lists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.title}
                </option>
              ))}
            </select>
          ) : null}

          {condition.type === 'assigned_to' ? (
            <select
              aria-label={`Condition ${n} member`}
              value={condition.memberId ?? ''}
              onChange={(event) => onChange({ ...condition, memberId: event.target.value || null })}
              className={SELECT_CLASS}
            >
              <option value="">Choose a member…</option>
              {board.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          ) : null}

          {condition.type === 'priority_is' ? (
            <select
              aria-label={`Condition ${n} priority`}
              value={condition.priority ?? 'high'}
              onChange={(event) =>
                onChange({ ...condition, priority: event.target.value as Priority })
              }
              className={SELECT_CLASS}
            >
              {PRIORITY_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          ) : null}

          {condition.type === 'due_within' ? (
            <div className="flex items-center gap-2">
              <span className="text-[12px] font-semibold text-ink-soft">Within</span>
              <input
                type="number"
                min={0}
                max={365}
                aria-label={`Condition ${n} days`}
                value={condition.days ?? 3}
                onChange={(event) => onChange({ ...condition, days: Number(event.target.value) })}
                className={`${INPUT_CLASS} w-24`}
              />
              <span className="text-[12px] font-semibold text-ink-soft">days</span>
            </div>
          ) : null}

          {condition.type === 'is_overdue' || condition.type === 'has_incomplete_checklist' ? (
            <p className="flex h-10 items-center rounded-xl bg-surface/70 px-3 text-[12px] text-muted">
              {condition.type === 'is_overdue'
                ? 'Matches cards past their due date.'
                : 'Matches cards with at least one unticked checklist item.'}
            </p>
          ) : null}

          {condition.type === 'field_equals' ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label={`Condition ${n} field`}
                value={condition.fieldId ?? ''}
                onChange={(event) =>
                  onChange({ ...condition, fieldId: event.target.value || null, value: '' })
                }
                className={SELECT_CLASS}
              >
                <option value="">Choose a field…</option>
                {board.customFields.map((field) => (
                  <option key={field.id} value={field.id}>
                    {field.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                aria-label={`Condition ${n} value`}
                placeholder={valuePlaceholder}
                value={condition.value ?? ''}
                onChange={(event) => onChange({ ...condition, value: event.target.value })}
                className={INPUT_CLASS}
              />
            </div>
          ) : null}

          {condition.type === 'title_contains' ? (
            <input
              type="text"
              aria-label={`Condition ${n} text`}
              placeholder="Text to find in the title"
              value={condition.text ?? ''}
              onChange={(event) => onChange({ ...condition, text: event.target.value })}
              className={INPUT_CLASS}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ActionFields({
  action,
  index,
  board,
  restrictToBasic = false,
  onChange,
}: {
  action: AutomationAction;
  index: number;
  board: Board;
  restrictToBasic?: boolean;
  onChange: (action: AutomationAction) => void;
}) {
  const n = index + 1;
  const lists = activeLists(board);
  const actionOptions = restrictToBasic
    ? ACTION_OPTIONS.filter((option) => BASIC_AUTOMATION_ACTIONS.has(option.value))
    : ACTION_OPTIONS;

  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
      <select
        aria-label={`Action ${n} type`}
        value={action.type}
        onChange={(event) =>
          onChange({
            ...defaultAction(event.target.value as AutomationActionType),
            id: action.id,
          })
        }
        className={SELECT_CLASS}
      >
        {actionOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>

      <div className="space-y-2">
        {action.type === 'move_to_list' || action.type === 'create_card' ? (
          <select
            aria-label={`Action ${n} list`}
            value={action.listId ?? ''}
            onChange={(event) => onChange({ ...action, listId: event.target.value || null })}
            className={SELECT_CLASS}
          >
            <option value="">Choose a list…</option>
            {lists.map((list) => (
              <option key={list.id} value={list.id}>
                {list.title}
              </option>
            ))}
          </select>
        ) : null}

        {action.type === 'create_card' ? (
          <>
            <input
              type="text"
              aria-label={`Action ${n} title`}
              placeholder="New card title"
              maxLength={140}
              value={action.title ?? ''}
              onChange={(event) => onChange({ ...action, title: event.target.value })}
              className={INPUT_CLASS}
            />
            <input
              type="text"
              aria-label={`Action ${n} description`}
              placeholder="Description (optional)"
              value={action.text ?? ''}
              onChange={(event) => onChange({ ...action, text: event.target.value })}
              className={INPUT_CLASS}
            />
          </>
        ) : null}

        {action.type === 'add_label' || action.type === 'remove_label' ? (
          <div>
            <select
              aria-label={`Action ${n} label`}
              value={action.labelId ?? ''}
              onChange={(event) => onChange({ ...action, labelId: event.target.value || null })}
              className={SELECT_CLASS}
            >
              <option value="">Choose a label…</option>
              {board.labels.map((label) => (
                <option key={label.id} value={label.id}>
                  {label.name}
                </option>
              ))}
            </select>
            {board.labels.length === 0 ? (
              <p className="mt-1 text-[11px] text-muted">Add a label in board settings first.</p>
            ) : null}
            {action.type === 'add_label' && !action.labelId && action.labelName ? (
              <p className="mt-1 text-[11px] text-muted">
                Adds label “{action.labelName}” by name.
              </p>
            ) : null}
          </div>
        ) : null}

        {action.type === 'assign_member' || action.type === 'unassign_member' ? (
          <div>
            <select
              aria-label={`Action ${n} member`}
              value={action.memberId ?? ''}
              onChange={(event) => onChange({ ...action, memberId: event.target.value || null })}
              className={SELECT_CLASS}
            >
              <option value="">Choose a member…</option>
              {board.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
            {board.members.length === 0 ? (
              <p className="mt-1 text-[11px] text-muted">Add a member to this board first.</p>
            ) : null}
          </div>
        ) : null}

        {action.type === 'set_priority' ? (
          <select
            aria-label={`Action ${n} priority`}
            value={action.priority ?? 'high'}
            onChange={(event) =>
              onChange({ ...action, priority: event.target.value as Priority })
            }
            className={SELECT_CLASS}
          >
            {PRIORITY_CHOICES.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        ) : null}

        {action.type === 'set_due_days' ? (
          <div className="flex items-center gap-2">
            <span className="text-[12px] font-semibold text-ink-soft">In</span>
            <input
              type="number"
              min={0}
              max={365}
              aria-label={`Action ${n} days`}
              value={action.days ?? 3}
              onChange={(event) => onChange({ ...action, days: Number(event.target.value) })}
              className={`${INPUT_CLASS} w-24`}
            />
            <span className="text-[12px] font-semibold text-ink-soft">days from now</span>
          </div>
        ) : null}

        {action.type === 'add_comment' ? (
          <textarea
            aria-label={`Action ${n} comment`}
            placeholder="Comment text"
            rows={2}
            value={action.text ?? ''}
            onChange={(event) => onChange({ ...action, text: event.target.value })}
            className={`${INPUT_CLASS} h-auto resize-y py-2`}
          />
        ) : null}

        {action.type === 'add_checklist' ? (
          <div className="space-y-2">
            <input
              type="text"
              aria-label={`Action ${n} checklist title`}
              placeholder="Checklist title"
              value={action.checklistTitle ?? ''}
              onChange={(event) => onChange({ ...action, checklistTitle: event.target.value })}
              className={INPUT_CLASS}
            />
            <textarea
              aria-label={`Action ${n} items`}
              placeholder={'One item per line\nConfirm the owner\nShare the update'}
              rows={3}
              value={(action.items ?? []).join('\n')}
              onChange={(event) =>
                onChange({ ...action, items: event.target.value.split('\n') })
              }
              className={`${INPUT_CLASS} h-auto resize-y py-2`}
            />
            <p className="text-[11px] text-muted">Write one checklist item per line.</p>
          </div>
        ) : null}

        {['archive_card', 'duplicate_card', 'watch_card', 'vote_card'].includes(action.type) ? (
          <p className="flex min-h-10 items-center rounded-xl bg-surface/70 px-3 text-[12px] text-muted">
            {action.type === 'archive_card'
              ? 'Archives the card after the earlier actions run.'
              : action.type === 'duplicate_card'
                ? 'Creates a copy of the card on the same list.'
                : action.type === 'watch_card'
                  ? 'The Automation watcher starts watching the card.'
                  : 'Adds one vote from Automation.'}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Main panel                                                                 */
/* -------------------------------------------------------------------------- */

export function AutomationPanel({
  board,
  now,
  readOnly = false,
  canUseAdvanced = true,
  onClose,
  onChange,
}: AutomationPanelProps) {
  const [view, setView] = useState<PanelView>('list');
  const [tab, setTab] = useState<PanelTab>('rules');
  const [draft, setDraft] = useState<AutomationRule | null>(null);
  const [draftIsNew, setDraftIsNew] = useState(true);
  const [builderErrors, setBuilderErrors] = useState<string[]>([]);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const rules = board.automation?.rules ?? [];
  const log = board.automation?.log ?? [];
  const advancedLocked = !canUseAdvanced;
  const restrictBuilder = advancedLocked && (draftIsNew || !draft || !isAdvancedAutomationRule(draft));
  const runsToday = runsLast24Hours(board.automation, undefined, now);
  const existingNames = useMemo(() => new Set(rules.map((rule) => rule.name)), [rules]);

  const importResult = useMemo(() => {
    if (!importText.trim()) return null;
    return parseAutomationImport(importText, new Date());
  }, [importText]);

  const preview = useMemo(() => {
    if (!draft) return '';
    const when = describeTrigger(draft.trigger, board);
    const ifPart =
      draft.conditions.length === 0
        ? 'if no conditions'
        : `if ${draft.conditions
            .map((condition) => describeCondition(condition, board))
            .join(draft.match === 'any' ? ' or ' : ' and ')}`;
    const thenPart =
      draft.actions.length === 0
        ? 'then …'
        : `then ${draft.actions
            .map((action) => describeAction(action, board))
            .join(', then ')}`;
    return `When ${when}, ${ifPart}, ${thenPart}.`;
  }, [draft, board]);

  const openBuilder = (rule: AutomationRule | null) => {
    setBuilderErrors([]);
    setDraftIsNew(rule === null);
    setDraft(rule ? cloneRule(rule) : createRuleDraft(board, new Date()));
    setView('builder');
  };

  const closeBuilder = () => {
    setDraft(null);
    setBuilderErrors([]);
    setView('list');
    setTab('rules');
  };

  const saveDraft = () => {
    if (!draft) return;
    const errors = validateAutomationRule(draft);
    if (advancedLocked && draftIsNew && isAdvancedAutomationRule(draft)) {
      errors.push('Advanced automation needs Pro or Team.');
    }
    if (errors.length > 0) {
      setBuilderErrors(errors);
      return;
    }
    const next: AutomationRule = { ...draft, name: draft.name.trim() };
    onChange(
      (state) => updateAutomationRule(state, board.id, next, new Date()),
      draftIsNew ? `Create automation rule “${next.name}”` : `Edit automation rule “${next.name}”`,
    );
    closeBuilder();
  };

  const handleImport = () => {
    if (advancedLocked) return;
    if (!importResult || !importResult.ok) return;
    const count = importResult.rules.length;
    onChange(
      (state) => importAutomationRules(state, board.id, importResult.rules, importMode, new Date()),
      `Import automation rules (${count})`,
    );
    setImportText('');
    setImportMode('merge');
    closeBuilder();
  };

  const onFilePicked = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
    } catch {
      setImportText('');
    }
  };

  const tabButtonClass = (selected: boolean) =>
    `inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
      selected ? 'bg-ink text-paper shadow-sm' : 'text-ink-soft hover:bg-surface hover:text-ink'
    }`;

  return (
    <Modal
      onClose={onClose}
      labelledBy="automation-title"
      overlayClassName="max-sm:p-2"
      panelClassName="max-w-[980px] max-sm:max-h-[96dvh] max-sm:rounded-[24px] sm:max-h-[92dvh]"
    >
      <div className="flex min-h-0 flex-col" data-testid="automation-panel">
        <div className="flex flex-none items-center justify-between gap-3 border-b border-line/80 px-5 py-3.5 sm:px-7">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-2xl bg-ember-soft text-ember-strong">
              <Zap size={17} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">
                {board.title}
              </p>
              <h2
                id="automation-title"
                className="break-words font-display text-[23px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Automation
              </h2>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close automation"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-4 sm:px-7">
          <div
            role="note"
            className="flex items-start gap-2.5 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-[#71500A]"
          >
            <Clock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
            <p>
              Rules run only while Kando is open in this browser. No rules run while the app is
              closed. Due-date and scheduled rules are checked when Kando opens and every few
              minutes while it stays open.
            </p>
          </div>

          {advancedLocked ? (
            <div
              role="note"
              data-testid="automation-upgrade-note"
              className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[12px] font-semibold leading-relaxed text-ink-soft"
            >
              <p>
                Advanced automation needs Pro or Team. Free includes basic rules: one trigger, no
                conditions, one action. Existing rules stay editable.
              </p>
              <a href="/billing" className="shrink-0 font-bold text-ember-strong underline">
                See plans
              </a>
            </div>
          ) : null}

          {view === 'list' ? (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Automation sections"
                  className="flex items-center gap-0.5 rounded-full border border-line bg-canvas/70 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'rules'}
                    onClick={() => setTab('rules')}
                    className={tabButtonClass(tab === 'rules')}
                  >
                    Rules ({rules.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'log'}
                    onClick={() => setTab('log')}
                    className={tabButtonClass(tab === 'log')}
                  >
                    Run log ({log.length})
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!readOnly ? (
                    <>
                      <button type="button" onClick={() => openBuilder(null)} className={PRIMARY_BUTTON}>
                        <Plus size={15} aria-hidden="true" />
                        New rule
                      </button>
                      {advancedLocked ? (
                        <a href="/billing" className={SECONDARY_BUTTON}>
                          <Upload size={14} aria-hidden="true" />
                          Import · Pro
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setImportText('');
                            setImportMode('merge');
                            setView('import');
                          }}
                          className={SECONDARY_BUTTON}
                        >
                          <Upload size={14} aria-hidden="true" />
                          Import
                        </button>
                      )}
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => {
                      downloadRulesJson(board);
                      setExportNotice('Rules JSON downloaded.');
                    }}
                    className={SECONDARY_BUTTON}
                  >
                    <Download size={14} aria-hidden="true" />
                    Export rules
                  </button>
                </div>
              </div>
              {exportNotice ? (
                <p role="status" className="mt-2 text-[11.5px] font-semibold text-fern">
                  {exportNotice}
                </p>
              ) : null}

              {tab === 'rules' ? (
                <div className="mt-4 space-y-6">
                  <section aria-labelledby="automation-templates-heading">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3
                        id="automation-templates-heading"
                        className="font-display text-[18px] font-semibold tracking-[-0.01em] text-ink"
                      >
                        Templates
                      </h3>
                      <p className="text-[11.5px] text-muted">Add a ready rule with one click.</p>
                    </div>
                    <div className="mt-2.5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {AUTOMATION_TEMPLATES.map((template) => {
                        const added = existingNames.has(template.name);
                        const reason = templateUnavailableReason(board, template.id);
                        const locked = advancedLocked && templateIsAdvanced(template.id);
                        const disabled = readOnly || added || Boolean(reason) || locked;
                        return (
                          <div
                            key={template.id}
                            className="flex h-full flex-col justify-between gap-3 rounded-2xl border border-line bg-paper p-3.5"
                          >
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-[12.5px] font-bold leading-snug text-ink">
                                  {template.name}
                                </h4>
                                {locked ? (
                                  <span className="rounded-full bg-ember-soft px-2 py-0.5 text-[10px] font-bold text-ember-strong">
                                    Pro
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">
                                {locked
                                  ? 'Advanced automation needs Pro or Team.'
                                  : (reason ?? template.description)}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Add template ${template.name}`}
                              disabled={disabled}
                              title={
                                locked
                                  ? 'Advanced automation needs Pro or Team.'
                                  : added
                                    ? 'This template rule is already on the board.'
                                    : (reason ?? undefined)
                              }
                              onClick={() =>
                                onChange(
                                  (state) => addTemplateRule(state, board.id, template.id, new Date()),
                                  `Add template “${template.name}”`,
                                )
                              }
                              className={`${SMALL_BUTTON} self-start`}
                            >
                              {added ? (
                                <>
                                  <Check size={13} aria-hidden="true" />
                                  Added
                                </>
                              ) : locked ? (
                                <>
                                  <Lock size={13} aria-hidden="true" />
                                  Pro
                                </>
                              ) : (
                                <>
                                  <Plus size={13} aria-hidden="true" />
                                  Add
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section aria-labelledby="automation-rules-heading">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3
                        id="automation-rules-heading"
                        className="font-display text-[18px] font-semibold tracking-[-0.01em] text-ink"
                      >
                        Rules ({rules.length})
                      </h3>
                      <p className="text-[11.5px] text-muted">
                        {rules.filter((rule) => rule.enabled).length} enabled
                      </p>
                    </div>
                    {rules.length === 0 ? (
                      <div className="mt-2.5 rounded-2xl border border-dashed border-line-strong bg-paper/70 px-4 py-7 text-center">
                        <p className="font-display text-[18px] font-semibold text-ink">
                          No rules yet.
                        </p>
                        <p className="mt-1 text-[12.5px] text-muted">
                          Add a template above or create a blank rule.
                        </p>
                        {!readOnly ? (
                          <button
                            type="button"
                            onClick={() => openBuilder(null)}
                            className={`${PRIMARY_BUTTON} mt-3`}
                          >
                            <Plus size={15} aria-hidden="true" />
                            New rule
                          </button>
                        ) : null}
                      </div>
                    ) : (
                      <ul className="mt-2.5 space-y-3">
                        {rules.map((rule) => {
                          const ruleRuns = runsLast24Hours(board.automation, rule.id, now);
                          const conditionText =
                            rule.conditions.length === 0
                              ? 'no conditions — always matches'
                              : rule.conditions
                                  .map((condition) => describeCondition(condition, board))
                                  .join(rule.match === 'any' ? ' or ' : ' and ');
                          return (
                            <li
                              key={rule.id}
                              data-rule-id={rule.id}
                              className="rounded-2xl border border-line bg-paper p-4"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h4 className="font-display text-[18px] font-semibold leading-snug tracking-[-0.01em] text-ink">
                                      {rule.name}
                                    </h4>
                                    <span
                                      className={`inline-flex h-6 items-center rounded-full px-2.5 text-[10.5px] font-bold ${
                                        rule.enabled
                                          ? 'bg-fern-soft text-fern'
                                          : 'bg-canvas text-muted'
                                      }`}
                                    >
                                      {rule.enabled ? 'Enabled' : 'Paused'}
                                    </span>
                                  </div>
                                  <p className="mt-2 text-[12.5px] leading-relaxed text-ink-soft">
                                    <span className="font-bold text-ink">When</span>{' '}
                                    {describeTrigger(rule.trigger, board)}
                                  </p>
                                  <p className="text-[12.5px] leading-relaxed text-ink-soft">
                                    <span className="font-bold text-ink">If</span> {conditionText}
                                  </p>
                                  <p className="text-[12.5px] leading-relaxed text-ink-soft">
                                    <span className="font-bold text-ink">Then</span>{' '}
                                    {rule.actions
                                      .map(
                                        (action, index) =>
                                          `${index + 1}. ${describeAction(action, board)}`,
                                      )
                                      .join(' · ')}
                                  </p>
                                  <p className="mt-2 text-[11px] font-semibold text-muted">
                                    {ruleRuns} {ruleRuns === 1 ? 'run' : 'runs'} in the last 24 hours
                                  </p>
                                </div>
                              </div>
                              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={rule.enabled}
                                    aria-label={`Enable rule ${rule.name}`}
                                    disabled={readOnly}
                                    onClick={() =>
                                      onChange(
                                        (state) =>
                                          setAutomationRuleEnabled(
                                            state,
                                            board.id,
                                            rule.id,
                                            !rule.enabled,
                                            new Date(),
                                          ),
                                        rule.enabled
                                          ? `Pause rule “${rule.name}”`
                                          : `Enable rule “${rule.name}”`,
                                      )
                                    }
                                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${
                                      rule.enabled ? 'bg-fern' : 'bg-line-strong'
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`inline-block h-4 w-4 transform rounded-full bg-surface shadow transition ${
                                        rule.enabled ? 'translate-x-6' : 'translate-x-1'
                                      }`}
                                    />
                                  </button>
                                  <span className="text-[11.5px] font-bold text-ink-soft">
                                    {rule.enabled ? 'On' : 'Off'}
                                  </span>
                                </div>
                                {!readOnly ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      aria-label={`Edit rule ${rule.name}`}
                                      onClick={() => openBuilder(rule)}
                                      className={SMALL_BUTTON}
                                    >
                                      <Pencil size={13} aria-hidden="true" />
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Duplicate rule ${rule.name}`}
                                      disabled={advancedLocked && isAdvancedAutomationRule(rule)}
                                      title={
                                        advancedLocked && isAdvancedAutomationRule(rule)
                                          ? 'Advanced automation needs Pro or Team.'
                                          : undefined
                                      }
                                      onClick={() =>
                                        onChange(
                                          (state) =>
                                            duplicateAutomationRule(
                                              state,
                                              board.id,
                                              rule.id,
                                              new Date(),
                                            ),
                                          `Duplicate automation rule “${rule.name}”`,
                                        )
                                      }
                                      className={SMALL_BUTTON}
                                    >
                                      <Copy size={13} aria-hidden="true" />
                                      Duplicate
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`Delete rule ${rule.name}`}
                                      onClick={() =>
                                        onChange(
                                          (state) => deleteAutomationRule(state, board.id, rule.id),
                                          `Delete automation rule “${rule.name}”`,
                                        )
                                      }
                                      className={DANGER_BUTTON}
                                    >
                                      <Trash2 size={13} aria-hidden="true" />
                                      Delete
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>
              ) : (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12.5px] font-bold text-ink-soft">
                      {runsToday} {runsToday === 1 ? 'run' : 'runs'} in the last 24 hours
                    </p>
                    {!readOnly ? (
                      <button
                        type="button"
                        aria-label="Clear automation log"
                        disabled={log.length === 0}
                        onClick={() =>
                          onChange(
                            (state) => clearAutomationLog(state, board.id),
                            'Clear automation log',
                          )
                        }
                        className={DANGER_BUTTON}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Clear log
                      </button>
                    ) : null}
                  </div>
                  {log.length === 0 ? (
                    <div className="mt-3 rounded-2xl border border-dashed border-line-strong bg-paper/70 px-4 py-8 text-center">
                      <p className="font-display text-[18px] font-semibold text-ink">No runs yet.</p>
                      <p className="mt-1 text-[12.5px] text-muted">
                        Runs appear here when a rule fires.
                      </p>
                    </div>
                  ) : (
                    <ul className="mt-3 space-y-3" aria-label="Automation run log">
                      {[...log].reverse().map((run) => (
                        <li key={run.id} className="rounded-2xl border border-line bg-paper p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-bold ${
                                  run.status === 'ok'
                                    ? 'bg-fern-soft text-fern'
                                    : 'bg-ember-soft text-ember-strong'
                                }`}
                              >
                                {run.status === 'ok' ? (
                                  <Check size={12} aria-hidden="true" />
                                ) : (
                                  <TriangleAlert size={12} aria-hidden="true" />
                                )}
                                {run.status === 'ok' ? 'OK' : 'Error'}
                              </span>
                              <p className="text-[13px] font-bold text-ink">{run.ruleName}</p>
                            </div>
                            <time
                              dateTime={run.at}
                              title={formatFullTimestamp(run.at)}
                              className="text-[11px] font-semibold text-muted"
                            >
                              {formatTimestamp(run.at, now)}
                            </time>
                          </div>
                          <dl className="mt-2 space-y-1 text-[12px] leading-relaxed text-ink-soft">
                            <div className="flex flex-wrap gap-1">
                              <dt className="font-bold text-ink">Card:</dt>
                              <dd>{run.cardTitle || 'Unknown card'}</dd>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              <dt className="font-bold text-ink">Trigger:</dt>
                              <dd>{run.trigger || '—'}</dd>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              <dt className="font-bold text-ink">Actions taken:</dt>
                              <dd>
                                {run.actions.length > 0
                                  ? run.actions.join('; ')
                                  : 'No actions recorded'}
                              </dd>
                            </div>
                            {run.status === 'error' && run.message ? (
                              <div className="flex flex-wrap gap-1 text-[#9F2C16]">
                                <dt className="font-bold">Error:</dt>
                                <dd>{run.message}</dd>
                              </div>
                            ) : null}
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          ) : null}

          {view === 'builder' && draft ? (
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={closeBuilder} className={SECONDARY_BUTTON}>
                  ← Back to rules
                </button>
                <h3 className="font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
                  {draftIsNew ? 'New rule' : 'Edit rule'}
                </h3>
              </div>

              <div className="mt-4 space-y-4">
                <div>
                  <label htmlFor="automation-rule-name" className={LABEL_CLASS}>
                    Rule name
                  </label>
                  <input
                    id="automation-rule-name"
                    type="text"
                    maxLength={80}
                    placeholder="For example: Moved to Done: archive after adding comment"
                    value={draft.name}
                    onChange={(event) =>
                      setDraft((current) =>
                        current ? { ...current, name: event.target.value } : current,
                      )
                    }
                    className={`${INPUT_CLASS} mt-1.5`}
                  />
                </div>

                <section className="rounded-2xl border border-line bg-paper p-4">
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
                      1
                    </span>
                    <h4 className="font-display text-[19px] font-semibold text-ink">When</h4>
                  </div>
                  <div className="mt-3">
                    <TriggerFields
                      trigger={draft.trigger}
                      board={board}
                      restrictToBasic={restrictBuilder}
                      onChange={(trigger) =>
                        setDraft((current) => (current ? { ...current, trigger } : current))
                      }
                    />
                  </div>
                </section>

                <section className="rounded-2xl border border-line bg-paper p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
                        2
                      </span>
                      <h4 className="font-display text-[19px] font-semibold text-ink">If</h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <label htmlFor="automation-match" className="sr-only">
                        Match conditions
                      </label>
                      <select
                        id="automation-match"
                        aria-label="Match conditions"
                        value={draft.match}
                        onChange={(event) =>
                          setDraft((current) =>
                            current
                              ? { ...current, match: event.target.value as 'all' | 'any' }
                              : current,
                          )
                        }
                        className={`${SELECT_CLASS} h-9 w-auto`}
                      >
                        <option value="all">Match all conditions</option>
                        <option value="any">Match any condition</option>
                      </select>
                    </div>
                  </div>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                    Conditions are optional. With no conditions the rule matches every card the
                    trigger touches.
                  </p>
                  {draft.conditions.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {draft.conditions.map((condition, index) => (
                        <ConditionFields
                          key={condition.id}
                          condition={condition}
                          index={index}
                          board={board}
                          onChange={(next) =>
                            setDraft((current) =>
                              current
                                ? {
                                    ...current,
                                    conditions: current.conditions.map((item, itemIndex) =>
                                      itemIndex === index ? next : item,
                                    ),
                                  }
                                : current,
                            )
                          }
                          onRemove={() =>
                            setDraft((current) =>
                              current
                                ? {
                                    ...current,
                                    conditions: current.conditions.filter(
                                      (_, itemIndex) => itemIndex !== index,
                                    ),
                                  }
                                : current,
                            )
                          }
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl border border-dashed border-line-strong px-3 py-3 text-center text-[12px] text-muted">
                      No conditions yet — this rule always matches.
                    </p>
                  )}
                  {restrictBuilder ? (
                    <p className="mt-3 text-[11.5px] font-semibold text-muted">
                      Conditions need Pro or Team.
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((current) =>
                          current
                            ? {
                                ...current,
                                conditions: [...current.conditions, defaultCondition('has_label')],
                              }
                            : current,
                        )
                      }
                      className={`${SECONDARY_BUTTON} mt-3`}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add condition
                    </button>
                  )}
                </section>

                <section className="rounded-2xl border border-line bg-paper p-4">
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
                      3
                    </span>
                    <h4 className="font-display text-[19px] font-semibold text-ink">Then</h4>
                  </div>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                    Actions run from top to bottom. Use the arrows to change their order.
                  </p>
                  {draft.actions.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {draft.actions.map((action, index) => (
                        <div
                          key={action.id}
                          className="rounded-2xl border border-line bg-canvas/40 p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">
                              Action {index + 1}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Move action ${index + 1} up`}
                                disabled={index === 0}
                                onClick={() =>
                                  setDraft((current) => {
                                    if (!current) return current;
                                    const actions = [...current.actions];
                                    const target = index - 1;
                                    if (target < 0) return current;
                                    [actions[index], actions[target]] = [
                                      actions[target],
                                      actions[index],
                                    ];
                                    return { ...current, actions };
                                  })
                                }
                                className="grid h-8 w-8 place-items-center rounded-full border border-line-strong bg-surface text-ink transition hover:bg-canvas disabled:opacity-35"
                              >
                                <ArrowUp size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move action ${index + 1} down`}
                                disabled={index === draft.actions.length - 1}
                                onClick={() =>
                                  setDraft((current) => {
                                    if (!current) return current;
                                    const actions = [...current.actions];
                                    const target = index + 1;
                                    if (target >= actions.length) return current;
                                    [actions[index], actions[target]] = [
                                      actions[target],
                                      actions[index],
                                    ];
                                    return { ...current, actions };
                                  })
                                }
                                className="grid h-8 w-8 place-items-center rounded-full border border-line-strong bg-surface text-ink transition hover:bg-canvas disabled:opacity-35"
                              >
                                <ArrowDown size={14} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove action ${index + 1}`}
                                onClick={() =>
                                  setDraft((current) =>
                                    current
                                      ? {
                                          ...current,
                                          actions: current.actions.filter(
                                            (_, itemIndex) => itemIndex !== index,
                                          ),
                                        }
                                      : current,
                                  )
                                }
                                className={DANGER_BUTTON}
                              >
                                <Trash2 size={13} aria-hidden="true" />
                                Remove
                              </button>
                            </div>
                          </div>
                          <div className="mt-2">
                            <ActionFields
                              action={action}
                              index={index}
                              board={board}
                              restrictToBasic={restrictBuilder}
                              onChange={(next) =>
                                setDraft((current) =>
                                  current
                                    ? {
                                        ...current,
                                        actions: current.actions.map((item, itemIndex) =>
                                          itemIndex === index ? next : item,
                                        ),
                                      }
                                    : current,
                                )
                              }
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-xl border border-dashed border-line-strong px-3 py-3 text-center text-[12px] text-muted">
                      No actions yet. Add at least one action.
                    </p>
                  )}
                  {!restrictBuilder || draft.actions.length === 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((current) =>
                          current
                            ? {
                                ...current,
                                actions: [...current.actions, defaultAction('add_comment')],
                              }
                            : current,
                        )
                      }
                      className={`${SECONDARY_BUTTON} mt-3`}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add action
                    </button>
                  ) : restrictBuilder ? (
                    <p className="mt-3 text-[11.5px] font-semibold text-muted">
                      One action per rule on Free. Multiple actions need Pro or Team.
                    </p>
                  ) : null}
                </section>

                <div className="rounded-2xl border border-line bg-canvas/60 px-4 py-3">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
                    Rule preview
                  </p>
                  <p aria-live="polite" className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                    {preview}
                  </p>
                </div>

                {builderErrors.length > 0 ? (
                  <div
                    role="alert"
                    className="rounded-2xl border border-[#E9B3A2] bg-[#FCE8E2] px-4 py-3 text-[12px] font-semibold text-[#8E2B14]"
                  >
                    <p className="flex items-center gap-1.5 font-bold">
                      <TriangleAlert size={14} aria-hidden="true" />
                      Fix these items before saving:
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                      {builderErrors.map((error) => (
                        <li key={error}>{error}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button type="button" onClick={closeBuilder} className={SECONDARY_BUTTON}>
                    Cancel
                  </button>
                  <button type="button" onClick={saveDraft} className={PRIMARY_BUTTON}>
                    <Check size={15} aria-hidden="true" />
                    Save rule
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {view === 'import' && !advancedLocked ? (
            <div className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={closeBuilder} className={SECONDARY_BUTTON}>
                  ← Back to rules
                </button>
                <h3 className="font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
                  Import rules
                </h3>
              </div>
              <div className="mt-4 space-y-4">
                <p className="text-[12.5px] leading-relaxed text-ink-soft">
                  Pick a JSON file exported from Kando, or paste rule JSON below. Rules are checked
                  before they are added. Lists, labels, members and custom fields are matched by
                  their saved ids on this board.
                </p>

                <div>
                  <label htmlFor="automation-import-file" className={LABEL_CLASS}>
                    JSON file
                  </label>
                  <input
                    id="automation-import-file"
                    type="file"
                    accept=".json,application/json"
                    aria-label="Choose automation rules file"
                    onChange={onFilePicked}
                    className="mt-1.5 block w-full cursor-pointer rounded-xl border border-line bg-surface px-3 py-2 text-[12px] text-ink-soft file:mr-3 file:rounded-full file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-[11.5px] file:font-bold file:text-paper"
                  />
                </div>

                <div>
                  <label htmlFor="automation-import-json" className={LABEL_CLASS}>
                    Rules JSON
                  </label>
                  <textarea
                    id="automation-import-json"
                    aria-label="Automation rules JSON"
                    rows={9}
                    value={importText}
                    onChange={(event) => setImportText(event.target.value)}
                    placeholder={'{\n  "format": "kando-automation-rules",\n  "version": 1,\n  "rules": [ … ]\n}'}
                    className={`${INPUT_CLASS} mt-1.5 h-auto resize-y py-2 font-mono text-[12px]`}
                  />
                </div>

                <div>
                  <label htmlFor="automation-import-mode" className={LABEL_CLASS}>
                    Import mode
                  </label>
                  <select
                    id="automation-import-mode"
                    aria-label="Import mode"
                    value={importMode}
                    onChange={(event) => setImportMode(event.target.value as ImportMode)}
                    className={`${SELECT_CLASS} mt-1.5`}
                  >
                    <option value="merge">Add to existing rules</option>
                    <option value="replace">Replace existing rules</option>
                  </select>
                </div>

                {importResult && !importResult.ok ? (
                  <p
                    role="alert"
                    className="rounded-2xl border border-[#E9B3A2] bg-[#FCE8E2] px-4 py-3 text-[12px] font-semibold leading-relaxed text-[#8E2B14]"
                  >
                    {importResult.error}
                  </p>
                ) : null}
                {importResult && importResult.ok ? (
                  <p
                    role="status"
                    className="rounded-2xl border border-[#B9DCCB] bg-fern-soft px-4 py-3 text-[12px] font-semibold text-fern"
                  >
                    {importResult.rules.length}{' '}
                    {importResult.rules.length === 1 ? 'valid rule is' : 'valid rules are'} ready to
                    import: {importResult.rules.map((rule) => rule.name).join(', ')}.
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button type="button" onClick={closeBuilder} className={SECONDARY_BUTTON}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!importResult || !importResult.ok}
                    onClick={handleImport}
                    className={PRIMARY_BUTTON}
                  >
                    <Upload size={15} aria-hidden="true" />
                    Import rules
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
