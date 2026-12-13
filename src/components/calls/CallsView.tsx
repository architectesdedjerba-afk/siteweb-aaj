/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Appels à candidatures » de l'espace adhérents : consultation des
// appels publiés par l'association et dépôt de candidatures.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  MapPin,
  Megaphone,
  Paperclip,
  Plus,
  Search,
} from 'lucide-react';
import type { User } from '../../lib/firebase';
import { CallDetailModal } from './CallDetailModal';
import {
  APPLICATION_STATUS_META,
  DeadlineBadge,
  StatusPill,
  formatCreatedAt,
  formatDeadline,
  isCallAcceptingApplications,
  type ApplicationStatus,
} from './callsShared';

type Filter = 'open' | 'mine' | 'closed';

/** Lignes d'une liste saisie en texte (« - CV », « • Portfolio »…). */
const listItems = (text?: string | null): string[] =>
  String(text || '')
    .split(/\r?\n|;/)
    .map((l) => l.replace(/^\s*(?:[-•*–·]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);

const oneLine = (text?: string | null) => String(text || '').replace(/\s+/g, ' ').trim();

interface CallsViewProps {
  calls: any[];
  applications: any[];
  can: (key: string) => boolean;
  user: User | null;
  userProfile: any;
  onChanged: () => void;
  /** Ouvre directement un appel (lien profond ?open=<callId>). */
  initialOpenId?: string | null;
  /** Gestionnaires : ouvre le formulaire « Nouvel appel ». */
  onCreate?: () => void;
}

export const CallsView = ({ calls, applications, can, user, userProfile, onChanged, initialOpenId, onCreate }: CallsViewProps) => {
  const [filter, setFilter] = useState<Filter>('open');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const myApps = useMemo(() => {
    const map = new Map<string, any>();
    for (const a of applications) {
      if (a.applicantUid !== user?.uid) continue;
      // Garde la candidature active de préférence à une candidature retirée.
      const prev = map.get(a.callId);
      if (!prev || prev.status === 'withdrawn') map.set(a.callId, a);
    }
    return map;
  }, [applications, user?.uid]);

  const handledOpenId = useRef<string | null>(null);
  useEffect(() => {
    if (!initialOpenId || handledOpenId.current === initialOpenId) return;
    const call = calls.find((c) => c.id === initialOpenId);
    if (!call) return;
    handledOpenId.current = initialOpenId;
    // Affiche l'onglet qui contient l'appel pour que le lien profond le trouve.
    const app = myApps.get(call.id);
    if (app && app.status !== 'withdrawn') setFilter('mine');
    else setFilter(isCallAcceptingApplications(call) ? 'open' : 'closed');
    setSearch('');
    setSelectedId(initialOpenId);
  }, [initialOpenId, calls, myApps]);

  const published = calls.filter((c) => c.status !== 'draft');
  const counts: Record<Filter, number> = {
    open: published.filter(isCallAcceptingApplications).length,
    mine: published.filter((c) => {
      const a = myApps.get(c.id);
      return a && a.status !== 'withdrawn';
    }).length,
    closed: published.filter((c) => !isCallAcceptingApplications(c)).length,
  };

  const q = search.trim().toLowerCase();
  const visible = published
    .filter((c) => {
      if (filter === 'open') return isCallAcceptingApplications(c);
      if (filter === 'closed') return !isCallAcceptingApplications(c);
      const a = myApps.get(c.id);
      return a && a.status !== 'withdrawn';
    })
    .filter(
      (c) =>
        !q ||
        [c.title, c.organizer, c.category, c.location, c.description]
          .filter(Boolean)
          .some((v: string) => v.toLowerCase().includes(q))
    )
    .sort((a, b) => {
      // Appels ouverts : échéance la plus proche d'abord.
      if (filter === 'open') return (a.deadline || '9999').localeCompare(b.deadline || '9999');
      return 0;
    });

  const selected = calls.find((c) => c.id === selectedId) || null;

  return (
    <>
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-4 border-b border-aaj-border">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tighter">Appels à candidatures</h2>
          <p className="text-[11px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
            Concours, jurys, expositions, formations… Candidatez directement depuis votre espace.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
        {onCreate && can('calls_manage') && (
          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center justify-center gap-2 bg-aaj-dark text-white px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all whitespace-nowrap"
          >
            <Plus size={14} /> Nouvel appel
          </button>
        )}
        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un appel"
            className="w-full bg-white border border-aaj-border rounded pl-9 pr-3 py-2.5 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none"
          />
        </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          { key: 'open', label: 'Ouverts' },
          { key: 'mine', label: 'Mes candidatures' },
          { key: 'closed', label: 'Clôturés' },
        ] as { key: Filter; label: string }[]).map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-[10px] font-black uppercase tracking-[2px] rounded transition-all ${
                active
                  ? 'bg-aaj-dark text-white'
                  : 'border border-aaj-border text-aaj-gray hover:border-aaj-dark hover:text-aaj-dark'
              }`}
            >
              {f.label}
              <span className={`text-[9px] ${active ? 'text-white/70' : 'text-aaj-gray'}`}>({counts[f.key]})</span>
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div className="p-12 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
          <Megaphone size={40} className="mx-auto text-aaj-gray/40 mb-4" />
          <p className="text-sm font-black uppercase tracking-widest text-aaj-gray">
            {filter === 'mine'
              ? 'Vous n’avez candidaté à aucun appel.'
              : filter === 'open'
                ? 'Aucun appel ouvert pour le moment.'
                : 'Aucun appel clôturé.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {visible.map((c) => {
            const app = myApps.get(c.id);
            const appMeta = app && app.status !== 'withdrawn' ? APPLICATION_STATUS_META[app.status as ApplicationStatus] : null;
            return (
              <button
                key={c.id}
                type="button"
                data-notif-target={c.id}
                onClick={() => setSelectedId(c.id)}
                className="text-left border border-aaj-border rounded bg-white p-6 hover:border-aaj-royal hover:shadow-md transition-all flex flex-col h-full"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[9px] font-black uppercase tracking-widest text-aaj-royal bg-aaj-soft border border-aaj-royal/20 px-2.5 py-1 rounded truncate">
                    {c.category || 'Appel'}
                  </span>
                  <DeadlineBadge call={c} />
                </div>
                <h3 className="text-base font-black uppercase tracking-tight text-aaj-dark mb-2 line-clamp-2">{c.title}</h3>
                <p className="text-[12px] text-aaj-gray font-medium leading-relaxed mb-4 line-clamp-4">
                  {oneLine(c.description)}
                </p>
                {c.eligibility && (
                  <div className="mb-3">
                    <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-aaj-dark mb-1">
                      <CheckCircle2 size={11} className="text-aaj-royal" /> Éligibilité
                    </p>
                    <p className="text-[11px] text-aaj-gray font-medium leading-snug line-clamp-2">
                      {listItems(c.eligibility).join(' · ')}
                    </p>
                  </div>
                )}
                {listItems(c.requiredDocuments).length > 0 && (
                  <div className="mb-3">
                    <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-aaj-dark mb-1.5">
                      <ClipboardList size={11} className="text-aaj-royal" /> Pièces à fournir
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {listItems(c.requiredDocuments)
                        .slice(0, 4)
                        .map((d, i) => (
                          <span
                            key={i}
                            className="max-w-full truncate px-2 py-0.5 rounded bg-slate-50 border border-aaj-border text-[10px] font-bold text-aaj-gray"
                          >
                            {d}
                          </span>
                        ))}
                      {listItems(c.requiredDocuments).length > 4 && (
                        <span className="px-1 py-0.5 text-[10px] font-black text-aaj-gray">
                          +{listItems(c.requiredDocuments).length - 4}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                <div className="flex-1" />
                <div className="space-y-1.5 text-[10px] font-bold text-aaj-gray uppercase tracking-tight">
                  {c.organizer && (
                    <div className="flex items-center gap-2">
                      <Building2 size={11} className="text-aaj-royal" />
                      <span className="truncate">{c.organizer}</span>
                    </div>
                  )}
                  {c.location && (
                    <div className="flex items-center gap-2">
                      <MapPin size={11} className="text-aaj-royal" />
                      <span className="truncate">{c.location}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <CalendarClock size={11} className="text-aaj-royal" />
                    <span>{c.deadline ? `Avant le ${formatDeadline(c.deadline)}` : 'Sans date limite'}</span>
                  </div>
                  {(() => {
                    const n = Array.isArray(c.attachments) ? c.attachments.length : c.attachmentFileId ? 1 : 0;
                    return n > 0 ? (
                      <div className="flex items-center gap-2">
                        <Paperclip size={11} className="text-aaj-royal" />
                        <span>{n} document{n > 1 ? 's' : ''} à consulter</span>
                      </div>
                    ) : null;
                  })()}
                </div>
                <div className="mt-4 pt-4 border-t border-aaj-border flex items-center justify-between gap-2">
                  {appMeta ? (
                    <StatusPill label={`Candidature ${appMeta.label.toLowerCase()}`} className={appMeta.className} />
                  ) : (
                    <span className="text-[9px] font-bold uppercase tracking-widest text-aaj-gray">
                      Publié le {formatCreatedAt(c.createdAt)}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                    {appMeta || !isCallAcceptingApplications(c) ? 'Voir' : 'Candidater'} <ChevronRight size={12} />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      <CallDetailModal
        call={selected}
        application={selected ? myApps.get(selected.id) || null : null}
        canApply={can('calls_apply')}
        user={user}
        userProfile={userProfile}
        onClose={() => setSelectedId(null)}
        onChanged={onChanged}
      />
    </>
  );
};
