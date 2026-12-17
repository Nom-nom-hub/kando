import type { Board, Card, KandoState } from '../types';

export type WorkspaceActivityCategory =
  | 'created'
  | 'moved'
  | 'completed'
  | 'archived'
  | 'comment'
  | 'automation'
  | 'other';

export interface WorkspaceActivityEvent {
  id: string;
  boardId: string;
  boardTitle: string;
  cardId: string | null;
  cardTitle: string;
  category: WorkspaceActivityCategory;
  type: string;
  message: string;
  author: string;
  createdAt: string;
}

export interface WorkspaceActivityOptions {
  /** Board id inside the active workspace, or 'all'. */
  boardId?: string | 'all';
  /** Author name to match, or 'all'. */
  member?: string | 'all';
  limit?: number;
}

export const ACTIVITY_CATEGORY_LABELS: Record<WorkspaceActivityCategory, string> = {
  created: 'Created',
  moved: 'Moved',
  completed: 'Completed',
  archived: 'Archived',
  comment: 'Comment',
  automation: 'Automation',
  other: 'Update',
};

function categoryForType(type: string, message: string): WorkspaceActivityCategory {
  if (type === 'created') return 'created';
  if (type === 'moved') return 'moved';
  if (type === 'completed') return 'completed';
  if (type === 'archive') return 'archived';
  if (type === 'comment') return 'comment';
  if (type === 'automation') return 'automation';
  if (type === 'reopened') return 'moved';
  void message;
  return 'other';
}

function shouldIncludeCardActivity(type: string, message: string): boolean {
  if (type === 'created') return /^created (this card|the next repeating card|as a subtask)/.test(message);
  if (type === 'moved' || type === 'completed' || type === 'reopened') return true;
  if (type === 'archive') return true;
  if (type === 'comment') return message === 'commented';
  if (type === 'automation') return true;
  return false;
}

/** True when an event belongs to one of the activity groups shown on the page. */
export function isWorkspaceActivityCategory(category: WorkspaceActivityCategory): boolean {
  return category !== 'other';
}

function activeWorkspaceBoards(state: KandoState): Board[] {
  const workspace =
    state.workspaces.find((item) => item.id === state.activeWorkspaceId) ?? state.workspaces[0];
  return state.boards.filter(
    (board) => !board.archived && (!workspace || board.workspaceId === workspace.id),
  );
}

function collectBoardCardEvents(board: Board): WorkspaceActivityEvent[] {
  const events: WorkspaceActivityEvent[] = [];
  for (const list of board.lists) {
    for (const card of list.cards) {
      for (const entry of card.activity) {
        if (!shouldIncludeCardActivity(entry.type, entry.message)) continue;
        const category = categoryForType(entry.type, entry.message);
        const message =
          entry.type === 'archive' && /restor/i.test(entry.message)
            ? 'restored this card from the archive'
            : entry.message;
        events.push({
          id: `${board.id}:${card.id}:${entry.id}`,
          boardId: board.id,
          boardTitle: board.title,
          cardId: card.id,
          cardTitle: card.title,
          category,
          type: entry.type,
          message,
          author: entry.author,
          createdAt: entry.createdAt,
        });
      }
    }
  }
  return events;
}

function resolveCardByTitle(board: Board, title: string): Card | null {
  for (const list of board.lists) {
    for (const card of list.cards) {
      if (card.title === title) return card;
    }
  }
  return null;
}

/**
 * Collects recent workspace activity across all active boards: created, moved,
 * completed, archived, comments and automation runs. Newest first.
 */
export function buildWorkspaceActivity(
  state: KandoState,
  options: WorkspaceActivityOptions = {},
): WorkspaceActivityEvent[] {
  const boardFilter = options.boardId ?? 'all';
  const memberFilter = options.member ?? 'all';
  const limit = options.limit ?? 200;
  const boards = activeWorkspaceBoards(state);
  const events: WorkspaceActivityEvent[] = [];

  for (const board of boards) {
    const cardEvents = collectBoardCardEvents(board);
    events.push(...cardEvents);
    const seenAutomation = new Set(
      cardEvents
        .filter((event) => event.category === 'automation')
        .map((event) => `${event.cardTitle}:${event.createdAt}:${event.message}`),
    );
    // Failed automation runs only exist on the board activity log.
    for (const entry of board.activity) {
      if (entry.type !== 'automation') continue;
      const failed = / failed on /.test(entry.message);
      if (!failed) continue;
      const match = /failed on “([^”]+)”/.exec(entry.message);
      const title = match?.[1] ?? 'Unknown card';
      const key = `${title}:${entry.createdAt}:${entry.message}`;
      if (seenAutomation.has(key)) continue;
      const card = resolveCardByTitle(board, title);
      events.push({
        id: `${board.id}:board:${entry.id}`,
        boardId: board.id,
        boardTitle: board.title,
        cardId: card?.id ?? null,
        cardTitle: title,
        category: 'automation',
        type: 'automation',
        message: entry.message,
        author: entry.author,
        createdAt: entry.createdAt,
      });
    }
  }

  const wantedMember = memberFilter.trim().toLowerCase();
  const filtered = events.filter((event) => {
    if (boardFilter !== 'all' && event.boardId !== boardFilter) return false;
    if (memberFilter !== 'all' && event.author.trim().toLowerCase() !== wantedMember) return false;
    return true;
  });
  filtered.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return filtered.slice(0, limit);
}

/** Board options for the activity filter. */
export function activityBoardOptions(state: KandoState): Array<{ id: string; title: string }> {
  return activeWorkspaceBoards(state).map((board) => ({ id: board.id, title: board.title }));
}

/** Author names found in workspace activity, plus workspace members. */
export function activityMemberOptions(state: KandoState): string[] {
  const names = new Set<string>();
  const workspace =
    state.workspaces.find((item) => item.id === state.activeWorkspaceId) ?? state.workspaces[0];
  for (const member of workspace?.members ?? []) names.add(member.name);
  for (const board of activeWorkspaceBoards(state)) {
    for (const member of board.members) names.add(member.name);
    for (const event of collectBoardCardEvents(board)) names.add(event.author);
  }
  return Array.from(names)
    .filter((name) => name.trim().length > 0)
    .sort((a, b) => a.localeCompare(b));
}
