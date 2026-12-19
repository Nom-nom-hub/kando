import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Monitor,
  Moon,
  RotateCcw,
  Server,
  Settings2,
  ShieldCheck,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { Density, KandoState, ThemeMode } from '../types';
import { getActiveWorkspace, getCurrentUserMember } from '../lib/roles';
import { ApiTokensSection } from './ApiTokensSection';
import { Modal } from './Modal';

interface SettingsDialogProps {
  workspace: KandoState;
  focusSection?: 'ai' | 'density' | 'backup' | null;
  onClose: () => void;
  onSaveName: (name: string) => void;
  onSetTheme: (theme: ThemeMode) => void;
  onSetDensity: (density: Density) => void;
  onSetViewAs: (memberId: string | null) => void;
  onExportJson: () => void;
  onImportJson: (text: string, mode: 'replace' | 'merge') => void;
  onRequestReset: () => void;
  teamMode?: boolean;
  canUseCustomThemes?: boolean;
  teamEmail?: string | null;
  teamRole?: string | null;
  serverName?: string | null;
  onConnectServer?: () => void;
  onBringLocalBoards?: () => void;
  onSignOut?: () => void;
  onOpenAdmin?: () => void;
  onChangePassword?: (currentPassword: string, newPassword: string) => Promise<void>;
}

const PASSWORD_FIELD =
  'mt-1 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';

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
  focusSection = null,
  onClose,
  onSaveName,
  onSetTheme,
  onSetDensity,
  onSetViewAs,
  onExportJson,
  onImportJson,
  onRequestReset,
  teamMode = false,
  canUseCustomThemes = true,
  teamEmail = null,
  teamRole = null,
  serverName = null,
  onConnectServer,
  onBringLocalBoards,
  onSignOut,
  onOpenAdmin,
  onChangePassword,
}: SettingsDialogProps) {
  const [name, setName] = useState(workspace.settings.displayName);
  const [changeOpen, setChangeOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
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

  useEffect(() => {
    if (!focusSection) return;
    const frame = window.requestAnimationFrame(() => {
      const targetId =
        focusSection === 'ai'
          ? teamMode
            ? 'settings-tokens-heading'
            : 'settings-team-heading'
          : focusSection === 'density'
            ? 'settings-appearance-heading'
            : 'settings-backup-heading';
      const target = document.getElementById(targetId);
      if (!target) return;
      const scroller = target.closest<HTMLElement>('.kando-scroll');
      if (!scroller) {
        target.scrollIntoView({ block: 'start', behavior: 'auto' });
        return;
      }
      const top =
        target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      scroller.scrollTop = Math.max(0, top - 8);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusSection, teamMode]);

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
    if (teamMode) setImportMode('merge');
    setConfirmImport(true);
  };

  const confirmImportNow = () => {
    try {
      onImportJson(importText, teamMode ? 'merge' : importMode);
      setConfirmImport(false);
      setImportText('');
      setImportFileName('');
      onClose();
    } catch (error) {
      setConfirmImport(false);
      setImportError(error instanceof Error ? error.message : 'Could not import that backup.');
    }
  };

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!onChangePassword) return;
    setPasswordError(null);
    setPasswordNotice(null);
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('Use at least 8 characters for the new password.');
      return;
    }
    setPasswordBusy(true);
    try {
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setChangeOpen(false);
      setPasswordNotice('Password changed. Other devices were signed out.');
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'Could not change the password.');
    } finally {
      setPasswordBusy(false);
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
        <div className="flex flex-none items-start justify-between px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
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
              {teamMode
                ? 'This is your account name on the server. Comments, activity, mentions and notifications use it, and teammates see this name.'
                : 'Comments, activity, and reactions use this name. Leave it blank to use “You”. Existing comments keep the name they were written with.'}
            </p>
          </section>

          {/* View as (local preview only) */}
          {!teamMode ? (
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
                Preview Kando as another member of {activeWorkspace.name}. On boards where they are
                an Observer or Guest, editing controls are hidden and a read-only banner is shown.
              </p>
            </section>
          ) : null}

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
                  const locked = !canUseCustomThemes && option.id !== 'light';
                  const selected = (canUseCustomThemes ? theme : 'light') === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={selected}
                      aria-label={`Theme: ${option.label}`}
                      disabled={locked}
                      title={locked ? 'Custom themes need Pro or Team.' : undefined}
                      onClick={() => {
                        if (!locked) onSetTheme(option.id);
                      }}
                      className={`flex h-11 items-center justify-center gap-2 rounded-2xl border text-[12.5px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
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
              {!canUseCustomThemes ? (
                <p className="mt-2 text-[11.5px] font-semibold text-muted">
                  Custom themes need Pro or Team.{' '}
                  <a href="/billing" className="font-bold text-ember-strong underline">
                    See plans
                  </a>
                </p>
              ) : null}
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
                    {teamMode
                      ? 'Downloads the boards, cards, checklists, comments and attachments you can see as one JSON file. Admins can also download a full server backup in Admin → Backups.'
                      : 'Downloads every board, card, checklist, comment, and attachment as one JSON file.'}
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
                  {teamMode
                    ? 'Choose a Kando JSON backup (for example an export from local mode). Boards are merged into the team workspace and sync to everyone. Boards with the same id get fresh copies, so nothing is overwritten.'
                    : 'Choose a Kando JSON backup. Merge adds its boards to yours; replace swaps the whole workspace.'}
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
                    <span className="break-words text-[12px] font-semibold text-ink-soft">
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
                  {!teamMode ? (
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
                  ) : null}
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
                      {teamMode
                        ? 'Merge the boards from this backup into the team workspace?'
                        : importMode === 'replace'
                          ? 'Replace your whole workspace with this backup?'
                          : 'Merge the boards from this backup into your workspace?'}
                    </p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-[#71500A]/85">
                      {teamMode
                        ? 'New boards sync to everyone on the team. Boards with matching ids get fresh copies, so nothing on the server is overwritten.'
                        : importMode === 'replace'
                          ? 'Every current board, card, and setting in this browser will be replaced. This cannot be undone.'
                          : 'Boards with matching ids get fresh copies, so nothing you already have is overwritten.'}
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={confirmImportNow}
                        className="h-9 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f]"
                      >
                        {!teamMode && importMode === 'replace' ? 'Replace workspace' : 'Merge boards'}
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

              {teamMode && onBringLocalBoards ? (
                <div className="mt-4 border-t border-line/80 pt-4">
                  <p className="text-[13px] font-bold text-ink">Bring boards from this browser</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    Copies the boards saved in local mode on this browser to your team workspace,
                    then syncs them to the server. Your local boards are not deleted.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onBringLocalBoards();
                      onClose();
                    }}
                    className="mt-2.5 inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                  >
                    <Upload size={14} aria-hidden="true" />
                    Bring local boards
                  </button>
                </div>
              ) : null}
            </div>
          </section>

          {/* Reset (local mode only) */}
          {!teamMode ? (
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
          ) : null}

          {teamMode ? (
            <section aria-labelledby="settings-account-heading">
              <h3
                id="settings-account-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Team account
              </h3>
              <div className="mt-2.5 rounded-[22px] border border-line bg-paper p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-[13px] font-bold text-ink">
                      {teamEmail ?? workspace.settings.displayName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {teamRole ?? 'Member'} on {serverName ?? 'this server'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onOpenAdmin ? (
                      <button
                        type="button"
                        onClick={onOpenAdmin}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                      >
                        <ShieldCheck size={14} aria-hidden="true" />
                        Open Admin
                      </button>
                    ) : null}
                    {onSignOut ? (
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                      >
                        <LogOut size={14} aria-hidden="true" />
                        Sign out
                      </button>
                    ) : null}
                  </div>
                </div>

                {passwordNotice ? (
                  <p
                    role="status"
                    className="mt-3 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12px] font-semibold text-ink"
                  >
                    {passwordNotice}
                  </p>
                ) : null}

                {!changeOpen ? (
                  <button
                    type="button"
                    onClick={() => {
                      setChangeOpen(true);
                      setPasswordError(null);
                      setPasswordNotice(null);
                    }}
                    className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                  >
                    <KeyRound size={14} aria-hidden="true" />
                    Change password
                  </button>
                ) : (
                  <form
                    onSubmit={(event) => void handleChangePassword(event)}
                    className="mt-3 space-y-2.5"
                    aria-label="Change password"
                  >
                    <label className="block">
                      <span className="text-[11.5px] font-bold text-ink-soft">Current password</span>
                      <input
                        aria-label="Current password"
                        type="password"
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        required
                        autoComplete="current-password"
                        className={PASSWORD_FIELD}
                      />
                    </label>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">
                          New password (at least 8 characters)
                        </span>
                        <input
                          aria-label="New password"
                          type="password"
                          value={newPassword}
                          onChange={(event) => setNewPassword(event.target.value)}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          className={PASSWORD_FIELD}
                        />
                      </label>
                      <label className="block">
                        <span className="text-[11.5px] font-bold text-ink-soft">
                          Confirm new password
                        </span>
                        <input
                          aria-label="Confirm new password"
                          type="password"
                          value={confirmPassword}
                          onChange={(event) => setConfirmPassword(event.target.value)}
                          required
                          autoComplete="new-password"
                          className={PASSWORD_FIELD}
                        />
                      </label>
                    </div>
                    {passwordError ? (
                      <p role="alert" className="text-xs font-semibold text-[#9F2C16]">
                        {passwordError}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={passwordBusy}
                        className="inline-flex h-10 items-center rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                      >
                        {passwordBusy ? 'Changing…' : 'Change password'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setChangeOpen(false);
                          setPasswordError(null);
                        }}
                        className="inline-flex h-10 items-center rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                      >
                        Cancel
                      </button>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-muted">
                      Other devices signed in to this account are signed out. This browser stays
                      signed in.
                    </p>
                  </form>
                )}
              </div>
            </section>
          ) : (
            <section aria-labelledby="settings-team-heading">
              <h3
                id="settings-team-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Team server
              </h3>
              <div className="mt-2.5 rounded-[22px] border border-line bg-paper p-4">
                <div className="flex items-start gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-fern-soft text-fern">
                    <Server size={17} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-sm font-bold text-ink">Working with a team?</h4>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      Connect to your own Kando server to sign in and sync boards with your team.
                      Local mode keeps working with no server: these boards stay in this browser.
                    </p>
                    {onConnectServer ? (
                      <button
                        type="button"
                        onClick={onConnectServer}
                        className="mt-3 inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-[13px] font-semibold text-ink transition hover:border-ember/40 hover:bg-ember-soft/50"
                      >
                        <Server size={14} aria-hidden="true" />
                        Connect to server…
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </section>
          )}

          {teamMode ? <ApiTokensSection teamRole={teamRole} /> : null}

          <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
            <Lock size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
            {teamMode
              ? `Team mode: boards are saved on ${serverName ?? 'your team server'} and cached in this browser so short disconnects do not lose work.`
              : 'Kando is local-first. Your boards, attachments, and settings live in this browser with IndexedDB. There is no account and nothing is sent to a server.'}
          </p>
        </div>

        <div className="flex flex-none items-center justify-end gap-2 border-t border-line/80 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-4">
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
