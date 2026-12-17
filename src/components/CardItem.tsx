import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CalendarDays,
  GripVertical,
  ListChecks,
  Maximize2,
  MessageSquare,
  PencilLine,
  Trash2,
} from 'lucide-react';
import type { Card, LabelId } from '../types';
import type { MoveDirection } from '../lib/boardState';
import { getChecklistProgress } from '../lib/boardState';
import {
  describeDueDate,
  formatDueDate,
  getDueState,
  type DueState,
} from '../lib/date';
import { getLabel } from '../lib/labels';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

export function LabelChips({ labels }: { labels: LabelId[] }) {
  if (labels.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {labels.map((labelId) => {
        const label = getLabel(labelId);
        return (
          <span
            key={labelId}
            className="inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-bold leading-none"
            style={{ backgroundColor: label.bg, color: label.text, borderColor: label.border }}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: label.dot }}
              aria-hidden="true"
            />
            {label.name}
          </span>
        );
      })}
    </div>
  );
}

function duePillClasses(state: DueState): string {
  if (state === 'overdue') {
    return 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]';
  }
  if (state === 'today') {
    return 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]';
  }
  return 'bg-canvas text-ink-soft';
}

export function CardBadges({ card }: { card: Card }) {
  const now = new Date();
  const progress = getChecklistProgress(card);
  const hasDescription = card.description.trim().length > 0;
  const dueState = card.dueDate ? getDueState(card.dueDate, now) : null;
  const dueLabel = card.dueDate
    ? dueState === 'overdue'
      ? describeDueDate(card.dueDate, now).label
      : formatDueDate(card.dueDate, now)
    : '';
  const allStepsDone = progress.total > 0 && progress.done === progress.total;

  if (!card.dueDate && progress.total === 0 && card.comments.length === 0 && !hasDescription) {
    return null;
  }

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {card.dueDate && dueState ? (
        <span
          title={describeDueDate(card.dueDate, now).label}
          className={`inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[11px] font-bold ${duePillClasses(dueState)}`}
        >
          <CalendarDays size={12} aria-hidden="true" />
          {dueLabel}
        </span>
      ) : null}

      {progress.total > 0 ? (
        <span
          title={`Checklist: ${progress.done} of ${progress.total} steps done`}
          className={`inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[11px] font-bold ${
            allStepsDone ? 'bg-fern-soft text-fern' : 'bg-canvas text-ink-soft'
          }`}
        >
          <ListChecks size={13} aria-hidden="true" />
          {progress.done}/{progress.total}
        </span>
      ) : null}

      {card.comments.length > 0 ? (
        <span
          title={`${card.comments.length} ${card.comments.length === 1 ? 'comment' : 'comments'}`}
          className="inline-flex h-6 items-center gap-1 rounded-lg bg-canvas px-1.5 text-[11px] font-bold text-ink-soft"
        >
          <MessageSquare size={12} aria-hidden="true" />
          {card.comments.length}
        </span>
      ) : null}

      {hasDescription ? (
        <span
          title="This card has a description"
          className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-canvas text-ink-soft"
        >
          <AlignLeft size={13} aria-hidden="true" />
          <span className="sr-only">Has description</span>
        </span>
      ) : null}
    </div>
  );
}

/** Non-interactive card used inside the drag overlay. */
export function CardOverlayPreview({ card, flat = false }: { card: Card; flat?: boolean }) {
  return (
    <article
      className={`w-full rounded-[16px] border border-ink/[0.07] bg-white px-3.5 pb-3.5 pt-2.5 shadow-card ${
        flat ? '' : 'drag-overlay-card'
      }`}
    >
      <div className="mb-0.5 flex min-h-[28px] items-start pt-0.5">
        <LabelChips labels={card.labels} />
      </div>
      <h4 className="text-[14px] font-semibold leading-[1.38] tracking-[-0.005em] text-ink">
        {card.title}
      </h4>
      <CardBadges card={card} />
    </article>
  );
}

interface SortableCardProps {
  card: Card;
  listId: string;
  listIndex: number;
  totalLists: number;
  cardIndex: number;
  cardCount: number;
  highlighted: boolean;
  onOpen: (cardId: string) => void;
  onRename: (cardId: string, title: string) => void;
  onDelete: (cardId: string) => void;
  onShift: (cardId: string, direction: MoveDirection) => void;
}

export function SortableCard({
  card,
  listId,
  listIndex,
  totalLists,
  cardIndex,
  cardCount,
  highlighted,
  onOpen,
  onRename,
  onDelete,
  onShift,
}: SortableCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id, data: { type: 'card', listId } });

  const titleRef = useRef<EditableTitleHandle>(null);
  const openTimerRef = useRef<number | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);

  const clearOpenTimer = () => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };

  useEffect(() => clearOpenTimer, []);

  const handleCardClick = (event: MouseEvent<HTMLElement>) => {
    if (editingTitle) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-card-control]')) return;
    if (event.detail > 1) {
      clearOpenTimer();
      return;
    }
    clearOpenTimer();
    // A short delay lets a double-click on the title become an edit instead
    // of opening the modal on the first click.
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      onOpen(card.id);
    }, 180);
  };

  const handleCardKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(card.id);
    }
  };

  const actions: MenuAction[] = [
    {
      label: 'Open card',
      icon: <Maximize2 size={15} />,
      onSelect: () => onOpen(card.id),
    },
    {
      label: 'Rename card',
      icon: <PencilLine size={15} />,
      onSelect: () => titleRef.current?.startEditing(),
    },
    {
      label: 'Move up',
      icon: <ArrowUp size={15} />,
      disabled: cardIndex === 0,
      separatorBefore: true,
      onSelect: () => onShift(card.id, 'up'),
    },
    {
      label: 'Move down',
      icon: <ArrowDown size={15} />,
      disabled: cardIndex >= cardCount - 1,
      onSelect: () => onShift(card.id, 'down'),
    },
    {
      label: 'Move left',
      icon: <ArrowLeft size={15} />,
      disabled: listIndex === 0,
      onSelect: () => onShift(card.id, 'left'),
    },
    {
      label: 'Move right',
      icon: <ArrowRight size={15} />,
      disabled: listIndex >= totalLists - 1,
      onSelect: () => onShift(card.id, 'right'),
    },
    {
      label: 'Delete card',
      icon: <Trash2 size={15} />,
      danger: true,
      separatorBefore: true,
      onSelect: () => onDelete(card.id),
    },
  ];

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-card-id={card.id}
      className="relative shrink-0"
    >
      <article
        role="button"
        tabIndex={0}
        aria-label={`Open card: ${card.title}`}
        onClick={handleCardClick}
        onKeyDown={handleCardKeyDown}
        className={`kando-card group relative rounded-[16px] border border-ink/[0.07] bg-white px-3.5 pb-3.5 pt-2.5 shadow-card ${
          editingTitle ? 'cursor-default' : 'cursor-pointer'
        } ${isDragging ? 'is-dragging' : ''} ${highlighted ? 'card-highlight' : ''}`}
      >
        <div className="mb-0.5 flex min-h-[28px] items-start gap-1">
          <div className="flex min-w-0 flex-1 flex-wrap gap-1 pt-0.5">
            <LabelChips labels={card.labels} />
          </div>
          <div
            className="-mr-1.5 -mt-0.5 flex shrink-0 items-center gap-0.5"
            data-card-control
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Drag card ${card.title}`}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              className="grid h-7 w-7 touch-none place-items-center rounded-lg text-muted opacity-100 transition hover:bg-canvas hover:text-ink active:cursor-grabbing md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
            >
              <GripVertical size={15} aria-hidden="true" />
            </button>
            <ActionMenu
              label={`Card actions for ${card.title}`}
              actions={actions}
              buttonClassName="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-canvas hover:text-ink"
            />
          </div>
        </div>

        <EditableTitle
          ref={titleRef}
          as="h4"
          value={card.title}
          onSave={(title) => onRename(card.id, title)}
          ariaLabel={`card title: ${card.title}`}
          maxLength={140}
          onEditStart={() => {
            clearOpenTimer();
            setEditingTitle(true);
          }}
          onEditEnd={() => setEditingTitle(false)}
          className="text-[14px] font-semibold leading-[1.38] tracking-[-0.005em] text-ink"
          viewClassName="line-clamp-3"
        />

        <CardBadges card={card} />
      </article>
    </div>
  );
}
