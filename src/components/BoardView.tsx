import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import {
  Activity,
  Archive,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  Columns3,
  Eye,
  GanttChart,
  Import,
  Info,
  LayoutDashboard,
  List as ListIcon,
  MoreHorizontal,
  Plus,
  Settings2,
  Share2,
  Star,
  X,
  Zap,
} from 'lucide-react';
import type {
  Board,
  BoardFilters,
  BoardList,
  BoardViewMode,
  Card,
  KandoState,
  ListSortKey,
} from '../types';
import { getBackground } from '../lib/backgrounds';
import {
  addCard,
  addList,
  archiveCard,
  archiveList,
  deleteCard,
  deleteList,
  duplicateCard,
  duplicateList,
  locateCard,
  moveCard,
  moveList,
  renameBoard,
  renameList,
  restoreCard,
  restoreList,
  setBoardView,
  setListColor,
  shiftCard,
  toggleBoardStar,
  toggleCardComplete,
  updateCard,
  type MoveDirection,
} from '../lib/boardState';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import { clearFilters, hasActiveFilters, matchesFilters } from '../lib/filters';
import { LIST_SORT_LABELS } from '../lib/listSort';
import { getBlockingTargets } from '../lib/links';
import {
  bulkAddLabel,
  bulkArchiveCards,
  bulkAssign,
  bulkDeleteCards,
  bulkMoveCards,
  bulkSetPriority,
  createCardFromTemplate,
  deleteSavedFilter,
  saveBoardFilter,
  saveCardAsTemplate,
  setListCollapsed,
  setListDescription,
  setListDone,
  setListWipLimit,
  sortList,
} from '../lib/pro';
import { getArchivedCards, getArchivedLists } from '../lib/views';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { AutomationPanel } from './AutomationPanel';
import { BoardArchiveView } from './BoardArchiveView';
import { BoardArt, EmptyBoardIllustration } from './Brand';
import { BoardCalendarView } from './BoardCalendarView';
import { BoardDashboardView } from './BoardDashboardView';
import { BoardListView } from './BoardListView';
import { BoardTimelineView } from './BoardTimelineView';
import { CardModal } from './CardModal';
import { CardOverlayPreview } from './CardItem';
import { EditableTitle } from './EditableTitle';
import { FilterBar } from './FilterBar';
import { ListColumn, ListOverlayPreview } from './ListColumn';
import { MemberAvatar } from './MemberAvatar';
import { ConfirmDialog, Modal } from './Modal';
import { MobileSheet } from './MobileSheet';

type ActiveDrag =
  | { type: 'card'; id: string; width: number }
  | { type: 'list'; id: string; width: number };

interface BoardViewProps {
  board: Board;
  displayName: string;
  now: Date;
  filters: BoardFilters;
  onFiltersChange: (filters: BoardFilters) => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
  focusRequest: { cardId: string; nonce: number } | null;
  onOpenBoardSettings: () => void;
  onOpenTrelloImport: () => void;
  onOpenMoveCard: (cardId: string) => void;
  onOpenCopyCard: (cardId: string) => void;
  onCopyCardLink: (cardId: string) => void;
  onShareBoard: () => void;
  onOpenQuickCapture: (options?: { dueDate?: string }) => void;
  filterFocusRequest: { nonce: number } | null;
  onFilterFocusRequestConsumed: () => void;
  composerRequest: { listId: string; nonce: number } | null;
  addListRequest: { nonce: number } | null;
  onComposerRequestConsumed: () => void;
  onAddListRequestConsumed: () => void;
  onFocusList: (listId: string) => void;
  openCardRequest: { cardId: string; nonce: number } | null;
  onOpenCardRequestConsumed: () => void;
  automationRequest: { nonce: number } | null;
  onAutomationRequestConsumed: () => void;
  readOnly: boolean;
  readOnlyName: string | null;
  viewerKey: string;
  teamMode?: boolean;
  canUseFeature?: (feature: string) => boolean;
  canUndo?: boolean;
  onUndo?: () => void;
}

const VIEW_TABS: Array<{
  id: BoardViewMode;
  label: string;
  icon: typeof Columns3;
  ariaLabel?: string;
}> = [
  { id: 'board', label: 'Board', icon: Columns3 },
  { id: 'list', label: 'List', icon: ListIcon },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  // Avoid the words "board view" so accessible-name lookups stay unique.
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, ariaLabel: 'Dashboard' },
  { id: 'timeline', label: 'Timeline', icon: GanttChart },
  { id: 'archive', label: 'Archive', icon: Archive },
];

const VISIBILITY_LABELS: Record<Board['visibility'], string> = {
  private: 'Private',
  workspace: 'Workspace',
  public: 'Public link',
};

function activatorClientY(activator: DragStartEvent['activatorEvent']): number | null {
  if ('clientY' in activator && typeof (activator as MouseEvent).clientY === 'number') {
    return (activator as MouseEvent).clientY;
  }
  const touch = activator as TouchEvent;
  const point = touch.touches?.[0] ?? touch.changedTouches?.[0];
  return point ? point.clientY : null;
}

/**
 * Turns a drop on a card or a list into a final list id and card index.
 * Runs inside the state updater at drop time, so it uses the latest board.
 */
function resolveCardDrop(
  board: Board,
  activeCardId: string,
  overType: string | undefined,
  overId: string,
  overData: Record<string, unknown> | undefined,
  overRect: { top: number; height: number } | null,
  pointerY: number | null,
  deltaY: number,
): { listId: string; index: number } | null {
  const activeLocation = locateCard(board, activeCardId);
  if (!activeLocation || activeLocation.card.archived) return null;

  if (overType === 'card') {
    if (overId === activeCardId) return null;
    const overLocation = locateCard(board, overId);
    if (!overLocation || overLocation.card.archived) return null;
    const targetList = overLocation.list;
    const targetVisible = targetList.cards.filter((card) => !card.archived);
    const sameList = targetList.id === activeLocation.list.id;
    const withoutActive = sameList
      ? targetVisible.filter((card) => card.id !== activeCardId)
      : targetVisible;
    const overIndex = withoutActive.findIndex((card) => card.id === overId);
    if (overIndex < 0) return null;
    const placeAfter =
      pointerY !== null && overRect
        ? pointerY > overRect.top + overRect.height / 2
        : deltaY > 0;
    return {
      listId: targetList.id,
      index: Math.max(0, Math.min(overIndex + (placeAfter ? 1 : 0), withoutActive.length)),
    };
  }

  if (overType === 'list') {
    const targetListId = (overData?.listId as string | undefined) ?? overId;
    const targetList = board.lists.find((list) => list.id === targetListId && !list.archived);
    if (!targetList) return null;
    const targetVisible = targetList.cards.filter((card) => !card.archived);
    const sameList = targetList.id === activeLocation.list.id;
    const withoutActive = sameList
      ? targetVisible.filter((card) => card.id !== activeCardId)
      : targetVisible;
    if (pointerY === null) {
      return { listId: targetList.id, index: withoutActive.length };
    }
    // A list-only hit means the pointer is in padding or a gap between cards.
    // Place the card after the last visible card whose center is above it.
    const section =
      typeof document === 'undefined'
        ? null
        : document.querySelector<HTMLElement>(`[data-list-id="${targetList.id}"]`);
    if (!section) return { listId: targetList.id, index: withoutActive.length };
    let index = 0;
    for (let cardIndex = 0; cardIndex < withoutActive.length; cardIndex += 1) {
      const card = withoutActive[cardIndex];
      const node = section.querySelector<HTMLElement>(`[data-card-id="${card.id}"]`);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (rect.height > 0 && rect.top + rect.height / 2 < pointerY) index = cardIndex + 1;
    }
    return { listId: targetList.id, index };
  }

  return null;
}

function BoardActivityDialog({
  board,
  now,
  onClose,
}: {
  board: Board;
  now: Date;
  onClose: () => void;
}) {
  const entries = [...board.activity].reverse();
  return (
    <Modal
      onClose={onClose}
      labelledBy="board-activity-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[560px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[88dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Activity size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                {board.title}
              </p>
              <h2
                id="board-activity-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Board activity
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close board activity"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          {entries.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-6 text-center text-sm text-muted">
              No activity on this board yet.
            </p>
          ) : (
            <ol className="space-y-3" aria-label="Board activity entries">
              {entries.map((entry) => (
                <li key={entry.id} className="flex gap-2.5">
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ember-strong/70"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-[12.5px] leading-snug text-ink-soft">
                      <span className="font-bold text-ink">{entry.author}</span> {entry.message}
                    </p>
                    <time
                      dateTime={entry.createdAt}
                      title={formatFullTimestamp(entry.createdAt)}
                      className="mt-0.5 block text-[10.5px] font-semibold text-muted"
                    >
                      {formatTimestamp(entry.createdAt, now)}
                    </time>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        <div className="flex flex-none items-center justify-end border-t border-line/80 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface AddListComposerProps {
  onAddList: (title: string) => void;
  request: { nonce: number } | null;
}

function AddListComposer({ onAddList, request }: AddListComposerProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const handledRequestRef = useRef<number | null>(null);

  useEffect(() => {
    if (request && handledRequestRef.current !== request.nonce) {
      handledRequestRef.current = request.nonce;
      setOpen(true);
    }
  }, [request]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, request]);

  const submit = () => {
    const value = title.trim();
    if (!value) return;
    onAddList(value);
    setTitle('');
    setOpen(false);
  };

  return (
    <div className="w-[min(304px,calc(100vw-3rem))] shrink-0">
      {open ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="rounded-[22px] border border-line bg-surface/95 p-3 shadow-card backdrop-blur-md"
        >
          <label htmlFor="new-list-title" className="sr-only">
            New list title
          </label>
          <input
            id="new-list-title"
            ref={inputRef}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={60}
            placeholder="List title…"
            autoComplete="off"
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                setTitle('');
              }
            }}
            className="h-11 w-full rounded-xl border border-line bg-paper px-3.5 text-[13.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
          />
          <div className="mt-2 flex items-center gap-1.5">
            <button
              type="submit"
              disabled={!title.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
            >
              <Plus size={14} aria-hidden="true" />
              Add list
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setTitle('');
              }}
              aria-label="Close add list form"
              className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Add a list"
          className="flex h-12 w-full items-center gap-2.5 rounded-[20px] border border-line bg-surface/85 px-4 text-[13.5px] font-bold text-ink shadow-card backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-paper" aria-hidden="true">
            <Plus size={15} />
          </span>
          Add another list
        </button>
      )}
    </div>
  );
}

function EmptyBoardState({ onAddList }: { onAddList: (title: string) => void }) {
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    onAddList(value);
    setTitle('');
    inputRef.current?.focus();
  };

  return (
    <div className="w-full max-w-[540px] rounded-[30px] border border-line bg-surface/95 px-5 py-8 text-center shadow-lift backdrop-blur-xl sm:px-10 sm:py-10">
      <EmptyBoardIllustration className="mx-auto w-full max-w-[300px]" />
      <h2 className="mt-4 font-display text-[30px] font-semibold leading-tight tracking-[-0.025em] text-ink sm:text-[34px]">
        Give this board a shape.
      </h2>
      <p className="mx-auto mt-2 max-w-[400px] text-sm leading-relaxed text-ink-soft">
        Lists are the lanes of your board. Start with “To do” and “In progress”, or name them
        around the way your work moves.
      </p>
      <form onSubmit={submit} className="mx-auto mt-6 flex max-w-[430px] flex-col gap-2 sm:flex-row">
        <label htmlFor="first-list-title" className="sr-only">
          First list title
        </label>
        <input
          id="first-list-title"
          ref={inputRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={60}
          placeholder="e.g. To do"
          autoComplete="off"
          className="h-12 min-w-0 flex-1 rounded-full border border-line bg-paper px-4 text-[14px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
        >
          <Plus size={17} aria-hidden="true" />
          Add first list
        </button>
      </form>
    </div>
  );
}

export function BoardView({
  board,
  displayName,
  now,
  filters,
  onFiltersChange,
  onChange,
  focusRequest,
  onOpenBoardSettings,
  onOpenTrelloImport,
  onOpenMoveCard,
  onOpenCopyCard,
  onCopyCardLink,
  onShareBoard,
  onOpenQuickCapture,
  filterFocusRequest,
  onFilterFocusRequestConsumed,
  composerRequest,
  addListRequest,
  onComposerRequestConsumed,
  onAddListRequestConsumed,
  onFocusList,
  openCardRequest,
  onOpenCardRequestConsumed,
  automationRequest,
  onAutomationRequestConsumed,
  readOnly,
  readOnlyName,
  viewerKey,
  teamMode = false,
  canUseFeature = () => true,
  canUndo = false,
  onUndo,
}: BoardViewProps) {
  const background = getBackground(board.background);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [highlightCardId, setHighlightCardId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [mobileViewOpen, setMobileViewOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mobileListId, setMobileListId] = useState<string | null>(null);
  const [pendingMoveWarning, setPendingMoveWarning] = useState<{
    title: string;
    targets: string[];
    apply: () => void;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const listCountRef = useRef(board.lists.length);
  const highlightTimerRef = useRef<number | null>(null);
  const dragBlockedRef = useRef(false);
  const dragStartYRef = useRef<number | null>(null);

  const activeLists = useMemo(
    () =>
      board.lists
        .filter((list) => !list.archived)
        .map((list) => ({ ...list, cards: list.cards.filter((card) => !card.archived) })),
    [board.lists],
  );
  const filtered = hasActiveFilters(filters);
  const displayLists = useMemo<BoardList[]>(() => {
    if (!filtered) return activeLists;
    return activeLists.map((list) => ({
      ...list,
      cards: list.cards.filter((card) => matchesFilters(card, board, filters, now)),
    }));
  }, [activeLists, board, filtered, filters, now]);
  const visibleCardCount = useMemo(
    () => displayLists.reduce((total, list) => total + list.cards.length, 0),
    [displayLists],
  );
  const activeSorts = activeLists.map((list) => list.sort ?? null);
  const commonSort =
    activeSorts.length === 0
      ? ''
      : activeSorts.every((value) => value === activeSorts[0])
        ? (activeSorts[0] ?? '')
        : 'mixed';

  const handleSortChange = (value: string) => {
    if (value === 'mixed') return;
    const key = (value || null) as ListSortKey | null;
    const targets = activeLists.map((list) => list.id);
    onChange((state) => {
      let next = state;
      for (const listId of targets) next = sortList(next, board.id, listId, key);
      return next;
    }, key ? `Sort board by ${LIST_SORT_LABELS[key]}` : 'Clear board sort');
  };

  useEffect(() => {
    if (activeLists.length === 0) {
      if (mobileListId !== null) setMobileListId(null);
      return;
    }
    if (!mobileListId || !activeLists.some((list) => list.id === mobileListId)) {
      setMobileListId(activeLists[0].id);
    }
  }, [activeLists, mobileListId]);

  useEffect(() => {
    if (composerRequest) setMobileListId(composerRequest.listId);
  }, [composerRequest]);
  const archivedCount = useMemo(
    () => getArchivedCards(board).length + getArchivedLists(board).length,
    [board],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const activeType = args.active.data.current?.type;
    const allowed = args.droppableContainers.filter((container) => {
      const type = container.data.current?.type;
      if (activeType === 'list') return type === 'list';
      if (activeType === 'card') return type === 'card' || type === 'list';
      return true;
    });

    const pointerCollisions = pointerWithin({ ...args, droppableContainers: allowed });
    if (pointerCollisions.length > 0) {
      if (activeType === 'card') {
        const cardHit = pointerCollisions.find(
          (collision) => collision.data?.droppableContainer.data.current?.type === 'card',
        );
        if (cardHit) return [cardHit];
        const listHit = pointerCollisions.find(
          (collision) => collision.data?.droppableContainer.data.current?.type === 'list',
        );
        if (listHit) return [listHit];
      }
      return [pointerCollisions[0]];
    }
    return closestCorners({ ...args, droppableContainers: allowed });
  }, []);

  // When a new list is added, bring the end of the board into view.
  useEffect(() => {
    if (board.lists.length > listCountRef.current) {
      const scroller = scrollRef.current;
      if (scroller) {
        window.requestAnimationFrame(() => {
          scroller.scrollTo({ left: scroller.scrollWidth, behavior: 'smooth' });
        });
      }
    }
    listCountRef.current = board.lists.length;
  }, [board.lists.length]);

  // Open a card chosen from the inbox digest or My cards.
  useEffect(() => {
    if (!openCardRequest) return;
    setOpenCardId(openCardRequest.cardId);
    onOpenCardRequestConsumed();
  }, [openCardRequest, onOpenCardRequestConsumed]);

  // Open the Automation panel from the command palette.
  useEffect(() => {
    if (!automationRequest) return;
    setAutomationOpen(true);
    onAutomationRequestConsumed();
  }, [automationRequest, onAutomationRequestConsumed]);

  // Focus the filter text box from the F shortcut, opening the filter panel first.
  useEffect(() => {
    if (!filterFocusRequest) return;
    setFiltersOpen(true);
    const frame = window.requestAnimationFrame(() => {
      const input = document.getElementById('board-filter-text') as HTMLInputElement | null;
      if (input) {
        input.scrollIntoView({ block: 'nearest' });
        input.focus();
        input.select();
      }
    });
    onFilterFocusRequestConsumed();
    return () => window.cancelAnimationFrame(frame);
  }, [filterFocusRequest, onFilterFocusRequestConsumed]);

  // One-shot composer requests are consumed after children have seen them, so
  // remounting the board canvas later does not reopen an old composer.
  useEffect(() => {
    if (composerRequest) onComposerRequestConsumed();
  }, [composerRequest, onComposerRequestConsumed]);
  useEffect(() => {
    if (addListRequest) onAddListRequestConsumed();
  }, [addListRequest, onAddListRequestConsumed]);

  // Jump to a card chosen from search and pulse it briefly.
  useEffect(() => {
    if (!focusRequest) return;
    const { cardId } = focusRequest;
    setHighlightCardId(cardId);
    const frame = window.requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`);
      node?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
    });
    if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightCardId((current) => (current === cardId ? null : current));
      highlightTimerRef.current = null;
    }, 2400);
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    },
    [],
  );

  const handleAddList = (title: string) => {
    onChange((state) => addList(state, board.id, title), `Add list “${title}”`);
  };

  const handleOpenCard = useCallback((cardId: string) => {
    setOpenCardId(cardId);
  }, []);

  const handleCloseCard = useCallback(() => setOpenCardId(null), []);

  const handleRenameCard = (cardId: string, title: string) => {
    onChange((state) => updateCard(state, board.id, cardId, { title }), 'Rename card');
  };

  const toggleSelect = useCallback((cardId: string) => {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback((cardIds: string[]) => {
    setSelectedIds((previous) => {
      const all = cardIds.length > 0 && cardIds.every((id) => previous.has(id));
      return all ? new Set() : new Set(cardIds);
    });
  }, []);

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  const guardMove = (cardId: string, apply: () => void) => {
    const targets = getBlockingTargets(board, cardId).map((card) => card.title);
    if (targets.length === 0) {
      apply();
      return;
    }
    const card = locateCard(board, cardId)?.card;
    setPendingMoveWarning({ title: card?.title ?? 'This card', targets, apply });
  };

  const handleShiftCard = (cardId: string, direction: MoveDirection) => {
    if (direction === 'up' || direction === 'down') {
      guardMove(cardId, () =>
        onChange((state) => shiftCard(state, board.id, cardId, direction), `Move card ${direction}`),
      );
      return;
    }
    guardMove(cardId, () =>
      onChange((state) => {
        const currentBoard = state.boards.find((item) => item.id === board.id);
        if (!currentBoard) return state;
        const location = locateCard(currentBoard, cardId);
        if (!location) return state;
        const active = currentBoard.lists.filter((list) => !list.archived);
        const index = active.findIndex((list) => list.id === location.list.id);
        const target = active[direction === 'left' ? index - 1 : index + 1];
        if (!target) return state;
        return moveCard(state, board.id, cardId, target.id, target.cards.length);
      }, `Move card ${direction}`),
    );
  };

  const handleShiftList = (listId: string, direction: MoveDirection) => {
    if (direction !== 'left' && direction !== 'right') return;
    onChange((state) => {
      const currentBoard = state.boards.find((item) => item.id === board.id);
      if (!currentBoard) return state;
      const active = currentBoard.lists.filter((list) => !list.archived);
      const index = active.findIndex((list) => list.id === listId);
      const target = active[direction === 'left' ? index - 1 : index + 1];
      if (!target) return state;
      const targetFullIndex = currentBoard.lists.findIndex((list) => list.id === target.id);
      return moveList(state, board.id, listId, targetFullIndex);
    }, `Move list ${direction}`);
  };

  const handleDragStart = (event: DragStartEvent) => {
    if (readOnly) return;
    const type = event.active.data.current?.type;
    const width = event.active.rect.current.initial?.width ?? 0;
    dragStartYRef.current = activatorClientY(event.activatorEvent);
    if (type === 'card') {
      const id = event.active.id as string;
      dragBlockedRef.current = getBlockingTargets(board, id).length > 0;
      setActiveDrag({ type: 'card', id, width });
    } else if (type === 'list') {
      dragBlockedRef.current = false;
      setActiveDrag({ type: 'list', id: event.active.id as string, width });
    }
  };

  // Both cards and lists preview their new spot while dragging, then finishDrag
  // applies the final move in one state update against the latest board. Live
  // moves during drag can disagree with the drop or be overwritten by a sync.
  const finishDrag = (event: DragEndEvent) => {
    const wasBlocked = dragBlockedRef.current;
    const startY = dragStartYRef.current;
    const pointerY = startY === null ? null : startY + event.delta.y;
    dragBlockedRef.current = false;
    dragStartYRef.current = null;
    setActiveDrag(null);
    const activeType = event.active.data.current?.type;
    const over = event.over;

    if (activeType === 'list') {
      if (!over || over.data.current?.type !== 'list') return;
      const listId = event.active.id as string;
      const overListId = over.id as string;
      if (listId === overListId) return;
      onChange((state) => {
        const currentBoard = state.boards.find((item) => item.id === board.id);
        if (!currentBoard) return state;
        const from = currentBoard.lists.findIndex((list) => list.id === listId);
        const to = currentBoard.lists.findIndex((list) => list.id === overListId);
        if (from < 0 || to < 0 || from === to) return state;
        return moveList(state, board.id, listId, to);
      }, 'Reorder lists');
      return;
    }

    if (activeType !== 'card') return;
    const cardId = event.active.id as string;
    if (!over) return;
    const overType = over.data.current?.type as string | undefined;
    const overId = over.id as string;
    const overData = over.data.current as Record<string, unknown> | undefined;
    const overRect = over.rect ? { top: over.rect.top, height: over.rect.height } : null;

    if (wasBlocked) {
      const drop = resolveCardDrop(board, cardId, overType, overId, overData, overRect, pointerY, event.delta.y);
      if (!drop) return;
      const card = locateCard(board, cardId)?.card;
      const targets = getBlockingTargets(board, cardId).map((item) => item.title);
      setPendingMoveWarning({
        title: card?.title ?? 'This card',
        targets,
        apply: () =>
          onChange(
            (state) => moveCard(state, board.id, cardId, drop.listId, drop.index, displayName),
            'Move card',
          ),
      });
      return;
    }

    const targetListTitle =
      overType === 'card'
        ? (locateCard(board, overId)?.list.title ?? null)
        : overType === 'list'
          ? (board.lists.find(
              (list) => list.id === ((overData?.listId as string | undefined) ?? overId),
            )?.title ?? null)
          : null;
    const moveLabel = targetListTitle ? `Moved to ${targetListTitle}` : 'Move card';
    onChange((state) => {
      const currentBoard = state.boards.find((item) => item.id === board.id);
      if (!currentBoard) return state;
      const drop = resolveCardDrop(
        currentBoard,
        cardId,
        overType,
        overId,
        overData,
        overRect,
        pointerY,
        event.delta.y,
      );
      if (!drop) return state;
      return moveCard(state, board.id, cardId, drop.listId, drop.index, displayName);
    }, moveLabel);
  };

  const cancelDrag = () => {
    dragBlockedRef.current = false;
    dragStartYRef.current = null;
    setActiveDrag(null);
  };

  let activeCard: Card | null = null;
  let activeList: BoardList | null = null;
  if (activeDrag?.type === 'card') {
    for (const list of board.lists) {
      const found = list.cards.find((card) => card.id === activeDrag.id);
      if (found) {
        activeCard = found;
        break;
      }
    }
  } else if (activeDrag?.type === 'list') {
    activeList = board.lists.find((list) => list.id === activeDrag.id) ?? null;
  }

  const openLocation = openCardId ? locateCard(board, openCardId) : null;
  const selectedCardIds = Array.from(selectedIds);
  const selectedCount = selectedCardIds.length;

  const boardMenuActions: MenuAction[] = [
    ...(!readOnly && board.view === 'board'
      ? [
          {
            label: selectMode ? 'Done selecting' : 'Select cards',
            icon: <CheckSquare size={15} />,
            onSelect: () => setSelectMode((value) => !value),
          },
        ]
      : []),
    {
      label: 'Share board',
      icon: <Share2 size={15} />,
      onSelect: onShareBoard,
    },
    {
      label: board.starred ? 'Unstar board' : 'Star board',
      icon: <Star size={15} fill={board.starred ? 'currentColor' : 'none'} />,
      onSelect: () =>
        onChange(
          (state) => toggleBoardStar(state, board.id),
          board.starred ? 'Unstar board' : 'Star board',
        ),
    },
    {
      label: 'Board activity',
      icon: <Activity size={15} />,
      onSelect: () => setActivityOpen(true),
    },
    {
      label: 'Board info',
      icon: <Info size={15} />,
      onSelect: () => setInfoOpen(true),
    },
    {
      label: 'Automation',
      icon: <Zap size={15} />,
      onSelect: () => setAutomationOpen(true),
    },
    {
      label: 'Import from Trello',
      icon: <Import size={15} />,
      separatorBefore: true,
      onSelect: onOpenTrelloImport,
    },
    ...(readOnly
      ? []
      : [
          {
            label: 'Board settings',
            icon: <Settings2 size={15} />,
            separatorBefore: true,
            onSelect: onOpenBoardSettings,
          },
        ]),
  ];

  const bulkLabelActions: MenuAction[] =
    board.labels.length === 0
      ? [{ label: 'No labels yet', disabled: true, onSelect: () => undefined }]
      : board.labels.map((label) => ({
          label: label.name,
          onSelect: () => {
            onChange(
              (state) => bulkAddLabel(state, board.id, selectedCardIds, label.id, displayName),
              `Add label ${label.name} to ${selectedCount} cards`,
            );
          },
        }));

  const bulkAssignActions: MenuAction[] =
    board.members.length === 0
      ? [{ label: 'No members yet', disabled: true, onSelect: () => undefined }]
      : board.members.map((member) => ({
          label: member.name,
          onSelect: () => {
            onChange(
              (state) => bulkAssign(state, board.id, selectedCardIds, member.id, displayName),
              `Assign ${member.name} to ${selectedCount} cards`,
            );
          },
        }));

  const renderBoardCanvas = () => {
    if (activeLists.length === 0) {
      return (
        <div className="kando-scroll relative flex h-full items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
          {readOnly ? (
            <div className="w-full max-w-[460px] rounded-[28px] border border-line bg-surface/95 px-6 py-10 text-center shadow-card">
              <h2 className="font-display text-[28px] font-semibold tracking-[-0.02em] text-ink">
                This board has no lists yet.
              </h2>
              <p className="mt-2 text-sm text-muted">
                You are viewing as {readOnlyName ?? 'an observer'}, so lists can only be added by an
                editor.
              </p>
            </div>
          ) : (
            <EmptyBoardState onAddList={handleAddList} />
          )}
        </div>
      );
    }
    return (
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragEnd={finishDrag}
        onDragCancel={cancelDrag}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {displayLists.length > 0 ? (
            <div
              data-testid="mobile-list-tabs"
              className="kando-chip-row flex flex-none items-center gap-1.5 overflow-x-auto border-b border-line/70 bg-surface/90 px-4 py-1.5 sm:hidden"
            >
              {displayLists.map((list) => {
                const selected = mobileListId === list.id;
                return (
                  <button
                    key={list.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Show list ${list.title}`}
                    onClick={() => setMobileListId(list.id)}
                    className={`inline-flex min-h-11 max-w-[260px] shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1 text-[13px] font-bold transition ${
                      selected
                        ? 'bg-ink text-paper shadow-sm'
                        : 'border border-line bg-surface text-ink-soft'
                    }`}
                  >
                    <span className="min-w-0 whitespace-normal break-words text-left leading-tight">{list.title}</span>
                    <span
                      className={`rounded-full px-1.5 text-[12px] leading-5 ${
                        selected ? 'bg-paper/20 text-paper' : 'bg-ink/[0.08] text-ink-soft'
                      }`}
                    >
                      {list.cards.length}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {filtered && visibleCardCount === 0 ? (
            <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface/95 px-4 py-3 text-xs font-semibold text-ink-soft shadow-card sm:mx-6 lg:mx-8 2xl:mx-12">
              <span>No cards match these filters.</span>
              <button
                type="button"
                onClick={() => onFiltersChange(clearFilters())}
                className="font-bold text-ember-strong underline-offset-2 hover:underline"
              >
                Clear filters
              </button>
            </div>
          ) : null}
          <div
            ref={scrollRef}
            className="board-scroll relative flex h-full min-h-0 flex-1 items-start gap-4 overflow-x-auto overflow-y-hidden px-4 pb-24 pt-5 sm:gap-5 sm:px-6 md:pb-5 lg:px-8 2xl:px-12"
          >
            <SortableContext
              items={displayLists.map((list) => list.id)}
              strategy={horizontalListSortingStrategy}
            >
              {displayLists.map((list, index) => (
                <ListColumn
                  key={list.id}
                  list={list}
                  board={board}
                  listIndex={index}
                  totalLists={displayLists.length}
                  className={list.id === mobileListId ? '' : 'mobile-list-hidden'}
                  highlightedCardId={highlightCardId}
                  readOnly={readOnly}
                  canUndo={canUndo}
                  onUndo={onUndo}
                  selectedIds={selectedIds}
                  selectMode={selectMode}
                  onToggleSelect={toggleSelect}
                  onOpenCard={handleOpenCard}
                  onRenameList={(listId, title) =>
                    onChange((state) => renameList(state, board.id, listId, title), 'Rename list')
                  }
                  onDeleteList={(listId) =>
                    onChange((state) => deleteList(state, board.id, listId), 'Delete list')
                  }
                  onDuplicateList={(listId) =>
                    onChange((state) => duplicateList(state, board.id, listId, displayName), 'Duplicate list')
                  }
                  onArchiveList={(listId) =>
                    onChange((state) => archiveList(state, board.id, listId, displayName), 'Archive list')
                  }
                  onShiftList={handleShiftList}
                  onAddCard={(listId, title) =>
                    onChange((state) => addCard(state, board.id, listId, title, undefined, displayName), `Add card “${title}”`)
                  }
                  onAddCardFromTemplate={(listId, templateId) =>
                    onChange(
                      (state) => createCardFromTemplate(state, board.id, listId, templateId, displayName),
                      'Add card from template',
                    )
                  }
                  onRenameCard={handleRenameCard}
                  onDeleteCard={(cardId) =>
                    onChange((state) => deleteCard(state, board.id, cardId), 'Delete card')
                  }
                  onDuplicateCard={(cardId) =>
                    onChange((state) => duplicateCard(state, board.id, cardId, displayName), 'Duplicate card')
                  }
                  onSaveCardAsTemplate={(cardId) =>
                    onChange(
                      (state) => saveCardAsTemplate(state, board.id, cardId, undefined, displayName),
                      'Save card as template',
                    )
                  }
                  onOpenCopyCard={onOpenCopyCard}
                  onCopyCardLink={onCopyCardLink}
                  onToggleComplete={(cardId) =>
                    onChange(
                      (state) => toggleCardComplete(state, board.id, cardId, displayName),
                      'Move card',
                    )
                  }
                  onSetListColor={(listId, color) =>
                    onChange(
                      (state) => setListColor(state, board.id, listId, color),
                      color ? 'Set list color' : 'Clear list color',
                    )
                  }
                  onMoveCard={(cardId) => {
                    setOpenCardId(null);
                    onOpenMoveCard(cardId);
                  }}
                  onArchiveCard={(cardId) =>
                    onChange((state) => archiveCard(state, board.id, cardId, displayName), 'Archive card')
                  }
                  onShiftCard={handleShiftCard}
                  onSetListDescription={(listId, description) =>
                    onChange(
                      (state) => setListDescription(state, board.id, listId, description),
                      'Edit list description',
                    )
                  }
                  onSetListWipLimit={(listId, limit) =>
                    onChange(
                      (state) => setListWipLimit(state, board.id, listId, limit),
                      limit === null ? 'Clear WIP limit' : 'Set WIP limit',
                    )
                  }
                  onToggleCollapsed={(listId) => {
                    const target = board.lists.find((item) => item.id === listId);
                    if (!target) return;
                    onChange(
                      (state) => setListCollapsed(state, board.id, listId, !target.collapsed),
                      target.collapsed ? 'Expand list' : 'Collapse list',
                    );
                  }}
                  onSetListDone={(listId, isDoneList) =>
                    onChange(
                      (state) => setListDone(state, board.id, listId, isDoneList, displayName),
                      isDoneList ? 'Mark Done list' : 'Unmark Done list',
                    )
                  }
                  onSortList={(listId, key) =>
                    onChange(
                      (state) => sortList(state, board.id, listId, key),
                      key ? `Sort list by ${LIST_SORT_LABELS[key]}` : 'Clear list sort',
                    )
                  }
                  composerRequest={
                    composerRequest && composerRequest.listId === list.id ? composerRequest : null
                  }
                  onFocusList={(listId) => {
                    setMobileListId(listId);
                    onFocusList(listId);
                  }}
                />
              ))}
              {!readOnly ? <AddListComposer onAddList={handleAddList} request={addListRequest} /> : null}
            </SortableContext>
          </div>
        </div>

        <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
          {activeDrag?.type === 'card' && activeCard ? (
            <div style={{ width: activeDrag.width || undefined }}>
              <CardOverlayPreview card={activeCard} board={board} />
            </div>
          ) : activeDrag?.type === 'list' && activeList ? (
            <div style={{ width: activeDrag.width || undefined }}>
              <ListOverlayPreview list={activeList} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    );
  };

  return (
    <>
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
        {/* Board pane heading: the single editable board title lives here. */}
        <div className="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line/70 bg-paper px-4 pb-1.5 pt-2 sm:px-6 lg:px-8 2xl:px-12">
          <div className="flex min-w-0 flex-1 basis-52 items-center gap-2">
            <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-canvas px-2 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
              <Columns3 size={12} aria-hidden="true" />
              Board
            </span>
            <EditableTitle
              as="h1"
              value={board.title}
              onSave={(title) =>
                onChange((state) => renameBoard(state, board.id, title), 'Rename board')
              }
              ariaLabel={`board title: ${board.title}`}
              maxLength={80}
              tooltip={`${board.title} — double-click to rename`}
              className="min-w-0 flex-1 font-display text-[21px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              viewClassName="block whitespace-normal break-words"
            />
          </div>

          <div className="hidden min-w-0 flex-wrap items-center gap-1 xl:flex">
            {board.members.length > 0 ? (
              <div
                className="mr-1 flex items-center -space-x-1.5"
                aria-label={`Board members: ${board.members.map((member) => member.name).join(', ')}`}
              >
                {board.members.slice(0, 4).map((member) => (
                  <MemberAvatar key={member.id} member={member} size="sm" />
                ))}
                {board.members.length > 4 ? (
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-ink/[0.08] text-[9.5px] font-bold text-ink-soft ring-2 ring-surface">
                    +{board.members.length - 4}
                  </span>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              onClick={onShareBoard}
              aria-label="Share board"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-[13px] font-bold text-ink shadow-sm transition hover:bg-canvas"
            >
              <Share2 size={15} aria-hidden="true" />
              Share
            </button>
            {!readOnly && board.view === 'board' ? (
              <button
                type="button"
                aria-pressed={selectMode}
                aria-label="Select mode"
                title={selectMode ? 'Done selecting' : 'Select cards'}
                onClick={() => setSelectMode((value) => !value)}
                className={`grid h-9 w-9 place-items-center rounded-full border transition ${
                  selectMode
                    ? 'border-ink bg-ink text-paper'
                    : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink'
                }`}
              >
                <CheckSquare size={16} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Board info"
              title="Board info"
              aria-expanded={infoOpen}
              onClick={() => setInfoOpen((value) => !value)}
              className={`grid h-9 w-9 place-items-center rounded-full border transition ${
                infoOpen
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink'
              }`}
            >
              <Info size={16} aria-hidden="true" />
            </button>
            {!readOnly ? (
              <button
                type="button"
                onClick={onOpenBoardSettings}
                aria-label="Board settings"
                title="Board settings"
                className="grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink"
              >
                <Settings2 size={16} aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              aria-label={board.starred ? 'Unstar board' : 'Star board'}
              aria-pressed={board.starred}
              title={board.starred ? 'Unstar board' : 'Star board'}
              onClick={() =>
                onChange(
                  (state) => toggleBoardStar(state, board.id),
                  board.starred ? 'Unstar board' : 'Star board',
                )
              }
              className={`grid h-9 w-9 place-items-center rounded-full border transition ${
                board.starred
                  ? 'border-[#E8C784] bg-[#FBF0D2] text-[#71500A]'
                  : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink'
              }`}
            >
              <Star size={16} fill={board.starred ? 'currentColor' : 'none'} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* One toolbar: view tabs and compact Filter/Sort controls sit together. */}
        <div className="relative z-20 flex flex-none flex-wrap items-center gap-2 border-b border-line/80 bg-paper px-4 py-1.5 sm:flex-nowrap sm:px-6 lg:px-8 2xl:px-12">
          <button
            type="button"
            data-testid="mobile-view-button"
            onClick={() => setMobileViewOpen(true)}
            aria-label={`Board view: ${VIEW_TABS.find((tab) => tab.id === board.view)?.label ?? 'Board'}`}
            className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-bold text-ink shadow-sm sm:hidden"
          >
            {(() => {
              const CurrentIcon = VIEW_TABS.find((tab) => tab.id === board.view)?.icon ?? Columns3;
              return <CurrentIcon size={15} aria-hidden="true" />;
            })()}
            {VIEW_TABS.find((tab) => tab.id === board.view)?.label ?? 'Board'}
            <ChevronDown size={14} aria-hidden="true" />
          </button>

          <div
            role="tablist"
            aria-label="Board views"
            className="hidden min-w-0 flex-1 items-center overflow-x-auto rounded-full border border-line bg-surface p-1 shadow-sm sm:flex"
          >
            {VIEW_TABS.map((tab) => {
              const selected = board.view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={tab.ariaLabel ?? `${tab.label} view`}
                  onClick={() =>
                    onChange(
                      (state) => setBoardView(state, board.id, tab.id),
                      `Switch to ${tab.label} view`,
                    )
                  }
                  className={`kando-view-tab inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[0.8125rem] font-bold transition ${
                    selected
                      ? 'bg-ember-soft text-ember-strong shadow-sm'
                      : 'text-ink-soft hover:bg-canvas hover:text-ink'
                  }`}
                >
                  {tab.label}
                  {tab.id === 'archive' && archivedCount > 0 ? (
                    <span
                      className={`rounded-full px-1.5 text-[10px] leading-4 ${
                        selected ? 'bg-ember-strong/15 text-ember-strong' : 'bg-ink/[0.08] text-ink-soft'
                      }`}
                    >
                      {archivedCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="ml-auto flex shrink-0 items-center justify-end gap-1.5">
            {board.view !== 'archive' ? (
              <FilterBar
                board={board}
                filters={filters}
                onChange={onFiltersChange}
                open={filtersOpen}
                onOpenChange={setFiltersOpen}
                sort={commonSort}
                onSortChange={handleSortChange}
                canSaveFilters={canUseFeature('saved-filters')}
                onSaveFilter={(name, nextFilters) =>
                  onChange(
                    (state) => saveBoardFilter(state, board.id, name, nextFilters),
                    `Save filter “${name}”`,
                  )
                }
                onDeleteSavedFilter={(filterId) =>
                  onChange((state) => deleteSavedFilter(state, board.id, filterId), 'Delete saved filter')
                }
              />
            ) : null}
            {!readOnly ? (
              <button
                type="button"
                onClick={() => onOpenQuickCapture()}
                aria-label="Create card"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ember-solid text-[13px] font-bold text-white shadow-sm transition hover:bg-[#9f3519] sm:h-9 sm:w-9 xl:hidden"
              >
                <Plus size={16} aria-hidden="true" />
              </button>
            ) : null}
            <ActionMenu
              label="Board menu"
              actions={boardMenuActions}
              buttonClassName="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink sm:h-9 sm:w-9"
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </ActionMenu>
          </div>
        </div>

        <div
          data-board-canvas
          className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
          style={{ background: background.css }}
        >
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <BoardArt art={background.art} className="absolute inset-0 h-full w-full text-white opacity-[0.22]" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/[0.05] via-transparent to-black/[0.12]" />
          </div>

        {readOnly ? (
          <div
            role="status"
            className="relative z-10 mx-4 mt-3 flex flex-none flex-wrap items-center gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-4 py-2.5 text-[12.5px] font-bold text-[#71500A] shadow-card sm:mx-6 lg:mx-8 2xl:mx-12"
          >
            <Eye size={15} aria-hidden="true" />
            View only — you are viewing as {readOnlyName ?? 'an observer'}. Editing controls are
            hidden.
          </div>
        ) : null}

        {infoOpen ? (
          <section
            aria-label="Board info panel"
            className="anim-pop relative z-10 mx-4 mt-3 flex-none rounded-2xl border border-line bg-surface/95 p-4 shadow-card backdrop-blur-md sm:mx-6 lg:mx-8 2xl:mx-12"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
                    {board.title}
                  </h2>
                  <span className="inline-flex h-6 items-center rounded-full bg-canvas px-2.5 text-[11px] font-bold text-ink-soft">
                    {VISIBILITY_LABELS[board.visibility]}
                  </span>
                </div>
                <p className="mt-1.5 max-w-[720px] text-[13px] leading-relaxed text-ink-soft">
                  {board.description || 'No description yet. Add one in board settings.'}
                </p>
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                  {teamMode
                    ? 'Visibility is saved with the board and enforced for your workspace roles.'
                    : 'Visibility is stored locally for now. Sharing and public links arrive with the team server.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                aria-label="Close board info"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </section>
        ) : null}

        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          {board.view === 'board' ? renderBoardCanvas() : null}

          {board.view === 'list' ? (
            <div className="kando-scroll kando-page-compact h-full overflow-y-auto px-4 py-5 sm:px-6 sm:pb-5 lg:px-8 2xl:px-12">
              <BoardListView
                board={board}
                filters={filters}
                now={now}
                readOnly={readOnly}
                selectedIds={selectedIds}
                onToggleSelect={toggleSelect}
                onToggleSelectAll={toggleSelectAll}
                onOpenCard={handleOpenCard}
              />
            </div>
          ) : null}

          {board.view === 'calendar' ? (
            <div className="kando-scroll kando-page-compact h-full overflow-y-auto px-4 py-5 sm:px-6 sm:pb-5 lg:px-8 2xl:px-12">
              <BoardCalendarView
                board={board}
                displayName={displayName}
                filters={filters}
                now={now}
                readOnly={readOnly}
                onChange={onChange}
                onFiltersChange={onFiltersChange}
                onOpenCard={handleOpenCard}
                onOpenQuickCapture={onOpenQuickCapture}
              />
            </div>
          ) : null}

          {board.view === 'dashboard' ? (
            <div className="kando-scroll kando-page-compact h-full overflow-y-auto px-4 py-5 sm:px-6 sm:pb-5 lg:px-8 2xl:px-12">
              <BoardDashboardView
                board={board}
                filters={filters}
                now={now}
                canUseWorkload={canUseFeature('workload')}
                onOpenCard={handleOpenCard}
              />
            </div>
          ) : null}

          {board.view === 'timeline' ? (
            <div className="kando-scroll kando-page-compact h-full overflow-y-auto px-4 py-5 sm:px-6 sm:pb-5 lg:px-8 2xl:px-12">
              <BoardTimelineView board={board} filters={filters} now={now} onOpenCard={handleOpenCard} />
            </div>
          ) : null}

          {board.view === 'archive' ? (
            <div className="kando-scroll kando-page-compact h-full overflow-y-auto px-4 py-5 sm:px-6 sm:pb-5 lg:px-8 2xl:px-12">
              <BoardArchiveView
                board={board}
                onRestoreCard={(cardId) =>
                  onChange((state) => restoreCard(state, board.id, cardId, displayName), 'Restore card')
                }
                onRestoreList={(listId) =>
                  onChange((state) => restoreList(state, board.id, listId), 'Restore list')
                }
                onDeleteCardForever={(cardId) =>
                  onChange((state) => deleteCard(state, board.id, cardId), 'Delete card forever')
                }
                onDeleteListForever={(listId) =>
                  onChange((state) => deleteList(state, board.id, listId), 'Delete list forever')
                }
              />
            </div>
          ) : null}
        </div>

        </div>

        {!readOnly && selectedCount > 0 ? (
          <div
            role="region"
            aria-label="Bulk actions"
            className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex w-[calc(100vw-1.5rem)] max-w-[980px] -translate-x-1/2 flex-wrap items-center gap-2 rounded-[22px] border border-ink/10 bg-surface/95 px-3 py-2.5 shadow-[var(--shadow-lift)] backdrop-blur-xl md:bottom-4"
          >
            <span className="inline-flex h-8 items-center rounded-full bg-ink px-3 text-[12px] font-bold text-paper">
              {selectedCount} selected
            </span>
            <label htmlFor="bulk-move-list" className="sr-only">
              Move selected cards to list
            </label>
            <select
              id="bulk-move-list"
              value=""
              onChange={(event) => {
                const targetListId = event.target.value;
                if (!targetListId) return;
                onChange(
                  (state) => bulkMoveCards(state, board.id, selectedCardIds, targetListId, displayName),
                  `Move ${selectedCount} cards`,
                );
                clearSelection();
              }}
              className="h-8 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition focus:border-ember-strong"
            >
              <option value="">Move to…</option>
              {activeLists.map((list) => (
                <option key={list.id} value={list.id}>
                  {list.title}
                </option>
              ))}
            </select>
            <ActionMenu
              label="Label selected cards"
              actions={bulkLabelActions}
              buttonClassName="h-8 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              Labels
            </ActionMenu>
            <ActionMenu
              label="Assign selected cards"
              actions={bulkAssignActions}
              buttonClassName="h-8 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              Assign
            </ActionMenu>
            <label htmlFor="bulk-priority" className="sr-only">
              Set priority for selected cards
            </label>
            <select
              id="bulk-priority"
              value=""
              onChange={(event) => {
                const priority = event.target.value;
                if (!priority) return;
                onChange(
                  (state) =>
                    bulkSetPriority(
                      state,
                      board.id,
                      selectedCardIds,
                      priority as Card['priority'],
                      displayName,
                    ),
                  `Set priority on ${selectedCount} cards`,
                );
              }}
              className="h-8 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition focus:border-ember-strong"
            >
              <option value="">Priority…</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="none">No priority</option>
            </select>
            <button
              type="button"
              onClick={() => {
                onChange(
                  (state) => bulkArchiveCards(state, board.id, selectedCardIds, displayName),
                  `Archive ${selectedCount} cards`,
                );
                clearSelection();
              }}
              className="h-8 rounded-full border border-line-strong bg-surface px-3 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              Archive selected
            </button>
            <button
              type="button"
              onClick={() => {
                onChange(
                  (state) => bulkDeleteCards(state, board.id, selectedCardIds, displayName),
                  `Delete ${selectedCount} cards`,
                );
                clearSelection();
              }}
              className="h-8 rounded-full px-3 text-[12px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
            >
              Delete selected
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="ml-auto h-8 rounded-full px-3 text-[12px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
            >
              Clear selection
            </button>
          </div>
        ) : null}
      </main>

      {activityOpen ? (
        <BoardActivityDialog board={board} now={now} onClose={() => setActivityOpen(false)} />
      ) : null}

      {automationOpen ? (
        <AutomationPanel
          board={board}
          now={now}
          readOnly={readOnly}
          canUseAdvanced={canUseFeature('advanced-automation')}
          onClose={() => setAutomationOpen(false)}
          onChange={onChange}
        />
      ) : null}

      {pendingMoveWarning ? (
        <ConfirmDialog
          title="Move blocking card?"
          description={
            <>
              <span className="font-semibold text-ink">“{pendingMoveWarning.title}”</span> blocks{' '}
              {pendingMoveWarning.targets.length}{' '}
              {pendingMoveWarning.targets.length === 1 ? 'other card' : 'other cards'}:{' '}
              <span className="font-semibold text-ink">
                {pendingMoveWarning.targets.join(', ')}
              </span>
              . Moving it may unblock work that is not ready yet.
            </>
          }
          confirmLabel="Move anyway"
          tone="default"
          onConfirm={() => {
            const action = pendingMoveWarning.apply;
            setPendingMoveWarning(null);
            action();
          }}
          onClose={() => setPendingMoveWarning(null)}
        />
      ) : null}

      {mobileViewOpen ? (
        <MobileSheet onClose={() => setMobileViewOpen(false)} title="Board view">
          <div className="grid gap-2">
            {VIEW_TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = board.view === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setMobileViewOpen(false);
                    onChange(
                      (state) => setBoardView(state, board.id, tab.id),
                      `Switch to ${tab.label} view`,
                    );
                  }}
                  className={`flex h-12 w-full items-center gap-3 rounded-2xl border px-4 text-left text-[14px] font-bold transition ${
                    selected
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line bg-surface text-ink'
                  }`}
                >
                  <Icon size={17} aria-hidden="true" />
                  {tab.label}
                  {tab.id === 'archive' && archivedCount > 0 ? (
                    <span className="ml-auto text-[13px] opacity-80">{archivedCount}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </MobileSheet>
      ) : null}

      {openLocation ? (
        <CardModal
          key={openLocation.card.id}
          board={board}
          list={openLocation.list}
          card={openLocation.card}
          displayName={displayName}
          now={now}
          readOnly={readOnly}
          viewerKey={viewerKey}
          teamMode={teamMode}
          canUseTimeTracking={canUseFeature('time-tracking')}
          canUseDependencies={canUseFeature('dependencies')}
          onClose={handleCloseCard}
          onChange={onChange}
          onDelete={() => {
            onChange((state) => deleteCard(state, board.id, openLocation.card.id), 'Delete card');
            handleCloseCard();
          }}
          onDuplicate={() => {
            onChange(
              (state) => duplicateCard(state, board.id, openLocation.card.id, displayName),
              'Duplicate card',
            );
            handleCloseCard();
          }}
          onMove={() => {
            handleCloseCard();
            onOpenMoveCard(openLocation.card.id);
          }}
          onArchive={() => {
            onChange(
              (state) => archiveCard(state, board.id, openLocation.card.id, displayName),
              'Archive card',
            );
            handleCloseCard();
          }}
          onOpenBoardSettings={() => {
            handleCloseCard();
            onOpenBoardSettings();
          }}
          onOpenOnBoard={() => {
            onChange(
              (state) => setBoardView(state, board.id, 'board'),
              'Switch to Board view',
            );
            handleCloseCard();
          }}
        />
      ) : null}
    </>
  );
}
