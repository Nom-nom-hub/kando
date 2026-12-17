import {
  CalendarDays,
  Columns3,
  Inbox,
  LayoutGrid,
  Lock,
  Server,
  Sparkles,
} from 'lucide-react';
import type { Board, KandoState } from '../types';
import { getActiveWorkspace } from '../lib/roles';

export type AppView = 'home' | 'board' | 'inbox' | 'planner' | 'my-cards' | 'reports' | 'activity';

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
      className={`group flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13px] font-bold transition ${
        active
          ? 'bg-white/12 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.10)]'
          : 'text-white/70 hover:bg-white/[0.07] hover:text-white'
      }`}
    >
      <span
        className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg transition ${
          active ? 'bg-ember text-white' : 'text-white/60 group-hover:text-white'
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
      className="hidden h-full w-[232px] shrink-0 flex-col overflow-y-auto border-r border-black/20 bg-[#15231e] px-3.5 pb-4 pt-4 text-[#f5f1e8] xl:flex"
    >
      <div className="mb-3 flex items-center gap-2 px-2">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/10 text-[#f6b39b]">
          <Sparkles size={15} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] font-bold uppercase tracking-[0.15em] text-white/45">
            Workspace
          </p>
          <p className="truncate text-[13px] font-bold text-white" title={activeWorkspace.name}>
            {activeWorkspace.name}
          </p>
        </div>
      </div>

      <nav aria-label="Views" className="space-y-1">
        {navButton(
          activeView === 'inbox',
          'Inbox',
          <Inbox size={14} />,
          onOpenInbox,
          inboxCount > 0 ? (
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ember px-1.5 text-[10px] font-bold text-white">
              {inboxCount > 99 ? '99+' : inboxCount}
            </span>
          ) : null,
        )}
        {navButton(activeView === 'planner', 'Planner', <CalendarDays size={14} />, onOpenPlanner)}
        {navButton(activeView === 'home', 'Boards', <LayoutGrid size={14} />, onGoHome)}
        {navButton(
          activeView === 'my-cards',
          'My cards',
          <Columns3 size={14} />,
          onOpenMyCards,
        )}
      </nav>

      <div className="mt-6 min-h-0">
        <div className="flex items-center justify-between px-2">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-white/40">
            Boards
          </p>
          <span className="rounded-full bg-white/10 px-1.5 text-[10px] font-bold text-white/55">
            {boards.length}
          </span>
        </div>
        {orderedBoards.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-white/15 px-3 py-3 text-[11.5px] leading-relaxed text-white/50">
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
                    className={`flex h-9 w-full items-center gap-2 rounded-xl px-2.5 text-left text-[12.5px] font-semibold transition ${
                      active
                        ? 'bg-white/12 text-white'
                        : 'text-white/65 hover:bg-white/[0.07] hover:text-white'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        board.starred ? 'bg-[#f6b39b]' : 'bg-white/25'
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

      <div className="mt-auto space-y-3 pt-5">
        <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-[#f6b39b]">
            <Server size={13} aria-hidden="true" />
            Local-first
          </div>
          <p className="mt-2 text-[12.5px] font-bold leading-snug text-white">
            {teamServed
              ? 'Your boards live on your server, not ours.'
              : 'Your boards live in your browser, not our cloud.'}
          </p>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-white/55">
            {teamServed
              ? 'Files stay on your own storage. No third-party uploads.'
              : 'Saved on this device. No account needed and no outside trackers.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-black/15 px-3 py-2.5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#f6b39b] text-[11px] font-bold text-[#1b2a24]">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-bold text-white" title={displayName}>
              {displayName}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-[10.5px] font-semibold text-white/45">
              <Lock size={10} aria-hidden="true" />
              Inbox is only visible to you
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
