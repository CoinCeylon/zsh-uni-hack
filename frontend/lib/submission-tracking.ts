export type Tracking = { id: string; trackingToken: string };

type TrackingStorage = Pick<Storage, 'getItem' | 'setItem'>;

function trackingKey(username: string): string {
  return 'shield-tracking:' + username;
}

export function readTracking(storage: TrackingStorage, username: string): Tracking[] {
  try {
    const stored: unknown = JSON.parse(storage.getItem(trackingKey(username)) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((item): item is Tracking => typeof item?.id === 'string' && typeof item?.trackingToken === 'string')
      : [];
  } catch (cause) {
    if (cause instanceof SyntaxError || cause instanceof DOMException) return [];
    throw cause;
  }
}

export function saveTracking(
  storage: TrackingStorage, username: string, accepted: Tracking, current: Tracking[],
): Tracking[] {
  const entries = new Map<string, Tracking>();
  for (const entry of [accepted, ...readTracking(storage, username), ...current]) {
    if (!entries.has(entry.id)) entries.set(entry.id, entry);
  }
  const next = Array.from(entries.values()).slice(0, 25);
  try {
    storage.setItem(trackingKey(username), JSON.stringify(next));
  } catch (cause) {
    if (!(cause instanceof DOMException)) throw cause;
  }
  return next;
}
