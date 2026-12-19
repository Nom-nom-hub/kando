import type { KandoState } from '../types';
import { getActiveWorkspace, getWorkspaceBoards } from './roles';

export const NO_BOARDS_BANNER = {
  board: 'Create a board first.',
  view: 'Create a board first to open this view.',
  automation: 'Create a board first to use automation.',
} as const;

export type NoBoardsBannerKind = keyof typeof NO_BOARDS_BANNER;

const NO_BOARDS_BANNER_MESSAGES = new Set<string>(Object.values(NO_BOARDS_BANNER));

export function isNoBoardsBanner(message: string | null): boolean {
  return message !== null && NO_BOARDS_BANNER_MESSAGES.has(message);
}

/** Drop a no-boards prompt as soon as the active workspace has a board. */
export function clearNoBoardsBanner(message: string | null, hasBoards: boolean): string | null {
  return hasBoards && isNoBoardsBanner(message) ? null : message;
}

export function activeWorkspaceBoardCount(state: KandoState): number {
  const workspace = getActiveWorkspace(state);
  if (!workspace) return 0;
  return getWorkspaceBoards(state, workspace.id).filter((board) => !board.archived).length;
}

export function activeWorkspaceHasBoards(state: KandoState): boolean {
  return activeWorkspaceBoardCount(state) > 0;
}
