import { useState, type FormEvent } from 'react';
import {
  Archive,
  Copy,
  Download,
  Eye,
  Globe,
  Import,
  LayoutTemplate,
  Lock,
  Plus,
  Save,
  Settings2,
  SlidersHorizontal,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { Board, BoardVisibility, CustomField, CustomFieldType, KandoState, Workspace } from '../types';
import {
  addLabel,
  addMember,
  deleteLabel,
  deleteMember,
  recolorLabel,
  recolorMember,
  renameBoard,
  renameLabel,
  renameMember,
  setBoardBackground,
  setBoardDescription,
  setBoardVisibility,
} from '../lib/boardState';
import { BACKGROUNDS, getBackground } from '../lib/backgrounds';
import { CUSTOM_FIELD_TYPE_LABELS } from '../lib/customFields';
import { LABEL_COLORS, nextMemberColor } from '../lib/labels';
import {
  addCustomField,
  deleteCardTemplate,
  deleteCustomField,
  setBoardMemberRole,
  updateCustomField,
} from '../lib/pro';
import { BOARD_ROLE_LABELS } from '../lib/roles';
import { MemberAvatar } from './MemberAvatar';
import { ConfirmDialog, Modal } from './Modal';

interface BoardSettingsDialogProps {
  board: Board;
  workspace: Workspace;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onExportCsv: () => void;
  canExportCsv?: boolean;
}

export function BoardSettingsDialog({
  board,
  workspace,
  onClose,
  onChange,
  onDuplicate,
  onArchive,
  onExportCsv,
  canExportCsv = true,
}: BoardSettingsDialogProps) {
  const [title, setTitle] = useState(board.title);
  const [description, setDescription] = useState(board.description);
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<string>(LABEL_COLORS[0]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberColor, setNewMemberColor] = useState<string>(
    nextMemberColor(board.members.length),
  );
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [pendingFieldDelete, setPendingFieldDelete] = useState<CustomField | null>(null);

  const addFieldSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newFieldName.trim();
    if (!name) return;
    onChange(
      (state) =>
        addCustomField(
          state,
          board.id,
          {
            name,
            type: newFieldType,
            options: newFieldOptions.split(',').map((option) => option.trim()).filter(Boolean),
          },
          'You',
        ),
      `Add custom field “${name}”`,
    );
    setNewFieldName('');
    setNewFieldType('text');
    setNewFieldOptions('');
  };

  const detailsChanged =
    title.trim().length > 0 &&
    (title.trim() !== board.title || description.trim() !== board.description);

  const saveDetails = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detailsChanged) return;
    onChange((state) => {
      let next = renameBoard(state, board.id, title);
      next = setBoardDescription(next, board.id, description);
      return next;
    }, 'Update board details');
  };

  const addLabelSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newLabelName.trim();
    if (!name) return;
    onChange((state) => addLabel(state, board.id, name, newLabelColor), `Add label “${name}”`);
    setNewLabelName('');
  };

  const addMemberSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newMemberName.trim();
    if (!name) return;
    onChange((state) => addMember(state, board.id, name, newMemberColor), `Add member ${name}`);
    setNewMemberName('');
    setNewMemberColor(nextMemberColor(board.members.length + 1));
  };

  return (
    <>
    <Modal
      onClose={onClose}
      labelledBy="board-settings-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[760px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[90dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Settings2 size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                {board.title}
              </p>
              <h2
                id="board-settings-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Board settings
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close board settings"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-4 sm:px-7">
          {/* Details */}
          <section aria-labelledby="board-details-heading">
            <h3
              id="board-details-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Details
            </h3>
            <form onSubmit={saveDetails} className="mt-2.5 space-y-3">
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Board title</span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={80}
                  className="mt-1 h-11 w-full rounded-2xl border border-line bg-surface px-3.5 text-[14px] font-semibold text-ink transition focus:border-ember-strong"
                />
              </label>
              <label className="block">
                <span className="text-[12px] font-bold text-ink-soft">Board description</span>
                <textarea
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  rows={2}
                  maxLength={200}
                  className="mt-1 w-full resize-none rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-[13.5px] leading-relaxed text-ink transition focus:border-ember-strong"
                />
              </label>
              <button
                type="submit"
                disabled={!detailsChanged}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Save size={14} aria-hidden="true" />
                Save details
              </button>
            </form>
            {board.importedFrom === 'trello' ? (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-canvas px-3 py-1.5 text-[11.5px] font-bold text-ink-soft">
                <Import size={13} aria-hidden="true" />
                Imported from Trello
              </p>
            ) : null}
          </section>

          {/* Background */}
          <section aria-labelledby="board-background-heading">
            <h3
              id="board-background-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Background
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Pick a gradient or textured theme for this board. Lists and cards keep readable
              contrast on every background.
            </p>
            <div
              className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3"
              role="group"
              aria-label="Board backgrounds"
            >
              {BACKGROUNDS.map((bg) => {
                const selected = board.background === bg.id;
                return (
                  <button
                    key={bg.id}
                    type="button"
                    aria-label={`Background: ${bg.name}`}
                    aria-pressed={selected}
                    onClick={() =>
                      onChange(
                        (state) => setBoardBackground(state, board.id, bg.id),
                        `Change board background to ${bg.name}`,
                      )
                    }
                    className={`group overflow-hidden rounded-2xl border text-left transition hover:-translate-y-0.5 hover:shadow-card ${
                      selected
                        ? 'border-ink ring-2 ring-ink/15'
                        : 'border-line hover:border-line-strong'
                    }`}
                  >
                    <span
                      className="relative block h-16 w-full"
                      style={{ background: getBackground(bg.id).css }}
                    >
                      <span className="absolute bottom-1.5 left-1.5 flex gap-1">
                        <span className="h-4 w-9 rounded-md bg-white/75 shadow-sm backdrop-blur" />
                        <span className="h-4 w-9 rounded-md bg-white/45 shadow-sm backdrop-blur" />
                      </span>
                    </span>
                    <span className="flex items-center justify-between gap-2 bg-surface px-2.5 py-2">
                      <span className="min-w-0 flex-1 break-words text-left text-[12px] font-bold leading-snug text-ink">{bg.name}</span>
                      {selected ? (
                        <span className="rounded-full bg-ink px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-paper">
                          Current
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Visibility */}
          <section aria-labelledby="board-visibility-heading">
            <div className="flex items-center gap-2">
              {board.visibility === 'private' ? (
                <Lock size={15} aria-hidden="true" className="text-ink-soft" />
              ) : board.visibility === 'public' ? (
                <Globe size={15} aria-hidden="true" className="text-ink-soft" />
              ) : (
                <Users size={15} aria-hidden="true" className="text-ink-soft" />
              )}
              <h3
                id="board-visibility-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Visibility
              </h3>
            </div>
            <label className="mt-2.5 block">
              <span className="text-[12px] font-bold text-ink-soft">Who can see this board</span>
              <select
                aria-label="Board visibility"
                value={board.visibility}
                onChange={(event) => {
                  const visibility = event.target.value as BoardVisibility;
                  onChange(
                    (state) => setBoardVisibility(state, board.id, visibility, 'You'),
                    `Set visibility to ${visibility}`,
                  );
                }}
                className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong sm:w-auto sm:min-w-[220px]"
              >
                <option value="private">Private</option>
                <option value="workspace">Workspace</option>
                <option value="public">Public link</option>
              </select>
            </label>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Stored locally for now. Sharing and public links arrive with the team server.
            </p>
          </section>

          {/* Permissions */}
          <section aria-labelledby="board-permissions-heading">
            <div className="flex items-center gap-2">
              <Eye size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-permissions-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Board permissions ({workspace.members.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Choose what each workspace member can do on this board. Observers and guests are
              view-only. Use “View as” in settings to preview their view.
            </p>
            {workspace.members.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No workspace members yet. Add members in workspace settings.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {workspace.members.map((member) => {
                  const role = board.permissions.roles[member.id] ?? '';
                  return (
                    <li
                      key={member.id}
                      className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                    >
                      <MemberAvatar member={member} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[13px] font-bold text-ink">{member.name}</p>
                        <p className="text-[11px] font-semibold text-muted">
                          Workspace role: {member.role}
                        </p>
                      </div>
                      <label className="sr-only" htmlFor={`board-role-${member.id}`}>
                        Board role for {member.name}
                      </label>
                      <select
                        id={`board-role-${member.id}`}
                        aria-label={`Board role for ${member.name}`}
                        value={role}
                        onChange={(event) => {
                          const nextRole = event.target.value;
                          onChange(
                            (state) =>
                              setBoardMemberRole(
                                state,
                                board.id,
                                member.id,
                                nextRole === '' ? null : (nextRole as keyof typeof BOARD_ROLE_LABELS),
                                'You',
                              ),
                            `Set board role for ${member.name}`,
                          );
                        }}
                        className="h-9 rounded-full border border-line bg-surface px-3 text-[12px] font-bold text-ink transition focus:border-ember-strong"
                      >
                        <option value="">No access</option>
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                        <option value="observer">Observer (view only)</option>
                        <option value="guest">Guest (view only)</option>
                      </select>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Custom fields */}
          <section aria-labelledby="board-fields-heading">
            <div className="flex items-center gap-2">
              <SlidersHorizontal size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-fields-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Custom fields ({board.customFields.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Add fields that fit this board. Values are edited in card detail and shown as chips
              on cards. Deleting a field removes its values from every card.
            </p>
            {board.customFields.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No custom fields yet. Add one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.customFields.map((field) => (
                  <li
                    key={field.id}
                    className="rounded-2xl border border-line bg-paper p-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        key={`${field.id}-${field.name}`}
                        defaultValue={field.name}
                        aria-label={`Custom field name: ${field.name}`}
                        maxLength={40}
                        onBlur={(event) => {
                          const next = event.target.value.trim();
                          if (next && next !== field.name) {
                            onChange(
                              (state) => updateCustomField(state, board.id, field.id, { name: next }),
                              `Rename custom field ${field.name}`,
                            );
                          } else {
                            event.target.value = field.name;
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
                      <span className="shrink-0 rounded-full bg-canvas px-2 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                        {CUSTOM_FIELD_TYPE_LABELS[field.type]}
                      </span>
                      <button
                        type="button"
                        aria-label={`Delete custom field ${field.name}`}
                        onClick={() => setPendingFieldDelete(field)}
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                    {field.type === 'dropdown' ? (
                      <div className="mt-1.5 flex items-center gap-2 px-1">
                        <label
                          htmlFor={`field-options-${field.id}`}
                          className="shrink-0 text-[11px] font-bold text-muted"
                        >
                          Options
                        </label>
                        <input
                          key={`${field.id}-${field.options.join('|')}`}
                          id={`field-options-${field.id}`}
                          defaultValue={field.options.join(', ')}
                          aria-label={`Options for ${field.name}`}
                          placeholder="Comma separated"
                          onBlur={(event) => {
                            const options = event.target.value
                              .split(',')
                              .map((option) => option.trim())
                              .filter(Boolean);
                            if (options.join('|') !== field.options.join('|')) {
                              onChange(
                                (state) => updateCustomField(state, board.id, field.id, { options }),
                                `Edit options for ${field.name}`,
                              );
                            }
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              event.currentTarget.blur();
                            }
                          }}
                          className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-[12px] font-semibold text-ink transition focus:border-ember-strong"
                        />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <form onSubmit={addFieldSubmit} className="mt-2.5 space-y-2 rounded-2xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="new-field-name" className="sr-only">
                  New field name
                </label>
                <input
                  id="new-field-name"
                  value={newFieldName}
                  onChange={(event) => setNewFieldName(event.target.value)}
                  maxLength={40}
                  placeholder="New field name…"
                  autoComplete="off"
                  className="h-10 min-w-[140px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
                />
                <label htmlFor="new-field-type" className="sr-only">
                  New field type
                </label>
                <select
                  id="new-field-type"
                  aria-label="New field type"
                  value={newFieldType}
                  onChange={(event) => setNewFieldType(event.target.value as CustomFieldType)}
                  className="h-10 rounded-full border border-line bg-surface px-3 text-[12.5px] font-bold text-ink transition focus:border-ember-strong"
                >
                  <option value="text">Text</option>
                  <option value="number">Number</option>
                  <option value="date">Date</option>
                  <option value="dropdown">Dropdown</option>
                  <option value="checkbox">Checkbox</option>
                </select>
              </div>
              {newFieldType === 'dropdown' ? (
                <div>
                  <label htmlFor="new-field-options" className="sr-only">
                    Dropdown options
                  </label>
                  <input
                    id="new-field-options"
                    value={newFieldOptions}
                    onChange={(event) => setNewFieldOptions(event.target.value)}
                    placeholder="Options, comma separated (e.g. Small, Medium, Large)"
                    autoComplete="off"
                    className="h-10 w-full rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
                  />
                </div>
              ) : null}
              <button
                type="submit"
                disabled={!newFieldName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add field
              </button>
            </form>
          </section>

          {/* Templates */}
          <section aria-labelledby="board-templates-heading">
            <div className="flex items-center gap-2">
              <LayoutTemplate size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-templates-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Card templates ({board.cardTemplates.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Templates keep the title, description, labels, priority, checklists and custom field
              defaults of a saved card. Use “Save as template” on any card.
            </p>
            {board.cardTemplates.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No templates yet. Open a card menu and choose “Save as template”.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.cardTemplates.map((template) => (
                  <li
                    key={template.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2.5"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-canvas text-ink-soft">
                      <LayoutTemplate size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-[13px] font-bold text-ink">{template.name}</p>
                      <p className="break-words text-[11px] font-semibold leading-snug text-muted">
                        {template.title} · {template.labels.length} labels ·{' '}
                        {template.checklists.length} checklists
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete template ${template.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteCardTemplate(state, board.id, template.id, 'You'),
                          `Delete template ${template.name}`,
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
          </section>

          {/* Labels */}
          <section aria-labelledby="board-labels-heading">
            <div className="flex items-center gap-2">
              <Tag size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-labels-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Labels ({board.labels.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Rename, recolour, or delete labels. Deleting a label removes it from every card on
              this board.
            </p>
            {board.labels.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No labels yet. Add one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.labels.map((label) => (
                  <li
                    key={label.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <input
                      type="color"
                      value={label.color}
                      onChange={(event) =>
                        onChange(
                          (state) => recolorLabel(state, board.id, label.id, event.target.value),
                          `Recolour label ${label.name}`,
                        )
                      }
                      aria-label={`Label colour: ${label.name}`}
                      className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                    />
                    <input
                      key={`${label.id}-${label.name}`}
                      defaultValue={label.name}
                      aria-label={`Label name: ${label.name}`}
                      maxLength={30}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== label.name) {
                          onChange(
                            (state) => renameLabel(state, board.id, label.id, next),
                            `Rename label ${label.name}`,
                          );
                        } else {
                          event.target.value = label.name;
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
                    <button
                      type="button"
                      aria-label={`Delete label: ${label.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteLabel(state, board.id, label.id),
                          `Delete label ${label.name}`,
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
            <form onSubmit={addLabelSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={newLabelColor}
                onChange={(event) => setNewLabelColor(event.target.value)}
                aria-label="New label colour"
                className="h-10 w-11 shrink-0 cursor-pointer rounded-xl border border-line bg-surface p-1"
              />
              <label htmlFor="new-label-name" className="sr-only">
                New label name
              </label>
              <input
                id="new-label-name"
                value={newLabelName}
                onChange={(event) => setNewLabelName(event.target.value)}
                maxLength={30}
                placeholder="New label name…"
                autoComplete="off"
                className="h-10 min-w-[140px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newLabelName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add label
              </button>
            </form>
          </section>

          {/* Members */}
          <section aria-labelledby="board-members-heading">
            <div className="flex items-center gap-2">
              <Users size={15} aria-hidden="true" className="text-ink-soft" />
              <h3
                id="board-members-heading"
                className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Members ({board.members.length})
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              A local people list for this board. Add a member here or from card detail, then
              assign them to cards.
            </p>
            {board.members.length === 0 ? (
              <p className="mt-2.5 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                No members yet. Add one below.
              </p>
            ) : (
              <ul className="mt-2.5 space-y-1.5">
                {board.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-2"
                  >
                    <MemberAvatar member={member} size="md" />
                    <input
                      key={`${member.id}-${member.name}`}
                      defaultValue={member.name}
                      aria-label={`Member name: ${member.name}`}
                      maxLength={40}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== member.name) {
                          onChange(
                            (state) => renameMember(state, board.id, member.id, next),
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
                      className="h-9 min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2.5 text-[13px] font-semibold text-ink transition hover:border-line focus:border-line focus:bg-surface"
                    />
                    <input
                      type="color"
                      value={member.color}
                      onChange={(event) =>
                        onChange(
                          (state) => recolorMember(state, board.id, member.id, event.target.value),
                          `Recolour member ${member.name}`,
                        )
                      }
                      aria-label={`Member colour: ${member.name}`}
                      className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-transparent p-0.5"
                    />
                    <button
                      type="button"
                      aria-label={`Delete member: ${member.name}`}
                      onClick={() =>
                        onChange(
                          (state) => deleteMember(state, board.id, member.id),
                          `Delete member ${member.name}`,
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
            <form onSubmit={addMemberSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
              <input
                type="color"
                value={newMemberColor}
                onChange={(event) => setNewMemberColor(event.target.value)}
                aria-label="New member colour"
                className="h-10 w-11 shrink-0 cursor-pointer rounded-xl border border-line bg-surface p-1"
              />
              <label htmlFor="new-member-name" className="sr-only">
                New member name
              </label>
              <input
                id="new-member-name"
                value={newMemberName}
                onChange={(event) => setNewMemberName(event.target.value)}
                maxLength={40}
                placeholder="New member name…"
                autoComplete="off"
                className="h-10 min-w-[140px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!newMemberName.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={14} aria-hidden="true" />
                Add member
              </button>
            </form>
          </section>

          {/* Board actions */}
          <section aria-labelledby="board-actions-heading">
            <h3
              id="board-actions-heading"
              className="text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Board actions
            </h3>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onDuplicate}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Copy size={14} aria-hidden="true" />
                Duplicate board
              </button>
              <button
                type="button"
                onClick={onExportCsv}
                disabled={!canExportCsv}
                title={!canExportCsv ? 'Advanced export needs Pro or Team.' : undefined}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Download size={14} aria-hidden="true" />
                {canExportCsv ? 'Export CSV' : 'Export CSV · Pro'}
              </button>
              <button
                type="button"
                onClick={onArchive}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
              >
                <Archive size={14} aria-hidden="true" />
                Archive board
              </button>
            </div>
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
    {pendingFieldDelete ? (
      <ConfirmDialog
        title={`Delete “${pendingFieldDelete.name}”?`}
        description="This removes the field and all of its values from every card on this board. Undo still works if you change your mind."
        confirmLabel="Delete field"
        tone="danger"
        onConfirm={() => {
          const field = pendingFieldDelete;
          setPendingFieldDelete(null);
          onChange(
            (state) => deleteCustomField(state, board.id, field.id, 'You'),
            `Delete custom field ${field.name}`,
          );
        }}
        onClose={() => setPendingFieldDelete(null)}
      />
    ) : null}
    </>
  );
}
