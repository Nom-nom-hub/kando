import { test, expect, type Page } from '@playwright/test';

const LESSON_COUNT = 28;
const SECTION_COUNTS = {
  start: 4,
  organise: 7,
  views: 10,
  power: 7,
} as const;

const SECTION_TITLES = {
  start: 'Start here',
  organise: 'Organise',
  views: 'Views',
  power: 'Power features',
} as const;

async function openLearn(page: Page): Promise<void> {
  await page.goto('/#/learn');
  await expect(page.getByTestId('learn-view')).toBeVisible();
}

async function freshLearn(page: Page): Promise<void> {
  await page.goto('/#/learn');
  await page.reload();
  await expect(page.getByTestId('learn-view')).toBeVisible();
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => {
    const learn = document.querySelector<HTMLElement>('[data-testid="learn-view"]');
    return {
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
      learnClientWidth: learn?.clientWidth ?? 0,
      learnScrollWidth: learn?.scrollWidth ?? 0,
    };
  });
  expect(metrics.documentWidth, 'document width').toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.bodyWidth, 'body width').toBeLessThanOrEqual(metrics.viewport);
  expect(metrics.learnScrollWidth, 'learn scroller width').toBeLessThanOrEqual(
    metrics.learnClientWidth + 1,
  );
}

async function expectInDialogView(page: Page, selector: string): Promise<void> {
  const dialog = page.getByRole('dialog').first();
  await expect(dialog).toBeVisible();
  await expect
    .poll(async () => {
      return dialog.evaluate((panel, targetSelector) => {
        const target = panel.querySelector<HTMLElement>(targetSelector);
        if (!target) return false;
        const panelRect = panel.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        return targetRect.top >= panelRect.top && targetRect.bottom <= panelRect.bottom;
      }, selector);
    })
    .toBe(true);
}

async function expectBoard(page: Page): Promise<void> {
  await expect(page).toHaveURL(/#\/board\//);
  await expect(page.locator('[data-list-id]').first()).toBeVisible();
}

async function expectCardDialog(page: Page): Promise<void> {
  await expect(page).toHaveURL(/#\/board\/.+\?card=/);
  await expect(page.getByRole('dialog').first()).toBeVisible();
}

const TRY_TARGETS: Record<string, (page: Page) => Promise<void>> = {
  'workspace-home': async (page) => {
    await expect(page.getByTestId('home-view')).toBeVisible();
  },
  cards: async (page) => {
    await expectCardDialog(page);
    await expect(page.getByRole('dialog').first().getByLabel('Card title')).toBeVisible();
  },
  'drag-drop': expectBoard,
  'search-capture': async (page) => {
    await expect(page.locator('#quick-capture-title')).toBeVisible();
  },
  lists: expectBoard,
  'labels-due': async (page) => {
    await expectCardDialog(page);
  },
  checklists: async (page) => {
    await expectCardDialog(page);
    await expect(
      page.getByRole('dialog').first().locator('input[aria-label^="Checklist name:"]').first(),
    ).toBeAttached();
  },
  'covers-attachments': async (page) => {
    await expect(page.locator('#cover-dialog-title')).toBeVisible();
    await expect(page).toHaveURL(/#\/$/);
  },
  filters: async (page) => {
    await expectBoard(page);
    await expect(page.getByTestId('filter-panel')).toBeVisible();
  },
  'saved-filters': async (page) => {
    await expectBoard(page);
    await expect(page.getByTestId('filter-panel')).toBeVisible();
  },
  compact: async (page) => {
    await expectInDialogView(page, '#settings-appearance-heading');
    await expect(page.getByRole('button', { name: 'Density: Compact' })).toBeVisible();
  },
  'board-view': async (page) => {
    await expectBoard(page);
    await expect(page.getByRole('tab', { name: 'Board view' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
  panes: async (page) => {
    await expectBoard(page);
    await expect(page.getByTestId('workspace-panes')).toBeVisible();
    await expect(page.getByTestId('pane-divider-1')).toBeVisible();
  },
  planner: async (page) => {
    await expect(page).toHaveURL(/#\/planner$/);
    await expect(page.getByTestId('planner-view')).toBeVisible();
  },
  timeline: async (page) => {
    await expect(page).toHaveURL(/#\/board\//);
    await expect(page.getByRole('tab', { name: 'Timeline view' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
  inbox: async (page) => {
    await expect(page).toHaveURL(/#\/inbox$/);
    await expect(page.getByTestId('inbox-view')).toBeVisible();
  },
  activity: async (page) => {
    await expect(page).toHaveURL(/#\/activity$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Activity', exact: true })).toBeVisible();
  },
  'my-cards': async (page) => {
    await expect(page).toHaveURL(/#\/my-cards$/);
    await expect(page.getByRole('heading', { level: 1, name: 'My cards', exact: true })).toBeVisible();
  },
  calendar: async (page) => {
    await expect(page).toHaveURL(/#\/board\//);
    await expect(page.getByRole('tab', { name: 'Calendar view' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
  dashboard: async (page) => {
    await expect(page).toHaveURL(/#\/board\//);
    await expect(page.getByRole('tab', { name: 'Dashboard', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  },
  reports: async (page) => {
    await expect(page).toHaveURL(/#\/reports$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Reports', exact: true })).toBeVisible();
  },
  automation: async (page) => {
    await expectBoard(page);
    await expect(page.getByTestId('automation-panel')).toBeVisible();
  },
  templates: async (page) => {
    await expect(page.locator('#templates-title')).toBeVisible();
  },
  trello: async (page) => {
    await expect(page.locator('#trello-import-title')).toBeVisible();
  },
  'ai-access': async (page) => {
    await expectInDialogView(page, '#settings-team-heading');
    await expect(page.getByRole('dialog').first()).toContainText('Team server');
  },
  admin: async (page) => {
    await expectInDialogView(page, '#settings-backup-heading');
    await expect(page.getByRole('dialog').first()).toContainText('Backup & restore');
  },
  shortcuts: async (page) => {
    await expect(page.locator('#shortcuts-title')).toBeVisible();
  },
  phone: async (page) => {
    await expect(page.getByTestId('home-view')).toBeVisible();
  },
};

test('Learn Kando renders 28 lessons in four sections with real media and tips', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home-view')).toBeVisible();
  await expect(page.getByTestId('home-learn-entry')).toBeVisible();
  await page.getByTestId('home-learn-entry').click();
  await expect(page).toHaveURL(/#\/learn$/);
  await expect(page.getByTestId('learn-view')).toBeVisible();
  await expect(page).toHaveTitle('Learn Kando · Kando');
  await expect(
    page.getByRole('heading', { level: 1, name: /A calm guide to work that flows/ }),
  ).toBeVisible();

  const lessons = page.locator('article[data-testid^="lesson-"]');
  await expect(lessons).toHaveCount(LESSON_COUNT);

  for (const [id, count] of Object.entries(SECTION_COUNTS)) {
    const section = page.getByTestId(`learn-section-${id}`);
    await expect(section).toBeVisible();
    await expect(
      section.getByRole('heading', { level: 2, name: SECTION_TITLES[id as keyof typeof SECTION_TITLES] }),
    ).toBeVisible();
    await expect(section.locator('article[data-testid^="lesson-"]')).toHaveCount(count);
  }

  await expect(page.locator('article img[data-learn-media="image"]')).toHaveCount(23);
  await expect(page.locator('article video[data-learn-media="video"]')).toHaveCount(5);

  for (let index = 0; index < LESSON_COUNT; index += 1) {
    const lesson = lessons.nth(index);
    await expect(lesson.locator('h3')).not.toBeEmpty();
    await expect(lesson.locator('p').first()).not.toBeEmpty();
    await expect(lesson.getByText('Tip', { exact: true })).toBeVisible();
    await expect(lesson.getByRole('button', { name: /^Try it:/ })).toBeVisible();
    await expect(lesson.locator('[data-learn-media]')).toHaveCount(1);
  }

  const firstImage = page.locator('img[data-media-src="/learn/home.png"]');
  await expect
    .poll(async () => firstImage.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
    .toBe(true);

  const videos = page.locator('video[data-learn-media="video"]');
  for (let index = 0; index < 5; index += 1) {
    const video = videos.nth(index);
    const flags = await video.evaluate((node: HTMLVideoElement) => ({
      muted: node.muted,
      loop: node.loop,
      playsInline: node.playsInline,
      preload: node.preload,
    }));
    expect(flags).toEqual({ muted: true, loop: true, playsInline: true, preload: 'none' });
    await expect(video).toHaveAttribute('poster', /^\/learn\/.+\.png$/);
  }

  // A video far below the fold stays light until it approaches the viewport.
  const plannerVideo = page.locator('video[data-media-src="/learn/planner.mp4"]');
  await expect(plannerVideo.locator('source')).toHaveCount(0);
  await plannerVideo.scrollIntoViewIfNeeded();
  await expect(plannerVideo.locator('source')).toHaveAttribute('src', '/learn/planner.mp4');
});

test('Learn Kando opens from the workspace menu, profile menu and phone header', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home-view')).toBeVisible();

  await page.getByRole('button', { name: 'Workspace menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Learn Kando' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Learn Kando' }).click();
  await expect(page).toHaveURL(/#\/learn$/);
  await expect(page.getByTestId('learn-view')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: /Open profile menu/i }).click();
  await expect(page.getByRole('menuitem', { name: 'Learn Kando' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Learn Kando' }).click();
  await expect(page).toHaveURL(/#\/learn$/);
  await expect(page.getByTestId('learn-view')).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByTestId('home-view')).toBeVisible();
  await expect(page.getByTestId('home-learn-entry')).toBeVisible();
  await page.getByTestId('home-learn-entry').click();
  await expect(page).toHaveURL(/#\/learn$/);
  await expect(page.getByTestId('learn-view')).toBeVisible();
  await expect(page.getByTestId('mobile-workspace-name')).toBeVisible();

  await page.goto('/');
  await page.getByRole('button', { name: 'Workspace menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Learn Kando' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Learn Kando' }).click();
  await expect(page).toHaveURL(/#\/learn$/);

  await page.goto('/');
  await page.getByRole('button', { name: /Open profile menu/i }).click();
  await expect(page.getByRole('menuitem', { name: 'Learn Kando' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Learn Kando' }).click();
  await expect(page).toHaveURL(/#\/learn$/);
  await expect(page.getByTestId('learn-view')).toBeVisible();
});

test('Learn Kando search filters live, shows a clean empty state and clears', async ({ page }) => {
  await openLearn(page);
  const search = page.getByTestId('learn-search');
  const lessons = page.locator('article[data-testid^="lesson-"]');
  const count = page.getByTestId('learn-result-count');

  await expect(lessons).toHaveCount(LESSON_COUNT);
  await expect(count).toContainText('Four sections: Start here, Organise, Views and Power features.');

  await search.fill('gantt');
  await expect(lessons).toHaveCount(1);
  await expect(page.getByTestId('lesson-timeline')).toBeVisible();
  await expect(page.getByTestId('learn-section-views')).toBeVisible();
  await expect(page.getByTestId('learn-section-start')).toHaveCount(0);
  await expect(count).toHaveText('1 of 28 lessons match “gantt”.');

  await page.getByRole('button', { name: 'Clear lesson search' }).click();
  await expect(search).toHaveValue('');
  await expect(lessons).toHaveCount(LESSON_COUNT);

  await search.fill('MCP');
  await expect(lessons).toHaveCount(1);
  await expect(page.getByTestId('lesson-ai-access')).toBeVisible();

  await search.fill('saved filter');
  await expect(lessons).toHaveCount(1);
  await expect(page.getByTestId('lesson-saved-filters')).toBeVisible();

  await search.fill('zzzz-no-match');
  await expect(lessons).toHaveCount(0);
  await expect(page.getByTestId('learn-empty')).toBeVisible();
  await expect(page.getByTestId('learn-empty')).toContainText('No lessons found');
  await expect(count).toHaveText('No lessons match “zzzz-no-match”.');

  await page.getByTestId('learn-empty').getByRole('button', { name: 'planner' }).click();
  await expect(search).toHaveValue('planner');
  await expect(page.getByTestId('lesson-planner')).toBeVisible();
  await expect(page.getByTestId('learn-empty')).toHaveCount(0);

  await search.fill('zzzz-no-match');
  await page.getByTestId('learn-empty').getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(lessons).toHaveCount(LESSON_COUNT);
  await expect(page.getByTestId('learn-empty')).toHaveCount(0);
});

test('Learn Kando section index jumps to sections on desktop and phone', async ({ page }) => {
  await openLearn(page);
  const aside = page.locator('aside[aria-label="Lesson guide index"]');
  await expect(aside).toBeVisible();
  await aside.getByRole('button', { name: /Organise/ }).click();
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-testid="learn-view"]');
        const section = document.getElementById('learn-section-organise');
        if (!scroller || !section) return 9999;
        return Math.abs(section.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
      });
    })
    .toBeLessThan(80);
  await aside.getByRole('button', { name: 'Back to top' }).click();
  await expect
    .poll(async () =>
      page.evaluate(
        () => document.querySelector<HTMLElement>('[data-testid="learn-view"]')?.scrollTop ?? 9999,
      ),
    )
    .toBeLessThan(40);

  await page.setViewportSize({ width: 390, height: 844 });
  await openLearn(page);
  const topIndex = page.getByTestId('learn-index-top');
  await expect(topIndex).toBeVisible();
  await expect(topIndex.getByRole('button')).toHaveCount(4);
  await expect(aside).toBeHidden();
  await topIndex.getByRole('button', { name: /Views/ }).click();
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('[data-testid="learn-view"]');
        const section = document.getElementById('learn-section-views');
        if (!scroller || !section) return 9999;
        return Math.abs(section.getBoundingClientRect().top - scroller.getBoundingClientRect().top);
      });
    })
    .toBeLessThan(80);
});

for (const section of ['start', 'organise', 'views', 'power'] as const) {
  test(`Try it opens a real target for every ${SECTION_TITLES[section]} lesson`, async ({ page }) => {
    await openLearn(page);
    const ids = await page
      .locator(`article[data-section="${section}"]`)
      .evaluateAll((articles) =>
        articles.map((article) => (article.getAttribute('data-testid') ?? '').replace(/^lesson-/, '')),
      );
    expect(ids).toHaveLength(SECTION_COUNTS[section]);

    for (const id of ids) {
      const check = TRY_TARGETS[id];
      expect(check, `missing Try it check for ${id}`).toBeTruthy();
      await freshLearn(page);
      await page.getByTestId(`try-${id}`).click();
      await check(page);
    }
  });
}

test('Learn Kando media files exist and stay small', async ({ page, request }) => {
  await openLearn(page);
  const media = await page.locator('[data-learn-media]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      kind: node.getAttribute('data-learn-media'),
      src: node.getAttribute('data-media-src') ?? '',
      poster: node.getAttribute('poster') ?? '',
    })),
  );
  expect(media).toHaveLength(LESSON_COUNT);
  const images = media.filter((item) => item.kind === 'image');
  const videos = media.filter((item) => item.kind === 'video');
  expect(images).toHaveLength(23);
  expect(videos).toHaveLength(5);

  const urls = new Set<string>();
  for (const item of media) {
    expect(item.src).toMatch(/^\/learn\/.+\.(png|mp4)$/);
    urls.add(item.src);
    if (item.kind === 'video') {
      expect(item.poster).toMatch(/^\/learn\/.+\.png$/);
      urls.add(item.poster);
    }
  }
  expect(urls.size).toBe(33);

  let total = 0;
  for (const url of urls) {
    const response = await request.get(url);
    expect(response.status(), `${url} status`).toBe(200);
    expect(response.headers()['content-type'], `${url} content type`).toMatch(
      url.endsWith('.mp4') ? /video\/mp4/ : /image\/png/,
    );
    const body = await response.body();
    expect(body.byteLength, `${url} size`).toBeGreaterThan(500);
    total += body.byteLength;
  }
  expect(total, 'total lesson media weight').toBeLessThan(3 * 1024 * 1024);
});

for (const width of [1440, 1280, 390, 360]) {
  test(`Learn Kando has no horizontal overflow at ${width}px`, async ({ page }) => {
    const phone = width <= 390;
    await page.setViewportSize({ width, height: phone ? 844 : 900 });
    await openLearn(page);
    await expectNoHorizontalOverflow(page);

    const aside = page.locator('aside[aria-label="Lesson guide index"]');
    const topIndex = page.getByTestId('learn-index-top');
    if (phone) {
      await expect(aside).toBeHidden();
      await expect(topIndex).toBeVisible();
      await expect(topIndex.getByRole('button')).toHaveCount(4);
      const cards = page.locator('article[data-testid^="lesson-"]');
      const firstBox = await cards.first().boundingBox();
      expect(firstBox?.width ?? 9999).toBeLessThanOrEqual(width);
      const columns = await page
        .locator('[data-testid="learn-section-start"] article')
        .evaluateAll((nodes) => new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().left))).size);
      expect(columns).toBe(1);
      await expect(page.getByTestId('learn-section-start').locator('article').first()).toContainText(
        'Start here',
      );
    } else {
      await expect(aside).toBeVisible();
      await expect(topIndex).toBeHidden();
    }

    // The Home entry banner must also fit without sideways scrolling.
    await page.goto('/');
    await expect(page.getByTestId('home-view')).toBeVisible();
    await expect(page.getByTestId('home-learn-entry')).toBeVisible();
    const homeMetrics = await page.evaluate(() => ({
      viewport: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      bodyWidth: document.body.scrollWidth,
    }));
    expect(homeMetrics.documentWidth).toBeLessThanOrEqual(homeMetrics.viewport);
    expect(homeMetrics.bodyWidth).toBeLessThanOrEqual(homeMetrics.viewport);
  });
}
