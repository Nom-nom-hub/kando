import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Eye,
  Link2,
  ListTree,
  Play,
  Plus,
  Repeat,
  Square,
  ThumbsUp,
  Timer,
  Trash2,
} from 'lucide-react';
import type {
  Board,
  Card,
  CardLinkType,
  CustomField,
  CustomFieldValue,
  KandoState,
  Priority,
  RecurrenceFrequency,
} from '../types';
import { updateCard } from '../lib/boardState';
import {
  CUSTOM_FIELD_TYPE_LABELS,
  formatCustomFieldValue,
  hasCustomFieldValue,
} from '../lib/customFields';
import { LINK_TYPE_LABELS, getSubtasks, isSubtaskComplete, resolveCardLinks, wouldCreateLinkCycle } from '../lib/links';
import { PRIORITIES, PRIORITY_LABELS } from '../lib/listSort';
import {
  addCardLink,
  addManualTime,
  addSubtask,
  getCardSubtaskProgress,
  removeCardLink,
  setCardCustomField,
  setCardRecurrence,
  setTimeEstimate,
  startTimer,
  stopTimer,
  toggleSubtask,
  toggleVote,
  toggleWatch,
} from '../lib/pro';
import { RECURRENCE_LABELS } from '../lib/recurrence';
import {
  formatMinutes,
  getTrackedMinutes,
  hoursInputToMinutes,
  isOvertime,
  minutesToHoursInput,
} from '../lib/time';

export type CardChange = (updater: (state: KandoState) => KandoState, label?: string) => void;

interface ExtraProps {
  board: Board;
  card: Card;
  displayName: string;
  now: Date;
  readOnly: boolean;
  onChange: CardChange;
}

export function priorityBadgeClass(priority: Priority): string {
  if (priority === 'urgent') return 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]';
  if (priority === 'high') return 'bg-[#FBE9D6] text-[#8A4A12] ring-1 ring-inset ring-[#F0C9A2]';
  if (priority === 'medium') return 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]';
  if (priority === 'low') return 'bg-[#E3EEF8] text-[#2C5A85] ring-1 ring-inset ring-[#B9D3EA]';
  return 'bg-canvas text-ink-soft';
}

export function PriorityControl({
  board,
  card,
  displayName,
  readOnly,
  onChange,
}: ExtraProps) {
  return (
    <div role="group" aria-label="Priority" className="flex flex-wrap gap-1.5">
      {PRIORITIES.map((priority) => {
        const selected = card.priority === priority;
        return (
          <button
            key={priority}
            type="button"
            aria-pressed={selected}
            disabled={readOnly}
            onClick={() =>
              onChange(
                (state) =>
                  updateCard(state, board.id, card.id, { priority }, displayName),
                `Set priority ${PRIORITY_LABELS[priority]}`,
              )
            }
            className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition disabled:opacity-50 ${
              selected
                ? 'border-ink bg-ink text-paper'
                : 'border-line bg-surface text-ink-soft hover:border-line-strong'
            }`}
          >
            {priority !== 'none' ? (
              <span
                className={`h-2 w-2 rounded-full ${
                  priority === 'urgent'
                    ? 'bg-[#C43D22]'
                    : priority === 'high'
                      ? 'bg-[#D97A2B]'
                      : priority === 'medium'
                        ? 'bg-[#D99A1C]'
                        : 'bg-[#4A86C2]'
                }`}
                aria-hidden="true"
              />
            ) : null}
            {PRIORITY_LABELS[priority]}
          </button>
        );
      })}
    </div>
  );
}

export function VotingWatchControls({
  board,
  card,
  viewerKey,
  displayName,
  readOnly,
  onChange,
}: ExtraProps & { viewerKey: string }) {
  const voted = card.votes.includes(viewerKey);
  const watching = card.watchers.includes(viewerKey);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={voted}
        aria-label={voted ? 'Remove vote' : 'Vote for this card'}
        disabled={readOnly}
        onClick={() =>
          onChange(
            (state) => toggleVote(state, board.id, card.id, viewerKey, displayName),
            voted ? 'Remove vote' : 'Vote for card',
          )
        }
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition disabled:opacity-50 ${
          voted
            ? 'border-ember-strong/50 bg-ember-soft text-ink'
            : 'border-line-strong bg-surface text-ink hover:bg-canvas'
        }`}
      >
        <ThumbsUp size={14} aria-hidden="true" />
        {voted ? 'Voted' : 'Vote'}
        <span className="rounded-full bg-ink/[0.08] px-1.5 text-[11px] leading-5">
          {card.votes.length}
        </span>
      </button>
      <button
        type="button"
        aria-pressed={watching}
        aria-label={watching ? 'Stop watching' : 'Watch this card'}
        disabled={readOnly}
        onClick={() =>
          onChange(
            (state) => toggleWatch(state, board.id, card.id, viewerKey, displayName),
            watching ? 'Stop watching card' : 'Watch card',
          )
        }
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition disabled:opacity-50 ${
          watching
            ? 'border-ink bg-ink text-paper'
            : 'border-line-strong bg-surface text-ink hover:bg-canvas'
        }`}
      >
        <Eye size={14} aria-hidden="true" />
        {watching ? 'Watching' : 'Watch'}
      </button>
    </div>
  );
}

function CustomFieldInput({
  field,
  value,
  readOnly,
  onSave,
}: {
  field: CustomField;
  value: CustomFieldValue | undefined;
  readOnly: boolean;
  onSave: (value: CustomFieldValue) => void;
}) {
  if (field.type === 'checkbox') {
    return (
      <label className="mt-1 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink">
        <input
          type="checkbox"
          aria-label={field.name}
          checked={Boolean(value)}
          disabled={readOnly}
          onChange={(event) => onSave(event.target.checked)}
          className="h-4 w-4 accent-[#2F8061]"
        />
        {value ? 'Yes' : 'No'}
      </label>
    );
  }
  if (field.type === 'dropdown') {
    return (
      <select
        aria-label={field.name}
        value={value === null || value === undefined ? '' : String(value)}
        disabled={readOnly}
        onChange={(event) => onSave(event.target.value || null)}
        className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-60"
      >
        <option value="">Not set</option>
        {field.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (field.type === 'date') {
    return (
      <input
        type="date"
        aria-label={field.name}
        value={typeof value === 'string' ? value : ''}
        disabled={readOnly}
        onChange={(event) => onSave(event.target.value || null)}
        className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-60"
      />
    );
  }
  return (
    <input
      key={`${field.id}-${String(value ?? '')}`}
      type={field.type === 'number' ? 'number' : 'text'}
      aria-label={field.name}
      defaultValue={value === null || value === undefined ? '' : String(value)}
      disabled={readOnly}
      placeholder={field.type === 'number' ? '0' : 'Add a value…'}
      onBlur={(event) => {
        const raw = event.target.value;
        if (field.type === 'number') {
          if (raw.trim() === '') onSave(null);
          else {
            const parsed = Number(raw);
            if (Number.isFinite(parsed)) onSave(parsed);
          }
        } else {
          onSave(raw.trim() === '' ? null : raw);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
      className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong disabled:opacity-60"
    />
  );
}

export function CustomFieldsSection({
  board,
  card,
  displayName,
  readOnly,
  onChange,
  onOpenBoardSettings,
}: ExtraProps & { onOpenBoardSettings: () => void }) {
  if (board.customFields.length === 0) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted">No custom fields on this board yet.</p>
        {!readOnly ? (
          <button
            type="button"
            onClick={onOpenBoardSettings}
            className="text-xs font-bold text-ember-strong underline-offset-2 hover:underline"
          >
            Manage custom fields
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {board.customFields.map((field) => (
        <div key={field.id} className="min-w-0">
          <span className="flex items-center gap-1.5 text-[11.5px] font-bold text-ink-soft">
            {field.name}
            <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] text-muted">
              {CUSTOM_FIELD_TYPE_LABELS[field.type]}
            </span>
          </span>
          <CustomFieldInput
            field={field}
            value={card.customFields[field.id]}
            readOnly={readOnly}
            onSave={(value) =>
              onChange(
                (state) =>
                  setCardCustomField(state, board.id, card.id, field.id, value, displayName),
                `Set ${field.name}`,
              )
            }
          />
        </div>
      ))}
    </div>
  );
}

export function RecurrenceSection({ board, card, displayName, readOnly, onChange }: ExtraProps) {
  const frequency = card.recurrence.frequency;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="text-[11.5px] font-bold text-ink-soft">Repeat</span>
        <select
          aria-label="Repeat"
          value={frequency}
          disabled={readOnly}
          onChange={(event) =>
            onChange(
              (state) =>
                setCardRecurrence(
                  state,
                  board.id,
                  card.id,
                  { frequency: event.target.value as RecurrenceFrequency, endDate: card.recurrence.endDate },
                  displayName,
                ),
              'Change repeat',
            )
          }
          className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-60"
        >
          {(Object.keys(RECURRENCE_LABELS) as RecurrenceFrequency[]).map((key) => (
            <option key={key} value={key}>
              {RECURRENCE_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-[11.5px] font-bold text-ink-soft">Repeat until (optional)</span>
        <input
          type="date"
          aria-label="Repeat end date"
          value={card.recurrence.endDate ?? ''}
          disabled={readOnly || frequency === 'none'}
          onChange={(event) =>
            onChange(
              (state) =>
                setCardRecurrence(
                  state,
                  board.id,
                  card.id,
                  { frequency, endDate: event.target.value || null },
                  displayName,
                ),
              'Change repeat end date',
            )
          }
          className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-50"
        />
      </label>
      <p className="text-[11.5px] leading-relaxed text-muted sm:col-span-2">
        Ticking the due date done, or moving this card to a Done list, creates the next copy with a
        fresh checklist.
      </p>
    </div>
  );
}

export function LinksSection({ board, card, displayName, readOnly, onChange }: ExtraProps) {
  const [type, setType] = useState<CardLinkType>('related');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const links = resolveCardLinks(board, card);

  const candidates = useMemo(() => {
    const q = query.trim().replace(/^#/, '').toLowerCase();
    if (!q) return [];
    const results: Card[] = [];
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const item of list.cards) {
        if (item.archived || item.id === card.id) continue;
        if (!item.title.toLowerCase().includes(q)) continue;
        if (item.links.some((link) => link.cardId === card.id && link.type === type)) continue;
        results.push(item);
      }
    }
    return results.slice(0, 6);
  }, [board, card, query, type]);

  const addLink = (target: Card) => {
    if (wouldCreateLinkCycle(board, card.id, target.id, type)) {
      setError('That link would create a dependency loop.');
      return;
    }
    setError(null);
    onChange(
      (state) => addCardLink(state, board.id, card.id, target.id, type, displayName),
      `Link card as ${LINK_TYPE_LABELS[type]}`,
    );
    setQuery('');
  };

  return (
    <div className="space-y-3">
      {links.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
          No linked cards yet. Link related work, or mark what blocks what.
        </p>
      ) : (
        <ul className="space-y-1.5" aria-label="Linked cards">
          {links.map(({ linkId, type: linkType, card: target }) => (
            <li
              key={linkId}
              className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2.5"
            >
              <span
                className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-bold ${
                  linkType === 'blocking'
                    ? 'bg-[#FBF0D2] text-[#71500A]'
                    : linkType === 'blocked_by'
                      ? 'bg-[#FCE5DF] text-[#9F2C16]'
                      : 'bg-canvas text-ink-soft'
                }`}
              >
                {linkType === 'related' ? (
                  <Link2 size={11} aria-hidden="true" />
                ) : (
                  <Ban size={11} aria-hidden="true" />
                )}
                {LINK_TYPE_LABELS[linkType]}
              </span>
              <span className="min-w-0 flex-1 break-words text-[13px] font-bold text-ink">
                {target.title}
              </span>
              {!readOnly ? (
                <button
                  type="button"
                  aria-label={`Remove link to ${target.title}`}
                  onClick={() =>
                    onChange(
                      (state) => removeCardLink(state, board.id, card.id, linkId, displayName),
                      'Remove card link',
                    )
                  }
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {!readOnly ? (
        <div className="rounded-2xl border border-line bg-paper p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="card-link-type" className="sr-only">
              Link type
            </label>
            <select
              id="card-link-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value as CardLinkType);
                setError(null);
              }}
              className="h-9 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition focus:border-ember-strong"
            >
              <option value="related">Related</option>
              <option value="blocking">Blocking</option>
              <option value="blocked_by">Blocked by</option>
            </select>
            <label htmlFor="card-link-search" className="sr-only">
              Search cards to link
            </label>
            <input
              id="card-link-search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setError(null);
              }}
              placeholder="Search cards by title or #…"
              autoComplete="off"
              className="h-9 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
            />
          </div>
          {error ? (
            <p role="alert" className="mt-2 text-xs font-semibold text-[#9F2C16]">
              {error}
            </p>
          ) : null}
          {candidates.length > 0 ? (
            <ul className="mt-2 space-y-1" aria-label="Link suggestions">
              {candidates.map((target) => (
                <li key={target.id}>
                  <button
                    type="button"
                    onClick={() => addLink(target)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-bold text-ink transition hover:bg-surface"
                  >
                    <span className="min-w-0 break-words text-left">{target.title}</span>
                    <span className="shrink-0 text-[11px] font-bold text-ember-strong">
                      Link as {LINK_TYPE_LABELS[type]}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : query.trim() ? (
            <p className="mt-2 text-xs text-muted">No matching cards on this board.</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SubtasksSection({ board, card, displayName, readOnly, onChange }: ExtraProps) {
  const [title, setTitle] = useState('');
  const subtasks = getSubtasks(board, card.id);
  const progress = getCardSubtaskProgress(board, card.id);
  const parent = card.parentId
    ? board.lists.flatMap((list) => list.cards).find((item) => item.id === card.parentId) ?? null
    : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = title.trim();
    if (!next) return;
    onChange(
      (state) => addSubtask(state, board.id, card.id, next, displayName),
      `Add subtask “${next}”`,
    );
    setTitle('');
  };

  return (
    <div className="space-y-3">
      {parent ? (
        <p className="rounded-2xl border border-line bg-canvas/60 px-3.5 py-2.5 text-xs font-semibold text-ink-soft">
          Subtask of <span className="font-bold text-ink">{parent.title}</span>
        </p>
      ) : null}

      {progress.total > 0 ? (
        <div>
          <div className="flex items-center justify-between gap-2 text-[11.5px] font-bold text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <ListTree size={13} aria-hidden="true" />
              Subtasks
            </span>
            <span>
              {progress.done} of {progress.total} done
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-canvas">
            <div
              className="h-full rounded-full bg-fern transition-[width]"
              style={{ width: `${(progress.done / progress.total) * 100}%` }}
            />
          </div>
        </div>
      ) : null}

      {subtasks.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
          No subtasks yet. Add one to break this card into real child cards.
        </p>
      ) : (
        <ul className="space-y-1.5" aria-label="Subtasks">
          {subtasks.map((subtask) => {
            const complete = isSubtaskComplete(board, subtask);
            const listTitle =
              board.lists.find((list) => list.cards.some((item) => item.id === subtask.id))?.title ??
              '';
            return (
              <li
                key={subtask.id}
                className="flex items-center gap-2.5 rounded-2xl border border-line bg-paper p-2.5"
              >
                <input
                  type="checkbox"
                  checked={complete}
                  disabled={readOnly}
                  aria-label={`Toggle subtask ${subtask.title}`}
                  onChange={() =>
                    onChange(
                      (state) => toggleSubtask(state, board.id, subtask.id, displayName),
                      complete ? `Reopen subtask ${subtask.title}` : `Complete subtask ${subtask.title}`,
                    )
                  }
                  className="h-4 w-4 shrink-0 accent-[#2F8061]"
                />
                <span
                  className={`min-w-0 flex-1 break-words text-[13px] font-bold ${
                    complete ? 'text-muted line-through' : 'text-ink'
                  }`}
                >
                  {subtask.title}
                </span>
                {listTitle ? (
                  <span className="max-w-[45%] shrink-0 break-words rounded-full bg-canvas px-2 py-0.5 text-[10.5px] font-bold text-muted">
                    {listTitle}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {!readOnly ? (
        <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <label htmlFor="new-subtask-title" className="sr-only">
            New subtask title
          </label>
          <input
            id="new-subtask-title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={140}
            placeholder="Add a subtask…"
            autoComplete="off"
            className="h-10 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
          />
          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            <Plus size={14} aria-hidden="true" />
            Add subtask
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function TimeSection({ board, card, displayName, now, readOnly, onChange }: ExtraProps) {
  const [manual, setManual] = useState('');
  const tracked = getTrackedMinutes(card.time, now);
  const estimate = card.time.estimateMinutes;
  const running = Boolean(card.time.timerStartedAt);
  const overtime = isOvertime(card, now);
  const percent =
    estimate && estimate > 0 ? Math.min(100, Math.round((tracked / estimate) * 100)) : 0;

  useEffect(() => {
    setManual('');
  }, [card.id]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11.5px] font-bold text-ink-soft">Estimate (hours)</span>
          <input
            key={`estimate-${card.id}-${estimate ?? 'none'}`}
            type="number"
            min={0}
            step={0.25}
            aria-label="Time estimate in hours"
            defaultValue={minutesToHoursInput(estimate)}
            disabled={readOnly}
            placeholder="Optional"
            onBlur={(event) => {
              const minutes = hoursInputToMinutes(event.target.value);
              if (minutes !== estimate) {
                onChange(
                  (state) => setTimeEstimate(state, board.id, card.id, minutes, displayName),
                  minutes === null ? 'Clear time estimate' : 'Set time estimate',
                );
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong disabled:opacity-60"
          />
        </label>
        <div>
          <span className="text-[11.5px] font-bold text-ink-soft">Tracked</span>
          <div className="mt-1 flex h-10 items-center gap-2 rounded-xl border border-line bg-paper px-3 text-[13px] font-bold text-ink">
            <Timer size={14} aria-hidden="true" className="text-ink-soft" />
            {formatMinutes(tracked)}
            {estimate !== null ? (
              <span className="text-[11.5px] font-semibold text-muted">
                of {formatMinutes(estimate)}
              </span>
            ) : null}
            {overtime ? (
              <span className="ml-auto inline-flex h-6 items-center rounded-full bg-[#FCE5DF] px-2 text-[10.5px] font-bold text-[#9F2C16]">
                Over estimate
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {estimate !== null && estimate > 0 ? (
        <div className="h-2 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
          <div
            className={`h-full rounded-full transition-[width] ${overtime ? 'bg-[#C43D22]' : 'bg-fern'}`}
            style={{ width: `${percent}%` }}
          />
        </div>
      ) : null}

      {!readOnly ? (
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <button
              type="button"
              onClick={() =>
                onChange(
                  (state) => stopTimer(state, board.id, card.id, displayName),
                  'Stop timer',
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ember-strong px-3.5 text-[12px] font-bold text-white transition hover:bg-[#9f3519]"
            >
              <Square size={13} aria-hidden="true" />
              Stop timer
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onChange(
                  (state) => startTimer(state, board.id, card.id, displayName),
                  'Start timer',
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f]"
            >
              <Play size={13} aria-hidden="true" />
              Start timer
            </button>
          )}
          <label htmlFor="manual-time-minutes" className="sr-only">
            Add minutes
          </label>
          <input
            id="manual-time-minutes"
            type="number"
            min={1}
            step={1}
            value={manual}
            onChange={(event) => setManual(event.target.value)}
            placeholder="Minutes"
            className="h-9 w-24 rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
          />
          <button
            type="button"
            disabled={!manual.trim() || !(Number(manual) > 0)}
            onClick={() => {
              const minutes = Number(manual);
              if (!Number.isFinite(minutes) || minutes <= 0) return;
              onChange(
                (state) => addManualTime(state, board.id, card.id, minutes, displayName),
                `Add ${Math.round(minutes)} minutes`,
              );
              setManual('');
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            <Plus size={13} aria-hidden="true" />
            Add time
          </button>
          {running ? (
            <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-ember-strong">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ember-strong" aria-hidden="true" />
              Timer running
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Small chips shown on the card front for custom field values. */
export function CardFieldChips({ board, card }: { board: Board; card: Card }) {
  const chips = board.customFields
    .filter((field) => hasCustomFieldValue(card.customFields[field.id]))
    .map((field) => ({
      id: field.id,
      name: field.name,
      label: formatCustomFieldValue(field, card.customFields[field.id]),
    }));
  if (chips.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1">
      {chips.map((chip) => (
        <span
          key={chip.id}
          className="inline-flex min-h-[22px] max-w-full items-start rounded-lg bg-canvas px-1.5 py-0.5 text-left text-[10.5px] font-bold leading-snug text-ink-soft"
        >
          <span className="min-w-0 break-words">
            <span className="text-muted">{chip.name}:</span> {chip.label}
          </span>
        </span>
      ))}
    </div>
  );
}

export { Check, Repeat };
