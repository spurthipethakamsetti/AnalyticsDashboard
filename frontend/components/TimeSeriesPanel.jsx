import { useMemo } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Panel } from './Panel.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatCompact, formatDay, formatFull, metricLabel } from '../helpers/format.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const axisLabel = (iso, grain) => (grain === 'month' ? MONTHS[Number(iso.slice(5, 7)) - 1] : formatDay(iso));

/** Joins the current series with the previous-period series by position. */
export function buildRows(data) {
  if (!data) return [];
  return data.points.map((p, i) => ({
    date: p.date,
    value: p.value,
    partial: p.partial,
    previous: data.previous?.[i]?.value,
    previousDate: data.previous?.[i]?.date,
  }));
}

function ChartTooltip({ active, payload, metric, grain }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const day = (iso) => formatDay(iso, { year: true });
  return (
    <div className="tooltip" role="status">
      <div className="date">{grain === 'week' ? `Week of ${day(row.date)}` : day(row.date)}</div>
      {row.partial && <div className="date"><em>Partial {grain} (part is outside the selected range)</em></div>}
      <div className="row">
        <span className="name"><span className="key" aria-hidden="true" />This period</span>
        <strong>{formatFull(metric, row.value)}</strong>
      </div>
      {row.previous !== undefined && (
        <div className="row">
          <span className="name"><span className="key prev" aria-hidden="true" />{day(row.previousDate)}</span>
          <strong>{formatFull(metric, row.previous)}</strong>
        </div>
      )}
    </div>
  );
}

export function TimeSeriesPanel({ params, metric, grain, onGrain, onReset, enabled }) {
  const query = useApi('/api/timeseries', { ...params, metric, grain, compare: true }, { enabled });
  const rows = useMemo(() => buildRows(query.data), [query.data]);
  const hasPrev = rows.some((r) => r.previous !== undefined);
  const empty = rows.length === 0 || rows.every((r) => r.value === 0);

  const actions = (
    <div className="seg" role="group" aria-label="Group by">
      {['day', 'week', 'month'].map((g) => (
        <button key={g} type="button" aria-pressed={grain === g} onClick={() => onGrain(g)}>{g[0].toUpperCase() + g.slice(1)}</button>
      ))}
    </div>
  );

  return (
    <Panel title={metricLabel(metric)} hint="Over time, compared with the previous period" actions={actions} query={query} isEmpty={empty} onReset={onReset}>
      <div className="legend" aria-label="Legend">
        <span><span className="key" aria-hidden="true" />This period</span>
        {hasPrev && <span><span className="key prev" aria-hidden="true" />Previous period</span>}
      </div>
      <div style={{ width: '100%', height: 300 }}>
        <ResponsiveContainer>
          <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="date" tickFormatter={(d) => axisLabel(d, grain)} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} minTickGap={28} />
            <YAxis tickFormatter={(v) => formatCompact(metric, v)} width={52} tickLine={false} axisLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
            <Tooltip content={<ChartTooltip metric={metric} grain={grain} />} cursor={{ stroke: 'var(--axis)' }} isAnimationActive={false} />
            {hasPrev && <Line type="linear" dataKey="previous" stroke="var(--series-prev)" strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} />}
            <Area type="linear" dataKey="value" stroke="var(--series-1)" strokeWidth={2} fill="var(--series-1)" fillOpacity={0.1} dot={false} activeDot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="data-table">
        <summary>Table view</summary>
        <div className="table-wrap" style={{ maxHeight: 260, overflow: 'auto' }}>
          <table>
            <thead><tr><th scope="col">Date</th><th scope="col">This period</th>{hasPrev && <th scope="col">Previous period</th>}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.date} style={{ cursor: 'default' }}>
                  <td>{formatDay(r.date, { year: true })}</td>
                  <td>{formatFull(metric, r.value)}</td>
                  {hasPrev && <td>{r.previous === undefined ? '—' : formatFull(metric, r.previous)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Panel>
  );
}
