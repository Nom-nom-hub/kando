import { integrationRequest } from './integrations';

export interface SlackView {
  connected: boolean;
  channel: string;
  events: string[];
  enabled: boolean;
  lastStatus: number;
  lastDeliveryAt: string;
  lastError?: string;
  commandTokenHint: string;
  commandUrl: string;
  availableEvents: string[];
}

export const SLACK_EVENT_LABELS: Record<string, string> = {
  'card.created': 'Card created',
  'card.assigned': 'Card assigned',
  'card.moved': 'Card moved',
  'card.due_soon': 'Card due soon',
  'card.commented': 'New comment',
};

export const slackApi = {
  get: () => integrationRequest<{ slack: SlackView }>('/api/admin/slack'),
  save: (body: { webhookUrl?: string; channel?: string; events?: string[]; enabled?: boolean }) =>
    integrationRequest<{ slack: SlackView }>('/api/admin/slack', { method: 'PUT', body }),
  disconnect: () => integrationRequest<{ ok: boolean }>('/api/admin/slack', { method: 'DELETE' }),
  test: () =>
    integrationRequest<{ ok: boolean; status: number; error?: string }>('/api/admin/slack/test', {
      method: 'POST',
    }),
  createCommandToken: () =>
    integrationRequest<{ token: string; commandUrl: string }>('/api/admin/slack/command-token', {
      method: 'POST',
    }),
  revokeCommandToken: () =>
    integrationRequest<{ ok: boolean }>('/api/admin/slack/command-token', { method: 'DELETE' }),
};

/** One-line Slack status for the settings card. */
export function slackStatusLabel(slack: SlackView): string {
  if (!slack.connected) return 'Not connected';
  if (!slack.enabled) return 'Connected, paused';
  if (!slack.lastDeliveryAt) return 'Connected, no messages yet';
  if (slack.lastStatus >= 200 && slack.lastStatus < 300) return `Last message OK (${slack.lastStatus})`;
  return slack.lastError ? `Last message failed: ${slack.lastError}` : 'Last message failed';
}
