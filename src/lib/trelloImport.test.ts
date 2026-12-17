import { describe, expect, it } from 'vitest';
import fixture from './trelloFixture.json';
import { createEmptyState, migrateState } from './migration';
import {
  buildTrelloBoard,
  convertTrelloMarkdown,
  DEFAULT_TRELLO_IMPORT_OPTIONS,
  importTrelloBoard,
  mapTrelloColor,
  MAX_TRELLO_IMPORT_BYTES,
  parseTrelloExport,
  previewTrelloImport,
  TrelloImportError,
  uniqueTrelloBoardTitle,
  validateTrelloFile,
  type TrelloBoard,
  type TrelloImportContext,
} from './trelloImport';

const raw = fixture as unknown as TrelloBoard;

function context(overrides: Partial<TrelloImportContext> = {}): TrelloImportContext {
  return {
    existingTitles: [],
    workspaceMembers: [
      {
        id: 'member-you',
        name: 'You',
        color: '#2F6B55',
        initials: 'YO',
        email: '',
        role: 'Admin',
      },
      {
        id: 'member-mira',
        name: 'Mira Chen',
        color: '#4A86C2',
        initials: 'MC',
        email: '',
        role: 'Member',
      },
    ],
    displayName: 'You',
    now: new Date('2026-12-17T10:00:00.000Z'),
    ...overrides,
  };
}

describe('Trello export parsing and validation', () => {
  it('accepts a real Trello board export shape', () => {
    const parsed = parseTrelloExport(JSON.stringify(fixture));
    expect(parsed.name).toBe('Launch roadmap');
    expect(parsed.lists).toHaveLength(4);
    expect(parsed.cards).toHaveLength(7);
  });

  it('shows plain errors for invalid JSON and non-Trello files', () => {
    expect(() => parseTrelloExport('{ nope')).toThrow(TrelloImportError);
    expect(() => parseTrelloExport('{ nope')).toThrow(/not valid JSON/i);
    expect(() => parseTrelloExport('[]')).toThrow(/does not look like a Trello board export/i);
    expect(() => parseTrelloExport('{"name":"Board"}')).toThrow(
      /does not look like a Trello board export/i,
    );
    expect(() => parseTrelloExport('{"name":"Board","lists":[],"cards":[]}')).not.toThrow();
  });

  it('rejects empty and too-large files with plain messages', () => {
    expect(validateTrelloFile({ name: 'empty.json', size: 0 })).toMatch(/is empty/i);
    expect(
      validateTrelloFile({ name: 'huge.json', size: MAX_TRELLO_IMPORT_BYTES + 1 }),
    ).toMatch(/20 MB or smaller/i);
    expect(validateTrelloFile({ name: 'board.json', size: 1024 })).toBeNull();
  });
});

describe('Trello preview', () => {
  it('counts lists, cards, labels, checklists, members, attachments and notes', () => {
    const preview = previewTrelloImport(raw);
    expect(preview.boardName).toBe('Launch roadmap');
    expect(preview.lists).toBe(3);
    expect(preview.cards).toBe(5);
    expect(preview.labels).toBe(4);
    expect(preview.checklists).toBe(2);
    expect(preview.checklistItems).toBe(4);
    expect(preview.members).toBe(3);
    expect(preview.attachments).toBe(3);
    expect(preview.comments).toBe(2);
    expect(preview.dueDates).toBe(4);
    expect(preview.covers).toBe(2);
    expect(preview.archivedCards).toBe(1);
    expect(preview.closedLists).toBe(1);
    expect(preview.skippedCards).toBe(1);
    expect(preview.uploadedFiles).toBe(1);
    expect(preview.notes.join(' ')).toMatch(/1 closed list will be skipped/i);
    expect(preview.notes.join(' ')).toMatch(/1 card in closed or missing lists will be skipped/i);
    expect(preview.notes.join(' ')).toMatch(/1 archived card will be kept in the board archive/i);
    expect(preview.notes.join(' ')).toMatch(/1 uploaded file will not be downloaded/i);
  });
});

describe('Trello mapping helpers', () => {
  it('maps Trello colours to the closest Kando label colours', () => {
    expect(mapTrelloColor('green')).toBe('#2F8061');
    expect(mapTrelloColor('RED')).toBe('#B4532A');
    expect(mapTrelloColor('grey')).toBe('#8A8F8B');
    expect(mapTrelloColor('unknown')).toBe('#8A8F8B');
    expect(mapTrelloColor('#abcdef')).toBe('#ABCDEF');
    expect(mapTrelloColor(null)).toBe('#8A8F8B');
  });

  it('converts Trello Markdown to Kando Markdown', () => {
    const converted = convertTrelloMarkdown(
      '# Heading\r\n\r\nSome **bold** text and ~~old~~ text.  \r\n\r\n---\r\n\r\n- item one\r\n- item two',
    );
    expect(converted).toBe('# Heading\n\nSome **bold** text and old text.\n\n- item one\n- item two');
    expect(convertTrelloMarkdown('')).toBe('');
  });

  it('keeps board names and adds a suffix only on conflict', () => {
    expect(uniqueTrelloBoardTitle('Launch roadmap', [])).toBe('Launch roadmap');
    expect(uniqueTrelloBoardTitle('Launch roadmap', ['Launch roadmap'])).toBe(
      'Launch roadmap (Trello)',
    );
    expect(
      uniqueTrelloBoardTitle('Launch roadmap', ['Launch roadmap', 'Launch roadmap (Trello)']),
    ).toBe('Launch roadmap (Trello 2)');
    expect(uniqueTrelloBoardTitle('  ', [])).toBe('Imported Trello board');
  });
});

describe('Trello board import', () => {
  it('maps lists, cards, labels, checklists, comments, attachments, dates, members and covers', async () => {
    const result = await buildTrelloBoard(raw, DEFAULT_TRELLO_IMPORT_OPTIONS, context());
    const { board, stats, notes } = result;

    expect(board.title).toBe('Launch roadmap');
    expect(board.importedFrom).toBe('trello');
    expect(board.background).toBe('tide');
    expect(board.description).toBe('Planning board for the spring launch.');
    expect(board.labels.map((label) => [label.name, label.color])).toEqual([
      ['Content', '#2F8061'],
      ['Blocked', '#B4532A'],
      ['Design', '#4A86C2'],
      ['Custom', '#123456'],
    ]);
    expect(board.members.map((member) => [member.id, member.name])).toEqual([
      ['member-mira', 'Mira Chen'],
      ['trello-member-mem-2', 'Sam Patel'],
      ['trello-member-mem-3', 'New Person'],
    ]);
    expect(board.members[0].color).toBe('#4A86C2');
    expect(board.members[2].initials).toBe('NP');

    expect(board.lists.map((list) => list.title)).toEqual(['To do', 'In progress', 'Done']);
    expect(board.lists.map((list) => list.isDoneList)).toEqual([false, false, true]);
    expect(board.lists[0].cards.map((card) => card.title)).toEqual([
      'Write launch post',
      'Design hero image',
      'Old draft',
    ]);
    expect(board.lists[1].cards.map((card) => card.title)).toEqual([
      'Build landing page',
      'Fix footer link',
    ]);
    expect(board.lists[2].cards.map((card) => card.title)).toEqual(['Pick launch date']);

    const post = board.lists[0].cards[0];
    expect(post.id).toBe('trello-card-card-1');
    expect(post.description).toBe(
      '# Heading\n\nSome **bold** text and old text.\n\n- item one\n- item two',
    );
    expect(post.startDate).toBe('2026-12-15');
    expect(post.dueDate).toBe('2026-12-20');
    expect(post.dueDone).toBe(false);
    expect(post.labels).toEqual(['trello-label-lbl-green', 'trello-label-lbl-blue']);
    expect(post.members).toEqual(['member-mira', 'trello-member-mem-3']);
    expect(post.cover).toEqual({ type: 'color', value: '#E0653E' });
    expect(post.attachments).toHaveLength(1);
    expect(post.attachments[0]).toMatchObject({
      id: 'trello-attachment-att-1',
      name: 'Launch brief',
      url: 'https://example.com/brief',
      dataUrl: 'https://example.com/brief',
      mime: 'text/plain',
      size: 0,
    });
    expect(post.checklists).toHaveLength(1);
    expect(post.checklists[0]).toMatchObject({
      id: 'trello-checklist-chk-1',
      title: 'Launch checklist',
    });
    expect(post.checklists[0].items.map((item) => [item.text, item.done])).toEqual([
      ['Draft copy', true],
      ['Get review', false],
    ]);
    expect(post.comments.map((comment) => [comment.author, comment.text])).toEqual([
      ['Mira Chen', 'Looks good to me!'],
      ['Sam Patel', 'I will review today.'],
    ]);
    expect(post.comments[0].createdAt).toBe('2026-12-10T12:00:00.000Z');
    expect(post.comments[0].reactions).toEqual({});

    const hero = board.lists[0].cards[1];
    expect(hero.dueDone).toBe(true);
    expect(hero.cover).toEqual({ type: 'image', value: 'https://example.com/cover.png' });
    expect(hero.attachments.map((attachment) => attachment.name)).toEqual([
      'Hero image',
      'Brand guide',
    ]);

    const archived = board.lists[0].cards[2];
    expect(archived.archived).toBe(true);
    expect(archived.archivedAt).toBe('2026-11-20T10:00:00.000Z');

    expect(board.lists.flatMap((list) => list.cards).some((card) => card.title === 'Card in closed list')).toBe(false);
    expect(board.activity.map((entry) => entry.type)).toEqual(['board-created', 'board-imported']);
    expect(board.activity[1].message).toBe('imported this board from Trello');

    expect(stats).toEqual({
      lists: 3,
      cards: 5,
      archivedCards: 1,
      labels: 4,
      checklists: 2,
      comments: 2,
      attachments: 3,
      members: 3,
    });
    expect(notes.join(' ')).toMatch(/1 uploaded file will not be downloaded/i);
  });

  it('honours the import options', async () => {
    const result = await buildTrelloBoard(
      raw,
      {
        comments: false,
        attachments: false,
        checklists: false,
        members: false,
        archivedCards: false,
      },
      context(),
    );
    const cards = result.board.lists.flatMap((list) => list.cards);
    expect(cards.map((card) => card.title)).toEqual([
      'Write launch post',
      'Design hero image',
      'Build landing page',
      'Fix footer link',
      'Pick launch date',
    ]);
    expect(cards.every((card) => card.comments.length === 0)).toBe(true);
    expect(cards.every((card) => card.attachments.length === 0)).toBe(true);
    expect(cards.every((card) => card.checklists.length === 0)).toBe(true);
    expect(cards.every((card) => card.members.length === 0)).toBe(true);
    expect(result.board.members).toEqual([]);
    expect(result.notes.join(' ')).toMatch(/1 archived card will be skipped/i);
    expect(result.notes.join(' ')).toMatch(/Link attachments will not be imported/i);
    expect(result.notes.join(' ')).toMatch(/Comments will not be imported/i);
    expect(result.notes.join(' ')).toMatch(/Checklists will not be imported/i);
    expect(result.notes.join(' ')).toMatch(/Members will not be imported/i);
  });

  it('adds a suffix when a board with the same name exists', async () => {
    const result = await buildTrelloBoard(
      raw,
      DEFAULT_TRELLO_IMPORT_OPTIONS,
      context({ existingTitles: ['Launch roadmap'] }),
    );
    expect(result.board.title).toBe('Launch roadmap (Trello)');
  });

  it('reports progress and yields while building a 500+ card board', async () => {
    const cards = Array.from({ length: 520 }, (_, index) => ({
      id: `big-${index + 1}`,
      idList: 'list-big',
      name: `Card ${index + 1}`,
      desc: `Description ${index + 1}`,
      pos: index + 1,
    }));
    const big: TrelloBoard = {
      name: 'Big board',
      lists: [{ id: 'list-big', name: 'Backlog', pos: 1 }],
      cards,
    };
    const progress: Array<[number, number]> = [];
    const result = await buildTrelloBoard(
      big,
      DEFAULT_TRELLO_IMPORT_OPTIONS,
      context(),
      (done, total) => progress.push([done, total]),
    );
    expect(result.board.lists[0].cards).toHaveLength(520);
    expect(result.stats.cards).toBe(520);
    expect(progress[0]).toEqual([0, 520]);
    expect(progress).toContainEqual([20, 520]);
    expect(progress).toContainEqual([500, 520]);
    expect(progress[progress.length - 1]).toEqual([520, 520]);
  });

  it('adds the imported board and new members to the workspace', async () => {
    const state = createEmptyState();
    const result = await importTrelloBoard(
      state,
      raw,
      DEFAULT_TRELLO_IMPORT_OPTIONS,
      new Date('2026-12-17T10:00:00.000Z'),
    );
    expect(result.state.version).toBe(5);
    expect(result.state.boards).toHaveLength(1);
    const board = result.state.boards[0];
    expect(board.workspaceId).toBe(state.activeWorkspaceId);
    expect(board.importedFrom).toBe('trello');
    expect(board.permissions.roles['trello-member-mem-2']).toBe('member');
    const workspace = result.state.workspaces[0];
    expect(workspace.members.map((member) => member.name)).toEqual([
      'You',
      'Mira Chen',
      'Sam Patel',
      'New Person',
    ]);
    expect(workspace.members.find((member) => member.name === 'Sam Patel')?.role).toBe('Member');
  });
});

describe('Trello state migration', () => {
  const base = createEmptyState();
  const legacyBoard = {
    id: 'b1',
    workspaceId: base.activeWorkspaceId,
    title: 'Legacy',
    description: '',
    visibility: 'workspace',
    background: 'sunset',
    starred: false,
    labels: [],
    members: [],
    permissions: { roles: {} },
    customFields: [],
    cardTemplates: [],
    savedFilters: [],
    automation: { rules: [], log: [], scheduled: {}, fired: {} },
    lists: [
      {
        id: 'l1',
        title: 'To do',
        description: '',
        wipLimit: null,
        collapsed: false,
        isDoneList: false,
        sort: null,
        cards: [
          {
            id: 'c1',
            title: 'Card',
            description: '',
            labels: [],
            members: [],
            startDate: null,
            dueDate: null,
            dueDone: false,
            priority: 'none',
            customFields: {},
            recurrence: { frequency: 'none', endDate: null },
            links: [],
            parentId: null,
            subtaskDone: false,
            votes: [],
            watchers: [],
            time: { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
            checklists: [],
            comments: [],
            attachments: [
              {
                id: 'a1',
                name: 'File',
                mime: 'text/plain',
                size: 3,
                dataUrl: 'data:text/plain;base64,aGk=',
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            cover: null,
            activity: [],
            history: [],
            archived: false,
            archivedAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        archived: false,
        archivedAt: null,
      },
    ],
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };

  it('migrates version 4 boards to version 5 with importedFrom null', () => {
    const rawV4 = {
      ...base,
      version: 4,
      boards: [legacyBoard],
      settings: { displayName: 'You' },
    };
    const migrated = migrateState(rawV4);
    expect(migrated?.version).toBe(5);
    expect(migrated?.boards[0].importedFrom).toBeNull();
    expect(migrated?.boards[0].lists[0].cards[0].attachments[0].url).toBeUndefined();
  });

  it('keeps the Trello marker and link attachment URLs in version 5 data', () => {
    const rawV5 = {
      ...base,
      version: 5,
      boards: [
        {
          ...legacyBoard,
          importedFrom: 'trello',
          lists: [
            {
              ...legacyBoard.lists[0],
              cards: [
                {
                  ...legacyBoard.lists[0].cards[0],
                  attachments: [
                    {
                      id: 'a2',
                      name: 'Link',
                      mime: 'text/uri-list',
                      size: 0,
                      dataUrl: 'https://example.com/brief',
                      url: 'https://example.com/brief',
                      createdAt: '2026-01-01T00:00:00.000Z',
                    },
                    {
                      id: 'a3',
                      name: 'Bad link',
                      mime: 'text/uri-list',
                      size: 0,
                      dataUrl: 'https://example.com/safe',
                      url: 'javascript:alert(1)',
                      createdAt: '2026-01-01T00:00:00.000Z',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
      settings: { displayName: 'You' },
    };
    const migrated = migrateState(rawV5);
    expect(migrated?.version).toBe(5);
    expect(migrated?.boards[0].importedFrom).toBe('trello');
    const attachments = migrated!.boards[0].lists[0].cards[0].attachments;
    expect(attachments[0].url).toBe('https://example.com/brief');
    expect(attachments[1].url).toBeUndefined();
    expect(attachments[1].dataUrl).toBe('https://example.com/safe');
  });

  it('drops unknown import markers', () => {
    const rawV5 = {
      ...base,
      version: 5,
      boards: [{ ...legacyBoard, importedFrom: 'other' }],
      settings: { displayName: 'You' },
    };
    const migrated = migrateState(rawV5);
    expect(migrated?.boards[0].importedFrom).toBeNull();
  });
});
