import { useApi } from './helpers/useApi.js';
import { PRESETS, TABS, filterParams, resolveRange, useFilters } from './helpers/filters.js';
import { TAB_METRICS, headline } from './helpers/dims.js';
import { METRICS, formatFull, formatRange } from './helpers/format.js';
import { FilterBar } from './components/FilterBar.jsx';
import { KpiTabs } from './components/KpiTabs.jsx';
import { TimeSeriesPanel } from './components/TimeSeriesPanel.jsx';
import { BreakdownPanel } from './components/BreakdownPanel.jsx';
import { TopContentTable } from './components/TopContentTable.jsx';
import { DonutCard } from './components/DonutCard.jsx';
import { Tabs, MetricPicker } from './components/Tabs.jsx';
import { AdvancedView } from './components/AdvancedView.jsx';
import { AskDrawer } from './components/AskDrawer.jsx';
import { ThemeToggle } from './components/ThemeToggle.jsx';

const whenPhrase = (filters, range) => {
  const preset = PRESETS.find((p) => p.id === filters.preset);
  if (preset?.days) return `in the last ${preset.days} days`;
  return preset ? 'across all available data' : `from ${formatRange(range.from, range.to)}`;
};

export default function App() {
  const [filters, actions] = useFilters();
  const options = useApi('/api/filters', {});
  const bounds = options.data?.dateBounds;
  const range = resolveRange(filters, bounds);
  const params = range ? filterParams(filters, range) : null;
  const ready = Boolean(params);

  // Each tab offers its own metrics; fall back to the tab's first one if the URL holds another.
  const allowed = TAB_METRICS[filters.tab];
  const metric = allowed.includes(filters.metric) ? filters.metric : allowed[0];
  const kpis = useApi('/api/kpis', params, { enabled: ready && !filters.adv });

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

  const toggle = (key) => (v) => actions.toggle(key, v);
  const kpi = kpis.data?.kpis?.[metric];
  const header = (
    <div className="topbar">
      <h1>Media analytics</h1>
      <div className="topbar-right">
        <span className="sub">{bounds ? `Data: ${formatRange(bounds.min, bounds.max)}` : 'Loading…'}</span>
        <ThemeToggle />
      </div>
    </div>
  );

  if (filters.adv) {
    return (
      <main className="app">
        {header}
        <AdvancedView filters={filters} actions={actions} options={options.data} range={range} params={params} ready={ready} />
        <AskDrawer />
      </main>
    );
  }

  const chart = (
    <TimeSeriesPanel params={params} metric={metric} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />
  );
  const bars = (title, by, filterKey, extra = {}) => (
    <BreakdownPanel key={by} title={title} by={by} filterKey={filterKey} metric={metric} params={params} selected={filters.lists[filterKey]} onToggle={toggle(filterKey)} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv(by)} {...extra} />
  );

  return (
    <main className="app">
      {header}
      <Tabs tabs={TABS} active={filters.tab} onSelect={actions.setTab} />
      <FilterBar state={filters} actions={actions} options={options.data} range={range} simple />

      {filters.tab === 'overview' && (
        <>
          <h2 className="headline" aria-live="polite">{kpi && range ? headline(metric, kpi.value, formatFull, whenPhrase(filters, range)) : ' '}</h2>
          <KpiTabs data={kpis.data} metric={metric} onSelect={actions.setMetric} loading={kpis.loading} keys={allowed} />
          {kpis.error && <div className="panel state" role="alert">{kpis.error.message} <button type="button" className="btn" onClick={kpis.reload}>Try again</button></div>}
          {chart}
          <div className="grid-2">
            <DonutCard title="Where viewers watch" hint="By platform" by="platform" filterKey="platform" metric={metric} params={params} selected={filters.lists.platform} onToggle={toggle('platform')} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv('platform')} />
            <TopContentTable compact params={params} metric={metric} selected={filters.lists.title} onToggle={toggle('title')} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv('title')} />
          </div>
        </>
      )}

      {filters.tab === 'content' && (
        <>
          <MetricPicker metrics={METRICS} metric={metric} onSelect={actions.setMetric} />
          <TopContentTable params={params} metric={metric} selected={filters.lists.title} onToggle={toggle('title')} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv('title')} />
          <div className="grid-2">
            {bars('Series', 'series', 'series')}
            {bars('Media type', 'media_type', 'mediaType')}
          </div>
        </>
      )}

      {filters.tab === 'audience' && (
        <>
          <MetricPicker metrics={METRICS} metric={metric} onSelect={actions.setMetric} />
          <div className="grid-2">
            <DonutCard title="Platform" by="platform" filterKey="platform" metric={metric} params={params} selected={filters.lists.platform} onToggle={toggle('platform')} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv('platform')} />
            {bars('Country', 'country', 'country')}
            {bars('Plan', 'access_type', 'accessType')}
            {bars('Live / VOD', 'streaming_type', 'streamingType')}
          </div>
        </>
      )}

      {filters.tab === 'revenue' && (
        <>
          <KpiTabs data={kpis.data} metric={metric} onSelect={actions.setMetric} loading={kpis.loading} keys={allowed} />
          {kpis.error && <div className="panel state" role="alert">{kpis.error.message} <button type="button" className="btn" onClick={kpis.reload}>Try again</button></div>}
          {chart}
          <div className="grid-2">
            {bars('Country', 'country', 'country')}
            {bars('Platform', 'platform', 'platform')}
          </div>
        </>
      )}

      <AskDrawer />
    </main>
  );
}
