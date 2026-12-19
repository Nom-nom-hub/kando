import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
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
  CreditCard,
  FileBarChart,
  FolderKanban,
  Import,
  Inbox,
  Keyboard,
  LayoutGrid,
  LogOut,
  Mail,
  Menu,
  Plug,
  Plus,
  Redo2,
  Search,
  Server,
  Settings2,
  ShieldCheck,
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
        compact ? 'h-11 w-11' : 'h-11 w-11 xl:h-9 xl:w-9'
      }`}
    >
      <span className="grid h-7 w-7 place-items-center rounded-full bg-ink text-[13px] font-bold text-paper">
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
  badgeTestId?: string;
  children: ReactNode;
  className?: string;
  active?: boolean;
}

function HeaderIconButton({
  label,
  onClick,
  disabled = false,
  badge,
  badgeTestId,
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
      className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full border transition disabled:opacity-35 xl:h-9 xl:w-9 ${
        active
          ? 'border-ink bg-ink text-paper hover:bg-ink hover:text-paper'
          : 'border-line bg-surface text-ink-soft hover:bg-canvas hover:text-ink disabled:hover:bg-surface disabled:hover:text-ink-soft'
      } ${className}`}
    >
      {children}
      {badge && badge > 0 ? (
        <span
          data-testid={badgeTestId}
          className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-ember-solid px-1 text-[11px] font-bold leading-none text-white"
        >
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
}

interface TeamMenuActions {
  unread: number;
  onOpenNotifications: () => void;
  onOpenBilling?: () => void;
  onOpenIntegrations?: () => void;
  onOpenAdmin?: () => void;
  onOpenOwner?: () => void;
  onSignOut?: () => void;
}

interface VerifyNoticeProps {
  email: string;
  notice: string | null;
  busy: boolean;
  onResend: () => void;
  onDismiss: () => void;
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
  team?: TeamMenuActions | null;
  teamBar?: ReactNode;
  verify?: VerifyNoticeProps | null;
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
  team = null,
  teamBar = null,
  verify = null,
}: AppHeaderProps) {
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const verifyRef = useRef<HTMLDivElement | null>(null);
  const undoTitle = undoLabel ? `Undo: ${undoLabel}` : 'Undo';
  const redoTitle = redoLabel ? `Redo: ${redoLabel}` : 'Redo';
  const activeWorkspace = getActiveWorkspace(workspace);
  const workspaceOptions = workspace.workspaces.filter((item) => !item.archived);

  useEffect(() => {
    if (!verifyOpen) return undefined;
    const onPointerDown = (event: MouseEvent) => {
      if (verifyRef.current && !verifyRef.current.contains(event.target as Node)) {
        setVerifyOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setVerifyOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [verifyOpen]);

  useEffect(() => {
    if (!verify) setVerifyOpen(false);
  }, [verify]);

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

  const teamOrgActions: MenuAction[] = team
    ? [
        ...(team.onOpenBilling
          ? [
              {
                label: 'Plan',
                icon: <CreditCard size={15} />,
                onSelect: team.onOpenBilling,
              },
            ]
          : []),
        ...(team.onOpenIntegrations
          ? [
              {
                label: 'Integrations',
                icon: <Plug size={15} />,
                onSelect: team.onOpenIntegrations,
              },
            ]
          : []),
        ...(team.onOpenAdmin
          ? [
              {
                label: 'Admin',
                icon: <ShieldCheck size={15} />,
                onSelect: team.onOpenAdmin,
              },
            ]
          : []),
        ...(team.onOpenOwner
          ? [
              {
                label: 'Owner console',
                icon: <Server size={15} />,
                onSelect: team.onOpenOwner,
              },
            ]
          : []),
      ]
    : [];

  const workspaceSwitcher = (
    <ActionMenu
      label={`Switch workspace: ${activeWorkspace.name}`}
      title={activeWorkspace.name}
      actions={workspaceActions}
      align="start"
      menuClassName="w-64"
      buttonClassName="inline-flex h-11 min-w-[100px] max-w-[168px] items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-left text-[13px] font-bold text-ink transition hover:bg-canvas xl:h-9 2xl:max-w-[220px]"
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
    ...teamOrgActions.map((action, index) => ({
      ...action,
      separatorBefore: index === 0,
    })),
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
    ...teamOrgActions.map((action, index) => ({
      ...action,
      separatorBefore: index === 0,
    })),
    ...(team?.onSignOut
      ? [
          {
            label: 'Sign out',
            icon: <LogOut size={15} />,
            danger: true,
            separatorBefore: true,
            onSelect: team.onSignOut,
          },
        ]
      : []),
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
      buttonClassName={`relative grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-soft transition hover:bg-canvas hover:text-ink xl:h-9 xl:w-9 ${className}`}
    >
      <Menu size={18} aria-hidden="true" />
    </ActionMenu>
  );

  const inboxButton = team ? (
    <HeaderIconButton
      label={`Notifications, ${team.unread} unread`}
      onClick={team.onOpenNotifications}
      badge={team.unread}
      badgeTestId="team-unread"
    >
      <Bell size={17} aria-hidden="true" />
    </HeaderIconButton>
  ) : (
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
        <div className="kando-mobile-header flex h-16 w-full items-center gap-1 px-4 sm:gap-1.5 sm:px-6 lg:px-8 2xl:px-12 xl:hidden">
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

        {/* Desktop header: one compact row with core actions only. */}
        <div className="hidden w-full items-center gap-2 px-4 sm:px-6 lg:px-8 xl:flex xl:h-14 2xl:px-12">
          <div className="flex min-w-0 flex-1 items-center gap-2">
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
            <span className="mx-0.5 h-5 w-px shrink-0 bg-ink/10" aria-hidden="true" />
            <div className="flex min-w-0 max-w-[200px] flex-1 items-center 2xl:max-w-[260px]">
              {boardSwitcher}
            </div>
            {teamBar}
          </div>

          <div className="w-[clamp(150px,23vw,360px)] shrink-0">
            <SearchBox
              workspace={workspace}
              currentBoardId={board?.id}
              onSelectResult={onSelectSearchResult}
              focusRef={searchFocusRef}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {inboxButton}
            {!readOnly && board ? (
              <button
                type="button"
                onClick={onOpenQuickCapture}
                aria-label="Create card"
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ember-solid px-3.5 text-[13px] font-bold text-white shadow-sm transition hover:bg-[#9f3519] xl:h-9"
              >
                <Plus size={16} aria-hidden="true" />
                Create
              </button>
            ) : null}
            {!board && activeView !== 'home' ? (
              <button
                type="button"
                onClick={onNewBoard}
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f] xl:h-9"
              >
                <Plus size={16} aria-hidden="true" />
                New board
              </button>
            ) : null}
            {verify ? (
              <div ref={verifyRef} className="relative">
                <button
                  type="button"
                  data-testid="verify-banner"
                  onClick={() => setVerifyOpen((value) => !value)}
                  aria-haspopup="dialog"
                  aria-expanded={verifyOpen}
                  aria-label={`Verify your email — unverified account for ${verify.email}`}
                  title="Verify your email"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-[#F0D79A] bg-[#FBF0D2] px-2.5 text-[13px] font-bold text-[#71500A] transition hover:bg-[#f7e7bf]"
                >
                  <Mail size={14} aria-hidden="true" />
                  <span className="whitespace-nowrap">Verify your email</span>
                  <span className="sr-only">
                    {' '}
                    — we sent a link to {verify.email}. Unverified account.
                  </span>
                </button>
                {verifyOpen ? (
                  <div
                    role="dialog"
                    aria-label="Verify your email"
                    className="absolute right-0 top-[calc(100%+10px)] z-50 w-80 rounded-2xl border border-line bg-surface p-4 text-left shadow-[var(--shadow-lift)]"
                  >
                    <p className="text-[13px] font-bold text-ink">Verify your email</p>
                    <p className="mt-1 break-words text-[13px] font-medium leading-snug text-ink-soft">
                      We sent a verification link to{' '}
                      <span className="font-bold text-ink">{verify.email}</span>.
                    </p>
                    {verify.notice ? (
                      <p
                        role="status"
                        className="mt-2 rounded-xl border border-fern/25 bg-fern-soft px-3 py-2 text-[13px] font-semibold text-ink"
                      >
                        {verify.notice}
                      </p>
                    ) : null}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={verify.onResend}
                        disabled={verify.busy}
                        className="inline-flex h-9 items-center rounded-full bg-ink px-3.5 text-[13px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-50"
                      >
                        {verify.busy ? 'Sending…' : 'Resend email'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          verify.onDismiss();
                          setVerifyOpen(false);
                        }}
                        className="inline-flex h-9 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-bold text-ink transition hover:bg-canvas"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <ProfileButton displayName={workspace.settings.displayName} actions={profileActions} />
          </div>
        </div>
      </header>

      {verify ? (
        <div
          data-testid="verify-banner-mobile"
          className="flex flex-none items-center gap-2 border-b border-[#F0D79A] bg-[#FBF0D2] px-3 py-1.5 text-[13px] font-semibold text-[#71500A] xl:hidden"
        >
          <Mail size={14} aria-hidden="true" className="shrink-0" />
          <span
            className="min-w-0 flex-1 truncate"
            title={`Verify your email — we sent a link to ${verify.email}.`}
          >
            Verify your email — link sent to{' '}
            <span className="font-bold">{verify.email}</span>
            {verify.notice ? ` · ${verify.notice}` : ''}
          </span>
          <button
            type="button"
            onClick={verify.onResend}
            disabled={verify.busy}
            aria-label="Resend email"
            className="shrink-0 font-bold underline decoration-[#B07D2B]/60 decoration-2 underline-offset-2 disabled:opacity-50"
          >
            {verify.busy ? 'Sending…' : 'Resend'}
          </button>
          <button
            type="button"
            onClick={verify.onDismiss}
            className="shrink-0 font-bold underline decoration-[#B07D2B]/60 decoration-2 underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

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
