import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ElementType,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';

export interface EditableTitleHandle {
  startEditing: () => void;
}

interface EditableTitleProps {
  value: string;
  onSave: (next: string) => void;
  ariaLabel: string;
  as?: ElementType;
  className?: string;
  viewClassName?: string;
  inputClassName?: string;
  maxLength?: number;
  editable?: boolean;
  onEditStart?: () => void;
  onEditEnd?: () => void;
}

function cleanTitle(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * View mode is a focusable title that starts editing on double-click or Enter.
 * Enter or blur saves; Escape cancels. Empty titles are ignored.
 */
export const EditableTitle = forwardRef<EditableTitleHandle, EditableTitleProps>(
  function EditableTitle(
    {
      value,
      onSave,
      ariaLabel,
      as: Tag = 'span',
      className = '',
      viewClassName = '',
      inputClassName = '',
      maxLength = 120,
      editable = true,
      onEditStart,
      onEditEnd,
    },
    ref,
  ) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(value);
    const inputRef = useRef<HTMLInputElement>(null);
    const cancelledRef = useRef(false);

    const startEditing = useCallback(() => {
      if (!editable) return;
      cancelledRef.current = false;
      onEditStart?.();
      setDraft(value);
      setEditing(true);
    }, [editable, onEditStart, value]);

    useImperativeHandle(ref, () => ({ startEditing }), [startEditing]);

    useEffect(() => {
      if (!editing) return;
      const input = inputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    }, [editing]);

    useEffect(() => {
      if (!editing) setDraft(value);
    }, [value, editing]);

    const finish = () => {
      if (cancelledRef.current) {
        cancelledRef.current = false;
        return;
      }
      const next = cleanTitle(draft);
      setEditing(false);
      onEditEnd?.();
      if (next && next !== value) onSave(next);
    };

    const cancel = () => {
      cancelledRef.current = true;
      setEditing(false);
      setDraft(value);
      onEditEnd?.();
    };

    if (!editable) {
      return (
        <Tag className={className}>
          <span className={viewClassName}>{value}</span>
        </Tag>
      );
    }

    if (editing) {
      return (
        <Tag className={className}>
          <input
            ref={inputRef}
            value={draft}
            maxLength={maxLength}
            aria-label={ariaLabel}
            onChange={(event) => setDraft(event.target.value)}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onBlur={finish}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              event.stopPropagation();
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                finish();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                cancel();
              }
            }}
            className={`w-full min-w-0 rounded-md bg-white/95 px-1.5 py-0.5 -mx-1.5 text-inherit shadow-[inset_0_0_0_1.5px_var(--color-ember-strong)] outline-none ${inputClassName}`}
          />
        </Tag>
      );
    }

    return (
      <Tag className={className}>
        <span
          role="button"
          tabIndex={0}
          aria-label={`Edit ${ariaLabel}`}
          title="Double-click or press Enter to rename"
          onClick={(event: MouseEvent<HTMLSpanElement>) => {
            // Let pointer clicks bubble so parents (e.g. a card) can handle
            // single-click behaviour; double-click is handled below.
            if (event.detail === 0) {
              event.stopPropagation();
              startEditing();
            }
          }}
          onDoubleClick={(event: MouseEvent<HTMLSpanElement>) => {
            event.stopPropagation();
            event.preventDefault();
            startEditing();
          }}
          onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
            if (event.key === 'Enter' || event.key === 'F2') {
              event.preventDefault();
              event.stopPropagation();
              startEditing();
            }
          }}
          className={`max-w-full cursor-text rounded-sm ${viewClassName}`}
        >
          {value}
        </span>
      </Tag>
    );
  },
);
