import { useState } from 'react';
import { Panel } from './Panel.jsx';
import { useApi } from '../helpers/useApi.js';
import { METRICS, formatFull } from '../helpers/format.js';

/** Top titles. Click (or Enter on) a row to filter the whole dashboard to that title. */
export function TopContentTable({ params, metric, selected, onToggle, onReset, enabled, compact = false, onSeeMore }) {
  const [sort, setSort] = useState(null); // null = follow the dashboard's selected metric
  const [rows, setRows] = useState(10);
  const limit = compact ? 5 : rows;
  const sortBy = compact ? metric : sort ?? metric;
  const columns = compact ? METRICS.filter((m) => m.key === metric) : METRICS;
  const { title: _own, ...rest } = params ?? {};
  const query = useApi('/api/top-titles', { ...rest, metric: sortBy, limit }, { enabled });
  const items = query.data?.items ?? [];

  const actions = compact ? null : (
    <label className="hint">
      Show{' '}
      <select value={rows} onChange={(e) => setRows(Number(e.target.value))} aria-label="Rows to show">
        {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );

  return (
    <Panel title="Top content" hint="Click a title to filter everything to it" actions={actions} query={query} isEmpty={items.length === 0} onReset={onReset}>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Title</th>
              {columns.map((m) => (
                <th key={m.key} scope="col" aria-sort={sortBy === m.key ? 'descending' : 'none'}>
                  <button type="button" aria-pressed={sortBy === m.key} onClick={() => setSort(m.key)}>{m.label}{sortBy === m.key ? ' ↓' : ''}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((t) => {
              const on = selected.includes(t.title);
              return (
                <tr
                  key={t.mediaId}
                  tabIndex={0}
                  aria-selected={on}
                  onClick={() => onToggle(t.title)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle(t.title))}
                >
                  <td className="title">{t.title}<small>{t.mediaType}</small></td>
                  {columns.map((m) => <td key={m.key}>{formatFull(m.key, t[m.key])}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {onSeeMore && <button type="button" className="btn see-more" onClick={onSeeMore}>See more</button>}
    </Panel>
  );
}
