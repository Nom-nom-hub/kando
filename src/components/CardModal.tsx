import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Ban,
  CalendarDays,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  History,
  ImagePlus,
  LayoutTemplate,
  Link2,
  ListChecks,
  ListTree,
  MessageSquare,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Repeat,
  Save,
  SlidersHorizontal,
  Square,
  Tag,
  ThumbsUp,
  Timer,
  Trash2,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  Attachment,
  Board,
  BoardList,
  Card,
  CardPatch,
  KandoState,
  LabelDef,
  LinkPreview,
  Member,
} from '../types';
import {
  REACTION_EMOJIS,
  addAttachment,
  addLinkAttachment,
  addChecklist,
  addChecklistItem,
  addComment,
  addMember,
  copyChecklistItems,
  deleteAttachment,
  deleteChecklist,
  deleteChecklistItem,
  deleteComment,
  editChecklistItem,
  editComment,
  findCard,
  getBoardChecklists,
  getChecklistProgressFor,
  makeId,
  renameChecklist,
  reorderChecklistItem,
  toggleChecklistItem,
  toggleCommentReaction,
  updateCard,
} from '../lib/boardState';
import {
  MAX_FILE_BYTES,
  formatSize,
  isImageMime,
  readFileAsDataUrl,
  validateAttachmentFile,
} from '../lib/attachments';
import { CARD_COVER_PRESETS } from '../lib/backgrounds';
import { TeamApiError, isTeamServed, teamApi } from '../lib/team';
import {
  collectCardVideoLinks,
  fetchVideoPreview,
  parseVideoLink,
  previewForUrl,
} from '../lib/linkPreviews';
import {
  describeDueDate,
  formatDueDate,
  formatFullTimestamp,
  formatTimestamp,
  getDueBadgeState,
} from '../lib/date';
import { getLabelStyle, nextMemberColor } from '../lib/labels';
import { ActionMenu } from './ActionMenu';
import { saveCardAsTemplate } from '../lib/pro';
import {
  CustomFieldsSection,
  LinksSection,
  PriorityControl,
  RecurrenceSection,
  SubtasksSection,
  TimeSection,
  VotingWatchControls,
} from './CardExtras';
import { CardHistorySection } from './CardHistorySection';
import { LabelChips } from './CardItem';
import { MarkdownView } from './MarkdownView';
import { MemberAvatar } from './MemberAvatar';
import { Modal } from './Modal';

interface CardModalProps {
  board: Board;
  list: BoardList;
  card: Card;
  displayName: string;
  now: Date;
  readOnly: boolean;
  viewerKey: string;
  teamMode?: boolean;
  canUseTimeTracking?: boolean;
  canUseDependencies?: boolean;
  onClose: () => void;
  onChange: (updater: (state: KandoState) => KandoState, label?: string) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMove: () => void;
  onArchive: () => void;
  onOpenBoardSettings: () => void;
  onOpenOnBoard?: () => void;
}

function Section({
  id,
  title,
  icon,
  action,
  children,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="border-t border-line/80 pt-5 first:border-t-0 first:pt-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3
          id={id}
          className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.14em] text-muted"
        >
          <span className="text-ink-soft">{icon}</span>
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function dueBadgeClasses(state: ReturnType<typeof getDueBadgeState>): string {
  if (state === 'overdue') return 'bg-[#FCE5DF] text-[#9F2C16] ring-1 ring-inset ring-[#F3C0B3]';
  if (state === 'soon') return 'bg-[#FBF0D2] text-[#71500A] ring-1 ring-inset ring-[#F0D79A]';
  if (state === 'done') return 'bg-fern-soft text-fern ring-1 ring-inset ring-[#B5DFCE]';
  return 'bg-canvas text-ink-soft';
}

function providerLabel(provider: LinkPreview['provider']): string {
  if (provider === 'youtube') return 'YouTube';
  if (provider === 'vimeo') return 'Vimeo';
  if (provider === 'loom') return 'Loom';
  return 'Video file';
}

function applyPreviewToCard(
  state: KandoState,
  boardId: string,
  cardId: string,
  preview: LinkPreview,
  displayName: string,
  coverMode: 'auto' | 'force' | 'none',
): KandoState {
  const current = findCard(state, boardId, cardId);
  if (!current) return state;
  const linkPreviews = { ...(current.linkPreviews ?? {}), [preview.url]: preview };
  const patch: CardPatch = { linkPreviews };
  if (coverMode === 'force' || (coverMode === 'auto' && !current.cover)) {
    patch.cover = {
      type: 'video',
      value: preview.thumbnailUrl,
      url: preview.url,
      provider: preview.provider,
      title: preview.title,
    };
  }
  return updateCard(state, boardId, cardId, patch, displayName);
}

function AttachmentMedia({ file }: { file: Attachment }) {
  if (file.mime.startsWith('audio/')) {
    return (
      <audio
        controls
        preload="metadata"
        src={file.dataUrl}
        aria-label={`Audio player for ${file.name}`}
        className="mt-2 h-9 w-full max-w-[420px]"
      />
    );
  }
  if (file.mime.startsWith('video/')) {
    return (
      <video
        controls
        preload="metadata"
        src={file.dataUrl}
        aria-label={`Video player for ${file.name}`}
        className="mt-2 max-h-64 w-full max-w-[460px] rounded-xl bg-black"
      />
    );
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Cover                                                                       */
/* -------------------------------------------------------------------------- */

function CoverSection({
  boardId,
  card,
  displayName,
  onChange,
}: {
  boardId: string;
  card: Card;
  displayName: string;
  onChange: CardModalProps['onChange'];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  const setCover = (cover: Card['cover'], label: string) => {
    onChange((state) => updateCard(state, boardId, card.id, { cover }, displayName), label);
  };

  const submitVideoCover = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = videoUrl.trim();
    if (!parseVideoLink(raw)) {
      setVideoError('Paste a Loom, YouTube, Vimeo, or direct video file link.');
      return;
    }
    setVideoError(null);
    setVideoBusy(true);
    try {
      const preview = await fetchVideoPreview(raw);
      if (!preview) {
        setVideoError(
          'Could not load a preview for that link. Check the URL or your connection. The link can still be added as a plain link attachment.',
        );
        return;
      }
      onChange(
        (state) => applyPreviewToCard(state, boardId, card.id, preview, displayName, 'force'),
        'Set video cover',
      );
      setVideoUrl('');
    } catch {
      setVideoError('Could not load a preview right now. The link was not changed.');
    } finally {
      setVideoBusy(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!isImageMime(file.type)) {
      setError('Choose an image file (PNG, JPG, GIF, WebP, or SVG).');
      return;
    }
    const sizeError = validateAttachmentFile(file);
    if (sizeError) {
      setError(sizeError);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setCover({ type: 'image', value: dataUrl }, 'Upload cover image');
    } catch {
      setError('Could not read that image. Try another file.');
    }
  };

  return (
    <div>
      <div className="overflow-hidden rounded-2xl border border-line bg-canvas">
        {card.cover ? (
          card.cover.type === 'image' ? (
            <img src={card.cover.value} alt="Current card cover" className="h-20 w-full object-cover" />
          ) : card.cover.type === 'video' ? (
            <div className="relative h-24 w-full overflow-hidden bg-[#1f2a25]">
              {card.cover.value ? (
                <img
                  src={card.cover.value}
                  alt="Current card cover"
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full bg-[linear-gradient(135deg,#2F6B55_0%,#1F2937_100%)]" />
              )}
              <span className="absolute inset-0 grid place-items-center">
                <span className="grid h-9 w-9 place-items-center rounded-full bg-ember-strong text-white shadow-lift ring-4 ring-white/30">
                  <Play size={15} fill="currentColor" aria-hidden="true" />
                </span>
              </span>
              {card.cover.title ? (
                <span className="absolute bottom-1.5 left-2 right-2 rounded-md bg-black/65 px-1.5 py-0.5 text-left text-[12px] font-bold leading-snug text-white">
                  {card.cover.title}
                </span>
              ) : null}
            </div>
          ) : (
            <div className="h-12 w-full" style={{ background: card.cover.value }} aria-hidden="true" />
          )
        ) : (
          <div className="grid h-12 place-items-center text-[11.5px] font-semibold text-muted">
            No cover
          </div>
        )}
      </div>

      <div className="mt-2.5 grid grid-cols-6 gap-1.5" role="group" aria-label="Cover presets">
        <button
          type="button"
          aria-label="Cover: None"
          aria-pressed={card.cover === null}
          title="No cover"
          onClick={() => setCover(null, 'Remove cover')}
          className={`grid h-8 place-items-center rounded-lg border bg-surface text-muted transition hover:border-line-strong ${
            card.cover === null ? 'border-ink ring-2 ring-ink/15' : 'border-line'
          }`}
        >
          <Ban size={14} aria-hidden="true" />
        </button>
        {CARD_COVER_PRESETS.map((preset) => {
          const selected =
            card.cover !== null &&
            card.cover.type !== 'image' &&
            card.cover.value === preset.value;
          return (
            <button
              key={preset.id}
              type="button"
              aria-label={`Cover: ${preset.name}`}
              aria-pressed={selected}
              title={preset.name}
              onClick={() =>
                setCover({ type: preset.type, value: preset.value }, `Set cover: ${preset.name}`)
              }
              style={{ background: preset.value }}
              className={`h-8 rounded-lg border transition ${
                selected ? 'border-ink ring-2 ring-ink/20' : 'border-black/10 hover:scale-[1.04]'
              }`}
            />
          );
        })}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          aria-label="Upload cover image"
          tabIndex={-1}
          className="sr-only"
          onChange={(event) => {
            void handleFile(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
        >
          <ImagePlus size={14} aria-hidden="true" />
          Upload image
        </button>
        {card.cover?.type === 'image' ? (
          <button
            type="button"
            onClick={() => setCover(null, 'Remove cover')}
            className="inline-flex h-9 items-center rounded-full px-3 text-[12px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
          >
            Remove image
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-xs font-semibold text-[#9F2C16]">
          {error}
        </p>
      ) : null}

      <form onSubmit={submitVideoCover} className="mt-3 rounded-2xl border border-line bg-paper p-2.5">
        <label htmlFor="cover-video-link" className="text-[11.5px] font-bold text-ink-soft">
          Video link cover
        </label>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <input
            id="cover-video-link"
            type="url"
            value={videoUrl}
            onChange={(event) => {
              setVideoUrl(event.target.value);
              setVideoError(null);
            }}
            placeholder="Loom, YouTube, Vimeo, or .mp4 link…"
            autoComplete="off"
            className="h-9 min-w-0 flex-1 rounded-full border border-line bg-surface px-3 text-[12px] font-semibold text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong"
          />
          <button
            type="submit"
            disabled={videoBusy || !videoUrl.trim()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            <Video size={13} aria-hidden="true" />
            {videoBusy ? 'Fetching…' : 'Set video cover'}
          </button>
        </div>
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-muted">
          Fetches a preview only when you add the link. Offline, the link stays a plain link.
        </p>
        {videoError ? (
          <p role="alert" className="mt-1.5 text-[11.5px] font-semibold text-[#9F2C16]">
            {videoError}
          </p>
        ) : null}
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Attachments                                                                 */
/* -------------------------------------------------------------------------- */

function AttachmentsSection({
  board,
  card,
  displayName,
  onChange,
}: {
  board: Board;
  card: Card;
  displayName: string;
  onChange: CardModalProps['onChange'];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const teamMode = isTeamServed();

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  useEffect(
    () => () => {
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore cleanup errors.
        }
      }
      stopStream();
    },
    [],
  );

  const submitLink = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const url = linkUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      setError('Enter a full link starting with http:// or https://.');
      return;
    }
    setError(null);
    setLinkNotice(null);
    onChange(
      (state) => addLinkAttachment(state, board.id, card.id, { name: '', url }, displayName),
      'Add link attachment',
    );
    setLinkUrl('');
    setLinkBusy(true);
    try {
      const preview = await fetchVideoPreview(url);
      if (preview) {
        onChange(
          (state) => applyPreviewToCard(state, board.id, card.id, preview, displayName, 'auto'),
          'Update link preview',
        );
        setLinkNotice('Link saved with a video preview.');
      } else if (parseVideoLink(url)) {
        setLinkNotice('Link saved. Preview is not available right now, so it stays a plain link.');
      } else {
        setLinkNotice('Link saved.');
      }
    } catch {
      setLinkNotice('Link saved. Preview is not available right now, so it stays a plain link.');
    } finally {
      setLinkBusy(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError('Voice recording is not available in this browser. Add an audio file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = async () => {
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stopStream();
        setRecording(false);
        setRecordSeconds(0);
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        chunksRef.current = [];
        if (blob.size === 0) return;
        try {
          const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
          const name = `Voice note ${stamp}.webm`;
          const file = new File([blob], name, { type: blob.type || 'audio/webm' });
          if (teamMode) {
            const uploaded = await teamApi.uploadAttachment(board.id, card.id, file);
            onChange(
              (state) =>
                addAttachment(
                  state,
                  board.id,
                  card.id,
                  {
                    id: uploaded.id,
                    name: uploaded.name,
                    mime: uploaded.mime,
                    size: uploaded.size,
                    dataUrl: uploaded.dataUrl,
                  },
                  displayName,
                ),
              'Add voice note',
            );
            return;
          }
          const dataUrl = await readFileAsDataUrl(file);
          onChange(
            (state) =>
              addAttachment(
                state,
                board.id,
                card.id,
                { name, mime: file.type, size: blob.size, dataUrl },
                displayName,
              ),
            'Add voice note',
          );
        } catch (err) {
          setError(
            err instanceof TeamApiError
              ? err.message
              : 'Could not save that voice note. Try again or add an audio file.',
          );
        }
      };
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((seconds) => seconds + 1);
      }, 1000);
    } catch {
      stopStream();
      setRecording(false);
      setError('Microphone access was blocked. Allow the microphone or add an audio file instead.');
    }
  };

  const stopRecording = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopStream();
      setRecording(false);
    }
  };

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setBusy(true);
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const sizeError = validateAttachmentFile(file);
      if (sizeError) {
        errors.push(sizeError);
        continue;
      }
      try {
        if (teamMode) {
          const uploaded = await teamApi.uploadAttachment(board.id, card.id, file);
          onChange(
            (state) =>
              addAttachment(
                state,
                board.id,
                card.id,
                {
                  id: uploaded.id,
                  name: uploaded.name,
                  mime: uploaded.mime,
                  size: uploaded.size,
                  dataUrl: uploaded.dataUrl,
                },
                displayName,
              ),
            `Attach ${file.name}`,
          );
          continue;
        }
        const dataUrl = await readFileAsDataUrl(file);
        onChange(
          (state) =>
            addAttachment(
              state,
              board.id,
              card.id,
              { name: file.name, mime: file.type, size: file.size, dataUrl },
              displayName,
            ),
          `Attach ${file.name}`,
        );
      } catch (err) {
        errors.push(
          err instanceof TeamApiError
            ? err.message
            : `Could not read “${file.name}”. Try another file.`,
        );
      }
    }
    if (errors.length > 0) setError(errors.join(' '));
    setBusy(false);
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        aria-label="Add attachment file"
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => {
          void handleFiles(event.target.files);
          event.target.value = '';
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-50"
        >
          <Paperclip size={14} aria-hidden="true" />
          {busy ? (teamMode ? 'Uploading…' : 'Reading files…') : 'Add attachment'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (recording) stopRecording();
            else void startRecording();
          }}
          className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[12.5px] font-bold transition disabled:opacity-50 ${
            recording
              ? 'border-ember-strong bg-ember-strong text-white'
              : 'border-line-strong bg-surface text-ink hover:bg-canvas'
          }`}
        >
          {recording ? (
            <Square size={13} fill="currentColor" aria-hidden="true" />
          ) : (
            <Mic size={14} aria-hidden="true" />
          )}
          {recording ? `Stop recording (${recordSeconds}s)` : 'Record voice note'}
        </button>
        <span className="text-[11.5px] font-semibold text-muted">
          Up to {formatSize(MAX_FILE_BYTES)} per file.{' '}
          {teamMode ? 'Stored on your team server.' : 'Stored only in this browser.'}
        </span>
      </div>
      <form onSubmit={submitLink} className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <label htmlFor="card-link-url" className="sr-only">
          Video or link URL
        </label>
        <input
          id="card-link-url"
          type="url"
          value={linkUrl}
          onChange={(event) => {
            setLinkUrl(event.target.value);
            setLinkNotice(null);
          }}
          placeholder="Paste a Loom, YouTube, Vimeo, or video link…"
          autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong"
        />
        <button
          type="submit"
          disabled={linkBusy || !linkUrl.trim()}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
        >
          <Link2 size={14} aria-hidden="true" />
          {linkBusy ? 'Checking link…' : 'Add link'}
        </button>
      </form>
      {linkNotice ? (
        <p role="status" className="mt-1.5 text-[11.5px] font-semibold text-ink-soft">
          {linkNotice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-xl bg-[#FCE8E2] px-3 py-2 text-xs font-semibold text-[#9F2C16]">
          {error}
        </p>
      ) : null}

      {card.attachments.length === 0 ? (
        <p className="mt-3 rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
          No attachments yet. Add images or documents from this device.
        </p>
      ) : (
        <ul className="mt-3 space-y-2" aria-label="Attachments">
          {card.attachments.map((file) => {
            const linkUrl =
              file.url ??
              (file.mime === 'text/uri-list' && /^https?:\/\//i.test(file.dataUrl)
                ? file.dataUrl
                : null);
            return (
              <li
                key={file.id}
                className="flex items-center gap-3 rounded-2xl border border-line bg-paper p-2.5"
              >
                {linkUrl ? (
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-ink-soft">
                    <Link2 size={22} aria-hidden="true" />
                  </span>
                ) : isImageMime(file.mime) ? (
                  <img
                    src={file.dataUrl}
                    alt={`Preview of ${file.name}`}
                    className="h-14 w-14 shrink-0 rounded-xl border border-line object-cover"
                  />
                ) : (
                  <span className="grid h-14 w-14 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-ink-soft">
                    <FileText size={22} aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="break-words text-[13px] font-bold text-ink">{file.name}</p>
                  <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                    {linkUrl ? 'Link attachment' : formatSize(file.size)}
                  </p>
                  {linkUrl ? (
                    <a
                      href={linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open link ${file.name}`}
                      className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-bold text-ember-strong underline-offset-2 hover:underline"
                    >
                      <ExternalLink size={12} aria-hidden="true" />
                      Open link
                    </a>
                  ) : (
                    <a
                      href={file.dataUrl}
                      download={file.name}
                      aria-label={`Download ${file.name}`}
                      className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-bold text-ember-strong underline-offset-2 hover:underline"
                    >
                      <Upload size={12} aria-hidden="true" className="rotate-180" />
                      Download
                    </a>
                  )}
                  <AttachmentMedia file={file} />
                </div>
                <button
                  type="button"
                  aria-label={`Delete attachment ${file.name}`}
                  onClick={() =>
                    onChange(
                      (state) => deleteAttachment(state, board.id, card.id, file.id, displayName),
                      `Delete attachment ${file.name}`,
                    )
                  }
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Checklists                                                                  */
/* -------------------------------------------------------------------------- */

function ChecklistsSection({
  board,
  card,
  displayName,
  onChange,
}: {
  board: Board;
  card: Card;
  displayName: string;
  onChange: CardModalProps['onChange'];
}) {
  const [newChecklistName, setNewChecklistName] = useState('');
  const [newItemText, setNewItemText] = useState<Record<string, string>>({});
  const boardChecklists = useMemo(() => getBoardChecklists(board, card.id), [board, card.id]);

  const addChecklistSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = newChecklistName.trim() || `Checklist ${card.checklists.length + 1}`;
    onChange(
      (state) => addChecklist(state, board.id, card.id, title, displayName),
      `Add checklist ${title}`,
    );
    setNewChecklistName('');
  };

  return (
    <div className="space-y-3">
      {card.checklists.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
          No checklists yet. Add one below to break this card into steps.
        </p>
      ) : null}

      {card.checklists.map((checklist) => {
        const progress = getChecklistProgressFor(checklist);
        const draft = newItemText[checklist.id] ?? '';
        const copySources = boardChecklists.filter((ref) => ref.itemCount > 0);
        return (
          <div key={checklist.id} className="rounded-2xl border border-line bg-paper p-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                key={`${checklist.id}-${checklist.title}`}
                defaultValue={checklist.title}
                aria-label={`Checklist name: ${checklist.title}`}
                maxLength={60}
                onBlur={(event) => {
                  const next = event.target.value.trim();
                  if (next && next !== checklist.title) {
                    onChange(
                      (state) =>
                        renameChecklist(state, board.id, card.id, checklist.id, next, displayName),
                      `Rename checklist ${checklist.title}`,
                    );
                  } else {
                    event.target.value = checklist.title;
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                className="h-9 min-w-[120px] flex-1 rounded-xl border border-transparent bg-transparent px-2 text-[13.5px] font-bold text-ink transition hover:border-line focus:border-line focus:bg-surface"
              />
              <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft shadow-sm">
                {progress.done}/{progress.total}
              </span>
              <button
                type="button"
                aria-label={`Delete checklist ${checklist.title}`}
                onClick={() =>
                  onChange(
                    (state) => deleteChecklist(state, board.id, card.id, checklist.id, displayName),
                    `Delete checklist ${checklist.title}`,
                  )
                }
                className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-canvas">
              <div
                className="h-full rounded-full bg-fern transition-[width]"
                style={{
                  width: progress.total === 0 ? '0%' : `${(progress.done / progress.total) * 100}%`,
                }}
              />
            </div>

            {checklist.items.length > 0 ? (
              <ul className="mt-2.5 space-y-1">
                {checklist.items.map((item, index) => (
                  <li key={item.id} className="group flex items-center gap-1.5 rounded-xl px-1 py-0.5 hover:bg-surface/70">
                    <input
                      type="checkbox"
                      checked={item.done}
                      aria-label={`Toggle ${item.text}`}
                      onChange={() =>
                        onChange(
                          (state) =>
                            toggleChecklistItem(
                              state,
                              board.id,
                              card.id,
                              checklist.id,
                              item.id,
                              displayName,
                            ),
                          `${item.done ? 'Uncheck' : 'Check'} ${item.text}`,
                        )
                      }
                      className="h-4 w-4 shrink-0 accent-[#2F8061]"
                    />
                    <input
                      key={`${item.id}-${item.text}`}
                      defaultValue={item.text}
                      aria-label={`Item text: ${item.text}`}
                      maxLength={140}
                      onBlur={(event) => {
                        const next = event.target.value.trim();
                        if (next && next !== item.text) {
                          onChange(
                            (state) =>
                              editChecklistItem(
                                state,
                                board.id,
                                card.id,
                                checklist.id,
                                item.id,
                                next,
                                displayName,
                              ),
                            `Rename item ${item.text}`,
                          );
                        } else {
                          event.target.value = item.text;
                        }
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          event.currentTarget.blur();
                        }
                      }}
                      className={`h-8 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[13px] font-semibold transition hover:border-line focus:border-line focus:bg-surface ${
                        item.done ? 'text-muted line-through' : 'text-ink'
                      }`}
                    />
                    <button
                      type="button"
                      aria-label={`Move ${item.text} up`}
                      disabled={index === 0}
                      onClick={() =>
                        onChange(
                          (state) =>
                            reorderChecklistItem(
                              state,
                              board.id,
                              card.id,
                              checklist.id,
                              item.id,
                              'up',
                              displayName,
                            ),
                          `Move ${item.text} up`,
                        )
                      }
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink disabled:opacity-25"
                    >
                      <ArrowUp size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${item.text} down`}
                      disabled={index === checklist.items.length - 1}
                      onClick={() =>
                        onChange(
                          (state) =>
                            reorderChecklistItem(
                              state,
                              board.id,
                              card.id,
                              checklist.id,
                              item.id,
                              'down',
                              displayName,
                            ),
                          `Move ${item.text} down`,
                        )
                      }
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink disabled:opacity-25"
                    >
                      <ArrowDown size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete item ${item.text}`}
                      onClick={() =>
                        onChange(
                          (state) =>
                            deleteChecklistItem(
                              state,
                              board.id,
                              card.id,
                              checklist.id,
                              item.id,
                              displayName,
                            ),
                          `Delete item ${item.text}`,
                        )
                      }
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            <form
              className="mt-2.5 flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const text = draft.trim();
                if (!text) return;
                onChange(
                  (state) =>
                    addChecklistItem(state, board.id, card.id, checklist.id, text, makeId('item'), displayName),
                  `Add item ${text}`,
                );
                setNewItemText((value) => ({ ...value, [checklist.id]: '' }));
              }}
            >
              <label htmlFor={`new-item-${checklist.id}`} className="sr-only">
                New item in {checklist.title}
              </label>
              <input
                id={`new-item-${checklist.id}`}
                value={draft}
                onChange={(event) =>
                  setNewItemText((value) => ({ ...value, [checklist.id]: event.target.value }))
                }
                maxLength={140}
                placeholder="Add a step…"
                autoComplete="off"
                className="h-9 min-w-0 flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-ink px-3.5 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
              >
                <Plus size={13} aria-hidden="true" />
                Add item
              </button>
            </form>

            {copySources.length > 0 ? (
              <div className="mt-2 flex items-center gap-2">
                <label
                  htmlFor={`copy-items-${checklist.id}`}
                  className="shrink-0 text-[11px] font-bold text-muted"
                >
                  Copy items from
                </label>
                <select
                  id={`copy-items-${checklist.id}`}
                  value=""
                  onChange={(event) => {
                    const value = event.target.value;
                    if (!value) return;
                    const [sourceCardId, sourceChecklistId] = value.split('::');
                    if (!sourceCardId || !sourceChecklistId) return;
                    onChange(
                      (state) =>
                        copyChecklistItems(
                          state,
                          board.id,
                          card.id,
                          checklist.id,
                          sourceCardId,
                          sourceChecklistId,
                          displayName,
                        ),
                      'Copy checklist items',
                    );
                  }}
                  className="h-8 min-w-0 flex-1 rounded-full border border-line bg-surface px-3 text-[11.5px] font-semibold text-ink-soft transition focus:border-ember-strong"
                >
                  <option value="">Choose a checklist on this board…</option>
                  {copySources.map((ref) => (
                    <option
                      key={`${ref.cardId}::${ref.checklistId}`}
                      value={`${ref.cardId}::${ref.checklistId}`}
                    >
                      {ref.cardTitle} · {ref.checklistTitle} ({ref.itemCount})
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>
        );
      })}

      <form onSubmit={addChecklistSubmit} className="flex flex-wrap items-center gap-2">
        <label htmlFor="new-checklist-name" className="sr-only">
          New checklist name
        </label>
        <input
          id="new-checklist-name"
          value={newChecklistName}
          onChange={(event) => setNewChecklistName(event.target.value)}
          maxLength={60}
          placeholder="New checklist name…"
          autoComplete="off"
          className="h-10 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
        />
        <button
          type="submit"
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
        >
          <ListChecks size={14} aria-hidden="true" />
          Add checklist
        </button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Comments                                                                    */
/* -------------------------------------------------------------------------- */

function CommentsSection({
  board,
  card,
  displayName,
  now,
  onChange,
  teamMode = false,
}: {
  board: Board;
  card: Card;
  displayName: string;
  now: Date;
  onChange: CardModalProps['onChange'];
  teamMode?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onChange(
      (state) => addComment(state, board.id, card.id, text, displayName),
      'Add comment',
    );
    setDraft('');
  };

  return (
    <div>
      <form onSubmit={submit} className="rounded-2xl border border-line bg-paper p-3">
        <label htmlFor="new-comment" className="sr-only">
          New comment
        </label>
        <textarea
          id="new-comment"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          rows={2}
          maxLength={1000}
          placeholder={
            teamMode
              ? `Comment as ${displayName}… type @Name to mention a teammate`
              : `Comment as ${displayName}…`
          }
          className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink transition placeholder:text-muted focus:border-ember-strong"
        />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words text-[11px] font-semibold text-muted">
            Commenting as {displayName}
            {teamMode ? ' · Use @Name to notify a teammate' : ''}
          </span>
          <button
            type="submit"
            disabled={!draft.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
          >
            <MessageSquare size={13} aria-hidden="true" />
            Post comment
          </button>
        </div>
      </form>

      {card.comments.length === 0 ? (
        <p className="mt-3 text-xs text-muted">No comments yet. Start the conversation.</p>
      ) : (
        <ul className="mt-3 space-y-2.5" aria-label="Comments">
          {card.comments.map((comment) => {
            const own = comment.author === displayName;
            const editing = editingId === comment.id;
            return (
              <li key={comment.id} className="rounded-2xl border border-line bg-paper p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink/[0.08] text-[10px] font-bold text-ink-soft">
                      {comment.author.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 break-words text-[12.5px] font-bold text-ink">{comment.author}</span>
                    <time
                      dateTime={comment.createdAt}
                      title={formatFullTimestamp(comment.createdAt)}
                      className="shrink-0 text-[11px] font-semibold text-muted"
                    >
                      {formatTimestamp(comment.createdAt, now)}
                      {comment.editedAt ? ' · edited' : ''}
                    </time>
                  </div>
                  {own && !editing ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        aria-label="Edit comment"
                        onClick={() => {
                          setEditingId(comment.id);
                          setEditText(comment.text);
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-surface hover:text-ink"
                      >
                        <Pencil size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete comment"
                        onClick={() =>
                          onChange(
                            (state) => deleteComment(state, board.id, card.id, comment.id, displayName),
                            'Delete comment',
                          )
                        }
                        className="grid h-7 w-7 place-items-center rounded-lg text-muted transition hover:bg-[#FCE8E2] hover:text-[#9F2C16]"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {editing ? (
                  <div className="mt-2">
                    <label htmlFor={`edit-comment-${comment.id}`} className="sr-only">
                      Edit comment
                    </label>
                    <textarea
                      id={`edit-comment-${comment.id}`}
                      value={editText}
                      onChange={(event) => setEditText(event.target.value)}
                      rows={2}
                      maxLength={1000}
                      className="w-full resize-none rounded-xl border border-line bg-surface px-3 py-2 text-[13px] leading-relaxed text-ink focus:border-ember-strong"
                    />
                    <div className="mt-1.5 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!editText.trim()}
                        onClick={() => {
                          onChange(
                            (state) =>
                              editComment(state, board.id, card.id, comment.id, editText, displayName),
                            'Edit comment',
                          );
                          setEditingId(null);
                        }}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-ink px-3 text-[11.5px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                      >
                        <Save size={12} aria-hidden="true" />
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-8 rounded-full px-3 text-[11.5px] font-bold text-muted transition hover:bg-surface hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
                    {comment.text}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-1">
                  {REACTION_EMOJIS.map((emoji) => {
                    const names = comment.reactions[emoji] ?? [];
                    const active = names.includes(displayName);
                    return (
                      <button
                        key={emoji}
                        type="button"
                        aria-label={`React ${emoji} to comment by ${comment.author}`}
                        aria-pressed={active}
                        title={names.length > 0 ? names.join(', ') : `React ${emoji}`}
                        onClick={() =>
                          onChange(
                            (state) =>
                              toggleCommentReaction(
                                state,
                                board.id,
                                card.id,
                                comment.id,
                                emoji,
                                displayName,
                              ),
                            `${active ? 'Remove' : 'Add'} reaction ${emoji}`,
                          )
                        }
                        className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[12px] transition ${
                          active
                            ? 'border-ember-strong/50 bg-ember-soft text-ink'
                            : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                        }`}
                      >
                        <span aria-hidden="true">{emoji}</span>
                        {names.length > 0 ? (
                          <span className="text-[10.5px] font-bold">{names.length}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* CardModal                                                                   */
/* -------------------------------------------------------------------------- */

function VideoLinksSection({
  board,
  card,
  displayName,
  onChange,
}: {
  board: Board;
  card: Card;
  displayName: string;
  onChange: CardModalProps['onChange'];
}) {
  const links = useMemo(() => collectCardVideoLinks(card), [card]);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);

  if (links.length === 0) return null;

  return (
    <Section id="card-video-links-heading" title="Video links" icon={<Video size={14} aria-hidden="true" />}>
      <div className="space-y-2.5">
        {links.map((link) => {
          const preview = previewForUrl(card, link.url);
          const playing = playingUrl === link.url && preview !== null;
          const isCover =
            card.cover?.type === 'video' && card.cover.url === preview?.url;
          return (
            <div key={link.url} className="overflow-hidden rounded-2xl border border-line bg-paper">
              {playing && preview ? (
                <div>
                  {preview.provider === 'direct' ? (
                    <video
                      controls
                      autoPlay
                      src={preview.embedUrl}
                      aria-label={`Video player for ${link.name}`}
                      className="max-h-[360px] w-full bg-black"
                    />
                  ) : (
                    <iframe
                      src={preview.embedUrl}
                      title={preview.title || link.name}
                      allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
                      allowFullScreen
                      className="aspect-video w-full border-0 bg-black"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <span className="min-w-0 flex-1 break-words text-[12px] font-bold text-ink">
                      {preview.title || link.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlayingUrl(null)}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                    >
                      <X size={12} aria-hidden="true" />
                      Close video
                    </button>
                  </div>
                </div>
              ) : preview ? (
                <div className="flex flex-col gap-3 p-2.5 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => setPlayingUrl(link.url)}
                    aria-label={`Play video: ${preview.title || link.name}`}
                    className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl bg-[#1f2a25] sm:w-44"
                  >
                    {preview.thumbnailUrl ? (
                      <img
                        src={preview.thumbnailUrl}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="block h-full w-full bg-[linear-gradient(135deg,#2F6B55_0%,#1F2937_100%)]" />
                    )}
                    <span className="absolute inset-0 grid place-items-center">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-ember-strong text-white shadow-lift ring-4 ring-white/30">
                        <Play size={16} fill="currentColor" aria-hidden="true" />
                      </span>
                    </span>
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-[13px] font-bold text-ink">
                      {preview.title || link.name}
                    </p>
                    <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                      {providerLabel(preview.provider)} ·{' '}
                      {link.name === 'Description link' ? 'From description' : 'Link attachment'}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPlayingUrl(link.url)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-ink px-3 text-[11.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                      >
                        <Play size={12} fill="currentColor" aria-hidden="true" />
                        Play here
                      </button>
                      {!isCover ? (
                        <button
                          type="button"
                          onClick={() =>
                            onChange(
                              (state) =>
                                applyPreviewToCard(
                                  state,
                                  board.id,
                                  card.id,
                                  preview,
                                  displayName,
                                  'force',
                                ),
                              'Use video as cover',
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas"
                        >
                          <ImagePlus size={12} aria-hidden="true" />
                          Use as cover
                        </button>
                      ) : (
                        <span className="inline-flex h-8 items-center rounded-full bg-fern-soft px-3 text-[11.5px] font-bold text-fern">
                          Card cover
                        </span>
                      )}
                      <a
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-bold text-ember-strong underline-offset-2 hover:underline"
                      >
                        <ExternalLink size={12} aria-hidden="true" />
                        Open link
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-canvas text-ink-soft">
                    <Link2 size={15} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="min-w-0 break-words text-[12.5px] font-bold text-ink">{link.name}</p>
                    <p className="text-[11px] font-semibold text-muted">
                      Preview not available. The link is saved as a plain link.
                    </p>
                  </div>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open video link ${link.name}`}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ember-strong"
                  >
                    <ExternalLink size={12} aria-hidden="true" />
                    Open link
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

export function CardModal({
  board,
  list,
  card,
  displayName,
  now,
  readOnly,
  viewerKey,
  teamMode = false,
  canUseTimeTracking = true,
  canUseDependencies = true,
  onClose,
  onChange,
  onDelete,
  onDuplicate,
  onMove,
  onArchive,
  onOpenBoardSettings,
  onOpenOnBoard,
}: CardModalProps) {
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [descriptionMode, setDescriptionMode] = useState<'preview' | 'edit'>('preview');
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberColor, setNewMemberColor] = useState(nextMemberColor(board.members.length));

  useEffect(() => {
    setTitle(card.title);
  }, [card.title]);

  useEffect(() => {
    setDescription(card.description);
  }, [card.description]);

  const saveTitle = () => {
    const next = title.trim();
    if (!next) {
      setTitle(card.title);
      return;
    }
    if (next !== card.title) {
      onChange(
        (state) => updateCard(state, board.id, card.id, { title: next }, displayName),
        'Rename card',
      );
    }
  };

  const refreshPreviewsForDescription = async (nextDescription: string) => {
    const links = collectCardVideoLinks({
      description: nextDescription,
      attachments: card.attachments,
    });
    for (const link of links) {
      if (previewForUrl(card, link.url)) continue;
      try {
        const preview = await fetchVideoPreview(link.url);
        if (!preview) continue;
        onChange(
          (state) => applyPreviewToCard(state, board.id, card.id, preview, displayName, 'auto'),
          'Update link preview',
        );
      } catch {
        // A failed preview fetch never blocks saving the description.
      }
    }
  };

  const saveDescription = () => {
    if (description !== card.description) {
      const nextDescription = description;
      onChange(
        (state) => updateCard(state, board.id, card.id, { description: nextDescription }, displayName),
        'Edit description',
      );
      void refreshPreviewsForDescription(nextDescription);
    }
  };

  const toggleLabel = (label: LabelDef) => {
    const next = card.labels.includes(label.id)
      ? card.labels.filter((id) => id !== label.id)
      : [...card.labels, label.id];
    onChange(
      (state) => updateCard(state, board.id, card.id, { labels: next }, displayName),
      `${card.labels.includes(label.id) ? 'Remove' : 'Add'} label ${label.name}`,
    );
  };

  const toggleMember = (member: Member) => {
    const next = card.members.includes(member.id)
      ? card.members.filter((id) => id !== member.id)
      : [...card.members, member.id];
    onChange(
      (state) => updateCard(state, board.id, card.id, { members: next }, displayName),
      `${card.members.includes(member.id) ? 'Unassign' : 'Assign'} ${member.name}`,
    );
  };

  const addMemberSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newMemberName.trim();
    if (!name) return;
    const id = makeId('member');
    onChange((state) => {
      let next = addMember(state, board.id, name, newMemberColor, id);
      const created = next.boards
        .find((item) => item.id === board.id)
        ?.members.some((member) => member.id === id);
      if (created) {
        next = updateCard(
          next,
          board.id,
          card.id,
          { members: [...card.members, id] },
          displayName,
        );
      }
      return next;
    }, `Add member ${name}`);
    setNewMemberName('');
    setNewMemberColor(nextMemberColor(board.members.length + 1));
  };

  const dueState = getDueBadgeState(card.dueDate, card.dueDone, now);
  const dueDescription = card.dueDate ? describeDueDate(card.dueDate, now) : null;
  const activityNewestFirst = [...card.activity].reverse();

  return (
    <Modal
      onClose={onClose}
      labelledBy="card-modal-title"
      overlayClassName="max-sm:p-2 sm:p-6"
      panelClassName="max-w-[960px] max-sm:max-h-[96dvh] max-sm:rounded-[24px] sm:max-h-[92dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-center justify-between gap-3 border-b border-line/80 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-7 sm:py-3">
          <p className="min-w-0 flex-1 break-words text-[11.5px] font-bold uppercase leading-snug tracking-[0.12em] text-muted">
            {board.title} <span className="mx-1 text-muted/50">/</span> {list.title}
          </p>
          {onOpenOnBoard ? (
            <button
              type="button"
              onClick={onOpenOnBoard}
              aria-label="Open on board"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ink transition hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-strong/60"
            >
              <ExternalLink size={13} aria-hidden="true" />
              <span className="hidden sm:inline">Open on board</span>
              <span className="sm:hidden">Board</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close card"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink sm:h-9 sm:w-9"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-4 sm:px-7">
          <h2 id="card-modal-title" className="sr-only">
            Card: {card.title}
          </h2>
          {readOnly ? (
            <h1 className="px-2 py-1 font-display text-[24px] font-semibold leading-tight tracking-[-0.025em] text-ink sm:text-[32px]">
              {card.title}
            </h1>
          ) : (
            <>
              <label htmlFor="card-title-input" className="sr-only">
                Card title
              </label>
              <input
                id="card-title-input"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={saveTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                maxLength={140}
                className="w-full rounded-2xl border border-transparent bg-transparent px-2 py-1 font-display text-[24px] font-semibold leading-tight tracking-[-0.025em] text-ink transition hover:border-line focus:border-line focus:bg-paper sm:text-[32px]"
              />
            </>
          )}

          {readOnly ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 px-1">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#FBF0D2] px-3 text-[12px] font-bold text-[#71500A]">
                <Eye size={13} aria-hidden="true" />
                View only
              </span>
            </div>
          ) : (
          <div className="mt-2 hidden flex-wrap items-center gap-1.5 px-1 sm:flex">
            <button
              type="button"
              onClick={onDuplicate}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              <Copy size={14} aria-hidden="true" />
              Duplicate
            </button>
            <button
              type="button"
              onClick={onMove}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              <ArrowRightLeft size={14} aria-hidden="true" />
              Move
            </button>
            <button
              type="button"
              onClick={onArchive}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              <Archive size={14} aria-hidden="true" />
              Archive
            </button>
            <button
              type="button"
              onClick={() =>
                onChange(
                  (state) => saveCardAsTemplate(state, board.id, card.id, undefined, displayName),
                  'Save card as template',
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas"
            >
              <LayoutTemplate size={14} aria-hidden="true" />
              Save as template
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-bold text-[#9F2C16] transition hover:bg-[#FCE8E2]"
            >
              <Trash2 size={14} aria-hidden="true" />
              Delete
            </button>
          </div>
          )}

          <div className="mt-5 grid gap-7 lg:grid-cols-[minmax(0,1fr)_290px]">
            {/* Main column */}
            <div className="min-w-0 space-y-6">
              {/* Labels */}
              <Section id="card-labels-heading" title="Labels" icon={<Tag size={14} aria-hidden="true" />}>
                {readOnly ? (
                  card.labels.length === 0 ? (
                    <p className="text-xs text-muted">No labels on this card.</p>
                  ) : (
                    <LabelChips labels={card.labels} boardLabels={board.labels} />
                  )
                ) : board.labels.length === 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs text-muted">No labels on this board yet.</p>
                    <button
                      type="button"
                      onClick={onOpenBoardSettings}
                      className="text-xs font-bold text-ember-strong underline-offset-2 hover:underline"
                    >
                      Manage labels
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Card labels">
                    {board.labels.map((label) => {
                      const selected = card.labels.includes(label.id);
                      const style = getLabelStyle(label.color);
                      return (
                        <button
                          key={label.id}
                          type="button"
                          aria-pressed={selected}
                          aria-label={`Toggle label ${label.name}`}
                          onClick={() => toggleLabel(label)}
                          style={
                            selected
                              ? { backgroundColor: style.bg, borderColor: style.border, color: style.text }
                              : undefined
                          }
                          className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-[12px] font-bold leading-snug transition ${
                            selected
                              ? ''
                              : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: label.color }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 break-words">{label.name}</span>
                          {selected ? <Check size={12} strokeWidth={3} aria-hidden="true" className="shrink-0" /> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </Section>

              {/* Members */}
              <Section id="card-members-heading" title="Members" icon={<Users size={14} aria-hidden="true" />}>
                {readOnly ? (
                  card.members.length === 0 ? (
                    <p className="text-xs text-muted">No one is assigned to this card.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {card.members.map((id) => {
                        const member = board.members.find((item) => item.id === id);
                        if (!member) return null;
                        return (
                          <span
                            key={id}
                            className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 pr-3 text-left text-[12px] font-bold leading-snug text-ink-soft"
                          >
                            <MemberAvatar member={member} size="sm" className="ring-0 shrink-0" />
                            <span className="min-w-0 break-words">{member.name}</span>
                          </span>
                        );
                      })}
                    </div>
                  )
                ) : board.members.length === 0 ? (
                  <p className="text-xs text-muted">No members on this board yet. Add someone below.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Assigned members">
                    {board.members.map((member) => {
                      const selected = card.members.includes(member.id);
                      return (
                        <button
                          key={member.id}
                          type="button"
                          aria-pressed={selected}
                          aria-label={`Toggle member ${member.name}`}
                          onClick={() => toggleMember(member)}
                          className={`inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 pr-3 text-left text-[12px] font-bold leading-snug transition ${
                            selected
                              ? 'border-ink bg-ink text-paper'
                              : 'border-line bg-surface text-ink-soft hover:border-line-strong'
                          }`}
                        >
                          <MemberAvatar member={member} size="sm" className="ring-0 shrink-0" />
                          <span className="min-w-0 break-words">{member.name}</span>
                          {selected ? <Check size={12} strokeWidth={3} aria-hidden="true" className="shrink-0" /> : null}
                        </button>
                      );
                    })}
                  </div>
                )}
                {!readOnly ? (
                <form onSubmit={addMemberSubmit} className="mt-2.5 flex flex-wrap items-center gap-2">
                  <input
                    type="color"
                    value={newMemberColor}
                    onChange={(event) => setNewMemberColor(event.target.value)}
                    aria-label="New member colour"
                    className="h-9 w-10 shrink-0 cursor-pointer rounded-xl border border-line bg-surface p-1"
                  />
                  <label htmlFor="card-new-member" className="sr-only">
                    Add member name
                  </label>
                  <input
                    id="card-new-member"
                    value={newMemberName}
                    onChange={(event) => setNewMemberName(event.target.value)}
                    maxLength={40}
                    placeholder="Add a member and assign…"
                    autoComplete="off"
                    className="h-9 min-w-[150px] flex-1 rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-semibold text-ink transition placeholder:font-medium focus:border-ember-strong"
                  />
                  <button
                    type="submit"
                    disabled={!newMemberName.trim()}
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
                  >
                    <Plus size={13} aria-hidden="true" />
                    Add &amp; assign
                  </button>
                </form>
                ) : null}
              </Section>

              {/* Dates */}
              <Section
                id="card-dates-heading"
                title="Dates"
                icon={<CalendarDays size={14} aria-hidden="true" />}
              >
                {readOnly ? (
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink-soft">
                    <span className="rounded-full bg-canvas px-3 py-1.5">
                      Start: {card.startDate ? formatDueDate(card.startDate, now) : 'Not set'}
                    </span>
                    <span className="rounded-full bg-canvas px-3 py-1.5">
                      Due: {card.dueDate ? formatDueDate(card.dueDate, now) : 'Not set'}
                    </span>
                    {card.dueDate ? (
                      <span className="rounded-full bg-canvas px-3 py-1.5">
                        {card.dueDone ? 'Done' : 'Open'}
                      </span>
                    ) : null}
                  </div>
                ) : (
                <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11.5px] font-bold text-ink-soft">Start date</span>
                    <input
                      type="date"
                      value={card.startDate ?? ''}
                      aria-label="Start date"
                      onChange={(event) => {
                        const value = event.target.value || null;
                        onChange(
                          (state) =>
                            updateCard(state, board.id, card.id, { startDate: value }, displayName),
                          value ? 'Set start date' : 'Clear start date',
                        );
                      }}
                      className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11.5px] font-bold text-ink-soft">Due date</span>
                    <input
                      type="date"
                      value={card.dueDate ?? ''}
                      aria-label="Due date"
                      onChange={(event) => {
                        const value = event.target.value || null;
                        onChange(
                          (state) =>
                            updateCard(state, board.id, card.id, { dueDate: value }, displayName),
                          value ? 'Set due date' : 'Clear due date',
                        );
                      }}
                      className="mt-1 h-10 w-full rounded-xl border border-line bg-surface px-3 text-[13px] font-semibold text-ink transition focus:border-ember-strong"
                    />
                  </label>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[12px] font-bold transition ${
                      card.dueDate
                        ? 'cursor-pointer border-line bg-surface text-ink hover:border-line-strong'
                        : 'cursor-not-allowed border-line/60 bg-canvas text-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={card.dueDone}
                      disabled={!card.dueDate}
                      aria-label="Due date done"
                      onChange={(event) =>
                        onChange(
                          (state) =>
                            updateCard(
                              state,
                              board.id,
                              card.id,
                              { dueDone: event.target.checked },
                              displayName,
                            ),
                          event.target.checked ? 'Mark due date done' : 'Reopen due date',
                        )
                      }
                      className="h-4 w-4 accent-[#2F8061]"
                    />
                    Done
                  </label>
                  {card.dueDate && dueDescription && dueState ? (
                    <span
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold ${dueBadgeClasses(dueState)}`}
                    >
                      {dueState === 'done' ? (
                        <Check size={13} strokeWidth={3} aria-hidden="true" />
                      ) : (
                        <CalendarDays size={13} aria-hidden="true" />
                      )}
                      {dueState === 'done' ? `Done · ${dueDescription.label}` : dueDescription.label}
                    </span>
                  ) : (
                    <span className="text-[11.5px] font-semibold text-muted">
                      No due date. Overdue shows red, due within 3 days amber, done green.
                    </span>
                  )}
                </div>
                </>
                )}
              </Section>

              {/* Description */}
              <Section
                id="card-description-heading"
                title="Description"
                icon={<Pencil size={14} aria-hidden="true" />}
                action={
                  readOnly ? undefined : (
                  <div className="flex items-center gap-1 rounded-full bg-canvas p-0.5" role="group" aria-label="Description mode">
                    <button
                      type="button"
                      aria-pressed={descriptionMode === 'edit'}
                      onClick={() => setDescriptionMode('edit')}
                      className={`h-7 rounded-full px-3 text-[11.5px] font-bold transition ${
                        descriptionMode === 'edit'
                          ? 'bg-surface text-ink shadow-sm'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-pressed={descriptionMode === 'preview'}
                      onClick={() => {
                        saveDescription();
                        setDescriptionMode('preview');
                      }}
                      className={`h-7 rounded-full px-3 text-[11.5px] font-bold transition ${
                        descriptionMode === 'preview'
                          ? 'bg-surface text-ink shadow-sm'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      Preview
                    </button>
                  </div>
                  )
                }
              >
                {readOnly ? (
                  card.description.trim() ? (
                    <div className="rounded-2xl border border-line bg-paper px-4 py-3.5">
                      <MarkdownView source={card.description} />
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-ink/12 bg-canvas/40 px-4 py-5 text-center">
                      <p className="text-xs text-muted">No description yet.</p>
                    </div>
                  )
                ) : descriptionMode === 'preview' ? (
                  card.description.trim() ? (
                    <div className="rounded-2xl border border-line bg-paper px-4 py-3.5">
                      <MarkdownView source={card.description} />
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-ink/12 bg-canvas/40 px-4 py-5 text-center">
                      <p className="text-xs text-muted">No description yet.</p>
                      <button
                        type="button"
                        onClick={() => setDescriptionMode('edit')}
                        className="mt-2 text-xs font-bold text-ember-strong underline-offset-2 hover:underline"
                      >
                        Write a description
                      </button>
                    </div>
                  )
                ) : (
                  <div>
                    <label htmlFor="card-description-input" className="sr-only">
                      Card description
                    </label>
                    <textarea
                      id="card-description-input"
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      onBlur={saveDescription}
                      rows={8}
                      placeholder={'Write in Markdown…\n\n**bold**, *italic*, # heading, - list, 1. list, [link](https://example.com), `code`'}
                      className="w-full resize-y rounded-2xl border border-line bg-paper px-4 py-3 font-mono text-[12.5px] leading-relaxed text-ink transition placeholder:font-sans placeholder:text-muted focus:border-ember-strong"
                    />
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] leading-relaxed text-muted">
                        Markdown only. Raw HTML is shown as text, never run.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={saveDescription}
                          disabled={description === card.description}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-bold text-paper transition hover:bg-[#2b352f] disabled:opacity-40"
                        >
                          <Save size={13} aria-hidden="true" />
                          Save description
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            saveDescription();
                            setDescriptionMode('preview');
                          }}
                          className="h-9 rounded-full border border-line-strong bg-surface px-4 text-[12px] font-bold text-ink transition hover:bg-canvas"
                        >
                          Preview
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </Section>

              {/* Checklists */}
              <Section
                id="card-checklists-heading"
                title="Checklists"
                icon={<ListChecks size={14} aria-hidden="true" />}
              >
                {readOnly ? (
                  card.checklists.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                      No checklists on this card.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {card.checklists.map((checklist) => {
                        const progress = getChecklistProgressFor(checklist);
                        return (
                          <div key={checklist.id} className="rounded-2xl border border-line bg-paper p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[13.5px] font-bold text-ink">{checklist.title}</span>
                              <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink-soft shadow-sm">
                                {progress.done}/{progress.total}
                              </span>
                            </div>
                            <ul className="mt-2 space-y-1">
                              {checklist.items.map((item) => (
                                <li key={item.id} className="flex items-center gap-2 px-1 text-[13px] font-semibold">
                                  <span
                                    className={`grid h-4 w-4 shrink-0 place-items-center rounded border ${
                                      item.done
                                        ? 'border-fern bg-fern text-white'
                                        : 'border-line-strong bg-surface'
                                    }`}
                                    aria-hidden="true"
                                  >
                                    {item.done ? <Check size={11} strokeWidth={3} /> : null}
                                  </span>
                                  <span className={item.done ? 'text-muted line-through' : 'text-ink'}>
                                    {item.text}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                <ChecklistsSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  onChange={onChange}
                />
                )}
              </Section>

              {/* Attachments */}
              <Section
                id="card-attachments-heading"
                title="Attachments"
                icon={<Paperclip size={14} aria-hidden="true" />}
              >
                {readOnly ? (
                  card.attachments.length === 0 ? (
                    <p className="rounded-2xl border border-dashed border-ink/10 bg-canvas/40 px-4 py-3 text-xs text-muted">
                      No attachments on this card.
                    </p>
                  ) : (
                    <ul className="space-y-2" aria-label="Attachments">
                      {card.attachments.map((file) => {
                        const linkUrl =
                          file.url ??
                          (file.mime === 'text/uri-list' && /^https?:\/\//i.test(file.dataUrl)
                            ? file.dataUrl
                            : null);
                        return (
                          <li
                            key={file.id}
                            className="flex items-center gap-3 rounded-2xl border border-line bg-paper p-2.5"
                          >
                            {linkUrl ? (
                              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-ink-soft">
                                <Link2 size={20} aria-hidden="true" />
                              </span>
                            ) : isImageMime(file.mime) ? (
                              <img
                                src={file.dataUrl}
                                alt={`Preview of ${file.name}`}
                                className="h-12 w-12 shrink-0 rounded-xl border border-line object-cover"
                              />
                            ) : (
                              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-line bg-canvas text-ink-soft">
                                <FileText size={20} aria-hidden="true" />
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-[13px] font-bold text-ink">{file.name}</p>
                              <p className="mt-0.5 text-[11.5px] font-semibold text-muted">
                                {linkUrl ? 'Link attachment' : formatSize(file.size)}
                              </p>
                              <AttachmentMedia file={file} />
                            </div>
                            {linkUrl ? (
                              <a
                                href={linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label={`Open link ${file.name}`}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ember-strong"
                              >
                                <ExternalLink size={12} aria-hidden="true" />
                                Open link
                              </a>
                            ) : (
                              <a
                                href={file.dataUrl}
                                download={file.name}
                                aria-label={`Download ${file.name}`}
                                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-surface px-3 text-[11.5px] font-bold text-ember-strong"
                              >
                                <Upload size={12} aria-hidden="true" className="rotate-180" />
                                Download
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )
                ) : (
                <AttachmentsSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  onChange={onChange}
                />
                )}
              </Section>

              <VideoLinksSection
                board={board}
                card={card}
                displayName={displayName}
                onChange={onChange}
              />

              {/* Comments */}
              <Section
                id="card-comments-heading"
                title={`Comments (${card.comments.length})`}
                icon={<MessageSquare size={14} aria-hidden="true" />}
              >
                {readOnly ? (
                  card.comments.length === 0 ? (
                    <p className="text-xs text-muted">No comments yet.</p>
                  ) : (
                    <ul className="space-y-2.5" aria-label="Comments">
                      {card.comments.map((comment) => (
                        <li key={comment.id} className="rounded-2xl border border-line bg-paper p-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink/[0.08] text-[10px] font-bold text-ink-soft">
                              {comment.author.slice(0, 2).toUpperCase()}
                            </span>
                            <span className="min-w-0 break-words text-[12.5px] font-bold text-ink">{comment.author}</span>
                            <time
                              dateTime={comment.createdAt}
                              title={formatFullTimestamp(comment.createdAt)}
                              className="shrink-0 text-[11px] font-semibold text-muted"
                            >
                              {formatTimestamp(comment.createdAt, now)}
                            </time>
                          </div>
                          <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink-soft">
                            {comment.text}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                <CommentsSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  onChange={onChange}
                  teamMode={teamMode}
                />
                )}
              </Section>

              {/* History */}
              <Section
                id="card-history-heading"
                title="History"
                icon={<History size={14} aria-hidden="true" />}
              >
                <CardHistorySection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                />
              </Section>
            </div>

            {/* Side column */}
            <aside className="min-w-0 space-y-6">
              <Section id="card-cover-heading" title="Cover" icon={<ImagePlus size={14} aria-hidden="true" />}>
                {readOnly ? (
                  <div className="overflow-hidden rounded-2xl border border-line bg-canvas">
                    {card.cover ? (
                      card.cover.type === 'image' ? (
                        <img src={card.cover.value} alt="Current card cover" className="h-20 w-full object-cover" />
                      ) : card.cover.type === 'video' ? (
                        <div className="relative h-24 w-full overflow-hidden bg-[#1f2a25]">
                          {card.cover.value ? (
                            <img
                              src={card.cover.value}
                              alt="Current card cover"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="h-full w-full bg-[linear-gradient(135deg,#2F6B55_0%,#1F2937_100%)]" />
                          )}
                          <span className="absolute inset-0 grid place-items-center">
                            <span className="grid h-9 w-9 place-items-center rounded-full bg-ember-strong text-white shadow-lift ring-4 ring-white/30">
                              <Play size={15} fill="currentColor" aria-hidden="true" />
                            </span>
                          </span>
                        </div>
                      ) : (
                        <div className="h-12 w-full" style={{ background: card.cover.value }} aria-hidden="true" />
                      )
                    ) : (
                      <div className="grid h-12 place-items-center text-[11.5px] font-semibold text-muted">
                        No cover
                      </div>
                    )}
                  </div>
                ) : (
                  <CoverSection
                    boardId={board.id}
                    card={card}
                    displayName={displayName}
                    onChange={onChange}
                  />
                )}
              </Section>

              <Section id="card-priority-heading" title="Priority" icon={<Flag size={14} aria-hidden="true" />}>
                <PriorityControl
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-votes-heading" title="Votes & watching" icon={<ThumbsUp size={14} aria-hidden="true" />}>
                <VotingWatchControls
                  board={board}
                  card={card}
                  viewerKey={viewerKey}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-fields-heading" title="Custom fields" icon={<SlidersHorizontal size={14} aria-hidden="true" />}>
                <CustomFieldsSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                  onOpenBoardSettings={onOpenBoardSettings}
                />
              </Section>

              <Section id="card-subtasks-heading" title="Subtasks" icon={<ListTree size={14} aria-hidden="true" />}>
                <SubtasksSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-links-heading" title="Linked cards" icon={<Link2 size={14} aria-hidden="true" />}>
                {!canUseDependencies ? (
                  <p className="mb-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[12px] font-semibold text-ink-soft">
                    Dependencies need Pro or Team.{' '}
                    <a href="/billing" className="font-bold text-ember-strong underline">
                      See plans
                    </a>
                  </p>
                ) : null}
                <LinksSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly || !canUseDependencies}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-recurrence-heading" title="Repeat" icon={<Repeat size={14} aria-hidden="true" />}>
                <RecurrenceSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-time-heading" title="Time tracking" icon={<Timer size={14} aria-hidden="true" />}>
                {!canUseTimeTracking ? (
                  <p className="mb-2 rounded-2xl border border-line bg-paper px-3.5 py-2.5 text-[12px] font-semibold text-ink-soft">
                    Time tracking needs Pro or Team.{' '}
                    <a href="/billing" className="font-bold text-ember-strong underline">
                      See plans
                    </a>
                  </p>
                ) : null}
                <TimeSection
                  board={board}
                  card={card}
                  displayName={displayName}
                  now={now}
                  readOnly={readOnly || !canUseTimeTracking}
                  onChange={onChange}
                />
              </Section>

              <Section id="card-activity-heading" title="Activity" icon={<Activity size={14} aria-hidden="true" />}>
                <ol className="space-y-3" aria-label="Card activity">
                  {activityNewestFirst.map((entry) => (
                    <li key={entry.id} className="flex gap-2.5">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-ember-strong/70" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-[12px] leading-snug text-ink-soft">
                          <span className="font-bold text-ink">{entry.author}</span> {entry.message}
                        </p>
                        <time
                          dateTime={entry.createdAt}
                          title={formatFullTimestamp(entry.createdAt)}
                          className="mt-0.5 block text-[10.5px] font-semibold text-muted"
                        >
                          {formatTimestamp(entry.createdAt, now)}
                        </time>
                      </div>
                    </li>
                  ))}
                </ol>
              </Section>
            </aside>
          </div>
        </div>
        <div className="flex flex-none items-center gap-2 border-t border-line/80 bg-surface px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:hidden">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-12 flex-1 items-center justify-center rounded-full bg-ink px-4 text-[14px] font-bold text-paper"
          >
            Done
          </button>
          {!readOnly ? (
            <ActionMenu
              label="Card actions"
              actions={[
                { label: 'Duplicate card', icon: <Copy size={15} />, onSelect: onDuplicate },
                { label: 'Move card', icon: <ArrowRightLeft size={15} />, onSelect: onMove },
                { label: 'Archive card', icon: <Archive size={15} />, onSelect: onArchive },
                {
                  label: 'Save as template',
                  icon: <LayoutTemplate size={15} />,
                  onSelect: () =>
                    onChange(
                      (state) => saveCardAsTemplate(state, board.id, card.id, undefined, displayName),
                      'Save card as template',
                    ),
                },
                {
                  label: 'Delete card',
                  icon: <Trash2 size={15} />,
                  danger: true,
                  separatorBefore: true,
                  onSelect: onDelete,
                },
              ]}
              buttonClassName="grid h-12 w-12 place-items-center rounded-full border border-line-strong bg-surface text-ink"
            >
              <MoreHorizontal size={20} aria-hidden="true" />
            </ActionMenu>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
