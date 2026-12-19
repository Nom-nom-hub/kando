import { CalendarDays, Columns3, Inbox } from 'lucide-react';
import { PANE_ORDER, type PaneId } from '../lib/paneLayout';

interface WorkspaceBarProps {
  wide: boolean;
  activeView: 'board' | 'inbox' | 'planner';
  activePane?: PaneId;
  open: Record<PaneId, boolean>;
  inboxCount: number;
  onToggle: (pane: PaneId) => void;
}

const PANE_META: Record<
  PaneId,
  { label: string; icon: typeof Inbox; shortcut: string }
> = {
  inbox: { label: 'Inbox', icon: Inbox, shortcut: 'Alt+1' },
  planner: { label: 'Planner', icon: CalendarDays, shortcut: 'Alt+2' },
  board: { label: 'Board', icon: Columns3, shortcut: 'Alt+3' },
};

export function WorkspaceBar({
  wide,
  activeView,
  activePane = 'board',
  open,
  inboxCount,
  onToggle,
}: WorkspaceBarProps) {
  return (
    <div
      data-testid="workspace-bar"
      className="flex h-11 flex-none items-center justify-between gap-3 border-b border-line bg-paper px-4 sm:px-6"
    >
      <div
        role="group"
        aria-label="Workspace panes"
        className="flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface p-1"
      >
        {PANE_ORDER.map((pane) => {
          const meta = PANE_META[pane];
          const Icon = meta.icon;
          const pressed = wide ? open[pane] : activeView === pane;
          const current = wide ? activePane === pane && open[pane] : activeView === pane;
          const title = wide
            ? `${pressed ? 'Hide' : 'Show'} ${meta.label} pane (${meta.shortcut})`
            : `Open ${meta.label} view (${meta.shortcut})`;
          return (
            <button
              key={pane}
              type="button"
              data-testid={`pane-toggle-${pane}`}
              aria-pressed={pressed}
              aria-current={current ? 'page' : undefined}
              aria-keyshortcuts={meta.shortcut}
              title={title}
              onClick={() => onToggle(pane)}
              className={`pane-toggle inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold transition ${
                current
                  ? 'bg-ink text-paper'
                  : pressed
                    ? 'border border-line-strong/70 bg-surface text-ink'
                    : 'text-ink-soft hover:bg-canvas hover:text-ink'
              }`}
            >
              <Icon size={14} aria-hidden="true" />
              {meta.label}
              {pane === 'inbox' && inboxCount > 0 ? (
                <span
                  aria-hidden="true"
                  className={`rounded-full px-1.5 py-0.5 text-[11px] leading-none ${
                    current ? 'bg-paper/20 text-paper' : 'bg-ink/[0.07] text-ink-soft'
                  }`}
                >
                  {inboxCount > 99 ? '99+' : inboxCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {wide ? (
        <p className="hidden break-words text-[12px] font-semibold text-muted lg:block">
          Drag a divider to resize · Double-click to reset
        </p>
      ) : null}
    </div>
  );
}
