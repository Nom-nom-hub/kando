import type { KandoState, Priority } from '../types';
import { daysUntil, toISODate } from './date';

export interface InboxItem {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  dueDate: string | null;
  dueDone: boolean;
  priority: Priority;
  state: 'overdue' | 'soon' | 'none';
  reasons: string[];
}

export interface InboxActivityItem {
  id: string;
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  author: string;
  message: string;
  createdAt: string;
  type: string;
}

export interface InboxResult {
  assigned: InboxItem[];
  watching: InboxItem[];
  overdue: InboxItem[];
  dueSoon: InboxItem[];
  activity: InboxActivityItem[];
}

export interface InboxIdentity {
  displayName: string;
  /** Team user id or local viewer key. */
  viewerKey?: string | null;
  /** Team user id when it differs from viewerKey. */
  userId?: string | null;
  workspaceId?: string | null;
}

export function emptyInbox(): InboxResult {
  return { assigned: [], watching: [], overdue: [], dueSoon: [], activity: [] };
}

function sortInboxItems(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => {
    if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
    if (a.dueDate && !b.dueDate) return -1;
    if (!a.dueDate && b.dueDate) return 1;
    return a.cardTitle.localeCompare(b.cardTitle);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionPattern(identity: InboxIdentity): RegExp | null {
  const name = identity.displayName.trim();
  const words = name.split(/\s+/).filter(Boolean);
  const candidates = new Set<string>();
  if (name) candidates.add(name);
  if (words.length > 1) {
    candidates.add(words[0]);
    candidates.add(words[0].toLowerCase());
  }
  if (candidates.size === 0) return null;
  const alternatives = [...candidates]
    .filter(Boolean)
    .map(escapeRegExp)
    .join('|');
  return new RegExp(`@(?:${alternatives})(?![A-Za-z0-9_])`, 'i');
}

/**
 * Builds the private Inbox view for one person. It groups cards assigned to
 * them, cards they watch or where they are mentioned, overdue and soon cards,
 * and recent activity on their assigned cards.
 */
export function buildInbox(
  state: KandoState,
  now: Date = new Date(),
  identity: InboxIdentity = { displayName: state.settings.displayName },
): InboxResult {
  const workspaceId = identity.workspaceId ?? state.activeWorkspaceId;
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const displayLower = identity.displayName.trim().toLowerCase();
  const today = toISODate(now);
  const mention = mentionPattern(identity);

  const identityKeys = new Set<string>();
  if (identity.viewerKey) identityKeys.add(identity.viewerKey);
  if (identity.userId) identityKeys.add(identity.userId);
  if (identity.displayName) identityKeys.add(identity.displayName);
  for (const member of workspace?.members ?? []) {
    const matchesName = displayLower.length > 0 && member.name.trim().toLowerCase() === displayLower;
    const matchesId =
      (identity.viewerKey && member.id === identity.viewerKey) ||
      (identity.userId && member.id === identity.userId);
    if (matchesName || matchesId) identityKeys.add(member.id);
  }
  const identityKeysLower = new Set([...identityKeys].map((key) => key.trim().toLowerCase()));

  const assigned: InboxItem[] = [];
  const watching: InboxItem[] = [];
  const overdue: InboxItem[] = [];
  const dueSoon: InboxItem[] = [];
  const activity: InboxActivityItem[] = [];

  for (const board of state.boards) {
    if (board.archived || board.workspaceId !== workspaceId) continue;
    const myMemberIds = new Set<string>();
    for (const member of board.members) {
      if (
        (displayLower.length > 0 && member.name.trim().toLowerCase() === displayLower) ||
        identityKeys.has(member.id)
      ) {
        myMemberIds.add(member.id);
      }
    }

    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived) continue;
        const base = {
          boardId: board.id,
          boardTitle: board.title,
          listId: list.id,
          listTitle: list.title,
          cardId: card.id,
          cardTitle: card.title,
          dueDate: card.dueDate,
          dueDone: card.dueDone,
          priority: card.priority,
        };
        const isAssigned = card.members.some((id) => myMemberIds.has(id));
        const isWatched = card.watchers.some((key) =>
          identityKeysLower.has(key.trim().toLowerCase()),
        );
        const isMentioned =
          mention !== null && card.comments.some((comment) => mention.test(comment.text));

        if (isAssigned) {
          assigned.push({ ...base, state: 'none', reasons: ['assigned'] });
        }
        if (isWatched || isMentioned) {
          const reasons: string[] = [];
          if (isWatched) reasons.push('watching');
          if (isMentioned) reasons.push('mentioned');
          watching.push({ ...base, state: 'none', reasons });
        }
        if (card.dueDate && !card.dueDone) {
          const days = daysUntil(card.dueDate, now);
          if (card.dueDate < today || (days !== null && days < 0)) {
            overdue.push({ ...base, state: 'overdue', reasons: ['due'] });
          } else if (days !== null && days <= 3) {
            dueSoon.push({ ...base, state: 'soon', reasons: ['due'] });
          }
        }
        if (isAssigned) {
          for (const entry of card.activity) {
            if (entry.type === 'created') continue;
            activity.push({
              id: entry.id,
              boardId: board.id,
              boardTitle: board.title,
              listId: list.id,
              listTitle: list.title,
              cardId: card.id,
              cardTitle: card.title,
              author: entry.author,
              message: entry.message,
              createdAt: entry.createdAt,
              type: entry.type,
            });
          }
        }
      }
    }
  }

  activity.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

  return {
    assigned: sortInboxItems(assigned),
    watching: sortInboxItems(watching),
    overdue: sortInboxItems(overdue),
    dueSoon: sortInboxItems(dueSoon),
    activity: activity.slice(0, 12),
  };
}

export function inboxBadgeCount(inbox: InboxResult): number {
  return inbox.overdue.length + inbox.dueSoon.length;
}
