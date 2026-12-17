import { useRef, useState, type FormEvent } from 'react';
import { Lock, RotateCcw, Settings2, X } from 'lucide-react';
import { Modal } from './Modal';

interface SettingsDialogProps {
  displayName: string;
  onClose: () => void;
  onSaveName: (name: string) => void;
  onRequestReset: () => void;
}

export function SettingsDialog({
  displayName,
  onClose,
  onSaveName,
  onRequestReset,
}: SettingsDialogProps) {
  const [name, setName] = useState(displayName);
  const nameRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSaveName(name);
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="settings-title"
      initialFocusRef={nameRef}
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[510px] max-sm:rounded-[24px]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between px-5 pt-5 sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Settings2 size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Settings
              </p>
              <h2
                id="settings-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Make Kando yours
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-2 pt-4 sm:px-7">
          <label className="block">
            <span className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Your name
            </span>
            <input
              ref={nameRef}
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              placeholder="You"
              autoComplete="off"
              className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-white px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
            />
            <span className="mt-1.5 block text-xs leading-relaxed text-muted">
              New comments use this name. Leave it blank to use “You”. Existing comments keep the
              name they were written with.
            </span>
          </label>

          <div className="mt-6 rounded-[22px] border border-line bg-paper p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ember-soft text-ember-strong">
                <RotateCcw size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-ink">Reset sample data</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Replace every board in this browser with the three original sample boards. Use
                  this for a clean demo or a fresh start.
                </p>
                <button
                  type="button"
                  onClick={onRequestReset}
                  className="mt-3 inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-white px-4 text-[13px] font-semibold text-ink transition hover:border-ember/40 hover:bg-ember-soft/50"
                >
                  Reset sample data
                </button>
              </div>
            </div>
          </div>

          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
            <Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            Kando is local-first. Your boards and settings live in this browser with IndexedDB.
            There is no account and nothing is sent to a server.
          </p>
        </div>

        <div className="flex flex-none items-center justify-end gap-2 border-t border-line/80 px-5 py-4 sm:px-7">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full border border-line-strong bg-white px-5 text-sm font-semibold text-ink transition hover:bg-canvas"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
