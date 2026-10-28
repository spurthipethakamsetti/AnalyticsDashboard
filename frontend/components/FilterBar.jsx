import { useEffect, useState } from 'react';
import { Popover } from './Popover.jsx';
import { getJson } from '../helpers/client.js';
import { formatRange } from '../helpers/format.js';
import { PRESETS, activeFilterCount } from '../helpers/filters.js';

const SELECTS = [
  { key: 'platform', label: 'Platform', options: 'platforms' },
  { key: 'country', label: 'Country', options: 'countries' },
  { key: 'mediaType', label: 'Media type', options: 'mediaTypes' },
  { key: 'streamingType', label: 'Live / VOD', options: 'streamingTypes' },
  { key: 'accessType', label: 'Plan', options: 'accessTypes' },
  { key: 'genre', label: 'Genre', options: 'genres' },
  { key: 'network', label: 'Network', options: 'networks' },
];
const SEARCHES = [
  { key: 'title', label: 'Title', endpoint: '/api/search/titles' },
  { key: 'series', label: 'Series', endpoint: '/api/search/series' },
];

function DateRange({ state, actions, range, bounds }) {
  const [from, setFrom] = useState(range?.from ?? '');
  const [to, setTo] = useState(range?.to ?? '');
  const preset = PRESETS.find((p) => p.id === state.preset);
  const valid = from && to && from <= to;
  const label = (
    <>
      <strong>{preset ? preset.label : 'Custom range'}</strong>
      {range && <span className="hint">{formatRange(range.from, range.to)}</span>}
    </>
  );
  return (
    <Popover label={label} ariaLabel="Date range">
      {(close) => (
        <>
          {PRESETS.map((p) => (
            <button key={p.id} type="button" className="option" onClick={() => { actions.setPreset(p.id); close(); }}>
              <span className="check" aria-hidden="true">{state.preset === p.id ? '✓' : ''}</span>
              {p.label}
            </button>
          ))}
          <hr />
          <div className="custom-range">
            <label>From<input type="date" value={from} min={bounds?.min} max={to || bounds?.max} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>To<input type="date" value={to} min={from || bounds?.min} max={bounds?.max} onChange={(e) => setTo(e.target.value)} /></label>
            <button type="button" className="btn" disabled={!valid} onClick={() => { actions.setCustom(from, to); close(); }}>Apply custom range</button>
          </div>
        </>
      )}
    </Popover>
  );
}

function MultiSelect({ spec, options, selected, onToggle }) {
  return (
    <Popover label={spec.label} count={selected.length}>
      {(options ?? []).length === 0 && <div className="state">No options</div>}
      {(options ?? []).map((o) => (
        <button key={o.value} type="button" className="option" aria-pressed={selected.includes(o.value)} onClick={() => onToggle(o.value)}>
          <span className="check" aria-hidden="true">{selected.includes(o.value) ? '✓' : ''}</span>
          {o.label}
        </button>
      ))}
    </Popover>
  );
}

function SearchPicker({ spec, selected, onToggle }) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const t = setTimeout(() => {
      getJson(spec.endpoint, { q, limit: 20 }, controller.signal)
        .then((r) => { setItems(r.items); setFailed(false); })
        .catch((e) => e.name !== 'AbortError' && setFailed(true));
    }, 250);
    return () => { clearTimeout(t); controller.abort(); };
  }, [q, spec.endpoint]);

  return (
    <Popover label={spec.label} count={selected.length}>
      <div className="custom-range">
        <input className="search-input" type="search" placeholder={`Search ${spec.label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${spec.label}`} />
      </div>
      {failed && <div className="state" role="alert">Search failed. Try again.</div>}
      {!failed && items.length === 0 && <div className="state">No matches</div>}
      {items.map((name) => (
        <button key={name} type="button" className="option" aria-pressed={selected.includes(name)} onClick={() => onToggle(name)}>
          <span className="check" aria-hidden="true">{selected.includes(name) ? '✓' : ''}</span>
          {name}
        </button>
      ))}
    </Popover>
  );
}

/** `simple` shows only the date range (and any active filter chips); the full set of filters lives in Advanced mode. */
export function FilterBar({ state, actions, options, range, simple = false }) {
  const labelOf = (key, value) => {
    const spec = SELECTS.find((s) => s.key === key);
    return spec ? (options?.[spec.options] ?? []).find((o) => o.value === value)?.label ?? value : value;
  };
  const chips = [...SELECTS, ...SEARCHES].flatMap((s) => state.lists[s.key].map((value) => ({ key: s.key, group: s.label, value })));

  return (
    <div>
      <div className="filters" role="group" aria-label="Filters">
        <DateRange key={`${range?.from}-${range?.to}`} state={state} actions={actions} range={range} bounds={options?.dateBounds} />
        {!simple && SELECTS.map((s) => (
          <MultiSelect key={s.key} spec={s} options={options?.[s.options]} selected={state.lists[s.key]} onToggle={(v) => actions.toggle(s.key, v)} />
        ))}
        {!simple && SEARCHES.map((s) => (
          <SearchPicker key={s.key} spec={s} selected={state.lists[s.key]} onToggle={(v) => actions.toggle(s.key, v)} />
        ))}
        {activeFilterCount(state) > 0 && <button type="button" className="btn link" onClick={actions.clear}>Clear all</button>}
      </div>
      {chips.length > 0 && (
        <div className="chips" style={{ marginTop: 8 }} aria-label="Active filters">
          {chips.map((c) => (
            <span className="chip" key={`${c.key}:${c.value}`}>
              {c.group}: {labelOf(c.key, c.value)}
              <button type="button" aria-label={`Remove ${c.group} filter ${labelOf(c.key, c.value)}`} onClick={() => actions.toggle(c.key, c.value)}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
