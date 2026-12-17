/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Paiement en ligne de la cotisation par carte bancaire (ClicToPay).
 */
import { http } from './api';

export type OnlinePaymentStatus =
  | 'created'
  | 'pending'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'error'
  | 'mismatch'
  | 'refunded';

export interface OnlinePayment {
  id: number;
  orderNumber: string;
  year: number;
  amount: number;
  status: OnlinePaymentStatus;
  message: string | null;
  pan: string | null;
  receiptNo: string | null;
  createdAt: string;
  paidAt: string | null;
  uid?: string;
  mode?: 'test' | 'prod';
  approvalCode?: string | null;
  gatewayOrderId?: string | null;
  memberName?: string | null;
}

export interface PaymentOptions {
  enabled: boolean;
  test: boolean;
  years: { year: number; amount: number }[];
  noTarif: boolean;
  items: OnlinePayment[];
  profile: unknown | null;
}

export interface ClicToPaySettings {
  enabled: boolean;
  mode: 'test' | 'prod';
  username: string;
  hasPassword: boolean;
  source: 'admin' | 'config' | 'none';
  ready: boolean;
  returnUrl: string;
}

export const paymentsApi = {
  options: () => http<PaymentOptions>('/payments/options'),
  payCotisation: (year: number) =>
    http<{ formUrl: string; orderNumber: string }>('/payments/cotisation', {
      method: 'POST',
      body: JSON.stringify({ year }),
    }),
  adminList: () => http<{ items: OnlinePayment[] }>('/payments/admin'),
  adminCheck: (id: number) =>
    http<{ item: OnlinePayment }>(`/payments/admin/${id}/check`, { method: 'POST' }),
  settings: () => http<ClicToPaySettings>('/payments/settings'),
  saveSettings: (
    patch: Partial<{
      enabled: boolean;
      mode: 'test' | 'prod';
      username: string;
      password: string;
      clearPassword: boolean;
    }>
  ) =>
    http<ClicToPaySettings>('/payments/settings', { method: 'POST', body: JSON.stringify(patch) }),
  testSettings: () =>
    http<{ ok: boolean; message: string }>('/payments/settings/test', { method: 'POST' }),
};

export const PAYMENT_STATUS_LABELS: Record<OnlinePaymentStatus, string> = {
  created: 'Créée',
  pending: 'En cours',
  paid: 'Payée',
  failed: 'Refusée',
  expired: 'Abandonnée',
  error: 'Erreur',
  mismatch: 'À vérifier',
  refunded: 'Remboursée',
};

export const PAYMENT_STATUS_TONES: Record<OnlinePaymentStatus, string> = {
  created: 'bg-slate-100 text-slate-700',
  pending: 'bg-blue-50 text-aaj-royal',
  paid: 'bg-green-50 text-green-700',
  failed: 'bg-red-50 text-red-700',
  expired: 'bg-slate-100 text-slate-600',
  error: 'bg-red-50 text-red-700',
  mismatch: 'bg-amber-50 text-amber-800',
  refunded: 'bg-slate-100 text-slate-700',
};

export const fmtTnd = (n: number) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} DT`;
