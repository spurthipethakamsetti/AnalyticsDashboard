import { METRICS, formatCompact, formatDelta, formatFull } from '../helpers/format.js';

function Delta({ pct, complete }) {
  if (pct === null || pct === undefined) {
    return (
      <span className="delta" title={complete ? 'No activity in the previous period' : 'The previous period is not fully covered by the data'}>
        No comparison
      </span>
    );
  }
  const up = pct >= 0;
  return (
    <span className={`delta ${up ? 'up' : 'down'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
      <span className="sr-only">{up ? 'Up' : 'Down'}</span>
      {formatDelta(pct)} vs previous period
    </span>
  );
}

/** The five KPIs. Each tile is also a tab: selecting one switches the main chart's metric. */
export function KpiTabs({ data, metric, onSelect, loading, keys }) {
  const shown = keys ? METRICS.filter((m) => keys.includes(m.key)) : METRICS;
  return (
    <div className="kpis" role="tablist" aria-label="Metrics" aria-busy={loading} style={{ '--cols': shown.length }}>
      {shown.map((m) => {
        const k = data?.kpis?.[m.key];
        return (
          <button
            key={m.key}
            type="button"
            role="tab"
            id={`kpi-${m.key}`}
            className="kpi"
            aria-selected={metric === m.key}
            onClick={() => onSelect(m.key)}
            style={loading && data ? { opacity: 0.6 } : undefined}
          >
            <span className="label">{m.label}</span>
            <span className="value" title={k ? formatFull(m.key, k.value) : undefined}>{k ? formatCompact(m.key, k.value) : '—'}</span>
            {k ? <Delta pct={k.changePct} complete={data.previousComplete} /> : <span className="delta">&nbsp;</span>}
          </button>
        );
      })}
    </div>
  );
}
