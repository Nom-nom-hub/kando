import { useEffect, useState } from 'react';
import { Bot, Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { teamApi, type TeamApiToken } from '../lib/team';

interface ApiTokensSectionProps {
  teamRole?: string | null;
}

function formatWhen(raw: string): string {
  if (!raw) return 'Never used';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatCreated(raw: string): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function ApiTokensSection({ teamRole = null }: ApiTokensSectionProps) {
  const [tokens, setTokens] = useState<TeamApiToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ token: TeamApiToken; secret: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    teamApi
      .tokens()
      .then((res) => {
        if (cancelled) return;
        setTokens(res.tokens);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not load workspace tokens.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const createToken = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a name for the token, for example “Claude Code”.');
      return;
    }
    setError(null);
    setCreating(true);
    try {
      const res = await teamApi.createToken(trimmed);
      setTokens((current) => [res.token, ...current.filter((item) => item.id !== res.token.id)]);
      setCreated({ token: res.token, secret: res.secret });
      setCopied(false);
      setName('');
      setConfirmRevokeId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the token.');
    } finally {
      setCreating(false);
    }
  };

  const copySecret = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.secret);
      setCopied(true);
      setError(null);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy. Select the token above and copy it manually.');
    }
  };

  const revokeToken = async (token: TeamApiToken) => {
    setError(null);
    setRevokingId(token.id);
    try {
      const res = await teamApi.revokeToken(token.id);
      setTokens((current) => current.map((item) => (item.id === token.id ? res.token : item)));
      setConfirmRevokeId(null);
      if (created?.token.id === token.id) {
        setCreated(null);
        setCopied(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke the token.');
    } finally {
      setRevokingId(null);
    }
  };

  const activeTokens = tokens.filter((token) => token.active);
  const revokedTokens = tokens.filter((token) => !token.active);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <section aria-labelledby="settings-tokens-heading">
      <h3
        id="settings-tokens-heading"
        className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
      >
        AI access tokens
      </h3>
      <div className="mt-2.5 rounded-[22px] border border-line bg-paper p-4">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ember-soft text-ember-strong">
            <Bot size={17} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-ink">Connect Claude Code, Codex, Cursor or Freebuff</h4>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Create a workspace token for <code className="rounded bg-canvas px-1 py-0.5">kando mcp</code>.
              The token acts as your account with your role{teamRole ? ` (${teamRole})` : ''}, stays scoped
              to this workspace, and follows board permissions. Read-only roles can read and search but
              cannot change cards. Revoke a token here to stop it at once.
            </p>
          </div>
        </div>

        {/* Create token */}
        <div className="mt-4 rounded-2xl border border-line bg-surface p-3.5">
          <label className="block text-[12px] font-bold text-ink" htmlFor="api-token-name">
            Token name
          </label>
          <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
            <input
              id="api-token-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void createToken();
                }
              }}
              maxLength={60}
              placeholder="Claude Code"
              autoComplete="off"
              disabled={creating}
              className="h-10 min-w-0 flex-1 rounded-full border border-line bg-paper px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
            />
            <button
              type="button"
              onClick={() => void createToken()}
              disabled={creating}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-60"
            >
              <Plus size={14} aria-hidden="true" />
              {creating ? 'Creating…' : 'Create token'}
            </button>
          </div>
          <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
            The full token is shown once. Give it a name that says where you use it.
          </p>
        </div>

        {error ? (
          <p role="alert" className="mt-3 rounded-2xl border border-[#E7B3A8] bg-[#FBEAE5] px-3.5 py-2.5 text-[12px] font-semibold text-[#9F2C16]">
            {error}
          </p>
        ) : null}

        {created ? (
          <div className="mt-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] p-3.5" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                <KeyRound size={14} aria-hidden="true" />
                New token: {created.token.name}
              </p>
              <button
                type="button"
                onClick={() => void copySecret()}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D9B56B] bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-paper"
              >
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy token'}
              </button>
            </div>
            <p className="mt-2 break-all rounded-xl border border-[#E5C47C] bg-surface px-3 py-2 font-mono text-[11.5px] leading-relaxed text-ink">
              {created.secret}
            </p>
            <p className="mt-2 text-[11.5px] font-semibold leading-relaxed text-[#71500A]">
              Copy this token now. It will not be shown again.
            </p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
              Set <code className="rounded bg-surface px-1 py-0.5">KANDO_URL={origin}</code> and{' '}
              <code className="rounded bg-surface px-1 py-0.5">KANDO_TOKEN</code> for{' '}
              <code className="rounded bg-surface px-1 py-0.5">kando mcp</code>. Copy-paste setup for
              Claude Code, Codex, Cursor and Freebuff is in <code className="rounded bg-surface px-1 py-0.5">docs/mcp.md</code>.
            </p>
          </div>
        ) : null}

        {/* Existing tokens */}
        <div className="mt-4">
          <p className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-muted">Your tokens</p>
          {loading ? (
            <p className="mt-2 text-xs text-muted">Loading tokens…</p>
          ) : loadError ? (
            <p role="alert" className="mt-2 text-xs font-semibold text-[#9F2C16]">{loadError}</p>
          ) : activeTokens.length === 0 ? (
            <p className="mt-2 rounded-2xl border border-dashed border-line px-3.5 py-3 text-xs leading-relaxed text-muted">
              No active tokens yet. Create one above, then add it to your AI tool.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {activeTokens.map((token) => (
                <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-[13px] font-bold text-ink">{token.name}</p>
                    <p className="mt-0.5 break-words text-[11.5px] text-muted">
                      <code className="font-mono text-ink-soft">{token.prefix}</code> · Created {formatCreated(token.createdAt)} · Last used {formatWhen(token.lastUsedAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {confirmRevokeId === token.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void revokeToken(token)}
                          disabled={revokingId === token.id}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-[#9F2C16] px-3 text-[11.5px] font-bold text-white transition hover:bg-[#84230F] disabled:opacity-60"
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          {revokingId === token.id ? 'Revoking…' : 'Confirm revoke'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(null)}
                          className="h-8 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRevokeId(token.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:border-ember/40 hover:bg-ember-soft/50"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                        Revoke
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {revokedTokens.length > 0 ? (
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted">
              {revokedTokens.length} revoked {revokedTokens.length === 1 ? 'token is' : 'tokens are'} hidden from this list. Revoked tokens stop working immediately.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
