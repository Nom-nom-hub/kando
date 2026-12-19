import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Archive,
  BookOpen,
  CalendarDays,
  Columns3,
  Download,
  FileBarChart,
  FolderKanban,
  GanttChart,
  Home,
  Import,
  Inbox,
  Keyboard,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  ListPlus,
  Moon,
  Plus,
  Redo2,
  Settings2,
  SlidersHorizontal,
  TriangleAlert,
  Undo2,
  Zap,
} from 'lucide-react';
import type {
  AppView,
  BackgroundId,
  Board,
  BoardFilters,
  BoardViewMode,
  CardSearchResult,
  Density,
  KandoState,
  ThemeMode,
} from './types';
import { runAfterManualChange, runTimedAutomation } from './lib/automation';
import { BACKGROUNDS } from './lib/backgrounds';
import {
  addBoard,
  addCard,
  archiveBoard,
  copyCardToBoard,
  createBoard,
  deleteBoard,
  duplicateBoard,
  findCard,
  getBoardCardCount,
  makeId,
  moveCardToBoard,
  restoreBoard,
  setBoardBackground,
  setBoardView,
  setDensity,
  setDisplayName,
  setTheme,
  updateCard,
} from './lib/boardState';
import {
  exportWorkspaceJson,
  mergeWorkspaces,
  parseWorkspaceJson,
  replaceWorkspace,
} from './lib/backup';
import { boardToCsv } from './lib/csv';
import { APP_VERSION, isDemoBuild } from './lib/appVersion';
import { toISODate } from './lib/date';
import { buildDigest, digestBadgeCount } from './lib/digest';
import { EMPTY_FILTERS } from './lib/filters';
import { buildInbox } from './lib/inbox';
import type { LearnAction } from './lib/learn';
import {
  emptyHistory,
  recordHistory,
  redoHistory,
  redoLabel,
  undoHistory,
  undoLabel,
  type History,
} from './lib/history';
import { nextIso } from './lib/ids';
import { migrateState } from './lib/migration';
import {
  NO_BOARDS_BANNER,
  activeWorkspaceHasBoards,
  clearNoBoardsBanner,
} from './lib/notices';
import {
  createCardFromTemplate,
  recordRecentBoard,
  setViewAsMember,
  switchWorkspace,
} from './lib/pro';
import {
  getActiveWorkspace,
  getViewAsMember,
  getViewerKey,
  getWorkspaceBoards,
  isReadOnlyForViewer,
} from './lib/roles';
import { useMediaQuery, usePaneLayout, type PaneId } from './lib/paneLayout';
import { createSampleWorkspace } from './lib/sampleData';
import { loadWorkspace, saveWorkspace } from './lib/storage';
import { openSyncChannel, pickNewerState, type SyncHandle } from './lib/sync';
import {
  TeamSession,
  isTeamReadOnly,
  isTeamServed,
  isDesktopApp,
  pathPageFromLocation,
  teamApi,
  teamHasFeature,
  type TeamSetupStatus,
  type TeamSnapshot,
} from './lib/team';
import { createBoardFromTemplate } from './lib/templates';
import {
  buildTrelloBoard,
  type TrelloBoard,
  type TrelloImportOptions,
} from './lib/trelloImport';
import { AppHeader } from './components/AppHeader';
import { ArchiveDialog } from './components/ArchiveDialog';
import { BoardSettingsDialog } from './components/BoardSettingsDialog';
import { BoardView } from './components/BoardView';
import {
  CoverPickerDialog,
  CreateBoardDialog,
  type NewBoardInput,
} from './components/BoardDialogs';
import { LogoMark } from './components/Brand';
import { CommandPalette, type CommandAction } from './components/CommandPalette';
import { HomeView } from './components/HomeView';
import { InboxDialog } from './components/InboxDialog';
import { InboxView } from './components/InboxView';
import { LearnView } from './components/LearnView';
import { MobileNav } from './components/MobileNav';
import { PlannerView } from './components/PlannerView';
import { ConfirmDialog } from './components/Modal';
import { MoveCardDialog } from './components/MoveCardDialog';
import { MyCardsView } from './components/MyCardsView';
import { QuickCaptureDialog } from './components/QuickCaptureDialog';
import { ReportsView } from './components/ReportsView';
import { SettingsDialog } from './components/SettingsDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { TemplatesDialog } from './components/TemplatesDialog';
import type { ToastData } from './components/Toast';
import { TrelloImportDialog } from './components/TrelloImportDialog';
import { WorkspaceActivityView } from './components/WorkspaceActivityView';
import { WorkspaceBar } from './components/WorkspaceBar';
import { WorkspacePanes } from './components/WorkspacePanes';
import { WorkspaceDialog } from './components/WorkspaceDialog';
import { AdminDialog, type AdminTab } from './components/AdminDialog';
import {
  UpdateBanner,
  WhatsNewDialog,
  useAdminUpdates,
} from './components/UpdateNotice';
import { ConnectServerDialog } from './components/TeamDialog';
import { NotificationsDialog } from './components/NotificationsDialog';
import { IntegrationsDialog } from './components/IntegrationsDialog';
import { SetupWizard } from './components/SetupWizard';
import { TeamAuthScreen } from './components/TeamAuthScreen';
import { TeamBar } from './components/TeamBar';
import { BillingPage } from './components/BillingPage';
import { OwnerConsole } from './components/OwnerConsole';
import { PricingPage } from './components/PricingPage';
import { TestCheckoutPage } from './components/TestCheckoutPage';
import { VerifyPage } from './components/VerifyPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';

type Route =
  | { name: 'home' }
  | { name: 'board'; boardId: string; cardId?: string }
  | { name: 'inbox' }
  | { name: 'planner' }
  | { name: 'my-cards' }
  | { name: 'reports' }
  | { name: 'activity' }
  | { name: 'learn' };

function parseHash(hash: string): Route {
  if (/^#\/my-cards\/?$/.test(hash)) return { name: 'my-cards' };
  if (/^#\/reports\/?$/.test(hash)) return { name: 'reports' };
  if (/^#\/activity\/?$/.test(hash)) return { name: 'activity' };
  if (/^#\/learn\/?$/.test(hash)) return { name: 'learn' };
  if (/^#\/inbox\/?$/.test(hash)) return { name: 'inbox' };
  if (/^#\/planner\/?$/.test(hash)) return { name: 'planner' };
  const match = /^#\/board\/([^/?#]+)(?:\?([^#]*))?/.exec(hash);
  if (match) {
    try {
      const params = new URLSearchParams(match[2] ?? '');
      const cardId = params.get('card') || undefined;
      return {
        name: 'board',
        boardId: decodeURIComponent(match[1]),
        ...(cardId ? { cardId } : {}),
      };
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

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'board'
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function downloadFile(filename: string, content: string, mime: string): void {
  const isCsv = mime.startsWith('text/csv');
  const blob = new Blob([isCsv ? `\uFEFF${content}` : content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const VIEW_NAMES: Record<BoardViewMode, string> = {
  board: 'Board',
  list: 'List',
  calendar: 'Calendar',
  dashboard: 'Dashboard',
  timeline: 'Timeline',
  archive: 'Archive',
};

const VIEW_SHORTCUTS: Array<{ mode: BoardViewMode; key: string }> = [
  { mode: 'board', key: '1' },
  { mode: 'list', key: '2' },
  { mode: 'calendar', key: '3' },
  { mode: 'archive', key: '4' },
  { mode: 'dashboard', key: '5' },
  { mode: 'timeline', key: '6' },
];

export default function App() {
  const [workspace, setWorkspace] = useState<KandoState | null>(null);
  const workspaceRef = useRef<KandoState | null>(null);
  const [history, setHistory] = useState<History>(() => emptyHistory());
  const historyRef = useRef<History>(emptyHistory());
  const syncRef = useRef<SyncHandle | null>(null);
  const teamServed = useMemo(() => isTeamServed(), []);
  const desktopApp = useMemo(() => isDesktopApp(), []);
  const pathPage = useMemo(() => pathPageFromLocation(), []);
  const teamRef = useRef<TeamSession | null>(null);
  const teamSnapRef = useRef<TeamSnapshot | null>(null);
  const [teamSnap, setTeamSnap] = useState<TeamSnapshot | null>(null);
  const featureOn = (feature: string) =>
    !teamServed || teamHasFeature(teamSnap?.entitlements, feature);
  const [teamAuthRequired, setTeamAuthRequired] = useState(teamServed);
  const [teamAuthMessage, setTeamAuthMessage] = useState<string | null>(null);
  const [setupInfo, setSetupInfo] = useState<TeamSetupStatus | null>(null);
  const [setupChecked, setSetupChecked] = useState(!teamServed);
  const [connectOpen, setConnectOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [integrationsOpen, setIntegrationsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('members');
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyDismissed, setVerifyDismissed] = useState(false);
  const [whatsNewMode, setWhatsNewMode] = useState<'info' | 'confirm' | null>(null);
  const adminSelfHosted = Boolean(
    teamServed && teamSnap?.role === 'Admin' && teamSnap.server.mode !== 'hosted',
  );
  const adminUpdates = useAdminUpdates(adminSelfHosted);

  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  const [storageError, setStorageError] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const widePanes = useMediaQuery('(min-width: 1024px)');
  const tabletUp = useMediaQuery('(min-width: 768px)');
  const paneLayout = usePaneLayout();
  const [filtersByBoard, setFiltersByBoard] = useState<Record<string, BoardFilters>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [trelloImportOpen, setTrelloImportOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'ai' | 'density' | 'backup' | null>(null);
  const [coverBoardId, setCoverBoardId] = useState<string | null>(null);
  const [deleteBoardId, setDeleteBoardId] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [boardSettingsBoardId, setBoardSettingsBoardId] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickCaptureOpen, setQuickCaptureOpen] = useState<{
    boardId?: string;
    listId?: string;
    dueDate?: string;
  } | null>(null);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [moveCard, setMoveCard] = useState<{
    boardId: string;
    cardId: string;
    mode: 'move' | 'copy';
  } | null>(null);
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false);
  const [workspaceDialogNew, setWorkspaceDialogNew] = useState(false);

  const [focusRequest, setFocusRequest] = useState<{ cardId: string; nonce: number } | null>(null);
  const focusCounterRef = useRef(0);
  const [openCardRequest, setOpenCardRequest] = useState<{ cardId: string; nonce: number } | null>(null);
  const openCardCounterRef = useRef(0);
  const [automationRequest, setAutomationRequest] = useState<{ nonce: number } | null>(null);
  const automationCounterRef = useRef(0);
  const [focusedListId, setFocusedListId] = useState<string | null>(null);
  const [composerRequest, setComposerRequest] = useState<{ listId: string; nonce: number } | null>(null);
  const composerCounterRef = useRef(0);
  const [addListRequest, setAddListRequest] = useState<{ nonce: number } | null>(null);
  const addListCounterRef = useRef(0);
  const [filterFocusRequest, setFilterFocusRequest] = useState<{ nonce: number } | null>(null);
  const filterFocusCounterRef = useRef(0);
  const lastDeepLinkRef = useRef<string | null>(null);
  const searchFocusRef = useRef<HTMLInputElement | null>(null);

  const [toast, setToast] = useState<ToastData | null>(null);
  const [inlineBanner, setInlineBanner] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const hasWorkspaceBoards = workspace ? activeWorkspaceHasBoards(workspace) : false;

  // A "create a board first" prompt must not outlive the empty workspace.
  useEffect(() => {
    setInlineBanner((current) => clearNoBoardsBanner(current, hasWorkspaceBoards));
  }, [hasWorkspaceBoards]);

  const broadcastLocal = useCallback(
    (next: KandoState) => {
      if (teamServed) teamRef.current?.localChange(next);
      else syncRef.current?.broadcast(next);
    },
    [teamServed],
  );

  const navigateHome = useCallback(() => {
    setRoute({ name: 'home' });
    if (window.location.hash && window.location.hash !== '#/') {
      window.location.hash = '/';
    }
  }, []);

  const navigateBoard = useCallback((boardId: string) => {
    setRoute({ name: 'board', boardId });
    const nextHash = `#/board/${encodeURIComponent(boardId)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = `/board/${encodeURIComponent(boardId)}`;
    }
  }, []);

  const navigateCard = useCallback((boardId: string, cardId: string) => {
    setRoute({ name: 'board', boardId, cardId });
    const nextHash = `#/board/${encodeURIComponent(boardId)}?card=${encodeURIComponent(cardId)}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = `/board/${encodeURIComponent(boardId)}?card=${encodeURIComponent(cardId)}`;
    }
  }, []);

  const navigateInbox = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'inbox' });
    if (window.location.hash !== '#/inbox') {
      window.location.hash = '/inbox';
    }
  }, []);

  const navigatePlanner = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'planner' });
    if (window.location.hash !== '#/planner') {
      window.location.hash = '/planner';
    }
  }, []);

  const navigateMyCards = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'my-cards' });
    if (window.location.hash !== '#/my-cards') {
      window.location.hash = '/my-cards';
    }
  }, []);

  const navigateReports = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'reports' });
    if (window.location.hash !== '#/reports') {
      window.location.hash = '/reports';
    }
  }, []);

  const navigateActivity = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'activity' });
    if (window.location.hash !== '#/activity') {
      window.location.hash = '/activity';
    }
  }, []);

  const navigateLearn = useCallback(() => {
    setFocusRequest(null);
    setRoute({ name: 'learn' });
    if (window.location.hash !== '#/learn') {
      window.location.hash = '/learn';
    }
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
    if (teamServed) return;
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
      // Timed rules (due-reached and scheduled) are checked when Kando opens.
      loaded = runTimedAutomation(loaded, new Date()).state;
      workspaceRef.current = loaded;
      setWorkspace(loaded);
    })();
    return () => {
      cancelled = true;
    };
  }, [teamServed]);

  // Persist every state change. Writes are queued inside the storage module.
  useEffect(() => {
    if (!workspace || teamServed) return;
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
  }, [workspace, teamServed]);

  // Live cross-tab sync (local mode only; team mode uses server events).
  useEffect(() => {
    if (teamServed) return;
    const handle = openSyncChannel((incoming) => {
      const current = workspaceRef.current;
      if (!current) return;
      const migrated = migrateState(incoming);
      if (!migrated) return;
      const newer = pickNewerState(current, migrated);
      if (newer === current) return;
      workspaceRef.current = newer;
      setWorkspace(newer);
      historyRef.current = emptyHistory();
      setHistory(historyRef.current);
    });
    syncRef.current = handle;
    return () => {
      handle?.close();
      syncRef.current = null;
    };
  }, [teamServed]);

  // Keep due-date badges fresh without reloading.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Apply theme (Light / Dark / System) and density to the document.
  const theme = workspace?.settings.appearance.theme ?? 'light';
  const customThemesAllowed = featureOn('custom-themes');
  const effectiveTheme = customThemesAllowed ? theme : 'light';
  const density = workspace?.settings.appearance.density ?? 'comfortable';
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = effectiveTheme === 'system' ? (media.matches ? 'dark' : 'light') : effectiveTheme;
      root.dataset.theme = resolved;
      root.style.colorScheme = resolved;
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (meta) meta.content = resolved === 'dark' ? '#151A17' : '#F3EFE6';
    };
    apply();
    if (effectiveTheme === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
    return undefined;
  }, [effectiveTheme]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  const activeWorkspace = workspace ? getActiveWorkspace(workspace) : null;
  const currentBoard =
    workspace && route.name === 'board'
      ? (workspace.boards.find(
          (board) =>
            board.id === route.boardId &&
            !board.archived &&
            board.workspaceId === activeWorkspace?.id,
        ) ?? null)
      : null;
  const localReadOnly = workspace && currentBoard ? isReadOnlyForViewer(workspace, currentBoard) : false;
  const teamReadOnly =
    teamServed && teamSnap && currentBoard
      ? isTeamReadOnly(teamSnap.role, teamSnap.user.id, currentBoard)
      : false;
  const readOnly = teamServed ? teamReadOnly : localReadOnly;
  const viewerKey = teamServed
    ? (teamSnap?.user.id ?? 'user')
    : workspace
      ? getViewerKey(workspace)
      : 'user';
  const viewAsMember = workspace && !teamServed ? getViewAsMember(workspace) : null;
  const readOnlyName = teamServed
    ? readOnly
      ? teamSnap?.role === 'Observer'
        ? 'an Observer'
        : teamSnap?.role === 'Guest'
          ? 'a Guest'
          : 'a view-only board member'
      : null
    : (viewAsMember?.name ?? null);

  const currentBoardId = currentBoard?.id ?? null;
  useEffect(() => {
    if (!teamServed) return;
    teamRef.current?.setViewingBoard(currentBoardId);
  }, [teamServed, currentBoardId]);

  useEffect(() => {
    document.title = currentBoard
      ? `${currentBoard.title} · Kando`
      : route.name === 'inbox'
        ? 'Inbox · Kando'
        : route.name === 'planner'
          ? 'Planner · Kando'
          : route.name === 'my-cards'
            ? 'My cards · Kando'
            : route.name === 'reports'
              ? 'Reports · Kando'
              : route.name === 'activity'
                ? 'Activity · Kando'
                : route.name === 'learn'
                  ? 'Learn Kando · Kando'
                  : 'Kando — Make room for the work that matters';
  }, [currentBoard, route.name]);

  // Remember recently viewed boards without adding an undo step.
  useEffect(() => {
    if (!currentBoard) return;
    const current = workspaceRef.current;
    if (!current) return;
    const next = recordRecentBoard(current, currentBoard.id);
    if (next === current) return;
    workspaceRef.current = next;
    setWorkspace(next);
    broadcastLocal(next);
  }, [currentBoard?.id]);

  useEffect(() => {
    setFocusedListId(null);
  }, [currentBoard?.id]);

  // If the URL points at a board that no longer exists (or is archived), return home.
  useEffect(() => {
    if (workspace && route.name === 'board' && !currentBoard) {
      navigateHome();
    }
  }, [currentBoard, navigateHome, route.name, workspace]);

  // Deep card links (#/board/<id>?card=<cardId>) open the card once per link.
  useEffect(() => {
    if (route.name !== 'board' || !route.cardId) {
      lastDeepLinkRef.current = null;
      return;
    }
    if (!currentBoard || currentBoard.id !== route.boardId) return;
    const key = `${route.boardId}:${route.cardId}`;
    if (lastDeepLinkRef.current === key) return;
    lastDeepLinkRef.current = key;
    focusCounterRef.current += 1;
    setFocusRequest({ cardId: route.cardId, nonce: focusCounterRef.current });
    openCardCounterRef.current += 1;
    setOpenCardRequest({ cardId: route.cardId, nonce: openCardCounterRef.current });
  }, [route, currentBoard]);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, action?: { label: string; onAction: () => void }, duration = 4200) => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: makeId('toast'),
        message,
        actionLabel: action?.label,
        onAction: action?.onAction,
      });
      // Quiet inline status: keep it short (about 4 seconds) and never let it linger.
      const timeout = Math.min(Math.max(duration, 3800), 4400);
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, timeout);
    },
    [],
  );

  const showBanner = useCallback((message: string) => {
    setInlineBanner(message);
  }, []);

  // Team mode: one session keeps the workspace in sync with the server.
  useEffect(() => {
    if (!teamServed) return;
    const session = new TeamSession({
      onSnapshot: (snapshot) => {
        teamSnapRef.current = snapshot;
        setTeamSnap(snapshot);
        workspaceRef.current = snapshot.state;
        setWorkspace(snapshot.state);
        setTeamAuthRequired(false);
        setTeamAuthMessage(null);
      },
      onNotification: () => {
        // The unread count arrives in the snapshot; the inbox reloads when opened.
      },
      onToast: (message) => showBanner(message),
      onSignedOut: (message) => {
        teamSnapRef.current = null;
        setTeamSnap(null);
        setTeamAuthRequired(true);
        setTeamAuthMessage(message ?? null);
        workspaceRef.current = null;
        setWorkspace(null);
        historyRef.current = emptyHistory();
        setHistory(emptyHistory());
        setConnectOpen(false);
        setNotificationsOpen(false);
        setIntegrationsOpen(false);
        setAdminOpen(false);
        setWhatsNewMode(null);
        setSettingsOpen(false);
        setCreateOpen(false);
        setTemplatesOpen(false);
        setTrelloImportOpen(false);
        setQuickCaptureOpen(null);
        setInboxOpen(false);
        setArchiveDialogOpen(false);
        setWorkspaceDialogOpen(false);
        setMoveCard(null);
        setBoardSettingsBoardId(null);
        setCoverBoardId(null);
        setDeleteBoardId(null);
      },
    });
    teamRef.current = session;
    void session.start();
    return () => {
      session.stop();
      if (teamRef.current === session) teamRef.current = null;
    };
  }, [teamServed, showToast, showBanner]);

  const handleTeamAuthed = useCallback(async () => {
    const session = teamRef.current;
    if (!session) return false;
    const ok = await session.authenticate();
    if (ok) setTeamAuthMessage(null);
    return ok;
  }, []);

  const finishSetupWizard = useCallback(async () => {
    let info: TeamSetupStatus | null = null;
    try {
      info = await teamApi.setup();
    } catch {
      info = null;
    }
    await handleTeamAuthed();
    setSetupInfo(
      info ?? (setupInfo ? { ...setupInfo, setupComplete: true } : setupInfo),
    );
  }, [handleTeamAuthed, setupInfo]);

  // First-run setup: the server tells the web app when the self-hosted setup
  // wizard is still open. Hosted mode and servers with accounts skip it.
  useEffect(() => {
    if (!teamServed || pathPage) {
      setSetupChecked(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const info = await teamApi.setup();
        if (!cancelled) setSetupInfo(info);
      } catch {
        // Fall back to the normal sign-in screen; it reports connection errors.
      } finally {
        if (!cancelled) setSetupChecked(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [teamServed, pathPage]);

  const handleTeamSignOut = useCallback(() => {
    void teamRef.current?.signOut();
  }, []);

  const resendVerification = useCallback(async () => {
    if (verifyBusy) return;
    setVerifyBusy(true);
    try {
      await teamApi.resendVerification();
      setVerifyNotice('Verification email sent.');
    } catch (error) {
      setVerifyNotice(
        error instanceof Error ? error.message : 'Could not send the email. Try again.',
      );
    } finally {
      setVerifyBusy(false);
    }
  }, [verifyBusy]);

  const handleChangePassword = useCallback(
    async (currentPassword: string, nextPassword: string) => {
      const session = teamRef.current;
      if (!session) throw new Error('The server session is not ready. Try again.');
      await session.changePassword(currentPassword, nextPassword);
    },
    [],
  );

  const undo = useCallback(() => {
    const current = workspaceRef.current;
    if (!current) return;
    const step = undoHistory(historyRef.current, current);
    if (!step) return;
    const restored: KandoState = { ...step.state, updatedAt: nextIso(current.updatedAt) };
    historyRef.current = step.history;
    setHistory(step.history);
    workspaceRef.current = restored;
    setWorkspace(restored);
    broadcastLocal(restored);
    showToast(`Undid: ${step.label}`, undefined, 3500);
  }, [showToast]);

  const redo = useCallback(() => {
    const current = workspaceRef.current;
    if (!current) return;
    const step = redoHistory(historyRef.current, current);
    if (!step) return;
    const restored: KandoState = { ...step.state, updatedAt: nextIso(current.updatedAt) };
    historyRef.current = step.history;
    setHistory(step.history);
    workspaceRef.current = restored;
    setWorkspace(restored);
    broadcastLocal(restored);
    showToast(`Redid: ${step.label}`, undefined, 3500);
  }, [showToast]);

  const commit = useCallback(
    (updater: (state: KandoState) => KandoState, label?: string) => {
      const current = workspaceRef.current;
      if (!current) return;
      const manualNext = updater(current);
      if (manualNext === current) return;
      // Manual edits are diffed into automation events. Automation results are
      // part of the same undo step and leave their own activity and run log.
      const next = runAfterManualChange(current, manualNext, new Date());
      const actionLabel = label ?? 'Edit';
      const nextHistory = recordHistory(historyRef.current, current, actionLabel);
      historyRef.current = nextHistory;
      setHistory(nextHistory);
      workspaceRef.current = next;
      setWorkspace(next);
      broadcastLocal(next);
      if (
        /^(Add|Create|Capture|Duplicate|Import|Bring|Delete|Archive|Remove|Clear|Unassign|Reset|Move|Reorder)/i.test(
          actionLabel,
        )
      ) {
        showToast(`${actionLabel}.`, { label: 'Undo', onAction: undo }, 4200);
      }
    },
    [showToast, undo],
  );

  // Due-date and scheduled rules are checked every few minutes while Kando is
  // open. These automatic runs are logged and are not added to undo history.
  useEffect(() => {
    const runTimed = () => {
      const current = workspaceRef.current;
      if (!current) return;
      const result = runTimedAutomation(current, new Date());
      if (result.state === current) return;
      workspaceRef.current = result.state;
      setWorkspace(result.state);
      broadcastLocal(result.state);
      if (result.runs.length > 0) {
        const failed = result.runs.filter((run) => run.status === 'error').length;
        showToast(
          `Automation ran ${result.runs.length} rule${result.runs.length === 1 ? '' : 's'}${failed > 0 ? ` (${failed} failed)` : ''}.`,
          undefined,
          4500,
        );
      }
    };
    const timer = window.setInterval(runTimed, 180_000);
    return () => window.clearInterval(timer);
  }, [showToast]);

  const handleCreateBoard = (input: NewBoardInput) => {
    const newBoardId = makeId('board');
    commit(
      (state) =>
        createBoard(state, {
          id: newBoardId,
          title: input.title,
          description: input.description,
          background: input.background,
        }),
      'Create board',
    );
    setCreateOpen(false);
    setFocusRequest(null);
    navigateBoard(newBoardId);
  };

  const handleCreateFromTemplate = (templateId: string) => {
    const board = createBoardFromTemplate(templateId, new Date());
    if (!board) return;
    commit((state) => addBoard(state, board), `Create board from template`);
    setTemplatesOpen(false);
    setFocusRequest(null);
    navigateBoard(board.id);
    showToast(`Created “${board.title}” from a template.`, undefined, 3500);
  };

  const handleOpenBoard = (boardId: string) => {
    setFocusRequest(null);
    navigateBoard(boardId);
  };

  const handleTrelloImport = async (
    raw: TrelloBoard,
    options: TrelloImportOptions,
    onProgress: (done: number, total: number) => void,
    source: 'trello' | 'csv' = 'trello',
  ) => {
    const current = workspaceRef.current;
    if (!current) throw new Error('Your workspace is not ready yet. Try again.');
    const workspaceNow =
      current.workspaces.find((entry) => entry.id === current.activeWorkspaceId) ??
      current.workspaces[0];
    const result = await buildTrelloBoard(
      raw,
      options,
      {
        existingTitles: current.boards
          .filter((board) => board.workspaceId === workspaceNow?.id)
          .map((board) => board.title),
        workspaceMembers: workspaceNow?.members ?? [],
        displayName: current.settings.displayName,
        now: new Date(),
      },
      onProgress,
    );
    const board = result.board;
    commit((state) => addBoard(state, board), source === 'csv' ? 'Import from CSV' : 'Import from Trello');
    setTrelloImportOpen(false);
    setFocusRequest(null);
    navigateBoard(board.id);
    showToast(
      `Imported “${truncate(board.title, 34)}” from ${source === 'csv' ? 'CSV' : 'Trello'}.`,
      { label: 'Undo', onAction: undo },
      8000,
    );
  };

  const handleSelectSearchResult = (result: CardSearchResult) => {
    focusCounterRef.current += 1;
    setFocusRequest({ cardId: result.cardId, nonce: focusCounterRef.current });
    const targetBoard = workspaceRef.current?.boards.find((board) => board.id === result.boardId);
    if (targetBoard && targetBoard.view !== 'board') {
      commit((state) => setBoardView(state, result.boardId, 'board'), 'Switch to Board view');
    }
    if (route.name !== 'board' || route.boardId !== result.boardId) {
      navigateBoard(result.boardId);
    }
  };

  const handleOpenSearchCard = (result: CardSearchResult) => {
    handleSelectSearchResult(result);
    openCardCounterRef.current += 1;
    setOpenCardRequest({ cardId: result.cardId, nonce: openCardCounterRef.current });
  };

  const handleDigestJump = (boardId: string, cardId: string) => {
    setInboxOpen(false);
    if (widePanes) paneLayout.setPaneOpen('board', true);
    focusCounterRef.current += 1;
    setFocusRequest({ cardId, nonce: focusCounterRef.current });
    openCardCounterRef.current += 1;
    setOpenCardRequest({ cardId, nonce: openCardCounterRef.current });
    const targetBoard = workspaceRef.current?.boards.find((board) => board.id === boardId);
    if (targetBoard) {
      const targetWorkspace = workspaceRef.current?.workspaces.find(
        (item) => item.id === targetBoard.workspaceId,
      );
      if (targetWorkspace && targetWorkspace.id !== workspaceRef.current?.activeWorkspaceId) {
        commit((state) => switchWorkspace(state, targetWorkspace.id), 'Switch workspace');
      }
      if (targetBoard.view !== 'board') {
        const teamViewOnly =
          teamServed &&
          (teamSnapRef.current?.role === 'Observer' || teamSnapRef.current?.role === 'Guest');
        if (!teamViewOnly) {
          commit((state) => setBoardView(state, boardId, 'board'), 'Switch to Board view');
        }
      }
    }
    if (route.name !== 'board' || route.boardId !== boardId) {
      navigateBoard(boardId);
    }
  };

  const handleBringLocalBoards = async () => {
    try {
      const local = await loadWorkspace();
      const localBoards = local ? local.boards.filter((board) => !board.archived) : [];
      if (!local || localBoards.length === 0) {
        showBanner('No local boards found in this browser.');
        return;
      }
      const me = teamSnapRef.current?.user;
      const prepared: KandoState = {
        ...local,
        boards: localBoards.map((board) => ({
          ...board,
          permissions: {
            roles: { ...board.permissions.roles, ...(me ? { [me.id]: 'admin' as const } : {}) },
          },
        })),
      };
      commit((state) => mergeWorkspaces(state, prepared), 'Bring local boards');
      showToast(
        `Bringing ${pluralize(localBoards.length, 'local board')} to the server.`,
        undefined,
        4200,
      );
    } catch {
      showBanner('Could not read the local boards from this browser.');
    }
  };

  const handleSwitchWorkspace = (workspaceId: string) => {
    setFocusRequest(null);
    setFiltersByBoard({});
    commit((state) => switchWorkspace(state, workspaceId), 'Switch workspace');
  };

  const handleTeamSwitchWorkspace = async (workspaceId: string) => {
    setFocusRequest(null);
    setFiltersByBoard({});
    const session = teamRef.current;
    if (!session) throw new Error('The server session is not ready. Try again.');
    const switched = await session.switchWorkspace(workspaceId);
    if (!switched) throw new Error('Could not switch the workspace. Try again.');
  };

  const handleTeamCreateWorkspace = async (name: string) => {
    const session = teamRef.current;
    if (!session) throw new Error('The server session is not ready. Try again.');
    await session.createWorkspace(name);
    setFocusRequest(null);
    setFiltersByBoard({});
  };

  const handleHeaderSwitchWorkspace = (workspaceId: string) => {
    if (teamServed) {
      void handleTeamSwitchWorkspace(workspaceId).catch((error: unknown) => {
        showBanner(
          error instanceof Error && error.message
            ? error.message
            : 'Could not switch the workspace. Try again.',
        );
      });
      return;
    }
    handleSwitchWorkspace(workspaceId);
  };

  const openWorkspaceSettings = () => {
    setWorkspaceDialogNew(false);
    setWorkspaceDialogOpen(true);
  };

  const openNewWorkspace = () => {
    setWorkspaceDialogNew(true);
    setWorkspaceDialogOpen(true);
  };

  const handleFiltersChange = (filters: BoardFilters) => {
    if (!currentBoard) return;
    setFiltersByBoard((previous) => ({ ...previous, [currentBoard.id]: filters }));
  };

  const handleInboxCapture = (title: string, boardId: string, listId: string) => {
    const displayName = workspaceRef.current?.settings.displayName ?? 'You';
    commit(
      (state) => addCard(state, boardId, listId, title, undefined, displayName),
      'Card added',
    );
  };

  const handleShareBoard = () => {
    if (teamServed && teamSnap?.role === 'Admin') {
      setAdminInitialTab('invites');
      setAdminOpen(true);
      return;
    }
    if (teamServed) {
      showBanner('Ask a workspace admin to invite teammates. Only admins can create invite links.');
      return;
    }
    setWorkspaceDialogNew(false);
    setWorkspaceDialogOpen(true);
  };

  const handleCopyCardLink = async (boardId: string, cardId: string) => {
    const url = `${window.location.origin}${window.location.pathname}#/board/${encodeURIComponent(boardId)}?card=${encodeURIComponent(cardId)}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Card link copied.', undefined, 3000);
    } catch {
      showBanner('Could not copy the link. Copy it from the address bar instead.');
    }
  };

  const handleConfirmDeleteBoard = () => {
    const current = workspaceRef.current;
    if (!current || !deleteBoardId) return;
    const board = current.boards.find((item) => item.id === deleteBoardId);
    if (!board) {
      setDeleteBoardId(null);
      return;
    }
    const wasCurrent = currentBoard?.id === board.id;
    commit((state) => deleteBoard(state, board.id), 'Delete board');
    setDeleteBoardId(null);
    if (wasCurrent) goHome();
  };

  const handleConfirmReset = () => {
    setResetOpen(false);
    setSettingsOpen(false);
    setCoverBoardId(null);
    setDeleteBoardId(null);
    setBoardSettingsBoardId(null);
    setMoveCard(null);
    setFocusRequest(null);
    setFiltersByBoard({});
    const fresh = createSampleWorkspace();
    workspaceRef.current = fresh;
    setWorkspace(fresh);
    historyRef.current = emptyHistory();
    setHistory(historyRef.current);
    broadcastLocal(fresh);
    navigateHome();
    showToast('Sample workspace restored.', undefined, 4500);
  };

  const handleApplyCover = (background: BackgroundId) => {
    if (!coverBoardId) return;
    const boardId = coverBoardId;
    commit((state) => setBoardBackground(state, boardId, background), 'Change board cover');
    setCoverBoardId(null);
  };

  const handleExportJson = () => {
    const current = workspaceRef.current;
    if (!current) return;
    downloadFile(
      `kando-backup-${toISODate(new Date())}.json`,
      exportWorkspaceJson(current),
      'application/json',
    );
    showToast('Workspace backup downloaded.', undefined, 3500);
  };

  const handleImportJson = (text: string, mode: 'replace' | 'merge') => {
    const current = workspaceRef.current;
    if (!current) return;
    const incoming = parseWorkspaceJson(text);
    const next = mode === 'replace' ? replaceWorkspace(current, incoming) : mergeWorkspaces(current, incoming);
    commit(() => next, `Import backup (${mode})`);
    showToast(
      mode === 'replace' ? 'Workspace replaced from backup.' : 'Backup boards merged.',
      undefined,
      4000,
    );
  };

  const exportBoardCsv = (board: Board) => {
    if (!featureOn('advanced-export')) {
      showBanner('Advanced export needs Pro or Team. Upgrade in Plan & billing.');
      return;
    }
    downloadFile(
      `kando-${slugify(board.title)}-${toISODate(new Date())}.csv`,
      boardToCsv(board),
      'text/csv;charset=utf-8',
    );
    showToast(`CSV for “${truncate(board.title, 30)}” downloaded.`, undefined, 3500);
  };

  const handleCapture = (
    title: string,
    boardId: string,
    listId: string,
    dueDate?: string,
  ) => {
    const displayName = workspaceRef.current?.settings.displayName ?? 'You';
    const cardId = makeId('card');
    commit((state) => {
      let next = addCard(state, boardId, listId, title, cardId, displayName);
      if (dueDate) next = updateCard(next, boardId, cardId, { dueDate }, displayName);
      return next;
    }, `Capture “${truncate(title, 40)}”`);
    setQuickCaptureOpen(null);
    showToast(
      `Captured “${truncate(title, 40)}”.`,
      { label: 'Undo', onAction: undo },
      4200,
    );
  };

  const handleCaptureFromTemplate = (
    templateId: string,
    boardId: string,
    listId: string,
    dueDate?: string,
  ) => {
    const displayName = workspaceRef.current?.settings.displayName ?? 'You';
    commit((state) => {
      const targetBoard = state.boards.find((item) => item.id === boardId);
      const targetList = targetBoard?.lists.find((item) => item.id === listId);
      const beforeIds = new Set(targetList?.cards.map((card) => card.id) ?? []);
      let next = createCardFromTemplate(state, boardId, listId, templateId, displayName);
      if (dueDate) {
        const created = next.boards
          .find((item) => item.id === boardId)
          ?.lists.find((item) => item.id === listId)
          ?.cards.find((card) => !beforeIds.has(card.id));
        if (created) next = updateCard(next, boardId, created.id, { dueDate }, displayName);
      }
      return next;
    }, 'Capture card from template');
    setQuickCaptureOpen(null);
    showToast('Captured a card from a template.', undefined, 3000);
  };

  const openQuickCapture = (options?: { dueDate?: string }) => {
    if (readOnly) return;
    const board = currentBoard;
    const listId = board
      ? (board.lists.find((list) => !list.archived && list.id === focusedListId)?.id ??
        board.lists.find((list) => !list.archived)?.id)
      : undefined;
    setQuickCaptureOpen({ boardId: board?.id, listId, dueDate: options?.dueDate });
  };

  const triggerNewCard = () => {
    if (readOnly) return;
    const board = currentBoard;
    if (!board) {
      setQuickCaptureOpen({});
      return;
    }
    const active = board.lists.filter((list) => !list.archived);
    const target = active.find((list) => list.id === focusedListId) ?? active[0];
    if (!target) {
      showBanner('Add a list first, then press N to add a card.');
      return;
    }
    if (board.view !== 'board') {
      commit((state) => setBoardView(state, board.id, 'board'), 'Switch to Board view');
    }
    composerCounterRef.current += 1;
    setComposerRequest({ listId: target.id, nonce: composerCounterRef.current });
    setFocusedListId(target.id);
  };

  const triggerNewList = () => {
    if (readOnly) return;
    const board = currentBoard;
    if (!board) {
      setCreateOpen(true);
      return;
    }
    if (board.view !== 'board') {
      commit((state) => setBoardView(state, board.id, 'board'), 'Switch to Board view');
    }
    addListCounterRef.current += 1;
    setAddListRequest({ nonce: addListCounterRef.current });
  };

  // Keep the highlighted workspace pane in step with route navigation.
  useEffect(() => {
    if (!widePanes) return;
    if (route.name === 'inbox') paneLayout.setPaneOpen('inbox', true);
    else if (route.name === 'planner') paneLayout.setPaneOpen('planner', true);
    else if (route.name === 'board') paneLayout.setPaneOpen('board', true);
  }, [route.name, widePanes, paneLayout.setPaneOpen]);

  const handlePaneToggle = (pane: PaneId) => {
    if (widePanes) {
      if (!currentBoard) return;
      paneLayout.togglePane(pane);
      return;
    }
    if (pane === 'inbox') {
      navigateInbox();
      return;
    }
    if (pane === 'planner') {
      navigatePlanner();
      return;
    }
    if (currentBoard) {
      navigateBoard(currentBoard.id);
      return;
    }
    const activeId = activeWorkspace?.id;
    const boards = workspace?.boards ?? [];
    const recent = (workspace?.recentBoardIds ?? []).find((id) =>
      boards.some(
        (board) => board.id === id && !board.archived && board.workspaceId === activeId,
      ),
    );
    const target =
      recent ?? boards.find((board) => !board.archived && board.workspaceId === activeId)?.id;
    if (target) navigateBoard(target);
    else showBanner(NO_BOARDS_BANNER.board);
  };

  const modalOpen =
    createOpen ||
    templatesOpen ||
    trelloImportOpen ||
    settingsOpen ||
    coverBoardId !== null ||
    deleteBoardId !== null ||
    resetOpen ||
    boardSettingsBoardId !== null ||
    commandOpen ||
    shortcutsOpen ||
    quickCaptureOpen !== null ||
    inboxOpen ||
    archiveDialogOpen ||
    workspaceDialogOpen ||
    connectOpen ||
    notificationsOpen ||
    adminOpen ||
    moveCard !== null;

  // Global keyboard shortcuts. They never fire while typing in a field or
  // while a modal is open.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || modalOpen) return;
      if (isTypingTarget(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      const lower = event.key.toLowerCase();

      if (mod && !event.altKey) {
        if (lower === 'k') {
          event.preventDefault();
          setCommandOpen(true);
        } else if (lower === 'z') {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
        } else if (lower === 'y') {
          event.preventDefault();
          redo();
        }
        return;
      }
      if (event.altKey && !mod) {
        const pane: PaneId | null =
          event.code === 'Digit1' || event.key === '1'
            ? 'inbox'
            : event.code === 'Digit2' || event.key === '2'
              ? 'planner'
              : event.code === 'Digit3' || event.key === '3'
                ? 'board'
                : null;
        if (
          pane &&
          (widePanes
            ? Boolean(currentBoard)
            : route.name === 'board' || route.name === 'inbox' || route.name === 'planner')
        ) {
          event.preventDefault();
          handlePaneToggle(pane);
        }
        return;
      }
      if (event.altKey) return;

      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
      } else if (lower === 'f') {
        if (!currentBoard) return;
        event.preventDefault();
        if (currentBoard.view !== 'board') {
          commit((state) => setBoardView(state, currentBoard.id, 'board'), 'Switch to Board view');
        }
        filterFocusCounterRef.current += 1;
        setFilterFocusRequest({ nonce: filterFocusCounterRef.current });
      } else if (lower === 'q') {
        event.preventDefault();
        openQuickCapture();
      } else if (lower === 'n') {
        event.preventDefault();
        triggerNewCard();
      } else if (lower === 'l') {
        event.preventDefault();
        triggerNewList();
      } else if (event.key === '/') {
        event.preventDefault();
        searchFocusRef.current?.focus();
        searchFocusRef.current?.select();
      } else {
        const shortcut = VIEW_SHORTCUTS.find((item) => item.key === event.key);
        if (!shortcut) return;
        if (!currentBoard) return;
        event.preventDefault();
        commit(
          (state) => setBoardView(state, currentBoard.id, shortcut.mode),
          `Switch to ${VIEW_NAMES[shortcut.mode]} view`,
        );
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  const digest = useMemo(
    () =>
      workspace
        ? buildDigest(workspace, now, workspace.settings.displayName)
        : { assigned: [], overdue: [], dueSoon: [] },
    [workspace, now],
  );
  const digestCount = digestBadgeCount(digest);
  const inboxSummary = useMemo(
    () =>
      workspace
        ? buildInbox(workspace, now, {
            displayName: workspace.settings.displayName,
            viewerKey,
            userId: teamSnap?.user.id ?? null,
            workspaceId: activeWorkspace?.id,
          })
        : null,
    [workspace, now, viewerKey, teamSnap?.user.id, activeWorkspace?.id],
  );
  const inboxCount = inboxSummary
    ? new Set(
        [
          ...inboxSummary.assigned,
          ...inboxSummary.watching,
          ...inboxSummary.overdue,
          ...inboxSummary.dueSoon,
        ].map((item) => `${item.boardId}:${item.cardId}`),
      ).size
    : 0;
  const workspaceBoards = workspace
    ? getWorkspaceBoards(workspace, activeWorkspace?.id ?? '').filter((board) => !board.archived)
    : [];
  const activeView: AppView = currentBoard
    ? 'board'
    : route.name === 'inbox'
      ? 'inbox'
      : route.name === 'planner'
        ? 'planner'
        : route.name === 'my-cards'
          ? 'my-cards'
          : route.name === 'reports'
            ? 'reports'
            : route.name === 'activity'
              ? 'activity'
              : route.name === 'learn'
                ? 'learn'
                : 'home';

  if (teamServed && pathPage === 'pricing') return <PricingPage />;
  if (teamServed && pathPage === 'billing') return <BillingPage />;
  if (teamServed && pathPage === 'owner') return <OwnerConsole />;
  if (teamServed && pathPage === 'verify') return <VerifyPage />;
  if (teamServed && pathPage === 'reset') return <ResetPasswordPage />;
  if (teamServed && pathPage === 'checkout') return <TestCheckoutPage />;

  if (teamServed && !setupChecked) {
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
          <p className="mt-1 text-sm text-muted">Opening your team server…</p>
        </div>
      </div>
    );
  }

  if (teamServed && setupInfo && !setupInfo.hosted && !setupInfo.setupComplete) {
    return (
      <SetupWizard
        initial={setupInfo}
        onAuthed={handleTeamAuthed}
        onFinished={finishSetupWizard}
      />
    );
  }

  if (teamServed && teamAuthRequired) {
    return <TeamAuthScreen initialMessage={teamAuthMessage} onAuthed={handleTeamAuthed} />;
  }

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
  const boardSettingsBoard = boardSettingsBoardId
    ? (workspace.boards.find((board) => board.id === boardSettingsBoardId) ?? null)
    : null;
  const suggestedBackground = activeWorkspace
    ? activeWorkspace.defaultBackground
    : BACKGROUNDS[workspace.boards.length % BACKGROUNDS.length].id;
  const currentFilters = currentBoard
    ? (filtersByBoard[currentBoard.id] ?? EMPTY_FILTERS)
    : EMPTY_FILTERS;
  const undoText = undoLabel(history);
  const redoText = redoLabel(history);
  const canUndo = undoText !== null;
  const canRedo = redoText !== null;
  const resolvedTheme: 'light' | 'dark' =
    effectiveTheme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : effectiveTheme;
  const nextTheme: ThemeMode = resolvedTheme === 'dark' ? 'light' : 'dark';
  const nextDensity: Density = density === 'compact' ? 'comfortable' : 'compact';

  const findTargetBoard = (): Board | null =>
    currentBoard ??
    workspace.boards.find(
      (board) => !board.archived && board.workspaceId === activeWorkspace?.id,
    ) ??
    null;

  const openViewForBoard = (mode: BoardViewMode) => {
    const target = findTargetBoard();
    if (!target) {
      showBanner(NO_BOARDS_BANNER.view);
      return;
    }
    commit(
      (state) => setBoardView(state, target.id, mode),
      `Switch to ${VIEW_NAMES[mode]} view`,
    );
    if (!currentBoard || currentBoard.id !== target.id) navigateBoard(target.id);
  };

  const openAutomationPanel = () => {
    const target = findTargetBoard();
    if (!target) {
      showBanner(NO_BOARDS_BANNER.automation);
      return;
    }
    if (!currentBoard || currentBoard.id !== target.id) navigateBoard(target.id);
    automationCounterRef.current += 1;
    setAutomationRequest({ nonce: automationCounterRef.current });
  };

  const openSettings = (focus: 'ai' | 'density' | 'backup' | null = null) => {
    setSettingsSection(focus);
    setSettingsOpen(true);
  };

  const findLearnCard = (flavor?: 'labels' | 'checklist') => {
    const state = workspaceRef.current;
    if (!state) return null;
    const cards = state.boards
      .filter((board) => !board.archived && board.workspaceId === state.activeWorkspaceId)
      .flatMap((board) =>
        board.lists
          .filter((list) => !list.archived)
          .flatMap((list) =>
            list.cards
              .filter((card) => !card.archived)
              .map((card) => ({ boardId: board.id, cardId: card.id, card })),
          ),
      );
    if (flavor === 'checklist') {
      return (
        cards.find((entry) =>
          entry.card.checklists.some((checklist) => checklist.items.length > 0),
        ) ??
        cards[0] ??
        null
      );
    }
    if (flavor === 'labels') {
      return (
        cards.find((entry) => entry.card.labels.length > 0 && entry.card.dueDate) ??
        cards.find((entry) => entry.card.labels.length > 0 || entry.card.dueDate) ??
        cards[0] ??
        null
      );
    }
    return cards[0] ?? null;
  };

  // Every Learn Kando lesson opens a real place in the app, or the closest
  // real screen when the current workspace has no data for that lesson yet.
  const handleLearnTry = (action: LearnAction) => {
    switch (action.kind) {
      case 'home':
        goHome();
        return;
      case 'board-view':
        openViewForBoard(action.mode);
        return;
      case 'open-card': {
        const target = findLearnCard(action.flavor);
        if (!target) {
          goHome();
          return;
        }
        navigateCard(target.boardId, target.cardId);
        return;
      }
      case 'planner':
        navigatePlanner();
        return;
      case 'inbox':
        navigateInbox();
        return;
      case 'activity':
        navigateActivity();
        return;
      case 'my-cards':
        navigateMyCards();
        return;
      case 'reports':
        navigateReports();
        return;
      case 'quick-capture':
        if (readOnly) {
          goHome();
          showBanner(
            'Quick capture is hidden for read-only accounts. Open a board you can edit to add cards.',
          );
          return;
        }
        openQuickCapture();
        return;
      case 'filters': {
        const target = findTargetBoard();
        if (!target) {
          goHome();
          return;
        }
        if (target.view === 'archive') {
          commit((state) => setBoardView(state, target.id, 'board'), 'Switch to Board view');
        }
        if (!currentBoard || currentBoard.id !== target.id) navigateBoard(target.id);
        filterFocusCounterRef.current += 1;
        setFilterFocusRequest({ nonce: filterFocusCounterRef.current });
        return;
      }
      case 'settings':
        openSettings(action.focus ?? null);
        return;
      case 'shortcuts':
        setShortcutsOpen(true);
        return;
      case 'automation':
        openAutomationPanel();
        return;
      case 'templates':
        setTemplatesOpen(true);
        return;
      case 'trello':
        setTrelloImportOpen(true);
        return;
      case 'cover': {
        const target = findTargetBoard();
        goHome();
        if (target) setCoverBoardId(target.id);
        return;
      }
      case 'admin':
        if (teamServed && teamSnap?.role === 'Admin') {
          setAdminInitialTab('members');
          setAdminOpen(true);
        } else {
          openSettings('backup');
        }
        return;
    }
  };

  const commandActions: CommandAction[] = [];
  if (currentBoard) {
    commandActions.push(
      {
        id: 'new-card',
        label: 'New card in focused list',
        hint: 'N',
        keywords: 'create add task',
        icon: <Plus size={15} />,
        run: triggerNewCard,
      },
      {
        id: 'new-list',
        label: 'New list',
        hint: 'L',
        keywords: 'create add column',
        icon: <ListPlus size={15} />,
        run: triggerNewList,
      },
      {
        id: 'board-settings',
        label: 'Open board settings',
        hint: currentBoard.title,
        keywords: 'labels members rename background duplicate archive',
        icon: <Settings2 size={15} />,
        run: () => setBoardSettingsBoardId(currentBoard.id),
      },
    );
    VIEW_SHORTCUTS.forEach(({ mode, key }) => {
      commandActions.push({
        id: `view-${mode}`,
        label: `Switch to ${VIEW_NAMES[mode]} view`,
        hint: key,
        keywords: 'view board list calendar archive dashboard timeline gantt stats charts',
        icon:
          mode === 'dashboard' ? (
            <LayoutDashboard size={15} />
          ) : mode === 'timeline' ? (
            <GanttChart size={15} />
          ) : (
            <Columns3 size={15} />
          ),
        run: () => openViewForBoard(mode),
      });
    });
    commandActions.push(
      {
        id: 'export-csv',
        label: 'Export current board as CSV',
        hint: featureOn('advanced-export') ? currentBoard.title : 'Needs Pro or Team',
        keywords: 'download spreadsheet',
        icon: <Download size={15} />,
        run: () => exportBoardCsv(currentBoard),
      },
      {
        id: 'go-home',
        label: 'Go to workspace home',
        hint: 'All boards',
        keywords: 'back home',
        icon: <Home size={15} />,
        run: goHome,
      },
    );
  }
  commandActions.push(
    {
      id: 'automation',
      label: 'Open automation',
      hint: currentBoard ? currentBoard.title : 'Rules & run log',
      keywords: 'automation rules run log templates triggers actions board',
      icon: <Zap size={15} />,
      run: openAutomationPanel,
    },
    ...(currentBoard
      ? []
      : [
          {
            id: 'open-dashboard-view',
            label: 'Open Dashboard view',
            hint: '5',
            keywords: 'dashboard stats charts workload priority',
            icon: <LayoutDashboard size={15} />,
            run: () => openViewForBoard('dashboard'),
          },
          {
            id: 'open-timeline-view',
            label: 'Open Timeline view',
            hint: '6',
            keywords: 'timeline gantt dates bars dependencies',
            icon: <GanttChart size={15} />,
            run: () => openViewForBoard('timeline'),
          },
        ]),
    {
      id: 'reports',
      label: 'Open reports',
      hint: 'Workspace',
      keywords: 'reports charts csv burndown cycle time lead time export print',
      icon: <FileBarChart size={15} />,
      run: navigateReports,
    },
    {
      id: 'workspace-activity',
      label: 'Open workspace activity',
      hint: 'All boards',
      keywords: 'activity feed events workspace recent history',
      icon: <Activity size={15} />,
      run: navigateActivity,
    },
    {
      id: 'quick-capture',
      label: 'Quick capture a card',
      hint: 'Q',
      keywords: 'inbox add task',
      icon: <Plus size={15} />,
      run: openQuickCapture,
    },
    {
      id: 'new-board',
      label: 'Create a new board',
      keywords: 'add board',
      icon: <LayoutGrid size={15} />,
      run: () => setCreateOpen(true),
    },
    {
      id: 'templates',
      label: 'New board from template',
      keywords: 'gallery kanban sprint weekly content job trip',
      icon: <LayoutTemplate size={15} />,
      run: () => setTemplatesOpen(true),
    },
    {
      id: 'import-trello',
      label: 'Import from Trello',
      keywords: 'trello import board json migrate move export',
      icon: <Import size={15} />,
      run: () => setTrelloImportOpen(true),
    },
    {
      id: 'my-cards',
      label: 'Open My cards',
      keywords: 'assigned to me workspace due overdue today',
      icon: <LayoutGrid size={15} />,
      run: navigateMyCards,
    },
    {
      id: 'workspace-settings',
      label: 'Open workspace settings',
      keywords: 'members roles collections rename archive duplicate workspace',
      icon: <FolderKanban size={15} />,
      run: openWorkspaceSettings,
    },
    {
      id: 'new-workspace',
      label: 'Create a new workspace',
      keywords: 'add workspace switch',
      icon: <Plus size={15} />,
      run: openNewWorkspace,
    },
  );
  for (const item of workspace.workspaces.filter((entry) => !entry.archived)) {
    if (item.id === activeWorkspace?.id) continue;
    commandActions.push({
      id: `switch-workspace-${item.id}`,
      label: `Switch to workspace: ${item.name}`,
      keywords: 'workspace switch',
      icon: <FolderKanban size={15} />,
      run: () => handleHeaderSwitchWorkspace(item.id),
    });
  }
  for (const board of workspace.boards.filter(
    (item) => !item.archived && item.workspaceId === activeWorkspace?.id,
  )) {
    commandActions.push({
      id: `switch-${board.id}`,
      label: `Switch to board: ${board.title}`,
      hint: currentBoard?.id === board.id ? 'Current' : undefined,
      keywords: 'open go board',
      icon: <LayoutGrid size={15} />,
      run: () => handleOpenBoard(board.id),
    });
  }
  commandActions.push(
    {
      id: 'inbox',
      label: 'Open inbox & digest',
      keywords: 'overdue due soon assigned',
      icon: <Inbox size={15} />,
      run: () => setInboxOpen(true),
    },
    {
      id: 'inbox-page',
      label: 'Open Inbox',
      hint: 'Assigned, watching, due soon, activity',
      keywords: 'inbox assigned watching mentions overdue due soon activity private',
      icon: <Inbox size={15} />,
      run: navigateInbox,
    },
    {
      id: 'planner-page',
      label: 'Open Planner',
      hint: 'Week view',
      keywords: 'planner calendar week due dates agenda schedule',
      icon: <CalendarDays size={15} />,
      run: navigatePlanner,
    },
    {
      id: 'archive',
      label: 'Open workspace archive',
      keywords: 'archived boards restore delete forever',
      icon: <Archive size={15} />,
      run: () => setArchiveDialogOpen(true),
    },
    {
      id: 'toggle-theme',
      label: `Switch to ${nextTheme} theme`,
      keywords: 'dark light appearance toggle',
      icon: <Moon size={15} />,
      run: () => {
        if (!featureOn('custom-themes')) {
          showBanner('Custom themes need Pro or Team. Upgrade in Plan & billing.');
          return;
        }
        commit((state) => setTheme(state, nextTheme), `Switch to ${nextTheme} theme`);
      },
    },
    {
      id: 'toggle-density',
      label: `Switch to ${nextDensity} density`,
      keywords: 'compact comfortable appearance toggle',
      icon: <SlidersHorizontal size={15} />,
      run: () =>
        commit((state) => setDensity(state, nextDensity), `Switch to ${nextDensity} density`),
    },
    {
      id: 'learn-kando',
      label: 'Learn Kando',
      keywords: 'learn guide tutorial help lessons tips walkthrough',
      icon: <BookOpen size={15} />,
      run: navigateLearn,
    },
    {
      id: 'settings',
      label: 'Open settings',
      keywords: 'appearance backup import export name',
      icon: <Settings2 size={15} />,
      run: () => openSettings(null),
    },
    {
      id: 'shortcuts',
      label: 'Open keyboard shortcuts',
      hint: '?',
      keywords: 'keys help',
      icon: <Keyboard size={15} />,
      run: () => setShortcutsOpen(true),
    },
  );
  if (canUndo) {
    commandActions.push({
      id: 'undo',
      label: `Undo: ${undoText}`,
      hint: 'Ctrl+Z',
      keywords: 'revert',
      icon: <Undo2 size={15} />,
      run: undo,
    });
  }
  if (canRedo) {
    commandActions.push({
      id: 'redo',
      label: `Redo: ${redoText}`,
      hint: 'Ctrl+Shift+Z',
      keywords: 'repeat',
      icon: <Redo2 size={15} />,
      run: redo,
    });
  }
  commandActions.push({
    id: 'export-json',
    label: 'Export workspace backup (JSON)',
    keywords: 'download backup save',
    icon: <Download size={15} />,
    run: handleExportJson,
  });

  const openMobileBoard = () => {
    if (currentBoard) return;
    const recent = workspace.recentBoardIds.find((id) =>
      workspaceBoards.some((board) => board.id === id),
    );
    const target = recent ?? workspaceBoards[0]?.id;
    if (target) navigateBoard(target);
    else showBanner(NO_BOARDS_BANNER.board);
  };

  const showWorkspaceBar = widePanes
    ? Boolean(currentBoard)
    : tabletUp && (route.name === 'board' || route.name === 'inbox' || route.name === 'planner');

  const boardView = currentBoard ? (
    <BoardView
      key={currentBoard.id}
      board={currentBoard}
      displayName={workspace.settings.displayName}
      now={now}
      filters={currentFilters}
      onFiltersChange={handleFiltersChange}
      onChange={commit}
      focusRequest={focusRequest}
      onOpenBoardSettings={() => setBoardSettingsBoardId(currentBoard.id)}
      onOpenTrelloImport={() => setTrelloImportOpen(true)}
      onOpenMoveCard={(cardId) =>
        setMoveCard({ boardId: currentBoard.id, cardId, mode: 'move' })
      }
      onOpenCopyCard={(cardId) =>
        setMoveCard({ boardId: currentBoard.id, cardId, mode: 'copy' })
      }
      onCopyCardLink={(cardId) => void handleCopyCardLink(currentBoard.id, cardId)}
      onShareBoard={handleShareBoard}
      onOpenQuickCapture={openQuickCapture}
      filterFocusRequest={filterFocusRequest}
      onFilterFocusRequestConsumed={() => setFilterFocusRequest(null)}
      composerRequest={composerRequest}
      addListRequest={addListRequest}
      onComposerRequestConsumed={() => setComposerRequest(null)}
      onAddListRequestConsumed={() => setAddListRequest(null)}
      onFocusList={setFocusedListId}
      openCardRequest={openCardRequest}
      onOpenCardRequestConsumed={() => setOpenCardRequest(null)}
      automationRequest={automationRequest}
      onAutomationRequestConsumed={() => setAutomationRequest(null)}
      readOnly={readOnly}
      readOnlyName={readOnlyName}
      viewerKey={viewerKey}
      teamMode={teamServed}
      canUseFeature={featureOn}
      canUndo={canUndo}
      onUndo={undo}
    />
  ) : null;

  return (
    <div
      className="fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden bg-canvas pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
      data-shell="kando"
    >
      <AppHeader
        workspace={workspace}
        board={currentBoard}
        boards={workspaceBoards}
        currentBoardId={currentBoardId}
        activeView={activeView}
        readOnly={readOnly}
        canUndo={canUndo}
        canRedo={canRedo}
        undoLabel={undoText}
        redoLabel={redoText}
        digestCount={digestCount}
        onGoHome={goHome}
        onSelectSearchResult={handleSelectSearchResult}
        onOpenSettings={() => openSettings(null)}
        onOpenLearn={navigateLearn}
        onNewBoard={() => setCreateOpen(true)}
        onUndo={undo}
        onRedo={redo}
        onOpenQuickCapture={openQuickCapture}
        onOpenInbox={() => setInboxOpen(true)}
        onOpenInboxPage={navigateInbox}
        onOpenPlanner={navigatePlanner}
        onOpenArchive={() => setArchiveDialogOpen(true)}
        onOpenBoard={handleOpenBoard}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onSwitchWorkspace={handleHeaderSwitchWorkspace}
        onOpenWorkspaceSettings={openWorkspaceSettings}
        onNewWorkspace={openNewWorkspace}
        onOpenMyCards={navigateMyCards}
        onOpenReports={navigateReports}
        onOpenActivity={navigateActivity}
        onOpenTrelloImport={() => setTrelloImportOpen(true)}
        onConnectToServer={teamServed ? undefined : () => setConnectOpen(true)}
        searchFocusRef={searchFocusRef}
        status={toast}
        onDismissStatus={dismissToast}
        team={
          teamServed && teamSnap
            ? {
                unread: teamSnap.unread,
                onOpenNotifications: () => setNotificationsOpen(true),
                onOpenBilling: () => window.location.assign('/billing'),
                onOpenIntegrations:
                  teamSnap.role === 'Admin' ? () => setIntegrationsOpen(true) : undefined,
                onOpenAdmin:
                  teamSnap.role === 'Admin'
                    ? () => {
                        setAdminInitialTab('members');
                        setAdminOpen(true);
                      }
                    : undefined,
                onOpenOwner: teamSnap.user.operator
                  ? () => window.location.assign('/owner')
                  : undefined,
                onSignOut: desktopApp ? undefined : handleTeamSignOut,
              }
            : null
        }
        teamBar={
          teamServed && teamSnap ? (
            <TeamBar snapshot={teamSnap} boardId={currentBoardId} />
          ) : null
        }
        verify={
          teamServed &&
          teamSnap &&
          teamSnap.server.mode === 'hosted' &&
          teamSnap.user.emailVerified === false &&
          !verifyDismissed
            ? {
                email: teamSnap.user.email,
                notice: verifyNotice,
                busy: verifyBusy,
                onResend: () => void resendVerification(),
                onDismiss: () => setVerifyDismissed(true),
              }
            : null
        }
      />

      {adminSelfHosted ? (
        <UpdateBanner
          updates={adminUpdates}
          hidden={whatsNewMode !== null}
          onOpenWhatsNew={(mode) => setWhatsNewMode(mode)}
        />
      ) : null}

      {storageError ? (
        <div
          role="alert"
          className="flex flex-none items-center justify-center gap-2 border-b border-[#F0D79A] bg-[#FBF0D2] px-4 py-2 text-center text-xs font-semibold text-[#71500A] sm:px-6 lg:px-8 2xl:px-12"
        >
          <TriangleAlert size={14} aria-hidden="true" />
          Kando could not save to this browser. Your latest changes may be lost on reload. Check
          that site storage is allowed.
        </div>
      ) : null}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {showWorkspaceBar ? (
            <WorkspaceBar
              wide={widePanes}
              activeView={
                route.name === 'inbox'
                  ? 'inbox'
                  : route.name === 'planner'
                    ? 'planner'
                    : 'board'
              }
              activePane={paneLayout.layout.active ?? 'board'}
              open={paneLayout.layout.open}
              inboxCount={inboxCount}
              onToggle={handlePaneToggle}
            />
          ) : null}
          {inlineBanner ? (
            <div
              role="alert"
              data-testid="inline-banner"
              className="flex flex-none items-start gap-2.5 border-b border-[#F0D79A] bg-[#FBF0D2] px-4 py-2.5 text-[13px] font-bold text-[#71500A] sm:px-6 lg:px-8 2xl:px-12"
            >
              <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">{inlineBanner}</span>
              <button
                type="button"
                onClick={() => setInlineBanner(null)}
                aria-label="Dismiss message"
                className="shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold underline underline-offset-2 hover:bg-black/5"
              >
                Dismiss
              </button>
            </div>
          ) : null}
          {currentBoard ? (
            widePanes ? (
              <WorkspacePanes
                layout={paneLayout.layout}
                onTogglePane={handlePaneToggle}
                onSetActivePane={paneLayout.setActivePane}
                onSetWidths={paneLayout.setWidths}
                onResetWidths={paneLayout.resetWidths}
                onPersistLayout={paneLayout.persist}
                inbox={
                  <InboxView
                    compact
                    workspace={workspace}
                    now={now}
                    displayName={workspace.settings.displayName}
                    viewerKey={viewerKey}
                    teamUserId={teamSnap?.user.id ?? null}
                    readOnly={
                      teamServed
                        ? teamSnap?.role === 'Observer' || teamSnap?.role === 'Guest'
                        : false
                    }
                    onJump={handleDigestJump}
                    onCapture={handleInboxCapture}
                    onOpenPlanner={() => handlePaneToggle('planner')}
                  />
                }
                planner={
                  <PlannerView
                    compact
                    workspace={workspace}
                    now={now}
                    onJump={handleDigestJump}
                    onGoHome={goHome}
                    onNewBoard={() => setCreateOpen(true)}
                  />
                }
                board={boardView}
              />
            ) : (
              boardView
            )
          ) : route.name === 'inbox' ? (
            <InboxView
              workspace={workspace}
              now={now}
              displayName={workspace.settings.displayName}
              viewerKey={viewerKey}
              teamUserId={teamSnap?.user.id ?? null}
              readOnly={
                teamServed
                  ? teamSnap?.role === 'Observer' || teamSnap?.role === 'Guest'
                  : false
              }
              onJump={handleDigestJump}
              onCapture={handleInboxCapture}
              onOpenPlanner={navigatePlanner}
            />
          ) : route.name === 'planner' ? (
            <PlannerView
              workspace={workspace}
              now={now}
              onJump={handleDigestJump}
              onGoHome={goHome}
              onNewBoard={() => setCreateOpen(true)}
            />
          ) : route.name === 'reports' ? (
            <ReportsView
              workspace={workspace}
              now={now}
              canUseTimeTracking={featureOn('time-tracking')}
              canUseWorkload={featureOn('workload')}
              canExportCsv={featureOn('advanced-export')}
              onOpenCard={handleDigestJump}
            />
          ) : route.name === 'activity' ? (
            <WorkspaceActivityView workspace={workspace} now={now} onJump={handleDigestJump} />
          ) : route.name === 'my-cards' ? (
            <MyCardsView
              workspace={workspace}
              now={now}
              onJump={handleDigestJump}
              onSetViewAs={(memberId) =>
                commit((state) => setViewAsMember(state, memberId), 'Change view as member')
              }
            />
          ) : route.name === 'learn' ? (
            <LearnView onTry={handleLearnTry} />
          ) : (
            <HomeView
              workspace={workspace}
              onOpenBoard={handleOpenBoard}
              onOpenLearn={navigateLearn}
              onNewBoard={() => setCreateOpen(true)}
              onNewFromTemplate={() => setTemplatesOpen(true)}
              onUpdate={commit}
              onChangeCover={(board) => setCoverBoardId(board.id)}
              onRequestDeleteBoard={(board) => setDeleteBoardId(board.id)}
              onRequestReset={isDemoBuild() ? () => setResetOpen(true) : undefined}
              appVersion={APP_VERSION}
              teamMode={teamServed}
              showDemoReset={isDemoBuild()}
              onExportCsv={exportBoardCsv}
              onOpenTrelloImport={() => setTrelloImportOpen(true)}
              canUsePortfolios={featureOn('portfolios')}
              canExportCsv={featureOn('advanced-export')}
            />
          )}
      </div>

      <MobileNav
        activeView={activeView}
        inboxCount={inboxCount}
        onOpenInbox={navigateInbox}
        onOpenPlanner={navigatePlanner}
        onOpenBoard={openMobileBoard}
        onSwitchBoards={goHome}
      />

      {createOpen ? (
        <CreateBoardDialog
          suggestedBackground={suggestedBackground}
          onClose={() => setCreateOpen(false)}
          onCreate={handleCreateBoard}
        />
      ) : null}

      {templatesOpen ? (
        <TemplatesDialog
          onClose={() => setTemplatesOpen(false)}
          onCreate={handleCreateFromTemplate}
        />
      ) : null}

      {trelloImportOpen ? (
        <TrelloImportDialog
          workspace={workspace}
          onClose={() => setTrelloImportOpen(false)}
          onImport={handleTrelloImport}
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
          workspace={workspace}
          focusSection={settingsSection}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsSection(null);
          }}
          onSaveName={(name) => commit((state) => setDisplayName(state, name), 'Change display name')}
          onSetTheme={(next) => {
            if (!featureOn('custom-themes') && next !== 'light') {
              showBanner('Custom themes need Pro or Team. Upgrade in Plan & billing.');
              return;
            }
            commit((state) => setTheme(state, next), `Switch to ${next} theme`);
          }}
          onSetDensity={(next) =>
            commit((state) => setDensity(state, next), `Switch to ${next} density`)
          }
          onSetViewAs={(memberId) =>
            commit((state) => setViewAsMember(state, memberId), 'Change view as member')
          }
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onRequestReset={() => {
            setSettingsOpen(false);
            setResetOpen(true);
          }}
          teamMode={teamServed}
          canUseCustomThemes={featureOn('custom-themes')}
          teamEmail={teamSnap?.user.email ?? null}
          teamRole={teamSnap?.role ?? null}
          serverName={teamSnap?.server.name ?? null}
          onConnectServer={
            teamServed
              ? undefined
              : () => {
                  setSettingsOpen(false);
                  setConnectOpen(true);
                }
          }
          onBringLocalBoards={
            teamServed
              ? () => {
                  void handleBringLocalBoards();
                }
              : undefined
          }
          onSignOut={teamServed && !desktopApp ? handleTeamSignOut : undefined}
          onOpenAdmin={
            teamServed && teamSnap?.role === 'Admin'
              ? () => {
                  setSettingsOpen(false);
                  setAdminInitialTab('members');
                  setAdminOpen(true);
                }
              : undefined
          }
          onChangePassword={teamServed ? handleChangePassword : undefined}
        />
      ) : null}

      {boardSettingsBoard && activeWorkspace ? (
        <BoardSettingsDialog
          board={boardSettingsBoard}
          workspace={activeWorkspace}
          onClose={() => setBoardSettingsBoardId(null)}
          onChange={commit}
          onDuplicate={() => {
            commit(
              (state) => duplicateBoard(state, boardSettingsBoard.id, workspace.settings.displayName),
              'Duplicate board',
            );
            setBoardSettingsBoardId(null);
            showToast(`Duplicated “${truncate(boardSettingsBoard.title, 30)}”.`, undefined, 3500);
          }}
          onArchive={() => {
            commit(
              (state) => archiveBoard(state, boardSettingsBoard.id, workspace.settings.displayName),
              'Archive board',
            );
            setBoardSettingsBoardId(null);
            if (currentBoard?.id === boardSettingsBoard.id) goHome();
          }}
          onExportCsv={() => exportBoardCsv(boardSettingsBoard)}
          canExportCsv={featureOn('advanced-export')}
        />
      ) : null}

      {commandOpen ? (
        <CommandPalette
          actions={commandActions}
          workspace={workspace}
          currentBoardId={currentBoardId}
          onSelectCard={handleOpenSearchCard}
          onClose={() => setCommandOpen(false)}
        />
      ) : null}

      {shortcutsOpen ? <ShortcutsDialog onClose={() => setShortcutsOpen(false)} /> : null}

      {quickCaptureOpen ? (
        <QuickCaptureDialog
          workspace={workspace}
          defaultBoardId={quickCaptureOpen.boardId}
          defaultListId={quickCaptureOpen.listId}
          defaultDueDate={quickCaptureOpen.dueDate}
          onClose={() => setQuickCaptureOpen(null)}
          onCapture={handleCapture}
          onCaptureFromTemplate={handleCaptureFromTemplate}
        />
      ) : null}

      {inboxOpen ? (
        <InboxDialog
          workspace={workspace}
          displayName={workspace.settings.displayName}
          onClose={() => setInboxOpen(false)}
          onJump={handleDigestJump}
        />
      ) : null}

      {archiveDialogOpen ? (
        <ArchiveDialog
          workspace={workspace}
          onClose={() => setArchiveDialogOpen(false)}
          onRestoreBoard={(boardId) =>
            commit((state) => restoreBoard(state, boardId), 'Restore board')
          }
          onDeleteBoardForever={(boardId) =>
            commit((state) => deleteBoard(state, boardId), 'Delete board forever')
          }
          onOpenBoardArchive={(boardId) => {
            commit((state) => setBoardView(state, boardId, 'archive'), 'Open board archive');
            navigateBoard(boardId);
          }}
        />
      ) : null}

      {moveCard ? (
        <MoveCardDialog
          workspace={workspace}
          sourceBoardId={moveCard.boardId}
          cardId={moveCard.cardId}
          mode={moveCard.mode}
          onClose={() => setMoveCard(null)}
          onMove={(targetBoardId, targetListId) => {
            const card = findCard(workspace, moveCard.boardId, moveCard.cardId);
            const mode = moveCard.mode;
            commit(
              (state) =>
                mode === 'copy'
                  ? copyCardToBoard(
                      state,
                      moveCard.boardId,
                      moveCard.cardId,
                      targetBoardId,
                      targetListId,
                      workspace.settings.displayName,
                    )
                  : moveCardToBoard(
                      state,
                      moveCard.boardId,
                      moveCard.cardId,
                      targetBoardId,
                      targetListId,
                      workspace.settings.displayName,
                    ),
              mode === 'copy' ? 'Copy card' : 'Move card',
            );
            setMoveCard(null);
            if (card) {
              if (mode === 'copy') {
                showToast(`Copied “${truncate(card.title, 34)}”.`, undefined, 3500);
              } else {
                showToast(
                  `Moved “${truncate(card.title, 34)}”.`,
                  { label: 'Undo', onAction: undo },
                  8000,
                );
              }
            }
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
              everything on it from your workspace. You can undo right after, or archive boards
              instead to keep them safe.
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
              This replaces every board in this workspace with the three original sample boards. Any
              boards, cards, and comments you added will be removed. This cannot be undone.
            </>
          }
          confirmLabel="Reset sample data"
          cancelLabel="Keep my boards"
          onConfirm={handleConfirmReset}
          onClose={() => setResetOpen(false)}
        />
      ) : null}

      {workspaceDialogOpen ? (
        <WorkspaceDialog
          workspace={workspace}
          focusNewWorkspace={workspaceDialogNew}
          onClose={() => {
            setWorkspaceDialogOpen(false);
            setWorkspaceDialogNew(false);
          }}
          onChange={commit}
          onCreateWorkspace={teamServed ? handleTeamCreateWorkspace : undefined}
          onSwitchWorkspace={teamServed ? handleTeamSwitchWorkspace : undefined}
          canUsePortfolios={featureOn('portfolios')}
        />
      ) : null}

      {connectOpen && !teamServed ? (
        <ConnectServerDialog onClose={() => setConnectOpen(false)} />
      ) : null}

      {teamServed && notificationsOpen && teamSnap && teamRef.current ? (
        <NotificationsDialog
          session={teamRef.current}
          onClose={() => setNotificationsOpen(false)}
          onJump={handleDigestJump}
        />
      ) : null}

      {teamServed && teamSnap?.role === 'Admin' && integrationsOpen ? (
        <IntegrationsDialog onClose={() => setIntegrationsOpen(false)} />
      ) : null}

      {teamServed && adminOpen && teamSnap?.role === 'Admin' && teamRef.current ? (
        <AdminDialog
          key={adminInitialTab}
          session={teamRef.current}
          updates={adminUpdates}
          initialTab={adminInitialTab}
          onClose={() => setAdminOpen(false)}
          onOpenWhatsNew={() => {
            setAdminOpen(false);
            setAdminInitialTab('updates');
            setWhatsNewMode('info');
          }}
        />
      ) : null}

      {adminSelfHosted && whatsNewMode && adminUpdates.status?.latest ? (
        <WhatsNewDialog
          key={whatsNewMode}
          updates={adminUpdates}
          startConfirm={whatsNewMode === 'confirm'}
          onClose={() => setWhatsNewMode(null)}
        />
      ) : null}

    </div>
  );
}
