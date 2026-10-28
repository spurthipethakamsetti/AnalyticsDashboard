import { Panel } from './Panel.jsx';
import { useApi } from '../helpers/useApi.js';
import { formatCompact, formatFull, metricLabel } from '../helpers/format.js';

const PLANS = [
  { plan: 'Ad-supported', cls: 'seg-1' },
  { plan: 'Subscription', cls: 'seg-2' },
];
const NAMES = { Movie: 'Movies', Episode: 'Episodes', Clip: 'Clips', Live: 'Live' };
const ADDITIVE = ['views', 'minutes', 'viewers', 'impressions', 'revenue']; // averages cannot be stacked

/** "Views by content type": one bar per media type, split by plan (like followers / non-followers). */
export function ContentTypeBars({ params, metric, selected, onToggle, onReset, enabled }) {
  const { mediaType: _m, accessType: _a, ...rest } = params ?? {};
  const m = ADDITIVE.includes(metric) ? metric : 'views';
  const [ads, subs] = PLANS.map(({ plan }) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useApi('/api/breakdown', { ...rest, by: 'media_type', metric: m, limit: 10, accessType: [plan] }, { enabled }),
  );
  const query = {
    data: ads.data && subs.data ? {} : null,
    error: ads.error ?? subs.error,
    loading: ads.loading || subs.loading,
    reload: () => { ads.reload(); subs.reload(); },
  };

  const byType = new Map();
  [ads, subs].forEach((q, i) => {
    for (const it of q.data?.items ?? []) byType.set(it.key, { ...byType.get(it.key), key: it.key, [PLANS[i].cls]: it.value });
  });
  const rows = [...byType.values()]
    .map((r) => ({ ...r, total: (r['seg-1'] ?? 0) + (r['seg-2'] ?? 0) }))
    .sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const total = rows.reduce((s, r) => s + r.total, 0);

  return (
    <Panel title={`${metricLabel(m)} by content type`} query={query} isEmpty={rows.length === 0 || total === 0} onReset={onReset}>
      <div className="type-total"><span>Total</span><strong>{formatFull(m, total)}</strong></div>
      <div className="legend" aria-label="Legend">
        {PLANS.map((p) => <span key={p.plan}><span className={`dot ${p.cls}`} aria-hidden="true" />{p.plan}</span>)}
      </div>
      <div className="type-bars">
        {rows.map((r) => (
          <button key={r.key} type="button" className="type-row" aria-pressed={selected.includes(r.key)} onClick={() => onToggle(r.key)}
            title={PLANS.map((p) => `${p.plan}: ${formatFull(m, r[p.cls] ?? 0)}`).join(' · ')}>
            <span className="name">{NAMES[r.key] ?? r.key}</span>
            <span className="val">{formatCompact(m, r.total)}</span>
            <span className="type-track">
              {PLANS.map((p) => <span key={p.plan} className={`type-seg ${p.cls}`} style={{ width: `${((r[p.cls] ?? 0) / max) * 100}%` }} />)}
            </span>
          </button>
        ))}
      </div>
    </Panel>
  );
}
