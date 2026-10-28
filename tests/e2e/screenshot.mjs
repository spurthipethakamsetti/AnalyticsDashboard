// Dev tool: node tests/e2e/screenshot.mjs <url> <out.png> [--dark] [--width=1280] [--click="text"] [--wait=1500]
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// Wait for React to start a refetch, then for every panel to finish (aria-busy clears).
const settle = async (page) => {
  await page.waitForTimeout(150);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 20000 });
  await page.waitForLoadState('networkidle');
};

const [url, out, ...flags] = process.argv.slice(2);
const opt = (name, def) => flags.find((f) => f.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? def;
const dark = flags.includes('--dark');
const width = Number(opt('width', 1280));
const asks = flags.filter((f) => f.startsWith('--ask=')).map((f) => f.slice(6));
const clicks = flags.filter((f) => f.startsWith('--click=')).map((f) => f.slice(8));
const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: dark ? 'dark' : 'light' });
if (!dark) await page.addInitScript(() => localStorage.setItem('theme', 'light')); // the app is dark unless told otherwise
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'networkidle' });
await settle(page);
for (const q of asks) {
  if (!(await page.locator('.drawer').isVisible())) await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.fill('#ask-input', q);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.answer, [aria-label="Ask a question"] [role=alert]', { timeout: 90000 });
}
for (const text of clicks) {
  await page.getByText(text, { exact: false }).first().click();
  await settle(page);
}
const mouse = opt('mouse', null);
if (mouse) { const [x, y] = mouse.split(',').map(Number); await page.mouse.move(x - 40, y); await page.mouse.move(x, y, { steps: 6 }); }
await page.waitForTimeout(Number(opt('wait', 1200)));
await page.screenshot({ path: out, fullPage: true });
console.log(`saved ${out}; console errors: ${errors.length ? errors.join(' | ') : 'none'}`);
await browser.close();
