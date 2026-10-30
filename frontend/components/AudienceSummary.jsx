import { formatDelta, formatFull, formatSigned } from '../helpers/format.js';

/** "Subscribers 55,908 +5.9%": the audience size at the end of the range and its growth over the range. */
export function AudienceSummary({ query }) {
  const s = query.data?.subscribers;
  const pct = s?.growthPct;
  const up = (pct ?? 0) >= 0;
  return (
    <section className="aud-summary" aria-label="Subscribers" aria-busy={query.loading}>
      <h2>Subscribers</h2>
      <div className="aud-total">{s ? formatFull('views', s.total) : '—'}</div>
      {s && pct !== null && (
        <div className={`delta ${up ? 'up' : 'down'}`}>
          <span aria-hidden="true">{up ? '▲' : '▼'}</span>
          <span className="sr-only">{up ? 'Up' : 'Down'}</span>
          {formatDelta(pct)} over this period
        </div>
      )}
      {s && <div className="hint">{formatSigned(s.new)} new · {formatSigned(-s.cancelled)} cancelled{s.churnPct !== null && s.churnPct !== undefined && ` · ${s.churnPct.toFixed(1)}% churn`}</div>}
      {query.error && <div className="hint" role="alert">{query.error.message} <button type="button" className="btn" onClick={query.reload}>Try again</button></div>}
    </section>
  );
}
