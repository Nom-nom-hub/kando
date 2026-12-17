import { useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  Import,
  LayoutGrid,
  LayoutTemplate,
  Lock,
  PencilLine,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import type { Board, BoardVisibility, Collection, KandoState } from '../types';
import { getBackground } from '../lib/backgrounds';
import {
  archiveBoard,
  duplicateBoard,
  getBoardCardCount,
  renameBoard,
  toggleBoardStar,
} from '../lib/boardState';
import { toISODate } from '../lib/date';
import { setBoardCollection } from '../lib/pro';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';
import { getArchivedCards, getArchivedLists } from '../lib/views';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { BoardArt, EmptyWorkspaceIllustration } from './Brand';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

interface HomeViewProps {
  workspace: KandoState;
  onOpenBoard: (boardId: string) => void;
  onNewBoard: () => void;
  onNewFromTemplate: () => void;
  onOpenTrelloImport: () => void;
  onUpdate: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onChangeCover: (board: Board) => void;
  onRequestDeleteBoard: (board: Board) => void;
  onRequestReset: () => void;
  onOpenArchive: () => void;
  onExportCsv: (board: Board) => void;
  onOpenWorkspaceSettings: () => void;
  onOpenMyCards: () => void;
  canUsePortfolios?: boolean;
  canExportCsv?: boolean;
}

const VISIBILITY_LABELS: Record<BoardVisibility, string> = {
  private: 'Private',
  workspace: 'Workspace',
  public: 'Public link',
};

function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

function VisibilityIcon({ visibility }: { visibility: BoardVisibility }) {
  if (visibility === 'private') return <Lock size={12} aria-hidden="true" />;
  if (visibility === 'public') return <Globe size={12} aria-hidden="true" />;
  return <Users size={12} aria-hidden="true" />;
}

interface BoardCardProps {
  board: Board;
  displayName: string;
  collections: Collection[];
  onOpen: () => void;
  onUpdate: HomeViewProps['onUpdate'];
  onChangeCover: () => void;
  onRequestDelete: () => void;
  onExportCsv: () => void;
  canUsePortfolios: boolean;
  canExportCsv: boolean;
}

function BoardCard({
  board,
  displayName,
  collections,
  onOpen,
  onUpdate,
  onChangeCover,
  onRequestDelete,
  onExportCsv,
  canUsePortfolios,
  canExportCsv,
}: BoardCardProps) {
  const titleRef = useRef<EditableTitleHandle>(null);
  const background = getBackground(board.background);
  const cardCount = getBoardCardCount(board);
  const listCount = board.lists.filter((list) => !list.archived).length;
  const collection = collections.find((item) => item.id === board.collectionId) ?? null;

  const toggleStar = () =>
    onUpdate((state) => toggleBoardStar(state, board.id), board.starred ? 'Unstar board' : 'Star board');

  const actions: MenuAction[] = [
    {
      label: 'Rename board',
      icon: <PencilLine size={15} />,
      onSelect: () => titleRef.current?.startEditing(),
    },
    {
      label: 'Change cover',
      icon: <ImageIcon size={15} />,
      onSelect: onChangeCover,
    },
    ...(canUsePortfolios
      ? [
          ...collections.map((item) => ({
            label: `Move to collection: ${item.name}`,
            icon: <FolderKanban size={15} />,
            disabled: board.collectionId === item.id,
            onSelect: () =>
              onUpdate(
                (state) => setBoardCollection(state, board.id, item.id),
                `Move board to ${item.name}`,
              ),
          })),
          ...(board.collectionId
            ? [
                {
                  label: 'Remove from collection',
                  icon: <FolderKanban size={15} />,
                  onSelect: () =>
                    onUpdate(
                      (state) => setBoardCollection(state, board.id, null),
                      'Remove board from collection',
                    ),
                },
              ]
            : []),
        ]
      : collections.length > 0
        ? [
            {
              label: 'Portfolios need Pro or Team',
              icon: <FolderKanban size={15} />,
              disabled: true,
              onSelect: () => {},
            },
          ]
        : []),
    {
      label: 'Duplicate board',
      icon: <Copy size={15} />,
      separatorBefore: true,
      onSelect: () =>
        onUpdate((state) => duplicateBoard(state, board.id, displayName), 'Duplicate board'),
    },
    {
      label: canExportCsv ? 'Export CSV' : 'Export CSV · Pro',
      icon: <Download size={15} />,
      disabled: !canExportCsv,
      onSelect: onExportCsv,
    },
    {
      label: board.starred ? 'Unstar board' : 'Star board',
      icon: <Star size={15} fill={board.starred ? 'currentColor' : 'none'} />,
      onSelect: toggleStar,
    },
    {
      label: 'Archive board',
      icon: <Archive size={15} />,
      separatorBefore: true,
      onSelect: () =>
        onUpdate((state) => archiveBoard(state, board.id, displayName), 'Archive board'),
    },
    {
      label: 'Delete board',
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: onRequestDelete,
    },
  ];

  return (
    <article className="group min-w-0">
      <div className="relative overflow-hidden rounded-[26px] shadow-card transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lift">
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open board: ${board.title}`}
          className="block w-full rounded-[26px] text-left"
        >
          <span className="relative block aspect-[16/9] w-full overflow-hidden" style={{ background: background.css }}>
            <BoardArt
              art={background.art}
              className="absolute inset-0 h-full w-full scale-100 text-white/85 transition-transform duration-500 group-hover:scale-[1.04]"
            />
            <span className="absolute inset-0 bg-gradient-to-t from-black/30 via-black/0 to-white/10" aria-hidden="true" />
            <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur-md">
              {background.name}
            </span>
            <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-black/30 px-3 py-1.5 text-[11.5px] font-semibold text-white backdrop-blur-md">
              <Columns3 size={13} aria-hidden="true" />
              {pluralize(listCount, 'list')}
              <span className="h-1 w-1 rounded-full bg-white/50" aria-hidden="true" />
              {pluralize(cardCount, 'card')}
            </span>
            <span className="absolute bottom-4 right-4 grid h-10 w-10 place-items-center rounded-full bg-white text-ink shadow-md transition duration-300 group-hover:scale-105">
              <ArrowUpRight size={18} aria-hidden="true" />
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={toggleStar}
          aria-pressed={board.starred}
          aria-label={board.starred ? `Unstar ${board.title}` : `Star ${board.title}`}
          className="absolute right-3.5 top-3.5 z-10 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink shadow-sm backdrop-blur-md transition hover:scale-105 hover:bg-white"
        >
          <Star
            size={17}
            aria-hidden="true"
            fill={board.starred ? '#D4522D' : 'none'}
            className={board.starred ? 'text-ember-strong' : 'text-ink-soft'}
          />
        </button>
      </div>

      <div className="mt-4 flex items-start gap-2 px-0.5">
        <div className="min-w-0 flex-1">
          <EditableTitle
            ref={titleRef}
            as="h3"
            value={board.title}
            onSave={(title) => onUpdate((state) => renameBoard(state, board.id, title), 'Rename board')}
            ariaLabel={`board title: ${board.title}`}
            maxLength={80}
            className="font-display text-[22px] font-semibold leading-snug tracking-[-0.015em] text-ink"
            viewClassName="block"
          />
          <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-muted">
            {board.description || 'A fresh board, ready when you are.'}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-semibold text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <Columns3 size={13} aria-hidden="true" className="text-muted" />
              {pluralize(listCount, 'list')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <StickyNote size={13} aria-hidden="true" className="text-muted" />
              {pluralize(cardCount, 'card')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <VisibilityIcon visibility={board.visibility} />
              {VISIBILITY_LABELS[board.visibility]}
            </span>
            {collection ? (
              <span className="inline-flex items-center gap-1.5 text-ink-soft">
                <FolderKanban size={13} aria-hidden="true" className="text-muted" />
                {collection.name}
              </span>
            ) : null}
            {board.starred ? (
              <span className="inline-flex items-center gap-1 text-ember-strong">
                <Star size={12} aria-hidden="true" fill="currentColor" />
                Starred
              </span>
            ) : null}
            {board.importedFrom === 'trello' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-[10.5px] font-bold text-ink-soft">
                <Import size={11} aria-hidden="true" />
                Imported from Trello
              </span>
            ) : null}
          </div>
        </div>
        <ActionMenu
          label={`Board actions for ${board.title}`}
          actions={actions}
          buttonClassName="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-ink/[0.06] hover:text-ink"
        />
      </div>
    </article>
  );
}

export function HomeView({
  workspace,
  onOpenBoard,
  onNewBoard,
  onNewFromTemplate,
  onOpenTrelloImport,
  onUpdate,
  onChangeCover,
  onRequestDeleteBoard,
  onRequestReset,
  onOpenArchive,
  onExportCsv,
  onOpenWorkspaceSettings,
  onOpenMyCards,
  canUsePortfolios = true,
  canExportCsv = true,
}: HomeViewProps) {
  const [filter, setFilter] = useState<'all' | 'starred'>('all');
  const [grouping, setGrouping] = useState<'all' | 'collections'>('collections');
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const activeWorkspace = getActiveWorkspace(workspace);
  const collections = activeWorkspace.collections;
  const workspaceBoards = getWorkspaceBoards(workspace, activeWorkspace.id);
  const activeBoards = workspaceBoards.filter((board) => !board.archived);
  const archivedBoards = workspaceBoards.filter((board) => board.archived);
  const archivedItems = workspaceBoards.reduce(
    (total, board) =>
      total +
      (board.archived ? 0 : getArchivedCards(board).length + getArchivedLists(board).length),
    0,
  );
  const archiveCount = archivedBoards.length + archivedItems;

  const totalCards = activeBoards.reduce((sum, board) => sum + getBoardCardCount(board), 0);
  const starredCount = activeBoards.filter((board) => board.starred).length;
  const today = toISODate(new Date());
  let dueSoon = 0;
  let stepsDone = 0;
  let stepsTotal = 0;
  for (const board of activeBoards) {
    for (const list of board.lists) {
      if (list.archived) continue;
      for (const card of list.cards) {
        if (card.archived) continue;
        if (card.dueDate && !card.dueDone && card.dueDate <= today) dueSoon += 1;
        for (const checklist of card.checklists) {
          for (const item of checklist.items) {
            stepsTotal += 1;
            if (item.done) stepsDone += 1;
          }
        }
      }
    }
  }
  const progressPercent = stepsTotal === 0 ? 0 : Math.round((stepsDone / stepsTotal) * 100);
  const visibleBoards =
    filter === 'starred' ? activeBoards.filter((board) => board.starred) : activeBoards;

  const recentBoards = workspace.recentBoardIds
    .map((id) => activeBoards.find((board) => board.id === id))
    .filter((board): board is Board => Boolean(board))
    .slice(0, 4);

  const useCollections = collections.length > 0 && filter === 'all' && grouping === 'collections';
  const collectionSections = useCollections
    ? [
        ...collections
          .map((collection) => ({
            id: collection.id,
            name: collection.name,
            boards: visibleBoards.filter((board) => board.collectionId === collection.id),
          }))
          .filter((section) => section.boards.length > 0),
        ...(() => {
          const uncategorized = visibleBoards.filter(
            (board) => !collections.some((collection) => collection.id === board.collectionId),
          );
          return uncategorized.length > 0
            ? [{ id: 'uncategorized', name: 'Uncategorized', boards: uncategorized }]
            : [];
        })(),
      ]
    : [];

  const stats = [
    { label: 'Boards', value: activeBoards.length, icon: LayoutGrid },
    { label: 'Cards', value: totalCards, icon: StickyNote },
    { label: 'Starred', value: starredCount, icon: Star },
    { label: 'Due or overdue', value: dueSoon, icon: CalendarClock },
  ];

  const renderBoardCard = (board: Board) => (
    <BoardCard
      key={board.id}
      board={board}
      displayName={workspace.settings.displayName}
      collections={collections}
      onOpen={() => onOpenBoard(board.id)}
      onUpdate={onUpdate}
      onChangeCover={() => onChangeCover(board)}
      onRequestDelete={() => onRequestDeleteBoard(board)}
      onExportCsv={() => onExportCsv(board)}
      canUsePortfolios={canUsePortfolios}
      canExportCsv={canExportCsv}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-x-clip pb-24 md:pb-0">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -right-28 -top-32 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle_at_center,rgba(240,154,126,0.52),rgba(240,154,126,0)_66%)]" />
          <div className="absolute -left-36 top-28 h-[380px] w-[380px] rounded-full bg-[radial-gradient(circle_at_center,rgba(150,186,76,0.28),rgba(150,186,76,0)_66%)]" />
          <div className="hero-grain absolute right-0 top-0 h-72 w-1/2 opacity-45 [mask-image:linear-gradient(to_left,black,transparent)]" />
        </div>

        <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-4 pb-8 pt-8 sm:px-6 sm:pb-9 sm:pt-10 lg:grid-cols-[minmax(0,1fr)_372px] lg:items-center lg:gap-12 lg:px-8 lg:pb-10 lg:pt-11">
          <div className="min-w-0">
            <p className="inline-flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              {activeWorkspace.name}
              <span className="mx-1 h-1 w-1 rounded-full bg-ink/25" aria-hidden="true" />
              <span className="text-muted">Local-first workspace</span>
            </p>
            <h1 className="mt-4 font-display text-[40px] font-semibold leading-[0.99] tracking-[-0.038em] text-ink sm:text-[52px] xl:text-[60px]">
              Make room for
              <span className="block italic text-ember-strong">work that matters.</span>
            </h1>
            <p className="mt-4 max-w-[540px] text-[15px] leading-relaxed text-ink-soft sm:text-[16px]">
              {activeWorkspace.description ||
                'Kando is a calm place to plan projects, move work forward, and see what needs attention next. No account. No noise. Just your boards.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper shadow-[0_14px_28px_-12px_rgba(28,35,31,0.55)] transition hover:-translate-y-0.5 hover:bg-[#2b352f]"
              >
                <Plus size={18} aria-hidden="true" />
                New board
              </button>
              <button
                type="button"
                onClick={onNewFromTemplate}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-surface/85 px-5 text-sm font-bold text-ink backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
              >
                <LayoutTemplate size={17} aria-hidden="true" />
                New from template
              </button>
              <button
                type="button"
                onClick={onOpenTrelloImport}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-surface/85 px-5 text-sm font-bold text-ink backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
              >
                <Import size={17} aria-hidden="true" />
                Import from Trello
              </button>
              <button
                type="button"
                onClick={onOpenMyCards}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-surface/85 px-5 text-sm font-bold text-ink backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
              >
                <LayoutGrid size={17} aria-hidden="true" />
                My cards
              </button>
              <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-muted">
                <Lock size={14} aria-hidden="true" />
                Saves automatically in this browser
              </span>
            </div>
          </div>

          <aside className="relative hidden lg:block" aria-label="Workspace overview">
            <div className="relative rounded-[30px] border border-line bg-surface/70 p-5 shadow-lift backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-muted">
                  <Sparkles size={14} aria-hidden="true" className="text-ember-strong" />
                  Workspace pulse
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-fern-soft px-2.5 py-1 text-[11px] font-bold text-fern">
                  <span className="h-1.5 w-1.5 rounded-full bg-fern" aria-hidden="true" />
                  Saved locally
                </span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {stats.map((stat) => (
                  <div key={stat.label} className="rounded-[20px] border border-line bg-paper/80 p-3">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
                      <stat.icon size={13} aria-hidden="true" />
                      {stat.label}
                    </div>
                    <div className="mt-2 font-display text-[32px] font-semibold leading-none tracking-[-0.03em] text-ink">
                      {stat.value}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-3 rounded-[22px] bg-ink p-4 text-paper">
                <div className="flex items-center justify-between gap-3 text-[12px] font-semibold">
                  <span className="text-paper/70">Checklist progress</span>
                  <span className="font-bold">
                    {stepsDone} of {stepsTotal} steps
                  </span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/12">
                  <div
                    className="h-full rounded-full bg-[#F0A085] transition-all duration-500"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                <p className="mt-3 text-[12px] leading-relaxed text-paper/65">
                  {stepsTotal === 0
                    ? 'Tick off a few steps and watch this bar fill.'
                    : progressPercent === 100
                      ? 'Every step is ticked. Beautifully done.'
                      : 'Small steps, steady progress. Keep going.'}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* Boards */}
      <section className="relative mx-auto w-full max-w-[1360px] flex-1 px-4 pb-10 sm:px-6 lg:px-8">
        {recentBoards.length > 0 && filter === 'all' ? (
          <div className="mb-8">
            <h2 className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted">
              Recently viewed boards
            </h2>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              {recentBoards.map((board) => {
                const background = getBackground(board.background);
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => onOpenBoard(board.id)}
                    aria-label={`Open recent board: ${board.title}`}
                    className="group inline-flex h-12 max-w-full items-center gap-2.5 rounded-full border border-ink/[0.08] bg-surface/85 py-1.5 pl-1.5 pr-4 text-left shadow-card backdrop-blur-md transition hover:-translate-y-0.5 hover:bg-surface"
                  >
                    <span
                      className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full text-white"
                      style={{ background: background.css }}
                      aria-hidden="true"
                    >
                      <BoardArt art={background.art} className="h-full w-full" />
                    </span>
                    <span className="truncate text-[13px] font-bold text-ink">{board.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
                Your boards
              </h2>
              <span className="rounded-full border border-line bg-surface/70 px-2.5 py-0.5 text-[12px] font-bold text-ink-soft">
                {activeBoards.length}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted">
              Pick up where you left off, or start something new.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeBoards.length > 0 ? (
              <div
                className="flex items-center gap-1 rounded-full border border-line bg-surface/70 p-1"
                role="group"
                aria-label="Filter boards"
              >
                <button
                  type="button"
                  aria-pressed={filter === 'all'}
                  onClick={() => setFilter('all')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                    filter === 'all'
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  aria-pressed={filter === 'starred'}
                  onClick={() => setFilter('starred')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                    filter === 'starred'
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  <Star size={13} aria-hidden="true" />
                  Starred
                  {starredCount > 0 ? (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${
                        filter === 'starred' ? 'bg-white/15' : 'bg-ink/[0.07]'
                      }`}
                    >
                      {starredCount}
                    </span>
                  ) : null}
                </button>
              </div>
            ) : null}
            {collections.length > 0 && filter === 'all' ? (
              <div
                className="flex items-center gap-1 rounded-full border border-line bg-surface/70 p-1"
                role="group"
                aria-label="Group boards"
              >
                <button
                  type="button"
                  aria-pressed={grouping === 'all'}
                  onClick={() => setGrouping('all')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                    grouping === 'all'
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  All boards
                </button>
                <button
                  type="button"
                  aria-pressed={grouping === 'collections'}
                  onClick={() => setGrouping('collections')}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                    grouping === 'collections'
                      ? 'bg-ink text-paper shadow-sm'
                      : 'text-ink-soft hover:bg-surface hover:text-ink'
                  }`}
                >
                  <FolderKanban size={13} aria-hidden="true" />
                  By collection
                </button>
              </div>
            ) : null}
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              aria-label="Workspace settings"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3.5 text-[12.5px] font-bold text-ink-soft transition hover:bg-surface hover:text-ink"
            >
              <Settings2 size={14} aria-hidden="true" />
              Workspace settings
            </button>
            <button
              type="button"
              onClick={onOpenArchive}
              aria-label="Open archive"
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface/70 px-3.5 text-[12.5px] font-bold text-ink-soft transition hover:bg-surface hover:text-ink"
            >
              <Archive size={14} aria-hidden="true" />
              Archive
              {archiveCount > 0 ? (
                <span className="rounded-full bg-ink/[0.08] px-1.5 text-[10px] leading-4 text-ink-soft">
                  {archiveCount}
                </span>
              ) : null}
            </button>
          </div>
        </div>

        {activeBoards.length === 0 ? (
          <div className="mt-7 rounded-[32px] border border-line bg-surface/70 px-5 py-9 text-center shadow-card sm:px-10 sm:py-12">
            <EmptyWorkspaceIllustration className="mx-auto w-full max-w-[340px]" />
            <h3 className="mt-5 font-display text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              A clear desk starts here.
            </h3>
            <p className="mx-auto mt-2 max-w-[440px] text-sm leading-relaxed text-ink-soft">
              Create your first board and shape it around the way you work. Or start from a ready
              template, or bring back the sample boards.
            </p>
            <div className="mt-6 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-6 text-sm font-bold text-paper transition hover:bg-[#2b352f] sm:w-auto"
              >
                <Plus size={17} aria-hidden="true" />
                Create your first board
              </button>
              <button
                type="button"
                onClick={onNewFromTemplate}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-sm font-semibold text-ink transition hover:bg-canvas sm:w-auto"
              >
                <LayoutTemplate size={16} aria-hidden="true" />
                New from template
              </button>
              <button
                type="button"
                onClick={onOpenTrelloImport}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-sm font-semibold text-ink transition hover:bg-canvas sm:w-auto"
              >
                <Import size={16} aria-hidden="true" />
                Import from Trello
              </button>
              <button
                type="button"
                onClick={onRequestReset}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-sm font-semibold text-ink transition hover:bg-canvas sm:w-auto"
              >
                <RotateCcw size={16} aria-hidden="true" />
                Restore sample boards
              </button>
            </div>
          </div>
        ) : visibleBoards.length === 0 ? (
          <div className="mt-7 rounded-[30px] border border-dashed border-ink/15 bg-surface/50 px-6 py-12 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ember-strong shadow-card">
              <Star size={24} aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
              No starred boards yet
            </h3>
            <p className="mx-auto mt-1.5 max-w-[380px] text-sm leading-relaxed text-muted">
              Star the boards you come back to most. They will be waiting right here.
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
            >
              Show all boards
            </button>
          </div>
        ) : useCollections ? (
          <div className="mt-7 space-y-8">
            {collectionSections.map((section) => {
              const collapsed = Boolean(collapsedSections[section.id]);
              return (
                <section key={section.id} aria-label={`Collection: ${section.name}`}>
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() =>
                      setCollapsedSections((previous) => ({
                        ...previous,
                        [section.id]: !previous[section.id],
                      }))
                    }
                    className="flex items-center gap-2 rounded-full py-1 pr-3 text-left transition hover:text-ink"
                  >
                    {collapsed ? (
                      <ChevronRight size={18} aria-hidden="true" className="text-muted" />
                    ) : (
                      <ChevronDown size={18} aria-hidden="true" className="text-muted" />
                    )}
                    <FolderKanban size={16} aria-hidden="true" className="text-ember-strong" />
                    <h3 className="font-display text-[22px] font-semibold tracking-[-0.015em] text-ink">
                      {section.name}
                    </h3>
                    <span className="rounded-full border border-line bg-surface/70 px-2.5 py-0.5 text-[11.5px] font-bold text-ink-soft">
                      {section.boards.length}
                    </span>
                  </button>
                  {!collapsed ? (
                    <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-8 md:grid-cols-2 xl:grid-cols-3 xl:gap-x-6">
                      {section.boards.map(renderBoardCard)}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="mt-7 grid grid-cols-1 gap-x-5 gap-y-8 md:grid-cols-2 xl:grid-cols-3 xl:gap-x-6">
            {visibleBoards.map(renderBoardCard)}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="px-4 pb-7 sm:px-6 lg:px-8">
                  <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-3 border-t border-ink/10 pt-6 pb-4 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p className="inline-flex items-center gap-2">
            <Lock size={14} aria-hidden="true" />
            Local-first. Your boards stay in this browser.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              type="button"
              onClick={onRequestReset}
              className="inline-flex items-center gap-1.5 font-semibold text-ink-soft underline-offset-4 transition hover:text-ink hover:underline"
            >
              <RotateCcw size={13} aria-hidden="true" />
              Reset sample data
            </button>
            <span className="font-semibold text-muted">Kando · v3.0</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
