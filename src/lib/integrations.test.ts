import { describe, expect, it } from 'vitest';
import { WEBHOOK_EVENT_LABELS, webhookStatusLabel, type WebhookRecord } from './integrations';

const baseHook: WebhookRecord = {
  id: 'whk_1',
  url: 'https://example.com/hook',
  description: '',
  events: ['card.created'],
  enabled: true,
  createdAt: '2026-12-17T09:00:00.000Z',
  lastStatus: 0,
  lastDeliveryAt: '',
};

describe('webhook helpers', () => {
  it('lists every server webhook event with a label', () => {
    expect(Object.keys(WEBHOOK_EVENT_LABELS).sort()).toEqual(
      [
        'card.created',
        'card.moved',
        'card.updated',
        'card.commented',
        'card.assigned',
        'card.due_soon',
        'board.created',
      ].sort(),
    );
  });

  it('describes the last delivery state', () => {
    expect(webhookStatusLabel(baseHook)).toBe('No deliveries yet');
    expect(
      webhookStatusLabel({ ...baseHook, lastStatus: 200, lastDeliveryAt: '2026-12-17T09:01:00.000Z' }),
    ).toBe('Last delivery OK (200)');
    expect(
      webhookStatusLabel({ ...baseHook, lastStatus: 500, lastDeliveryAt: '2026-12-17T09:01:00.000Z' }),
    ).toBe('Last delivery failed (500)');
    expect(
      webhookStatusLabel({ ...baseHook, lastError: 'dial failed', lastDeliveryAt: '2026-12-17T09:01:00.000Z' }),
    ).toBe('Last delivery failed');
  });
});
