import { useCallback, useEffect, useRef, useState } from 'react';

export type PaneId = 'inbox' | 'planner' | 'board';

export const PANE_ORDER: PaneId[] = ['inbox', 'planner', 'board'];

export const PANE_MIN_WIDTH: Record<PaneId, number> = {
  inbox: 220,
  planner: 230,
  board: 320,
};

export const PANE_MAX_WIDTH: Record<PaneId, number> = {
  inbox: 420,
  planner: 460,
  board: Number.POSITIVE_INFINITY,
};

export const PANE_DEFAULT_WIDTH: Record<'inbox' | 'planner', number> = {
  inbox: 250,
  planner: 260,
};

export const PANE_DIVIDER_WIDTH = 8;
/** Extra drag past a pane's resize limit that closes the pane like a drawer. */
export const PANE_CLOSE_SNAP = 64;
export const PANE_STORAGE_KEY = 'kando-workspace-panes-v1';

export interface PaneLayout {
  open: Record<PaneId, boolean>;
  inboxWidth: number;
  plannerWidth: number;
  active: PaneId | null;
}

export function defaultPaneLayout(): PaneLayout {
  return {
    open: { inbox: true, planner: true, board: true },
    inboxWidth: PANE_DEFAULT_WIDTH.inbox,
    plannerWidth: PANE_DEFAULT_WIDTH.planner,
    active: 'board',
  };
}

export function clampPaneWidth(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function readWidth(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.round(clampPaneWidth(value, min, max));
}

export function loadPaneLayout(): PaneLayout {
  const fallback = defaultPaneLayout();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PANE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PaneLayout> | null;
    if (!parsed || typeof parsed !== 'object') return fallback;
    const open = {
      inbox: typeof parsed.open?.inbox === 'boolean' ? parsed.open.inbox : true,
      planner: typeof parsed.open?.planner === 'boolean' ? parsed.open.planner : true,
      board: typeof parsed.open?.board === 'boolean' ? parsed.open.board : true,
    };
    let active: PaneId | null =
      parsed.active === 'inbox' || parsed.active === 'planner' || parsed.active === 'board'
        ? parsed.active
        : 'board';
    if (active && !open[active]) {
      const remaining = PANE_ORDER.filter((pane) => open[pane]);
      active = remaining.includes('board') ? 'board' : (remaining[0] ?? null);
    }
    return {
      open,
      inboxWidth: readWidth(
        parsed.inboxWidth,
        PANE_DEFAULT_WIDTH.inbox,
        PANE_MIN_WIDTH.inbox,
        PANE_MAX_WIDTH.inbox,
      ),
      plannerWidth: readWidth(
        parsed.plannerWidth,
        PANE_DEFAULT_WIDTH.planner,
        PANE_MIN_WIDTH.planner,
        PANE_MAX_WIDTH.planner,
      ),
      active,
    };
  } catch {
    return fallback;
  }
}

export function savePaneLayout(layout: PaneLayout): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PANE_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Private mode or blocked storage: the layout still works for this session.
  }
}

export function usePaneLayout() {
  const [layout, setLayout] = useState<PaneLayout>(() => loadPaneLayout());
  const layoutRef = useRef(layout);

  const apply = useCallback((next: PaneLayout, persist = true) => {
    layoutRef.current = next;
    setLayout(next);
    if (persist) savePaneLayout(next);
  }, []);

  const setPaneOpen = useCallback(
    (pane: PaneId, open: boolean) => {
      const previous = layoutRef.current;
      if (previous.open[pane] === open) {
        if (open && previous.active !== pane) {
          apply({ ...previous, active: pane });
        }
        return;
      }
      const nextOpen = { ...previous.open, [pane]: open };
      let active = previous.active;
      if (open) {
        active = pane;
      } else if (active === pane) {
        const remaining = PANE_ORDER.filter((item) => nextOpen[item]);
        active = remaining.includes('board') ? 'board' : (remaining[0] ?? null);
      }
      apply({ ...previous, open: nextOpen, active });
    },
    [apply],
  );

  const togglePane = useCallback(
    (pane: PaneId) => {
      setPaneOpen(pane, !layoutRef.current.open[pane]);
    },
    [setPaneOpen],
  );

  const setActivePane = useCallback(
    (pane: PaneId) => {
      const previous = layoutRef.current;
      if (previous.active === pane) return;
      apply({ ...previous, active: pane });
    },
    [apply],
  );

  const setWidths = useCallback(
    (partial: Partial<Pick<PaneLayout, 'inboxWidth' | 'plannerWidth'>>) => {
      const previous = layoutRef.current;
      const next: PaneLayout = {
        ...previous,
        inboxWidth:
          partial.inboxWidth === undefined
            ? previous.inboxWidth
            : Math.round(
                clampPaneWidth(
                  partial.inboxWidth,
                  PANE_MIN_WIDTH.inbox,
                  PANE_MAX_WIDTH.inbox,
                ),
              ),
        plannerWidth:
          partial.plannerWidth === undefined
            ? previous.plannerWidth
            : Math.round(
                clampPaneWidth(
                  partial.plannerWidth,
                  PANE_MIN_WIDTH.planner,
                  PANE_MAX_WIDTH.planner,
                ),
              ),
      };
      if (
        next.inboxWidth === previous.inboxWidth &&
        next.plannerWidth === previous.plannerWidth
      ) {
        return;
      }
      apply(next, false);
    },
    [apply],
  );

  const resetWidths = useCallback(() => {
    apply({
      ...layoutRef.current,
      inboxWidth: PANE_DEFAULT_WIDTH.inbox,
      plannerWidth: PANE_DEFAULT_WIDTH.planner,
    });
  }, [apply]);

  const persist = useCallback(() => {
    savePaneLayout(layoutRef.current);
  }, []);

  return {
    layout,
    togglePane,
    setPaneOpen,
    setActivePane,
    setWidths,
    resetWidths,
    persist,
  };
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}
