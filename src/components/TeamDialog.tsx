import { useRef, useState, type FormEvent } from 'react';
import { Server, X } from 'lucide-react';
import { Modal } from './Modal';

const LAST_SERVER_KEY = 'kando-server-url';

/** Normalizes a server address typed by a user. Returns null when invalid. */
export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(trimmed)?.[1];
  if (scheme && !/^https?$/i.test(scheme)) return null;
  const withScheme = scheme ? trimmed : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${path}`;
  } catch {
    return null;
  }
}

interface ConnectServerDialogProps {
  onClose: () => void;
}

/**
 * Local mode stays local. "Connect to server" opens the team server's own web
 * address in this browser, where the injected team flag shows the sign-in
 * screen. Local boards stay untouched until the user brings them over.
 */
export function ConnectServerDialog({ onClose }: ConnectServerDialogProps) {
  const [address, setAddress] = useState(() => {
    try {
      return window.localStorage.getItem(LAST_SERVER_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const base = normalizeServerUrl(address);
    if (!base) {
      setError('Enter a server address such as http://192.168.1.20:8080.');
      return;
    }
    try {
      window.localStorage.setItem(LAST_SERVER_KEY, base);
    } catch {
      // Ignore storage errors; opening the server still works.
    }
    window.location.assign(`${base}/#/signin`);
  };

  return (
    <Modal
      onClose={onClose}
      labelledBy="connect-server-title"
      initialFocusRef={inputRef}
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[520px] max-sm:rounded-[24px]"
    >
      <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Server size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Team mode
              </p>
              <h2
                id="connect-server-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Connect to a server
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close connect to server"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5 pt-4 sm:px-7">
          <p className="text-[13.5px] leading-relaxed text-ink-soft">
            Enter the address of your Kando team server. This browser opens the server&apos;s
            sign-in page, where you can sign in or create your account.
          </p>
          <label className="block">
            <span className="text-[12px] font-bold text-ink-soft">Server address</span>
            <input
              ref={inputRef}
              value={address}
              onChange={(event) => {
                setAddress(event.target.value);
                setError(null);
              }}
              placeholder="http://192.168.1.20:8080"
              inputMode="url"
              autoComplete="url"
              spellCheck={false}
              className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-4 text-[15px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
            />
          </label>
          {error ? (
            <p role="alert" className="text-xs font-semibold text-[#9F2C16]">
              {error}
            </p>
          ) : null}
          <div className="rounded-2xl border border-line bg-paper px-4 py-3 text-xs leading-relaxed text-muted">
            Local mode stays as it is: your boards stay in this browser. After you sign in on the
            server, open Settings → Bring local boards to copy them to your account.
            <span className="mt-2 block font-semibold text-ink-soft">
              Start a server with: <code className="rounded bg-canvas px-1.5 py-0.5">kando serve</code>{' '}
              (default port 8080).
            </span>
          </div>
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
            className="inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            <Server size={15} aria-hidden="true" />
            Open server sign-in
          </button>
        </div>
      </form>
    </Modal>
  );
}
