import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BillingPanel } from './BillingPanel';
import type { TeamBillingOverview, TeamBillingSubscription, TeamPlan } from '../lib/team';

const freePlan: TeamPlan = {
  id: 'free',
  name: 'Free',
  priceCents: 0,
  priceLabel: '$0',
  interval: '',
  activeUserLimit: 3,
  selfHostedActiveUserLimit: 0,
  features: ['boards', 'lists', 'cards'],
  featureLabels: ['Full local app, unlimited', 'Hosted: up to 3 active users'],
  available: true,
  tagline: 'Free forever.',
};

const proPlan: TeamPlan = {
  id: 'pro',
  name: 'Pro',
  priceCents: 3900,
  priceLabel: '$39 / year',
  interval: 'year',
  activeUserLimit: 3,
  selfHostedActiveUserLimit: 0,
  features: ['boards', 'advanced-automation'],
  featureLabels: ['For one person', 'Works in the local app and any hosted workspace you join'],
  available: true,
  tagline: 'For one person.',
};

const teamPlan: TeamPlan = {
  id: 'team',
  name: 'Team',
  priceCents: 3000,
  priceLabel: '$30 / month',
  interval: 'month',
  activeUserLimit: 0,
  selfHostedActiveUserLimit: 0,
  features: ['boards', 'unlimited-users'],
  featureLabels: ['Flat $30 per month for the whole workspace', 'Unlimited active users'],
  available: true,
  tagline: 'Flat for the whole workspace.',
};

function subscription(overrides: Partial<TeamBillingSubscription> = {}): TeamBillingSubscription {
  return {
    plan: 'free',
    planName: 'Free',
    status: 'active',
    provider: 'test',
    currentPeriodEnd: '',
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}

function makeOverview(overrides: Partial<TeamBillingOverview> = {}): TeamBillingOverview {
  return {
    hosted: true,
    plan: freePlan,
    subscription: subscription(),
    userSubscription: subscription(),
    entitlements: {
      activeUsers: 1,
      limit: 3,
      freeLimit: 3,
      activeWindowDays: 30,
      licensed: false,
      overLimit: false,
    },
    plans: [freePlan, proPlan, teamPlan],
    invoices: [],
    provider: 'test',
    testMode: false,
    canManage: true,
    canManagePro: true,
    ...overrides,
  };
}

function renderOverview(overview: TeamBillingOverview): string {
  return renderToStaticMarkup(createElement(BillingPanel, { canManage: true, initialOverview: overview }));
}

function cardMarkup(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const start = html.indexOf(marker);
  if (start < 0) throw new Error(`Missing ${testId}`);
  const end = html.indexOf('</section>', start);
  return html.slice(start, end);
}

function textFor(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const start = html.indexOf(marker);
  if (start < 0) throw new Error(`Missing ${testId}`);
  const tagEnd = html.indexOf('>', start) + 1;
  const end = html.indexOf('<', tagEnd);
  return html.slice(tagEnd, end).trim();
}

function statusText(html: string, testId: string): string {
  const marker = `data-testid="${testId}"`;
  const start = html.indexOf(marker);
  if (start < 0) throw new Error(`Missing ${testId}`);
  const dotEnd = html.indexOf('</span>', start) + '</span>'.length;
  const end = html.indexOf('</span>', dotEnd);
  return html.slice(dotEnd, end).replace(/<[^>]*>/g, '').trim();
}

describe('BillingPanel plan copy', () => {
  it('uses a plain Pro plan heading and upgrade button on Free', () => {
    const html = renderOverview(makeOverview());
    const proCard = cardMarkup(html, 'billing-pro-plan');

    expect(proCard).toContain('Pro plan');
    expect(proCard).not.toContain('Your Pro plan');
    expect(textFor(proCard, 'billing-pro-name')).toBe('Pro');
    expect(proCard).toContain('$39 / year');
    expect(proCard).toContain('optional upgrade');
    expect(proCard).not.toContain('$0');
    expect(proCard).not.toContain('>Free<');
    expect(proCard).toContain('data-testid="billing-pro-upgrade"');
    expect(proCard).toContain('Upgrade to Pro');
    expect(statusText(html, 'billing-pro-status')).toBe('Not active');
    expect(statusText(html, 'billing-status')).toBe('Free plan');
    const currentPlan = cardMarkup(html, 'billing-current-plan');
    expect(currentPlan).not.toContain('Renews');
    expect(currentPlan).not.toContain('Ended on');
  });

  it('uses the Your Pro plan heading and manage button when Pro is active', () => {
    const html = renderOverview(
      makeOverview({
        userSubscription: subscription({
          plan: 'pro',
          planName: 'Pro',
          status: 'active',
          currentPeriodEnd: '2027-01-01T00:00:00Z',
          customerId: 'cus_pro',
        }),
      }),
    );
    const proCard = cardMarkup(html, 'billing-pro-plan');

    expect(proCard).toContain('Your Pro plan');
    expect(textFor(proCard, 'billing-pro-name')).toBe('Pro');
    expect(proCard).toContain('$39 / year');
    expect(proCard).not.toContain('$0');
    expect(proCard).toContain('works in the local app and any hosted workspace you join');
    expect(proCard).toContain('data-testid="billing-pro-manage"');
    expect(proCard).toContain('Manage Pro billing');
    expect(proCard).not.toContain('data-testid="billing-pro-upgrade"');
    expect(proCard).not.toContain('Upgrade to Pro');
    expect(statusText(html, 'billing-pro-status')).toBe('Active');
  });

  it('keeps Team current and does not offer Pro when Team is active', () => {
    const html = renderOverview(
      makeOverview({
        plan: teamPlan,
        subscription: subscription({
          plan: 'team',
          planName: 'Team',
          status: 'active',
          currentPeriodEnd: '2027-01-01T00:00:00Z',
        }),
      }),
    );
    const proCard = cardMarkup(html, 'billing-pro-plan');

    expect(statusText(html, 'billing-status')).toBe('Active');
    expect(cardMarkup(html, 'billing-plan-team')).toContain('Current');
    expect(proCard).toContain('Pro plan');
    expect(proCard).not.toContain('Your Pro plan');
    expect(proCard).toContain('Team includes every Pro feature');
    expect(textFor(proCard, 'billing-pro-name')).toBe('Pro');
    expect(proCard).toContain('$39 / year');
    expect(proCard).not.toContain('$0');
    expect(proCard).not.toContain('Upgrade to Pro');
    const currentPlan = cardMarkup(html, 'billing-current-plan');
    expect(currentPlan).toContain('Renews');
    expect(cardMarkup(html, 'billing-plan-team')).toContain('$30 / month');
    expect(cardMarkup(html, 'billing-plan-pro')).toContain('$39 / year');
    expect(cardMarkup(html, 'billing-plan-pro')).toContain('Included in Team');
  });

  it('does not show Not active when Pro exists but is canceled', () => {
    const html = renderOverview(
      makeOverview({
        userSubscription: subscription({
          plan: 'pro',
          planName: 'Pro',
          status: 'canceled',
        }),
      }),
    );
    const proCard = cardMarkup(html, 'billing-pro-plan');

    expect(textFor(proCard, 'billing-pro-name')).toBe('Pro');
    expect(proCard).toContain('$39 / year');
    expect(proCard).not.toContain('$0');
    expect(statusText(html, 'billing-pro-status')).not.toBe('Not active');
  });
});
