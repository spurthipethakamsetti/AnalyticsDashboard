// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../../frontend/App.jsx';

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const kpi = (v) => ({ label: 'x', value: v, previous: v / 2, changePct: 100 });
const RESPONSES = {
  '/api/filters': {
    dateBounds: { min: '2026-04-21', max: '2026-10-17' },
    platforms: [{ value: 'Mobile', label: 'Mobile' }],
    countries: [{ value: 'US', label: 'United States' }],
    mediaTypes: [],
    streamingTypes: [],
    accessTypes: [],
    genres: [],
    networks: [],
  },
  '/api/kpis': { previousComplete: true, kpis: { views: kpi(1_000_000), minutes: kpi(600_000), viewers: kpi(400_000), impressions: kpi(5_000_000), revenue: kpi(80_000), completion: kpi(70) } },
  '/api/trending': { items: [{ id: 'SER1', title: 'Show One', kind: 'Series', genre: 'Drama', thumbnail: '/posters/SER1.svg', views: 50 }] },
  '/api/audience': { previousComplete: true, subscribers: { total: 5000, new: 300, cancelled: 100, net: 200, previousNet: 100, growthPct: 4.2, churnPct: 2, netChangePct: 100 } },
  '/api/audience/series': { kind: 'overall', points: [{ date: '2026-10-16', value: 3 }, { date: '2026-10-17', value: -1 }] },
  '/api/audience/titles': { items: [{ id: 'SER1', title: 'Show One', kind: 'Series', genre: 'Drama', thumbnail: '/posters/SER1.svg', newSubscribers: 40 }] },
  '/api/timeseries': {
    points: [{ date: '2026-10-16', value: 5 }, { date: '2026-10-17', value: 9 }],
    previous: [{ date: '2026-10-15', value: 4 }, { date: '2026-10-16', value: 6 }],
  },
  // Each dimension returns its own labelled items, so a test can tell the panels apart.
  '/api/breakdown': (qs) => ({
    items: {
      platform: [{ key: 'Mobile', label: 'Mobile', value: 700 }, { key: 'Web', label: 'Web', value: 300 }],
      country: [{ key: 'US', label: 'United States', value: 600 }, { key: 'IN', label: 'India', value: 400 }],
    }[qs.get('by')] ?? [{ key: 'x', label: `Other ${qs.get('by')}`, value: 1 }],
  }),
  '/api/top-titles': { items: [{ mediaId: 'M1', title: 'Title One', mediaType: 'Clip', genre: 'Drama', network: 'N', thumbnail: '/posters/M1.svg', published: '2026-10-01', views: 10, minutes: 60, viewers: 9, impressions: 3, revenue: 1, completion: 66 }] },
  '/api/search/titles': { items: [] },
  '/api/search/series': { items: [] },
};

let fetchMock;
beforeEach(() => {
  window.history.replaceState(null, '', '/');
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const [path, query = ''] = String(url).split('?');
    const r = RESPONSES[path];
    return { ok: true, status: 200, json: async () => (typeof r === 'function' ? r(new URLSearchParams(query)) : r) };
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

describe('App: Overview', () => {
  it('loads the filter bounds first, then the simple overview with the default 28-day range', async () => {
    render(<App />);
    expect(await screen.findByText('1M')).toBeTruthy();
    await screen.findByRole('button', { name: /Mobile/ });
    await screen.findByText('Show One'); // the poster rail
    const kpiUrl = urls().find((u) => u.startsWith('/api/kpis'));
    expect(kpiUrl).toContain('from=2026-09-20');
    expect(kpiUrl).toContain('to=2026-10-17');
    expect(screen.getByText(/Data: Apr 21 – Oct 17, 2026/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'All content' })).toBeTruthy();
    expect(urls().some((u) => u.startsWith('/api/audience') && u.includes('from=2026-09-20'))).toBe(true);
  });

  it('shows a card per metric including net subscribers, no extra filters, no SQL and no "synthetic" label', async () => {
    render(<App />);
    await screen.findByText('1M');
    const names = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(names.some((n) => /Net subscribers/.test(n))).toBe(true);
    expect(names.some((n) => /Ad revenue/.test(n))).toBe(true);
    expect(names.some((n) => /Completion/.test(n))).toBe(true);
    expect(screen.queryByRole('button', { name: /^Country/ })).toBeNull();
    expect(screen.queryByText(/synthetic/i)).toBeNull();
    expect(screen.queryByText(/SQL/)).toBeNull();
  });

  it('keeps the assistant closed until its button is pressed', async () => {
    render(<App />);
    await screen.findByText('1M');
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Ask/ }));
    expect(await screen.findByRole('textbox')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Ask assistant' }).hidden).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Close assistant' }));
    expect(document.querySelector('.drawer').hidden).toBe(true);
  });

  it('clicking a platform filters every widget, adds a chip, and updates the URL', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Mobile/ }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/kpis') && u.includes('platform=Mobile'))).toBe(true));
    expect(urls().some((u) => u.startsWith('/api/trending') && u.includes('platform=Mobile'))).toBe(true);
    expect(urls().some((u) => u.startsWith('/api/timeseries') && u.includes('platform=Mobile'))).toBe(true);
    expect(screen.getByText(/Platform: Mobile/)).toBeTruthy();
    expect(window.location.search).toBe('?platform=Mobile');
  });

  it('removing a chip removes the filter', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Mobile/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Remove Platform filter Mobile/ }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.queryByText(/Platform: Mobile/)).toBeNull();
  });

  it('selecting a KPI tab changes the chart metric and refetches', async () => {
    render(<App />);
    await screen.findByText('1M');
    fireEvent.click(screen.getByRole('tab', { name: /Watch time/ }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/timeseries') && u.includes('metric=minutes'))).toBe(true));
    expect(urls().some((u) => u.startsWith('/api/breakdown') && u.includes('metric=minutes'))).toBe(true);
    expect(window.location.search).toBe('?metric=minutes');
  });

  it('restores a shared view from the URL', async () => {
    window.history.replaceState(null, '', '/?platform=Mobile&metric=minutes&range=7');
    render(<App />);
    await screen.findByText(/Platform: Mobile/);
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/kpis') && u.includes('from=2026-10-11') && u.includes('platform=Mobile'))).toBe(true));
    expect(screen.getByRole('tab', { name: /Watch time/ }).getAttribute('aria-selected')).toBe('true');
  });

  it('shows a full-page error with retry when the API is unreachable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<App />);
    expect((await screen.findByRole('alert')).textContent).toContain('Cannot reach the server');
    expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
  });
});

describe('App: tabs', () => {
  it('switches sections, keeps the tab in the URL, and shows each section\'s own content', async () => {
    render(<App />);
    await screen.findByText('1M');
    fireEvent.click(screen.getByRole('tab', { name: 'Audience' }));
    expect(await screen.findByRole('button', { name: /United States/ })).toBeTruthy();
    expect(window.location.search).toBe('?tab=audience');
    expect(await screen.findByText('5,000')).toBeTruthy(); // subscribers total
    expect(await screen.findByText(/2\.0% churn/)).toBeTruthy();
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/audience/series') && u.includes('kind=overall'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/audience/series') && u.includes('kind=new'))).toBe(true));
    expect(window.location.search).toContain('growth=new');

    fireEvent.click(screen.getByRole('tab', { name: 'Content' }));
    expect(await screen.findByText('Title One')).toBeTruthy();
  });

  it('Overview opens with a "What changed" strip of the biggest moves, and hides it when nothing can be compared', async () => {
    render(<App />);
    const strip = await screen.findByLabelText('What changed');
    const lines = strip.querySelectorAll('li');
    expect(lines.length).toBe(3);
    expect(strip.textContent).toContain('Views up 100% to 1M'); // every mocked KPI doubled; ties keep card order
    cleanup();

    const saved = [RESPONSES['/api/kpis'], RESPONSES['/api/audience']];
    try {
      // A small decline must still be shown, even though three bigger gains would fill the strip.
      RESPONSES['/api/audience'] = { ...saved[1], subscribers: { ...saved[1].subscribers, netChangePct: -3 } };
      render(<App />);
      expect((await screen.findByLabelText('What changed')).textContent).toContain('Net subscribers down 3.0%');
      cleanup();
      RESPONSES['/api/kpis'] = { previousComplete: false, kpis: Object.fromEntries(Object.entries(saved[0].kpis).map(([k, v]) => [k, { ...v, changePct: null }])) };
      RESPONSES['/api/audience'] = { ...saved[1], previousComplete: false, subscribers: { ...saved[1].subscribers, netChangePct: null } };
      render(<App />);
      await screen.findByText('1M');
      expect(screen.queryByLabelText('What changed')).toBeNull();
    } finally {
      [RESPONSES['/api/kpis'], RESPONSES['/api/audience']] = saved;
    }
  });

  it('has a Revenue tab for owners: top earning titles, revenue per viewer, and an ad-revenue-only note', async () => {
    render(<App />);
    await screen.findByText('1M');
    fireEvent.click(screen.getByRole('tab', { name: 'Revenue' }));
    expect(window.location.search).toBe('?tab=revenue');
    expect(await screen.findByText('Top earning titles')).toBeTruthy();
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/trending') && u.includes('metric=revenue'))).toBe(true));
    const card = await screen.findByRole('tab', { name: /Revenue per viewer/ });
    expect(card.textContent).toContain('$0.20'); // 80,000 revenue / 400,000 viewers
    expect(screen.getByText(/ad revenue only/i)).toBeTruthy();
    fireEvent.click(card); // the chart falls back to ad revenue, which the API can aggregate
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/timeseries') && u.includes('metric=revenue'))).toBe(true));
    expect(urls().some((u) => u.includes('revenuePerViewer'))).toBe(false);
  });

  it('opens on the tab named in the URL', async () => {
    window.history.replaceState(null, '', '/?tab=content');
    render(<App />);
    expect(await screen.findByText('Title One')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Content' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Latest' })).toBeTruthy(); // sort pills
    expect(await screen.findByLabelText('Top performers')).toBeTruthy(); // poster rail above the list
    fireEvent.click(screen.getByRole('button', { name: 'Revenue' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/trending') && u.includes('metric=revenue'))).toBe(true)); // the rail follows the sort
    fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
    await waitFor(() => expect(urls().filter((u) => u.startsWith('/api/trending') && u.includes('metric=views')).length).toBeGreaterThan(0)); // "latest" has no ranking, so the rail shows views
    fireEvent.click(screen.getByRole('button', { name: 'Latest' }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/top-titles') && u.includes('metric=latest'))).toBe(true));
  });
});

describe('App: Advanced mode', () => {
  it('"See more" opens the report for that breakdown; Back returns to the tab', async () => {
    render(<App />);
    await screen.findByText('1M');
    fireEvent.click(screen.getAllByRole('button', { name: 'See more' })[0]);
    expect(await screen.findByRole('heading', { name: 'Advanced mode' })).toBeTruthy();
    expect(window.location.search).toBe('?adv=platform');
    expect(await screen.findByRole('checkbox', { name: 'Filter to Mobile' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: /Breakdown/ }).value).toBe('platform');
    // one request per selected metric, none for the unselected ones
    expect(urls().some((u) => u.startsWith('/api/breakdown') && u.includes('by=platform') && u.includes('metric=viewers') && u.includes('limit=50'))).toBe(true);
    expect(urls().some((u) => u.startsWith('/api/breakdown') && u.includes('limit=50') && u.includes('metric=revenue'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: '← Back' }));
    expect(await screen.findByRole('tab', { name: 'Overview' })).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('adding a metric adds its column; ticking a row filters the whole dashboard', async () => {
    window.history.replaceState(null, '', '/?adv=platform');
    render(<App />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ad revenue' }));
    expect(await screen.findByRole('button', { name: /Ad revenue/ })).toBeTruthy();
    await waitFor(() => expect(urls().some((u) => u.includes('limit=50') && u.includes('metric=revenue'))).toBe(true));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Filter to Mobile' }));
    expect(window.location.search).toContain('platform=Mobile');
  });

  it('the title breakdown uses the top-titles report and can download a CSV', async () => {
    window.history.replaceState(null, '', '/?adv=title');
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<App />);
    await screen.findByText('Title One');
    expect(urls().some((u) => u.startsWith('/api/top-titles') && u.includes('limit=50'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
    expect(click).toHaveBeenCalled();
    const blob = URL.createObjectURL.mock.calls[0][0];
    expect(await blob.text()).toContain('"Title One",10,1,9');
  });
});
