/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shared UI primitives + helpers used across the UNESCO feature.
 */

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type UnescoPermitStatus, type UnescoPermitStatusDef } from '../../lib/api';

// Fallback definitions used until the live list from the API resolves
// (or if the call fails). Mirrors migration 031 (circuit des avis INP) so
// badges and dropdowns render correctly on first paint.
const st = (
  key: string,
  label: string,
  colorClass: string,
  sortOrder: number,
  flags: Pick<
    UnescoPermitStatusDef,
    'isInitial' | 'isTerminal' | 'allowsApplicantEdit' | 'isApplicantWithdrawTarget' | 'isActive'
  >,
  nextStatuses: string[]
): UnescoPermitStatusDef => ({
  key,
  label,
  colorClass,
  sortOrder,
  isSystem: true,
  ...flags,
  nextStatuses,
  createdAt: null,
  updatedAt: null,
});

export const DEFAULT_PERMIT_STATUSES: UnescoPermitStatusDef[] = [
  st(
    'draft',
    'Brouillon',
    'bg-slate-100 text-slate-700 border-slate-200',
    10,
    {
      isInitial: true,
      isTerminal: false,
      allowsApplicantEdit: true,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['submitted', 'withdrawn']
  ),
  st(
    'submitted',
    "Reçu par l'INP",
    'bg-blue-50 text-blue-700 border-blue-200',
    20,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['site_survey', 'info_requested', 'withdrawn']
  ),
  st(
    'site_survey',
    'Enquête sur terrain (INP Djerba)',
    'bg-indigo-50 text-indigo-700 border-indigo-200',
    30,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['location_correction', 'info_requested', 'local_opinion', 'withdrawn']
  ),
  st(
    'location_correction',
    "Rectification d'emplacement demandée",
    'bg-orange-50 text-orange-700 border-orange-200',
    35,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: true,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['site_survey', 'withdrawn']
  ),
  st(
    'info_requested',
    'Renvoyé pour révision',
    'bg-amber-50 text-amber-700 border-amber-200',
    40,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: true,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['submitted', 'site_survey', 'local_opinion', 'national_commission', 'withdrawn']
  ),
  st(
    'local_opinion',
    "Avis INP Djerba transmis à l'INP Tunis",
    'bg-cyan-50 text-cyan-700 border-cyan-200',
    50,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['national_commission', 'site_survey', 'info_requested']
  ),
  st(
    'national_commission',
    'En commission nationale',
    'bg-purple-50 text-purple-700 border-purple-200',
    55,
    {
      isInitial: false,
      isTerminal: false,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    ['approved', 'approved_reserves', 'rejected', 'info_requested']
  ),
  st(
    'approved',
    'Avis favorable',
    'bg-emerald-50 text-emerald-700 border-emerald-200',
    60,
    {
      isInitial: false,
      isTerminal: true,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    []
  ),
  st(
    'approved_reserves',
    'Avis favorable avec réserves',
    'bg-lime-50 text-lime-800 border-lime-200',
    65,
    {
      isInitial: false,
      isTerminal: true,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    []
  ),
  st(
    'rejected',
    'Avis défavorable',
    'bg-red-50 text-red-700 border-red-200',
    70,
    {
      isInitial: false,
      isTerminal: true,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: false,
      isActive: true,
    },
    []
  ),
  st(
    'withdrawn',
    'Retirée',
    'bg-slate-100 text-slate-500 border-slate-200',
    80,
    {
      isInitial: false,
      isTerminal: true,
      allowsApplicantEdit: false,
      isApplicantWithdrawTarget: true,
      isActive: true,
    },
    []
  ),
];

const PermitStatusesContext = createContext<UnescoPermitStatusDef[]>(DEFAULT_PERMIT_STATUSES);

export function PermitStatusesProvider({
  statuses,
  children,
}: {
  statuses: UnescoPermitStatusDef[] | null;
  children: ReactNode;
}) {
  const value = useMemo(
    () => (statuses && statuses.length > 0 ? statuses : DEFAULT_PERMIT_STATUSES),
    [statuses]
  );
  return <PermitStatusesContext.Provider value={value}>{children}</PermitStatusesContext.Provider>;
}

export function usePermitStatuses(): UnescoPermitStatusDef[] {
  return useContext(PermitStatusesContext);
}

export function usePermitStatusDef(key: string): UnescoPermitStatusDef | null {
  const list = usePermitStatuses();
  return list.find((s) => s.key === key) ?? null;
}

// One-shot loader: each top-level UNESCO view calls this hook to fetch
// the live status list and feed the context. The fetch is fire-and-forget
// — failure simply keeps the DEFAULT_PERMIT_STATUSES fallback so the UI
// never breaks if the new endpoint is unavailable.
export function useFetchPermitStatuses(): UnescoPermitStatusDef[] | null {
  const [statuses, setStatuses] = useState<UnescoPermitStatusDef[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.unesco
      .listStatuses()
      .then((res) => {
        if (!cancelled) setStatuses(res.items);
      })
      .catch(() => {
        if (!cancelled) setStatuses(DEFAULT_PERMIT_STATUSES);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return statuses;
}

export function permitStatusLabel(key: string, list: UnescoPermitStatusDef[]): string {
  return list.find((s) => s.key === key)?.label ?? key;
}

export function permitStatusColor(key: string, list: UnescoPermitStatusDef[]): string {
  return (
    list.find((s) => s.key === key)?.colorClass ?? 'bg-slate-100 text-slate-700 border-slate-200'
  );
}

export function permitNextStatuses(
  fromKey: string,
  list: UnescoPermitStatusDef[]
): UnescoPermitStatusDef[] {
  const def = list.find((s) => s.key === fromKey);
  if (!def) return [];
  const order = new Map<string, number>();
  list.forEach((s, i) => order.set(s.key, i));
  return def.nextStatuses
    .map((k) => list.find((s) => s.key === k && s.isActive))
    .filter((s): s is UnescoPermitStatusDef => Boolean(s))
    .sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
}

export const DOCUMENT_CATEGORIES: Array<{ key: string; label: string }> = [
  { key: 'classement', label: 'Dossier de classement' },
  { key: 'reglement', label: 'Règlements & guides' },
  { key: 'plan', label: 'Plan de gestion' },
  { key: 'carto', label: 'Cartographie & zonage' },
  { key: 'jurisprudence', label: 'Jurisprudence & décisions' },
  { key: 'presse', label: 'Presse & communications' },
  { key: 'autre', label: 'Autre' },
];

export const ZONE_TYPE_LABELS: Record<string, string> = {
  core: 'Zone centrale',
  buffer: 'Zone tampon',
  protected: 'Zone de protection',
  restricted: 'Zone restreinte',
};

// Fixed list for permit "Municipalité" dropdown (Djerba).
export const DJERBA_MUNICIPALITIES: string[] = ['Ajim', 'Midoun', 'Houmt Souk'];

// Land type is an exclusive choice: the parcel is either urban or agricultural.
// Stored in the existing `parcel_number` column as one of these values so we
// avoid a schema migration.
export const LAND_TYPES: Array<{ key: string; label: string }> = [
  { key: 'Zone urbaine', label: 'Zone urbaine' },
  { key: 'Zone agricole', label: 'Zone agricole' },
];

// Labels + metadata for the three mandatory upload slots on the permit
// form. `kind` maps to the `unesco_permit_files.kind` column.
export const PERMIT_MAIN_UPLOAD_SLOTS: Array<{
  kind: string;
  label: string;
  hint: string;
}> = [
  {
    kind: 'architecture',
    label: 'Dossier architecture',
    hint: 'Plans, façades, coupes (PDF ou image).',
  },
  {
    kind: 'topography',
    label: 'Relevé topographique',
    hint: 'Levé de géomètre (PDF ou image).',
  },
  {
    kind: 'property_deed',
    label: 'Acte de propriété',
    hint: 'Justificatif légal du titre de propriété.',
  },
];

export function StatusBadge({ status }: { status: UnescoPermitStatus }) {
  const list = usePermitStatuses();
  const def = list.find((s) => s.key === status);
  const label = def?.label ?? status;
  const color = def?.colorClass ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded text-[10px] font-black uppercase tracking-widest ${color}`}
    >
      {label}
    </span>
  );
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function documentCategoryLabel(key: string): string {
  return DOCUMENT_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

export function zoneTypeLabel(key: string): string {
  return ZONE_TYPE_LABELS[key] ?? key;
}

// ---------------------------------------------------------------------
// Circuit des demandes d'avis INP
// ---------------------------------------------------------------------

export const PERMIT_ORIGINS: Array<{
  key: 'commission_refusal' | 'direct';
  label: string;
  hint: string;
}> = [
  {
    key: 'commission_refusal',
    label: 'Refus de la commission des permis de bâtir',
    hint: "Le dossier a été refusé en commission : la municipalité demande l'avis de l'INP.",
  },
  {
    key: 'direct',
    label: "Dépôt direct par l'architecte",
    hint: "L'architecte dépose directement, sachant que la municipalité demandera l'avis de l'INP.",
  },
];

export function permitOriginLabel(key: string | null | undefined): string {
  return PERMIT_ORIGINS.find((o) => o.key === key)?.label ?? '—';
}

/** Sens de l'avis de l'architecte INP Djerba (transmis à l'INP Tunis). */
export const LOCAL_OPINION_VERDICTS: Array<{ key: string; label: string }> = [
  { key: 'favorable', label: 'Favorable' },
  { key: 'favorable_reserves', label: 'Favorable avec réserves' },
  { key: 'defavorable', label: 'Défavorable' },
];

/** Qui agit à chaque étape (affiché dans l'interface). */
export const STATUS_ACTOR_HINT: Record<string, string> = {
  submitted:
    "Reçu simultanément par l'INP Tunis, l'inspection régionale de Sfax et l'architecte INP de Djerba.",
  site_survey: "L'architecte INP de Djerba vérifie l'emplacement sur le terrain.",
  location_correction:
    "L'architecte déposeur doit rectifier l'emplacement puis renvoyer le dossier.",
  info_requested: "L'architecte déposeur doit compléter le dossier puis le renvoyer.",
  local_opinion: "Avis de l'architecte INP de Djerba transmis à l'INP Tunis.",
  national_commission: 'Dossier examiné par la commission nationale (INP Tunis).',
  approved: 'Avis définitif rendu par la commission nationale.',
  approved_reserves: 'Avis définitif rendu par la commission nationale.',
  rejected: 'Avis définitif rendu par la commission nationale.',
};

/** Statuts « avis définitif » (terminaux hors retrait). */
export function isVerdictStatus(def: UnescoPermitStatusDef | null | undefined): boolean {
  return !!def && def.isTerminal && !def.isApplicantWithdrawTarget;
}

const WORKFLOW_STEPS: Array<{ label: string; sub: string; keys: string[] }> = [
  { label: 'Dépôt', sub: 'Architecte', keys: ['draft'] },
  { label: 'Réception INP', sub: 'Tunis · Sfax · Djerba', keys: ['submitted'] },
  {
    label: 'Enquête sur terrain',
    sub: 'Architecte INP Djerba',
    keys: ['site_survey', 'location_correction', 'info_requested', 'under_review'],
  },
  { label: 'Avis INP Djerba', sub: "Transmis à l'INP Tunis", keys: ['local_opinion'] },
  {
    label: 'Commission nationale',
    sub: 'INP Tunis',
    keys: ['national_commission', 'decision_pending'],
  },
  { label: 'Avis définitif', sub: 'QR code', keys: ['approved', 'approved_reserves', 'rejected'] },
];

/**
 * Frise des 6 étapes du circuit : dépôt → réception INP → enquête sur
 * terrain → avis INP Djerba → commission nationale → avis définitif.
 */
export function WorkflowStepper({ status }: { status: string }) {
  const list = usePermitStatuses();
  const def = list.find((s) => s.key === status);
  let current = WORKFLOW_STEPS.findIndex((st) => st.keys.includes(status));
  const withdrawn = !!def?.isApplicantWithdrawTarget;
  if (current < 0) current = withdrawn ? -1 : 1;
  const waitingApplicant = !!def?.allowsApplicantEdit && !def?.isInitial;
  const done = isVerdictStatus(def);
  return (
    <div className="w-full">
      <ol className="grid grid-cols-3 md:grid-cols-6 gap-2">
        {WORKFLOW_STEPS.map((step, i) => {
          const isPast = done ? true : i < current;
          const isCurrent = !done && i === current;
          const tone = withdrawn
            ? 'border-slate-200 text-slate-400'
            : isCurrent
              ? waitingApplicant
                ? 'border-amber-400 bg-amber-50 text-amber-800'
                : 'border-aaj-royal bg-aaj-royal/5 text-aaj-royal'
              : isPast
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-aaj-border text-aaj-gray';
          return (
            <li key={step.label} className={`border rounded px-2 py-2 ${tone}`}>
              <p className="text-[9px] font-black uppercase tracking-[2px]">
                {i + 1}. {step.label}
              </p>
              <p className="text-[10px] mt-0.5 opacity-80">{step.sub}</p>
            </li>
          );
        })}
      </ol>
      {(def && STATUS_ACTOR_HINT[status]) || withdrawn ? (
        <p className="text-xs text-aaj-gray mt-2">
          {withdrawn ? "Dossier retiré par l'architecte." : STATUS_ACTOR_HINT[status]}
        </p>
      ) : null}
    </div>
  );
}
