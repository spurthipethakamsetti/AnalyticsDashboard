/** Error carrying the API's { code, message, requestId } contract. */
export class ApiError extends Error {
  constructor(message, { code = 'NETWORK_ERROR', status = 0, requestId } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

/** Query string with stable key order; arrays become comma lists; empty values are dropped. */
export function toQuery(params = {}) {
  const parts = [];
  for (const key of Object.keys(params).sort()) {
    let v = params[key];
    if (Array.isArray(v)) v = [...v].sort().join(',');
    if (v === undefined || v === null || v === '' || v === false) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(v === true ? '1' : v)}`);
  }
  return parts.join('&');
}

async function request(url, init) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the server. Check that the API is running.');
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    const e = body?.error;
    throw new ApiError(e?.message ?? `Request failed (${res.status}).`, { code: e?.code, status: res.status, requestId: e?.requestId });
  }
  return body;
}

export function getJson(path, params, signal) {
  const qs = toQuery(params);
  return request(qs ? `${path}?${qs}` : path, { signal, headers: { Accept: 'application/json' } });
}

export function postJson(path, body, signal) {
  return request(path, { method: 'POST', signal, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
