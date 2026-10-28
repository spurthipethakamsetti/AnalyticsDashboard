import { Panel } from './Panel.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatCompact, formatFull } from '../helpers/format.js';

/**
 * Ranked horizontal bars. Clicking a bar toggles that value as a dashboard filter.
 * The panel ignores its own filter when fetching, so the other options stay visible.
 */
export function BreakdownPanel({ title, by, filterKey, metric, params, selected, onToggle, onReset, enabled, limit = 8, onSeeMore }) {
  const { [filterKey]: _own, ...rest } = params ?? {};
  const query = useApi('/api/breakdown', { ...rest, by, metric, limit }, { enabled });
  const items = query.data?.items ?? [];
  const max = Math.max(1, ...items.map((i) => i.value));
  const total = items.reduce((s, i) => s + i.value, 0) || 1;

  return (
    <Panel title={title} query={query} isEmpty={items.every((i) => i.value === 0)} onReset={onReset}>
      <div className="bars">
        {items.map((i) => {
          const share = Math.round((i.value / total) * 100);
          const on = selected.includes(i.key);
          return (
            <button
              key={i.key}
              type="button"
              className="bar-row"
              aria-pressed={on}
              title={`${i.label}: ${formatFull(metric, i.value)} (${share}%)`}
              onClick={() => onToggle(i.key)}
            >
              <span className="name">{i.label}</span>
              <span className="bar-track"><span className="bar-fill" style={{ width: `${(i.value / max) * 100}%` }} /></span>
              <span className="val">{formatCompact(metric, i.value)} · {share}%</span>
            </button>
          );
        })}
      </div>
      {onSeeMore && <button type="button" className="btn see-more" onClick={onSeeMore}>See more</button>}
    </Panel>
  );
}
