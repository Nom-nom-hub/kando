import { Plug, X } from 'lucide-react';
import { Modal } from './Modal';
import { IntegrationsPanel } from './IntegrationsPanel';

interface IntegrationsDialogProps {
  onClose: () => void;
}

/** Admin-only dialog for workspace integrations (webhooks, Slack, GitHub). */
export function IntegrationsDialog({ onClose }: IntegrationsDialogProps) {
  return (
    <Modal
      onClose={onClose}
      labelledBy="integrations-title"
      overlayClassName="max-sm:p-2"
      panelClassName="max-w-[820px] max-sm:max-h-[96dvh] max-sm:rounded-[22px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Plug size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Workspace Admin
              </p>
              <h2
                id="integrations-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Integrations
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close integrations"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="kando-scroll mt-4 flex-1 overflow-y-auto px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:px-7 sm:pb-6">
          <IntegrationsPanel />
        </div>
      </div>
    </Modal>
  );
}
