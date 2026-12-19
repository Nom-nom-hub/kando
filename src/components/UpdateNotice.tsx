import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  TeamApiError,
  teamApi,
  type TeamUpdateHistoryEntry,
  type TeamUpdateStatus,
} from '../lib/team';
import { currentUpdateResult } from '../lib/updateStatus';
import { formatFullTimestamp } from '../lib/date';
import { Modal } from './Modal';

export interface AdminUpdatesController {
  status: TeamUpdateStatus | null;
  loading: boolean;
  busy: 'check' | 'later' | 'apply' | 'toggle' | null;
  checkMessage: string | null;
  error: string | null;
  checkNow: () => Promise<void>;
  setChecksEnabled: (enabled: boolean) => Promise<void>;
  hideLater: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  refresh: () => Promise<void>;
}

function updateErrorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server right now.';
}

function releaseDateLabel(iso: string): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/**
 * Loads the admin-only update status for a self-hosted workspace Admin. It
 * polls gently in the background while an update is being applied, and after
 * a successful update reloads the page so the browser picks up the new web
 * app served by the new binary.
 */
export function useAdminUpdates(enabled: boolean): AdminUpdatesController {
  const [status, setStatus] = useState<TeamUpdateStatus | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [busy, setBusy] = useState<'check' | 'later' | 'apply' | 'toggle' | null>(null);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const enabledRef = useRef(enabled);
  const reloadTimerRef = useRef<number | null>(null);

  useEffect(() => {
    enabledRef.current = enabled;
    if (!enabled) {
      setStatus(null);
      setLoading(false);
      setBusy(null);
      setCheckMessage(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const load = async () => {
      try {
        const res = await teamApi.adminUpdates();
        if (!cancelled && enabledRef.current) {
          setStatus(res);
          setError(null);
        }
      } catch {
        // Background status fetch stays silent; the Admin panel still opens.
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    // A second quick read covers the feed check that runs shortly after server start.
    const early = window.setTimeout(() => void load(), 1600);
    const timer = window.setInterval(() => void load(), 60_000);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      window.clearTimeout(early);
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled]);

  const refresh = useCallback(async () => {
    if (!enabledRef.current) return;
    try {
      const res = await teamApi.adminUpdates();
      setStatus(res);
      setError(null);
    } catch {
      // Silent refresh.
    }
  }, []);

  // Poll while an update is being applied. The server intentionally goes away
  // briefly during the restart, so fetch errors keep the polling loop alive.
  const applying = status?.applying === true;
  useEffect(() => {
    if (!enabled || !applying) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await teamApi.adminUpdates();
        if (cancelled) return;
        setStatus(res);
        setError(null);
      } catch {
        // Server is restarting; keep the applying state and poll again.
      }
    };
    const timer = window.setInterval(() => void poll(), 1600);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, applying]);

  // After the new version answers, reload once to load any new web assets.
  useEffect(() => {
    if (!status || status.applying) return;
    const result = currentUpdateResult(status);
    if (!result || result.status !== 'success' || status.currentVersion !== result.version) return;
    const flag = `kando-update-reloaded:${result.version}`;
    try {
      if (window.sessionStorage.getItem(flag) === '1') return;
      window.sessionStorage.setItem(flag, '1');
    } catch {
      // If sessionStorage is unavailable, skip the automatic reload.
      return;
    }
    if (reloadTimerRef.current === null) {
      reloadTimerRef.current = window.setTimeout(() => window.location.reload(), 1200);
    }
  }, [status]);

  useEffect(
    () => () => {
      if (reloadTimerRef.current !== null) window.clearTimeout(reloadTimerRef.current);
    },
    [],
  );

  const checkNow = useCallback(async () => {
    setBusy('check');
    setCheckMessage(null);
    setError(null);
    try {
      const res = await teamApi.adminUpdatesCheck();
      setStatus(res);
      setCheckMessage(res.checkMessage || null);
    } catch (err) {
      setError(updateErrorText(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const setChecksEnabled = useCallback(async (enabled: boolean) => {
    setBusy('toggle');
    setError(null);
    setCheckMessage(null);
    try {
      const res = await teamApi.adminUpdatesSettings(enabled);
      setStatus(res);
    } catch (err) {
      setError(updateErrorText(err));
    } finally {
      setBusy(null);
    }
  }, []);

  const hideLater = useCallback(async () => {
    const version = status?.latest?.version;
    if (!version) return;
    setBusy('later');
    setError(null);
    try {
      const res = await teamApi.adminUpdatesLater(version);
      setStatus(res);
    } catch (err) {
      setError(updateErrorText(err));
    } finally {
      setBusy(null);
    }
  }, [status?.latest?.version]);

  const applyUpdate = useCallback(async () => {
    const version = status?.latest?.version;
    if (!version) return;
    setBusy('apply');
    setError(null);
    setCheckMessage(null);
    try {
      const res = await teamApi.adminUpdatesApply(version);
      setStatus(res);
    } catch (err) {
      setError(updateErrorText(err));
    } finally {
      setBusy(null);
    }
  }, [status?.latest?.version]);

  return {
    status,
    loading,
    busy,
    checkMessage,
    error,
    checkNow,
    setChecksEnabled,
    hideLater,
    applyUpdate,
    refresh,
  };
}

interface UpdateBannerProps {
  updates: AdminUpdatesController;
  hidden?: boolean;
  onOpenWhatsNew: (mode: 'info' | 'confirm') => void;
}

/** Small banner for the self-hosted workspace Admin when a newer Kando exists. */
export function UpdateBanner({ updates, hidden = false, onOpenWhatsNew }: UpdateBannerProps) {
  const status = updates.status;
  if (!status || status.hosted || !status.supported || status.checksEnabled === false) return null;
  const latest = status.latest;
  if (status.applying) {
    return (
      <div
        data-testid="update-applying-banner"
        role="status"
        className="flex flex-none items-center justify-center gap-2 border-b border-[#E7C77A] bg-[#FBF0D2] px-4 py-2.5 text-xs font-bold text-[#71500A] sm:px-6 lg:px-8 2xl:px-12"
      >
        <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
        Updating Kando{status.applyingVersion ? ` to ${status.applyingVersion}` : ''}… Kando will
        restart and keep your data.
      </div>
    );
  }
  if (hidden || !latest || !status.available || status.dismissed) return null;
  return (
    <div
      data-testid="update-banner"
      role="region"
      aria-label="Kando update available"
      className="flex-none border-b border-[#E7C77A] bg-[#FBF0D2] px-4 py-2.5 text-[#71500A] sm:px-6 lg:px-8 2xl:px-12"
    >
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2">
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold">
          <Sparkles size={15} aria-hidden="true" />
          Kando {latest.version} is available
        </span>
        <span className="min-w-0 flex-1 basis-48 break-words text-xs font-medium text-[#71500A]/85">
          {latest.title}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenWhatsNew('info')}
            className="h-8 rounded-full border border-[#D9B665] bg-white/70 px-3.5 text-[11.5px] font-bold text-[#71500A] transition hover:bg-white"
          >
            What&apos;s new
          </button>
          <button
            type="button"
            onClick={() => onOpenWhatsNew('confirm')}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[11.5px] font-bold text-paper transition hover:bg-[#2b352f]"
          >
            <ArrowUpCircle size={13} aria-hidden="true" />
            Update now
          </button>
          <button
            type="button"
            onClick={() => void updates.hideLater()}
            disabled={updates.busy === 'later'}
            className="h-8 rounded-full px-3 text-[11.5px] font-bold text-[#71500A]/80 transition hover:bg-white/60 hover:text-[#71500A] disabled:opacity-50"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}

interface WhatsNewDialogProps {
  updates: AdminUpdatesController;
  startConfirm?: boolean;
  onClose: () => void;
}

/** Admin update review: version, date, title, summary, changes and Update now / Later. */
export function WhatsNewDialog({ updates, startConfirm = false, onClose }: WhatsNewDialogProps) {
  const [confirming, setConfirming] = useState(startConfirm);
  const status = updates.status;
  const latest = status?.latest;
  const [closingLater, setClosingLater] = useState(false);

  if (!status || !latest || status.checksEnabled === false) return null;
  const applying = status.applying;
  const currentResult = currentUpdateResult(status);
  const result: TeamUpdateHistoryEntry | null =
    currentResult && currentResult.version === latest.version ? currentResult : null;
  const failed = !applying && result?.status === 'failed';
  const succeeded = !applying && result?.status === 'success' && status.currentVersion === latest.version;

  useEffect(() => {
    if (applying) setConfirming(false);
  }, [applying]);


  const handleLater = async () => {
    setClosingLater(true);
    await updates.hideLater();
    setClosingLater(false);
    onClose();
  };

  return (
    <Modal
      onClose={onClose}
      ariaLabel={`What's new in Kando ${latest.version}`}
      panelClassName="max-w-[560px]"
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 flex-none place-items-center rounded-2xl bg-[#FBF0D2] text-[#71500A]">
              <Sparkles size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                What&apos;s new
              </p>
              <h2 className="font-display text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                Kando {latest.version}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close what's new"
            className="grid h-9 w-9 flex-none place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
          <span>Released {releaseDateLabel(latest.date)}</span>
          <span aria-hidden="true">·</span>
          <span>
            You are on Kando {status.currentVersion}
          </span>
        </div>

        <h3 className="mt-4 font-display text-[19px] font-semibold leading-snug tracking-[-0.01em] text-ink">
          {latest.title}
        </h3>
        <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">{latest.summary}</p>

        <div
          data-testid="whats-new-changes"
          className="mt-4 max-h-[38vh] space-y-3 overflow-y-auto rounded-2xl border border-line bg-canvas/70 p-4"
        >
          {latest.changes.map((section, sectionIndex) => (
            <div key={`${section.heading ?? 'changes'}-${sectionIndex}`}>
              {section.heading ? (
                <h4 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">
                  {section.heading}
                </h4>
              ) : null}
              <ul className={`space-y-2 ${section.heading ? 'mt-1.5' : ''}`}>
                {section.items.map((item, itemIndex) => (
                  <li
                    key={`${itemIndex}-${item.slice(0, 24)}`}
                    className="flex gap-2.5 text-[12.5px] leading-relaxed text-ink-soft"
                  >
                    <span
                      className="mt-[7px] h-1.5 w-1.5 flex-none rounded-full bg-ember-strong"
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {applying ? (
          <div
            role="status"
            data-testid="update-applying-status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#E7C77A] bg-[#FBF0D2] px-3.5 py-3 text-xs font-semibold leading-relaxed text-[#71500A]"
          >
            <RefreshCw size={15} className="mt-0.5 flex-none animate-spin" aria-hidden="true" />
            <span>
              Updating Kando to {latest.version}… Kando takes a safety backup, restarts and keeps
              all your data. Keep this page open.
            </span>
          </div>
        ) : null}

        {succeeded ? (
          <div
            role="status"
            data-testid="update-result"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#B9DCC8] bg-[#EAF5EE] px-3.5 py-3 text-xs font-semibold leading-relaxed text-[#245A3D]"
          >
            <CheckCircle2 size={15} className="mt-0.5 flex-none" aria-hidden="true" />
            <span>Updated to Kando {latest.version}. Reloading…</span>
          </div>
        ) : null}

        {failed && !confirming ? (
          <div
            role="alert"
            data-testid="update-result"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#F0C7B8] bg-[#FBEDE7] px-3.5 py-3 text-xs font-semibold leading-relaxed text-[#8A3A20]"
          >
            <TriangleAlert size={15} className="mt-0.5 flex-none" aria-hidden="true" />
            <span>{result?.message}</span>
          </div>
        ) : null}

        {updates.error && !applying ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#F0C7B8] bg-[#FBEDE7] px-3.5 py-3 text-xs font-semibold leading-relaxed text-[#8A3A20]"
          >
            <TriangleAlert size={15} className="mt-0.5 flex-none" aria-hidden="true" />
            <span>{updates.error}</span>
          </div>
        ) : null}

        {applying || succeeded ? null : confirming ? (
          <div
            role="group"
            aria-label="Confirm update"
            className="mt-4 rounded-2xl border border-line-strong bg-surface p-4"
          >
            <p className="text-[13px] font-bold text-ink">Update to Kando {latest.version}?</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">
              Kando takes a fresh safety backup first, then downloads the update, checks its
              checksum and restarts on the same port with the same data folder. If anything fails,
              Kando rolls back to {status.currentVersion} and your data stays untouched.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  void updates.applyUpdate();
                }}
                disabled={updates.busy === 'apply'}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <ArrowUpCircle size={15} aria-hidden="true" />
                {updates.busy === 'apply' ? 'Starting update…' : 'Update now'}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={updates.busy === 'apply'}
                className="inline-flex h-10 items-center justify-center rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!status.available || updates.busy !== null || applying}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
            >
              <ArrowUpCircle size={15} aria-hidden="true" />
              {failed ? 'Try again' : 'Update now'}
            </button>
            <button
              type="button"
              onClick={() => void handleLater()}
              disabled={updates.busy !== null || closingLater}
              className="inline-flex h-10 items-center justify-center rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
            >
              Later
            </button>
            <span className="ml-auto text-[11px] text-muted">
              Kando never updates without your click.
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function formatUpdateTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatFullTimestamp(iso) || iso;
}
