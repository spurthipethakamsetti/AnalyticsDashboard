import { useState } from 'react';
import { Panel } from './Panel.jsx';
import { Poster } from './Poster.jsx';
import { useApi } from '../helpers/useApi.js';
import { PILL_LABELS } from '../helpers/dims.js';
import { ageLabel, formatCompact, formatFull } from '../helpers/format.js';

const STEP = 10;
const MAX = 50;

/** The titles people watched, newest or best first. Click a row to filter everything to that title. */
export function ContentList({ params, sort, now, selected, onToggle, onReset, enabled }) {
  const [limit, setLimit] = useState(STEP);
  const { title: _own, ...rest } = params ?? {};
  const by = sort in PILL_LABELS ? sort : 'views';
  const big = by === 'latest' ? 'views' : by; // the number on the right: the sort metric (views when sorting by newest)
  const query = useApi('/api/top-titles', { ...rest, metric: by, limit }, { enabled });
  const items = query.data?.items ?? [];

  return (
    <Panel title="Content" hint="Click a title to filter everything to it" query={query} isEmpty={items.length === 0} onReset={onReset} className="flat">
      <ul className="content-list">
        {items.map((t) => (
          <li key={t.mediaId}>
            <button type="button" className="content-row" aria-pressed={selected.includes(t.title)} onClick={() => onToggle(t.title)}>
              <Poster className="thumb" src={t.thumbnail} title={t.title} />
              <span className="content-main">
                <span className="content-title">{t.title}</span>
                <span className="content-meta">{t.genre} · {t.mediaType} · {ageLabel(t.published, now)}</span>
                <span className="content-stats">
                  <span title="Unique viewers"><b>{formatCompact('viewers', t.viewers)}</b> viewers</span>
                  <span title="Watch time in hours"><b>{formatCompact('minutes', t.minutes)}</b> h</span>
                  <span title="Average share of the title watched"><b>{formatCompact('completion', t.completion)}</b> watched</span>
                  <span title="Ad revenue"><b>{formatCompact('revenue', t.revenue)}</b></span>
                </span>
              </span>
              <span className="content-big" title={formatFull(big, t[big])}>
                <strong>{formatCompact(big, t[big])}</strong>
                <small>{PILL_LABELS[big]}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {items.length === limit && limit < MAX && (
        <button type="button" className="btn see-more" onClick={() => setLimit((n) => Math.min(MAX, n + STEP))}>Show more</button>
      )}
    </Panel>
  );
}
