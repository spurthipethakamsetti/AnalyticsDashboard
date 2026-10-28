// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AskPanel } from '../../frontend/components/AskPanel.jsx';
import { HELP_GROUPS, HELP_TOPICS } from '../../frontend/helpers/askHelp.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const answer = { question: 'q', sql: 'SELECT 1', columns: ['V'], rows: [[3]], rowCount: 1, truncated: false, model: 'm', elapsedMs: 900 };

describe('Ask help', () => {
  it('opens a guide that explains the data without mentioning tables', () => {
    render(<AskPanel />);
    fireEvent.click(screen.getByRole('button', { name: /What can I ask\?/ }));
    const dialog = screen.getByRole('dialog', { name: 'What can I ask?' });
    expect(dialog.textContent).toContain('You don’t need to know the tables');
    for (const t of HELP_TOPICS) expect(dialog.textContent).toContain(t.label);
    expect(dialog.textContent).toContain('What it can’t answer');
  });

  it('runs an example question when it is clicked, and closes the guide', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => answer });
    render(<AskPanel />);
    fireEvent.click(screen.getByRole('button', { name: /What can I ask\?/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Which country earns the most ad revenue?' }));
    await screen.findByText('3');
    expect(JSON.parse(spy.mock.calls[0][1].body).question).toBe('Which country earns the most ad revenue?');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Escape', () => {
    render(<AskPanel />);
    fireEvent.click(screen.getByRole('button', { name: /What can I ask\?/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('only suggests words that exist in the real schema (no drift from backend/ask/schema.json)', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
    const schema = JSON.parse(readFileSync(join(root, 'backend', 'ask', 'schema.json'), 'utf8'));
    const values = schema.columns.flatMap((c) => c.values ?? []);
    for (const word of ['Mobile', 'Smart TV', 'Desktop', 'Tablet', 'Movie', 'Episode', 'Clip', 'Ad-supported', 'Subscription']) {
      expect(values, word).toContain(word);
      expect(HELP_TOPICS.map((t) => t.text).join(' ')).toContain(word.replace('Ad-supported', 'Ad-supported'));
    }
    expect(HELP_GROUPS.every((g) => g.questions.length >= 3)).toBe(true);
    expect(new Set(HELP_GROUPS.flatMap((g) => g.questions)).size).toBe(HELP_GROUPS.flatMap((g) => g.questions).length);
  });
});
