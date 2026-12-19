import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Board, KandoState, Workspace, WorkspaceRole } from '../types';
import { migrateState } from './migration';
import {
  applyLocalChanges,
  boardKey,
  computeBoardChanges,
  hasBoardChanges,
  type BoardChanges,
  type BoardSyncConflict,
} from './boardSync';

/* -------------------------------------------------------------------------- */
/* Types                                                                       */
/* -------------------------------------------------------------------------- */

export interface TeamUser {
  id: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  emailVerified?: boolean;
  operator?: boolean;
}

export interface TeamServerInfo {
  name: string;
  signupOpen: boolean;
  signupMode?: 'open' | 'closed' | 'waitlist';
  needsSetup: boolean;
  version: string;
  team: boolean;
  mode?: 'hosted' | 'selfhosted';
  ownerPro?: boolean;
  billingProvider?: string;
  testMode?: boolean;
  billingNote?: string;
  setupComplete?: boolean;
  serverUrl?: string;
  lanUrls?: string[];
  listenPort?: number;
  boundLocalOnly?: boolean;
  bindCommand?: string;
}

export interface TeamSetupStatus {
  hosted: boolean;
  needsSetup: boolean;
  setupComplete: boolean;
  serverName: string;
  signupOpen: boolean;
  serverUrl: string;
  lanUrls: string[];
  listenPort?: number;
  boundLocalOnly?: boolean;
  bindCommand?: string;
  version: string;
  authenticated: boolean;
  isAdmin: boolean;
}

export interface TeamEntitlements {
  activeUsers: number;
  limit: number;
  freeLimit: number;
  activeWindowDays: number;
  licensed: boolean;
  customer?: string;
  expires?: string;
  overLimit: boolean;
  notice?: string;
  licenseProblem?: string;
  plan?: string;
  planName?: string;
  planStatus?: string;
  planPriceLabel?: string;
  features?: string[];
  userPlan?: string;
  userPlanName?: string;
  userPlanStatus?: string;
  userPlanPriceLabel?: string;
  proActive?: boolean;
  ownerMode?: boolean;
}

export interface TeamNotification {
  id: string;
  workspaceId: string;
  userId: string;
  type: string;
  text: string;
  boardId: string;
  cardId: string;
  actorId: string;
  actorName: string;
  createdAt: string;
  readAt: string;
}

export interface TeamPresenceUser {
  userId: string;
  name: string;
  boardId: string;
}

export interface TeamSyncResponse {
  authenticated: boolean;
  user: TeamUser;
  role: WorkspaceRole;
  server: TeamServerInfo;
  state: KandoState;
  revisions: Record<string, number>;
  unread: number;
  entitlements: TeamEntitlements;
  presence: TeamPresenceUser[];
  serverTime: string;
}

export interface TeamAuthResponse {
  authenticated: boolean;
  user: TeamUser;
  role: WorkspaceRole;
  server: TeamServerInfo;
  workspace?: { id: string; name: string };
  verificationSent?: boolean;
  waitlisted?: boolean;
  message?: string;
}

export interface TeamInviteInfo {
  token: string;
  email: string;
  role: WorkspaceRole;
  workspaceName: string;
  server: TeamServerInfo;
}

export interface TeamBoardUpdateResponse {
  board: Board;
  revision: number;
  updatedBy: string;
  updatedAt: string;
  stale: boolean;
  previousUpdatedBy?: string;
  conflicts?: BoardSyncConflict[];
  baseChanged?: boolean;
}

export interface TeamUploadedAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  createdAt: string;
}

export interface TeamApiToken {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string;
  revokedAt: string;
  active: boolean;
}

export interface TeamAdminMember {
  id: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  disabled: boolean;
  active: boolean;
  online: boolean;
  createdAt: string;
  lastLoginAt: string;
  lastSeenAt: string;
}

export interface TeamAdminInvite {
  token: string;
  email: string;
  role: WorkspaceRole;
  createdAt: string;
  expiresAt: string;
  path: string;
  invitedById: string;
}

export interface TeamAdminBackup {
  name: string;
  size: number;
  modifiedAt: string;
}

export interface TeamUpdateChangeSection {
  heading?: string;
  items: string[];
}

export interface TeamUpdateRelease {
  version: string;
  date: string;
  title: string;
  summary: string;
  changes: TeamUpdateChangeSection[];
  migrations?: string[];
}

export interface TeamUpdateHistoryEntry {
  version: string;
  title?: string;
  at: string;
  status: 'success' | 'failed';
  message: string;
  reason?: string;
  backup?: string;
}

export interface TeamUpdateStatus {
  hosted: boolean;
  supported: boolean;
  checksEnabled?: boolean;
  feedDisabled?: boolean;
  currentVersion: string;
  platform?: string;
  feedUrl: string;
  lastCheckedAt: string;
  available: boolean;
  dismissed: boolean;
  latest: TeamUpdateRelease | null;
  applying: boolean;
  applyingVersion?: string;
  lastResult: TeamUpdateHistoryEntry | null;
  history: TeamUpdateHistoryEntry[];
  checkMessage?: string;
}

export interface TeamLicenseInfo {
  valid: boolean;
  reason?: string;
  customer?: string;
  plan?: string;
  seats?: number;
  expires?: string;
}

export interface TeamAdminOverview {
  server: TeamServerInfo;
  settings: { serverName: string; signupOpen: boolean; workspaceName?: string; signupMode?: string };
  members: TeamAdminMember[];
  invites: TeamAdminInvite[];
  entitlements: TeamEntitlements;
  license: { key: string; info: TeamLicenseInfo };
  backups: TeamAdminBackup[];
  you: { id: string };
  hosted?: boolean;
  workspace?: { id: string; name: string };
}

export interface TeamAccessListen {
  host: string;
  displayHost: string;
  port: number;
  bindAddress: string;
  localhostOnly: boolean;
  allInterfaces: boolean;
  loopbackUrl: string;
  bindCommand: string;
  envHint: string;
  windowsEnvHint: string;
  hint?: string;
}

export interface TeamAccessAddress {
  url: string;
  ip: string;
  port: number;
  interface: string;
  label: string;
  private: boolean;
  reachable: boolean;
  qr?: string;
}

export interface TeamTailscaleInfo {
  cliFound: boolean;
  connected: boolean;
  addresses: string[];
  dnsName?: string;
  urls: string[];
  magicDnsUrl?: string;
  httpsUrl?: string;
  error?: string;
}

export interface TeamRemoteAccess {
  status: 'off' | 'configured';
  enabled: boolean;
  summary: string;
  httpsBaseUrl: boolean;
  baseUrl?: string;
  tailscale: TeamTailscaleInfo;
}

export interface TeamAdminAccess {
  hosted: boolean;
  listen: TeamAccessListen;
  addresses: TeamAccessAddress[];
  baseUrl?: string;
  currentUrl: string;
  firewallNote: string;
  installNote: string;
  remote: TeamRemoteAccess;
}

export interface TeamPlan {
  id: string;
  name: string;
  priceCents: number;
  priceLabel: string;
  interval: string;
  activeUserLimit: number;
  selfHostedActiveUserLimit: number;
  features: string[];
  featureLabels?: string[];
  available: boolean;
  tagline: string;
}

export interface TeamBillingSubscription {
  plan: string;
  planName: string;
  status: string;
  provider: string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  customerId?: string;
  subscriptionId?: string;
}

export interface TeamBillingInvoice {
  id: string;
  number: string;
  amountCents: number;
  currency: string;
  status: string;
  description: string;
  periodStart: string;
  periodEnd: string;
  createdAt: string;
  url?: string;
}

export interface TeamBillingOverview {
  hosted: boolean;
  plan: TeamPlan;
  subscription: TeamBillingSubscription;
  userSubscription: TeamBillingSubscription;
  entitlements: TeamEntitlements;
  plans: TeamPlan[];
  invoices: TeamBillingInvoice[];
  provider: string;
  testMode: boolean;
  note?: string;
  canManage: boolean;
  canManagePro: boolean;
  license?: { key: string; info: TeamLicenseInfo };
}

export interface TeamCheckoutResponse {
  url: string;
  sessionId: string;
  provider: string;
}

export interface TeamTestSession {
  id: string;
  plan: string;
  planName: string;
  priceLabel: string;
  interval: string;
  amountCents: number;
  currency: string;
  workspace: string;
  successUrl: string;
  cancelUrl: string;
}

export interface TeamLicenseKey {
  id: string;
  workspaceId?: string;
  customer: string;
  email?: string;
  seats: number;
  expires?: string;
  key: string;
  status: 'active' | 'revoked';
  createdAt: string;
  revokedAt?: string;
}

export interface TeamOwnerWorkspace {
  id: string;
  name: string;
  plan: string;
  planName: string;
  status: string;
  activeUsers: number;
  limit: number;
  users: number;
  ownerEmail: string;
  provider?: string;
  customerId?: string;
  subscriptionId?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
}

export interface TeamOwnerSignup {
  id: string;
  email: string;
  displayName: string;
  workspaceName: string;
  status: string;
  createdAt: string;
  decidedAt?: string;
}

export interface TeamEmailOutboxEntry {
  id: string;
  workspaceId: string;
  toEmail: string;
  template: string;
  subject: string;
  body: string;
  status: string;
  error?: string;
  createdAt: string;
  sentAt?: string;
}

export interface TeamOwnerOverview {
  mode: string;
  signupMode: string;
  billing: { provider: string; testMode: boolean; note?: string };
  email: { sender: string };
  seed: { usingDevSeed: boolean };
  totals: { workspaces: number; users: number; activeUsers: number; waiting: number };
  workspaces: TeamOwnerWorkspace[];
  waitingList: TeamOwnerSignup[];
  outbox: TeamEmailOutboxEntry[];
  keys: TeamLicenseKey[];
}

interface TeamBoardEvent {
  board: Board;
  revision: number;
  updatedBy: string;
  userId: string;
  updatedAt?: string;
}

interface TeamBoardDeletedEvent {
  boardId: string;
  userId: string;
  userName: string;
}

interface TeamWorkspaceEvent {
  workspace: Workspace;
  updatedBy: string;
  userId: string;
}

/* -------------------------------------------------------------------------- */
/* API client                                                                  */
/* -------------------------------------------------------------------------- */

export class TeamApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'TeamApiError';
    this.status = status;
  }
}

// The selected workspace is sent on every team API call and on the event
// stream, so the server scopes reads and writes to the workspace on screen.
let activeWorkspaceRequestId = '';

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (activeWorkspaceRequestId) headers['X-Kando-Workspace'] = activeWorkspaceRequestId;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (data && typeof data === 'object' && 'error' in data) {
      const candidate = (data as { error?: unknown }).error;
      if (typeof candidate === 'string' && candidate.trim()) message = candidate;
    }
    throw new TeamApiError(message, response.status);
  }
  return data as T;
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

export const teamApi = {
  health: () => request<TeamServerInfo & { ok: boolean }>('/api/health'),
  setup: () => request<TeamSetupStatus>('/api/setup'),
  setupUpdate: (body: { serverName?: string; signupOpen?: boolean; complete?: boolean }) =>
    request<TeamSetupStatus>('/api/setup', { method: 'PUT', body }),
  me: () =>
    request<{ authenticated: boolean; server: TeamServerInfo; user?: TeamUser; role?: WorkspaceRole }>(
      '/api/auth/me',
    ),
  signup: (body: { email: string; displayName: string; password: string; workspaceName?: string }) =>
    request<TeamAuthResponse>('/api/auth/signup', { method: 'POST', body }),
  verifyEmail: (token: string) =>
    request<{ ok: boolean; verified?: boolean }>('/api/auth/verify', {
      method: 'POST',
      body: { token },
    }),
  resendVerification: () =>
    request<{ ok: boolean; sent?: boolean; alreadyVerified?: boolean }>('/api/auth/verify/resend', {
      method: 'POST',
    }),
  login: (body: { email: string; password: string }) =>
    request<TeamAuthResponse>('/api/auth/login', { method: 'POST', body }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/password', { method: 'POST', body }),
  requestPasswordReset: (email: string) =>
    request<{ ok: boolean; message?: string }>('/api/auth/password-reset', {
      method: 'POST',
      body: { email },
    }),
  confirmPasswordReset: (token: string, password: string) =>
    request<{ ok: boolean; message?: string }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: { token, password },
    }),
  updateProfile: (displayName: string) =>
    request<{ user: TeamUser }>('/api/auth/me', { method: 'PATCH', body: { displayName } }),
  getInvite: (token: string) => request<TeamInviteInfo>(`/api/invites/${enc(token)}`),
  acceptInvite: (
    token: string,
    body: { email?: string; displayName: string; password: string },
  ) =>
    request<TeamAuthResponse>(`/api/invites/${enc(token)}/accept`, { method: 'POST', body }),
  sync: () => request<TeamSyncResponse>('/api/sync'),
  createWorkspace: (name: string) =>
    request<{ workspace: Workspace; role?: WorkspaceRole }>('/api/workspaces', {
      method: 'POST',
      body: { name },
    }),
  createBoard: (board: Board) =>
    request<{ board: Board; revision: number; updatedBy: string }>('/api/boards', {
      method: 'POST',
      body: { board },
    }),
  updateBoard: (
    boardId: string,
    payload: { changes?: BoardChanges; board?: Board; baseRevision: number },
  ) =>
    request<TeamBoardUpdateResponse>(`/api/boards/${enc(boardId)}`, {
      method: 'PUT',
      body: payload,
    }),
  uploadAttachment: async (
    boardId: string,
    cardId: string,
    file: File,
  ): Promise<TeamUploadedAttachment> => {
    const form = new FormData();
    form.append('cardId', cardId);
    form.append('file', file, file.name || 'attachment');
    const response = await fetch(`/api/boards/${enc(boardId)}/attachments`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: activeWorkspaceRequestId
        ? { 'X-Kando-Workspace': activeWorkspaceRequestId }
        : undefined,
      body: form,
    });
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!response.ok) {
      let message = `Could not upload the file (${response.status}).`;
      if (data && typeof data === 'object' && 'error' in data) {
        const candidate = (data as { error?: unknown }).error;
        if (typeof candidate === 'string' && candidate.trim()) message = candidate;
      }
      throw new TeamApiError(message, response.status);
    }
    return (data as { attachment: TeamUploadedAttachment }).attachment;
  },
  deleteBoard: (boardId: string) =>
    request<{ ok: boolean }>(`/api/boards/${enc(boardId)}`, { method: 'DELETE' }),
  updateWorkspace: (workspace: Workspace) =>
    request<{ workspace: Workspace }>('/api/workspace', { method: 'PUT', body: { workspace } }),
  presence: (boardId: string) =>
    request<{ ok: boolean }>('/api/presence', { method: 'POST', body: { boardId } }),
  notifications: () =>
    request<{ notifications: TeamNotification[]; unread: number }>('/api/notifications'),
  readNotification: (id: string) =>
    request<{ ok: boolean; unread: number }>(`/api/notifications/${enc(id)}/read`, {
      method: 'POST',
    }),
  readAllNotifications: () =>
    request<{ ok: boolean; unread: number }>('/api/notifications/read-all', { method: 'POST' }),
  adminOverview: () => request<TeamAdminOverview>('/api/admin/overview'),
  adminAccess: () => request<TeamAdminAccess>('/api/admin/access'),
  adminCreateMember: (body: {
    email: string;
    displayName: string;
    password: string;
    role: WorkspaceRole;
  }) => request<{ member: TeamAdminMember }>('/api/admin/members', { method: 'POST', body }),
  adminUpdateMember: (id: string, body: { role?: WorkspaceRole; disabled?: boolean }) =>
    request<{ member: TeamAdminMember }>(`/api/admin/members/${enc(id)}`, {
      method: 'PATCH',
      body,
    }),
  adminDeleteMember: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/members/${enc(id)}`, { method: 'DELETE' }),
  adminCreateInvite: (body: { email?: string; role: WorkspaceRole }) =>
    request<{ invite: TeamAdminInvite }>('/api/admin/invites', { method: 'POST', body }),
  adminDeleteInvite: (token: string) =>
    request<{ ok: boolean }>(`/api/admin/invites/${enc(token)}`, { method: 'DELETE' }),
  adminUpdateSettings: (body: { serverName?: string; signupOpen?: boolean; licenseKey?: string }) =>
    request<{
      server: TeamServerInfo;
      settings: { serverName: string; signupOpen: boolean };
      entitlements: TeamEntitlements;
      license: TeamAdminOverview['license'];
    }>('/api/admin/settings', { method: 'PUT', body }),
  adminRunBackup: () =>
    request<{ name: string; backups: TeamAdminBackup[] }>('/api/admin/backups/run', {
      method: 'POST',
    }),
  adminRestore: (backup: unknown) =>
    request<{ ok: boolean; counts: Record<string, number>; signedInAs?: TeamUser }>(
      '/api/admin/restore',
      { method: 'POST', body: backup },
    ),
  adminUpdates: () => request<TeamUpdateStatus>('/api/admin/updates'),
  adminUpdatesSettings: (enabled: boolean) =>
    request<TeamUpdateStatus>('/api/admin/updates/settings', {
      method: 'PUT',
      body: { enabled },
    }),
  adminUpdatesCheck: () =>
    request<TeamUpdateStatus>('/api/admin/updates/check', { method: 'POST' }),
  adminUpdatesLater: (version: string) =>
    request<TeamUpdateStatus>('/api/admin/updates/later', { method: 'POST', body: { version } }),
  adminUpdatesApply: (version: string) =>
    request<TeamUpdateStatus>('/api/admin/updates/apply', { method: 'POST', body: { version } }),
  plans: () =>
    request<{ plans: TeamPlan[]; provider: string; testMode: boolean; note?: string; hosted: boolean }>(
      '/api/plans',
    ),
  billing: () => request<TeamBillingOverview>('/api/billing'),
  billingCheckout: (body: { plan: string }) =>
    request<TeamCheckoutResponse>('/api/billing/checkout', { method: 'POST', body }),
  billingPortal: (scope?: 'pro') =>
    request<{ url: string }>('/api/billing/portal', {
      method: 'POST',
      body: scope ? { scope } : undefined,
    }),
  billingCancel: (scope?: 'pro') =>
    request<{ ok: boolean; cancelAtPeriodEnd?: boolean; canceled?: boolean }>('/api/billing/cancel', {
      method: 'POST',
      body: scope ? { scope } : undefined,
    }),
  testSession: (id: string) =>
    request<{ session: TeamTestSession }>(`/api/billing/test/session/${enc(id)}`),
  testSessionComplete: (id: string) =>
    request<{ ok: boolean; url: string }>(`/api/billing/test/session/${enc(id)}/complete`, {
      method: 'POST',
    }),
  testSessionFail: (id: string) =>
    request<{ ok: boolean; status: string }>(`/api/billing/test/session/${enc(id)}/fail`, {
      method: 'POST',
    }),
  testRenew: (scope?: 'pro') =>
    request<{ ok: boolean }>('/api/billing/test/renew', {
      method: 'POST',
      body: scope ? { scope } : undefined,
    }),
  testFail: (scope?: 'pro') =>
    request<{ ok: boolean }>('/api/billing/test/fail', {
      method: 'POST',
      body: scope ? { scope } : undefined,
    }),
  testCancel: (scope?: 'pro') =>
    request<{ ok: boolean }>('/api/billing/test/cancel', {
      method: 'POST',
      body: scope ? { scope } : undefined,
    }),
  myLicenseKeys: () => request<{ keys: TeamLicenseKey[] }>('/api/license/keys'),
  ownerOverview: () => request<TeamOwnerOverview>('/api/owner/overview'),
  ownerSetSignupMode: (signupMode: 'open' | 'closed' | 'waitlist') =>
    request<{ ok: boolean; signupMode: string }>('/api/owner/settings', {
      method: 'PUT',
      body: { signupMode },
    }),
  ownerWaitlistApprove: (id: string) =>
    request<{ ok: boolean; workspaceId: string; email: string }>(
      `/api/owner/waitlist/${enc(id)}/approve`,
      { method: 'POST' },
    ),
  ownerWaitlistDecline: (id: string) =>
    request<{ ok: boolean }>(`/api/owner/waitlist/${enc(id)}/decline`, { method: 'POST' }),
  ownerWaitlistInvite: (id: string) =>
    request<{ ok: boolean }>(`/api/owner/waitlist/${enc(id)}/invite`, { method: 'POST' }),
  ownerIssueKey: (body: { customer: string; email?: string; expires?: string }) =>
    request<{ key: TeamLicenseKey }>('/api/owner/keys', { method: 'POST', body }),
  ownerRevokeKey: (id: string) =>
    request<{ ok: boolean; key: TeamLicenseKey }>(`/api/owner/keys/${enc(id)}/revoke`, {
      method: 'POST',
    }),
  tokens: () =>
    request<{ tokens: TeamApiToken[]; workspaceId: string; role: WorkspaceRole }>('/api/tokens'),
  createToken: (name: string) =>
    request<{ token: TeamApiToken; secret: string; message: string }>('/api/tokens', {
      method: 'POST',
      body: { name },
    }),
  revokeToken: (id: string) =>
    request<{ ok: boolean; token: TeamApiToken }>(`/api/tokens/${enc(id)}`, {
      method: 'DELETE',
    }),
  adminBackupBlob: async (): Promise<{ blob: Blob; filename: string }> => {
    const response = await fetch('/api/admin/backup', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) {
      let message = `Request failed (${response.status}).`;
      try {
        const data = (await response.json()) as { error?: string };
        if (data?.error) message = data.error;
      } catch {
        // ignore parse errors
      }
      throw new TeamApiError(message, response.status);
    }
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] ?? `kando-backup-${new Date().toISOString().slice(0, 10)}.json`;
    return { blob: await response.blob(), filename };
  },
};

/* -------------------------------------------------------------------------- */
/* Environment helpers                                                         */
/* -------------------------------------------------------------------------- */

/** True when this page is served by the Go team server (it injects the flag). */
export function isTeamServed(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as unknown as { __KANDO_TEAM__?: boolean }).__KANDO_TEAM__ === true;
}

/** True inside the Windows desktop shell, where the local account cannot sign out. */
export function isDesktopApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as unknown as { __KANDO_DESKTOP__?: boolean }).__KANDO_DESKTOP__ === true;
}

/** Full-page paths served by the Go server (not hash routes). */
export type PathPage = 'pricing' | 'billing' | 'owner' | 'verify' | 'checkout' | 'reset';

export function pathPageFromLocation(): PathPage | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/pricing') return 'pricing';
  if (path === '/billing') return 'billing';
  if (path === '/billing/test-checkout') return 'checkout';
  if (path === '/owner') return 'owner';
  if (path === '/verify') return 'verify';
  if (path === '/reset-password') return 'reset';
  return null;
}

/** Reads a one-time invite token from /invite/<token> or #/invite/<token>. */
export function inviteTokenFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const fromPath = /^\/invite\/([^/?#]+)/.exec(window.location.pathname)?.[1] ?? null;
  const fromHash = /^#\/invite\/([^/?#]+)/.exec(window.location.hash)?.[1] ?? null;
  const raw = fromPath ?? fromHash;
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function inviteUrlFor(path: string, baseUrl?: string): string {
  const base = (baseUrl ?? '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(base)) {
    return `${base}${path.startsWith('/') ? path : `/${path}`}`;
  }
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path}`;
}

/** True when the server entitlements include a feature. Local mode has no
 * entitlements and always gets the full app. */
export function teamHasFeature(
  entitlements: TeamEntitlements | null | undefined,
  feature: string,
): boolean {
  if (!entitlements) return true;
  return Array.isArray(entitlements.features) && entitlements.features.includes(feature);
}

export function roleLabel(role: WorkspaceRole | null | undefined): string {
  switch (role) {
    case 'Admin':
      return 'Admin';
    case 'Member':
      return 'Member';
    case 'Observer':
      return 'Observer';
    case 'Guest':
      return 'Guest';
    default:
      return '';
  }
}

/**
 * Mirrors the server's board permission rules for hiding edit controls:
 * workspace Observers and Guests are always read-only; workspace Members can
 * edit workspace-visible boards and private boards where they have a member or
 * admin board role. The server enforces the same rules on every request.
 */
export function isTeamReadOnly(role: WorkspaceRole, userId: string, board: Board): boolean {
  if (role === 'Admin') return false;
  if (role === 'Observer' || role === 'Guest') return true;
  const boardRole = board.permissions?.roles?.[userId];
  if (board.visibility === 'private' && !boardRole) return true;
  return boardRole === 'observer' || boardRole === 'guest';
}

/* -------------------------------------------------------------------------- */
/* IndexedDB cache (separate from the local-mode workspace)                    */
/* -------------------------------------------------------------------------- */

const CACHE_DB_NAME = 'kando-team';
const CACHE_STORE = 'cache';
const CACHE_KEY = 'session';

export interface TeamCacheRecord {
  state: KandoState;
  baseState: KandoState;
  revisions: Record<string, number>;
  user: TeamUser;
  role: WorkspaceRole;
  server: TeamServerInfo;
  entitlements: TeamEntitlements;
  unread: number;
  savedAt: string;
}

interface TeamCacheDB extends DBSchema {
  cache: {
    key: string;
    value: TeamCacheRecord;
  };
}

let teamDbPromise: Promise<IDBPDatabase<TeamCacheDB>> | null = null;

function getTeamDb(): Promise<IDBPDatabase<TeamCacheDB>> {
  if (!teamDbPromise) {
    teamDbPromise = openDB<TeamCacheDB>(CACHE_DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE);
      },
    }).catch((error: unknown) => {
      teamDbPromise = null;
      throw error;
    });
  }
  return teamDbPromise;
}

export async function loadTeamCache(): Promise<TeamCacheRecord | null> {
  try {
    const db = await getTeamDb();
    const record = await db.get(CACHE_STORE, CACHE_KEY);
    if (!record || !record.user || !record.server) return null;
    const state = migrateState(record.state);
    const baseState = migrateState(record.baseState);
    if (!state || !baseState) return null;
    return { ...record, state, baseState, revisions: record.revisions ?? {} };
  } catch {
    return null;
  }
}

export async function saveTeamCache(record: TeamCacheRecord): Promise<void> {
  try {
    const db = await getTeamDb();
    await db.put(CACHE_STORE, record, CACHE_KEY);
  } catch {
    // A cache write failure must never break editing.
  }
}

export async function clearTeamCache(): Promise<void> {
  try {
    const db = await getTeamDb();
    await db.delete(CACHE_STORE, CACHE_KEY);
  } catch {
    // ignore
  }
}

/* -------------------------------------------------------------------------- */
/* Diff helpers                                                                */
/* -------------------------------------------------------------------------- */

function boardKeyOf(board: Board): string {
  return boardKey(board);
}

function workspaceKeyOf(workspace: Workspace | undefined): string {
  if (!workspace) return '';
  return JSON.stringify({
    id: workspace.id,
    name: workspace.name,
    description: workspace.description,
    defaultBackground: workspace.defaultBackground,
    collections: workspace.collections ?? [],
    archived: workspace.archived,
    archivedAt: workspace.archivedAt,
  });
}

function stateFromSync(res: TeamSyncResponse, prev: KandoState | null): KandoState {
  const raw = res.state;
  const workspaces = (raw.workspaces ?? []).map((workspace) => ({
    ...workspace,
    collections: Array.isArray(workspace.collections) ? workspace.collections : [],
  }));
  const boards = Array.isArray(raw.boards) ? raw.boards : [];
  const boardIds = new Set(boards.map((board) => board.id));
  const active = workspaces.find((workspace) => workspace.id === raw.activeWorkspaceId) ?? workspaces[0];
  const appearance = prev?.settings.appearance ?? { theme: 'light' as const, density: 'comfortable' as const };
  const wantedViewAs = prev?.settings.viewAsMemberId ?? null;
  const viewAsMemberId =
    wantedViewAs && active?.members.some((member) => member.id === wantedViewAs) ? wantedViewAs : null;
  return {
    version: 5,
    workspaces,
    activeWorkspaceId: active?.id ?? raw.activeWorkspaceId,
    recentBoardIds: (prev?.recentBoardIds ?? []).filter((id) => boardIds.has(id)),
    boards,
    settings: {
      displayName: res.user.displayName,
      appearance,
      viewAsMemberId,
    },
    updatedAt: raw.updatedAt,
  };
}

/* -------------------------------------------------------------------------- */
/* TeamSession                                                                 */
/* -------------------------------------------------------------------------- */

export type TeamStatus = 'online' | 'offline' | 'syncing';

export interface TeamSnapshot {
  state: KandoState;
  user: TeamUser;
  role: WorkspaceRole;
  server: TeamServerInfo;
  entitlements: TeamEntitlements;
  unread: number;
  presence: TeamPresenceUser[];
  status: TeamStatus;
  online: boolean;
  pending: boolean;
  lastSyncedAt: string | null;
  serverTime: string;
}

export interface TeamHandlers {
  onSnapshot: (snapshot: TeamSnapshot) => void;
  onNotification: (notification: TeamNotification | null) => void;
  onToast: (message: string) => void;
  onSignedOut: (message?: string) => void;
}

const EMPTY_ENTITLEMENTS: TeamEntitlements = {
  activeUsers: 0,
  limit: 3,
  freeLimit: 3,
  activeWindowDays: 30,
  licensed: false,
  overLimit: false,
};

const PUSH_DELAY_MS = 120;
const POLL_INTERVAL_MS = 6000;
const PRESENCE_INTERVAL_MS = 20000;

/**
 * Keeps the app state in sync with the server. Local edits are pushed as a
 * per-card/per-list diff with the version each change was based on, so edits
 * to different cards merge and only a conflicting card/list is rejected and
 * reloaded. Server-sent events apply remote changes right away; a short poll
 * catches up when events are unavailable. Everything is cached in IndexedDB so
 * short disconnects keep working and sync back on reconnect.
 */
export class TeamSession {
  private handlers: TeamHandlers;
  private state: KandoState | null = null;
  private baseState: KandoState | null = null;
  private revisions: Record<string, number> = {};
  private user: TeamUser | null = null;
  private role: WorkspaceRole = 'Member';
  private server: TeamServerInfo | null = null;
  private entitlements: TeamEntitlements = EMPTY_ENTITLEMENTS;
  private unread = 0;
  private presence: TeamPresenceUser[] = [];
  private serverTime = '';
  private status: TeamStatus = 'online';
  private online = false;
  private lastSyncedAt: string | null = null;
  private stopped = false;
  private started = false;
  private pushing = false;
  private dirty = false;
  private pushTimer: number | null = null;
  private pollTimer: number | null = null;
  private presenceTimer: number | null = null;
  private presenceRetryTimer: number | null = null;
  private presencePending = false;
  private refreshTimer: number | null = null;
  private sse: EventSource | null = null;
  private viewingBoardId: string | null = null;
  private refreshAfterPush = false;
  private lastEmitSig = '';

  private onBrowserOnline = () => {
    void this.refresh();
  };

  private onBrowserOffline = () => {
    if (this.stopped) return;
    this.online = false;
    this.status = 'offline';
    this.emit();
  };

  constructor(handlers: TeamHandlers) {
    this.handlers = handlers;
  }

  /* ---------- lifecycle ---------- */

  /** Starts the session: shows the cached workspace (if any), then syncs. */
  async start(): Promise<void> {
    const cached = await loadTeamCache();
    if (this.stopped) return;
    activeWorkspaceRequestId = '';
    if (cached) {
      this.state = cached.state;
      activeWorkspaceRequestId = cached.state.activeWorkspaceId;
      this.baseState = cached.baseState;
      this.revisions = { ...cached.revisions };
      this.user = cached.user;
      this.role = cached.role;
      this.server = cached.server;
      this.entitlements = cached.entitlements ?? EMPTY_ENTITLEMENTS;
      this.unread = cached.unread ?? 0;
      this.online = false;
      this.status = 'syncing';
      this.emit(true);
    }
    // Ask the server quietly first so a signed-out visitor never triggers a 401.
    try {
      const me = await teamApi.me();
      if (this.stopped) return;
      if (!me.authenticated) {
        await clearTeamCache();
        this.state = null;
        this.baseState = null;
        this.user = null;
        this.handlers.onSignedOut(undefined);
        return;
      }
    } catch {
      // Server unreachable: initialSync below handles the cached or offline case.
    }
    const ok = await this.initialSync();
    if (ok && !this.stopped) this.afterAuthStart();
  }

  /** Called after a successful sign-in, sign-up or invite accept. */
  async authenticate(): Promise<boolean> {
    const ok = await this.initialSync();
    if (ok && !this.stopped) this.afterAuthStart();
    return ok;
  }

  /** Stops timers and the event stream. Called when the app unmounts. */
  stop(): void {
    this.stopped = true;
    this.shutdownStreams();
  }

  async signOut(): Promise<void> {
    try {
      await teamApi.logout();
    } catch {
      // Signing out locally still works when the server is unreachable.
    }
    await this.handleAuthLost();
  }

  private async handleAuthLost(message?: string): Promise<void> {
    if (this.stopped) return;
    activeWorkspaceRequestId = '';
    this.shutdownStreams();
    await clearTeamCache();
    this.state = null;
    this.baseState = null;
    this.revisions = {};
    this.user = null;
    this.presence = [];
    this.unread = 0;
    this.online = false;
    this.status = 'offline';
    this.lastEmitSig = '';
    this.lastSyncedAt = null;
    this.viewingBoardId = null;
    this.handlers.onSignedOut(message);
  }

  private shutdownStreams(): void {
    this.started = false;
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
    if (this.pushTimer !== null) {
      window.clearTimeout(this.pushTimer);
      this.pushTimer = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.presenceTimer !== null) {
      window.clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }
    if (this.presenceRetryTimer !== null) {
      window.clearTimeout(this.presenceRetryTimer);
      this.presenceRetryTimer = null;
    }
    this.presencePending = false;
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onBrowserOnline);
      window.removeEventListener('offline', this.onBrowserOffline);
    }
    this.pushing = false;
    this.dirty = false;
  }

  private afterAuthStart(): void {
    if (this.stopped || this.started) return;
    this.started = true;
    this.online = true;
    this.openStream();
    this.pollTimer = window.setInterval(() => {
      if (!this.stopped && !this.pushing) void this.refresh();
    }, POLL_INTERVAL_MS);
    this.presenceTimer = window.setInterval(() => {
      if (this.online) void this.sendPresence();
    }, PRESENCE_INTERVAL_MS);
    window.addEventListener('online', this.onBrowserOnline);
    window.addEventListener('offline', this.onBrowserOffline);
    void this.sendPresence();
  }

  private async fetchSync(): Promise<TeamSyncResponse> {
    if (activeWorkspaceRequestId) {
      try {
        return await teamApi.sync();
      } catch (err) {
        // A stale cached workspace (removed membership) falls back to the
        // account's default workspace instead of signing the user out.
        if (err instanceof TeamApiError && err.status === 403) {
          activeWorkspaceRequestId = '';
          return await teamApi.sync();
        }
        throw err;
      }
    }
    return await teamApi.sync();
  }

  private async initialSync(): Promise<boolean> {
    try {
      const res = await this.fetchSync();
      this.adoptSync(res);
      this.saveCache();
      if (this.hasLocalPending()) void this.flushPending();
      return true;
    } catch (err) {
      if (err instanceof TeamApiError) {
        if (err.status === 401 || err.status === 403) {
          await clearTeamCache();
          this.state = null;
          this.baseState = null;
          this.user = null;
          this.handlers.onSignedOut(err.status === 403 ? err.message : undefined);
          return false;
        }
        this.handlers.onToast(err.message);
      }
      this.online = false;
      this.status = 'offline';
      if (this.state && this.baseState && this.user && this.server) {
        this.emit(true);
        return true;
      }
      this.handlers.onSignedOut('Cannot reach the server. Check that it is running, then try again.');
      return false;
    }
  }

  /* ---------- snapshot & cache ---------- */

  private emit(force = false): void {
    if (!this.state || !this.user || !this.server) return;
    const snapshot: TeamSnapshot = {
      state: this.state,
      user: this.user,
      role: this.role,
      server: this.server,
      entitlements: this.entitlements,
      unread: this.unread,
      presence: this.presence,
      status: this.status,
      online: this.online,
      pending: this.hasLocalPending(),
      lastSyncedAt: this.lastSyncedAt,
      serverTime: this.serverTime,
    };
    const sig = JSON.stringify([
      snapshot.state,
      snapshot.user,
      snapshot.role,
      snapshot.server,
      snapshot.entitlements,
      snapshot.unread,
      snapshot.presence,
      snapshot.status,
      snapshot.online,
      snapshot.pending,
    ]);
    if (!force && sig === this.lastEmitSig) return;
    this.lastEmitSig = sig;
    this.handlers.onSnapshot(snapshot);
  }

  private saveCache(): void {
    if (!this.state || !this.baseState || !this.user || !this.server) return;
    void saveTeamCache({
      state: this.state,
      baseState: this.baseState,
      revisions: this.revisions,
      user: this.user,
      role: this.role,
      server: this.server,
      entitlements: this.entitlements,
      unread: this.unread,
      savedAt: new Date().toISOString(),
    });
  }

  /* ---------- server state ---------- */

  private adoptSync(res: TeamSyncResponse, opts: { discardPending?: boolean } = {}): void {
    const prev = this.state;
    const prevBase = this.baseState;
    const serverState = stateFromSync(res, prev);
    const role = res.role;

    if (opts.discardPending || !prev || !prevBase) {
      this.state = serverState;
      this.baseState = serverState;
      this.revisions = { ...res.revisions };
    } else {
      const localIds = new Set(prev.boards.map((board) => board.id));
      const prevBaseBoards = new Map(prevBase.boards.map((board) => [board.id, board]));
      const serverIds = new Set(serverState.boards.map((board) => board.id));
      const pendingDelete = new Set(
        prevBase.boards.filter((board) => !localIds.has(board.id)).map((board) => board.id),
      );
      const pendingEdit = new Map<string, Board>();
      for (const localBoard of prev.boards) {
        const baseBoard = prevBaseBoards.get(localBoard.id);
        if (!baseBoard || boardKeyOf(baseBoard) !== boardKeyOf(localBoard)) {
          pendingEdit.set(localBoard.id, localBoard);
        }
      }
      const boards: Board[] = [];
      const nextBaseBoards: Board[] = [];
      for (const serverBoard of serverState.boards) {
        const prevBaseBoard = prevBaseBoards.get(serverBoard.id);
        if (pendingDelete.has(serverBoard.id)) {
          if (prevBaseBoard) nextBaseBoards.push(prevBaseBoard);
          continue;
        }
        const pendingLocal = pendingEdit.get(serverBoard.id);
        if (pendingLocal) {
          // Keep the local board and the older base it was edited from until
          // the pending push resolves, so each change keeps its true version.
          boards.push(pendingLocal);
          if (prevBaseBoard) nextBaseBoards.push(prevBaseBoard);
        } else {
          boards.push(serverBoard);
          nextBaseBoards.push(serverBoard);
        }
      }
      for (const [id, localBoard] of pendingEdit) {
        if (!serverIds.has(id) && !prevBaseBoards.has(id)) boards.push(localBoard);
      }

      const localById = new Map(prev.workspaces.map((item) => [item.id, item]));
      const baseById = new Map(prevBase.workspaces.map((item) => [item.id, item]));
      const workspaces = serverState.workspaces.map((serverWs) => {
        const localWs = localById.get(serverWs.id);
        const baseWs = baseById.get(serverWs.id);
        if (role === 'Admin' && localWs && baseWs && workspaceKeyOf(localWs) !== workspaceKeyOf(baseWs)) {
          return localWs;
        }
        return serverWs;
      });
      const activeWorkspaceId = workspaces.some(
        (item) => item.id === serverState.activeWorkspaceId,
      )
        ? serverState.activeWorkspaceId
        : (workspaces[0]?.id ?? serverState.activeWorkspaceId);

      const localName = prev.settings.displayName.trim();
      const namePending = localName.length > 0 && localName !== prevBase.settings.displayName;
      const displayName = namePending ? localName : res.user.displayName;

      const activeWorkspace = workspaces.find((item) => item.id === activeWorkspaceId);
      const members = activeWorkspace?.members ?? [];
      const wantedViewAs = prev.settings.viewAsMemberId;
      const viewAsMemberId =
        wantedViewAs && members.some((member) => member.id === wantedViewAs) ? wantedViewAs : null;
      const boardIdSet = new Set(boards.map((board) => board.id));

      this.state = {
        version: 5,
        workspaces,
        activeWorkspaceId,
        recentBoardIds: prev.recentBoardIds.filter((id) => boardIdSet.has(id)),
        boards,
        settings: {
          displayName,
          appearance: prev.settings.appearance,
          viewAsMemberId,
        },
        updatedAt: serverState.updatedAt,
      };
      const revs: Record<string, number> = { ...res.revisions };
      // Keep the old base revisions for unsynced boards while their edits are
      // still pending.
      for (const id of pendingEdit.keys()) {
        if (this.revisions[id] !== undefined) revs[id] = this.revisions[id];
      }
      for (const id of pendingDelete) {
        if (this.revisions[id] !== undefined) revs[id] = this.revisions[id];
      }
      this.baseState = { ...serverState, boards: nextBaseBoards };
      this.revisions = revs;
    }

    activeWorkspaceRequestId = this.state?.activeWorkspaceId ?? '';
    this.user = res.user;
    this.role = role;
    this.server = res.server;
    this.entitlements = res.entitlements ?? EMPTY_ENTITLEMENTS;
    this.unread = res.unread ?? 0;
    this.presence = Array.isArray(res.presence) ? res.presence : [];
    this.serverTime = res.serverTime ?? '';
    this.lastSyncedAt = new Date().toISOString();
    this.online = true;
    this.status = this.pushing ? 'syncing' : 'online';
    this.emit();
  }

  private hasLocalPending(): boolean {
    if (!this.state || !this.baseState) return false;
    const local = this.state;
    const base = this.baseState;
    if (this.role === 'Admin') {
      for (const localWs of local.workspaces) {
        const baseWs = base.workspaces.find((item) => item.id === localWs.id);
        if (baseWs && workspaceKeyOf(localWs) !== workspaceKeyOf(baseWs)) return true;
      }
    }
    const localName = local.settings.displayName.trim();
    if (localName && localName !== base.settings.displayName) return true;
    const remaining = new Map(base.boards.map((board) => [board.id, board]));
    for (const localBoard of local.boards) {
      const baseBoard = remaining.get(localBoard.id);
      if (!baseBoard || boardKeyOf(baseBoard) !== boardKeyOf(localBoard)) return true;
      remaining.delete(localBoard.id);
    }
    return remaining.size > 0;
  }

  /* ---------- refresh / polling ---------- */

  async refresh(): Promise<void> {
    if (this.stopped) return;
    try {
      const res = await this.fetchSync();
      const wasOffline = !this.online;
      this.adoptSync(res);
      this.saveCache();
      if (this.hasLocalPending()) {
        void this.flushPending();
      } else if (wasOffline || this.presencePending) {
        void this.sendPresence();
      }
    } catch (err) {
      if (err instanceof TeamApiError) {
        if (err.status === 401 || err.status === 403) {
          await this.handleAuthLost(
            err.status === 403 ? err.message : 'Your session ended. Sign in again.',
          );
        }
        // Other server errors: keep the online status; the next poll retries.
        return;
      }
      if (this.online || this.status !== 'offline') {
        this.online = false;
        this.status = 'offline';
        this.emit();
      }
    }
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) return;
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh();
    }, 200);
  }

  private async refreshDiscardPending(): Promise<void> {
    try {
      const res = await this.fetchSync();
      this.adoptSync(res, { discardPending: true });
      this.saveCache();
    } catch (err) {
      if (err instanceof TeamApiError) {
        if (err.status === 401 || err.status === 403) {
          await this.handleAuthLost(err.status === 403 ? err.message : 'Your session ended. Sign in again.');
        }
        return;
      }
      this.online = false;
      this.status = 'offline';
      this.emit();
    }
  }

  /** Refreshes from the server after an admin action such as a restore. */
  async reloadFromServer(): Promise<void> {
    await this.refreshDiscardPending();
  }

  /** Creates a real server workspace, switches to it, and opens an empty board list. */
  async createWorkspace(name: string): Promise<void> {
    if (this.stopped || !this.state) {
      throw new Error('The server session is not ready. Try again.');
    }
    if (this.online) await this.flushPending();
    let created: { workspace: Workspace };
    try {
      created = await teamApi.createWorkspace(name);
    } catch (err) {
      throw new Error(
        err instanceof TeamApiError
          ? err.message
          : 'Cannot reach the server. Check your connection, then try again.',
      );
    }
    const previous = activeWorkspaceRequestId || this.state.activeWorkspaceId;
    activeWorkspaceRequestId = created.workspace.id;
    try {
      const res = await teamApi.sync();
      this.adoptSync(res, { discardPending: true });
      this.saveCache();
      this.restartStream();
      void this.sendPresence();
    } catch (err) {
      activeWorkspaceRequestId = previous;
      throw new Error(
        err instanceof TeamApiError
          ? err.message
          : 'The workspace was created, but Kando could not switch to it. Reload the page and pick it from the workspace menu.',
      );
    }
  }

  /** Switches to another workspace on the server and loads its boards. */
  async switchWorkspace(workspaceId: string): Promise<boolean> {
    if (this.stopped || !this.state) return false;
    if (this.state.activeWorkspaceId === workspaceId) return true;
    const previous = activeWorkspaceRequestId || this.state.activeWorkspaceId;
    if (this.online) await this.flushPending();
    if (this.stopped) return false;
    activeWorkspaceRequestId = workspaceId;
    try {
      const res = await teamApi.sync();
      this.adoptSync(res, { discardPending: true });
      this.saveCache();
      this.restartStream();
      void this.sendPresence();
      return true;
    } catch (err) {
      activeWorkspaceRequestId = previous;
      this.handlers.onToast(
        err instanceof TeamApiError
          ? err.message
          : 'Cannot reach the server. Check your connection, then try again.',
      );
      return false;
    }
  }

  /* ---------- local edits & pushing ---------- */

  /** Records an edit made in this browser and schedules a push when online. */
  localChange(next: KandoState): void {
    if (this.stopped) return;
    this.state = next;
    this.saveCache();
    this.emit();
    if (this.online) this.schedulePush();
  }

  private schedulePush(): void {
    if (this.pushTimer !== null) return;
    this.pushTimer = window.setTimeout(() => {
      this.pushTimer = null;
      void this.flushPending();
    }, PUSH_DELAY_MS);
  }

  private async flushPending(): Promise<void> {
    if (this.stopped || !this.online) return;
    if (this.pushing) {
      this.dirty = true;
      return;
    }
    if (!this.hasLocalPending()) return;
    this.pushing = true;
    this.dirty = false;
    this.status = 'syncing';
    this.emit();
    let needDiscard = false;
    try {
      do {
        this.dirty = false;
        const result = await this.pushOnce();
        if (result === 'auth') {
          this.pushing = false;
          await this.handleAuthLost('Your session ended. Sign in again.');
          return;
        }
        if (result === 'offline') {
          this.pushing = false;
          this.online = false;
          this.status = 'offline';
          this.emit();
          return;
        }
        if (result === 'failed') {
          needDiscard = true;
          break;
        }
      } while (this.dirty && this.online && !this.stopped);
      if (needDiscard) await this.refreshDiscardPending();
    } finally {
      if (this.pushing) {
        this.pushing = false;
        if (!this.stopped && this.online) {
          this.status = 'online';
          this.emit();
        }
      }
    }
    this.saveCache();
    if (this.refreshAfterPush && this.online && !this.stopped) {
      this.refreshAfterPush = false;
      void this.refresh();
    }
    if (this.presencePending && this.online && !this.stopped) void this.sendPresence();
  }

  private async pushOnce(): Promise<'ok' | 'failed' | 'offline' | 'auth'> {
    if (!this.state || !this.baseState || !this.user) return 'ok';
    const local = this.state;
    const base = this.baseState;
    let failed = false;

    const classify = (err: unknown): 'offline' | 'auth' | 'other' => {
      if (err instanceof TeamApiError) {
        if (err.status === 401) return 'auth';
        this.handlers.onToast(err.message);
        failed = true;
        return 'other';
      }
      return 'offline';
    };

    // 1. Display name change.
    const desiredName = local.settings.displayName.trim();
    if (desiredName && desiredName !== base.settings.displayName && desiredName !== this.user.displayName) {
      try {
        const res = await teamApi.updateProfile(desiredName);
        const realName = res.user.displayName;
        this.user = { ...this.user, displayName: realName };
        if (this.baseState) {
          this.baseState = {
            ...this.baseState,
            settings: { ...this.baseState.settings, displayName: realName },
          };
        }
        if (this.state && this.state.settings.displayName.trim() === desiredName) {
          this.state = {
            ...this.state,
            settings: { ...this.state.settings, displayName: realName },
          };
        }
      } catch (err) {
        const kind = classify(err);
        if (kind !== 'other') return kind;
      }
    }

    // 2. Workspace details (Admins only; the server is authoritative for members).
    const localWs =
      local.workspaces.find((item) => item.id === local.activeWorkspaceId) ?? local.workspaces[0];
    const baseWs = localWs ? base.workspaces.find((item) => item.id === localWs.id) : undefined;
    if (this.role === 'Admin' && localWs && baseWs && workspaceKeyOf(localWs) !== workspaceKeyOf(baseWs)) {
      try {
        const res = await teamApi.updateWorkspace(localWs);
        const serverWs: Workspace = {
          ...res.workspace,
          collections: res.workspace.collections ?? [],
        };
        if (this.baseState) {
          this.baseState = {
            ...this.baseState,
            workspaces: this.baseState.workspaces.map((item) =>
              item.id === serverWs.id ? serverWs : item,
            ),
          };
        }
        if (this.state) {
          this.state = {
            ...this.state,
            workspaces: this.state.workspaces.map((item) =>
              item.id === serverWs.id ? serverWs : item,
            ),
          };
        }
      } catch (err) {
        const kind = classify(err);
        if (kind !== 'other') return kind;
      }
    }

    // 3. Boards: deletes, then new boards and changed boards.
    const localBoards = new Map(local.boards.map((board) => [board.id, board]));
    const baseBoards = new Map(base.boards.map((board) => [board.id, board]));
    const revs = { ...this.revisions };

    for (const baseBoard of base.boards) {
      if (localBoards.has(baseBoard.id)) continue;
      try {
        await teamApi.deleteBoard(baseBoard.id);
      } catch (err) {
        if (err instanceof TeamApiError) {
          if (err.status === 401) return 'auth';
          if (err.status === 403) {
            this.handlers.onToast(err.message);
            failed = true;
            continue;
          }
          if (err.status !== 404) {
            this.handlers.onToast(err.message);
            failed = true;
            continue;
          }
        } else {
          return 'offline';
        }
      }
      delete revs[baseBoard.id];
      if (this.baseState) {
        this.baseState = {
          ...this.baseState,
          boards: this.baseState.boards.filter((board) => board.id !== baseBoard.id),
        };
      }
    }

    for (const localBoard of local.boards) {
      const baseBoard = baseBoards.get(localBoard.id);
      if (baseBoard && boardKeyOf(baseBoard) === boardKeyOf(localBoard)) continue;
      let responseBoard: Board | null = null;
      let revision: number | null = null;
      let pushConflicts: BoardSyncConflict[] = [];
      try {
        if (!baseBoard) {
          const res = await teamApi.createBoard(localBoard);
          responseBoard = res.board ?? localBoard;
          revision = res.revision;
        } else {
          const changes = computeBoardChanges(baseBoard, localBoard);
          const res = await teamApi.updateBoard(localBoard.id, {
            changes,
            baseRevision: revs[localBoard.id] ?? 0,
          });
          responseBoard = res.board ?? localBoard;
          revision = res.revision;
          pushConflicts = Array.isArray(res.conflicts) ? res.conflicts : [];
        }
      } catch (err) {
        if (err instanceof TeamApiError) {
          if (err.status === 401) return 'auth';
          this.handlers.onToast(err.message);
          if (err.status === 404) {
            delete revs[localBoard.id];
            if (this.baseState) {
              this.baseState = {
                ...this.baseState,
                boards: this.baseState.boards.filter((board) => board.id !== localBoard.id),
              };
            }
          }
          failed = true;
          continue;
        }
        return 'offline';
      }
      if (revision !== null) revs[localBoard.id] = revision;
      const seenMessages = new Set<string>();
      for (const conflict of pushConflicts) {
        if (!conflict?.message || seenMessages.has(conflict.message)) continue;
        seenMessages.add(conflict.message);
        this.handlers.onToast(conflict.message);
      }
      const cur: KandoState | null = this.state;
      const curBase: KandoState | null = this.baseState;
      if (cur && curBase && responseBoard) {
        const pushedKey = boardKeyOf(localBoard);
        const currentLocal: Board | undefined = cur.boards.find((b) => b.id === localBoard.id);
        const keepLocal: boolean = !!currentLocal && boardKeyOf(currentLocal) !== pushedKey;
        let nextLocalBoard: Board = responseBoard;
        if (keepLocal && currentLocal) {
          const further = computeBoardChanges(localBoard, currentLocal);
          if (hasBoardChanges(further)) {
            nextLocalBoard = applyLocalChanges(responseBoard, further, pushConflicts);
          }
        }
        const nextBoards: Board[] = cur.boards.map((b: Board) => {
          if (b.id !== localBoard.id) return b;
          return nextLocalBoard;
        });
        const nextBaseBoards: Board[] = baseBoard
          ? curBase.boards.map((b: Board) => (b.id === localBoard.id ? (responseBoard as Board) : b))
          : [...curBase.boards, responseBoard as Board];
        this.state = {
          ...cur,
          boards: nextBoards,
          updatedAt: responseBoard.updatedAt ?? cur.updatedAt,
        };
        this.baseState = { ...curBase, boards: nextBaseBoards };
      }
    }

    this.revisions = revs;
    return failed ? 'failed' : 'ok';
  }

  /* ---------- realtime events ---------- */

  private restartStream(): void {
    if (this.sse) {
      this.sse.close();
      this.sse = null;
    }
    if (this.started && !this.stopped) this.openStream();
  }

  private openStream(): void {
    if (this.sse || typeof EventSource === 'undefined') return;
    const streamUrl = activeWorkspaceRequestId
      ? `/api/events?workspace=${encodeURIComponent(activeWorkspaceRequestId)}`
      : '/api/events';
    const es = new EventSource(streamUrl, { withCredentials: true });
    this.sse = es;
    es.onopen = () => {
      if (this.stopped) return;
      if (!this.online) {
        this.online = true;
        this.status = 'online';
        this.emit();
      }
      void this.refresh();
    };
    es.onmessage = (event) => this.handleEvent(event);
    es.onerror = () => {
      // EventSource reconnects by itself. Polling marks the session offline
      // when the server cannot be reached at all.
    };
  }

  private handleEvent(event: MessageEvent): void {
    if (this.stopped) return;
    let message: { type?: string; data?: unknown };
    try {
      message = JSON.parse(String(event.data)) as { type?: string; data?: unknown };
    } catch {
      return;
    }
    if (!this.online) {
      this.online = true;
      this.status = 'online';
      void this.refresh();
      return;
    }
    switch (message.type) {
      case 'board':
        this.applyBoardEvent(message.data as TeamBoardEvent);
        break;
      case 'board_deleted':
        this.applyBoardDeleted(message.data as TeamBoardDeletedEvent);
        break;
      case 'workspace':
        this.applyWorkspaceEvent(message.data as TeamWorkspaceEvent);
        break;
      case 'presence': {
        const data = message.data as { users?: TeamPresenceUser[] };
        this.presence = Array.isArray(data?.users) ? data.users : [];
        this.emit();
        break;
      }
      case 'notification': {
        const data = message.data as {
          userId?: string;
          unread?: number;
          notification?: TeamNotification;
        };
        if (data?.userId === this.user?.id) {
          this.unread = Number(data.unread) || 0;
          this.emit();
          this.handlers.onNotification(data.notification ?? null);
        }
        break;
      }
      case 'reload':
        this.scheduleRefresh();
        break;
      default:
        break;
    }
  }

  private applyBoardEvent(data: TeamBoardEvent): void {
    const board = data?.board;
    if (!board || !board.id || !this.state || !this.baseState) return;
    const local = this.state.boards.find((item) => item.id === board.id);
    const base = this.baseState.boards.find((item) => item.id === board.id);
    const revision = Number(data.revision) || 0;
    const fromMe = data.userId === this.user?.id;

    if (!local && base) {
      // This browser has a pending delete for the board; keep it pending and
      // remember the server version as the base only.
      this.baseState = {
        ...this.baseState,
        boards: this.baseState.boards.map((item) => (item.id === board.id ? board : item)),
      };
      return;
    }
    if (local && !base) return; // Own new board waiting for its create response.

    if (local && base && boardKeyOf(local) !== boardKeyOf(base)) {
      // Local edits are still waiting to be pushed. Keep both the local board
      // and the older base it was edited from so the pending per-card push
      // detects conflicts against the right version, then refresh after it.
      if (!fromMe) this.refreshAfterPush = true;
      return;
    }

    const changed = !local || boardKeyOf(local) !== boardKeyOf(board);
    this.revisions = { ...this.revisions, [board.id]: revision };
    const nextBoards = local
      ? this.state.boards.map((item) => (item.id === board.id ? board : item))
      : [...this.state.boards, board];
    this.baseState = base
      ? {
          ...this.baseState,
          boards: this.baseState.boards.map((item) => (item.id === board.id ? board : item)),
        }
      : { ...this.baseState, boards: [...this.baseState.boards, board] };
    this.state = {
      ...this.state,
      boards: nextBoards,
      updatedAt: data.updatedAt ?? this.state.updatedAt,
    };
    if (changed && !fromMe) {
      this.handlers.onToast(`Updated by ${data.updatedBy || 'a teammate'}.`);
    }
    this.saveCache();
    this.emit();
  }

  private applyBoardDeleted(data: TeamBoardDeletedEvent): void {
    if (!this.state || !this.baseState || !data?.boardId) return;
    const boardId = data.boardId;
    const localBoard = this.state.boards.find((board) => board.id === boardId);
    const hadBase = this.baseState.boards.some((board) => board.id === boardId);
    if (!localBoard && !hadBase) return;
    const nextRevisions = { ...this.revisions };
    delete nextRevisions[boardId];
    this.revisions = nextRevisions;
    this.state = {
      ...this.state,
      boards: this.state.boards.filter((board) => board.id !== boardId),
      recentBoardIds: this.state.recentBoardIds.filter((id) => id !== boardId),
    };
    this.baseState = {
      ...this.baseState,
      boards: this.baseState.boards.filter((board) => board.id !== boardId),
    };
    if (data.userId !== this.user?.id) {
      this.handlers.onToast(
        localBoard
          ? `${data.userName || 'A teammate'} deleted “${localBoard.title}”.`
          : `${data.userName || 'A teammate'} deleted a board.`,
      );
    }
    this.saveCache();
    this.emit();
  }

  private applyWorkspaceEvent(data: TeamWorkspaceEvent): void {
    const workspace = data?.workspace;
    if (!workspace || !this.state || !this.baseState) return;
    const normalized: Workspace = { ...workspace, collections: workspace.collections ?? [] };
    const localWs = this.state.workspaces.find((item) => item.id === normalized.id);
    const baseWs = this.baseState.workspaces.find((item) => item.id === normalized.id);
    const pendingLocal =
      !!localWs && !!baseWs && workspaceKeyOf(localWs) !== workspaceKeyOf(baseWs);
    this.baseState = {
      ...this.baseState,
      workspaces: this.baseState.workspaces.some((item) => item.id === normalized.id)
        ? this.baseState.workspaces.map((item) =>
            item.id === normalized.id ? normalized : item,
          )
        : [...this.baseState.workspaces, normalized],
    };
    const nextWs = pendingLocal && this.role === 'Admin' && localWs ? localWs : normalized;
    const workspaces = this.state.workspaces.some((item) => item.id === normalized.id)
      ? this.state.workspaces.map((item) => (item.id === normalized.id ? nextWs : item))
      : [...this.state.workspaces, nextWs];
    const members = nextWs.members ?? [];
    const viewAs = this.state.settings.viewAsMemberId;
    this.state = {
      ...this.state,
      workspaces,
      settings: {
        ...this.state.settings,
        viewAsMemberId: viewAs && members.some((member) => member.id === viewAs) ? viewAs : null,
      },
    };
    this.saveCache();
    this.emit();
  }

  /* ---------- presence ---------- */

  setViewingBoard(boardId: string | null): void {
    if (this.viewingBoardId === boardId) return;
    this.viewingBoardId = boardId;
    if (this.online && this.started) void this.sendPresence();
  }

  private hasBoardOnServer(boardId: string): boolean {
    return Boolean(this.baseState?.boards.some((board) => board.id === boardId));
  }

  private async sendPresence(): Promise<void> {
    if (!this.online || this.stopped || !this.started) return;
    if (this.viewingBoardId !== null && !this.hasBoardOnServer(this.viewingBoardId)) {
      // A brand-new board that has not finished uploading yet. The server
      // checks board access, so wait for the upload, then send presence.
      this.presencePending = true;
      return;
    }
    try {
      await teamApi.presence(this.viewingBoardId ?? '');
      this.presencePending = false;
    } catch (err) {
      if (err instanceof TeamApiError) {
        if (err.status === 401) {
          await this.handleAuthLost('Your session ended. Sign in again.');
          return;
        }
        if (err.status === 403 || err.status === 404) {
          // The board may still be uploading right after it was created, or
          // its sharing just changed. Keep the chosen board and retry soon.
          this.presencePending = true;
          if (this.presenceRetryTimer === null) {
            this.presenceRetryTimer = window.setTimeout(() => {
              this.presenceRetryTimer = null;
              if (this.online && this.started) void this.sendPresence();
            }, 1000);
          }
        }
      }
    }
  }

  /* ---------- notifications & account ---------- */

  async listNotifications(): Promise<{ notifications: TeamNotification[]; unread: number }> {
    const res = await teamApi.notifications();
    if (res.unread !== this.unread) {
      this.unread = res.unread;
      this.emit();
    }
    return res;
  }

  async markNotificationRead(id: string): Promise<number> {
    const res = await teamApi.readNotification(id);
    this.unread = res.unread;
    this.emit();
    return res.unread;
  }

  async markAllNotificationsRead(): Promise<void> {
    const res = await teamApi.readAllNotifications();
    this.unread = res.unread ?? 0;
    this.emit();
  }

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await teamApi.changePassword({ currentPassword, newPassword });
  }
}
