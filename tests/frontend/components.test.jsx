// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Panel } from '../../frontend/components/Panel.jsx';
import { KpiTabs } from '../../frontend/components/KpiTabs.jsx';
import { TopContentTable } from '../../frontend/components/TopContentTable.jsx';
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
      impressions: { value: 5_507_345, changePct: 15.6 },
      revenue: { value: 83_647.48, changePct: 15.7 },
    },
  };
  it('renders values, arrows, and a no-comparison state', () => {
    render(<KpiTabs data={data} metric="views" onSelect={() => {}} />);
    expect(screen.getByText('1.6M')).toBeTruthy();
    expect(screen.getByText('$83.6K')).toBeTruthy();
    expect(screen.getByText(/16\.8% vs previous period/)).toBeTruthy();
    expect(screen.getByText(/4\.8% vs previous period/)).toBeTruthy();
    expect(screen.getByText('No comparison')).toBeTruthy();
  });
  it('marks the selected tab and reports selection', () => {
    const onSelect = vi.fn();
    render(<KpiTabs data={data} metric="views" onSelect={onSelect} />);
    expect(screen.getByRole('tab', { name: /^Views/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /Ad revenue/ }));
    expect(onSelect).toHaveBeenCalledWith('revenue');
  });
  it('shows placeholders before data arrives', () => {
    render(<KpiTabs data={null} metric="views" onSelect={() => {}} loading />);
    expect(screen.getAllByText('—')).toHaveLength(5);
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

describe('TopContentTable', () => {
  const body = { items: [{ mediaId: 'M1', title: 'Title One', mediaType: 'Episode', views: 10, minutes: 120, viewers: 9, impressions: 30, revenue: 4.5 }] };

  it('renders rows and filters to a title on click or Enter', async () => {
    ok(body);
    const onToggle = vi.fn();
    render(<TopContentTable params={{ from: 'a', to: 'b' }} metric="views" selected={[]} onToggle={onToggle} enabled />);
    const row = (await screen.findByText('Title One')).closest('tr');
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onToggle).toHaveBeenCalledTimes(2);
    expect(onToggle).toHaveBeenCalledWith('Title One');
  });

  it('sorts server-side when a column header is clicked', async () => {
    const spy = ok(body);
    render(<TopContentTable params={{ from: 'a', to: 'b' }} metric="views" selected={[]} onToggle={() => {}} enabled />);
    await screen.findByText('Title One');
    fireEvent.click(screen.getByRole('button', { name: /Ad revenue/ }));
    await screen.findByText('Title One');
    expect(spy.mock.calls.at(-1)[0]).toContain('metric=revenue');
  });
});
