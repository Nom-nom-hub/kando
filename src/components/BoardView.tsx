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
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable';
import {
  Archive,
  CalendarDays,
  Columns3,
  List as ListIcon,
  Plus,
  Settings2,
  X,
} from 'lucide-react';
import type { Board, BoardFilters, BoardList, BoardViewMode, Card, KandoState } from '../types';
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
  renameList,
  restoreCard,
  restoreList,
  setBoardView,
  shiftCard,
  updateCard,
  type MoveDirection,
} from '../lib/boardState';
import { clearFilters, hasActiveFilters, matchesFilters } from '../lib/filters';
import { getArchivedCards, getArchivedLists } from '../lib/views';
import { BoardArchiveView } from './BoardArchiveView';
import { BoardArt, EmptyBoardIllustration } from './Brand';
import { BoardCalendarView } from './BoardCalendarView';
import { BoardListView } from './BoardListView';
import { CardModal } from './CardModal';
import { CardOverlayPreview } from './CardItem';
import { FilterBar } from './FilterBar';
import { ListColumn, ListOverlayPreview } from './ListColumn';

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
  onOpenMoveCard: (cardId: string) => void;
  composerRequest: { listId: string; nonce: number } | null;
  addListRequest: { nonce: number } | null;
  onComposerRequestConsumed: () => void;
  onAddListRequestConsumed: () => void;
  onFocusList: (listId: string) => void;
  openCardRequest: { cardId: string; nonce: number } | null;
  onOpenCardRequestConsumed: () => void;
}

const VIEW_TABS: Array<{ id: BoardViewMode; label: string; icon: typeof Columns3 }> = [
  { id: 'board', label: 'Board', icon: Columns3 },
  { id: 'list', label: 'List', icon: ListIcon },
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'archive', label: 'Archive', icon: Archive },
];

function pointerYFromEvent(event: DragOverEvent): number | null {
  const activator = event.activatorEvent;
  if ('clientY' in activator && typeof (activator as MouseEvent).clientY === 'number') {
    return (activator as MouseEvent).clientY + event.delta.y;
  }
  const touchActivator = activator as TouchEvent;
  if (touchActivator.touches && touchActivator.touches.length > 0) {
    return touchActivator.touches[0].clientY + event.delta.y;
  }
  return null;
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
          className="flex h-12 w-full items-center gap-2.5 rounded-[20px] border border-line bg-surface/85 px-4 text-[13.5px] font-bold text-ink shadow-card backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
        >
          <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-paper" aria-hidden="true">
            <Plus size={15} />
          </span>
          Add a list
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
  onOpenMoveCard,
  composerRequest,
  addListRequest,
  onComposerRequestConsumed,
  onAddListRequestConsumed,
  onFocusList,
  openCardRequest,
  onOpenCardRequestConsumed,
}: BoardViewProps) {
  const background = getBackground(board.background);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [highlightCardId, setHighlightCardId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const listCountRef = useRef(board.lists.length);
  const highlightTimerRef = useRef<number | null>(null);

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

  // Open a card chosen from the inbox digest.
  useEffect(() => {
    if (!openCardRequest) return;
    setOpenCardId(openCardRequest.cardId);
    onOpenCardRequestConsumed();
  }, [openCardRequest, onOpenCardRequestConsumed]);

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

  const handleShiftCard = (cardId: string, direction: MoveDirection) => {
    if (direction === 'up' || direction === 'down') {
      onChange((state) => shiftCard(state, board.id, cardId, direction), `Move card ${direction}`);
      return;
    }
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
    }, `Move card ${direction}`);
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
    const type = event.active.data.current?.type;
    const width = event.active.rect.current.initial?.width ?? 0;
    if (type === 'card') {
      setActiveDrag({ type: 'card', id: event.active.id as string, width });
    } else if (type === 'list') {
      setActiveDrag({ type: 'list', id: event.active.id as string, width });
    }
  };

  const handleDragOver = (event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) return;
    const activeData = active.data.current;
    const overData = over.data.current;
    const activeType = activeData?.type;
    const overType = overData?.type;

    if (activeType === 'list') {
      if (overType !== 'list' || active.id === over.id) return;
      const activeListId = active.id as string;
      const overListId = over.id as string;
      onChange((state) => {
        const currentBoard = state.boards.find((item) => item.id === board.id);
        if (!currentBoard) return state;
        const oldIndex = currentBoard.lists.findIndex((list) => list.id === activeListId);
        const newIndex = currentBoard.lists.findIndex((list) => list.id === overListId);
        if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return state;
        return moveList(state, board.id, activeListId, newIndex);
      }, 'Reorder lists');
      return;
    }

    if (activeType !== 'card') return;
    const activeCardId = active.id as string;

    if (overType === 'card') {
      const overCardId = over.id as string;
      if (activeCardId === overCardId) return;

      const pointerY = pointerYFromEvent(event);
      const overRect = over.rect;
      const placeAfter = pointerY !== null && pointerY > overRect.top + overRect.height / 2;

      onChange((state) => {
        const currentBoard = state.boards.find((item) => item.id === board.id);
        if (!currentBoard) return state;
        const activeLocation = locateCard(currentBoard, activeCardId);
        const overLocation = locateCard(currentBoard, overCardId);
        if (!activeLocation || !overLocation) return state;

        if (activeLocation.list.id === overLocation.list.id) {
          const rawIndex = overLocation.cardIndex + (placeAfter ? 1 : 0);
          const targetIndex = Math.max(
            0,
            Math.min(
              rawIndex > activeLocation.cardIndex ? rawIndex - 1 : rawIndex,
              overLocation.list.cards.length - 1,
            ),
          );
          if (targetIndex === activeLocation.cardIndex) return state;
          return moveCard(state, board.id, activeCardId, overLocation.list.id, targetIndex);
        }

        const targetIndex = Math.max(
          0,
          Math.min(overLocation.cardIndex + (placeAfter ? 1 : 0), overLocation.list.cards.length),
        );
        return moveCard(state, board.id, activeCardId, overLocation.list.id, targetIndex);
      }, 'Move card');
      return;
    }

    if (overType === 'list') {
      const targetListId = overData?.listId as string | undefined;
      if (!targetListId) return;
      onChange((state) => {
        const currentBoard = state.boards.find((item) => item.id === board.id);
        if (!currentBoard) return state;
        const activeLocation = locateCard(currentBoard, activeCardId);
        const targetList = currentBoard.lists.find((list) => list.id === targetListId);
        if (!activeLocation || !targetList) return state;

        if (activeLocation.list.id === targetList.id) {
          const endIndex = targetList.cards.length - 1;
          if (activeLocation.cardIndex === endIndex) return state;
          return moveCard(state, board.id, activeCardId, targetList.id, endIndex);
        }
        return moveCard(state, board.id, activeCardId, targetList.id, targetList.cards.length);
      }, 'Move card');
    }
  };

  const finishDrag = (_event: DragEndEvent) => {
    setActiveDrag(null);
  };

  const cancelDrag = () => {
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

  const renderBoardCanvas = () => {
    if (activeLists.length === 0) {
      return (
        <div className="kando-scroll relative flex h-full items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
          <EmptyBoardState onAddList={handleAddList} />
        </div>
      );
    }
    return (
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragMove={handleDragOver}
        onDragEnd={finishDrag}
        onDragCancel={cancelDrag}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {filtered && visibleCardCount === 0 ? (
            <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface/95 px-4 py-3 text-xs font-semibold text-ink-soft shadow-card sm:mx-6">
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
            className="board-scroll relative flex h-full min-h-0 flex-1 items-start gap-4 overflow-x-auto overflow-y-hidden px-4 pb-5 pt-5 sm:gap-5 sm:px-6"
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
                  highlightedCardId={highlightCardId}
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
                  onRenameCard={handleRenameCard}
                  onDeleteCard={(cardId) =>
                    onChange((state) => deleteCard(state, board.id, cardId), 'Delete card')
                  }
                  onDuplicateCard={(cardId) =>
                    onChange((state) => duplicateCard(state, board.id, cardId, displayName), 'Duplicate card')
                  }
                  onMoveCard={(cardId) => {
                    setOpenCardId(null);
                    onOpenMoveCard(cardId);
                  }}
                  onArchiveCard={(cardId) =>
                    onChange((state) => archiveCard(state, board.id, cardId, displayName), 'Archive card')
                  }
                  onShiftCard={handleShiftCard}
                  composerRequest={
                    composerRequest && composerRequest.listId === list.id ? composerRequest : null
                  }
                  onFocusList={onFocusList}
                />
              ))}
              <AddListComposer onAddList={handleAddList} request={addListRequest} />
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
      <main
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        style={{ background: background.css }}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <BoardArt art={background.art} className="absolute inset-0 h-full w-full text-white opacity-[0.22]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/[0.05] via-transparent to-black/[0.12]" />
        </div>

        {/* View toolbar */}
        <div className="relative z-10 flex flex-none flex-wrap items-center justify-between gap-2 px-4 pt-4 sm:px-6">
          <div
            role="tablist"
            aria-label="Board views"
            className="flex items-center gap-0.5 rounded-full border border-ink/[0.06] bg-surface/90 p-1 shadow-card backdrop-blur-md"
          >
            {VIEW_TABS.map((tab) => {
              const selected = board.view === tab.id;
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-label={`${tab.label} view`}
                  onClick={() =>
                    onChange(
                      (state) => setBoardView(state, board.id, tab.id),
                      `Switch to ${tab.label} view`,
                    )
                  }
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold transition sm:px-3.5 ${
                    selected
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-canvas hover:text-ink'
                  }`}
                >
                  <Icon size={14} aria-hidden="true" />
                  {tab.label}
                  {tab.id === 'archive' && archivedCount > 0 ? (
                    <span
                      className={`rounded-full px-1.5 text-[10px] leading-4 ${
                        selected ? 'bg-paper/20 text-paper' : 'bg-ink/[0.08] text-ink-soft'
                      }`}
                    >
                      {archivedCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenBoardSettings}
            aria-label="Board settings"
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-ink/[0.06] bg-surface/90 px-3.5 text-[12.5px] font-bold text-ink shadow-card backdrop-blur-md transition hover:bg-surface"
          >
            <Settings2 size={15} aria-hidden="true" />
            <span className="hidden sm:inline">Board settings</span>
          </button>
        </div>

        {board.view !== 'archive' ? (
          <div className="relative z-20 mt-3 flex-none">
            <FilterBar board={board} filters={filters} onChange={onFiltersChange} />
          </div>
        ) : null}

        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          {board.view === 'board' ? renderBoardCanvas() : null}

          {board.view === 'list' ? (
            <div className="kando-scroll h-full overflow-y-auto px-4 py-5 sm:px-6">
              <BoardListView board={board} filters={filters} now={now} onOpenCard={handleOpenCard} />
            </div>
          ) : null}

          {board.view === 'calendar' ? (
            <div className="kando-scroll h-full overflow-y-auto px-4 py-5 sm:px-6">
              <BoardCalendarView board={board} filters={filters} now={now} onOpenCard={handleOpenCard} />
            </div>
          ) : null}

          {board.view === 'archive' ? (
            <div className="kando-scroll h-full overflow-y-auto px-4 py-5 sm:px-6">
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
      </main>

      {openLocation ? (
        <CardModal
          key={openLocation.card.id}
          board={board}
          list={openLocation.list}
          card={openLocation.card}
          displayName={displayName}
          now={now}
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
        />
      ) : null}
    </>
  );
}
