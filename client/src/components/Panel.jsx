/**
 * Card with a title and the four states every widget needs:
 * first load (skeleton), error (message + retry), empty (reset filters), ready.
 * During a refetch the previous content stays at reduced opacity (no layout jump).
 */
export function Panel({ title, hint, actions, query, isEmpty, onReset, children, className = '' }) {
  const { data, error, loading, reload } = query;
  let body;
  if (error) {
    body = (
      <div className="state" role="alert">
        <div>
          <strong>Couldn’t load this data.</strong>
          <div>{error.message}</div>
          {error.requestId && <small className="hint">Reference: {error.requestId}</small>}
        </div>
        <button type="button" className="btn" onClick={reload}>Try again</button>
      </div>
    );
  } else if (!data) {
    body = <div className="skeleton" role="status" aria-label={`Loading ${title}`} />;
  } else if (isEmpty) {
    body = (
      <div className="state">
        <div>No data matches these filters.</div>
        {onReset && <button type="button" className="btn" onClick={onReset}>Clear filters</button>}
      </div>
    );
  } else {
    body = <div className={`panel-body${loading ? ' refreshing' : ''}`} aria-busy={loading}>{children}</div>;
  }

  return (
    <section className={`panel ${className}`} aria-label={title}>
      <header>
        <div>
          <h2>{title}</h2>
          {hint && <div className="hint">{hint}</div>}
        </div>
        {actions}
      </header>
      {body}
    </section>
  );
}
