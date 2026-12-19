import { describe, expect, it } from 'vitest';
import { gitHubCardLinkLabel, gitHubLinkSummary, type GitHubCardLink, type GitHubLinkView } from './github';

const link: GitHubLinkView = {
  boardId: 'board-gh',
  boardTitle: 'GitHub board',
  repo: 'acme/website',
  tokenSet: true,
  webhookSecretHint: 'abcd…wxyz',
  webhookUrl: 'https://kando.example/api/github/events',
  lastSyncAt: '',
  lastEventAt: '',
  createdAt: '2026-12-17T09:00:00.000Z',
};

describe('github helpers', () => {
  it('summarises a linked board', () => {
    expect(gitHubLinkSummary(link)).toBe('acme/website · no events yet');
    expect(
      gitHubLinkSummary({ ...link, lastEventAt: '2026-12-17T09:00:00.000Z', lastSyncAt: '2026-12-18T09:00:00.000Z' }),
    ).toBe('acme/website · last event 2026-12-17 · last sync 2026-12-18');
  });

  it('labels PR and commit links on a card', () => {
    const base: GitHubCardLink = {
      cardId: 'card-1',
      kind: 'pr',
      ref: 'pr:12',
      title: 'PR #12: Fix login',
      url: 'https://github.com/acme/website/pull/12',
      updatedAt: '2026-12-17T09:00:00.000Z',
    };
    expect(gitHubCardLinkLabel(base)).toBe('PR #12: Fix login');
    expect(gitHubCardLinkLabel({ ...base, state: 'merged' })).toBe('PR #12: Fix login (merged)');
    expect(gitHubCardLinkLabel({ ...base, state: 'closed' })).toBe('PR #12: Fix login (closed)');
    expect(gitHubCardLinkLabel({ ...base, kind: 'commit', title: 'Fix login bug' })).toBe('Fix login bug');
  });
});
