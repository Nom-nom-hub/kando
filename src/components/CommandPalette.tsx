import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Command, Search, StickyNote } from 'lucide-react';
import { Modal } from './Modal';
import type { CardSearchResult, KandoState } from '../types';
import { searchCards } from '../lib/search';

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
  workspace?: KandoState;
  currentBoardId?: string | null;
  onSelectCard?: (result: CardSearchResult) => void;
  onClose: () => void;
}

type PaletteEntry =
  | { kind: 'card'; id: string; card: CardSearchResult }
  | { kind: 'action'; id: string; action: CommandAction };

export function CommandPalette({
  actions,
  workspace,
  currentBoardId,
  onSelectCard,
  onClose,
}: CommandPaletteProps) {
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

  const cardResults = useMemo(() => {
    if (!workspace || !query.trim()) return [];
    return searchCards(workspace, query, currentBoardId ?? undefined).slice(0, 8);
  }, [workspace, query, currentBoardId]);

  const entries = useMemo<PaletteEntry[]>(
    () => [
      ...cardResults.map((card) => ({
        kind: 'card' as const,
        id: `card-${card.boardId}-${card.cardId}`,
        card,
      })),
      ...filtered.map((action) => ({ kind: 'action' as const, id: action.id, action })),
    ],
    [cardResults, filtered],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const runEntry = (entry: PaletteEntry) => {
    onClose();
    if (entry.kind === 'card') {
      onSelectCard?.(entry.card);
    } else {
      entry.action.run();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (entries.length > 0) setActiveIndex((index) => (index + 1) % entries.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (entries.length > 0) setActiveIndex((index) => (index - 1 + entries.length) % entries.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = entries[Math.min(activeIndex, entries.length - 1)];
      if (entry) runEntry(entry);
    }
  };

  const activeSafe = entries.length > 0 ? Math.min(activeIndex, entries.length - 1) : -1;
  const cardCount = cardResults.length;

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
              placeholder="Search cards and commands…"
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
          {entries.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-bold text-ink">No cards or commands match “{query.trim()}”</p>
              <p className="mt-1 text-xs text-muted">
                Try a shorter word like “card”, “theme”, or “board”.
              </p>
            </div>
          ) : (
            <>
              {cardCount > 0 ? (
                <p
                  role="presentation"
                  className="px-3 pb-1 pt-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted"
                >
                  Cards in this workspace
                </p>
              ) : null}
              {cardResults.map((card, index) => {
                const active = index === activeSafe;
                return (
                  <button
                    key={`card-${card.boardId}-${card.cardId}`}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-label={`Open card: ${card.cardTitle} (${card.boardTitle} · ${card.listTitle})`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() =>
                      runEntry({
                        kind: 'card',
                        id: `card-${card.boardId}-${card.cardId}`,
                        card,
                      })
                    }
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                      active ? 'bg-ember-soft/75' : 'hover:bg-canvas'
                    }`}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-surface text-ember-strong shadow-sm">
                      <StickyNote size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[13.5px] font-bold leading-snug text-ink">
                        {card.cardTitle}
                      </span>
                      <span className="mt-0.5 block break-words text-[11.5px] font-semibold leading-snug text-muted">
                        {card.boardTitle} · {card.listTitle}
                        {card.snippet ? ` · ${card.snippet}` : ''}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                      Card
                    </span>
                  </button>
                );
              })}
              {cardCount > 0 && filtered.length > 0 ? (
                <p
                  role="presentation"
                  className="px-3 pb-1 pt-3 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted"
                >
                  Commands
                </p>
              ) : null}
              {filtered.map((action, index) => {
                const entryIndex = cardCount + index;
                const active = entryIndex === activeSafe;
                return (
                  <button
                    key={action.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(entryIndex)}
                    onClick={() =>
                      runEntry({ kind: 'action', id: action.id, action })
                    }
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                      active ? 'bg-ember-soft/75' : 'hover:bg-canvas'
                    }`}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-surface text-ink-soft shadow-sm">
                      {action.icon ?? <Command size={15} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[13.5px] font-bold leading-snug text-ink">
                        {action.label}
                      </span>
                      {action.hint ? (
                        <span className="mt-0.5 block break-words text-[11.5px] font-semibold leading-snug text-muted">
                          {action.hint}
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
