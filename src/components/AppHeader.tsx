import { useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Activity,
  Archive,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  Columns3,
  Command,
  FileBarChart,
  FolderKanban,
  Import,
  Inbox,
  Keyboard,
  LayoutGrid,
  Menu,
  Plus,
  Redo2,
  Search,
  Server,
  Settings2,
  Undo2,
} from 'lucide-react';
import type { Board, CardSearchResult, KandoState } from '../types';
import { getActiveWorkspace } from '../lib/roles';
import { ActionMenu, type MenuAction } from './ActionMenu';
import { LogoMark, Wordmark } from './Brand';
import { BoardSwitcher } from './BoardSwitcher';
import { SearchBox } from './SearchBox';
import { MobileSheet } from './MobileSheet';
import { StatusChip, type ToastData } from './Toast';

interface ProfileButtonProps {
  displayName: string;
  actions: MenuAction[];
  compact?: boolean;
}

function ProfileButton({ displayName, actions, compact = false }: ProfileButtonProps) {
  const initial = displayName.trim().charAt(0).toUpperCase() || 'Y';
  return (
    <ActionMenu
      label={`Open profile menu. Local profile: ${displayName}`}
      title={displayName}
      actions={actions}
      align="end"
      menuClassName="w-64"
      buttonClassName={`grid shrink-0 place-items-center rounded-full border border-line bg-surface transition hover:bg-canvas ${
        compact ? 'h-11 w-11' : 'h-10 w-10 xl:h-9 xl:w-9'
      }`}
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
        {initial}
      </span>
    </ActionMenu>
  );
}

interface HeaderIconButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  badge?: number;
  children: ReactNode;
  className?: string;
  active?: boolean;
}

function HeaderIconButton({
  label,
  onClick,
  disabled = false,
  badge,
  children,
  className = '',
  active = false,
}: HeaderIconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onClick}
      className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full border transition disabled:opacity-35 xl:h-9 xl:w-9 ${
        active
          ? 'border-ink bg-ink text-paper hover:bg-ink hover:text-paper'
          : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink disabled:hover:bg-surface disabled:hover:text-ink-soft'
      } ${className}`}
    >
      {children}
      {badge && badge > 0 ? (
        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-ember-solid px-1 text-[11px] font-bold leading-none text-white">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
}

interface AppHeaderProps {
  workspace: KandoState;
  board: Board | null;
  boards: Board[];
  currentBoardId: string | null;
  activeView:
    | 'home'
    | 'board'
    | 'inbox'
    | 'planner'
    | 'my-cards'
    | 'reports'
    | 'activity'
    | 'learn';
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  digestCount: number;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onSelectSearchResult: (result: CardSearchResult) => void;
  onOpenSettings: () => void;
  onNewBoard: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenQuickCapture: () => void;
  onOpenInbox: () => void;
  onOpenInboxPage: () => void;
  onOpenPlanner: () => void;
  onOpenArchive: () => void;
  onOpenBoard: (boardId: string) => void;
  onOpenCommandPalette: () => void;
  onOpenShortcuts: () => void;
  onSwitchWorkspace: (workspaceId: string) => void;
  onOpenWorkspaceSettings: () => void;
  onNewWorkspace: () => void;
  onOpenMyCards: () => void;
  onOpenReports: () => void;
  onOpenActivity: () => void;
  onOpenTrelloImport: () => void;
  onConnectToServer?: () => void;
  searchFocusRef: { current: HTMLInputElement | null };
  status?: ToastData | null;
  onDismissStatus?: () => void;
}

export function AppHeader({
  workspace,
  board,
  boards,
  currentBoardId,
  activeView,
  readOnly,
  canUndo,
  canRedo,
  undoLabel,
  redoLabel,
  digestCount,
  onGoHome,
  onOpenLearn,
  onSelectSearchResult,
  onOpenSettings,
  onNewBoard,
  onUndo,
  onRedo,
  onOpenQuickCapture,
  onOpenInbox,
  onOpenInboxPage,
  onOpenPlanner,
  onOpenArchive,
  onOpenBoard,
  onOpenCommandPalette,
  onOpenShortcuts,
  onSwitchWorkspace,
  onOpenWorkspaceSettings,
  onNewWorkspace,
  onOpenMyCards,
  onOpenReports,
  onOpenActivity,
  onOpenTrelloImport,
  onConnectToServer,
  searchFocusRef,
  status = null,
  onDismissStatus = () => undefined,
}: AppHeaderProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const undoTitle = undoLabel ? `Undo: ${undoLabel}` : 'Undo';
  const redoTitle = redoLabel ? `Redo: ${redoLabel}` : 'Redo';
  const activeWorkspace = getActiveWorkspace(workspace);
  const workspaceOptions = workspace.workspaces.filter((item) => !item.archived);

  const workspaceActions: MenuAction[] = [
    ...workspaceOptions.map((item) => ({
      label: item.name,
      icon:
        item.id === activeWorkspace.id ? (
          <Check size={15} strokeWidth={3} />
        ) : (
          <FolderKanban size={15} />
        ),
      onSelect: () => onSwitchWorkspace(item.id),
    })),
    {
      label: 'Workspace settings',
      icon: <Settings2 size={15} />,
      separatorBefore: true,
      onSelect: onOpenWorkspaceSettings,
    },
    {
      label: 'New workspace',
      icon: <Plus size={15} />,
      onSelect: onNewWorkspace,
    },
    ...(onConnectToServer
      ? [
          {
            label: 'Connect to server',
            icon: <Server size={15} />,
            separatorBefore: true,
            onSelect: onConnectToServer,
          },
        ]
      : []),
  ];

  const workspaceSwitcher = (
    <ActionMenu
      label={`Switch workspace: ${activeWorkspace.name}`}
      title={activeWorkspace.name}
      actions={workspaceActions}
      align="start"
      menuClassName="w-64"
      buttonClassName="inline-flex h-9 min-w-[112px] max-w-[184px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-left text-[13px] font-bold text-ink transition hover:bg-canvas 2xl:max-w-[220px]"
    >
      <FolderKanban size={15} aria-hidden="true" className="shrink-0 text-ember-strong" />
      <span className="kando-chip-row min-w-0 overflow-x-auto whitespace-nowrap">
        {activeWorkspace.name}
      </span>
      <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-muted" />
    </ActionMenu>
  );

  const workspaceMenuActions: MenuAction[] = [
    {
      label: 'Boards',
      icon: activeView === 'home' ? <Check size={15} strokeWidth={3} /> : <LayoutGrid size={15} />,
      onSelect: onGoHome,
    },
    {
      label: 'Learn Kando',
      icon: activeView === 'learn' ? <Check size={15} strokeWidth={3} /> : <BookOpen size={15} />,
      onSelect: onOpenLearn,
    },
    {
      label: 'Inbox',
      icon: activeView === 'inbox' ? <Check size={15} strokeWidth={3} /> : <Inbox size={15} />,
      onSelect: onOpenInboxPage,
    },
    {
      label: 'Planner',
      icon: activeView === 'planner' ? <Check size={15} strokeWidth={3} /> : <CalendarDays size={15} />,
      onSelect: onOpenPlanner,
    },
    {
      label: 'My cards',
      icon: activeView === 'my-cards' ? <Check size={15} strokeWidth={3} /> : <Columns3 size={15} />,
      onSelect: onOpenMyCards,
    },
    {
      label: 'Reports',
      icon: activeView === 'reports' ? <Check size={15} strokeWidth={3} /> : <FileBarChart size={15} />,
      onSelect: onOpenReports,
    },
    {
      label: 'Activity',
      icon: activeView === 'activity' ? <Check size={15} strokeWidth={3} /> : <Activity size={15} />,
      onSelect: onOpenActivity,
    },
    {
      label: 'Archive',
      icon: <Archive size={15} />,
      onSelect: onOpenArchive,
    },
    {
      label: 'Import from Trello',
      icon: <Import size={15} />,
      onSelect: onOpenTrelloImport,
    },
    {
      label: 'Workspace settings',
      icon: <Settings2 size={15} />,
      onSelect: onOpenWorkspaceSettings,
    },
    ...(readOnly
      ? []
      : [
          {
            label: 'Quick capture',
            icon: <Plus size={15} />,
            onSelect: onOpenQuickCapture,
          },
        ]),
    {
      label: undoTitle,
      icon: <Undo2 size={15} />,
      hint: 'Ctrl+Z',
      disabled: !canUndo,
      separatorBefore: true,
      onSelect: onUndo,
    },
    {
      label: redoTitle,
      icon: <Redo2 size={15} />,
      hint: 'Ctrl+Shift+Z',
      disabled: !canRedo,
      onSelect: onRedo,
    },
    {
      label: 'Settings',
      icon: <Settings2 size={15} />,
      separatorBefore: true,
      onSelect: onOpenSettings,
    },
    ...workspaceOptions.map((item, index) => ({
      label: `Switch workspace: ${item.name}`,
      icon:
        item.id === activeWorkspace.id ? (
          <Check size={15} strokeWidth={3} />
        ) : (
          <FolderKanban size={15} />
        ),
      separatorBefore: index === 0,
      onSelect: () => onSwitchWorkspace(item.id),
    })),
  ];

  const profileActions: MenuAction[] = [
    {
      label: 'Learn Kando',
      icon: <BookOpen size={15} />,
      onSelect: onOpenLearn,
    },
    {
      label: 'Settings',
      icon: <Settings2 size={15} />,
      onSelect: onOpenSettings,
    },
    {
      label: 'Workspace settings',
      icon: <FolderKanban size={15} />,
      onSelect: onOpenWorkspaceSettings,
    },
    {
      label: 'Keyboard shortcuts',
      icon: <Keyboard size={15} />,
      hint: '?',
      separatorBefore: true,
      onSelect: onOpenShortcuts,
    },
    {
      label: 'Command palette',
      icon: <Command size={15} />,
      hint: 'Ctrl K',
      onSelect: onOpenCommandPalette,
    },
  ];

  const boardSwitcher = (
    <BoardSwitcher
      boards={boards}
      currentBoardId={currentBoardId}
      recentBoardIds={workspace.recentBoardIds}
      onOpenBoard={onOpenBoard}
      onGoHome={onGoHome}
      buttonClassName=""
    />
  );

  const workspaceMenuButton = (className: string) => (
    <ActionMenu
      label="Workspace menu"
      title="Workspace menu"
      actions={workspaceMenuActions}
      align="start"
      menuClassName="w-72"
      buttonClassName={`relative grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink xl:h-9 xl:w-9 ${className}`}
    >
      <Menu size={18} aria-hidden="true" />
    </ActionMenu>
  );

  const captureButton = readOnly ? null : (
    <HeaderIconButton label="Quick capture a card (Q)" onClick={onOpenQuickCapture}>
      <Plus size={18} aria-hidden="true" />
    </HeaderIconButton>
  );

  const inboxButton = (
    <HeaderIconButton
      label={`Open inbox and digest${digestCount > 0 ? ` (${digestCount} need attention)` : ''}`}
      onClick={onOpenInbox}
      badge={digestCount}
      active={activeView === 'inbox'}
    >
      <Bell size={17} aria-hidden="true" />
    </HeaderIconButton>
  );

  return (
    <>
      <header className="sticky top-0 z-30 flex-none border-b border-line/80 bg-paper/95 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        {status ? <StatusChip toast={status} onDismiss={onDismissStatus} /> : null}

        {/* Phone and tablet header: one compact row. */}
        <div className="kando-mobile-header flex h-16 w-full items-center gap-1 px-3 sm:gap-1.5 sm:px-5 xl:hidden">
          <button
            type="button"
            onClick={onGoHome}
            aria-label="Kando — go to workspace home"
            title="Go to workspace home"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl transition hover:bg-canvas"
          >
            <LogoMark />
          </button>
          <div className="flex min-w-0 flex-1 items-center">
            {activeView === 'home' || activeView === 'learn' ? (
              <span
                className="flex min-w-0 items-center gap-1.5 px-1 text-[13px] font-bold text-ink-soft"
                title={activeWorkspace.name}
              >
                <FolderKanban size={14} aria-hidden="true" className="shrink-0 text-ember-strong" />
                <span
                  data-testid="mobile-workspace-name"
                  data-allow-ellipsis
                  title={activeWorkspace.name}
                  className="min-w-0 truncate"
                >
                  {activeWorkspace.name}
                </span>
              </span>
            ) : (
              boardSwitcher
            )}
          </div>
          <button
            type="button"
            data-testid="mobile-search-button"
            onClick={() => setMobileSearchOpen(true)}
            aria-label="Search cards"
            title="Search cards"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink"
          >
            <Search size={18} aria-hidden="true" />
          </button>
          {inboxButton}
          {workspaceMenuButton('grid')}
          <ProfileButton displayName={workspace.settings.displayName} actions={profileActions} compact />
        </div>

        {/* Desktop header: logo + switchers, flexing search, core actions only. */}
        <div className="mx-auto hidden w-full max-w-[1440px] items-center gap-3 px-5 xl:flex xl:h-[68px] 2xl:px-6">
          <div className="flex min-w-0 shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onGoHome}
              aria-label="Kando — go to workspace home"
              title="Go to workspace home"
              className="shrink-0 rounded-xl transition hover:opacity-85"
            >
              <Wordmark />
            </button>
            {workspaceSwitcher}
            {workspaceMenuButton('grid')}
            <span className="mx-0.5 h-5 w-px bg-ink/10" aria-hidden="true" />
            <div className="flex min-w-0 max-w-[200px] shrink items-center 2xl:max-w-[260px]">
              {boardSwitcher}
            </div>
          </div>

          <div className="min-w-[140px] flex-1">
            <SearchBox
              workspace={workspace}
              currentBoardId={board?.id}
              onSelectResult={onSelectSearchResult}
              focusRef={searchFocusRef}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {captureButton}
            {inboxButton}
            {!readOnly && board ? (
              <button
                type="button"
                onClick={onOpenQuickCapture}
                aria-label="Create card"
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ember-solid px-3.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#9f3519]"
              >
                <Plus size={16} aria-hidden="true" />
                Create
              </button>
            ) : null}
            {!board && activeView !== 'home' ? (
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f]"
              >
                <Plus size={16} aria-hidden="true" />
                New board
              </button>
            ) : null}
            <ProfileButton displayName={workspace.settings.displayName} actions={profileActions} />
          </div>
        </div>
      </header>

      {mobileSearchOpen ? (
        <MobileSheet
          onClose={() => setMobileSearchOpen(false)}
          title="Search cards"
          initialFocusRef={mobileSearchRef as unknown as RefObject<HTMLElement | null>}
        >
          <SearchBox
            inline
            workspace={workspace}
            currentBoardId={board?.id}
            onSelectResult={(result) => {
              setMobileSearchOpen(false);
              onSelectSearchResult(result);
            }}
            focusRef={mobileSearchRef}
          />
        </MobileSheet>
      ) : null}
    </>
  );
}
