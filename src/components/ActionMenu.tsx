import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  separatorBefore?: boolean;
}

interface ActionMenuProps {
  label: string;
  title?: string;
  actions: MenuAction[];
  align?: 'start' | 'end';
  buttonClassName?: string;
  menuClassName?: string;
  children?: ReactNode;
}

/**
 * Small accessible action menu rendered in a portal so it is never clipped by
 * scrolling lists. Escape closes it and returns focus to the trigger.
 */
export function ActionMenu({
  label,
  title,
  actions,
  align = 'end',
  buttonClassName = '',
  menuClassName = 'w-56',
  children,
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = buttonRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;
    const triggerRect = trigger.getBoundingClientRect();
    const menuRect = menu.getBoundingClientRect();
    const padding = 8;
    const gap = 6;
    let left = align === 'end' ? triggerRect.right - menuRect.width : triggerRect.left;
    left = Math.max(padding, Math.min(left, window.innerWidth - menuRect.width - padding));
    let top = triggerRect.bottom + gap;
    if (top + menuRect.height > window.innerHeight - padding) {
      top = Math.max(padding, triggerRect.top - menuRect.height - gap);
    }
    setPosition((previous) =>
      previous && previous.top === top && previous.left === left ? previous : { top, left },
    );
  }, [align]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }
    };
    const handleViewportChange = () => {
      const trigger = buttonRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setOpen(false);
        return;
      }
      updatePosition();
    };

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [close, open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])',
      );
      first?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const items = Array.from(
      menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      items[(currentIndex + 1 + items.length) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      items[(currentIndex - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      event.stopPropagation();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      event.stopPropagation();
      items[items.length - 1].focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event: ReactMouseEvent<HTMLButtonElement>) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        className={buttonClassName}
      >
        {children ?? <MoreHorizontal size={18} aria-hidden="true" />}
      </button>
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              data-menu-portal
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={handleMenuKeyDown}
              className={`anim-pop kando-scroll fixed z-[80] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-ink/10 bg-surface p-1.5 shadow-[var(--shadow-lift)] ${menuClassName}`}
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                visibility: position ? 'visible' : 'hidden',
              }}
            >
              {actions.map((action) => (
                <div key={action.label}>
                  {action.separatorBefore ? <div role="separator" className="my-1 h-px bg-line" /> : null}
                  <button
                    type="button"
                    role="menuitem"
                    title={action.label}
                    disabled={action.disabled}
                    onClick={() => {
                      if (action.disabled) return;
                      setOpen(false);
                      action.onSelect();
                    }}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold transition ${
                      action.danger
                        ? 'text-[#9f2c16] hover:bg-[#fce8e2]'
                        : 'text-ink hover:bg-canvas'
                    } disabled:pointer-events-none disabled:opacity-35`}
                  >
                    {action.icon ? (
                      <span className="shrink-0 text-current opacity-80" aria-hidden="true">
                        {action.icon}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 break-words text-left">{action.label}</span>
                    {action.hint ? (
                      <span className="shrink-0 text-[11px] font-medium text-muted">{action.hint}</span>
                    ) : null}
                  </button>
                </div>
              ))}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
