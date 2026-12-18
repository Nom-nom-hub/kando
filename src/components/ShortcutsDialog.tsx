import { Keyboard, X } from 'lucide-react';
import { Modal } from './Modal';

interface ShortcutsDialogProps {
  onClose: () => void;
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl', 'K'], label: 'Open quick search: find cards and commands (Cmd+K on Mac)' },
  { keys: ['?'], label: 'Open this shortcut sheet' },
  { keys: ['Q'], label: 'Quick capture a card to any board and list' },
  { keys: ['N'], label: 'New card in the focused list' },
  { keys: ['L'], label: 'New list on the current board' },
  { keys: ['F'], label: 'Focus the board filters' },
  { keys: ['/'], label: 'Focus the card search box' },
  { keys: ['1'], label: 'Switch to Board view' },
  { keys: ['2'], label: 'Switch to List view' },
  { keys: ['3'], label: 'Switch to Calendar view' },
  { keys: ['4'], label: 'Switch to Archive view' },
  { keys: ['5'], label: 'Switch to Dashboard view' },
  { keys: ['6'], label: 'Switch to Timeline view' },
  { keys: ['Alt', '1'], label: 'Show or hide the Inbox pane' },
  { keys: ['Alt', '2'], label: 'Show or hide the Planner pane' },
  { keys: ['Alt', '3'], label: 'Show or hide the Board pane' },
  { keys: ['Ctrl', 'Z'], label: 'Undo the last change (Cmd+Z on Mac)' },
  { keys: ['Ctrl', 'Shift', 'Z'], label: 'Redo the last undone change (or Ctrl+Y)' },
  { keys: ['Esc'], label: 'Close a modal, menu, or cancel an edit' },
  { keys: ['Enter'], label: 'Save a title, add a card from the composer, or open the focused card' },
  { keys: ['Space'], label: 'Pick up or drop a card or list with the keyboard' },
];

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  return (
    <Modal
      onClose={onClose}
      labelledBy="shortcuts-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[560px] max-sm:max-h-[92dvh] max-sm:rounded-[24px]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Keyboard size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Keyboard
              </p>
              <h2
                id="shortcuts-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Shortcut sheet
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          <p className="text-xs leading-relaxed text-muted">
            Shortcuts do not fire while you type in a field. On Mac, use Cmd instead of Ctrl.
          </p>
          <ul className="mt-4 divide-y divide-line/70">
            {SHORTCUTS.map((shortcut) => (
              <li key={shortcut.label} className="flex items-center justify-between gap-4 py-2.5">
                <span className="text-[13px] font-semibold text-ink-soft">{shortcut.label}</span>
                <span className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <kbd
                      key={key}
                      className="rounded-lg border border-line-strong bg-paper px-2 py-1 text-[11px] font-bold text-ink shadow-[0_1px_0_rgba(28,35,31,0.08)]"
                    >
                      {key}
                    </kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
