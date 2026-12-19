import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);
await page.screenshot({ path: 'screenshots/mobile-probe-home-390.png' });
const info = await page.evaluate(() => ({
  scrollW: document.documentElement.scrollWidth,
  clientW: document.documentElement.clientWidth,
  header: (() => { const h = document.querySelector('header'); if (!h) return null; const r = h.getBoundingClientRect(); return { h: r.height, w: r.width }; })(),
  buttons: Array.from(document.querySelectorAll('header button')).filter(b => b.getClientRects().length).map(b => ({ label: b.getAttribute('aria-label') || b.textContent?.trim().slice(0,25), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) })),
  firstBoard: (() => { const el = document.querySelector('[data-board-card]'); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height) }; })(),
  boardCards: document.querySelectorAll('[data-board-card]').length,
  mainTop: (() => { const el = document.querySelector('[data-testid="home-view"]'); return el ? Math.round(el.getBoundingClientRect().top) : null; })(),
}));
console.log(JSON.stringify(info, null, 2));
await browser.close();
