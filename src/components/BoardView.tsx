import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import { Plus, X } from 'lucide-react';
import type { Board, BoardList, Card, KandoState } from '../types';
import { getBackground } from '../lib/backgrounds';
import {
  addCard,
  addList,
  locateCard,
  moveCard,
  moveList,
  renameList,
  shiftCard,
  shiftList,
  updateCard,
  type MoveDirection,
} from '../lib/boardState';
import { BoardArt, EmptyBoardIllustration } from './Brand';
import { CardModal } from './CardModal';
import { CardOverlayPreview } from './CardItem';
import { ListColumn, ListOverlayPreview } from './ListColumn';

type ActiveDrag =
  | { type: 'card'; id: string; width: number }
  | { type: 'list'; id: string; width: number };

interface BoardViewProps {
  board: Board;
  displayName: string;
  onChange: (updater: (state: KandoState) => KandoState) => void;
  onDeleteList: (listId: string) => void;
  onDeleteCard: (cardId: string) => void;
  focusRequest: { cardId: string; nonce: number } | null;
}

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
}

function AddListComposer({ onAddList }: AddListComposerProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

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
          className="rounded-[22px] border border-white/70 bg-surface/95 p-3 shadow-[0_18px_38px_-20px_rgba(15,23,20,0.45)] backdrop-blur-md"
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
            className="h-11 w-full rounded-xl border border-line bg-white px-3.5 text-[13.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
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
          className="flex h-12 w-full items-center gap-2.5 rounded-[20px] border border-white/55 bg-surface/75 px-4 text-[13.5px] font-bold text-ink shadow-[0_14px_30px_-18px_rgba(15,23,20,0.4)] backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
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
    <div className="w-full max-w-[540px] rounded-[30px] border border-white/75 bg-surface/90 px-5 py-8 text-center shadow-[0_30px_70px_-28px_rgba(15,23,20,0.5)] backdrop-blur-xl sm:px-10 sm:py-10">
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
          className="h-12 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-[14px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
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
  onChange,
  onDeleteList,
  onDeleteCard,
  focusRequest,
}: BoardViewProps) {
  const background = getBackground(board.background);
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [dropListId, setDropListId] = useState<string | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [highlightCardId, setHighlightCardId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const listCountRef = useRef(board.lists.length);
  const highlightTimerRef = useRef<number | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const activeType = args.active.data.current?.type;
    const allowed = args.droppableContainers.filter((container) => {
      const type = container.data.current?.type;
      if (activeType === 'list') return type === 'list';
      if (activeType === 'card') return type === 'card' || type === 'list-cards';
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
          (collision) => collision.data?.droppableContainer.data.current?.type === 'list-cards',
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
    onChange((state) => addList(state, board.id, title));
  };

  const handleOpenCard = useCallback((cardId: string) => {
    setOpenCardId(cardId);
  }, []);

  const handleCloseCard = useCallback(() => setOpenCardId(null), []);

  const handleRenameCard = (cardId: string, title: string) => {
    onChange((state) => updateCard(state, board.id, cardId, { title }));
  };

  const handleShiftCard = (cardId: string, direction: MoveDirection) => {
    onChange((state) => shiftCard(state, board.id, cardId, direction));
  };

  const handleDragStart = (event: DragStartEvent) => {
    const type = event.active.data.current?.type;
    const width = event.active.rect.current.initial?.width ?? 0;
    if (type === 'card') {
      setActiveDrag({ type: 'card', id: event.active.id as string, width });
      setDropListId((event.active.data.current?.listId as string | undefined) ?? null);
    } else if (type === 'list') {
      setActiveDrag({ type: 'list', id: event.active.id as string, width });
      setDropListId(null);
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
      });
      return;
    }

    if (activeType !== 'card') return;
    const activeCardId = active.id as string;

    if (overType === 'card') {
      const overCardId = over.id as string;
      if (activeCardId === overCardId) return;
      const overListId = overData?.listId as string | undefined;
      if (overListId) setDropListId(overListId);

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
      });
      return;
    }

    if (overType === 'list-cards') {
      const targetListId = overData?.listId as string | undefined;
      if (!targetListId) return;
      setDropListId(targetListId);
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
      });
    }
  };

  const finishDrag = (_event: DragEndEvent) => {
    setActiveDrag(null);
    setDropListId(null);
  };

  const cancelDrag = () => {
    setActiveDrag(null);
    setDropListId(null);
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

  return (
    <>
      <main
        className="relative min-h-0 flex-1 overflow-hidden"
        style={{ background: background.css }}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <BoardArt art={background.art} className="absolute inset-0 h-full w-full text-white opacity-[0.22]" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/[0.05] via-transparent to-black/[0.12]" />
        </div>

        {board.lists.length === 0 ? (
          <div className="kando-scroll relative flex h-full items-center justify-center overflow-y-auto px-4 py-8 sm:px-6">
            <EmptyBoardState onAddList={handleAddList} />
          </div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragOver={handleDragOver}
            onDragMove={handleDragOver}
            onDragEnd={finishDrag}
            onDragCancel={cancelDrag}
          >
            <div
              ref={scrollRef}
              className="board-scroll relative flex h-full items-start gap-4 overflow-x-auto overflow-y-hidden px-4 pb-5 pt-5 sm:gap-5 sm:px-6"
            >
              <SortableContext
                items={board.lists.map((list) => list.id)}
                strategy={horizontalListSortingStrategy}
              >
                {board.lists.map((list, index) => (
                  <ListColumn
                    key={list.id}
                    list={list}
                    listIndex={index}
                    totalLists={board.lists.length}
                    isCardDragActive={activeDrag?.type === 'card'}
                    isDropTarget={activeDrag?.type === 'card' && dropListId === list.id}
                    highlightedCardId={highlightCardId}
                    onOpenCard={handleOpenCard}
                    onRenameList={(listId, title) =>
                      onChange((state) => renameList(state, board.id, listId, title))
                    }
                    onDeleteList={onDeleteList}
                    onMoveList={(listId, direction) =>
                      onChange((state) => shiftList(state, board.id, listId, direction))
                    }
                    onShiftCard={handleShiftCard}
                    onAddCard={(listId, title) =>
                      onChange((state) => addCard(state, board.id, listId, title))
                    }
                    onRenameCard={handleRenameCard}
                    onDeleteCard={onDeleteCard}
                  />
                ))}
                <AddListComposer onAddList={handleAddList} />
              </SortableContext>
            </div>

            <DragOverlay dropAnimation={{ duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }}>
              {activeDrag?.type === 'card' && activeCard ? (
                <div style={{ width: activeDrag.width || undefined }}>
                  <CardOverlayPreview card={activeCard} />
                </div>
              ) : activeDrag?.type === 'list' && activeList ? (
                <div style={{ width: activeDrag.width || undefined }}>
                  <ListOverlayPreview list={activeList} />
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </main>

      {openLocation ? (
        <CardModal
          board={board}
          list={openLocation.list}
          card={openLocation.card}
          displayName={displayName}
          onClose={handleCloseCard}
          onChange={onChange}
          onDeleteCard={onDeleteCard}
        />
      ) : null}
    </>
  );
}
