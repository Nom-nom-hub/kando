import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlignLeft,
  CalendarClock,
  CalendarDays,
  Check,
  Columns3,
  ListChecks,
  MessageSquare,
  Plus,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { Board, BoardList, Card, KandoState, LabelId } from '../types';
import {
  addChecklistItem,
  addComment,
  deleteChecklistItem,
  getChecklistProgress,
  toggleChecklistItem,
  updateCard,
} from '../lib/boardState';
import {
  describeDueDate,
  formatFullTimestamp,
  formatTimestamp,
  type DueState,
} from '../lib/date';
import { LABELS } from '../lib/labels';
import { Modal } from './Modal';

interface CardModalProps {
  board: Board;
  list: BoardList;
  card: Card;
  displayName: string;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState) => void;
  onDeleteCard: (cardId: string) => void;
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' }) {
  const initial = name.trim().charAt(0).toUpperCase() || 'Y';
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full bg-ink font-bold text-paper ${
        size === 'md' ? 'h-8 w-8 text-[11px]' : 'h-7 w-7 text-[10.5px]'
      }`}
    >
      {initial}
    </span>
  );
}

function textPillClasses(state: DueState): string {
  if (state === 'overdue') return 'bg-[#FCE5DF] text-[#9F2C16]';
  if (state === 'today') return 'bg-[#FBF0D2] text-[#71500A]';
  return 'bg-canvas text-ink-soft';
}

export function CardModal({
  board,
  list,
  card,
  displayName,
  onClose,
  onChange,
  onDeleteCard,
}: CardModalProps) {
  const [titleDraft, setTitleDraft] = useState(card.title);
  const [newStep, setNewStep] = useState('');
  const [commentText, setCommentText] = useState('');
  const stepInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);

  // Reset local drafts when a different card is opened.
  useEffect(() => {
    setTitleDraft(card.title);
    setNewStep('');
    setCommentText('');
  }, [card.id]);

  // Keep the wrapping title textarea exactly as tall as its content.
  useEffect(() => {
    const element = titleRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${element.scrollHeight}px`;
  }, [titleDraft]);

  const patchCard = (patch: Parameters<typeof updateCard>[3]) => {
    onChange((state) => updateCard(state, board.id, card.id, patch));
  };

  const handleTitleChange = (value: string) => {
    setTitleDraft(value);
    const nextTitle = value.replace(/\s+/g, ' ').trim();
    if (nextTitle) patchCard({ title: nextTitle });
  };

  const handleTitleBlur = () => {
    const nextTitle = titleDraft.replace(/\s+/g, ' ').trim();
    if (!nextTitle) {
      setTitleDraft(card.title);
      return;
    }
    if (nextTitle !== card.title) patchCard({ title: nextTitle });
    setTitleDraft(nextTitle);
  };

  const toggleLabel = (labelId: LabelId) => {
    const selected = card.labels.includes(labelId);
    const labels = selected
      ? card.labels.filter((id) => id !== labelId)
      : [...card.labels, labelId];
    patchCard({ labels });
  };

  const handleDueChange = (value: string | null) => {
    patchCard({ dueDate: value || null });
  };

  const handleAddStep = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = newStep.trim();
    if (!text) return;
    onChange((state) => addChecklistItem(state, board.id, card.id, text));
    setNewStep('');
    stepInputRef.current?.focus();
  };

  const submitComment = () => {
    const text = commentText.trim();
    if (!text) return;
    onChange((state) => addComment(state, board.id, card.id, text, displayName));
    setCommentText('');
  };

  const progress = getChecklistProgress(card);
  const percent = progress.total === 0 ? 0 : Math.round((progress.done / progress.total) * 100);
  const allDone = progress.total > 0 && progress.done === progress.total;
  const dueInfo = card.dueDate ? describeDueDate(card.dueDate) : null;
  const commentsNewestFirst = [...card.comments].reverse();

  return (
    <Modal
      onClose={onClose}
      ariaLabel={`Card: ${card.title}`}
      panelClassName="max-sm:h-full max-sm:max-h-none max-sm:max-w-none max-sm:rounded-none sm:max-h-[90dvh] sm:max-w-[940px]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Top bar */}
        <div className="flex flex-none items-center justify-between gap-3 border-b border-line/80 px-4 py-3 sm:px-7 sm:py-4">
          <div className="flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-muted">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
              <Columns3 size={14} aria-hidden="true" />
            </span>
            <span className="hidden sm:inline">In list</span>
            <span className="min-w-0 truncate rounded-full bg-canvas px-2.5 py-1 font-bold text-ink-soft">
              {list.title}
            </span>
          </div>
          <div className="flex flex-none items-center gap-1">
            <button
              type="button"
              aria-label="Delete card"
              onClick={() => {
                onDeleteCard(card.id);
                onClose();
              }}
              className="grid h-10 w-10 place-items-center rounded-full text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
            >
              <Trash2 size={17} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Close card"
              onClick={onClose}
              className="grid h-10 w-10 place-items-center rounded-full text-ink-soft transition hover:bg-canvas hover:text-ink"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-5 sm:px-8 sm:pb-8 sm:pt-6">
          <label htmlFor="card-title-input" className="sr-only">
            Card title
          </label>
          <textarea
            id="card-title-input"
            ref={titleRef}
            rows={1}
            value={titleDraft}
            onChange={(event) => handleTitleChange(event.target.value.replace(/\n/g, ' '))}
            onBlur={handleTitleBlur}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            maxLength={140}
            placeholder="Card title"
            autoComplete="off"
            className="-mx-2 block w-[calc(100%+1rem)] resize-none overflow-hidden rounded-xl bg-transparent px-2 py-1 font-display text-[26px] font-semibold leading-[1.14] tracking-[-0.025em] text-ink transition placeholder:text-muted focus:bg-canvas/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/35 sm:text-[34px]"
          />

          <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_268px] lg:gap-8">
            {/* Sidebar: labels + due date */}
            <aside className="order-1 min-w-0 space-y-6 lg:order-2 lg:col-start-2 lg:row-start-1">
              <section aria-labelledby="card-labels-heading">
                <div className="flex items-center justify-between gap-2">
                  <h3
                    id="card-labels-heading"
                    className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.14em] text-ink-soft"
                  >
                    <Tag size={13} aria-hidden="true" />
                    Labels
                  </h3>
                  {card.labels.length > 0 ? (
                    <span className="text-[11px] font-semibold text-muted">
                      {card.labels.length} selected
                    </span>
                  ) : null}
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                  {LABELS.map((label) => {
                    const selected = card.labels.includes(label.id);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleLabel(label.id)}
                        style={
                          selected
                            ? {
                                backgroundColor: label.bg,
                                borderColor: label.border,
                                color: label.text,
                              }
                            : undefined
                        }
                        className={`inline-flex h-9 min-w-0 items-center gap-2 rounded-xl border px-2.5 text-left text-[12px] font-bold transition ${
                          selected
                            ? 'shadow-sm'
                            : 'border-line bg-white text-ink-soft hover:border-line-strong hover:bg-canvas/60'
                        }`}
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: label.dot }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate">{label.name}</span>
                        {selected ? (
                          <Check size={13} strokeWidth={2.8} aria-hidden="true" className="shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>

              <section aria-labelledby="card-due-heading">
                <h3
                  id="card-due-heading"
                  className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-[0.14em] text-ink-soft"
                >
                  <CalendarDays size={13} aria-hidden="true" />
                  Due date
                </h3>
                <input
                  type="date"
                  value={card.dueDate ?? ''}
                  onChange={(event) => handleDueChange(event.target.value || null)}
                  aria-label="Due date"
                  className="date-input mt-2.5 h-11 w-full rounded-xl border border-line bg-white px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
                />
                {dueInfo ? (
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-bold ${textPillClasses(
                        dueInfo.state,
                      )}`}
                    >
                      <CalendarClock size={13} aria-hidden="true" />
                      {dueInfo.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDueChange(null)}
                      className="rounded-full px-2.5 py-1.5 text-[11.5px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
                    No date yet. Add one to show a due badge on the card.
                  </p>
                )}
              </section>

              <div className="rounded-2xl border border-line/80 bg-paper p-3.5">
                <p className="flex items-start gap-2 text-[11.5px] leading-relaxed text-muted">
                  <ShieldCheck size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                  Changes save automatically in this browser.
                </p>
              </div>
            </aside>

            {/* Main column */}
            <div className="order-2 min-w-0 space-y-8 lg:order-1 lg:col-start-1 lg:row-start-1">
              {/* Description */}
              <section aria-labelledby="card-description-heading">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-canvas text-ink-soft">
                    <AlignLeft size={15} aria-hidden="true" />
                  </span>
                  <h3 id="card-description-heading" className="text-[15px] font-bold text-ink">
                    Description
                  </h3>
                </div>
                <textarea
                  value={card.description}
                  onChange={(event) => patchCard({ description: event.target.value })}
                  rows={4}
                  placeholder="Add context, links, or a few notes for future you…"
                  aria-label="Card description"
                  className="mt-3 min-h-[116px] w-full resize-y rounded-[20px] border border-line bg-white px-4 py-3 text-[13.5px] leading-relaxed text-ink shadow-[inset_0_1px_2px_rgba(28,35,31,0.03)] transition placeholder:text-muted focus:border-ember-strong"
                />
              </section>

              {/* Checklist */}
              <section aria-labelledby="card-checklist-heading">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-canvas text-ink-soft">
                    <ListChecks size={16} aria-hidden="true" />
                  </span>
                  <h3 id="card-checklist-heading" className="text-[15px] font-bold text-ink">
                    Checklist
                  </h3>
                  {progress.total > 0 ? (
                    <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[11.5px] font-bold text-ink-soft">
                      {progress.done} of {progress.total} done
                    </span>
                  ) : null}
                  {allDone ? (
                    <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-fern">
                      <Check size={13} strokeWidth={2.8} aria-hidden="true" />
                      All done
                    </span>
                  ) : null}
                </div>

                {progress.total > 0 ? (
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.07]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          allDone ? 'bg-fern' : 'bg-ember'
                        }`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="w-9 text-right text-[11px] font-bold text-muted">
                      {percent}%
                    </span>
                  </div>
                ) : null}

                {card.checklist.length === 0 ? (
                  <div className="mt-3 rounded-[20px] border border-dashed border-ink/10 bg-canvas/50 px-4 py-5 text-center">
                    <p className="text-sm font-bold text-ink-soft">Nothing to tick off yet</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      Break this card into a few small steps.
                    </p>
                  </div>
                ) : (
                  <ul className="mt-2.5 space-y-0.5" aria-label="Checklist items">
                    {card.checklist.map((item) => (
                      <li
                        key={item.id}
                        className="group flex items-start gap-2.5 rounded-xl px-2 py-2 transition hover:bg-canvas/70"
                      >
                        <input
                          id={`step-${item.id}`}
                          type="checkbox"
                          checked={item.done}
                          onChange={() =>
                            onChange((state) =>
                              toggleChecklistItem(state, board.id, card.id, item.id),
                            )
                          }
                          className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer accent-[#2F6B55]"
                        />
                        <label
                          htmlFor={`step-${item.id}`}
                          className={`min-w-0 flex-1 cursor-pointer break-words text-[13.5px] leading-snug ${
                            item.done
                              ? 'text-muted line-through decoration-ink/20'
                              : 'font-medium text-ink'
                          }`}
                        >
                          {item.text}
                        </label>
                        <button
                          type="button"
                          aria-label={`Delete checklist item: ${item.text}`}
                          onClick={() =>
                            onChange((state) =>
                              deleteChecklistItem(state, board.id, card.id, item.id),
                            )
                          }
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted opacity-100 transition hover:bg-[#FCE8E2] hover:text-[#9F2C16] sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={handleAddStep} className="mt-3 flex items-center gap-2">
                  <label htmlFor="new-checklist-item" className="sr-only">
                    New checklist item
                  </label>
                  <input
                    id="new-checklist-item"
                    ref={stepInputRef}
                    value={newStep}
                    onChange={(event) => setNewStep(event.target.value)}
                    maxLength={140}
                    placeholder="Add a step…"
                    autoComplete="off"
                    className="h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-[13.5px] font-medium text-ink transition placeholder:text-muted focus:border-ember-strong"
                  />
                  <button
                    type="submit"
                    disabled={!newStep.trim()}
                    className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                  >
                    <Plus size={15} aria-hidden="true" />
                    Add step
                  </button>
                </form>
              </section>

              {/* Activity */}
              <section aria-labelledby="card-activity-heading">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-canvas text-ink-soft">
                    <MessageSquare size={15} aria-hidden="true" />
                  </span>
                  <h3 id="card-activity-heading" className="text-[15px] font-bold text-ink">
                    Activity
                  </h3>
                  <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[11.5px] font-bold text-ink-soft">
                    {card.comments.length}
                  </span>
                </div>

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    submitComment();
                  }}
                  className="mt-3 rounded-[20px] border border-line bg-white p-3 shadow-sm"
                >
                  <div className="flex items-start gap-2.5">
                    <Avatar name={displayName} />
                    <label htmlFor="new-comment" className="sr-only">
                      Add a comment
                    </label>
                    <textarea
                      id="new-comment"
                      value={commentText}
                      onChange={(event) => setCommentText(event.target.value)}
                      rows={2}
                      maxLength={1200}
                      placeholder="Add a comment…"
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                          event.preventDefault();
                          submitComment();
                        }
                      }}
                      className="min-h-[54px] w-full flex-1 resize-none rounded-xl bg-transparent px-1 py-1 text-[13.5px] leading-relaxed text-ink placeholder:text-muted"
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pl-0 sm:pl-10">
                    <span className="text-[11.5px] font-medium text-muted">
                      Commenting as <span className="font-bold text-ink-soft">{displayName}</span>
                    </span>
                    <button
                      type="submit"
                      disabled={!commentText.trim()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                    >
                      <MessageSquare size={13} aria-hidden="true" />
                      Comment
                    </button>
                  </div>
                </form>

                {commentsNewestFirst.length === 0 ? (
                  <div className="mt-3 rounded-[20px] border border-dashed border-ink/10 bg-canvas/50 px-4 py-6 text-center">
                    <div className="mx-auto grid h-10 w-10 place-items-center rounded-2xl bg-white text-muted shadow-sm">
                      <MessageSquare size={18} aria-hidden="true" />
                    </div>
                    <p className="mt-2.5 text-sm font-bold text-ink">No activity yet</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">
                      Leave a note, a decision, or a nudge for later.
                    </p>
                  </div>
                ) : (
                  <ol className="mt-3" aria-label="Comment activity">
                    {commentsNewestFirst.map((comment, index) => (
                      <li
                        key={comment.id}
                        className={`flex items-start gap-3 py-3.5 ${
                          index > 0 ? 'border-t border-line/70' : ''
                        }`}
                      >
                        <Avatar name={comment.author} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-[13px] font-bold text-ink">{comment.author}</span>
                            <time
                              dateTime={comment.createdAt}
                              title={formatFullTimestamp(comment.createdAt)}
                              className="text-[11.5px] font-medium text-muted"
                            >
                              {formatTimestamp(comment.createdAt)}
                            </time>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-ink-soft">
                            {comment.text}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
