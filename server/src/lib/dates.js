const DAY_MS = 86_400_000;

const toUtc = (iso) => new Date(`${iso}T00:00:00Z`);
export const toIso = (d) => d.toISOString().slice(0, 10);

export function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = toUtc(s);
  return !Number.isNaN(d.getTime()) && toIso(d) === s;
}

export function addDays(iso, n) {
  return toIso(new Date(toUtc(iso).getTime() + n * DAY_MS));
}

/** Inclusive number of days in [from, to]. */
export function daySpan(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS) + 1;
}

/** The equally long period immediately before [from, to]. */
export function previousPeriod(from, to) {
  const len = daySpan(from, to);
  const prevTo = addDays(from, -1);
  return { from: addDays(prevTo, -(len - 1)), to: prevTo, days: len };
}

/** All ISO dates in [from, to]. */
export function eachDay(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Last day covered by the bucket that starts on `start` (grain: day | week | month). */
export function bucketEnd(start, grain) {
  if (grain === 'week') return addDays(start, 6);
  if (grain === 'month') {
    const [y, m] = start.split('-').map(Number);
    return toIso(new Date(Date.UTC(y, m, 0)));
  }
  return start;
}
