/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * HTTP client for the PHP API at /api.
 * Session is carried via an httpOnly cookie set by the backend.
 */

import { fetchMapJson } from './mapGuard';
const API_BASE = '/api';

export async function http<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init.headers || {}),
    },
    ...init,
  });

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      /* non-json */
    }
  }

  if (!res.ok) {
    const msg = data?.message || data?.error || `HTTP ${res.status}`;
    const err: any = new Error(msg);
    err.code = data?.error || `http_${res.status}`;
    err.status = res.status;
    err.response = data;
    throw err;
  }
  return data as T;
}

/** Paiement de cotisation déclaré par un adhérent (en attente de validation). */
export interface PaymentDeclaration {
  id: number;
  uid: string;
  year: number;
  amount: number | null;
  method: string | null;
  reference: string | null;
  paidAt: string | null;
  proofFileId: string | null;
  proofUrl: string | null;
  note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'replaced';
  createdAt: string;
  reviewedName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** Note interne sur un adhérent (visible de la gestion uniquement). */
export interface MemberNote {
  uid: string;
  note: string;
  remindAt: string | null;
  updatedName: string | null;
  updatedAt: string;
}

/** Réponse publique de /api/verify/{uid}/{sig}. */
export interface MemberVerification {
  valid: boolean;
  name?: string;
  category?: string;
  licenseNumber?: string;
  active?: boolean;
  year?: number;
  paidCurrent?: boolean;
  upToDate?: boolean;
  lastPaidYear?: number | null;
  checkedAt?: string;
}

export const api = {
  // ---- auth ----
  login: (email: string, password: string) =>
    http<{ ok: true; user: any; role: any }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => http<{ ok: true }>('/auth/logout', { method: 'POST' }),
  me: () => http<{ user: any | null; role: any | null }>('/auth/me'),
  resetRequest: (email: string) =>
    http<{ ok: true }>('/auth/password-reset/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetVerify: (oobCode: string) =>
    http<{ ok: true; email: string }>('/auth/password-reset/verify', {
      method: 'POST',
      body: JSON.stringify({ oobCode }),
    }),
  resetConfirm: (oobCode: string, password: string) =>
    http<{ ok: true }>('/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify({ oobCode, password }),
    }),
  createAccount: (payload: {
    email: string;
    displayName?: string;
    firstName?: string;
    lastName?: string;
    role?: string;
    status?: string;
    category?: string;
    memberType?: string;
    memberTypeLetter?: string;
    birthDate?: string;
    licenseNumber?: string;
    mobile?: string;
    address?: string;
    cotisations?: Record<string, any>;
    trialStartedAt?: string;
    /** false : crée le compte sans envoyer l'e-mail de bienvenue. */
    sendWelcomeEmail?: boolean;
  }) =>
    http<{ ok: true; user: any; emailSent: boolean; tempPassword?: string }>('/auth/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  changePassword: (newPassword: string, currentPassword?: string) =>
    http<{ ok: true; user: any }>('/auth/password', {
      method: 'POST',
      body: JSON.stringify({ password: newPassword, currentPassword }),
    }),
  testMail: (to?: string) =>
    http<{
      ok: boolean;
      to: string;
      tcpOk: boolean | null;
      elapsedMs: number;
      smtp: {
        host: string;
        port: number;
        encryption: string;
        from_email: string;
        from_name: string;
        has_password: boolean;
      };
      log: string[];
    }>('/auth/test-mail', {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),

  // ---- Gérer adhésions : journal, relances, reçus ----
  memberAudit: (uid?: string, limit = 200) =>
    http<{
      items: Array<{
        id: number;
        uid: string;
        actorUid: string | null;
        actorName: string | null;
        action: string;
        details: any;
        createdAt: string;
      }>;
    }>(`/members/audit?limit=${limit}${uid ? `&uid=${encodeURIComponent(uid)}` : ''}`),
  memberReminders: (year: number) =>
    http<{ items: Array<{ uid: string; lastSentAt: string; count: number; auto: boolean }> }>(
      `/members/reminders?year=${year}`
    ),
  // Déclarations de paiement (adhérent → trésorier)
  declarePayment: (payload: {
    year: number;
    method: string;
    amount?: number;
    reference?: string;
    paidAt?: string;
    proofFileId?: string;
    note?: string;
  }) =>
    http<{ item: PaymentDeclaration }>('/members/declarations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  myPaymentDeclarations: () => http<{ items: PaymentDeclaration[] }>('/members/declarations/mine'),
  paymentDeclarations: (status: 'pending' | 'all' = 'pending') =>
    http<{ items: PaymentDeclaration[] }>(`/members/declarations?status=${status}`),
  approvePaymentDeclaration: (id: number, payload: { receivedBy?: string; amount?: number } = {}) =>
    http<{ ok: true; emailSent: boolean; user: any }>(`/members/declarations/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  rejectPaymentDeclaration: (id: number, reason: string) =>
    http<{ ok: true }>(`/members/declarations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  // Notes internes (gestion)
  memberNotes: () => http<{ items: MemberNote[] }>('/members/notes'),
  saveMemberNote: (uid: string, payload: { note: string; remindAt?: string | null }) =>
    http<{ item: MemberNote | null }>(`/members/notes/${encodeURIComponent(uid)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  /** E-mail groupé ({prenom} et {nom} sont remplacés pour chaque destinataire). */
  sendGroupEmail: (payload: { uids: string[]; subject: string; body: string }) =>
    http<{ ok: true; queued: number; skipped: number }>('/members/email', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  /** Lien public de vérification d'adhésion (QR de l'attestation). */
  memberVerifyLink: (uid?: string) =>
    http<{ url: string }>(`/members/verify-link${uid ? `?uid=${encodeURIComponent(uid)}` : ''}`),
  verifyMember: (uid: string, sig: string) =>
    http<MemberVerification>(`/verify/${encodeURIComponent(uid)}/${encodeURIComponent(sig)}`),
  sendCotisationReceipt: (uid: string, year: number) =>
    http<{ ok: true; emailSent: boolean; receiptNo: string | null }>('/members/receipt', {
      method: 'POST',
      body: JSON.stringify({ uid, year }),
    }),

  /** Relance manuelle de cotisation (e-mail + notification in-app). */
  sendCotisationReminder: (uids: string[], year: number) =>
    http<{ ok: true; sent: number; failed: number; skipped: number; year: number }>(
      '/notifications/cotisation-reminder',
      { method: 'POST', body: JSON.stringify({ uids, year }) }
    ),

  // ---- collections ----
  list: (
    name: string,
    params?: { orderBy?: string; where?: Array<[string, string, string | number]> }
  ) => {
    const qs = new URLSearchParams();
    if (params?.orderBy) qs.set('orderBy', params.orderBy);
    if (params?.where) {
      for (const [c, op, v] of params.where) qs.append('where', `${c}:${op}:${v}`);
    }
    const s = qs.toString();
    return http<{ items: any[] }>(`/collections/${encodeURIComponent(name)}${s ? `?${s}` : ''}`);
  },
  get: (name: string, id: string) =>
    http<{ item: any }>(`/collections/${encodeURIComponent(name)}/${encodeURIComponent(id)}`),
  create: (name: string, payload: Record<string, any>) =>
    http<{ item: any }>(`/collections/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  update: (name: string, id: string, patch: Record<string, any>) =>
    http<{ item: any; emailSent?: boolean }>(`/collections/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  remove: (name: string, id: string) =>
    http<{ ok: true }>(`/collections/${encodeURIComponent(name)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // ---- contact_messages sub-actions ----
  /**
   * Send an email reply to a contact message and persist the reply on
   * the row. Backend marks the message as replied and (if it was unread)
   * flips status to "read". `emailSent: false` means the DB was updated
   * but SMTP delivery failed — caller should warn the operator.
   */
  replyToContactMessage: (id: string, body: string) =>
    http<{ item: any; emailSent: boolean }>(
      `/collections/contact_messages/${encodeURIComponent(id)}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      },
    ),

  // ---- partner_ads sub-actions ----
  /** Compteur de clics d'une publicité partenaire (statistique partenaire). */
  trackAdClick: (id: string) =>
    http<{ ok: true }>(`/collections/partner_ads/${encodeURIComponent(id)}/click`, {
      method: 'POST',
    }),

  // ---- files ----
  uploadFile: async (file: File, folder: string, access?: 'public' | 'members' | 'private') => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('folder', folder);
    if (access) fd.append('access', access);
    return http<{
      ok: true;
      id: string;
      url: string;
      path: string;
      name: string;
      size: number;
      type: string;
    }>('/files', { method: 'POST', body: fd });
  },
  deleteFile: (id: string) =>
    http<{ ok: true }>(`/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- appels à candidatures : pré-remplissage par l'IA ----
  callsAiExtract: (fileIds: string[], categories: string[]) =>
    http<{
      ok: true;
      model: string;
      skipped: string[];
      fields: Record<
        | 'title'
        | 'category'
        | 'organizer'
        | 'location'
        | 'description'
        | 'eligibility'
        | 'requiredDocuments'
        | 'deadline'
        | 'externalLink',
        string
      >;
    }>('/calls-ai/extract', { method: 'POST', body: JSON.stringify({ fileIds, categories }) }),

  // ---- UNESCO ----
  unesco: {
    geojson: () =>
      fetchMapJson<{
        type: 'FeatureCollection';
        features: Array<{
          type: 'Feature';
          properties: Record<string, any>;
          geometry: { type: string; coordinates: any };
        }>;
        bbox: [number, number, number, number] | null;
        sources: Array<{
          id: string;
          title: string;
          description: string | null;
          featureCount: number;
          sortOrder: number;
          bbox: [number, number, number, number] | null;
        }>;
      }>('/unesco/geojson'),

    listKmzSources: () => http<{ items: UnescoKmzSource[] }>('/unesco/kmz-sources'),
    uploadKmz: async (file: File, title?: string, description?: string) => {
      const fd = new FormData();
      fd.append('file', file);
      if (title) fd.append('title', title);
      if (description) fd.append('description', description);
      return http<{ item: UnescoKmzSource }>('/unesco/kmz-sources', { method: 'POST', body: fd });
    },
    updateKmzSource: (
      id: string,
      patch: Partial<Pick<UnescoKmzSource, 'title' | 'description' | 'isActive' | 'sortOrder'>>
    ) =>
      http<{ item: UnescoKmzSource }>(`/unesco/kmz-sources/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
    deleteKmzSource: (id: string) =>
      http<{ ok: true }>(`/unesco/kmz-sources/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    listZones: () => http<{ items: UnescoZone[] }>('/unesco/zones'),
    updateZone: (id: string, patch: Partial<UnescoZone>) =>
      http<{ item: UnescoZone }>(`/unesco/zones/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),

    listDocuments: () => http<{ items: UnescoDocument[] }>('/unesco/documents'),
    createDocument: (payload: Partial<UnescoDocument>) =>
      http<{ item: UnescoDocument }>('/unesco/documents', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateDocument: (id: string, patch: Partial<UnescoDocument>) =>
      http<{ item: UnescoDocument }>(`/unesco/documents/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
    deleteDocument: (id: string) =>
      http<{ ok: true }>(`/unesco/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    listPermits: (params?: { scope?: 'mine' | 'all'; status?: string }) => {
      const qs = new URLSearchParams();
      if (params?.scope) qs.set('scope', params.scope);
      if (params?.status) qs.set('status', params.status);
      const s = qs.toString();
      return http<{ items: UnescoPermit[] }>(`/unesco/permits${s ? `?${s}` : ''}`);
    },
    getPermit: (id: string) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}`),
    createPermit: (payload: Partial<UnescoPermit>) =>
      http<{ item: UnescoPermit }>('/unesco/permits', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updatePermit: (id: string, patch: Partial<UnescoPermit>) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      }),
    deletePermit: (id: string) =>
      http<{ ok: true }>(`/unesco/permits/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    submitPermit: (id: string) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}/submit`, {
        method: 'POST',
      }),
    /** Renvoi du dossier corrigé (après rectification / révision demandée par l'INP). */
    resubmitPermit: (id: string, message?: string) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}/resubmit`, {
        method: 'POST',
        body: JSON.stringify({ message: message || '' }),
      }),
    /** Nouvelle demande (brouillon) à partir d'un dossier refusé : mêmes informations et pièces. */
    reapplyPermit: (id: string) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}/reapply`, {
        method: 'POST',
      }),
    /** Vérification publique d'un avis INP (cible du QR code). */
    verifyAvis: (code: string) =>
      http<{ item: UnescoAvisVerification }>(`/unesco/verify/${encodeURIComponent(code)}`),
    addPermitEvent: (
      id: string,
      payload: {
        toStatus?: string | null;
        message?: string;
        isInternal?: boolean;
        /** Sens de l'avis de l'architecte INP Djerba (étape local_opinion). */
        opinionVerdict?: string;
      }
    ) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}/events`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    attachPermitFile: (id: string, payload: { fileId: string; title?: string; kind?: string }) =>
      http<{ item: UnescoPermit }>(`/unesco/permits/${encodeURIComponent(id)}/files`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    detachPermitFile: (id: string, permitFileId: string) =>
      http<{ item: UnescoPermit }>(
        `/unesco/permits/${encodeURIComponent(id)}/files/${encodeURIComponent(permitFileId)}`,
        { method: 'DELETE' }
      ),

    statusCounts: () =>
      http<{ counts: Record<string, number>; pendingReview: number }>('/unesco/status-counts'),

    listStatuses: () =>
      http<{ items: UnescoPermitStatusDef[] }>('/unesco/permit-statuses'),
    createStatus: (payload: {
      key: string;
      label: string;
      colorClass?: string;
      sortOrder?: number;
      isActive?: boolean;
      nextStatuses?: string[];
    }) =>
      http<{ item: UnescoPermitStatusDef }>('/unesco/permit-statuses', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateStatus: (
      key: string,
      patch: Partial<{
        label: string;
        colorClass: string;
        sortOrder: number;
        isActive: boolean;
        nextStatuses: string[];
      }>
    ) =>
      http<{ item: UnescoPermitStatusDef }>(
        `/unesco/permit-statuses/${encodeURIComponent(key)}`,
        { method: 'PUT', body: JSON.stringify(patch) }
      ),
    deleteStatus: (key: string) =>
      http<{ ok: true }>(`/unesco/permit-statuses/${encodeURIComponent(key)}`, {
        method: 'DELETE',
      }),
  },

  // ---- notifications ----
  notifications: {
    // Email template management
    schema: () =>
      http<{
        events: Array<{
          id: string;
          label: string;
          kind: 'single' | 'dual';
          vars: Array<{ key: string; desc: string }>;
          defaults: NotificationEventConfigOnWire;
        }>;
        currentSettings: { events: Record<string, NotificationEventConfigOnWire> };
      }>('/notifications/schema'),
    test: (event: string, field: 'applicant' | 'admin' | 'single', to: string) =>
      http<{ ok: boolean }>('/notifications/test', {
        method: 'POST',
        body: JSON.stringify({ event, field, to }),
      }),
    // In-app notifications
    unreadCount: () =>
      http<{ unread: number; active: number; total: number }>('/notifications/unread-count'),
    broadcast: (payload: {
      scope?: 'all' | 'active' | 'admins' | 'representatives' | 'members';
      uids?: string[];
      type?: string;
      title: string;
      body?: string;
      link?: string;
      icon?: string;
      priority?: 'low' | 'normal' | 'high';
      data?: Record<string, any>;
    }) =>
      http<{ ok: true; sent: number; targeted: number; scope: string }>('/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    markAllRead: () =>
      http<{ ok: true; updated: number }>('/notifications/mark-all-read', { method: 'POST' }),
    archiveAllRead: () =>
      http<{ ok: true; updated: number }>('/notifications/archive-all-read', { method: 'POST' }),
    bulk: (action: 'read' | 'unread' | 'archive' | 'unarchive' | 'delete', ids: string[]) =>
      http<{ ok: true; affected: number; action: string }>('/notifications/bulk', {
        method: 'POST',
        body: JSON.stringify({ action, ids }),
      }),
    clearArchived: () =>
      http<{ ok: true; deleted: number }>('/notifications/clear-archived', { method: 'DELETE' }),
  },
};

/**
 * Wire-format event config — see `src/lib/notifications.ts` for the richer
 * domain type. Kept structurally identical here to avoid a circular import.
 */
interface NotificationEventConfigOnWire {
  enabled: boolean;
  extraRecipients: string[];
  subject?: string;
  html?: string;
  applicantSubject?: string;
  applicantHtml?: string;
  adminSubject?: string;
  adminHtml?: string;
}

// ---- UNESCO types ----
export interface UnescoGeoJsonSource {
  id: string;
  title: string;
  description: string | null;
  featureCount: number;
  sortOrder: number;
  bbox: [number, number, number, number] | null;
}

export interface UnescoKmzSource {
  id: string;
  title: string;
  description: string | null;
  kmzFileId: string | null;
  geojsonPath: string | null;
  bbox: [number, number, number, number] | null;
  featureCount: number;
  isActive: boolean;
  sortOrder: number;
  createdBy: string | null;
  createdAt: string | null;
}

export interface UnescoZone {
  id: string;
  kmzSourceId: string;
  featureKey: string;
  name: string;
  zoneType: string;
  color: string;
  regulationShort: string | null;
  regulationDocId: string | null;
  externalUrl: string | null;
  bbox: [number, number, number, number] | null;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UnescoDocument {
  id: string;
  title: string;
  description: string | null;
  category: string;
  fileId: string | null;
  downloadUrl: string | null;
  externalUrl: string | null;
  year: string | null;
  language: string | null;
  sortOrder: number;
  isVisible: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

// The 8 historical statuses are seeded as system rows in
// `unesco_permit_statuses` (migration 014) and remain referenced by the
// PHP state machine. Custom statuses added later from "Paramètres
// UNESCO → Statuts" widen this set at runtime, hence the `string`
// fallback so untyped custom keys are accepted everywhere a status is
// passed around.
export type UnescoPermitStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'info_requested'
  | 'decision_pending'
  | 'site_survey'
  | 'location_correction'
  | 'local_opinion'
  | 'national_commission'
  | 'approved'
  | 'approved_reserves'
  | 'rejected'
  | 'withdrawn'
  | (string & {});

export interface UnescoPermitStatusDef {
  key: string;
  label: string;
  colorClass: string;
  sortOrder: number;
  isSystem: boolean;
  isInitial: boolean;
  isTerminal: boolean;
  allowsApplicantEdit: boolean;
  isApplicantWithdrawTarget: boolean;
  nextStatuses: string[];
  isActive: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UnescoPermitEvent {
  id: string;
  permitId: string;
  authorUid: string | null;
  authorName: string;
  kind: string;
  fromStatus: string | null;
  toStatus: string | null;
  message: string | null;
  isInternal: boolean;
  createdAt: string | null;
}

export interface UnescoPermitFile {
  id: string;
  permitId: string;
  fileId: string;
  downloadUrl: string;
  kind: string;
  title: string | null;
  originalName: string | null;
  sizeBytes: number | null;
  mimeType: string | null;
  uploadedBy: string | null;
  createdAt: string | null;
}

export interface UnescoApplicantSummary {
  uid: string;
  email: string | null;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  mobile: string | null;
}

export interface UnescoPermit {
  id: string;
  applicantUid: string;
  applicant: UnescoApplicantSummary | null;
  projectRef: string | null;
  title: string;
  description: string | null;
  address: string | null;
  city: string | null;
  parcelNumber: string | null;
  latitude: number | null;
  longitude: number | null;
  autoZoneId: string | null;
  autoZone: UnescoZone | null;
  finalZoneId: string | null;
  finalZone: UnescoZone | null;
  projectType: string | null;
  surfaceSqm: number | null;
  floorsCount: number | null;
  status: UnescoPermitStatus;
  submittedAt: string | null;
  decisionAt: string | null;
  decisionNote: string | null;
  reviewerUid: string | null;
  /** Origine : refus de la commission des permis de bâtir, ou dépôt direct. */
  origin?: UnescoPermitOrigin | null;
  commissionRef?: string | null;
  commissionDate?: string | null;
  /** Étape reprise quand l'architecte renvoie son dossier corrigé. */
  resumeStatus?: string | null;
  /** Dossier refusé dont cette demande est issue. */
  previousPermitId?: string | null;
  previousPermit?: { id: string; title: string; status: string; avisNumber: string | null } | null;
  /** Nouvelles demandes déposées à partir de ce dossier (s'il a été refusé). */
  nextPermits?: Array<{ id: string; title: string; status: string }>;
  /** Avis définitif de la commission nationale (n° + code du QR code). */
  avis?: UnescoAvisRef | null;
  /** Avis de l'architecte INP Djerba (visible par l'INP seulement). */
  localOpinion?: UnescoLocalOpinion | null;
  /** Ce que l'utilisateur courant peut faire (détail uniquement). */
  viewer?: UnescoPermitViewer;
  createdAt: string | null;
  updatedAt: string | null;
  events: UnescoPermitEvent[];
  files: UnescoPermitFile[];
}

export type UnescoPermitOrigin = 'commission_refusal' | 'direct';

export interface UnescoAvisRef {
  number: string;
  code: string;
  issuedAt: string | null;
  verifyUrl: string;
}

export interface UnescoLocalOpinion {
  verdict: 'favorable' | 'favorable_reserves' | 'defavorable' | string;
  verdictLabel: string;
  text: string;
  issuedAt: string | null;
  byName: string;
}

export interface UnescoPermitViewer {
  isOwner: boolean;
  isInp: boolean;
  isMunicipality: boolean;
  roles: Array<'full' | 'local' | 'regional' | 'national' | 'municipality'>;
  canComment: boolean;
  canEdit: boolean;
  canResubmit: boolean;
  canReapply: boolean;
  allowedTransitions: string[];
}

export interface UnescoAvisVerification {
  number: string;
  code: string;
  issuedAt: string | null;
  status: string;
  statusLabel: string;
  title: string;
  municipality: string | null;
  address: string | null;
  architect: string;
  projectRef: string | null;
  architectureFiles: number;
}
