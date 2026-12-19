import type { BoardViewMode } from '../types';

export type LearnSectionId = 'start' | 'organise' | 'views' | 'power';

export type LearnAction =
  | { kind: 'home' }
  | { kind: 'board-view'; mode: BoardViewMode }
  | { kind: 'open-card'; flavor?: 'labels' | 'checklist' }
  | { kind: 'planner' }
  | { kind: 'inbox' }
  | { kind: 'activity' }
  | { kind: 'my-cards' }
  | { kind: 'reports' }
  | { kind: 'quick-capture' }
  | { kind: 'filters' }
  | { kind: 'settings'; focus?: 'ai' | 'density' | 'backup' }
  | { kind: 'shortcuts' }
  | { kind: 'automation' }
  | { kind: 'templates' }
  | { kind: 'trello' }
  | { kind: 'cover' }
  | { kind: 'admin' };

export type LearnMedia =
  | {
      kind: 'image';
      src: string;
      alt: string;
      fit?: 'cover' | 'contain';
      width?: number;
      height?: number;
    }
  | {
      kind: 'video';
      src: string;
      poster: string;
      alt: string;
      width?: number;
      height?: number;
    };

export interface LearnLesson {
  id: string;
  section: LearnSectionId;
  title: string;
  body: string;
  tip: string;
  keywords: string;
  media: LearnMedia;
  action: LearnAction;
}

export interface LearnSection {
  id: LearnSectionId;
  title: string;
  description: string;
}

export const LEARN_SECTIONS: LearnSection[] = [
  {
    id: 'start',
    title: 'Start here',
    description: 'Learn the rhythm of Kando: boards hold lists, lists hold cards, and cards move work forward.',
  },
  {
    id: 'organise',
    title: 'Organise',
    description: 'Add the details that keep work clear: labels, dates, checklists, files, filters and density.',
  },
  {
    id: 'views',
    title: 'Views',
    description: 'Look at the same work from a new angle. Each view is one click away on a board or in the workspace menu.',
  },
  {
    id: 'power',
    title: 'Power features',
    description: 'Go further with automation, templates, import, AI access, team admin, shortcuts and phone use.',
  },
];

export const LEARN_LESSONS: LearnLesson[] = [
  {
    id: 'workspace-home',
    section: 'start',
    title: 'Start at your workspace home',
    body: `Your workspace home shows every board in the current workspace. Boards sit inside collections, and the workspace pulse sums up boards, cards, starred boards, due work and checklist progress. Use the top actions to create a board, start from a template or import from Trello.`,
    tip: `Star the boards you open most, then use Starred to hide the rest.`,
    keywords: 'home workspace boards collections pulse cover starred',
    media: {
      kind: 'image',
      src: '/learn/home.png',
      alt: 'Kando workspace home with collections of boards and warm cover art',
      width: 960,
      height: 600,
    },
    action: { kind: 'home' },
  },
  {
    id: 'cards',
    section: 'start',
    title: 'Cards hold the work',
    body: `A card is one task, idea or note. Click any card to open it and edit the title, description, labels, due date, assignees and checklists. Changes save as you type, and you can undo the last change from the toast or with Ctrl+Z.`,
    tip: `Press N on a board to open a new card in the focused list.`,
    keywords: 'card detail edit title description assignee member comment create new card',
    media: {
      kind: 'image',
      src: '/learn/card-detail.png',
      alt: 'Kando card detail with title, description, labels, due date, members and checklist',
      width: 960,
      height: 600,
    },
    action: { kind: 'open-card' },
  },
  {
    id: 'drag-drop',
    section: 'start',
    title: 'Move work with drag and drop',
    body: `Drag a card to another list to change its stage, or drop it inside a list to reorder. Hover a card or list, then use the dotted grip to start the drag. On a touch screen, press and hold the grip, then drag.`,
    tip: `Use the Undo button in the toast if a card lands in the wrong place.`,
    keywords: 'drag drop move reorder card list column touch grip sortable',
    media: {
      kind: 'video',
      src: '/learn/drag-card.mp4',
      poster: '/learn/drag-card-poster.png',
      alt: 'Looping clip that drags a card from Backlog to In progress on a Kando board',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'board' },
  },
  {
    id: 'search-capture',
    section: 'start',
    title: 'Search and capture in seconds',
    body: `The top search finds cards across your workspace as you type, and Ctrl/Cmd+K opens the full command palette. Use quick capture to save a thought to any board and list without leaving your current screen. Press / to jump to search, or Q to open quick capture.`,
    tip: `Type a command in Ctrl/Cmd+K to switch views, open reports or toggle density without using the mouse.`,
    keywords: 'search quick capture command palette ctrl k shortcut q global find',
    media: {
      kind: 'image',
      src: '/learn/quick-capture.png',
      alt: 'Kando quick capture dialog with a card title, board selector and list selector',
      width: 960,
      height: 600,
    },
    action: { kind: 'quick-capture' },
  },
  {
    id: 'lists',
    section: 'organise',
    title: 'Shape lists and columns',
    body: `Lists are the columns on a board, such as Backlog, In progress and Ready to ship. Add a list from the end of the board, rename it by clicking its title, or open its menu for colour, WIP limit, collapse, move and copy. Drag lists by their dotted grip to change the order.`,
    tip: `Collapse long lists you do not need right now to keep the board calm.`,
    keywords: 'lists columns add list colour color wip limit collapse move copy reorder',
    media: {
      kind: 'image',
      src: '/learn/board-lists.png',
      alt: 'Kando board with coloured lists, headers and cards on a Product launch board',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'board' },
  },
  {
    id: 'labels-due',
    section: 'organise',
    title: 'Labels, due dates and priorities',
    body: `Labels add colour and meaning to cards, such as Sky, Amber or Rose. Set a due date and priority in card detail; due cards show a badge on the board and a warning when overdue. Members assigned to a card appear as small avatars on the front.`,
    tip: `Use due dates and priority together so urgent work rises to the top when you sort by Priority or Due date.`,
    keywords: 'label color colour due date overdue priority assign member avatar badge',
    media: {
      kind: 'image',
      src: '/learn/card-labels.png',
      alt: 'Kando card detail showing labels, due date, priority and assigned members',
      width: 960,
      height: 600,
    },
    action: { kind: 'open-card', flavor: 'labels' },
  },
  {
    id: 'checklists',
    section: 'organise',
    title: 'Checklists and subtasks',
    body: `Checklists break a card into small steps, and the card front shows progress like 2/3. When a checklist item contains blocked work, add subtasks and mark each one done as you go. Checklist progress also feeds the workspace pulse on Home.`,
    tip: `Keep steps short and start each one with a verb so the next action is obvious.`,
    keywords: 'checklist checklist item subtask progress steps done',
    media: {
      kind: 'image',
      src: '/learn/card-checklist.png',
      alt: 'Kando card detail with checklist progress and subtasks',
      width: 960,
      height: 600,
    },
    action: { kind: 'open-card', flavor: 'checklist' },
  },
  {
    id: 'covers-attachments',
    section: 'organise',
    title: 'Covers and attachments',
    body: `Board covers set the mood on Home and the canvas behind the lists; change one from the board card menu or board settings. Cards can also hold attachments, links and a cover image from card detail. Link previews show a short summary for web pages and videos.`,
    tip: `Pick a cover with strong contrast so the board title pill stays easy to read.`,
    keywords: 'cover background attachment file upload link preview image card cover',
    media: {
      kind: 'image',
      src: '/learn/cover-picker.png',
      alt: 'Kando board cover picker with warm background presets',
      width: 960,
      height: 600,
    },
    action: { kind: 'cover' },
  },
  {
    id: 'filters',
    section: 'organise',
    title: 'Filters and sort',
    body: `Open Filters inside a board to narrow cards by text, due date, priority, label, member or custom field. Add Sort to order cards by due date, priority, title or creation date. Active filters show as removable chips, and the Filters button carries a count badge.`,
    tip: `Press F on a board to open the filters panel and focus the search field.`,
    keywords: 'filter filters sort text due priority label member custom field chips',
    media: {
      kind: 'video',
      src: '/learn/filters.mp4',
      poster: '/learn/filters-poster.png',
      alt: 'Looping clip that opens the Filters panel on a Kando board',
      width: 960,
      height: 600,
    },
    action: { kind: 'filters' },
  },
  {
    id: 'saved-filters',
    section: 'organise',
    title: 'Save filters you use often',
    body: `After choosing filters, open Save this filter, give it a name and keep it on the board. Saved filters appear inside the Filters panel whenever you open the board. Apply one with a click, or delete it when it is no longer useful.`,
    tip: `Saved filters store the filter choices, not the card order; use Sort for ordering.`,
    keywords: 'saved filter bookmark filter view persist pro',
    media: {
      kind: 'image',
      src: '/learn/saved-filters.png',
      alt: 'Kando Filters panel with saved filters and active filter chips',
      width: 960,
      height: 600,
    },
    action: { kind: 'filters' },
  },
  {
    id: 'compact',
    section: 'organise',
    title: 'Compact mode fits more cards',
    body: `Compact density shrinks card padding, gaps and extra meta lines so more cards fit on one screen. Switch between Comfortable and Compact in Settings under Appearance, or from the command palette. The choice is saved with your workspace in both board and list views.`,
    tip: `Use Compact on small laptops and busy boards; keep Comfortable when you want more breathing room.`,
    keywords: 'compact density comfortable tight padding appearance settings list board',
    media: {
      kind: 'video',
      src: '/learn/compact.mp4',
      poster: '/learn/compact-poster.png',
      alt: 'Looping clip that switches Kando to compact density and tightens the cards',
      width: 960,
      height: 600,
    },
    action: { kind: 'settings', focus: 'density' },
  },
  {
    id: 'board-view',
    section: 'views',
    title: 'Board view',
    body: `Board view is the classic kanban canvas: lists side by side, cards stacked inside them. Open a card to edit it, click Add a card at the bottom of a list, or use the view tabs to switch to List, Calendar, Dashboard, Timeline or Archive. Your last view is remembered for each board.`,
    tip: `Press 1 to jump back to Board view from any other view on the same board.`,
    keywords: 'board view kanban columns tabs switch view list calendar dashboard timeline archive',
    media: {
      kind: 'image',
      src: '/learn/board-view.png',
      alt: 'Kando Board view with lists and cards under the board view tabs',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'board' },
  },
  {
    id: 'panes',
    section: 'views',
    title: 'Three panes, one screen',
    body: `On screens 1024px and wider, a board can show the Inbox, Planner and Board panes side by side. Drag a divider to change pane widths, drag it far to close a pane, or double-click a divider to reset the default layout. Saved widths are remembered on this device; Alt+1, Alt+2 and Alt+3 toggle the panes.`,
    tip: `Keep Inbox open while you triage, then close it for more room on the board.`,
    keywords: 'panes divider resize double click reset inbox planner board layout split screen',
    media: {
      kind: 'video',
      src: '/learn/panes.mp4',
      poster: '/learn/panes-poster.png',
      alt: 'Looping clip that drags a pane divider and double-clicks it to reset the layout',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'board' },
  },
  {
    id: 'planner',
    section: 'views',
    title: 'Plan your week in Planner',
    body: `Planner shows the current week with each day as a column and cards placed on their due dates. Use the arrows to move between weeks and click a card to jump straight to it. The Today button brings you back to the current week.`,
    tip: `Open Planner from the workspace menu, the Planner pane toggle, or the phone bottom bar.`,
    keywords: 'planner week calendar today due dates schedule days inbox pane',
    media: {
      kind: 'video',
      src: '/learn/planner.mp4',
      poster: '/learn/planner-poster.png',
      alt: 'Looping clip that opens the Planner week view in Kando',
      width: 960,
      height: 600,
    },
    action: { kind: 'planner' },
  },
  {
    id: 'timeline',
    section: 'views',
    title: 'See the big picture in Timeline',
    body: `Timeline plots cards with start and due dates as bars across time. Bars show duration, due-only cards appear as markers, and dependency arrows show what blocks what. Use the zoom controls to change the time scale.`,
    tip: `Set a start date on key cards so Timeline can show a full schedule, not only due markers.`,
    keywords: 'timeline gantt start date due date bars dependencies zoom blocked',
    media: {
      kind: 'image',
      src: '/learn/timeline.png',
      alt: 'Kando Timeline view with dated cards and dependency markers',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'timeline' },
  },
  {
    id: 'inbox',
    section: 'views',
    title: 'Inbox catches what needs you',
    body: `Inbox gathers cards assigned to you, cards you watch, overdue cards and cards due soon. Capture a new card straight into Inbox with the quick field, or click any entry to jump to the card on its board. The bell in the top bar opens a short digest with the same items.`,
    tip: `Open Inbox once a day to clear what is overdue, then return to your board.`,
    keywords: 'inbox assigned watching overdue due soon digest bell notification attention',
    media: {
      kind: 'image',
      src: '/learn/inbox.png',
      alt: 'Kando Inbox with assigned, overdue and due soon cards',
      width: 960,
      height: 600,
    },
    action: { kind: 'inbox' },
  },
  {
    id: 'activity',
    section: 'views',
    title: 'Workspace activity',
    body: `Activity shows a running log of changes across the workspace, with the newest first. Filter by board or person, or search for a card, to find what moved and when. Workspace activity is different from a single card's history, which lives inside card detail.`,
    tip: `Use workspace activity to catch up after a day away without opening every board.`,
    keywords: 'activity workspace log history feed changes events recent who did what',
    media: {
      kind: 'image',
      src: '/learn/activity.png',
      alt: 'Kando workspace Activity feed with recent changes across boards',
      width: 960,
      height: 600,
    },
    action: { kind: 'activity' },
  },
  {
    id: 'my-cards',
    section: 'views',
    title: 'My cards',
    body: `My cards lists every card assigned to you across the workspace in one place. Scan items by due status, then click a card to jump to it on its board. Use View as in Settings to preview the workspace as another member.`,
    tip: `Assign cards to yourself when you start work so My cards and Inbox stay useful.`,
    keywords: 'my cards assigned to me workspace due overdue view as member',
    media: {
      kind: 'image',
      src: '/learn/my-cards.png',
      alt: 'Kando My cards view listing cards assigned to the current member',
      width: 960,
      height: 600,
    },
    action: { kind: 'my-cards' },
  },
  {
    id: 'calendar',
    section: 'views',
    title: 'Calendar view',
    body: `Calendar view places cards with due dates on a month grid. Move between months with the arrows and click a card to open it for editing. A note under the calendar tells you how many cards have no due date.`,
    tip: `Set due dates on cards you want to see in Calendar and Planner at the same time.`,
    keywords: 'calendar month grid due dates month view undated cards',
    media: {
      kind: 'image',
      src: '/learn/calendar.png',
      alt: 'Kando Calendar view with cards placed on a month grid',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'calendar' },
  },
  {
    id: 'dashboard',
    section: 'views',
    title: 'Dashboard view',
    body: `Dashboard turns the current board into charts and numbers. See card totals, completion, workload by member, priority and label breakdowns, plus recent activity. Every chart has a text alternative for screen readers.`,
    tip: `Open Dashboard when you need a quick health check before a team update.`,
    keywords: 'dashboard charts stats workload priority completion activity board health',
    media: {
      kind: 'image',
      src: '/learn/dashboard.png',
      alt: 'Kando Dashboard view with board statistics and charts',
      width: 960,
      height: 600,
    },
    action: { kind: 'board-view', mode: 'dashboard' },
  },
  {
    id: 'reports',
    section: 'views',
    title: 'Reports',
    body: `Reports look across the whole workspace and a date range. Choose boards and a period, review completed cards, overdue work, workload and cycle time, then print or export CSV. Reports are read-only; they never change your cards.`,
    tip: `Pick a range that matches your team rhythm, such as the last 30 days, so numbers stay comparable.`,
    keywords: 'reports workspace range completed overdue workload cycle time csv print export',
    media: {
      kind: 'image',
      src: '/learn/reports.png',
      alt: 'Kando workspace Reports page with a date range, summary cards and charts',
      width: 960,
      height: 600,
    },
    action: { kind: 'reports' },
  },
  {
    id: 'automation',
    section: 'power',
    title: 'Automation builder',
    body: `Automation rules react when something happens on a board, such as a card entering a list or a label being added. Build a rule in the Automation panel: choose a trigger, add optional conditions and pick an action like assigning a member or changing a field. The run log shows what fired, and manual changes stay undoable.`,
    tip: `Start with a template rule and turn it off if it does not help; rules are easy to enable, duplicate and delete.`,
    keywords: 'automation rules builder trigger condition action run log template rule zap',
    media: {
      kind: 'image',
      src: '/learn/automation.png',
      alt: 'Kando Automation panel with rules and a run log tab',
      width: 960,
      height: 600,
    },
    action: { kind: 'automation' },
  },
  {
    id: 'templates',
    section: 'power',
    title: 'Templates',
    body: `Templates create a new board with ready-made lists, cards, labels and checklists. Open Templates from the Home toolbar or the command palette, then pick the board that fits your project. Card templates can also prefill a new card from quick capture.`,
    tip: `Use a template as a starting point, then rename lists and cards to match your project.`,
    keywords: 'templates board template card template quick capture create board ready made',
    media: {
      kind: 'image',
      src: '/learn/templates.png',
      alt: 'Kando Templates dialog with board template cards and cover art',
      width: 960,
      height: 600,
    },
    action: { kind: 'templates' },
  },
  {
    id: 'trello',
    section: 'power',
    title: 'Import from Trello',
    body: `Kando reads a Trello board export JSON file in your browser. Export the board from Trello, then choose or drop the JSON file in the Import from Trello dialog. Review what will come across, choose which parts to import and create the board; you can undo the import.`,
    tip: `Import lists, cards, labels, checklists, members, attachments and comments, or turn off any part you do not need.`,
    keywords: 'trello import export json migrate move from trello board',
    media: {
      kind: 'image',
      src: '/learn/trello-import.png',
      alt: 'Kando Import from Trello dialog with a JSON file drop area',
      width: 960,
      height: 600,
    },
    action: { kind: 'trello' },
  },
  {
    id: 'ai-access',
    section: 'power',
    title: 'AI access with MCP and tokens',
    body: `On a Kando team server, create a workspace token in Settings → AI access tokens for an AI tool such as Claude Code, Codex, Cursor or Freebuff. Run kando mcp with KANDO_URL and KANDO_TOKEN so the tool can search boards, create cards, add comments and checklists, and check due work. Tokens act as your account, follow your role and board permissions, and can be revoked at any time.`,
    tip: `Give each AI tool its own token and revoke it when you stop using that tool.`,
    keywords: 'ai mcp token tokens access claude codex cursor freebuff kando mcp settings api',
    media: {
      kind: 'image',
      src: '/learn/ai-access.png',
      alt: 'Kando Settings showing the AI access tokens section on a team server',
      width: 960,
      height: 600,
    },
    action: { kind: 'settings', focus: 'ai' },
  },
  {
    id: 'admin',
    section: 'power',
    title: 'Admin for your team',
    body: `On a self-hosted or hosted team server, Admins manage people, roles, invites, sign-up mode and server access in the Admin area. Admin also holds backups you can download or restore, plus update checks for self-hosted servers. In local mode there is no Admin account; use Settings → Backup & restore to export or import a JSON copy.`,
    tip: `Download a backup before an update, and keep one Admin account with a secure password.`,
    keywords: 'admin members roles invites backup restore updates team server self hosted settings',
    media: {
      kind: 'image',
      src: '/learn/admin.png',
      alt: 'Kando Admin dialog showing team members and server admin controls on a team server',
      width: 960,
      height: 600,
    },
    action: { kind: 'admin' },
  },
  {
    id: 'shortcuts',
    section: 'power',
    title: 'Keyboard shortcuts',
    body: `Press ? to open the full shortcut sheet at any time. Ctrl/Cmd+K opens the command palette, Q opens quick capture, N adds a card to the focused list, L adds a list and F opens filters. On a board, keys 1 to 6 switch between Board, List, Calendar, Archive, Dashboard and Timeline.`,
    tip: `Shortcuts do not fire while you type in a field; press Esc to close menus and dialogs.`,
    keywords: 'keyboard shortcuts keys sheet question mark ctrl k command palette q n l f',
    media: {
      kind: 'image',
      src: '/learn/shortcuts.png',
      alt: 'Kando shortcut sheet with keyboard shortcuts and key caps',
      width: 960,
      height: 600,
    },
    action: { kind: 'shortcuts' },
  },
  {
    id: 'phone',
    section: 'power',
    title: 'Kando on your phone',
    body: `On a phone, Kando keeps one compact top bar and a bottom bar for Inbox, Planner, Board and Home. Lists scroll as tabs above the cards, filters and sort open in a bottom sheet, and dialogs use the full screen. Touch and hold a card grip to drag cards between lists.`,
    tip: `Add Kando to your home screen from your browser menu for a full-screen, app-like view.`,
    keywords: 'phone mobile touch bottom bar tabs 390 360 add to home screen responsive',
    media: {
      kind: 'image',
      src: '/learn/phone.png',
      alt: 'Kando board on a 390 pixel phone screen with a compact top bar and bottom navigation',
      fit: 'contain',
      width: 390,
      height: 844,
    },
    action: { kind: 'home' },
  },
];

const SECTION_TITLES: Record<LearnSectionId, string> = {
  start: 'Start here',
  organise: 'Organise',
  views: 'Views',
  power: 'Power features',
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function searchLearnLessons(query: string): LearnLesson[] {
  const terms = normalize(query)
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);
  if (terms.length === 0) return LEARN_LESSONS;
  return LEARN_LESSONS.filter((lesson) => {
    const haystack = normalize(
      `${lesson.title} ${lesson.body} ${lesson.tip} ${lesson.keywords} ${SECTION_TITLES[lesson.section]}`,
    );
    return terms.every((term) => haystack.includes(term));
  });
}

export function lessonsInSection(section: LearnSectionId, lessons = LEARN_LESSONS): LearnLesson[] {
  return lessons.filter((lesson) => lesson.section === section);
}

/** Flatten every lesson media path so tests and tooling can verify the files exist. */
export function learnMediaPaths(): string[] {
  const paths = new Set<string>();
  for (const lesson of LEARN_LESSONS) {
    paths.add(lesson.media.src);
    if (lesson.media.kind === 'video') paths.add(lesson.media.poster);
  }
  return Array.from(paths).sort();
}
