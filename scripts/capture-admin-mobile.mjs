import { chromium } from '@playwright/test';
const BASE = process.env.KANDO_TEAM_URL ?? 'http://127.0.0.1:8081';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
const failures = [];
const assert = (ok, msg) => { if (!ok) failures.push(msg); };

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.getByTestId('setup-wizard').waitFor();
await page.screenshot({ path: 'screenshots/mobile-390-team-setup.png' });
await page.locator('#setup-name').fill('Ada Admin');
await page.locator('#setup-email').fill('ada@example.com');
await page.locator('#setup-password').fill('password-ada-1');
await page.getByRole('button', { name: 'Create admin account' }).click();
await page.getByTestId('setup-step-details').waitFor();
await page.locator('#setup-server-name').fill('Ada Studio');
await page.getByRole('radio', { name: /Invite only/ }).click();
await page.getByRole('button', { name: 'Save and continue' }).click();
await page.getByTestId('setup-step-address').waitFor();
await page.getByRole('button', { name: 'Finish setup' }).click();
await page.getByTestId('setup-step-done').waitFor();
await page.getByRole('button', { name: 'Open my workspace' }).click();
await page.getByTestId('home-view').waitFor();
await page.waitForTimeout(400);
// Team bar stays out of the phone header; Admin lives in Settings.
const teamBarDisplay = await page.getByTestId('team-bar').evaluate((el) => getComputedStyle(el).display).catch(() => 'missing');
console.log('team-bar display on phone:', teamBarDisplay);
assert(teamBarDisplay === 'none' || teamBarDisplay === 'missing', `team bar visible on phone: ${teamBarDisplay}`);
await page.screenshot({ path: 'screenshots/mobile-390-team-home.png' });

await page.locator('header').getByRole('button', { name: 'Workspace menu' }).click();
await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
const settings = page.getByRole('dialog');
await settings.waitFor();
await page.waitForTimeout(300);
await page.screenshot({ path: 'screenshots/mobile-390-team-settings.png' });
await settings.getByRole('button', { name: 'Open Admin' }).click();
const admin = page.getByRole('dialog').last();
await admin.waitFor();
await page.waitForTimeout(500);

async function inspect(label, width, height) {
  const info = await admin.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const small = Array.from(el.querySelectorAll('button, input, select')).filter((b) => {
      const br = b.getBoundingClientRect();
      const s = getComputedStyle(b);
      return br.width > 0 && br.height > 0 && s.visibility !== 'hidden' && !b.closest('.sr-only') && (br.height < 43.5 || br.width < 43.5);
    }).map((b) => `${(b.getAttribute('aria-label') || b.textContent?.trim() || b.tagName).slice(0, 22)} ${Math.round(b.getBoundingClientRect().width)}x${Math.round(b.getBoundingClientRect().height)}`);
    const tiny = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest('.sr-only')) continue;
      const pr = parent.getBoundingClientRect();
      if (pr.width <= 0 || pr.height <= 0) continue;
      const size = parseFloat(getComputedStyle(parent).fontSize);
      if (size < 12.9) tiny.push(`${text.slice(0, 22)} ${size}px`);
      if (tiny.length > 8) break;
    }
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight, scrollOverflow: el.scrollWidth - el.clientWidth, small, tiny };
  });
  console.log(label, JSON.stringify(info));
  assert(info.x >= 0 && info.y >= 0 && info.x + info.w <= width + 1 && info.y + info.h <= height + 1, `${label}: outside viewport`);
  assert(info.scrollOverflow <= 1, `${label}: dialog overflow ${info.scrollOverflow}`);
  assert(info.small.length === 0, `${label}: small controls ${info.small.join(', ')}`);
  assert(info.tiny.length === 0, `${label}: tiny text ${info.tiny.join(', ')}`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${label}: page overflow`);
}

await inspect('390 admin', 390, 844);
await page.screenshot({ path: 'screenshots/mobile-390-admin.png' });
await page.setViewportSize({ width: 360, height: 740 });
await page.waitForTimeout(300);
await inspect('360 admin', 360, 740);
await page.screenshot({ path: 'screenshots/mobile-360-admin.png' });

await browser.close();
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
if (failures.length) { console.log('FAILURES:\n' + failures.join('\n')); process.exitCode = 1; }
else console.log('Admin phone checks passed.');
