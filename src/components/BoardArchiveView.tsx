import { useState } from 'react';
import { Archive, RotateCcw, Trash2 } from 'lucide-react';
import type { Board } from '../types';
import { formatTimestamp } from '../lib/date';
import { getArchivedCards, getArchivedLists } from '../lib/views';
import { ConfirmDialog } from './Modal';

interface BoardArchiveViewProps {
  board: Board;
  onRestoreCard: (cardId: string) => void;
  onRestoreList: (listId: string) => void;
  onDeleteCardForever: (cardId: string) => void;
  onDeleteListForever: (listId: string) => void;
}

type PendingDelete =
  | { type: 'card'; id: string; title: string }
  | { type: 'list'; id: string; title: string; cardCount: number };

export function BoardArchiveView({
  board,
  onRestoreCard,
  onRestoreList,
  onDeleteCardForever,
  onDeleteListForever,
}: BoardArchiveViewProps) {
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const archivedCards = getArchivedCards(board);
  const archivedLists = getArchivedLists(board);
  const empty = archivedCards.length === 0 && archivedLists.length === 0;

  return (
    <div className="mx-auto w-full max-w-[900px]">
      <div className="rounded-[24px] border border-ink/[0.08] bg-surface p-5 shadow-card sm:p-6">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-canvas text-ink-soft">
            <Archive size={17} aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">
              Archive
            </h2>
            <p className="text-xs text-muted">
              Archived cards and lists stay here until you restore or delete them forever.
            </p>
          </div>
        </div>

        {empty ? (
          <div className="mt-5 rounded-[20px] border border-dashed border-ink/10 bg-canvas/50 px-4 py-10 text-center">
            <p className="text-sm font-bold text-ink-soft">Nothing archived on this board</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Archive a card or list to tidy the board without deleting it.
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {archivedLists.length > 0 ? (
              <section aria-labelledby="archived-lists-heading">
                <h3
                  id="archived-lists-heading"
                  className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
                >
                  Archived lists ({archivedLists.length})
                </h3>
                <ul className="mt-2.5 space-y-2">
                  {archivedLists.map((list) => (
                    <li
                      key={list.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-[13.5px] font-bold text-ink">{list.title}</p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                          {list.cards.length} {list.cards.length === 1 ? 'card' : 'cards'}
                          {list.archivedAt ? ` · archived ${formatTimestamp(list.archivedAt)}` : ''}
                        </p>
                        {list.cards.length > 0 ? (
                          <p className="mt-1 break-words text-[11.5px] text-muted">
                            {list.cards.map((card) => card.title).join(' · ')}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRestoreList(list.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPending({
                              type: 'list',
                              id: list.id,
                              title: list.title,
                              cardCount: list.cards.length,
                            })
                          }
                          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Delete forever
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {archivedCards.length > 0 ? (
              <section aria-labelledby="archived-cards-heading">
                <h3
                  id="archived-cards-heading"
                  className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
                >
                  Archived cards ({archivedCards.length})
                </h3>
                <ul className="mt-2.5 space-y-2">
                  {archivedCards.map(({ card, listTitle }) => (
                    <li
                      key={card.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-[13.5px] font-bold text-ink">{card.title}</p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                          {listTitle}
                          {card.archivedAt ? ` · archived ${formatTimestamp(card.archivedAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRestoreCard(card.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => setPending({ type: 'card', id: card.id, title: card.title })}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Delete forever
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        )}
      </div>

      {pending ? (
        <ConfirmDialog
          title={pending.type === 'card' ? 'Delete this card forever?' : 'Delete this list forever?'}
          description={
            pending.type === 'card' ? (
              <>
                <span className="font-semibold text-ink">“{pending.title}”</span> will be removed
                from this browser. This cannot be undone.
              </>
            ) : (
              <>
                <span className="font-semibold text-ink">“{pending.title}”</span> and its{' '}
                {pending.cardCount} {pending.cardCount === 1 ? 'card' : 'cards'} will be removed
                from this browser. This cannot be undone.
              </>
            )
          }
          confirmLabel="Delete forever"
          onConfirm={() => {
            if (pending.type === 'card') onDeleteCardForever(pending.id);
            else onDeleteListForever(pending.id);
            setPending(null);
          }}
          onClose={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}
