import { describe, expect, it } from 'vitest';
import type { Board } from '../types';
import { inviteUrlFor, isTeamReadOnly, isTeamServed, roleLabel, teamHasFeature, type TeamEntitlements } from './team';
import { normalizeServerUrl } from '../components/TeamDialog';

function makeBoard(
  visibility: 'workspace' | 'private',
  roles: Record<string, string> = {},
): Board {
  return { visibility, permissions: { roles } } as unknown as Board;
}

describe('team helpers', () => {
  it('detects team mode only when the server flag is present', () => {
    expect(isTeamServed()).toBe(false);
  });

  it('builds invite links from KANDO_BASE_URL when set, otherwise the page', () => {
    expect(inviteUrlFor('/invite/token-1', 'https://kando.example.com/')).toBe(
      'https://kando.example.com/invite/token-1',
    );
    expect(inviteUrlFor('/invite/token-2', 'http://192.168.1.20:8080')).toBe(
      'http://192.168.1.20:8080/invite/token-2',
    );
    expect(inviteUrlFor('/invite/token-3', '')).toBe('/invite/token-3');
  });

  it('normalizes server addresses', () => {
    expect(normalizeServerUrl('192.168.1.20:8080')).toBe('http://192.168.1.20:8080');
    expect(normalizeServerUrl('http://localhost:8080/')).toBe('http://localhost:8080');
    expect(normalizeServerUrl(' https://team.example.com/kando/ ')).toBe(
      'https://team.example.com/kando',
    );
    expect(normalizeServerUrl('')).toBeNull();
    expect(normalizeServerUrl('ftp://example.com')).toBeNull();
  });

  it('checks feature entitlements and keeps local mode full', () => {
    expect(teamHasFeature(null, 'advanced-automation')).toBe(true);
    const free = { features: ['boards', 'basic-automation'] } as TeamEntitlements;
    expect(teamHasFeature(free, 'basic-automation')).toBe(true);
    expect(teamHasFeature(free, 'advanced-automation')).toBe(false);
    const team = { features: ['boards', 'advanced-automation', 'unlimited-users'] } as TeamEntitlements;
    expect(teamHasFeature(team, 'advanced-automation')).toBe(true);
  });

  it('labels workspace roles', () => {
    expect(roleLabel('Admin')).toBe('Admin');
    expect(roleLabel('Member')).toBe('Member');
    expect(roleLabel('Observer')).toBe('Observer');
    expect(roleLabel('Guest')).toBe('Guest');
    expect(roleLabel(null)).toBe('');
  });

  it('lets Admins edit every board', () => {
    expect(isTeamReadOnly('Admin', 'u1', makeBoard('private'))).toBe(false);
    expect(isTeamReadOnly('Admin', 'u1', makeBoard('workspace', { u1: 'guest' }))).toBe(false);
  });

  it('keeps Observers and Guests read-only on every board', () => {
    expect(isTeamReadOnly('Observer', 'u1', makeBoard('workspace'))).toBe(true);
    expect(isTeamReadOnly('Guest', 'u1', makeBoard('workspace', { u1: 'admin' }))).toBe(true);
  });

  it('applies board visibility and role overrides to Members', () => {
    expect(isTeamReadOnly('Member', 'u1', makeBoard('workspace'))).toBe(false);
    expect(isTeamReadOnly('Member', 'u1', makeBoard('workspace', { u1: 'observer' }))).toBe(true);
    expect(isTeamReadOnly('Member', 'u1', makeBoard('workspace', { u1: 'guest' }))).toBe(true);
    expect(isTeamReadOnly('Member', 'u1', makeBoard('private'))).toBe(true);
    expect(isTeamReadOnly('Member', 'u1', makeBoard('private', { u1: 'member' }))).toBe(false);
    expect(isTeamReadOnly('Member', 'u1', makeBoard('private', { u1: 'admin' }))).toBe(false);
    expect(isTeamReadOnly('Member', 'u2', makeBoard('private', { u2: 'observer' }))).toBe(true);
  });
});
