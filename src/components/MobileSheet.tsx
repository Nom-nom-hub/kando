import { useId, type ReactNode, type RefObject } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import { Modal } from './Modal';

interface MobileSheetProps {
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/** Bottom sheet used for filters and search on phones. */
export function MobileSheet({
  onClose,
  title,
  children,
  footer,
  initialFocusRef,
}: MobileSheetProps) {
  const titleId = useId();
  return (
    <Modal
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={initialFocusRef}
      overlayClassName="kando-sheet-overlay"
      panelClassName="kando-sheet-panel max-w-[560px] sm:max-h-[88dvh] sm:rounded-[28px]"
    >
      <div className="flex min-h-0 flex-1 flex-col sm:max-h-[88dvh]">
        <div className="flex flex-none items-center justify-between gap-3 border-b border-line/80 px-4 pb-3 pt-3 sm:px-5">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
              Options
            </p>
            <h2
              id={titleId}
              className="break-words font-display text-[21px] font-semibold leading-tight tracking-[-0.02em] text-ink"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sheet"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {children}
        </div>
        {footer ? (
          <div className="kando-sheet-footer flex flex-none items-center gap-2 border-t border-line/80 bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-5 sm:pb-3">
            {footer}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export function MobileFilterButton({
  onClick,
  label = 'Filter',
  activeCount = 0,
  icon,
  expanded,
}: {
  onClick: () => void;
  label?: string;
  activeCount?: number;
  icon?: ReactNode;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      data-testid="mobile-filter-button"
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
      className={`mobile-filter-button inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[13px] font-bold transition ${
        activeCount > 0
          ? 'border-ink bg-ink text-paper'
          : 'border-line-strong bg-surface text-ink'
      }`}
    >
      {icon ?? <SlidersHorizontal size={16} aria-hidden="true" />}
      <span>{label}</span>
      {activeCount > 0 ? (
        <span
          data-testid="mobile-filter-count"
          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-bold leading-none ${
            activeCount > 0 ? 'bg-paper/20 text-paper' : 'bg-ink/[0.08] text-ink-soft'
          }`}
        >
          {activeCount}
        </span>
      ) : null}
    </button>
  );
}

export interface MobileChipItem {
  key: string;
  label: string;
  onRemove: () => void;
}

export function MobileChipsRow({
  items,
  ariaLabel = 'Active filters',
}: {
  items: MobileChipItem[];
  ariaLabel?: string;
}) {
  if (items.length === 0) return null;
  return (
    <div
      aria-label={ariaLabel}
      className="kando-chip-row flex flex-nowrap items-center gap-1.5 overflow-x-auto px-4 pb-2 md:hidden"
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.onRemove}
          aria-label={`Remove filter: ${item.label}`}
          className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-ink/[0.07] px-3 text-[13px] font-bold text-ink-soft transition hover:bg-ember-soft hover:text-ember-strong"
        >
          {item.label}
          <X size={14} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

export function MobileSheetFooter({
  onReset,
  onApply,
  resetLabel = 'Reset',
  applyLabel = 'Apply',
  resetDisabled = false,
}: {
  onReset: () => void;
  onApply: () => void;
  resetLabel?: string;
  applyLabel?: string;
  resetDisabled?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onReset}
        disabled={resetDisabled}
        className="inline-flex h-11 flex-1 items-center justify-center rounded-full border border-line-strong bg-surface px-4 text-[13px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
      >
        {resetLabel}
      </button>
      <button
        type="button"
        onClick={onApply}
        className="inline-flex h-11 flex-[1.4] items-center justify-center rounded-full bg-ink px-4 text-[13px] font-bold text-paper transition hover:bg-[#2b352f]"
      >
        {applyLabel}
      </button>
    </>
  );
}
