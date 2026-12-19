import { useMemo, useState } from 'react';
import { ArrowRight, LayoutTemplate, Search, X } from 'lucide-react';
import {
  TEMPLATES,
  TEMPLATE_CATEGORIES,
  filterTemplates,
  groupTemplates,
  type TemplateCategory,
} from '../lib/templates';
import { getBackground } from '../lib/backgrounds';
import { BoardArt } from './Brand';
import { Modal } from './Modal';

interface TemplatesDialogProps {
  onClose: () => void;
  onCreate: (templateId: string) => void;
}

export function TemplatesDialog({ onClose, onCreate }: TemplatesDialogProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | TemplateCategory>('all');

  const filtered = useMemo(() => filterTemplates(query, category), [query, category]);
  const groups = useMemo(() => groupTemplates(filtered), [filtered]);
  const categoryCounts = useMemo(
    () =>
      Object.fromEntries(
        TEMPLATE_CATEGORIES.map((item) => [
          item.id,
          TEMPLATES.filter((template) => template.category === item.id).length,
        ]),
      ) as Record<TemplateCategory, number>,
    [],
  );
  const clearFilters = () => {
    setQuery('');
    setCategory('all');
  };
  const hasFilters = query.trim().length > 0 || category !== 'all';

  return (
    <Modal
      onClose={onClose}
      labelledBy="templates-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[1040px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <LayoutTemplate size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Templates
              </p>
              <h2
                id="templates-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Start from a ready board
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close templates"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          <p className="text-sm leading-relaxed text-muted">
            Pick a starting point. Every template creates a new board with realistic lists, cards,
            labels, and checklists. You can change everything later.
          </p>

          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search templates</span>
              <Search
                size={15}
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search templates by name, task or category"
                aria-label="Search templates"
                data-testid="templates-search"
                className="h-11 w-full rounded-full border border-line bg-surface pl-9 pr-10 text-[13px] font-semibold text-ink outline-none transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear template search"
                  className="absolute right-2 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : null}
            </label>
            <span
              className="shrink-0 text-[12px] font-semibold text-muted"
              data-testid="templates-count"
              role="status"
              aria-live="polite"
            >
              {filtered.length} of {TEMPLATES.length} templates
            </span>
          </div>

          <div
            className="-mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible"
            role="group"
            aria-label="Template categories"
          >
            <button
              type="button"
              aria-pressed={category === 'all'}
              data-testid="template-category-all"
              onClick={() => setCategory('all')}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition ${
                category === 'all'
                  ? 'border-ink bg-ink text-paper'
                  : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:text-ink'
              }`}
            >
              All templates
              <span className={`text-[11px] ${category === 'all' ? 'text-paper/70' : 'text-muted'}`}>
                {TEMPLATES.length}
              </span>
            </button>
            {TEMPLATE_CATEGORIES.map((item) => {
              const selected = category === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  data-testid={`template-category-${item.id}`}
                  onClick={() => setCategory(item.id)}
                  className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-bold transition ${
                    selected
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:text-ink'
                  }`}
                >
                  {item.label}
                  <span className={`text-[11px] ${selected ? 'text-paper/70' : 'text-muted'}`}>
                    {categoryCounts[item.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {groups.length === 0 ? (
            <div className="mt-4 rounded-[22px] border border-dashed border-ink/15 bg-surface/70 px-5 py-10 text-center">
              <h3 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                No templates match your search
              </h3>
              <p className="mx-auto mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-muted">
                Try a shorter word, another category, or show every template again.
              </p>
              {hasFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                >
                  <X size={14} aria-hidden="true" />
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="mt-5 space-y-7">
              {groups.map((group) => (
                <section
                  key={group.category}
                  aria-labelledby={`template-group-${group.category}`}
                  data-testid={`template-group-${group.category}`}
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <h3
                      id={`template-group-${group.category}`}
                      className="font-display text-[21px] font-semibold tracking-[-0.02em] text-ink"
                    >
                      {group.label}
                    </h3>
                    <span className="text-[11.5px] font-bold text-muted">
                      {group.templates.length}{' '}
                      {group.templates.length === 1 ? 'template' : 'templates'}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {group.templates.map((template) => {
                      const background = getBackground(template.background);
                      const cardCount = template.lists.reduce(
                        (total, list) => total + list.cards.length,
                        0,
                      );
                      return (
                        <article
                          key={template.id}
                          data-testid={`template-card-${template.id}`}
                          className="flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-line bg-paper shadow-card"
                        >
                          <div
                            className="relative h-24 w-full overflow-hidden"
                            style={{ background: background.css }}
                          >
                            <BoardArt
                              art={background.art}
                              className="absolute inset-0 h-full w-full text-white/80"
                            />
                            <span className="absolute bottom-2.5 left-3 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-white backdrop-blur-sm">
                              {template.lists.length} lists · {cardCount} cards
                            </span>
                          </div>
                          <div className="flex flex-1 flex-col p-4">
                            <h4 className="font-display text-[21px] font-semibold leading-tight tracking-[-0.015em] text-ink">
                              {template.name}
                            </h4>
                            <p className="mt-1 text-[12px] font-bold text-ember-strong">
                              {template.tagline}
                            </p>
                            <p className="mt-1.5 flex-1 text-[12.5px] leading-relaxed text-muted">
                              {template.description}
                            </p>
                            <button
                              type="button"
                              onClick={() => onCreate(template.id)}
                              aria-label={`Use template: ${template.name}`}
                              className="mt-4 inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                            >
                              Use template
                              <ArrowRight size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
