import { useMemo, useState } from 'react';
import { CalendarClock, ClipboardList, Flag, LayoutGrid } from 'lucide-react';
import type { KandoState } from '../types';
import { formatDueDate } from '../lib/date';
import { PRIORITY_LABELS } from '../lib/listSort';
import { MY_CARDS_GROUPS, groupMyCards, myCardsTotal } from '../lib/myCards';
import { getActiveWorkspace, getCurrentUserMember, getViewAsMember } from '../lib/roles';
import { priorityBadgeClass } from './CardExtras';
import { MobileChipsRow, MobileFilterButton, MobileSheet, MobileSheetFooter } from './MobileSheet';

interface MyCardsViewProps {
  workspace: KandoState;
  now: Date;
  onJump: (boardId: string, cardId: string) => void;
  onSetViewAs: (memberId: string | null) => void;
}

export function MyCardsView({ workspace, now, onJump, onSetViewAs }: MyCardsViewProps) {
  const activeWorkspace = getActiveWorkspace(workspace);
  const currentUser = getCurrentUserMember(workspace);
  const viewAs = getViewAsMember(workspace);
  const member = viewAs ?? currentUser;
  const [boardFilter, setBoardFilter] = useState('all');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  const boards = useMemo(
    () =>
      workspace.boards.filter(
        (board) => board.workspaceId === activeWorkspace.id && !board.archived,
      ),
    [workspace.boards, activeWorkspace.id],
  );
  const groups = useMemo(
    () => groupMyCards(workspace, member?.id ?? null, boardFilter, now),
    [workspace, member?.id, boardFilter, now],
  );
  const total = myCardsTotal(groups);

  return (
    <main className="kando-scroll min-h-0 flex-1 overflow-y-auto bg-canvas pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-10">
      <div className="mx-auto w-full max-w-[1240px] px-4 pt-3 sm:px-6 sm:pt-5 lg:px-8">
      <div className="flex items-center justify-between gap-2 md:items-end md:gap-4">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.17em] text-ink-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
            {activeWorkspace.name}
            <span className="mx-1 hidden h-1 w-1 rounded-full bg-ink/25 sm:inline-block" aria-hidden="true" />
            <span className="hidden text-muted sm:inline">Across boards</span>
          </p>
          <h1 className="mt-1 font-display text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink sm:mt-1.5 sm:text-[36px]">
            My cards
          </h1>
          <p className="mt-1.5 hidden max-w-[600px] text-[13.5px] leading-snug text-ink-soft sm:block">
            Cards assigned to{' '}
            <span className="font-bold text-ink">{member?.name ?? 'you'}</span>, grouped by when
            they are due. Click any card to jump straight to it.
          </p>
        </div>
        <div className="hidden flex-wrap items-center gap-2 md:flex">
          <label className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[12px] font-bold text-ink-soft">
            <ClipboardList size={14} aria-hidden="true" />
            <span className="sr-only">Member</span>
            <select
              aria-label="Member"
              value={viewAs?.id ?? ''}
              onChange={(event) => onSetViewAs(event.target.value || null)}
              className="h-8 rounded-full bg-transparent text-[13px] font-bold text-ink outline-none"
            >
              <option value="">{currentUser?.name ?? 'Me'} (me)</option>
              {activeWorkspace.members
                .filter((item) => item.id !== currentUser?.id)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.role}
                  </option>
                ))}
            </select>
          </label>
          <label className="flex h-10 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[12px] font-bold text-ink-soft">
            <LayoutGrid size={14} aria-hidden="true" />
            <span className="sr-only">Board filter</span>
            <select
              aria-label="Board filter"
              value={boardFilter}
              onChange={(event) => setBoardFilter(event.target.value)}
              className="h-8 rounded-full bg-transparent text-[13px] font-bold text-ink outline-none"
            >
              <option value="all">All boards</option>
              {boards.map((board) => (
                <option key={board.id} value={board.id}>
                  {board.title}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="md:hidden">
          <MobileFilterButton
            label="Filter"
            activeCount={(boardFilter !== 'all' ? 1 : 0) + (viewAs ? 1 : 0)}
            expanded={mobileFilterOpen}
            onClick={() => setMobileFilterOpen(true)}
          />
        </div>
      </div>
      <div className="-mx-4">
        <MobileChipsRow
          items={[
            ...(viewAs ? [{ key: 'member', label: `View as ${viewAs.name}`, onRemove: () => onSetViewAs(null) }] : []),
            ...(boardFilter !== 'all'
              ? [{
                  key: 'board',
                  label: boards.find((board) => board.id === boardFilter)?.title ?? 'Board',
                  onRemove: () => setBoardFilter('all'),
                }]
              : []),
          ]}
        />
      </div>

      {total === 0 ? (
        <div className="mt-4 rounded-[26px] border border-dashed border-ink/15 bg-surface/70 px-6 py-10 text-center shadow-card sm:mt-6">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-muted">
            <ClipboardList size={22} aria-hidden="true" />
          </div>
          <h2 className="mt-3 font-display text-[26px] font-semibold tracking-[-0.02em] text-ink">
            Nothing assigned yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-[420px] text-sm leading-relaxed text-muted">
            Assign {member?.name ?? 'yourself'} to cards on any board, and they will show up here
            grouped by due date.
          </p>
        </div>
      ) : (
        <div className="mt-4 space-y-5 sm:mt-6 sm:space-y-6">
          {MY_CARDS_GROUPS.map((group) => {
            const items = groups[group.id];
            return (
              <section key={group.id} aria-labelledby={`my-cards-${group.id}`}>
                <div className="flex items-center gap-2.5">
                  <h2
                    id={`my-cards-${group.id}`}
                    className="font-display text-[21px] font-semibold tracking-[-0.02em] text-ink sm:text-[24px]"
                  >
                    {group.label}
                  </h2>
                  <span className="rounded-full border border-line bg-surface/70 px-2.5 py-0.5 text-[12px] font-bold text-ink-soft">
                    {items.length}
                  </span>
                </div>
                {items.length === 0 ? (
                  <p className="mt-2 text-[13px] font-semibold text-muted">Nothing here.</p>
                ) : (
                  <ul className="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                    {items.map((item) => (
                      <li key={`${item.boardId}-${item.cardId}`}>
                        <button
                          type="button"
                          onClick={() => onJump(item.boardId, item.cardId)}
                          aria-label={`Open card: ${item.cardTitle}`}
                          className="group flex h-full w-full flex-col rounded-[20px] border border-line bg-surface p-3.5 text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-lift sm:p-4"
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0 flex-1 text-[14px] font-bold leading-snug text-ink">
                              {item.cardTitle}
                            </span>
                            {item.priority !== 'none' ? (
                              <span
                                className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-lg px-2 text-[10.5px] font-bold ${priorityBadgeClass(item.priority)}`}
                              >
                                <Flag size={11} aria-hidden="true" />
                                {PRIORITY_LABELS[item.priority]}
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-semibold text-muted">
                            <span className="inline-flex items-center gap-1">
                              <LayoutGrid size={12} aria-hidden="true" />
                              {item.boardTitle} · {item.listTitle}
                            </span>
                            {item.dueDate ? (
                              <span className="inline-flex items-center gap-1">
                                <CalendarClock size={12} aria-hidden="true" />
                                {formatDueDate(item.dueDate, now)}
                                {item.dueDone ? ' · done' : ''}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
      </div>
      {mobileFilterOpen ? (
        <MobileSheet
          onClose={() => setMobileFilterOpen(false)}
          title="Filter my cards"
          footer={
            <MobileSheetFooter
              onReset={() => {
                setBoardFilter('all');
                onSetViewAs(null);
              }}
              onApply={() => setMobileFilterOpen(false)}
              resetLabel="Reset"
              applyLabel="Apply"
            />
          }
        >
          <div className="space-y-4">
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Member</span>
              <select
                aria-label="Member filter phone"
                value={viewAs?.id ?? ''}
                onChange={(event) => onSetViewAs(event.target.value || null)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                <option value="">{currentUser?.name ?? 'Me'} (me)</option>
                {activeWorkspace.members
                  .filter((item) => item.id !== currentUser?.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.role}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[13px] font-bold text-ink-soft">Board</span>
              <select
                aria-label="Board filter phone"
                value={boardFilter}
                onChange={(event) => setBoardFilter(event.target.value)}
                className="mt-1.5 h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-bold text-ink focus:border-ember-strong"
              >
                <option value="all">All boards</option>
                {boards.map((board) => (
                  <option key={board.id} value={board.id}>
                    {board.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </MobileSheet>
      ) : null}
    </main>
  );
}
