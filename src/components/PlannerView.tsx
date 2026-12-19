import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { KandoState } from '../types';
import {
  buildPlannerWeek,
  plannerTotalCards,
  plannerWeekRangeLabel,
  shiftPlannerWeek,
} from '../lib/planner';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';
import { PRIORITY_LABELS } from '../lib/listSort';
import { formatDueDate } from '../lib/date';
import { priorityBadgeClass } from './CardExtras';
import { MobileChipsRow, MobileFilterButton, MobileSheet, MobileSheetFooter } from './MobileSheet';

interface PlannerViewProps {
  workspace: KandoState;
  now: Date;
  onJump: (boardId: string, cardId: string) => void;
  onGoHome: () => void;
  onNewBoard: () => void;
  compact?: boolean;
}

export function PlannerView({
  workspace,
  now,
  onJump,
  onGoHome,
  onNewBoard,
  compact = false,
}: PlannerViewProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const hasBoards = useMemo(
    () =>
      getWorkspaceBoards(workspace, activeWorkspace.id).some((board) => !board.archived),
    [workspace, activeWorkspace.id],
  );
  const [anchor, setAnchor] = useState(() => new Date(now));
  const [hideDone, setHideDone] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const allDays = useMemo(
    () => buildPlannerWeek(workspace, anchor, { workspaceId: activeWorkspace.id }),
    [workspace, anchor, activeWorkspace.id],
  );
  const days = useMemo(
    () => (hideDone ? allDays.map((day) => ({ ...day, cards: day.cards.filter((card) => !card.dueDone) })) : allDays),
    [allDays, hideDone],
  );
  const total = plannerTotalCards(days);
  const rangeLabel = plannerWeekRangeLabel(anchor);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  if (compact) {
    return (
      <main
        data-testid="planner-pane"
        className="kando-scroll flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-canvas"
      >
        <div className="sticky top-0 z-20 flex-none border-b border-line bg-paper/95 px-3 py-2 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-ember-soft text-ember-strong">
                <CalendarDays size={15} aria-hidden="true" />
              </span>
              <h2 className="shrink-0 whitespace-nowrap font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-ink">
                Planner
              </h2>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-ink/[0.07] px-2 py-0.5 text-[13px] font-bold text-ink-soft">
                {total}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAnchor(new Date(now))}
              className="inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full bg-ink px-2.5 text-[13px] font-bold text-paper transition hover:bg-[#2b352f]"
            >
              This week
            </button>
          </div>
          <div className="mt-1.5 flex items-center gap-1" role="group" aria-label="Planner week">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setAnchor((current) => shiftPlannerWeek(current, -1))}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink transition hover:bg-canvas"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span className="inline-flex min-h-8 min-w-0 flex-1 items-center justify-center rounded-full border border-line bg-surface px-2 py-1 text-center text-[13px] font-bold leading-tight text-ink">
              {rangeLabel}
            </span>
            <button
              type="button"
              aria-label="Next week"
              onClick={() => setAnchor((current) => shiftPlannerWeek(current, 1))}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink transition hover:bg-canvas"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-2 p-2.5">
          {total === 0 ? (
            <div className="rounded-2xl border border-dashed border-ink/15 bg-surface/70 px-3 py-6 text-center shadow-card">
              <div className="mx-auto grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ember-strong">
                <CalendarDays size={19} aria-hidden="true" />
              </div>
              <h3 className="mt-2 font-display text-[18px] font-semibold tracking-[-0.02em] text-ink">
                {hasBoards ? 'No due dates this week' : 'No boards yet'}
              </h3>
              <p className="mt-1 text-[13px] leading-snug text-muted">
                {hasBoards
                  ? 'Give a card a due date on any board and it will show here.'
                  : 'Create a board to plan cards by week.'}
              </p>
            </div>
          ) : (
            days.map((day) => (
              <section
                key={day.date}
                aria-label={`${day.weekday}, ${day.date}`}
                className={`rounded-2xl border p-2.5 ${
                  day.isToday
                    ? 'border-ember-strong/45 bg-ember-soft/55'
                    : 'border-line bg-surface/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="text-[13px] font-bold uppercase tracking-[0.12em] text-muted">
                      {day.dayLabel}
                    </span>
                    <span className="font-display text-[18px] font-semibold leading-none text-ink">
                      {Number(day.date.slice(8, 10))}
                    </span>
                    {day.isToday ? (
                      <span className="rounded-full bg-ember-strong px-1.5 py-0.5 text-[13px] font-bold uppercase tracking-[0.06em] text-white">
                        Today
                      </span>
                    ) : null}
                  </div>
                  <span className="rounded-full bg-canvas px-2 py-0.5 text-[13px] font-bold text-muted">
                    {day.cards.length}
                  </span>
                </div>
                {day.cards.length === 0 ? (
                  <p className="mt-1.5 rounded-xl border border-dashed border-ink/10 px-2 py-1.5 text-center text-[13px] font-semibold text-muted">
                    No cards due.
                  </p>
                ) : (
                  <div className="mt-1.5 space-y-1.5">
                    {day.cards.map((card) => (
                      <button
                        key={`${card.boardId}-${card.cardId}`}
                        type="button"
                        onClick={() => onJump(card.boardId, card.cardId)}
                        aria-label={`Open planner card: ${card.cardTitle}`}
                        className={`group w-full rounded-xl border bg-paper px-2.5 py-2 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card ${
                          card.dueDate === today && !card.dueDone
                            ? 'border-ember-strong/35'
                            : 'border-line'
                        }`}
                      >
                        {card.labelColors.length > 0 || (card.startDate && card.startDate < card.dueDate) ? (
                          <span className="mb-1 flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                              {card.labelColors.slice(0, 4).map((color, index) => (
                                <span
                                  key={`${color}-${index}`}
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: color }}
                                />
                              ))}
                            </span>
                            {card.startDate && card.startDate < card.dueDate ? (
                              <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[9.5px] font-bold text-ink-soft">
                                {formatDueDate(card.startDate, now)} – {formatDueDate(card.dueDate, now)}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        <span
                          className={`block break-words text-[13.5px] font-bold leading-snug ${
                            card.dueDone ? 'text-muted line-through' : 'text-ink'
                          }`}
                        >
                          {card.cardTitle}
                        </span>
                        <span
                          title={`${card.boardTitle} · ${card.listTitle}`}
                          className="mt-0.5 block min-w-0 text-[11.5px] font-semibold leading-tight text-muted"
                        >
                          <span className="block break-words">{card.boardTitle}</span>
                          <span className="mt-0.5 block break-words text-muted/90">{card.listTitle}</span>
                        </span>
                        {card.priority !== 'none' ? (
                          <span
                            className={`mt-1 inline-flex h-6 items-center rounded-md px-1.5 text-[13px] font-bold ${priorityBadgeClass(card.priority)}`}
                          >
                            {PRIORITY_LABELS[card.priority]}
                          </span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ))
          )}
        </div>
      </main>
    );
  }

  return (
    <main
      data-testid="planner-view"
      className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-10"
    >
      <div className="mx-auto w-full max-w-[1320px] px-4 pt-3 sm:px-6 sm:pt-5 lg:px-8">
        <div className="flex items-center justify-between gap-2 md:items-end md:gap-4">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              {activeWorkspace.name}
              <span className="mx-1 hidden h-1 w-1 rounded-full bg-ink/25 sm:inline-block" aria-hidden="true" />
              <span className="hidden text-muted sm:inline">Week view</span>
            </p>
            <h1 className="mt-1 font-display text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-1.5 sm:text-[36px]">
              Planner
            </h1>
            <p className="mt-1.5 hidden max-w-[600px] text-[13.5px] leading-snug text-ink-soft sm:block">
              Every card with a due date across your boards, in one calm week.
            </p>
          </div>
          <div className="hidden flex-wrap items-center gap-2 md:flex" role="group" aria-label="Planner week">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setAnchor((current) => shiftPlannerWeek(current, -1))}
              className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink transition hover:bg-canvas"
            >
              <ChevronLeft size={17} aria-hidden="true" />
            </button>
            <span className="inline-flex h-9 items-center rounded-full border border-line bg-surface px-4 text-[13px] font-bold text-ink">
              {rangeLabel}
            </span>
            <button
              type="button"
              aria-label="Next week"
              onClick={() => setAnchor((current) => shiftPlannerWeek(current, 1))}
              className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink transition hover:bg-canvas"
            >
              <ChevronRight size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setAnchor(new Date(now))}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-bold text-paper transition hover:bg-[#2b352f]"
            >
              <CalendarDays size={14} aria-hidden="true" />
              This week
            </button>
          </div>
          <div className="md:hidden">
            <MobileFilterButton
              label="Planner options"
              activeCount={hideDone ? 1 : 0}
              expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            />
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2 md:hidden">
          <span className="min-w-0 break-words rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-bold leading-tight text-ink">{rangeLabel}</span>
          {hideDone ? <span className="shrink-0 text-[13px] font-semibold text-muted">Done hidden</span> : null}
        </div>
        <div className="-mx-4">
          <MobileChipsRow
            items={hideDone ? [{ key: 'hide-done', label: 'Hide done', onRemove: () => setHideDone(false) }] : []}
          />
        </div>

        {total === 0 ? (
          <div className="mt-4 rounded-[28px] border border-dashed border-ink/15 bg-surface/70 px-5 py-9 text-center shadow-card sm:mt-7 sm:px-6 sm:py-12">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-canvas text-ember-strong">
              <CalendarDays size={24} aria-hidden="true" />
            </div>
            <h2 className="mt-4 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
              {hasBoards ? 'No due dates this week' : 'No boards yet'}
            </h2>
            <p className="mx-auto mt-1.5 max-w-[440px] text-sm leading-relaxed text-muted">
              {hasBoards
                ? 'Give a card a due date on any board and it will appear in this week view. You can also move to the next week or create a new card.'
                : 'Create your first board to plan work by week. Cards with due dates will show here, and you can move to the next week at any time.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              {hasBoards ? (
                <button
                  type="button"
                  onClick={onGoHome}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f]"
                >
                  Open a board
                </button>
              ) : null}
              <button
                type="button"
                onClick={onNewBoard}
                className={`inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold transition ${
                  hasBoards
                    ? 'border border-line-strong bg-surface text-ink hover:bg-canvas'
                    : 'bg-ink text-paper hover:bg-[#2b352f]'
                }`}
              >
                <Plus size={16} aria-hidden="true" />
                New board
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:mt-7 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4 2xl:grid-cols-7">
            {days.map((day) => (
              <section
                key={day.date}
                aria-label={`${day.weekday}, ${day.date}`}
                className={`min-h-0 rounded-[22px] border p-3 shadow-[0_1px_2px_rgba(28,35,31,0.04)] sm:min-h-[190px] ${
                  day.isToday
                    ? 'border-ember-strong/45 bg-ember-soft/55'
                    : 'border-line bg-surface/80'
                }`}
              >
                <div className="flex items-center justify-between gap-2 px-1">
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.13em] text-muted">
                      {day.dayLabel}
                    </p>
                    <p className="font-display text-[22px] font-semibold leading-tight text-ink">
                      {Number(day.date.slice(8, 10))}
                    </p>
                  </div>
                  {day.isToday ? (
                    <span className="rounded-full bg-ember-strong px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
                      Today
                    </span>
                  ) : (
                    <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-bold text-muted">
                      {day.cards.length}
                    </span>
                  )}
                </div>
                <div className="mt-2 space-y-2">
                  {day.cards.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-ink/10 px-2.5 py-3 text-center text-[11px] font-semibold text-muted">
                      No cards due.
                    </p>
                  ) : (
                    day.cards.map((card) => (
                      <button
                        key={`${card.boardId}-${card.cardId}`}
                        type="button"
                        onClick={() => onJump(card.boardId, card.cardId)}
                        aria-label={`Open planner card: ${card.cardTitle}`}
                        className={`group w-full rounded-xl border bg-paper px-2.5 py-2 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-card ${
                          card.dueDate === today && !card.dueDone
                            ? 'border-ember-strong/35'
                            : 'border-line'
                        }`}
                      >
                        {card.labelColors.length > 0 || (card.startDate && card.startDate < card.dueDate) ? (
                          <span className="mb-1 flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                              {card.labelColors.slice(0, 4).map((color, index) => (
                                <span
                                  key={`${color}-${index}`}
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: color }}
                                />
                              ))}
                            </span>
                            {card.startDate && card.startDate < card.dueDate ? (
                              <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[9px] font-bold text-ink-soft">
                                {formatDueDate(card.startDate, now)} – {formatDueDate(card.dueDate, now)}
                              </span>
                            ) : null}
                          </span>
                        ) : null}
                        <span
                          className={`block text-[12px] font-bold leading-snug ${
                            card.dueDone ? 'text-muted line-through' : 'text-ink'
                          }`}
                        >
                          {card.cardTitle}
                        </span>
                        <span
                          title={`${card.boardTitle} · ${card.listTitle}`}
                          className="mt-1 block min-w-0 text-[10px] font-semibold leading-tight text-muted"
                        >
                          <span className="block break-words">{card.boardTitle}</span>
                          <span className="mt-0.5 block break-words text-muted/90">{card.listTitle}</span>
                        </span>
                        {card.priority !== 'none' ? (
                          <span
                            className={`mt-1.5 inline-flex h-5 items-center rounded-md px-1.5 text-[9.5px] font-bold ${priorityBadgeClass(card.priority)}`}
                          >
                            {PRIORITY_LABELS[card.priority]}
                          </span>
                        ) : null}
                      </button>
                    ))
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Planner options"
          footer={
            <MobileSheetFooter
              onReset={() => {
                setAnchor(new Date(now));
                setHideDone(false);
              }}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-[13px] font-bold text-ink-soft">Week</p>
              <div className="grid grid-cols-[44px_1fr_44px] items-center gap-2" role="group" aria-label="Planner week phone">
                <button
                  type="button"
                  aria-label="Previous week"
                  onClick={() => setAnchor((current) => shiftPlannerWeek(current, -1))}
                  className="grid h-11 w-11 place-items-center rounded-full border border-line bg-surface text-ink"
                >
                  <ChevronLeft size={17} aria-hidden="true" />
                </button>
                <span className="inline-flex min-h-11 min-w-0 items-center justify-center rounded-2xl border border-line bg-surface px-2 py-1 text-center text-[13px] font-bold leading-tight text-ink">
                  {rangeLabel}
                </span>
                <button
                  type="button"
                  aria-label="Next week"
                  onClick={() => setAnchor((current) => shiftPlannerWeek(current, 1))}
                  className="grid h-11 w-11 place-items-center rounded-full border border-line bg-surface text-ink"
                >
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAnchor(new Date(now))}
                className="mt-2 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[13px] font-bold text-ink"
              >
                <CalendarDays size={14} aria-hidden="true" />
                This week
              </button>
            </div>
            <button
              type="button"
              aria-pressed={hideDone}
              onClick={() => setHideDone((value) => !value)}
              className={`flex h-12 w-full items-center justify-between gap-3 rounded-2xl border px-4 text-[14px] font-bold transition ${
                hideDone ? 'border-ink bg-ink text-paper' : 'border-line bg-surface text-ink'
              }`}
            >
              Hide completed cards
              <span className={`rounded-full px-2 py-0.5 text-[13px] ${hideDone ? 'bg-paper/20' : 'bg-ink/[0.07]'}`}>
                {hideDone ? 'On' : 'Off'}
              </span>
            </button>
          </div>
        </MobileSheet>
      ) : null}
    </main>
  );
}
