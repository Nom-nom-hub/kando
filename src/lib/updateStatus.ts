import type { TeamUpdateHistoryEntry, TeamUpdateStatus } from './team';

function parseVersion(raw: string | null | undefined): number[] | null {
  const value = (raw ?? '').trim().replace(/^v/i, '').split(/[+-]/)[0];
  if (!value) return null;
  const parts = value.split('.');
  if (parts.length === 0 || parts.length > 3) return null;
  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    numbers.push(Number(part));
  }
  while (numbers.length < 3) numbers.push(0);
  return numbers;
}

/** Compare two dotted versions. Returns null if either value is not numeric. */
export function compareVersionStrings(a: string | null | undefined, b: string | null | undefined): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] > right[index] ? 1 : -1;
  }
  return 0;
}

/**
 * A failed update result is stale once the running version has caught up with
 * (or passed) the version that failed. It stays in History, but must not be
 * presented as the current result.
 */
export function isStaleFailedResult(
  currentVersion: string | null | undefined,
  result: TeamUpdateHistoryEntry | null | undefined,
): boolean {
  if (!result || result.status !== 'failed') return false;
  const cmp = compareVersionStrings(currentVersion, result.version);
  return cmp !== null && cmp >= 0;
}

/** The last result to show in the UI, hiding stale failures. */
export function currentUpdateResult(
  status: Pick<TeamUpdateStatus, 'currentVersion' | 'lastResult'> | null | undefined,
): TeamUpdateHistoryEntry | null {
  const result = status?.lastResult ?? null;
  if (!result) return null;
  if (isStaleFailedResult(status?.currentVersion, result)) return null;
  return result;
}
