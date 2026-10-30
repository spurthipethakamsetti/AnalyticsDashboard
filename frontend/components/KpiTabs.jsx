import { METRICS, formatCompact, formatDelta, formatFull, formatRange, formatSigned } from '../helpers/format.js';
import { KPI_LABELS } from '../helpers/dims.js';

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
      {formatDelta(pct)} vs previous
    </span>
  );
}

/** One card per metric. Each card is also a tab: selecting one switches the chart below it. */
function card(key, data, audience) {
  if (key === 'subscribers') {
    const s = audience?.subscribers;
    return { value: s ? formatSigned(s.net) : '—', full: s ? `${formatFull('views', s.new)} new, ${formatFull('views', s.cancelled)} cancelled` : undefined, pct: s?.netChangePct, complete: audience?.previousComplete, ready: Boolean(s) };
  }
  if (key === 'revenuePerViewer') {
    // Derived from the revenue and viewers KPIs, so it needs no API of its own.
    const rev = data?.kpis?.revenue;
    const viewers = data?.kpis?.viewers;
    const ready = Boolean(rev && viewers && viewers.value > 0);
    const value = ready ? rev.value / viewers.value : 0;
    const previous = ready && viewers.previous > 0 ? rev.previous / viewers.previous : 0;
    return {
      value: ready ? formatCompact('revenue', value) : '—',
      full: ready ? `${formatFull('revenue', rev.value)} ad revenue across ${formatFull('views', viewers.value)} viewers` : undefined,
      pct: data?.previousComplete && previous > 0 ? Number((((value - previous) / previous) * 100).toFixed(2)) : null,
      complete: data?.previousComplete,
      ready,
    };
  }
  const k = data?.kpis?.[key];
  const unit = METRICS.find((m) => m.key === key)?.unit === 'h' ? 'h' : '';
  return { value: k ? `${formatCompact(key, k.value)}${unit}` : '—', full: k ? formatFull(key, k.value) : undefined, pct: k?.changePct, complete: data?.previousComplete, ready: Boolean(k) };
}

export function KpiTabs({ data, audience, metric, onSelect, loading, keys }) {
  const shown = keys ?? METRICS.map((m) => m.key);
  return (
    <div className="kpis" role="tablist" aria-label="Metrics" aria-busy={loading}>
      {shown.map((key) => {
        const c = card(key, data, audience);
        return (
          <button
            key={key}
            type="button"
            role="tab"
            id={`kpi-${key}`}
            className="kpi"
            aria-selected={metric === key}
            onClick={() => onSelect(key)}
            style={loading && c.ready ? { opacity: 0.6 } : undefined}
          >
            <span className="label">{KPI_LABELS[key] ?? key}</span>
            <span className="value" title={c.full}>{c.value}</span>
            {c.ready ? <Delta pct={c.pct} complete={c.complete} /> : <span className="delta">&nbsp;</span>}
          </button>
        );
      })}
    </div>
  );
}

/** "What changed": the three biggest moves against the previous period (always including the worst decline), in words, for readers who skip the charts. */
export function WhatChanged({ data, audience, keys }) {
  const ranked = keys
    .map((key) => ({ key, ...card(key, data, audience) }))
    .filter((c) => c.ready && c.pct !== null && c.pct !== undefined)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct));
  // Always show the biggest decline, even when three larger gains would otherwise fill the strip.
  const worst = ranked.find((c) => c.pct < 0);
  const top = ranked.slice(0, 3);
  const moves = worst && !top.includes(worst) ? [...top.slice(0, 2), worst] : top;
  if (moves.length === 0) return null;
  const prev = data?.previousRange ?? audience?.previousRange;
  return (
    <section className="changes" aria-label="What changed">
      <h3>What changed{prev && <span className="hint"> vs {formatRange(prev.from, prev.to)}</span>}</h3>
      <ul>
        {moves.map((m) => {
          const up = m.pct >= 0;
          return (
            <li key={m.key} className={up ? 'up' : 'down'}>
              <span aria-hidden="true">{up ? '▲' : '▼'}</span>{' '}
              {KPI_LABELS[m.key] ?? m.key} {up ? 'up' : 'down'} {formatDelta(m.pct)} to {m.value}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
