export type BackgroundId =
  | 'sunset'
  | 'grove'
  | 'iris'
  | 'citrus'
  | 'tide'
  | 'rose'
  | 'ink'
  | 'meadow'
  | 'dusk'
  | 'lagoon'
  | 'sand'
  | 'linen'
  | 'aurora'
  | 'terrazzo'
  | 'mesh';

export type LabelId = string;

export type BoardViewMode = 'board' | 'list' | 'calendar' | 'dashboard' | 'timeline' | 'archive';

export type AppView =
  | 'home'
  | 'board'
  | 'inbox'
  | 'planner'
  | 'my-cards'
  | 'reports'
  | 'activity'
  | 'learn';

export type ThemeMode = 'light' | 'dark' | 'system';

export type Density = 'comfortable' | 'compact';

export type DueFilter = 'any' | 'overdue' | 'soon' | 'none' | 'week';

export type WorkspaceRole = 'Admin' | 'Member' | 'Observer' | 'Guest';

export type BoardRole = 'admin' | 'member' | 'observer' | 'guest';

export type BoardVisibility = 'private' | 'workspace' | 'public';

export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent';

export type RecurrenceFrequency = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export type CustomFieldType = 'text' | 'number' | 'date' | 'dropdown' | 'checkbox';

export type CardLinkType = 'related' | 'blocking' | 'blocked_by';

export type ListSortKey = 'due' | 'priority' | 'title' | 'created';

export interface LabelDef {
  id: string;
  name: string;
  /** Hex colour such as #E0653E. */
  color: string;
}

export interface Member {
  id: string;
  name: string;
  color: string;
  initials: string;
}

export interface WorkspaceMember extends Member {
  email: string;
  role: WorkspaceRole;
}

export interface Collection {
  id: string;
  name: string;
  boardIds: string[];
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  defaultBackground: BackgroundId;
  members: WorkspaceMember[];
  collections: Collection[];
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Checklist {
  id: string;
  title: string;
  items: ChecklistItem[];
}

export interface CardComment {
  id: string;
  author: string;
  text: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
  editedAt?: string | null;
  /** Emoji -> list of local author names who reacted. */
  reactions: Record<string, string[]>;
}

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  /** Data URL stored locally in IndexedDB, or the link URL for link attachments. */
  dataUrl: string;
  /** External link URL when this attachment is a link instead of a local file. */
  url?: string;
  createdAt: string;
}

export type VideoProvider = 'youtube' | 'vimeo' | 'loom' | 'direct';

export interface LinkPreview {
  /** Original link URL used as the lookup key. */
  url: string;
  provider: VideoProvider;
  /** URL for the iframe or native video player. */
  embedUrl: string;
  /** Thumbnail image URL, or empty for a direct video file. */
  thumbnailUrl: string;
  title: string;
  addedAt: string;
}

export interface CardCover {
  type: 'color' | 'gradient' | 'image' | 'video';
  value: string;
  /** Video page or file URL when the cover is a link preview. */
  url?: string;
  provider?: VideoProvider;
  title?: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  message: string;
  author: string;
  createdAt: string;
}

export interface CustomField {
  id: string;
  name: string;
  type: CustomFieldType;
  /** Choices for a dropdown field. */
  options: string[];
}

export type CustomFieldValue = string | number | boolean | null;

export interface CardTemplateChecklist {
  title: string;
  items: string[];
}

export interface CardTemplate {
  id: string;
  name: string;
  title: string;
  description: string;
  labels: string[];
  priority: Priority;
  checklists: CardTemplateChecklist[];
  customFields: Record<string, CustomFieldValue>;
  createdAt: string;
}

export interface SavedFilter {
  id: string;
  name: string;
  filters: BoardFilters;
  createdAt: string;
}

export interface BoardPermissions {
  /** Workspace member id -> board role. Members without an entry have no access. */
  roles: Record<string, BoardRole>;
}

export interface CardLink {
  id: string;
  type: CardLinkType;
  cardId: string;
}

export interface Recurrence {
  frequency: RecurrenceFrequency;
  /** Local date YYYY-MM-DD after which no new copies are made. */
  endDate: string | null;
}

export interface TimeTracking {
  estimateMinutes: number | null;
  trackedMinutes: number;
  /** ISO timestamp while the timer runs, otherwise null. */
  timerStartedAt: string | null;
}

export interface CardVersion {
  id: string;
  title: string;
  description: string;
  savedAt: string;
  author: string;
}

export type AutomationTriggerType =
  | 'card_created'
  | 'card_moved_to_list'
  | 'card_moved_out_of_list'
  | 'label_added'
  | 'label_removed'
  | 'member_assigned'
  | 'priority_changed'
  | 'custom_field_changed'
  | 'checklist_completed'
  | 'comment_posted'
  | 'due_date_changed'
  | 'due_reached'
  | 'scheduled';

export type AutomationConditionType =
  | 'has_label'
  | 'not_has_label'
  | 'in_list'
  | 'assigned_to'
  | 'priority_is'
  | 'due_within'
  | 'is_overdue'
  | 'has_incomplete_checklist'
  | 'field_equals'
  | 'title_contains';

export type AutomationActionType =
  | 'move_to_list'
  | 'add_label'
  | 'remove_label'
  | 'assign_member'
  | 'unassign_member'
  | 'set_priority'
  | 'set_due_days'
  | 'add_comment'
  | 'add_checklist'
  | 'archive_card'
  | 'duplicate_card'
  | 'create_card'
  | 'watch_card'
  | 'vote_card';

export interface AutomationTrigger {
  type: AutomationTriggerType;
  listId?: string | null;
  mode?: 'overdue' | 'within';
  days?: number;
  /** Local time in HH:MM for scheduled rules. */
  time?: string;
  labelId?: string | null;
  memberId?: string | null;
  priority?: Priority;
  fieldId?: string | null;
}

export interface AutomationCondition {
  id: string;
  type: AutomationConditionType;
  labelId?: string | null;
  listId?: string | null;
  memberId?: string | null;
  priority?: Priority;
  days?: number;
  fieldId?: string | null;
  value?: string;
  text?: string;
}

export interface AutomationAction {
  id: string;
  type: AutomationActionType;
  listId?: string | null;
  labelId?: string | null;
  labelName?: string;
  labelColor?: string;
  memberId?: string | null;
  priority?: Priority;
  days?: number;
  text?: string;
  checklistTitle?: string;
  items?: string[];
  title?: string;
}

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  /** Match all conditions (default) or any one of them. */
  match: 'all' | 'any';
  actions: AutomationAction[];
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRun {
  id: string;
  at: string;
  ruleId: string;
  ruleName: string;
  cardId: string | null;
  cardTitle: string;
  trigger: string;
  actions: string[];
  status: 'ok' | 'error';
  message?: string;
}

export interface BoardAutomation {
  rules: AutomationRule[];
  log: AutomationRun[];
  /** Rule id -> local date (YYYY-MM-DD) of the last scheduled run. */
  scheduled: Record<string, string>;
  /** `ruleId:cardId` -> event key of the last due-date run. */
  fired: Record<string, string>;
}

export interface Card {
  id: string;
  title: string;
  /** Markdown source. */
  description: string;
  labels: string[];
  members: string[];
  /** Local date in YYYY-MM-DD form, or null when no date is set. */
  startDate: string | null;
  /** Local date in YYYY-MM-DD form, or null when no date is set. */
  dueDate: string | null;
  dueDone: boolean;
  priority: Priority;
  customFields: Record<string, CustomFieldValue>;
  recurrence: Recurrence;
  links: CardLink[];
  /** Parent card id when this card is a subtask. */
  parentId: string | null;
  /** Completion flag used when a board has no Done list. */
  subtaskDone: boolean;
  /** Voter keys (viewer member id or local display name). */
  votes: string[];
  /** Watcher keys (viewer member id or local display name). */
  watchers: string[];
  time: TimeTracking;
  checklists: Checklist[];
  comments: CardComment[];
  attachments: Attachment[];
  cover: CardCover | null;
  /** Preview metadata stored when a video link is added. */
  linkPreviews?: Record<string, LinkPreview>;
  activity: ActivityEntry[];
  /** Older versions of the title and description, newest last. */
  history: CardVersion[];
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardList {
  id: string;
  title: string;
  description: string;
  wipLimit: number | null;
  /** Optional accent colour from the list palette, or null for the default look. */
  color?: string | null;
  collapsed: boolean;
  /** Cards moved here count as done and trigger recurring cards. */
  isDoneList: boolean;
  /** Last one-time sort applied to this list, or null for manual order. */
  sort: ListSortKey | null;
  cards: Card[];
  archived: boolean;
  archivedAt: string | null;
  /** Server-assigned version for per-list conflict detection. */
  updatedAt?: string;
}

export interface Board {
  id: string;
  workspaceId: string;
  collectionId: string | null;
  title: string;
  description: string;
  visibility: BoardVisibility;
  background: BackgroundId;
  starred: boolean;
  labels: LabelDef[];
  members: Member[];
  permissions: BoardPermissions;
  customFields: CustomField[];
  cardTemplates: CardTemplate[];
  savedFilters: SavedFilter[];
  automation: BoardAutomation;
  /** Set when the board was created by an importer, otherwise null. */
  importedFrom: 'trello' | null;
  activity: ActivityEntry[];
  lists: BoardList[];
  view: BoardViewMode;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Appearance {
  theme: ThemeMode;
  density: Density;
}

export interface Settings {
  displayName: string;
  appearance: Appearance;
  /** Workspace member id used for the read-only "View as" preview, or null. */
  viewAsMemberId: string | null;
}

export interface KandoState {
  version: 5;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  recentBoardIds: string[];
  boards: Board[];
  settings: Settings;
  updatedAt: string;
}

export interface BoardFilters {
  labels: string[];
  members: string[];
  due: DueFilter;
  text: string;
  priority: Priority | 'any';
  /** Custom field id -> filter value. */
  custom: Record<string, string>;
}

export interface CardLocation {
  list: BoardList;
  listIndex: number;
  cardIndex: number;
  card: Card;
}

export type CardPatch = Partial<
  Pick<
    Card,
    | 'title'
    | 'description'
    | 'labels'
    | 'members'
    | 'startDate'
    | 'dueDate'
    | 'dueDone'
    | 'cover'
    | 'linkPreviews'
    | 'subtaskDone'
    | 'priority'
    | 'customFields'
    | 'recurrence'
  >
>;

export interface CardSearchResult {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  snippet: string;
  matchField: 'title' | 'description' | 'comment' | 'attachment';
}

export interface DigestCard {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  dueDate: string | null;
  state: 'overdue' | 'soon';
}

export interface DigestResult {
  assigned: DigestCard[];
  overdue: DigestCard[];
  dueSoon: DigestCard[];
}
