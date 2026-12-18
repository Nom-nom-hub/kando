import { describe, expect, it } from 'vitest';
import type { KandoState } from '../types';
import {
  addAttachment,
  addCard,
  addChecklist,
  addChecklistItem,
  addComment,
  addLabel,
  addList,
  addMember,
  archiveBoard,
  archiveCard,
  archiveList,
  copyChecklistItems,
  createBoard,
  deleteAttachment,
  deleteChecklist,
  deleteComment,
  deleteLabel,
  deleteMember,
  duplicateBoard,
  duplicateCard,
  duplicateList,
  editComment,
  getBoardCardCount,
  getBoardChecklists,
  getChecklistProgress,
  locateCard,
  moveCardToBoard,
  recolorLabel,
  renameChecklist,
  renameLabel,
  renameMember,
  reorderChecklistItem,
  restoreBoard,
  restoreCard,
  restoreList,
  toggleCommentReaction,
  toggleChecklistItem,
  updateCard,
} from './boardState';
import { exportWorkspaceJson, mergeWorkspaces, parseWorkspaceJson, replaceWorkspace } from './backup';
import { boardToCsv, csvEscape } from './csv';
import { getDueBadgeState } from './date';
import { buildDigest, digestBadgeCount } from './digest';
import {
  activeFilterCount,
  clearFilters,
  describeFilterChips,
  EMPTY_FILTERS,
  hasActiveFilters,
  matchesFilters,
  removeFilterChip,
} from './filters';
import {
  emptyHistory,
  recordHistory,
  redoHistory,
  redoLabel,
  undoHistory,
  undoLabel,
} from './history';
import { markdownToPlainText, renderMarkdown } from './markdown';
import { migrateState } from './migration';
import { createBoardFromTemplate, TEMPLATES } from './templates';
import { pickNewerState } from './sync';
import {
  buildListRows,
  buildMonthGrid,
  getArchivedCards,
  getArchivedLists,
  getVisibleCards,
  groupCardsByDueDate,
  monthLabel,
  shiftMonth,
} from './views';

const NOW = new Date(2026, 11, 17, 10, 0, 0);

function emptyState(): KandoState {
  const nowIso = NOW.toISOString();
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
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    activeWorkspaceId: 'workspace-default',
    recentBoardIds: [],
    boards: [],
    settings: {
      displayName: 'You',
      appearance: { theme: 'light', density: 'comfortable' },
      viewAsMemberId: null,
    },
    updatedAt: nowIso,
  };
}

function fixture(): KandoState {
  let state = createBoard(emptyState(), { id: 'b1', title: 'Board One', background: 'grove' });
  state = addMember(state, 'b1', 'You', '#2F6B55', 'm-you');
  state = addMember(state, 'b1', 'Mira', '#C55A83', 'm-mira');
  state = addList(state, 'b1', 'Todo', 'l1');
  state = addList(state, 'b1', 'Doing', 'l2');
  state = addCard(state, 'b1', 'l1', 'Alpha', 'c1');
  state = addCard(state, 'b1', 'l1', 'Beta', 'c2');
  state = addCard(state, 'b1', 'l2', 'Gamma', 'c3');
  state = addCard(state, 'b1', 'l2', 'Delta', 'c4');
  state = updateCard(state, 'b1', 'c1', {
    labels: ['coral', 'sky'],
    members: ['m-you'],
    startDate: '2026-12-10',
    dueDate: '2026-12-16',
    description: '# Heading\n\nSome **bold** text',
  });
  state = updateCard(state, 'b1', 'c2', {
    labels: ['fern'],
    members: ['m-mira'],
    dueDate: '2026-12-19',
  });
  state = updateCard(state, 'b1', 'c3', { dueDate: '2026-12-30' });
  return state;
}

function card(state: KandoState, boardId: string, cardId: string) {
  const board = state.boards.find((item) => item.id === boardId)!;
  return locateCard(board, cardId)!.card;
}

describe('board filters', () => {
  it('matches labels, members, due states and text', () => {
    const state = fixture();
    const board = state.boards[0];
    expect(matchesFilters(card(state, 'b1', 'c1'), board, { ...EMPTY_FILTERS, labels: ['coral'] }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c1'), board, { ...EMPTY_FILTERS, labels: ['fern'] }, NOW)).toBe(false);
    expect(matchesFilters(card(state, 'b1', 'c2'), board, { ...EMPTY_FILTERS, members: ['m-mira'] }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c1'), board, { ...EMPTY_FILTERS, members: ['m-mira'] }, NOW)).toBe(false);
    expect(matchesFilters(card(state, 'b1', 'c1'), board, { ...EMPTY_FILTERS, due: 'overdue' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c2'), board, { ...EMPTY_FILTERS, due: 'soon' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c4'), board, { ...EMPTY_FILTERS, due: 'none' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c2'), board, { ...EMPTY_FILTERS, due: 'week' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c3'), board, { ...EMPTY_FILTERS, due: 'week' }, NOW)).toBe(false);
    expect(matchesFilters(card(state, 'b1', 'c1'), board, { ...EMPTY_FILTERS, text: 'bold' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c2'), board, { ...EMPTY_FILTERS, text: 'mira' }, NOW)).toBe(true);
    expect(matchesFilters(card(state, 'b1', 'c3'), board, { ...EMPTY_FILTERS, text: 'nothing' }, NOW)).toBe(false);
  });

  it('describes, counts, removes and clears active filters', () => {
    const state = fixture();
    const board = state.boards[0];
    const filters = {
      labels: ['coral'],
      members: ['m-you'],
      due: 'overdue' as const,
      text: 'alpha',
      priority: 'any' as const,
      custom: {},
    };
    expect(hasActiveFilters(filters)).toBe(true);
    expect(activeFilterCount(filters)).toBe(4);
    const chips = describeFilterChips(board, filters);
    expect(chips.map((chip) => chip.label)).toEqual(['Coral', 'You', 'Overdue', '“alpha”']);
    expect(removeFilterChip(filters, chips[0]).labels).toEqual([]);
    expect(removeFilterChip(filters, chips[2]).due).toBe('any');
    expect(removeFilterChip(filters, chips[3]).text).toBe('');
    expect(clearFilters()).toEqual(EMPTY_FILTERS);
    expect(hasActiveFilters(EMPTY_FILTERS)).toBe(false);
  });
});

describe('board views helpers', () => {
  it('builds list rows with labels, members and dates', () => {
    const state = fixture();
    const rows = buildListRows(state.boards[0], EMPTY_FILTERS, NOW);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({
      cardId: 'c1',
      title: 'Alpha',
      listTitle: 'Todo',
      dueDate: '2026-12-16',
    });
    expect(rows[0].labels.map((label) => label.name)).toEqual(['Coral', 'Sky']);
    expect(rows[0].members.map((member) => member.name)).toEqual(['You']);
  });

  it('builds a 42-cell month grid and groups cards by due date', () => {
    const grid = buildMonthGrid(2026, 11, NOW);
    expect(grid).toHaveLength(42);
    expect(grid[0].date).toBe('2026-11-29');
    expect(grid[2]).toMatchObject({ date: '2026-12-01', inMonth: true });
    expect(grid.find((cell) => cell.date === '2026-12-17')?.isToday).toBe(true);
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
    expect(monthLabel(2026, 11)).toBe('December 2026');

    const state = fixture();
    const grouped = groupCardsByDueDate(getVisibleCards(state.boards[0], EMPTY_FILTERS, NOW));
    expect(Array.from(grouped.keys()).sort()).toEqual(['2026-12-16', '2026-12-19', '2026-12-30']);
    expect(grouped.get('2026-12-16')?.[0].card.id).toBe('c1');
  });
});

describe('labels and members', () => {
  it('creates, renames, recolours and deletes labels, removing them from cards', () => {
    let state = fixture();
    state = addLabel(state, 'b1', 'Urgent', '#B4532A', 'lbl-u');
    expect(state.boards[0].labels.find((label) => label.id === 'lbl-u')).toMatchObject({
      name: 'Urgent',
      color: '#B4532A',
    });
    expect(addLabel(state, 'b1', 'urgent', '#000000')).toBe(state);
    state = renameLabel(state, 'b1', 'lbl-u', 'Hot');
    expect(state.boards[0].labels.find((label) => label.id === 'lbl-u')?.name).toBe('Hot');
    state = recolorLabel(state, 'b1', 'lbl-u', '#123456');
    expect(state.boards[0].labels.find((label) => label.id === 'lbl-u')?.color).toBe('#123456');

    state = deleteLabel(state, 'b1', 'coral', 'You', NOW);
    expect(state.boards[0].labels.some((label) => label.id === 'coral')).toBe(false);
    expect(card(state, 'b1', 'c1').labels).toEqual(['sky']);
    expect(card(state, 'b1', 'c1').activity.some((entry) => entry.message.includes('Coral'))).toBe(true);
  });

  it('adds, renames and deletes members, unassigning them from cards', () => {
    let state = fixture();
    state = addMember(state, 'b1', 'Sam Lee', '#4A86C2', 'm-sam');
    expect(state.boards[0].members.find((member) => member.id === 'm-sam')).toMatchObject({
      name: 'Sam Lee',
      initials: 'SL',
    });
    expect(addMember(state, 'b1', 'sam lee')).toBe(state);
    state = renameMember(state, 'b1', 'm-sam', 'Samira Lee');
    expect(state.boards[0].members.find((member) => member.id === 'm-sam')?.initials).toBe('SL');
    state = deleteMember(state, 'b1', 'm-you', 'You', NOW);
    expect(state.boards[0].members.some((member) => member.id === 'm-you')).toBe(false);
    expect(card(state, 'b1', 'c1').members).toEqual([]);
  });
});

describe('several checklists', () => {
  it('adds, renames, deletes and copies checklist items from another card', () => {
    let state = fixture();
    state = addChecklist(state, 'b1', 'c1', 'Prep', 'You', 'cl-1');
    state = addChecklist(state, 'b1', 'c1', 'Launch', 'You', 'cl-2');
    state = addChecklist(state, 'b1', 'c2', 'Template', 'You', 'cl-t');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'One', 'i-1');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Two', 'i-2');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Three', 'i-3');
    state = addChecklistItem(state, 'b1', 'c2', 'cl-t', 'Copied A', 't-1');
    state = addChecklistItem(state, 'b1', 'c2', 'cl-t', 'Copied B', 't-2');
    state = toggleChecklistItem(state, 'b1', 'c2', 'cl-t', 't-1');
    state = renameChecklist(state, 'b1', 'c1', 'cl-1', 'Preparation');
    state = reorderChecklistItem(state, 'b1', 'c1', 'cl-1', 'i-3', 'up');
    expect(card(state, 'b1', 'c1').checklists[0].title).toBe('Preparation');
    expect(card(state, 'b1', 'c1').checklists[0].items.map((item) => item.id)).toEqual([
      'i-1',
      'i-3',
      'i-2',
    ]);

    const refs = getBoardChecklists(state.boards[0], 'c1');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ cardId: 'c2', checklistTitle: 'Template', itemCount: 2 });

    state = copyChecklistItems(state, 'b1', 'c1', 'cl-2', 'c2', 'cl-t', 'You', NOW);
    const copied = card(state, 'b1', 'c1').checklists[1].items;
    expect(copied.map((item) => item.text)).toEqual(['Copied A', 'Copied B']);
    expect(copied.every((item) => item.done === false)).toBe(true);
    expect(copied.every((item) => item.id !== 't-1' && item.id !== 't-2')).toBe(true);
    expect(getChecklistProgress(card(state, 'b1', 'c1'))).toEqual({ done: 0, total: 5 });

    state = deleteChecklist(state, 'b1', 'c1', 'cl-2');
    expect(card(state, 'b1', 'c1').checklists).toHaveLength(1);
  });
});

describe('comments, reactions and attachments', () => {
  it('edits, deletes and reacts to comments', () => {
    let state = fixture();
    state = addComment(state, 'b1', 'c1', 'First note', 'You', NOW);
    const commentId = card(state, 'b1', 'c1').comments[0].id;
    state = editComment(state, 'b1', 'c1', commentId, 'Edited note', 'You', NOW);
    expect(card(state, 'b1', 'c1').comments[0]).toMatchObject({ text: 'Edited note' });
    expect(card(state, 'b1', 'c1').comments[0].editedAt).toBe(NOW.toISOString());

    state = toggleCommentReaction(state, 'b1', 'c1', commentId, '🎉', 'You', NOW);
    expect(card(state, 'b1', 'c1').comments[0].reactions).toEqual({ '🎉': ['You'] });
    state = toggleCommentReaction(state, 'b1', 'c1', commentId, '🎉', 'You', NOW);
    expect(card(state, 'b1', 'c1').comments[0].reactions).toEqual({});

    state = deleteComment(state, 'b1', 'c1', commentId, 'You', NOW);
    expect(card(state, 'b1', 'c1').comments).toHaveLength(0);
  });

  it('adds and deletes attachments and rejects files over 10 MB', () => {
    let state = fixture();
    state = addAttachment(
      state,
      'b1',
      'c1',
      { name: 'brief.txt', mime: 'text/plain', size: 1200, dataUrl: 'data:text/plain;base64,aGVsbG8=' },
      'You',
      NOW,
    );
    const file = card(state, 'b1', 'c1').attachments[0];
    expect(file).toMatchObject({ name: 'brief.txt', size: 1200 });
    expect(card(state, 'b1', 'c1').activity.some((entry) => entry.type === 'attachment')).toBe(true);

    const tooBig = addAttachment(state, 'b1', 'c1', {
      name: 'huge.bin',
      mime: 'application/octet-stream',
      size: 11 * 1024 * 1024,
      dataUrl: 'data:application/octet-stream;base64,AA==',
    });
    expect(tooBig).toBe(state);

    state = deleteAttachment(state, 'b1', 'c1', file.id, 'You', NOW);
    expect(card(state, 'b1', 'c1').attachments).toHaveLength(0);
  });
});

describe('copy and move', () => {
  it('duplicates a card with fresh ids and keeps labels, checklists, due date and description', () => {
    let state = fixture();
    state = addChecklist(state, 'b1', 'c1', 'Prep', 'You', 'cl-1');
    state = addChecklistItem(state, 'b1', 'c1', 'cl-1', 'Step one', 'i-1');
    const before = card(state, 'b1', 'c1');
    state = duplicateCard(state, 'b1', 'c1', 'You', NOW);
    const list = state.boards[0].lists[0];
    expect(list.cards.map((item) => item.title)).toEqual(['Alpha', 'Alpha (copy)', 'Beta']);
    const copy = list.cards[1];
    expect(copy.id).not.toBe(before.id);
    expect(copy.labels).toEqual(before.labels);
    expect(copy.dueDate).toBe(before.dueDate);
    expect(copy.description).toBe(before.description);
    expect(copy.checklists[0].id).not.toBe('cl-1');
    expect(copy.checklists[0].items[0].id).not.toBe('i-1');
    expect(copy.checklists[0].items[0].text).toBe('Step one');
  });

  it('duplicates a list and a board with fresh ids', () => {
    let state = fixture();
    state = duplicateList(state, 'b1', 'l1', 'You', NOW);
    expect(state.boards[0].lists.map((list) => list.title)).toEqual([
      'Todo',
      'Todo (copy)',
      'Doing',
    ]);
    const copyList = state.boards[0].lists[1];
    expect(copyList.cards.map((item) => item.title)).toEqual(['Alpha', 'Beta']);
    expect(copyList.cards[0].id).not.toBe('c1');

    state = duplicateBoard(state, 'b1', 'You', NOW);
    expect(state.boards).toHaveLength(2);
    const copyBoard = state.boards[1];
    expect(copyBoard.title).toBe('Board One (copy)');
    expect(copyBoard.id).not.toBe('b1');
    expect(copyBoard.lists[0].id).not.toBe('l1');
    expect(copyBoard.lists[0].cards[0].id).not.toBe('c1');
    expect(copyBoard.labels).toHaveLength(8);
  });

  it('moves a card to another board and maps labels and members', () => {
    let state = fixture();
    state = createBoard(state, { id: 'b2', title: 'Board Two', background: 'tide' });
    state = addMember(state, 'b2', 'You', '#2F6B55', 'm-you-2');
    state = addList(state, 'b2', 'Inbox', 'l2-1');
    state = moveCardToBoard(state, 'b1', 'c1', 'b2', 'l2-1', 'You', NOW);
    const sourceBoard = state.boards.find((board) => board.id === 'b1')!;
    const targetBoard = state.boards.find((board) => board.id === 'b2')!;
    expect(locateCard(sourceBoard, 'c1')).toBeNull();
    const target = targetBoard.lists[0].cards[0];
    expect(target.title).toBe('Alpha');
    expect(target.labels).toEqual(['coral', 'sky']);
    expect(target.members).toEqual(['m-you']);
    expect(target.activity.some((entry) => entry.message.includes('Board One'))).toBe(true);
  });
});

describe('archive and restore', () => {
  it('hides archived cards, lists and boards and restores them', () => {
    let state = fixture();
    state = archiveCard(state, 'b1', 'c1', 'You', NOW);
    expect(getVisibleCards(state.boards[0], EMPTY_FILTERS, NOW).map((item) => item.card.id)).not.toContain('c1');
    expect(getArchivedCards(state.boards[0]).map((item) => item.card.id)).toEqual(['c1']);
    expect(getBoardCardCount(state.boards[0])).toBe(3);
    state = restoreCard(state, 'b1', 'c1');
    expect(getVisibleCards(state.boards[0], EMPTY_FILTERS, NOW).map((item) => item.card.id)).toContain('c1');

    state = archiveList(state, 'b1', 'l1', 'You', NOW);
    expect(getArchivedLists(state.boards[0]).map((list) => list.id)).toEqual(['l1']);
    expect(getVisibleCards(state.boards[0], EMPTY_FILTERS, NOW).map((item) => item.card.id)).not.toContain('c2');
    state = restoreList(state, 'b1', 'l1');
    expect(getArchivedLists(state.boards[0])).toHaveLength(0);

    state = archiveBoard(state, 'b1', 'You', NOW);
    expect(state.boards[0].archived).toBe(true);
    expect(buildDigest(state, NOW, 'You').overdue).toHaveLength(0);
    state = restoreBoard(state, 'b1');
    expect(state.boards[0].archived).toBe(false);
  });
});

describe('undo and redo history', () => {
  it('records labelled steps, undoes, redoes and clears the redo branch on a new edit', () => {
    const s0 = fixture();
    const s1 = addCard(s0, 'b1', 'l1', 'New card', 'c-new');
    const s2 = updateCard(s1, 'b1', 'c-new', { title: 'Renamed' });
    let history = emptyHistory();
    history = recordHistory(history, s0, 'Add card');
    history = recordHistory(history, s1, 'Rename card');
    expect(undoLabel(history)).toBe('Rename card');
    expect(redoLabel(history)).toBeNull();

    const undone = undoHistory(history, s2)!;
    expect(undone.state).toBe(s1);
    expect(undone.label).toBe('Rename card');
    expect(redoLabel(undone.history)).toBe('Rename card');

    const redone = redoHistory(undone.history, undone.state)!;
    expect(redone.state).toBe(s2);
    expect(undoLabel(redone.history)).toBe('Rename card');

    const branched = recordHistory(undone.history, undone.state, 'Another edit');
    expect(branched.future).toEqual([]);
    expect(undoHistory(emptyHistory(), s0)).toBeNull();
    expect(redoHistory(emptyHistory(), s0)).toBeNull();
  });
});

describe('markdown rendering and sanitising', () => {
  it('renders headings, emphasis, lists, links, inline code and code blocks', () => {
    const html = renderMarkdown(
      '# Title\n\nSome **bold** and *italic* text with `code`.\n\n- one\n- two\n\n1. first\n2. second\n\n[Kando](https://example.com) and [local](/board)\n\n```\nconst x = 1 < 2;\n```',
    );
    expect(html).toContain('<h1>Title</h1>');
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('<em>italic</em>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>');
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>');
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">Kando</a>');
    expect(html).toContain('<a href="/board"');
    expect(html).toContain('<pre><code>const x = 1 &lt; 2;</code></pre>');
  });

  it('escapes raw HTML and blocks unsafe links', () => {
    const html = renderMarkdown(
      '<script>alert("x")</script>\n\n<img src=x onerror=alert(1)>\n\n[bad](javascript:alert(1)) [data](data:text/html,hi)',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('href="data:');
    expect(html).toContain('bad');
  });

  it('produces plain text for search and CSV', () => {
    expect(markdownToPlainText('# Title\n\nSome **bold** text with [a link](https://x.test) and `code`.')).toBe(
      'Title Some bold text with a link and code.',
    );
  });
});

describe('CSV export', () => {
  it('escapes quotes, commas and newlines', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line one\nline two')).toBe('"line one\nline two"');
  });

  it('exports one board with headers and card rows', () => {
    let state = fixture();
    state = updateCard(state, 'b1', 'c1', { title: 'Alpha, "quoted"' });
    const csv = boardToCsv(state.boards[0]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'Title,List,Labels,Members,Start date,Due date,Due done,Description,Checklists,Attachments,Archived,Created',
    );
    expect(lines).toHaveLength(5);
    expect(csv).toContain('"Alpha, ""quoted"""');
    expect(csv).toContain('Coral; Sky');
    expect(csv).toContain('You');
    expect(csv).toContain('2026-12-16');
  });
});

describe('inbox digest', () => {
  it('selects assigned, overdue and due-soon cards across active boards', () => {
    let state = fixture();
    state = updateCard(state, 'b1', 'c1', { dueDone: true });
    const digest = buildDigest(state, NOW, 'You');
    expect(digest.assigned.map((item) => item.cardId)).toEqual(['c1']);
    expect(digest.overdue).toHaveLength(0);
    expect(digest.dueSoon.map((item) => item.cardId)).toEqual(['c2']);
    expect(digestBadgeCount(digest)).toBe(1);

    state = updateCard(state, 'b1', 'c1', { dueDone: false });
    const digest2 = buildDigest(state, NOW, 'You');
    expect(digest2.overdue.map((item) => item.cardId)).toEqual(['c1']);
    expect(digestBadgeCount(digest2)).toBe(2);

    state = archiveCard(state, 'b1', 'c1', 'You', NOW);
    expect(buildDigest(state, NOW, 'You').overdue).toHaveLength(0);
  });
});

describe('backup and import', () => {
  it('exports and parses JSON, merges with fresh ids, and replaces', () => {
    const state = fixture();
    const json = exportWorkspaceJson(state);
    const parsed = parseWorkspaceJson(json);
    expect(parsed).toEqual(state);
    expect(() => parseWorkspaceJson('not json')).toThrow('not valid JSON');
    expect(() => parseWorkspaceJson('{"version":9}')).toThrow('not a Kando workspace');

    const merged = mergeWorkspaces(state, parsed);
    expect(merged.boards).toHaveLength(2);
    expect(merged.boards[1].id).not.toBe('b1');
    expect(merged.boards[1].lists[0].cards[0].id).not.toBe('c1');

    const other = createBoard(emptyState(), { id: 'b9', title: 'Other' });
    const replaced = replaceWorkspace(state, other);
    expect(replaced.boards.map((board) => board.id)).toEqual(['b9']);
  });
});

describe('templates', () => {
  it('ships at least six ready boards with realistic lists and cards', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    expect(TEMPLATES.map((template) => template.id)).toEqual(
      expect.arrayContaining(['kanban', 'sprint', 'weekly', 'content', 'jobhunt', 'trip']),
    );
    for (const template of TEMPLATES) {
      expect(template.lists.length).toBeGreaterThanOrEqual(3);
      expect(template.lists.every((list) => list.cards.length > 0)).toBe(true);
    }
    const board = createBoardFromTemplate('trip', NOW)!;
    expect(board.title).toBe('Trip plan');
    expect(board.labels).toHaveLength(8);
    expect(board.members[0].name).toBe('You');
    expect(board.lists.length).toBeGreaterThanOrEqual(3);
    expect(board.lists[0].cards[0].id).toMatch(/^card_/);
    expect(createBoardFromTemplate('missing', NOW)).toBeNull();
  });
});

describe('migration and sync helpers', () => {
  it('migrates version 1 data and rejects invalid shapes', () => {
    const legacy = {
      version: 1,
      boards: [
        {
          id: 'b',
          title: 'Legacy',
          description: '',
          background: 'sunset',
          starred: false,
          lists: [
            {
              id: 'l',
              title: 'List',
              cards: [
                {
                  id: 'c',
                  title: 'Card',
                  description: 'Text',
                  labels: ['coral'],
                  dueDate: null,
                  checklist: [{ id: 'i', text: 'Step', done: false }],
                  comments: [],
                  createdAt: '2026-01-01T00:00:00.000Z',
                },
              ],
            },
          ],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      settings: { displayName: 'You' },
    };
    const migrated = migrateState(legacy)!;
    expect(migrated.version).toBe(5);
    expect(migrated.workspaces[0].name).toBe('My workspace');
    expect(migrated.boards[0].workspaceId).toBe(migrated.workspaces[0].id);
    expect(migrated.boards[0].labels).toHaveLength(8);
    expect(migrated.boards[0].lists[0].cards[0].checklists[0].items[0].text).toBe('Step');
    expect(migrateState(null)).toBeNull();
    expect(migrateState({ version: 1, boards: [], settings: {} })).toBeNull();
    expect(migrateState({ version: 9, boards: [], settings: { displayName: 'You' } })).toBeNull();
    expect(migrateState({ version: 3, boards: [], settings: { displayName: 'You' } })?.workspaces[0].name).toBe(
      'My workspace',
    );
  });

  it('picks the newer state for cross-tab sync and computes due badges', () => {
    const older = { ...fixture(), updatedAt: '2026-12-17T00:00:00.000Z' };
    const newer = { ...older, updatedAt: '2026-12-18T00:00:00.000Z' };
    expect(pickNewerState(older, newer)).toBe(newer);
    expect(pickNewerState(newer, older)).toBe(newer);
    expect(getDueBadgeState('2026-12-16', false, NOW)).toBe('overdue');
    expect(getDueBadgeState('2026-12-17', false, NOW)).toBe('soon');
    expect(getDueBadgeState('2026-12-20', false, NOW)).toBe('soon');
    expect(getDueBadgeState('2026-12-21', false, NOW)).toBe('upcoming');
    expect(getDueBadgeState('2026-12-16', true, NOW)).toBe('done');
    expect(getDueBadgeState(null, false, NOW)).toBeNull();
  });
});
