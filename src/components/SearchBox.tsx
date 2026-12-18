import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Search, SearchX, StickyNote, X } from 'lucide-react';
import type { CardSearchResult, KandoState } from '../types';
import { searchCards } from '../lib/search';

const MATCH_FIELD_LABELS: Record<CardSearchResult['matchField'], string> = {
  title: 'Title',
  description: 'Description',
  comment: 'Comment',
  attachment: 'Attachment',
};

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim().toLowerCase();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const parts: ReactNode[] = [];
  let start = 0;
  let index = lower.indexOf(q, start);
  let key = 0;
  while (index !== -1) {
    if (index > start) parts.push(text.slice(start, index));
    parts.push(
      <mark key={key++} className="rounded bg-[#FBE08A] px-0.5 text-ink">
        {text.slice(index, index + q.length)}
      </mark>,
    );
    start = index + q.length;
    index = lower.indexOf(q, start);
  }
  if (start < text.length) parts.push(text.slice(start));
  return <>{parts}</>;
}

interface SearchBoxProps {
  workspace: KandoState;
  currentBoardId?: string;
  onSelectResult: (result: CardSearchResult) => void;
  focusRef?: { current: HTMLInputElement | null };
  inline?: boolean;
}

/** One search box, used in the shared header on both home and board views. */
export function SearchBox({ workspace, currentBoardId, onSelectResult, focusRef, inline = false }: SearchBoxProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const results = useMemo(
    () => searchCards(workspace, query, currentBoardId),
    [workspace, query, currentBoardId],
  );
  const trimmedQuery = query.trim();
  const showDropdown = open && trimmedQuery.length > 0;
  const safeIndex = results.length > 0 ? Math.min(activeIndex, results.length - 1) : -1;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, currentBoardId]);

  useEffect(() => {
    if (!showDropdown) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown, true);
    return () => document.removeEventListener('pointerdown', handlePointerDown, true);
  }, [showDropdown]);

  const pick = (result: CardSearchResult) => {
    onSelectResult(result);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      if (!showDropdown) {
        setOpen(true);
        return;
      }
      if (results.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      if (!showDropdown || results.length === 0) return;
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      if (showDropdown && safeIndex >= 0) {
        event.preventDefault();
        pick(results[safeIndex]);
      }
    } else if (event.key === 'Escape') {
      if (showDropdown) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      } else if (query) {
        event.preventDefault();
        setQuery('');
      }
    }
  };

  return (
    <div ref={rootRef} className="relative w-full">
      <Search
        size={16}
        aria-hidden="true"
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
      />
      <input
        ref={(node) => {
          inputRef.current = node;
          if (focusRef) focusRef.current = node;
        }}
        type="text"
        role="combobox"
        aria-label="Search cards"
        aria-expanded={showDropdown}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={
          showDropdown && safeIndex >= 0 ? `${listboxId}-option-${safeIndex}` : undefined
        }
        autoComplete="off"
        spellCheck={false}
        placeholder="Search cards…"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          if (query.trim()) setOpen(true);
        }}
        onKeyDown={handleKeyDown}
        className="h-10 w-full rounded-full border border-ink/10 bg-surface/80 pl-10 pr-10 text-[13px] font-semibold text-ink shadow-[inset_0_1px_1px_rgba(28,35,31,0.04)] transition placeholder:font-medium placeholder:text-muted hover:bg-surface focus:bg-surface"
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery('');
            setOpen(false);
            inputRef.current?.focus();
          }}
          className="absolute right-2 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}

      {showDropdown ? (
        <div
          className={
            inline
              ? 'anim-pop mt-3 w-full overflow-hidden rounded-[22px] border border-ink/10 bg-surface shadow-card'
              : 'anim-pop absolute right-0 top-[calc(100%+8px)] z-50 w-full overflow-hidden rounded-[22px] border border-ink/10 bg-surface shadow-[var(--shadow-lift)] sm:w-[420px]'
          }
        >
          <div className="flex items-center justify-between gap-3 px-4 pb-1.5 pt-3">
            <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-muted">
              {currentBoardId ? 'In this board' : 'Across all boards'}
            </span>
            <span className="text-[11px] font-semibold text-muted">
              {results.length} {results.length === 1 ? 'card' : 'cards'}
            </span>
          </div>
          <div
            id={listboxId}
            role="listbox"
            aria-label="Card search results"
            className="kando-scroll max-h-[min(420px,60dvh)] overflow-y-auto p-2 pt-1"
          >
            {results.length === 0 ? (
              <div className="px-4 py-7 text-center">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-muted">
                  <SearchX size={22} aria-hidden="true" />
                </div>
                <p className="mt-3 text-sm font-bold text-ink">
                  No cards match “{trimmedQuery}”
                </p>
                <p className="mx-auto mt-1 max-w-[280px] text-xs leading-relaxed text-muted">
                  {currentBoardId
                    ? 'Try a shorter word, or search from the workspace home to look across every board.'
                    : 'Try a shorter word or a different phrase. Titles and descriptions are both searched.'}
                </p>
              </div>
            ) : (
              results.slice(0, 24).map((result, index) => {
                const active = index === safeIndex;
                return (
                  <div
                    key={`${result.boardId}-${result.cardId}`}
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => pick(result)}
                    className={`flex cursor-pointer items-start gap-3 rounded-2xl px-3 py-2.5 transition ${
                      active ? 'bg-ember-soft/75' : 'hover:bg-canvas'
                    }`}
                  >
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-surface text-ink-soft shadow-sm">
                      <StickyNote size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-[13.5px] font-bold leading-snug text-ink">
                        <Highlight text={result.cardTitle} query={trimmedQuery} />
                      </span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-muted">
                        <span className="min-w-0 break-words">
                          {currentBoardId
                            ? result.listTitle
                            : `${result.boardTitle} · ${result.listTitle}`}
                        </span>
                        {result.matchField !== 'title' ? (
                          <span className="shrink-0 rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-ink-soft">
                            {MATCH_FIELD_LABELS[result.matchField]}
                          </span>
                        ) : null}
                      </span>
                      {result.snippet ? (
                        <span className="mt-1 block break-words text-xs leading-relaxed text-ink-soft">
                          <Highlight text={result.snippet} query={trimmedQuery} />
                        </span>
                      ) : null}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
