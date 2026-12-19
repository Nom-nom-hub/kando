import { useMemo, useState, type ReactNode } from 'react';
import {
  CalendarClock,
  CircleCheck,
  CircleDot,
  Clock3,
  Download,
  FileText,
  Flame,
  ListChecks,
  Printer,
  Timer,
  TrendingUp,
  TriangleAlert,
  Users,
} from 'lucide-react';
import type { KandoState } from '../types';
import { formatDueDate } from '../lib/date';
import {
  BURNDOWN_NOTE,
  REPORT_RANGES,
  buildReports,
  formatAverageDays,
  formatTrackedMinutes,
  reportFileName,
  reportsToCsv,
  type BurndownDay,
  type ReportRange,
  type ReportsData,
  type WeeklyTrendPoint,
} from '../lib/reports';
import { getActiveWorkspace } from '../lib/roles';
import { readableAvatarStyle } from '../lib/labels';
import { MobileChipsRow, MobileFilterButton, MobileSheet, MobileSheetFooter } from './MobileSheet';

interface ReportsViewProps {
  workspace: KandoState;
  now: Date;
  canUseTimeTracking?: boolean;
  canUseWorkload?: boolean;
  canExportCsv?: boolean;
  onOpenCard?: (boardId: string, cardId: string) => void;
}

function downloadCsv(data: ReportsData, now: Date): void {
  const blob = new Blob([`\uFEFF${reportsToCsv(data)}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = reportFileName(data, now);
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function Panel({
  title,
  subtitle,
  icon,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-label={title}
      className={`report-section min-w-0 rounded-[24px] border border-line bg-surface p-4 shadow-card sm:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span
            className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft"
            aria-hidden="true"
          >
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-[21px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{subtitle}</p> : null}
          </div>
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function EmptyBlock({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-ink/15 bg-canvas/50 px-4 py-7 text-center">
      <p className="text-[13px] font-bold text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-[440px] text-[12px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}

const BAR_HEIGHT = 112;

function barPixels(count: number, max: number): number {
  if (count <= 0) return 2;
  return Math.max(4, Math.round((count / Math.max(1, max)) * BAR_HEIGHT));
}

function TrendChart({ points }: { points: WeeklyTrendPoint[] }) {
  const max = Math.max(1, ...points.map((point) => Math.max(point.created, point.completed)));
  const summary = `Weekly trend: ${points
    .map((point) => `week of ${point.weekStart}: ${point.created} created, ${point.completed} completed`)
    .join('; ')}.`;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[11.5px] font-bold text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-ember" aria-hidden="true" />
          Created
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-fern" aria-hidden="true" />
          Completed
        </span>
        <span className="text-[11px] font-semibold text-muted">Cards per week</span>
      </div>
      <div
        role="img"
        aria-label={summary}
        className="report-table-wrap overflow-x-auto pb-1"
      >
        <div className="flex min-w-[520px] items-end gap-1.5 border-b border-line pb-1 sm:gap-2">
          {points.map((point) => (
            <div
              key={point.weekStart}
              className="flex min-w-[38px] flex-1 flex-col items-center justify-end gap-1.5"
            >
              <div className="flex h-[150px] items-end justify-center gap-1 sm:gap-1.5">
                <div className="flex h-full flex-col items-center justify-end gap-0.5">
                  <span className="text-[9.5px] font-bold tabular-nums text-muted">
                    {point.created > 0 ? point.created : ''}
                  </span>
                  <div
                    className={`w-3 rounded-t-[4px] sm:w-4 ${point.created > 0 ? 'bg-ember' : 'bg-ink/10'}`}
                    style={{ height: `${barPixels(point.created, max)}px` }}
                  />
                </div>
                <div className="flex h-full flex-col items-center justify-end gap-0.5">
                  <span className="text-[9.5px] font-bold tabular-nums text-muted">
                    {point.completed > 0 ? point.completed : ''}
                  </span>
                  <div
                    className={`w-3 rounded-t-[4px] sm:w-4 ${point.completed > 0 ? 'bg-fern' : 'bg-ink/10'}`}
                    style={{ height: `${barPixels(point.completed, max)}px` }}
                  />
                </div>
              </div>
              <span className="whitespace-nowrap text-[10px] font-semibold text-muted">
                {point.label}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="sr-only">
        <table>
          <caption>Weekly trend table: cards created and completed per week</caption>
          <thead>
            <tr>
              <th scope="col">Week starting</th>
              <th scope="col">Created</th>
              <th scope="col">Completed</th>
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.weekStart}>
                <th scope="row">{point.weekStart}</th>
                <td>{point.created}</td>
                <td>{point.completed}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BurndownChart({ days }: { days: BurndownDay[] }) {
  const max = Math.max(1, ...days.map((day) => day.open));
  const summary = `Burndown for the last 14 days, open cards remaining: ${days
    .map((day) => `${day.label}: ${day.open}`)
    .join('; ')}.`;
  return (
    <div>
      <div role="img" aria-label={summary} className="report-table-wrap overflow-x-auto pb-1">
        <div className="flex min-w-[520px] items-end gap-1 border-b border-line pb-1 sm:gap-1.5">
          {days.map((day) => {
            const height = day.open <= 0 ? 2 : Math.max(4, Math.round((day.open / max) * 128));
            return (
              <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[10px] font-bold tabular-nums text-ink-soft">{day.open}</span>
                <div
                  className={`w-full max-w-[34px] rounded-t-[5px] ${
                    day.open > 0 ? 'bg-gradient-to-t from-fern to-[#78b99c]' : 'bg-ink/10'
                  }`}
                  style={{ height: `${height}px` }}
                  title={`${day.date}: ${day.open} open`}
                />
                <span className="whitespace-nowrap text-[9.5px] font-semibold text-muted">
                  {day.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="sr-only">
        <table>
          <caption>Burndown table: open cards remaining per day over the last 14 days</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Open cards</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day.date}>
                <th scope="row">{day.date}</th>
                <td>{day.open}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const selectClass =
  'h-10 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-bold text-ink outline-none transition focus:border-ember-strong';

export function ReportsView({
  workspace,
  now,
  canUseTimeTracking = true,
  canUseWorkload = true,
  canExportCsv = true,
  onOpenCard,
}: ReportsViewProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const [range, setRange] = useState<ReportRange>(30);
  const [boardId, setBoardId] = useState<string>('all');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const boards = useMemo(
    () =>
      workspace.boards.filter(
        (board) => !board.archived && board.workspaceId === activeWorkspace.id,
      ),
    [workspace.boards, activeWorkspace.id],
  );
  const effectiveBoardId = boardId !== 'all' && boards.some((board) => board.id === boardId)
    ? boardId
    : 'all';

  const data = useMemo(
    () => buildReports(workspace, { boardId: effectiveBoardId, range, now }),
    [workspace, effectiveBoardId, range, now],
  );

  const generatedLabel = now.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const workspaceName = activeWorkspace.name;

  if (boards.length === 0) {
    return (
      <main className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas">
        <div className="report-page mx-auto w-full max-w-[1180px] px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:py-8 lg:px-8">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              Workspace reports
            </p>
            <h1 className="mt-1.5 font-display text-[30px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-2 sm:text-[44px]">
              Reports
            </h1>
            <p className="mt-2 max-w-[620px] text-sm leading-relaxed text-ink-soft">
              Trends, workload, cycle time and burndown for {workspaceName}. Everything is
              calculated in this browser from your workspace activity history.
            </p>
          </div>
          <div className="mt-8 rounded-[26px] border border-dashed border-ink/15 bg-surface/80 px-6 py-12 text-center shadow-card">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-muted">
              <FileText size={22} aria-hidden="true" />
            </div>
            <h2 className="mt-3 font-display text-[25px] font-semibold tracking-[-0.02em] text-ink">
              No boards in this workspace yet
            </h2>
            <p className="mx-auto mt-1.5 max-w-[430px] text-sm leading-relaxed text-muted">
              Create a board and add a few cards. Reports will fill in as your team creates,
              completes and plans work.
            </p>
          </div>
        </div>
      </main>
    );
  }

  const summaryStats = [
    {
      label: 'Cards created',
      value: String(data.totals.created),
      hint: `${data.rangeLabel.toLowerCase()} · ${data.boardName}`,
      icon: <CircleDot size={16} aria-hidden="true" />,
      tone: 'bg-ember-soft text-ember-strong',
    },
    {
      label: 'Cards completed',
      value: String(data.totals.completed),
      hint: `${data.totals.completed === 1 ? 'Completion' : 'Completions'} from card history`,
      icon: <CircleCheck size={16} aria-hidden="true" />,
      tone: 'bg-fern-soft text-fern',
    },
    {
      label: 'Average cycle time',
      value: formatAverageDays(data.cycleTime.averageDays),
      hint:
        data.cycleTime.sampleCount === 0
          ? 'No completed cards in this range'
          : `Created to done · ${data.cycleTime.sampleCount} ${data.cycleTime.sampleCount === 1 ? 'card' : 'cards'}`,
      icon: <Clock3 size={16} aria-hidden="true" />,
      tone: 'bg-canvas text-ink-soft',
    },
    {
      label: 'Average lead time',
      value: formatAverageDays(data.leadTime.averageDays),
      hint:
        data.leadTime.sampleCount === 0
          ? 'No cards with due dates in this range'
          : `Created to due · ${data.leadTime.sampleCount} ${data.leadTime.sampleCount === 1 ? 'card' : 'cards'}`,
      icon: <CalendarClock size={16} aria-hidden="true" />,
      tone: 'bg-canvas text-ink-soft',
    },
  ];

  return (
    <main className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas">
      <div className="report-page mx-auto w-full max-w-[1180px] px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-4 sm:px-6 sm:py-8 lg:px-8">
        <div className="flex items-start justify-between gap-2 md:items-end md:gap-4">
          <div className="min-w-0">
            <p className="hidden flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              Workspace reports
              <span className="h-1 w-1 rounded-full bg-ink/25" aria-hidden="true" />
              <span className="text-muted">{workspaceName}</span>
            </p>
            <h1 className="mt-1.5 font-display text-[30px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-2 sm:text-[44px]">
              Reports
            </h1>
            <p className="mt-2 max-w-[640px] text-sm leading-relaxed text-ink-soft">
              <span className="font-bold text-ink">{data.boardName}</span>
              <span className="mx-1.5 text-muted">·</span>
              {data.rangeLabel}
              <span className="mx-1.5 text-muted">·</span>
              Generated {generatedLabel}
            </p>
          </div>
          <div className="print-hide no-print flex shrink-0 items-center gap-2 md:hidden">
            <MobileFilterButton
              label="Report options"
              activeCount={(range !== 30 ? 1 : 0) + (effectiveBoardId !== 'all' ? 1 : 0)}
              expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            />
          </div>
          <div className="print-hide no-print hidden flex-wrap items-center gap-2 md:flex" data-print="hide">
            <label className="flex items-center gap-2">
              <span className="sr-only">Date range</span>
              <select
                aria-label="Date range"
                value={range}
                onChange={(event) => setRange(Number(event.target.value) as ReportRange)}
                className={selectClass}
              >
                {REPORT_RANGES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <span className="sr-only">Board</span>
              <select
                aria-label="Board"
                value={effectiveBoardId}
                onChange={(event) => setBoardId(event.target.value)}
                className={selectClass}
              >
                <option value="all">All boards</option>
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
            >
              <Printer size={15} aria-hidden="true" />
              Print / Save as PDF
            </button>
            {canExportCsv ? (
              <button
                type="button"
                onClick={() => downloadCsv(data, now)}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f]"
              >
                <Download size={15} aria-hidden="true" />
                Export CSV
              </button>
            ) : (
              <a
                href="/billing"
                title="Advanced export needs Pro or Team."
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Download size={15} aria-hidden="true" />
                Export CSV · Pro
              </a>
            )}
          </div>
        </div>

        <div className="-mx-4 md:hidden">
          <MobileChipsRow
            items={[
              ...(range !== 30
                ? [{
                    key: 'range',
                    label: REPORT_RANGES.find((item) => item.value === range)?.label ?? 'Range',
                    onRemove: () => setRange(30),
                  }]
                : []),
              ...(effectiveBoardId !== 'all'
                ? [{
                    key: 'board',
                    label: boards.find((board) => board.id === effectiveBoardId)?.title ?? 'Board',
                    onRemove: () => setBoardId('all'),
                  }]
                : []),
            ]}
          />
        </div>

        <div className="report-section mt-3 grid grid-cols-2 gap-2.5 sm:mt-6 sm:gap-3 lg:grid-cols-4">
          {summaryStats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-[22px] border border-line bg-surface p-3 shadow-card sm:p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                  {stat.label}
                </p>
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${stat.tone}`}
                  aria-hidden="true"
                >
                  {stat.icon}
                </span>
              </div>
              <p className="mt-2 font-display text-[25px] font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums sm:mt-2.5 sm:text-[32px]">
                {stat.value}
              </p>
              <p className="mt-1.5 text-[11.5px] leading-snug text-muted">{stat.hint}</p>
            </div>
          ))}
        </div>

        <div className="mt-4 space-y-4 sm:mt-5 sm:space-y-5">
          <Panel
            title="Weekly trend"
            subtitle={`Cards created and completed per week · ${data.rangeLabel}`}
            icon={<TrendingUp size={16} aria-hidden="true" />}
          >
            {data.hasTrendActivity ? (
              <TrendChart points={data.weekly} />
            ) : (
              <EmptyBlock
                title="Not enough history in this range yet"
                text="Create or complete cards in this range to see the weekly trend. Try a wider date range or another board."
              />
            )}
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel
              title="Completion by board"
              subtitle="Current cards on active lists, including done lists"
              icon={<ListChecks size={16} aria-hidden="true" />}
            >
              {data.boardCompletion.length === 0 ? (
                <EmptyBlock
                  title="No boards in this view"
                  text="Choose another board filter to see completion rates."
                />
              ) : (
                <div className="report-table-wrap overflow-x-auto rounded-2xl border border-line">
                  <table className="w-full min-w-[420px] border-collapse text-left text-[12.5px]">
                    <caption className="sr-only">
                      Completion percentage and time tracked by board
                    </caption>
                    <thead className="bg-canvas/70 text-[10px] uppercase tracking-[0.12em] text-muted">
                      <tr>
                        <th scope="col" className="px-3 py-2.5 font-bold">
                          Board
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-bold">
                          Total
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-bold">
                          Open
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-bold">
                          Done
                        </th>
                        <th scope="col" className="px-3 py-2.5 font-bold">
                          Completion
                        </th>
                        {canUseTimeTracking ? (
                          <th scope="col" className="px-3 py-2.5 text-right font-bold">
                            Time tracked
                          </th>
                        ) : null}
                      </tr>
                    </thead>
                    <tbody>
                      {data.boardCompletion.map((row) => (
                        <tr key={row.boardId} className="border-t border-line/70">
                          <th scope="row" className="px-3 py-2.5 font-bold text-ink">
                            {row.title}
                          </th>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                            {row.total}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                            {row.open}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                            {row.completed}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <div
                                className="h-1.5 w-16 overflow-hidden rounded-full bg-canvas"
                                aria-hidden="true"
                              >
                                <div
                                  className="h-full rounded-full bg-fern"
                                  style={{ width: `${row.completionPercent}%` }}
                                />
                              </div>
                              <span className="text-[11.5px] font-bold tabular-nums text-ink">
                                {row.completionPercent}%
                              </span>
                            </div>
                          </td>
                          {canUseTimeTracking ? (
                            <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                              {formatTrackedMinutes(row.trackedMinutes)}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel
              title="Time tracked by board"
              subtitle="Tracked time on active cards, including running timers"
              icon={<Timer size={16} aria-hidden="true" />}
            >
              {!canUseTimeTracking ? (
                <div className="rounded-2xl border border-dashed border-line-strong bg-canvas/40 px-4 py-6 text-center">
                  <p className="text-[12.5px] font-bold text-ink">Time tracking needs Pro or Team.</p>
                  <a
                    href="/billing"
                    className="mt-2 inline-block text-[12px] font-bold text-ember-strong underline"
                  >
                    See plans
                  </a>
                </div>
              ) : data.timeByBoard.length === 0 ? (
                <EmptyBlock
                  title="No tracked time yet"
                  text="Start a timer on a card or add manual time. It will appear here per board."
                />
              ) : (
                <ul className="space-y-2.5">
                  {data.timeByBoard.map((row) => {
                    const maxMinutes = Math.max(1, ...data.timeByBoard.map((item) => item.trackedMinutes));
                    const percent = Math.round((row.trackedMinutes / maxMinutes) * 100);
                    return (
                      <li key={row.boardId} className="rounded-2xl border border-line bg-paper px-3.5 py-3">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[12.5px] font-bold text-ink">{row.title}</span>
                          <span className="text-[12px] font-bold tabular-nums text-ink-soft">
                            {formatTrackedMinutes(row.trackedMinutes)}
                          </span>
                        </div>
                        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-ember"
                            style={{ width: `${row.trackedMinutes > 0 ? Math.max(4, percent) : 0}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          </div>

          <Panel
            title="Workload per member"
            subtitle="Current active cards assigned to each member, plus time tracked"
            icon={<Users size={16} aria-hidden="true" />}
          >
            {!canUseWorkload ? (
              <div className="rounded-2xl border border-dashed border-line-strong bg-canvas/40 px-4 py-6 text-center">
                <p className="text-[12.5px] font-bold text-ink">Workload needs Pro or Team.</p>
                <p className="mt-1 text-[12px] leading-relaxed text-muted">
                  Upgrade to see active cards assigned to each member.
                </p>
                <a
                  href="/billing"
                  className="mt-2 inline-block text-[12px] font-bold text-ember-strong underline"
                >
                  See plans
                </a>
              </div>
            ) : data.workload.length === 0 ? (
              <EmptyBlock
                title="No workload yet"
                text="Assign cards to members and their workload will appear here."
              />
            ) : (
              <div className="report-table-wrap overflow-x-auto rounded-2xl border border-line">
                <table className="w-full min-w-[540px] border-collapse text-left text-[12.5px]">
                  <caption className="sr-only">Workload and tracked time per member</caption>
                  <thead className="bg-canvas/70 text-[10px] uppercase tracking-[0.12em] text-muted">
                    <tr>
                      <th scope="col" className="px-3 py-2.5 font-bold">
                        Member
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-bold">
                        Total
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-bold">
                        Open
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-bold">
                        Completed
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-bold">
                        Overdue
                      </th>
                      <th scope="col" className="px-3 py-2.5 text-right font-bold">
                        Time tracked
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workload.map((row) => (
                      <tr key={row.memberId ?? 'unassigned'} className="border-t border-line/70">
                        <th scope="row" className="px-3 py-2.5 font-bold text-ink">
                          <span className="flex items-center gap-2">
                            <span
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-bold"
                              style={readableAvatarStyle(row.color)}
                              aria-hidden="true"
                            >
                              {row.initials}
                            </span>
                            <span className="min-w-0 break-words">{row.name}</span>
                          </span>
                        </th>
                        <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">{row.total}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">{row.open}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                          {row.completed}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right tabular-nums ${
                            row.overdue > 0 ? 'font-bold text-[#B83A1F]' : 'text-ink-soft'
                          }`}
                        >
                          {row.overdue}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">
                          {formatTrackedMinutes(row.trackedMinutes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <Panel
              title="Current overdue cards"
              subtitle="Open cards past their due date right now"
              icon={<TriangleAlert size={16} aria-hidden="true" />}
            >
              {data.overdue.length === 0 ? (
                <EmptyBlock
                  title="No overdue cards in this view"
                  text="Everything open is on time for this board and workspace selection."
                />
              ) : (
                <ul className="space-y-2">
                  {data.overdue.map((row) => (
                    <li
                      key={`${row.boardId}:${row.cardId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        {onOpenCard ? (
                          <button
                            type="button"
                            onClick={() => onOpenCard(row.boardId, row.cardId)}
                            className="text-left text-[12.5px] font-bold text-ink underline-offset-2 transition hover:text-ember-strong hover:underline"
                          >
                            {row.cardTitle}
                          </button>
                        ) : (
                          <span className="text-[12.5px] font-bold text-ink">{row.cardTitle}</span>
                        )}
                        <p className="mt-0.5 break-words text-[11px] text-muted">
                          {row.boardTitle} <span className="text-muted/60">/</span> {row.listTitle}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-[11px] font-semibold text-muted">
                          Due {formatDueDate(row.dueDate, now)}
                        </span>
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-ember-soft px-2.5 text-[10.5px] font-bold text-[#9F2C16]">
                          <Flame size={11} aria-hidden="true" />
                          {row.daysOverdue} {row.daysOverdue === 1 ? 'day' : 'days'} late
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel
              title="Burndown · last 14 days"
              subtitle={`Open cards remaining per day · ${data.boardName}`}
              icon={<TrendingUp size={16} aria-hidden="true" />}
            >
              {data.burndown.hasHistory ? (
                <>
                  <BurndownChart days={data.burndown.days} />
                  <p className="mt-3 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted">
                    <span className="font-bold text-ink-soft">How this is computed: </span>
                    {BURNDOWN_NOTE}
                  </p>
                </>
              ) : (
                <EmptyBlock
                  title="Not enough history yet"
                  text="Add cards to this board and burndown will build from creation, completion, archive and reopen events."
                />
              )}
            </Panel>
          </div>
        </div>
      </div>
      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Report options"
          footer={
            <MobileSheetFooter
              onReset={() => {
                setRange(30);
                setBoardId('all');
              }}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-4">
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Date range</span>
              <select
                aria-label="Date range phone"
                value={range}
                onChange={(event) => setRange(Number(event.target.value) as ReportRange)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                {REPORT_RANGES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Board</span>
              <select
                aria-label="Board phone"
                value={effectiveBoardId}
                onChange={(event) => setBoardId(event.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                <option value="all">All boards</option>
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface px-3 text-[13px] font-bold text-ink"
              >
                <Printer size={15} aria-hidden="true" />
                Print / PDF
              </button>
              {canExportCsv ? (
                <button
                  type="button"
                  onClick={() => downloadCsv(data, now)}
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-ink px-3 text-[13px] font-bold text-paper"
                >
                  <Download size={15} aria-hidden="true" />
                  Export CSV
                </button>
              ) : (
                <a
                  href="/billing"
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-line-strong bg-surface px-3 text-[13px] font-bold text-ink"
                >
                  <Download size={15} aria-hidden="true" />
                  Export · Pro
                </a>
              )}
            </div>
          </div>
        </MobileSheet>
      ) : null}
    </main>
  );
}
