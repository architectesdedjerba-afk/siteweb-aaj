/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Paiement en ligne de la cotisation par carte bancaire (ClicToPay).
 */
import { http } from './api';
import { loadLogo } from './cotisationReceipt';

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
  kind?: 'cotisation' | 'don' | 'event';
  ref?: string | null;
  payerEmail?: string | null;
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
  donate: (amount: number) =>
    http<{ formUrl: string; orderNumber: string }>('/payments/don', {
      method: 'POST',
      body: JSON.stringify({ amount }),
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

export const PAYMENT_KIND_LABELS: Record<string, string> = {
  cotisation: 'Cotisation',
  don: 'Don',
  event: 'Évènement',
};

/** Reçu de don (PDF A5). */
export async function downloadDonationReceipt(d: OnlinePayment, donor: string): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' });
  const W = pdf.internal.pageSize.getWidth();
  const M = 14;
  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.6);
  pdf.rect(8, 8, W - 16, pdf.internal.pageSize.getHeight() - 16);
  const logo = await loadLogo();
  if (logo) {
    try {
      pdf.addImage(logo, 'PNG', M, 13, 16, 16);
    } catch {
      /* sans logo */
    }
  }
  const tx = logo ? M + 20 : M;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Association des Architectes de Jerba', tx, 19);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 116, 139);
  pdf.text('AAJ - aaj-web.com', tx, 25);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(30, 64, 175);
  pdf.text('REÇU DE DON', W - M, 19, { align: 'right' });
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text(`N° ${d.receiptNo || '—'}`, W - M, 25, { align: 'right' });
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(M, 33, W - M, 33);
  const rows: [string, string][] = [
    ['Donateur', donor],
    ['Montant', fmtTnd(d.amount).replace(/\s/g, ' ')],
    ['Date', new Date(d.paidAt || d.createdAt).toLocaleDateString('fr-FR')],
    ['Mode de paiement', 'Carte bancaire (ClicToPay)'],
    ['Référence', d.orderNumber + (d.pan ? ` / ${d.pan}` : '')],
  ];
  let y = 45;
  for (const [label, value] of rows) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.setTextColor(100, 116, 139);
    pdf.text(label, M, y);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(value, M + 45, y);
    y += 9;
  }
  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(10);
  pdf.setTextColor(100, 116, 139);
  pdf.text("L'association remercie chaleureusement le donateur pour son soutien.", M, y + 6);
  pdf.save(`recu-don-${d.receiptNo || d.orderNumber}.pdf`);
}
