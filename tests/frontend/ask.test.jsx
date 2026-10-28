// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AskPanel } from '../../frontend/components/AskPanel.jsx';
import { describeResult, formatCell, prettyColumn } from '../../frontend/helpers/askFormat.js';

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const answer = (over = {}) => ({
  question: 'How many views?',
  sql: 'SELECT COUNT(*) AS views FROM ANALYTICS_DB.PUBLIC.V_STREAM_EVENTS LIMIT 1000',
  columns: ['VIEWS'],
  rows: [[7431668]],
  rowCount: 1,
  truncated: false,
  model: 'm',
  elapsedMs: 1200,
  ...over,
});
const respond = (status, body) => vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: status < 400, status, json: async () => body });

describe('askFormat', () => {
  it('prettifies column names', () => {
    expect(prettyColumn('AD_REVENUE')).toBe('Ad revenue');
    expect(prettyColumn('VIEWS')).toBe('Views');
  });
  it('formats cells by type and column name', () => {
    expect(formatCell('VIEWS', 7431668)).toBe('7,431,668');
    expect(formatCell('AD_REVENUE', 237561.5)).toBe('$237,561.50');
    expect(formatCell('CPM', 17)).toBe('$17.00');
    expect(formatCell('AVG_MINUTES', 37.38698801)).toBe('37.39');
    expect(formatCell('MONTH', '2026-04-01')).toBe('2026-04-01');
    expect(formatCell('X', null)).toBe('—');
    expect(formatCell('PLATFORM', 'Smart TV')).toBe('Smart TV');
  });
  it('picks the presentation from the result shape', () => {
    expect(describeResult({ columns: ['V'], rows: [[5]] }).kind).toBe('value');
    expect(describeResult({ columns: ['A', 'B'], rows: [['x', 1], ['y', 2]] }).kind).toBe('bars');
    expect(describeResult({ columns: ['D', 'B'], rows: [['2026-10-01', 1], ['2026-10-02', 2]] }).kind).toBe('series');
    expect(describeResult({ columns: ['A', 'B', 'C'], rows: [['x', 1, 2]] }).kind).toBe('table');
    expect(describeResult({ columns: ['A', 'B'], rows: [['x', 'not a number'], ['y', 'z']] }).kind).toBe('table');
    expect(describeResult({ columns: ['A', 'B'], rows: [['x', 1]] }).kind).toBe('table'); // a single row is not a ranking
    expect(describeResult({ columns: ['A'], rows: [] }).kind).toBe('empty');
  });
});

describe('AskPanel', () => {
  it('does not submit an empty question', () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    render(<AskPanel />);
    expect(screen.getByRole('button', { name: 'Ask' }).disabled).toBe(true);
    fireEvent.submit(screen.getByRole('textbox'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('posts only the question and shows a single number as a hero figure, never the SQL', async () => {
    const spy = respond(200, answer());
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '  How many views?  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await screen.findByText('7,431,668')).toBeTruthy();
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('/api/ask');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ question: 'How many views?' });
    expect(screen.getByText(/1 row · 1\.2s/)).toBeTruthy();
    expect(screen.queryByText(/SQL/)).toBeNull();
    expect(screen.queryByText(/SELECT/)).toBeNull();
    expect(document.querySelector('pre, code')).toBeNull();
  });

  it('shows ranked results as bars with a table view', async () => {
    respond(200, answer({ columns: ['COUNTRY_NAME', 'AD_REVENUE'], rows: [['United States', 237561.51], ['India', 12000]], rowCount: 2 }));
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'revenue by country' } });
    fireEvent.submit(screen.getByRole('textbox'));
    expect((await screen.findAllByText('$237,561.51')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Table view')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Ad revenue' })).toBeTruthy();
  });

  it('notes when results were truncated', async () => {
    respond(200, answer({ truncated: true, columns: ['A', 'B', 'C'], rows: [['x', 1, 2]], rowCount: 1000 }));
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'everything' } });
    fireEvent.submit(screen.getByRole('textbox'));
    expect(await screen.findByText(/showing the first rows only/)).toBeTruthy();
  });

  it('runs a suggestion in one click', async () => {
    const spy = respond(200, answer());
    render(<AskPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Top 5 series by unique viewers/ }));
    await screen.findByText('7,431,668');
    expect(JSON.parse(spy.mock.calls[0][1].body).question).toBe('Top 5 series by unique viewers');
    expect(screen.getByRole('textbox').value).toBe('Top 5 series by unique viewers');
  });

  it('explains a question the model cannot answer', async () => {
    respond(422, { error: { code: 'CANNOT_ANSWER', message: "I can't answer that from the available data.", requestId: 'req-1' } });
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'weather?' } });
    fireEvent.submit(screen.getByRole('textbox'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('I can’t answer that one.');
    expect(alert.textContent).toContain('req-1');
  });

  it.each([[429, 'RATE_LIMITED', 'Too many questions.'], [503, 'LLM_UNAVAILABLE', 'The language model is currently unavailable.']])('shows the server message for %i', async (status, code, message) => {
    respond(status, { error: { code, message } });
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'views' } });
    fireEvent.submit(screen.getByRole('textbox'));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('disables asking while a question is running, then re-enables', async () => {
    let finish;
    vi.spyOn(globalThis, 'fetch').mockReturnValue(new Promise((res) => { finish = () => res({ ok: true, status: 200, json: async () => answer() }); }));
    render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'views' } });
    fireEvent.submit(screen.getByRole('textbox'));
    const busy = await screen.findByRole('button', { name: 'Thinking…' });
    expect(busy.disabled).toBe(true);
    finish();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Ask' }).disabled).toBe(false));
  });

  it('renders text from the answer as text, never as HTML', async () => {
    respond(200, answer({ question: '<img src=x onerror=alert(1)>', columns: ['A', 'B', 'C'], rows: [['<b>bold</b>', 1, 2]] }));
    const { container } = render(<AskPanel />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'x' } });
    fireEvent.submit(screen.getByRole('textbox'));
    await screen.findByText('<b>bold</b>');
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('td b')).toBeNull();
  });
});
