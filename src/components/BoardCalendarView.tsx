import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import type { Board, BoardFilters } from '../types';
import { formatDueDate, getDueBadgeState, toISODate } from '../lib/date';
import { buildMonthGrid, getVisibleCards, groupCardsByDueDate, monthLabel, shiftMonth } from '../lib/views';

interface BoardCalendarViewProps {
  board: Board;
  filters: BoardFilters;
  now: Date;
  onOpenCard: (cardId: string) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function BoardCalendarView({ board, filters, now, onOpenCard }: BoardCalendarViewProps) {
  const [cursor, setCursor] = useState(() => ({ year: now.getFullYear(), month: now.getMonth() }));
  const [selectedDay, setSelectedDay] = useState<string>(() => toISODate(now));

  const visible = useMemo(() => getVisibleCards(board, filters, now), [board, filters, now]);
  const grouped = useMemo(() => groupCardsByDueDate(visible), [visible]);
  const cells = useMemo(() => buildMonthGrid(cursor.year, cursor.month, now), [cursor, now]);
  const selectedCards = grouped.get(selectedDay) ?? [];
  const undatedCount = visible.filter((item) => !item.card.dueDate).length;

  const goToday = () => {
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDay(toISODate(now));
  };

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <div className="overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-canvas text-ink-soft">
              <CalendarDays size={17} aria-hidden="true" />
            </span>
            <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
              {monthLabel(cursor.year, cursor.month)}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => setCursor((value) => shiftMonth(value.year, value.month, -1))}
              className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas"
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={goToday}
              className="h-9 rounded-full border border-line bg-surface px-3.5 text-[12px] font-bold text-ink-soft transition hover:bg-canvas"
            >
              Today
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => setCursor((value) => shiftMonth(value.year, value.month, 1))}
              className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas"
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="kando-scroll overflow-x-auto">
          <div className="min-w-[640px]">
            <div className="grid grid-cols-7 border-b border-line bg-canvas/60">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="px-2 py-2 text-center text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted"
                >
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((cell) => {
                if (!cell.date) return <div key={`empty-${cell.day}`} className="min-h-[104px] border-b border-r border-line/70" />;
                const dayCards = grouped.get(cell.date) ?? [];
                const selected = selectedDay === cell.date;
                return (
                  <div
                    key={cell.date}
                    className={`min-h-[104px] border-b border-r border-line/70 p-1.5 ${
                      cell.inMonth ? 'bg-surface' : 'bg-canvas/45'
                    } ${selected ? 'ring-2 ring-inset ring-ember-strong/60' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedDay(cell.date!)}
                      aria-label={`Select ${cell.date}${dayCards.length ? `, ${dayCards.length} cards` : ''}`}
                      aria-pressed={selected}
                      className={`grid h-6 min-w-6 place-items-center rounded-full px-1.5 text-[11px] font-bold transition ${
                        cell.isToday
                          ? 'bg-ember-strong text-white'
                          : cell.inMonth
                            ? 'text-ink-soft hover:bg-canvas'
                            : 'text-muted/70 hover:bg-canvas'
                      }`}
                    >
                      {cell.day}
                    </button>
                    <div className="mt-1 space-y-1">
                      {dayCards.slice(0, 3).map((item) => {
                        const badge = getDueBadgeState(item.card.dueDate, item.card.dueDone, now);
                        return (
                          <button
                            key={item.card.id}
                            type="button"
                            onClick={() => onOpenCard(item.card.id)}
                            title={item.card.title}
                            className={`block w-full truncate rounded-md px-1.5 py-1 text-left text-[10.5px] font-bold transition hover:brightness-95 ${
                              badge === 'done'
                                ? 'bg-fern-soft text-fern'
                                : badge === 'overdue'
                                  ? 'bg-[#FCE5DF] text-[#9F2C16]'
                                  : badge === 'soon'
                                    ? 'bg-[#FBF0D2] text-[#71500A]'
                                    : 'bg-canvas text-ink-soft'
                            }`}
                          >
                            {item.card.dueDone ? '✓ ' : ''}
                            {item.card.title}
                          </button>
                        );
                      })}
                      {dayCards.length > 3 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedDay(cell.date!)}
                          className="block w-full rounded-md px-1.5 py-0.5 text-left text-[10px] font-bold text-muted hover:text-ink"
                        >
                          +{dayCards.length - 3} more
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-[22px] border border-ink/[0.08] bg-surface p-4 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-ink">
            {selectedDay ? formatDueDate(selectedDay, now) : 'Selected day'}
            <span className="ml-2 text-xs font-semibold text-muted">
              {selectedCards.length} {selectedCards.length === 1 ? 'card' : 'cards'}
            </span>
          </h3>
          {undatedCount > 0 ? (
            <span className="text-[11.5px] font-semibold text-muted">
              {undatedCount} {undatedCount === 1 ? 'card has' : 'cards have'} no due date
            </span>
          ) : null}
        </div>
        {selectedCards.length === 0 ? (
          <p className="mt-2 text-xs leading-relaxed text-muted">
            No cards due on this day. Pick another day, or add a due date in card detail.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {selectedCards.map((item) => (
              <li key={item.card.id}>
                <button
                  type="button"
                  onClick={() => onOpenCard(item.card.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-line bg-paper px-3 py-2.5 text-left transition hover:border-line-strong"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-bold text-ink">
                      {item.card.title}
                    </span>
                    <span className="mt-0.5 block text-[11px] font-semibold text-muted">
                      {item.listTitle}
                    </span>
                  </span>
                  {item.card.dueDone ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-fern">
                      <Check size={13} strokeWidth={3} aria-hidden="true" />
                      Done
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
