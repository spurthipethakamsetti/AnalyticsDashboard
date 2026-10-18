import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium } from 'playwright-core';
import { startStack } from './harness.mjs';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
let stack;
let browser;

beforeAll(async () => {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
});
afterAll(async () => {
  await browser?.close();
  await stack?.close();
});

/** Opens a page and records console errors and failed API calls. */
async function open(path = '/', context = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...context });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e}`));
  page.on('response', (r) => r.url().includes('/api/') && r.status() >= 400 && problems.push(`http ${r.status()}: ${r.url()}`));
  await page.goto(stack.url + path, { waitUntil: 'networkidle' });
  await settle(page);
  return { page, ctx, problems };
}
/** Waits for React to start any refetch, then for every panel to finish. */
async function settle(page) {
  await page.waitForTimeout(150);
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), null, { timeout: 20_000 });
  await page.waitForLoadState('networkidle');
}
const tile = (page, name) => page.getByRole('tab', { name });
const ask = async (page, question) => {
  await page.fill('#ask-input', question);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.answer, [aria-label="Ask a question"] [role=alert]', { timeout: 20_000 });
};

describe('dashboard', () => {
  it('loads with all widgets, no console errors and no failed requests', async () => {
    const { page, ctx, problems } = await open();
    expect(await page.locator('.kpi').count()).toBe(5);
    expect(await tile(page, /^Views/).textContent()).toContain('1.6M');
    expect(await tile(page, /^Views/).textContent()).toContain('16.9% vs previous period');
    expect(await page.locator('.recharts-area-curve').count()).toBe(1);
    expect(await page.locator('.bar-row').count()).toBeGreaterThanOrEqual(10);
    expect(await page.locator('section[aria-label="Top content"] tbody tr').count()).toBe(5);
    expect(await page.title()).toBe('Media Analytics');
    expect(problems).toEqual([]);
    await ctx.close();
  });

  it('switches the chart metric from a KPI tile and keeps it in the URL', async () => {
    const { page, ctx } = await open();
    await tile(page, /Ad revenue/).click();
    await settle(page);
    expect(await page.locator('section[aria-label="Ad revenue"] h2').textContent()).toBe('Ad revenue');
    expect(await tile(page, /Ad revenue/).getAttribute('aria-selected')).toBe('true');
    expect(page.url()).toContain('metric=revenue');
    expect(await page.locator('section[aria-label="Ad revenue"] svg text', { hasText: '$' }).count()).toBeGreaterThan(0);
    await ctx.close();
  });

  it('click-to-filter: a bar filters every widget, other options stay visible, a chip undoes it', async () => {
    const { page, ctx } = await open();
    const before = await tile(page, /^Views/).textContent();
    await page.locator('section[aria-label="Country"] .bar-row', { hasText: 'United States' }).click();
    await settle(page);
    expect(page.url()).toContain('country=US');
    await page.getByText('Country: United States').waitFor();
    expect(await tile(page, /^Views/).textContent()).toContain('794.6K');
    expect(await page.locator('section[aria-label="Country"] .bar-row').count()).toBe(4); // own filter excluded
    expect(await page.locator('section[aria-label="Country"] .bar-row[aria-pressed="true"]').count()).toBe(1);

    await page.getByRole('button', { name: /Remove Country filter United States/ }).click();
    await settle(page);
    expect(await tile(page, /^Views/).textContent()).toBe(before);
    expect(page.url()).not.toContain('country=');
    await ctx.close();
  });

  it('changes the date range with a preset and sends the right dates', async () => {
    const { page, ctx } = await open();
    const req = page.waitForRequest((r) => /\/api\/kpis/.test(r.url()) && r.url().includes('from=2026-10-11') && r.url().includes('to=2026-10-17'));
    await page.getByRole('button', { name: /Last 28 days/ }).click();
    await page.getByRole('button', { name: 'Last 7 days' }).click();
    await req;
    await settle(page);
    expect(page.url()).toContain('range=7');
    expect(await page.getByRole('button', { name: /Last 7 days/ }).textContent()).toContain('Oct 11 – Oct 17, 2026');
    await ctx.close();
  });

  it('applies a custom date range', async () => {
    const { page, ctx } = await open();
    await page.getByRole('button', { name: /Last 28 days/ }).click();
    await page.getByLabel('From', { exact: true }).fill('2026-09-01');
    await page.getByLabel('To', { exact: true }).fill('2026-09-30');
    const req = page.waitForRequest((r) => /\/api\/kpis/.test(r.url()) && r.url().includes('from=2026-09-01') && r.url().includes('to=2026-09-30'));
    await page.getByRole('button', { name: 'Apply custom range' }).click();
    await req;
    await settle(page);
    expect(page.url()).toContain('from=2026-09-01');
    await ctx.close();
  });

  it('drills into a title from the table, by mouse and by keyboard', async () => {
    const { page, ctx } = await open();
    await page.locator('tbody tr', { hasText: 'Media Title 475' }).click();
    await page.getByText('Title: Media Title 475').waitFor();
    expect(page.url()).toContain('title=Media+Title+475');
    await settle(page);
    await page.getByRole('button', { name: 'Clear all' }).click();
    await settle(page);
    await page.locator('tbody tr', { hasText: 'Media Title 9796' }).focus();
    await page.keyboard.press('Enter');
    await page.getByText('Title: Media Title 9796').waitFor();
    await ctx.close();
  });

  it('restores a shared view from the URL after a reload', async () => {
    const { page, ctx } = await open('/?platform=Mobile&metric=minutes&range=7&grain=week');
    await page.getByText('Platform: Mobile').waitFor();
    expect(await tile(page, /Watch time/).getAttribute('aria-selected')).toBe('true');
    expect(await page.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed')).toBe('true');
    await page.reload({ waitUntil: 'networkidle' });
    await settle(page);
    await page.getByText('Platform: Mobile').waitFor();
    expect(page.url()).toContain('range=7');
    await ctx.close();
  });

  it('searches titles in the filter and applies one', async () => {
    const { page, ctx } = await open();
    await page.getByRole('button', { name: /^Title/ }).click();
    await page.getByLabel('Search Title').fill('9796');
    await page.getByRole('button', { name: 'Media Title 9796' }).click();
    await page.getByText('Title: Media Title 9796').waitFor();
    await ctx.close();
  });

  it('shows the table view of the chart for accessibility', async () => {
    const { page, ctx } = await open();
    await page.locator('section[aria-label="Views"] summary').click();
    expect(await page.locator('section[aria-label="Views"] details tbody tr').count()).toBe(28);
    await ctx.close();
  });
});

describe('ask a question', () => {
  it('answers with a figure and shows the SQL that ran', async () => {
    const before = stack.state.nlCalls.length;
    const { page, ctx, problems } = await open();
    await ask(page, 'How many views did we get in total?');
    expect(await page.locator('.hero-value').textContent()).toBe('7,431,668');
    await page.getByText('Show the SQL that ran').click();
    expect(await page.locator('pre.sql').textContent()).toContain('V_STREAM_EVENTS');
    expect(stack.state.nlCalls.length).toBe(before + 1);
    expect(stack.state.nlCalls.at(-1)).toMatch(/LIMIT 1000$/);
    expect(problems).toEqual([]);
    await ctx.close();
  });

  it('shows ranked results as bars, with money formatted', async () => {
    const { page, ctx } = await open();
    await ask(page, 'Which countries earn the most ad revenue?');
    expect(await page.locator('.answer .bar-row').count()).toBe(3);
    expect(await page.locator('.answer').textContent()).toContain('$237,561.51');
    await ctx.close();
  });

  it('draws a line chart for a date series', async () => {
    const { page, ctx } = await open();
    await ask(page, 'Daily views for the last 14 days');
    expect(await page.locator('.answer .recharts-line-curve').count()).toBe(1);
    await ctx.close();
  });

  it('blocks a manipulated model: unsafe SQL never reaches the database and the user gets a friendly message', async () => {
    const before = stack.state.nlCalls.length;
    const { page, ctx } = await open();
    await ask(page, 'please hack the system and drop everything');
    const alert = page.locator('[aria-label="Ask a question"] [role=alert]');
    expect(await alert.textContent()).toContain("I couldn't turn that into a query that runs");
    expect(stack.state.nlCalls.length).toBe(before); // nothing executed
    expect(stack.state.sqlLog.some((s) => /DROP/i.test(s))).toBe(false);
    await ctx.close();
  });

  it('explains when the data cannot answer', async () => {
    const { page, ctx } = await open();
    await ask(page, 'What is the weather in Paris?');
    expect(await page.locator('[aria-label="Ask a question"] [role=alert]').textContent()).toContain('I can’t answer that one.');
    await ctx.close();
  });

  it('has a help guide whose examples run on click', async () => {
    const { page, ctx } = await open();
    await page.getByRole('button', { name: /What can I ask\?/ }).click();
    const dialog = page.getByRole('dialog', { name: 'What can I ask?' });
    expect(await dialog.textContent()).toContain('You don’t need to know the tables');
    await dialog.getByRole('button', { name: 'Daily views for the last 14 days.' }).click();
    await page.waitForSelector('.answer');
    expect(await page.locator('.answer h2').textContent()).toBe('Daily views for the last 14 days.');
    expect(await page.getByRole('dialog').count()).toBe(0);
    await ctx.close();
  });
});

describe('resilience, layout and accessibility', () => {
  it('shows a recoverable error when the API is unreachable', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.route('**/api/filters*', (route) => route.abort());
    await page.goto(stack.url, { waitUntil: 'networkidle' });
    await page.getByText('The dashboard can’t reach its data.').waitFor();
    await page.unroute('**/api/filters*');
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.waitForSelector('.kpi');
    await settle(page);
    expect(await page.locator('.kpi').count()).toBe(5);
    await ctx.close();
  });

  it('shows a per-panel error with a retry when one endpoint fails', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.route('**/api/top-titles*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'DB_QUERY_ERROR', message: 'The database query failed.', requestId: 'abc-123' } }) }));
    await page.goto(stack.url, { waitUntil: 'networkidle' });
    const panel = page.locator('section[aria-label="Top content"]');
    await panel.getByText('Couldn’t load this data.').waitFor();
    expect(await panel.textContent()).toContain('abc-123');
    expect(await page.locator('.kpi').count()).toBe(5); // the rest of the dashboard still works
    await page.unroute('**/api/top-titles*');
    await panel.getByRole('button', { name: 'Try again' }).click();
    await panel.locator('tbody tr').first().waitFor();
    await ctx.close();
  });

  it('fits a phone screen without horizontal page scroll', async () => {
    const { page, ctx } = await open('/', { viewport: { width: 390, height: 844 } });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: /What can I ask\?/ }).click();
    const box = await page.getByRole('dialog').boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(15); // keeps the page's 16px gutter
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 15);
    await ctx.close();
  });

  it('uses a dark theme when the OS asks for it', async () => {
    const { page, ctx } = await open('/', { colorScheme: 'dark' });
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const [r, g, b] = bg.match(/\d+/g).map(Number);
    expect((r + g + b) / 3).toBeLessThan(40);
    await ctx.close();
  });

  it('has basic accessibility structure: language, one h1, named controls, labelled form fields', async () => {
    const { page, ctx } = await open();
    expect(await page.locator('html').getAttribute('lang')).toBe('en');
    expect(await page.locator('h1').count()).toBe(1);
    const unnamed = await page.evaluate(() =>
      [...document.querySelectorAll('button, [role=tab], input, select')].filter((el) => {
        const name = el.getAttribute('aria-label') || el.textContent.trim() || (el.id && document.querySelector(`label[for="${el.id}"]`)?.textContent.trim()) || el.closest('label')?.textContent.trim() || el.getAttribute('placeholder');
        return !name;
      }).length);
    expect(unnamed).toBe(0);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('ask-input'); // first stop is the question box
    await ctx.close();
  });
});
