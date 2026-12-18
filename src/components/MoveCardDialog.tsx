import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import type { KandoState } from '../types';
import { findCard } from '../lib/boardState';
import { Modal } from './Modal';

interface MoveCardDialogProps {
  workspace: KandoState;
  sourceBoardId: string;
  cardId: string;
  mode?: 'move' | 'copy';
  onClose: () => void;
  onMove: (targetBoardId: string, targetListId: string) => void;
}

export function MoveCardDialog({
  workspace,
  sourceBoardId,
  cardId,
  mode = 'move',
  onClose,
  onMove,
}: MoveCardDialogProps) {
  const sourceBoard = workspace.boards.find((board) => board.id === sourceBoardId) ?? null;
  const card = findCard(workspace, sourceBoardId, cardId);
  const boards = useMemo(
    () => workspace.boards.filter((board) => !board.archived),
    [workspace.boards],
  );
  const [targetBoardId, setTargetBoardId] = useState(sourceBoardId);
  const targetBoard = boards.find((board) => board.id === targetBoardId) ?? null;
  const targetLists = targetBoard ? targetBoard.lists.filter((list) => !list.archived) : [];

  const [targetListId, setTargetListId] = useState(() => {
    const sourceList = sourceBoard?.lists.find((list) => list.cards.some((item) => item.id === cardId));
    const candidates = sourceBoard
      ? sourceBoard.lists.filter((list) => !list.archived && list.id !== sourceList?.id)
      : [];
    return candidates[0]?.id ?? sourceBoard?.lists.find((list) => !list.archived)?.id ?? '';
  });

  useEffect(() => {
    if (!targetLists.some((list) => list.id === targetListId)) {
      setTargetListId(targetLists[0]?.id ?? '');
    }
  }, [targetLists, targetListId]);

  const canMove = Boolean(card) && Boolean(targetBoard) && Boolean(targetListId);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canMove) return;
    onMove(targetBoardId, targetListId);
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="move-card-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[500px] max-sm:rounded-[24px]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <ArrowRightLeft size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                {mode === 'copy' ? 'Copy card' : 'Move card'}
              </p>
              <h2
                id="move-card-title"
                className="font-display text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                {card
                  ? `${mode === 'copy' ? 'Copy' : 'Move'} “${card.title}”`
                  : mode === 'copy'
                    ? 'Copy card'
                    : 'Move card'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
                            aria-label={mode === 'copy' ? 'Close copy card dialog' : 'Close move card dialog'}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-4 sm:px-7">
          <p className="text-xs leading-relaxed text-muted">
            Pick a board and list. Labels and members with matching names travel with the card.
            {mode === 'copy' ? ' The original card stays where it is.' : ''}
          </p>
          <label className="mt-4 block">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Target board
            </span>
            <select
              value={targetBoardId}
              onChange={(event) => setTargetBoardId(event.target.value)}
              className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
            >
              {boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.title}
                  {board.id === sourceBoardId ? ' (this board)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="mt-4 block">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Target list
            </span>
            <select
              value={targetListId}
              onChange={(event) => setTargetListId(event.target.value)}
              disabled={targetLists.length === 0}
              className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-50"
            >
              {targetLists.length === 0 ? (
                <option value="">No active lists</option>
              ) : (
                targetLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.title}
                  </option>
                ))
              )}
            </select>
          </label>
          {targetLists.length === 0 ? (
            <p className="mt-2 text-xs font-semibold text-ember-strong" role="alert">
              That board has no active lists. Add a list there first.
            </p>
          ) : null}
        </div>

        <div className="flex flex-none items-center justify-end gap-2 border-t border-line/80 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition hover:bg-canvas"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canMove}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            {mode === 'copy' ? 'Copy card' : 'Move card'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
