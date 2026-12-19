import { CalendarDays, Columns3, Home, Inbox } from 'lucide-react';
import type { AppView } from '../types';

interface MobileNavProps {
  activeView: AppView;
  inboxCount: number;
  onOpenInbox: () => void;
  onOpenPlanner: () => void;
  onOpenBoard: () => void;
  onSwitchBoards: () => void;
}

export function MobileNav({
  activeView,
  inboxCount,
  onOpenInbox,
  onOpenPlanner,
  onOpenBoard,
  onSwitchBoards,
}: MobileNavProps) {
  const itemClass = (active: boolean) =>
    `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10.5px] font-bold transition ${
      active ? 'bg-ember-soft text-ember-strong' : 'text-ink-soft hover:bg-canvas'
    }`;
  const homeActive = activeView === 'home' || activeView === 'learn';

  return (
    <nav
      aria-label="Mobile navigation"
      data-testid="mobile-bottom-nav"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-ink/10 bg-surface/95 px-2 pb-[calc(0.4rem+env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-10px_30px_-16px_rgba(28,35,31,0.35)] backdrop-blur-xl md:hidden"
    >
      <div className="mx-auto flex max-w-[560px] items-stretch gap-1">
        <button
          type="button"
          aria-label="Inbox"
          aria-current={activeView === 'inbox' ? 'page' : undefined}
          onClick={onOpenInbox}
          className={itemClass(activeView === 'inbox')}
        >
          <span className="relative">
            <Inbox size={18} aria-hidden="true" />
            {inboxCount > 0 ? (
              <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-ember-strong px-1 text-[9px] leading-none text-white">
                {inboxCount > 99 ? '99+' : inboxCount}
              </span>
            ) : null}
          </span>
          Inbox
        </button>
        <button
          type="button"
          aria-label="Planner"
          aria-current={activeView === 'planner' ? 'page' : undefined}
          onClick={onOpenPlanner}
          className={itemClass(activeView === 'planner')}
        >
          <CalendarDays size={18} aria-hidden="true" />
          Planner
        </button>
        <button
          type="button"
          aria-label="Board"
          aria-current={activeView === 'board' ? 'page' : undefined}
          onClick={onOpenBoard}
          className={itemClass(activeView === 'board')}
        >
          <Columns3 size={18} aria-hidden="true" />
          Board
        </button>
        <button
          type="button"
          aria-label="Home"
          aria-current={homeActive ? 'page' : undefined}
          onClick={onSwitchBoards}
          className={itemClass(homeActive)}
        >
          <Home size={18} aria-hidden="true" />
          Home
        </button>
      </div>
    </nav>
  );
}
