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

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[90] flex justify-center px-4 md:bottom-7"
      role="status"
      aria-label="Notification"
      aria-live="polite"
    >
      <div
        key={toast.id}
        className="anim-toast pointer-events-auto flex max-w-[min(94vw,480px)] items-center gap-3 rounded-2xl bg-ink py-2.5 pl-4 pr-2.5 text-paper shadow-[0_22px_52px_-14px_rgba(10,16,13,0.55)]"
      >
        <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug">
          {toast.message}
        </span>
        {toast.actionLabel && toast.onAction ? (
          <button
            type="button"
            onClick={toast.onAction}
            className="shrink-0 rounded-full bg-white/12 px-3.5 py-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[#ffd8ca] transition hover:bg-white/20 hover:text-white"
          >
            {toast.actionLabel}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
