/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Client for /api/auth/card/* — login with the AAJ membership card.
 * See api/endpoints/card_login.php for the full flow.
 */

import { http } from './api';

export type CardLoginStatus =
  | 'pending'
  | 'scanned'
  | 'analyzing'
  | 'review'
  | 'approved'
  | 'consumed'
  | 'rejected'
  | 'cancelled'
  | 'expired'
  /** Carte vérifiée, mais un autre téléphone occupe déjà le compte (application). */
  | 'device_conflict'
  /** Le membre a demandé à l'administration de déconnecter l'ancien téléphone. */
  | 'release_requested';

export interface CardLoginStep {
  id: string;
  instruction: string;
}

export interface CardLoginStart {
  id: string;
  pcSecret: string;
  scanToken: string;
  pairCode: string;
  scanExpiresAt: string;
  expiresAt: string;
}

/** Can the AAJ app approve a computer login without the card? */
export interface CardAppApprovalState {
  ok: boolean;
  code: 'ok' | 'not_app' | 'not_logged_in' | 'card_required' | 'card_expired' | 'card_revoked';
  verifiedAt: string | null;
  expiresAt: string | null;
  name: string;
}

/** Card check started by the app on the phone itself (stored between pages). */
const SELF_KEY = 'aaj-card-self';
export interface CardSelfLogin {
  id: string;
  pcSecret: string;
  pairCode: string;
}
export const cardSelfLogin = {
  save: (s: CardSelfLogin) => sessionStorage.setItem(SELF_KEY, JSON.stringify(s)),
  load: (id: string): CardSelfLogin | null => {
    try {
      const v = JSON.parse(sessionStorage.getItem(SELF_KEY) || 'null');
      return v && v.id === id ? v : null;
    } catch {
      return null;
    }
  },
  clear: () => sessionStorage.removeItem(SELF_KEY),
};

/** Only a QR of this site, pointing at the card login page. */
export function parseCardLoginQr(text: string): string | null {
  try {
    const u = new URL(text.trim());
    if (u.origin !== window.location.origin || u.pathname !== '/connexion-carte') return null;
    const r = u.searchParams.get('r');
    const t = u.searchParams.get('t');
    if (!r || !t || !/^[A-Za-z0-9]{10,32}$/.test(r)) return null;
    return `/connexion-carte?r=${encodeURIComponent(r)}&t=${encodeURIComponent(t)}`;
  } catch {
    return null;
  }
}

export interface CardLoginAdminItem {
  id: string;
  status: CardLoginStatus;
  uid: string | null;
  memberName: string | null;
  memberMatricule: string | null;
  matriculeRead: string | null;
  aiVerdict: string | null;
  ai: {
    verdict?: string;
    confidence?: number;
    explanation?: string;
    full_name?: string;
    matricule?: string;
    validity?: string;
    fraud_signals?: string[];
    steps_followed?: boolean[];
    screen_detected?: boolean;
    paper_copy_detected?: boolean;
    physical_card?: boolean;
    reflections_change?: boolean;
    error?: string;
  } | null;
  reason: string | null;
  device: string;
  phone: string;
  pcIp: string | null;
  phoneIp: string | null;
  frameCount: number;
  steps: CardLoginStep[];
  createdAt: string | null;
  expiresAt: string | null;
  decidedAt: string | null;
  reviewedBy: string | null;
}

export interface CardMember {
  uid: string;
  name: string;
  email: string;
  matricule: string | null;
  status: string;
  cardRevokedAt: string | null;
  cardValidity: string | null;
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
});

const pcHeaders = (secret: string) => ({ Accept: 'application/json', 'X-Card-Login': secret });
const phoneHeaders = (secret: string) => ({ Accept: 'application/json', 'X-Card-Phone': secret });

/** URL encoded in the QR code shown on the computer. */
export function cardLoginScanUrl(start: CardLoginStart): string {
  const u = new URL('/connexion-carte', window.location.origin);
  u.searchParams.set('r', start.id);
  u.searchParams.set('t', start.scanToken);
  return u.toString();
}

export interface CardLoginSettings {
  enabled: boolean;
  requireForMembers: boolean;
  requireForAdmins: boolean;
  model: string;
  hasKey: boolean;
  keyHint: string | null;
  keySource: 'admin' | 'config' | 'none';
  keyUnreadable: boolean;
  /** Provisional extension: cards ending in endYear accepted until `until` (YYYY-MM-DD). */
  grace: { endYear: number | null; until: string | null; active: boolean };
  /** Active members per recorded card validity ('' = not recorded). */
  cardValidities: Array<{ validity: string; members: number }>;
  /** Set while the automatic analysis keeps failing (super-admins alerted). */
  aiAlert: { since: string; error: string } | null;
}

/** A computer logged in with the card or approved from the app. */
export interface CardSession {
  id: string;
  via: 'card' | 'app';
  device: string;
  since: string | null;
  lastSeen: string | null;
  current: boolean;
}

export interface CardLoginStats {
  days: number;
  counts: {
    total: number;
    auto: number;
    app: number;
    admin_ok: number;
    admin_ko: number;
    refused: number;
    pending: number;
    ai_errors: number;
    retried: number;
    other: number;
  };
  hints: Array<{ key: string; label: string; count: number }>;
  gestures: Array<{ id: string; label: string; total: number; missed: number }>;
}

export const cardLogin = {
  config: () =>
    http<{ enabled: boolean; requiredForMembers: boolean; sessionIdleMinutes: number }>(
      '/auth/card/config'
    ),

  // ---- computer ----
  start: () => http<CardLoginStart>('/auth/card/start', json({})),
  status: (id: string, pcSecret: string) =>
    http<{
      status: CardLoginStatus;
      message: string;
      reason?: string;
      user?: any;
      role?: any;
      sessionIdleMinutes?: number;
    }>(`/auth/card/status?id=${encodeURIComponent(id)}`, { headers: pcHeaders(pcSecret) }),
  cancel: (id: string, pcSecret: string) =>
    http<{ ok: true }>('/auth/card/cancel', json({ id }, { 'X-Card-Login': pcSecret })),
  /** Téléphone perdu ou changé : demander à l'admin de déconnecter l'ancien. */
  releaseRequest: (id: string, pcSecret: string) =>
    http<{ status: CardLoginStatus; message: string }>(
      '/auth/card/release-request',
      json({ id }, { 'X-Card-Login': pcSecret })
    ),

  // ---- phone ----
  claim: (id: string, token: string) =>
    http<{
      phoneSecret: string;
      device: string;
      requestedAt: string;
      steps: CardLoginStep[];
      appApproval?: CardAppApprovalState;
    }>(
      '/auth/card/claim',
      json({ id, token })
    ),
  pair: (id: string, phoneSecret: string, pairCode: string) =>
    http<{ ok: true }>('/auth/card/pair', json({ id, pairCode }, { 'X-Card-Phone': phoneSecret })),
  verify: (
    id: string,
    phoneSecret: string,
    pairCode: string,
    frames: Array<{ step: string; blob: Blob }>
  ) => {
    const fd = new FormData();
    fd.append('id', id);
    fd.append('pairCode', pairCode);
    fd.append('steps', JSON.stringify(frames.map((f) => f.step)));
    frames.forEach((f, i) => fd.append('frames[]', f.blob, `frame-${i}.jpg`));
    return http<{ status: CardLoginStatus; message: string; reason: string | null; hints?: string[]; canRetry?: boolean }>(
      '/auth/card/verify',
      { method: 'POST', body: fd, headers: phoneHeaders(phoneSecret) }
    );
  },
  appApprove: (id: string, phoneSecret: string, pairCode: string) =>
    http<{ status: CardLoginStatus; message: string }>(
      '/auth/card/app-approve',
      json({ id, pairCode }, { 'X-Card-Phone': phoneSecret })
    ),
  appState: () => http<CardAppApprovalState>('/auth/card/app-state'),
  retry: (id: string, phoneSecret: string) =>
    http<{ steps: CardLoginStep[]; attemptsLeft: number }>(
      '/auth/card/retry',
      json({ id }, { 'X-Card-Phone': phoneSecret })
    ),
  phoneStatus: (id: string, phoneSecret: string) =>
    http<{ status: CardLoginStatus; message: string; reason: string | null; hints?: string[]; canRetry?: boolean }>(
      `/auth/card/phone-status?id=${encodeURIComponent(id)}`,
      { headers: phoneHeaders(phoneSecret) }
    ),

  // ---- admin ----
  adminRequests: (status: 'review' | 'all') =>
    http<{ items: CardLoginAdminItem[] }>(`/auth/card/admin/requests?status=${status}`),
  adminFrameUrl: (id: string, n: number) =>
    `/api/auth/card/admin/frame/${encodeURIComponent(id)}/${n}`,
  adminDecide: (id: string, decision: 'approve' | 'reject', matricule?: string) =>
    http<{ ok: true }>(
      `/auth/card/admin/requests/${encodeURIComponent(id)}/decision`,
      json({ decision, matricule })
    ),
  adminMembers: (q: string) =>
    http<{ items: CardMember[] }>(`/auth/card/admin/members?q=${encodeURIComponent(q)}`),
  adminCard: (
    uid: string,
    action: 'revoke' | 'restore' | 'logout' | 'validity',
    validity?: string
  ) => http<{ ok: true }>('/auth/card/admin/card', json({ uid, action, validity })),

  // ---- member: computers logged in ----
  sessions: () => http<{ items: CardSession[] }>('/auth/card/sessions'),
  revokeSession: (id: string | 'all') =>
    http<{ ok: true; revoked: number }>(
      '/auth/card/sessions/revoke',
      json(id === 'all' ? { all: true } : { id })
    ),

  // ---- admin statistics ----
  stats: (days: number) => http<CardLoginStats>(`/auth/card/admin/stats?days=${days}`),

  // ---- super-admin settings ----
  settings: () => http<CardLoginSettings>('/auth/card/admin/settings'),
  saveSettings: (patch: {
    apiKey?: string;
    clearKey?: boolean;
    model?: string;
    enabled?: boolean;
    requireForMembers?: boolean;
    requireForAdmins?: boolean;
    grace?: { endYear: number; until: string } | null;
  }) => http<CardLoginSettings>('/auth/card/admin/settings', json(patch)),
  renewCards: (validity: string, from: string) =>
    http<{ ok: true; updated: number; cardValidities: CardLoginSettings['cardValidities'] }>(
      '/auth/card/admin/settings/renew-cards',
      json({ validity, from })
    ),
  testSettings: () =>
    http<{ ok: boolean; message: string; models?: string[] }>('/auth/card/admin/settings/test', json({})),
};
