import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, RefreshCw, TriangleAlert } from 'lucide-react';
import { integrationErrorText } from '../lib/integrations';
import {
  gitHubLinkSummary,
  githubApi,
  type GitHubBoardOption,
  type GitHubLinkView,
} from '../lib/github';

const FIELD =
  'h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong';
const BTN_PRIMARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40';
const BTN_SECONDARY =
  'inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40';

function GitHubMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

/** Workspace Admin → Integrations → GitHub (PAT + repo webhook setup). */
export function IntegrationsGitHub() {
  const [links, setLinks] = useState<GitHubLinkView[]>([]);
  const [boards, setBoards] = useState<GitHubBoardOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [boardId, setBoardId] = useState('');
  const [repo, setRepo] = useState('');
  const [token, setToken] = useState('');
  const [secretInfo, setSecretInfo] = useState<{ repo: string; webhookUrl: string; secret: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      const data = await githubApi.list();
      setLinks(data.links ?? []);
      setBoards(data.boards ?? []);
      setBoardId((cur) => cur || data.boards?.[0]?.id || '');
    } catch (err) {
      setError(integrationErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy('save');
    void (async () => {
      try {
        const res = await githubApi.save({ boardId, repo: repo.trim(), token: token.trim() || undefined });
        if (res.webhookSecret) {
          setSecretInfo({ repo: res.link.repo, webhookUrl: res.link.webhookUrl, secret: res.webhookSecret });
        }
        setRepo('');
        setToken('');
        setNotice('GitHub repository linked.');
        await load();
      } catch (err) {
        setError(integrationErrorText(err));
      } finally {
        setBusy(null);
      }
    })();
  };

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

  const sync = (link: GitHubLinkView) => {
    run(`sync-${link.boardId}`, async () => {
      const res = await githubApi.sync(link.boardId);
      setNotice(
        `Synced ${link.repo}: linked ${res.prLinks} PR match(es) and ${res.commitLinks} commit match(es) to cards.`,
      );
      await load();
    });
  };

  const rotate = (link: GitHubLinkView) => {
    run(`rotate-${link.boardId}`, async () => {
      const res = await githubApi.rotateSecret(link.boardId);
      setSecretInfo({ repo: link.repo, webhookUrl: res.webhookUrl, secret: res.webhookSecret });
      setNotice('Webhook secret rotated. Update the secret in the GitHub repository webhook.');
      await load();
    });
  };

  const remove = (link: GitHubLinkView) => {
    run(`remove-${link.boardId}`, async () => {
      await githubApi.remove(link.boardId);
      if (secretInfo?.repo === link.repo) setSecretInfo(null);
      setNotice('GitHub repository unlinked.');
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

  const linkedBoards = new Set(links.map((l) => l.boardId));
  const freeBoards = boards.filter((b) => !linkedBoards.has(b.id));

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

      {secretInfo ? (
        <div className="rounded-[22px] border border-amber-300/60 bg-amber-50 p-4 text-ink sm:p-5">
          <h3 className="text-[13.5px] font-bold text-ink">GitHub webhook setup for {secretInfo.repo} (secret shown once)</h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-soft">
            In GitHub open the repository → Settings → Webhooks → Add webhook. Payload URL is below, Content type{' '}
            <code className="rounded bg-white/70 px-1">application/json</code>, and paste the secret. Select the{' '}
            <strong>Pull requests</strong> and <strong>Pushes</strong> events (or “Send me everything”).
          </p>
          <dl className="mt-2 space-y-2 text-xs">
            <div>
              <dt className="font-bold text-ink-soft">Payload URL</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-paper px-3 py-2 font-semibold">
                  {secretInfo.webhookUrl}
                </code>
                <button type="button" onClick={() => copy(secretInfo.webhookUrl, 'url')} className={BTN_SECONDARY}>
                  {copied === 'url' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied === 'url' ? 'Copied' : 'Copy'}
                </button>
              </dd>
            </div>
            <div>
              <dt className="font-bold text-ink-soft">Secret</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-xl border border-line bg-paper px-3 py-2 font-semibold">
                  {secretInfo.secret}
                </code>
                <button type="button" onClick={() => copy(secretInfo.secret, 'secret')} className={BTN_SECONDARY}>
                  {copied === 'secret' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied === 'secret' ? 'Copied' : 'Copy'}
                </button>
              </dd>
            </div>
          </dl>
        </div>
      ) : null}

      <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-[13.5px] font-bold text-ink">
          <GitHubMark />
          GitHub
        </h3>
        <p className="mt-1 max-w-[600px] text-xs leading-relaxed text-muted">
          Link a repository to a board. When a PR title or branch name contains a card title or ID, the PR is shown on
          that card. Opening a PR moves matching cards to the board’s first list whose name contains “review”; merging
          moves them to the first list named done, complete, merged or closed. Commits that mention a card are linked
          too. A personal access token (PAT) is optional and only needed for “Sync now” (repo contents: read); webhooks
          work without it. Kando never ships a token.
        </p>
        {loading ? (
          <p className="mt-3 text-xs text-muted">Loading…</p>
        ) : (
          <form onSubmit={save} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Board</span>
                <select
                  value={boardId}
                  onChange={(event) => setBoardId(event.target.value)}
                  required
                  className={`${FIELD} mt-1.5`}
                >
                  <option value="">Choose a board…</option>
                  {freeBoards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title || b.id}
                    </option>
                  ))}
                  {links.map((l) => (
                    <option key={l.boardId} value={l.boardId}>
                      {l.boardTitle || l.boardId} (linked)
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Repository (owner/name)</span>
                <input
                  type="text"
                  value={repo}
                  onChange={(event) => setRepo(event.target.value)}
                  required
                  placeholder="acme/website"
                  className={`${FIELD} mt-1.5`}
                />
              </label>
            </div>
            <label className="block">
              <span className="text-[12px] font-bold text-ink-soft">Personal access token (optional, stored encrypted)</span>
              <input
                type="password"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                autoComplete="off"
                placeholder="github_pat_… or ghp_…"
                className={`${FIELD} mt-1.5`}
              />
              <span className="mt-1 block text-[11px] text-muted">
                Leave empty to keep the stored token. Fine-grained token with read access to the repository contents is
                enough.
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy === 'save' || !boardId} className={BTN_PRIMARY}>
                {busy === 'save' ? 'Linking…' : 'Link repository'}
              </button>
              <button type="button" onClick={() => void load()} className={BTN_SECONDARY} aria-label="Refresh GitHub links">
                <RefreshCw size={14} aria-hidden="true" />
                Refresh
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="rounded-[22px] border border-line bg-paper p-4 sm:p-5">
        <h3 className="text-[13.5px] font-bold text-ink">Linked repositories</h3>
        {links.length === 0 ? (
          <p className="mt-2 text-xs text-muted">No repositories linked yet.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {links.map((link) => (
              <li key={link.boardId} className="rounded-2xl border border-line bg-surface p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-all text-[13px] font-bold text-ink">
                      {link.repo}{' '}
                      <span className="font-semibold text-muted">→ {link.boardTitle || link.boardId}</span>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-muted">{gitHubLinkSummary(link)}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      {link.tokenSet ? 'Token stored' : 'No token (webhooks only)'} · webhook secret {link.webhookSecretHint}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => sync(link)}
                      disabled={busy === `sync-${link.boardId}`}
                      className={BTN_SECONDARY}
                    >
                      {busy === `sync-${link.boardId}` ? 'Syncing…' : 'Sync now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => rotate(link)}
                      disabled={busy === `rotate-${link.boardId}`}
                      className={BTN_SECONDARY}
                    >
                      Rotate secret
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(link)}
                      disabled={busy === `remove-${link.boardId}`}
                      className={BTN_SECONDARY}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
