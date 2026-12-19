import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, RefreshCw, Send, TriangleAlert } from 'lucide-react';
import { integrationErrorText } from '../lib/integrations';
import {
  SLACK_EVENT_LABELS,
  slackApi,
  slackStatusLabel,
  type SlackView,
} from '../lib/slack';
import { formatTimestamp } from '../lib/date';

const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';

function SlackMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#36C5F0" d="M9.5 2a2 2 0 1 0 0 4H12V4a2 2 0 0 0-2.5-2Z" />
      <path fill="#2EB67D" d="M22 9.5a2 2 0 1 0-4 0V12h1.5a2 2 0 0 0 2.5-2.5Z" />
      <path fill="#ECB22E" d="M14.5 22a2 2 0 1 0 0-4H12v-1.5a2 2 0 0 0 2.5 5.5Z" />
      <path fill="#E01E5A" d="M2 14.5a2 2 0 1 0 4 0V12H4.5a2 2 0 0 0-2.5 2.5Z" />
      <rect x="12" y="2" width="4" height="9" rx="2" fill="#36C5F0" />
      <rect x="13" y="13" width="9" height="4" rx="2" fill="#2EB67D" />
      <rect x="8" y="13" width="4" height="9" rx="2" fill="#ECB22E" />
      <rect x="2" y="7" width="9" height="4" rx="2" fill="#E01E5A" />
    </svg>
  );
}

/** Workspace Admin → Integrations → Slack (incoming webhook style setup). */
export function IntegrationsSlack() {
  const [slack, setSlack] = useState<SlackView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [webhookUrl, setWebhookUrl] = useState('');
  const [channel, setChannel] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [newToken, setNewToken] = useState<{ token: string; commandUrl: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const applySlack = (next: SlackView) => {
    setSlack(next);
    setChannel(next.channel);
    setEvents(next.events);
  };

  const load = async () => {
    setError(null);
    try {
      const data = await slackApi.get();
      applySlack(data.slack);
    } catch (err) {
      setError(integrationErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const run = (key: string, fn: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    setBusy(key);
    void (async () => {
      try {
        await fn();
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

  const connect = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    run('save', async () => {
      const res = await slackApi.save({
        webhookUrl: webhookUrl.trim() || undefined,
        channel: channel.trim(),
        events,
        enabled: slack?.connected ? slack.enabled : true,
      });
      applySlack(res.slack);
      setWebhookUrl('');
      setNotice(slack?.connected ? 'Slack settings saved.' : 'Slack connected.');
    });
  };

  const toggleEvent = (name: string) => {
    setEvents((prev) => (prev.includes(name) ? prev.filter((e) => e !== name) : [...prev, name]));
  };

  const setEnabled = (enabled: boolean) => {
    run('toggle', async () => {
      const res = await slackApi.save({ channel: slack?.channel ?? '', events: slack?.events ?? [], enabled });
      applySlack(res.slack);
    });
  };

  const sendTest = () => {
    run('test', async () => {
      const res = await slackApi.test();
      if (res.ok) setNotice(`Test message sent to Slack (HTTP ${res.status}).`);
      else setError(`Test message failed: ${res.error || `HTTP ${res.status}`}`);
      await load();
    });
  };

  const disconnect = () => {
    run('disconnect', async () => {
      await slackApi.disconnect();
      setNewToken(null);
      setNotice('Slack disconnected.');
      await load();
    });
  };

  const createToken = () => {
    run('token', async () => {
      const res = await slackApi.createCommandToken();
      setNewToken(res);
      await load();
    });
  };

  const revokeToken = () => {
    run('revoke', async () => {
      await slackApi.revokeCommandToken();
      setNewToken(null);
      setNotice('Slack command token revoked.');
      await load();
    });
  };

  const copy = (text: string, key: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(key);
          window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1800);
        });
      }
    } catch {
      // Clipboard unavailable; the value stays visible to copy by hand.
    }
  };

  const available = slack?.availableEvents?.length ? slack.availableEvents : Object.keys(SLACK_EVENT_LABELS);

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

      <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
              <SlackMark />
              Slack
            </h3>
            <p className="mt-1 max-w-[560px] text-xs leading-relaxed text-muted">
              Post card activity to a Slack channel with an incoming webhook. Create a Slack app with
              “Incoming Webhooks” turned on, add it to a channel and paste the webhook URL below.
            </p>
          </div>
          <span className="text-[11.5px] font-bold text-ink-soft">
            {loading ? 'Loading…' : slack ? slackStatusLabel(slack) : ''}
          </span>
        </div>

        {loading ? null : (
          <form onSubmit={connect} className="mt-4 space-y-3">
            <label className="block">
              <span className="text-[12px] font-bold text-ink-soft">
                {slack?.connected ? 'Replace webhook URL (leave empty to keep the current one)' : 'Slack incoming webhook URL'}
              </span>
              <input
                type="url"
                value={webhookUrl}
                onChange={(event) => setWebhookUrl(event.target.value)}
                required={!slack?.connected}
                placeholder="https://hooks.slack.com/services/T000/B000/XXXX"
                className={`${FIELD} mt-1.5`}
              />
            </label>
            <label className="block">
              <span className="text-[12px] font-bold text-ink-soft">Channel name (label only)</span>
              <input
                type="text"
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
                maxLength={80}
                placeholder="#kando"
                className={`${FIELD} mt-1.5`}
              />
            </label>
            <fieldset>
              <legend className="text-[12px] font-bold text-ink-soft">Post these events</legend>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {available.map((name) => {
                  const active = events.includes(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => toggleEvent(name)}
                      aria-pressed={active}
                      className={`rounded-full border px-3 py-1.5 text-[12px] font-bold transition ${
                        active ? 'border-ink bg-ink text-paper' : 'border-line-strong bg-surface text-ink hover:bg-canvas'
                      }`}
                    >
                      {SLACK_EVENT_LABELS[name] ?? name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy === 'save'} className={BTN_PRIMARY}>
                {busy === 'save' ? 'Saving…' : slack?.connected ? 'Save changes' : 'Connect Slack'}
              </button>
              {slack?.connected ? (
                <>
                  <button
                    type="button"
                    onClick={() => setEnabled(!slack.enabled)}
                    disabled={busy === 'toggle'}
                    aria-pressed={slack.enabled}
                    className={BTN_SECONDARY}
                  >
                    {slack.enabled ? 'Pause' : 'Enable'}
                  </button>
                  <button type="button" onClick={sendTest} disabled={busy === 'test'} className={BTN_SECONDARY}>
                    <Send size={13} aria-hidden="true" />
                    {busy === 'test' ? 'Sending…' : 'Send test'}
                  </button>
                  <button type="button" onClick={disconnect} disabled={busy === 'disconnect'} className={BTN_SECONDARY}>
                    Disconnect
                  </button>
                </>
              ) : null}
              <button type="button" onClick={() => void load()} className={BTN_SECONDARY} aria-label="Refresh Slack settings">
                <RefreshCw size={14} aria-hidden="true" />
                Refresh
              </button>
            </div>
            {slack?.lastDeliveryAt ? (
              <p className="text-[11.5px] text-muted">
                Last message {formatTimestamp(slack.lastDeliveryAt, new Date()) || slack.lastDeliveryAt}
                {slack.lastError ? ` — ${slack.lastError}` : ''}
              </p>
            ) : null}
          </form>
        )}
      </div>

      <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="text-[13.5px] font-bold text-ink">Create a card from Slack (slash command)</h3>
        <p className="mt-1 max-w-[600px] text-xs leading-relaxed text-muted">
          Generate a token, then add a Slack slash command that posts to the URL below with the parameter{' '}
          <code className="rounded bg-canvas px-1">token</code> and the card title in{' '}
          <code className="rounded bg-canvas px-1">text</code>. Use{' '}
          <code className="rounded bg-canvas px-1">/kando Fix login | Board name</code> to pick a board; otherwise the
          first board is used. A full Slack app (OAuth install per workspace, choosing a channel inside Kando, and
          signature-verified interactive actions) is not part of this setup yet.
        </p>
        {slack?.connected ? (
          <div className="mt-3 space-y-3">
            {newToken ? (
              <div className="rounded-2xl border border-amber-300/60 bg-amber-50 p-3.5">
                <p className="text-xs font-bold text-ink">Command token (shown once)</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-paper px-3 py-2 text-xs font-semibold">
                    {newToken.token}
                  </code>
                  <button type="button" onClick={() => copy(newToken.token, 'token')} className={BTN_SECONDARY}>
                    {copied === 'token' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {copied === 'token' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="mt-2 text-[11.5px] text-ink-soft">
                  Request URL: <code className="break-all rounded bg-white/70 px-1">{newToken.commandUrl}</code>
                </p>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {slack.commandTokenHint ? (
                <>
                  <span className="text-[11.5px] font-semibold text-ink-soft">Active token: {slack.commandTokenHint}</span>
                  <button type="button" onClick={createToken} disabled={busy === 'token'} className={BTN_SECONDARY}>
                    {busy === 'token' ? 'Generating…' : 'Rotate token'}
                  </button>
                  <button type="button" onClick={revokeToken} disabled={busy === 'revoke'} className={BTN_SECONDARY}>
                    Revoke
                  </button>
                </>
              ) : (
                <button type="button" onClick={createToken} disabled={busy === 'token'} className={BTN_PRIMARY}>
                  {busy === 'token' ? 'Generating…' : 'Generate command token'}
                </button>
              )}
            </div>
            <p className="text-[11.5px] text-muted">
              Request URL: <code className="break-all rounded bg-canvas px-1">{slack.commandUrl}</code>
            </p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-muted">Connect Slack first to generate a command token.</p>
        )}
      </div>
    </div>
  );
}
