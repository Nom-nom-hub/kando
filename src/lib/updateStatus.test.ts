import { describe, expect, it } from 'vitest';
import { compareVersionStrings, currentUpdateResult, isStaleFailedResult } from './updateStatus';
import type { TeamUpdateHistoryEntry, TeamUpdateStatus } from './team';

function entry(overrides: Partial<TeamUpdateHistoryEntry> = {}): TeamUpdateHistoryEntry {
  return {
    version: '1.2.0',
    at: '2026-12-17T09:00:00Z',
    status: 'failed',
    message: 'Update failed, Kando is still on 1.1.0: the update download failed',
    ...overrides,
  };
}

function status(overrides: Partial<TeamUpdateStatus> = {}): TeamUpdateStatus {
  return {
    hosted: false,
    supported: true,
    checksEnabled: true,
    currentVersion: '1.1.0',
    feedUrl: 'https://example.test/updates.json',
    lastCheckedAt: '',
    available: true,
    dismissed: false,
    latest: null,
    applying: false,
    lastResult: null,
    history: [],
    ...overrides,
  };
}

describe('update result staleness', () => {
  it('compares dotted versions and ignores invalid values', () => {
    expect(compareVersionStrings('1.2.0', '1.2.0')).toBe(0);
    expect(compareVersionStrings('1.2.0', '1.1.9')).toBe(1);
    expect(compareVersionStrings('1.10.0', '1.9.0')).toBe(1);
    expect(compareVersionStrings('v1.2', '1.2.0')).toBe(0);
    expect(compareVersionStrings('1.2.0', 'garbage')).toBeNull();
  });

  it('hides a failed result once the current version equals or passes it', () => {
    const failed = entry({ version: '1.2.0' });
    expect(isStaleFailedResult('1.1.0', failed)).toBe(false);
    expect(isStaleFailedResult('1.2.0', failed)).toBe(true);
    expect(isStaleFailedResult('1.3.0', failed)).toBe(true);
    expect(isStaleFailedResult('1.2.0', entry({ status: 'success', version: '1.2.0' }))).toBe(false);
    expect(isStaleFailedResult('garbage', failed)).toBe(false);
  });

  it('returns null for a stale failed lastResult while keeping history', () => {
    const failed = entry({ version: '1.2.0' });
    const stale = status({
      currentVersion: '1.2.0',
      lastResult: failed,
      history: [failed, entry({ version: '1.1.0', status: 'success' })],
    });
    expect(currentUpdateResult(stale)).toBeNull();
    expect(stale.history).toHaveLength(2);
  });

  it('keeps a current failure, a successful result and a cleared result', () => {
    const failed = entry({ version: '1.2.0' });
    expect(currentUpdateResult(status({ currentVersion: '1.1.0', lastResult: failed }))).toEqual(
      failed,
    );
    const success = entry({ version: '1.2.0', status: 'success', message: 'Updated to Kando 1.2.0.' });
    expect(
      currentUpdateResult(status({ currentVersion: '1.2.0', lastResult: success })),
    ).toEqual(success);
    expect(currentUpdateResult(status({ currentVersion: '1.1.0', lastResult: null }))).toBeNull();
  });
});
