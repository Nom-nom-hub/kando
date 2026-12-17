import { useState, type FormEvent } from 'react';
import {
  Archive,
  Copy,
  Download,
  Plus,
  Save,
  Settings2,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Board, KandoState } from '../types';
import {
  addLabel,
  addMember,
  deleteLabel,
  deleteMember,
  recolorLabel,
  recolorMember,
  renameBoard,
  renameLabel,
  renameMember,
  setBoardDescription,
} from '../lib/boardState';
import { LABEL_COLORS, nextMemberColor } from '../lib/labels';
import { MemberAvatar } from './MemberAvatar';
import { Modal } from './Modal';

interface BoardSettingsDialogProps {
  board: Board;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onExportCsv: () => void;
}

export function BoardSettingsDialog({
  board,
  onClose,
  onChange,
  onDuplicate,
  onArchive,
  onExportCsv,
}: BoardSettingsDialogProps) {
  const [title, setTitle] = useState(board.title);
  const [description, setDescription] = useState(board.description);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<string>(LABEL_COLORS[0]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberColor, setNewMemberColor] = useState<string>(
    nextMemberColor(board.members.length),
  );

  const detailsChanged =
    title.trim().length > 0 &&
    (title.trim() !== board.title || description.trim() !== board.description);

  const saveDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detailsChanged) return;
    onChange((state) => {
      let next = renameBoard(state, board.id, title);
      next = setBoardDescription(next, board.id, description);
      return next;
    }, 'Update board details');
  };

  const addLabelSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newLabelName.trim();
    if (!name) return;
    onChange((state) => addLabel(state, board.id, name, newLabelColor), `Add label “${name}”`);
    setNewLabelName('');
  };

  const addMemberSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newMemberName.trim();
    if (!name) return;
    onChange((state) => addMember(state, board.id, name, newMemberColor), `Add member ${name}`);
    setNewMemberName('');
    setNewMemberColor(nextMemberColor(board.members.length + 1));
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="board-settings-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[760px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-5 sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Settings2 size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                {board.title}
              </p>
              <h2
                id="board-settings-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Board settings
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close board settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          {/* Details */}
          <section aria-labelledby="board-details-heading">
            <h3
              id="board-details-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Details
            </h3>
            <form onSubmit={saveDetails} className="mt-2.5 space-y-3">
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Board title</span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={80}
                  className="mt-1 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-semibold text-ink transition focus:border-ember-strong"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Board description</span>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={200}
                  className="mt-1 w-full resize-none rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink transition focus:border-ember-strong"
                />
              </label>
              <button
                type="submit"
                disabled={!detailsChanged}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Save size={14} aria-hidden="true" />
                Save details
              </button>
            </form>
          </section>

          {/* Labels */}
          <section aria-labelledby="board-labels-heading">
            <div className="flex items-center gap-2">
              <Tag size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-labels-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Labels ({board.labels.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Rename, recolour, or delete labels. Deleting a label removes it from every card on
              this board.
            </p>
            {board.labels.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No labels yet. Add one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.labels.map((label) => (
                  <li
                    key={label.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <input
                      type="color"
                      value={label.color}
                      onChange={(event) =>
                        onChange(
                          (state) => recolorLabel(state, board.id, label.id, event.target.value),
                          `Recolour label ${label.name}`,
                        )
                      }
                      aria-label={`Label colour: ${label.name}`}
                      className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                    />
                    <input
                      key={`${label.id}-${label.name}`}
                      defaultValue={label.name}
                      aria-label={`Label name: ${label.name}`}
                      maxLength={30}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== label.name) {
                          onChange(
                            (state) => renameLabel(state, board.id, label.id, next),
                            `Rename label ${label.name}`,
                          );
                        } else {
                          event.target.value = label.name;
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-9 min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-semibold text-ink transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <button
                      type="button"
                      aria-label={`Delete label: ${label.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteLabel(state, board.id, label.id),
                          `Delete label ${label.name}`,
                        )
                      }
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addLabelSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={newLabelColor}
                onChange={(event) => setNewLabelColor(event.target.value)}
                aria-label="New label colour"
                className="h-10 w-11 shrink-0 cursor-pointer rounded-xl border border-line bg-surface p-1"
              />
              <label htmlFor="new-label-name" className="sr-only">
                New label name
              </label>
              <input
                id="new-label-name"
                value={newLabelName}
                onChange={(event) => setNewLabelName(event.target.value)}
                maxLength={30}
                placeholder="New label name…"
                autoComplete="off"
                className="h-10 min-w-[140px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newLabelName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add label
              </button>
            </form>
          </section>

          {/* Members */}
          <section aria-labelledby="board-members-heading">
            <div className="flex items-center gap-2">
              <Users size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-members-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Members ({board.members.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              A local people list for this board. Add a member here or from card detail, then
              assign them to cards.
            </p>
            {board.members.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No members yet. Add one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <MemberAvatar member={member} size="md" />
                    <input
                      key={`${member.id}-${member.name}`}
                      defaultValue={member.name}
                      aria-label={`Member name: ${member.name}`}
                      maxLength={40}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== member.name) {
                          onChange(
                            (state) => renameMember(state, board.id, member.id, next),
                            `Rename member ${member.name}`,
                          );
                        } else {
                          event.target.value = member.name;
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-9 min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-semibold text-ink transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <input
                      type="color"
                      value={member.color}
                      onChange={(event) =>
                        onChange(
                          (state) => recolorMember(state, board.id, member.id, event.target.value),
                          `Recolour member ${member.name}`,
                        )
                      }
                      aria-label={`Member colour: ${member.name}`}
                      className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                    />
                    <button
                      type="button"
                      aria-label={`Delete member: ${member.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteMember(state, board.id, member.id),
                          `Delete member ${member.name}`,
                        )
                      }
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addMemberSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={newMemberColor}
                onChange={(event) => setNewMemberColor(event.target.value)}
                aria-label="New member colour"
                className="h-10 w-11 shrink-0 cursor-pointer rounded-xl border border-line bg-surface p-1"
              />
              <label htmlFor="new-member-name" className="sr-only">
                New member name
              </label>
              <input
                id="new-member-name"
                value={newMemberName}
                onChange={(event) => setNewMemberName(event.target.value)}
                maxLength={40}
                placeholder="New member name…"
                autoComplete="off"
                className="h-10 min-w-[140px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newMemberName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add member
              </button>
            </form>
          </section>

          {/* Board actions */}
          <section aria-labelledby="board-actions-heading">
            <h3
              id="board-actions-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Board actions
            </h3>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onDuplicate}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Copy size={14} aria-hidden="true" />
                Duplicate board
              </button>
              <button
                type="button"
                onClick={onExportCsv}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Download size={14} aria-hidden="true" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={onArchive}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Archive size={14} aria-hidden="true" />
                Archive board
              </button>
            </div>
          </section>
        </div>

        <div className="flex flex-none items-center justify-end border-t border-line/80 px-5 py-4 sm:px-7">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
