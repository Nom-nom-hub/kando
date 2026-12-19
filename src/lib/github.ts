import { integrationRequest } from './integrations';

export interface GitHubLinkView {
  boardId: string;
  boardTitle: string;
  repo: string;
  tokenSet: boolean;
  webhookSecretHint: string;
  webhookUrl: string;
  lastSyncAt: string;
  lastEventAt: string;
  createdAt: string;
}

export interface GitHubBoardOption {
  id: string;
  title: string;
}

export interface GitHubCardLink {
  cardId: string;
  kind: 'pr' | 'commit';
  ref: string;
  title: string;
  url: string;
  state?: string;
  updatedAt: string;
}

export const githubApi = {
  list: () =>
    integrationRequest<{ links: GitHubLinkView[]; boards: GitHubBoardOption[] }>('/api/admin/github/links'),
  save: (body: { boardId: string; repo: string; token?: string }) =>
    integrationRequest<{ link: GitHubLinkView; webhookSecret?: string }>('/api/admin/github/links', {
      method: 'POST',
      body,
    }),
  remove: (boardId: string) =>
    integrationRequest<{ ok: boolean }>(`/api/admin/github/links/${encodeURIComponent(boardId)}`, {
      method: 'DELETE',
    }),
  rotateSecret: (boardId: string) =>
    integrationRequest<{ webhookSecret: string; webhookUrl: string; link: GitHubLinkView }>(
      `/api/admin/github/links/${encodeURIComponent(boardId)}/rotate-secret`,
      { method: 'POST' },
    ),
  sync: (boardId: string) =>
    integrationRequest<{ ok: boolean; prLinks: number; commitLinks: number; link: GitHubLinkView }>(
      `/api/admin/github/links/${encodeURIComponent(boardId)}/sync`,
      { method: 'POST' },
    ),
  cardLinks: (boardId: string, cardId?: string) =>
    integrationRequest<{ links: GitHubCardLink[] }>(
      `/api/boards/${encodeURIComponent(boardId)}/github-links${cardId ? `?cardId=${encodeURIComponent(cardId)}` : ''}`,
    ),
};

/** One-line state for a linked board. */
export function gitHubLinkSummary(link: GitHubLinkView): string {
  const parts = [link.repo];
  if (link.lastEventAt) parts.push(`last event ${link.lastEventAt.slice(0, 10)}`);
  if (link.lastSyncAt) parts.push(`last sync ${link.lastSyncAt.slice(0, 10)}`);
  if (!link.lastEventAt && !link.lastSyncAt) parts.push('no events yet');
  return parts.join(' · ');
}

/** Human label for a linked PR/commit row on a card. */
export function gitHubCardLinkLabel(link: GitHubCardLink): string {
  if (link.kind === 'pr') {
    if (link.state === 'merged') return `${link.title} (merged)`;
    if (link.state === 'closed') return `${link.title} (closed)`;
    return link.title;
  }
  return link.title;
}
