import { useEffect, useState } from 'react';
import { AskPanel } from './AskPanel.jsx';

/**
 * The assistant lives behind a floating button and opens as a side drawer, closed by default.
 * Once opened it stays mounted (just hidden) so the conversation survives closing the drawer.
 */
export function AskDrawer() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    document.getElementById('ask-input')?.focus();
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {!open && (
        <button type="button" className="fab" onClick={() => { setUsed(true); setOpen(true); }}>
          <span aria-hidden="true">✦</span> Ask
        </button>
      )}
      <aside className="drawer" role="dialog" aria-label="Ask assistant" hidden={!open}>
        <header>
          <h2>Ask about your data</h2>
          <button type="button" className="btn icon-btn" aria-label="Close assistant" onClick={() => setOpen(false)}>×</button>
        </header>
        {(used || open) && <AskPanel />}
      </aside>
    </>
  );
}
