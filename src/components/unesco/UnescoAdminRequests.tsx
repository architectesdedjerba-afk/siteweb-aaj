/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * UNESCO admin — vue unifiée de gestion des demandes déposées dans la
 * section Djerba UNESCO. Issue de la fusion de l'ex-onglet "Instruction
 * UNESCO" dans "Demandes UNESCO" : un seul espace pour l'agent
 * d'administration ET pour l'administrateur, avec :
 *  - tableau dense triable + cartes de synthèse + recherche + export CSV
 *  - drawer latéral de détail avec :
 *      · changement de statut + commentaire (visible demandeur)
 *      · note interne (masquée pour le demandeur)
 *      · réaffectation manuelle de la zone UNESCO
 *      · historique complet (statuts, notes, fichiers)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  Search,
  Download,
  AlertCircle,
  X,
  Send,
  Inbox,
  Clock,
  CheckCircle2,
  XCircle,
  ChevronUp,
  ChevronDown,
  Paperclip,
  MapPin as MapPinIcon,
  RefreshCw,
  Lock,
  Map as MapIcon,
  Table as TableIcon,
} from 'lucide-react';
import { api, type UnescoPermit, type UnescoPermitStatus, type UnescoZone } from '../../lib/api';
import {
  PermitStatusesProvider,
  StatusBadge,
  formatDate,
  formatDateTime,
  LOCAL_OPINION_VERDICTS,
  WorkflowStepper,
  isVerdictStatus,
  permitOriginLabel,
  permitStatusLabel,
  useFetchPermitStatuses,
  usePermitStatuses,
  zoneTypeLabel,
} from './UnescoCommon';
import { UnescoMap, type UnescoGeoJson, type UnescoMapMarker } from './UnescoMap';
import { UnescoAvisPanel } from './UnescoAvisPanel';

type StatusFilter = 'all' | UnescoPermitStatus;

/** Libellés des boutons d'action (verbe) pour les étapes du circuit. */
const ACTION_LABELS: Record<string, string> = {
  submitted: 'Remettre en réception INP',
  site_survey: 'Enquête sur terrain',
  location_correction: "Demander une rectification d'emplacement",
  info_requested: 'Renvoyer pour révision',
  local_opinion: "Émettre l'avis → INP Tunis",
  national_commission: 'Inscrire en commission nationale',
  approved: 'Avis favorable',
  approved_reserves: 'Favorable avec réserves',
  rejected: 'Avis défavorable',
};

type SortKey = 'submittedAt' | 'updatedAt' | 'title' | 'applicant' | 'status' | 'city';
type SortDir = 'asc' | 'desc';

/**
 * Solid hex colour per permit status — used for the map pins so a
 * reviewer can read the dossier load at a glance: red = rejected,
 * green = favourable, amber/blue = ongoing instruction. Mirrors the
 * Tailwind palette behind PERMIT_STATUS_COLORS in UnescoCommon, but
 * picked from the saturated ~600 ring so dots stay readable on top of
 * Esri imagery (which already shifts cool).
 */
const PERMIT_PIN_COLORS: Record<string, string> = {
  draft: '#64748b',           // slate-500
  submitted: '#2563EB',       // blue-600
  under_review: '#4F46E5',    // indigo-600
  site_survey: '#4F46E5',     // indigo-600
  location_correction: '#EA580C', // orange-600
  info_requested: '#D97706',  // amber-600
  local_opinion: '#0891B2',   // cyan-600
  national_commission: '#7C3AED', // violet-600
  decision_pending: '#7C3AED',// violet-600
  approved: '#059669',        // emerald-600
  approved_reserves: '#65A30D', // lime-600
  rejected: '#DC2626',        // red-600
  withdrawn: '#94a3b8',       // slate-400
};

const pinColorFor = (status: string): string =>
  PERMIT_PIN_COLORS[status] ?? PERMIT_PIN_COLORS.submitted;

export function UnescoAdminRequests({ initialOpenId }: { initialOpenId?: string | null } = {}) {
  const fetched = useFetchPermitStatuses();
  return (
    <PermitStatusesProvider statuses={fetched}>
      <UnescoAdminRequestsInner initialOpenId={initialOpenId} />
    </PermitStatusesProvider>
  );
}

function UnescoAdminRequestsInner({ initialOpenId }: { initialOpenId?: string | null }) {
  const statuses = usePermitStatuses();
  // Filter chips are derived from the live status list — admin renames
  // and custom statuses surface here without code changes. Initial
  // statuses (drafts) are hidden because this view scopes to deposited
  // requests only.
  const statusFilters = useMemo<Array<{ key: StatusFilter; label: string }>>(
    () => [
      { key: 'all', label: 'Toutes' },
      ...statuses
        .filter((s) => s.isActive && !s.isInitial)
        .map((s) => ({ key: s.key as StatusFilter, label: s.label })),
    ],
    [statuses]
  );
  const [permits, setPermits] = useState<UnescoPermit[]>([]);
  const [zones, setZones] = useState<UnescoZone[]>([]);
  const [geojson, setGeojson] = useState<UnescoGeoJson | null>(null);
  const [loading, setLoading] = useState(true);
  const [showMap, setShowMap] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('submittedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<UnescoPermit | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Ouverture directe depuis une notification (?open=<permitId>).
  useEffect(() => {
    if (initialOpenId) setSelectedId(initialOpenId);
  }, [initialOpenId]);

  const loadList = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        // GeoJSON is loaded once (heavy payload, doesn't change with permits)
        // — re-fetched only when not yet present, so silent refreshes from
        // status updates don't re-download the KMZ tiles.
        const geojsonNeeded = !geojson;
        const [list, zn, gj] = await Promise.all([
          api.unesco.listPermits({ scope: 'all' }),
          api.unesco.listZones(),
          geojsonNeeded ? api.unesco.geojson() : Promise.resolve(null),
        ]);
        // Drafts are not yet "deposited" requests — hide them from this view.
        setPermits(list.items.filter((p) => p.status !== 'draft'));
        setZones(zn.items);
        if (gj) setGeojson(gj as UnescoGeoJson);
      } catch (e: any) {
        setError(e?.message || 'Chargement impossible.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [geojson]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  const zonesById = useMemo(() => {
    const m: Record<string, UnescoZone> = {};
    for (const z of zones) m[z.id] = z;
    return m;
  }, [zones]);

  const filtered = useMemo(() => {
    const qn = q.trim().toLowerCase();
    return permits.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!qn) return true;
      return (
        p.title.toLowerCase().includes(qn) ||
        (p.projectRef || '').toLowerCase().includes(qn) ||
        (p.applicant?.displayName || '').toLowerCase().includes(qn) ||
        (p.applicant?.email || '').toLowerCase().includes(qn) ||
        (p.address || '').toLowerCase().includes(qn) ||
        (p.city || '').toLowerCase().includes(qn) ||
        (p.projectType || '').toLowerCase().includes(qn)
      );
    });
  }, [permits, statusFilter, q]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    const dir = sortDir === 'asc' ? 1 : -1;
    const cmp = (a: string | null | undefined, b: string | null | undefined) => {
      const av = (a || '').toLowerCase();
      const bv = (b || '').toLowerCase();
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return 0;
    };
    arr.sort((a, b) => {
      switch (sortKey) {
        case 'title':
          return cmp(a.title, b.title);
        case 'applicant':
          return cmp(a.applicant?.displayName || a.applicant?.email, b.applicant?.displayName || b.applicant?.email);
        case 'status':
          return cmp(a.status, b.status);
        case 'city':
          return cmp(a.city, b.city);
        case 'updatedAt':
          return cmp(a.updatedAt, b.updatedAt);
        case 'submittedAt':
        default:
          return cmp(a.submittedAt || a.createdAt, b.submittedAt || b.createdAt);
      }
    });
    return arr;
  }, [filtered, sortKey, sortDir]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(k);
      setSortDir('desc');
    }
  };

  // Map markers for the overview — derived from the same `sorted` list
  // that feeds the table, so any active status filter / search applies
  // to the map too. Permits without coordinates are silently skipped.
  const mapMarkers = useMemo<UnescoMapMarker[]>(
    () =>
      sorted
        .filter((p) => p.latitude != null && p.longitude != null)
        .map((p) => ({
          id: p.id,
          lat: p.latitude as number,
          lng: p.longitude as number,
          color: pinColorFor(p.status),
          label: p.title,
          tooltip: `${p.title} — ${permitStatusLabel(p.status, statuses)}`,
          onClick: () => setSelectedId(p.id),
        })),
    [sorted, statuses]
  );
  const mapMarkersWithoutCoords = useMemo(
    () => sorted.filter((p) => p.latitude == null || p.longitude == null).length,
    [sorted]
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const p of permits) c[p.status] = (c[p.status] || 0) + 1;
    return c;
  }, [permits]);

  const statusDefs = usePermitStatuses();
  const summary = useMemo(() => {
    let pendingReview = 0;
    for (const d of statusDefs) {
      if (d.isInitial || d.isTerminal) continue;
      pendingReview += counts[d.key] || 0;
    }
    return {
      total: permits.length,
      pendingReview,
      approved: (counts.approved || 0) + (counts.approved_reserves || 0),
      rejected: counts.rejected || 0,
    };
  }, [counts, permits.length, statusDefs]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const { item } = await api.unesco.getPermit(id);
      setSelectedDetail(item);
    } catch (e: any) {
      setError(e?.message || 'Détail indisponible.');
      setSelectedId(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId);
    else setSelectedDetail(null);
  }, [selectedId, loadDetail]);

  const exportCsv = () => {
    const header = [
      'Référence',
      'Titre',
      'Demandeur',
      'Email',
      'Téléphone',
      'Type de projet',
      'Adresse',
      'Ville',
      'Parcelle',
      'Surface (m²)',
      'Niveaux',
      'Zone',
      'Statut',
      'Déposée le',
      'Mise à jour',
    ];
    const escape = (v: string | number | null | undefined): string => {
      const s = v == null ? '' : String(v);
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const rows = sorted.map((p) => {
      const zone = p.finalZoneId ? zonesById[p.finalZoneId] : p.autoZoneId ? zonesById[p.autoZoneId] : null;
      return [
        p.projectRef,
        p.title,
        p.applicant?.displayName || '',
        p.applicant?.email || '',
        p.applicant?.mobile || '',
        p.projectType,
        p.address,
        p.city,
        p.parcelNumber,
        p.surfaceSqm,
        p.floorsCount,
        zone?.name || '',
        permitStatusLabel(p.status, statuses),
        formatDate(p.submittedAt),
        formatDate(p.updatedAt),
      ].map(escape).join(',');
    });
    const csv = [header.join(','), ...rows].join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `demandes-unesco-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="mb-8 pb-6 border-b border-aaj-border">
        <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">
          Djerba UNESCO
        </span>
        <h2 className="text-3xl md:text-4xl font-black uppercase tracking-tight mt-2">
          Demandes d'avis INP
        </h2>
        <p className="mt-3 text-sm text-aaj-gray max-w-3xl leading-relaxed">
          Circuit des dossiers : dépôt par l'architecte → réception par l'INP (Tunis, Sfax,
          Djerba) → enquête sur terrain et avis de l'architecte INP Djerba → commission
          nationale → avis définitif avec QR code. Chaque acteur ne voit que les actions qui
          relèvent de son rôle ; les municipalités consultent les dossiers de leur commune.
        </p>
      </div>

      {error && !loading && (
        <div className="p-4 border border-red-200 bg-red-50 text-red-700 text-sm rounded mb-4 flex items-start gap-2">
          <AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {/* Cartes de synthèse */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <SummaryCard
          icon={<Inbox size={16} />}
          label="Total reçues"
          value={summary.total}
          tone="slate"
        />
        <SummaryCard
          icon={<Clock size={16} />}
          label="En cours"
          value={summary.pendingReview}
          tone="indigo"
        />
        <SummaryCard
          icon={<CheckCircle2 size={16} />}
          label="Favorables"
          value={summary.approved}
          tone="emerald"
        />
        <SummaryCard
          icon={<XCircle size={16} />}
          label="Défavorables"
          value={summary.rejected}
          tone="red"
        />
      </div>

      {/* Barre filtres + recherche + actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-6">
        <div className="flex flex-wrap gap-2">
          {statusFilters.map((f) => {
            const count = f.key === 'all' ? permits.length : counts[f.key] || 0;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`px-3 py-2 text-[10px] uppercase tracking-[2px] font-black rounded border transition-colors ${
                  statusFilter === f.key
                    ? 'bg-aaj-dark text-white border-aaj-dark'
                    : 'bg-white text-aaj-gray border-aaj-border hover:bg-slate-50'
                }`}
              >
                {f.label} ({count})
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray pointer-events-none"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Rechercher (titre, demandeur, ville…)"
              className="pl-8 pr-3 py-2 border border-aaj-border text-sm rounded w-full lg:w-80"
            />
          </div>
          <button
            type="button"
            onClick={() => loadList(true)}
            disabled={refreshing}
            title="Actualiser"
            className="inline-flex items-center justify-center w-9 h-9 border border-aaj-border rounded text-aaj-gray hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          </button>
          <button
            type="button"
            onClick={() => setShowMap((v) => !v)}
            aria-pressed={showMap}
            title={showMap ? 'Masquer la carte' : 'Afficher la carte'}
            className={`inline-flex items-center gap-2 px-3 py-2 border rounded text-[10px] font-black uppercase tracking-[2px] transition-colors ${
              showMap
                ? 'bg-aaj-dark text-white border-aaj-dark'
                : 'bg-white text-aaj-gray border-aaj-border hover:bg-slate-50'
            }`}
          >
            {showMap ? <TableIcon size={14} /> : <MapIcon size={14} />}
            {showMap ? 'Masquer carte' : 'Voir carte'}
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={sorted.length === 0}
            className="inline-flex items-center gap-2 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50 disabled:opacity-50"
          >
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      {/* Carte d'ensemble — tous les projets de la sélection courante,
          colorés par statut. La sélection (filtres / recherche) du
          tableau s'applique à la carte. Cliquer un pin ouvre le drawer. */}
      {showMap && (
        <div className="mb-6">
          <div className="rounded overflow-hidden border border-aaj-border bg-white">
            <UnescoMap
              geojson={geojson}
              markers={mapMarkers}
              fitToMarkers={mapMarkers.length > 0}
              fitKey={`overview-${mapMarkers.length}`}
              height={420}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-aaj-gray">
            <span className="font-black uppercase tracking-[2px] text-aaj-dark">
              {mapMarkers.length} projet{mapMarkers.length > 1 ? 's' : ''} sur la carte
            </span>
            {mapMarkersWithoutCoords > 0 && (
              <span className="text-amber-700">
                ({mapMarkersWithoutCoords} sans coordonnées)
              </span>
            )}
            <span className="h-3 w-px bg-aaj-border" aria-hidden="true" />
            {[
              { key: 'submitted', label: 'Reçues INP' },
              { key: 'site_survey', label: 'Enquête terrain' },
              { key: 'info_requested', label: 'Corrections' },
              { key: 'local_opinion', label: 'Avis INP Djerba' },
              { key: 'national_commission', label: 'Commission' },
              { key: 'approved', label: 'Favorables' },
              { key: 'rejected', label: 'Défavorables' },
            ].map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full border border-white shadow-sm"
                  style={{ background: pinColorFor(s.key) }}
                  aria-hidden="true"
                />
                {s.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Tableau */}
      <div className="border border-aaj-border rounded overflow-hidden bg-white">
        {loading ? (
          <div className="flex items-center gap-2 text-aaj-gray text-sm py-12 justify-center">
            <Loader2 size={16} className="animate-spin" /> Chargement des demandes…
          </div>
        ) : sorted.length === 0 ? (
          <div className="text-center py-16">
            <Inbox className="mx-auto text-aaj-gray mb-3" size={32} />
            <p className="text-sm text-aaj-gray">
              Aucune demande pour les filtres en cours.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[900px]">
              <thead className="bg-slate-50 border-b border-aaj-border">
                <tr>
                  <SortHeader
                    label="Déposée"
                    active={sortKey === 'submittedAt'}
                    dir={sortDir}
                    onClick={() => toggleSort('submittedAt')}
                  />
                  <th className="px-3 py-3 text-left text-[10px] uppercase tracking-[2px] font-black text-aaj-gray">
                    Réf.
                  </th>
                  <SortHeader
                    label="Titre du projet"
                    active={sortKey === 'title'}
                    dir={sortDir}
                    onClick={() => toggleSort('title')}
                  />
                  <SortHeader
                    label="Demandeur"
                    active={sortKey === 'applicant'}
                    dir={sortDir}
                    onClick={() => toggleSort('applicant')}
                  />
                  <SortHeader
                    label="Ville"
                    active={sortKey === 'city'}
                    dir={sortDir}
                    onClick={() => toggleSort('city')}
                  />
                  <th className="px-3 py-3 text-left text-[10px] uppercase tracking-[2px] font-black text-aaj-gray">
                    Zone
                  </th>
                  <SortHeader
                    label="Statut"
                    active={sortKey === 'status'}
                    dir={sortDir}
                    onClick={() => toggleSort('status')}
                  />
                  <th className="px-3 py-3 text-right text-[10px] uppercase tracking-[2px] font-black text-aaj-gray">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-aaj-border">
                {sorted.map((p) => {
                  const zone = p.finalZoneId
                    ? zonesById[p.finalZoneId]
                    : p.autoZoneId
                      ? zonesById[p.autoZoneId]
                      : null;
                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-slate-50 transition-colors cursor-pointer ${
                        selectedId === p.id ? 'bg-slate-50' : ''
                      }`}
                      onClick={() => setSelectedId(p.id)}
                    >
                      <td className="px-3 py-3 text-aaj-gray whitespace-nowrap">
                        {formatDate(p.submittedAt)}
                      </td>
                      <td className="px-3 py-3 text-aaj-gray text-xs">
                        {p.projectRef || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-bold text-aaj-dark truncate max-w-[280px]">
                          {p.title}
                        </p>
                        {p.projectType && (
                          <p className="text-[11px] text-aaj-gray mt-0.5">{p.projectType}</p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-bold truncate max-w-[200px]">
                          {p.applicant?.displayName || p.applicant?.email || '—'}
                        </p>
                        {p.applicant?.email && p.applicant.displayName && (
                          <p className="text-[11px] text-aaj-gray truncate max-w-[200px]">
                            {p.applicant.email}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 text-aaj-gray">{p.city || '—'}</td>
                      <td className="px-3 py-3">
                        {zone ? (
                          <span className="inline-flex items-center gap-1.5 text-xs">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-sm border border-black/10"
                              style={{ background: zone.color, opacity: 0.8 }}
                            />
                            <span className="truncate max-w-[140px]">{zone.name}</span>
                          </span>
                        ) : (
                          <span className="text-xs text-aaj-gray">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(p.id);
                          }}
                          className="text-[10px] uppercase tracking-[2px] font-black text-aaj-royal hover:underline"
                        >
                          Ouvrir
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Compteur + détail latéral */}
      {!loading && sorted.length > 0 && (
        <p className="text-xs text-aaj-gray mt-3">
          {sorted.length} demande{sorted.length > 1 ? 's' : ''} affichée
          {sorted.length > 1 ? 's' : ''} sur {permits.length} au total.
        </p>
      )}

      <RequestDetailDrawer
        permit={selectedDetail}
        loading={detailLoading}
        zonesById={zonesById}
        geojson={geojson}
        onClose={() => setSelectedId(null)}
        onChanged={async () => {
          if (selectedId) await loadDetail(selectedId);
          await loadList(true);
        }}
      />
    </div>
  );
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  return (
    <th className="px-3 py-3 text-left text-[10px] uppercase tracking-[2px] font-black text-aaj-gray">
      <button
        type="button"
        onClick={onClick}
        className="inline-flex items-center gap-1 hover:text-aaj-dark"
      >
        {label}
        {active &&
          (dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
      </button>
    </th>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  tone: 'slate' | 'indigo' | 'emerald' | 'red';
}) {
  const styles: Record<string, string> = {
    slate: 'bg-slate-50 border-slate-200 text-slate-700',
    indigo: 'bg-indigo-50 border-indigo-200 text-indigo-700',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    red: 'bg-red-50 border-red-200 text-red-700',
  };
  return (
    <div className={`border rounded p-4 ${styles[tone]}`}>
      <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[2px]">
        {icon}
        {label}
      </div>
      <div className="text-3xl font-black mt-2 tabular-nums">{value}</div>
    </div>
  );
}

function RequestDetailDrawer({
  permit,
  loading,
  zonesById,
  geojson,
  onClose,
  onChanged,
}: {
  permit: UnescoPermit | null;
  loading: boolean;
  zonesById: Record<string, UnescoZone>;
  geojson: UnescoGeoJson | null;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const [nextStatus, setNextStatus] = useState<UnescoPermitStatus | ''>('');
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState(false);
  const [opinionVerdict, setOpinionVerdict] = useState('');
  const [posting, setPosting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setNextStatus('');
    setMessage('');
    setInternal(false);
    setOpinionVerdict('');
    setErr(null);
  }, [permit?.id]);

  // Appelé avant le `return null` : un hook doit être appelé à chaque rendu,
  // sinon React plante quand le panneau passe de fermé à ouvert.
  const statuses = usePermitStatuses();

  if (!permit && !loading) return null;

  // Étapes que l'utilisateur peut déclencher, calculées par le serveur selon
  // son rôle (architecte INP Djerba, INP Tunis…) et l'étape actuelle.
  const nextChoices = permit
    ? (permit.viewer?.allowedTransitions ?? [])
        .map((k) => statuses.find((s) => s.key === k))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
    : [];
  const canComment = !!permit?.viewer?.canComment;
  const canEdit = !!permit?.viewer?.canEdit && !permit?.viewer?.isOwner;
  const targetDef = statuses.find((s) => s.key === nextStatus) ?? null;
  const targetIsVerdict = isVerdictStatus(targetDef);
  const targetAsksApplicant = !!targetDef?.allowsApplicantEdit;
  const targetIsLocalOpinion = nextStatus === 'local_opinion';
  const messageRequired = targetIsVerdict || targetAsksApplicant || targetIsLocalOpinion;

  const zone =
    permit && permit.finalZoneId
      ? zonesById[permit.finalZoneId]
      : permit && permit.autoZoneId
        ? zonesById[permit.autoZoneId]
        : null;

  const submit = async () => {
    if (!permit) return;
    if (!nextStatus && !message.trim()) {
      setErr('Choisissez une étape ou rédigez un commentaire.');
      return;
    }
    if (messageRequired && !message.trim()) {
      setErr(
        targetIsVerdict
          ? "Rédigez l'avis de la commission nationale."
          : targetIsLocalOpinion
            ? "Rédigez l'avis transmis à l'INP Tunis."
            : "Précisez la remarque adressée à l'architecte."
      );
      return;
    }
    if (targetIsLocalOpinion && !opinionVerdict) {
      setErr("Choisissez le sens de l'avis.");
      return;
    }
    if (
      targetIsVerdict &&
      !window.confirm(
        `Rendre l'avis définitif « ${targetDef?.label} » ? Un numéro d'avis et un QR code uniques seront générés ; le dossier sera clos et l'architecte, la municipalité et l'INP seront notifiés.`
      )
    ) {
      return;
    }
    setPosting(true);
    setErr(null);
    try {
      await api.unesco.addPermitEvent(permit.id, {
        toStatus: nextStatus || null,
        message: message.trim() || undefined,
        isInternal: nextStatus ? false : internal,
        opinionVerdict: targetIsLocalOpinion ? opinionVerdict : undefined,
      });
      setNextStatus('');
      setMessage('');
      setInternal(false);
      setOpinionVerdict('');
      await onChanged();
    } catch (e: any) {
      setErr(e?.message || 'Échec de la mise à jour.');
    } finally {
      setPosting(false);
    }
  };

  const reassignZone = async (zoneId: string) => {
    if (!permit) return;
    try {
      await api.unesco.updatePermit(permit.id, {
        finalZoneId: (zoneId || null) as any,
      });
      await onChanged();
    } catch (e: any) {
      setErr(e?.message || 'Réaffectation impossible.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex"
      role="dialog"
      aria-modal="true"
      aria-label="Détail de la demande d'avis INP"
    >
      <div
        className="absolute inset-0 bg-aaj-dark/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div className="ml-auto relative w-full max-w-2xl bg-white border-l border-aaj-border shadow-2xl overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-aaj-border px-6 py-4 flex items-center justify-between z-10">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">
              Demande d'avis INP
            </p>
            <h3 className="font-black text-lg truncate">
              {loading || !permit ? 'Chargement…' : permit.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-aaj-gray hover:text-aaj-dark"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        {loading || !permit ? (
          <div className="flex items-center gap-2 text-aaj-gray text-sm py-16 justify-center">
            <Loader2 size={16} className="animate-spin" /> Chargement du dossier…
          </div>
        ) : (
          <div className="p-6 space-y-6">
            <div className="flex items-center justify-between gap-3">
              <StatusBadge status={permit.status} />
              <span className="text-xs text-aaj-gray">
                Déposée le {formatDateTime(permit.submittedAt)}
              </span>
            </div>

            <WorkflowStepper status={permit.status} />

            <UnescoAvisPanel permit={permit} zone={zone ?? null} />

            {(permit.previousPermit || (permit.nextPermits && permit.nextPermits.length > 0)) && (
              <div className="text-xs border border-aaj-border rounded p-3 bg-slate-50 space-y-1">
                {permit.previousPermit && (
                  <p>
                    Nouvelle demande faisant suite au dossier refusé «{' '}
                    <strong>{permit.previousPermit.title}</strong> »
                    {permit.previousPermit.avisNumber
                      ? ` (avis n° ${permit.previousPermit.avisNumber})`
                      : ''}
                    .
                  </p>
                )}
                {permit.nextPermits?.map((n) => (
                  <p key={n.id}>
                    Redéposé : « <strong>{n.title}</strong> » — {permitStatusLabel(n.status, statuses)}
                  </p>
                ))}
              </div>
            )}

            {permit.localOpinion && (
              <section className="border border-cyan-200 bg-cyan-50/50 rounded p-4">
                <h4 className="text-[10px] uppercase tracking-[3px] text-cyan-800 font-black mb-2 flex items-center gap-2">
                  <Lock size={12} /> Avis de l'architecte INP Djerba (interne INP)
                </h4>
                <p className="font-bold text-sm">{permit.localOpinion.verdictLabel}</p>
                <p className="text-[11px] text-aaj-gray">
                  {formatDateTime(permit.localOpinion.issuedAt)}
                  {permit.localOpinion.byName ? ` — ${permit.localOpinion.byName}` : ''}
                </p>
                <p className="text-sm mt-2 whitespace-pre-line">{permit.localOpinion.text}</p>
              </section>
            )}

            <section>
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2">
                Demandeur
              </h4>
              <p className="text-sm">
                <strong>{permit.applicant?.displayName || '—'}</strong>
              </p>
              {permit.applicant?.email && (
                <p className="text-xs text-aaj-gray">{permit.applicant.email}</p>
              )}
              {permit.applicant?.mobile && (
                <p className="text-xs text-aaj-gray">{permit.applicant.mobile}</p>
              )}
            </section>

            <section className="border-t border-aaj-border pt-4">
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2">
                Projet
              </h4>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <Row k="Référence" v={permit.projectRef || '—'} />
                <Row k="Type" v={permit.projectType || '—'} />
                <Row k="Surface" v={permit.surfaceSqm ? `${permit.surfaceSqm} m²` : '—'} />
                <Row k="Niveaux" v={permit.floorsCount != null ? `${permit.floorsCount}` : '—'} />
                <Row
                  k="Adresse"
                  v={[permit.address, permit.city].filter(Boolean).join(', ') || '—'}
                />
                <Row k="Parcelle" v={permit.parcelNumber || '—'} />
                <Row k="Origine" v={permitOriginLabel(permit.origin)} />
                {permit.origin === 'commission_refusal' && (
                  <Row
                    k="PV commission"
                    v={
                      [permit.commissionRef, permit.commissionDate ? formatDate(permit.commissionDate) : null]
                        .filter(Boolean)
                        .join(' du ') || '—'
                    }
                  />
                )}
              </dl>
              {permit.description && (
                <div className="mt-3">
                  <p className="text-[10px] uppercase tracking-[2px] text-aaj-gray font-black mb-1">
                    Description
                  </p>
                  <p className="text-sm whitespace-pre-line">{permit.description}</p>
                </div>
              )}
            </section>

            <section className="border-t border-aaj-border pt-4">
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2 flex items-center gap-2">
                <MapPinIcon size={12} /> Zone UNESCO
              </h4>
              {zone ? (
                <div className="flex items-start gap-3">
                  <span
                    className="inline-block w-4 h-4 mt-1 rounded-sm border border-black/10 shrink-0"
                    style={{ background: zone.color, opacity: 0.8 }}
                  />
                  <div className="min-w-0">
                    <p className="font-bold text-sm">{zone.name}</p>
                    <p className="text-[10px] uppercase tracking-[2px] text-aaj-gray mt-0.5">
                      {zoneTypeLabel(zone.zoneType)}{' '}
                      {permit.finalZoneId ? '· zone retenue' : '· détection automatique'}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-aaj-gray">
                  Aucune zone détectée (coordonnées manquantes ou hors périmètre).
                </p>
              )}
              {canEdit && (
              <label className="block mt-3">
                <span className="block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-1.5">
                  Réaffecter la zone
                </span>
                <select
                  value={permit.finalZoneId || ''}
                  onChange={(e) => void reassignZone(e.target.value)}
                  className="w-full px-3 py-2 border border-aaj-border text-sm rounded bg-white"
                >
                  <option value="">— Laisser la détection automatique —</option>
                  {Object.values(zonesById).map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({zoneTypeLabel(z.zoneType)})
                    </option>
                  ))}
                </select>
              </label>
              )}
            </section>

            <section className="border-t border-aaj-border pt-4">
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2 flex items-center gap-2">
                <MapPinIcon size={12} /> Localisation du projet
              </h4>
              {permit.latitude != null && permit.longitude != null ? (
                <p className="text-xs text-aaj-gray mb-2 tabular-nums">
                  {permit.latitude.toFixed(5)}, {permit.longitude.toFixed(5)}
                  {' · '}
                  <a
                    href={`https://www.google.com/maps?q=${permit.latitude},${permit.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-aaj-royal hover:underline"
                  >
                    Ouvrir dans Google Maps ↗
                  </a>
                </p>
              ) : (
                <p className="text-xs text-aaj-gray mb-2">
                  Coordonnées non renseignées par le demandeur.
                </p>
              )}
              <div className="rounded overflow-hidden border border-aaj-border">
                <UnescoMap
                  geojson={geojson}
                  marker={
                    permit.latitude != null && permit.longitude != null
                      ? {
                          lat: permit.latitude,
                          lng: permit.longitude,
                          label: permit.title,
                        }
                      : null
                  }
                  focusBbox={
                    permit.latitude != null && permit.longitude != null
                      ? [
                          permit.longitude - 0.005,
                          permit.latitude - 0.005,
                          permit.longitude + 0.005,
                          permit.latitude + 0.005,
                        ]
                      : null
                  }
                  fitKey={permit.id}
                  height={280}
                />
              </div>
            </section>

            <section className="border-t border-aaj-border pt-4">
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2">
                Pièces jointes ({permit.files.length})
              </h4>
              {permit.files.length === 0 ? (
                <p className="text-xs text-aaj-gray">Aucune pièce.</p>
              ) : (
                <ul className="space-y-2">
                  {permit.files.map((f) => (
                    <li key={f.id}>
                      <a
                        href={f.downloadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-sm hover:underline"
                      >
                        <Paperclip size={14} />
                        {f.title || f.originalName || 'Fichier'}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {(nextChoices.length > 0 || canComment) && (
              <section className="border-t border-aaj-border pt-4">
                <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-2">
                  {nextChoices.length > 0 ? 'Traiter le dossier' : 'Ajouter un commentaire'}
                </h4>
                {nextChoices.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-3">
                    <button
                      type="button"
                      onClick={() => setNextStatus('')}
                      className={`px-3 py-2 text-[10px] uppercase tracking-[2px] font-black rounded border ${
                        nextStatus === ''
                          ? 'bg-aaj-dark text-white border-aaj-dark'
                          : 'bg-white text-aaj-gray border-aaj-border hover:bg-slate-50'
                      }`}
                    >
                      Commentaire seul
                    </button>
                    {nextChoices.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setNextStatus(s.key)}
                        className={`px-3 py-2 text-[10px] uppercase tracking-[2px] font-black rounded border ${
                          nextStatus === s.key
                            ? 'bg-aaj-royal text-white border-aaj-royal'
                            : `${s.colorClass} hover:opacity-80`
                        }`}
                      >
                        {ACTION_LABELS[s.key] ?? s.label}
                      </button>
                    ))}
                  </div>
                )}

                {targetIsLocalOpinion && (
                  <label className="block mb-3">
                    <span className="block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-1.5">
                      Sens de l'avis transmis à l'INP Tunis *
                    </span>
                    <select
                      value={opinionVerdict}
                      onChange={(e) => setOpinionVerdict(e.target.value)}
                      className="w-full px-3 py-2 border border-aaj-border text-sm rounded bg-white"
                    >
                      <option value="">— Choisir —</option>
                      {LOCAL_OPINION_VERDICTS.map((v) => (
                        <option key={v.key} value={v.key}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {!nextStatus && (
                  <label className="inline-flex items-center gap-2 mb-2 text-sm">
                    <input
                      type="checkbox"
                      checked={internal}
                      onChange={(e) => setInternal(e.target.checked)}
                    />
                    <span className="inline-flex items-center gap-1">
                      <Lock size={12} /> Note interne INP (masquée pour l'architecte et la
                      municipalité)
                    </span>
                  </label>
                )}
                <label className="block">
                  <span className="block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-1.5">
                    {targetIsVerdict
                      ? "Avis de la commission nationale (motifs, réserves) *"
                      : targetIsLocalOpinion
                        ? "Avis de l'architecte INP Djerba (réservé à l'INP) *"
                        : targetAsksApplicant
                          ? "Remarque adressée à l'architecte (à corriger / à fournir) *"
                          : internal
                            ? 'Note interne (INP uniquement)'
                            : "Commentaire (visible par l'architecte)"}
                  </span>
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    rows={targetIsVerdict || targetIsLocalOpinion ? 6 : 3}
                    className="w-full px-3 py-2 border border-aaj-border text-sm rounded"
                    placeholder={
                      nextStatus === 'location_correction'
                        ? "Ex. : l'implantation ne correspond pas à la parcelle relevée ; corriger le point sur la carte et joindre le plan de situation."
                        : targetAsksApplicant
                          ? 'Pièces ou informations manquantes…'
                          : targetIsVerdict
                            ? "Texte de l'avis tel qu'il figurera sur le document PDF."
                            : ''
                    }
                  />
                </label>
                {targetIsVerdict && (
                  <p className="text-xs text-aaj-gray mt-1">
                    Un numéro d'avis et un QR code uniques seront générés. L'avis sera visible et
                    téléchargeable (avec les plans visés) par l'architecte, la municipalité et
                    l'architecte INP Djerba.
                  </p>
                )}
                {err && <p className="text-sm text-red-600 mt-2">{err}</p>}
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={submit}
                    disabled={posting}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-aaj-royal text-white text-[10px] font-black uppercase tracking-[2px] rounded hover:bg-aaj-dark disabled:opacity-50"
                  >
                    {posting ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    {targetIsVerdict ? "Rendre l'avis définitif" : 'Enregistrer et notifier'}
                  </button>
                </div>
              </section>
            )}

            {permit.viewer?.isMunicipality && (
              <p className="text-xs text-aaj-gray border-t border-aaj-border pt-4">
                Consultation municipalité : l'avis définitif et les plans visés seront
                téléchargeables ici dès que la commission nationale aura statué.
              </p>
            )}

            <section className="border-t border-aaj-border pt-4">
              <h4 className="text-[10px] uppercase tracking-[3px] text-aaj-gray font-black mb-3 flex items-center gap-2">
                <Clock size={12} /> Historique
              </h4>
              {permit.events.length === 0 ? (
                <p className="text-xs text-aaj-gray">Aucun événement.</p>
              ) : (
                <ol className="relative border-l border-aaj-border ml-2">
                  {permit.events.map((e) => (
                    <li key={e.id} className="pl-4 pb-4 last:pb-0">
                      <span className="absolute -left-1.5 w-3 h-3 bg-aaj-royal rounded-full border-2 border-white" />
                      <div className="flex items-center gap-2 flex-wrap">
                        {e.toStatus ? (
                          <StatusBadge status={e.toStatus as UnescoPermitStatus} />
                        ) : (
                          <span className="text-[10px] uppercase tracking-[2px] font-black text-aaj-gray">
                            Note
                          </span>
                        )}
                        {e.isInternal && (
                          <span className="text-[9px] uppercase tracking-[2px] font-black text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                            Interne
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-aaj-gray mt-0.5">
                        {formatDateTime(e.createdAt)} — {e.authorName || 'Système'}
                      </p>
                      {e.message && (
                        <p className="text-sm mt-1.5 whitespace-pre-line">{e.message}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline gap-2 min-w-0">
      <dt className="text-[10px] uppercase tracking-[2px] text-aaj-gray font-black min-w-[80px]">
        {k}
      </dt>
      <dd className="text-aaj-dark truncate">{v}</dd>
    </div>
  );
}
