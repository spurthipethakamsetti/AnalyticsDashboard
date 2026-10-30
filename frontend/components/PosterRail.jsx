import { Panel } from './Panel.jsx';
import { Poster } from './Poster.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatCompact, formatSigned, metricLabel } from '../helpers/format.js';
import { apiMetric } from '../helpers/dims.js';

/** A horizontally scrolling row of posters. Each poster is a button that filters the dashboard to that show. */
function PosterRail({ title, hint, query, items, stat, ranked = false, isSelected, onPick, onReset }) {
  return (
    <Panel title={title} hint={hint} query={query} isEmpty={items.length === 0} onReset={onReset} className="flat">
      <ul className="rail">
        {items.map((it, i) => (
          <li key={it.id}>
            <button type="button" className="rail-card" aria-pressed={isSelected(it)} onClick={() => onPick(it)}>
              <span className="rail-art">
                <Poster src={it.thumbnail} title={it.title} />
                {ranked && <span className="rail-rank" aria-hidden="true">{i + 1}</span>}
              </span>
              <span className="rail-title">{ranked && <span className="sr-only">Number {i + 1}: </span>}{it.title}</span>
              <span className="rail-stat">{stat(it)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const STAT_UNIT = { views: ' views', viewers: ' viewers', minutes: ' h', impressions: ' ads' };

// A series filters by its series title; a movie or live channel filters by its own title.
const filterOf = (item) => (item.kind === 'Series' ? 'series' : 'title');

/** "Trending now": the top shows and movies for the chosen metric. */
export function TrendingRail({ params, metric, lists, onToggle, onReset, enabled, title = 'Trending now' }) {
  const { title: _t, series: _s, ...rest } = params ?? {};
  const m = apiMetric(metric);
  const query = useApi('/api/trending', { ...rest, metric: m, limit: 10 }, { enabled });
  const items = query.data?.items ?? [];
  return (
    <PosterRail
      title={title}
      hint={`Top shows and movies by ${metricLabel(m).toLowerCase()}`}
      query={query}
      items={items}
      ranked
      stat={(it) => `${it.genre} · ${formatCompact(m, it[m])}${STAT_UNIT[m] ?? ''}`}
      isSelected={(it) => lists[filterOf(it)].includes(it.title)}
      onPick={(it) => onToggle(filterOf(it), it.title)}
      onReset={onReset}
    />
  );
}

/** "Top titles by new subscribers": the shows new subscribers started with. */
export function NewSubscribersRail({ params, lists, onToggle, onReset, enabled }) {
  const { title: _t, series: _s, ...rest } = params ?? {};
  const query = useApi('/api/audience/titles', { ...rest, limit: 10 }, { enabled });
  const items = query.data?.items ?? [];
  return (
    <PosterRail
      title="Top titles by new subscribers"
      hint="What new subscribers watched first"
      query={query}
      items={items}
      stat={(it) => <><span aria-hidden="true">＋ </span>{formatSigned(it.newSubscribers).replace('+', '')}<span className="sr-only"> new subscribers</span></>}
      isSelected={(it) => lists[filterOf(it)].includes(it.title)}
      onPick={(it) => onToggle(filterOf(it), it.title)}
      onReset={onReset}
    />
  );
}
