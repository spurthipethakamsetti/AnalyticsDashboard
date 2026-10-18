import { useEffect, useRef, useState } from 'react';
import { postJson } from '../api/client.js';
import { ResultView } from './ResultView.jsx';
import { Popover } from './Popover.jsx';
import { AskHelp } from './AskHelp.jsx';

const SUGGESTIONS = [
  'Which 3 countries earn the most ad revenue?',
  'Daily views for the last 14 days',
  'Average watch time per view by platform',
  'Top 5 series by unique viewers',
];
const MAX_LENGTH = 500;

/** Search-bar style question box. The model's SQL is validated and run server-side; the SQL is shown for transparency. */
export function AskPanel() {
  const [question, setQuestion] = useState('');
  const [state, setState] = useState({ status: 'idle', result: null, error: null });
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function submit(text) {
    const q = text.trim();
    if (!q || state.status === 'loading') return;
    controller.current?.abort();
    controller.current = new AbortController();
    setState({ status: 'loading', result: null, error: null });
    try {
      const result = await postJson('/api/ask', { question: q }, controller.current.signal);
      setState({ status: 'done', result, error: null });
    } catch (error) {
      if (error.name !== 'AbortError') setState({ status: 'error', result: null, error });
    }
  }

  const { status, result, error } = state;
  return (
    <section className="panel ask" aria-label="Ask a question">
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit(question);
        }}
      >
        <label className="sr-only" htmlFor="ask-input">Ask a question about your data</label>
        <input
          id="ask-input"
          className="ask-input"
          type="text"
          value={question}
          maxLength={MAX_LENGTH}
          placeholder="Ask a question about your data, e.g. “Which platform earns the most revenue?”"
          onChange={(e) => setQuestion(e.target.value)}
          autoComplete="off"
        />
        <button type="submit" className="btn primary" disabled={!question.trim() || status === 'loading'}>
          {status === 'loading' ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      <div className="suggestions" aria-label="Example questions">
        <Popover label="What can I ask?" ariaLabel="What can I ask?" panelClassName="wide">
          {(close) => <AskHelp onPick={(q) => { close(); setQuestion(q); submit(q); }} />}
        </Popover>
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="chip-btn" disabled={status === 'loading'} onClick={() => { setQuestion(s); submit(s); }}>{s}</button>
        ))}
      </div>
      <p className="hint">Answers cover all data and ignore the filters below. Questions are turned into a read-only query that is checked before it runs.</p>

      <div aria-live="polite">
        {status === 'loading' && <div className="skeleton" role="status" aria-label="Working on your question" />}
        {status === 'error' && (
          <div className="state" role="alert">
            <div>
              <strong>{error.code === 'CANNOT_ANSWER' ? 'I can’t answer that one.' : 'That didn’t work.'}</strong>
              <div>{error.message}</div>
              {error.requestId && <small className="hint">Reference: {error.requestId}</small>}
            </div>
          </div>
        )}
        {status === 'done' && result && (
          <div className="answer">
            <header>
              <h2>{result.question}</h2>
              <span className="hint">
                {result.rowCount} {result.rowCount === 1 ? 'row' : 'rows'} · {(result.elapsedMs / 1000).toFixed(1)}s
                {result.truncated && ' · showing the first rows only'}
              </span>
            </header>
            <ResultView result={result} />
            <details className="data-table">
              <summary>Show the SQL that ran</summary>
              <pre className="sql"><code>{result.sql}</code></pre>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}
