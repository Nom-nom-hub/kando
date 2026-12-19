import { describe, expect, it } from 'vitest';
import { SLACK_EVENT_LABELS, slackStatusLabel, type SlackView } from './slack';

const base: SlackView = {
  connected: false,
  channel: '',
  events: [],
  enabled: false,
  lastStatus: 0,
  lastDeliveryAt: '',
  commandTokenHint: '',
  commandUrl: 'https://kando.example/api/slack/commands',
  availableEvents: ['card.created', 'card.assigned', 'card.moved', 'card.due_soon', 'card.commented'],
};

describe('slack helpers', () => {
  it('labels every Slack event', () => {
    for (const event of base.availableEvents) {
      expect(SLACK_EVENT_LABELS[event]).toBeTruthy();
    }
  });

  it('describes the connection state', () => {
    expect(slackStatusLabel(base)).toBe('Not connected');
    expect(slackStatusLabel({ ...base, connected: true, enabled: false })).toBe('Connected, paused');
    expect(slackStatusLabel({ ...base, connected: true, enabled: true })).toBe('Connected, no messages yet');
    expect(
      slackStatusLabel({ ...base, connected: true, enabled: true, lastDeliveryAt: '2026-12-17T09:00:00Z', lastStatus: 200 }),
    ).toBe('Last message OK (200)');
    expect(
      slackStatusLabel({
        ...base,
        connected: true,
        enabled: true,
        lastDeliveryAt: '2026-12-17T09:00:00Z',
        lastStatus: 0,
        lastError: 'Slack answered HTTP 500',
      }),
    ).toBe('Last message failed: Slack answered HTTP 500');
  });
});
