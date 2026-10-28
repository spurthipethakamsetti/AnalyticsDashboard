import { HELP_GROUPS, HELP_LIMITS, HELP_TOPICS } from '../helpers/askHelp.js';

/** Plain-language guide to what can be asked. Each example runs when clicked. */
export function AskHelp({ onPick }) {
  return (
    <div className="help">
      <p className="hint" style={{ marginTop: 0 }}>
        You don’t need to know the tables. Every question is answered from one dataset: each row is one person watching one title once.
      </p>
      <h3>What it knows</h3>
      <dl>
        {HELP_TOPICS.map((t) => (
          <div key={t.label}>
            <dt>{t.label}</dt>
            <dd>{t.text}</dd>
          </div>
        ))}
      </dl>
      {HELP_GROUPS.map((g) => (
        <section key={g.title}>
          <h3>{g.title}</h3>
          <ul>
            {g.questions.map((q) => (
              <li key={q}><button type="button" className="help-q" onClick={() => onPick(q)}>{q}</button></li>
            ))}
          </ul>
        </section>
      ))}
      <h3>What it can’t answer</h3>
      <ul className="plain">{HELP_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}
