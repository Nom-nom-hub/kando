import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  GripVertical,
  LayoutTemplate,
  PencilLine,
  Plus,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type { Board, BoardList, ListSortKey } from '../types';
import type { MoveDirection } from '../lib/boardState';
import { LIST_COLORS, listPanelStyle } from '../lib/backgrounds';
import { LIST_SORT_LABELS } from '../lib/listSort';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { SortableCard } from './CardItem';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

interface ListColumnProps {
  list: BoardList;
  board: Board;
  listIndex: number;
  totalLists: number;
  highlightedCardId: string | null;
  readOnly: boolean;
  canUndo?: boolean;
  onUndo?: () => void;
  selectedIds: Set<string>;
  selectMode: boolean;
  onToggleSelect: (cardId: string) => void;
  onOpenCard: (cardId: string) => void;
  onRenameList: (listId: string, title: string) => void;
  onDeleteList: (listId: string) => void;
  onDuplicateList: (listId: string) => void;
  onArchiveList: (listId: string) => void;
  onShiftList: (listId: string, direction: MoveDirection) => void;
  onAddCard: (listId: string, title: string) => void;
  onAddCardFromTemplate: (listId: string, templateId: string) => void;
  onRenameCard: (cardId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
  onDuplicateCard: (cardId: string) => void;
  onSaveCardAsTemplate: (cardId: string) => void;
  onMoveCard: (cardId: string) => void;
  onOpenCopyCard: (cardId: string) => void;
  onCopyCardLink: (cardId: string) => void;
  onToggleComplete: (cardId: string) => void;
  onRemoveCover: (cardId: string) => void;
  onArchiveCard: (cardId: string) => void;
  onShiftCard: (cardId: string, direction: MoveDirection) => void;
  onSetListColor: (listId: string, color: string | null) => void;
  onSetListDescription: (listId: string, description: string) => void;
  onSetListWipLimit: (listId: string, limit: number | null) => void;
  onToggleCollapsed: (listId: string) => void;
  onSetListDone: (listId: string, isDoneList: boolean) => void;
  onSortList: (listId: string, key: ListSortKey | null) => void;
  composerRequest?: { nonce: number } | null;
  onFocusList?: (listId: string) => void;
  className?: string;
}

interface CardListProps {
  list: BoardList;
  board: Board;
  listIndex: number;
  totalLists: number;
  highlightedCardId: string | null;
  readOnly: boolean;
  canUndo?: boolean;
  onUndo?: () => void;
  selectedIds: Set<string>;
  selectMode: boolean;
  onToggleSelect: (cardId: string) => void;
  onOpenCard: (cardId: string) => void;
  onRenameCard: (cardId: string, title: string) => void;
  onDeleteCard: (cardId: string) => void;
  onDuplicateCard: (cardId: string) => void;
  onSaveCardAsTemplate: (cardId: string) => void;
  onMoveCard: (cardId: string) => void;
  onOpenCopyCard: (cardId: string) => void;
  onCopyCardLink: (cardId: string) => void;
  onToggleComplete: (cardId: string) => void;
  onRemoveCover: (cardId: string) => void;
  onArchiveCard: (cardId: string) => void;
  onShiftCard: (cardId: string, direction: MoveDirection) => void;
}

function CardList({
  list,
  board,
  listIndex,
  totalLists,
  highlightedCardId,
  readOnly,
  canUndo = false,
  onUndo,
  selectedIds,
  selectMode,
  onToggleSelect,
  onOpenCard,
  onRenameCard,
  onDeleteCard,
  onDuplicateCard,
  onSaveCardAsTemplate,
  onMoveCard,
  onOpenCopyCard,
  onCopyCardLink,
  onToggleComplete,
  onRemoveCover,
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
        isOver && !readOnly ? 'bg-ember-soft/40' : ''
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
            selected={selectedIds.has(card.id)}
            selectMode={selectMode}
            readOnly={readOnly}
            canUndo={canUndo}
            onUndo={onUndo}
            onToggleSelect={onToggleSelect}
            onOpen={onOpenCard}
            onRename={onRenameCard}
            onDelete={onDeleteCard}
            onDuplicate={onDuplicateCard}
            onSaveAsTemplate={onSaveCardAsTemplate}
            onMove={onMoveCard}
            onOpenCopyCard={onOpenCopyCard}
            onCopyCardLink={onCopyCardLink}
            onToggleComplete={onToggleComplete}
            onRemoveCover={onRemoveCover}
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
            {readOnly ? 'This list is empty.' : 'Drop a card here or add one below.'}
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
        <h3 className="min-w-0 break-words font-display text-[20px] font-semibold leading-tight tracking-[-0.015em] text-ink">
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
            className="break-words rounded-[14px] border border-ink/[0.07] bg-surface px-3 py-2.5 text-[13px] font-semibold text-ink shadow-card"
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
  readOnly,
  canUndo = false,
  onUndo,
  selectedIds,
  selectMode,
  onToggleSelect,
  onOpenCard,
  onRenameList,
  onDeleteList,
  onDuplicateList,
  onArchiveList,
  onShiftList,
  onAddCard,
  onAddCardFromTemplate,
  onRenameCard,
  onDeleteCard,
  onDuplicateCard,
  onSaveCardAsTemplate,
  onMoveCard,
  onOpenCopyCard,
  onCopyCardLink,
  onToggleComplete,
  onRemoveCover,
  onArchiveCard,
  onShiftCard,
  onSetListColor,
  onSetListDescription,
  onSetListWipLimit,
  onToggleCollapsed,
  onSetListDone,
  onSortList,
  composerRequest = null,
  onFocusList,
  className = '',
}: ListColumnProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: list.id, disabled: readOnly, data: { type: 'list' } });

  const titleRef = useRef<EditableTitleHandle>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [editingDescription, setEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(list.description);
  const [editingWip, setEditingWip] = useState(false);
  const [wipDraft, setWipDraft] = useState(list.wipLimit ? String(list.wipLimit) : '');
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

  const saveDescription = () => {
    onSetListDescription(list.id, descriptionDraft);
    setEditingDescription(false);
  };

  const saveWip = () => {
    const parsed = Number(wipDraft);
    onSetListWipLimit(list.id, Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null);
    setEditingWip(false);
  };

  const actions: MenuAction[] = [
    ...(onUndo
      ? [
          {
            label: 'Undo last action',
            icon: <Undo2 size={15} />,
            disabled: !canUndo,
            onSelect: onUndo,
          },
        ]
      : []),
    {
      label: 'Rename list',
      icon: <PencilLine size={15} />,
      onSelect: () => titleRef.current?.startEditing(),
    },
    {
      label: list.description ? 'Edit description' : 'Add description',
      icon: <PencilLine size={15} />,
      onSelect: () => {
        setDescriptionDraft(list.description);
        setEditingDescription(true);
      },
    },
    {
      label: list.wipLimit ? `WIP limit (${list.wipLimit})` : 'Set WIP limit',
      icon: <Check size={15} />,
      onSelect: () => {
        setWipDraft(list.wipLimit ? String(list.wipLimit) : '');
        setEditingWip(true);
      },
    },
    ...LIST_COLORS.map((color, index) => ({
      label: `Color: ${color.name}`,
      icon: (
        <span
          className="block h-3 w-3 rounded-full ring-1 ring-black/10"
          style={{ backgroundColor: color.value }}
        />
      ),
      hint: list.color === color.value ? 'Current' : undefined,
      separatorBefore: index === 0,
      onSelect: () => onSetListColor(list.id, color.value),
    })),
    {
      label: 'No color',
      icon: <X size={15} />,
      disabled: !list.color,
      onSelect: () => onSetListColor(list.id, null),
    },
    {
      label: 'Sort by due date',
      separatorBefore: true,
      onSelect: () => onSortList(list.id, 'due'),
    },
    {
      label: 'Sort by priority',
      onSelect: () => onSortList(list.id, 'priority'),
    },
    {
      label: 'Sort by title',
      onSelect: () => onSortList(list.id, 'title'),
    },
    {
      label: 'Sort by created',
      onSelect: () => onSortList(list.id, 'created'),
    },
    {
      label: 'Clear sort',
      disabled: list.sort === null,
      onSelect: () => onSortList(list.id, null),
    },
    {
      label: list.isDoneList ? 'Unmark Done list' : 'Mark as Done list',
      separatorBefore: true,
      onSelect: () => onSetListDone(list.id, !list.isDoneList),
    },
    {
      label: 'Duplicate list',
      icon: <Copy size={15} />,
      separatorBefore: true,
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

  const templateActions: MenuAction[] =
    board.cardTemplates.length === 0
      ? [{ label: 'No templates yet', disabled: true, onSelect: () => undefined }]
      : board.cardTemplates.map((template) => ({
          label: `Use template: ${template.name}`,
          icon: <LayoutTemplate size={15} />,
          onSelect: () => onAddCardFromTemplate(list.id, template.id),
        }));

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    ...listPanelStyle(list.color),
  };
  const overWip = list.wipLimit !== null && list.cards.length > list.wipLimit;

  return (
    <section
      ref={setNodeRef}
      style={style}
      data-list-id={list.id}
      data-list-column={list.id}
      aria-label={`List: ${list.title}`}
      onPointerDown={() => onFocusList?.(list.id)}
      onFocusCapture={() => onFocusList?.(list.id)}
      className={`flex h-full max-h-full shrink-0 flex-col rounded-[22px] border border-ink/[0.06] bg-canvas/85 shadow-card backdrop-blur-md transition-shadow ${
        list.collapsed ? 'w-[min(72vw,220px)] sm:w-[220px]' : 'w-[min(84vw,300px)] sm:w-[300px]'
      } ${isDragging ? 'opacity-40' : ''} ${className}`}
    >
      <header className="kando-list-header flex flex-none items-start justify-between gap-1 px-3 pb-1 pt-3">
        <div className="flex min-w-0 flex-1 items-start gap-1">
          <button
            type="button"
            onClick={() => onToggleCollapsed(list.id)}
            aria-label={list.collapsed ? `Expand list ${list.title}` : `Collapse list ${list.title}`}
            aria-expanded={!list.collapsed}
            className="mt-0.5 grid h-7 w-6 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink"
          >
            {list.collapsed ? (
              <ChevronRight size={15} aria-hidden="true" />
            ) : (
              <ChevronDown size={15} aria-hidden="true" />
            )}
          </button>
          {!readOnly ? (
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Drag list ${list.title}`}
              className="mt-0.5 grid h-7 w-6 shrink-0 touch-none place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink active:cursor-grabbing"
            >
              <GripVertical size={15} aria-hidden="true" />
            </button>
          ) : null}
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            {list.color ? (
              <span
                className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white/70"
                style={{ backgroundColor: list.color }}
                aria-hidden="true"
              />
            ) : null}
            <EditableTitle
              ref={titleRef}
              as="h3"
              value={list.title}
              onSave={(title) => onRenameList(list.id, title)}
              ariaLabel={`list title: ${list.title}`}
              maxLength={60}
              className="min-w-0 font-display text-[18px] font-semibold leading-tight tracking-[-0.015em] text-ink"
              viewClassName="break-words"
            />
          </div>
          <span className="mt-1 inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-surface px-1.5 text-[11px] font-bold text-ink-soft shadow-sm">
            {list.cards.length}
          </span>
          {!readOnly ? (
            <button
              type="button"
              aria-label={`Quick add card to ${list.title}`}
              title="Quick add card"
              onClick={() => {
                onFocusList?.(list.id);
                if (list.collapsed) onToggleCollapsed(list.id);
                setComposerOpen(true);
              }}
              className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink"
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {!readOnly ? (
          <ActionMenu
            label={`List actions for ${list.title}`}
            actions={actions}
            buttonClassName="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink"
          />
        ) : null}
      </header>

      {!list.collapsed ? (
        <>
          {list.description || editingDescription ? (
            <div className="flex-none px-3 pb-1">
              {editingDescription ? (
                <div className="rounded-xl border border-line bg-surface p-2">
                  <label htmlFor={`list-description-${list.id}`} className="sr-only">
                    List description for {list.title}
                  </label>
                  <textarea
                    id={`list-description-${list.id}`}
                    value={descriptionDraft}
                    onChange={(event) => setDescriptionDraft(event.target.value)}
                    rows={2}
                    maxLength={200}
                    placeholder="What is this list for?"
                    className="w-full resize-none rounded-lg border border-line bg-paper px-2.5 py-1.5 text-[12px] leading-relaxed text-ink focus:border-ember-strong"
                  />
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={saveDescription}
                      className="h-7 rounded-full bg-ink px-3 text-[11px] font-bold text-paper transition hover:bg-[#2b352f]"
                    >
                      Save description
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingDescription(false)}
                      className="h-7 rounded-full px-2.5 text-[11px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="break-words text-[11.5px] leading-relaxed text-muted">
                  {list.description}
                </p>
              )}
            </div>
          ) : null}

          {editingWip ? (
            <div className="mx-3 mb-1 flex flex-none items-center gap-1.5 rounded-xl border border-line bg-surface p-2">
              <label htmlFor={`list-wip-${list.id}`} className="sr-only">
                WIP limit for {list.title}
              </label>
              <input
                id={`list-wip-${list.id}`}
                type="number"
                min={1}
                step={1}
                value={wipDraft}
                onChange={(event) => setWipDraft(event.target.value)}
                placeholder="No limit"
                className="h-8 w-24 rounded-lg border border-line bg-paper px-2 text-[12px] font-semibold text-ink focus:border-ember-strong"
              />
              <button
                type="button"
                onClick={saveWip}
                className="h-8 rounded-full bg-ink px-3 text-[11px] font-bold text-paper transition hover:bg-[#2b352f]"
              >
                Save WIP
              </button>
              <button
                type="button"
                onClick={() => setEditingWip(false)}
                className="h-8 rounded-full px-2 text-[11px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
              >
                Cancel
              </button>
            </div>
          ) : null}

          {list.wipLimit !== null || list.sort || list.isDoneList ? (
            <div className="flex flex-none flex-wrap items-center gap-1.5 px-3 pb-1.5">
              {list.wipLimit !== null ? (
                <span
                  className={`inline-flex h-6 items-center rounded-full px-2 text-[10.5px] font-bold ${
                    overWip
                      ? 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]'
                      : 'bg-surface text-ink-soft'
                  }`}
                  title={overWip ? 'Over the WIP limit' : 'Work in progress limit'}
                >
                  {overWip ? `Over WIP · ${list.cards.length}/${list.wipLimit}` : `WIP ${list.cards.length}/${list.wipLimit}`}
                </span>
              ) : null}
              {list.sort ? (
                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-surface px-2 text-[10.5px] font-bold text-ink-soft">
                  Sorted by {LIST_SORT_LABELS[list.sort]}
                  {!readOnly ? (
                    <button
                      type="button"
                      aria-label={`Clear sort on ${list.title}`}
                      onClick={() => onSortList(list.id, null)}
                      className="grid h-4 w-4 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
                    >
                      <X size={10} aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              ) : null}
              {list.isDoneList ? (
                <span className="inline-flex h-6 items-center gap-1 rounded-full bg-fern-soft px-2 text-[10.5px] font-bold text-fern">
                  <Check size={11} strokeWidth={3} aria-hidden="true" />
                  Done list
                </span>
              ) : null}
            </div>
          ) : null}

          <CardList
            list={list}
            board={board}
            listIndex={listIndex}
            totalLists={totalLists}
            highlightedCardId={highlightedCardId}
            readOnly={readOnly}
            canUndo={canUndo}
            onUndo={onUndo}
            selectedIds={selectedIds}
            selectMode={selectMode}
            onToggleSelect={onToggleSelect}
            onOpenCard={onOpenCard}
            onRenameCard={onRenameCard}
            onDeleteCard={onDeleteCard}
            onDuplicateCard={onDuplicateCard}
            onSaveCardAsTemplate={onSaveCardAsTemplate}
            onMoveCard={onMoveCard}
            onOpenCopyCard={onOpenCopyCard}
            onCopyCardLink={onCopyCardLink}
            onToggleComplete={onToggleComplete}
            onRemoveCover={onRemoveCover}
            onArchiveCard={onArchiveCard}
            onShiftCard={onShiftCard}
          />

          {!readOnly ? (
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
                  {board.cardTemplates.length > 0 ? (
                    <div className="mt-2">
                      <label htmlFor={`from-template-${list.id}`} className="sr-only">
                        Add from template to {list.title}
                      </label>
                      <select
                        id={`from-template-${list.id}`}
                        value=""
                        onChange={(event) => {
                          if (!event.target.value) return;
                          onAddCardFromTemplate(list.id, event.target.value);
                          setComposerOpen(false);
                          setDraftTitle('');
                        }}
                        className="h-9 w-full rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink-soft transition focus:border-ember-strong"
                      >
                        <option value="">From template…</option>
                        {board.cardTemplates.map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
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
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onFocusList?.(list.id);
                      setComposerOpen(true);
                    }}
                    aria-label={`Add a card to ${list.title}`}
                    className="flex h-10 flex-1 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-bold text-ink-soft transition hover:bg-surface hover:text-ink"
                  >
                    <Plus size={16} aria-hidden="true" />
                    Add a card
                  </button>
                  <ActionMenu
                    label={`Add from template to ${list.title}`}
                    actions={templateActions}
                    buttonClassName="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-surface hover:text-ink"
                  >
                    <LayoutTemplate size={16} aria-hidden="true" />
                  </ActionMenu>
                </div>
              )}
            </footer>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
