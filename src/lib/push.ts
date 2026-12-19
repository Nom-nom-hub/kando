import { integrationRequest } from './integrations';

export interface PushConfig {
  enabled: boolean;
  publicKey: string;
  subject: string;
}

export type PushBrowserState = 'unsupported' | 'disabled' | 'denied' | 'subscribed' | 'unsubscribed';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** Converts a base64url VAPID public key to the Uint8Array PushManager expects. */
export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const normalized = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(normalized);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function pushConfigRequest(): Promise<PushConfig> {
  return integrationRequest<PushConfig>('/api/push/config');
}

export function subscribeRequest(body: {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  userAgent?: string;
}): Promise<{ ok: boolean }> {
  return integrationRequest<{ ok: boolean }>('/api/push/subscribe', { method: 'POST', body });
}

export function unsubscribeRequest(endpoint: string): Promise<{ ok: boolean }> {
  return integrationRequest<{ ok: boolean }>('/api/push/unsubscribe', { method: 'DELETE', body: { endpoint } });
}

/** Browser subscription keys are ArrayBuffers; convert them to base64url. */
export function bufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return '';
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function pushStateLabel(state: PushBrowserState): string {
  switch (state) {
    case 'unsupported':
      return 'This browser does not support web push.';
    case 'disabled':
      return 'Browser push is not configured on this server.';
    case 'denied':
      return 'Notifications are blocked for this site in your browser settings.';
    case 'subscribed':
      return 'On for this browser';
    default:
      return 'Off for this browser';
  }
}

/** Enables push for this browser: registers the service worker and saves the subscription. */
export async function enableBrowserPush(publicKey: string): Promise<string> {
  if (!pushSupported()) throw new Error('This browser does not support web push.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  const registration = await navigator.serviceWorker.register('/sw.js');
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
    }));
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('The browser did not return a complete push subscription.');
  }
  await subscribeRequest({
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent,
  });
  return json.endpoint;
}

/** Disables push for this browser and tells the server to forget the endpoint. */
export async function disableBrowserPush(): Promise<void> {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await unsubscribeRequest(subscription.endpoint).catch(() => undefined);
  await subscription.unsubscribe().catch(() => undefined);
}

export async function isBrowserPushSubscribed(): Promise<boolean> {
  if (!pushSupported()) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/sw.js');
    const subscription = await registration?.pushManager.getSubscription();
    return Boolean(subscription);
  } catch {
    return false;
  }
}
