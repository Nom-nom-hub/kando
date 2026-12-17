import type { Board, BoardRole, KandoState, Workspace, WorkspaceMember } from '../types';

export function getActiveWorkspace(state: KandoState): Workspace {
  return (
    state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId) ??
    state.workspaces[0]
  );
}

export function getWorkspaceBoards(state: KandoState, workspaceId: string): Board[] {
  return state.boards.filter((board) => board.workspaceId === workspaceId);
}

/** The local user: the Admin member matching the display name, or the first Admin. */
export function getCurrentUserMember(state: KandoState): WorkspaceMember | null {
  const workspace = getActiveWorkspace(state);
  if (!workspace) return null;
  const name = state.settings.displayName.trim().toLowerCase();
  return (
    workspace.members.find((member) => member.name.trim().toLowerCase() === name) ??
    workspace.members.find((member) => member.role === 'Admin') ??
    workspace.members[0] ??
    null
  );
}

/** The member chosen in "View as", or null when viewing as the local Admin. */
export function getViewAsMember(state: KandoState): WorkspaceMember | null {
  const id = state.settings.viewAsMemberId;
  if (!id) return null;
  const workspace = getActiveWorkspace(state);
  return workspace?.members.find((member) => member.id === id) ?? null;
}

/** Identity key used for votes and watches. */
export function getViewerKey(state: KandoState): string {
  return getViewAsMember(state)?.id ?? getCurrentUserMember(state)?.id ?? state.settings.displayName;
}

export function getBoardRoleForMember(board: Board, memberId: string): BoardRole | null {
  return board.permissions.roles[memberId] ?? null;
}

/**
 * True when the current "View as" member can only view this board.
 * Observers and guests are read-only; members with no access are also read-only.
 */
export function isReadOnlyForViewer(state: KandoState, board: Board): boolean {
  const viewAs = getViewAsMember(state);
  if (!viewAs) return false;
  const role = board.permissions.roles[viewAs.id];
  if (!role) return true;
  return role === 'observer' || role === 'guest';
}

export function canEditBoard(state: KandoState, board: Board): boolean {
  return !isReadOnlyForViewer(state, board);
}

export const BOARD_ROLE_LABELS: Record<BoardRole, string> = {
  admin: 'Admin',
  member: 'Member',
  observer: 'Observer (view only)',
  guest: 'Guest (view only)',
};
