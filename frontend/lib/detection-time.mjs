/** @param {Date} instant */
export function localDateTime(instant) {
  const local = new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 19) };
}

/** @param {string} time */
export function normalizeTime(time) {
  const parts = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(time.trim());
  if (!parts || Number(parts[1]) > 23) return undefined;
  return parts[1].padStart(2, '0') + ':' + parts[2] + ':' + (parts[3] ?? '00');
}

/** @param {string} date @param {string} time */
export function detectionTimestamp(date, time) {
  const normalized = normalizeTime(time);
  if (!normalized || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const instant = new Date(date + 'T' + normalized);
  if (!Number.isFinite(instant.getTime())) return undefined;
  const local = localDateTime(instant);
  return local.date === date && local.time === normalized ? instant.toISOString() : undefined;
}
