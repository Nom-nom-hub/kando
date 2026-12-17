import type { KandoState } from '../types';

export interface HistoryEntry {
  state: KandoState;
  label: string;
}

export interface History {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const HISTORY_LIMIT = 80;

export function emptyHistory(): History {
  return { past: [], future: [] };
}

/** Records the state before an edit and clears any redo branch. */
export function recordHistory(history: History, previous: KandoState, label: string): History {
  const past = [...history.past, { state: previous, label }];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, future: [] };
}

export interface HistoryStep {
  history: History;
  state: KandoState;
  label: string;
}

export function undoHistory(history: History, current: KandoState): HistoryStep | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, { state: current, label: entry.label }],
    },
    state: entry.state,
    label: entry.label,
  };
}

export function redoHistory(history: History, current: KandoState): HistoryStep | null {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  return {
    history: {
      past: [...history.past, { state: current, label: entry.label }],
      future: history.future.slice(0, -1),
    },
    state: entry.state,
    label: entry.label,
  };
}

export function undoLabel(history: History): string | null {
  return history.past[history.past.length - 1]?.label ?? null;
}

export function redoLabel(history: History): string | null {
  return history.future[history.future.length - 1]?.label ?? null;
}
