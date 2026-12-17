import { useEffect, useRef, useState } from 'react';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useDroppable } from '@dnd-kit/core';
import {
  ArrowLeft,
  ArrowRight,
  GripVertical,
  PencilLine,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { BoardList, Card } from '../types';
import type { MoveDirection } from '../lib/boardState';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { CardOverlayPreview, SortableCard } from './CardItem';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

interface AddCardComposerProps {
  listTitle: string;
  onAddCard: (title: string) => void;
}

function AddCardComposer({ listTitle, onAddCard }: AddCardComposerProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = () => {
    const value = text.trim();
    if (!value) return;
    onAddCard(value);
    setText('');
    inputRef.current?.focus();
  };

  return (
    <div className="flex-none px-2.5 pb-2.5 pt-1">
      {open ? (
        <div className="rounded-2xl border border-line bg-white p-2 shadow-sm">
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={140}
            placeholder="Enter a card title…"
            aria-label={`New card title in ${listTitle}`}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                submit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                setOpen(false);
                setText('');
              }
            }}
            className="h-9 w-full rounded-xl border border-transparent bg-transparent px-2 text-[13.5px] font-semibold text-ink transition placeholder:font-medium focus:border-line focus:bg-canvas/50"
          />
          <div className="mt-1.5 flex items-center gap-1">
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
            >
              <Plus size={14} aria-hidden="true" />
              Add card
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setText('');
              }}
              aria-label="Close add card form"
              className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-10 w-full items-center gap-2 rounded-xl px-2 text-[13px] font-bold text-ink-soft transition hover:bg-ink/[0.05] hover:text-ink"
        >
          <span
            className="grid h-6 w-6 place-items-center rounded-full bg-ink/[0.06]"
            aria-hidden="true"
          >
            <Plus size={14} />
          </span>
          Add a card
        </button>
      )}
    </div>
  );
}

interface ListColumnProps {
  list: BoardList;
  listIndex: number;
  totalLists: number;
  isCardDragActive: boolean;
  isDropTarget: boolean;
  highlightedCardId: string | null;
  onOpenCard: (cardId: string) => void;
  onRenameList: (listId: string, title: string) => void;
  onDeleteList: (listId: string) => void;
  onMoveList: (listId: string, direction: 'left' | 'right') => void;
  onShiftCard: (cardId: string, direction: MoveDirection) => void;
  onAddCard: (listId: string, title: string) => void;
  onRenameCard: (cardId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
}

export function ListColumn({
  list,
  listIndex,
  totalLists,
  isCardDragActive,
  isDropTarget,
  highlightedCardId,
  onOpenCard,
  onRenameList,
  onDeleteList,
  onMoveList,
  onShiftCard,
  onAddCard,
  onRenameCard,
  onDeleteCard,
}: ListColumnProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: list.id, data: { type: 'list', listId: list.id } });
  const { setNodeRef: setDropRef } = useDroppable({
    id: `list-drop-${list.id}`,
    data: { type: 'list-cards', listId: list.id },
  });
  const titleRef = useRef<EditableTitleHandle>(null);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const actions: MenuAction[] = [
    {
      label: 'Rename list',
      icon: <PencilLine size={15} />,
      onSelect: () => titleRef.current?.startEditing(),
    },
    {
      label: 'Move list left',
      icon: <ArrowLeft size={15} />,
      disabled: listIndex === 0,
      separatorBefore: true,
      onSelect: () => onMoveList(list.id, 'left'),
    },
    {
      label: 'Move list right',
      icon: <ArrowRight size={15} />,
      disabled: listIndex >= totalLists - 1,
      onSelect: () => onMoveList(list.id, 'right'),
    },
    {
      label: 'Delete list',
      icon: <Trash2 size={15} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onDeleteList(list.id),
    },
  ];

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-list-id={list.id}
      className={`relative flex max-h-full w-[min(304px,calc(100vw-3rem))] shrink-0 flex-col rounded-[22px] border border-white/65 bg-[#FBFAF6]/95 shadow-[0_16px_40px_-18px_rgba(20,28,24,0.38)] backdrop-blur-md ${
        isDragging ? 'z-10 opacity-25' : ''
      } ${isDropTarget && !isDragging ? 'list-drop-active' : ''}`}
    >
      <div className="flex flex-none items-center gap-1 px-2.5 pb-1 pt-2.5">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Drag list ${list.title}`}
          className="grid h-8 w-8 shrink-0 touch-none place-items-center rounded-xl text-muted transition hover:bg-ink/[0.06] hover:text-ink active:cursor-grabbing"
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
        <div className="min-w-0 flex-1">
          <EditableTitle
            ref={titleRef}
            as="h2"
            value={list.title}
            onSave={(title) => onRenameList(list.id, title)}
            ariaLabel={`list title: ${list.title}`}
            maxLength={60}
            className="font-display text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink"
            viewClassName="block truncate"
          />
        </div>
        <span
          title={`${list.cards.length} ${list.cards.length === 1 ? 'card' : 'cards'}`}
          className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] px-2 text-[11px] font-bold text-ink-soft"
        >
          {list.cards.length}
        </span>
        <ActionMenu
          label={`List actions for ${list.title}`}
          actions={actions}
          buttonClassName="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-ink/[0.06] hover:text-ink"
        />
      </div>

      <SortableContext items={list.cards.map((card) => card.id)} strategy={verticalListSortingStrategy}>
        <div
          ref={setDropRef}
          data-list-body={list.id}
          className={`kando-scroll flex min-h-[54px] flex-1 flex-col gap-2.5 overflow-y-auto px-3 pb-1.5 pt-1.5 ${
            isDropTarget ? 'list-drop-body' : ''
          }`}
        >
          {list.cards.map((card, cardIndex) => (
            <SortableCard
              key={card.id}
              card={card}
              listId={list.id}
              listIndex={listIndex}
              totalLists={totalLists}
              cardIndex={cardIndex}
              cardCount={list.cards.length}
              highlighted={highlightedCardId === card.id}
              onOpen={onOpenCard}
              onRename={onRenameCard}
              onDelete={onDeleteCard}
              onShift={onShiftCard}
            />
          ))}

          {list.cards.length === 0 ? (
            <div
              className={`flex min-h-[62px] flex-none items-center justify-center rounded-xl border border-dashed px-3 text-center text-[12px] font-semibold transition ${
                isCardDragActive
                  ? 'border-ember/55 bg-ember-soft/60 text-ember-strong'
                  : 'border-ink/10 bg-ink/[0.02] text-muted'
              }`}
            >
              {isCardDragActive ? 'Drop a card here' : 'No cards yet'}
            </div>
          ) : null}
        </div>
      </SortableContext>

      <AddCardComposer listTitle={list.title} onAddCard={(title) => onAddCard(list.id, title)} />
    </div>
  );
}

/** Non-interactive list used inside the drag overlay. */
export function ListOverlayPreview({ list }: { list: BoardList }) {
  const previewCards: Card[] = list.cards.slice(0, 3);
  return (
    <div className="drag-overlay-list flex max-h-[70dvh] w-full flex-col rounded-[22px] border border-white/70 bg-[#FBFAF6]/95 shadow-[0_28px_60px_-20px_rgba(15,23,20,0.45)] backdrop-blur-md">
      <div className="flex flex-none items-center gap-1 px-2.5 pb-1 pt-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center text-muted">
          <GripVertical size={16} aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate font-display text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink">
          {list.title}
        </h2>
        <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] px-2 text-[11px] font-bold text-ink-soft">
          {list.cards.length}
        </span>
        <span className="h-8 w-8" aria-hidden="true" />
      </div>
      <div className="flex flex-col gap-2.5 overflow-hidden px-3 pb-3 pt-1.5">
        {previewCards.map((card) => (
          <CardOverlayPreview key={card.id} card={card} flat />
        ))}
        {list.cards.length === 0 ? (
          <div className="flex min-h-[54px] items-center justify-center rounded-xl border border-dashed border-ink/10 bg-ink/[0.02] px-3 text-center text-[12px] font-semibold text-muted">
            No cards yet
          </div>
        ) : null}
        {list.cards.length > previewCards.length ? (
          <p className="px-1 text-[11.5px] font-semibold text-muted">
            +{list.cards.length - previewCards.length} more{' '}
            {list.cards.length - previewCards.length === 1 ? 'card' : 'cards'}
          </p>
        ) : null}
      </div>
    </div>
  );
}
