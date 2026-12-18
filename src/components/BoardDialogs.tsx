import { useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import type { BackgroundId, Board } from '../types';
import { BACKGROUNDS, getBackground } from '../lib/backgrounds';
import { BoardArt } from './Brand';
import { Modal } from './Modal';

interface BackgroundPickerProps {
  value: BackgroundId;
  onChange: (background: BackgroundId) => void;
}

export function BackgroundPicker({ value, onChange }: BackgroundPickerProps) {
  return (
    <div role="group" aria-label="Board cover presets" className="grid grid-cols-4 gap-2.5 sm:gap-3">
      {BACKGROUNDS.map((background) => {
        const selected = background.id === value;
        return (
          <button
            key={background.id}
            type="button"
            aria-pressed={selected}
            aria-label={`${background.name} cover`}
            onClick={() => onChange(background.id)}
            className="group min-w-0 text-left"
          >
            <span
              className={`relative block aspect-[4/3] overflow-hidden rounded-[16px] border transition duration-200 ${
                selected
                  ? 'border-transparent ring-2 ring-ink ring-offset-2 ring-offset-surface'
                  : 'border-black/5 group-hover:-translate-y-0.5 group-hover:shadow-card'
              }`}
              style={{ background: background.css }}
            >
              <BoardArt
                art={background.art}
                className="absolute inset-0 h-full w-full text-white/85"
              />
              {selected ? (
                <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-white text-ink shadow-sm">
                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                </span>
              ) : null}
            </span>
            <span
              className={`mt-1.5 block break-words text-center text-[11.5px] font-semibold leading-snug transition-colors ${
                selected ? 'text-ink' : 'text-muted group-hover:text-ink'
              }`}
            >
              {background.name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export interface NewBoardInput {
  title: string;
  description: string;
  background: BackgroundId;
}

interface CreateBoardDialogProps {
  suggestedBackground?: BackgroundId;
  onClose: () => void;
  onCreate: (input: NewBoardInput) => void;
}

export function CreateBoardDialog({
  suggestedBackground = 'grove',
  onClose,
  onCreate,
}: CreateBoardDialogProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [background, setBackground] = useState<BackgroundId>(suggestedBackground);
  const titleRef = useRef<HTMLInputElement>(null);
  const canCreate = title.trim().length > 0;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCreate) return;
    onCreate({ title: title.trim(), description: description.trim(), background });
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="create-board-title"
      initialFocusRef={titleRef}
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[570px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[92dvh]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-center justify-between px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
            <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
            New board
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new board dialog"
            className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-3 pt-1 sm:px-7">
          <h2
            id="create-board-title"
            className="font-display text-[30px] font-semibold leading-tight tracking-[-0.025em] text-ink"
          >
            What are you planning?
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            Give it a name now. You can change everything later.
          </p>

          <label className="mt-5 block">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Board title
            </span>
            <input
              ref={titleRef}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              placeholder="e.g. Website refresh"
              autoComplete="off"
              className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
            />
          </label>

          <label className="mt-4 block">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Short description{' '}
              <span className="font-medium normal-case tracking-normal text-muted">(optional)</span>
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              maxLength={160}
              placeholder="What is this board for?"
              className="mt-1.5 w-full resize-none rounded-2xl border border-line bg-surface px-4 py-3 text-sm leading-relaxed text-ink transition placeholder:text-muted focus:border-ember-strong"
            />
          </label>

          <fieldset className="mt-5">
            <legend className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Cover
            </legend>
            <div className="mt-2.5">
              <BackgroundPicker value={background} onChange={setBackground} />
            </div>
          </fieldset>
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
            disabled={!canCreate}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            Create board
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface CoverPickerDialogProps {
  board: Board;
  onClose: () => void;
  onApply: (background: BackgroundId) => void;
}

export function CoverPickerDialog({ board, onClose, onApply }: CoverPickerDialogProps) {
  const [selected, setSelected] = useState<BackgroundId>(board.background);
  const active = getBackground(selected);

  return (
    <Modal
      onClose={onClose}
      labelledBy="cover-dialog-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[570px] max-sm:rounded-[24px]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-center justify-between px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
            <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
            Board cover
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cover picker"
            className="grid h-9 w-9 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-1 sm:px-7">
          <h2
            id="cover-dialog-title"
            className="font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink"
          >
            Choose a mood for this board
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted">
            Pick a cover for <span className="font-semibold text-ink-soft">{board.title}</span>. It
            also sets the canvas behind your lists.
          </p>

          <div
            className="relative mt-5 hidden h-24 overflow-hidden rounded-[20px] sm:block"
            style={{ background: active.css }}
          >
            <BoardArt art={active.art} className="absolute inset-0 h-full w-full text-white/80" />
            <span className="absolute bottom-3 left-4 rounded-full bg-black/60 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
              {active.name}
            </span>
          </div>

          <div className="mt-5">
            <BackgroundPicker value={selected} onChange={setSelected} />
          </div>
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
            type="button"
            disabled={selected === board.background}
            onClick={() => onApply(selected)}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            Use this cover
          </button>
        </div>
      </div>
    </Modal>
  );
}
