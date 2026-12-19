import { useEffect, useState } from 'react';
import { BellRing, TriangleAlert } from 'lucide-react';
import {
  disableBrowserPush,
  enableBrowserPush,
  isBrowserPushSubscribed,
  pushConfigRequest,
  pushStateLabel,
  pushSupported,
  type PushBrowserState,
  type PushConfig,
} from '../lib/push';

/**
 * Per-browser web push opt-in, shown in the Notifications dialog. The whole
 * block renders nothing when the server has no VAPID keys, so local installs
 * stay clean.
 */
export function PushSettings() {
  const [config, setConfig] = useState<PushConfig | null>(null);
  const [state, setState] = useState<PushBrowserState>('unsubscribed');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshState = async () => {
    if (!pushSupported()) {
      setState('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setState('denied');
      return;
    }
    const subscribed = await isBrowserPushSubscribed();
    setState(subscribed ? 'subscribed' : 'unsubscribed');
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const cfg = await pushConfigRequest();
        if (!active) return;
        if (!cfg.enabled) {
          setConfig({ enabled: false, publicKey: '', subject: '' });
          setState('disabled');
          return;
        }
        setConfig(cfg);
        await refreshState();
      } catch {
        // The server may be an older version without push; hide the block.
        if (active) setConfig({ enabled: false, publicKey: '', subject: '' });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!config) return null;
  if (!config.enabled) return null;
  if (state === 'unsupported' || state === 'disabled') return null;

  const enable = async () => {
    setError(null);
    setBusy(true);
    try {
      await enableBrowserPush(config.publicKey);
      await refreshState();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not turn on browser notifications.');
      await refreshState();
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setError(null);
    setBusy(true);
    try {
      await disableBrowserPush();
      await refreshState();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not turn off browser notifications.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-3 rounded-2xl border border-line bg-paper px-4 py-3" data-testid="push-settings">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
            <BellRing size={14} aria-hidden="true" className="text-ember-strong" />
            Browser notifications
          </p>
          <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
            {pushStateLabel(state)} · Mention, assignment and due-soon alerts on this device.
          </p>
        </div>
        {state === 'denied' ? null : state === 'subscribed' ? (
          <button
            type="button"
            onClick={() => void disable()}
            disabled={busy}
            className="inline-flex h-9 shrink-0 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            {busy ? 'Working…' : 'Turn off'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void enable()}
            disabled={busy}
            className="inline-flex h-9 shrink-0 items-center rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            {busy ? 'Working…' : 'Turn on'}
          </button>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-[11.5px] font-semibold text-[#9F2C16]">
          <TriangleAlert size={13} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}
