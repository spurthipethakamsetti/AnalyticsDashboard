// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Panel } from '../../frontend/components/Panel.jsx';
import { KpiTabs } from '../../frontend/components/KpiTabs.jsx';
import { ContentList } from '../../frontend/components/ContentList.jsx';
import { BreakdownPanel } from '../../frontend/components/BreakdownPanel.jsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const ok = (body) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({ ok: true, status: 200, json: async () => body }));

describe('Panel states', () => {
  it('shows a skeleton before the first data', () => {
    render(<Panel title="X" query={{ data: null, error: null, loading: true }}>body</Panel>);
    expect(screen.getByRole('status', { name: /loading x/i })).toBeTruthy();
  });
  it('shows the error, a reference id, and retries', () => {
    const reload = vi.fn();
    render(<Panel title="X" query={{ data: null, loading: false, reload, error: { message: 'boom', requestId: 'abc-123' } }}>body</Panel>);
    expect(screen.getByRole('alert').textContent).toContain('boom');
    expect(screen.getByRole('alert').textContent).toContain('abc-123');
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(reload).toHaveBeenCalled();
  });
  it('shows the empty state with a reset action', () => {
    const onReset = vi.fn();
    render(<Panel title="X" isEmpty onReset={onReset} query={{ data: {}, error: null, loading: false }}>body</Panel>);
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(onReset).toHaveBeenCalled();
    expect(screen.queryByText('body')).toBeNull();
  });
  it('keeps content visible (dimmed) while refetching', () => {
    const { container } = render(<Panel title="X" query={{ data: {}, error: null, loading: true }}>body</Panel>);
    expect(screen.getByText('body')).toBeTruthy();
    expect(container.querySelector('.panel-body.refreshing')).toBeTruthy();
  });
});

describe('KpiTabs', () => {
  const data = {
    previousComplete: true,
    kpis: {
      views: { value: 1_589_201, changePct: 16.75 },
      minutes: { value: 58_350_000, changePct: -4.77 },
      viewers: { value: 428_845, changePct: null },
      revenue: { value: 83_647.48, changePct: 15.7 },
      completion: { value: 72.4, changePct: 1.2 },
    },
  };
  const audience = { previousComplete: true, subscribers: { total: 1000, new: 120, cancelled: 20, net: 100, netChangePct: 25 } };
  const keys = ['views', 'minutes', 'viewers', 'subscribers', 'revenue', 'completion'];
  it('renders a card per metric with values, arrows, and a no-comparison state', () => {
    render(<KpiTabs data={data} audience={audience} keys={keys} metric="views" onSelect={() => {}} />);
    expect(screen.getAllByRole('tab')).toHaveLength(6);
    expect(screen.getByText('1.6M')).toBeTruthy();
    expect(screen.getByText('$83.6K')).toBeTruthy();
    expect(screen.getByText('72%')).toBeTruthy();
    expect(screen.getByText('+100')).toBeTruthy();
    expect(screen.getByText(/16\.8% vs previous/)).toBeTruthy();
    expect(screen.getByText(/4\.8% vs previous/)).toBeTruthy();
    expect(screen.getByText('No comparison')).toBeTruthy();
  });
  it('marks the selected card and reports selection', () => {
    const onSelect = vi.fn();
    render(<KpiTabs data={data} audience={audience} keys={keys} metric="views" onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: /^Views/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /Net subscribers/ }));
    expect(onSelect).toHaveBeenCalledWith('subscribers');
    fireEvent.click(screen.getByRole('tab', { name: /Ad revenue/ }));
    expect(onSelect).toHaveBeenCalledWith('revenue');
  });
  it('shows placeholders before data arrives', () => {
    render(<KpiTabs data={null} audience={null} keys={keys} metric="views" onSelect={() => {}} loading />);
    expect(screen.getAllByText('—')).toHaveLength(6);
  });
});

describe('BreakdownPanel', () => {
  const body = { items: [{ key: 'US', label: 'United States', value: 600 }, { key: 'IN', label: 'India', value: 400 }] };

  it('lists ranked items with shares and toggles the filter key on click', async () => {
    ok(body);
    const onToggle = vi.fn();
    render(<BreakdownPanel title="Country" by="country" filterKey="country" metric="views" params={{ from: 'a', to: 'b' }} selected={['IN']} onToggle={onToggle} enabled />);
    const us = await screen.findByRole('button', { name: /United States/ });
    expect(us.textContent).toContain('60%');
    expect(screen.getByRole('button', { name: /India/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(us);
    expect(onToggle).toHaveBeenCalledWith('US');
  });

  it('ignores its own filter when fetching so other options stay visible', async () => {
    const spy = ok(body);
    render(<BreakdownPanel title="Country" by="country" filterKey="country" metric="views" params={{ from: 'a', to: 'b', country: ['US'], platform: ['Mobile'] }} selected={['US']} onToggle={() => {}} enabled />);
    await screen.findByRole('button', { name: /India/ });
    const url = spy.mock.calls[0][0];
    expect(url).toContain('platform=Mobile');
    expect(url).not.toContain('country=');
  });
});

describe('ContentList', () => {
  const body = { items: [{ mediaId: 'M1', title: 'Title One', mediaType: 'Episode', genre: 'Drama', network: 'N', thumbnail: '/posters/M1.svg', published: '2026-10-01', views: 10, minutes: 120, viewers: 9, impressions: 30, revenue: 4.5, completion: 66 }] };
  const props = { params: { from: 'a', to: 'b' }, sort: 'views', now: '2026-10-10', selected: [], onToggle: () => {}, enabled: true };

  it('renders a poster row and filters to the title on click', async () => {
    ok(body);
    const onToggle = vi.fn();
    render(<ContentList {...props} onToggle={onToggle} />);
    const row = (await screen.findByText('Title One')).closest('button');
    expect(row.textContent).toContain('Drama');
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledWith('Title One');
  });

  it('asks the server for the chosen sort, including newest first', async () => {
    const spy = ok(body);
    const { rerender } = render(<ContentList {...props} sort="revenue" />);
    await screen.findByText('Title One');
    expect(spy.mock.calls.at(-1)[0]).toContain('metric=revenue');
    rerender(<ContentList {...props} sort="latest" />);
    await vi.waitFor(() => expect(spy.mock.calls.at(-1)[0]).toContain('metric=latest'));
  });
});
