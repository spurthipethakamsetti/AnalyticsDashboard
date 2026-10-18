// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from '../src/App.jsx';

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
  },
  '/api/kpis': { previousComplete: true, kpis: { views: kpi(1_000_000), minutes: kpi(600_000), viewers: kpi(400_000), impressions: kpi(5_000_000), revenue: kpi(80_000) } },
  '/api/timeseries': {
    points: [{ date: '2026-10-16', value: 5 }, { date: '2026-10-17', value: 9 }],
    previous: [{ date: '2026-10-15', value: 4 }, { date: '2026-10-16', value: 6 }],
  },
  // Only the country panel returns countries; the others return their own dimension.
  '/api/breakdown': (qs) => ({
    items: qs.get('by') === 'country'
      ? [{ key: 'US', label: 'United States', value: 600 }, { key: 'IN', label: 'India', value: 400 }]
      : [{ key: 'x', label: `Other ${qs.get('by')}`, value: 1 }],
  }),
  '/api/top-titles': { items: [{ mediaId: 'M1', title: 'Title One', mediaType: 'Clip', views: 10, minutes: 60, viewers: 9, impressions: 3, revenue: 1 }] },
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

describe('App', () => {
  it('loads the filter bounds first, then every widget with the default 28-day range', async () => {
    render(<App />);
    expect(await screen.findByText('1M')).toBeTruthy();
    await screen.findByRole('button', { name: /United States/ });
    await screen.findByText('Title One');
    const kpiUrl = urls().find((u) => u.startsWith('/api/kpis'));
    expect(kpiUrl).toContain('from=2026-09-20');
    expect(kpiUrl).toContain('to=2026-10-17');
    expect(screen.getByText(/Synthetic data · Apr 21 – Oct 17, 2026/)).toBeTruthy();
  });

  it('clicking a bar filters every widget, adds a chip, and updates the URL', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /United States/ }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/kpis') && u.includes('country=US'))).toBe(true));
    expect(urls().some((u) => u.startsWith('/api/top-titles') && u.includes('country=US'))).toBe(true);
    expect(urls().some((u) => u.startsWith('/api/timeseries') && u.includes('country=US'))).toBe(true);
    expect(screen.getByText(/Country: United States/)).toBeTruthy();
    expect(window.location.search).toBe('?country=US');
  });

  it('removing a chip removes the filter', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /United States/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Remove Country filter United States/ }));
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(screen.queryByText(/Country: United States/)).toBeNull();
  });

  it('selecting a KPI tab changes the chart metric and refetches', async () => {
    render(<App />);
    await screen.findByText('1M');
    fireEvent.click(screen.getByRole('tab', { name: /Ad revenue/ }));
    await waitFor(() => expect(urls().some((u) => u.startsWith('/api/timeseries') && u.includes('metric=revenue'))).toBe(true));
    expect(urls().some((u) => u.startsWith('/api/breakdown') && u.includes('metric=revenue'))).toBe(true);
    expect(window.location.search).toBe('?metric=revenue');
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
