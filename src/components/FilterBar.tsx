import { useState, type FormEvent } from 'react';
import { Bookmark, Filter, Save, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type { Board, BoardFilters, DueFilter, Priority } from '../types';
import {
  activeFilterCount,
  clearFilters,
  describeFilterChips,
  hasActiveFilters,
  removeFilterChip,
} from '../lib/filters';
import { getLabelStyle } from '../lib/labels';
import { PRIORITIES, PRIORITY_LABELS } from '../lib/listSort';
import { MemberAvatar } from './MemberAvatar';
import {
  MobileChipsRow,
  MobileFilterButton,
  MobileSheet,
  MobileSheetFooter,
} from './MobileSheet';

interface FilterBarProps {
  board: Board;
  filters: BoardFilters;
  onChange: (filters: BoardFilters) => void;
  canSaveFilters?: boolean;
  onSaveFilter: (name: string, filters: BoardFilters) => void;
  onDeleteSavedFilter: (filterId: string) => void;
}

const DUE_OPTIONS: Array<{ value: DueFilter; label: string }> = [
  { value: 'any', label: 'Any due date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'soon', label: 'Due soon (3 days)' },
  { value: 'week', label: 'Due this week' },
  { value: 'none', label: 'No date' },
];

type Panel = 'labels' | 'members' | 'fields' | 'saved' | 'save' | null;

export function FilterBar({
  board,
  filters,
  onChange,
  canSaveFilters = true,
  onSaveFilter,
  onDeleteSavedFilter,
}: FilterBarProps) {
  const [openPanel, setOpenPanel] = useState<Panel>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [filterName, setFilterName] = useState('');
  const activeCount = activeFilterCount(filters);
  const active = hasActiveFilters(filters);
  const chips = describeFilterChips(board, filters);
  const customFilterCount = Object.values(filters.custom ?? {}).filter(
    (value) => value.trim().length > 0,
  ).length;

  const toggleLabel = (id: string) => {
    const labels = filters.labels.includes(id)
      ? filters.labels.filter((item) => item !== id)
      : [...filters.labels, id];
    onChange({ ...filters, labels });
  };

  const toggleMember = (id: string) => {
    const members = filters.members.includes(id)
      ? filters.members.filter((item) => item !== id)
      : [...filters.members, id];
    onChange({ ...filters, members });
  };

  const setCustomFilter = (fieldId: string, value: string) => {
    const custom = { ...(filters.custom ?? {}) };
    if (value.trim() === '') delete custom[fieldId];
    else custom[fieldId] = value;
    onChange({ ...filters, custom });
  };

  const submitSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSaveFilters) return;
    const name = filterName.trim();
    if (!name) return;
    onSaveFilter(name, filters);
    setFilterName('');
    setOpenPanel('saved');
  };

  const panelButton = (
    id: Exclude<Panel, null>,
    label: string,
    count: number,
    icon?: React.ReactNode,
  ) => (
    <button
      type="button"
      aria-expanded={openPanel === id}
      onClick={() => setOpenPanel(openPanel === id ? null : id)}
      className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition ${
        count > 0
          ? 'border-ink bg-ink text-paper'
          : 'border-line bg-surface text-ink-soft hover:border-line-strong'
      }`}
    >
      {icon}
      {label}
      {count > 0 ? (
        <span className="rounded-full bg-paper/20 px-1.5 text-[10px]">{count}</span>
      ) : null}
    </button>
  );

  return (
    <section
      aria-label="Card filters"
      className="relative z-20 flex-none border-b border-ink/[0.07] bg-surface/90 px-4 py-2.5 backdrop-blur-md sm:px-6"
    >
      <div className="flex items-center gap-2 md:hidden">
        <MobileFilterButton
          label="Filter & search"
          activeCount={activeCount}
          expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
        />
        <span className="min-w-0 break-words text-[13px] font-semibold text-muted">
          {chips.length > 0 ? `${chips.length} active` : 'Search, due, labels'}
        </span>
      </div>
      <MobileChipsRow
        items={chips.map((chip) => ({
          key: chip.key,
          label: chip.label,
          onRemove: () => onChange(removeFilterChip(filters, chip)),
        }))}
      />
      <div className="hidden md:block">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
          <Filter size={13} aria-hidden="true" />
          Filters
        </span>
        <label htmlFor="board-filter-text" className="sr-only">
          Filter cards by text
        </label>
        <input
          id="board-filter-text"
          value={filters.text}
          onChange={(event) => onChange({ ...filters, text: event.target.value })}
          placeholder="Filter cards…"
          autoComplete="off"
          className="h-9 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong sm:max-w-[220px]"
        />
        <label htmlFor="board-filter-due" className="sr-only">
          Filter by due date
        </label>
        <select
          id="board-filter-due"
          value={filters.due}
          onChange={(event) => onChange({ ...filters, due: event.target.value as DueFilter })}
          className="h-9 rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink transition focus:border-ember-strong"
        >
          {DUE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <label htmlFor="board-filter-priority" className="sr-only">
          Filter by priority
        </label>
        <select
          id="board-filter-priority"
          value={filters.priority ?? 'any'}
          onChange={(event) =>
            onChange({ ...filters, priority: event.target.value as Priority | 'any' })
          }
          className="h-9 rounded-full border border-line bg-surface px-3 text-[12.5px] font-semibold text-ink transition focus:border-ember-strong"
        >
          <option value="any">Any priority</option>
          {PRIORITIES.filter((priority) => priority !== 'none').map((priority) => (
            <option key={priority} value={priority}>
              {PRIORITY_LABELS[priority]}
            </option>
          ))}
          <option value="none">No priority</option>
        </select>

        {panelButton(
          'labels',
          'Labels',
          filters.labels.length,
          <SlidersHorizontal size={13} aria-hidden="true" />,
        )}
        {panelButton('members', 'Members', filters.members.length)}
        {board.customFields.length > 0
          ? panelButton('fields', 'Fields', customFilterCount)
          : null}
        {board.savedFilters.length > 0
          ? panelButton(
              'saved',
              'Saved filters',
              board.savedFilters.length,
              <Bookmark size={13} aria-hidden="true" />,
            )
          : null}
        {canSaveFilters ? (
          <button
            type="button"
            aria-expanded={openPanel === 'save'}
            disabled={!active}
            onClick={() => setOpenPanel(openPanel === 'save' ? null : 'save')}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink-soft transition hover:border-line-strong disabled:opacity-40"
          >
            <Save size={13} aria-hidden="true" />
            Save this filter
          </button>
        ) : (
          <a
            href="/billing"
            title="Saved filters need Pro or Team."
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink-soft transition hover:border-line-strong"
          >
            <Save size={13} aria-hidden="true" />
            Saved filters · Pro
          </a>
        )}
        {active ? (
          <button
            type="button"
            onClick={() => {
              onChange(clearFilters());
              setOpenPanel(null);
            }}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12px] font-bold text-ember-strong transition hover:bg-ember-soft"
          >
            <X size={13} aria-hidden="true" />
            Clear all ({activeCount})
          </button>
        ) : null}
      </div>

      {openPanel === 'labels' ? (
        <div className="anim-pop mt-2 rounded-2xl border border-line bg-surface p-3 shadow-card">
          {board.labels.length === 0 ? (
            <p className="text-xs text-muted">No labels on this board yet. Add labels in board settings.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by label">
              {board.labels.map((label) => {
                const selected = filters.labels.includes(label.id);
                const style = getLabelStyle(label.color);
                return (
                  <button
                    key={label.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleLabel(label.id)}
                    style={
                      selected
                        ? { backgroundColor: style.bg, borderColor: style.border, color: style.text }
                        : undefined
                    }
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition ${
                      selected ? '' : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: label.color }}
                      aria-hidden="true"
                    />
                    {label.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {openPanel === 'members' ? (
        <div className="anim-pop mt-2 rounded-2xl border border-line bg-surface p-3 shadow-card">
          {board.members.length === 0 ? (
            <p className="text-xs text-muted">No members on this board yet. Add people in board settings.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by member">
              {board.members.map((member) => {
                const selected = filters.members.includes(member.id);
                return (
                  <button
                    key={member.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleMember(member.id)}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-bold transition ${
                      selected
                        ? 'border-ink bg-ink text-paper'
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                    }`}
                  >
                    <MemberAvatar member={member} size="sm" className="ring-0" />
                    {member.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {openPanel === 'fields' ? (
        <div className="anim-pop mt-2 rounded-2xl border border-line bg-surface p-3 shadow-card">
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {board.customFields.map((field) => {
              const value = filters.custom?.[field.id] ?? '';
              return (
                <label key={field.id} className="block">
                  <span className="text-[11px] font-bold text-ink-soft">{field.name}</span>
                  {field.type === 'checkbox' ? (
                    <select
                      aria-label={`Filter by ${field.name}`}
                      value={value}
                      onChange={(event) => setCustomFilter(field.id, event.target.value)}
                      className="mt-1 h-9 w-full rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink focus:border-ember-strong"
                    >
                      <option value="">Any</option>
                      <option value="true">Checked</option>
                      <option value="false">Unchecked</option>
                    </select>
                  ) : field.type === 'dropdown' ? (
                    <select
                      aria-label={`Filter by ${field.name}`}
                      value={value}
                      onChange={(event) => setCustomFilter(field.id, event.target.value)}
                      className="mt-1 h-9 w-full rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink focus:border-ember-strong"
                    >
                      <option value="">Any</option>
                      {field.options.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
                      aria-label={`Filter by ${field.name}`}
                      value={value}
                      onChange={(event) => setCustomFilter(field.id, event.target.value)}
                      placeholder="Any"
                      className="mt-1 h-9 w-full rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink placeholder:font-medium focus:border-ember-strong"
                    />
                  )}
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      {openPanel === 'saved' ? (
        <div className="anim-pop mt-2 rounded-2xl border border-line bg-surface p-3 shadow-card">
          {board.savedFilters.length === 0 ? (
            <p className="text-xs text-muted">No saved filters yet. Set some filters, then choose “Save this filter”.</p>
          ) : (
            <ul className="space-y-1.5" aria-label="Saved filters">
              {board.savedFilters.map((saved) => (
                <li key={saved.id} className="flex items-center gap-2 rounded-xl border border-line bg-paper p-2">
                  <button
                    type="button"
                    aria-label={`Apply saved filter ${saved.name}`}
                    onClick={() => {
                      onChange({
                        labels: [...saved.filters.labels],
                        members: [...saved.filters.members],
                        due: saved.filters.due,
                        text: saved.filters.text,
                        priority: saved.filters.priority ?? 'any',
                        custom: { ...(saved.filters.custom ?? {}) },
                      });
                      setOpenPanel(null);
                    }}
                    className="min-w-0 flex-1 break-words text-left text-[12.5px] font-bold text-ink underline-offset-2 hover:underline"
                  >
                    {saved.name}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete saved filter ${saved.name}`}
                    onClick={() => onDeleteSavedFilter(saved.id)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {openPanel === 'save' && canSaveFilters ? (
        <form
          onSubmit={submitSave}
          className="anim-pop mt-2 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 shadow-card"
        >
          <label htmlFor="saved-filter-name" className="sr-only">
            Saved filter name
          </label>
          <input
            id="saved-filter-name"
            value={filterName}
            onChange={(event) => setFilterName(event.target.value)}
            maxLength={40}
            placeholder="Name this filter…"
            autoComplete="off"
            className="h-9 min-w-[160px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
          />
          <button
            type="submit"
            disabled={!filterName.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            <Save size={13} aria-hidden="true" />
            Save filter
          </button>
          <button
            type="button"
            onClick={() => setOpenPanel(null)}
            className="h-9 rounded-full px-3 text-[12px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
          >
            Cancel
          </button>
        </form>
      ) : null}

      {chips.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Active filters">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => onChange(removeFilterChip(filters, chip))}
              aria-label={`Remove filter: ${chip.label}`}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-ink/[0.07] px-2.5 text-[11.5px] font-bold text-ink-soft transition hover:bg-ember-soft hover:text-ember-strong"
            >
              {chip.label}
              <X size={12} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : null}
      </div>

      {mobileOpen ? (
        <MobileSheet
          onClose={() => setMobileOpen(false)}
          title="Filter cards"
          footer={
            <MobileSheetFooter
              onReset={() => {
                onChange(clearFilters());
                setOpenPanel(null);
              }}
              onApply={() => setMobileOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-4">
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Search cards</span>
              <input
                id="board-filter-text-mobile"
                value={filters.text}
                onChange={(event) => onChange({ ...filters, text: event.target.value })}
                placeholder="Search cards…"
                autoComplete="off"
                className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink focus:border-ember-strong"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[13px] font-bold text-ink-soft">Due date</span>
                <select
                  id="board-filter-due-mobile"
                  value={filters.due}
                  onChange={(event) => onChange({ ...filters, due: event.target.value as DueFilter })}
                  className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                >
                  {DUE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[13px] font-bold text-ink-soft">Priority</span>
                <select
                  id="board-filter-priority-mobile"
                  value={filters.priority ?? 'any'}
                  onChange={(event) =>
                    onChange({ ...filters, priority: event.target.value as Priority | 'any' })
                  }
                  className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                >
                  <option value="any">Any priority</option>
                  {PRIORITIES.filter((priority) => priority !== 'none').map((priority) => (
                    <option key={priority} value={priority}>
                      {PRIORITY_LABELS[priority]}
                    </option>
                  ))}
                  <option value="none">No priority</option>
                </select>
              </label>
            </div>

            <div>
              <p className="mb-2 text-[13px] font-bold text-ink-soft">Labels</p>
              {board.labels.length === 0 ? (
                <p className="text-[13px] text-muted">No labels on this board yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by label mobile">
                  {board.labels.map((label) => {
                    const selected = filters.labels.includes(label.id);
                    const style = getLabelStyle(label.color);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleLabel(label.id)}
                        style={
                          selected
                            ? { backgroundColor: style.bg, borderColor: style.border, color: style.text }
                            : undefined
                        }
                        className={`inline-flex h-11 items-center gap-2 rounded-full border px-3.5 text-[13px] font-bold transition ${
                          selected ? '' : 'border-line bg-surface text-ink-soft'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: label.color }}
                          aria-hidden="true"
                        />
                        {label.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {board.members.length > 0 ? (
              <div>
                <p className="mb-2 text-[13px] font-bold text-ink-soft">Members</p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by member mobile">
                  {board.members.map((member) => {
                    const selected = filters.members.includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleMember(member.id)}
                        className={`inline-flex h-11 items-center gap-2 rounded-full border px-3 text-[13px] font-bold transition ${
                          selected
                            ? 'border-ink bg-ink text-paper'
                            : 'border-line bg-surface text-ink-soft'
                        }`}
                      >
                        <MemberAvatar member={member} size="sm" className="ring-0" />
                        {member.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {board.customFields.length > 0 ? (
              <div className="space-y-2.5">
                <p className="text-[13px] font-bold text-ink-soft">Fields</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {board.customFields.map((field) => {
                    const value = filters.custom?.[field.id] ?? '';
                    return (
                      <label key={field.id} className="block">
                        <span className="text-[13px] font-bold text-ink-soft">{field.name}</span>
                        {field.type === 'checkbox' ? (
                          <select
                            aria-label={`Filter by ${field.name}`}
                            value={value}
                            onChange={(event) => setCustomFilter(field.id, event.target.value)}
                            className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                          >
                            <option value="">Any</option>
                            <option value="true">Checked</option>
                            <option value="false">Unchecked</option>
                          </select>
                        ) : field.type === 'dropdown' ? (
                          <select
                            aria-label={`Filter by ${field.name}`}
                            value={value}
                            onChange={(event) => setCustomFilter(field.id, event.target.value)}
                            className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                          >
                            <option value="">Any</option>
                            {field.options.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type={field.type === 'date' ? 'date' : field.type === 'number' ? 'number' : 'text'}
                            aria-label={`Filter by ${field.name}`}
                            value={value}
                            onChange={(event) => setCustomFilter(field.id, event.target.value)}
                            placeholder="Any"
                            className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {board.savedFilters.length > 0 ? (
              <div>
                <p className="mb-2 text-[13px] font-bold text-ink-soft">Saved filters</p>
                <ul className="space-y-2">
                  {board.savedFilters.map((saved) => (
                    <li key={saved.id} className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onChange({
                            labels: [...saved.filters.labels],
                            members: [...saved.filters.members],
                            due: saved.filters.due,
                            text: saved.filters.text,
                            priority: saved.filters.priority ?? 'any',
                            custom: { ...(saved.filters.custom ?? {}) },
                          });
                          setMobileOpen(false);
                        }}
                        className="min-w-0 flex-1 break-words px-2 py-2 text-left text-[13px] font-bold text-ink"
                      >
                        {saved.name}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete saved filter ${saved.name}`}
                        onClick={() => onDeleteSavedFilter(saved.id)}
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted"
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {canSaveFilters ? (
              <form onSubmit={submitSave} className="rounded-2xl border border-line bg-paper p-3">
                <label htmlFor="saved-filter-name-mobile" className="text-[13px] font-bold text-ink-soft">
                  Save this filter
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    id="saved-filter-name-mobile"
                    value={filterName}
                    onChange={(event) => setFilterName(event.target.value)}
                    maxLength={40}
                    placeholder="Name this filter…"
                    autoComplete="off"
                    className="h-11 min-w-0 flex-1 rounded-2xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink focus:border-ember-strong"
                  />
                  <button
                    type="submit"
                    disabled={!filterName.trim() || !active}
                    className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-bold text-paper disabled:opacity-40"
                  >
                    <Save size={14} aria-hidden="true" />
                    Save
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        </MobileSheet>
      ) : null}
    </section>
  );
}
