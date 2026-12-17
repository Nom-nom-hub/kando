import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Copy,
  GripVertical,
  PencilLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Board, BoardList } from '../types';
import type { MoveDirection } from '../lib/boardState';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { SortableCard } from './CardItem';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

interface ListColumnProps {
  list: BoardList;
  board: Board;
  listIndex: number;
  totalLists: number;
  highlightedCardId: string | null;
  onOpenCard: (cardId: string) => void;
  onRenameList: (listId: string, title: string) => void;
  onDeleteList: (listId: string) => void;
  onDuplicateList: (listId: string) => void;
  onArchiveList: (listId: string) => void;
  onShiftList: (listId: string, direction: MoveDirection) => void;
  onAddCard: (listId: string, title: string) => void;
  onRenameCard: (cardId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
  onDuplicateCard: (cardId: string) => void;
  onMoveCard: (cardId: string) => void;
  onArchiveCard: (cardId: string) => void;
  onShiftCard: (cardId: string, direction: MoveDirection) => void;
  composerRequest?: { nonce: number } | null;
  onFocusList?: (listId: string) => void;
}

interface CardListProps {
  list: BoardList;
  board: Board;
  listIndex: number;
  totalLists: number;
  highlightedCardId: string | null;
  onOpenCard: (cardId: string) => void;
  onRenameCard: (cardId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
  onDuplicateCard: (cardId: string) => void;
  onMoveCard: (cardId: string) => void;
  onArchiveCard: (cardId: string) => void;
  onShiftCard: (cardId: string, direction: MoveDirection) => void;
}

function CardList({
  list,
  board,
  listIndex,
  totalLists,
  highlightedCardId,
  onOpenCard,
  onRenameCard,
  onDeleteCard,
  onDuplicateCard,
  onMoveCard,
  onArchiveCard,
  onShiftCard,
}: CardListProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: list.id,
    data: { type: 'list' },
  });

  return (
    <div
      ref={setNodeRef}
      className={`kando-card-list kando-scroll min-h-[72px] flex-1 space-y-2.5 overflow-y-auto rounded-xl px-2.5 pb-2 pt-1 transition ${
        isOver ? 'bg-ember-soft/40' : ''
      }`}
    >
      <SortableContext items={list.cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
        {list.cards.map((card, cardIndex) => (
          <SortableCard
            key={card.id}
            card={card}
            board={board}
            listId={list.id}
            listIndex={listIndex}
            totalLists={totalLists}
            cardIndex={cardIndex}
            cardCount={list.cards.length}
            highlighted={highlightedCardId === card.id}
            onOpen={onOpenCard}
            onRename={onRenameCard}
            onDelete={onDeleteCard}
            onDuplicate={onDuplicateCard}
            onMove={onMoveCard}
            onArchive={onArchiveCard}
            onShift={onShiftCard}
          />
        ))}
      </SortableContext>
      {list.cards.length === 0 ? (
        <div className="grid min-h-[88px] place-items-center rounded-[14px] border border-dashed border-ink/12 bg-surface/45 px-3 py-4 text-center">
          <p className="text-[11.5px] font-semibold leading-relaxed text-muted">
            No cards here yet.
            <br />
            Drop a card here or add one below.
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** Non-interactive list preview used inside the drag overlay. */
export function ListOverlayPreview({ list }: { list: BoardList }) {
  return (
    <div className="drag-overlay-list w-full rounded-[22px] border border-ink/[0.06] bg-canvas/95 p-3 shadow-lift backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2 px-1">
        <h3 className="truncate font-display text-[20px] font-semibold leading-tight tracking-[-0.015em] text-ink">
          {list.title}
        </h3>
        <span className="inline-flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-surface px-1.5 text-[11px] font-bold text-ink-soft shadow-sm">
          {list.cards.length}
        </span>
      </div>
      <div className="mt-2 space-y-2">
        {list.cards.slice(0, 3).map((card) => (
          <div
            key={card.id}
            className="truncate rounded-[14px] border border-ink/[0.07] bg-surface px-3 py-2.5 text-[13px] font-semibold text-ink shadow-card"
          >
            {card.title}
          </div>
        ))}
        {list.cards.length > 3 ? (
          <p className="px-1 text-[11px] font-semibold text-muted">
            +{list.cards.length - 3} more
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ListColumn({
  list,
  board,
  listIndex,
  totalLists,
  highlightedCardId,
  onOpenCard,
  onRenameList,
  onDeleteList,
  onDuplicateList,
  onArchiveList,
  onShiftList,
  onAddCard,
  onRenameCard,
  onDeleteCard,
  onDuplicateCard,
  onMoveCard,
  onArchiveCard,
  onShiftCard,
  composerRequest = null,
  onFocusList,
}: ListColumnProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: list.id, data: { type: 'list' } });

  const titleRef = useRef<EditableTitleHandle>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const handledComposerRef = useRef<number | null>(null);

  useEffect(() => {
    if (composerRequest && handledComposerRef.current !== composerRequest.nonce) {
      handledComposerRef.current = composerRequest.nonce;
      setComposerOpen(true);
    }
  }, [composerRequest]);

  useEffect(() => {
    if (composerOpen) composerRef.current?.focus();
  }, [composerOpen, composerRequest]);

  const submitCard = () => {
    const title = draftTitle.trim();
    if (!title) return;
    onAddCard(list.id, title);
    setDraftTitle('');
    composerRef.current?.focus();
  };

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitCard();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setComposerOpen(false);
      setDraftTitle('');
    }
  };

  const actions: MenuAction[] = [
    {
      label: 'Rename list',
      icon: <PencilLine size={15} />,
      onSelect: () => titleRef.current?.startEditing(),
    },
    {
      label: 'Duplicate list',
      icon: <Copy size={15} />,
      onSelect: () => onDuplicateList(list.id),
    },
    {
      label: 'Move left',
      icon: <ArrowLeft size={15} />,
      disabled: listIndex === 0,
      separatorBefore: true,
      onSelect: () => onShiftList(list.id, 'left'),
    },
    {
      label: 'Move right',
      icon: <ArrowRight size={15} />,
      disabled: listIndex >= totalLists - 1,
      onSelect: () => onShiftList(list.id, 'right'),
    },
    {
      label: 'Archive list',
      icon: <Archive size={15} />,
      separatorBefore: true,
      onSelect: () => onArchiveList(list.id),
    },
    {
      label: 'Delete list',
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: () => onDeleteList(list.id),
    },
  ];

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <section
      ref={setNodeRef}
      style={style}
      data-list-id={list.id}
      data-list-column={list.id}
      aria-label={`List: ${list.title}`}
      onPointerDown={() => onFocusList?.(list.id)}
      onFocusCapture={() => onFocusList?.(list.id)}
      className={`flex h-full max-h-full w-[min(84vw,300px)] shrink-0 flex-col rounded-[22px] border border-ink/[0.06] bg-canvas/85 shadow-card backdrop-blur-sm sm:w-[300px] ${
        isDragging ? 'opacity-40' : ''
      }`}
    >
      <header className="kando-list-header flex flex-none items-start justify-between gap-1 px-3 pb-1 pt-3">
        <div className="flex min-w-0 flex-1 items-start gap-1">
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Drag list ${list.title}`}
            className="mt-0.5 grid h-7 w-6 shrink-0 touch-none place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink active:cursor-grabbing"
          >
            <GripVertical size={15} aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1">
            <EditableTitle
              ref={titleRef}
              as="h3"
              value={list.title}
              onSave={(title) => onRenameList(list.id, title)}
              ariaLabel={`list title: ${list.title}`}
              maxLength={60}
              className="font-display text-[20px] font-semibold leading-tight tracking-[-0.015em] text-ink"
              viewClassName="break-words"
            />
          </div>
          <span className="mt-1 inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-surface px-1.5 text-[11px] font-bold text-ink-soft shadow-sm">
            {list.cards.length}
          </span>
        </div>
        <ActionMenu
          label={`List actions for ${list.title}`}
          actions={actions}
          buttonClassName="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink"
        />
      </header>

      <CardList
        list={list}
        board={board}
        listIndex={listIndex}
        totalLists={totalLists}
        highlightedCardId={highlightedCardId}
        onOpenCard={onOpenCard}
        onRenameCard={onRenameCard}
        onDeleteCard={onDeleteCard}
        onDuplicateCard={onDuplicateCard}
        onMoveCard={onMoveCard}
        onArchiveCard={onArchiveCard}
        onShiftCard={onShiftCard}
      />

      <footer className="kando-list-footer flex-none px-2.5 pb-3 pt-1">
        {composerOpen ? (
          <div className="anim-pop rounded-[16px] border border-line bg-surface p-2.5 shadow-card">
            <label htmlFor={`new-card-${list.id}`} className="sr-only">
              New card title in {list.title}
            </label>
            <textarea
              id={`new-card-${list.id}`}
              ref={composerRef}
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              rows={2}
              maxLength={140}
              placeholder="Card title…"
              className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2 text-[13.5px] font-semibold leading-snug text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong"
            />
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={submitCard}
                disabled={!draftTitle.trim()}
                className="h-9 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                Add card
              </button>
              <button
                type="button"
                onClick={() => {
                  setComposerOpen(false);
                  setDraftTitle('');
                }}
                aria-label="Cancel adding card"
                className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
              <span className="ml-auto hidden text-[10.5px] font-semibold text-muted sm:block">
                Enter to add
              </span>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onFocusList?.(list.id);
              setComposerOpen(true);
            }}
            aria-label={`Add a card to ${list.title}`}
            className="flex h-10 w-full items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold text-ink-soft transition hover:bg-surface hover:text-ink"
          >
            <Plus size={16} aria-hidden="true" />
            Add a card
          </button>
        )}
      </footer>
    </section>
  );
}
