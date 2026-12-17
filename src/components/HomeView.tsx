import { useRef, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Columns3,
  Image as ImageIcon,
  LayoutGrid,
  Lock,
  PencilLine,
  Plus,
  RotateCcw,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type { Board, KandoState } from '../types';
import { getBackground } from '../lib/backgrounds';
import {
  getBoardCardCount,
  renameBoard,
  toggleBoardStar,
} from '../lib/boardState';
import { toISODate } from '../lib/date';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { BoardArt, EmptyWorkspaceIllustration } from './Brand';
import { EditableTitle, type EditableTitleHandle } from './EditableTitle';

interface HomeViewProps {
  workspace: KandoState;
  onOpenBoard: (boardId: string) => void;
  onNewBoard: () => void;
  onUpdate: (updater: (state: KandoState) => KandoState) => void;
  onChangeCover: (board: Board) => void;
  onRequestDeleteBoard: (board: Board) => void;
  onRequestReset: () => void;
}

function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

interface BoardCardProps {
  board: Board;
  onOpen: () => void;
  onUpdate: (updater: (state: KandoState) => KandoState) => void;
  onChangeCover: () => void;
  onRequestDelete: () => void;
}

function BoardCard({
  board,
  onOpen,
  onUpdate,
  onChangeCover,
  onRequestDelete,
}: BoardCardProps) {
  const titleRef = useRef<EditableTitleHandle>(null);
  const background = getBackground(board.background);
  const cardCount = getBoardCardCount(board);
  const listCount = board.lists.length;

  const toggleStar = () => onUpdate((state) => toggleBoardStar(state, board.id));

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
    {
      label: board.starred ? 'Unstar board' : 'Star board',
      icon: <Star size={15} fill={board.starred ? 'currentColor' : 'none'} />,
      onSelect: toggleStar,
    },
    {
      label: 'Delete board',
      icon: <Trash2 size={15} />,
      danger: true,
      separatorBefore: true,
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
            onSave={(title) => onUpdate((state) => renameBoard(state, board.id, title))}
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
            {board.starred ? (
              <span className="inline-flex items-center gap-1 text-ember-strong">
                <Star size={12} aria-hidden="true" fill="currentColor" />
                Starred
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
  onUpdate,
  onChangeCover,
  onRequestDeleteBoard,
  onRequestReset,
}: HomeViewProps) {
  const [filter, setFilter] = useState<'all' | 'starred'>('all');
  const { boards } = workspace;

  const totalCards = boards.reduce((sum, board) => sum + getBoardCardCount(board), 0);
  const starredCount = boards.filter((board) => board.starred).length;
  const today = toISODate(new Date());
  let dueSoon = 0;
  let stepsDone = 0;
  let stepsTotal = 0;
  for (const board of boards) {
    for (const list of board.lists) {
      for (const card of list.cards) {
        if (card.dueDate && card.dueDate <= today) dueSoon += 1;
        for (const item of card.checklist) {
          stepsTotal += 1;
          if (item.done) stepsDone += 1;
        }
      }
    }
  }
  const progressPercent = stepsTotal === 0 ? 0 : Math.round((stepsDone / stepsTotal) * 100);
  const visibleBoards = filter === 'starred' ? boards.filter((board) => board.starred) : boards;

  const stats = [
    { label: 'Boards', value: boards.length, icon: LayoutGrid },
    { label: 'Cards', value: totalCards, icon: StickyNote },
    { label: 'Starred', value: starredCount, icon: Star },
    { label: 'Due or overdue', value: dueSoon, icon: CalendarClock },
  ];

  return (
    <div className="flex min-h-dvh flex-col overflow-x-clip">
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
          <div className="absolute -right-28 -top-32 h-[460px] w-[460px] rounded-full bg-[radial-gradient(circle_at_center,rgba(240,154,126,0.52),rgba(240,154,126,0)_66%)]" />
          <div className="absolute -left-36 top-28 h-[380px] w-[380px] rounded-full bg-[radial-gradient(circle_at_center,rgba(150,186,76,0.28),rgba(150,186,76,0)_66%)]" />
          <div className="hero-grain absolute right-0 top-0 h-72 w-1/2 opacity-45 [mask-image:linear-gradient(to_left,black,transparent)]" />
        </div>

        <div className="relative mx-auto grid w-full max-w-[1360px] gap-8 px-4 pb-8 pt-8 sm:px-6 sm:pb-9 sm:pt-10 lg:grid-cols-[minmax(0,1fr)_372px] lg:items-center lg:gap-12 lg:px-8 lg:pb-10 lg:pt-11">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
              <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
              Your workspace
              <span className="mx-1 h-1 w-1 rounded-full bg-ink/25" aria-hidden="true" />
              <span className="text-muted">Local-first kanban</span>
            </p>
            <h1 className="mt-4 font-display text-[40px] font-semibold leading-[0.99] tracking-[-0.038em] text-ink sm:text-[52px] xl:text-[60px]">
              Make room for
              <span className="block italic text-ember-strong">work that matters.</span>
            </h1>
            <p className="mt-4 max-w-[540px] text-[15px] leading-relaxed text-ink-soft sm:text-[16px]">
              Kando is a calm place to plan projects, move work forward, and see what needs
              attention next. No account. No noise. Just your boards.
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
              <span className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-muted">
                <Lock size={14} aria-hidden="true" />
                Saves automatically in this browser
              </span>
            </div>
          </div>

          <aside className="relative hidden lg:block" aria-label="Workspace overview">
            <div className="relative rounded-[30px] border border-white/80 bg-white/60 p-5 shadow-[0_24px_60px_-28px_rgba(28,35,31,0.3)] backdrop-blur-xl">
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
                  <div
                    key={stat.label}
                    className="rounded-[20px] border border-white/80 bg-white/75 p-3"
                  >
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
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
                Your boards
              </h2>
              <span className="rounded-full border border-ink/10 bg-white/60 px-2.5 py-0.5 text-[12px] font-bold text-ink-soft">
                {boards.length}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted">
              Pick up where you left off, or start something new.
            </p>
          </div>

          {boards.length > 0 ? (
            <div
              className="flex items-center gap-1 rounded-full border border-ink/10 bg-white/60 p-1"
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
                    : 'text-ink-soft hover:bg-white hover:text-ink'
                }`}
              >
                All boards
              </button>
              <button
                type="button"
                aria-pressed={filter === 'starred'}
                onClick={() => setFilter('starred')}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                  filter === 'starred'
                    ? 'bg-ink text-paper shadow-sm'
                    : 'text-ink-soft hover:bg-white hover:text-ink'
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
        </div>

        {boards.length === 0 ? (
          <div className="mt-7 rounded-[32px] border border-white/80 bg-white/55 px-5 py-9 text-center shadow-[0_22px_60px_-34px_rgba(28,35,31,0.32)] sm:px-10 sm:py-12">
            <EmptyWorkspaceIllustration className="mx-auto w-full max-w-[340px]" />
            <h3 className="mt-5 font-display text-[30px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              A clear desk starts here.
            </h3>
            <p className="mx-auto mt-2 max-w-[440px] text-sm leading-relaxed text-ink-soft">
              Create your first board and shape it around the way you work. Or bring back the
              sample boards if you would like to look around first.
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
                onClick={onRequestReset}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-white px-6 text-sm font-semibold text-ink transition hover:bg-canvas sm:w-auto"
              >
                <RotateCcw size={16} aria-hidden="true" />
                Restore sample boards
              </button>
            </div>
          </div>
        ) : visibleBoards.length === 0 ? (
          <div className="mt-7 rounded-[30px] border border-dashed border-ink/15 bg-white/40 px-6 py-12 text-center">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white text-ember-strong shadow-card">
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
        ) : (
          <div className="mt-7 grid grid-cols-1 gap-x-5 gap-y-8 md:grid-cols-2 xl:grid-cols-3 xl:gap-x-6">
            {visibleBoards.map((board) => (
              <BoardCard
                key={board.id}
                board={board}
                onOpen={() => onOpenBoard(board.id)}
                onUpdate={onUpdate}
                onChangeCover={() => onChangeCover(board)}
                onRequestDelete={() => onRequestDeleteBoard(board)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Footer */}
      <footer className="px-4 pb-7 sm:px-6 lg:px-8">
        <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-3 border-t border-ink/10 pt-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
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
            <span className="font-semibold text-muted">Kando · v1.0</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
