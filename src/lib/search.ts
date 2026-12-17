import type { CardSearchResult, KandoState } from '../types';
import { markdownToPlainText } from './markdown';

function buildSnippet(description: string, query: string): string {
  const clean = markdownToPlainText(description);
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

/**
 * Case-insensitive search over card titles and descriptions.
 * Pass `boardId` to search inside one board only. Archived items are skipped.
 */
export function searchCards(
  state: KandoState,
  rawQuery: string,
  boardId?: string,
): CardSearchResult[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const results: CardSearchResult[] = [];

  for (const board of state.boards) {
    if (board.archived) continue;
    if (boardId && board.id !== boardId) continue;
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived) continue;
        const plain = markdownToPlainText(card.description);
        const titleMatch = card.title.toLowerCase().includes(query);
        const descriptionMatch = plain.toLowerCase().includes(query);
        if (!titleMatch && !descriptionMatch) continue;
        results.push({
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          snippet: buildSnippet(card.description, query),
        });
      }
    }
  }

  return results;
}
