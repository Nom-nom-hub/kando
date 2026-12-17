import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Columns3, Inbox as InboxIcon, CalendarDays } from 'lucide-react';
import {
  PANE_DIVIDER_WIDTH,
  PANE_MAX_WIDTH,
  PANE_MIN_WIDTH,
  PANE_ORDER,
  clampPaneWidth,
  type PaneId,
  type PaneLayout,
} from '../lib/paneLayout';

type DividerId = 'inbox-planner' | 'planner-board' | 'inbox-board';

interface WorkspacePanesProps {
  layout: PaneLayout;
  onTogglePane: (pane: PaneId) => void;
  onSetActivePane: (pane: PaneId) => void;
  onSetWidths: (partial: Partial<Pick<PaneLayout, 'inboxWidth' | 'plannerWidth'>>) => void;
  onResetWidths: () => void;
  onPersistLayout: () => void;
  inbox: ReactNode;
  planner: ReactNode;
  board: ReactNode;
}

interface PaneSlotProps {
  pane: PaneId;
  open: boolean;
  active: boolean;
  onActivate: () => void;
  children: ReactNode;
}

function PaneSlot({ pane, open, active, onActivate, children }: PaneSlotProps) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const exitTimerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (!mounted) {
        setMounted(true);
        setShown(false);
        frameRef.current = window.requestAnimationFrame(() => {
          frameRef.current = window.requestAnimationFrame(() => {
            frameRef.current = null;
            setShown(true);
          });
        });
      } else {
        setShown(true);
      }
    } else if (mounted) {
      setShown(false);
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        setMounted(false);
      }, 260);
    }
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };
    // Only react to open changes; mounted/shown are intentionally read from this render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(
    () => () => {
      if (exitTimerRef.current !== null) window.clearTimeout(exitTimerRef.current);
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  const shift = pane === 'board' ? 10 : -10;

  return (
    <div
      data-pane={pane}
      data-open={open ? 'true' : 'false'}
      data-active={open && active ? 'true' : 'false'}
      aria-hidden={!open}
      onPointerDown={open ? onActivate : undefined}
      onFocusCapture={open ? onActivate : undefined}
      className={`pane-cell relative min-h-0 min-w-0 overflow-hidden ${
        open ? '' : 'pointer-events-none'
      }`}
    >
      {mounted ? (
        <>
          <span
            aria-hidden="true"
            className="pane-active-bar pointer-events-none absolute inset-x-0 top-0 z-30 h-[2px] origin-left bg-ember-strong"
          />
          <div
            className="pane-content flex h-full min-h-0 min-w-0 flex-col"
            style={{
              opacity: shown ? 1 : 0,
              transform: shown ? 'none' : `translateX(${shift}px)`,
            }}
          >
            {children}
          </div>
        </>
      ) : null}
    </div>
  );
}

interface DividerProps {
  id: DividerId;
  testId: string;
  label: string;
  value: number;
  min: number;
  max: number;
  resizing: boolean;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onDoubleClick: () => void;
}

function PaneDivider({
  id,
  testId,
  label,
  value,
  min,
  max,
  resizing,
  onPointerDown,
  onKeyDown,
  onDoubleClick,
}: DividerProps) {
  return (
    <div className="flex h-full min-h-0 min-w-0 items-stretch justify-center">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={Math.round(value)}
        aria-valuemin={Math.round(min)}
        aria-valuemax={Math.round(max)}
        tabIndex={0}
        data-testid={testId}
        data-pane-divider={id}
        title="Drag to resize · Double-click to reset"
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDoubleClick={onDoubleClick}
        onDragStart={(event) => event.preventDefault()}
        className="group relative flex h-full w-full cursor-col-resize touch-none select-none items-stretch justify-center focus-visible:bg-ember-soft/60"
      >
        <span
          aria-hidden="true"
          className={`my-2 w-px rounded-full transition-[width,background-color] duration-200 ${
            resizing
              ? 'w-[3px] bg-ember-strong'
              : 'bg-line-strong group-hover:w-[3px] group-hover:bg-ember-strong'
          }`}
        />
      </div>
    </div>
  );
}

function estimateContainerWidth(): number {
  if (typeof window === 'undefined') return 1200;
  const sidebar = window.innerWidth >= 1280 ? 232 : 0;
  return Math.max(0, window.innerWidth - sidebar);
}

export function WorkspacePanes({
  layout,
  onTogglePane,
  onSetActivePane,
  onSetWidths,
  onResetWidths,
  onPersistLayout,
  inbox,
  planner,
  board,
}: WorkspacePanesProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() => estimateContainerWidth());
  const [animate, setAnimate] = useState(false);
  const [resizing, setResizing] = useState(false);
  const dragRef = useRef<{
    divider: DividerId;
    startX: number;
    startInbox: number;
    startPlanner: number;
    available: number;
    open: Record<PaneId, boolean>;
  } | null>(null);

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    const update = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setContainerWidth(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setAnimate(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(
    () => () => {
      document.documentElement.classList.remove('pane-resizing');
    },
    [],
  );

  const open = layout.open;
  const openCount = PANE_ORDER.filter((pane) => open[pane]).length;
  const div1 = open.inbox && open.planner ? PANE_DIVIDER_WIDTH : 0;
  const div2 = open.board && (open.inbox || open.planner) ? PANE_DIVIDER_WIDTH : 0;
  const available = Math.max(0, containerWidth - div1 - div2);

  let inboxW = 0;
  let plannerW = 0;
  let boardW = 0;

  if (openCount === 1) {
    if (open.inbox) inboxW = containerWidth;
    else if (open.planner) plannerW = containerWidth;
    else if (open.board) boardW = containerWidth;
  } else if (openCount > 1) {
    if (open.board) {
      let iw = open.inbox
        ? clampPaneWidth(layout.inboxWidth, PANE_MIN_WIDTH.inbox, PANE_MAX_WIDTH.inbox)
        : 0;
      let pw = open.planner
        ? clampPaneWidth(layout.plannerWidth, PANE_MIN_WIDTH.planner, PANE_MAX_WIDTH.planner)
        : 0;
      const maxSide = Math.max(0, available - PANE_MIN_WIDTH.board);
      if (iw + pw > maxSide) {
        const excess = iw + pw - maxSide;
        const plannerMin = open.planner ? PANE_MIN_WIDTH.planner : 0;
        const inboxMin = open.inbox ? PANE_MIN_WIDTH.inbox : 0;
        const takePlanner = Math.min(Math.max(0, pw - plannerMin), excess);
        pw -= takePlanner;
        let remain = excess - takePlanner;
        const takeInbox = Math.min(Math.max(0, iw - inboxMin), remain);
        iw -= takeInbox;
        remain -= takeInbox;
        if (remain > 0 && iw + pw > 0) {
          const scale = Math.max(0, maxSide) / (iw + pw);
          iw = Math.floor(iw * scale);
          pw = Math.floor(pw * scale);
        }
      }
      inboxW = iw;
      plannerW = pw;
      boardW = Math.max(0, available - iw - pw);
    } else if (open.inbox && open.planner) {
      const maxInbox = Math.max(
        PANE_MIN_WIDTH.inbox,
        Math.min(PANE_MAX_WIDTH.inbox, available - PANE_MIN_WIDTH.planner),
      );
      inboxW = clampPaneWidth(layout.inboxWidth, PANE_MIN_WIDTH.inbox, maxInbox);
      plannerW = Math.max(0, available - inboxW);
    } else if (open.inbox) {
      inboxW = available;
    } else if (open.planner) {
      plannerW = available;
    }
  }

  const tracks = [inboxW, div1, plannerW, div2, boardW];
  const gridTemplateColumns = tracks.map((value) => `${Math.max(0, Math.round(value))}px`).join(' ');

  const maxInboxForDiv1 = () => {
    const plannerNow = open.planner ? plannerW : 0;
    const limit = open.board
      ? available - plannerNow - PANE_MIN_WIDTH.board
      : available - PANE_MIN_WIDTH.planner;
    return Math.max(
      PANE_MIN_WIDTH.inbox,
      Math.min(PANE_MAX_WIDTH.inbox, limit),
    );
  };

  const maxPlannerForDiv2 = () => {
    const inboxNow = open.inbox ? inboxW : 0;
    return Math.max(
      PANE_MIN_WIDTH.planner,
      Math.min(PANE_MAX_WIDTH.planner, available - inboxNow - PANE_MIN_WIDTH.board),
    );
  };

  const maxInboxForDiv2 = () =>
    Math.max(
      PANE_MIN_WIDTH.inbox,
      Math.min(PANE_MAX_WIDTH.inbox, available - PANE_MIN_WIDTH.board),
    );

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, divider: DividerId) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is optional; window listeners still track the drag.
    }
    const drag = {
      divider,
      startX: event.clientX,
      startInbox: inboxW,
      startPlanner: plannerW,
      available,
      open: { ...open },
    };
    dragRef.current = drag;
    setResizing(true);
    document.documentElement.classList.add('pane-resizing');

    const handleMove = (moveEvent: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const delta = moveEvent.clientX - current.startX;
      if (current.divider === 'inbox-planner') {
        const limit = current.open.board
          ? current.available - current.startPlanner - PANE_MIN_WIDTH.board
          : current.available - PANE_MIN_WIDTH.planner;
        const max = Math.max(
          PANE_MIN_WIDTH.inbox,
          Math.min(PANE_MAX_WIDTH.inbox, limit),
        );
        onSetWidths({
          inboxWidth: clampPaneWidth(current.startInbox + delta, PANE_MIN_WIDTH.inbox, max),
        });
      } else if (current.divider === 'planner-board') {
        const inboxNow = current.open.inbox ? current.startInbox : 0;
        const max = Math.max(
          PANE_MIN_WIDTH.planner,
          Math.min(
            PANE_MAX_WIDTH.planner,
            current.available - inboxNow - PANE_MIN_WIDTH.board,
          ),
        );
        onSetWidths({
          plannerWidth: clampPaneWidth(
            current.startPlanner + delta,
            PANE_MIN_WIDTH.planner,
            max,
          ),
        });
      } else {
        const max = Math.max(
          PANE_MIN_WIDTH.inbox,
          Math.min(PANE_MAX_WIDTH.inbox, current.available - PANE_MIN_WIDTH.board),
        );
        onSetWidths({
          inboxWidth: clampPaneWidth(current.startInbox + delta, PANE_MIN_WIDTH.inbox, max),
        });
      }
    };

    const finish = () => {
      dragRef.current = null;
      setResizing(false);
      document.documentElement.classList.remove('pane-resizing');
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      onPersistLayout();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
  };

  const nudgeDivider = (divider: DividerId, direction: -1 | 1, large: boolean) => {
    const step = large ? 48 : 16;
    if (divider === 'inbox-planner') {
      onSetWidths({
        inboxWidth: clampPaneWidth(
          inboxW + direction * step,
          PANE_MIN_WIDTH.inbox,
          maxInboxForDiv1(),
        ),
      });
    } else if (divider === 'planner-board') {
      onSetWidths({
        plannerWidth: clampPaneWidth(
          plannerW + direction * step,
          PANE_MIN_WIDTH.planner,
          maxPlannerForDiv2(),
        ),
      });
    } else {
      onSetWidths({
        inboxWidth: clampPaneWidth(
          inboxW + direction * step,
          PANE_MIN_WIDTH.inbox,
          maxInboxForDiv2(),
        ),
      });
    }
    onPersistLayout();
  };

  const dividerKeyDown = (divider: DividerId) => (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      nudgeDivider(divider, -1, event.shiftKey);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      nudgeDivider(divider, 1, event.shiftKey);
    } else if (event.key === 'Home') {
      event.preventDefault();
      onResetWidths();
    }
  };

  const resetDivider = () => {
    onResetWidths();
  };

  const div1Active = open.inbox && open.planner;
  const div2Active = open.board && (open.inbox || open.planner);
  const div2Id: DividerId = open.planner ? 'planner-board' : 'inbox-board';
  const div2Label = open.planner
    ? 'Resize Planner and Board panes'
    : 'Resize Inbox and Board panes';
  const div2Value = open.planner ? plannerW : inboxW;
  const div2Min = open.planner ? PANE_MIN_WIDTH.planner : PANE_MIN_WIDTH.inbox;
  const div2Max = open.planner ? maxPlannerForDiv2() : maxInboxForDiv2();

  return (
    <div
      ref={containerRef}
      data-testid="workspace-panes"
      data-resizing={resizing ? 'true' : 'false'}
      data-active-pane={layout.active ?? ''}
      className={`workspace-panes relative grid min-h-0 min-w-0 flex-1 overflow-hidden bg-canvas ${
        animate ? 'workspace-panes--animate' : ''
      }`}
      style={{ gridTemplateColumns }}
    >
      <PaneSlot
        pane="inbox"
        open={open.inbox}
        active={layout.active === 'inbox'}
        onActivate={() => onSetActivePane('inbox')}
      >
        {inbox}
      </PaneSlot>

      <div className="relative min-h-0 min-w-0">
        {div1Active ? (
          <PaneDivider
            id="inbox-planner"
            testId="pane-divider-1"
            label="Resize Inbox and Planner panes"
            value={inboxW}
            min={PANE_MIN_WIDTH.inbox}
            max={maxInboxForDiv1()}
            resizing={resizing && dragRef.current?.divider === 'inbox-planner'}
            onPointerDown={(event) => beginDrag(event, 'inbox-planner')}
            onKeyDown={dividerKeyDown('inbox-planner')}
            onDoubleClick={resetDivider}
          />
        ) : null}
      </div>

      <PaneSlot
        pane="planner"
        open={open.planner}
        active={layout.active === 'planner'}
        onActivate={() => onSetActivePane('planner')}
      >
        {planner}
      </PaneSlot>

      <div className="relative min-h-0 min-w-0">
        {div2Active ? (
          <PaneDivider
            id={div2Id}
            testId="pane-divider-2"
            label={div2Label}
            value={div2Value}
            min={div2Min}
            max={div2Max}
            resizing={
              resizing &&
              (dragRef.current?.divider === 'planner-board' ||
                dragRef.current?.divider === 'inbox-board')
            }
            onPointerDown={(event) => beginDrag(event, div2Id)}
            onKeyDown={dividerKeyDown(div2Id)}
            onDoubleClick={resetDivider}
          />
        ) : null}
      </div>

      <PaneSlot
        pane="board"
        open={open.board}
        active={layout.active === 'board'}
        onActivate={() => onSetActivePane('board')}
      >
        {board}
      </PaneSlot>

      {openCount === 0 ? (
        <div
          data-testid="workspace-empty"
          className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-canvas px-6 text-center"
        >
          <div className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-ember-strong shadow-card">
            <Columns3 size={22} aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">
              All panes are hidden
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">
              Show Inbox, Planner or Board to bring the workspace back.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {PANE_ORDER.map((pane) => {
              const Icon = pane === 'inbox' ? InboxIcon : pane === 'planner' ? CalendarDays : Columns3;
              const label = pane === 'inbox' ? 'Inbox' : pane === 'planner' ? 'Planner' : 'Board';
              return (
                <button
                  key={pane}
                  type="button"
                  onClick={() => onTogglePane(pane)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-[13px] font-bold text-ink transition hover:bg-canvas"
                >
                  <Icon size={15} aria-hidden="true" />
                  Show {label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
