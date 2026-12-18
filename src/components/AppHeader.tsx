import { useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  Activity,
  Archive,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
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
import { EditableTitle } from './EditableTitle';
import { SearchBox } from './SearchBox';
import { MobileSheet } from './MobileSheet';
import { StatusChip, type ToastData } from './Toast';

interface ProfileButtonProps {
  displayName: string;
  onClick: () => void;
  compact?: boolean;
}

function ProfileButton({ displayName, onClick, compact = false }: ProfileButtonProps) {
  const initial = displayName.trim().charAt(0).toUpperCase() || 'Y';
  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={`Open settings. Local profile: ${displayName}`}
        className="grid h-10 w-10 place-items-center rounded-full border border-line bg-surface transition hover:bg-canvas"
      >
        <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
          {initial}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Open settings. Local profile: ${displayName}`}
      title={displayName}
      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-surface pl-1.5 pr-3 text-[13px] font-bold text-ink transition hover:bg-canvas xl:h-9 xl:w-9 xl:justify-center xl:pl-0 xl:pr-0"
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-[11px] font-bold text-paper">
        {initial}
      </span>
      <span className="hidden max-w-[80px] break-words">{displayName}</span>
      <Settings2 size={15} aria-hidden="true" className="hidden text-muted" />
    </button>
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
  activeView: 'home' | 'board' | 'inbox' | 'planner' | 'my-cards' | 'reports' | 'activity';
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  digestCount: number;
  onGoHome: () => void;
  onSelectSearchResult: (result: CardSearchResult) => void;
  onOpenSettings: () => void;
  onNewBoard: () => void;
  onRenameBoard: (title: string) => void;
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
  onSelectSearchResult,
  onOpenSettings,
  onNewBoard,
  onRenameBoard,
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
      label: 'Workspace reports',
      icon: <FileBarChart size={15} />,
      separatorBefore: true,
      onSelect: onOpenReports,
    },
    {
      label: 'Workspace activity',
      icon: <Activity size={15} />,
      onSelect: onOpenActivity,
    },
    {
      label: 'Import from Trello',
      icon: <Import size={15} />,
      onSelect: onOpenTrelloImport,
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
    {
      label: 'Workspace settings',
      icon: <Settings2 size={15} />,
      separatorBefore: onConnectToServer ? false : true,
      onSelect: onOpenWorkspaceSettings,
    },
    {
      label: 'New workspace',
      icon: <Plus size={15} />,
      onSelect: onNewWorkspace,
    },
  ];

  const workspaceSwitcher = (
    <ActionMenu
      label={`Switch workspace: ${activeWorkspace.name}`}
      title={activeWorkspace.name}
      actions={workspaceActions}
      align="start"
      buttonClassName="inline-flex h-9 min-w-[96px] max-w-[136px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-left text-[13px] font-bold text-ink transition hover:bg-canvas 2xl:max-w-[170px]"
    >
      <FolderKanban size={15} aria-hidden="true" className="shrink-0 text-ember-strong" />
      <span className="min-w-0 overflow-x-auto whitespace-nowrap kando-chip-row">{activeWorkspace.name}</span>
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
      label: 'Settings',
      icon: <Settings2 size={15} />,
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

  const boardSwitcher = (
    <BoardSwitcher
      boards={boards}
      currentBoardId={currentBoardId}
      recentBoardIds={workspace.recentBoardIds}
      onOpenBoard={onOpenBoard}
      onGoHome={onGoHome}
      buttonClassName={board ? 'max-w-[132px] shrink' : 'max-w-[160px] shrink-0'}
    />
  );

  const workspaceMenuButton = (className: string) => (
    <ActionMenu
      label="Workspace menu"
      title="Workspace menu"
      actions={workspaceMenuActions}
      align="end"
      menuClassName="w-72"
      buttonClassName={`relative h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink xl:h-9 xl:w-9 ${className}`}
    >
      <Menu size={18} aria-hidden="true" />
    </ActionMenu>
  );

  const myCardsButton = (
    <button
      type="button"
      onClick={onOpenMyCards}
      aria-label="My cards"
      title="My cards"
      aria-current={activeView === 'my-cards' ? 'page' : undefined}
      className={`grid h-10 w-10 place-items-center rounded-full border transition xl:h-9 xl:w-9 ${
        activeView === 'my-cards'
          ? 'border-ink bg-ink text-paper'
          : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink'
      }`}
    >
      <LayoutGrid size={16} aria-hidden="true" />
    </button>
  );

  const undoRedo = (
    <>
      <HeaderIconButton label={undoTitle} onClick={onUndo} disabled={!canUndo}>
        <Undo2 size={17} aria-hidden="true" />
      </HeaderIconButton>
      <HeaderIconButton label={redoTitle} onClick={onRedo} disabled={!canRedo}>
        <Redo2 size={17} aria-hidden="true" />
      </HeaderIconButton>
    </>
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
      <Inbox size={17} aria-hidden="true" />
    </HeaderIconButton>
  );

  const commandButton = (
    <HeaderIconButton label="Open command palette (Ctrl+K)" onClick={onOpenCommandPalette}>
      <Command size={17} aria-hidden="true" />
    </HeaderIconButton>
  );

  const showBack = activeView !== 'home';

  return (
    <>
      <header className="sticky top-0 z-30 flex-none border-b border-line/80 bg-paper/95 backdrop-blur-xl">
        {status ? <StatusChip toast={status} onDismiss={onDismissStatus} /> : null}

        {/* Phone and tablet header: one compact row. */}
        <div className="kando-mobile-header flex h-16 w-full items-center gap-1.5 px-3 sm:px-5 xl:hidden">
          {showBack ? (
            <button
              type="button"
              onClick={onGoHome}
              aria-label="Kando — go to workspace home"
              title="Go to workspace home"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl transition hover:bg-canvas"
            >
              <LogoMark />
            </button>
          ) : (
            <div className="grid h-11 w-11 shrink-0 place-items-center">
              <LogoMark />
            </div>
          )}
          <div className="flex min-w-0 flex-1 items-center">{boardSwitcher}</div>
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
          {workspaceMenuButton('grid')}
          <div className="hidden shrink-0 sm:block">
            <ProfileButton displayName={workspace.settings.displayName} onClick={onOpenSettings} compact />
          </div>
        </div>

        {/* Desktop header. */}
        <div className="mx-auto hidden w-full max-w-[1440px] items-center gap-2 px-5 xl:flex xl:h-[68px] 2xl:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {showBack ? (
              <button
                type="button"
                onClick={onGoHome}
                aria-label="Kando — go to workspace home"
                className="shrink-0 rounded-xl"
              >
                <Wordmark />
              </button>
            ) : (
              <div className="shrink-0">
                <Wordmark />
              </div>
            )}

            {board ? (
              <>
                <button
                  type="button"
                  onClick={onGoHome}
                  title="All boards"
                  className="ml-1 inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[13px] font-bold text-ink-soft transition hover:bg-ink/[0.06] hover:text-ink"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                  All boards
                </button>
                <span className="mx-0.5 h-5 w-px bg-ink/10" aria-hidden="true" />
                <div className="ml-0.5 flex min-w-0 max-w-[150px] shrink items-center">{boardSwitcher}</div>
                <div className="min-w-[60px] flex-1">
                  <EditableTitle
                    as="h1"
                    value={board.title}
                    onSave={onRenameBoard}
                    ariaLabel="board title"
                    maxLength={80}
                    className="font-display text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink"
                    viewClassName="block max-w-full overflow-x-auto whitespace-nowrap kando-chip-row"
                  />
                </div>
              </>
            ) : (
              <div className="ml-1 flex min-w-0 flex-1 items-center gap-2">
                {workspaceSwitcher}
                {boardSwitcher}
              </div>
            )}
          </div>

          <div className="w-[184px] flex-none 2xl:w-[240px]">
            <SearchBox
              workspace={workspace}
              currentBoardId={board?.id}
              onSelectResult={onSelectSearchResult}
              focusRef={searchFocusRef}
            />
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            {board ? workspaceSwitcher : null}
            {workspaceMenuButton('grid')}
            <HeaderIconButton
              label="Open planner"
              onClick={onOpenPlanner}
              active={activeView === 'planner'}
            >
              <CalendarDays size={17} aria-hidden="true" />
            </HeaderIconButton>
            <HeaderIconButton
              label="Open reports"
              onClick={onOpenReports}
              active={activeView === 'reports'}
            >
              <FileBarChart size={17} aria-hidden="true" />
            </HeaderIconButton>
            <HeaderIconButton
              label="Open workspace activity"
              onClick={onOpenActivity}
              active={activeView === 'activity'}
            >
              <Activity size={17} aria-hidden="true" />
            </HeaderIconButton>
            {myCardsButton}
            <span
              title={undoTitle}
              className="hidden h-10 max-w-[150px] items-center overflow-x-auto whitespace-nowrap kando-chip-row rounded-full bg-surface/60 px-3 text-[11px] font-semibold text-muted 2xl:inline-flex"
            >
              {undoLabel ? `Undo: ${undoLabel}` : 'Nothing to undo'}
            </span>
            {undoRedo}
            <span className="mx-0.5 h-5 w-px bg-ink/10" aria-hidden="true" />
            {captureButton}
            {inboxButton}
            {commandButton}
            <HeaderIconButton label="Keyboard shortcuts (?)" onClick={onOpenShortcuts}>
              <Keyboard size={17} aria-hidden="true" />
            </HeaderIconButton>
            {!board ? (
              <button
                type="button"
                onClick={onNewBoard}
                className="ml-0.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-3 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f]"
              >
                <Plus size={16} aria-hidden="true" />
                New board
              </button>
            ) : null}
            <div className="ml-0.5">
              <ProfileButton displayName={workspace.settings.displayName} onClick={onOpenSettings} />
            </div>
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
