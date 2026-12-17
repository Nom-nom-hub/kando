import { CalendarDays, Check, ListChecks } from 'lucide-react';
import type { Board, BoardFilters } from '../types';
import { formatDueDate, getDueBadgeState } from '../lib/date';
import { getLabelStyle } from '../lib/labels';
import { buildListRows } from '../lib/views';
import { MemberAvatar } from './MemberAvatar';

interface BoardListViewProps {
  board: Board;
  filters: BoardFilters;
  now: Date;
  onOpenCard: (cardId: string) => void;
}

function dueClasses(state: ReturnType<typeof getDueBadgeState>): string {
  if (state === 'overdue') return 'bg-[#FCE5DF] text-[#9F2C16]';
  if (state === 'soon') return 'bg-[#FBF0D2] text-[#71500A]';
  if (state === 'done') return 'bg-fern-soft text-fern';
  return 'bg-canvas text-ink-soft';
}

export function BoardListView({ board, filters, now, onOpenCard }: BoardListViewProps) {
  const rows = buildListRows(board, filters, now);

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
    <div className="mx-auto w-full max-w-[1180px]">
      {/* Desktop table */}
      <div className="hidden overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface shadow-card md:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">All cards on {board.title}</caption>
          <thead>
            <tr className="border-b border-line bg-canvas/70 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              <th scope="col" className="px-5 py-3.5">Card</th>
              <th scope="col" className="px-4 py-3.5">List</th>
              <th scope="col" className="px-4 py-3.5">Labels</th>
              <th scope="col" className="px-4 py-3.5">Members</th>
              <th scope="col" className="px-5 py-3.5">Due date</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const badge = getDueBadgeState(row.dueDate, row.dueDone, now);
              return (
                <tr
                  key={row.cardId}
                  onClick={() => onOpenCard(row.cardId)}
                  className="cursor-pointer border-b border-line/70 transition last:border-b-0 hover:bg-canvas/60"
                >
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
                    <div className="flex flex-wrap gap-1">
                      {row.labels.length === 0 ? (
                        <span className="text-xs text-muted">—</span>
                      ) : (
                        row.labels.map((label) => {
                          const style = getLabelStyle(label.color);
                          return (
                            <span
                              key={label.id}
                              className="inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-bold"
                              style={{
                                backgroundColor: style.bg,
                                color: style.text,
                                borderColor: style.border,
                              }}
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: label.color }}
                                aria-hidden="true"
                              />
                              {label.name}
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
                        className={`inline-flex h-6 items-center gap-1 rounded-lg px-2 text-[11px] font-bold ${dueClasses(badge)}`}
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

      {/* Phone and small tablet cards */}
      <ul className="space-y-2.5 md:hidden" aria-label={`All cards on ${board.title}`}>
        {rows.map((row) => {
          const badge = getDueBadgeState(row.dueDate, row.dueDone, now);
          return (
            <li key={row.cardId}>
              <button
                type="button"
                onClick={() => onOpenCard(row.cardId)}
                className="block w-full rounded-[20px] border border-ink/[0.08] bg-surface p-4 text-left shadow-card transition hover:shadow-lift"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 flex-1 text-[14px] font-bold leading-snug text-ink">
                    {row.title}
                  </span>
                  {row.dueDate ? (
                    <span
                      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-lg px-2 text-[10.5px] font-bold ${dueClasses(badge)}`}
                    >
                      {formatDueDate(row.dueDate, now)}
                    </span>
                  ) : null}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex rounded-full bg-canvas px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                    {row.listTitle}
                  </span>
                  {row.labels.map((label) => {
                    const style = getLabelStyle(label.color);
                    return (
                      <span
                        key={label.id}
                        className="inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-bold"
                        style={{
                          backgroundColor: style.bg,
                          color: style.text,
                          borderColor: style.border,
                        }}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: label.color }}
                          aria-hidden="true"
                        />
                        {label.name}
                      </span>
                    );
                  })}
                </span>
                {row.members.length > 0 ? (
                  <span className="mt-2.5 flex -space-x-1.5">
                    {row.members.map((member) => (
                      <MemberAvatar key={member.id} member={member} size="sm" />
                    ))}
                  </span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
