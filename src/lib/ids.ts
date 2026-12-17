export function makeId(prefix: string): string {
  const cryptoApi = globalThis.crypto;
  const raw =
    cryptoApi && typeof cryptoApi.randomUUID === 'function'
      ? cryptoApi.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${raw}`;
}

export function normalizeTitle(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Returns an ISO timestamp strictly later than `previous` when possible. */
export function nextIso(previous?: string): string {
  const now = Date.now();
  const previousMs = previous ? Date.parse(previous) : Number.NaN;
  const nextMs = Number.isFinite(previousMs) && previousMs >= now ? previousMs + 1 : now;
  return new Date(nextMs).toISOString();
}
