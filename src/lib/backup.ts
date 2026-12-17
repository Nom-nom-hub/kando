import type { KandoState } from '../types';
import { cloneBoardWithFreshIds } from './boardState';
import { nextIso } from './ids';
import { migrateState } from './migration';

export function exportWorkspaceJson(state: KandoState): string {
  return JSON.stringify(state, null, 2);
}

export function parseWorkspaceJson(text: string): KandoState {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const migrated = migrateState(raw);
  if (!migrated) {
    throw new Error('This file is not a Kando workspace backup.');
  }
  return migrated;
}

/** Replaces the whole workspace with an imported backup. */
export function replaceWorkspace(current: KandoState, incoming: KandoState): KandoState {
  return { ...incoming, updatedAt: nextIso(current.updatedAt) };
}

/**
 * Adds imported boards to the current workspace. Boards whose ids already
 * exist get fresh ids so nothing is overwritten.
 */
export function mergeWorkspaces(current: KandoState, incoming: KandoState): KandoState {
  const usedIds = new Set(current.boards.map((board) => board.id));
  const added = incoming.boards.map((board) => {
    if (!usedIds.has(board.id)) {
      usedIds.add(board.id);
      return board;
    }
    const copy = cloneBoardWithFreshIds(board, { preserveStarred: true });
    usedIds.add(copy.id);
    return copy;
  });
  return {
    ...current,
    boards: [...current.boards, ...added],
    updatedAt: nextIso(current.updatedAt),
  };
}
