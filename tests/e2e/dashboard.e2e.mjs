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
const openAsk = async (page) => {
  if (!(await page.locator('.drawer').isVisible())) await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await page.locator('#ask-input').waitFor();
};
const ask = async (page, question) => {
  await openAsk(page);
  await page.fill('#ask-input', question);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.answer, [aria-label="Ask a question"] [role=alert]', { timeout: 20_000 });
};

describe('dashboard', () => {
  it('loads with all widgets, no console errors and no failed requests', async () => {
    const { page, ctx, problems } = await open();
    expect(await page.locator('.kpi').count()).toBe(6); // views, watch time, viewers, net subscribers, ad revenue, completion
    expect(await tile(page, /^Views/).textContent()).toContain('1.6M');
    expect(await tile(page, /^Views/).textContent()).toContain('16.9% vs previous');
    expect(await tile(page, /Net subscribers/).textContent()).toContain('+2,100');
    expect(await page.locator('.recharts-line-curve').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('section[aria-label="Where viewers watch"] .bar-row').count()).toBeGreaterThanOrEqual(3);
    expect(await page.locator('section[aria-label="Views by content type"] .type-row').count()).toBe(3);
    expect(await page.getByRole('heading', { name: 'All content' }).count()).toBe(1);
    expect(await page.locator('.drawer').isVisible()).toBe(false); // the assistant is closed until asked for
    expect(await page.getByText(/synthetic/i).count()).toBe(0);
    expect(await page.locator('section[aria-label="What changed"] li').count()).toBe(3); // the strip: three biggest moves
    expect(await page.locator('section[aria-label="What changed"] li').first().textContent()).toContain('Net subscribers up 40'); // 2,100 vs 1,500
    expect(await page.locator('section[aria-label="Trending now"] .rail-card').count()).toBe(4); // poster rail
    expect(await page.locator('section[aria-label="Trending now"] .poster').count()).toBe(4);
    expect(await page.title()).toBe('Media Analytics');
    expect(await page.getByRole('heading', { name: 'Media Analytics', level: 1 }).count()).toBe(1); // header matches the tab title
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
    await page.getByRole('tab', { name: 'Audience' }).click();
    await settle(page);
    await page.locator('section[aria-label="Country"] .bar-row', { hasText: 'United States' }).click();
    await settle(page);
    expect(page.url()).toContain('country=US');
    await page.getByText('Country: United States').waitFor();
    expect(await page.locator('section[aria-label="Country"] .bar-row').count()).toBe(4); // own filter excluded
    expect(await page.locator('section[aria-label="Country"] .bar-row[aria-pressed="true"]').count()).toBe(1);
    await page.getByRole('tab', { name: 'Overview' }).click(); // the filter follows you to every tab
    await settle(page);
    expect(await tile(page, /^Views/).textContent()).toContain('794.6K');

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

  it('lists content as poster rows, sorts them, and drills into a title by mouse and by keyboard', async () => {
    const { page, ctx } = await open('/?tab=content');
    await page.locator('.content-row').first().waitFor();
    expect(await page.locator('.content-row').count()).toBe(5);
    expect(await page.locator('.content-row .poster').count()).toBe(5);
    const req = page.waitForRequest((r) => /\/api\/top-titles/.test(r.url()) && r.url().includes('metric=latest'));
    await page.getByRole('button', { name: 'Latest', exact: true }).click();
    await req;
    await settle(page);
    expect(page.url()).toContain('metric=latest');
    await page.locator('.content-row', { hasText: 'The Last Signal S1E1' }).click();
    await page.getByText('Title: The Last Signal S1E1').waitFor();
    expect(page.url()).toContain('title=The+Last+Signal+S1E1');
    await settle(page);
    await page.getByRole('button', { name: 'Clear all' }).click();
    await settle(page);
    await page.locator('.content-row', { hasText: 'Midnight Run' }).focus();
    await page.keyboard.press('Enter');
    await page.getByText('Title: Midnight Run').waitFor();
    await ctx.close();
  });

  it('filters to a show from the trending poster rail', async () => {
    const { page, ctx } = await open();
    await page.locator('section[aria-label="Trending now"] .rail-card', { hasText: 'The Last Signal' }).click();
    await page.getByText('Series: The Last Signal').waitFor();
    expect(page.url()).toContain('series=The+Last+Signal');
    await settle(page);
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

  it('searches titles in the full filter set (Advanced mode) and applies one', async () => {
    const { page, ctx } = await open('/?adv=platform');
    await page.getByRole('button', { name: /^Title/ }).click();
    await page.getByLabel('Search Title').fill('Paper');
    await page.getByRole('button', { name: 'Paper Kingdoms' }).click();
    await page.getByText('Title: Paper Kingdoms').waitFor();
    await ctx.close();
  });

  it('shows the table view of the chart for accessibility', async () => {
    const { page, ctx } = await open();
    await page.locator('section[aria-label="Views"] summary').click();
    expect(await page.locator('section[aria-label="Views"] details tbody tr').count()).toBe(28);
    await ctx.close();
  });
});

describe('tabs and Advanced mode', () => {
  it('switches sections and keeps them in the URL', async () => {
    const { page, ctx, problems } = await open();
    for (const [name, probe] of [['Content', 'section[aria-label="Genre"]'], ['Audience', 'section[aria-label="Country"]'], ['Revenue', 'section[aria-label="Network"]']]) {
      await page.getByRole('tab', { name, exact: true }).click();
      await settle(page);
      await page.locator(probe).waitFor();
      expect(page.url()).toContain(`tab=${name.toLowerCase()}`);
    }
    expect(await page.getByRole('tab', { name: 'Revenue per viewer' }).count()).toBe(1); // owner card on the Revenue tab
    await page.getByRole('tab', { name: 'Content', exact: true }).click();
    await settle(page);
    expect(await page.locator('section[aria-label="Top performers"] .rail-card').count()).toBe(4); // poster rail above the list
    expect(problems).toEqual([]);
    await ctx.close();
  });

  it('Audience shows subscribers, a growth chart you can switch, and the posters new subscribers watched first', async () => {
    const { page, ctx, problems } = await open('/?tab=audience');
    expect(await page.locator('.aud-total').textContent()).toBe('55,908');
    expect(await page.locator('.aud-summary .delta').textContent()).toContain('5.9%');
    expect(await page.locator('section[aria-label="Subscriber growth over time"] .recharts-line-curve').count()).toBeGreaterThanOrEqual(1);
    expect(await page.locator('section[aria-label="Top titles by new subscribers"] .rail-card').count()).toBe(4);
    const req = page.waitForRequest((r) => /\/api\/audience\/series/.test(r.url()) && r.url().includes('kind=cancelled'));
    await page.getByRole('button', { name: 'Cancelled', exact: true }).click();
    await req;
    await settle(page);
    expect(page.url()).toContain('growth=cancelled');
    expect(problems).toEqual([]);
    await ctx.close();
  });

  it('the Net subscribers card swaps the Overview chart for the growth chart', async () => {
    const { page, ctx } = await open();
    await tile(page, /Net subscribers/).click();
    await settle(page);
    await page.locator('section[aria-label="Net subscribers"]').waitFor();
    expect(page.url()).toContain('metric=subscribers');
    await ctx.close();
  });

  it('"See more" opens a full report with chart and table, which filters, sorts and downloads', async () => {
    const { page, ctx, problems } = await open();
    await page.locator('section[aria-label="Where viewers watch"]').getByRole('button', { name: 'See more' }).click();
    await settle(page);
    await page.getByRole('heading', { name: 'Advanced mode' }).waitFor();
    expect(page.url()).toContain('adv=platform');
    expect(await page.locator('.recharts-bar-rectangle').count()).toBeGreaterThanOrEqual(2);
    expect(await page.locator('.adv tbody tr').count()).toBeGreaterThanOrEqual(3); // total row + platforms
    await page.getByRole('checkbox', { name: 'Ad revenue' }).check();
    await settle(page);
    await page.getByRole('columnheader', { name: /Ad revenue/ }).waitFor();
    await page.getByLabel('Breakdown').selectOption('country');
    await settle(page);
    expect(page.url()).toContain('adv=country');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download CSV' }).click();
    expect((await download).suggestedFilename()).toBe('country-report.csv');
    await page.locator('.adv tbody tr').nth(1).getByRole('checkbox').check();
    await page.getByText(/^Country: /).waitFor();
    await page.getByRole('button', { name: '← Back' }).click();
    await settle(page);
    expect(await page.locator('.kpi').count()).toBe(6);
    expect(page.url()).not.toContain('adv=');
    expect(page.url()).toContain('country='); // the filter picked in Advanced mode carries over
    expect(problems).toEqual([]);
    await ctx.close();
  });
});

describe('ask a question', () => {
  it('answers with a figure and never shows the SQL', async () => {
    const before = stack.state.nlCalls.length;
    const { page, ctx, problems } = await open();
    await ask(page, 'How many views did we get in total?');
    expect(await page.locator('.hero-value').textContent()).toBe('7,431,668');
    expect(await page.locator('pre, code').count()).toBe(0);
    expect(await page.getByText(/SQL|V_STREAM_EVENTS/).count()).toBe(0);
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
    await openAsk(page);
    await page.getByRole('button', { name: /What can I ask\?/ }).click();
    const dialog = page.getByRole('dialog', { name: 'What can I ask?' });
    expect(await dialog.textContent()).toContain('You don’t need to know the tables');
    await dialog.getByRole('button', { name: 'Daily views for the last 14 days.' }).click();
    await page.waitForSelector('.answer');
    expect(await page.locator('.answer h2').textContent()).toBe('Daily views for the last 14 days.');
    expect(await page.getByRole('dialog', { name: 'What can I ask?' }).count()).toBe(0);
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
    expect(await page.locator('.kpi').count()).toBe(6);
    await ctx.close();
  });

  it('shows a per-panel error with a retry when one endpoint fails', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.route('**/api/top-titles*', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { code: 'DB_QUERY_ERROR', message: 'The database query failed.', requestId: 'abc-123' } }) }));
    await page.goto(`${stack.url}/?tab=content`, { waitUntil: 'networkidle' });
    const panel = page.locator('section[aria-label="Content"]');
    await panel.getByText('Couldn’t load this data.').waitFor();
    expect(await panel.textContent()).toContain('abc-123');
    expect(await page.locator('section[aria-label="Genre"] .bar-row').count()).toBeGreaterThanOrEqual(2); // the rest of the page still works
    await page.unroute('**/api/top-titles*');
    await panel.getByRole('button', { name: 'Try again' }).click();
    await panel.locator('.content-row').first().waitFor();
    await ctx.close();
  });

  it('fits a phone screen without horizontal page scroll', async () => {
    const { page, ctx } = await open('/', { viewport: { width: 390, height: 844 } });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await openAsk(page);
    await page.getByRole('button', { name: /What can I ask\?/ }).click();
    const box = await page.getByRole('dialog', { name: 'What can I ask?' }).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(15); // keeps the page's 16px gutter
    expect(box.x + box.width).toBeLessThanOrEqual(390 - 15);
    await ctx.close();
  });

  const brightness = (page) => page.evaluate(() => {
    const [r, g, b] = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number);
    return (r + g + b) / 3;
  });
  it('is dark by default, switches to light, and remembers the choice', async () => {
    const { page, ctx } = await open('/', { colorScheme: 'light' }); // dark regardless of the OS setting
    expect(await brightness(page)).toBeLessThan(40);
    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    expect(await brightness(page)).toBeGreaterThan(200);
    await page.reload({ waitUntil: 'networkidle' });
    expect(await brightness(page)).toBeGreaterThan(200);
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
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Switch to light theme'); // the assistant stays out of the way until opened
    await ctx.close();
  });
});
