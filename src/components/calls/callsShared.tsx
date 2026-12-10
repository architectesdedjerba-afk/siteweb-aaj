/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Constantes et petits composants partagés par la section « Appels à
// candidatures » (vue adhérent + administration).

export const CALL_CATEGORIES = [
  'Concours',
  'Jury',
  'Exposition',
  'Formation',
  'Bourse / Résidence',
  'Mission / Expertise',
  'Commission',
  'Autre',
] as const;

export type CallStatus = 'draft' | 'open' | 'closed';
export type ApplicationStatus = 'submitted' | 'shortlisted' | 'accepted' | 'rejected' | 'withdrawn';

export const APPLICATION_STATUS_META: Record<ApplicationStatus, { label: string; className: string }> = {
  submitted: { label: 'Envoyée', className: 'bg-aaj-soft text-aaj-royal border-aaj-royal/20' },
  shortlisted: { label: 'Présélectionnée', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  accepted: { label: 'Retenue', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: 'Non retenue', className: 'bg-red-50 text-red-700 border-red-200' },
  withdrawn: { label: 'Retirée', className: 'bg-slate-50 text-slate-500 border-slate-200' },
};

export const CALL_STATUS_META: Record<CallStatus, { label: string; className: string }> = {
  draft: { label: 'Brouillon', className: 'bg-slate-50 text-slate-500 border-slate-200' },
  open: { label: 'Ouvert', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  closed: { label: 'Clos', className: 'bg-red-50 text-red-700 border-red-200' },
};

const todayIso = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** Jours restants avant la date limite (0 = aujourd'hui, négatif = dépassée). */
export const daysUntil = (deadline?: string | null): number | null => {
  if (!deadline || !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) return null;
  const a = new Date(`${todayIso()}T00:00:00`);
  const b = new Date(`${deadline}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
};

/** Un appel accepte des candidatures : ouvert et date limite non dépassée. */
export const isCallAcceptingApplications = (call: any): boolean => {
  if (!call || call.status !== 'open') return false;
  const d = daysUntil(call.deadline);
  return d === null || d >= 0;
};

export const formatDeadline = (deadline?: string | null): string => {
  if (!deadline) return 'Sans date limite';
  const d = new Date(`${deadline}T00:00:00`);
  if (isNaN(d.getTime())) return deadline;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

export const formatCreatedAt = (value: any): string => {
  const d: Date | null = value?.toDate?.() ?? (typeof value === 'string' ? new Date(value) : null);
  if (!d || isNaN(d.getTime())) return '';
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const StatusPill = ({ label, className }: { label: string; className: string }) => (
  <span
    className={`inline-flex items-center text-[9px] font-black uppercase tracking-[2px] px-2.5 py-1 rounded border ${className}`}
  >
    {label}
  </span>
);

export const DeadlineBadge = ({ call }: { call: any }) => {
  if (call.status === 'closed') return <StatusPill {...CALL_STATUS_META.closed} />;
  if (call.status === 'draft') return <StatusPill {...CALL_STATUS_META.draft} />;
  const d = daysUntil(call.deadline);
  if (d === null) return <StatusPill {...CALL_STATUS_META.open} />;
  if (d < 0) return <StatusPill label="Délai dépassé" className={CALL_STATUS_META.closed.className} />;
  if (d === 0) return <StatusPill label="Dernier jour" className="bg-red-50 text-red-700 border-red-200" />;
  if (d <= 7) return <StatusPill label={`J-${d}`} className="bg-amber-50 text-amber-700 border-amber-200" />;
  return <StatusPill label={`J-${d}`} className={CALL_STATUS_META.open.className} />;
};

export const fileUrl = (id: string) => `/api/files/${encodeURIComponent(id)}`;
