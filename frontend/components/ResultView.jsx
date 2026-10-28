import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { describeResult, formatCell, prettyColumn } from '../helpers/askFormat.js';
import { formatDay } from '../helpers/format.js';

function DataTable({ columns, rows }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 340, overflow: 'auto' }}>
      <table>
        <thead>
          <tr>{columns.map((c) => <th key={c} scope="col">{prettyColumn(c)}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <tr key={i} style={{ cursor: 'default' }}>
              {r.map((v, j) => <td key={columns[j]}>{formatCell(columns[j], v)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({ columns, rows }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className="bar-row static" key={r[0]} title={`${r[0]}: ${formatCell(columns[1], r[1])}`}>
          <span className="name">{r[0]}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${(r[1] / max) * 100}%` }} /></span>
          <span className="val">{formatCell(columns[1], r[1])}</span>
        </div>
      ))}
    </div>
  );
}

function Series({ columns, rows }) {
  const data = rows.map((r) => ({ date: r[0].slice(0, 10), value: r[1] }));
  return (
    <div style={{ width: '100%', height: 260 }} role="img" aria-label={`${prettyColumn(columns[1])} over time`}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="date" tickFormatter={(d) => formatDay(d)} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} minTickGap={28} />
          <YAxis tickFormatter={(v) => formatCell(columns[1], v)} width={64} tickLine={false} axisLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 12 }} />
          <Tooltip formatter={(v) => formatCell(columns[1], v)} labelFormatter={(d) => formatDay(d, { year: true })} isAnimationActive={false} cursor={{ stroke: 'var(--axis)' }} contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8 }} />
          <Line type="linear" dataKey="value" name={prettyColumn(columns[1])} stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: 'var(--series-1)', stroke: 'var(--surface)', strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Shows an /api/ask result in the form that fits its shape, with the table always one click away. */
export function ResultView({ result }) {
  const shape = describeResult(result);
  const { columns, rows } = result;

  if (shape.kind === 'empty') return <p className="hint">The query ran but returned no rows.</p>;
  if (shape.kind === 'value') {
    return (
      <div className="hero" aria-label={`${prettyColumn(columns[0])}: ${formatCell(columns[0], rows[0][0])}`}>
        <div className="hero-value">{formatCell(columns[0], rows[0][0])}</div>
        <div className="hint">{prettyColumn(columns[0])}</div>
      </div>
    );
  }
  return (
    <>
      {shape.kind === 'bars' && <Bars columns={columns} rows={rows} />}
      {shape.kind === 'series' && <Series columns={columns} rows={rows} />}
      {shape.kind === 'table' ? (
        <DataTable columns={columns} rows={rows} />
      ) : (
        <details className="data-table">
          <summary>Table view</summary>
          <DataTable columns={columns} rows={rows} />
        </details>
      )}
    </>
  );
}
