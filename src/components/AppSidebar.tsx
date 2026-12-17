import {
  Activity,
  CalendarDays,
  Columns3,
  FileBarChart,
  Inbox,
  LayoutGrid,
  Lock,
  Server,
  Sparkles,
} from 'lucide-react';
import type { Board, KandoState } from '../types';
import { getActiveWorkspace } from '../lib/roles';

export type AppView =
  | 'home'
  | 'board'
  | 'inbox'
  | 'planner'
  | 'my-cards'
  | 'reports'
  | 'activity';

interface AppSidebarProps {
  workspace: KandoState;
  boards: Board[];
  activeView: AppView;
  currentBoardId: string | null;
  inboxCount: number;
  teamServed: boolean;
  onGoHome: () => void;
  onOpenInbox: () => void;
  onOpenPlanner: () => void;
  onOpenMyCards: () => void;
  onOpenReports?: () => void;
  onOpenActivity?: () => void;
  onOpenBoard: (boardId: string) => void;
}

export function AppSidebar({
  workspace,
  boards,
  activeView,
  currentBoardId,
  inboxCount,
  teamServed,
  onGoHome,
  onOpenInbox,
  onOpenPlanner,
  onOpenMyCards,
  onOpenReports,
  onOpenActivity,
  onOpenBoard,
}: AppSidebarProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const displayName = workspace.settings.displayName;
  const initial = displayName.trim().charAt(0).toUpperCase() || 'Y';
  const orderedBoards = [...boards].sort(
    (a, b) => Number(b.starred) - Number(a.starred) || a.title.localeCompare(b.title),
  );

  const navButton = (
    active: boolean,
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    extra?: React.ReactNode,
  ) => (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={`group flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[13.5px] font-bold transition ${
        active
          ? 'bg-surface text-ink shadow-sm ring-1 ring-ink/10'
          : 'text-ink-soft hover:bg-surface/70 hover:text-ink'
      }`}
    >
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg transition ${
          active
            ? 'bg-ember-soft text-ember-strong'
            : 'text-muted group-hover:bg-surface group-hover:text-ink'
        }`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {extra}
    </button>
  );

  return (
    <aside
      aria-label="Primary navigation"
      className="kando-scroll hidden h-full w-[232px] shrink-0 flex-col overflow-y-auto border-r border-line bg-sidebar px-3.5 pb-3 pt-3 text-ink xl:flex"
    >
      <div className="mb-3 flex items-center gap-2.5 px-1.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-surface text-ember-strong">
          <Sparkles size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-bold uppercase tracking-[0.15em] text-muted">
            Workspace
          </p>
          <p className="truncate text-[14px] font-bold text-ink" title={activeWorkspace.name}>
            {activeWorkspace.name}
          </p>
        </div>
      </div>

      <nav aria-label="Views" className="space-y-0.5">
        {navButton(
          activeView === 'inbox',
          'Inbox',
          <Inbox size={15} />,
          onOpenInbox,
          inboxCount > 0 ? (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ember-solid px-1.5 text-[11px] font-bold text-white">
              {inboxCount > 99 ? '99+' : inboxCount}
            </span>
          ) : null,
        )}
        {navButton(activeView === 'planner', 'Planner', <CalendarDays size={15} />, onOpenPlanner)}
        {navButton(activeView === 'home', 'Boards', <LayoutGrid size={15} />, onGoHome)}
        {navButton(
          activeView === 'my-cards',
          'My cards',
          <Columns3 size={15} />,
          onOpenMyCards,
        )}
        {onOpenReports
          ? navButton(activeView === 'reports', 'Reports', <FileBarChart size={15} />, onOpenReports)
          : null}
        {onOpenActivity
          ? navButton(activeView === 'activity', 'Activity', <Activity size={15} />, onOpenActivity)
          : null}
      </nav>

      <div className="mt-4 min-h-0">
        <div className="flex items-center justify-between px-2">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted">Boards</p>
          <span className="rounded-full border border-line bg-surface px-1.5 text-[11px] font-bold text-ink-soft">
            {boards.length}
          </span>
        </div>
        {orderedBoards.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-line-strong bg-surface/60 px-3 py-3 text-[13px] leading-relaxed text-muted">
            No boards yet. Create one from the workspace home.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-0.5" aria-label="Workspace boards">
            {orderedBoards.map((board) => {
              const active = activeView === 'board' && currentBoardId === board.id;
              return (
                <li key={board.id}>
                  <button
                    type="button"
                    onClick={() => onOpenBoard(board.id)}
                    aria-label={`Sidebar board: ${board.title}`}
                    aria-current={active ? 'page' : undefined}
                    title={board.title}
                    className={`flex h-8 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[13.5px] font-semibold transition ${
                      active
                        ? 'bg-surface text-ink shadow-sm ring-1 ring-ink/10'
                        : 'text-ink-soft hover:bg-surface/70 hover:text-ink'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        board.starred ? 'bg-ember-strong' : 'bg-muted/50'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{board.title}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-auto space-y-2.5 pt-4">
        <div className="rounded-2xl border border-line bg-surface/80 p-3">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-ember-strong">
            <Server size={14} aria-hidden="true" />
            Local-first
          </div>
          <p className="mt-1.5 text-[13px] font-bold leading-snug text-ink">
            {teamServed
              ? 'Your boards live on your server, not ours.'
              : 'Your boards live in your browser, not our cloud.'}
          </p>
          <p className="mt-1 text-[13px] leading-snug text-muted">
            {teamServed
              ? 'Files stay on your own storage. No third-party uploads.'
              : 'Saved on this device. No account needed and no outside trackers.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-paper/70 px-3 py-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-[12px] font-bold text-paper">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold text-ink" title={displayName}>
              {displayName}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-muted">
              <Lock size={11} aria-hidden="true" />
              Inbox is only visible to you
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
