import { useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Link2 } from 'lucide-react';
import type { Board, BoardFilters, Priority } from '../types';
import {
  TIMELINE_GROUP_HEIGHT,
  TIMELINE_ROW_HEIGHT,
  buildTimeline,
  timelineSummary,
  type TimelineBar,
  type TimelineCardRef,
  type TimelineZoom,
} from '../lib/timeline';

interface BoardTimelineViewProps {
  board: Board;
  filters: BoardFilters;
  now: Date;
  onOpenCard: (cardId: string) => void;
}

const LABEL_WIDTH = 200;
const HEADER_HEIGHT = 40;

const PRIORITY_BAR: Record<Priority, { bg: string; fg: string; label: string }> = {
  urgent: { bg: '#B83A1F', fg: '#FFFFFF', label: 'Urgent' },
  high: { bg: '#E08A47', fg: '#2A1A0E', label: 'High' },
  medium: { bg: '#E5C463', fg: '#33290A', label: 'Medium' },
  low: { bg: '#79B39C', fg: '#123227', label: 'Low' },
  none: { bg: '#9AA6A0', fg: '#16221C', label: 'No priority' },
};

const DEPENDENCY_RING = '0 0 0 2px var(--color-surface), 0 0 0 4px rgba(47, 107, 85, 0.55)';

function barDateTitle(bar: TimelineBar): string {
  if (bar.dueOnly) return `Due ${bar.endDate}`;
  if (bar.startOnly) return `Starts ${bar.startDate}`;
  return `${bar.startDate} → ${bar.endDate}`;
}

function formatRefDates(ref: TimelineCardRef): string {
  if (ref.startDate && ref.dueDate) return `${ref.startDate} → ${ref.dueDate}`;
  return ref.dueDate ? `Due ${ref.dueDate}` : `Starts ${ref.startDate ?? ''}`;
}

export function BoardTimelineView({ board, filters, now, onOpenCard }: BoardTimelineViewProps) {
  const [zoom, setZoom] = useState<TimelineZoom>('month');

  const data = useMemo(
    () => buildTimeline(board, { zoom, now, filters }),
    [board, zoom, now, filters],
  );
  const summary = useMemo(() => timelineSummary(data), [data]);

  const hasAnything = data.bars.length > 0 || data.undated.length > 0 || data.outside.length > 0;
  const weekLines = useMemo(() => {
    if (zoom !== 'quarter') return [] as number[];
    const lines: number[] = [];
    const weeks = Math.ceil(data.range.days / 7);
    for (let index = 1; index < weeks; index += 1) {
      lines.push(index * 7 * data.range.dayWidth);
    }
    return lines;
  }, [zoom, data.range.days, data.range.dayWidth]);

  return (
    <div className="mx-auto w-full max-w-[1260px] space-y-4">
      <p className="sr-only">{summary}</p>

      <div
        className="overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface shadow-card"
        data-testid="timeline-view"
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
              <CalendarDays size={17} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
                Timeline
              </h2>
              <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                {data.rangeLabel} · {data.bars.length} dated {data.bars.length === 1 ? 'card' : 'cards'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Timeline zoom"
              className="flex items-center gap-0.5 rounded-full border border-line bg-canvas/70 p-1"
            >
              <button
                type="button"
                aria-label="Month zoom"
                aria-pressed={zoom === 'month'}
                onClick={() => setZoom('month')}
                className={`h-8 rounded-full px-3.5 text-[12px] font-bold transition ${
                  zoom === 'month'
                    ? 'bg-ink text-paper shadow-sm'
                    : 'text-ink-soft hover:bg-surface hover:text-ink'
                }`}
              >
                Month
              </button>
              <button
                type="button"
                aria-label="Quarter zoom"
                aria-pressed={zoom === 'quarter'}
                onClick={() => setZoom('quarter')}
                className={`h-8 rounded-full px-3.5 text-[12px] font-bold transition ${
                  zoom === 'quarter'
                    ? 'bg-ink text-paper shadow-sm'
                    : 'text-ink-soft hover:bg-surface hover:text-ink'
                }`}
              >
                Quarter
              </button>
            </div>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line/70 bg-canvas/35 px-4 py-2 text-[11px] font-semibold text-muted sm:px-5">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-[2px] rounded-full bg-ember-strong" aria-hidden="true" />
            Today
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-5 rounded-[4px] border border-black/10 bg-[#79B39C]"
              aria-hidden="true"
            />
            Card dates
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rotate-45 rounded-[2px] border border-black/10 bg-[#B83A1F]"
              aria-hidden="true"
            />
            Due-only marker
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Link2 size={12} aria-hidden="true" />
            <ArrowRight size={11} aria-hidden="true" />
            Blocking link
          </span>
          <span className="ml-auto hidden sm:inline">Scroll sideways to see every week</span>
        </div>

        {!hasAnything ? (
          <div className="grid place-items-center px-6 py-14 text-center">
            <div className="max-w-[360px]">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-canvas text-ink-soft">
                <CalendarDays size={20} aria-hidden="true" />
              </span>
              <h3 className="mt-3 font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
                No cards to place on the timeline yet
              </h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                Add a start date or due date to a card. Cards with dates appear here; cards without
                dates are listed below.
              </p>
            </div>
          </div>
        ) : data.bars.length === 0 ? (
          <div className="px-5 py-6 text-center text-[12.5px] font-semibold text-muted">
            No dated cards fall inside {data.rangeLabel}. Try the Quarter zoom, or check the cards
            listed below.
          </div>
        ) : (
          <div
            role="region"
            aria-label="Timeline chart, scroll horizontally"
            tabIndex={0}
            className="kando-scroll overflow-x-auto"
          >
            <div style={{ width: LABEL_WIDTH + data.chartWidth, minWidth: '100%' }}>
              {/* Column header */}
              <div className="flex border-b border-line bg-canvas/70" style={{ height: HEADER_HEIGHT }}>
                <div
                  className="flex flex-none items-center border-r border-line px-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted"
                  style={{ width: LABEL_WIDTH }}
                >
                  List / Card
                </div>
                <div className="relative flex-none" style={{ width: data.chartWidth }}>
                  {data.columns.map((column) => (
                    <div
                      key={column.key}
                      className="absolute inset-y-0 flex items-center overflow-hidden border-l border-line/70 pl-2 pr-1 text-[11px] font-bold text-ink-soft first:border-l-0"
                      style={{ left: column.x, width: column.width }}
                    >
                      <span className="min-w-0 whitespace-normal break-words leading-tight">{column.label}</span>
                    </div>
                  ))}
                  {data.todayX !== null ? (
                    <span
                      className="pointer-events-none absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ember-strong px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.06em] text-white shadow-sm"
                      style={{ left: data.todayX }}
                      aria-hidden="true"
                    >
                      Today
                    </span>
                  ) : null}
                </div>
              </div>

              {/* Body: labels + chart */}
              <div className="flex">
                {/* Left labels */}
                <div
                  className="relative flex-none border-r border-line bg-surface"
                  style={{ width: LABEL_WIDTH, height: data.chartHeight }}
                >
                  {data.groups.map((group) => (
                    <div
                      key={`label-group-${group.listId}`}
                      className="absolute inset-x-0 flex items-center gap-1.5 border-b border-line/70 bg-canvas/70 px-3"
                      style={{ top: group.top, height: TIMELINE_GROUP_HEIGHT }}
                      title={group.title}
                    >
                      <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap kando-chip-row text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink-soft">
                        {group.title}
                      </span>
                      {group.isDoneList ? (
                        <span className="shrink-0 rounded-full bg-fern-soft px-1.5 text-[9px] font-bold leading-4 text-fern">
                          Done
                        </span>
                      ) : null}
                      <span className="ml-auto shrink-0 text-[10px] font-bold text-muted">
                        {group.count}
                      </span>
                    </div>
                  ))}
                  {data.bars.map((bar) => (
                    <button
                      key={`label-${bar.cardId}`}
                      type="button"
                      onClick={() => onOpenCard(bar.cardId)}
                      aria-label={`Open card ${bar.card.title}`}
                      title={bar.card.title}
                      data-testid="timeline-label"
                      data-card-id={bar.cardId}
                      className="absolute inset-x-0 flex items-center gap-1.5 px-3 text-left transition hover:bg-canvas/70"
                      style={{ top: bar.rowTop, height: TIMELINE_ROW_HEIGHT }}
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ background: PRIORITY_BAR[bar.priority].bg }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap kando-chip-row text-[12px] font-bold text-ink">{bar.card.title}</span>
                      {bar.blocks || bar.blockedBy ? (
                        <Link2
                          size={11}
                          className="ml-auto shrink-0 text-fern"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  ))}
                </div>

                {/* Chart area (coordinates from buildTimeline start at 0 for the body) */}
                <div
                  className="relative flex-none bg-paper/60"
                  style={{ width: data.chartWidth, height: data.chartHeight }}
                  data-testid="timeline-chart"
                >
                  {/* Column grid lines */}
                  {data.columns.map((column, index) =>
                    index === 0 ? null : (
                      <span
                        key={`grid-${column.key}`}
                        className="pointer-events-none absolute inset-y-0 w-px bg-line/70"
                        style={{ left: column.x }}
                        aria-hidden="true"
                      />
                    ),
                  )}
                  {weekLines.map((x) => (
                    <span
                      key={`week-grid-${x}`}
                      className="pointer-events-none absolute inset-y-0 w-px bg-line/40"
                      style={{ left: x }}
                      aria-hidden="true"
                    />
                  ))}
                  <span
                    className="pointer-events-none absolute inset-y-0 right-0 w-px bg-line/70"
                    aria-hidden="true"
                  />

                  {/* List group header rows + separators */}
                  {data.groups.map((group) => (
                    <div key={`group-row-${group.listId}`} aria-hidden="true">
                      <div
                        className="pointer-events-none absolute inset-x-0 border-b border-line/70 bg-canvas/70"
                        style={{ top: group.top, height: TIMELINE_GROUP_HEIGHT }}
                      />
                      <span
                        className="pointer-events-none absolute inset-x-0 h-px bg-line/70"
                        style={{ top: group.top + group.height - 1 }}
                      />
                    </div>
                  ))}

                  {/* Bars */}
                  {data.bars.map((bar) => {
                    const palette = PRIORITY_BAR[bar.priority];
                    const hasDependency = bar.blocks || bar.blockedBy;
                    const dateTitle = barDateTitle(bar);
                    const isMarker = bar.dueOnly || bar.startOnly;

                    if (isMarker) {
                      const hitSize = 24;
                      const left = Math.min(
                        Math.max(bar.x + bar.width / 2 - hitSize / 2, 0),
                        data.chartWidth - hitSize,
                      );
                      return (
                        <button
                          key={bar.cardId}
                          type="button"
                          onClick={() => onOpenCard(bar.cardId)}
                          aria-label={`Open card ${bar.card.title}`}
                          title={`${bar.card.title} — ${dateTitle}`}
                          data-testid="timeline-bar"
                          data-marker="true"
                          data-card-id={bar.cardId}
                          className="group absolute z-10 grid place-items-center rounded-md focus-visible:z-30"
                          style={{
                            left,
                            top: bar.rowTop + (TIMELINE_ROW_HEIGHT - hitSize) / 2,
                            width: hitSize,
                            height: hitSize,
                          }}
                        >
                          <span
                            className={`block h-3.5 w-3.5 border border-black/15 transition group-hover:scale-110 ${
                              bar.dueOnly ? 'rotate-45 rounded-[3px]' : 'rounded-full border-2 border-dashed'
                            }`}
                            style={{
                              background: palette.bg,
                              boxShadow: hasDependency ? DEPENDENCY_RING : '0 1px 2px rgba(15,23,20,0.18)',
                            }}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    }

                    const showText = bar.width >= 72;
                    const showIcon = bar.width >= 44;
                    return (
                      <button
                        key={bar.cardId}
                        type="button"
                        onClick={() => onOpenCard(bar.cardId)}
                        aria-label={`Open card ${bar.card.title}`}
                        title={`${bar.card.title} — ${dateTitle} · ${palette.label}`}
                        data-testid="timeline-bar"
                        data-card-id={bar.cardId}
                        className={`absolute z-10 flex items-center gap-1 overflow-hidden border border-black/10 px-1.5 text-left text-[11px] font-bold shadow-sm transition hover:brightness-105 focus-visible:z-30 ${
                          bar.clippedLeft ? 'rounded-l-none border-l-2' : 'rounded-l-[7px]'
                        } ${bar.clippedRight ? 'rounded-r-none border-r-2' : 'rounded-r-[7px]'}`}
                        style={{
                          left: bar.x,
                          top: bar.rowTop + (TIMELINE_ROW_HEIGHT - 24) / 2,
                          width: bar.width,
                          height: 24,
                          background: palette.bg,
                          color: palette.fg,
                          boxShadow: hasDependency
                            ? `${DEPENDENCY_RING}, 0 1px 2px rgba(15,23,20,0.16)`
                            : '0 1px 2px rgba(15,23,20,0.14)',
                        }}
                      >
                        {bar.blocks || bar.blockedBy ? (
                          <Link2 size={11} className="shrink-0" aria-hidden="true" />
                        ) : null}
                        {showText ? <span className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap kando-chip-row">{bar.card.title}</span> : null}
                        {!showText && showIcon && !bar.blocks && !bar.blockedBy ? (
                          <span
                            className="mx-auto h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-60"
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    );
                  })}

                  {/* Today line */}
                  {data.todayX !== null ? (
                    <span
                      className="pointer-events-none absolute inset-y-0 z-20 w-[2px] -translate-x-1/2 bg-ember-strong/80"
                      style={{ left: data.todayX }}
                      aria-hidden="true"
                    />
                  ) : null}

                  {/* Dependency connector arrows */}
                  {data.links.length > 0 ? (
                    <svg
                      className="pointer-events-none absolute inset-0 z-20"
                      width={data.chartWidth}
                      height={data.chartHeight}
                      viewBox={`0 0 ${data.chartWidth} ${data.chartHeight}`}
                      aria-hidden="true"
                      focusable="false"
                    >
                      <defs>
                        <marker
                          id="timeline-arrowhead"
                          viewBox="0 0 9 9"
                          refX="8"
                          refY="4.5"
                          markerWidth="9"
                          markerHeight="9"
                          markerUnits="userSpaceOnUse"
                          orient="auto"
                        >
                          <path d="M 0 0 L 9 4.5 L 0 9 z" fill="var(--color-fern)" />
                        </marker>
                      </defs>
                      {data.links.map((link) => (
                        <path
                          key={link.id}
                          d={link.path}
                          fill="none"
                          stroke="var(--color-fern)"
                          strokeWidth={2}
                          strokeLinecap="round"
                          markerEnd="url(#timeline-arrowhead)"
                          opacity={0.8}
                          data-testid="timeline-link"
                        />
                      ))}
                    </svg>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Cards listed separately */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section
          className="rounded-[22px] border border-ink/[0.08] bg-surface p-4 shadow-card"
          aria-label="Cards with no dates"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-ink">No dates ({data.undated.length})</h3>
            <span className="text-[11px] font-semibold text-muted">Listed separately from the bars</span>
          </div>
          {data.undated.length === 0 ? (
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Every filtered card has a start date or due date.
            </p>
          ) : (
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.undated.map((ref) => (
                <li key={ref.cardId}>
                  <button
                    type="button"
                    onClick={() => onOpenCard(ref.cardId)}
                    aria-label={`Open card ${ref.title}`}
                    title={`${ref.title} · ${ref.listTitle}`}
                    className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-left text-[12px] font-bold text-ink transition hover:border-line-strong hover:bg-canvas"
                  >
                    <span className="min-w-0 break-words">{ref.title}</span>
                    <span className="shrink-0 text-[10.5px] font-semibold text-muted">
                      {ref.listTitle}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.outside.length > 0 ? (
          <section
            className="rounded-[22px] border border-ink/[0.08] bg-surface p-4 shadow-card"
            aria-label="Cards outside this date range"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">Outside this range ({data.outside.length})</h3>
              <span className="text-[11px] font-semibold text-muted">
                Try Quarter zoom to see more dates
              </span>
            </div>
            <ul className="mt-3 flex flex-wrap gap-2">
              {data.outside.map((ref) => (
                <li key={ref.cardId}>
                  <button
                    type="button"
                    onClick={() => onOpenCard(ref.cardId)}
                    aria-label={`Open card ${ref.title}`}
                    title={`${ref.title} · ${formatRefDates(ref)}`}
                    className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-left text-[12px] font-bold text-ink transition hover:border-line-strong hover:bg-canvas"
                  >
                    <span className="min-w-0 break-words">{ref.title}</span>
                    <span className="shrink-0 text-[10.5px] font-semibold text-muted">
                      {formatRefDates(ref)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}
