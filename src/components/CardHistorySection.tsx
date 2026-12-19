import { useMemo, useState } from 'react';
import { Eye, History, RotateCcw, X } from 'lucide-react';
import type { Board, Card, KandoState } from '../types';
import { restoreCardVersion } from '../lib/boardState';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import { MarkdownView } from './MarkdownView';
import { CardGitHubLinks } from './CardGitHubLinks';

interface CardHistorySectionProps {
  board: Board;
  card: Card;
  displayName: string;
  now: Date;
  readOnly: boolean;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
}

const PREVIEW_LENGTH = 80;

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function previewText(value: string, max = PREVIEW_LENGTH): string {
  const clean = collapseWhitespace(value);
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Earlier versions of a card's title and description, newest first. */
export function CardHistorySection({
  board,
  card,
  displayName,
  now,
  readOnly,
  onChange,
}: CardHistorySectionProps) {
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const versions = useMemo(() => [...(card.history ?? [])].reverse(), [card.history]);
  const selectedVersion = selectedVersionId
    ? (versions.find((version) => version.id === selectedVersionId) ?? null)
    : null;

  const handleView = (versionId: string) => {
    setSelectedVersionId((current) => (current === versionId ? null : versionId));
  };

  const handleRestore = (versionId: string) => {
    onChange(
      (state) => restoreCardVersion(state, board.id, card.id, versionId, displayName, new Date()),
      'Restore card history version',
    );
  };

  if (versions.length === 0) {
    return (
      <div>
        <div className="rounded-2xl border border-dashed border-ink/12 bg-canvas/40 px-4 py-5 text-center">
          <span className="mx-auto grid h-9 w-9 place-items-center rounded-full bg-surface text-muted">
            <History size={16} aria-hidden="true" />
          </span>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            No earlier versions yet. Previous titles and descriptions are saved here when you edit
            them.
          </p>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Up to 20 versions are kept for each card.
        </p>
        <CardGitHubLinks boardId={board.id} cardId={card.id} />
      </div>
    );
  }

  return (
    <div>
      <ol className="space-y-2.5" aria-label="Earlier versions of this card">
        {versions.map((version) => {
          const titleChanged = version.title !== card.title;
          const descriptionChanged = version.description !== card.description;
          const sameAsCurrent = !titleChanged && !descriptionChanged;
          const expanded = selectedVersion?.id === version.id;
          const fullTime = formatFullTimestamp(version.savedAt);
          const detailId = `card-history-detail-${version.id}`;
          const displayTitle = collapseWhitespace(version.title) || '(empty title)';
          const displayDescription = collapseWhitespace(version.description);

          return (
            <li
              key={version.id}
              className={`rounded-2xl border bg-paper px-3.5 py-3 transition ${
                expanded ? 'border-line-strong shadow-sm' : 'border-line'
              }`}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <time
                  dateTime={version.savedAt}
                  title={fullTime}
                  className="text-[11px] font-bold text-ink-soft"
                >
                  {formatTimestamp(version.savedAt, now) || 'Unknown time'}
                </time>
                <span className="text-[11px] font-semibold text-muted">by {version.author || 'You'}</span>
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {titleChanged ? (
                  <span className="inline-flex h-5 items-center rounded-full bg-ember-soft px-2 text-[10px] font-bold text-ember-strong">
                    Title changed
                  </span>
                ) : null}
                {descriptionChanged ? (
                  <span className="inline-flex h-5 items-center rounded-full bg-[#FBF0D2] px-2 text-[10px] font-bold text-[#71500A]">
                    Description changed
                  </span>
                ) : null}
                {sameAsCurrent ? (
                  <span className="inline-flex h-5 items-center rounded-full bg-canvas px-2 text-[10px] font-bold text-muted">
                    Same as current
                  </span>
                ) : null}
              </div>

              <p className="mt-1.5 text-[13px] font-bold leading-snug text-ink">{displayTitle}</p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">
                {displayDescription ? previewText(version.description) : '(no description)'}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  aria-label={`View version from ${fullTime}`}
                  onClick={() => handleView(version.id)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-bold transition ${
                    expanded
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line-strong bg-surface text-ink hover:bg-canvas'
                  }`}
                >
                  {expanded ? <X size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
                  {expanded ? 'Hide' : 'View'}
                </button>
                {readOnly ? null : (
                  <button
                    type="button"
                    aria-label={`Restore version from ${fullTime}`}
                    title={sameAsCurrent ? 'This version matches the card now.' : undefined}
                    disabled={sameAsCurrent}
                    onClick={() => handleRestore(version.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    Restore
                  </button>
                )}
              </div>

              {expanded ? (
                <div
                  id={detailId}
                  className="anim-fade mt-2.5 rounded-xl border border-line bg-surface px-3.5 py-3"
                >
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
                    Saved title
                  </p>
                  <p className="mt-1 break-words text-[13px] font-bold leading-snug text-ink">
                    {displayTitle}
                  </p>
                  <p className="mt-3 text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
                    Saved description
                  </p>
                  {version.description.trim() ? (
                    <div className="mt-1.5 rounded-lg border border-line bg-paper px-3 py-2.5">
                      <MarkdownView source={version.description} />
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-muted">No description in this version.</p>
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        Up to 20 versions are kept for each card. Restoring a version saves the current text as a new
        version, so you can undo it.
      </p>
      <CardGitHubLinks boardId={board.id} cardId={card.id} />
    </div>
  );
}
