import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Inbox, Plus, X } from 'lucide-react';
import type { KandoState } from '../types';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';
import { Modal } from './Modal';

interface QuickCaptureDialogProps {
  workspace: KandoState;
  defaultBoardId?: string;
  defaultListId?: string;
  defaultDueDate?: string;
  onClose: () => void;
  onCapture: (title: string, boardId: string, listId: string, dueDate?: string) => void;
  onCaptureFromTemplate: (
    templateId: string,
    boardId: string,
    listId: string,
    dueDate?: string,
  ) => void;
}

export function QuickCaptureDialog({
  workspace,
  defaultBoardId,
  defaultListId,
  defaultDueDate,
  onClose,
  onCapture,
  onCaptureFromTemplate,
}: QuickCaptureDialogProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const boards = useMemo(
    () => getWorkspaceBoards(workspace, activeWorkspace.id).filter((board) => !board.archived),
    [workspace, activeWorkspace.id],
  );
  const initialBoard =
    boards.find((board) => board.id === defaultBoardId) ?? boards[0] ?? null;
  const initialList =
    initialBoard?.lists.find(
      (list) => !list.archived && (list.id === defaultListId || !defaultListId),
    ) ??
    initialBoard?.lists.find((list) => !list.archived) ??
    null;

  const [title, setTitle] = useState('');
  const [boardId, setBoardId] = useState(initialBoard?.id ?? '');
  const [listId, setListId] = useState(initialList?.id ?? '');
  const [dueDate, setDueDate] = useState(defaultDueDate ?? '');
  const [templateId, setTemplateId] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const board = boards.find((item) => item.id === boardId) ?? null;
  const activeLists = board ? board.lists.filter((list) => !list.archived) : [];
  const templates = board?.cardTemplates ?? [];

  useEffect(() => {
    if (!boards.some((item) => item.id === boardId)) {
      const nextBoard = boards.find((item) => item.id === defaultBoardId) ?? boards[0] ?? null;
      setBoardId(nextBoard?.id ?? '');
    }
  }, [boards, boardId, defaultBoardId]);

  useEffect(() => {
    if (!activeLists.some((list) => list.id === listId)) {
      setListId(activeLists[0]?.id ?? '');
    }
  }, [activeLists, listId]);

  const canCapture =
    (title.trim().length > 0 || templateId.length > 0) && Boolean(board) && Boolean(listId);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCapture || !board) return;
    if (templateId) onCaptureFromTemplate(templateId, board.id, listId, dueDate || undefined);
    else onCapture(title.trim(), board.id, listId, dueDate || undefined);
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="quick-capture-title"
      initialFocusRef={inputRef}
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[520px] max-sm:rounded-[24px]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Inbox size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Inbox
              </p>
              <h2
                id="quick-capture-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Quick capture
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick capture"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-4 sm:px-7">
          {boards.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/50 px-4 py-6 text-center text-sm text-muted">
              Create a board first, then capture cards into it.
            </p>
          ) : (
            <>
              <label className="block">
                <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                  Card title
                </span>
                <input
                  ref={inputRef}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={140}
                  placeholder="What needs doing?"
                  autoComplete="off"
                  className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
                />
              </label>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                    Board
                  </span>
                  <select
                    value={boardId}
                    onChange={(event) => {
                      setBoardId(event.target.value);
                      setTemplateId('');
                    }}
                    className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
                  >
                    {boards.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                    List
                  </span>
                  <select
                    value={listId}
                    onChange={(event) => setListId(event.target.value)}
                    disabled={activeLists.length === 0}
                    className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong disabled:opacity-50"
                  >
                    {activeLists.length === 0 ? (
                      <option value="">No lists yet</option>
                    ) : (
                      activeLists.map((list) => (
                        <option key={list.id} value={list.id}>
                          {list.title}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              </div>
              <label className="mt-4 block">
                <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                  Due date <span className="font-semibold normal-case tracking-normal text-muted">(optional)</span>
                </span>
                <input
                  type="date"
                  aria-label="Due date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
                />
              </label>
              {templates.length > 0 ? (
                <label className="mt-4 block">
                  <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                    From template
                  </span>
                  <select
                    aria-label="From template"
                    value={templateId}
                    onChange={(event) => setTemplateId(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
                  >
                    <option value="">Blank card</option>
                    {templates.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {activeLists.length === 0 ? (
                <p className="mt-2 text-xs font-semibold text-ember-strong" role="alert">
                  This board has no active lists. Add a list on the board first.
                </p>
              ) : (
                <p className="mt-3 text-xs leading-relaxed text-muted">
                  The card lands at the end of the chosen list. Press Q anywhere to open this box.
                </p>
              )}
            </>
          )}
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
            disabled={!canCapture}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            <Plus size={16} aria-hidden="true" />
            Capture card
          </button>
        </div>
      </form>
    </Modal>
  );
}
