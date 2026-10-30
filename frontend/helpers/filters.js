import { useEffect, useMemo, useReducer } from 'react';
import { addDays } from './format.js';

export const LIST_KEYS = ['platform', 'country', 'title', 'series', 'mediaType', 'streamingType', 'accessType', 'genre', 'network'];
export const PRESETS = [
  { id: '7', label: 'Last 7 days', days: 7 },
  { id: '14', label: 'Last 14 days', days: 14 },
  { id: '28', label: 'Last 28 days', days: 28 },
  { id: '90', label: 'Last 90 days', days: 90 },
  { id: 'all', label: 'All data', days: null },
];
const METRIC_KEYS = ['views', 'minutes', 'viewers', 'impressions', 'revenue', 'completion', 'subscribers', 'latest', 'revenuePerViewer'];
const GROWTH_KEYS = ['overall', 'new', 'cancelled'];
const GRAINS = ['day', 'week', 'month'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'content', label: 'Content' },
  { id: 'audience', label: 'Audience' },
  { id: 'revenue', label: 'Revenue' },
];
const ADV_KEYS = ['platform', 'country', 'genre', 'network', 'media_type', 'streaming_type', 'access_type', 'series', 'title'];

const emptyLists = () => Object.fromEntries(LIST_KEYS.map((k) => [k, []]));
// `tab` is the visible section; `adv` is the breakdown shown in Advanced mode (null = normal view).
export const initialState = { preset: '28', from: null, to: null, metric: 'views', grain: 'day', tab: 'overview', growth: 'overall', adv: null, lists: emptyLists() };

export function parseSearch(search) {
  const p = new URLSearchParams(search);
  const s = { ...initialState, lists: emptyLists() };
  const preset = p.get('range');
  if (PRESETS.some((x) => x.id === preset)) s.preset = preset;
  if (ISO.test(p.get('from') ?? '') && ISO.test(p.get('to') ?? '')) Object.assign(s, { preset: 'custom', from: p.get('from'), to: p.get('to') });
  if (METRIC_KEYS.includes(p.get('metric'))) s.metric = p.get('metric');
  if (GRAINS.includes(p.get('grain'))) s.grain = p.get('grain');
  if (TABS.some((t) => t.id === p.get('tab'))) s.tab = p.get('tab');
  if (GROWTH_KEYS.includes(p.get('growth'))) s.growth = p.get('growth');
  if (ADV_KEYS.includes(p.get('adv'))) s.adv = p.get('adv');
  for (const k of LIST_KEYS) s.lists[k] = (p.get(k) ?? '').split(',').filter(Boolean);
  return s;
}

export function toSearch(state) {
  const p = new URLSearchParams();
  if (state.preset === 'custom') {
    p.set('from', state.from);
    p.set('to', state.to);
  } else if (state.preset !== initialState.preset) p.set('range', state.preset);
  if (state.metric !== initialState.metric) p.set('metric', state.metric);
  if (state.grain !== initialState.grain) p.set('grain', state.grain);
  if (state.tab !== initialState.tab) p.set('tab', state.tab);
  if (state.growth !== initialState.growth) p.set('growth', state.growth);
  if (state.adv) p.set('adv', state.adv);
  for (const k of LIST_KEYS) if (state.lists[k].length) p.set(k, state.lists[k].join(','));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Concrete { from, to } for the state, anchored to the last day in the data (not today). */
export function resolveRange(state, bounds) {
  if (state.preset === 'custom') return { from: state.from, to: state.to };
  if (!bounds?.max) return null;
  const preset = PRESETS.find((x) => x.id === state.preset) ?? PRESETS[2];
  if (preset.days === null) return { from: bounds.min, to: bounds.max };
  const from = addDays(bounds.max, -(preset.days - 1));
  return { from: from < bounds.min ? bounds.min : from, to: bounds.max };
}

export function reducer(state, action) {
  switch (action.type) {
    case 'preset':
      return { ...state, preset: action.id, from: null, to: null };
    case 'custom':
      return { ...state, preset: 'custom', from: action.from, to: action.to };
    case 'metric':
      return { ...state, metric: action.metric };
    case 'grain':
      return { ...state, grain: action.grain };
    case 'growth':
      return { ...state, growth: action.growth };
    case 'tab':
      return { ...state, tab: action.tab, adv: null };
    case 'adv':
      return { ...state, adv: action.dim };
    case 'toggle': {
      const cur = state.lists[action.key];
      const next = cur.includes(action.value) ? cur.filter((v) => v !== action.value) : [...cur, action.value];
      return { ...state, lists: { ...state.lists, [action.key]: next } };
    }
    case 'set':
      return { ...state, lists: { ...state.lists, [action.key]: action.values } };
    case 'clear':
      return { ...state, lists: emptyLists() };
    default:
      return state;
  }
}

export const activeFilterCount = (state) => LIST_KEYS.reduce((n, k) => n + state.lists[k].length, 0);

/** Filter state kept in sync with the URL query string, so any view can be shared or reloaded. */
export function useFilters() {
  const [state, dispatch] = useReducer(reducer, undefined, () => parseSearch(window.location.search));
  useEffect(() => {
    const next = `${window.location.pathname}${toSearch(state)}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, '', next);
  }, [state]);
  const actions = useMemo(
    () => ({
      setPreset: (id) => dispatch({ type: 'preset', id }),
      setCustom: (from, to) => dispatch({ type: 'custom', from, to }),
      setMetric: (metric) => dispatch({ type: 'metric', metric }),
      setGrain: (grain) => dispatch({ type: 'grain', grain }),
      setTab: (tab) => dispatch({ type: 'tab', tab }),
      setGrowth: (growth) => dispatch({ type: 'growth', growth }),
      setAdv: (dim) => dispatch({ type: 'adv', dim }),
      toggle: (key, value) => dispatch({ type: 'toggle', key, value }),
      setList: (key, values) => dispatch({ type: 'set', key, values }),
      clear: () => dispatch({ type: 'clear' }),
    }),
    [],
  );
  return [state, actions];
}

/** The filter part of the state as API query params. */
export const filterParams = (state, range) => ({ ...range, ...state.lists });
