import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlignLeft,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  CalendarDays,
  Check,
  Copy,
  GripVertical,
  ListChecks,
  Maximize2,
  MessageSquare,
  Paperclip,
  PencilLine,
  Trash2,
} from 'lucide-react';
import type { Board, Card, LabelDef, Member } from '../types';
import type { MoveDirection } from '../lib/boardState';
import { getChecklistProgress } from '../lib/boardState';
import {
  describeDueDate,
  formatDueDate,
  getDueBadgeState,
  type DueBadgeState,
} from '../lib/date';
import { getLabel, getLabelStyle } from '../lib/labels';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';
import { MemberAvatar } from './MemberAvatar';

export function LabelChips({
  labels,
  boardLabels,
}: {
  labels: string[];
  boardLabels: readonly LabelDef[];
}) {
  if (labels.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {labels.map((labelId) => {
        const label = getLabel(boardLabels, labelId);
        const style = getLabelStyle(label.color);
        return (
          <span
            key={labelId}
            className="inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-bold leading-none"
            style={{ backgroundColor: style.bg, color: style.text, borderColor: style.border }}
          >
            <span
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: label.color }}
              aria-hidden="true"
            />
            {label.name}
          </span>
        );
      })}
    </div>
  );
}

export function MemberAvatars({ members }: { members: readonly Member[] }) {
  if (members.length === 0) return null;
  const shown = members.slice(0, 4);
  const extra = members.length - shown.length;
  return (
    <span className="flex -space-x-1.5">
      {shown.map((member) => (
        <MemberAvatar key={member.id} member={member} size="sm" />
      ))}
      {extra > 0 ? (
        <span className="grid h-6 w-6 place-items-center rounded-full bg-ink/[0.08] text-[9.5px] font-bold text-ink-soft ring-2 ring-surface">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

function duePillClasses(state: DueBadgeState | null): string {
  if (state === 'overdue') {
    return 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]';
  }
  if (state === 'soon') {
    return 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]';
  }
  if (state === 'done') {
    return 'bg-fern-soft text-fern ring-1 ring-inset ring-[#B5DFCE]';
  }
  return 'bg-canvas text-ink-soft';
}

export function CardBadges({ card, now = new Date() }: { card: Card; now?: Date }) {
  const progress = getChecklistProgress(card);
  const hasDescription = card.description.trim().length > 0;
  const dueState = getDueBadgeState(card.dueDate, card.dueDone, now);
  const dueLabel = card.dueDate
    ? dueState === 'overdue'
      ? describeDueDate(card.dueDate, now).label
      : formatDueDate(card.dueDate, now)
    : '';
  const allStepsDone = progress.total > 0 && progress.done === progress.total;

  if (
    !card.dueDate &&
    progress.total === 0 &&
    card.comments.length === 0 &&
    card.attachments.length === 0 &&
    !hasDescription
  ) {
    return null;
  }

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {card.dueDate && dueState ? (
        <span
          title={describeDueDate(card.dueDate, now).label}
          className={`inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[11px] font-bold ${duePillClasses(dueState)}`}
        >
          {dueState === 'done' ? (
            <Check size={12} strokeWidth={3} aria-hidden="true" />
          ) : (
            <CalendarDays size={12} aria-hidden="true" />
          )}
          {dueLabel}
        </span>
      ) : null}

      {progress.total > 0 ? (
        <span
          title={`Checklists: ${progress.done} of ${progress.total} steps done`}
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

      {card.attachments.length > 0 ? (
        <span
          title={`${card.attachments.length} ${card.attachments.length === 1 ? 'attachment' : 'attachments'}`}
          className="inline-flex h-6 items-center gap-1 rounded-lg bg-canvas px-1.5 text-[11px] font-bold text-ink-soft"
        >
          <Paperclip size={12} aria-hidden="true" />
          {card.attachments.length}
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

export function CardCoverStrip({ card }: { card: Card }) {
  if (!card.cover) return null;
  if (card.cover.type === 'image') {
    return (
      <div className="h-24 w-full overflow-hidden bg-canvas">
        <img src={card.cover.value} alt="" className="h-full w-full object-cover" />
      </div>
    );
  }
  return (
    <div
      className="h-9 w-full"
      style={{ background: card.cover.value }}
      aria-hidden="true"
    />
  );
}

/** Non-interactive card used inside the drag overlay. */
export function CardOverlayPreview({
  card,
  board,
  flat = false,
}: {
  card: Card;
  board: Board;
  flat?: boolean;
}) {
  const members = card.members
    .map((id) => board.members.find((member) => member.id === id))
    .filter((member): member is Member => Boolean(member));
  return (
    <article
      className={`w-full overflow-hidden rounded-[16px] border border-ink/[0.07] bg-surface shadow-card ${
        flat ? '' : 'drag-overlay-card'
      }`}
    >
      <CardCoverStrip card={card} />
      <div className="kando-card-body px-3.5 pb-3.5 pt-2.5">
        <div className="mb-0.5 flex min-h-[28px] items-start pt-0.5">
          <LabelChips labels={card.labels} boardLabels={board.labels} />
        </div>
        <h4 className="kando-card-title text-[14px] font-semibold leading-[1.38] tracking-[-0.005em] text-ink">
          {card.title}
        </h4>
        {members.length > 0 ? (
          <div className="mt-2.5">
            <MemberAvatars members={members} />
          </div>
        ) : null}
        <CardBadges card={card} />
      </div>
    </article>
  );
}

interface SortableCardProps {
  card: Card;
  board: Board;
  listId: string;
  listIndex: number;
  totalLists: number;
  cardIndex: number;
  cardCount: number;
  highlighted: boolean;
  onOpen: (cardId: string) => void;
  onRename: (cardId: string, title: string) => void;
  onDelete: (cardId: string) => void;
  onDuplicate: (cardId: string) => void;
  onMove: (cardId: string) => void;
  onArchive: (cardId: string) => void;
  onShift: (cardId: string, direction: MoveDirection) => void;
}

export function SortableCard({
  card,
  board,
  listId,
  listIndex,
  totalLists,
  cardIndex,
  cardCount,
  highlighted,
  onOpen,
  onRename,
  onDelete,
  onDuplicate,
  onMove,
  onArchive,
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
      label: 'Duplicate card',
      icon: <Copy size={15} />,
      onSelect: () => onDuplicate(card.id),
    },
    {
      label: 'Move to another board…',
      icon: <ArrowRightLeft size={15} />,
      onSelect: () => onMove(card.id),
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
      label: 'Archive card',
      icon: <Archive size={15} />,
      separatorBefore: true,
      onSelect: () => onArchive(card.id),
    },
    {
      label: 'Delete card',
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: () => onDelete(card.id),
    },
  ];

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const members = card.members
    .map((id) => board.members.find((member) => member.id === id))
    .filter((member): member is Member => Boolean(member));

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
        className={`kando-card group relative overflow-hidden rounded-[16px] border border-ink/[0.07] bg-surface shadow-card ${
          editingTitle ? 'cursor-default' : 'cursor-pointer'
        } ${isDragging ? 'is-dragging' : ''} ${highlighted ? 'card-highlight' : ''}`}
      >
        <CardCoverStrip card={card} />
        <div className="kando-card-body px-3.5 pb-3.5 pt-2.5">
          <div className="mb-0.5 flex min-h-[28px] items-start gap-1">
            <div className="flex min-w-0 flex-1 flex-wrap gap-1 pt-0.5">
              <LabelChips labels={card.labels} boardLabels={board.labels} />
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
            className="kando-card-title text-[14px] font-semibold leading-[1.38] tracking-[-0.005em] text-ink"
            viewClassName="line-clamp-3"
          />

          {members.length > 0 ? (
            <div className="mt-2.5">
              <MemberAvatars members={members} />
            </div>
          ) : null}
          <CardBadges card={card} />
        </div>
      </article>
    </div>
  );
}
