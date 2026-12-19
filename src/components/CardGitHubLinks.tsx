import { useEffect, useState } from 'react';
import { GitCommitHorizontal, GitPullRequest } from 'lucide-react';
import { gitHubCardLinkLabel, githubApi, type GitHubCardLink } from '../lib/github';

interface CardGitHubLinksProps {
  boardId: string;
  cardId: string;
}

/**
 * Linked GitHub PRs and commits for one card. Fetches from the server when the
 * card is opened and renders nothing when the card has no links, so boards
 * without the GitHub integration show no change.
 */
export function CardGitHubLinks({ boardId, cardId }: CardGitHubLinksProps) {
  const [links, setLinks] = useState<GitHubCardLink[]>([]);

  useEffect(() => {
    let active = true;
    setLinks([]);
    void githubApi
      .cardLinks(boardId, cardId)
      .then((res) => {
        if (active) setLinks(res.links ?? []);
      })
      .catch(() => {
        // GitHub is optional; a failed lookup leaves the card unchanged.
      });
    return () => {
      active = false;
    };
  }, [boardId, cardId]);

  if (links.length === 0) return null;

  return (
    <div className="mt-3" data-testid="card-github-links">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-muted">GitHub</p>
      <ul className="mt-1.5 space-y-1.5">
        {links.map((link) => (
          <li key={`${link.kind}:${link.ref}`}>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer noopener"
              className="flex items-start gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-[12px] font-semibold text-ink no-underline transition hover:bg-canvas"
            >
              {link.kind === 'pr' ? (
                <GitPullRequest size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-ember-strong" />
              ) : (
                <GitCommitHorizontal size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
              )}
              <span className="min-w-0 break-words">{gitHubCardLinkLabel(link)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
