import { useMemo, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  Gauge,
  Layers,
  ListChecks,
  PieChart,
  SlidersHorizontal,
  Tag,
  TriangleAlert,
  Users,
} from 'lucide-react';
import type { Board, BoardFilters } from '../types';
import { buildDashboard, dashboardSummary, type CountSlice, type DashboardData } from '../lib/dashboard';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import { activeFilterCount, hasActiveFilters } from '../lib/filters';
import { getVisibleCards } from '../lib/views';
import { readableAvatarStyle } from '../lib/labels';

interface BoardDashboardViewProps {
  board: Board;
  filters: BoardFilters;
  now: Date;
  canUseWorkload?: boolean;
  onOpenCard: (cardId: string) => void;
}

function percent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

function BarRow({
  label,
  count,
  max,
  color,
  note,
  title,
}: {
  label: string;
  count: number;
  max: number;
  color: string;
  note?: string;
  title?: string;
}) {
  const width = count > 0 && max > 0 ? Math.max(4, Math.round((count / max) * 100)) : 0;
  return (
    <li className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 break-words text-[12.5px] font-bold text-ink" title={title ?? label}>
          {label}
        </span>
        <span className="shrink-0 text-[12px] font-bold tabular-nums text-ink-soft">
          {count}
          {note ? <span className="ml-1.5 font-semibold text-muted">{note}</span> : null}
        </span>
      </div>
      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-canvas" aria-hidden="true">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${width}%`, backgroundColor: color }}
        />
      </div>
    </li>
  );
}

function ChartCard({
  id,
  title,
  subtitle,
  icon,
  wide = false,
  children,
}: {
  id: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className={`relative min-w-0 overflow-hidden rounded-[24px] border border-ink/[0.08] bg-surface p-4 shadow-card sm:p-5 ${
        wide ? 'lg:col-span-2' : ''
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
          {icon}
        </span>
        <div className="min-w-0">
          <h3 id={id} className="font-display text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink">
            {title}
          </h3>
          {subtitle ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{subtitle}</p> : null}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function PriorityDonut({ slices, total }: { slices: CountSlice[]; total: number }) {
  const radius = 52;
  const stroke = 18;
  const size = 140;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  const visible = slices.filter((slice) => slice.count > 0);
  const label = `Cards per priority: ${slices.map((slice) => `${slice.label} ${slice.count}`).join(', ')}.`;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div
        role="img"
        aria-label={label}
        className="relative shrink-0"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--color-line)"
            strokeWidth={stroke}
          />
          {total > 0
            ? visible.map((slice) => {
                const fraction = slice.count / total;
                const dash = fraction * circumference;
                const element = (
                  <circle
                    key={slice.key}
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={slice.color ?? 'var(--color-muted)'}
                    strokeWidth={stroke}
                    strokeDasharray={`${dash} ${circumference - dash}`}
                    strokeDashoffset={-offset * circumference}
                    transform={`rotate(-90 ${center} ${center})`}
                  />
                );
                offset += fraction;
                return element;
              })
            : null}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-[28px] font-semibold leading-none text-ink">{total}</span>
          <span className="mt-1 text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
            {total === 1 ? 'card' : 'cards'}
          </span>
        </div>
      </div>
      <ul className="w-full min-w-0 space-y-2" aria-label="Priority legend">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center justify-between gap-3 text-[12.5px]">
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: slice.color ?? 'var(--color-muted)' }}
                aria-hidden="true"
              />
              <span className="min-w-0 break-words font-bold text-ink">{slice.label}</span>
            </span>
            <span className="shrink-0 font-bold tabular-nums text-ink-soft">
              {slice.count}
              <span className="ml-1.5 font-semibold text-muted">{percent(slice.count, total)}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  progress,
  testId,
}: {
  label: string;
  value: string | number;
  hint: string;
  icon: ReactNode;
  tone?: 'default' | 'danger' | 'good';
  progress?: number;
  testId?: string;
}) {
  const toneClasses =
    tone === 'danger'
      ? 'bg-ember-soft text-ember-strong'
      : tone === 'good'
        ? 'bg-fern-soft text-fern'
        : 'bg-canvas text-ink-soft';
  return (
    <div
      data-testid={testId}
      className="min-w-0 rounded-[22px] border border-ink/[0.08] bg-surface p-3.5 shadow-card sm:p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-muted">{label}</p>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${toneClasses}`}>
          {icon}
        </span>
      </div>
      <p className="mt-2 font-display text-[30px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">
        {value}
      </p>
      {progress !== undefined ? (
        <div
          className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-canvas"
          role="progressbar"
          aria-label="Completion percentage"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        >
          <div
            className="h-full rounded-full bg-fern transition-[width] duration-300"
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      ) : null}
      <p className="mt-2 text-[11px] leading-snug text-muted">{hint}</p>
    </div>
  );
}

function buildFilteredBoard(board: Board, filters: BoardFilters, now: Date): Board {
  const visibleIds = new Set(getVisibleCards(board, filters, now).map((item) => item.card.id));
  return {
    ...board,
    lists: board.lists.map((list) => ({
      ...list,
      cards: list.cards.filter((card) => visibleIds.has(card.id)),
    })),
  };
}

function DashboardBody({
  data,
  now,
  canUseWorkload = true,
}: {
  data: DashboardData;
  now: Date;
  canUseWorkload?: boolean;
}) {
  const { stats } = data;
  const maxList = Math.max(1, ...data.lists.map((list) => list.total));
  const maxMember = Math.max(1, ...data.members.map((member) => member.total));
  const maxLabel = Math.max(1, ...data.labels.map((label) => label.count));
  const hasCards = stats.total > 0;

  return (
    <>
      <p className="sr-only" data-testid="dashboard-summary">
        {dashboardSummary(data)}
      </p>

      <section aria-labelledby="dash-stats-heading">
        <h3 id="dash-stats-heading" className="sr-only">
          Board summary
        </h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
          <StatCard
            label="Total cards"
            value={stats.total}
            hint="Active cards on this board"
            icon={<Layers size={16} aria-hidden="true" />}
            testId="dashboard-stat-total"
          />
          <StatCard
            label="Open"
            value={stats.open}
            hint="Cards not in a Done list"
            icon={<Circle size={16} aria-hidden="true" />}
            testId="dashboard-stat-open"
          />
          <StatCard
            label="Completed"
            value={stats.completed}
            hint="Cards in a Done list"
            icon={<CheckCircle2 size={16} aria-hidden="true" />}
            tone="good"
            testId="dashboard-stat-completed"
          />
          <StatCard
            label="Overdue"
            value={stats.overdue}
            hint="Past due and not completed"
            icon={<TriangleAlert size={16} aria-hidden="true" />}
            tone={stats.overdue > 0 ? 'danger' : 'default'}
            testId="dashboard-stat-overdue"
          />
          <StatCard
            label="Due this week"
            value={stats.dueThisWeek}
            hint="Due in the next 7 days"
            icon={<CalendarDays size={16} aria-hidden="true" />}
            testId="dashboard-stat-due-week"
          />
          <StatCard
            label="Completion"
            value={`${stats.completionPercent}%`}
            hint="Completed cards divided by all cards"
            icon={<Gauge size={16} aria-hidden="true" />}
            progress={stats.completionPercent}
            testId="dashboard-stat-completion"
          />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          id="dash-lists-title"
          title="Cards per list"
          subtitle="How work is spread across the columns"
          icon={<BarChart3 size={17} aria-hidden="true" />}
        >
          {data.lists.length === 0 ? (
            <p className="text-[12.5px] text-muted">No lists on this board yet.</p>
          ) : (
            <>
              <div
                role="img"
                aria-label={`Bar chart of cards per list: ${data.lists
                  .map((list) => `${list.title} ${list.total}`)
                  .join(', ')}.`}
                data-testid="dashboard-chart-lists"
              >
                {!hasCards ? (
                  <p className="mb-3 rounded-xl bg-canvas px-3 py-2 text-[12px] font-semibold text-muted">
                    No cards to chart yet.
                  </p>
                ) : null}
                <ul className="space-y-3.5">
                  {data.lists.map((list) => (
                    <BarRow
                      key={list.listId}
                      label={list.title}
                      count={list.total}
                      max={maxList}
                      color={list.isDoneList ? 'var(--color-fern)' : 'var(--color-ember)'}
                      note={list.total > 0 ? `${list.open} open · ${list.completed} done` : undefined}
                    />
                  ))}
                </ul>
              </div>
              <div className="sr-only">
              <table aria-label="Cards per list">
                <thead>
                  <tr>
                    <th scope="col">List</th>
                    <th scope="col">Cards</th>
                    <th scope="col">Open</th>
                    <th scope="col">Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {data.lists.map((list) => (
                    <tr key={list.listId}>
                      <th scope="row">{list.title}</th>
                      <td>{list.total}</td>
                      <td>{list.open}</td>
                      <td>{list.completed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </ChartCard>

        <ChartCard
          id="dash-members-title"
          title="Workload per member"
          subtitle="Open and completed cards for each person"
          icon={<Users size={17} aria-hidden="true" />}
        >
          {!canUseWorkload ? (
            <div className="rounded-2xl border border-dashed border-line-strong bg-canvas/40 px-4 py-6 text-center">
              <p className="text-[12.5px] font-bold text-ink">Workload needs Pro or Team.</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                Upgrade to see open and completed cards for each person.
              </p>
              <a
                href="/billing"
                className="mt-2 inline-block text-[12px] font-bold text-ember-strong underline"
              >
                See plans
              </a>
            </div>
          ) : data.members.length === 0 ? (
            <p className="text-[12.5px] text-muted">No members on this board yet.</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-3 text-[11px] font-bold text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--color-ember)' }}
                    aria-hidden="true"
                  />
                  Open
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--color-fern)' }}
                    aria-hidden="true"
                  />
                  Completed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <TriangleAlert size={11} aria-hidden="true" />
                  Overdue
                </span>
              </div>
              <div
                role="img"
                aria-label={`Stacked bar chart of workload per member: ${data.members
                  .map((member) => `${member.name} ${member.open} open, ${member.completed} completed, ${member.overdue} overdue`)
                  .join('; ')}.`}
                data-testid="dashboard-chart-members"
              >
                {!hasCards ? (
                  <p className="mb-3 rounded-xl bg-canvas px-3 py-2 text-[12px] font-semibold text-muted">
                    No cards to chart yet.
                  </p>
                ) : null}
                <ul className="space-y-3.5">
                  {data.members.map((member) => {
                    const totalWidth = member.total > 0 ? Math.max(6, (member.total / maxMember) * 100) : 0;
                    const openWidth = member.total > 0 ? (member.open / member.total) * 100 : 0;
                    const doneWidth = member.total > 0 ? (member.completed / member.total) * 100 : 0;
                    return (
                      <li key={member.memberId ?? 'unassigned'} className="min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold"
                              style={readableAvatarStyle(member.color)}
                              aria-hidden="true"
                            >
                              {member.initials}
                            </span>
                            <span className="min-w-0 break-words text-[12.5px] font-bold text-ink" title={member.name}>
                              {member.name}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-2 text-[12px] font-bold tabular-nums text-ink-soft">
                            {member.overdue > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-ember-soft px-2 py-0.5 text-[10.5px] font-bold text-ember-strong">
                                <TriangleAlert size={10} aria-hidden="true" />
                                {member.overdue} overdue
                              </span>
                            ) : null}
                            {member.total} {member.total === 1 ? 'card' : 'cards'}
                          </span>
                        </div>
                        <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                          <div
                            className="flex h-full overflow-hidden rounded-full"
                            style={{ width: `${totalWidth}%` }}
                          >
                            {member.open > 0 ? (
                              <div
                                className="h-full"
                                style={{ width: `${openWidth}%`, backgroundColor: 'var(--color-ember)' }}
                              />
                            ) : null}
                            {member.completed > 0 ? (
                              <div
                                className="h-full"
                                style={{ width: `${doneWidth}%`, backgroundColor: 'var(--color-fern)' }}
                              />
                            ) : null}
                          </div>
                        </div>
                        <p className="mt-1 text-[11px] font-semibold text-muted">
                          {member.open} open · {member.completed} completed
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="sr-only">
              <table>
                <caption>Workload per member</caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Total</th>
                    <th scope="col">Open</th>
                    <th scope="col">Completed</th>
                    <th scope="col">Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.members.map((member) => (
                    <tr key={member.memberId ?? 'unassigned'}>
                      <th scope="row">{member.name}</th>
                      <td>{member.total}</td>
                      <td>{member.open}</td>
                      <td>{member.completed}</td>
                      <td>{member.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </ChartCard>

        <ChartCard
          id="dash-priority-title"
          title="Cards per priority"
          subtitle="Where attention is needed most"
          icon={<PieChart size={17} aria-hidden="true" />}
        >
          <div data-testid="dashboard-chart-priority">
            <PriorityDonut slices={data.priorities} total={stats.total} />
          </div>
          <div className="sr-only">
          <table>
            <caption>Cards per priority</caption>
            <thead>
              <tr>
                <th scope="col">Priority</th>
                <th scope="col">Cards</th>
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {data.priorities.map((slice) => (
                <tr key={slice.key}>
                  <th scope="row">{slice.label}</th>
                  <td>{slice.count}</td>
                  <td>{percent(slice.count, stats.total)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </ChartCard>

        <ChartCard
          id="dash-labels-title"
          title="Cards per label"
          subtitle="Labels used across active cards"
          icon={<Tag size={17} aria-hidden="true" />}
        >
          {data.labels.length === 0 ? (
            <p className="text-[12.5px] text-muted">No labels on this board yet.</p>
          ) : (
            <>
              <div
                role="img"
                aria-label={`Bar chart of cards per label: ${data.labels
                  .map((label) => `${label.label} ${label.count}`)
                  .join(', ')}.`}
                data-testid="dashboard-chart-labels"
              >
                {!hasCards ? (
                  <p className="mb-3 rounded-xl bg-canvas px-3 py-2 text-[12px] font-semibold text-muted">
                    No cards to chart yet.
                  </p>
                ) : null}
                <ul className="space-y-3.5">
                  {data.labels.map((label) => (
                    <BarRow
                      key={label.key}
                      label={label.label}
                      count={label.count}
                      max={maxLabel}
                      color={label.color ?? 'var(--color-muted)'}
                    />
                  ))}
                </ul>
              </div>
              <div className="sr-only">
              <table>
                <caption>Cards per label</caption>
                <thead>
                  <tr>
                    <th scope="col">Label</th>
                    <th scope="col">Cards</th>
                  </tr>
                </thead>
                <tbody>
                  {data.labels.map((label) => (
                    <tr key={label.key}>
                      <th scope="row">{label.label}</th>
                      <td>{label.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
        </ChartCard>

        <ChartCard
          id="dash-fields-title"
          title="Custom fields"
          subtitle="Value breakdown for each custom field"
          icon={<ListChecks size={17} aria-hidden="true" />}
          wide
        >
          <div data-testid="dashboard-custom-fields">
            {data.customFields.length === 0 ? (
              <p className="text-[12.5px] text-muted">
                No custom fields on this board yet. Add them in board settings.
              </p>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {data.customFields.map((field) => {
                  const maxField = Math.max(1, ...field.values.map((value) => value.count));
                  const fieldTotal = field.values.reduce((sum, value) => sum + value.count, 0) + field.empty;
                  return (
                    <div key={field.fieldId} className="min-w-0 rounded-2xl border border-line bg-paper p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="min-w-0 break-words text-[13px] font-bold text-ink" title={field.name}>
                          {field.name}
                        </h4>
                        <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                          {field.type}
                        </span>
                      </div>
                      {field.values.length === 0 ? (
                        <p className="mt-2 text-[12px] text-muted">
                          No values set yet{field.empty > 0 ? ` (${field.empty} not set)` : ''}.
                        </p>
                      ) : (
                        <ul
                          className="mt-3 space-y-2.5"
                          aria-label={`${field.name} values: ${field.values
                            .map((value) => `${value.label} ${value.count}`)
                            .join(', ')}${field.empty > 0 ? `, not set ${field.empty}` : ''}.`}
                        >
                          {field.values.map((value) => (
                            <BarRow
                              key={value.key}
                              label={value.label}
                              count={value.count}
                              max={maxField}
                              color="var(--color-ember)"
                              note={fieldTotal > 0 ? `${percent(value.count, fieldTotal)}%` : undefined}
                            />
                          ))}
                        </ul>
                      )}
                      {field.values.length > 0 && field.empty > 0 ? (
                        <p className="mt-3 text-[11.5px] font-semibold text-muted">
                          Not set: {field.empty} {field.empty === 1 ? 'card' : 'cards'}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </ChartCard>

        <ChartCard
          id="dash-activity-title"
          title="Recent board activity"
          subtitle="Latest changes on this board"
          icon={<Activity size={17} aria-hidden="true" />}
          wide
        >
          <div data-testid="dashboard-activity">
            {data.recentActivity.length === 0 ? (
              <p className="text-[12.5px] text-muted">No board activity yet.</p>
            ) : (
              <ol className="space-y-3" aria-label="Recent board activity">
                {data.recentActivity.map((entry) => (
                  <li key={entry.id} className="flex gap-2.5">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ember-strong/70" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="text-[12.5px] leading-snug text-ink-soft">
                        <span className="font-bold text-ink">{entry.author}</span> {entry.message}
                      </p>
                      <time
                        dateTime={entry.createdAt}
                        title={formatFullTimestamp(entry.createdAt)}
                        className="mt-0.5 flex items-center gap-1 text-[10.5px] font-semibold text-muted"
                      >
                        <Clock size={10} aria-hidden="true" />
                        {formatTimestamp(entry.createdAt, now)}
                      </time>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </ChartCard>
      </div>
    </>
  );
}

export function BoardDashboardView({
  board,
  filters,
  now,
  canUseWorkload = true,
  onOpenCard,
}: BoardDashboardViewProps) {
  void onOpenCard;
  const filteredActive = hasActiveFilters(filters);
  const filterCount = activeFilterCount(filters);
  const data = useMemo(() => {
    const source = filteredActive ? buildFilteredBoard(board, filters, now) : board;
    return buildDashboard(source, now);
  }, [board, filteredActive, filters, now]);

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-5" data-testid="board-dashboard">
      {/* The dashboard sits over the board background, so give the header its own theme surface. */}
      <div
        className="relative isolate flex flex-wrap items-end justify-between gap-3"
        data-testid="board-dashboard-header"
      >
        <div
          className="pointer-events-none absolute -inset-x-3 -inset-y-2 -z-10 rounded-2xl border border-line bg-surface/95 shadow-card backdrop-blur-md"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Board overview</p>
          <h2 className="mt-0.5 font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">
            Dashboard
          </h2>
          <p className="mt-1 max-w-[680px] text-[12.5px] leading-relaxed text-ink-soft">
            {dashboardSummary(data)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filteredActive ? (
            <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ember-strong/20 bg-ember-soft px-3 text-[11.5px] font-bold text-ember-strong">
              <SlidersHorizontal size={12} aria-hidden="true" />
              Filtered by current filters ({filterCount})
            </span>
          ) : null}
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[11.5px] font-bold text-ink-soft">
            <CalendarDays size={12} aria-hidden="true" />
            Updated {formatTimestamp(now.toISOString(), now)}
          </span>
        </div>
      </div>

      <DashboardBody data={data} now={now} canUseWorkload={canUseWorkload} />
    </div>
  );
}
