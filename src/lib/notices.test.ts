import { describe, expect, it } from 'vitest';
import { addBoard, archiveBoard, createBoard, deleteBoard, restoreBoard } from './boardState';
import { createEmptyState } from './migration';
import {
  NO_BOARDS_BANNER,
  activeWorkspaceBoardCount,
  activeWorkspaceHasBoards,
  clearNoBoardsBanner,
  isNoBoardsBanner,
} from './notices';

function emptyState() {
  return createEmptyState();
}

describe('no-boards banners', () => {
  it('recognizes every create-a-board prompt', () => {
    expect(isNoBoardsBanner(NO_BOARDS_BANNER.board)).toBe(true);
    expect(isNoBoardsBanner(NO_BOARDS_BANNER.view)).toBe(true);
    expect(isNoBoardsBanner(NO_BOARDS_BANNER.automation)).toBe(true);
    expect(isNoBoardsBanner('Imported 2 boards.')).toBe(false);
    expect(isNoBoardsBanner(null)).toBe(false);
  });

  it('clears a no-boards prompt when a board exists and keeps other messages', () => {
    for (const message of Object.values(NO_BOARDS_BANNER)) {
      expect(clearNoBoardsBanner(message, false)).toBe(message);
      expect(clearNoBoardsBanner(message, true)).toBeNull();
    }
    expect(clearNoBoardsBanner('Add a list first, then press N to add a card.', true)).toBe(
      'Add a list first, then press N to add a card.',
    );
    expect(clearNoBoardsBanner(null, true)).toBeNull();
  });

  it('follows the active workspace through create, import, delete, archive and undo', () => {
    let state = emptyState();
    let banner: string | null = NO_BOARDS_BANNER.board;

    expect(activeWorkspaceBoardCount(state)).toBe(0);
    expect(activeWorkspaceHasBoards(state)).toBe(false);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBe(NO_BOARDS_BANNER.board);

    // Create the first board: the prompt clears in the same update.
    const created = createBoard(state, { id: 'board-created', title: 'First board', background: 'grove' });
    state = created;
    expect(activeWorkspaceBoardCount(state)).toBe(1);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();

    // Undo the create: the old prompt does not come back on its own.
    state = emptyState();
    expect(activeWorkspaceHasBoards(state)).toBe(false);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();

    // Show the prompt again, then import a board: the prompt clears.
    banner = NO_BOARDS_BANNER.view;
    const importedBoard = createBoard(emptyState(), {
      id: 'board-imported',
      title: 'Imported board',
      background: 'iris',
    }).boards[0];
    state = addBoard(emptyState(), importedBoard);
    expect(activeWorkspaceBoardCount(state)).toBe(1);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();

    // Delete the only board: empty states react, and no stale prompt is left behind.
    state = deleteBoard(state, 'board-imported');
    expect(activeWorkspaceHasBoards(state)).toBe(false);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();

    // Undo the delete, then archive and restore the board.
    state = addBoard(emptyState(), importedBoard);
    expect(activeWorkspaceHasBoards(state)).toBe(true);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();
    state = archiveBoard(state, 'board-imported');
    expect(activeWorkspaceBoardCount(state)).toBe(0);
    banner = clearNoBoardsBanner(banner, activeWorkspaceHasBoards(state));
    expect(banner).toBeNull();
    state = restoreBoard(state, 'board-imported');
    expect(activeWorkspaceHasBoards(state)).toBe(true);
  });

  it('counts only unarchived boards in the active workspace', () => {
    const base = emptyState();
    const otherBoard = createBoard(
      { ...base, workspaces: [...base.workspaces, { ...base.workspaces[0], id: 'workspace-other' }] },
      { id: 'other-board', title: 'Other workspace board', background: 'grove' },
    ).boards[0];
    const state = {
      ...base,
      boards: [{ ...otherBoard, workspaceId: 'workspace-other' }],
    };
    expect(activeWorkspaceBoardCount(state)).toBe(0);
    expect(activeWorkspaceHasBoards(state)).toBe(false);

    const withArchived = createBoard(base, { id: 'archived-board', title: 'Archived', background: 'grove' });
    const archived = archiveBoard(withArchived, 'archived-board');
    expect(activeWorkspaceBoardCount(archived)).toBe(0);
    expect(activeWorkspaceHasBoards(archived)).toBe(false);
  });
});
