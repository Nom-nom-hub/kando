import {
  ArrowUpCircle,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import type { AdminUpdatesController } from './UpdateNotice';
import { currentUpdateResult } from '../lib/updateStatus';
import { formatTimestamp } from '../lib/date';

interface UpdatesPanelProps {
  updates: AdminUpdatesController;
  currentVersion: string;
  onOpenWhatsNew: () => void;
}

function whenLabel(iso: string): string {
  if (!iso) return 'Not checked yet';
  return formatTimestamp(iso, new Date()) || iso;
}

/**
 * Admin -> Updates: current version, last checked time, Check for updates,
 * the feed URL for transparency, and the history of applied updates.
 */
export function UpdatesPanel({ updates, currentVersion, onOpenWhatsNew }: UpdatesPanelProps) {
  const status = updates.status;
  if (!status) {
    return (
      <div
        data-testid="updates-panel"
        className="rounded-[22px] border border-line bg-paper p-5 text-[13px] text-muted"
      >
        {updates.loading ? 'Loading update status…' : 'Update status is not available right now.'}
      </div>
    );
  }
  if (status.hosted || !status.supported) {
    return (
      <div data-testid="updates-panel" className="rounded-[22px] border border-line bg-paper p-5">
        <h3 className="text-[13.5px] font-bold text-ink">Kando updates</h3>
        <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
          Updates for this hosted server are managed by the Kando operator.
        </p>
      </div>
    );
  }

  const current = status.currentVersion || currentVersion;
  const latest = status.latest;
  const applying = status.applying;
  const lastResult = currentUpdateResult(status);

  return (
    <div data-testid="updates-panel" className="space-y-4">
      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">Kando updates</h3>
            <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-muted">
              Kando checks the public update feed shortly after it starts and every 6 hours. Only
              an Admin can install an update, and Kando always asks first.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void updates.checkNow()}
            disabled={updates.busy !== null || applying}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            <RefreshCw
              size={14}
              className={updates.busy === 'check' ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {updates.busy === 'check' ? 'Checking…' : 'Check for updates'}
          </button>
        </div>

        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-canvas/60 px-3.5 py-3">
            <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">
              Current version
            </dt>
            <dd
              data-testid="updates-current-version"
              className="mt-1 text-[14px] font-bold text-ink"
            >
              Kando {current}
            </dd>
          </div>
          <div className="rounded-2xl border border-line bg-canvas/60 px-3.5 py-3">
            <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">
              Last checked
            </dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              <Clock3 size={14} className="text-muted" aria-hidden="true" />
              <span data-testid="updates-last-checked" title={status.lastCheckedAt || undefined}>
                {whenLabel(status.lastCheckedAt)}
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-3 rounded-2xl border border-line bg-canvas/60 px-3.5 py-3">
          <label
            htmlFor="updates-feed-url"
            className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted"
          >
            Update feed URL
          </label>
          <input
            id="updates-feed-url"
            data-testid="updates-feed-url"
            type="text"
            readOnly
            value={status.feedUrl}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-1.5 h-9 w-full rounded-xl border border-line bg-surface px-2.5 font-mono text-[11.5px] text-ink-soft focus:border-ember-strong"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            Update checks are a plain GET of this JSON feed. Kando sends no account, usage or
            identifying data. Set <code className="rounded bg-surface px-1 py-0.5">KANDO_UPDATE_FEED</code>{' '}
            to use another feed.
          </p>
        </div>

        {updates.checkMessage ? (
          <p
            role="status"
            data-testid="updates-check-message"
            className="mt-3 rounded-2xl border border-[#E7C77A] bg-[#FBF0D2] px-3.5 py-2.5 text-xs font-semibold text-[#71500A]"
          >
            {updates.checkMessage}
          </p>
        ) : null}
        {updates.error ? (
          <p
            role="alert"
            className="mt-3 rounded-2xl border border-[#F0C7B8] bg-[#FBEDE7] px-3.5 py-2.5 text-xs font-semibold text-[#8A3A20]"
          >
            {updates.error}
          </p>
        ) : null}
        {applying ? (
          <p
            role="status"
            data-testid="updates-applying-status"
            className="mt-3 flex items-start gap-2 rounded-2xl border border-[#E7C77A] bg-[#FBF0D2] px-3.5 py-3 text-xs font-semibold leading-relaxed text-[#71500A]"
          >
            <RefreshCw size={14} className="mt-0.5 flex-none animate-spin" aria-hidden="true" />
            <span>
              Updating Kando{status.applyingVersion ? ` to ${status.applyingVersion}` : ''}… Kando
              will restart on the same port and keep your data. Keep this page open.
            </span>
          </p>
        ) : null}
        {!applying && lastResult ? (
          <p
            role={lastResult.status === 'failed' ? 'alert' : 'status'}
            data-testid="updates-last-result"
            className={`mt-3 flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-xs font-semibold leading-relaxed ${
              lastResult.status === 'failed'
                ? 'border-[#F0C7B8] bg-[#FBEDE7] text-[#8A3A20]'
                : 'border-[#B9DCC8] bg-[#EAF5EE] text-[#245A3D]'
            }`}
          >
            {lastResult.status === 'failed' ? (
              <TriangleAlert size={14} className="mt-0.5 flex-none" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={14} className="mt-0.5 flex-none" aria-hidden="true" />
            )}
            <span>{lastResult.message}</span>
          </p>
        ) : null}
      </section>

      <section
        data-testid="updates-available"
        className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
      >
        <h3 className="text-[13.5px] font-bold text-ink">Available release</h3>
        {latest && status.available ? (
          <div className="mt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF0D2] px-2.5 py-1 text-[11px] font-bold text-[#71500A]">
                <Sparkles size={12} aria-hidden="true" />
                Kando {latest.version} is available
              </span>
              {status.dismissed ? (
                <span className="text-[11px] font-semibold text-muted">
                  Hidden for now after you chose Later. A newer version will show again.
                </span>
              ) : null}
            </div>
            <p className="mt-2 text-[13.5px] font-bold text-ink">{latest.title}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-soft">{latest.summary}</p>
            <button
              type="button"
              onClick={onOpenWhatsNew}
              className="mt-3 inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f]"
            >
              <ArrowUpCircle size={14} aria-hidden="true" />
              What&apos;s new in {latest.version}
            </button>
          </div>
        ) : (
          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
            {latest
              ? `Kando ${current} is up to date. The feed lists ${latest.version}.`
              : 'No release details yet. Press Check for updates to fetch the feed.'}
          </p>
        )}
      </section>

      <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="text-[13.5px] font-bold text-ink">Applied updates</h3>
        <p className="mt-1 text-[12px] leading-relaxed text-muted">
          Times and results of updates applied from this server.
        </p>
        {status.history.length === 0 ? (
          <p data-testid="updates-history-empty" className="mt-3 text-[12px] text-muted">
            No updates applied yet.
          </p>
        ) : (
          <ul aria-label="Applied updates" className="mt-3 space-y-2">
            {status.history.map((entry, index) => (
              <li
                key={`${entry.at}-${entry.version}-${index}`}
                data-testid="update-history-entry"
                className="rounded-2xl border border-line bg-canvas/60 px-3.5 py-3"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {entry.status === 'failed' ? (
                    <TriangleAlert size={14} className="text-[#A3492C]" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={14} className="text-[#2F6B55]" aria-hidden="true" />
                  )}
                  <span className="text-[12.5px] font-bold text-ink">
                    Kando {entry.version} · {entry.status === 'failed' ? 'Failed' : 'Updated'}
                  </span>
                  <span className="ml-auto text-[11px] text-muted">
                    {formatTimestamp(entry.at, new Date()) || entry.at}
                  </span>
                </div>
                <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">{entry.message}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
