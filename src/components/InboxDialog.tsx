import { useMemo } from 'react';
import { AlarmClock, CalendarClock, Inbox, UserRound, X } from 'lucide-react';
import type { DigestCard, KandoState } from '../types';
import { formatDueDate } from '../lib/date';
import { buildDigest } from '../lib/digest';
import { Modal } from './Modal';

interface InboxDialogProps {
  workspace: KandoState;
  displayName: string;
  onClose: () => void;
  onJump: (boardId: string, cardId: string) => void;
}

interface DigestSectionProps {
  title: string;
  description: string;
  items: DigestCard[];
  icon: React.ReactNode;
  tone: 'assigned' | 'overdue' | 'soon';
  emptyText: string;
  onJump: (boardId: string, cardId: string) => void;
}

function DigestSection({
  title,
  description,
  items,
  icon,
  tone,
  emptyText,
  onJump,
}: DigestSectionProps) {
  const badgeClasses =
    tone === 'overdue'
      ? 'bg-[#FCE5DF] text-[#9F2C16]'
      : tone === 'soon'
        ? 'bg-[#FBF0D2] text-[#71500A]'
        : 'bg-fern-soft text-fern';
  return (
    <section aria-labelledby={`digest-${tone}`}>
      <div className="flex items-center gap-2.5">
        <span className={`grid h-8 w-8 place-items-center rounded-xl ${badgeClasses}`}>{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 id={`digest-${tone}`} className="text-[14px] font-bold text-ink">
            {title}
            <span className="ml-2 rounded-full bg-ink/[0.06] px-2 py-0.5 text-[11px] font-bold text-ink-soft">
              {items.length}
            </span>
          </h3>
          <p className="text-[11.5px] text-muted">{description}</p>
        </div>
      </div>
      {items.length === 0 ? (
        <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
          {emptyText}
        </p>
      ) : (
        <ul className="mt-2.5 space-y-1.5">
          {items.map((item) => (
            <li key={`${item.boardId}-${item.cardId}`}>
              <button
                type="button"
                onClick={() => onJump(item.boardId, item.cardId)}
                className="flex w-full items-start justify-between gap-3 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-left transition hover:border-line-strong hover:bg-canvas/60"
              >
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[13px] font-bold leading-snug text-ink">
                    {item.cardTitle}
                  </span>
                  <span className="mt-0.5 block break-words text-[11.5px] font-semibold leading-snug text-muted">
                    {item.boardTitle} · {item.listTitle}
                  </span>
                </span>
                {item.dueDate ? (
                  <span
                    className={`inline-flex h-6 shrink-0 items-center rounded-lg px-2 text-[11px] font-bold ${
                      item.state === 'overdue'
                        ? 'bg-[#FCE5DF] text-[#9F2C16]'
                        : 'bg-[#FBF0D2] text-[#71500A]'
                    }`}
                  >
                    {formatDueDate(item.dueDate)}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function InboxDialog({ workspace, displayName, onClose, onJump }: InboxDialogProps) {
  const digest = useMemo(
    () => buildDigest(workspace, new Date(), displayName),
    [workspace, displayName],
  );

  return (
    <Modal
      onClose={onClose}
      labelledBy="inbox-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[700px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[88dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Inbox size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Across all boards
              </p>
              <h2
                id="inbox-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Inbox &amp; digest
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inbox"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          <DigestSection
            title="Assigned to you"
            description={`Cards assigned to ${displayName} on any board.`}
            items={digest.assigned}
            icon={<UserRound size={16} aria-hidden="true" />}
            tone="assigned"
            emptyText={`No cards are assigned to ${displayName} yet. Add a member with this name on a board, then assign cards to them.`}
            onJump={onJump}
          />
          <DigestSection
            title="Overdue"
            description="Past the due date and not ticked done."
            items={digest.overdue}
            icon={<AlarmClock size={16} aria-hidden="true" />}
            tone="overdue"
            emptyText="Nothing is overdue. Lovely."
            onJump={onJump}
          />
          <DigestSection
            title="Due in the next 3 days"
            description="Today through three days from now, not ticked done."
            items={digest.dueSoon}
            icon={<CalendarClock size={16} aria-hidden="true" />}
            tone="soon"
            emptyText="Nothing is due in the next three days."
            onJump={onJump}
          />
        </div>
      </div>
    </Modal>
  );
}
