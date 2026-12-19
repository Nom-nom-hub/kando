import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  TriangleAlert,
  Webhook as WebhookIcon,
} from 'lucide-react';
import {
  WEBHOOK_EVENT_LABELS,
  integrationErrorText,
  integrationsApi,
  webhookStatusLabel,
  type WebhookDeliveryRecord,
  type WebhookRecord,
} from '../lib/integrations';
import { formatTimestamp } from '../lib/date';

const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';

function when(iso: string): string {
  if (!iso) return '—';
  return formatTimestamp(iso, new Date()) || iso;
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
  return false;
}

/** Workspace Admin → Integrations → Webhooks. */
export function IntegrationsWebhooks() {
  const [hooks, setHooks] = useState<WebhookRecord[]>([]);
  const [events, setEvents] = useState<string[]>(Object.keys(WEBHOOK_EVENT_LABELS));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
  const [createdSecret, setCreatedSecret] = useState<{ id: string; secret: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [openLogId, setOpenLogId] = useState<string | null>(null);
  const [log, setLog] = useState<WebhookDeliveryRecord[]>([]);
  const [logLoading, setLogLoading] = useState(false);

  const load = async () => {
    setError(null);
    try {
      const data = await integrationsApi.listWebhooks();
      setHooks(data.webhooks ?? []);
      if (data.events?.length) setEvents(data.events);
    } catch (err) {
      setError(integrationErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const createWebhook = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy('create');
    void (async () => {
      try {
        const res = await integrationsApi.createWebhook({
          url: url.trim(),
          description: description.trim(),
          events: selectedEvents,
        });
        setUrl('');
        setDescription('');
        setSelectedEvents([]);
        setCreatedSecret({ id: res.webhook.id, secret: res.secret });
        setNotice('Webhook created. Copy the signing secret now: it will not be shown again.');
        await load();
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

  const toggleEvent = (name: string) => {
    setSelectedEvents((prev) => (prev.includes(name) ? prev.filter((e) => e !== name) : [...prev, name]));
  };

  const setEnabled = (hook: WebhookRecord, enabled: boolean) => {
    setError(null);
    setBusy(`toggle-${hook.id}`);
    void (async () => {
      try {
        await integrationsApi.updateWebhook(hook.id, { enabled });
        await load();
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

  const removeHook = (hook: WebhookRecord) => {
    setError(null);
    setBusy(`delete-${hook.id}`);
    void (async () => {
      try {
        await integrationsApi.deleteWebhook(hook.id);
        if (createdSecret?.id === hook.id) setCreatedSecret(null);
        if (openLogId === hook.id) setOpenLogId(null);
        setNotice('Webhook deleted.');
        await load();
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

  const loadLog = async (id: string) => {
    setLogLoading(true);
    try {
      const res = await integrationsApi.listWebhookDeliveries(id);
      setLog(res.deliveries ?? []);
    } catch (err) {
      setError(integrationErrorText(err));
    } finally {
      setLogLoading(false);
    }
  };

  const testHook = (hook: WebhookRecord) => {
    setError(null);
    setNotice(null);
    setBusy(`test-${hook.id}`);
    void (async () => {
      try {
        const res = await integrationsApi.testWebhook(hook.id);
        if (res.ok) setNotice(`Test delivery sent to the webhook (HTTP ${res.status}).`);
        else setError(`Test delivery failed: ${res.error || `HTTP ${res.status}`}`);
        await load();
        if (openLogId === hook.id) await loadLog(hook.id);
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

  const toggleLog = (hook: WebhookRecord) => {
    if (openLogId === hook.id) {
      setOpenLogId(null);
      return;
    }
    setOpenLogId(hook.id);
    setLog([]);
    void loadLog(hook.id);
  };

  const copy = (text: string, key: string) => {
    void copyText(text).then((ok) => {
      if (ok) {
        setCopied(key);
        window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1800);
      }
    });
  };

  return (
    <div className="space-y-4">
      {notice ? (
        <div role="status" className="rounded-2xl border border-fern/30 bg-fern-soft px-4 py-3 text-xs font-semibold text-fern">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-2xl border border-clay/30 bg-clay-soft px-4 py-3 text-xs font-semibold text-clay-strong">
          <TriangleAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      {createdSecret ? (
        <div className="rounded-[22px] border border-amber-300/60 bg-amber-50 p-4 text-ink sm:p-5">
          <h3 className="text-[13.5px] font-bold text-ink">Signing secret (shown once)</h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            Use this secret to verify the <code className="rounded bg-white/70 px-1">X-Kando-Signature</code>{' '}
            header. Copy it now; Kando stores only an encrypted copy and cannot show it again.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-paper px-3 py-2 text-xs font-semibold">
              {createdSecret.secret}
            </code>
            <button
              type="button"
              onClick={() => copy(createdSecret.secret, createdSecret.id)}
              className={BTN_SECONDARY}
            >
              {copied === createdSecret.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied === createdSecret.id ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
      ) : null}

      <form onSubmit={createWebhook} className="rounded-[22px] border border-line bg-paper p-4 sm:p-5" aria-label="Add a webhook">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <WebhookIcon size={16} aria-hidden="true" className="text-ember-strong" />
          Add an outbound webhook
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Kando sends a signed JSON POST for each selected event. Sign each request with HMAC-SHA256
          over <code className="rounded bg-canvas px-1">&lt;X-Kando-Timestamp&gt;.&lt;body&gt;</code> and compare it with{' '}
          <code className="rounded bg-canvas px-1">X-Kando-Signature</code>. Internal and local network
          addresses are refused.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_200px]">
          <label className="block">
            <span className="text-[12px] font-bold text-ink-soft">Endpoint URL</span>
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
              placeholder="https://hooks.example.com/kando"
              className={`${FIELD} mt-1.5`}
            />
          </label>
          <label className="block">
            <span className="text-[12px] font-bold text-ink-soft">Description (optional)</span>
            <input
              type="text"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={120}
              placeholder="Ops bot"
              className={`${FIELD} mt-1.5`}
            />
          </label>
        </div>
        <fieldset className="mt-3">
          <legend className="text-[12px] font-bold text-ink-soft">Events (none ticked = all events)</legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {events.map((name) => {
              const active = selectedEvents.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggleEvent(name)}
                  aria-pressed={active}
                  className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition ${
                    active
                      ? 'border-ink bg-ink text-paper'
                      : 'border-line-strong bg-surface text-ink hover:bg-canvas'
                  }`}
                >
                  {WEBHOOK_EVENT_LABELS[name] ?? name}
                </button>
              );
            })}
          </div>
        </fieldset>
        <button type="submit" disabled={busy === 'create'} className={`${BTN_PRIMARY} mt-4`}>
          <Plus size={14} aria-hidden="true" />
          {busy === 'create' ? 'Adding…' : 'Add webhook'}
        </button>
      </form>

      <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-bold text-ink">Your webhooks</h3>
          <button type="button" onClick={() => void load()} className={BTN_SECONDARY} aria-label="Refresh webhooks">
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {loading ? (
          <p className="mt-3 text-xs text-muted">Loading…</p>
        ) : hooks.length === 0 ? (
          <p className="mt-3 text-xs text-muted">No webhooks yet. Add one above to send card and board activity to another service.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {hooks.map((hook) => (
              <li key={hook.id} className="rounded-2xl border border-line bg-surface p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all text-[13px] font-bold text-ink">{hook.url}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      {hook.description ? `${hook.description} · ` : ''}
                      {hook.events.length >= events.length ? 'All events' : hook.events.map((e) => WEBHOOK_EVENT_LABELS[e] ?? e).join(', ')}
                    </p>
                    <p className={`mt-1 text-[11.5px] font-semibold ${hook.lastStatus >= 200 && hook.lastStatus < 300 ? 'text-fern' : hook.lastDeliveryAt ? 'text-clay-strong' : 'text-muted'}`}>
                      {webhookStatusLabel(hook)}
                      {hook.lastDeliveryAt ? ` · ${when(hook.lastDeliveryAt)}` : ''}
                    </p>
                    {hook.lastError ? <p className="mt-0.5 break-words text-[11px] text-clay-strong">{hook.lastError}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEnabled(hook, !hook.enabled)}
                      disabled={busy === `toggle-${hook.id}`}
                      aria-pressed={hook.enabled}
                      className={BTN_SECONDARY}
                    >
                      {hook.enabled ? 'Enabled' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => testHook(hook)}
                      disabled={busy === `test-${hook.id}`}
                      className={BTN_SECONDARY}
                    >
                      <Send size={13} aria-hidden="true" />
                      {busy === `test-${hook.id}` ? 'Sending…' : 'Send test'}
                    </button>
                    <button type="button" onClick={() => toggleLog(hook)} className={BTN_SECONDARY}>
                      {openLogId === hook.id ? 'Hide log' : 'Delivery log'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeHook(hook)}
                      disabled={busy === `delete-${hook.id}`}
                      className={BTN_SECONDARY}
                      aria-label={`Delete webhook ${hook.url}`}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      Delete
                    </button>
                  </div>
                </div>
                {openLogId === hook.id ? (
                  <div className="mt-3 rounded-xl border border-line bg-paper p-3">
                    {logLoading ? (
                      <p className="text-xs text-muted">Loading delivery log…</p>
                    ) : log.length === 0 ? (
                      <p className="text-xs text-muted">No deliveries yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-[11.5px]">
                          <thead className="text-muted">
                            <tr>
                              <th className="py-1 pr-3 font-bold">Time</th>
                              <th className="py-1 pr-3 font-bold">Event</th>
                              <th className="py-1 pr-3 font-bold">Status</th>
                              <th className="py-1 pr-3 font-bold">HTTP</th>
                              <th className="py-1 font-bold">Tries</th>
                            </tr>
                          </thead>
                          <tbody>
                            {log.map((row) => (
                              <tr key={row.id} className="border-t border-line/70">
                                <td className="py-1.5 pr-3 text-muted">{when(row.createdAt)}</td>
                                <td className="py-1.5 pr-3 font-semibold">{row.event}</td>
                                <td className={`py-1.5 pr-3 font-bold ${row.status === 'delivered' ? 'text-fern' : row.status === 'failed' ? 'text-clay-strong' : 'text-muted'}`}>
                                  {row.status}
                                  {row.lastError ? ` — ${row.lastError}` : ''}
                                </td>
                                <td className="py-1.5 pr-3">{row.lastStatus || '—'}</td>
                                <td className="py-1.5">{row.attempts}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
