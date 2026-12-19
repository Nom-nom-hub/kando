import { CalendarDays, Check, Flag, ListChecks } from 'lucide-react';
import type { Board, BoardFilters } from '../types';
import { formatDueDate, getDueBadgeState } from '../lib/date';
import { getLabelStyle } from '../lib/labels';
import { PRIORITY_LABELS } from '../lib/listSort';
import { buildListRows } from '../lib/views';
import { priorityBadgeClass } from './CardExtras';
import { MemberAvatar } from './MemberAvatar';

interface BoardListViewProps {
  board: Board;
  filters: BoardFilters;
  now: Date;
  readOnly: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (cardId: string) => void;
  onToggleSelectAll: (cardIds: string[]) => void;
  onOpenCard: (cardId: string) => void;
}

function dueClasses(state: ReturnType<typeof getDueBadgeState>): string {
  if (state === 'overdue') return 'bg-[#FCE5DF] text-[#9F2C16]';
  if (state === 'soon') return 'bg-[#FBF0D2] text-[#71500A]';
  if (state === 'done') return 'bg-fern-soft text-fern';
  return 'bg-canvas text-ink-soft';
}

export function BoardListView({
  board,
  filters,
  now,
  readOnly,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onOpenCard,
}: BoardListViewProps) {
  const rows = buildListRows(board, filters, now);
  const allSelected = rows.length > 0 && rows.every((row) => selectedIds.has(row.cardId));

  if (rows.length === 0) {
    return (
      <div className="mx-auto max-w-[520px] rounded-[26px] border border-dashed border-ink/15 bg-surface/85 px-6 py-12 text-center shadow-card backdrop-blur-md">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-muted">
          <ListChecks size={22} aria-hidden="true" />
        </div>
        <h2 className="mt-3 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
          No cards to list
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          Add cards on the board, or clear the filters to see everything again.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface shadow-card md:block">
        <div className="kando-scroll overflow-x-auto">
        <table className="kando-list-table w-full min-w-[1040px] border-collapse text-left">
          <caption className="sr-only">All cards on {board.title}</caption>
          <thead>
            <tr className="border-b border-line bg-canvas/70 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              {!readOnly ? (
                <th scope="col" className="w-10 px-4 py-3.5">
                  <input
                    type="checkbox"
                    aria-label="Select all cards"
                    checked={allSelected}
                    onChange={() => onToggleSelectAll(rows.map((row) => row.cardId))}
                    className="h-4 w-4 accent-[#D4522D]"
                  />
                </th>
              ) : null}
              <th scope="col" className="whitespace-nowrap px-5 py-3.5">Card</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5">List</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5">Priority</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5">Fields</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5">Labels</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3.5">Members</th>
              <th scope="col" className="whitespace-nowrap px-5 py-3.5">Due date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const badge = getDueBadgeState(row.dueDate, row.dueDone, now);
              const selected = selectedIds.has(row.cardId);
              return (
                <tr
                  key={row.cardId}
                  onClick={() => onOpenCard(row.cardId)}
                  className={`kando-list-row cursor-pointer border-b border-line/70 transition last:border-b-0 hover:bg-canvas/60 ${
                    selected ? 'bg-ember-soft/40' : ''
                  }`}
                >
                  {!readOnly ? (
                    <td className="px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={selected ? `Deselect card ${row.title}` : `Select card ${row.title}`}
                        checked={selected}
                        onChange={() => onToggleSelect(row.cardId)}
                        className="h-4 w-4 accent-[#D4522D]"
                      />
                    </td>
                  ) : null}
                  <td className="px-5 py-3.5">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpenCard(row.cardId);
                      }}
                      className="text-left text-[13.5px] font-bold text-ink underline-offset-4 hover:underline"
                    >
                      {row.title}
                    </button>
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="inline-flex rounded-full bg-canvas px-2.5 py-1 text-[11.5px] font-bold text-ink-soft">
                      {row.listTitle}
                    </span>
                  </td>
                  <td className="px-4 py-3.5">
                    {row.priority !== 'none' ? (
                      <span
                        className={`inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-bold ${priorityBadgeClass(row.priority)}`}
                      >
                        <Flag size={11} aria-hidden="true" />
                        {PRIORITY_LABELS[row.priority]}
                      </span>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    {row.fields.length === 0 ? (
                      <span className="text-xs text-muted">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {row.fields.map((item) => (
                          <span
                            key={item.field.id}
                            className="inline-flex min-h-6 max-w-full items-start rounded-lg bg-canvas px-2 py-0.5 text-left text-[10.5px] font-bold leading-snug text-ink-soft"
                          >
                            <span className="min-w-0 break-words">
                              <span className="text-muted">{item.field.name}:</span> {item.label}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {row.labels.length === 0 ? (
                        <span className="text-xs text-muted">—</span>
                      ) : (
                        row.labels.map((label) => {
                          const style = getLabelStyle(label.color);
                          return (
                            <span
                              key={label.id}
                              className="inline-flex min-h-6 max-w-full items-start gap-1.5 rounded-full border px-2 py-0.5 text-left text-[10.5px] font-bold leading-tight"
                              style={{
                                backgroundColor: style.bg,
                                color: style.text,
                                borderColor: style.border,
                              }}
                            >
                              <span
                                className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: label.color }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 break-words">{label.name}</span>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    {row.members.length === 0 ? (
                      <span className="text-xs text-muted">—</span>
                    ) : (
                      <div className="flex -space-x-1.5">
                        {row.members.map((member) => (
                          <MemberAvatar key={member.id} member={member} size="sm" />
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    {row.dueDate ? (
                      <span
                        className={`inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[11px] font-bold ${dueClasses(badge)}`}
                      >
                        {badge === 'done' ? (
                          <Check size={12} strokeWidth={3} aria-hidden="true" />
                        ) : (
                          <CalendarDays size={12} aria-hidden="true" />
                        )}
                        {formatDueDate(row.dueDate, now)}
                      </span>
                    ) : (
                      <span className="text-xs text-muted">No date</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      {/* Phone and small tablet cards */}
      <ul className="kando-list-cards space-y-2.5 md:hidden" aria-label={`All cards on ${board.title}`}>
        {rows.map((row) => {
          const badge = getDueBadgeState(row.dueDate, row.dueDone, now);
          const selected = selectedIds.has(row.cardId);
          return (
            <li key={row.cardId}>
              <div
                className={`kando-list-card flex items-start gap-2.5 rounded-[20px] border border-ink/[0.08] bg-surface p-4 shadow-card transition ${
                  selected ? 'ring-2 ring-ember-strong' : ''
                }`}
              >
                {!readOnly ? (
                  <label className="-m-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center">
                    <input
                      type="checkbox"
                      aria-label={selected ? `Deselect card ${row.title}` : `Select card ${row.title}`}
                      checked={selected}
                      onChange={() => onToggleSelect(row.cardId)}
                      className="h-5 w-5 accent-[#D4522D]"
                    />
                  </label>
                ) : null}
                <button
                  type="button"
                  onClick={() => onOpenCard(row.cardId)}
                  className="block min-w-0 flex-1 text-left"
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 flex-1 text-[14px] font-bold leading-snug text-ink">
                      {row.title}
                    </span>
                    {row.dueDate ? (
                      <span
                        className={`inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[10.5px] font-bold ${dueClasses(badge)}`}
                      >
                        {formatDueDate(row.dueDate, now)}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                      {row.listTitle}
                    </span>
                    {row.priority !== 'none' ? (
                      <span
                        className={`inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-[10.5px] font-bold ${priorityBadgeClass(row.priority)}`}
                      >
                        <Flag size={10} aria-hidden="true" />
                        {PRIORITY_LABELS[row.priority]}
                      </span>
                    ) : null}
                    {row.labels.map((label) => {
                      const style = getLabelStyle(label.color);
                      return (
                        <span
                          key={label.id}
                          className="inline-flex min-h-6 max-w-full items-start gap-1.5 rounded-full border px-2 py-0.5 text-left text-[10.5px] font-bold leading-tight"
                          style={{
                            backgroundColor: style.bg,
                            color: style.text,
                            borderColor: style.border,
                          }}
                        >
                          <span
                            className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: label.color }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 break-words">{label.name}</span>
                        </span>
                      );
                    })}
                  </span>
                  {row.fields.length > 0 ? (
                    <span className="mt-2 flex flex-wrap gap-1">
                      {row.fields.map((item) => (
                        <span
                          key={item.field.id}
                          className="inline-flex min-h-6 max-w-full items-start rounded-lg bg-canvas px-2 py-0.5 text-left text-[10.5px] font-bold leading-snug text-ink-soft"
                        >
                          <span className="min-w-0 break-words">
                            <span className="text-muted">{item.field.name}:</span> {item.label}
                          </span>
                        </span>
                      ))}
                    </span>
                  ) : null}
                  {row.members.length > 0 ? (
                    <span className="mt-2.5 flex -space-x-1.5">
                      {row.members.map((member) => (
                        <MemberAvatar key={member.id} member={member} size="sm" />
                      ))}
                    </span>
                  ) : null}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
