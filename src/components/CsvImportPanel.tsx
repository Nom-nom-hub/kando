import { useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowRight, FileSpreadsheet, TriangleAlert, Upload } from 'lucide-react';
import {
  CSV_FIELDS,
  CSV_FIELD_LABELS,
  csvPreviewSummary,
  csvToTrelloBoard,
  detectCsvMapping,
  parseCsvCards,
  type CsvField,
  type CsvMapping,
} from '../lib/csvImport';
import {
  DEFAULT_TRELLO_IMPORT_OPTIONS,
  type TrelloBoard,
  type TrelloImportOptions,
} from '../lib/trelloImport';

interface CsvImportPanelProps {
  defaultBoardName: string;
  onImport: (
    raw: TrelloBoard,
    options: TrelloImportOptions,
    onProgress: (done: number, total: number) => void,
    source?: 'trello' | 'csv',
  ) => Promise<void>;
}

const MAX_BYTES = 5 * 1024 * 1024;

/** CSV card import panel: file pick, column mapper, preview and error report. */
export function CsvImportPanel({ defaultBoardName, onImport }: CsvImportPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [text, setText] = useState('');
  const [mapping, setMapping] = useState<CsvMapping | null>(null);
  const [boardName, setBoardName] = useState(defaultBoardName);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'reading' | 'importing' | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const parsed = useMemo(() => {
    if (!text || !mapping) return null;
    return parseCsvCards(text, mapping, 'Imported');
  }, [text, mapping]);
  const summary = parsed ? csvPreviewSummary(parsed) : null;

  const reset = () => {
    setFileName('');
    setText('');
    setMapping(null);
    setError(null);
    setProgress(null);
  };

  const handleFile = async (picked: File) => {
    setError(null);
    setProgress(null);
    setMapping(null);
    setText('');
    if (picked.size > MAX_BYTES) {
      setFileName(picked.name);
      setError('That file is larger than 5 MB. Split it into smaller CSV files and import them one at a time.');
      return;
    }
    if (!/\.csv$/i.test(picked.name) && picked.type !== 'text/csv' && picked.type !== 'text/plain') {
      setFileName(picked.name);
      setError('Choose a .csv file exported from Jira, Asana, Linear or a spreadsheet.');
      return;
    }
    setFileName(picked.name);
    setBusy('reading');
    try {
      const content = await picked.text();
      const rows = content.replace(/^\uFEFF/, '').split(/\r?\n/);
      const headerLine = rows.find((line) => line.trim() !== '') ?? '';
      const headers = headerLine.split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      setBoardName(picked.name.replace(/\.csv$/i, '') || defaultBoardName);
      setText(content);
      setMapping(detectCsvMapping(headers));
    } catch {
      setError('Could not read that file. Try choosing it again.');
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

  const setColumn = (field: CsvField, value: number) => {
    setMapping((previous) => (previous ? { ...previous, [field]: value } : previous));
  };

  const runImport = async () => {
    if (!parsed || parsed.cards.length === 0 || busy) return;
    setError(null);
    setBusy('importing');
    setProgress({ done: 0, total: parsed.cards.length });
    try {
      const board = csvToTrelloBoard(parsed.cards, boardName);
      await onImport(
        board,
        { ...DEFAULT_TRELLO_IMPORT_OPTIONS, archivedCards: false },
        (done, total) => setProgress({ done, total }),
        'csv',
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not import these cards. Try again.');
      setBusy(null);
      setProgress(null);
    }
  };

  const headers = parsed?.headers ?? [];

  return (
    <div>
      <p className="text-sm leading-relaxed text-muted">
        Import cards from a Jira, Asana or Linear CSV export. Kando guesses the columns, you can remap them, and you
        see a preview with a full error report before anything is created. Everything is read in this browser.
      </p>

      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv,text/plain"
        aria-label="CSV file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          if (picked) void handleFile(picked);
          event.target.value = '';
        }}
      />

      {!text ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!busy) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`mt-5 rounded-[24px] border-2 border-dashed px-5 py-8 text-center transition ${
            dragOver ? 'border-ember-strong bg-ember-soft/40' : 'border-ink/15 bg-canvas/40'
          }`}
        >
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ember-strong shadow-card">
            <FileSpreadsheet size={26} aria-hidden="true" />
          </span>
          <p className="mt-3 font-display text-[22px] font-semibold tracking-[-0.015em] text-ink">
            Drop your CSV file here
          </p>
          <p className="mx-auto mt-1 max-w-[440px] text-[13px] leading-relaxed text-muted">
            Export cards from Jira (<span className="font-semibold text-ink-soft">CSV</span>), Asana (
            <span className="font-semibold text-ink-soft">Export project data → CSV</span>) or Linear (
            <span className="font-semibold text-ink-soft">Export issues → CSV</span>), then drop the file here.
          </p>
          <button
            type="button"
            disabled={busy === 'reading'}
            onClick={() => inputRef.current?.click()}
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
          >
            <Upload size={16} aria-hidden="true" />
            {busy === 'reading' ? 'Reading file…' : 'Choose CSV file'}
          </button>
          {fileName ? <p className="mt-3 text-[12px] font-semibold text-muted">{fileName}</p> : null}
        </div>
      ) : (
        <div className="mt-4 space-y-5" data-testid="csv-import-preview">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-paper px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">CSV file</p>
              <p className="break-words text-[13px] font-bold text-ink">{fileName}</p>
            </div>
            <button
              type="button"
              disabled={busy === 'importing'}
              onClick={() => {
                reset();
                inputRef.current?.click();
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
            >
              <Upload size={13} aria-hidden="true" />
              Choose another file
            </button>
          </div>

          <label className="block">
            <span className="text-[12px] font-bold text-ink-soft">New board name</span>
            <input
              type="text"
              value={boardName}
              onChange={(event) => setBoardName(event.target.value)}
              maxLength={80}
              className="mt-1.5 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
            />
            <span className="mt-1 block text-[11px] text-muted">
              The cards are imported into a new board with the list, label and due date columns below.
            </span>
          </label>

          <fieldset className="rounded-2xl border border-line bg-paper p-4">
            <legend className="px-1 text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
              Column mapping
            </legend>
            <div className="mt-1 grid gap-3 sm:grid-cols-2">
              {CSV_FIELDS.map((field) => (
                <label key={field} className="block">
                  <span className="text-[12px] font-bold text-ink-soft">
                    {CSV_FIELD_LABELS[field]}
                    {field === 'title' ? ' (required)' : ''}
                  </span>
                  <select
                    value={mapping?.[field] ?? -1}
                    onChange={(event) => setColumn(field, Number(event.target.value))}
                    className="mt-1.5 h-10 w-full rounded-xl border border-line bg-surface px-2.5 text-[12.5px] font-semibold text-ink"
                  >
                    <option value={-1}>— Not mapped —</option>
                    {headers.map((header, index) => (
                      <option key={`${header}-${index}`} value={index}>
                        {header || `Column ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>

          {summary ? (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="CSV import preview counts">
              {[
                { label: 'Rows', value: summary.rows },
                { label: 'Cards to import', value: summary.cards },
                { label: 'Rows with errors', value: summary.errors },
                { label: 'Lists', value: summary.lists.length },
                { label: 'Labels', value: summary.labels },
                { label: 'Due dates', value: summary.dueDates },
                { label: 'Assignees', value: summary.assignees },
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border border-line bg-surface px-3.5 py-3">
                  <dt className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">{item.label}</dt>
                  <dd className="mt-1 font-display text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {parsed && parsed.errors.length > 0 ? (
            <div className="rounded-2xl border border-[#F0C7B8] bg-[#FCE8E2] px-4 py-3" data-testid="csv-import-errors">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#9F2C16]">
                <TriangleAlert size={15} aria-hidden="true" />
                {parsed.errors.length} problem{parsed.errors.length === 1 ? '' : 's'} found — those rows are skipped
              </p>
              <ul className="mt-2 max-h-44 space-y-1 overflow-y-auto text-[12px] leading-relaxed text-[#7A2414]">
                {parsed.errors.map((item, index) => (
                  <li key={`${item.row}-${item.column ?? 'row'}-${index}`}>
                    Row {item.row}
                    {item.column ? ` · ${CSV_FIELD_LABELS[item.column as CsvField] ?? item.column}` : ''}: {item.message}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11.5px] text-[#7A2414]">
                Fix those rows in the CSV and import them separately; the valid rows below can be imported now.
              </p>
            </div>
          ) : null}

          {parsed && parsed.cards.length > 0 ? (
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-ink-soft">
                Preview (first {Math.min(10, parsed.cards.length)} of {parsed.cards.length})
              </p>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead className="text-muted">
                    <tr>
                      <th className="py-1 pr-3 font-bold">Title</th>
                      <th className="py-1 pr-3 font-bold">List</th>
                      <th className="py-1 pr-3 font-bold">Labels</th>
                      <th className="py-1 pr-3 font-bold">Due</th>
                      <th className="py-1 font-bold">Assignee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.cards.slice(0, 10).map((card) => (
                      <tr key={card.row} className="border-t border-line/70">
                        <td className="py-1.5 pr-3 font-semibold text-ink">{card.title}</td>
                        <td className="py-1.5 pr-3 text-ink-soft">{card.list}</td>
                        <td className="py-1.5 pr-3 text-ink-soft">{card.labels.join(', ') || '—'}</td>
                        <td className="py-1.5 pr-3 text-ink-soft">{card.dueDate ?? '—'}</td>
                        <td className="py-1.5 text-ink-soft">{card.assigneeEmail || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Assignees are imported as board members named by their email address.
              </p>
            </div>
          ) : null}

          {busy === 'importing' ? (
            <div role="status" aria-live="polite" className="rounded-2xl border border-line bg-paper px-4 py-3">
              <div className="flex items-center justify-between gap-3 text-[12.5px] font-bold text-ink">
                <span>
                  {progress && progress.total > 0
                    ? `Importing cards… ${progress.done} of ${progress.total}`
                    : 'Creating your board…'}
                </span>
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

      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        {text ? (
          <button
            type="button"
            onClick={reset}
            disabled={busy === 'importing'}
            className="h-11 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            Clear
          </button>
        ) : null}
        <button
          type="button"
          disabled={!parsed || parsed.cards.length === 0 || busy !== null}
          onClick={() => void runImport()}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
        >
          {busy === 'importing'
            ? 'Importing…'
            : parsed && parsed.cards.length > 0
              ? `Import ${parsed.cards.length} card${parsed.cards.length === 1 ? '' : 's'}`
              : 'Import cards'}
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
