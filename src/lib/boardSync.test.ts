import { describe, expect, it } from 'vitest';
import type { Board } from '../types';
import {
  applyLocalChanges,
  boardKey,
  computeBoardChanges,
  hasBoardChanges,
  type BoardSyncConflict,
} from './boardSync';

function makeBoard(): Board {
  return {
    id: 'board-1',
    workspaceId: 'ws-1',
    title: 'Roadmap',
    visibility: 'workspace',
    lists: [
      {
        id: 'list-1',
        title: 'To do',
        cards: [
          { id: 'card-1', title: 'First', updatedAt: '2026-12-17T09:00:00.000Z' },
          { id: 'card-2', title: 'Second', updatedAt: '2026-12-17T09:00:00.000Z' },
        ],
        updatedAt: '2026-12-17T09:00:00.000Z',
      },
      {
        id: 'list-2',
        title: 'Doing',
        cards: [],
        updatedAt: '2026-12-17T09:00:00.000Z',
      },
    ],
  } as unknown as Board;
}

describe('per-card board sync helpers', () => {
  it('sends only the changed card with the version it was based on', () => {
    const base = makeBoard();
    const local = makeBoard();
    local.lists[0].cards[0].title = 'First edited';
    local.lists[0].cards[0].updatedAt = '2026-12-17T09:01:00.000Z';
    const changes = computeBoardChanges(base, local);
    expect(changes.board).toBeUndefined();
    expect(changes.lists).toBeUndefined();
    expect(changes.cards).toHaveLength(1);
    expect(changes.cards?.[0]).toMatchObject({
      id: 'card-1',
      op: 'upsert',
      listId: 'list-1',
      index: 0,
      baseUpdatedAt: '2026-12-17T09:00:00.000Z',
    });
    expect(changes.cards?.[0].card?.title).toBe('First edited');
    expect(hasBoardChanges(changes)).toBe(true);
  });

  it('treats boards with reordered JSON keys as equal', () => {
    const a = { id: 'b', title: 'T', lists: [] } as unknown as Board;
    const b = { lists: [], title: 'T', id: 'b' } as unknown as Board;
    expect(boardKey(a)).toBe(boardKey(b));
    expect(hasBoardChanges(computeBoardChanges(a, b))).toBe(false);
  });

  it('keeps further local edits on other cards after a push response', () => {
    const server = makeBoard();
    server.lists[0].cards[0].title = 'First server merged';
    server.lists[0].cards[0].updatedAt = '2026-12-17T09:02:00.000Z';
    const pushed = makeBoard();
    pushed.lists[0].cards[0].title = 'First server merged';
    pushed.lists[0].cards[0].updatedAt = '2026-12-17T09:02:00.000Z';
    const current = JSON.parse(JSON.stringify(pushed)) as Board;
    current.lists[0].cards[1].title = 'Second typed during push';
    current.lists[0].cards[1].updatedAt = '2026-12-17T09:02:05.000Z';
    const further = computeBoardChanges(pushed, current);
    const merged = applyLocalChanges(server, further);
    expect(merged.lists[0].cards[0].title).toBe('First server merged');
    expect(merged.lists[0].cards[1].title).toBe('Second typed during push');
  });

  it('drops a further edit to a conflicted card so the server version reloads', () => {
    const server = makeBoard();
    server.lists[0].cards[0].title = 'Server latest';
    server.lists[0].cards[0].updatedAt = '2026-12-17T09:03:00.000Z';
    const pushed = makeBoard();
    pushed.lists[0].cards[0].title = 'Local stale';
    const current = JSON.parse(JSON.stringify(pushed)) as Board;
    current.lists[0].cards[0].title = 'Local stale again';
    const conflicts: BoardSyncConflict[] = [
      {
        kind: 'card',
        id: 'card-1',
        title: 'Server latest',
        message: '“Server latest” was changed by someone else. The latest version was reloaded.',
      },
    ];
    const merged = applyLocalChanges(server, computeBoardChanges(pushed, current), conflicts);
    expect(merged.lists[0].cards[0].title).toBe('Server latest');
  });

  it('includes list metadata changes and card order changes', () => {
    const base = makeBoard();
    const local = makeBoard();
    local.lists[0].title = 'Next up';
    local.lists[0].cards = [local.lists[0].cards[1], local.lists[0].cards[0]];
    const changes = computeBoardChanges(base, local);
    expect(changes.lists).toHaveLength(1);
    expect(changes.lists?.[0]).toMatchObject({
      id: 'list-1',
      op: 'upsert',
      baseUpdatedAt: '2026-12-17T09:00:00.000Z',
      list: { id: 'list-1', title: 'Next up' },
      order: ['card-2', 'card-1'],
    });
  });
});
