import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, MessageSquare, X } from 'lucide-react';
import type { TeamNotification, TeamSession } from '../lib/team';
import { TeamApiError } from '../lib/team';
import { formatFullTimestamp, formatTimestamp } from '../lib/date';
import { Modal } from './Modal';
import { PushSettings } from './PushSettings';

interface NotificationsDialogProps {
  session: TeamSession;
  onClose: () => void;
  onJump: (boardId: string, cardId: string) => void;
}

export function NotificationsDialog({ session, onClose, onJump }: NotificationsDialogProps) {
  const [notifications, setNotifications] = useState<TeamNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await session.listNotifications();
      setNotifications(res.notifications);
      setUnread(res.unread);
    } catch (err) {
      setError(err instanceof TeamApiError ? err.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      const nextUnread = await session.markNotificationRead(id);
      const stamp = new Date().toISOString();
      setNotifications((list) =>
        list.map((item) => (item.id === id && !item.readAt ? { ...item, readAt: stamp } : item)),
      );
      setUnread(nextUnread);
    } catch (err) {
      setError(err instanceof TeamApiError ? err.message : 'Could not update the notification.');
    } finally {
      setBusyId(null);
    }
  };

  const openNotification = async (item: TeamNotification) => {
    if (!item.readAt) {
      try {
        await markRead(item.id);
      } catch {
        // Jumping still works if marking read failed.
      }
    }
    onClose();
    if (item.boardId) onJump(item.boardId, item.cardId);
  };

  const markAll = async () => {
    setMarkingAll(true);
    setError(null);
    try {
      await session.markAllNotificationsRead();
      const stamp = new Date().toISOString();
      setNotifications((list) =>
        list.map((item) => (item.readAt ? item : { ...item, readAt: stamp })),
      );
      setUnread(0);
    } catch (err) {
      setError(err instanceof TeamApiError ? err.message : 'Could not update notifications.');
    } finally {
      setMarkingAll(false);
    }
  };

  const now = new Date();

  return (
    <Modal
      onClose={onClose}
      labelledBy="notifications-title"
      overlayClassName="max-sm:p-3"
      panelClassName="max-w-[580px] max-sm:max-h-[94dvh] max-sm:rounded-[24px] sm:max-h-[86dvh]"
    >
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-none items-start justify-between gap-3 px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-7 sm:pt-6">
          <div className="flex items-center gap-3">
            <span className="relative grid h-10 w-10 place-items-center rounded-2xl bg-canvas text-ink">
              <Bell size={19} aria-hidden="true" />
              {unread > 0 ? (
                <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-ember-strong px-1 text-[9.5px] font-bold leading-none text-white">
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                Inbox
              </p>
              <h2
                id="notifications-title"
                className="font-display text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink"
              >
                Notifications
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-none flex-wrap items-center justify-between gap-2 px-5 pb-3 pt-3 sm:px-7">
          <p className="text-xs font-semibold text-muted" role="status" aria-live="polite">
            {unread > 0 ? `${unread} unread` : 'No unread notifications'}
            <span className="font-medium"> · Mentions stay here until you read them.</span>
          </p>
          <button
            type="button"
            onClick={() => void markAll()}
            disabled={unread === 0 || markingAll || loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[12px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
          >
            <CheckCheck size={14} aria-hidden="true" />
            {markingAll ? 'Marking…' : 'Mark all as read'}
          </button>
        </div>

        <div className="kando-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:px-7">
          <PushSettings />
          {error ? (
            <p
              role="alert"
              className="mb-3 rounded-2xl border border-[#F0D79A] bg-[#FBF0D2] px-3.5 py-2.5 text-[12.5px] font-semibold text-[#71500A]"
            >
              {error}
            </p>
          ) : null}

          {loading ? (
            <div className="space-y-2.5" role="status" aria-live="polite">
              <p className="text-sm font-semibold text-ink-soft">Loading notifications…</p>
              <div className="h-16 animate-pulse rounded-2xl bg-canvas" />
              <div className="h-16 animate-pulse rounded-2xl bg-canvas" />
            </div>
          ) : notifications.length === 0 ? (
            <div className="rounded-[22px] border border-line bg-paper px-5 py-10 text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-ink-soft">
                <Bell size={20} aria-hidden="true" />
              </span>
              <p className="mt-3 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                You are all caught up
              </p>
              <p className="mx-auto mt-1 max-w-[320px] text-[13px] leading-relaxed text-muted">
                When someone mentions you in a card comment, it shows up here with an unread count.
              </p>
            </div>
          ) : (
            <ul className="space-y-2.5" aria-label="Notifications list">
              {notifications.map((item) => {
                const isUnread = !item.readAt;
                return (
                  <li
                    key={item.id}
                    data-testid="notification-item"
                    data-unread={isUnread ? 'true' : 'false'}
                    className={`rounded-2xl border p-3.5 transition ${
                      isUnread ? 'border-ember/35 bg-ember-soft/40' : 'border-line bg-paper'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                          isUnread ? 'bg-ember-strong text-white' : 'bg-ink/[0.07] text-ink-soft'
                        }`}
                        aria-hidden="true"
                      >
                        <MessageSquare size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-bold leading-snug text-ink">
                          {isUnread ? (
                            <span
                              className="inline-block h-2 w-2 shrink-0 rounded-full bg-ember-strong"
                              aria-label="Unread"
                            />
                          ) : null}
                          <span>{item.text}</span>
                        </p>
                        <p className="mt-1 text-[11.5px] font-semibold text-muted">
                          {item.actorName} ·{' '}
                          <time dateTime={item.createdAt} title={formatFullTimestamp(item.createdAt)}>
                            {formatTimestamp(item.createdAt, now)}
                          </time>
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          {item.boardId ? (
                            <button
                              type="button"
                              onClick={() => void openNotification(item)}
                              className="inline-flex h-8 items-center rounded-full bg-ink px-3.5 text-[11.5px] font-bold text-paper transition hover:bg-[#2b352f]"
                            >
                              Open board
                            </button>
                          ) : null}
                          {isUnread ? (
                            <button
                              type="button"
                              onClick={() => void markRead(item.id)}
                              disabled={busyId === item.id}
                              className="inline-flex h-8 items-center rounded-full border border-line-strong bg-surface px-3.5 text-[11.5px] font-bold text-ink transition hover:bg-canvas disabled:opacity-40"
                            >
                              {busyId === item.id ? 'Marking…' : 'Mark as read'}
                            </button>
                          ) : (
                            <span className="text-[11.5px] font-semibold text-muted">Read</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
