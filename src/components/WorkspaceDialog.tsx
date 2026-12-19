import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Archive,
  Building2,
  Check,
  Copy,
  FolderKanban,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { BackgroundId, KandoState, WorkspaceRole } from '../types';
import { BACKGROUNDS } from '../lib/backgrounds';
import {
  addWorkspaceMember,
  archiveWorkspace,
  createCollection,
  createWorkspace,
  deleteCollection,
  deleteWorkspace,
  duplicateWorkspace,
  removeWorkspaceMember,
  renameCollection,
  restoreWorkspace,
  setViewAsMember,
  switchWorkspace,
  updateWorkspaceDetails,
  updateWorkspaceMember,
} from '../lib/pro';
import { getActiveWorkspace, getCurrentUserMember, getViewAsMember } from '../lib/roles';
import { MemberAvatar } from './MemberAvatar';
import { Modal } from './Modal';

interface WorkspaceDialogProps {
  workspace: KandoState;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onCreateWorkspace?: (name: string) => Promise<void>;
  onSwitchWorkspace?: (workspaceId: string) => Promise<void>;
  focusNewWorkspace?: boolean;
  canUsePortfolios?: boolean;
}

const ROLES: WorkspaceRole[] = ['Admin', 'Member', 'Observer', 'Guest'];

export function WorkspaceDialog({
  workspace,
  onClose,
  onChange,
  onCreateWorkspace,
  onSwitchWorkspace,
  focusNewWorkspace = false,
  canUsePortfolios = true,
}: WorkspaceDialogProps) {
  const active = getActiveWorkspace(workspace);
  const currentUser = getCurrentUserMember(workspace);
  const viewAs = getViewAsMember(workspace);

  const [name, setName] = useState(active.name);
  const [description, setDescription] = useState(active.description);
  const [defaultBackground, setDefaultBackground] = useState<BackgroundId>(active.defaultBackground);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberEmail, setNewMemberEmail] = useState('');
  const [newMemberRole, setNewMemberRole] = useState<WorkspaceRole>('Member');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [confirmDeleteWorkspaceId, setConfirmDeleteWorkspaceId] = useState<string | null>(null);
  const [workspaceActionError, setWorkspaceActionError] = useState<string | null>(null);
  const [creatingWorkspace, setCreatingWorkspace] = useState(false);
  const newWorkspaceRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(active.name);
    setDescription(active.description);
    setDefaultBackground(active.defaultBackground);
  }, [active.id, active.name, active.description, active.defaultBackground]);

  useEffect(() => {
    if (focusNewWorkspace) newWorkspaceRef.current?.focus();
  }, [focusNewWorkspace]);

  const detailsChanged =
    name.trim().length > 0 &&
    (name.trim() !== active.name ||
      description.trim() !== active.description ||
      defaultBackground !== active.defaultBackground);

  const saveDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detailsChanged) return;
    onChange(
      (state) =>
        updateWorkspaceDetails(state, active.id, {
          name,
          description,
          defaultBackground,
        }),
      'Update workspace details',
    );
  };

  const addMemberSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const memberName = newMemberName.trim();
    if (!memberName) return;
    onChange(
      (state) =>
        addWorkspaceMember(state, active.id, {
          name: memberName,
          email: newMemberEmail,
          role: newMemberRole,
        }),
      `Add workspace member ${memberName}`,
    );
    setNewMemberName('');
    setNewMemberEmail('');
    setNewMemberRole('Member');
  };

  const addCollectionSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const collectionName = newCollectionName.trim();
    if (!collectionName) return;
    onChange(
      (state) => createCollection(state, active.id, collectionName),
      `Create collection “${collectionName}”`,
    );
    setNewCollectionName('');
  };

  const createWorkspaceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const workspaceName = newWorkspaceName.trim();
    if (!workspaceName || creatingWorkspace) return;
    setWorkspaceActionError(null);
    if (onCreateWorkspace) {
      setCreatingWorkspace(true);
      try {
        await onCreateWorkspace(workspaceName);
        setNewWorkspaceName('');
      } catch (error) {
        setWorkspaceActionError(
          error instanceof Error && error.message
            ? error.message
            : 'Could not create the workspace. Try again.',
        );
      } finally {
        setCreatingWorkspace(false);
      }
      return;
    }
    onChange((state) => createWorkspace(state, workspaceName), `Create workspace “${workspaceName}”`);
    setNewWorkspaceName('');
  };

  const boardCount = (workspaceId: string) =>
    workspace.boards.filter((board) => board.workspaceId === workspaceId && !board.archived).length;

  return (
    <Modal
      onClose={onClose}
      labelledBy="workspace-dialog-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[820px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Building2 size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Local workspaces
              </p>
              <h2
                id="workspace-dialog-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Workspace settings
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close workspace settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-8 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          {/* Workspaces */}
          <section aria-labelledby="workspaces-list-heading">
            <div className="flex items-center gap-2">
              <Building2 size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="workspaces-list-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Workspaces ({workspace.workspaces.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Every workspace keeps its own boards, members, and collections.
            </p>
            <ul className="mt-2.5 space-y-1.5" aria-label="Workspaces">
              {workspace.workspaces.map((item) => {
                const isActive = item.id === active.id;
                const count = boardCount(item.id);
                const confirming = confirmDeleteWorkspaceId === item.id;
                return (
                  <li
                    key={item.id}
                    className={`rounded-2xl border p-2.5 ${
                      isActive ? 'border-ink/25 bg-paper' : 'border-line bg-paper/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 break-words text-left text-[13.5px] font-bold leading-snug text-ink">
                        {item.name}
                      </span>
                      {isActive ? (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-ink px-2 text-[10.5px] font-bold text-paper">
                          <Check size={11} aria-hidden="true" />
                          Active
                        </span>
                      ) : null}
                      {item.archived ? (
                        <span className="inline-flex h-6 items-center rounded-full bg-canvas px-2 text-[10.5px] font-bold text-muted">
                          Archived
                        </span>
                      ) : null}
                      <span className="text-[11px] font-semibold text-muted">
                        {count} {count === 1 ? 'board' : 'boards'}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {!isActive && !item.archived ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (onSwitchWorkspace) {
                              setWorkspaceActionError(null);
                              void onSwitchWorkspace(item.id).catch((error: unknown) => {
                                setWorkspaceActionError(
                                  error instanceof Error && error.message
                                    ? error.message
                                    : 'Could not switch the workspace. Try again.',
                                );
                              });
                              return;
                            }
                            onChange(
                              (state) => switchWorkspace(state, item.id),
                              `Switch to workspace “${item.name}”`,
                            );
                          }}
                          className="h-8 rounded-full bg-ink px-3 text-[11.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                        >
                          Switch
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() =>
                          onChange(
                            (state) => duplicateWorkspace(state, item.id, workspace.settings.displayName),
                            `Duplicate workspace “${item.name}”`,
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                      >
                        <Copy size={12} aria-hidden="true" />
                        Duplicate
                      </button>
                      {item.archived ? (
                        <button
                          type="button"
                          onClick={() =>
                            onChange(
                              (state) => restoreWorkspace(state, item.id),
                              `Restore workspace “${item.name}”`,
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <RotateCcw size={12} aria-hidden="true" />
                          Restore
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onChange(
                              (state) => archiveWorkspace(state, item.id),
                              `Archive workspace “${item.name}”`,
                            )
                          }
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <Archive size={12} aria-hidden="true" />
                          Archive
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteWorkspaceId(confirming ? null : item.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11.5px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
                      >
                        <Trash2 size={12} aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                    {confirming ? (
                      <div
                        role="alertdialog"
                        aria-label={`Confirm delete workspace ${item.name}`}
                        className="mt-2 rounded-xl border border-[#F0D79A] bg-[#FBF0D2] p-3"
                      >
                        <p className="text-[12px] font-bold text-[#71500A]">
                          Delete “{item.name}”?
                          {count > 0
                            ? ` It still has ${count} ${count === 1 ? 'board' : 'boards'}. Deleting removes the workspace and its boards.`
                            : ' This workspace has no boards.'}
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onChange(
                                (state) => deleteWorkspace(state, item.id),
                                `Delete workspace “${item.name}”`,
                              );
                              setConfirmDeleteWorkspaceId(null);
                            }}
                            className="h-8 rounded-full bg-ember-strong px-3 text-[11.5px] font-bold text-white transition hover:bg-[#9f3519]"
                          >
                            Delete workspace
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteWorkspaceId(null)}
                            className="h-8 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <form onSubmit={createWorkspaceSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <label htmlFor="new-workspace-name" className="sr-only">
                New workspace name
              </label>
              <input
                id="new-workspace-name"
                ref={newWorkspaceRef}
                value={newWorkspaceName}
                onChange={(event) => setNewWorkspaceName(event.target.value)}
                maxLength={60}
                placeholder="New workspace name…"
                autoComplete="off"
                className="h-10 min-w-[160px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newWorkspaceName.trim() || creatingWorkspace}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                {creatingWorkspace ? 'Creating…' : 'Create workspace'}
              </button>
            </form>
            {workspaceActionError ? (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-[#F0D79A] bg-[#FBF0D2] px-3 py-2 text-[12px] font-semibold text-[#71500A]"
              >
                {workspaceActionError}
              </p>
            ) : null}
          </section>

          {/* Current workspace details */}
          <section aria-labelledby="workspace-details-heading">
            <h3
              id="workspace-details-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Current workspace · {active.name}
            </h3>
            <form onSubmit={saveDetails} className="mt-2.5 space-y-3">
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Workspace name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  className="mt-1 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-semibold text-ink transition focus:border-ember-strong"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Description</span>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={240}
                  placeholder="What is this workspace for?"
                  className="mt-1 w-full resize-none rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink transition placeholder:text-muted focus:border-ember-strong"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Default board background</span>
                <select
                  value={defaultBackground}
                  onChange={(event) => setDefaultBackground(event.target.value as BackgroundId)}
                  className="mt-1 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[13.5px] font-semibold text-ink transition focus:border-ember-strong"
                >
                  {BACKGROUNDS.map((background) => (
                    <option key={background.id} value={background.id}>
                      {background.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                disabled={!detailsChanged}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Save size={14} aria-hidden="true" />
                Save workspace details
              </button>
            </form>
          </section>

          {/* Members & roles */}
          <section aria-labelledby="workspace-members-heading">
            <div className="flex items-center gap-2">
              <Users size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="workspace-members-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Members &amp; roles ({active.members.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Roles are local labels for now. Board members are picked from this list, and each
              board keeps its own view or edit permissions.
            </p>
            <ul className="mt-2.5 space-y-1.5" aria-label="Workspace members">
              {active.members.map((member) => {
                const isCurrent = member.id === currentUser?.id;
                return (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <MemberAvatar member={member} size="md" />
                    <input
                      key={`${member.id}-${member.name}`}
                      defaultValue={member.name}
                      aria-label={`Workspace member name: ${member.name}`}
                      maxLength={40}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== member.name) {
                          onChange(
                            (state) =>
                              updateWorkspaceMember(state, active.id, member.id, { name: next }),
                            `Rename member ${member.name}`,
                          );
                        } else {
                          event.target.value = member.name;
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-9 min-w-[110px] flex-1 rounded-xl border border-transparent bg-transparent px-2 text-[13px] font-semibold text-ink transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <input
                      key={`${member.id}-${member.email}`}
                      defaultValue={member.email}
                      aria-label={`Workspace member email: ${member.name}`}
                      placeholder="Email (optional)"
                      maxLength={80}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next !== member.email) {
                          onChange(
                            (state) =>
                              updateWorkspaceMember(state, active.id, member.id, { email: next }),
                            `Update email for ${member.name}`,
                          );
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-9 w-[150px] rounded-xl border border-transparent bg-transparent px-2 text-[12px] font-semibold text-ink-soft transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <select
                      aria-label={`Workspace role for ${member.name}`}
                      value={member.role}
                      disabled={isCurrent}
                      onChange={(event) =>
                        onChange(
                          (state) =>
                            updateWorkspaceMember(state, active.id, member.id, {
                              role: event.target.value as WorkspaceRole,
                            }),
                          `Change role for ${member.name}`,
                        )
                      }
                      className="h-9 rounded-full border border-line bg-surface px-2.5 text-[12px] font-bold text-ink transition focus:border-ember-strong disabled:opacity-60"
                    >
                      {ROLES.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                    {isCurrent ? (
                      <span className="rounded-full bg-ink/[0.07] px-2 py-1 text-[10.5px] font-bold text-ink-soft">
                        You
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Remove workspace member ${member.name}`}
                        onClick={() =>
                          onChange(
                            (state) => removeWorkspaceMember(state, active.id, member.id),
                            `Remove member ${member.name}`,
                          )
                        }
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            <form onSubmit={addMemberSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <label htmlFor="new-workspace-member-name" className="sr-only">
                New workspace member name
              </label>
              <input
                id="new-workspace-member-name"
                value={newMemberName}
                onChange={(event) => setNewMemberName(event.target.value)}
                maxLength={40}
                placeholder="Member name…"
                autoComplete="off"
                className="h-10 min-w-[130px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <label htmlFor="new-workspace-member-email" className="sr-only">
                New workspace member email
              </label>
              <input
                id="new-workspace-member-email"
                value={newMemberEmail}
                onChange={(event) => setNewMemberEmail(event.target.value)}
                maxLength={80}
                placeholder="Email (optional)"
                autoComplete="off"
                className="h-10 w-[160px] rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <label htmlFor="new-workspace-member-role" className="sr-only">
                New workspace member role
              </label>
              <select
                id="new-workspace-member-role"
                value={newMemberRole}
                onChange={(event) => setNewMemberRole(event.target.value as WorkspaceRole)}
                className="h-10 rounded-full border border-line bg-surface px-3 text-[12.5px] font-bold text-ink transition focus:border-ember-strong"
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!newMemberName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add member
              </button>
            </form>

            <div className="mt-4 rounded-2xl border border-line bg-paper p-3.5">
              <label htmlFor="view-as-select" className="block text-[12px] font-bold text-ink-soft">
                View as
              </label>
              <select
                id="view-as-select"
                value={viewAs?.id ?? ''}
                onChange={(event) =>
                  onChange(
                    (state) => setViewAsMember(state, event.target.value || null),
                    event.target.value ? 'Switch view as member' : 'Switch view as myself',
                  )
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
              >
                <option value="">Myself ({workspace.settings.displayName}, Admin)</option>
                {active.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name} · {member.role}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                Preview Kando as another member. Observers and guests see boards read-only, with
                editing controls hidden.
              </p>
            </div>
          </section>

          {/* Collections */}
          <section aria-labelledby="workspace-collections-heading">
            <div className="flex items-center gap-2">
              <FolderKanban size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="workspace-collections-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Collections ({active.collections.length})
              </h3>
            </div>
            {canUsePortfolios ? (
              <>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Group boards into named collections on the workspace home. Assign boards from each
              board&apos;s menu.
            </p>
            {active.collections.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No collections yet. Create one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5" aria-label="Collections">
                {active.collections.map((collection) => (
                  <li
                    key={collection.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <input
                      key={`${collection.id}-${collection.name}`}
                      defaultValue={collection.name}
                      aria-label={`Collection name: ${collection.name}`}
                      maxLength={40}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== collection.name) {
                          onChange(
                            (state) => renameCollection(state, active.id, collection.id, next),
                            `Rename collection ${collection.name}`,
                          );
                        } else {
                          event.target.value = collection.name;
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className="h-9 min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-semibold text-ink transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <span className="shrink-0 text-[11px] font-semibold text-muted">
                      {collection.boardIds.length}{' '}
                      {collection.boardIds.length === 1 ? 'board' : 'boards'}
                    </span>
                    <button
                      type="button"
                      aria-label={`Delete collection: ${collection.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteCollection(state, active.id, collection.id),
                          `Delete collection ${collection.name}`,
                        )
                      }
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addCollectionSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <label htmlFor="new-collection-name" className="sr-only">
                New collection name
              </label>
              <input
                id="new-collection-name"
                value={newCollectionName}
                onChange={(event) => setNewCollectionName(event.target.value)}
                maxLength={40}
                placeholder="New collection name…"
                autoComplete="off"
                className="h-10 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newCollectionName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add collection
              </button>
            </form>
              </>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-muted">
                Portfolios need Pro or Team. Existing collections stay visible on the home page.{' '}
                <a href="/billing" className="font-bold text-ember-strong underline">
                  See plans
                </a>
              </p>
            )}
          </section>
        </div>

        <div className="flex flex-none items-center justify-end border-t border-line/80 px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 sm:px-7 sm:pb-4">
          <button
            type="button"
            onClick={onClose}
            className="h-11 rounded-full bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-[#2b352f]"
          >
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
