import { useState } from 'react';
import { Filter, SlidersHorizontal, X } from 'lucide-react';
import type { Board, BoardFilters, DueFilter } from '../types';
import {
  activeFilterCount,
  clearFilters,
  describeFilterChips,
  hasActiveFilters,
  removeFilterChip,
} from '../lib/filters';
import { getLabelStyle } from '../lib/labels';
import { MemberAvatar } from './MemberAvatar';

interface FilterBarProps {
  board: Board;
  filters: BoardFilters;
  onChange: (filters: BoardFilters) => void;
}

const DUE_OPTIONS: Array<{ value: DueFilter; label: string }> = [
  { value: 'any', label: 'Any due date' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'soon', label: 'Due soon (3 days)' },
  { value: 'week', label: 'Due this week' },
  { value: 'none', label: 'No date' },
];

export function FilterBar({ board, filters, onChange }: FilterBarProps) {
  const [openPanel, setOpenPanel] = useState<'labels' | 'members' | null>(null);
  const activeCount = activeFilterCount(filters);
  const active = hasActiveFilters(filters);
  const chips = describeFilterChips(board, filters);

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

  return (
    <section
      aria-label="Card filters"
      className="relative z-20 flex-none border-b border-ink/[0.07] bg-surface/90 px-4 py-2.5 backdrop-blur-md sm:px-6"
    >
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
          className="h-9 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong sm:max-w-[240px]"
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

        <button
          type="button"
          aria-expanded={openPanel === 'labels'}
          onClick={() => setOpenPanel(openPanel === 'labels' ? null : 'labels')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition ${
            filters.labels.length > 0
              ? 'border-ink bg-ink text-paper'
              : 'border-line bg-surface text-ink-soft hover:border-line-strong'
          }`}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          Labels
          {filters.labels.length > 0 ? (
            <span className="rounded-full bg-paper/20 px-1.5 text-[10px]">{filters.labels.length}</span>
          ) : null}
        </button>
        <button
          type="button"
          aria-expanded={openPanel === 'members'}
          onClick={() => setOpenPanel(openPanel === 'members' ? null : 'members')}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold transition ${
            filters.members.length > 0
              ? 'border-ink bg-ink text-paper'
              : 'border-line bg-surface text-ink-soft hover:border-line-strong'
          }`}
        >
          Members
          {filters.members.length > 0 ? (
            <span className="rounded-full bg-paper/20 px-1.5 text-[10px]">{filters.members.length}</span>
          ) : null}
        </button>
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
    </section>
  );
}
