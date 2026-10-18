import { useApi } from './hooks/useApi.js';
import { filterParams, resolveRange, useFilters } from './state/filters.js';
import { formatRange } from './lib/format.js';
import { FilterBar } from './components/FilterBar.jsx';
import { KpiTabs } from './components/KpiTabs.jsx';
import { TimeSeriesPanel } from './components/TimeSeriesPanel.jsx';
import { BreakdownPanel } from './components/BreakdownPanel.jsx';
import { TopContentTable } from './components/TopContentTable.jsx';
import { AskPanel } from './components/AskPanel.jsx';

const BREAKDOWNS = [
  { title: 'Platform', by: 'platform', filterKey: 'platform' },
  { title: 'Country', by: 'country', filterKey: 'country' },
  { title: 'Media type', by: 'media_type', filterKey: 'mediaType' },
  { title: 'Plan', by: 'access_type', filterKey: 'accessType' },
];

export default function App() {
  const [filters, actions] = useFilters();
  const options = useApi('/api/filters', {});
  const bounds = options.data?.dateBounds;
  const range = resolveRange(filters, bounds);
  const params = range ? filterParams(filters, range) : null;
  const ready = Boolean(params);
  const kpis = useApi('/api/kpis', params, { enabled: ready });

  if (options.error) {
    return (
      <main className="app">
        <div className="panel state" role="alert">
          <div>
            <strong>The dashboard can’t reach its data.</strong>
            <div>{options.error.message}</div>
          </div>
          <button type="button" className="btn" onClick={options.reload}>Try again</button>
        </div>
      </main>
    );
  }

  return (
    <main className="app">
      <div className="topbar">
        <h1>Media analytics</h1>
        <span className="sub">
          {bounds ? `Synthetic data · ${formatRange(bounds.min, bounds.max)}` : 'Loading…'}
        </span>
      </div>

      <AskPanel />

      <FilterBar state={filters} actions={actions} options={options.data} range={range} />
      <KpiTabs data={kpis.data} metric={filters.metric} onSelect={actions.setMetric} loading={kpis.loading} />
      {kpis.error && <div className="panel state" role="alert">{kpis.error.message} <button type="button" className="btn" onClick={kpis.reload}>Try again</button></div>}

      <TimeSeriesPanel params={params} metric={filters.metric} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />

      <div className="grid-4">
        {BREAKDOWNS.map((b) => (
          <BreakdownPanel
            key={b.by}
            {...b}
            metric={filters.metric}
            params={params}
            selected={filters.lists[b.filterKey]}
            onToggle={(v) => actions.toggle(b.filterKey, v)}
            onReset={actions.clear}
            enabled={ready}
          />
        ))}
      </div>

      <TopContentTable params={params} metric={filters.metric} selected={filters.lists.title} onToggle={(t) => actions.toggle('title', t)} onReset={actions.clear} enabled={ready} />
    </main>
  );
}
