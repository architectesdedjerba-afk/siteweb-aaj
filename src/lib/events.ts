/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Évènements & formations : types et appels API (/api/events).
 */
import { http } from './api';

export type EventStatus = 'draft' | 'open' | 'closed' | 'cancelled';
export type SignupStatus = 'pending' | 'paid' | 'free' | 'cancelled';

export interface EventSignup {
  id: number;
  eventId: string;
  uid: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  price: number;
  status: SignupStatus;
  payMethod: string | null;
  paymentRef: string | null;
  receiptNo: string | null;
  note: string | null;
  checkedInAt: string | null;
  createdAt: string;
  paidAt: string | null;
  eventTitle?: string;
  eventStartsAt?: string;
  eventLocation?: string | null;
}

export interface AajEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startsAt: string;
  endsAt: string | null;
  deadline: string | null;
  capacity: number | null;
  remaining: number | null;
  priceMember: number;
  pricePublic: number | null;
  allowOnsite: boolean;
  status: EventStatus;
  imageUrl: string | null;
  registrationOpen: boolean;
  mySignup?: EventSignup | null;
  counts?: {
    total: number;
    paid: number;
    pending: number;
    free: number;
    cancelled: number;
    collected: number;
    expected: number;
  };
}

export interface EventInput {
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string;
  deadline: string;
  capacity: string;
  priceMember: string;
  pricePublic: string;
  allowOnsite: boolean;
  status: EventStatus;
  imageUrl: string;
}

export const eventsApi = {
  list: () => http<{ items: AajEvent[]; isMember: boolean; cardPayment: boolean }>('/events'),
  mine: () => http<{ items: EventSignup[] }>('/events/mine'),
  signup: (
    id: string,
    payload: { fullName?: string; email?: string; phone?: string; pay: 'card' | 'onsite' }
  ) =>
    http<{ signup: EventSignup; formUrl?: string }>(`/events/${encodeURIComponent(id)}/signup`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  cancel: (id: string) =>
    http<{ ok: true }>(`/events/${encodeURIComponent(id)}/signup`, { method: 'DELETE' }),
  adminList: () => http<{ items: AajEvent[] }>('/events/admin'),
  save: (id: string | null, payload: Partial<EventInput>) =>
    http<{ item: AajEvent }>(id ? `/events/admin/${id}` : '/events/admin', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    }),
  remove: (id: string) => http<{ ok: true }>(`/events/admin/${id}`, { method: 'DELETE' }),
  signups: (id: string) => http<{ items: EventSignup[] }>(`/events/admin/${id}/signups`),
  addSignup: (
    id: string,
    payload: { fullName: string; email: string; phone?: string; price?: string }
  ) =>
    http<{ items: EventSignup[] }>(`/events/admin/${id}/signups`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  signupAction: (
    sid: number,
    action: 'paid' | 'unpaid' | 'cancel' | 'checkin' | 'uncheckin',
    payload: { method?: string; reference?: string } = {}
  ) =>
    http<{ item: EventSignup }>(`/events/admin/signups/${sid}/${action}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export const SIGNUP_STATUS_LABELS: Record<SignupStatus, string> = {
  pending: 'À régler',
  paid: 'Payé',
  free: 'Confirmé',
  cancelled: 'Annulé',
};
export const SIGNUP_STATUS_TONES: Record<SignupStatus, string> = {
  pending: 'bg-amber-50 text-amber-800',
  paid: 'bg-green-50 text-green-700',
  free: 'bg-blue-50 text-aaj-royal',
  cancelled: 'bg-slate-100 text-slate-500',
};
export const EVENT_STATUS_LABELS: Record<EventStatus, string> = {
  draft: 'Brouillon',
  open: 'Inscriptions ouvertes',
  closed: 'Inscriptions closes',
  cancelled: 'Annulé',
};

export const fmtEventDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

export const fmtPrice = (n: number | null) =>
  n === null
    ? '—'
    : n === 0
      ? 'Gratuit'
      : `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
