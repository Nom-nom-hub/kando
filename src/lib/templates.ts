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

export const TEMPLATE_CATEGORIES = [
  { id: 'work', label: 'Work & projects' },
  { id: 'business', label: 'Business & clients' },
  { id: 'content', label: 'Content & social' },
  { id: 'personal', label: 'Personal & health' },
  { id: 'home', label: 'Home & events' },
  { id: 'school', label: 'School & research' },
] as const;

export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]['id'];

export interface BoardTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  tagline: string;
  description: string;
  background: BackgroundId;
  lists: TemplateList[];
}

export const TEMPLATES: readonly BoardTemplate[] = [
  {
    id: 'kanban',
    name: 'Kanban',
    category: 'work',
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
    category: 'work',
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
    category: 'personal',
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
    category: 'content',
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
    category: 'personal',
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
    category: 'home',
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
  {
    id: 'product-roadmap',
    name: 'Product roadmap',
    category: 'work',
    tagline: 'Now, next and later in one clear view',
    description: 'Now, Next, Later, and Shipped. Keep product bets, research, and delivery in one place.',
    background: 'lagoon',
    lists: [
      {
        title: 'Now',
        cards: [
          {
            title: 'Publish the Q1 roadmap draft',
            description: 'One page with the theme, three bets, and what is out of scope.',
            labels: ['coral'],
            dueOffset: 3,
            steps: ['Write the theme', 'Add the three bets', 'Share with sales'],
            assignMe: true,
          },
          {
            title: 'Fix the slow board switcher',
            description: 'Search must stay instant with more than 50 boards.',
            labels: ['amber'],
            dueOffset: 5,
          },
        ],
      },
      {
        title: 'Next',
        cards: [
          {
            title: 'Interview five customers about onboarding',
            description: 'Ask where they got stuck in the first ten minutes.',
            labels: ['sky'],
            dueOffset: 10,
            steps: ['Book five calls', 'Write a short script', 'Summarise the themes'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Later',
        cards: [
          {
            title: 'Explore shared board views',
            description: 'A read-only link for clients and stakeholders. Research the access rules first.',
            labels: ['iris'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Shipped',
        cards: [
          {
            title: 'Launch the template gallery refresh',
            description: 'New categories, search, and a clearer preview on phones.',
            labels: ['fern'],
            dueOffset: -4,
          },
        ],
      },
    ],
  },
  {
    id: 'bug-tracker',
    name: 'Bug tracker',
    category: 'work',
    tagline: 'Triage, fix and verify without losing a report',
    description: 'Triage, Investigating, Fix in progress, and Verified. Triage user reports and follow each fix to the end.',
    background: 'sunset',
    lists: [
      {
        title: 'Triage',
        cards: [
          {
            title: 'Login loop after a password reset on Safari',
            description: 'Reported on macOS 15. The reset link opens, then returns to the sign-in screen.',
            labels: ['coral'],
            dueOffset: 1,
          },
        ],
      },
      {
        title: 'Investigating',
        cards: [
          {
            title: 'CSV export drops labels with commas',
            description: 'Quote label names when they contain commas. Check the column order too.',
            labels: ['amber'],
            dueOffset: 2,
            steps: ['Reproduce with one label', 'Fix the escape rule', 'Test in Excel and Numbers'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Fix in progress',
        cards: [
          {
            title: 'Mobile sheet closes when the keyboard opens',
            description: 'Keep the filter sheet open while the user types in the search field.',
            labels: ['sky'],
            dueOffset: 3,
            steps: ['Check the viewport hook', 'Keep focus in the input', 'Test on a small phone'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Verified',
        cards: [
          {
            title: 'Duplicate card appears after offline sync',
            description: 'Dedupe by client id when two tabs replay the same edit.',
            labels: ['fern'],
            dueOffset: -1,
          },
          {
            title: 'Board drag lag on large lists',
            description: 'Memoise card rows and test with 200 cards in one list.',
            labels: ['iris'],
            dueOffset: -3,
          },
        ],
      },
    ],
  },
  {
    id: 'onboarding',
    name: 'Onboarding',
    category: 'work',
    tagline: 'A calm first week for every new teammate',
    description: 'Pre-boarding, Week 1, First 30 days, and Completed. Give new people a clear path from offer to first win.',
    background: 'grove',
    lists: [
      {
        title: 'Pre-boarding',
        cards: [
          {
            title: 'Send the welcome email and first-day plan',
            description: 'Include the start time, who to ask for, and what to bring or install.',
            labels: ['coral'],
            dueOffset: 2,
            steps: ['Write the welcome note', 'Add the first-day agenda', 'Share the team directory'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Week 1',
        cards: [
          {
            title: 'Set up accounts and access',
            description: 'Workspace, email, repo, and the shared drive. Check each login.',
            labels: ['sky'],
            dueOffset: 3,
          },
          {
            title: 'Pair with a buddy for the first week',
            description: 'Two short check-ins a day is enough. The buddy answers the small questions.',
            labels: ['teal'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'First 30 days',
        cards: [
          {
            title: 'Pick a small first project',
            description: 'Something useful that ships in the first month.',
            labels: ['amber'],
            dueOffset: 14,
            assignMe: true,
          },
          {
            title: 'Schedule the 30-day check-in',
            description: 'Ask what was clear, what was confusing, and what to change in this board.',
            labels: ['iris'],
            dueOffset: 28,
          },
        ],
      },
      {
        title: 'Completed',
        cards: [
          {
            title: 'Collect feedback on the onboarding guide',
            description: 'Update this board after each new starter.',
            labels: ['fern'],
            dueOffset: -5,
          },
        ],
      },
    ],
  },
  {
    id: 'okrs',
    name: 'OKRs & goals',
    category: 'work',
    tagline: 'One objective, measurable results, steady check-ins',
    description: 'Objectives, Key results, In progress, and Review. Set a quarter goal and keep it visible.',
    background: 'iris',
    lists: [
      {
        title: 'Objectives',
        cards: [
          {
            title: 'Set the company objective for the quarter',
            description: 'One sentence that says what better looks like by the end of the quarter.',
            labels: ['iris'],
            dueOffset: 2,
            steps: ['Draft the objective', 'Check it with the team', 'Share it on the home page'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Key results',
        cards: [
          {
            title: 'Define three measurable key results',
            description: 'Each result needs a number, a date, and one owner.',
            labels: ['sky'],
            dueOffset: 4,
          },
          {
            title: 'Assign an owner to each result',
            description: 'Owners update progress every Friday.',
            labels: ['amber'],
            dueOffset: 5,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Book a monthly check-in',
            description: 'Thirty minutes to review numbers and remove blockers.',
            labels: ['teal'],
            dueOffset: 21,
          },
        ],
      },
      {
        title: 'Review',
        cards: [
          {
            title: 'Write the end-of-quarter review',
            description: 'Say what moved, what did not, and what to try next quarter.',
            labels: ['fern'],
            dueOffset: 12,
          },
        ],
      },
    ],
  },
  {
    id: 'hiring-pipeline',
    name: 'Hiring pipeline',
    category: 'business',
    tagline: 'From first sourcing to signed offer',
    description: 'Sourcing, Screening, Interview, and Offer. Keep candidates, interviews, and feedback in one place.',
    background: 'tide',
    lists: [
      {
        title: 'Sourcing',
        cards: [
          {
            title: 'Write the role scorecard',
            description: 'List the outcomes for the first six months and the must-have skills.',
            labels: ['sky'],
            dueOffset: 2,
            steps: ['List the outcomes', 'Agree on must-haves', 'Share with the hiring team'],
            assignMe: true,
          },
          {
            title: 'Source five strong candidates',
            description: 'Look for people who have shipped similar work, not only a matching title.',
            labels: ['iris'],
            dueOffset: 5,
          },
        ],
      },
      {
        title: 'Screening',
        cards: [
          {
            title: 'Book 20-minute intro calls',
            description: 'Check motivation, notice period, and salary range early.',
            labels: ['teal'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'Interview',
        cards: [
          {
            title: 'Send the take-home exercise',
            description: 'Keep it under two hours. Pay for anything longer.',
            labels: ['amber'],
            dueOffset: 7,
            assignMe: true,
          },
        ],
      },
      {
        title: 'Offer',
        cards: [
          {
            title: 'Prepare the offer and reference checks',
            description: 'Confirm start date, salary band, and two references.',
            labels: ['fern'],
            dueOffset: 10,
            steps: ['Call two references', 'Get sign-off on the offer', 'Send the contract'],
          },
        ],
      },
    ],
  },
  {
    id: 'sales-pipeline',
    name: 'Sales pipeline',
    category: 'business',
    tagline: 'Move every lead forward with a clear next step',
    description: 'Leads, Discovery, Proposal, and Closed. Track value, dates, and the next call for each deal.',
    background: 'ink',
    lists: [
      {
        title: 'Leads',
        cards: [
          {
            title: 'Qualify inbound leads from the website',
            description: 'Check team size, budget range, and timing before booking a call.',
            labels: ['sky'],
            dueOffset: 1,
          },
        ],
      },
      {
        title: 'Discovery',
        cards: [
          {
            title: 'Run the discovery call with the studio team',
            description: 'Ask about the current process, the cost of the problem, and who decides.',
            labels: ['amber'],
            dueOffset: 3,
            steps: ['Send an agenda', 'Take notes in the card', 'Agree on next steps'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Proposal',
        cards: [
          {
            title: 'Send a tailored proposal',
            description: 'Three options with clear scope, timeline, and price.',
            labels: ['coral'],
            dueOffset: 6,
          },
          {
            title: 'Follow up after the proposal',
            description: 'Call after two days. Answer questions and agree on a start date.',
            labels: ['iris'],
            dueOffset: 9,
          },
        ],
      },
      {
        title: 'Closed',
        cards: [
          {
            title: 'Send the welcome email after sign-off',
            description: 'Include the kickoff date, key contacts, and the first invoice.',
            labels: ['fern'],
            dueOffset: 12,
          },
        ],
      },
    ],
  },
  {
    id: 'freelance-clients',
    name: 'Freelance clients',
    category: 'business',
    tagline: 'Keep enquiries, projects and invoices tidy',
    description: 'Enquiries, In progress, Waiting on client, and Invoiced. Run a solo studio without dropped follow-ups.',
    background: 'sand',
    lists: [
      {
        title: 'Enquiries',
        cards: [
          {
            title: 'Reply to the website redesign enquiry',
            description: 'Ask about goals, page count, deadline, and budget range.',
            labels: ['sky'],
            dueOffset: 1,
          },
          {
            title: 'Draft the project scope and quote',
            description: 'Break the work into milestones with one clear price for each.',
            labels: ['amber'],
            dueOffset: 3,
            steps: ['List deliverables', 'Estimate days', 'Send the quote'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Share first design concepts',
            description: 'Two directions, one page each, with a short note on tradeoffs.',
            labels: ['coral'],
            dueOffset: 7,
          },
        ],
      },
      {
        title: 'Waiting on client',
        cards: [
          {
            title: 'Ask for the final logo files',
            description: 'Follow up on Friday if there is no reply.',
            labels: ['iris'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'Invoiced',
        cards: [
          {
            title: 'Send invoice for the first milestone',
            description: 'Payment due in 14 days. Add the bank details and invoice number.',
            labels: ['fern'],
            dueOffset: 5,
          },
        ],
      },
    ],
  },
  {
    id: 'marketing-campaign',
    name: 'Marketing campaign',
    category: 'business',
    tagline: 'Plan a launch from goal to first results',
    description: 'Strategy, In production, Scheduled, and Live. Keep the goal, assets, and launch steps together.',
    background: 'rose',
    lists: [
      {
        title: 'Strategy',
        cards: [
          {
            title: 'Choose one clear campaign goal',
            description: 'Pick one number to move, such as trial sign-ups or demo requests.',
            labels: ['rose'],
            dueOffset: 2,
            steps: ['Pick the metric', 'Write the audience', 'Agree on the budget'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'In production',
        cards: [
          {
            title: 'Write the landing page headline',
            description: 'Lead with the outcome. Keep the subhead under two lines.',
            labels: ['sky'],
            dueOffset: 5,
          },
          {
            title: 'Brief the design team on assets',
            description: 'List the sizes needed for email, social, and the page hero.',
            labels: ['amber'],
            dueOffset: 6,
          },
        ],
      },
      {
        title: 'Scheduled',
        cards: [
          {
            title: 'Set the email launch schedule',
            description: 'Announcement on Tuesday, reminder on Thursday, last call on Monday.',
            labels: ['iris'],
            dueOffset: 9,
          },
        ],
      },
      {
        title: 'Live',
        cards: [
          {
            title: 'Share the first-week results',
            description: 'Compare visits, sign-ups, and cost per result with the goal.',
            labels: ['fern'],
            dueOffset: 14,
          },
        ],
      },
    ],
  },
  {
    id: 'social-calendar',
    name: 'Social calendar',
    category: 'content',
    tagline: 'A steady posting rhythm without last-minute scrambles',
    description: 'Ideas, Drafting, Scheduled, and Posted. Plan short posts, captions, and replies for the week.',
    background: 'citrus',
    lists: [
      {
        title: 'Ideas',
        cards: [
          {
            title: 'Plan the weekly post themes',
            description: 'Pick one theme for each day: tip, behind the scenes, customer story, and question.',
            labels: ['amber'],
            dueOffset: 2,
            steps: ['Choose four themes', 'Match each to a format', 'Add to the calendar'],
            assignMe: true,
          },
          {
            title: 'Save three customer questions for a Q&A post',
            description: 'Use the exact words from the inbox, with permission.',
            labels: ['sky'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Drafting',
        cards: [
          {
            title: 'Write a behind-the-scenes caption',
            description: 'Show one real step in the process. Keep it short and specific.',
            labels: ['rose'],
            dueOffset: 3,
          },
        ],
      },
      {
        title: 'Scheduled',
        cards: [
          {
            title: 'Create a short walkthrough reel',
            description: 'Thirty seconds, no intro. Show the board before and after.',
            labels: ['coral'],
            dueOffset: 5,
          },
        ],
      },
      {
        title: 'Posted',
        cards: [
          {
            title: 'Reply to comments and save the best questions',
            description: 'Answer within a day and add new ideas to the top of this board.',
            labels: ['fern'],
            dueOffset: -2,
          },
        ],
      },
    ],
  },
  {
    id: 'personal-tasks',
    name: 'Personal tasks',
    category: 'personal',
    tagline: 'A simple home for errands and life admin',
    description: 'Inbox, This week, Waiting on, and Done. Catch the little jobs before they pile up.',
    background: 'meadow',
    lists: [
      {
        title: 'Inbox',
        cards: [
          {
            title: 'Renew passport and check delivery time',
            description: 'Book the photo appointment and find the old passport number.',
            labels: ['amber'],
            dueOffset: 7,
            steps: ['Book photo slot', 'Fill the form', 'Post the application'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'This week',
        cards: [
          {
            title: 'Book a dentist check-up',
            description: 'Ask for a morning slot before work.',
            labels: ['sky'],
            dueOffset: 3,
          },
          {
            title: 'Cancel the unused subscription',
            description: 'Check the renewal date first so the last month is not wasted.',
            labels: ['coral'],
            dueOffset: 2,
          },
        ],
      },
      {
        title: 'Waiting on',
        cards: [
          {
            title: 'Order a birthday gift',
            description: 'Arrives in three days. Ask for delivery to the office.',
            labels: ['iris'],
            dueOffset: 5,
          },
        ],
      },
      {
        title: 'Done',
        cards: [
          {
            title: 'Back up photos to the external drive',
            description: 'Copy this year and last year, then check five random files.',
            labels: ['fern'],
            dueOffset: -1,
          },
        ],
      },
    ],
  },
  {
    id: 'habit-tracker',
    name: 'Habit tracker',
    category: 'personal',
    tagline: 'Small daily actions, kept in view',
    description: 'Morning, Movement, Learning, and Evening. Track a few simple habits and review them each week.',
    background: 'grove',
    lists: [
      {
        title: 'Morning',
        cards: [
          {
            title: 'Drink a glass of water after waking',
            description: 'Fill the glass the night before so it is ready.',
            labels: ['teal'],
            dueOffset: 0,
          },
          {
            title: 'Stretch for ten minutes',
            description: 'Use the same short routine each day. Keep it easy.',
            labels: ['lime'],
            dueOffset: 0,
            steps: ['Neck and shoulders', 'Back and hips', 'One slow breath cycle'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Movement',
        cards: [
          {
            title: 'Walk 6,000 steps',
            description: 'A short loop after lunch counts toward the total.',
            labels: ['amber'],
            dueOffset: 0,
          },
        ],
      },
      {
        title: 'Learning',
        cards: [
          {
            title: 'Read ten pages',
            description: 'Keep the book on the table, not in another room.',
            labels: ['sky'],
            dueOffset: 0,
          },
        ],
      },
      {
        title: 'Evening',
        cards: [
          {
            title: 'Plan tomorrow before bed',
            description: 'Pick three tasks and put the phone away.',
            labels: ['iris'],
            dueOffset: 0,
            steps: ['Pick three tasks', 'Check the calendar', 'Write the first step'],
            assignMe: true,
          },
        ],
      },
    ],
  },
  {
    id: 'fitness',
    name: 'Fitness plan',
    category: 'personal',
    tagline: 'Plan sessions, log progress, and rest well',
    description: 'Plan, This week, Completed, and Recovery. Make a simple weekly training plan you can keep.',
    background: 'lagoon',
    lists: [
      {
        title: 'Plan',
        cards: [
          {
            title: 'Book two gym sessions for the week',
            description: 'Pick days that fit the calendar and put them in first.',
            labels: ['sky'],
            dueOffset: 1,
            steps: ['Check the calendar', 'Pick two days', 'Pack the gym bag'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'This week',
        cards: [
          {
            title: 'Plan a 30-minute run route',
            description: 'An easy loop from home. Keep the pace gentle.',
            labels: ['amber'],
            dueOffset: 3,
          },
          {
            title: 'Track protein and water today',
            description: 'Note meals in the card comments. No need to be exact.',
            labels: ['teal'],
            dueOffset: 0,
          },
        ],
      },
      {
        title: 'Completed',
        cards: [
          {
            title: 'Do a 15-minute mobility routine',
            description: 'Hips, ankles, and shoulders. Stop before it hurts.',
            labels: ['fern'],
            dueOffset: -1,
          },
        ],
      },
      {
        title: 'Recovery',
        cards: [
          {
            title: 'Review how the week felt',
            description: 'Rate sleep, energy, and soreness. Change one thing for next week.',
            labels: ['iris'],
            dueOffset: 6,
          },
        ],
      },
    ],
  },
  {
    id: 'reading-list',
    name: 'Reading list',
    category: 'personal',
    tagline: 'A calm shelf for books, notes and finished reads',
    description: 'To read, Reading, Notes, and Finished. Keep a book list with a few notes for each read.',
    background: 'sand',
    lists: [
      {
        title: 'To read',
        cards: [
          {
            title: 'Pick the next book club title',
            description: 'Offer three choices and vote at the next meet-up.',
            labels: ['amber'],
            dueOffset: 4,
          },
          {
            title: 'Ask a friend for one good essay collection',
            description: 'Add it here with the reason they liked it.',
            labels: ['sky'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Reading',
        cards: [
          {
            title: 'Read two chapters each night',
            description: 'Keep the book on the table and the phone in another room.',
            labels: ['teal'],
            dueOffset: 5,
            steps: ['Tonight: chapter 1', 'Tomorrow: chapter 2', 'Friday: chapter 3'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Notes',
        cards: [
          {
            title: 'Write three notes from chapter 4',
            description: 'One idea to use, one question, and one quote worth sharing.',
            labels: ['iris'],
            dueOffset: 2,
          },
        ],
      },
      {
        title: 'Finished',
        cards: [
          {
            title: 'Lend the finished book to a friend',
            description: 'Write the date on a slip so it find its way back.',
            labels: ['fern'],
            dueOffset: -3,
          },
        ],
      },
    ],
  },
  {
    id: 'meal-planning',
    name: 'Meal planning',
    category: 'personal',
    tagline: 'Plan the week, shop once, cook calmly',
    description: 'This week, Recipes to try, Grocery list, and Prep done. Pick meals and turn them into one shopping list.',
    background: 'meadow',
    lists: [
      {
        title: 'This week',
        cards: [
          {
            title: 'Pick two quick weeknight dinners',
            description: 'Choose meals that take under 30 minutes and share some ingredients.',
            labels: ['amber'],
            dueOffset: 1,
            steps: ['Pick Monday', 'Pick Tuesday', 'Check the pantry'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Recipes to try',
        cards: [
          {
            title: 'Try the lemon chickpea pasta',
            description: 'One pan, 20 minutes. Add spinach at the end.',
            labels: ['lime'],
            dueOffset: 4,
          },
          {
            title: 'Make a sheet-pan vegetable roast',
            description: 'Good for leftover lunches. Chop everything the same size.',
            labels: ['coral'],
            dueOffset: null,
          },
        ],
      },
      {
        title: 'Grocery list',
        cards: [
          {
            title: 'Make the grocery list from the plan',
            description: 'Check the fridge and pantry before adding staples.',
            labels: ['sky'],
            dueOffset: 2,
          },
        ],
      },
      {
        title: 'Prep done',
        cards: [
          {
            title: 'Cook a double batch for lunches',
            description: 'Pack two portions on Sunday and one for Wednesday.',
            labels: ['fern'],
            dueOffset: -1,
          },
        ],
      },
    ],
  },
  {
    id: 'event-planning',
    name: 'Event planning',
    category: 'home',
    tagline: 'From the first idea to the final tidy-up',
    description: 'Concept, Guests, Logistics, and Day of. Plan a party, meet-up, or small conference without missing a step.',
    background: 'rose',
    lists: [
      {
        title: 'Concept',
        cards: [
          {
            title: 'Choose the event date and venue',
            description: 'Check capacity, parking, and the rain plan before you commit.',
            labels: ['rose'],
            dueOffset: 3,
            steps: ['Shortlist three venues', 'Check the date with key guests', 'Book and pay deposit'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Guests',
        cards: [
          {
            title: 'Send invitations and track RSVPs',
            description: 'Ask about dietary needs and plus-ones in the same form.',
            labels: ['sky'],
            dueOffset: 7,
          },
        ],
      },
      {
        title: 'Logistics',
        cards: [
          {
            title: 'Order food and drinks',
            description: 'Confirm delivery time, power outlets, and a vegetarian option.',
            labels: ['amber'],
            dueOffset: 5,
          },
          {
            title: 'Write the run sheet for the day',
            description: 'List setup, guest arrival, food, speeches, and clean-up with names.',
            labels: ['iris'],
            dueOffset: 8,
          },
        ],
      },
      {
        title: 'Day of',
        cards: [
          {
            title: 'Confirm setup time with the venue',
            description: 'Ask who opens the door and where the bins and power are.',
            labels: ['fern'],
            dueOffset: 10,
          },
        ],
      },
    ],
  },
  {
    id: 'home-renovation',
    name: 'Home renovation',
    category: 'home',
    tagline: 'Keep plans, quotes and trades in one place',
    description: 'Plans, Quotes, In progress, and Done. Plan one room at a time and keep every cost visible.',
    background: 'sand',
    lists: [
      {
        title: 'Plans',
        cards: [
          {
            title: 'Measure the kitchen and make a floor plan',
            description: 'Mark doors, windows, sockets, and the plumbing wall.',
            labels: ['iris'],
            dueOffset: 4,
            steps: ['Measure walls', 'Mark fixtures', 'Sketch two layouts'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Quotes',
        cards: [
          {
            title: 'Get three quotes for new windows',
            description: 'Ask for the same glass spec and fitting time so the quotes compare.',
            labels: ['amber'],
            dueOffset: 8,
          },
          {
            title: 'Order tiles for the bathroom',
            description: 'Add 10 percent extra for cuts and future repairs.',
            labels: ['sky'],
            dueOffset: 10,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Book the electrician for week two',
            description: 'Confirm the socket plan and who moves the furniture.',
            labels: ['coral'],
            dueOffset: 12,
            assignMe: true,
          },
        ],
      },
      {
        title: 'Done',
        cards: [
          {
            title: 'Plan the final paint touch-ups',
            description: 'Walk each room in daylight and mark small marks with tape.',
            labels: ['fern'],
            dueOffset: -2,
          },
        ],
      },
    ],
  },
  {
    id: 'wedding-planning',
    name: 'Wedding planning',
    category: 'home',
    tagline: 'Big decisions and small details, in order',
    description: 'Big decisions, Suppliers, Guest list, and Final week. Plan a wedding without losing track of dates or people.',
    background: 'rose',
    lists: [
      {
        title: 'Big decisions',
        cards: [
          {
            title: 'Set the budget and guest count',
            description: 'Agree on the total and the number of guests before you tour venues.',
            labels: ['rose'],
            dueOffset: 3,
            steps: ['List the must-haves', 'Set the total budget', 'Agree on the guest count'],
            assignMe: true,
          },
          {
            title: 'Book the ceremony venue',
            description: 'Check the date, chairs, parking, and the wet-weather plan.',
            labels: ['amber'],
            dueOffset: 10,
          },
        ],
      },
      {
        title: 'Suppliers',
        cards: [
          {
            title: 'Send save-the-date cards',
            description: 'Include the date, town, and a simple link for updates.',
            labels: ['sky'],
            dueOffset: 7,
          },
        ],
      },
      {
        title: 'Guest list',
        cards: [
          {
            title: 'Confirm menu and dietary needs',
            description: 'Collect allergies on the RSVP form and share them with the caterer.',
            labels: ['teal'],
            dueOffset: 14,
          },
        ],
      },
      {
        title: 'Final week',
        cards: [
          {
            title: 'Make the final ring and dress checklist',
            description: 'Put everything for the day in one bag with a named helper.',
            labels: ['fern'],
            dueOffset: 5,
            steps: ['Rings', 'Dress and shoes', 'Vows and readings', 'Phone chargers'],
            assignMe: true,
          },
        ],
      },
    ],
  },
  {
    id: 'moving',
    name: 'Moving',
    category: 'home',
    tagline: 'Pack room by room and settle in sooner',
    description: 'Before, Packing, Moving day, and Settling in. Keep the van, keys, and address changes in one plan.',
    background: 'tide',
    lists: [
      {
        title: 'Before',
        cards: [
          {
            title: 'Make a moving budget and timeline',
            description: 'Add van hire, boxes, tape, cleaning, and one meal for helpers.',
            labels: ['amber'],
            dueOffset: 7,
            steps: ['List costs', 'Pick the move date', 'Book the van'],
            assignMe: true,
          },
          {
            title: 'Update address and mail forwarding',
            description: 'List the bank, insurance, doctor, and subscriptions.',
            labels: ['sky'],
            dueOffset: 4,
          },
        ],
      },
      {
        title: 'Packing',
        cards: [
          {
            title: 'Sort one room at a time',
            description: 'Use keep, donate, and bin bags. Label every box with the room.',
            labels: ['teal'],
            dueOffset: 3,
          },
        ],
      },
      {
        title: 'Moving day',
        cards: [
          {
            title: 'Book the moving van',
            description: 'Confirm the pickup time, parking, and whether fuel is included.',
            labels: ['coral'],
            dueOffset: 1,
          },
          {
            title: 'Pack an essentials box for day one',
            description: 'Toilet paper, chargers, towels, snacks, and a kettle.',
            labels: ['iris'],
            dueOffset: 0,
            steps: ['Bathroom basics', 'Chargers and cables', 'Snacks and kettle', 'Bed linen'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Settling in',
        cards: [
          {
            title: 'Unpack the kitchen and test the smoke alarms',
            description: 'Find the fuse box and note where the bins go.',
            labels: ['fern'],
            dueOffset: 3,
          },
        ],
      },
    ],
  },
  {
    id: 'research-project',
    name: 'Research project',
    category: 'school',
    tagline: 'From question to cited draft',
    description: 'Questions, Sources, Draft, and Review. Keep your reading, notes, and citations together.',
    background: 'iris',
    lists: [
      {
        title: 'Questions',
        cards: [
          {
            title: 'Write the research question',
            description: 'One clear question that can be answered with the sources you can reach.',
            labels: ['iris'],
            dueOffset: 2,
            steps: ['List three questions', 'Pick the best one', 'Check it with a peer'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'Sources',
        cards: [
          {
            title: 'Collect three key sources',
            description: 'Use at least one primary source and note where each one comes from.',
            labels: ['sky'],
            dueOffset: 6,
          },
          {
            title: 'Take notes with citations',
            description: 'Copy the quote, page number, and link while the source is open.',
            labels: ['teal'],
            dueOffset: 8,
          },
        ],
      },
      {
        title: 'Draft',
        cards: [
          {
            title: 'Outline the first draft',
            description: 'Each section gets one claim and the evidence that supports it.',
            labels: ['amber'],
            dueOffset: 10,
            assignMe: true,
          },
        ],
      },
      {
        title: 'Review',
        cards: [
          {
            title: 'Check quotes and references',
            description: 'Read every quote against the source and format the list in one style.',
            labels: ['fern'],
            dueOffset: 14,
          },
        ],
      },
    ],
  },
  {
    id: 'school-projects',
    name: 'School projects',
    category: 'school',
    tagline: 'Assignments and group work without the last-night rush',
    description: 'Assignments, In progress, Review, and Submitted. Break big projects into weekly steps and track each deadline.',
    background: 'citrus',
    lists: [
      {
        title: 'Assignments',
        cards: [
          {
            title: 'Break the project into weekly steps',
            description: 'Add one small step for each week and check the rubric early.',
            labels: ['amber'],
            dueOffset: 3,
            steps: ['Read the rubric', 'List the weekly steps', 'Book study time'],
            assignMe: true,
          },
        ],
      },
      {
        title: 'In progress',
        cards: [
          {
            title: 'Gather sources for the history essay',
            description: 'Find two books and one primary source, then add notes under the card.',
            labels: ['sky'],
            dueOffset: 6,
          },
          {
            title: 'Finish the science lab report',
            description: 'Add the table, label the graph, and write the conclusion in plain words.',
            labels: ['teal'],
            dueOffset: 8,
          },
        ],
      },
      {
        title: 'Review',
        cards: [
          {
            title: 'Ask the teacher for feedback',
            description: 'Bring two questions about the parts you are unsure of.',
            labels: ['iris'],
            dueOffset: 9,
          },
        ],
      },
      {
        title: 'Submitted',
        cards: [
          {
            title: 'Submit the final assignment and check the rubric',
            description: 'Upload the right file, open the preview, and keep a copy.',
            labels: ['fern'],
            dueOffset: 12,
          },
        ],
      },
    ],
  },
] as const;

export function getTemplateCategoryLabel(category: TemplateCategory): string {
  return TEMPLATE_CATEGORIES.find((item) => item.id === category)?.label ?? category;
}

export function templateSearchText(template: BoardTemplate): string {
  return [
    template.name,
    template.tagline,
    template.description,
    getTemplateCategoryLabel(template.category),
    ...template.lists.flatMap((list) => [list.title, ...list.cards.map((card) => card.title)]),
  ]
    .join(' ')
    .toLowerCase();
}

export function filterTemplates(
  query = '',
  category: TemplateCategory | 'all' = 'all',
): BoardTemplate[] {
  const needle = query.trim().toLowerCase();
  return TEMPLATES.filter((template) => {
    if (category !== 'all' && template.category !== category) return false;
    if (!needle) return true;
    return templateSearchText(template).includes(needle);
  });
}

export interface TemplateGroup {
  category: TemplateCategory;
  label: string;
  templates: BoardTemplate[];
}

export function groupTemplates(templates: readonly BoardTemplate[]): TemplateGroup[] {
  return TEMPLATE_CATEGORIES.map((category) => ({
    category: category.id,
    label: category.label,
    templates: templates.filter((template) => template.category === category.id),
  })).filter((group) => group.templates.length > 0);
}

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
