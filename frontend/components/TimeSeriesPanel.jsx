import { useMemo } from 'react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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

function ChartTooltip({ active, payload, grain, format }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const day = (iso) => formatDay(iso, { year: true });
  return (
    <div className="tooltip" role="status">
      <div className="date">{grain === 'week' ? `Week of ${day(row.date)}` : day(row.date)}</div>
      {row.partial && <div className="date"><em>Partial {grain} (part is outside the selected range)</em></div>}
      <div className="row">
        <span className="name"><span className="key" aria-hidden="true" />This period</span>
        <strong>{format.full(row.value)}</strong>
      </div>
      {row.previous !== undefined && (
        <div className="row">
          <span className="name"><span className="key prev" aria-hidden="true" />{day(row.previousDate)}</span>
          <strong>{format.full(row.previous)}</strong>
        </div>
      )}
    </div>
  );
}

/** Day / Week / Month switch shared by both charts. */
export function GrainSwitch({ grain, onGrain }) {
  return (
    <div className="seg" role="group" aria-label="Group by">
      {['day', 'week', 'month'].map((g) => (
        <button key={g} type="button" aria-pressed={grain === g} onClick={() => onGrain(g)}>{g[0].toUpperCase() + g.slice(1)}</button>
      ))}
    </div>
  );
}

/** The magenta line chart: a few gridlines, few labels, one line (plus a dashed previous period when given). */
export function Trend({ rows, grain, format }) {
  const hasPrev = rows.some((r) => r.previous !== undefined);
  const hasNegative = rows.some((r) => r.value < 0);
  return (
    <>
      <div className="legend" aria-label="Legend">
        <span><span className="key" aria-hidden="true" />This period</span>
        {hasPrev && <span><span className="key prev" aria-hidden="true" />Previous period</span>}
      </div>
      <div style={{ width: '100%', height: 280 }}>
        <ResponsiveContainer>
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="date" tickFormatter={(d) => axisLabel(d, grain)} tickLine={false} axisLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} minTickGap={48} />
            <YAxis tickFormatter={format.axis} width={48} tickLine={false} axisLine={false} tickCount={4} domain={hasNegative ? ['auto', 'auto'] : [0, 'auto']} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
            <Tooltip content={<ChartTooltip grain={grain} format={format} />} cursor={{ stroke: 'var(--axis)' }} isAnimationActive={false} />
            {hasNegative && <ReferenceLine y={0} stroke="var(--axis)" />}
            {hasPrev && <Line type="linear" dataKey="previous" stroke="var(--series-prev)" strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} />}
            <Line type="linear" dataKey="value" stroke="var(--series-1)" strokeWidth={3} dot={false} activeDot={{ r: 5, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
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
                  <td>{format.full(r.value)}</td>
                  {hasPrev && <td>{r.previous === undefined ? '—' : format.full(r.previous)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function TimeSeriesPanel({ params, metric, grain, onGrain, onReset, enabled }) {
  const query = useApi('/api/timeseries', { ...params, metric, grain, compare: true }, { enabled });
  const rows = useMemo(() => buildRows(query.data), [query.data]);
  const empty = rows.length === 0 || rows.every((r) => r.value === 0);
  const format = { axis: (v) => formatCompact(metric, v), full: (v) => formatFull(metric, v) };

  return (
    <Panel title={metricLabel(metric)} hint="Over time, compared with the previous period" actions={<GrainSwitch grain={grain} onGrain={onGrain} />} query={query} isEmpty={empty} onReset={onReset}>
      <Trend rows={rows} grain={grain} format={format} />
    </Panel>
  );
}
