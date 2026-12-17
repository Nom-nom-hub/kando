import { useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Download,
  Lock,
  Monitor,
  Moon,
  RotateCcw,
  Settings2,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { Density, KandoState, ThemeMode } from '../types';
import { getActiveWorkspace, getCurrentUserMember } from '../lib/roles';
import { Modal } from './Modal';

interface SettingsDialogProps {
  workspace: KandoState;
  onClose: () => void;
  onSaveName: (name: string) => void;
  onSetTheme: (theme: ThemeMode) => void;
  onSetDensity: (density: Density) => void;
  onSetViewAs: (memberId: string | null) => void;
  onExportJson: () => void;
  onImportJson: (text: string, mode: 'replace' | 'merge') => void;
  onRequestReset: () => void;
}

const THEMES: Array<{ id: ThemeMode; label: string; icon: typeof Sun }> = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

const DENSITIES: Array<{ id: Density; label: string; hint: string }> = [
  { id: 'comfortable', label: 'Comfortable', hint: 'More breathing room' },
  { id: 'compact', label: 'Compact', hint: 'More cards on screen' },
];

export function SettingsDialog({
  workspace,
  onClose,
  onSaveName,
  onSetTheme,
  onSetDensity,
  onSetViewAs,
  onExportJson,
  onImportJson,
  onRequestReset,
}: SettingsDialogProps) {
  const [name, setName] = useState(workspace.settings.displayName);
  const [importText, setImportText] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('merge');
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { theme, density } = workspace.settings.appearance;
  const activeWorkspace = getActiveWorkspace(workspace);
  const currentUser = getCurrentUserMember(workspace);
  const viewAsId = workspace.settings.viewAsMemberId ?? '';
  const viewAsOptions = activeWorkspace.members.filter((member) => member.id !== currentUser?.id);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSaveName(name);
    onClose();
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    setConfirmImport(false);
    try {
      const text = await file.text();
      setImportText(text);
      setImportFileName(file.name);
    } catch {
      setImportError('Could not read that file. Try another backup file.');
    }
  };

  const requestImport = () => {
    if (!importText.trim()) {
      setImportError('Choose a Kando JSON backup file first.');
      return;
    }
    setImportError(null);
    setConfirmImport(true);
  };

  const confirmImportNow = () => {
    try {
      onImportJson(importText, importMode);
      setConfirmImport(false);
      setImportText('');
      setImportFileName('');
      onClose();
    } catch (error) {
      setConfirmImport(false);
      setImportError(error instanceof Error ? error.message : 'Could not import that backup.');
    }
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="settings-title"
      initialFocusRef={nameRef}
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[620px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between px-5 pt-5 sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Settings2 size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Settings
              </p>
              <h2
                id="settings-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Make Kando yours
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pb-4 pt-4 sm:px-7">
          {/* Name */}
          <section aria-labelledby="settings-name-heading">
            <h3
              id="settings-name-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Your name
            </h3>
            <label className="mt-2 block">
              <span className="sr-only">Your name</span>
              <input
                ref={nameRef}
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                placeholder="You"
                autoComplete="off"
                className="h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
            </label>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Comments, activity, and reactions use this name. Leave it blank to use “You”.
              Existing comments keep the name they were written with.
            </p>
          </section>

          {/* View as */}
          <section aria-labelledby="settings-viewas-heading">
            <h3
              id="settings-viewas-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              View as
            </h3>
            <label className="mt-2 block">
              <span className="sr-only">View as member</span>
              <select
                aria-label="View as member"
                value={viewAsId}
                onChange={(event) => onSetViewAs(event.target.value || null)}
                className="h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[14px] font-semibold text-ink transition focus:border-ember-strong"
              >
                <option value="">
                  {workspace.settings.displayName || 'You'} (current user, Admin)
                </option>
                {viewAsOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} ({member.role})
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Preview Kando as another member of {activeWorkspace.name}. On boards where they are an
              Observer or Guest, editing controls are hidden and a read-only banner is shown.
            </p>
          </section>

          {/* Appearance */}
          <section aria-labelledby="settings-appearance-heading">
            <h3
              id="settings-appearance-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Appearance
            </h3>
            <div className="mt-2.5" role="group" aria-label="Theme">
              <p className="text-[12px] font-bold text-ink-soft">Theme</p>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {THEMES.map((option) => {
                  const Icon = option.icon;
                  const selected = theme === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`Theme: ${option.label}`}
                      onClick={() => onSetTheme(option.id)}
                      className={`flex h-11 items-center justify-center gap-2 rounded-2xl border text-[12.5px] font-bold transition ${
                        selected
                          ? 'border-ink bg-ink text-paper'
                          : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                      }`}
                    >
                      <Icon size={15} aria-hidden="true" />
                      {option.label}
                      {selected ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mt-3.5" role="group" aria-label="Density">
              <p className="text-[12px] font-bold text-ink-soft">Density</p>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {DENSITIES.map((option) => {
                  const selected = density === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`Density: ${option.label}`}
                      onClick={() => onSetDensity(option.id)}
                      className={`flex flex-col items-start rounded-2xl border px-3.5 py-2.5 text-left transition ${
                        selected
                          ? 'border-ink bg-ink text-paper'
                          : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-[12.5px] font-bold">
                        {option.label}
                        {selected ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : null}
                      </span>
                      <span
                        className={`mt-0.5 text-[11px] font-semibold ${
                          selected ? 'text-paper/70' : 'text-muted'
                        }`}
                      >
                        {option.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              Theme and density save with this workspace. Board backgrounds are set per board from
              the home page cover picker or board settings.
            </p>
          </section>

          {/* Backup */}
          <section aria-labelledby="settings-backup-heading">
            <h3
              id="settings-backup-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Backup &amp; restore
            </h3>
            <div className="mt-2.5 rounded-[22px] border border-line bg-paper p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-ink">Export workspace JSON</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    Downloads every board, card, checklist, comment, and attachment as one JSON
                    file.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onExportJson}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                >
                  <Download size={14} aria-hidden="true" />
                  Export JSON
                </button>
              </div>

              <div className="mt-4 border-t border-line/80 pt-4">
                <p className="text-[13px] font-bold text-ink">Import a backup</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Choose a Kando JSON backup. Merge adds its boards to yours; replace swaps the
                  whole workspace.
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  aria-label="Choose backup file"
                  tabIndex={-1}
                  className="sr-only"
                  onChange={(event) => {
                    void handleFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                  >
                    <Upload size={14} aria-hidden="true" />
                    Choose backup file
                  </button>
                  {importFileName ? (
                    <span className="truncate text-[12px] font-semibold text-ink-soft">
                      {importFileName}
                    </span>
                  ) : null}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Import mode">
                  <button
                    type="button"
                    aria-pressed={importMode === 'merge'}
                    onClick={() => setImportMode('merge')}
                    className={`h-9 rounded-full border px-3.5 text-[12px] font-bold transition ${
                      importMode === 'merge'
                        ? 'border-ink bg-ink text-paper'
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                    }`}
                  >
                    Merge boards
                  </button>
                  <button
                    type="button"
                    aria-pressed={importMode === 'replace'}
                    onClick={() => setImportMode('replace')}
                    className={`h-9 rounded-full border px-3.5 text-[12px] font-bold transition ${
                      importMode === 'replace'
                        ? 'border-ink bg-ink text-paper'
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                    }`}
                  >
                    Replace workspace
                  </button>
                  <button
                    type="button"
                    onClick={requestImport}
                    disabled={!importText}
                    className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                  >
                    Import backup
                  </button>
                </div>

                {confirmImport ? (
                  <div
                    role="alertdialog"
                    aria-label="Confirm backup import"
                    className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3.5"
                  >
                    <p className="text-[12.5px] font-bold text-[#71500A]">
                      {importMode === 'replace'
                        ? 'Replace your whole workspace with this backup?'
                        : 'Merge the boards from this backup into your workspace?'}
                    </p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
                      {importMode === 'replace'
                        ? 'Every current board, card, and setting in this browser will be replaced. This cannot be undone.'
                        : 'Boards with matching ids get fresh copies, so nothing you already have is overwritten.'}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={confirmImportNow}
                        className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f]"
                      >
                        {importMode === 'replace' ? 'Replace workspace' : 'Merge boards'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmImport(false)}
                        className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                {importError ? (
                  <p role="alert" className="mt-2 text-xs font-semibold text-[#9F2C16]">
                    {importError}
                  </p>
                ) : null}
              </div>
            </div>
          </section>

          {/* Reset */}
          <section aria-labelledby="settings-reset-heading">
            <h3
              id="settings-reset-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Sample data
            </h3>
            <div className="mt-2.5 rounded-[22px] border border-line bg-paper p-4">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ember-soft text-ember-strong">
                  <RotateCcw size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-ink">Reset sample data</h4>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    Replace every board in this browser with the three original sample boards. Use
                    this for a clean demo or a fresh start.
                  </p>
                  <button
                    type="button"
                    onClick={onRequestReset}
                    className="mt-3 inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink transition hover:border-ember/40 hover:bg-ember-soft/50"
                  >
                    Reset sample data
                  </button>
                </div>
              </div>
            </div>
          </section>

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            Kando is local-first. Your boards, attachments, and settings live in this browser with
            IndexedDB. There is no account and nothing is sent to a server.
          </p>
        </div>

        <div className="flex flex-none items-center justify-end gap-2 border-t border-line/80 px-5 py-4 sm:px-7">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full border border-line-strong bg-surface px-5 text-sm font-semibold text-ink transition hover:bg-canvas"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}
