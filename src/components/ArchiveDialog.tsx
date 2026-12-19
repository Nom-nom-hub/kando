import { useState } from 'react';
import { Archive, RotateCcw, Trash2, X } from 'lucide-react';
import type { KandoState } from '../types';
import { formatTimestamp } from '../lib/date';
import { getArchivedCards, getArchivedLists } from '../lib/views';
import { ConfirmDialog, Modal } from './Modal';

interface ArchiveDialogProps {
  workspace: KandoState;
  onClose: () => void;
  onRestoreBoard: (boardId: string) => void;
  onDeleteBoardForever: (boardId: string) => void;
  onOpenBoardArchive: (boardId: string) => void;
}

export function ArchiveDialog({
  workspace,
  onClose,
  onRestoreBoard,
  onDeleteBoardForever,
  onOpenBoardArchive,
}: ArchiveDialogProps) {
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const archivedBoards = workspace.boards.filter((board) => board.archived);
  const boardsWithArchive = workspace.boards
    .filter((board) => !board.archived)
    .map((board) => ({
      board,
      cards: getArchivedCards(board).length,
      lists: getArchivedLists(board).length,
    }))
    .filter((item) => item.cards + item.lists > 0);

  return (
    <>
      <Modal
        onClose={onClose}
        labelledBy="archive-dialog-title"
        overlayClassName="max-sm:p-3"
        panelClassName="max-w-[680px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[88dvh]"
      >
        <div className="flex min-h-0 flex-col">
          <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
                <Archive size={19} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                  Workspace archive
                </p>
                <h2
                  id="archive-dialog-title"
                  className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
                >
                  Archived boards &amp; items
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close archive"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="kando-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
            <section aria-labelledby="archived-boards-heading">
              <h3
                id="archived-boards-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Archived boards ({archivedBoards.length})
              </h3>
              {archivedBoards.length === 0 ? (
                <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-4 text-xs text-muted">
                  No archived boards. Archive a board from its menu on the home page.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {archivedBoards.map((board) => (
                    <li
                      key={board.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-[13.5px] font-bold text-ink">{board.title}</p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                          {board.lists.length} {board.lists.length === 1 ? 'list' : 'lists'}
                          {board.archivedAt ? ` · archived ${formatTimestamp(board.archivedAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onRestoreBoard(board.id)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete({ id: board.id, title: board.title })}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          Delete forever
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section aria-labelledby="board-archives-heading">
              <h3
                id="board-archives-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Archived cards and lists on boards
              </h3>
              {boardsWithArchive.length === 0 ? (
                <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-4 text-xs text-muted">
                  No archived cards or lists on active boards.
                </p>
              ) : (
                <ul className="mt-2.5 space-y-2">
                  {boardsWithArchive.map(({ board, cards, lists }) => (
                    <li
                      key={board.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="break-words text-[13.5px] font-bold text-ink">{board.title}</p>
                        <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                          {cards} {cards === 1 ? 'card' : 'cards'} · {lists}{' '}
                          {lists === 1 ? 'list' : 'lists'} archived
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenBoardArchive(board.id);
                        }}
                        className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
                      >
                        Open archive
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </Modal>

      {pendingDelete ? (
        <ConfirmDialog
          title="Delete this board forever?"
          description={
            <>
              <span className="font-semibold text-ink">“{pendingDelete.title}”</span> and everything
              on it will be removed from your workspace. This cannot be undone.
            </>
          }
          confirmLabel="Delete forever"
          onConfirm={() => {
            onDeleteBoardForever(pendingDelete.id);
            setPendingDelete(null);
          }}
          onClose={() => setPendingDelete(null)}
        />
      ) : null}
    </>
  );
}
