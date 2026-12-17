import type { Card, CardSearchResult, KandoState } from '../types';
import { markdownToPlainText } from './markdown';
import { getActiveWorkspace } from './roles';

function buildSnippet(source: string, query: string): string {
  const clean = source.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const hit = lower.indexOf(query);
  let start = 0;
  if (hit > 52) start = hit - 36;
  let snippet = clean.slice(start, start + 112).trim();
  if (start > 0) snippet = `…${snippet}`;
  if (start + 112 < clean.length) snippet = `${snippet}…`;
  return snippet;
}

interface Match {
  field: CardSearchResult['matchField'];
  snippet: string;
}

function findMatch(card: Card, query: string): Match | null {
  if (card.title.toLowerCase().includes(query)) {
    return { field: 'title', snippet: '' };
  }
  const description = markdownToPlainText(card.description);
  if (description.toLowerCase().includes(query)) {
    return { field: 'description', snippet: buildSnippet(description, query) };
  }
  for (const comment of card.comments) {
    if (comment.text.toLowerCase().includes(query)) {
      return { field: 'comment', snippet: buildSnippet(comment.text, query) };
    }
  }
  for (const file of card.attachments) {
    if (file.name.toLowerCase().includes(query)) {
      return { field: 'attachment', snippet: `Attachment: ${file.name}` };
    }
  }
  return null;
}

/**
 * Case-insensitive search over card titles, descriptions, comments, and
 * attachment file names. Pass `boardId` to search inside one board only.
 * Archived items are skipped.
 */
export function searchCards(
  state: KandoState,
  rawQuery: string,
  boardId?: string,
): CardSearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const results: CardSearchResult[] = [];
  const activeWorkspaceId = getActiveWorkspace(state)?.id;

  for (const board of state.boards) {
    if (board.archived) continue;
    if (activeWorkspaceId && board.workspaceId !== activeWorkspaceId) continue;
    if (boardId && board.id !== boardId) continue;
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived) continue;
        const match = findMatch(card, query);
        if (!match) continue;
        results.push({
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          snippet: match.snippet,
          matchField: match.field,
        });
      }
    }
  }

  return results;
}
