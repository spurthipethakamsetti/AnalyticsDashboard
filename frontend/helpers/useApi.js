import { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import { getJson, toQuery } from './client.js';

// ---- Live refresh: one shared clock for every panel --------------------------------------------------------------
// Every REFRESH_MS the page quietly re-asks the API (only while the tab is visible), and right away when the tab
// comes back into view. The server answers from its cache unless the data has changed, so this costs Snowflake nothing
// while nothing new has arrived.
export const REFRESH_MS = 30_000;
let tick = 0;
let timer = null;
const listeners = new Set();
const bump = () => {
  tick += 1;
  listeners.forEach((l) => l());
};
const onVisible = () => document.visibilityState === 'visible' && bump();

function subscribe(listener) {
  listeners.add(listener);
  if (!timer) {
    timer = setInterval(onVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', onVisible);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      timer = null;
    }
  };
}
const getTick = () => tick;

/**
 * Fetches `path` with `params` whenever they change. Stale requests are aborted,
 * and the previous data stays in place while a refetch runs (loading=true), so
 * the layout never jumps. Pass enabled=false to wait for a prerequisite.
 * The data is also refreshed in the background (see REFRESH_MS): the screen only re-renders when the
 * answer actually changed, and a failed background refresh keeps showing the last good data.
 */
export function useApi(path, params, { enabled = true } = {}) {
  const key = enabled ? `${path}?${toQuery(params)}` : null;
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(key) });
  const [attempt, setAttempt] = useState(0);
  const refreshTick = useSyncExternalStore(subscribe, getTick);

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    getJson(path, params, controller.signal)
      .then((data) => setState({ data, error: null, loading: false }))
      .catch((error) => {
        if (error.name === 'AbortError') return;
        setState((s) => ({ ...s, error, loading: false }));
      });
    return () => controller.abort();
    // `key` encodes path + params; `attempt` re-runs on retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  useEffect(() => {
    if (!key || refreshTick === 0) return undefined;
    const controller = new AbortController();
    getJson(path, params, controller.signal)
      .then((data) => setState((s) => (JSON.stringify(s.data) === JSON.stringify(data) && !s.error ? s : { data, error: null, loading: false })))
      .catch(() => {}); // keep showing the last good data
    return () => controller.abort();
    // Runs on each tick only; a change of `key` is handled by the effect above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
