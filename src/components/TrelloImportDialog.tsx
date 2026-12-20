import { useRef, useState, type DragEvent } from 'react';
import {
  ArrowRight,
  Check,
  FileJson,
  Import,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import type { KandoState } from '../types';
import { formatSize } from '../lib/attachments';
import { isTeamServed } from '../lib/team';
import {
  DEFAULT_TRELLO_IMPORT_OPTIONS,
  parseTrelloExport,
  previewTrelloImport,
  uniqueTrelloBoardTitle,
  validateTrelloFile,
  type TrelloBoard,
  type TrelloImportOptions,
  type TrelloImportPreview,
} from '../lib/trelloImport';
import { Modal } from './Modal';
import { CsvImportPanel } from './CsvImportPanel';

interface TrelloImportDialogProps {
  workspace: KandoState;
  onClose: () => void;
  onImport: (
    raw: TrelloBoard,
    options: TrelloImportOptions,
    onProgress: (done: number, total: number) => void,
    source?: 'trello' | 'csv',
  ) => Promise<void>;
}

interface PickedFile {
  name: string;
  size: number;
}

const OPTION_ROWS: Array<{
  key: keyof TrelloImportOptions;
  label: string;
  count: (preview: TrelloImportPreview) => number;
}> = [
  { key: 'comments', label: 'Comments', count: (preview) => preview.comments },
  { key: 'attachments', label: 'Link attachments', count: (preview) => preview.attachments },
  { key: 'checklists', label: 'Checklists', count: (preview) => preview.checklists },
  { key: 'members', label: 'Members', count: (preview) => preview.members },
  { key: 'archivedCards', label: 'Archived cards', count: (preview) => preview.archivedCards },
];

export function TrelloImportDialog({ workspace, onClose, onImport }: TrelloImportDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [raw, setRaw] = useState<TrelloBoard | null>(null);
  const [preview, setPreview] = useState<TrelloImportPreview | null>(null);
  const [options, setOptions] = useState<TrelloImportOptions>(DEFAULT_TRELLO_IMPORT_OPTIONS);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'importing' | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [mode, setMode] = useState<'trello' | 'csv'>('trello');
  const teamMode = isTeamServed();

  const activeWorkspace =
    workspace.workspaces.find((entry) => entry.id === workspace.activeWorkspaceId) ??
    workspace.workspaces[0];
  const existingTitles = workspace.boards
    .filter((board) => board.workspaceId === activeWorkspace?.id)
    .map((board) => board.title);
  const finalTitle = preview ? uniqueTrelloBoardTitle(preview.boardName, existingTitles) : '';

  const resetFile = () => {
    setFile(null);
    setRaw(null);
    setPreview(null);
    setError(null);
    setProgress(null);
  };

  const handleFile = async (picked: File) => {
    setError(null);
    setRaw(null);
    setPreview(null);
    setProgress(null);
    setFile({ name: picked.name, size: picked.size });
    const sizeError = validateTrelloFile(picked);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    setBusy('reading');
    try {
      const text = await picked.text();
      const parsed = parseTrelloExport(text);
      setRaw(parsed);
      setPreview(previewTrelloImport(parsed));
      setOptions(DEFAULT_TRELLO_IMPORT_OPTIONS);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not read that file. Choose the JSON file from Trello.',
      );
    } finally {
      setBusy(null);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (busy) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) void handleFile(dropped);
  };

  const handleImport = async () => {
    if (!raw || !preview || busy) return;
    setError(null);
    setBusy('importing');
    setProgress({ done: 0, total: preview.cards });
    try {
      await onImport(raw, options, (done, total) => setProgress({ done, total }));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not import this board. Try again.',
      );
      setBusy(null);
      setProgress(null);
    }
  };

  const percent =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : busy === 'importing'
        ? 100
        : 0;

  return (
    <Modal
      onClose={() => {
        if (busy === 'importing') return;
        onClose();
      }}
      labelledBy="trello-import-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[720px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Import size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Bring your board
              </p>
              <h2
                id="trello-import-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                {mode === 'csv' ? 'Import from CSV' : 'Import from Trello'}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy === 'importing'}
            aria-label="Close Trello import"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink disabled:opacity-40"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-4 sm:px-7">
          <div
            role="tablist"
            aria-label="Import source"
            className="mb-4 inline-flex rounded-full border border-line bg-canvas p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'trello'}
              disabled={busy === 'importing'}
              onClick={() => setMode('trello')}
              className={`h-8 rounded-full px-3.5 text-[12px] font-bold transition ${
                mode === 'trello' ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
              }`}
            >
              Trello export
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'csv'}
              disabled={busy === 'importing'}
              onClick={() => setMode('csv')}
              className={`h-8 rounded-full px-3.5 text-[12px] font-bold transition ${
                mode === 'csv' ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
              }`}
            >
              CSV file
            </button>
          </div>
          {mode === 'csv' ? (
            <CsvImportPanel defaultBoardName="Imported from CSV" onImport={onImport} />
          ) : (
            <>
          <p className="text-sm leading-relaxed text-muted">
            {teamMode
              ? 'Move a Trello board into Kando in a few steps. Everything is read in this browser, then added to your workspace.'
              : 'Move a Trello board into Kando in a few steps. Everything is read in this browser and stays local.'}
          </p>

          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            aria-label="Trello export JSON file"
            tabIndex={-1}
            className="sr-only"
            onChange={(event) => {
              const picked = event.target.files?.[0];
              if (picked) void handleFile(picked);
              event.target.value = '';
            }}
          />

          {!preview ? (
            <>
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!busy) setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                className={`mt-5 rounded-[24px] border-2 border-dashed px-5 py-8 text-center transition ${
                  dragOver
                    ? 'border-ember-strong bg-ember-soft/40'
                    : 'border-ink/15 bg-canvas/40'
                }`}
              >
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ember-strong shadow-card">
                  <FileJson size={26} aria-hidden="true" />
                </span>
                <p className="mt-3 font-display text-[22px] font-semibold tracking-[-0.015em] text-ink">
                  Drop your Trello export here
                </p>
                <p className="mx-auto mt-1 max-w-[420px] text-[13px] leading-relaxed text-muted">
                  In Trello, open the board menu, choose <span className="font-semibold text-ink-soft">Export as JSON</span>,
                  then drop that file here or pick it from your device.
                </p>
                <button
                  type="button"
                  disabled={busy === 'reading'}
                  onClick={() => inputRef.current?.click()}
                  className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
                >
                  <Upload size={16} aria-hidden="true" />
                  {busy === 'reading' ? 'Reading file…' : 'Choose JSON file'}
                </button>
                {file ? (
                  <p className="mt-3 text-[12px] font-semibold text-muted">
                    {file.name} · {formatSize(file.size)}
                  </p>
                ) : null}
              </div>

              {busy === 'reading' ? (
                <p role="status" className="mt-3 text-center text-[12.5px] font-semibold text-muted">
                  Reading your Trello export…
                </p>
              ) : null}
            </>
          ) : (
            <div data-testid="trello-import-preview" className="mt-4 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-paper px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                    Trello board
                  </p>
                  <p className="break-words font-display text-[22px] font-semibold leading-tight tracking-[-0.015em] text-ink">
                    {preview.boardName}
                  </p>
                  {file ? (
                    <p className="mt-0.5 break-words text-[11.5px] font-semibold leading-snug text-muted">
                      {file.name} · {formatSize(file.size)}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={busy === 'importing'}
                  onClick={() => {
                    resetFile();
                    inputRef.current?.click();
                  }}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
                >
                  <Upload size={13} aria-hidden="true" />
                  Choose another file
                </button>
              </div>

              {finalTitle !== preview.boardName ? (
                <p className="rounded-2xl border border-line bg-canvas/50 px-4 py-3 text-[12.5px] leading-relaxed text-ink-soft">
                  A board named <span className="font-semibold text-ink">“{preview.boardName}”</span>{' '}
                  already exists, so this one will be saved as{' '}
                  <span className="font-semibold text-ink">“{finalTitle}”</span>.
                </p>
              ) : null}

              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Import preview counts">
                {[
                  { label: 'Lists', value: preview.lists, testId: 'trello-preview-lists' },
                  { label: 'Cards', value: preview.cards, testId: 'trello-preview-cards' },
                  { label: 'Labels', value: preview.labels, testId: 'trello-preview-labels' },
                  {
                    label: 'Checklists',
                    value: preview.checklists,
                    hint: preview.checklistItems > 0 ? `${preview.checklistItems} items` : undefined,
                    testId: 'trello-preview-checklists',
                  },
                  { label: 'Members', value: preview.members, testId: 'trello-preview-members' },
                  {
                    label: 'Attachments',
                    value: preview.attachments,
                    testId: 'trello-preview-attachments',
                  },
                  { label: 'Comments', value: preview.comments, testId: 'trello-preview-comments' },
                  { label: 'Due dates', value: preview.dueDates, testId: 'trello-preview-due' },
                  {
                    label: 'Archived cards',
                    value: preview.archivedCards,
                    testId: 'trello-preview-archived',
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    data-testid={item.testId}
                    className="rounded-2xl border border-line bg-surface px-3.5 py-3"
                  >
                    <dt className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
                      {item.label}
                    </dt>
                    <dd className="mt-1 font-display text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink">
                      {item.value}
                    </dd>
                    {item.hint ? (
                      <dd className="mt-1 text-[11px] font-semibold text-muted">{item.hint}</dd>
                    ) : null}
                  </div>
                ))}
              </dl>

              <fieldset className="rounded-2xl border border-line bg-paper p-4">
                <legend className="px-1 text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                  What to import
                </legend>
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  {OPTION_ROWS.map((row) => {
                    const count = row.count(preview);
                    const checked = options[row.key];
                    return (
                      <label
                        key={row.key}
                        className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-canvas/60"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={busy === 'importing'}
                          onChange={(event) =>
                            setOptions((previous) => ({
                              ...previous,
                              [row.key]: event.target.checked,
                            }))
                          }
                          className="h-4 w-4 shrink-0 accent-[#1C231F]"
                        />
                        <span className="min-w-0 flex-1 text-[13px] font-semibold text-ink">
                          {row.label}
                        </span>
                        <span className="rounded-full bg-canvas px-2 py-0.5 text-[11px] font-bold text-ink-soft">
                          {count}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {preview.notes.length > 0 ? (
                <div className="rounded-2xl border border-line bg-canvas/40 px-4 py-3">
                  <p className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-muted">
                    Good to know
                  </p>
                  <ul aria-label="Import notes" className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-ink-soft">
                    {preview.notes.map((note) => (
                      <li key={note} className="flex gap-2">
                        <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ember" aria-hidden="true" />
                        <span>{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {busy === 'importing' ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl border border-line bg-paper px-4 py-3"
                >
                  <div className="flex items-center justify-between gap-3 text-[12.5px] font-bold text-ink">
                    <span>
                      {progress && progress.total > 0
                        ? `Importing cards… ${progress.done} of ${progress.total}`
                        : 'Creating your board…'}
                    </span>
                    <span>{percent}%</span>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink/10">
                    <div
                      className="h-full rounded-full bg-ember transition-all duration-200"
                      style={{ width: `${percent}%` }}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {error ? (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#F0C7B8] bg-[#FCE8E2] px-4 py-3 text-[13px] font-semibold leading-relaxed text-[#9F2C16]"
            >
              <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
            </>
          )}
        </div>

        {mode === 'trello' ? (
        <div className="flex flex-none flex-wrap items-center justify-end gap-2 border-t border-line/80 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-4">
          {preview ? (
            <span className="mr-auto hidden items-center gap-1.5 text-[11.5px] font-semibold text-muted sm:inline-flex">
              <Check size={13} aria-hidden="true" className="text-fern" />
              You can undo this import
            </span>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            disabled={busy === 'importing'}
            className="h-11 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            Cancel
          </button>
          {preview ? (
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={busy !== null}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
            >
              {busy === 'importing' ? 'Importing…' : 'Import board'}
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              disabled={busy === 'reading'}
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
            >
              <Upload size={16} aria-hidden="true" />
              Choose JSON file
            </button>
          )}
        </div>
        ) : null}
      </div>
    </Modal>
  );
}
