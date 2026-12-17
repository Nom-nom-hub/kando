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
  | 'linen';

export type LabelId = string;

export type BoardViewMode = 'board' | 'list' | 'calendar' | 'archive';

export type ThemeMode = 'light' | 'dark' | 'system';

export type Density = 'comfortable' | 'compact';

export type DueFilter = 'any' | 'overdue' | 'soon' | 'none' | 'week';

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
  /** Data URL stored locally in IndexedDB. */
  dataUrl: string;
  createdAt: string;
}

export interface CardCover {
  type: 'color' | 'gradient' | 'image';
  value: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  message: string;
  author: string;
  createdAt: string;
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
  checklists: Checklist[];
  comments: CardComment[];
  attachments: Attachment[];
  cover: CardCover | null;
  activity: ActivityEntry[];
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BoardList {
  id: string;
  title: string;
  cards: Card[];
  archived: boolean;
  archivedAt: string | null;
}

export interface Board {
  id: string;
  title: string;
  description: string;
  background: BackgroundId;
  starred: boolean;
  labels: LabelDef[];
  members: Member[];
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
}

export interface KandoState {
  version: 2;
  boards: Board[];
  settings: Settings;
  updatedAt: string;
}

export interface BoardFilters {
  labels: string[];
  members: string[];
  due: DueFilter;
  text: string;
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
    'title' | 'description' | 'labels' | 'members' | 'startDate' | 'dueDate' | 'dueDone' | 'cover'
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
