import { X } from 'lucide-react';

export interface ToastData {
  id: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastData | null;
  onDismiss: () => void;
}

/**
 * Quiet status chip. It overlays a fixed slot inside the top bar (absolute
 * positioning) so appearing, changing text or fading never shifts the page.
 * The message truncates while Undo and Dismiss stay visible inside the viewport.
 */
export function StatusChip({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      role="status"
      aria-label="Notification"
      aria-live="polite"
      data-status-chip
      className="status-chip-fade pointer-events-none absolute right-4 top-1/2 z-40 inline-flex max-w-[min(360px,calc(100vw-2rem))] -translate-y-1/2 items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-bold text-ink-soft shadow-sm sm:right-6"
    >
      <span className="min-w-0 truncate">{toast.message}</span>
      {toast.actionLabel && toast.onAction ? (
        <button
          type="button"
          onClick={toast.onAction}
          className="pointer-events-auto shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold text-ember-strong underline decoration-2 underline-offset-2 transition hover:bg-ember-soft"
        >
          {toast.actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="pointer-events-auto grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toast({ toast, onDismiss }: ToastProps) {
  return <StatusChip toast={toast} onDismiss={onDismiss} />;
}
