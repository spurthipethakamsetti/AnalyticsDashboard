import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FilterBar } from './FilterBar.jsx';
import { Panel } from './Panel.jsx';
import { Donut } from './DonutCard.jsx';
import { useApi } from '../helpers/useApi.js';
import { DIMS, dimById } from '../helpers/dims.js';
import { METRICS, formatCompact, formatFull, metricLabel, toDisplay } from '../helpers/format.js';

const ADDITIVE = new Set(['views', 'minutes', 'impressions', 'revenue']); // unique viewers can't be summed
const MAX_ROWS = 50;
const CHART_ROWS = 10;
const short = (s) => (s.length > 14 ? `${s.slice(0, 13)}…` : s);

/** One row per value of the chosen breakdown, with a column per selected metric. */
function useRows(dim, params, metrics, sortBy, enabled) {
  const { [dim.filterKey]: _own, ...rest } = params ?? {};
  const isTitle = dim.id === 'title';
  const titles = useApi('/api/top-titles', { ...rest, metric: sortBy, limit: MAX_ROWS }, { enabled: enabled && isTitle });
  const on = (k) => enabled && !isTitle && metrics.includes(k);
  const call = (k) => useApi('/api/breakdown', { ...rest, by: dim.id, metric: k, limit: MAX_ROWS }, { enabled: on(k) }); // eslint-disable-line react-hooks/rules-of-hooks
  const per = { views: call('views'), minutes: call('minutes'), viewers: call('viewers'), impressions: call('impressions'), revenue: call('revenue'), completion: call('completion') };

  const active = isTitle ? [titles] : metrics.map((k) => per[k]);
  const base = isTitle ? titles : per[sortBy];
  const rows = useMemo(() => {
    if (isTitle) return (titles.data?.items ?? []).map((t) => ({ key: t.title, label: t.title, values: t }));
    return (per[sortBy].data?.items ?? []).map((i) => ({
      key: i.key,
      label: i.label,
      values: Object.fromEntries(metrics.map((k) => [k, per[k].data?.items?.find((x) => x.key === i.key)?.value])),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTitle, titles.data, sortBy, metrics, ...METRICS.map((m) => per[m.key].data)]);

  return {
    rows,
    query: {
      data: base.data ? {} : null,
      error: active.find((q) => q.error)?.error ?? null,
      loading: active.some((q) => q.loading),
      reload: () => active.forEach((q) => q.reload()),
    },
  };
}

const csvCell = (v) => {
  if (typeof v === 'number') return String(v);
  const s = String(v ?? '');
  // Stop spreadsheet apps from running a cell that starts like a formula.
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

function downloadCsv(dim, metrics, rows) {
  const head = [dim.label, ...metrics.map(metricLabel)];
  const lines = [head, ...rows.map((r) => [r.label, ...metrics.map((k) => (r.values[k] === undefined ? '' : toDisplay(k, r.values[k])))])];
  const url = URL.createObjectURL(new Blob([`${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${dim.id}-report.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Full report for one breakdown: controls on the left, chart and table on the right. */
export function AdvancedView({ filters, actions, options, range, params, ready }) {
  const dim = dimById(filters.adv);
  const [metrics, setMetrics] = useState(['views', 'minutes', 'viewers']);
  const [sort, setSort] = useState(null);
  const [chartType, setChartType] = useState('bar');
  const [showChart, setShowChart] = useState(true);
  const sortBy = metrics.includes(sort) ? sort : metrics[0];
  const { rows, query } = useRows(dim, params, metrics, sortBy, ready);
  const selected = filters.lists[dim.filterKey];

  const sorted = useMemo(() => [...rows].sort((a, b) => (b.values[sortBy] ?? -1) - (a.values[sortBy] ?? -1)), [rows, sortBy]);
  const chartRows = sorted.slice(0, CHART_ROWS).map((r) => ({ name: r.label, key: r.key, value: toDisplay(sortBy, r.values[sortBy] ?? 0), raw: r.values[sortBy] ?? 0 }));
  const toggleMetric = (k) => setMetrics((cur) => (cur.includes(k) ? (cur.length > 1 ? cur.filter((x) => x !== k) : cur) : METRICS.map((m) => m.key).filter((x) => x === k || cur.includes(x))));

  return (
    <div className="adv">
      <div className="adv-head">
        <button type="button" className="btn" onClick={() => actions.setAdv(null)}>← Back</button>
        <h2>Advanced mode</h2>
        <span className="hint">{metricLabel(sortBy)} by {dim.label}</span>
      </div>

      <div className="adv-body">
        <aside className="adv-controls" aria-label="Report controls">
          <label className="field">Breakdown
            <select value={dim.id} onChange={(e) => actions.setAdv(e.target.value)}>
              {DIMS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
          </label>
          <fieldset className="field">
            <legend>Metrics</legend>
            {METRICS.map((m) => (
              <label key={m.key} className="check-row">
                <input type="checkbox" checked={metrics.includes(m.key)} onChange={() => toggleMetric(m.key)} />
                {m.label}
              </label>
            ))}
          </fieldset>
          <div className="field">
            Filter
            <FilterBar state={filters} actions={actions} options={options} range={range} />
          </div>
        </aside>

        <div className="adv-main">
          <Panel title={`${metricLabel(sortBy)} by ${dim.label}`} query={query} isEmpty={rows.length === 0} onReset={actions.clear}
            actions={(
              <div className="adv-tools">
                <label className="switch"><input type="checkbox" checked={showChart} onChange={(e) => setShowChart(e.target.checked)} /> Show chart</label>
                <select value={chartType} onChange={(e) => setChartType(e.target.value)} aria-label="Chart type">
                  <option value="bar">Bar chart</option>
                  <option value="donut">Donut chart</option>
                </select>
                <button type="button" className="btn" onClick={() => downloadCsv(dim, metrics, sorted)}>Download CSV</button>
              </div>
            )}
          >
            {showChart && chartType === 'bar' && (
              <div style={{ width: '100%', height: 260 }} role="img" aria-label={`${metricLabel(sortBy)} by ${dim.label}, top ${chartRows.length}`}>
                <ResponsiveContainer>
                  <BarChart data={chartRows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--grid)" />
                    <XAxis dataKey="name" tickFormatter={short} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} interval={0} />
                    <YAxis tickFormatter={(v) => formatCompact(sortBy, sortBy === 'minutes' ? v * 60 : v)} width={52} tickLine={false} axisLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
                    <Tooltip formatter={(v, _n, p) => formatFull(sortBy, p.payload.raw)} cursor={{ fill: 'var(--ghost)' }} isAnimationActive={false} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
                    <Bar dataKey="value" name={metricLabel(sortBy)} fill="var(--series-1)" radius={[4, 4, 0, 0]} isAnimationActive={false} onClick={(d) => actions.toggle(dim.filterKey, d.key)} cursor="pointer" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {showChart && chartType === 'donut' && <Donut size={220} items={chartRows.map((r) => ({ key: r.key, label: r.name, value: r.raw }))} label={`${metricLabel(sortBy)} by ${dim.label}`} />}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th scope="col"><span className="sr-only">Select</span>{dim.label}</th>
                    {metrics.map((k) => (
                      <th key={k} scope="col" aria-sort={sortBy === k ? 'descending' : 'none'}>
                        <button type="button" aria-pressed={sortBy === k} onClick={() => setSort(k)}>{metricLabel(k)}{sortBy === k ? ' ↓' : ''}</button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr className="total" style={{ cursor: 'default' }}>
                    <td><strong>Total (shown)</strong></td>
                    {metrics.map((k) => <td key={k}>{ADDITIVE.has(k) ? formatFull(k, sorted.reduce((s, r) => s + (r.values[k] ?? 0), 0)) : '—'}</td>)}
                  </tr>
                  {sorted.map((r) => (
                    <tr key={r.key} aria-selected={selected.includes(r.key)} onClick={() => actions.toggle(dim.filterKey, r.key)} style={{ cursor: 'pointer' }}>
                      <td className="title">
                        <input type="checkbox" checked={selected.includes(r.key)} onChange={() => actions.toggle(dim.filterKey, r.key)} onClick={(e) => e.stopPropagation()} aria-label={`Filter to ${r.label}`} />
                        {r.label}
                      </td>
                      {metrics.map((k) => <td key={k}>{r.values[k] === undefined ? '—' : formatFull(k, r.values[k])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
