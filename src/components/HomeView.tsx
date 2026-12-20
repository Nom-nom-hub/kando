import { useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  CloudCheck,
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
import { APP_VERSION } from '../lib/appVersion';
import { setBoardCollection } from '../lib/pro';
import { getActiveWorkspace, getWorkspaceBoards } from '../lib/roles';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { BoardArt, EmptyWorkspaceIllustration } from './Brand';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';
import {
  MobileChipsRow,
  MobileFilterButton,
  MobileSheet,
  MobileSheetFooter,
} from './MobileSheet';

interface HomeViewProps {
  workspace: KandoState;
  onOpenBoard: (boardId: string) => void;
  onOpenLearn: () => void;
  onNewBoard: () => void;
  onNewFromTemplate: () => void;
  onOpenTrelloImport: () => void;
  onUpdate: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onChangeCover: (board: Board) => void;
  onRequestDeleteBoard: (board: Board) => void;
  onRequestReset?: () => void;
  appVersion?: string;
  teamMode?: boolean;
  showDemoReset?: boolean;
  onExportCsv: (board: Board) => void;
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
    <article data-board-card={board.id} className="group flex h-full min-w-0 flex-col">
      <div className="relative flex-none overflow-hidden rounded-[26px] shadow-card transition duration-300 group-hover:-translate-y-1 group-hover:shadow-lift">
        <div
          role="presentation"
          data-board-cover
          onClick={onOpen}
          className="relative block aspect-[16/6.5] w-full cursor-pointer overflow-hidden text-left sm:aspect-[16/9]"
          style={{ background: background.css }}
        >
          <BoardArt
            art={background.art}
            className="absolute inset-0 h-full w-full scale-100 text-white/85 transition-transform duration-500 group-hover:scale-[1.04]"
          />
          <span className="absolute inset-0 bg-gradient-to-t from-black/25 via-black/0 to-white/10" aria-hidden="true" />
          <span
            data-board-badge="background"
            title={background.name}
            className="absolute left-3 top-3 inline-flex max-w-[calc(100%-7.5rem)] items-start rounded-xl bg-black/60 px-2.5 py-1 text-left text-[9.5px] font-bold uppercase leading-tight tracking-[0.12em] text-white backdrop-blur-md sm:left-4 sm:top-4 sm:max-w-[calc(100%-8rem)] sm:rounded-full sm:px-3 sm:py-1.5 sm:text-[10.5px] sm:tracking-[0.14em]"
          >
            <span className="min-w-0 whitespace-normal break-words">{background.name}</span>
          </span>
        </div>
        <div
          data-board-actions="cover"
          className="absolute right-2 top-2 z-10 flex items-center gap-2 sm:right-3.5 sm:top-3.5"
        >
          <button
            type="button"
            onClick={toggleStar}
            aria-pressed={board.starred}
            aria-label={board.starred ? `Unstar ${board.title}` : `Star ${board.title}`}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/60 bg-white/90 text-ink-soft shadow-sm backdrop-blur-md transition hover:scale-105 hover:bg-white sm:h-10 sm:w-10"
          >
            <Star
              size={17}
              aria-hidden="true"
              fill={board.starred ? '#D4522D' : 'none'}
              className={board.starred ? 'text-ember-strong' : 'text-ink-soft'}
            />
          </button>
          <button
            type="button"
            onClick={onOpen}
            aria-label={`Open board: ${board.title}`}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-ink shadow-sm transition hover:scale-105 hover:bg-white sm:h-10 sm:w-10"
          >
            <ArrowUpRight size={17} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mt-auto flex items-start gap-2 px-0.5 pt-2 sm:pt-4">
        <div className="min-w-0 flex-1">
          <div data-board-title>
            <EditableTitle
              ref={titleRef}
              as="h3"
              value={board.title}
              onSave={(title) => onUpdate((state) => renameBoard(state, board.id, title), 'Rename board')}
              ariaLabel={`board title: ${board.title}`}
              maxLength={80}
              className="font-display text-[18px] font-semibold leading-snug tracking-[-0.015em] text-ink sm:text-[22px]"
              viewClassName="block break-words"
            />
          </div>
          <p
            title={board.description || undefined}
            className="mt-0.5 hidden break-words text-[13px] leading-relaxed text-muted line-clamp-2 sm:mt-1 sm:block sm:text-[13.5px]"
          >
            {board.description || 'A fresh board, ready when you are.'}
          </p>
          <div
            data-board-meta="counts"
            className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] font-semibold text-ink-soft sm:mt-2.5 sm:gap-x-3 sm:text-[12px]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Columns3 size={13} aria-hidden="true" className="text-muted" />
              {pluralize(listCount, 'list')}
              <span aria-hidden="true" className="text-muted/70">·</span>
              {pluralize(cardCount, 'card')}
            </span>
            <span className="hidden items-center gap-1.5 sm:inline-flex">
              <VisibilityIcon visibility={board.visibility} />
              {VISIBILITY_LABELS[board.visibility]}
            </span>
            {board.importedFrom === 'trello' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2 py-0.5 text-[10.5px] font-bold text-ink-soft">
                <Import size={11} aria-hidden="true" />
                Imported from Trello
              </span>
            ) : null}
          </div>
        </div>
        <div data-board-actions="title" className="mt-0.5 flex shrink-0 items-center gap-2">
          <ActionMenu
            label={`Board actions for ${board.title}`}
            actions={actions}
            buttonClassName="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-ink/[0.06] hover:text-ink sm:h-10 sm:w-10"
          />
        </div>
      </div>
    </article>
  );
}

export function HomeView({
  workspace,
  onOpenBoard,
  onOpenLearn,
  onNewBoard,
  onNewFromTemplate,
  onOpenTrelloImport,
  onUpdate,
  onChangeCover,
  onRequestDeleteBoard,
  onRequestReset,
  appVersion = APP_VERSION,
  teamMode = false,
  showDemoReset = false,
  onExportCsv,
  canUsePortfolios = true,
  canExportCsv = true,
}: HomeViewProps) {
  const [filter, setFilter] = useState<'all' | 'starred'>('all');
  const [grouping, setGrouping] = useState<'all' | 'collections'>('collections');
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const activeWorkspace = getActiveWorkspace(workspace);
  const collections = activeWorkspace.collections;
  const workspaceBoards = getWorkspaceBoards(workspace, activeWorkspace.id);
  const activeBoards = workspaceBoards.filter((board) => !board.archived);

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
        ...collections.map((collection) => ({
          id: collection.id,
          name: collection.name,
          boards: visibleBoards.filter((board) => board.collectionId === collection.id),
        })),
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
    <div
      data-testid="home-view"
      className="kando-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-clip pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-0"
    >
      {/* Compact header: boards stay above the fold on laptop screens. */}
      <section className="relative flex-none border-b border-line/70 bg-surface/55">
        <div className="w-full px-4 py-2.5 sm:px-6 sm:py-3 lg:px-8 2xl:px-12">
          <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
            <div className="hidden min-w-0 flex-1 basis-[320px] sm:block">
              <p className="inline-flex flex-wrap items-center gap-2 text-[13px] font-bold uppercase tracking-[0.12em] text-ink-soft sm:text-[11px] sm:tracking-[0.16em]">
                <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
                {activeWorkspace.name}
              </p>
              <h1 className="mt-0.5 font-display text-[22px] font-semibold leading-[1.08] tracking-[-0.025em] text-ink sm:mt-1 sm:text-[30px]">
                Make room for{' '}
                <span className="italic text-ember-strong">work that matters.</span>
              </h1>
              <p className="mt-0.5 hidden max-w-[640px] break-words text-[13.5px] leading-snug text-ink-soft sm:block">
                {activeWorkspace.description ||
                  'A calm place to plan projects, move work forward, and see what needs attention next.'}
              </p>
            </div>
            <div className="kando-chip-row flex w-full flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 sm:w-auto sm:flex-wrap sm:gap-2 sm:overflow-visible sm:pb-0">
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-ink px-2.5 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f] sm:h-10 sm:gap-2 sm:px-4 sm:text-[13.5px]"
              >
                <Plus size={16} aria-hidden="true" />
                New board
              </button>
              <button
                type="button"
                onClick={onNewFromTemplate}
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[13px] font-bold text-ink transition hover:bg-canvas sm:h-10 sm:gap-2 sm:px-3.5 sm:text-[13.5px]"
              >
                <LayoutTemplate size={15} aria-hidden="true" />
                <span className="sm:hidden">Template</span>
                <span className="hidden sm:inline">New from template</span>
              </button>
              <button
                type="button"
                onClick={onOpenTrelloImport}
                aria-label="Import from Trello"
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[13px] font-bold text-ink transition hover:bg-canvas sm:h-10 sm:gap-2 sm:px-3.5 sm:text-[13.5px]"
              >
                <Import size={15} aria-hidden="true" />
                <span className="sm:hidden">Import</span>
                <span className="hidden sm:inline">Import from Trello</span>
              </button>
            </div>
          </div>

          <div
            aria-label="Workspace pulse"
            className="mt-2 hidden items-center gap-x-3 gap-y-1 overflow-hidden rounded-2xl border border-line bg-paper/80 px-3 py-1.5 sm:mt-2.5 sm:flex sm:flex-wrap sm:gap-y-1.5"
          >
            <span className="hidden items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted sm:inline-flex">
              <Sparkles size={13} aria-hidden="true" className="text-ember-strong" />
              Workspace pulse
            </span>
            {stats.map((stat) => (
              <span key={stat.label} className="inline-flex items-baseline gap-1.5">
                <stat.icon size={13} aria-hidden="true" className="self-center text-muted" />
                <span className="hidden text-[11px] font-bold uppercase tracking-[0.06em] text-muted sm:inline">
                  {stat.label}
                </span>
                <span className="font-display text-[20px] font-semibold leading-none tracking-[-0.02em] text-ink">
                  {stat.value}
                </span>
              </span>
            ))}
            <span className="hidden w-full min-w-0 flex-1 basis-full items-center gap-1.5 sm:ml-auto sm:flex sm:w-auto sm:min-w-[140px] sm:max-w-[220px] sm:basis-auto">
              <span className="whitespace-nowrap text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                Checklist {progressPercent}%
              </span>
              <span className="h-2 min-w-[48px] flex-1 overflow-hidden rounded-full bg-canvas" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-ember-solid transition-all duration-500"
                  style={{ width: `${progressPercent}%` }}
                />
              </span>
              <span className="whitespace-nowrap text-[11px] font-semibold text-muted">
                {stepsDone}/{stepsTotal}
              </span>
            </span>
            <span
              data-testid="saved-locally"
              className="ml-auto hidden items-center gap-1.5 text-[11px] font-semibold text-muted sm:inline-flex"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-fern" aria-hidden="true" />
              {teamMode ? 'Synced to your workspace' : 'Saved locally'}
            </span>
          </div>
        </div>
      </section>

      {/* Boards */}
      <section className="relative w-full flex-1 px-4 pb-5 pt-2 sm:px-6 sm:pt-4 lg:px-8 2xl:px-12">
        <button
          type="button"
          data-testid="home-learn-entry"
          onClick={onOpenLearn}
          className="group relative mb-3 flex w-full items-center gap-3 overflow-hidden rounded-[22px] border border-line bg-paper/85 p-3 text-left shadow-card transition hover:-translate-y-0.5 hover:border-line-strong hover:bg-paper hover:shadow-lift sm:mb-4 sm:gap-4 sm:p-3.5"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-1/2 bg-[radial-gradient(circle_at_80%_20%,rgba(212,82,45,0.12),transparent_55%)]"
          />
          <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-ember-soft text-ember-strong sm:h-12 sm:w-12">
            <BookOpen size={20} aria-hidden="true" />
          </span>
          <span className="relative min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-display text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink sm:text-[21px]">
                Learn Kando
              </span>
              <span className="rounded-full bg-ember-soft px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-ember-strong">
                Guide
              </span>
            </span>
            <span className="mt-0.5 block text-[12px] font-semibold leading-snug text-muted sm:text-[12.5px]">
              Short lessons, real clips and practical tips for every part of Kando.
            </span>
          </span>
          <span className="relative hidden shrink-0 items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-[12px] font-bold text-ink shadow-sm sm:inline-flex">
            Open guide
            <ArrowUpRight
              size={14}
              aria-hidden="true"
              className="text-ember-strong transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </span>
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface text-ember-strong shadow-sm sm:hidden">
            <ArrowUpRight size={16} aria-hidden="true" />
          </span>
        </button>
        {recentBoards.length > 0 && filter === 'all' ? (
          <div className="mb-3 hidden md:block">
            <h2 className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted">
              Recently viewed boards
            </h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {recentBoards.map((board) => {
                const background = getBackground(board.background);
                return (
                  <button
                    key={board.id}
                    type="button"
                    onClick={() => onOpenBoard(board.id)}
                    aria-label={`Open recent board: ${board.title}`}
                    className="group inline-flex min-h-9 max-w-full items-center gap-2.5 rounded-full border border-line bg-surface py-1 pl-1 pr-3.5 text-left shadow-sm transition hover:bg-canvas"
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full text-white"
                      style={{ background: background.css }}
                      aria-hidden="true"
                    >
                      <BoardArt art={background.art} className="h-full w-full" />
                    </span>
                    <span className="min-w-0 break-words text-left text-[13.5px] font-bold leading-snug text-ink">{board.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 md:items-end md:gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[23px] font-semibold tracking-[-0.025em] text-ink sm:text-[28px]">
                Your boards
              </h2>
              <span className="rounded-full border border-line bg-surface/70 px-2.5 py-0.5 text-[12px] font-bold text-ink-soft">
                {activeBoards.length}
              </span>
            </div>
            <p className="mt-0.5 hidden text-sm text-muted sm:block">
              Pick up where you left off, or start something new.
            </p>
          </div>

          <div className="hidden flex-wrap items-center gap-2 md:flex">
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
          </div>
          <div className="md:hidden">
            <MobileFilterButton
              label="Filter"
              activeCount={(filter !== 'all' ? 1 : 0) + (collections.length > 0 && grouping === 'all' ? 1 : 0)}
              expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen(true)}
            />
          </div>
        </div>
        <MobileChipsRow
          items={[
            ...(filter === 'starred'
              ? [{ key: 'starred', label: 'Starred', onRemove: () => setFilter('all') }]
              : []),
            ...(collections.length > 0 && grouping === 'all'
              ? [{ key: 'all-boards', label: 'All boards', onRemove: () => setGrouping('collections') }]
              : []),
          ]}
        />

        {activeBoards.length === 0 ? (
          <div className="mt-7 rounded-[32px] border border-line bg-surface/70 px-5 py-9 text-center shadow-card sm:px-10 sm:py-12">
            <EmptyWorkspaceIllustration className="mx-auto w-full max-w-[340px]" />
            <h3 className="mt-5 font-display text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              A clear desk starts here.
            </h3>
            <p className="mx-auto mt-2 max-w-[440px] text-sm leading-relaxed text-ink-soft">
              Create your first board and shape it around the way you work. Or start from a ready
              template.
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
              {showDemoReset && onRequestReset ? (
                <button
                  type="button"
                  onClick={onRequestReset}
                  className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-sm font-semibold text-ink transition hover:bg-canvas sm:w-auto"
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  Restore sample boards
                </button>
              ) : null}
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
          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {collectionSections.map((section) => {
              const collapsed = Boolean(collapsedSections[section.id]);
              return (
                <section
                  key={section.id}
                  aria-label={`Collection: ${section.name}`}
                  className="min-w-0 rounded-[24px] border border-line bg-paper/70 p-4 shadow-card"
                >
                  <button
                    type="button"
                    aria-expanded={!collapsed}
                    onClick={() =>
                      setCollapsedSections((previous) => ({
                        ...previous,
                        [section.id]: !previous[section.id],
                      }))
                    }
                    className="kando-collection-toggle flex w-full items-center gap-2 rounded-xl py-0.5 text-left transition hover:text-ink"
                  >
                    {collapsed ? (
                      <ChevronRight size={18} aria-hidden="true" className="text-muted" />
                    ) : (
                      <ChevronDown size={18} aria-hidden="true" className="text-muted" />
                    )}
                    <FolderKanban size={16} aria-hidden="true" className="text-ember-strong" />
                    <h3 className="min-w-0 flex-1 break-words text-left font-display text-[18px] font-semibold tracking-[-0.015em] text-ink sm:text-[21px]">
                      {section.name}
                    </h3>
                    <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11.5px] font-bold text-ink-soft">
                      {section.boards.length}
                    </span>
                  </button>
                  {!collapsed ? (
                    section.boards.length === 0 ? (
                      <p className="mt-3 rounded-2xl border border-dashed border-line-strong bg-surface/60 px-3 py-4 text-[13px] leading-relaxed text-muted">
                        No boards in this collection yet. Move a board here from its board menu
                        (⋯ → Move to collection).
                      </p>
                    ) : (
                      <div className="mt-2 grid grid-cols-1 gap-x-4 gap-y-3 sm:mt-3 sm:gap-y-5">
                        {section.boards.map(renderBoardCard)}
                      </div>
                    )
                  ) : null}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-x-5 gap-y-4 sm:mt-5 sm:gap-y-7 md:grid-cols-2 xl:grid-cols-3">
            {visibleBoards.map(renderBoardCard)}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="px-4 pb-7 sm:px-6 lg:px-8 2xl:px-12">
        <div className="flex w-full flex-col gap-3 border-t border-ink/10 pb-4 pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          {teamMode ? (
            <p className="inline-flex items-center gap-2" data-testid="home-mode-note">
              <CloudCheck size={14} aria-hidden="true" />
              Your boards sync to your workspace.
            </p>
          ) : (
            <p className="inline-flex items-center gap-2" data-testid="home-mode-note">
              <Lock size={14} aria-hidden="true" />
              Local-first. Your boards stay in this browser.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {showDemoReset && onRequestReset ? (
              <button
                type="button"
                onClick={onRequestReset}
                className="inline-flex items-center gap-1.5 font-semibold text-ink-soft underline-offset-4 transition hover:text-ink hover:underline"
              >
                <RotateCcw size={13} aria-hidden="true" />
                Reset sample data
              </button>
            ) : null}
            <span data-testid="home-version" className="font-semibold text-muted">
              Kando · v{appVersion}
            </span>
          </div>
        </div>
      </footer>

      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Filter boards"
          footer={
            <MobileSheetFooter
              onReset={() => {
                setFilter('all');
                setGrouping('collections');
                setCollapsedSections({});
              }}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-5">
            {activeBoards.length > 0 ? (
              <div>
                <p className="mb-2 text-[13px] font-bold text-ink-soft">Show boards</p>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Filter boards mobile">
                  {[
                    { id: 'all' as const, label: 'All', icon: LayoutGrid },
                    { id: 'starred' as const, label: 'Starred', icon: Star },
                  ].map((option) => {
                    const selected = filter === option.id;
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setFilter(option.id)}
                        className={`inline-flex h-12 items-center justify-center gap-2 rounded-2xl border text-[14px] font-bold transition ${
                          selected
                            ? 'border-ink bg-ink text-paper'
                            : 'border-line bg-surface text-ink'
                        }`}
                      >
                        <Icon size={16} aria-hidden="true" />
                        {option.label}
                        {option.id === 'starred' && starredCount > 0 ? (
                          <span className="rounded-full bg-paper/20 px-1.5 text-[12px] leading-5">
                            {starredCount}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            {collections.length > 0 && filter === 'all' ? (
              <div>
                <p className="mb-2 text-[13px] font-bold text-ink-soft">Group boards</p>
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Group boards mobile">
                  {[
                    { id: 'collections' as const, label: 'By collection' },
                    { id: 'all' as const, label: 'All boards' },
                  ].map((option) => {
                    const selected = grouping === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setGrouping(option.id)}
                        className={`inline-flex h-12 items-center justify-center rounded-2xl border px-2 text-[14px] font-bold transition ${
                          selected
                            ? 'border-ink bg-ink text-paper'
                            : 'border-line bg-surface text-ink'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
        </MobileSheet>
      ) : null}
    </div>
  );
}
