import { Cell, Pie, PieChart } from 'recharts';
import { Panel } from './Panel.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatCompact, formatFull } from '../helpers/format.js';

// One hue, stepped by opacity (like the reference): the biggest slice is the strongest.
const OPACITY = [1, 0.78, 0.58, 0.44, 0.34, 0.26, 0.2, 0.15];

export function Donut({ items, size = 150, label }) {
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  return (
    <div className="donut" role="img" aria-label={label}>
      <PieChart width={size} height={size}>
        <Pie data={items} dataKey="value" nameKey="label" innerRadius={size * 0.36} outerRadius={size * 0.48} startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
          {items.map((i, n) => <Cell key={i.key} fill="var(--series-1)" fillOpacity={OPACITY[n % OPACITY.length]} />)}
        </Pie>
      </PieChart>
      <span className="donut-label">{items.length ? `${Math.round((items[0].value / total) * 100)}%` : ''}</span>
    </div>
  );
}

/**
 * "How viewers find this": a donut plus a ranked list. Clicking a row toggles that value as a dashboard filter.
 * Like BreakdownPanel it ignores its own filter so the other options stay visible.
 */
export function DonutCard({ title, hint, by, filterKey, metric, params, selected, onToggle, onReset, enabled, limit = 6, onSeeMore }) {
  const { [filterKey]: _own, ...rest } = params ?? {};
  const query = useApi('/api/breakdown', { ...rest, by, metric, limit }, { enabled });
  const items = query.data?.items ?? [];
  const total = items.reduce((s, i) => s + i.value, 0) || 1;

  return (
    <Panel title={title} hint={hint} query={query} isEmpty={items.every((i) => i.value === 0)} onReset={onReset}>
      <Donut items={items} label={`${title}: ${items.map((i) => `${i.label} ${Math.round((i.value / total) * 100)}%`).join(', ')}`} />
      <div className="bars">
        {items.map((i, n) => {
          const share = Math.round((i.value / total) * 100);
          return (
            <button key={i.key} type="button" className="bar-row" aria-pressed={selected.includes(i.key)} title={`${i.label}: ${formatFull(metric, i.value)} (${share}%)`} onClick={() => onToggle(i.key)}>
              <span className="name"><span className="swatch" style={{ opacity: OPACITY[n % OPACITY.length] }} aria-hidden="true" />{i.label}</span>
              <span className="bar-track"><span className="bar-fill" style={{ width: `${share}%` }} /></span>
              <span className="val">{formatCompact(metric, i.value)} · {share}%</span>
            </button>
          );
        })}
      </div>
      {onSeeMore && <button type="button" className="btn see-more" onClick={onSeeMore}>See more</button>}
    </Panel>
  );
}
