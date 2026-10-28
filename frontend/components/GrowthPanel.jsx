import { useMemo } from 'react';
import { Panel } from './Panel.jsx';
import { GrainSwitch, Trend, buildRows } from './TimeSeriesPanel.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatSigned } from '../helpers/format.js';

const KINDS = [
  { id: 'overall', label: 'Overall' },
  { id: 'new', label: 'New' },
  { id: 'cancelled', label: 'Cancelled' },
];

/** Subscriber growth over time. Overall is new minus cancelled; New and Cancelled show each on its own. */
export function GrowthPanel({ params, kind, onKind, grain, onGrain, onReset, enabled, title = 'Subscriber growth over time' }) {
  const query = useApi('/api/audience/series', { ...params, kind, grain }, { enabled });
  const rows = useMemo(() => buildRows(query.data), [query.data]);
  const empty = rows.length === 0 || rows.every((r) => r.value === 0);
  const format = {
    axis: (v) => (kind === 'overall' ? formatSigned(v, { compactForm: true }) : formatSigned(v, { compactForm: true }).replace('+', '')),
    full: (v) => (kind === 'overall' ? formatSigned(v) : formatSigned(v).replace('+', '')),
  };

  return (
    <Panel title={title} actions={<GrainSwitch grain={grain} onGrain={onGrain} />} query={query} isEmpty={empty} onReset={onReset}>
      <div className="pills" role="group" aria-label="Show">
        {KINDS.map((k) => (
          <button key={k.id} type="button" className="pill" aria-pressed={kind === k.id} onClick={() => onKind(k.id)}>{k.label}</button>
        ))}
      </div>
      <Trend rows={rows} grain={grain} format={format} />
    </Panel>
  );
}
