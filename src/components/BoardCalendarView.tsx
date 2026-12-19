import {
  useMemo,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import type { Board, BoardFilters, Card, KandoState, LabelDef, Priority } from '../types';
import { formatDueDate, getDueBadgeState, parseISODate, toISODate } from '../lib/date';
import { buildMonthGrid, getVisibleCards, monthLabel, shiftMonth, type VisibleCard } from '../lib/views';
import {
  addISODays,
  buildCalendarWeek,
  buildDayLoads,
  buildSpanSegmentsByDate,
  calendarDayLabel,
  calendarWeekRangeLabel,
  CALENDAR_LOAD_WARNING,
  getCardSpanRange,
  isHeavyLoad,
  isWeekendDate,
  rescheduleCardDates,
  shiftCalendarISO,
  splitCalendarCards,
  type CalendarViewMode,
  type DropTarget,
  type SpanSegment,
} from '../lib/calendar';
import { clearFilters, hasActiveFilters } from '../lib/filters';
import { getLabelStyle } from '../lib/labels';
import { PRIORITIES, PRIORITY_LABELS } from '../lib/listSort';
import { updateCard } from '../lib/boardState';
import { ActionMenu } from './ActionMenu';

interface BoardCalendarViewProps {
  board: Board;
  displayName?: string;
  filters: BoardFilters;
  now: Date;
  readOnly?: boolean;
  onChange?: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onFiltersChange?: (filters: BoardFilters) => void;
  onOpenCard: (cardId: string) => void;
  onOpenQuickCapture?: (options?: { dueDate?: string }) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const VIEW_OPTIONS: Array<{ id: CalendarViewMode; label: string }> = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
];

const PRIORITY_DOT_CLASS: Record<Priority, string> = {
  urgent: 'bg-[#B42318]',
  high: 'bg-[#C2571A]',
  medium: 'bg-[#B7791F]',
  low: 'bg-[#2F649C]',
  none: 'bg-ink/20',
};

function truncate(text: string, max = 28): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function labelsForCard(board: Board, card: Card): LabelDef[] {
  return card.labels
    .map((id) => board.labels.find((label) => label.id === id))
    .filter((label): label is LabelDef => Boolean(label));
}

function chipTone(card: Card, now: Date): string {
  if (card.dueDone) return 'border-line/70 bg-canvas/90 text-muted line-through decoration-1';
  const badge = getDueBadgeState(card.dueDate, card.dueDone, now);
  if (badge === 'overdue') return 'border-[#F3C0B3] bg-[#FCE5DF] text-[#9F2C16]';
  if (badge === 'soon') return 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]';
  return 'border-line/70 bg-paper text-ink';
}

function barStyle(card: Card, labels: LabelDef[], now: Date): CSSProperties {
  if (card.dueDone) {
    return { backgroundColor: 'rgba(28, 35, 31, 0.07)', color: 'var(--color-muted)' };
  }
  const badge = getDueBadgeState(card.dueDate, card.dueDone, now);
  if (badge === 'overdue') {
    return { backgroundColor: '#FCE5DF', color: '#9F2C16', borderColor: '#F3C0B3' };
  }
  const primary = labels[0];
  if (!primary) {
    return { backgroundColor: 'rgba(47, 107, 85, 0.10)', color: 'var(--color-ink)' };
  }
  const style = getLabelStyle(primary.color);
  return { backgroundColor: style.bg, color: style.text, borderColor: style.border };
}

function LabelEdge({ labels }: { labels: readonly LabelDef[] }) {
  if (labels.length === 0) return null;
  const shown = labels.slice(0, 3);
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0 flex w-[3px] flex-col overflow-hidden"
    >
      {shown.map((label, index) => (
        <span
          key={`${label.id}-${index}`}
          className="min-h-[2px] flex-1"
          style={{ backgroundColor: label.color }}
        />
      ))}
      {labels.length > 3 ? <span className="min-h-[2px] flex-1 bg-ink/20" /> : null}
    </span>
  );
}

function LabelDots({ labels }: { labels: readonly LabelDef[] }) {
  if (labels.length === 0) return null;
  const shown = labels.slice(0, 3);
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5" aria-hidden="true">
      {shown.map((label) => (
        <span
          key={label.id}
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: label.color }}
        />
      ))}
      {labels.length > 3 ? (
        <span className="text-[9px] font-bold leading-none text-muted">+{labels.length - 3}</span>
      ) : null}
    </span>
  );
}

function PriorityDot({ priority }: { priority: Priority }) {
  return (
    <span
      aria-hidden="true"
      title={`Priority: ${PRIORITY_LABELS[priority]}`}
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${PRIORITY_DOT_CLASS[priority]}`}
    />
  );
}

interface CardChipProps {
  item: VisibleCard;
  board: Board;
  now: Date;
  canEdit: boolean;
  dragging: boolean;
  variant?: 'chip' | 'bar';
  segment?: SpanSegment | null;
  showTitle?: boolean;
  onOpen: () => void;
  onDragStart: (event: ReactDragEvent<HTMLElement>, item: VisibleCard) => void;
  onDragEnd: () => void;
  onMoveBy: (days: number) => void;
}

function CardChip({
  item,
  board,
  now,
  canEdit,
  dragging,
  variant = 'chip',
  segment = null,
  showTitle = true,
  onOpen,
  onDragStart,
  onDragEnd,
  onMoveBy,
}: CardChipProps) {
  const { card } = item;
  const labels = labelsForCard(board, card);
  const range = getCardSpanRange(card);
  const badge = getDueBadgeState(card.dueDate, card.dueDone, now);
  const stateLabel = card.dueDone
    ? 'Done'
    : badge === 'overdue'
      ? 'Overdue'
      : badge === 'soon'
        ? 'Due soon'
        : '';
  const dateLabel = range
    ? `${formatDueDate(range.startDate, now)} to ${formatDueDate(range.endDate, now)}`
    : card.dueDate
      ? `due ${formatDueDate(card.dueDate, now)}`
      : 'no date';
  const ariaLabel = `${card.title}, ${dateLabel}${stateLabel ? `, ${stateLabel}` : ''}${
    labels.length ? `, labels ${labels.map((label) => label.name).join(', ')}` : ''
  }, priority ${PRIORITY_LABELS[card.priority]}. Use arrow keys or the date menu to move it.`;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!canEdit) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onMoveBy(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onMoveBy(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      onMoveBy(-7);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onMoveBy(7);
    }
  };

  if (variant === 'bar' && segment) {
    const rounding = `${segment.isStart ? 'rounded-l-md' : 'rounded-l-none'} ${
      segment.isEnd ? 'rounded-r-md' : 'rounded-r-none'
    }`;
    const margins = `${segment.continuesBefore ? '-ml-[7px]' : ''} ${
      segment.continuesAfter ? '-mr-[7px]' : ''
    }`;
    const style = barStyle(card, labels, now);
    return (
      <button
        type="button"
        data-card-id={card.id}
        draggable={canEdit}
        onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          onOpen();
        }}
        onDragStart={(event) => onDragStart(event, item)}
        onDragEnd={onDragEnd}
        onKeyDown={handleKeyDown}
        aria-label={ariaLabel}
        title={`${card.title} · ${dateLabel}. Drag to another day, or use arrow keys to move.`}
        className={`relative z-[1] flex h-6 min-w-0 max-w-full items-center gap-1 overflow-hidden border-y px-1.5 text-left text-[10.5px] font-bold leading-none transition focus-visible:z-[2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 ${rounding} ${margins} ${
          dragging ? 'opacity-45' : 'opacity-100'
        } ${card.dueDone ? 'line-through decoration-1' : ''}`}
        style={style}
      >
        <LabelEdge labels={labels} />
        {segment.isStart ? (
          <PriorityDot priority={card.priority} />
        ) : (
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-transparent" />
        )}
        {showTitle ? (
          <span className="min-w-0 flex-1 truncate">{card.title}</span>
        ) : (
          <span className="sr-only">{card.title}</span>
        )}
        {segment.isEnd && card.dueDone ? (
          <Check size={11} strokeWidth={3} aria-hidden="true" className="shrink-0" />
        ) : null}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-card-id={card.id}
      draggable={canEdit}
      onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        onOpen();
      }}
      onDragStart={(event) => onDragStart(event, item)}
      onDragEnd={onDragEnd}
      onKeyDown={handleKeyDown}
      aria-label={ariaLabel}
      title={`${card.title} · ${dateLabel}. Drag to another day, or use arrow keys to move.`}
      className={`relative flex min-h-6 w-full min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-md border py-1 pl-2 pr-1.5 text-left text-[10.5px] font-bold leading-tight transition hover:border-line-strong hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 ${
        chipTone(card, now)
      } ${dragging ? 'opacity-45' : 'opacity-100'}`}
    >
      <LabelEdge labels={labels} />
      <PriorityDot priority={card.priority} />
      <span className="min-w-0 flex-1 truncate">{card.title}</span>
      {card.dueDone ? (
        <Check size={11} strokeWidth={3} aria-hidden="true" className="shrink-0" />
      ) : (
        <LabelDots labels={labels} />
      )}
    </button>
  );
}

function LoadBadge({ date, count }: { date: string; count: number }) {
  if (count <= 0) return null;
  const heavy = isHeavyLoad(count);
  return (
    <span
      title={
        heavy
          ? `${count} cards due — heavy day (${CALENDAR_LOAD_WARNING}+)`
          : `${count} ${count === 1 ? 'card' : 'cards'} due`
      }
      aria-label={`${count} ${count === 1 ? 'card' : 'cards'} due on ${date}${heavy ? ', heavy day' : ''}`}
      className={`inline-flex h-4 min-w-4 shrink-0 items-center justify-center gap-0.5 rounded-full px-0.5 text-[9px] font-bold leading-none sm:h-5 sm:min-w-5 sm:px-1 sm:text-[10px] ${
        heavy
          ? 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]'
          : 'bg-ink/[0.07] text-ink-soft'
      }`}
    >
      <span
        aria-hidden="true"
        className={`h-1 w-1 rounded-full sm:hidden ${
          heavy ? 'bg-[#9F2C16]' : 'bg-ember-strong'
        }`}
      />
      {count}
    </span>
  );
}

export function BoardCalendarView({
  board,
  displayName = 'You',
  filters,
  now,
  readOnly = false,
  onChange,
  onFiltersChange,
  onOpenCard,
  onOpenQuickCapture,
}: BoardCalendarViewProps) {
  const [cursor, setCursor] = useState(() => ({ year: now.getFullYear(), month: now.getMonth() }));
  const [selectedDay, setSelectedDay] = useState<string>(() => toISODate(now));
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [draggingCardId, setDraggingCardId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [liveMessage, setLiveMessage] = useState('');

  const todayISO = toISODate(now);
  const canEdit = !readOnly && Boolean(onChange);
  const canQuickAdd = canEdit && Boolean(onOpenQuickCapture);

  const visible = useMemo(() => getVisibleCards(board, filters, now), [board, filters, now]);
  const split = useMemo(() => splitCalendarCards(visible), [visible]);
  const loads = useMemo(() => buildDayLoads(visible), [visible]);
  const cells = useMemo(() => buildMonthGrid(cursor.year, cursor.month, now), [cursor, now]);
  const monthDates = useMemo(() => cells.map((cell) => cell.date ?? ''), [cells]);
  const monthSpans = useMemo(
    () => buildSpanSegmentsByDate(split.spans, monthDates),
    [split.spans, monthDates],
  );
  const weekDays = useMemo(() => buildCalendarWeek(selectedDay, now, 0), [selectedDay, now]);
  const weekDates = useMemo(() => weekDays.map((day) => day.date), [weekDays]);
  const weekSpans = useMemo(
    () => buildSpanSegmentsByDate(split.spans, weekDates),
    [split.spans, weekDates],
  );

  const selectedCards = split.byDue.get(selectedDay) ?? [];
  const selectedLoad = loads.get(selectedDay) ?? 0;
  const monthDueCount = cells
    .filter((cell) => cell.inMonth && cell.date)
    .reduce((total, cell) => total + (loads.get(cell.date!) ?? 0), 0);
  const monthAgendaDays = cells.filter(
    (cell) => cell.inMonth && cell.date && (split.byDue.get(cell.date)?.length ?? 0) > 0,
  );

  const visibleById = useMemo(() => {
    const map = new Map<string, VisibleCard>();
    for (const item of visible) map.set(item.card.id, item);
    return map;
  }, [visible]);

  const rescheduleCard = (cardId: string, nextDate: string | null) => {
    if (!canEdit || !onChange) return;
    const item = visibleById.get(cardId);
    if (!item) return;
    const patch = rescheduleCardDates(item.card, nextDate);
    if (patch.dueDate === item.card.dueDate && patch.startDate === item.card.startDate) return;
    const title = truncate(item.card.title, 30);
    const label = nextDate
      ? `Move “${title}” to ${formatDueDate(nextDate, now)}`
      : `Clear due date for “${title}”`;
    onChange(
      (state) => updateCard(state, board.id, cardId, patch, displayName),
      label,
    );
    if (nextDate) setSelectedDay(nextDate);
    setLiveMessage(
      nextDate
        ? `${item.card.title} moved to ${formatDueDate(nextDate, now)}.`
        : `${item.card.title} is now undated.`,
    );
  };

  const moveCardBy = (item: VisibleCard, days: number) => {
    const anchor = item.card.dueDate ?? selectedDay;
    rescheduleCard(item.card.id, shiftCalendarISO(anchor, days));
  };

  const quickAddOn = (date?: string) => {
    if (!canQuickAdd || !onOpenQuickCapture) return;
    if (date) setSelectedDay(date);
    onOpenQuickCapture(date ? { dueDate: date } : undefined);
  };

  const startDrag = (event: ReactDragEvent<HTMLElement>, item: VisibleCard) => {
    if (!canEdit) {
      event.preventDefault();
      return;
    }
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', item.card.id);
    event.dataTransfer.setData('application/x-kando-card', item.card.id);
    setDraggingCardId(item.card.id);
    setLiveMessage(`Dragging ${item.card.title}. Drop on a day to move it.`);
  };

  const endDrag = () => {
    setDraggingCardId(null);
    setDropTarget(null);
  };

  const allowDropOn = (event: ReactDragEvent<HTMLElement>, target: string) => {
    if (!canEdit || !draggingCardId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dropTarget !== target) setDropTarget(target);
  };

  const dropOn = (event: ReactDragEvent<HTMLElement>, target: string) => {
    if (!canEdit) return;
    event.preventDefault();
    const cardId =
      event.dataTransfer.getData('application/x-kando-card') ||
      event.dataTransfer.getData('text/plain') ||
      draggingCardId;
    endDrag();
    if (!cardId) return;
    if (target === 'no-date') {
      rescheduleCard(cardId, null);
    } else {
      rescheduleCard(cardId, target);
    }
  };

  const selectView = (mode: CalendarViewMode) => {
    setViewMode(mode);
    if (mode === 'month') {
      const date = parseISODate(selectedDay);
      if (date) setCursor({ year: date.getFullYear(), month: date.getMonth() });
    }
    if (mode !== 'day') setDropTarget(null);
  };

  const goToday = () => {
    setCursor({ year: now.getFullYear(), month: now.getMonth() });
    setSelectedDay(todayISO);
  };

  const navigate = (direction: -1 | 1) => {
    if (viewMode === 'month') {
      setCursor((value) => shiftMonth(value.year, value.month, direction));
      return;
    }
    const step = viewMode === 'week' ? 7 * direction : direction;
    setSelectedDay((current) => shiftCalendarISO(current, step));
  };

  const duration = viewMode === 'month' ? 'month' : viewMode === 'week' ? 'week' : 'day';
  const title =
    viewMode === 'month'
      ? monthLabel(cursor.year, cursor.month)
      : viewMode === 'week'
        ? calendarWeekRangeLabel(selectedDay)
        : calendarDayLabel(selectedDay);

  const handleDayBlankClick = (event: ReactMouseEvent<HTMLDivElement>, date: string) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea, [role="menuitem"]')) return;
    setSelectedDay(date);
    quickAddOn(date);
  };

  const renderChipItem = (
    item: VisibleCard,
    options: { variant?: 'chip' | 'bar'; segment?: SpanSegment | null; showTitle?: boolean } = {},
  ) => (
    <CardChip
      key={options.segment ? `${item.card.id}-${options.segment.date}` : item.card.id}
      item={item}
      board={board}
      now={now}
      canEdit={canEdit}
      dragging={draggingCardId === item.card.id}
      variant={options.variant}
      segment={options.segment}
      showTitle={options.showTitle}
      onOpen={() => onOpenCard(item.card.id)}
      onDragStart={startDrag}
      onDragEnd={endDrag}
      onMoveBy={(days) => moveCardBy(item, days)}
    />
  );

  const renderDayCellContents = (
    date: string,
    options: { compact?: boolean } = {},
  ) => {
    const spanEntries = (options.compact ? undefined : monthSpans.get(date)) ?? [];
    const singleCards = split.singleByDue.get(date) ?? [];
    return { spanEntries, singleCards };
  };

  const renderSelectedDayPanel = () => (
    <section
      aria-label={`Cards due ${selectedDay}`}
      onDragOver={(event) => allowDropOn(event, selectedDay)}
      onDrop={(event) => dropOn(event, selectedDay)}
      className={`min-w-0 rounded-[22px] border bg-surface p-3.5 shadow-card transition sm:p-4 ${
        dropTarget === selectedDay
          ? 'border-fern ring-2 ring-fern/25'
          : 'border-ink/[0.08]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
            <span>{formatDueDate(selectedDay, now)}</span>
            <span className="text-xs font-semibold text-muted">
              {selectedCards.length} {selectedCards.length === 1 ? 'card' : 'cards'}
            </span>
            {selectedLoad > 0 ? <LoadBadge date={selectedDay} count={selectedLoad} /> : null}
          </h3>
          {selectedDay === todayISO ? (
            <p className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.12em] text-ember-strong">
              Today
            </p>
          ) : null}
        </div>
        {canQuickAdd ? (
          <button
            type="button"
            onClick={() => quickAddOn(selectedDay)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[12px] font-bold text-ink transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
          >
            <Plus size={14} aria-hidden="true" />
            Add card
          </button>
        ) : null}
      </div>
      {selectedCards.length === 0 ? (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          No cards due on this day.{' '}
          {canQuickAdd ? 'Click or tap the day to add one.' : 'Pick another day to see its cards.'}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {selectedCards.map((item) => {
            const labels = labelsForCard(board, item.card);
            const badge = getDueBadgeState(item.card.dueDate, item.card.dueDone, now);
            const range = getCardSpanRange(item.card);
            return (
              <li
                key={item.card.id}
                className={`min-w-0 rounded-xl border bg-paper px-3 py-2.5 transition ${
                  draggingCardId === item.card.id ? 'opacity-50' : ''
                } ${
                  item.card.dueDone
                    ? 'border-line/70 opacity-80'
                    : badge === 'overdue'
                      ? 'border-[#F3C0B3] bg-[#FFF8F6]'
                      : 'border-line hover:border-line-strong'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2">
                  <button
                    type="button"
                    data-card-id={item.card.id}
                    draggable={canEdit}
                    onClick={() => onOpenCard(item.card.id)}
                    onDragStart={(event) => startDrag(event, item)}
                    onDragEnd={endDrag}
                    onKeyDown={(event) => {
                      if (!canEdit || event.altKey || event.ctrlKey || event.metaKey) return;
                      if (event.key === 'ArrowLeft') {
                        event.preventDefault();
                        moveCardBy(item, -1);
                      } else if (event.key === 'ArrowRight') {
                        event.preventDefault();
                        moveCardBy(item, 1);
                      }
                    }}
                    aria-label={`Open card: ${item.card.title}, due ${formatDueDate(selectedDay, now)}${item.card.dueDone ? ', done' : badge === 'overdue' ? ', overdue' : ''}`}
                    className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                  >
                    <LabelDots labels={labels} />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block break-words text-[13px] font-bold leading-snug ${
                          item.card.dueDone ? 'text-muted line-through' : 'text-ink'
                        }`}
                      >
                        {item.card.title}
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-muted">
                        <span className="break-words">{item.listTitle}</span>
                        {range ? (
                          <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-ink-soft">
                            {formatDueDate(range.startDate, now)} – {formatDueDate(range.endDate, now)}
                          </span>
                        ) : null}
                        {item.card.priority !== 'none' ? (
                          <span className="inline-flex items-center gap-1">
                            <PriorityDot priority={item.card.priority} />
                            {PRIORITY_LABELS[item.card.priority]}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    {item.card.dueDone ? (
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-fern">
                        <Check size={13} strokeWidth={3} aria-hidden="true" />
                        Done
                      </span>
                    ) : null}
                  </button>
                  {canEdit ? (
                    <ActionMenu
                      label={`Date actions for ${item.card.title}`}
                      buttonClassName="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                      actions={[
                        {
                          label: 'Move one day earlier',
                          icon: <ChevronLeft size={15} />,
                          onSelect: () => rescheduleCard(item.card.id, addISODays(item.card.dueDate ?? selectedDay, -1)),
                        },
                        {
                          label: 'Move one day later',
                          icon: <ChevronRight size={15} />,
                          onSelect: () => rescheduleCard(item.card.id, addISODays(item.card.dueDate ?? selectedDay, 1)),
                        },
                        {
                          label: 'Move one week later',
                          onSelect: () => rescheduleCard(item.card.id, addISODays(item.card.dueDate ?? selectedDay, 7)),
                        },
                        {
                          label: 'Remove due date',
                          separatorBefore: true,
                          onSelect: () => rescheduleCard(item.card.id, null),
                        },
                      ]}
                    >
                      <MoreHorizontal size={17} aria-hidden="true" />
                    </ActionMenu>
                  ) : null}
                </div>
                {canEdit ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-4">
                    <label className="inline-flex min-w-0 items-center gap-1.5 text-[10.5px] font-bold text-muted">
                      <span className="whitespace-nowrap">Move to</span>
                      <input
                        type="date"
                        value={item.card.dueDate ?? ''}
                        aria-label={`Move ${item.card.title} to date`}
                        onChange={(event) =>
                          rescheduleCard(item.card.id, event.target.value || null)
                        }
                        className="h-8 min-w-0 max-w-[150px] rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink transition focus:border-ember-strong"
                      />
                    </label>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  const renderNoDateTray = () => (
    <section
      aria-label="No date cards"
      onDragOver={(event) => allowDropOn(event, 'no-date')}
      onDrop={(event) => dropOn(event, 'no-date')}
      className={`min-w-0 rounded-[22px] border bg-surface p-3.5 shadow-card transition sm:p-4 ${
        dropTarget === 'no-date'
          ? 'border-fern ring-2 ring-fern/25'
          : 'border-ink/[0.08]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">
          No date
          <span className="ml-2 text-xs font-semibold text-muted">
            {split.undated.length} {split.undated.length === 1 ? 'card' : 'cards'}
          </span>
        </h3>
        {dropTarget === 'no-date' ? (
          <span className="text-[11px] font-bold text-fern">Drop to clear date</span>
        ) : null}
      </div>
      {split.undated.length === 0 ? (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          {hasActiveFilters(filters)
            ? 'No undated cards match these filters.'
            : 'Every card has a date. Undated cards appear here so you can drag them onto a day.'}
        </p>
      ) : (
        <>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            Drag a card onto a day to give it a due date, or use its arrow keys.
          </p>
          <div className="kando-scroll mt-2 max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
            {split.undated.map((item) => renderChipItem(item))}
          </div>
        </>
      )}
    </section>
  );

  return (
    <div className="mx-auto min-w-0 w-full max-w-[1180px]">
      <div className="min-w-0 overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface shadow-card">
        <div className="border-b border-line/80 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
                <CalendarDays size={17} aria-hidden="true" />
              </span>
              <h2 className="min-w-0 break-words font-display text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
                {title}
              </h2>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
              <div
                role="group"
                aria-label="Calendar view"
                className="inline-flex items-center rounded-full border border-line bg-canvas/70 p-0.5"
              >
                {VIEW_OPTIONS.map((option) => {
                  const active = viewMode === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectView(option.id)}
                      className={`h-9 rounded-full px-3 text-[12px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:h-8 ${
                        active
                          ? 'bg-surface text-ink shadow-sm ring-1 ring-inset ring-ink/10'
                          : 'text-ink-soft hover:text-ink'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              <div role="group" aria-label={`Calendar ${duration} navigation`} className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label={`Previous ${duration}`}
                  onClick={() => navigate(-1)}
                  className="grid h-11 w-11 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:h-9 sm:w-9"
                >
                  <ChevronLeft size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={goToday}
                  className="h-11 rounded-full border border-line bg-surface px-3.5 text-[13px] font-bold text-ink-soft transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:h-9 sm:text-[12px]"
                >
                  Today
                </button>
                <button
                  type="button"
                  aria-label={`Next ${duration}`}
                  onClick={() => navigate(1)}
                  className="grid h-11 w-11 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:h-9 sm:w-9"
                >
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          {onFiltersChange ? (
            <div className="mt-2.5 flex flex-wrap items-end gap-2 border-t border-line/60 pt-2.5">
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
                <label className="block min-w-0">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
                    Member
                  </span>
                  <select
                    aria-label="Filter calendar by member"
                    value={
                      filters.members.length === 1
                        ? filters.members[0]
                        : filters.members.length > 1
                          ? '__multi'
                          : ''
                    }
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === '__multi') return;
                      onFiltersChange({ ...filters, members: value ? [value] : [] });
                    }}
                    className="mt-1 h-9 w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[12px] font-semibold text-ink transition focus:border-ember-strong"
                  >
                    <option value="">All members</option>
                    {filters.members.length > 1 ? (
                      <option value="__multi">Multiple members</option>
                    ) : null}
                    {board.members.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
                    Label
                  </span>
                  <select
                    aria-label="Filter calendar by label"
                    value={
                      filters.labels.length === 1
                        ? filters.labels[0]
                        : filters.labels.length > 1
                          ? '__multi'
                          : ''
                    }
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === '__multi') return;
                      onFiltersChange({ ...filters, labels: value ? [value] : [] });
                    }}
                    className="mt-1 h-9 w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[12px] font-semibold text-ink transition focus:border-ember-strong"
                  >
                    <option value="">All labels</option>
                    {filters.labels.length > 1 ? (
                      <option value="__multi">Multiple labels</option>
                    ) : null}
                    {board.labels.map((label) => (
                      <option key={label.id} value={label.id}>
                        {label.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-2 block min-w-0 sm:col-span-1">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-muted">
                    Priority
                  </span>
                  <select
                    aria-label="Filter calendar by priority"
                    value={filters.priority ?? 'any'}
                    onChange={(event) =>
                      onFiltersChange({
                        ...filters,
                        priority: event.target.value as Priority | 'any',
                      })
                    }
                    className="mt-1 h-9 w-full min-w-0 rounded-xl border border-line bg-surface px-2 text-[12px] font-semibold text-ink transition focus:border-ember-strong"
                  >
                    <option value="any">Any priority</option>
                    {PRIORITIES.filter((priority) => priority !== 'none').map((priority) => (
                      <option key={priority} value={priority}>
                        {PRIORITY_LABELS[priority]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {hasActiveFilters(filters) ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-6 items-center rounded-full bg-ember-soft px-2 text-[10.5px] font-bold text-ember-strong">
                    Filters on
                  </span>
                  <button
                    type="button"
                    onClick={() => onFiltersChange(clearFilters())}
                    className="h-9 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                  >
                    Clear filters
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {viewMode === 'month' ? (
          <div>
            {monthDueCount === 0 ? (
              <div className="mx-3 mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-ink/12 bg-canvas/40 px-4 py-5 text-center sm:mx-4">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-surface text-ember-strong shadow-sm">
                  <CalendarDays size={18} aria-hidden="true" />
                </span>
                <p className="font-display text-[17px] font-semibold tracking-[-0.01em] text-ink">
                  Nothing due in {monthLabel(cursor.year, cursor.month)}
                </p>
                <p className="max-w-[360px] text-xs leading-relaxed text-muted">
                  Click or tap any day to add a card, drag an undated card in from “No date”, or
                  jump back to today.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {canQuickAdd ? (
                    <button
                      type="button"
                      onClick={() => quickAddOn(selectedDay)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add card
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={goToday}
                    className="h-9 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                  >
                    Go to today
                  </button>
                </div>
              </div>
            ) : null}

            <div role="grid" aria-label={`${monthLabel(cursor.year, cursor.month)} calendar`} className="mt-3 min-w-0">
              <div className="grid grid-cols-7 border-b border-line/70 bg-canvas/40">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    role="columnheader"
                    className="px-0.5 py-1.5 text-center text-[10px] font-bold uppercase tracking-[0.06em] text-muted sm:px-2 sm:py-2 sm:text-[10.5px] sm:tracking-[0.12em]"
                  >
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7">
                {cells.map((cell, cellIndex) => {
                  if (!cell.date) {
                    return (
                      <div
                        key={`empty-${cell.day}`}
                        className="min-h-[64px] border-b border-r border-line/50 sm:min-h-[116px]"
                      />
                    );
                  }
                  const date = cell.date;
                  const dayCards = split.byDue.get(date) ?? [];
                  const load = loads.get(date) ?? 0;
                  const selected = selectedDay === date;
                  const past = date < todayISO;
                  const weekend = isWeekendDate(date);
                  const dropActive = dropTarget === date;
                  const { spanEntries, singleCards } = renderDayCellContents(date);
                  const hiddenCount =
                    Math.max(0, spanEntries.length - 2) + Math.max(0, singleCards.length - 3);
                  return (
                    <div
                      key={date}
                      role="gridcell"
                      aria-label={`${date}${cell.isToday ? ', today' : ''}, ${load} ${load === 1 ? 'card' : 'cards'} due`}
                      onClick={(event) => handleDayBlankClick(event, date)}
                      onDragOver={(event) => allowDropOn(event, date)}
                      onDragEnter={(event) => allowDropOn(event, date)}
                      onDrop={(event) => dropOn(event, date)}
                      className={`group relative flex min-h-[64px] min-w-0 cursor-pointer flex-col border-b border-r border-line/50 p-0.5 transition-colors sm:min-h-[116px] sm:p-1.5 ${
                        cell.inMonth
                          ? weekend
                            ? 'bg-canvas/35'
                            : 'bg-surface'
                          : 'bg-canvas/25'
                      } ${past ? 'text-muted' : ''} ${
                        selected ? 'ring-2 ring-inset ring-ember-strong/55' : ''
                      } ${
                        dropActive
                          ? 'z-[3] bg-fern-soft/70 ring-2 ring-inset ring-fern'
                          : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-start justify-between gap-0.5">
                        <button
                          type="button"
                          aria-label={`Select ${date}${cell.isToday ? ', today' : ''}${
                            dayCards.length ? `, ${dayCards.length} cards` : ''
                          }`}
                          aria-pressed={selected}
                          aria-current={cell.isToday ? 'date' : undefined}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedDay(date);
                          }}
                          className={`grid h-5 w-5 shrink-0 place-items-center rounded-full p-0 text-[10px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:h-7 sm:w-7 sm:text-[11.5px] ${
                            cell.isToday
                              ? 'bg-ember-strong text-white shadow-sm ring-2 ring-ember-strong/20'
                              : cell.inMonth
                                ? 'text-ink-soft hover:bg-canvas'
                                : 'text-muted/65 hover:bg-canvas'
                          } ${selected && !cell.isToday ? 'bg-ember-soft text-ember-strong' : ''}`}
                        >
                          {cell.day}
                        </button>
                        <div className="flex min-w-0 items-center gap-0.5">
                          <LoadBadge date={date} count={load} />
                          {canQuickAdd ? (
                            <button
                              type="button"
                              aria-label={`Add card due ${date}`}
                              title={`Add card due ${date}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedDay(date);
                                quickAddOn(date);
                              }}
                              className="hidden h-5 w-5 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink focus-visible:grid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 sm:grid sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                            >
                              <Plus size={12} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {dropActive ? (
                        <span className="mt-0.5 hidden text-center text-[9px] font-bold text-fern sm:block">
                          Drop to move here
                        </span>
                      ) : null}

                      <div className="mt-1 hidden min-w-0 flex-1 flex-col gap-1 sm:flex">
                        {spanEntries.slice(0, 2).map((entry) =>
                          renderChipItem(entry.item, {
                            variant: 'bar',
                            segment: entry.segment,
                            showTitle: entry.segment.isStart || cellIndex % 7 === 0,
                          }),
                        )}
                        {singleCards.slice(0, 3).map((item) => renderChipItem(item))}
                        {hiddenCount > 0 ? (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedDay(date);
                            }}
                            className="w-full rounded-md px-1.5 py-0.5 text-left text-[10px] font-bold text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                          >
                            +{hiddenCount} more
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="px-3 pb-3 pt-2 sm:hidden">
              {monthAgendaDays.length > 0 ? (
                <section aria-label="Cards this month" className="rounded-2xl border border-line/80 bg-paper/70 p-3">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                    This month
                  </h3>
                  <ul className="mt-2 space-y-2.5">
                    {monthAgendaDays.map((cell) => {
                      const date = cell.date!;
                      const dayCards = split.byDue.get(date) ?? [];
                      const load = loads.get(date) ?? 0;
                      return (
                        <li key={date} className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedDay(date)}
                            className="flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left text-[12px] font-bold text-ink transition hover:text-ember-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                          >
                            <span className="flex items-center gap-1.5">
                              {cell.isToday ? (
                                <span className="h-1.5 w-1.5 rounded-full bg-ember-strong" aria-hidden="true" />
                              ) : null}
                              {formatDueDate(date, now)}
                            </span>
                            <span
                              className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[10px] font-bold ${
                                isHeavyLoad(load)
                                  ? 'bg-[#FCE5DF] text-[#9F2C16]'
                                  : 'bg-canvas text-ink-soft'
                              }`}
                            >
                              {load}
                            </span>
                          </button>
                          <div className="mt-1 space-y-1">
                            {dayCards.map((item) => renderChipItem(item))}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}
            </div>
          </div>
        ) : null}

        {viewMode === 'week' ? (
          <div className="min-w-0 p-2 sm:p-3">
            <div className="hidden min-w-0 overflow-hidden rounded-2xl border border-line/70 lg:grid lg:grid-cols-7">
              {weekDays.map((day, dayIndex) => {
                const dayCards = split.byDue.get(day.date) ?? [];
                const load = loads.get(day.date) ?? 0;
                const spanEntries = weekSpans.get(day.date) ?? [];
                const singleCards = split.singleByDue.get(day.date) ?? [];
                const dropActive = dropTarget === day.date;
                const hiddenCount =
                  Math.max(0, spanEntries.length - 3) + Math.max(0, singleCards.length - 4);
                return (
                  <div
                    key={day.date}
                    aria-label={`${day.weekday}, ${day.date}${day.isToday ? ', today' : ''}, ${load} ${load === 1 ? 'card' : 'cards'} due`}
                    onClick={(event) => handleDayBlankClick(event, day.date)}
                    onDragOver={(event) => allowDropOn(event, day.date)}
                    onDragEnter={(event) => allowDropOn(event, day.date)}
                    onDrop={(event) => dropOn(event, day.date)}
                    className={`group flex min-h-[300px] min-w-0 cursor-pointer flex-col border-r border-line/60 p-1.5 transition last:border-r-0 ${
                      day.isToday
                        ? 'bg-ember-soft/35'
                        : day.isWeekend
                          ? 'bg-canvas/35'
                          : 'bg-surface'
                    } ${day.isPast ? 'opacity-[0.82]' : ''} ${
                      dropActive ? 'bg-fern-soft/60 ring-2 ring-inset ring-fern' : ''
                    }`}
                  >
                    <div className="flex min-w-0 items-center justify-between gap-1">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedDay(day.date);
                        }}
                        aria-label={`Select ${day.date}${day.isToday ? ', today' : ''}`}
                        aria-pressed={selectedDay === day.date}
                        className="flex min-w-0 items-center gap-1.5 rounded-lg px-1 py-0.5 text-left transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                      >
                        <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                          {day.weekdayShort}
                        </span>
                        <span
                          className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-[11px] font-bold ${
                            day.isToday ? 'bg-ember-strong text-white' : 'text-ink'
                          }`}
                        >
                          {day.day}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <LoadBadge date={day.date} count={load} />
                        {canQuickAdd ? (
                          <button
                            type="button"
                            aria-label={`Add card due ${day.date}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedDay(day.date);
                              quickAddOn(day.date);
                            }}
                            className="grid h-6 w-6 place-items-center rounded-full text-muted opacity-0 transition hover:bg-surface hover:text-ink focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60 group-hover:opacity-100"
                          >
                            <Plus size={12} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {day.isToday ? (
                      <span className="mt-0.5 px-1 text-[9px] font-bold uppercase tracking-[0.12em] text-ember-strong">
                        Today
                      </span>
                    ) : null}
                    {dropActive ? (
                      <span className="mt-1 rounded-lg bg-surface/70 px-1.5 py-1 text-center text-[9px] font-bold text-fern">
                        Drop to move here
                      </span>
                    ) : null}
                    <div className="mt-2 flex min-w-0 flex-1 flex-col gap-1">
                      {spanEntries.slice(0, 3).map((entry) =>
                        renderChipItem(entry.item, {
                          variant: 'bar',
                          segment: entry.segment,
                          showTitle: entry.segment.isStart || dayIndex === 0,
                        }),
                      )}
                      {singleCards.slice(0, 4).map((item) => renderChipItem(item))}
                      {hiddenCount > 0 ? (
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedDay(day.date);
                          }}
                          className="w-full rounded-md px-1.5 py-0.5 text-left text-[10px] font-bold text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                        >
                          +{hiddenCount} more
                        </button>
                      ) : null}
                      {dayCards.length === 0 && !dropActive && canQuickAdd ? (
                        <span className="mt-1 hidden text-[10px] font-semibold text-muted/80 group-hover:block">
                          Click to add a card
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2 lg:hidden">
              {weekDays.map((day) => {
                const dayCards = split.byDue.get(day.date) ?? [];
                const load = loads.get(day.date) ?? 0;
                const dropActive = dropTarget === day.date;
                return (
                  <section
                    key={day.date}
                    aria-label={`${day.weekday}, ${day.date}`}
                    onDragOver={(event) => allowDropOn(event, day.date)}
                    onDrop={(event) => dropOn(event, day.date)}
                    className={`rounded-2xl border p-2.5 ${
                      day.isToday
                        ? 'border-ember-strong/45 bg-ember-soft/35'
                        : 'border-line/80 bg-surface'
                    } ${dropActive ? 'border-fern bg-fern-soft/60 ring-2 ring-fern/25' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDay(day.date)}
                        className="flex min-w-0 items-center gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                      >
                        <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted">
                          {day.weekdayShort}
                        </span>
                        <span className="font-display text-[17px] font-semibold leading-none text-ink">
                          {day.day}
                        </span>
                        {day.isToday ? (
                          <span className="rounded-full bg-ember-strong px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.08em] text-white">
                            Today
                          </span>
                        ) : null}
                      </button>
                      <div className="flex items-center gap-1">
                        <LoadBadge date={day.date} count={load} />
                        {canQuickAdd ? (
                          <button
                            type="button"
                            aria-label={`Add card due ${day.date}`}
                            onClick={() => {
                              setSelectedDay(day.date);
                              quickAddOn(day.date);
                            }}
                            className="grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                          >
                            <Plus size={14} aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {dayCards.length > 0 ? (
                      <div className="mt-2 space-y-1">{dayCards.map((item) => renderChipItem(item))}</div>
                    ) : (
                      <p className="mt-2 text-[11px] text-muted">No cards due.</p>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : null}

        {viewMode === 'day' ? (
          <div className="min-w-0 p-3 sm:p-4">
            <section
              aria-label={`Cards due ${selectedDay}`}
              onDragOver={(event) => allowDropOn(event, selectedDay)}
              onDrop={(event) => dropOn(event, selectedDay)}
              className={`min-w-0 rounded-2xl border p-3 sm:p-4 ${
                dropTarget === selectedDay
                  ? 'border-fern bg-fern-soft/40 ring-2 ring-fern/25'
                  : 'border-line/80 bg-paper/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                    {parseISODate(selectedDay)?.toLocaleDateString('en-US', { weekday: 'long' }) ??
                      'Day'}
                  </p>
                  <h3 className="mt-0.5 flex flex-wrap items-center gap-2 font-display text-[22px] font-semibold leading-tight text-ink">
                    {parseISODate(selectedDay)?.toLocaleDateString('en-US', {
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    }) ?? selectedDay}
                    {selectedDay === todayISO ? (
                      <span className="rounded-full bg-ember-strong px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
                        Today
                      </span>
                    ) : null}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
                    <span>
                      {selectedCards.length} {selectedCards.length === 1 ? 'card' : 'cards'} due
                    </span>
                    {selectedLoad > 0 ? <LoadBadge date={selectedDay} count={selectedLoad} /> : null}
                    {isHeavyLoad(selectedLoad) ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#9F2C16]">
                        <CircleAlert size={13} aria-hidden="true" />
                        Heavy day
                      </span>
                    ) : null}
                  </div>
                </div>
                {canQuickAdd ? (
                  <button
                    type="button"
                    onClick={() => quickAddOn(selectedDay)}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                  >
                    <Plus size={14} aria-hidden="true" />
                    Add card
                  </button>
                ) : null}
              </div>
              {selectedCards.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-ink/12 bg-surface/70 px-4 py-7 text-center">
                  <p className="font-display text-[17px] font-semibold text-ink">A clear day</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    No cards are due on this day.{' '}
                    {canQuickAdd ? 'Add one, or drag a card from another day or “No date”.' : ''}
                  </p>
                </div>
              ) : (
                <ul className="mt-3 space-y-2">
                  {selectedCards.map((item) => (
                    <li
                      key={item.card.id}
                      className={`min-w-0 rounded-xl border bg-surface px-3 py-2.5 ${
                        draggingCardId === item.card.id ? 'opacity-50' : ''
                      } ${item.card.dueDone ? 'opacity-80' : 'border-line'}`}
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <button
                          type="button"
                          data-card-id={item.card.id}
                          draggable={canEdit}
                          onClick={() => onOpenCard(item.card.id)}
                          onDragStart={(event) => startDrag(event, item)}
                          onDragEnd={endDrag}
                          onKeyDown={(event) => {
                            if (!canEdit || event.altKey || event.ctrlKey || event.metaKey) return;
                            if (event.key === 'ArrowLeft') {
                              event.preventDefault();
                              moveCardBy(item, -1);
                            } else if (event.key === 'ArrowRight') {
                              event.preventDefault();
                              moveCardBy(item, 1);
                            }
                          }}
                          className="flex min-h-11 min-w-0 flex-1 items-start gap-2 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
                        >
                          <LabelDots labels={labelsForCard(board, item.card)} />
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block break-words text-[13.5px] font-bold leading-snug ${
                                item.card.dueDone ? 'text-muted line-through' : 'text-ink'
                              }`}
                            >
                              {item.card.title}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-muted">
                              <span className="break-words">{item.listTitle}</span>
                              {getCardSpanRange(item.card) ? (
                                <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-ink-soft">
                                  {formatDueDate(getCardSpanRange(item.card)!.startDate, now)} –{' '}
                                  {formatDueDate(item.card.dueDate!, now)}
                                </span>
                              ) : null}
                              <span className="inline-flex items-center gap-1">
                                <PriorityDot priority={item.card.priority} />
                                {PRIORITY_LABELS[item.card.priority]}
                              </span>
                            </span>
                          </span>
                        </button>
                        {item.card.dueDone ? (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-fern">
                            <Check size={13} strokeWidth={3} aria-hidden="true" />
                            Done
                          </span>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </div>

      {viewMode !== 'day' ? (
        <div className="mt-3 grid min-w-0 items-start gap-3 sm:mt-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          {renderSelectedDayPanel()}
          {renderNoDateTray()}
        </div>
      ) : (
        <div className="mt-3 min-w-0 sm:mt-4">{renderNoDateTray()}</div>
      )}

      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>
    </div>
  );
}
