import type { BackgroundId, Board, BoardList, Card, Checklist, Member } from '../types';
import { shiftISODate } from './date';
import { makeId } from './ids';
import { defaultLabels, makeInitials } from './labels';

interface TemplateCard {
  title: string;
  description?: string;
  labels?: string[];
  dueOffset?: number | null;
  startOffset?: number | null;
  steps?: string[];
  assignMe?: boolean;
}

interface TemplateList {
  title: string;
  cards: TemplateCard[];
}

export interface BoardTemplate {
  id: string;
  name: string;
  tagline: string;
  description: string;
  background: BackgroundId;
  lists: TemplateList[];
}

export const TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'kanban',
    name: 'Kanban',
    tagline: 'A calm flow from idea to done',
    description: 'Backlog, To do, In progress, and Done. A simple starting point for any project.',
    background: 'grove',
    lists: [
      {
        title: 'Backlog',
        cards: [
          {
            title: 'Collect ideas for the next release',
            description: 'Add every idea here first. **Sort later.**',
            labels: ['sky'],
            dueOffset: 9,
          },
          {
            title: 'Review old notes and links',
            description: 'A quick tidy-up of the ideas list.',
            labels: ['iris'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'To do',
        cards: [
          {
            title: 'Write the project brief',
            description: '## Goal\n- One clear outcome\n- Three success measures\n- A short list of risks',
            labels: ['amber'],
            dueOffset: 2,
            startOffset: 0,
            steps: ['Draft the goal', 'Add success measures', 'Share for review'],
            assignMe: true,
          },
          {
            title: 'Pick a launch date',
            labels: ['coral'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Sketch the first screen',
            description: 'Keep it simple. Use `paper` and `ink` colours.',
            labels: ['teal'],
            dueOffset: 1,
            steps: ['Rough layout', 'Add real copy', 'Test on phone'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Done',
        cards: [
          {
            title: 'Set up the workspace',
            description: 'Create the board and invite the team.',
            labels: ['fern'],
            dueOffset: -2,
            steps: ['Create board', 'Add first list'],
          },
        ],
      },
    ],
  },
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Plan two weeks of focused work',
    description: 'Sprint backlog, In progress, Review, and Done, with a few realistic tasks.',
    background: 'iris',
    lists: [
      {
        title: 'Sprint backlog',
        cards: [
          {
            title: 'Add keyboard shortcuts to the editor',
            description: 'Support **bold**, *italic*, and a quick save key.',
            labels: ['sky'],
            dueOffset: 6,
            steps: ['List shortcuts', 'Implement', 'Write help text'],
          },
          {
            title: 'Fix slow search on large boards',
            description: 'Search should feel instant with 500 cards.',
            labels: ['amber'],
            dueOffset: 8,
            assignMe: true,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Build the new onboarding flow',
            description: 'Three short steps. One clear call to action.',
            labels: ['coral'],
            dueOffset: 2,
            startOffset: -1,
            steps: ['Welcome step', 'Pick a template', 'First card'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Review',
        cards: [
          {
            title: 'Review the settings page copy',
            description: 'Check tone and remove extra words.',
            labels: ['iris'],
            dueOffset: 1,
          },
        ],
      },
      {
        title: 'Done',
        cards: [
          {
            title: 'Ship the offline cache update',
            labels: ['fern'],
            dueOffset: -1,
            steps: ['Update service worker', 'Test offline reload'],
          },
        ],
      },
    ],
  },
  {
    id: 'weekly',
    name: 'Weekly planner',
    tagline: 'Shape a steady, realistic week',
    description: 'This week, Today, Waiting on, and Done. Good for personal tasks and small teams.',
    background: 'citrus',
    lists: [
      {
        title: 'This week',
        cards: [
          {
            title: 'Plan three deep-work blocks',
            description: 'Pick the three tasks that matter most this week.',
            labels: ['amber'],
            dueOffset: 1,
            assignMe: true,
          },
          {
            title: 'Clear the inbox to zero',
            labels: ['sky'],
            dueOffset: 3,
          },
        ],
      },
      {
        title: 'Today',
        cards: [
          {
            title: 'Finish the weekly review',
            description: '1. Clear notes\n2. Pick next week’s focus\n3. Close open tabs',
            labels: ['coral'],
            dueOffset: 0,
            steps: ['Clear notes', 'Pick focus', 'Close tabs'],
            assignMe: true,
          },
          {
            title: 'Walk for 20 minutes',
            labels: ['lime'],
            dueOffset: 0,
          },
        ],
      },
      {
        title: 'Waiting on',
        cards: [
          {
            title: 'Reply from the accountant',
            description: 'Follow up on Friday if there is no answer.',
            labels: ['iris'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'Done',
        cards: [
          {
            title: 'Book the dentist',
            labels: ['fern'],
            dueOffset: -1,
          },
        ],
      },
    ],
  },
  {
    id: 'content',
    name: 'Content calendar',
    tagline: 'From idea to published, on time',
    description: 'Ideas, Drafting, Review, Scheduled, and Published. Plan posts and articles.',
    background: 'rose',
    lists: [
      {
        title: 'Ideas',
        cards: [
          {
            title: 'Five ways to plan a calmer week',
            description: 'A short list post for the blog.',
            labels: ['rose'],
            dueOffset: 10,
          },
          {
            title: 'Behind the scenes: studio tour',
            description: 'Photo story with a short caption for each shot.',
            labels: ['amber'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Drafting',
        cards: [
          {
            title: 'Newsletter: autumn release notes',
            description: 'Lead with the new calendar view. Keep it under 300 words.',
            labels: ['coral'],
            dueOffset: 2,
            startOffset: -1,
            steps: ['Outline', 'Write draft', 'Add one image'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Review',
        cards: [
          {
            title: 'Edit the customer interview post',
            description: 'Check quotes and add a link to the interview guide.',
            labels: ['sky'],
            dueOffset: 1,
          },
        ],
      },
      {
        title: 'Scheduled',
        cards: [
          {
            title: 'Social post: template gallery',
            description: 'Short video walkthrough of the six templates.',
            labels: ['teal'],
            dueOffset: 3,
          },
        ],
      },
      {
        title: 'Published',
        cards: [
          {
            title: 'Launch post: Kando 2.0',
            labels: ['fern'],
            dueOffset: -3,
          },
        ],
      },
    ],
  },
  {
    id: 'jobhunt',
    name: 'Job hunt',
    tagline: 'Keep every application moving',
    description: 'Wishlist, Applied, Interviewing, and Offer. Track roles, dates, and follow-ups.',
    background: 'tide',
    lists: [
      {
        title: 'Wishlist',
        cards: [
          {
            title: 'Product designer at a small studio',
            description: 'Find a warm intro and read the last two case studies.',
            labels: ['iris'],
            dueOffset: 5,
          },
          {
            title: 'Front-end developer, remote',
            description: 'Tailor the CV to highlight accessible interfaces.',
            labels: ['sky'],
            dueOffset: 7,
          },
        ],
      },
      {
        title: 'Applied',
        cards: [
          {
            title: 'Follow up with the hiring manager',
            description: 'Send a short note one week after applying.',
            labels: ['amber'],
            dueOffset: 1,
            steps: ['Find the right contact', 'Send a short note'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Interviewing',
        cards: [
          {
            title: 'Prepare a portfolio walkthrough',
            description: 'Three projects, five minutes each. Focus on decisions.',
            labels: ['coral'],
            dueOffset: 2,
            steps: ['Pick three projects', 'Write talking points', 'Practise aloud'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Offer',
        cards: [
          {
            title: 'Compare the two offers',
            description: 'Look at learning budget, holiday, and team size.',
            labels: ['fern'],
            dueOffset: 4,
          },
        ],
      },
    ],
  },
  {
    id: 'trip',
    name: 'Trip plan',
    tagline: 'A calm plan for the next getaway',
    description: 'Ideas, Booked, Packing, and Day-by-day. Keep bookings and lists in one place.',
    background: 'meadow',
    lists: [
      {
        title: 'Ideas',
        cards: [
          {
            title: 'Pick three places to stay',
            description: 'Check walkability and late check-in times.',
            labels: ['lime'],
            dueOffset: 6,
          },
          {
            title: 'Find one good local restaurant',
            labels: ['amber'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Booked',
        cards: [
          {
            title: 'Confirm train tickets',
            description: 'Outbound on Friday morning, return on Sunday evening.',
            labels: ['teal'],
            dueOffset: 2,
            steps: ['Outbound ticket', 'Return ticket'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Packing',
        cards: [
          {
            title: 'Pack the small bag',
            description: '- Charger\n- Rain jacket\n- Notebook\n- Passport',
            labels: ['sky'],
            dueOffset: 1,
            steps: ['Clothes', 'Toiletries', 'Documents'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Day-by-day',
        cards: [
          {
            title: 'Saturday: market and old town walk',
            description: 'Start at the market at 9am. Walk to the river after lunch.',
            labels: ['rose'],
            dueOffset: 3,
          },
        ],
      },
    ],
  },
] as const;

export function getTemplate(templateId: string): BoardTemplate | null {
  return TEMPLATES.find((template) => template.id === templateId) ?? null;
}

/** Builds a fresh board from one of the ready templates. */
export function createBoardFromTemplate(
  templateId: string,
  now: Date = new Date(),
  member?: Member | null,
): Board | null {
  const template = getTemplate(templateId);
  if (!template) return null;
  const iso = now.toISOString();
  const labels = defaultLabels();
  const me: Member = member
    ? { ...member }
    : {
        id: makeId('member'),
        name: 'You',
        color: '#2F6B55',
        initials: makeInitials('You'),
      };
  const lists: BoardList[] = template.lists.map((list) => ({
    id: makeId('list'),
    title: list.title,
    description: '',
    wipLimit: null,
    collapsed: false,
    isDoneList: list.title === 'Done',
    sort: null,
    archived: false,
    archivedAt: null,
    cards: list.cards.map((input) => {
      const checklists: Checklist[] = input.steps?.length
        ? [
            {
              id: makeId('checklist'),
              title: 'Checklist',
              items: input.steps.map((step) => ({ id: makeId('item'), text: step, done: false })),
            },
          ]
        : [];
      const card: Card = {
        id: makeId('card'),
        title: input.title,
        description: input.description ?? '',
        labels: (input.labels ?? []).filter((id) => labels.some((label) => label.id === id)),
        members: input.assignMe ? [me.id] : [],
        startDate:
          input.startOffset === undefined || input.startOffset === null
            ? null
            : shiftISODate(now, input.startOffset),
        dueDate:
          input.dueOffset === undefined || input.dueOffset === null
            ? null
            : shiftISODate(now, input.dueOffset),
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
        checklists,
        comments: [],
        attachments: [],
        history: [],
        cover: null,
        activity: [
          {
            id: makeId('activity'),
            type: 'created',
            message: `created this card from the ${template.name} template`,
            author: 'You',
            createdAt: iso,
          },
        ],
        archived: false,
        archivedAt: null,
        createdAt: iso,
        updatedAt: iso,
      };
      return card;
    }),
  }));

  return {
    id: makeId('board'),
    workspaceId: '',
    collectionId: null,
    title: template.name,
    description: template.description,
    visibility: 'workspace',
    background: template.background,
    starred: false,
    labels,
    members: [me],
    permissions: { roles: { [me.id]: 'admin' } },
    customFields: [],
    cardTemplates: [],
    savedFilters: [],
    automation: { rules: [], log: [], scheduled: {}, fired: {} },
    importedFrom: null,
    activity: [
      {
        id: makeId('activity'),
        type: 'board-created',
        message: `created from the ${template.name} template`,
        author: 'You',
        createdAt: iso,
      },
    ],
    lists,
    view: 'board',
    archived: false,
    archivedAt: null,
    createdAt: iso,
    updatedAt: iso,
  };
}
