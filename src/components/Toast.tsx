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
 * Quiet inline status chip. It sits inside the top bar in normal flow and
 * never floats above cards, the Add a card row, or any other content.
 */
export function StatusChip({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  return (
    <div
      key={toast.id}
      role="status"
      aria-label="Notification"
      aria-live="polite"
      className="status-chip-fade pointer-events-auto inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-[13px] font-bold text-ink-soft shadow-sm"
    >
      <span className="min-w-0 truncate">{toast.message}</span>
      {toast.actionLabel && toast.onAction ? (
        <button
          type="button"
          onClick={toast.onAction}
          className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold text-ember-strong underline decoration-2 underline-offset-2 transition hover:bg-ember-soft"
        >
          {toast.actionLabel}
        </button>
      ) : null}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toast({ toast, onDismiss }: ToastProps) {
  return <StatusChip toast={toast} onDismiss={onDismiss} />;
}
