/** Client helpers for the workspace integrations (webhooks, Slack, GitHub). */

export interface WebhookRecord {
  id: string;
  url: string;
  description: string;
  events: string[];
  enabled: boolean;
  createdAt: string;
  lastStatus: number;
  lastDeliveryAt: string;
  lastError?: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhookId: string;
  event: string;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  lastStatus: number;
  lastError?: string;
  nextAttemptAt: string;
  createdAt: string;
  deliveredAt?: string;
}

export const WEBHOOK_EVENT_LABELS: Record<string, string> = {
  'card.created': 'Card created',
  'card.moved': 'Card moved',
  'card.updated': 'Card updated',
  'card.commented': 'Card commented on',
  'card.assigned': 'Card assigned',
  'card.due_soon': 'Card due soon',
  'board.created': 'Board created',
};

export class IntegrationApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'IntegrationApiError';
    this.status = status;
  }
}

/** Shared JSON request helper for the integration clients. */
export async function integrationRequest<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (data && typeof data === 'object' && 'error' in data) {
      const candidate = (data as { error?: unknown }).error;
      if (typeof candidate === 'string' && candidate.trim()) message = candidate;
    }
    throw new IntegrationApiError(message, response.status);
  }
  return data as T;
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

export function integrationErrorText(error: unknown): string {
  if (error instanceof IntegrationApiError) return error.message;
  return 'Could not reach the server. Check that it is running and try again.';
}

export const integrationsApi = {
  listWebhooks: () =>
    integrationRequest<{ webhooks: WebhookRecord[]; events: string[] }>('/api/admin/webhooks'),
  createWebhook: (body: { url: string; description: string; events: string[] }) =>
    integrationRequest<{ webhook: WebhookRecord; secret: string }>('/api/admin/webhooks', {
      method: 'POST',
      body,
    }),
  updateWebhook: (
    id: string,
    body: { url?: string; description?: string; events?: string[]; enabled?: boolean },
  ) => integrationRequest<{ webhook: WebhookRecord }>(`/api/admin/webhooks/${enc(id)}`, { method: 'PATCH', body }),
  deleteWebhook: (id: string) =>
    integrationRequest<{ ok: boolean }>(`/api/admin/webhooks/${enc(id)}`, { method: 'DELETE' }),
  listWebhookDeliveries: (id: string) =>
    integrationRequest<{ deliveries: WebhookDeliveryRecord[] }>(`/api/admin/webhooks/${enc(id)}/deliveries`),
  testWebhook: (id: string) =>
    integrationRequest<{ ok: boolean; status: number; deliveryId: string; error?: string }>(
      `/api/admin/webhooks/${enc(id)}/test`,
      { method: 'POST' },
    ),
};

/** Formats a webhook's last delivery state for the list row. */
export function webhookStatusLabel(hook: WebhookRecord): string {
  if (!hook.lastDeliveryAt) return 'No deliveries yet';
  if (hook.lastStatus >= 200 && hook.lastStatus < 300) return `Last delivery OK (${hook.lastStatus})`;
  if (hook.lastStatus > 0) return `Last delivery failed (${hook.lastStatus})`;
  return hook.lastError ? 'Last delivery failed' : 'No deliveries yet';
}
