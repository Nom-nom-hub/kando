import { ArrowRight, LayoutTemplate, X } from 'lucide-react';
import { TEMPLATES } from '../lib/templates';
import { getBackground } from '../lib/backgrounds';
import { BoardArt } from './Brand';
import { Modal } from './Modal';

interface TemplatesDialogProps {
  onClose: () => void;
  onCreate: (templateId: string) => void;
}

export function TemplatesDialog({ onClose, onCreate }: TemplatesDialogProps) {
  return (
    <Modal
      onClose={onClose}
      labelledBy="templates-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[980px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <LayoutTemplate size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Templates
              </p>
              <h2
                id="templates-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Start from a ready board
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          <p className="text-sm leading-relaxed text-muted">
            Pick a starting point. Every template creates a new board with realistic lists, cards,
            labels, and checklists. You can change everything later.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map((template) => {
              const background = getBackground(template.background);
              const cardCount = template.lists.reduce((total, list) => total + list.cards.length, 0);
              return (
                <article
                  key={template.id}
                  className="flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-line bg-paper shadow-card"
                >
                  <div
                    className="relative h-24 w-full overflow-hidden"
                    style={{ background: background.css }}
                  >
                    <BoardArt
                      art={background.art}
                      className="absolute inset-0 h-full w-full text-white/80"
                    />
                    <span className="absolute bottom-2.5 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white backdrop-blur-sm">
                      {template.lists.length} lists · {cardCount} cards
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <h3 className="font-display text-[21px] font-semibold leading-tight tracking-[-0.015em] text-ink">
                      {template.name}
                    </h3>
                    <p className="mt-1 text-[12px] font-bold text-ember-strong">{template.tagline}</p>
                    <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-muted">
                      {template.description}
                    </p>
                    <button
                      type="button"
                      onClick={() => onCreate(template.id)}
                      aria-label={`Use template: ${template.name}`}
                      className="mt-4 inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                    >
                      Use template
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
