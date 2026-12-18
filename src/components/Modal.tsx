import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert } from 'lucide-react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusable(panel: HTMLElement): HTMLElement[] {
  return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (element) => element.getClientRects().length > 0 && !element.hasAttribute('aria-hidden'),
  );
}

interface ModalProps {
  onClose: () => void;
  children: ReactNode;
  ariaLabel?: string;
  labelledBy?: string;
  panelClassName?: string;
  overlayClassName?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Accessible modal shell: portal, backdrop, focus trap, Escape to close,
 * body scroll lock, and focus restoration.
 */
export function Modal({
  onClose,
  children,
  ariaLabel,
  labelledBy,
  panelClassName = '',
  overlayClassName = '',
  initialFocusRef,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      const target = initialFocusRef?.current ?? panelRef.current;
      target?.focus({ preventScroll: true });
    });

    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      const previous = restoreFocusRef.current;
      if (previous && previous.isConnected) {
        window.requestAnimationFrame(() => previous.focus({ preventScroll: true }));
      }
    };
  }, [initialFocusRef]);

  // Document-level key handling keeps Escape and the focus trap working even
  // when focus falls back to <body> (for example after a button disables).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = getFocusable(panel);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeElement = document.activeElement;
      if (!panel.contains(activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      className={`anim-fade kando-modal-overlay fixed inset-0 z-[70] flex items-center justify-center bg-[#101612]/60 p-0 backdrop-blur-[3px] sm:p-6 ${overlayClassName}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={`anim-pop kando-modal-panel relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-[28px] bg-surface shadow-[var(--shadow-modal)] outline-none ${panelClassName}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'default';
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = `confirm-title-${title.replace(/\W+/g, '-').toLowerCase()}`;

  return (
    <Modal
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={cancelRef}
      panelClassName="kando-modal-compact-panel max-w-[440px] sm:max-h-[85dvh] max-sm:mx-3 max-sm:rounded-[24px]"
      overlayClassName="kando-modal-compact-overlay max-sm:p-4"
    >
      <div className="p-6 sm:p-7">
        <div
          className={`grid h-11 w-11 place-items-center rounded-2xl ${
            tone === 'danger' ? 'bg-ember-soft text-ember-strong' : 'bg-canvas text-ink'
          }`}
        >
          <TriangleAlert size={20} aria-hidden="true" />
        </div>
        <h2
          id={titleId}
          className="mt-4 font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
        >
          {title}
        </h2>
        <div className="mt-2 text-[14px] leading-relaxed text-ink-soft">{description}</div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-11 items-center justify-center rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition hover:bg-canvas"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold text-white transition ${
              tone === 'danger'
                ? 'bg-ember-strong hover:bg-[#9f3519]'
                : 'bg-ink hover:bg-[#2c3630]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
