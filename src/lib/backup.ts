import type { KandoState, WorkspaceMember } from '../types';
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
 * exist get fresh ids so nothing is overwritten. Imported workspace members
 * are added to the active workspace when they are missing.
 */
export function mergeWorkspaces(current: KandoState, incoming: KandoState): KandoState {
  const usedIds = new Set(current.boards.map((board) => board.id));
  const activeWorkspace =
    current.workspaces.find((workspace) => workspace.id === current.activeWorkspaceId) ??
    current.workspaces[0];
  const workspaceId = activeWorkspace?.id ?? current.activeWorkspaceId;

  const added = incoming.boards.map((board) => {
    const base = usedIds.has(board.id)
      ? cloneBoardWithFreshIds(board, { preserveStarred: true })
      : board;
    usedIds.add(base.id);
    return {
      ...base,
      workspaceId,
      collectionId: null,
      permissions: { roles: { ...base.permissions.roles } },
    };
  });

  const existingMembers = new Set(
    (activeWorkspace?.members ?? []).flatMap((member) => [
      member.id,
      member.name.trim().toLowerCase(),
    ]),
  );
  const incomingMembers: WorkspaceMember[] = [];
  for (const workspace of incoming.workspaces) {
    for (const member of workspace.members) {
      const nameKey = member.name.trim().toLowerCase();
      if (existingMembers.has(member.id) || existingMembers.has(nameKey)) continue;
      existingMembers.add(member.id);
      existingMembers.add(nameKey);
      incomingMembers.push({ ...member, role: member.role === 'Admin' ? 'Member' : member.role });
    }
  }

  const workspaces = current.workspaces.map((workspace) =>
    workspace.id === workspaceId && incomingMembers.length > 0
      ? { ...workspace, members: [...workspace.members, ...incomingMembers] }
      : workspace,
  );

  return {
    ...current,
    workspaces,
    boards: [...current.boards, ...added],
    updatedAt: nextIso(current.updatedAt),
  };
}
