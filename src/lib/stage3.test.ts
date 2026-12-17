import { describe, expect, it, vi } from 'vitest';
import type { Board, Card, KandoState } from '../types';
import {
  addCard,
  addComment,
  addLabel,
  addLinkAttachment,
  addList,
  addMember,
  archiveCard,
  copyCardToBoard,
  createBoard,
  deleteCard,
  moveCard,
  moveList,
  setListColor,
  toggleCardComplete,
  updateCard,
} from './boardState';
import {
  BACKGROUNDS,
  LIST_COLORS,
  listPanelStyle,
  normalizeListColor,
} from './backgrounds';
import {
  collectCardVideoLinks,
  extractLinksFromText,
  fetchVideoPreview,
  parseVideoLink,
  previewForUrl,
} from './linkPreviews';
import { buildInbox, inboxBadgeCount } from './inbox';
import {
  buildPlannerWeek,
  plannerTotalCards,
  plannerWeekRangeLabel,
  shiftPlannerWeek,
  startOfPlannerWeek,
} from './planner';
import { EMPTY_FILTERS, matchesFilters } from './filters';
import {
  emptyHistory,
  recordHistory,
  redoHistory,
  undoHistory,
  undoLabel,
} from './history';
import { migrateState } from './migration';
import { setListDone, toggleWatch } from './pro';
import {
  getAudioPlaybackState,
  stopAudioPlayback,
  subscribeAudioPlayback,
  toggleAudioPlayback,
} from './audioPlayer';

const NOW = new Date(2026, 11, 17, 10, 0, 0);
const NOW_ISO = NOW.toISOString();

function emptyState(): KandoState {
  return {
    version: 5,
    workspaces: [
      {
        id: 'workspace-default',
        name: 'My workspace',
        description: '',
        defaultBackground: 'sunset',
        members: [],
        collections: [],
        archived: false,
        archivedAt: null,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
      {
        id: 'workspace-other',
        name: 'Other workspace',
        description: '',
        defaultBackground: 'iris',
        members: [],
        collections: [],
        archived: false,
        archivedAt: null,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO,
      },
    ],
    activeWorkspaceId: 'workspace-default',
    recentBoardIds: [],
    boards: [],
    settings: {
      displayName: 'Alice',
      appearance: { theme: 'light', density: 'comfortable' },
      viewAsMemberId: null,
    },
    updatedAt: NOW_ISO,
  };
}

function fixture() {
  let state = createBoard(emptyState(), {
    id: 'board-1',
    title: 'Launch',
    description: 'Ship it',
    background: 'aurora',
  });
  state = addList(state, 'board-1', 'Backlog', 'list-a');
  state = addList(state, 'board-1', 'Doing', 'list-b');
  state = addList(state, 'board-1', 'Done', 'list-c');
  state = setListDone(state, 'board-1', 'list-c', true);
  state = addCard(state, 'board-1', 'list-a', 'First card', 'card-1');
  state = addCard(state, 'board-1', 'list-a', 'Second card', 'card-2');
  state = addCard(state, 'board-1', 'list-b', 'Third card', 'card-3');
  return state;
}

function boardOf(state: KandoState, id = 'board-1'): Board {
  return state.boards.find((board) => board.id === id)!;
}

function cardOf(state: KandoState, cardId: string): Card {
  for (const board of state.boards) {
    for (const list of board.lists) {
      const found = list.cards.find((card) => card.id === cardId);
      if (found) return found;
    }
  }
  throw new Error(`Missing card ${cardId}`);
}

describe('backgrounds and list colors', () => {
  it('ships gradient and texture themes including aurora, terrazzo, and mesh', () => {
    const ids = BACKGROUNDS.map((item) => item.id);
    expect(ids).toEqual(expect.arrayContaining(['aurora', 'terrazzo', 'mesh']));
    expect(new Set(ids).size).toBe(ids.length);
    for (const background of BACKGROUNDS) {
      expect(background.css.length).toBeGreaterThan(10);
    }
  });

  it('normalizes list colors against the palette and builds a tinted panel style', () => {
    expect(normalizeListColor(LIST_COLORS[0].value.toLowerCase())).toBe(LIST_COLORS[0].value);
    expect(normalizeListColor('#123456')).toBeNull();
    expect(normalizeListColor(null)).toBeNull();
    const style = listPanelStyle(LIST_COLORS[2].value);
    expect(style?.background).toContain(LIST_COLORS[2].value);
    expect(listPanelStyle(null)).toBeUndefined();
    expect(listPanelStyle('#123456')).toBeUndefined();
  });
});

describe('list color, copy, complete, and link attachments', () => {
  it('sets, validates, and clears a list color', () => {
    let state = fixture();
    state = setListColor(state, 'board-1', 'list-a', LIST_COLORS[3].value);
    expect(boardOf(state).lists[0].color).toBe(LIST_COLORS[3].value);
    expect(setListColor(state, 'board-1', 'list-a', '#000000')).toBe(state);
    state = setListColor(state, 'board-1', 'list-a', null);
    expect(boardOf(state).lists[0].color).toBeNull();
  });

  it('copies a card to another board with matching labels and members', () => {
    let state = fixture();
    state = addMember(state, 'board-1', 'Alice', '#4A86C2', 'member-alice');
    state = addLabel(state, 'board-1', 'Urgent', '#D4522D', 'label-src');
    state = addMember(state, 'board-1', 'Carol', '#2F6B55', 'member-src');
    state = updateCard(state, 'board-1', 'card-1', {
      labels: ['label-src'],
      members: ['member-src'],
      description: 'Copy me',
    });
    state = createBoard(state, {
      id: 'board-2',
      title: 'Target',
      description: '',
      background: 'mesh',
    });
    state = addLabel(state, 'board-2', 'Urgent', '#D4522D', 'label-dst');
    state = addMember(state, 'board-2', 'Carol', '#2F6B55', 'member-dst');
    state = addList(state, 'board-2', 'Inbox', 'list-dst');
    const beforeSource = cardOf(state, 'card-1');
    state = copyCardToBoard(state, 'board-1', 'card-1', 'board-2', 'list-dst', 'Alice', NOW);
    const targetList = boardOf(state, 'board-2').lists.find((list) => list.id === 'list-dst')!;
    expect(targetList.cards).toHaveLength(1);
    const copy = targetList.cards[0];
    expect(copy.id).not.toBe('card-1');
    expect(copy.title).toBe('First card');
    expect(copy.description).toBe('Copy me');
    expect(copy.labels).toEqual(['label-dst']);
    expect(copy.members).toEqual(['member-dst']);
    expect(cardOf(state, 'card-1')).toEqual(beforeSource);
  });

  it('toggles complete by moving to the Done list and back', () => {
    let state = fixture();
    state = toggleCardComplete(state, 'board-1', 'card-1', 'Alice', NOW);
    expect(boardOf(state).lists.find((list) => list.id === 'list-c')!.cards.map((c) => c.id)).toEqual([
      'card-1',
    ]);
    state = toggleCardComplete(state, 'board-1', 'card-1', 'Alice', NOW);
    expect(boardOf(state).lists.find((list) => list.id === 'list-a')!.cards.map((c) => c.id)).toContain(
      'card-1',
    );
  });

  it('adds a link attachment and stores valid video covers and previews', () => {
    let state = fixture();
    state = addLinkAttachment(
      state,
      'board-1',
      'card-1',
      { name: 'Demo video', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
      'Alice',
      NOW,
    );
    const attachment = cardOf(state, 'card-1').attachments[0];
    expect(attachment.mime).toBe('text/uri-list');
    expect(attachment.url).toContain('youtube.com');
    expect(attachment.name).toBe('Demo video');

    state = updateCard(
      state,
      'board-1',
      'card-1',
      {
        cover: {
          type: 'video',
          value: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          provider: 'youtube',
          title: 'Demo',
        },
        linkPreviews: {
          'https://www.youtube.com/watch?v=dQw4w9WgXcQ': {
            url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
            provider: 'youtube',
            embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
            thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
            title: 'Demo',
            addedAt: NOW_ISO,
          },
        },
        subtaskDone: true,
      },
      'Alice',
      NOW,
    );
    const updated = cardOf(state, 'card-1');
    expect(updated.cover).toMatchObject({ type: 'video', provider: 'youtube' });
    expect(updated.linkPreviews?.['https://www.youtube.com/watch?v=dQw4w9WgXcQ']?.embedUrl).toContain(
      '/embed/',
    );
    expect(updated.subtaskDone).toBe(true);

    // Invalid video cover URLs are ignored instead of breaking the card.
    const unchanged = updateCard(
      state,
      'board-1',
      'card-1',
      { cover: { type: 'video', value: '', url: 'javascript:alert(1)', provider: 'direct' } },
      'Alice',
      NOW,
    );
    expect(cardOf(unchanged, 'card-1').cover).toEqual(updated.cover);
  });
});

describe('video link previews', () => {
  it('parses YouTube, Vimeo, Loom, and direct video links', () => {
    expect(parseVideoLink('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({
      provider: 'youtube',
      id: 'dQw4w9WgXcQ',
      embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
    });
    expect(parseVideoLink('https://vimeo.com/76979871')).toMatchObject({
      provider: 'vimeo',
      embedUrl: 'https://player.vimeo.com/video/76979871',
    });
    expect(parseVideoLink('https://www.loom.com/share/abc123def456')).toMatchObject({
      provider: 'loom',
      embedUrl: 'https://www.loom.com/embed/abc123def456',
    });
    expect(parseVideoLink('https://cdn.example.com/clip.mp4?token=1')).toMatchObject({
      provider: 'direct',
      embedUrl: 'https://cdn.example.com/clip.mp4?token=1',
    });
    expect(parseVideoLink('https://example.com/article')).toBeNull();
    expect(parseVideoLink('not a url')).toBeNull();
  });

  it('extracts and deduplicates video links from descriptions and attachments', () => {
    const text = 'Watch https://youtu.be/dQw4w9WgXcQ and https://vimeo.com/76979871.';
    expect(extractLinksFromText(text)).toEqual([
      'https://youtu.be/dQw4w9WgXcQ',
      'https://vimeo.com/76979871',
    ]);
    const links = collectCardVideoLinks({
      description: `${text} Again https://youtu.be/dQw4w9WgXcQ`,
      attachments: [
        {
          id: 'a1',
          name: 'Loom walkthrough',
          mime: 'text/uri-list',
          size: 0,
          dataUrl: 'https://www.loom.com/share/abc123def456',
          url: 'https://www.loom.com/share/abc123def456',
          createdAt: NOW_ISO,
        },
      ],
    });
    expect(links.map((link) => link.parsed.provider)).toEqual(['youtube', 'vimeo', 'loom']);
    expect(links[2].name).toBe('Loom walkthrough');
  });

  it('fetches preview metadata with injectable deps and degrades to null offline', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          title: 'Launch demo',
          thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const preview = await fetchVideoPreview('https://youtu.be/dQw4w9WgXcQ', {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      probeImage: async () => true,
      probeVideo: async () => false,
    });
    expect(preview).toMatchObject({
      provider: 'youtube',
      title: 'Launch demo',
      embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });

    const offline = await fetchVideoPreview('https://youtu.be/dQw4w9WgXcQ', {
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch,
      probeImage: async () => false,
      probeVideo: async () => false,
    });
    expect(offline).toBeNull();

    const direct = await fetchVideoPreview('https://cdn.example.com/clip.mp4', {
      probeVideo: async () => true,
    });
    expect(direct).toMatchObject({
      provider: 'direct',
      embedUrl: 'https://cdn.example.com/clip.mp4',
      thumbnailUrl: '',
    });
    expect(
      await fetchVideoPreview('https://cdn.example.com/clip.mp4', {
        probeVideo: async () => false,
      }),
    ).toBeNull();
    expect(await fetchVideoPreview('https://example.com/page')).toBeNull();
  });

  it('looks up stored previews by normalized URL', () => {
    const card = {
      linkPreviews: {
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ': {
          url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          provider: 'youtube' as const,
          embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
          thumbnailUrl: '',
          title: 'Demo',
          addedAt: NOW_ISO,
        },
      },
    };
    expect(previewForUrl(card, 'https://youtu.be/dQw4w9WgXcQ')?.title).toBe('Demo');
    expect(previewForUrl(card, 'https://vimeo.com/1')).toBeNull();
  });
});

describe('inbox grouping', () => {
  it('groups assigned, watching, mentions, overdue, due soon, and activity for one person', () => {
    let state = fixture();
    state = addMember(state, 'board-1', 'Alice', '#2F6B55', 'm-alice');
    state = addMember(state, 'board-1', 'Bob', '#4A86C2', 'm-bob');
    state = updateCard(state, 'board-1', 'card-1', {
      members: ['m-alice'],
      dueDate: '2026-12-15',
    });
    state = updateCard(state, 'board-1', 'card-2', {
      members: ['m-bob'],
      dueDate: '2026-12-19',
    });
    state = updateCard(state, 'board-1', 'card-3', {
      dueDate: '2026-12-25',
    });
    state = toggleWatch(state, 'board-1', 'card-3', 'm-alice', 'Alice', NOW);
    state = addComment(state, 'board-1', 'card-2', '@Alice can you check this?', 'Bob', NOW);
    state = addComment(state, 'board-1', 'card-1', 'Looks good', 'Bob', NOW);
    state = addCard(state, 'board-1', 'list-a', 'Archived card', 'card-arch');
    state = updateCard(state, 'board-1', 'card-arch', { members: ['m-alice'] });
    state = archiveCard(state, 'board-1', 'card-arch', 'Alice', NOW);

    // A card in another workspace must not leak into this inbox.
    state = createBoard(state, {
      id: 'board-other',
      title: 'Other',
      description: '',
      background: 'mesh',
    });
    state = {
      ...state,
      boards: state.boards.map((board) =>
        board.id === 'board-other' ? { ...board, workspaceId: 'workspace-other' } : board,
      ),
    };
    state = addList(state, 'board-other', 'Other list', 'list-other');
    state = addCard(state, 'board-other', 'list-other', 'Other card', 'card-other');
    state = updateCard(state, 'board-other', 'card-other', {
      members: ['m-alice'],
      dueDate: '2026-12-15',
    });

    const inbox = buildInbox(state, NOW, {
      displayName: 'Alice',
      viewerKey: 'm-alice',
      workspaceId: 'workspace-default',
    });
    expect(inbox.assigned.map((item) => item.cardId)).toEqual(['card-1']);
    expect(inbox.watching.map((item) => item.cardId).sort()).toEqual(['card-2', 'card-3']);
    const mention = inbox.watching.find((item) => item.cardId === 'card-2');
    expect(mention?.reasons).toEqual(['mentioned']);
    const watched = inbox.watching.find((item) => item.cardId === 'card-3');
    expect(watched?.reasons).toEqual(['watching']);
    expect(inbox.overdue.map((item) => item.cardId)).toEqual(['card-1']);
    expect(inbox.dueSoon.map((item) => item.cardId)).toEqual(['card-2']);
    expect(inbox.activity.some((item) => item.cardId === 'card-1' && item.type === 'comment')).toBe(
      true,
    );
    expect(inbox.activity.some((item) => item.cardId === 'card-2')).toBe(false);
    expect(inboxBadgeCount(inbox)).toBe(2);

    const bobInbox = buildInbox(state, NOW, {
      displayName: 'Bob',
      viewerKey: 'm-bob',
      workspaceId: 'workspace-default',
    });
    expect(bobInbox.assigned.map((item) => item.cardId)).toEqual(['card-2']);
    expect(bobInbox.overdue.map((item) => item.cardId)).toEqual(['card-1']);
    expect(bobInbox.dueSoon.map((item) => item.cardId)).toEqual(['card-2']);
  });
});

describe('planner week view', () => {
  it('starts weeks on Monday and shifts by whole weeks', () => {
    const start = startOfPlannerWeek(NOW);
    expect(start.getDay()).toBe(1);
    expect(start.getDate()).toBe(14);
    const next = shiftPlannerWeek(NOW, 1);
    expect(next.getDate()).toBe(24);
    expect(startOfPlannerWeek(next).getDate()).toBe(21);
    expect(plannerWeekRangeLabel(NOW)).toContain('Dec 14');
  });

  it('collects due cards across active workspace boards and skips archived or undated cards', () => {
    let state = fixture();
    state = updateCard(state, 'board-1', 'card-1', { dueDate: '2026-12-16' });
    state = updateCard(state, 'board-1', 'card-2', { dueDate: '2026-12-17', dueDone: true });
    state = updateCard(state, 'board-1', 'card-3', { dueDate: '2026-12-28' });
    state = addCard(state, 'board-1', 'list-a', 'No date', 'card-nodate');
    state = addCard(state, 'board-1', 'list-a', 'Archived due', 'card-arch');
    state = updateCard(state, 'board-1', 'card-arch', { dueDate: '2026-12-16' });
    state = archiveCard(state, 'board-1', 'card-arch', 'Alice', NOW);
    state = createBoard(state, {
      id: 'board-other',
      title: 'Other',
      description: '',
      background: 'mesh',
    });
    state = {
      ...state,
      boards: state.boards.map((board) =>
        board.id === 'board-other' ? { ...board, workspaceId: 'workspace-other' } : board,
      ),
    };
    state = addList(state, 'board-other', 'Other list', 'list-other');
    state = addCard(state, 'board-other', 'list-other', 'Other due', 'card-other');
    state = updateCard(state, 'board-other', 'card-other', { dueDate: '2026-12-16' });

    const days = buildPlannerWeek(state, NOW, { workspaceId: 'workspace-default' });
    expect(days).toHaveLength(7);
    expect(days[0].date).toBe('2026-12-14');
    expect(days[6].date).toBe('2026-12-20');
    expect(days.find((day) => day.date === '2026-12-17')?.isToday).toBe(true);
    expect(days.find((day) => day.date === '2026-12-16')?.cards.map((card) => card.cardId)).toEqual([
      'card-1',
    ]);
    expect(days.find((day) => day.date === '2026-12-17')?.cards.map((card) => card.cardId)).toEqual([
      'card-2',
    ]);
    expect(plannerTotalCards(days)).toBe(2);
    expect(days.flatMap((day) => day.cards).some((card) => card.cardId === 'card-3')).toBe(false);
  });
});

describe('filters, undo, migration, and audio playback', () => {
  it('filters by due state, member, label, and text', () => {
    let state = fixture();
    state = addLabel(state, 'board-1', 'Urgent', '#D4522D', 'label-urgent');
    state = addMember(state, 'board-1', 'Alice', '#2F6B55', 'm-alice');
    state = updateCard(state, 'board-1', 'card-1', {
      dueDate: '2026-12-15',
      labels: ['label-urgent'],
      members: ['m-alice'],
    });
    state = updateCard(state, 'board-1', 'card-2', { dueDate: '2026-12-19' });
    const board = boardOf(state);
    const overdue = cardOf(state, 'card-1');
    const soon = cardOf(state, 'card-2');
    const none = cardOf(state, 'card-3');

    expect(matchesFilters(overdue, board, { ...EMPTY_FILTERS, due: 'overdue' }, NOW)).toBe(true);
    expect(matchesFilters(soon, board, { ...EMPTY_FILTERS, due: 'overdue' }, NOW)).toBe(false);
    expect(matchesFilters(soon, board, { ...EMPTY_FILTERS, due: 'soon' }, NOW)).toBe(true);
    expect(matchesFilters(none, board, { ...EMPTY_FILTERS, due: 'none' }, NOW)).toBe(true);
    expect(matchesFilters(overdue, board, { ...EMPTY_FILTERS, members: ['m-alice'] }, NOW)).toBe(true);
    expect(matchesFilters(soon, board, { ...EMPTY_FILTERS, members: ['m-alice'] }, NOW)).toBe(false);
    expect(matchesFilters(overdue, board, { ...EMPTY_FILTERS, labels: ['label-urgent'] }, NOW)).toBe(true);
    expect(matchesFilters(soon, board, { ...EMPTY_FILTERS, labels: ['label-urgent'] }, NOW)).toBe(false);
    expect(matchesFilters(overdue, board, { ...EMPTY_FILTERS, text: 'first' }, NOW)).toBe(true);
    expect(matchesFilters(overdue, board, { ...EMPTY_FILTERS, text: 'zzz' }, NOW)).toBe(false);
  });

  it('undoes and redoes card move, list move, archive, and delete', () => {
    const base = fixture();
    let history = emptyHistory();

    const movedCard = moveCard(base, 'board-1', 'card-1', 'list-b', 0, 'Alice', NOW);
    history = recordHistory(history, base, 'Move card');
    expect(undoLabel(history)).toBe('Move card');
    const undoMove = undoHistory(history, movedCard)!;
    expect(cardOf(undoMove.state, 'card-1').title).toBe('First card');
    expect(boardOf(undoMove.state).lists[0].cards.map((card) => card.id)).toContain('card-1');
    const redoMove = redoHistory(undoMove.history, undoMove.state)!;
    expect(boardOf(redoMove.state).lists[1].cards.map((card) => card.id)).toContain('card-1');

    const movedList = moveList(base, 'board-1', 'list-a', 2);
    const undoList = undoHistory(recordHistory(emptyHistory(), base, 'Reorder lists'), movedList)!;
    expect(boardOf(undoList.state).lists.map((list) => list.id)).toEqual(['list-a', 'list-b', 'list-c']);

    const archived = archiveCard(base, 'board-1', 'card-1', 'Alice', NOW);
    const undoArchive = undoHistory(recordHistory(emptyHistory(), base, 'Archive card'), archived)!;
    expect(cardOf(undoArchive.state, 'card-1').archived).toBe(false);

    const deleted = deleteCard(base, 'board-1', 'card-1');
    const undoDelete = undoHistory(recordHistory(emptyHistory(), base, 'Delete card'), deleted)!;
    expect(cardOf(undoDelete.state, 'card-1').title).toBe('First card');
  });

  it('migrates video covers, link previews, and list colors safely', () => {
    const state = fixture();
    const board = boardOf(state);
    const raw = JSON.parse(JSON.stringify(state));
    const rawBoard = raw.boards.find((item: Board) => item.id === board.id);
    rawBoard.lists[0].color = LIST_COLORS[4].value;
    rawBoard.lists[1].color = '#badbad';
    const rawCard = rawBoard.lists[0].cards[0];
    rawCard.cover = {
      type: 'video',
      value: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      provider: 'youtube',
      title: 'Demo',
    };
    rawCard.linkPreviews = {
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ': {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        provider: 'youtube',
        embedUrl: 'https://www.youtube.com/embed/dQw4w9WgXcQ',
        thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        title: 'Demo',
        addedAt: NOW_ISO,
      },
      'javascript:alert(1)': {
        url: 'javascript:alert(1)',
        provider: 'direct',
        embedUrl: 'https://example.com/video.mp4',
        thumbnailUrl: '',
        title: 'Bad',
        addedAt: NOW_ISO,
      },
    };
    rawBoard.lists[0].cards[1].cover = {
      type: 'video',
      value: '',
      url: 'javascript:alert(1)',
      provider: 'direct',
    };
    const migrated = migrateState(raw)!;
    const migratedBoard = boardOf(migrated);
    expect(migratedBoard.lists[0].color).toBe(LIST_COLORS[4].value);
    expect(migratedBoard.lists[1].color).toBeNull();
    expect(migratedBoard.lists[0].cards[0].cover).toMatchObject({
      type: 'video',
      provider: 'youtube',
    });
    expect(Object.keys(migratedBoard.lists[0].cards[0].linkPreviews ?? {})).toEqual([
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    ]);
    expect(migratedBoard.lists[0].cards[1].cover).toBeNull();
  });

  it('plays one audio clip at a time and notifies subscribers', () => {
    class FakeAudio {
      src = '';
      preload = '';
      paused = true;
      listeners = new Map<string, Array<() => void>>();
      addEventListener(type: string, listener: () => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(listener);
        this.listeners.set(type, list);
      }
      emit(type: string) {
        for (const listener of this.listeners.get(type) ?? []) listener();
      }
      pause() {
        this.paused = true;
        this.emit('pause');
      }
      play() {
        this.paused = false;
        this.emit('play');
        return Promise.resolve();
      }
    }
    const originalAudio = globalThis.Audio;
    vi.stubGlobal('Audio', FakeAudio as unknown as typeof Audio);
    const listener = vi.fn();
    const unsubscribe = subscribeAudioPlayback(listener);
    try {
      stopAudioPlayback();
      toggleAudioPlayback('card-1:clip', 'data:audio/wav;base64,AAAA');
      expect(getAudioPlaybackState()).toEqual({ key: 'card-1:clip', playing: true });
      toggleAudioPlayback('card-2:clip', 'data:audio/wav;base64,BBBB');
      expect(getAudioPlaybackState()).toEqual({ key: 'card-2:clip', playing: true });
      toggleAudioPlayback('card-2:clip', 'data:audio/wav;base64,BBBB');
      expect(getAudioPlaybackState()).toEqual({ key: 'card-2:clip', playing: false });
      expect(listener).toHaveBeenCalled();
    } finally {
      unsubscribe();
      stopAudioPlayback();
      if (originalAudio === undefined) vi.unstubAllGlobals();
      else vi.stubGlobal('Audio', originalAudio);
    }
  });
});
