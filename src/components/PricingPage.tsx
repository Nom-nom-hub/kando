import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { teamApi, type TeamPlan } from '../lib/team';
import { Wordmark } from './Brand';

const FREE_FEATURES = [
  'boards',
  'lists',
  'cards',
  'comments',
  'attachments',
  'checklists',
  'labels',
  'views',
  'templates',
  'reports',
  'timeline',
  'dashboard',
  'basic-automation',
  'custom-fields',
  'trello-import',
];

const PRO_FEATURES = [
  'advanced-automation',
  'time-tracking',
  'dependencies',
  'workload',
  'portfolios',
  'saved-filters',
  'advanced-export',
  'custom-themes',
];

const FALLBACK_PLANS: TeamPlan[] = [
  {
    id: 'free',
    name: 'Free',
    priceCents: 0,
    priceLabel: '$0',
    interval: '',
    activeUserLimit: 3,
    selfHostedActiveUserLimit: 0,
    features: FREE_FEATURES,
    featureLabels: [
      'Full local app, unlimited',
      'Hosted: up to 3 active users',
      'Self-hosted: unlimited active users',
      'All views, basic automation, custom fields, Trello import',
      'Read-only guests are free and use no seat',
    ],
    available: true,
    tagline: 'Free forever. Full local app, self-hosted with no user limit, hosted up to 3 active users.',
  },
  {
    id: 'pro',
    name: 'Pro',
    priceCents: 3900,
    priceLabel: '$39 / year',
    interval: 'year',
    activeUserLimit: 3,
    selfHostedActiveUserLimit: 0,
    features: [...FREE_FEATURES, ...PRO_FEATURES],
    featureLabels: [
      'For one person',
      'Advanced automation, time tracking, dependencies',
      'Workload, portfolios, saved filters',
      'Advanced export and custom themes',
      'Works in the local app and any hosted workspace you join',
      'Does not raise a hosted workspace user cap',
    ],
    available: true,
    tagline: 'For one person. Pro features in the local app and any hosted workspace you join.',
  },
  {
    id: 'team',
    name: 'Team',
    priceCents: 3000,
    priceLabel: '$30 / month',
    interval: 'month',
    activeUserLimit: 0,
    selfHostedActiveUserLimit: 0,
    features: [...FREE_FEATURES, ...PRO_FEATURES, 'unlimited-users'],
    featureLabels: [
      'Flat $30 per month for the whole workspace',
      'Unlimited active users, hosted or self-hosted',
      'Every Pro feature for every member',
      'No seats, no minimum, no per-user math',
    ],
    available: true,
    tagline: 'Flat for the whole workspace. Unlimited active users, hosted or self-hosted.',
  },
];

function featuresFor(plan: TeamPlan): string[] {
  if (plan.featureLabels && plan.featureLabels.length > 0) return plan.featureLabels;
  if (plan.id === 'free') {
    return [
      'Full local app, unlimited',
      `Hosted: up to ${plan.activeUserLimit || 3} active users`,
      'Self-hosted: unlimited active users',
      'All views, basic automation, custom fields, Trello import',
      'Read-only guests are free and use no seat',
    ];
  }
  return plan.features;
}

function priceMain(plan: TeamPlan): { main: string; rest: string } {
  return { main: plan.priceLabel, rest: '' };
}

function planBadge(plan: TeamPlan): { text: string; className: string } {
  if (plan.id === 'free') {
    return { text: 'Free forever', className: 'border-fern/25 bg-fern-soft text-ink' };
  }
  if (plan.available) {
    return { text: 'Available now', className: 'border-[#F0D79A] bg-[#FBF0D2] text-[#71500A]' };
  }
  return { text: 'Later option', className: 'border-line bg-canvas text-ink-soft' };
}

export function PricingPage() {
  const [plans, setPlans] = useState<TeamPlan[]>(FALLBACK_PLANS);
  const [testMode, setTestMode] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await teamApi.plans();
        if (cancelled || !Array.isArray(res.plans) || res.plans.length === 0) return;
        setPlans(res.plans);
        setTestMode(Boolean(res.testMode));
      } catch {
        // The built-in plan list renders even when the API is unreachable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div data-testid="pricing-page" className="min-h-dvh bg-canvas text-ink">
      <header className="border-b border-ink/[0.06] bg-surface/70 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center justify-between gap-3 px-5 sm:px-8">
          <a href="/" className="flex items-center gap-2.5 no-underline" aria-label="Kando home">
            <Wordmark />
          </a>
          <nav className="flex items-center gap-2 text-sm font-bold" aria-label="Main">
            <a
              href="/pricing"
              aria-current="page"
              className="rounded-full bg-ink px-4 py-2 text-paper no-underline"
            >
              Pricing
            </a>
            <a
              href="/"
              className="rounded-full border border-line-strong bg-surface px-4 py-2 text-ink no-underline transition hover:bg-paper"
            >
              Sign in
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] px-5 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="mx-auto max-w-[760px] text-center">
          <p className="text-[11.5px] font-bold uppercase tracking-[0.2em] text-ember-strong">
            Pricing
          </p>
          <h1 className="mt-3 font-display text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-[52px]">
            Start free. Upgrade when your team grows.
          </h1>
          <p className="mx-auto mt-4 max-w-[640px] text-[15.5px] leading-relaxed text-ink-soft">
            Free forever for the full local app and self-hosted with no user limit, and hosted up
            to 3 active users. Pro is $39 per year for one person. Team is $30 per month flat for
            the whole workspace.
          </p>
          <div className="mt-5 inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-[#F0D79A] bg-[#FBF0D2] px-4 py-2 text-[12.5px] font-bold text-[#71500A]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#B07D2B]" aria-hidden="true" />
            No card is needed to start. All prices are in USD.
            {testMode ? <span className="font-semibold">· Test billing is on for previews</span> : null}
          </div>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3" data-testid="pricing-grid">
          {plans.map((plan) => {
            const badge = planBadge(plan);
            const price = priceMain(plan);
            const isPro = plan.id === 'pro';
            return (
              <article
                key={plan.id}
                data-testid={`plan-card-${plan.id}`}
                className={`relative flex flex-col rounded-[28px] border p-6 shadow-card ${
                  isPro ? 'border-ink bg-surface ring-2 ring-ink/10' : 'border-line bg-surface'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-ink">
                    {plan.name}
                  </h2>
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] ${badge.className}`}
                  >
                    {badge.text}
                  </span>
                </div>
                <p className="mt-4 flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-display text-[34px] font-semibold leading-none tracking-[-0.03em] text-ink">
                    {price.main}
                  </span>
                </p>
                <p className="mt-1 text-[12px] font-semibold text-muted">
                  {plan.id === 'free'
                    ? 'Free forever · hosted up to 3 active users · self-hosted unlimited'
                    : plan.id === 'pro'
                      ? 'Billed once a year · for one person · does not raise a hosted workspace cap'
                      : 'Flat $30 per month · unlimited active users · hosted or self-hosted'}
                </p>
                <p className="mt-3 min-h-[42px] text-[13px] leading-relaxed text-ink-soft">
                  {plan.tagline}
                </p>
                <ul className="mt-4 flex-1 space-y-2.5 border-t border-line pt-4 text-[13px] leading-snug text-ink-soft">
                  {featuresFor(plan).map((feature) => (
                    <li key={feature} className="flex items-start gap-2">
                      <Check size={15} aria-hidden="true" className="mt-0.5 shrink-0 text-fern" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-6">
                  {plan.id === 'free' ? (
                    <a
                      href="/"
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 text-[13px] font-bold text-paper no-underline transition hover:bg-[#2b352f]"
                    >
                      Start free
                      <ArrowRight size={15} aria-hidden="true" />
                    </a>
                  ) : plan.available ? (
                    <a
                      href="/"
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-[13px] font-bold text-ink no-underline transition hover:bg-paper"
                    >
                      Start free, upgrade later
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="inline-flex h-11 w-full cursor-not-allowed items-center justify-center rounded-full border border-line bg-canvas px-4 text-[13px] font-bold text-muted"
                    >
                      Later option
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-10 grid gap-4 rounded-[28px] border border-line bg-surface p-6 sm:grid-cols-3 sm:p-7">
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">What counts as an active user?</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
              A non-Guest member who signed in in the last 30 days. Guests are free and always
              read-only.
            </p>
          </div>
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">What happens on downgrade?</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
              Nothing is locked or deleted. Boards, cards and files stay readable and exportable;
              only new users above the plan limit and new paid features pause.
            </p>
          </div>
          <div>
            <h3 className="text-[13.5px] font-bold text-ink">Questions about plans?</h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
              A workspace Admin manages Team. Each person can buy Pro in Plan &amp; billing. All
              prices are in USD.
            </p>
          </div>
        </div>
      </main>

      <footer className="border-t border-ink/[0.06] py-6">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-2 px-5 text-[12px] font-semibold text-muted sm:px-8">
          <span>Kando · Boards for small teams</span>
          <span className="flex items-center gap-4">
            <a href="/" className="text-ink-soft no-underline hover:text-ink">
              Sign in
            </a>
            <a href="/pricing" className="text-ink-soft no-underline hover:text-ink">
              Pricing
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
