export type BackgroundId =
  | 'sunset'
  | 'grove'
  | 'iris'
  | 'citrus'
  | 'tide'
  | 'rose'
  | 'ink'
  | 'meadow';

export type LabelId = 'coral' | 'amber' | 'lime' | 'fern' | 'teal' | 'sky' | 'iris' | 'rose';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface CardComment {
  id: string;
  author: string;
  text: string;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

export interface Card {
  id: string;
  title: string;
  description: string;
  labels: LabelId[];
  /** Local date in YYYY-MM-DD form, or null when no date is set. */
  dueDate: string | null;
  checklist: ChecklistItem[];
  comments: CardComment[];
  createdAt: string;
}

export interface BoardList {
  id: string;
  title: string;
  cards: Card[];
}

export interface Board {
  id: string;
  title: string;
  description: string;
  background: BackgroundId;
  starred: boolean;
  lists: BoardList[];
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  displayName: string;
}

export interface KandoState {
  version: 1;
  boards: Board[];
  settings: Settings;
}

export interface CardLocation {
  list: BoardList;
  listIndex: number;
  cardIndex: number;
  card: Card;
}

export type CardPatch = Partial<Pick<Card, 'title' | 'description' | 'labels' | 'dueDate'>>;

export interface CardSearchResult {
  boardId: string;
  boardTitle: string;
  listId: string;
  listTitle: string;
  cardId: string;
  cardTitle: string;
  snippet: string;
}
