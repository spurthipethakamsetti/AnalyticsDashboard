import { useEffect, useState } from 'react';

// Question -> the tab that answers it. Keep in step with the tab ids in helpers/filters.js.
const QUESTIONS = [
  { q: 'What changed since the previous period, and what got worse?', tab: 'overview', where: 'Overview' },
  { q: 'Which titles are drawing viewers right now?', tab: 'overview', where: 'Overview' },
  { q: 'Which titles and genres hold attention to the end?', tab: 'content', where: 'Content' },
  { q: 'Are we gaining or losing subscribers, and what did new subscribers watch first?', tab: 'audience', where: 'Audience' },
  { q: 'Where does ad revenue come from, and what is each viewer worth?', tab: 'revenue', where: 'Revenue' },
];

/**
 * "About" side panel: the problem the dashboard solves, who it is for, and which tab answers which question.
 * Same side-drawer look as the Ask assistant; closed by default, Escape closes it.
 */
export function AboutPanel({ onGoTab }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const go = (tab) => {
    onGoTab(tab);
    setOpen(false);
  };

  return (
    <>
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(true)}>About</button>
      <aside className="drawer" role="dialog" aria-label="About this dashboard" hidden={!open}>
        <header>
          <h2>About this dashboard</h2>
          <button type="button" className="btn icon-btn" aria-label="Close about" onClick={() => setOpen(false)}>×</button>
        </header>
        <div className="help">
          <h3>The problem</h3>
          <p className="about-text">
            Streaming owners and managers hear about a viewing drop, a failing title or a spike in cancellations late: in a weekly spreadsheet,
            or after an analyst request. By then the audience has already left. And anyone who can’t write SQL has to wait for someone who can.
          </p>
          <h3>What this does about it</h3>
          <p className="about-text">
            One live, shareable view that opens on what changed, with the worst decline always shown, plus plain-English questions answered
            straight from the data. Every view has its own link.
          </p>
          <h3>Questions it answers</h3>
          <ul>
            {QUESTIONS.map((x) => (
              <li key={x.q}>
                <button type="button" className="help-q" onClick={() => go(x.tab)}>{x.q} <span className="about-where">→ {x.where}</span></button>
              </li>
            ))}
            <li className="about-text" style={{ padding: '5px 8px' }}>Anything else: use <strong>✦ Ask</strong> (bottom right) and type the question.</li>
          </ul>
          <h3>How it is built</h3>
          <ul className="plain">
            <li>React front end, Express API, Redis cache, Snowflake for the data.</li>
            <li>The database user can only read one curated view. Questions typed in Ask become SQL that is checked before it runs.</li>
          </ul>
          <h3>About the data</h3>
          <p className="about-text">This is a demo with simulated streaming data (invented titles and 60,000 invented subscribers), not a real company’s numbers.</p>
        </div>
      </aside>
    </>
  );
}
