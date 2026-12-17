import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  Copy,
  Globe,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  Wifi,
} from 'lucide-react';
import { TeamApiError, teamApi, type TeamAccessAddress, type TeamAdminAccess } from '../lib/team';

const STEP_KEY = 'kando.access.checked-steps.v1';
const FIELD =
  'h-10 min-w-0 flex-1 basis-[200px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';

function errorText(error: unknown): string {
  if (error instanceof TeamApiError) return error.message;
  return 'Could not reach the server. Check that it is running and try again.';
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection copy
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function loadCheckedSteps(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(STEP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, boolean>;
  } catch {
    return {};
  }
}

function CodeBlock({
  label,
  code,
  copyKey,
  copiedKey,
  onCopy,
  testId,
}: {
  label: string;
  code: string;
  copyKey: string;
  copiedKey: string | null;
  onCopy: (text: string, key: string, label: string) => Promise<void>;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className="mt-2 overflow-hidden rounded-xl border border-line bg-canvas"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void onCopy(code, copyKey, `${label} example`)}
          className="inline-flex items-center gap-1 text-[11.5px] font-bold text-ink-soft transition hover:text-ink"
        >
          {copiedKey === copyKey ? (
            <Check size={12} aria-hidden="true" />
          ) : (
            <Copy size={12} aria-hidden="true" />
          )}
          {copiedKey === copyKey ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 text-[11px] leading-relaxed text-ink-soft">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function GuideStep({
  id,
  title,
  checked,
  onToggle,
  children,
}: {
  id: string;
  title: string;
  checked: boolean;
  onToggle: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <li className="rounded-2xl border border-line bg-surface p-3.5">
      <div className="flex items-start gap-2.5">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={() => onToggle(id)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-[#2f6b55]"
        />
        <div className="min-w-0 flex-1">
          <label
            htmlFor={id}
            className="cursor-pointer text-[12.5px] font-bold leading-snug text-ink"
          >
            {title}
          </label>
          <div className="mt-1 text-[11.5px] leading-relaxed text-muted">{children}</div>
        </div>
      </div>
    </li>
  );
}

function AddressCard({
  address,
  index,
  copiedKey,
  onCopy,
}: {
  address: TeamAccessAddress;
  index: number;
  copiedKey: string | null;
  onCopy: (text: string, key: string, label: string) => Promise<void>;
}) {
  const copyKey = `address-${index}`;
  return (
    <li
      data-testid="access-address"
      data-reachable={address.reachable ? 'true' : 'false'}
      data-private={address.private ? 'true' : 'false'}
      className={`rounded-2xl border p-3.5 ${
        address.reachable ? 'border-line bg-surface' : 'border-line bg-canvas/60'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] ${
            address.private
              ? 'border border-fern/25 bg-fern-soft text-ink'
              : 'border border-line bg-surface text-ink-soft'
          }`}
        >
          {address.label}
        </span>
        {address.interface ? (
          <span className="text-[11.5px] font-semibold text-muted">{address.interface}</span>
        ) : null}
        {!address.reachable ? (
          <span className="rounded-full border border-[#F0D79A] bg-[#FBF0D2] px-2.5 py-0.5 text-[10.5px] font-bold text-[#71500A]">
            Not reachable right now
          </span>
        ) : null}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          readOnly
          aria-label={`Network address ${index + 1}`}
          value={address.url}
          onFocus={(event) => event.currentTarget.select()}
          className={FIELD}
        />
        <button
          type="button"
          onClick={() => void onCopy(address.url, copyKey, 'Network address')}
          className={BTN_SECONDARY}
        >
          {copiedKey === copyKey ? (
            <Check size={14} aria-hidden="true" />
          ) : (
            <Copy size={14} aria-hidden="true" />
          )}
          {copiedKey === copyKey ? 'Copied' : 'Copy'}
        </button>
      </div>
      {address.reachable && address.qr ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <img
            src={address.qr}
            alt={`QR code for ${address.url}`}
            data-testid="access-qr"
            width={144}
            height={144}
            className="h-36 w-36 rounded-2xl border border-line bg-white p-2"
          />
          <p className="max-w-[320px] text-[11.5px] leading-relaxed text-muted">
            Scan this code with a phone camera on the same Wi-Fi to open Kando. The code is made
            by this server and needs no internet.
          </p>
        </div>
      ) : !address.reachable ? (
        <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
          This address cannot connect while Kando listens on localhost or another address. Use
          the restart command above to allow devices on your network.
        </p>
      ) : null}
    </li>
  );
}

export function AccessPanel() {
  const [data, setData] = useState<TeamAdminAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>(loadCheckedSteps);
  const copiedTimer = useRef<number | null>(null);
  const noticeTimer = useRef<number | null>(null);

  const load = useCallback(async (announce = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await teamApi.adminAccess();
      setData(res);
      if (announce) {
        setNotice('Access info refreshed.');
        if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
        noticeTimer.current = window.setTimeout(() => setNotice(null), 3000);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    };
  }, [load]);

  const onCopy = async (text: string, key: string, label: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopiedKey(key);
      setNotice(`${label} copied.`);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2500);
    } else {
      setNotice('Select the text and copy it with your keyboard.');
    }
  };

  const toggleStep = (id: string) => {
    setChecked((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        window.localStorage.setItem(STEP_KEY, JSON.stringify(next));
      } catch {
        // Saving check marks is an optional convenience.
      }
      return next;
    });
  };

  const remote = data?.remote;
  const tailscale = remote?.tailscale;
  const port = data?.listen.port ?? 0;
  const dnsName = tailscale?.dnsName || 'your-computer.your-tailnet.ts.net';
  const proxyLine = `kando serve --bind 127.0.0.1 --port ${port}`;
  const serveCommand = `tailscale serve --bg http://127.0.0.1:${port}`;
  const certCommand = `tailscale cert ${dnsName}`;
  const caddyExample = `kando.example.com {\n  reverse_proxy 127.0.0.1:${port} {\n    flush_interval -1\n  }\n}`;
  const nginxExample = `map $http_upgrade $connection_upgrade {\n  default upgrade;\n  '' close;\n}\n\nserver {\n  listen 443 ssl http2;\n  server_name kando.example.com;\n  ssl_certificate /etc/letsencrypt/live/kando.example.com/fullchain.pem;\n  ssl_certificate_key /etc/letsencrypt/live/kando.example.com/privkey.pem;\n  location / {\n    proxy_pass http://127.0.0.1:${port};\n    proxy_http_version 1.1;\n    proxy_set_header Upgrade $http_upgrade;\n    proxy_set_header Connection $connection_upgrade;\n    proxy_set_header Host $host;\n    proxy_set_header X-Forwarded-Proto $scheme;\n    proxy_set_header X-Real-IP $remote_addr;\n    proxy_buffering off;\n    proxy_cache off;\n    proxy_read_timeout 1h;\n  }\n}`;

  return (
    <div data-testid="access-panel" className="space-y-4">
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-[#71500A]"
        >
          <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-2.5 text-[12.5px] font-semibold leading-relaxed text-ink"
        >
          <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
          {notice}
        </p>
      ) : null}

      {loading && !data ? (
        <p role="status" className="py-8 text-center text-sm font-semibold text-muted">
          Checking how other devices can reach Kando…
        </p>
      ) : null}

      {data ? (
        <>
          <section className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
                  <Wifi size={16} aria-hidden="true" className="text-ember-strong" />
                  Access from other devices
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Use Kando on a phone, tablet, or another computer. Devices on the same Wi-Fi
                  open one of these addresses in their browser.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={loading}
                className={`${BTN_SECONDARY} h-9 px-3.5 text-[12px]`}
              >
                <RefreshCw size={13} aria-hidden="true" />
                {loading ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>

            <div
              data-testid="access-listen"
              className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[12px] font-semibold text-ink-soft"
            >
              <span className="font-bold text-ink">Listening on port {data.listen.port}</span>
              <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-[11px] font-bold text-ink-soft">
                {data.listen.localhostOnly
                  ? 'This computer only'
                  : data.listen.allInterfaces
                    ? 'All network interfaces'
                    : data.listen.displayHost}
              </span>
              <span className="font-mono text-[11px] text-muted">{data.listen.bindAddress}</span>
            </div>

            {data.listen.localhostOnly ? (
              <div
                data-testid="localhost-only-warning"
                role="alert"
                className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-3 text-[12px] leading-relaxed text-[#71500A]"
              >
                <p className="flex items-start gap-2 font-bold">
                  <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
                  Only this computer can connect right now
                </p>
                <p className="mt-1.5">
                  Kando is bound to {data.listen.host || 'localhost'}, so phones and other
                  computers cannot reach it. Stop Kando and start it again with one of these
                  safe options. This opens Kando to your local network only, not the internet.
                </p>
                <CodeBlock
                  label="Restart command"
                  code={data.listen.bindCommand}
                  copyKey="bind-command"
                  copiedKey={copiedKey}
                  onCopy={onCopy}
                  testId="bind-command"
                />
                <p className="mt-2 text-[11.5px]">
                  Or set <code className="rounded bg-paper/70 px-1 py-0.5 font-mono">KANDO_BIND=0.0.0.0</code>{' '}
                  before starting Kando. In Windows PowerShell:{' '}
                  <code className="rounded bg-paper/70 px-1 py-0.5 font-mono">
                    {data.listen.windowsEnvHint}
                  </code>
                </p>
              </div>
            ) : null}

            <div data-testid="access-addresses" className="mt-3 space-y-2.5">
              {data.addresses.length === 0 ? (
                <p className="rounded-2xl border border-line bg-surface px-4 py-4 text-[12px] leading-relaxed text-muted">
                  No local network address was found. Connect this computer to Wi-Fi or a network
                  cable, then select Refresh. You can also set up a remote path below.
                </p>
              ) : (
                <ul className="space-y-2.5" aria-label="Local network addresses">
                  {data.addresses.map((address, index) => (
                    <AddressCard
                      key={address.url}
                      address={address}
                      index={index}
                      copiedKey={copiedKey}
                      onCopy={onCopy}
                    />
                  ))}
                </ul>
              )}
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
              <ShieldCheck size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
              <span>{data.firewallNote}</span>
            </div>
            <div className="mt-2 flex items-start gap-2 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[11.5px] leading-relaxed text-muted">
              <Smartphone size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-soft" />
              <span>{data.installNote}</span>
            </div>
          </section>

          <section
            data-testid="remote-access"
            className="rounded-[22px] border border-line bg-paper p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
                  <Lock size={16} aria-hidden="true" className="text-ember-strong" />
                  Remote access
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  Reach Kando from outside your home or office. Pick one of the two paths below.
                </p>
              </div>
              <span
                data-testid="remote-access-status"
                className={`rounded-full border px-3 py-1 text-[11.5px] font-bold ${
                  remote?.enabled
                    ? 'border-fern/30 bg-fern-soft text-ink'
                    : 'border-line bg-surface text-ink-soft'
                }`}
              >
                {remote?.enabled ? 'Configured' : 'Off'}
              </span>
            </div>

            <p className="mt-2.5 rounded-2xl border border-line bg-surface px-3.5 py-3 text-[12px] leading-relaxed text-ink-soft">
              Remote access is off by default. Kando does not open router ports, use UPnP, or
              change firewall rules. Nothing below runs by itself. Choose a path and follow the
              steps when you want remote access.
            </p>
            {remote?.summary ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{remote.summary}</p>
            ) : null}

            <div
              data-testid="remote-access-checks"
              className="mt-2.5 flex flex-wrap gap-2 text-[11.5px] font-semibold"
            >
              <span className="rounded-full border border-line bg-surface px-3 py-1 text-ink-soft">
                Tailscale:{' '}
                {tailscale?.cliFound
                  ? tailscale.connected
                    ? `found${tailscale.addresses[0] ? ` · ${tailscale.addresses[0]}` : ''}`
                    : 'installed, not connected'
                  : 'not found on this computer'}
              </span>
              <span className="rounded-full border border-line bg-surface px-3 py-1 text-ink-soft">
                KANDO_BASE_URL: {remote?.baseUrl ? remote.baseUrl : 'not set'}
              </span>
            </div>

            {/* Tailscale path */}
            <div
              data-testid="tailscale-guide"
              className="mt-4 rounded-[20px] border border-fern/25 bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="flex items-center gap-2 text-[13px] font-bold text-ink">
                  <ShieldCheck size={15} aria-hidden="true" className="text-fern" />
                  Tailscale
                </h4>
                <span className="rounded-full border border-fern/25 bg-fern-soft px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink">
                  Recommended · private
                </span>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                Tailscale creates a private network between your own devices. Only people in
                your tailnet can reach Kando. No ports need to be opened on your router.
              </p>

              {tailscale?.cliFound && tailscale.connected ? (
                <div
                  data-testid="tailscale-detected"
                  className="mt-3 rounded-2xl border border-fern/25 bg-fern-soft px-3.5 py-3"
                >
                  <p className="text-[12px] font-bold text-ink">
                    Tailscale is detected on this computer
                    {tailscale.dnsName ? ` · ${tailscale.dnsName}` : ''}.
                  </p>
                  <ul className="mt-2 space-y-2">
                    {tailscale.urls.map((url, index) => (
                      <li key={url} className="flex flex-wrap items-center gap-2">
                        <input
                          readOnly
                          aria-label={`Tailscale address ${index + 1}`}
                          value={url}
                          onFocus={(event) => event.currentTarget.select()}
                          className="h-10 min-w-0 flex-1 basis-[200px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => void onCopy(url, `ts-ip-${index}`, 'Tailscale address')}
                          className={`${BTN_SECONDARY} h-10`}
                        >
                          {copiedKey === `ts-ip-${index}` ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copiedKey === `ts-ip-${index}` ? 'Copied' : 'Copy'}
                        </button>
                      </li>
                    ))}
                    {tailscale.magicDnsUrl ? (
                      <li className="flex flex-wrap items-center gap-2">
                        <input
                          readOnly
                          aria-label="Tailscale MagicDNS address"
                          value={tailscale.magicDnsUrl}
                          onFocus={(event) => event.currentTarget.select()}
                          className="h-10 min-w-0 flex-1 basis-[200px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void onCopy(tailscale.magicDnsUrl ?? '', 'ts-dns', 'MagicDNS address')
                          }
                          className={`${BTN_SECONDARY} h-10`}
                        >
                          {copiedKey === 'ts-dns' ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copiedKey === 'ts-dns' ? 'Copied' : 'Copy'}
                        </button>
                      </li>
                    ) : null}
                    {tailscale.httpsUrl ? (
                      <li className="flex flex-wrap items-center gap-2">
                        <input
                          readOnly
                          aria-label="Tailscale HTTPS address"
                          value={tailscale.httpsUrl}
                          onFocus={(event) => event.currentTarget.select()}
                          className="h-10 min-w-0 flex-1 basis-[200px] rounded-xl border border-line bg-surface px-3 font-mono text-[12px] font-semibold text-ink"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void onCopy(tailscale.httpsUrl ?? '', 'ts-https', 'HTTPS address')
                          }
                          className={`${BTN_SECONDARY} h-10`}
                        >
                          {copiedKey === 'ts-https' ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copiedKey === 'ts-https' ? 'Copied' : 'Copy'}
                        </button>
                      </li>
                    ) : null}
                  </ul>
                </div>
              ) : (
                <p
                  data-testid="tailscale-status"
                  className="mt-3 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[11.5px] leading-relaxed text-muted"
                >
                  {tailscale?.cliFound
                    ? 'Tailscale is installed on this computer, but it is not connected yet. Open Tailscale and sign in.'
                    : 'Tailscale was not found on this computer. Install it on this computer and on your phone or laptop to begin.'}
                </p>
              )}

              <ol className="mt-3 space-y-2">
                <GuideStep
                  id="tailscale:install"
                  title="Install Tailscale on this computer and on your phone or laptop"
                  checked={!!checked['tailscale:install']}
                  onToggle={toggleStep}
                >
                  Download it from <span className="font-semibold text-ink-soft">tailscale.com/download</span>{' '}
                  on each device. You can also use the Tailscale app from your phone&apos;s app
                  store.
                </GuideStep>
                <GuideStep
                  id="tailscale:signin"
                  title="Sign in to the same tailnet on both devices"
                  checked={!!checked['tailscale:signin']}
                  onToggle={toggleStep}
                >
                  Use the same Tailscale account on this computer and on your phone or laptop.
                  Each device then shows the same tailnet name.
                </GuideStep>
                <GuideStep
                  id="tailscale:open"
                  title="Open Kando at this computer's Tailscale address"
                  checked={!!checked['tailscale:open']}
                  onToggle={toggleStep}
                >
                  On the phone or laptop, open the Tailscale address shown above (for example{' '}
                  <code className="rounded bg-canvas px-1 py-0.5 font-mono text-[11px] text-ink-soft">
                    http://100.x.x.x:{port}
                  </code>
                  ) or the MagicDNS name. Keep Kando running on this computer.
                </GuideStep>
                <GuideStep
                  id="tailscale:https"
                  title="For HTTPS, run tailscale serve on this computer"
                  checked={!!checked['tailscale:https']}
                  onToggle={toggleStep}
                >
                  <p>
                    This is the simple HTTPS path. Tailscale gives this computer a private HTTPS
                    address and keeps it inside your tailnet.
                  </p>
                  <CodeBlock
                    label="HTTPS on your tailnet"
                    code={serveCommand}
                    copyKey="tailscale-serve"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                    testId="tailscale-serve-command"
                  />
                  <p className="mt-2">
                    Then open{' '}
                    <code className="rounded bg-canvas px-1 py-0.5 font-mono text-[11px] text-ink-soft">
                      https://{dnsName}
                    </code>{' '}
                    on your phone or laptop. No router ports need to open.
                  </p>
                  <p className="mt-2">
                    If you use another HTTPS proxy, <code className="rounded bg-canvas px-1 py-0.5 font-mono text-[11px] text-ink-soft">tailscale cert</code>{' '}
                    gets a certificate file for this computer:
                  </p>
                  <CodeBlock
                    label="Certificate file"
                    code={certCommand}
                    copyKey="tailscale-cert"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                  />
                </GuideStep>
              </ol>
            </div>

            {/* Own domain path */}
            <div
              data-testid="domain-guide"
              className="mt-4 rounded-[20px] border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="flex items-center gap-2 text-[13px] font-bold text-ink">
                  <Globe size={15} aria-hidden="true" className="text-ember-strong" />
                  Own domain with HTTPS
                </h4>
                <span className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
                  Advanced
                </span>
              </div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                Use your own domain name when you want a public address that works from any
                network. You need a domain, a reverse proxy, and a router port forward.
              </p>
              <p className="mt-2.5 flex items-start gap-2 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[11.5px] font-semibold leading-relaxed text-[#71500A]">
                <TriangleAlert size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
                Opening a port exposes Kando to the internet. Before you do: use a strong Admin
                password, use HTTPS only, and keep Kando up to date. Do not share the Admin
                account.
              </p>

              <ol className="mt-3 space-y-2">
                <GuideStep
                  id="domain:dns"
                  title="Point a domain name at your home network"
                  checked={!!checked['domain:dns']}
                  onToggle={toggleStep}
                >
                  Add a DNS record for a name such as{' '}
                  <span className="font-semibold text-ink-soft">kando.example.com</span> that
                  points to your home internet address. If your internet address changes, use a
                  dynamic DNS provider.
                </GuideStep>
                <GuideStep
                  id="domain:proxy"
                  title="Run a reverse proxy with HTTPS on this computer"
                  checked={!!checked['domain:proxy']}
                  onToggle={toggleStep}
                >
                  <p>
                    Caddy gets a free HTTPS certificate by itself. nginx works with a certificate
                    from Certbot. Both examples pass live updates and WebSocket connections to
                    Kando on port {port}.
                  </p>
                  <CodeBlock
                    label="Caddy example (Caddyfile)"
                    code={caddyExample}
                    copyKey="caddy-example"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                    testId="domain-caddy-example"
                  />
                  <CodeBlock
                    label="nginx example (with WebSocket support)"
                    code={nginxExample}
                    copyKey="nginx-example"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                    testId="domain-nginx-example"
                  />
                  <p className="mt-2">
                    If the proxy runs on this computer, keep Kando on localhost so only the proxy
                    can reach it:
                  </p>
                  <CodeBlock
                    label="Bind Kando to localhost"
                    code={proxyLine}
                    copyKey="proxy-bind"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                  />
                </GuideStep>
                <GuideStep
                  id="domain:baseurl"
                  title="Set KANDO_BASE_URL to your HTTPS address"
                  checked={!!checked['domain:baseurl']}
                  onToggle={toggleStep}
                >
                  <p>
                    Set this in the environment that starts Kando, then restart Kando. Invite
                    links and sign-in links then use your public HTTPS address.
                  </p>
                  <CodeBlock
                    label="Public HTTPS address"
                    code="KANDO_BASE_URL=https://kando.example.com"
                    copyKey="base-url-env"
                    copiedKey={copiedKey}
                    onCopy={onCopy}
                  />
                  <p className="mt-2">
                    If your proxy does not send the HTTPS header, also set{' '}
                    <code className="rounded bg-canvas px-1 py-0.5 font-mono text-[11px] text-ink-soft">
                      KANDO_SECURE_COOKIES=1
                    </code>
                    .
                  </p>
                </GuideStep>
                <GuideStep
                  id="domain:forward"
                  title="Forward port 443 on your router"
                  checked={!!checked['domain:forward']}
                  onToggle={toggleStep}
                >
                  Forward TCP port 443 (and port 80 for certificate renewal) on your router to
                  this computer. Your reverse proxy then forwards traffic to Kando on port {port}.
                  Kando never changes router settings and never uses UPnP.
                </GuideStep>
                <GuideStep
                  id="domain:test"
                  title="Open https://kando.example.com on a phone on mobile data"
                  checked={!!checked['domain:test']}
                  onToggle={toggleStep}
                >
                  Check that <span className="font-semibold text-ink-soft">/api/health</span>{' '}
                  loads over HTTPS and that sign-in and live updates work. If it does not
                  connect, check the firewall on this computer, the router forward, and the DNS
                  record.
                </GuideStep>
              </ol>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
