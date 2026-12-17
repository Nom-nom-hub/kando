import type { KandoState } from '../types';

export const SYNC_CHANNEL_NAME = 'kando-sync';

export interface SyncMessage {
  type: 'state';
  sourceId: string;
  state: KandoState;
}

export interface SyncHandle {
  sourceId: string;
  broadcast: (state: KandoState) => void;
  close: () => void;
}

/**
 * Opens a BroadcastChannel for live cross-tab sync. Returns null when the
 * browser does not support BroadcastChannel.
 */
export function openSyncChannel(onState: (state: KandoState) => void): SyncHandle | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  let channel: BroadcastChannel;
  try {
    channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
  } catch {
    return null;
  }
  const sourceId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  channel.onmessage = (event: MessageEvent<SyncMessage>) => {
    const data = event.data;
    if (!data || data.type !== 'state' || data.sourceId === sourceId) return;
    if (data.state && typeof data.state === 'object') onState(data.state);
  };

  return {
    sourceId,
    broadcast(state: KandoState) {
      try {
        channel.postMessage({ type: 'state', sourceId, state } satisfies SyncMessage);
      } catch {
        // A failed broadcast should never break saving.
      }
    },
    close() {
      try {
        channel.close();
      } catch {
        // Ignore close errors.
      }
    },
  };
}

/** Returns the newer of two workspaces by updatedAt timestamp. */
export function pickNewerState(current: KandoState, incoming: KandoState): KandoState {
  const currentTime = Date.parse(current.updatedAt);
  const incomingTime = Date.parse(incoming.updatedAt);
  if (Number.isFinite(incomingTime) && (!Number.isFinite(currentTime) || incomingTime > currentTime)) {
    return incoming;
  }
  return current;
}
