import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Command, Search } from 'lucide-react';
import { Modal } from './Modal';

export interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon?: ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  actions: CommandAction[];
  onClose: () => void;
}

export function CommandPalette({ actions, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((action) =>
      `${action.label} ${action.hint ?? ''} ${action.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [actions, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runAction = (action: CommandAction) => {
    onClose();
    action.run();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length > 0) setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length > 0) setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const action = filtered[Math.min(activeIndex, filtered.length - 1)];
      if (action) runAction(action);
    }
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="command-palette-title"
      initialFocusRef={inputRef}
      overlayClassName="items-start pt-[10vh] max-sm:p-3 max-sm:pt-[8vh]"
      panelClassName="max-w-[620px] max-sm:rounded-[24px]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-center gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
            <Command size={17} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="command-palette-title" className="sr-only">
              Command palette
            </h2>
            <label htmlFor="command-search" className="sr-only">
              Search commands
            </label>
            <input
              id="command-search"
              ref={inputRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a command or search…"
              autoComplete="off"
              spellCheck={false}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3.5 text-[14px] font-semibold text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong"
            />
          </div>
          <span className="hidden shrink-0 items-center gap-1 text-[11px] font-bold text-muted sm:inline-flex">
            <Search size={12} aria-hidden="true" />
            Esc to close
          </span>
        </div>

        <div
          className="kando-scroll min-h-0 flex-1 overflow-y-auto p-2"
          role="listbox"
          aria-label="Commands"
        >
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-bold text-ink">No commands match “{query.trim()}”</p>
              <p className="mt-1 text-xs text-muted">Try a shorter word like “card”, “theme”, or “board”.</p>
            </div>
          ) : (
            filtered.map((action, index) => {
              const active = index === Math.min(activeIndex, filtered.length - 1);
              return (
                <button
                  key={action.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runAction(action)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active ? 'bg-ember-soft/75' : 'hover:bg-canvas'
                  }`}
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-surface text-ink-soft shadow-sm">
                    {action.icon ?? <Command size={15} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-bold text-ink">
                      {action.label}
                    </span>
                    {action.hint ? (
                      <span className="mt-0.5 block truncate text-[11.5px] font-semibold text-muted">
                        {action.hint}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
}
