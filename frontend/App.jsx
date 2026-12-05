import { useApi } from './helpers/useApi.js';
import { TABS, filterParams, resolveRange, useFilters } from './helpers/filters.js';
import { PILL_LABELS, TAB_METRICS, apiMetric } from './helpers/dims.js';
import { formatRange } from './helpers/format.js';
import { FilterBar } from './components/FilterBar.jsx';
import { KpiTabs, WhatChanged } from './components/KpiTabs.jsx';
import { TimeSeriesPanel } from './components/TimeSeriesPanel.jsx';
import { GrowthPanel } from './components/GrowthPanel.jsx';
import { BreakdownPanel } from './components/BreakdownPanel.jsx';
import { ContentList } from './components/ContentList.jsx';
import { ContentTypeBars } from './components/ContentTypeBars.jsx';
import { AudienceSummary } from './components/AudienceSummary.jsx';
import { DonutCard } from './components/DonutCard.jsx';
import { NewSubscribersRail, TrendingRail } from './components/PosterRail.jsx';
import { Pills, Tabs } from './components/Tabs.jsx';
import { AdvancedView } from './components/AdvancedView.jsx';
import { AskDrawer } from './components/AskDrawer.jsx';
import { AboutPanel } from './components/AboutPanel.jsx';
import { ThemeToggle } from './components/ThemeToggle.jsx';

const SORT_PILLS = TAB_METRICS.content.map((id) => ({ id, label: PILL_LABELS[id] }));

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
  const api = apiMetric(metric); // what the breakdown APIs can aggregate (subscribers / latest fall back to views)
  const kpis = useApi('/api/kpis', params, { enabled: ready && !filters.adv && ['overview', 'revenue'].includes(filters.tab) });
  const audience = useApi('/api/audience', params, { enabled: ready && !filters.adv && ['overview', 'audience'].includes(filters.tab) });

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
  const header = (
    <div className="topbar">
      <h1>Media Analytics</h1>
      <div className="topbar-right">
        <span className="sub">{bounds ? `Data: ${formatRange(bounds.min, bounds.max)}` : 'Loading…'}</span>
        <AboutPanel onGoTab={actions.setTab} />
        <ThemeToggle />
      </div>
    </div>
  );
  const dateFilter = <FilterBar state={filters} actions={actions} options={options.data} range={range} simple />;
  const sectionHead = (title) => <div className="section-head"><h2>{title}</h2>{dateFilter}</div>;

  if (filters.adv) {
    return (
      <main className="app">
        {header}
        <AdvancedView filters={filters} actions={actions} options={options.data} range={range} params={params} ready={ready} />
        <AskDrawer />
      </main>
    );
  }

  const bars = (title, by, filterKey, extra = {}) => (
    <BreakdownPanel key={by} title={title} by={by} filterKey={filterKey} metric={extra.metric ?? api} params={params} selected={filters.lists[filterKey]} onToggle={toggle(filterKey)} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv(by)} />
  );
  const donut = (title, by, filterKey, hint, m = api) => (
    <DonutCard title={title} hint={hint} by={by} filterKey={filterKey} metric={m} params={params} selected={filters.lists[filterKey]} onToggle={toggle(filterKey)} onReset={actions.clear} enabled={ready} onSeeMore={() => actions.setAdv(by)} />
  );
  const retry = (q) => q.error && <div className="panel state" role="alert">{q.error.message} <button type="button" className="btn" onClick={q.reload}>Try again</button></div>;

  return (
    <main className="app">
      {header}
      <Tabs tabs={TABS} active={filters.tab} onSelect={actions.setTab} />

      {filters.tab === 'overview' && (
        <>
          {sectionHead('All content')}
          <WhatChanged data={kpis.data} audience={audience.data} keys={allowed} />
          <TrendingRail params={params} metric={metric} lists={filters.lists} onToggle={actions.toggle} onReset={actions.clear} enabled={ready} />
          <KpiTabs data={kpis.data} audience={audience.data} metric={metric} onSelect={actions.setMetric} loading={kpis.loading || audience.loading} keys={allowed} />
          {retry(kpis)}
          {metric === 'subscribers'
            ? <GrowthPanel title="Net subscribers" params={params} kind={filters.growth} onKind={actions.setGrowth} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />
            : <TimeSeriesPanel params={params} metric={metric} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />}
          <div className="grid-2">
            <ContentTypeBars params={params} metric={metric} selected={filters.lists.mediaType} onToggle={toggle('mediaType')} onReset={actions.clear} enabled={ready} />
            {donut('Where viewers watch', 'platform', 'platform', 'By platform')}
          </div>
        </>
      )}

      {filters.tab === 'content' && (
        <>
          {sectionHead('All content')}
          <Pills items={SORT_PILLS} active={metric} onSelect={actions.setMetric} label="Sort by" />
          <TrendingRail title="Top performers" params={params} metric={metric} lists={filters.lists} onToggle={actions.toggle} onReset={actions.clear} enabled={ready} />
          <ContentList params={params} sort={metric} now={range?.to} selected={filters.lists.title} onToggle={toggle('title')} onReset={actions.clear} enabled={ready} />
          <div className="grid-2">
            {bars('Genre', 'genre', 'genre')}
            {bars('Network', 'network', 'network')}
          </div>
        </>
      )}

      {filters.tab === 'audience' && (
        <>
          <div className="section-head"><AudienceSummary query={audience} />{dateFilter}</div>
          <GrowthPanel params={params} kind={filters.growth} onKind={actions.setGrowth} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />
          <NewSubscribersRail params={params} lists={filters.lists} onToggle={actions.toggle} onReset={actions.clear} enabled={ready} />
          <div className="grid-2">
            {bars('Country', 'country', 'country', { metric: 'viewers' })}
            {donut('Devices', 'platform', 'platform', 'Unique viewers by platform', 'viewers')}
            {bars('Plan', 'access_type', 'accessType', { metric: 'viewers' })}
            {bars('Genre', 'genre', 'genre', { metric: 'viewers' })}
          </div>
        </>
      )}

      {filters.tab === 'revenue' && (
        <>
          {sectionHead('Revenue')}
          <TrendingRail title="Top earning titles" params={params} metric="revenue" lists={filters.lists} onToggle={actions.toggle} onReset={actions.clear} enabled={ready} />
          <KpiTabs data={kpis.data} metric={metric} onSelect={actions.setMetric} loading={kpis.loading} keys={allowed} />
          {retry(kpis)}
          <TimeSeriesPanel params={params} metric={api} grain={filters.grain} onGrain={actions.setGrain} onReset={actions.clear} enabled={ready} />
          <div className="grid-2">
            {bars('Country', 'country', 'country', { metric: 'revenue' })}
            {donut('Platform', 'platform', 'platform', 'Ad revenue by platform', 'revenue')}
            {bars('Genre', 'genre', 'genre', { metric: 'revenue' })}
            {bars('Network', 'network', 'network', { metric: 'revenue' })}
          </div>
          <p className="hint">Revenue here is ad revenue only. Subscription fees are not in the data.</p>
        </>
      )}

      <AskDrawer />
    </main>
  );
}
