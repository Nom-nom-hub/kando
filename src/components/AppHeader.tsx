import { ChevronLeft, Plus, Settings2 } from 'lucide-react';
import type { Board, CardSearchResult, KandoState } from '../types';
import { Wordmark } from './Brand';
import { EditableTitle } from './EditableTitle';
import { SearchBox } from './SearchBox';

interface ProfileButtonProps {
  displayName: string;
  onClick: () => void;
  compact?: boolean;
}

function ProfileButton({ displayName, onClick, compact = false }: ProfileButtonProps) {
  const initial = displayName.trim().charAt(0).toUpperCase() || 'Y';
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Open settings. Local profile: ${displayName}`}
        className="grid h-10 w-10 place-items-center rounded-full border border-ink/10 bg-white/80 transition hover:bg-white"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
          {initial}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open settings. Local profile: ${displayName}`}
      className="inline-flex h-10 items-center gap-2 rounded-full border border-ink/10 bg-white/80 pl-1.5 pr-3 text-[13px] font-bold text-ink transition hover:bg-white"
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
        {initial}
      </span>
      <span className="max-w-[92px] truncate">{displayName}</span>
      <Settings2 size={15} aria-hidden="true" className="text-muted" />
    </button>
  );
}

interface AppHeaderProps {
  workspace: KandoState;
  board: Board | null;
  onGoHome: () => void;
  onSelectSearchResult: (result: CardSearchResult) => void;
  onOpenSettings: () => void;
  onNewBoard: () => void;
  onRenameBoard: (title: string) => void;
}

export function AppHeader({
  workspace,
  board,
  onGoHome,
  onSelectSearchResult,
  onOpenSettings,
  onNewBoard,
  onRenameBoard,
}: AppHeaderProps) {
  return (
    <header
      className={`sticky top-0 z-30 flex-none border-b border-ink/[0.06] backdrop-blur-xl ${
        board ? 'bg-surface/85' : 'bg-canvas/85'
      }`}
    >
      <div className="mx-auto flex w-full max-w-[1360px] flex-col px-4 pb-3 pt-3 sm:px-6 lg:h-[72px] lg:flex-row lg:items-center lg:gap-4 lg:px-8 lg:py-0">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          {board ? (
            <button
              type="button"
              onClick={onGoHome}
              aria-label="Kando — go to workspace home"
              className="shrink-0 rounded-xl"
            >
              <Wordmark />
            </button>
          ) : (
            <div className="shrink-0">
              <Wordmark />
            </div>
          )}

          {board ? (
            <>
              <button
                type="button"
                onClick={onGoHome}
                className="ml-1 hidden h-9 items-center gap-1 rounded-full px-3 text-[13px] font-bold text-ink-soft transition hover:bg-ink/[0.06] hover:text-ink lg:inline-flex"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                All boards
              </button>
              <span className="mx-0.5 hidden h-5 w-px bg-ink/10 lg:block" aria-hidden="true" />
              <button
                type="button"
                onClick={onGoHome}
                aria-label="Back to workspace"
                className="ml-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-ink/[0.06] hover:text-ink lg:hidden"
              >
                <ChevronLeft size={19} aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <EditableTitle
                  as="h1"
                  value={board.title}
                  onSave={onRenameBoard}
                  ariaLabel="board title"
                  maxLength={80}
                  className="font-display text-[18px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[20px]"
                  viewClassName="block truncate"
                />
              </div>
            </>
          ) : (
            <>
              <span className="ml-1 hidden rounded-full border border-ink/10 bg-white/55 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-soft sm:inline-flex">
                Workspace
              </span>
              <div className="flex-1" />
            </>
          )}

          <div className="flex shrink-0 items-center gap-1.5 lg:hidden">
            {!board ? (
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink pl-3 pr-3.5 text-[13px] font-bold text-paper transition hover:bg-[#2b352f]"
              >
                <Plus size={16} aria-hidden="true" />
                New
              </button>
            ) : null}
            <ProfileButton displayName={workspace.settings.displayName} onClick={onOpenSettings} compact />
          </div>
        </div>

        <div className="mt-2.5 w-full lg:mt-0 lg:w-[330px] lg:flex-none xl:w-[360px]">
          <SearchBox
            workspace={workspace}
            currentBoardId={board?.id}
            onSelectResult={onSelectSearchResult}
          />
        </div>

        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          {!board ? (
            <button
              type="button"
              onClick={onNewBoard}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f]"
            >
              <Plus size={16} aria-hidden="true" />
              New board
            </button>
          ) : null}
          <ProfileButton displayName={workspace.settings.displayName} onClick={onOpenSettings} />
        </div>
      </div>
    </header>
  );
}
