import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('public/icons');
await mkdir(outDir, { recursive: true });

const logo = `
  <rect x="0" y="0" width="32" height="32" rx="10" fill="#1C231F"/>
  <path d="M10.5 9.5v13" stroke="#F8F4EC" stroke-width="2.8" stroke-linecap="round"/>
  <path d="M21 9.8 12.8 16l8.2 6.2" stroke="#F8F4EC" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="22.6" cy="10.2" r="2.5" fill="#E0653E"/>
`;

function html({ size, maskable }) {
  const padding = maskable ? size * 0.2 : 0;
  const inner = size - padding * 2;
  return `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;background:${maskable ? '#1C231F' : 'transparent'};width:${size}px;height:${size}px;overflow:hidden}
    svg{display:block;width:${inner}px;height:${inner}px;margin:${padding}px}
  </style></head><body>
    <svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${logo}</svg>
  </body></html>`;
}

const browser = await chromium.launch();
try {
  const targets = [
    { file: 'icon-192.png', size: 192, maskable: false },
    { file: 'icon-512.png', size: 512, maskable: false },
    { file: 'icon-maskable-512.png', size: 512, maskable: true },
  ];
  for (const target of targets) {
    const page = await browser.newPage({
      viewport: { width: target.size, height: target.size },
      deviceScaleFactor: 1,
    });
    await page.setContent(html(target), { waitUntil: 'load' });
    await page.screenshot({
      path: path.join(outDir, target.file),
      omitBackground: !target.maskable,
      clip: { x: 0, y: 0, width: target.size, height: target.size },
    });
    await page.close();
    console.log(`wrote public/icons/${target.file}`);
  }
} finally {
  await browser.close();
}
