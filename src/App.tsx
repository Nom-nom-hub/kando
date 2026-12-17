import { useCallback, useEffect, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { BackgroundId, CardSearchResult, KandoState } from './types';
import { BACKGROUNDS } from './lib/backgrounds';
import {
  createBoard,
  deleteBoard,
  deleteCard,
  deleteList,
  findCard,
  getBoardCardCount,
  makeId,
  renameBoard,
  setBoardBackground,
  setDisplayName,
} from './lib/boardState';
import { createSampleWorkspace } from './lib/sampleData';
import { loadWorkspace, saveWorkspace } from './lib/storage';
import { AppHeader } from './components/AppHeader';
import { BoardView } from './components/BoardView';
import {
  CoverPickerDialog,
  CreateBoardDialog,
  type NewBoardInput,
} from './components/BoardDialogs';
import { LogoMark } from './components/Brand';
import { HomeView } from './components/HomeView';
import { ConfirmDialog } from './components/Modal';
import { SettingsDialog } from './components/SettingsDialog';
import { Toast, type ToastData } from './components/Toast';

type Route = { name: 'home' } | { name: 'board'; boardId: string };

function parseHash(hash: string): Route {
  const match = /^#\/board\/([^/?#]+)/.exec(hash);
  if (match) {
    try {
      return { name: 'board', boardId: decodeURIComponent(match[1]) };
    } catch {
      return { name: 'home' };
    }
  }
  return { name: 'home' };
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export default function App() {
  const [workspace, setWorkspace] = useState<KandoState | null>(null);
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [storageError, setStorageError] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [coverBoardId, setCoverBoardId] = useState<string | null>(null);
  const [deleteBoardId, setDeleteBoardId] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const [focusRequest, setFocusRequest] = useState<{ cardId: string; nonce: number } | null>(null);
  const focusCounterRef = useRef(0);

  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const navigateHome = useCallback(() => {
    setRoute({ name: 'home' });
    if (window.location.hash && window.location.hash !== '#/') {
      window.location.hash = '/';
    }
  }, []);

  const navigateBoard = useCallback((boardId: string) => {
    setRoute({ name: 'board', boardId });
    const nextHash = `#/board/${encodeURIComponent(boardId)}`;
    if (window.location.hash !== nextHash) window.location.hash = `/board/${encodeURIComponent(boardId)}`;
  }, []);

  const goHome = useCallback(() => {
    setFocusRequest(null);
    navigateHome();
  }, [navigateHome]);

  useEffect(() => {
    const handleHashChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Load from IndexedDB once, falling back to the friendly sample workspace.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let loaded: KandoState | null = null;
      try {
        loaded = await loadWorkspace();
      } catch {
        loaded = null;
      }
      if (!loaded) loaded = createSampleWorkspace();
      if (cancelled) return;
      setWorkspace(loaded);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist every state change. Writes are queued inside the storage module.
  useEffect(() => {
    if (!workspace) return;
    let cancelled = false;
    saveWorkspace(workspace)
      .then(() => {
        if (!cancelled) setStorageError(false);
      })
      .catch(() => {
        if (!cancelled) setStorageError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  const currentBoard =
    workspace && route.name === 'board'
      ? (workspace.boards.find((board) => board.id === route.boardId) ?? null)
      : null;

  useEffect(() => {
    document.title = currentBoard
      ? `${currentBoard.title} · Kando`
      : 'Kando — Make room for the work that matters';
  }, [currentBoard]);

  // If the URL points at a board that no longer exists, return home.
  useEffect(() => {
    if (workspace && route.name === 'board' && !currentBoard) {
      navigateHome();
    }
  }, [currentBoard, navigateHome, route.name, workspace]);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const commit = useCallback((updater: (state: KandoState) => KandoState) => {
    setWorkspace((previous) => (previous ? updater(previous) : previous));
  }, []);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, action?: { label: string; onAction: () => void }, duration = 5000) => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: makeId('toast'),
        message,
        actionLabel: action?.label,
        onAction: action?.onAction,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, duration);
    },
    [],
  );

  const handleCreateBoard = (input: NewBoardInput) => {
    const newBoardId = makeId('board');
    commit((state) =>
      createBoard(state, {
        id: newBoardId,
        title: input.title,
        description: input.description,
        background: input.background,
      }),
    );
    setCreateOpen(false);
    setFocusRequest(null);
    navigateBoard(newBoardId);
  };

  const handleOpenBoard = (boardId: string) => {
    setFocusRequest(null);
    navigateBoard(boardId);
  };

  const handleSelectSearchResult = (result: CardSearchResult) => {
    focusCounterRef.current += 1;
    setFocusRequest({ cardId: result.cardId, nonce: focusCounterRef.current });
    if (route.name !== 'board' || route.boardId !== result.boardId) {
      navigateBoard(result.boardId);
    }
  };

  const handleRenameBoard = (title: string) => {
    if (!currentBoard) return;
    const boardId = currentBoard.id;
    commit((state) => renameBoard(state, boardId, title));
  };

  const handleDeleteList = (boardId: string, listId: string) => {
    if (!workspace) return;
    const board = workspace.boards.find((item) => item.id === boardId);
    const list = board?.lists.find((item) => item.id === listId);
    if (!list) return;
    const snapshot = workspace;
    const cardCount = list.cards.length;
    setWorkspace(deleteList(workspace, boardId, listId));
    const suffix =
      cardCount > 0
        ? ` and ${pluralize(cardCount, 'card')}`
        : '';
    showToast(
      `List “${truncate(list.title, 30)}” deleted${suffix}.`,
      {
        label: 'Undo',
        onAction: () => {
          setWorkspace(snapshot);
          showToast('List restored.');
        },
      },
      8000,
    );
  };

  const handleDeleteCard = (boardId: string, cardId: string) => {
    if (!workspace) return;
    const card = findCard(workspace, boardId, cardId);
    if (!card) return;
    const snapshot = workspace;
    setWorkspace(deleteCard(workspace, boardId, cardId));
    showToast(
      `“${truncate(card.title, 34)}” deleted.`,
      {
        label: 'Undo',
        onAction: () => {
          setWorkspace(snapshot);
          showToast('Card restored.');
        },
      },
      8000,
    );
  };

  const handleConfirmDeleteBoard = () => {
    if (!workspace || !deleteBoardId) return;
    const board = workspace.boards.find((item) => item.id === deleteBoardId);
    if (!board) {
      setDeleteBoardId(null);
      return;
    }
    const wasCurrent = currentBoard?.id === board.id;
    setWorkspace(deleteBoard(workspace, board.id));
    setDeleteBoardId(null);
    if (wasCurrent) goHome();
    showToast(`Board “${truncate(board.title, 30)}” deleted.`);
  };

  const handleConfirmReset = () => {
    setResetOpen(false);
    setSettingsOpen(false);
    setCoverBoardId(null);
    setDeleteBoardId(null);
    setFocusRequest(null);
    setWorkspace(createSampleWorkspace());
    navigateHome();
    showToast('Sample workspace restored.', undefined, 4500);
  };

  const handleApplyCover = (background: BackgroundId) => {
    if (!coverBoardId) return;
    const boardId = coverBoardId;
    commit((state) => setBoardBackground(state, boardId, background));
    setCoverBoardId(null);
  };

  if (!workspace) {
    return (
      <div
        className="grid min-h-dvh place-items-center bg-canvas px-6"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center text-center">
          <LogoMark size={46} />
          <p className="mt-4 font-display text-[28px] font-semibold tracking-[-0.03em] text-ink">
            Kando
          </p>
          <p className="mt-1 text-sm text-muted">Opening your workspace…</p>
        </div>
      </div>
    );
  }

  const coverBoard = coverBoardId
    ? (workspace.boards.find((board) => board.id === coverBoardId) ?? null)
    : null;
  const boardPendingDelete = deleteBoardId
    ? (workspace.boards.find((board) => board.id === deleteBoardId) ?? null)
    : null;
  const suggestedBackground = BACKGROUNDS[workspace.boards.length % BACKGROUNDS.length].id;

  return (
    <div
      className={
        currentBoard
          ? 'flex h-dvh flex-col overflow-hidden bg-canvas'
          : 'flex min-h-dvh flex-col overflow-x-clip bg-canvas'
      }
    >
      <AppHeader
        workspace={workspace}
        board={currentBoard}
        onGoHome={goHome}
        onSelectSearchResult={handleSelectSearchResult}
        onOpenSettings={() => setSettingsOpen(true)}
        onNewBoard={() => setCreateOpen(true)}
        onRenameBoard={handleRenameBoard}
      />

      {storageError ? (
        <div
          role="alert"
          className="flex flex-none items-center justify-center gap-2 border-b border-[#F0D79A] bg-[#FBF0D2] px-4 py-2 text-center text-xs font-semibold text-[#71500A]"
        >
          <TriangleAlert size={14} aria-hidden="true" />
          Kando could not save to this browser. Your latest changes may be lost on reload. Check
          that site storage is allowed.
        </div>
      ) : null}

      {currentBoard ? (
        <BoardView
          key={currentBoard.id}
          board={currentBoard}
          displayName={workspace.settings.displayName}
          onChange={commit}
          onDeleteList={(listId) => handleDeleteList(currentBoard.id, listId)}
          onDeleteCard={(cardId) => handleDeleteCard(currentBoard.id, cardId)}
          focusRequest={focusRequest}
        />
      ) : (
        <HomeView
          workspace={workspace}
          onOpenBoard={handleOpenBoard}
          onNewBoard={() => setCreateOpen(true)}
          onUpdate={commit}
          onChangeCover={(board) => setCoverBoardId(board.id)}
          onRequestDeleteBoard={(board) => setDeleteBoardId(board.id)}
          onRequestReset={() => setResetOpen(true)}
        />
      )}

      {createOpen ? (
        <CreateBoardDialog
          suggestedBackground={suggestedBackground}
          onClose={() => setCreateOpen(false)}
          onCreate={handleCreateBoard}
        />
      ) : null}

      {coverBoard ? (
        <CoverPickerDialog
          board={coverBoard}
          onClose={() => setCoverBoardId(null)}
          onApply={handleApplyCover}
        />
      ) : null}

      {settingsOpen ? (
        <SettingsDialog
          displayName={workspace.settings.displayName}
          onClose={() => setSettingsOpen(false)}
          onSaveName={(name) => commit((state) => setDisplayName(state, name))}
          onRequestReset={() => {
            setSettingsOpen(false);
            setResetOpen(true);
          }}
        />
      ) : null}

      {boardPendingDelete ? (
        <ConfirmDialog
          title="Delete this board?"
          description={
            <>
              <span className="font-semibold text-ink">“{boardPendingDelete.title}”</span> has{' '}
              {pluralize(boardPendingDelete.lists.length, 'list')} and{' '}
              {pluralize(getBoardCardCount(boardPendingDelete), 'card')}. Deleting it removes
              everything on it from this browser. This cannot be undone.
            </>
          }
          confirmLabel="Delete board"
          onConfirm={handleConfirmDeleteBoard}
          onClose={() => setDeleteBoardId(null)}
        />
      ) : null}

      {resetOpen ? (
        <ConfirmDialog
          title="Reset sample data?"
          description={
            <>
              This replaces every board in this browser with the three original sample boards. Any
              boards, cards, and comments you added will be removed. This cannot be undone.
            </>
          }
          confirmLabel="Reset sample data"
          cancelLabel="Keep my boards"
          onConfirm={handleConfirmReset}
          onClose={() => setResetOpen(false)}
        />
      ) : null}

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
