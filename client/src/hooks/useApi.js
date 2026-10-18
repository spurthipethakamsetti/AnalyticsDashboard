import { useEffect, useState, useCallback } from 'react';
import { getJson, toQuery } from '../api/client.js';

/**
 * Fetches `path` with `params` whenever they change. Stale requests are aborted,
 * and the previous data stays in place while a refetch runs (loading=true), so
 * the layout never jumps. Pass enabled=false to wait for a prerequisite.
 */
export function useApi(path, params, { enabled = true } = {}) {
  const key = enabled ? `${path}?${toQuery(params)}` : null;
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(key) });
  const [attempt, setAttempt] = useState(0);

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

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
