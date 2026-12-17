import type {
  ActivityEntry,
  BackgroundId,
  Board,
  BoardList,
  Card,
  CardComment,
  CardCover,
  Checklist,
  ChecklistItem,
  KandoState,
  LabelDef,
  Member,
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
  return {
    id: input.id,
    title: input.title,
    description: input.description,
    labels: input.labels,
    members: input.members ?? [],
    startDate,
    dueDate,
    dueDone: input.dueDone ?? false,
    checklists,
    comments,
    attachments: [],
    cover: input.cover ?? null,
    activity,
    archived: false,
    archivedAt: null,
    createdAt,
    updatedAt: hoursAgo(now, 2),
  };
}

function makeList(id: string, title: string, cards: Card[]): BoardList {
  return { id, title, cards, archived: false, archivedAt: null };
}

function makeBoard(
  now: Date,
  input: {
    id: string;
    title: string;
    description: string;
    background: BackgroundId;
    starred: boolean;
    labels: LabelDef[];
    members: Member[];
    lists: BoardList[];
    createdDaysAgo: number;
    updatedHoursAgo: number;
  },
): Board {
  return {
    id: input.id,
    title: input.title,
    description: input.description,
    background: input.background,
    starred: input.starred,
    labels: input.labels,
    members: input.members,
    lists: input.lists,
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt: daysAgo(now, input.createdDaysAgo),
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

  const launch = makeBoard(now, {
    id: 'board-product-launch',
    title: 'Product launch',
    description: 'Everything we need for the autumn release, from first draft to launch day.',
    background: 'sunset',
    starred: true,
    labels: defaultLabels(),
    members: [you, mira],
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
      ]),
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
      ]),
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
      ]),
    ],
  });

  const studio = makeBoard(now, {
    id: 'board-studio-ops',
    title: 'Studio ops',
    description:
      'The quiet engine room: schedules, invoices, and the small things that keep the studio humming.',
    background: 'tide',
    starred: false,
    labels: defaultLabels(),
    members: [you, sam],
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
          },
          16,
        ),
      ]),
    ],
  });

  const reading = makeBoard(now, {
    id: 'board-reading-shelf',
    title: 'Reading shelf',
    description: 'Books worth slowing down for. A small, living shelf of ideas to come back to.',
    background: 'grove',
    starred: false,
    labels: defaultLabels(),
    members: [you],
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
          },
          45,
        ),
      ]),
    ],
  });

  return {
    version: 2,
    boards: [launch, studio, reading],
    settings: {
      displayName: 'You',
      appearance: { theme: 'light', density: 'comfortable' },
    },
    updatedAt: now.toISOString(),
  };
}
