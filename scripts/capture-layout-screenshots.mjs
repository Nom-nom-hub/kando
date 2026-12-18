// Captures the layout-fix screenshots with long unbroken titles, URLs, emails
// and chips. Run the Vite dev server first, then: node scripts/capture-layout-screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.KANDO_URL ?? 'http://127.0.0.1:5173';
const OUT = 'screenshots';
const LONG_WORD =
  'Supercalifragilisticexpialidocious-Unbroken-Identifier-ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz';
const LONG_URL =
  'https://example.com/a/very/long/path/that/keeps/going/and/going/forever?query=longlonglonglonglonglonglonglong&token=abcdefghijklmnopqrstuvwxyz0123456789';
const LONG_EMAIL =
  'a.very.long.email.address+overflow-testing@subdomain.example-company-with-a-very-long-name.co.uk';
const LONG_TITLE = `${LONG_WORD} ${LONG_WORD}`;

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on('pageerror', (error) => console.log('PAGEERROR', error.message));

async function settle(ms = 450) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(ms);
}

async function shot(name, options = {}) {
  await settle();
  await page.screenshot({ path: `${OUT}/${name}`, ...options });
  console.log(`saved ${name}`);
}

async function seedLongWorkspace() {
  await page.goto(`${BASE}/`);
  await page.locator('[data-board-card]').first().waitFor();
  await page.evaluate(
    async ({ LONG_WORD, LONG_URL, LONG_EMAIL, LONG_TITLE }) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open('kando-local', 1);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const tx = db.transaction('workspace', 'readwrite');
      const store = tx.objectStore('workspace');
      const state = await new Promise((resolve, reject) => {
        const request = store.get('state');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const now = new Date().toISOString();
      const today = new Date();
      const isoDay = (offset) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      };
      const workspace = state.workspaces[0];
      workspace.name = `${LONG_TITLE} ${LONG_URL}`;
      workspace.description = `${LONG_TITLE} ${LONG_URL} contact ${LONG_EMAIL}`;
      state.settings.displayName = `${LONG_TITLE} (${LONG_EMAIL})`;
      if (workspace.members[0]) {
        workspace.members[0].name = LONG_TITLE;
        workspace.members[0].email = LONG_EMAIL;
      }
      for (const board of state.boards) {
        board.title = LONG_TITLE;
        board.description = `${LONG_TITLE} ${LONG_URL}`;
        if (board.labels?.[0]) board.labels[0].name = LONG_TITLE;
        if (board.customFields?.[0]) {
          board.customFields[0].name = LONG_TITLE;
          if (board.customFields[0].options?.length) {
            board.customFields[0].options[0] = LONG_TITLE;
          }
        }
        if (board.savedFilters?.[0]) board.savedFilters[0].name = LONG_TITLE;
        if (board.cardTemplates?.[0]) board.cardTemplates[0].name = LONG_TITLE;
        if (board.automation?.rules?.[0]) board.automation.rules[0].name = LONG_TITLE;
        board.lists.forEach((list, listIndex) => {
          list.title = `${LONG_WORD} ${listIndex}`;
          list.description = `${LONG_TITLE} ${LONG_URL}`;
          list.cards.forEach((card, cardIndex) => {
            card.title = LONG_TITLE;
            card.description = `## Heading ${LONG_WORD}\n\n${LONG_TITLE}\n\n${LONG_URL}\n\nEmail: ${LONG_EMAIL}`;
            card.members = [workspace.members[0].id];
            card.labels = board.labels?.[0] ? [board.labels[0].id] : [];
            card.startDate = isoDay(cardIndex - 3);
            card.dueDate = isoDay(cardIndex - 1);
            card.dueDone = false;
            card.customFields = card.customFields ?? {};
            for (const field of board.customFields ?? []) {
              if (field.type === 'dropdown') {
                card.customFields[field.id] = field.options?.[0] ?? LONG_TITLE;
              } else if (field.type === 'number') {
                card.customFields[field.id] = 123456789;
              } else if (field.type === 'date') {
                card.customFields[field.id] = card.dueDate;
              } else if (field.type === 'checkbox') {
                card.customFields[field.id] = true;
              } else {
                card.customFields[field.id] = `${LONG_TITLE} ${LONG_URL}`;
              }
            }
            card.comments = [
              {
                id: `long-comment-${listIndex}-${cardIndex}`,
                author: LONG_TITLE,
                text: `A very long comment ${LONG_TITLE} ${LONG_URL} and email ${LONG_EMAIL}`,
                createdAt: now,
                editedAt: null,
                reactions: {},
              },
            ];
            card.activity = [
              {
                id: `long-activity-${listIndex}-${cardIndex}`,
                type: 'comment',
                message: `commented ${LONG_TITLE} ${LONG_URL}`,
                author: LONG_TITLE,
                createdAt: now,
              },
              ...card.activity.slice(0, 1),
            ];
            if (card.checklists?.[0]) {
              card.checklists[0].title = LONG_TITLE;
              if (card.checklists[0].items?.[0]) {
                card.checklists[0].items[0].text = `${LONG_TITLE} ${LONG_URL}`;
              }
            }
            if (card.attachments?.[0]) {
              card.attachments[0].name = `${LONG_WORD}.pdf`;
            }
          });
        });
      }
      await new Promise((resolve, reject) => {
        const request = store.put(state, 'state');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve) => {
        tx.oncomplete = () => resolve();
      });
    },
    { LONG_WORD, LONG_URL, LONG_EMAIL, LONG_TITLE },
  );
  await page.reload();
  await page.locator('[data-board-card]').first().waitFor();
}

async function setBoardView(view) {
  await page.goto(`${BASE}/#/`);
  await page.locator('[data-board-card]').first().waitFor();
  await page.evaluate(async (nextView) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('kando-local', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('workspace', 'readwrite');
    const store = tx.objectStore('workspace');
    const state = await new Promise((resolve, reject) => {
      const request = store.get('state');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    state.boards[0].view = nextView;
    await new Promise((resolve, reject) => {
      const request = store.put(state, 'state');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve) => {
      tx.oncomplete = () => resolve();
    });
  }, view);
  await page.goto(`${BASE}/#/board/board-product-launch`);
  await page.reload();
  await page.waitForTimeout(700);
}

await seedLongWorkspace();

// 1. Compact Inbox pane with recent activity scrolled into view at 1440.
await page.setViewportSize({ width: 1440, height: 900 });
await page.goto(`${BASE}/#/board/board-product-launch`);
await page.getByTestId('inbox-pane').waitFor();
await page.getByTestId('inbox-content').evaluate((element) => element.scrollTo(0, element.scrollHeight));
await shot('layout-inbox-activity-1440.png');

// 2. Single clean pane close hint while dragging the divider.
const divider = await page.getByTestId('pane-divider-1').boundingBox();
if (divider) {
  const x = divider.x + divider.width / 2;
  const y = divider.y + divider.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 320, y, { steps: 12 });
  await page.getByTestId('pane-close-hint').waitFor();
  await shot('layout-pane-close-hint-1440.png');
  await page.mouse.up();
  await page.waitForTimeout(450);
  if ((await page.getByTestId('planner-pane').count()) === 0) {
    await page.getByTestId('pane-toggle-planner').click();
    await page.waitForTimeout(400);
  }
}

// 3. Long board header and board view at 1440.
await setBoardView('board');
await shot('layout-long-board-1440.png');

// 4. Long list table with its own horizontal scroll at 1440.
await setBoardView('list');
await shot('layout-long-list-1440.png');

// 5. Long calendar view at 1440.
await setBoardView('calendar');
await shot('layout-long-calendar-1440.png');

// 6. Long timeline view at 1440.
await setBoardView('timeline');
await shot('layout-long-timeline-1440.png');

// 7. Long dashboard view at 1440.
await setBoardView('dashboard');
await shot('layout-long-dashboard-1440.png');

// 8. Phone home, list, inbox and card detail with long content.
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/`);
await page.locator('[data-board-card]').first().waitFor();
await shot('layout-long-home-390.png');

await setBoardView('list');
await shot('layout-long-list-390.png');

await page.goto(`${BASE}/#/inbox`);
await page.getByTestId('inbox-view').waitFor();
await page.getByTestId('inbox-activity-scroll').scrollIntoViewIfNeeded();
await shot('layout-inbox-activity-390.png');

await setBoardView('board');
await page.locator('[data-card-id] h4').first().evaluate((element) => element.click());
await page.getByRole('dialog').first().waitFor();
await shot('layout-long-card-detail-390.png');

await browser.close();
