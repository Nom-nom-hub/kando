import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, LayoutGrid, Search, Star, X } from 'lucide-react';
import type { Board } from '../types';

interface BoardSwitcherProps {
  boards: Board[];
  currentBoardId: string | null;
  recentBoardIds: string[];
  onOpenBoard: (boardId: string) => void;
  onGoHome: () => void;
  buttonClassName?: string;
}

interface PanelPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Dedicated top-bar board switcher with search, recent boards, starred
 * boards, a scrollable full list and full keyboard support. Rendered in a
 * portal so it is never clipped by the header or scrolling content.
 */
export function BoardSwitcher({
  boards,
  currentBoardId,
  recentBoardIds,
  onOpenBoard,
  onGoHome,
  buttonClassName = '',
}: BoardSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<PanelPosition | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  const currentBoard = currentBoardId
    ? (boards.find((board) => board.id === currentBoardId) ?? null)
    : null;
  const label = currentBoard ? currentBoard.title : 'Boards';

  const sortedBoards = useMemo(
    () => [...boards].sort((a, b) => a.title.localeCompare(b.title)),
    [boards],
  );

  const recentBoards = useMemo(() => {
    const byId = new Map(boards.map((board) => [board.id, board]));
    const seen = new Set<string>();
    const out: Board[] = [];
    for (const id of recentBoardIds) {
      if (seen.has(id)) continue;
      const board = byId.get(id);
      if (!board) continue;
      seen.add(id);
      out.push(board);
      if (out.length >= 8) break;
    }
    return out;
  }, [boards, recentBoardIds]);

  const starredBoards = useMemo(
    () => sortedBoards.filter((board) => board.starred),
    [sortedBoards],
  );

  const needle = query.trim().toLowerCase();
  const matches = useCallback(
    (board: Board) => {
      if (!needle) return true;
      return (
        board.title.toLowerCase().includes(needle) ||
        (board.description ?? '').toLowerCase().includes(needle)
      );
    },
    [needle],
  );

  const recentIds = new Set(recentBoards.map((board) => board.id));
  const starredNotRecent = starredBoards.filter((board) => !recentIds.has(board.id));
  const starredIds = new Set(starredNotRecent.map((board) => board.id));

  const visibleRecent = recentBoards.filter(matches);
  const visibleStarred = starredNotRecent.filter(matches);
  const visibleAll = sortedBoards.filter(
    (board) => !recentIds.has(board.id) && !starredIds.has(board.id) && matches(board),
  );
  const visibleBoards = [...visibleRecent, ...visibleStarred, ...visibleAll];
  const flatKey = visibleBoards.map((board) => board.id).join('|');

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const chooseBoard = useCallback(
    (boardId: string) => {
      setOpen(false);
      onOpenBoard(boardId);
    },
    [onOpenBoard],
  );

  const chooseAllBoards = useCallback(() => {
    setOpen(false);
    onGoHome();
  }, [onGoHome]);

  const updatePosition = useCallback(() => {
    const trigger = buttonRef.current;
    const panel = panelRef.current;
    if (!trigger || !panel) return;
    const triggerRect = trigger.getBoundingClientRect();
    const padding = 8;
    const width = Math.min(380, Math.max(260, window.innerWidth - padding * 2));
    const left = Math.max(
      padding,
      Math.min(triggerRect.left, window.innerWidth - width - padding),
    );
    let top = triggerRect.bottom + 6;
    const availableBelow = window.innerHeight - top - padding;
    if (availableBelow < 240 && triggerRect.top > window.innerHeight - triggerRect.bottom) {
      top = Math.max(padding, triggerRect.top - Math.min(460, triggerRect.top - padding) - 6);
    }
    const maxHeight = Math.max(200, Math.min(560, window.innerHeight - top - padding));
    setPosition((previous) =>
      previous &&
      previous.top === top &&
      previous.left === left &&
      previous.width === width &&
      previous.maxHeight === maxHeight
        ? previous
        : { top, left, width, maxHeight },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    const handleViewportChange = () => {
      const trigger = buttonRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      updatePosition();
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [close, open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    setQuery('');
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const currentIndex = visibleBoards.findIndex((board) => board.id === currentBoardId);
    setActiveIndex(currentIndex >= 0 ? currentIndex : 0);
    // Reset the keyboard cursor when the list changes with a new query or board set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, flatKey]);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('[data-active="true"]');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-board-switcher-footer]')) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (visibleBoards.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex((previous) => {
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        return (previous + direction + visibleBoards.length) % visibleBoards.length;
      });
    } else if (event.key === 'Home' || event.key === 'End') {
      if (visibleBoards.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(event.key === 'Home' ? 0 : visibleBoards.length - 1);
    } else if (event.key === 'Enter') {
      const board = visibleBoards[activeIndex] ?? visibleBoards[0];
      if (!board) return;
      event.preventDefault();
      event.stopPropagation();
      chooseBoard(board.id);
    }
  };

  const renderOption = (board: Board) => {
    const index = visibleBoards.findIndex((item) => item.id === board.id);
    const active = index === activeIndex;
    const current = board.id === currentBoardId;
    const descriptionId = `${baseId}-desc-${board.id}`;
    return (
      <button
        key={board.id}
        id={`${baseId}-option-${board.id}`}
        type="button"
        role="option"
        aria-label={board.title}
        aria-selected={active}
        aria-current={current ? 'true' : undefined}
        aria-describedby={board.description ? descriptionId : undefined}
        data-board-option={board.id}
        data-active={active ? 'true' : 'false'}
        data-current={current ? 'true' : 'false'}
        onMouseMove={() => {
          if (!active) setActiveIndex(index);
        }}
        onClick={() => chooseBoard(board.id)}
        className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
          current
            ? 'bg-ember-soft/70 ring-1 ring-ember-strong/30'
            : active
              ? 'bg-canvas'
              : 'hover:bg-canvas'
        }`}
      >
        <span
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl border ${
            current
              ? 'border-ember-strong/30 bg-surface text-ember-strong'
              : 'border-line bg-surface text-ink-soft'
          }`}
          aria-hidden="true"
        >
          <LayoutGrid size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 break-words text-left text-[13px] font-bold leading-snug text-ink">{board.title}</span>
            {board.starred ? (
              <Star
                size={12}
                className="shrink-0 text-ember-strong"
                fill="currentColor"
                aria-hidden="true"
              />
            ) : null}
          </span>
          {board.description ? (
            <span id={descriptionId} className="mt-0.5 block break-words text-left text-[11.5px] leading-snug text-muted">
              {board.description}
            </span>
          ) : null}
        </span>
        {current ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-bold uppercase tracking-[0.1em] text-ember-strong">
            <Check size={14} strokeWidth={3} aria-hidden="true" />
            Current
          </span>
        ) : null}
      </button>
    );
  };

  const renderSection = (title: string, items: Board[], testId: string) => {
    if (items.length === 0) return null;
    return (
      <div data-testid={testId} role="group" aria-label={title}>
        <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">
          {title}
        </div>
        <div className="space-y-0.5">{items.map(renderOption)}</div>
      </div>
    );
  };

  const listEmpty = visibleBoards.length === 0;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Switch board: ${label}`}
        title={currentBoard ? `Switch board from ${currentBoard.title}` : 'Switch board'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          if (open) {
            close(false);
          } else {
            setQuery('');
            setActiveIndex(0);
            setOpen(true);
          }
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={`inline-flex h-10 min-w-0 max-w-full items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-left text-[13px] font-bold text-ink transition hover:bg-canvas sm:h-9 ${buttonClassName}`}
      >
        <LayoutGrid size={14} aria-hidden="true" className="hidden shrink-0 text-ember-strong sm:block" />
        <span
          data-board-switcher-label
          data-allow-ellipsis
          title={label}
          className="line-clamp-2 min-w-0 flex-1 whitespace-normal break-words text-left leading-tight"
        >
          {label}
        </span>
        <ChevronDown size={14} aria-hidden="true" className="hidden shrink-0 text-muted sm:block" />
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Board switcher"
              data-testid="board-switcher-panel"
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={handlePanelKeyDown}
              className="anim-pop fixed z-[85] flex flex-col overflow-hidden rounded-2xl border border-ink/10 bg-surface shadow-[var(--shadow-lift)]"
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: position?.width ?? 340,
                maxHeight: position?.maxHeight ?? 560,
                visibility: position ? 'visible' : 'hidden',
              }}
            >
              <div className="flex flex-none items-center gap-2 border-b border-line px-3 py-2.5">
                <Search size={15} aria-hidden="true" className="shrink-0 text-muted" />
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search boards by name or description"
                  aria-label="Search boards"
                  aria-controls={listboxId}
                  aria-activedescendant={
                    visibleBoards[activeIndex]
                      ? `${baseId}-option-${visibleBoards[activeIndex].id}`
                      : undefined
                  }
                  autoComplete="off"
                  className="h-8 min-w-0 flex-1 bg-transparent text-[13px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-muted"
                />
                {query ? (
                  <button
                    type="button"
                    aria-label="Clear board search"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus({ preventScroll: true });
                    }}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
              </div>

              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label="Boards"
                className="kando-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5"
              >
                {listEmpty ? (
                  <div className="px-3 py-8 text-center">
                    <p className="text-[13px] font-bold text-ink">
                      {needle ? 'No boards match your search' : 'No boards yet'}
                    </p>
                    <p className="mt-1 text-[12px] leading-relaxed text-muted">
                      {needle
                        ? `Nothing matches “${query.trim()}”. Try a different title or description.`
                        : 'Create a board to see it here.'}
                    </p>
                  </div>
                ) : (
                  <>
                    {renderSection('Recent boards', visibleRecent, 'board-section-recent')}
                    {renderSection('Starred', visibleStarred, 'board-section-starred')}
                    {renderSection('All boards', visibleAll, 'board-section-all')}
                  </>
                )}
              </div>

              <div
                data-board-switcher-footer
                className="flex flex-none items-center justify-between gap-2 border-t border-line bg-canvas/50 px-3 py-2"
              >
                <button
                  type="button"
                  data-testid="board-switcher-all"
                  onClick={chooseAllBoards}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition hover:bg-canvas"
                >
                  <LayoutGrid size={13} aria-hidden="true" />
                  All boards
                </button>
                <span className="text-[11px] font-semibold text-muted">
                  {boards.length} {boards.length === 1 ? 'board' : 'boards'}
                </span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
