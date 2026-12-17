import type {
  ActivityEntry,
  BackgroundId,
  Board,
  BoardAutomation,
  BoardList,
  BoardPermissions,
  Card,
  CardComment,
  CardCover,
  CardLink,
  CardTemplate,
  CardVersion,
  Checklist,
  ChecklistItem,
  CustomField,
  CustomFieldValue,
  KandoState,
  LabelDef,
  Member,
  Priority,
  Recurrence,
  SavedFilter,
  TimeTracking,
  Workspace,
  WorkspaceMember,
} from '../types';
import { shiftISODate } from './date';
import { defaultLabels, makeInitials } from './labels';

interface SampleCardInput {
  id: string;
  title: string;
  description: string;
  labels: string[];
  members?: string[];
  dueOffset: number | null;
  startOffset?: number | null;
  dueDone?: boolean;
  steps?: Array<[string, boolean]>;
  comments?: Array<[string, string, number]>;
  cover?: CardCover | null;
  priority?: Priority;
  customFields?: Record<string, CustomFieldValue>;
  recurrence?: Recurrence;
  links?: CardLink[];
  parentId?: string | null;
  subtaskDone?: boolean;
  votes?: string[];
  watchers?: string[];
  time?: TimeTracking;
  completedDaysAgo?: number;
  completedBy?: string;
  history?: CardVersion[];
}

function hoursAgo(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
}

function daysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

function makeMember(id: string, name: string, color: string): Member {
  return { id, name, color, initials: makeInitials(name) };
}

function makeCard(now: Date, input: SampleCardInput, createdDaysAgo: number): Card {
  const createdAt = daysAgo(now, createdDaysAgo);
  const checklistItems: ChecklistItem[] = (input.steps ?? []).map(([text, done], index) => ({
    id: `${input.id}-step-${index + 1}`,
    text,
    done,
  }));
  const checklists: Checklist[] = checklistItems.length
    ? [{ id: `${input.id}-checklist-1`, title: 'Checklist', items: checklistItems }]
    : [];
  const comments: CardComment[] = (input.comments ?? []).map(([author, text, hours], index) => {
    const reactions: Record<string, string[]> = index === 0 ? { '👍': ['You'] } : {};
    return {
      id: `${input.id}-note-${index + 1}`,
      author,
      text,
      createdAt: hoursAgo(now, hours),
      editedAt: null,
      reactions,
    };
  });
  const dueDate = input.dueOffset === null ? null : shiftISODate(now, input.dueOffset);
  const startDate =
    input.startOffset === undefined || input.startOffset === null
      ? null
      : shiftISODate(now, input.startOffset);
  const activity: ActivityEntry[] = [
    {
      id: `${input.id}-activity-1`,
      type: 'created',
      message: 'created this card',
      author: 'You',
      createdAt,
    },
  ];
  if (dueDate) {
    activity.push({
      id: `${input.id}-activity-2`,
      type: 'dates',
      message: `set the due date to ${dueDate}`,
      author: 'You',
      createdAt: hoursAgo(now, createdDaysAgo * 24 - 2),
    });
  }
  if (input.completedDaysAgo !== undefined) {
    activity.push({
      id: `${input.id}-activity-completed`,
      type: 'completed',
      message: 'completed this card in “Done”',
      author: input.completedBy ?? 'You',
      createdAt: hoursAgo(now, input.completedDaysAgo * 24),
    });
  }
  if ((input.comments ?? []).length > 0) {
    const [, , hours] = (input.comments ?? [])[0];
    activity.push({
      id: `${input.id}-activity-comment`,
      type: 'comment',
      message: 'commented',
      author: (input.comments ?? [])[0][0],
      createdAt: hoursAgo(now, hours),
    });
  }
  return {
    id: input.id,
    title: input.title,
    description: input.description,
    labels: input.labels,
    members: input.members ?? [],
    startDate,
    dueDate,
    dueDone: input.dueDone ?? false,
    priority: input.priority ?? 'none',
    customFields: input.customFields ?? {},
    recurrence: input.recurrence ?? { frequency: 'none', endDate: null },
    links: input.links ?? [],
    parentId: input.parentId ?? null,
    subtaskDone: input.subtaskDone ?? false,
    votes: input.votes ?? [],
    watchers: input.watchers ?? [],
    time: input.time ?? { estimateMinutes: null, trackedMinutes: 0, timerStartedAt: null },
    checklists,
    comments,
    attachments: [],
    cover: input.cover ?? null,
    activity,
    history: input.history ?? [],
    archived: false,
    archivedAt: null,
    createdAt,
    updatedAt: hoursAgo(now, 2),
  };
}

function makeList(
  id: string,
  title: string,
  cards: Card[],
  options: {
    description?: string;
    wipLimit?: number | null;
    isDoneList?: boolean;
    color?: string | null;
  } = {},
): BoardList {
  return {
    id,
    title,
    description: options.description ?? '',
    wipLimit: options.wipLimit ?? null,
    color: options.color ?? null,
    collapsed: false,
    isDoneList: options.isDoneList ?? false,
    sort: null,
    cards,
    archived: false,
    archivedAt: null,
  };
}

function makeBoard(
  now: Date,
  input: {
    id: string;
    workspaceId: string;
    collectionId: string | null;
    title: string;
    description: string;
    background: BackgroundId;
    starred: boolean;
    labels: LabelDef[];
    members: Member[];
    permissions: BoardPermissions;
    customFields?: CustomField[];
    cardTemplates?: CardTemplate[];
    savedFilters?: SavedFilter[];
    automation?: BoardAutomation;
    lists: BoardList[];
    createdDaysAgo: number;
    updatedHoursAgo: number;
  },
): Board {
  const createdAt = daysAgo(now, input.createdDaysAgo);
  return {
    id: input.id,
    workspaceId: input.workspaceId,
    collectionId: input.collectionId,
    title: input.title,
    description: input.description,
    visibility: 'workspace',
    background: input.background,
    starred: input.starred,
    labels: input.labels,
    members: input.members,
    permissions: input.permissions,
    customFields: input.customFields ?? [],
    cardTemplates: input.cardTemplates ?? [],
    savedFilters: input.savedFilters ?? [],
    automation: input.automation ?? { rules: [], log: [], scheduled: {}, fired: {} },
    importedFrom: null,
    activity: [
      {
        id: `${input.id}-board-activity-1`,
        type: 'board-created',
        message: 'created this board',
        author: 'You',
        createdAt,
      },
    ],
    lists: input.lists,
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt,
    updatedAt: hoursAgo(now, input.updatedHoursAgo),
  };
}

/**
 * A friendly first-run workspace. Dates are relative to `now` so the sample
 * always shows a realistic mix of overdue, today, and upcoming cards.
 */
export function createSampleWorkspace(now: Date = new Date()): KandoState {
  const you = makeMember('member-you', 'You', '#2F6B55');
  const mira = makeMember('member-mira', 'Mira', '#C55A83');
  const sam = makeMember('member-sam', 'Sam', '#4A86C2');
  const riley = makeMember('member-riley', 'Riley', '#1F8D97');
  const workspaceId = 'workspace-default';
  const workspaceMembers: WorkspaceMember[] = [
    { ...you, email: 'you@example.com', role: 'Admin' },
    { ...mira, email: 'mira@example.com', role: 'Member' },
    { ...sam, email: 'sam@example.com', role: 'Member' },
    { ...riley, email: 'riley@example.com', role: 'Observer' },
  ];
  const launchFields: CustomField[] = [
    { id: 'field-effort', name: 'Effort', type: 'number', options: [] },
    { id: 'field-channel', name: 'Channel', type: 'dropdown', options: ['Blog', 'Email', 'Social'] },
    { id: 'field-review', name: 'Ready for review', type: 'checkbox', options: [] },
  ];
  const launchTemplate: CardTemplate = {
    id: 'template-launch-card',
    name: 'Launch checklist',
    title: 'Launch checklist',
    description: 'A reusable launch card.\n\n- Confirm the owner\n- Check the dates\n- Share the update',
    labels: ['coral', 'amber'],
    priority: 'high',
    checklists: [
      { title: 'Before launch', items: ['Confirm the owner', 'Check the dates', 'Share the update'] },
    ],
    customFields: { 'field-effort': 3, 'field-channel': 'Email' },
    createdAt: daysAgo(now, 4),
  };
  const launchSavedFilter: SavedFilter = {
    id: 'filter-high-priority',
    name: 'High priority',
    filters: { labels: [], members: [], due: 'any', text: '', priority: 'high', custom: {} },
    createdAt: daysAgo(now, 3),
  };

  const launchAutomation: BoardAutomation = {
    rules: [
      {
        id: 'rule-sample-urgent',
        name: 'Label Rose: set priority High',
        enabled: true,
        trigger: { type: 'label_added', labelId: 'rose' },
        conditions: [{ id: 'cond-sample-urgent', type: 'priority_is', priority: 'low' }],
        match: 'all',
        actions: [{ id: 'action-sample-urgent', type: 'set_priority', priority: 'high' }],
        createdAt: daysAgo(now, 12),
        updatedAt: daysAgo(now, 12),
      },
      {
        id: 'rule-sample-due-soon',
        name: 'Due in 2 days: add label Amber',
        enabled: true,
        trigger: { type: 'due_reached', mode: 'within', days: 2 },
        conditions: [{ id: 'cond-sample-due', type: 'not_has_label', labelId: 'amber' }],
        match: 'all',
        actions: [{ id: 'action-sample-due', type: 'add_label', labelId: 'amber' }],
        createdAt: daysAgo(now, 9),
        updatedAt: daysAgo(now, 9),
      },
      {
        id: 'rule-sample-ready-comment',
        name: 'Moved to Ready to ship: add comment',
        enabled: true,
        trigger: { type: 'card_moved_to_list', listId: 'list-launch-ready' },
        conditions: [],
        match: 'all',
        actions: [
          {
            id: 'action-sample-ready-comment',
            type: 'add_comment',
            text: 'Ready to ship — check the launch checklist before hand-off.',
          },
        ],
        createdAt: daysAgo(now, 14),
        updatedAt: daysAgo(now, 14),
      },
      {
        id: 'rule-sample-scheduled',
        name: 'Daily review reminder',
        enabled: false,
        trigger: { type: 'scheduled', time: '09:00' },
        conditions: [{ id: 'cond-sample-reminder', type: 'has_incomplete_checklist' }],
        match: 'all',
        actions: [
          {
            id: 'action-sample-reminder',
            type: 'add_comment',
            text: 'Daily check: is this card still on track?',
          },
        ],
        createdAt: daysAgo(now, 7),
        updatedAt: daysAgo(now, 7),
      },
    ],
    log: [
      {
        id: 'run-sample-1',
        at: hoursAgo(now, 3),
        ruleId: 'rule-sample-due-soon',
        ruleName: 'Due in 2 days: add label Amber',
        cardId: 'card-beta-roundup',
        cardTitle: 'Beta feedback round-up',
        trigger: 'the due date is within 2 days',
        actions: ['Added label “Amber”'],
        status: 'ok',
      },
      {
        id: 'run-sample-2',
        at: hoursAgo(now, 28),
        ruleId: 'rule-sample-urgent',
        ruleName: 'Label Rose: set priority High',
        cardId: 'card-beta-roundup',
        cardTitle: 'Beta feedback round-up',
        trigger: 'label “Rose” is added',
        actions: ['Set priority to High'],
        status: 'ok',
      },
      {
        id: 'run-sample-3',
        at: daysAgo(now, 5),
        ruleId: 'rule-sample-ready-comment',
        ruleName: 'Moved to Ready to ship: add comment',
        cardId: 'card-beta-roundup',
        cardTitle: 'Beta feedback round-up',
        trigger: 'a card moves to “Ready to ship”',
        actions: ['Added a comment'],
        status: 'ok',
      },
    ],
    scheduled: {},
    fired: {},
  };
  const launchDoneCards = [
    makeCard(
      now,
      {
        id: 'card-launch-retro',
        title: 'Run launch retro',
        description: 'Gather the team for 45 minutes. Collect what worked, what slowed us down, and one change for next time.',
        labels: ['fern'],
        members: ['member-mira'],
        dueOffset: null,
        priority: 'medium',
        completedDaysAgo: 9,
        completedBy: 'Mira',
        steps: [
          ['Book the retro room', true],
          ['Collect notes from each owner', true],
          ['Share three follow-ups', true],
        ],
        comments: [['Mira', 'Notes are in the shared doc. The calm launch checklist was the favourite.', 9 * 24]],
      },
      32,
    ),
    makeCard(
      now,
      {
        id: 'card-launch-guide',
        title: 'Publish getting-started guide',
        description: 'A short guide with three example boards and the first five shortcuts.',
        labels: ['sky'],
        members: ['member-mira'],
        dueOffset: null,
        priority: 'medium',
        completedDaysAgo: 4,
        completedBy: 'Mira',
        steps: [['Write the outline', true], ['Add screenshots', true]],
        comments: [],
      },
      21,
    ),
    makeCard(
      now,
      {
        id: 'card-launch-pricing-proof',
        title: 'Proof the pricing calculator',
        description: 'Check monthly and yearly totals with Mira and Sam before the page goes live.',
        labels: ['amber'],
        members: ['member-riley'],
        dueOffset: null,
        priority: 'low',
        completedDaysAgo: 2,
        completedBy: 'Riley',
        steps: [['Test monthly totals', true], ['Test yearly totals', true]],
        comments: [],
      },
      16,
    ),
  ];

  const launch = makeBoard(now, {
    id: 'board-product-launch',
    workspaceId,
    collectionId: 'collection-product',
    title: 'Product launch',
    description: 'Everything we need for the autumn release, from first draft to launch day.',
    background: 'aurora',
    starred: true,
    labels: defaultLabels(),
    members: [you, mira, riley],
    permissions: {
      roles: { 'member-you': 'admin', 'member-mira': 'member', 'member-riley': 'observer' },
    },
    customFields: launchFields,
    cardTemplates: [launchTemplate],
    savedFilters: [launchSavedFilter],
    automation: launchAutomation,
    createdDaysAgo: 18,
    updatedHoursAgo: 2,
    lists: [
      makeList('list-launch-backlog', 'Backlog', [
        makeCard(
          now,
          {
            id: 'card-pricing-page',
            title: 'Refresh the pricing page',
            description:
              'Rewrite the plan comparison, add the new team tier, and check every FAQ link before launch.\n\n- Audit the **current plan copy**\n- Draft the new tier blurb\n- Get sign-off from Teck',
            labels: ['sky', 'amber'],
            members: ['member-mira'],
            dueOffset: 5,
            priority: 'high',
            customFields: { 'field-effort': 5, 'field-channel': 'Blog' },
            steps: [
              ['Audit the current plan copy', true],
              ['Draft the new tier blurb', true],
              ['Get sign-off from Teck', false],
            ],
            comments: [
              [
                'You',
                'I tightened the headline. Can someone check the annual pricing math?',
                5,
              ],
              ['You', 'Numbers look right now. Just needs one last proofread.', 2],
            ],
          },
          14,
        ),
        makeCard(
          now,
          {
            id: 'card-interview-guide',
            title: 'Draft customer interview guide',
            description:
              'Six open questions for the beta group. Keep it to 30 minutes and leave room for tangents.',
            labels: ['iris'],
            dueOffset: 9,
            steps: [
              ['Pick six questions', true],
              ['Send the scheduling note', false],
            ],
            comments: [],
          },
          12,
        ),
      ], { description: 'Ideas and next-up work for the launch.', color: '#D99A1C' }),
      makeList('list-launch-progress', 'In progress', [
        makeCard(
          now,
          {
            id: 'card-onboarding-checklist',
            title: 'Design the onboarding checklist',
            description:
              'A first-week path for new workspace owners: invite the team, create a board, and set a due date.\n\n> Small steps make a calm start.',
            labels: ['coral', 'amber'],
            members: ['member-you'],
            dueOffset: 2,
            startOffset: -2,
            priority: 'urgent',
            customFields: { 'field-effort': 8, 'field-channel': 'Email', 'field-review': true },
            votes: ['member-you'],
            watchers: ['member-you'],
            time: { estimateMinutes: 120, trackedMinutes: 45, timerStartedAt: null },
            steps: [
              ['Map the happy path', true],
              ['Sketch the empty states', true],
              ['Write the in-product tips', false],
              ['Review with support', false],
            ],
            comments: [
              [
                'You',
                'Dropped the empty-state sketches in the brief. The first-run moment feels much calmer now.',
                26,
              ],
              ['You', 'Love it. Let us keep the first tip to one sentence.', 4],
            ],
            cover: { type: 'gradient', value: 'linear-gradient(120deg, #F7C6A3 0%, #EC876C 52%, #A84E73 100%)' },
          },
          11,
        ),
        makeCard(
          now,
          {
            id: 'card-launch-email',
            title: 'Finalise launch-day email',
            description:
              'Short, warm, and clear. One primary button. We still need the final subject line and a plain-text version.',
            labels: ['coral', 'rose'],
            members: ['member-you'],
            dueOffset: -1,
            priority: 'high',
            links: [{ id: 'link-launch-email', type: 'blocked_by', cardId: 'card-release-notes' }],
            steps: [
              ['Write subject line options', true],
              ['Pick a favourite', false],
              ['Load the plain-text version', false],
            ],
            comments: [
              [
                'You',
                "Subject line shortlist is ready. 'Make room for the work that matters' is in front.",
                20,
              ],
            ],
          },
          8,
        ),
        makeCard(
          now,
          {
            id: 'card-release-notes',
            title: 'Write release notes for v2.4',
            description:
              'Cover board covers, the new card activity feed, and faster search. Add one screenshot per highlight.',
            labels: ['fern'],
            dueOffset: 3,
            priority: 'medium',
            links: [{ id: 'link-release-notes', type: 'blocking', cardId: 'card-launch-email' }],
            steps: [
              ['List the highlights', true],
              ['Capture screenshots', false],
              ['Publish to the help centre', false],
            ],
            comments: [
              ['You', 'Search feels much faster now. Worth calling out in the first paragraph.', 7],
            ],
          },
          6,
        ),
        makeCard(
          now,
          {
            id: 'card-onboarding-subtask-1',
            title: 'Sketch the empty states',
            description: 'Two calm empty states for the first-run checklist.',
            labels: ['coral'],
            members: ['member-you'],
            dueOffset: 1,
            parentId: 'card-onboarding-checklist',
            subtaskDone: true,
            steps: [],
            comments: [],
          },
          4,
        ),
        makeCard(
          now,
          {
            id: 'card-onboarding-subtask-2',
            title: 'Write the in-product tips',
            description: 'One sentence per tip, friendly and short.',
            labels: ['coral'],
            members: ['member-you'],
            dueOffset: 2,
            parentId: 'card-onboarding-checklist',
            subtaskDone: false,
            steps: [],
            comments: [],
          },
          3,
        ),
      ], { description: 'Work that is actively moving this week.', wipLimit: 4, color: '#4A86C2' }),
      makeList('list-launch-ready', 'Ready to ship', [
        makeCard(
          now,
          {
            id: 'card-beta-roundup',
            title: 'Beta feedback round-up',
            description:
              'Pull the five most useful notes from the beta survey and tag each one with a next step.',
            labels: ['teal'],
            members: ['member-you'],
            dueOffset: 1,
            priority: 'low',
            steps: [
              ['Read all 24 responses', true],
              ['Tag the recurring themes', true],
              ['Share a one-page summary', true],
            ],
            comments: [
              ['You', 'Theme one: people want fewer clicks when adding a card.', 30],
            ],
          },
          10,
        ),
        makeCard(
          now,
          {
            id: 'card-press-kit',
            title: 'Press kit illustrations',
            description:
              'Three simple, ownable illustrations: capture, plan, and ship. Warm ink lines on paper.',
            labels: ['rose'],
            dueOffset: null,
            steps: [],
            comments: [],
          },
          9,
        ),
      ], { color: '#2F8061' }),
      makeList('list-launch-done', 'Done', launchDoneCards, { isDoneList: true, color: '#7462C9' }),
    ],
  });

  const onboardingCard = launch.lists
    .flatMap((list) => list.cards)
    .find((card) => card.id === 'card-onboarding-checklist');
  if (onboardingCard) {
    onboardingCard.history = [
      {
        id: 'version-onboarding-1',
        title: 'Write an onboarding checklist',
        description: 'A simple list of first steps for new workspace owners.',
        savedAt: daysAgo(now, 6),
        author: 'You',
      },
      {
        id: 'version-onboarding-2',
        title: 'Draft the onboarding checklist',
        description:
          'A first-week path for new workspace owners: invite the team, create a board, and set a due date.',
        savedAt: daysAgo(now, 3),
        author: 'Mira',
      },
    ];
  }

  const studio = makeBoard(now, {
    id: 'board-studio-ops',
    workspaceId,
    collectionId: 'collection-studio',
    title: 'Studio ops',
    description:
      'The quiet engine room: schedules, invoices, and the small things that keep the studio humming.',
    background: 'tide',
    starred: false,
    labels: defaultLabels(),
    members: [you, sam],
    permissions: { roles: { 'member-you': 'admin', 'member-sam': 'member' } },
    createdDaysAgo: 34,
    updatedHoursAgo: 21,
    lists: [
      makeList('list-studio-week', 'This week', [
        makeCard(
          now,
          {
            id: 'card-studio-shoot',
            title: 'Book the studio for the October shoot',
            description:
              'Check lighting availability first, then confirm the two-day hold with the photographer.',
            labels: ['amber', 'fern'],
            members: ['member-sam'],
            dueOffset: 4,
            steps: [
              ['Shortlist three dates', true],
              ['Confirm the lighting rig', false],
              ['Send the deposit', false],
            ],
            comments: [
              ['You', 'The 14th to 16th works best for everyone on the crew.', 21],
            ],
          },
          15,
        ),
        makeCard(
          now,
          {
            id: 'card-studio-invoices',
            title: 'Send invoices for September',
            description: 'Three project invoices and the retainer. Add a friendly reminder to the footer.',
            labels: ['sky'],
            members: ['member-you'],
            dueOffset: 1,
            priority: 'medium',
            recurrence: { frequency: 'monthly', endDate: null },
            steps: [['Check the hours log', true]],
            comments: [],
          },
          5,
        ),
      ]),
      makeList('list-studio-waiting', 'Waiting on', [
        makeCard(
          now,
          {
            id: 'card-studio-licences',
            title: 'Renew software licences',
            description:
              'The design suite renews at the end of the month. Confirm the seat count before approving.',
            labels: ['iris'],
            dueOffset: 7,
            steps: [
              ['Confirm the seat count', true],
              ['Approve the renewal', false],
            ],
            comments: [['You', 'We can drop two seats now that the contract team wrapped up.', 32]],
          },
          13,
        ),
      ]),
      makeList('list-studio-done', 'Done', [
        makeCard(
          now,
          {
            id: 'card-studio-handover',
            title: 'Update the project handover template',
            description: 'Add the new archive checklist and a short note on where final files live.',
            labels: ['fern'],
            dueOffset: -3,
            dueDone: true,
            steps: [
              ['Collect feedback from the last project', true],
              ['Rewrite the archive checklist', true],
              ['Share the new template', true],
            ],
            comments: [['You', 'Template is in the shared drive and linked from the studio wiki.', 48]],
            completedDaysAgo: 15,
            completedBy: 'You',
          },
          20,
        ),
      ], { isDoneList: true }),
    ],
  });

  const reading = makeBoard(now, {
    id: 'board-reading-shelf',
    workspaceId,
    collectionId: 'collection-personal',
    title: 'Reading shelf',
    description: 'Books worth slowing down for. A small, living shelf of ideas to come back to.',
    background: 'grove',
    starred: false,
    labels: defaultLabels(),
    members: [you],
    permissions: { roles: { 'member-you': 'admin' } },
    createdDaysAgo: 52,
    updatedHoursAgo: 72,
    lists: [
      makeList('list-shelf-next', 'To read', [
        makeCard(
          now,
          {
            id: 'card-pattern-language',
            title: 'A Pattern Language',
            description:
              'Christopher Alexander. Read one pattern each morning and note the ones that show up in our own work.',
            labels: ['amber'],
            dueOffset: null,
            steps: [],
            comments: [],
          },
          40,
        ),
        makeCard(
          now,
          {
            id: 'card-bird-by-bird',
            title: 'Bird by Bird',
            description: 'Anne Lamott. A gentle reminder that small, steady pieces add up.',
            labels: ['rose'],
            dueOffset: null,
            steps: [['Find the second-hand copy', false]],
            comments: [],
          },
          38,
        ),
      ]),
      makeList('list-shelf-reading', 'Reading now', [
        makeCard(
          now,
          {
            id: 'card-thinking-systems',
            title: 'Thinking in Systems',
            description:
              'Donella Meadows. Keep a one-page map of the feedback loops in chapter three.',
            labels: ['teal'],
            members: ['member-you'],
            dueOffset: 6,
            steps: [
              ['Read chapters 1–2', true],
              ['Sketch the stock-and-flow diagram', false],
            ],
            comments: [['You', 'The bathtub example is sticking with me.', 68]],
          },
          25,
        ),
      ]),
      makeList('list-shelf-finished', 'Finished', [
        makeCard(
          now,
          {
            id: 'card-creative-act',
            title: 'The Creative Act',
            description:
              'Rick Rubin. Short chapters, best read slowly. The notes on paying attention stayed with me.',
            labels: ['lime'],
            dueOffset: null,
            steps: [
              ['Read the first half', true],
              ['Mark favourite passages', true],
              ['Write a short summary', true],
            ],
            comments: [['You', 'Worth revisiting the chapter on seeds every few months.', 110]],
            completedDaysAgo: 11,
            completedBy: 'You',
          },
          45,
        ),
      ], { isDoneList: true }),
    ],
  });

  const workspace: Workspace = {
    id: workspaceId,
    name: 'My workspace',
    description: 'A calm home for the launch, the studio, and a small reading shelf.',
    defaultBackground: 'sunset',
    members: workspaceMembers,
    collections: [
      { id: 'collection-product', name: 'Product', boardIds: ['board-product-launch'] },
      { id: 'collection-studio', name: 'Studio', boardIds: ['board-studio-ops'] },
      { id: 'collection-personal', name: 'Personal', boardIds: ['board-reading-shelf'] },
    ],
    archived: false,
    archivedAt: null,
    createdAt: daysAgo(now, 60),
    updatedAt: now.toISOString(),
  };

  return {
    version: 5,
    workspaces: [workspace],
    activeWorkspaceId: workspaceId,
    recentBoardIds: [],
    boards: [launch, studio, reading],
    settings: {
      displayName: 'You',
      appearance: { theme: 'light', density: 'comfortable' },
      viewAsMemberId: null,
    },
    updatedAt: now.toISOString(),
  };
}
