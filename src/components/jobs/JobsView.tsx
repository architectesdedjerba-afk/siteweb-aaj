/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Emplois & Stages » de l'espace adhérents (consultation).
// Extrait de MemberSpace.tsx ; les annonces sont chargées par la page parente.

import { useState } from 'react';
import { Briefcase, Building2, FileText, MapPin, Plus, UserCircle } from 'lucide-react';
import { JobDetailModal } from './JobDetailModal';

interface JobsViewProps {
  jobs: any[];
  can: (key: string) => boolean;
  onPublish: () => void;
}

export const JobsView = ({ jobs: jobItems, can, onPublish }: JobsViewProps) => {
  const [jobsTabFilter, setJobsTabFilter] = useState<'all' | 'offer' | 'request'>('all');
  const [jobDetail, setJobDetail] = useState<any | null>(null);

  return (
    <>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-aaj-border">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tighter">
            Emplois & Stages
          </h2>
          <p className="text-[11px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
            Offres déposées par les adhérents · Demandes émises par les candidats
          </p>
        </div>
        {can('jobs_create') && (
          <button
            type="button"
            onClick={() => onPublish()}
            className="inline-flex items-center gap-2 bg-aaj-dark text-white px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all"
          >
            <Plus size={14} /> Publier une offre
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {([
          { key: 'all', label: 'Tous' },
          { key: 'offer', label: 'Offres' },
          { key: 'request', label: 'Demandes' },
        ] as { key: 'all' | 'offer' | 'request'; label: string }[]).map((f) => {
          const active = jobsTabFilter === f.key;
          const count = jobItems.filter((j) => {
            if ((j.status || 'pending') !== 'approved') return false;
            if (f.key === 'all') return true;
            return j.kind === f.key;
          }).length;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setJobsTabFilter(f.key)}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-[10px] font-black uppercase tracking-[2px] rounded transition-all ${
                active
                  ? 'bg-aaj-dark text-white'
                  : 'border border-aaj-border text-aaj-gray hover:border-aaj-dark hover:text-aaj-dark'
              }`}
            >
              {f.label}
              <span className={`text-[9px] ${active ? 'text-white/70' : 'text-aaj-gray'}`}>
                ({count})
              </span>
            </button>
          );
        })}
      </div>

      {(() => {
        const visible = jobItems.filter(
          (j) =>
            (j.status || 'pending') === 'approved' &&
            (jobsTabFilter === 'all' || j.kind === jobsTabFilter)
        );
        if (visible.length === 0) {
          return (
            <div className="p-12 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
              <Briefcase size={40} className="mx-auto text-aaj-gray/40 mb-4" />
              <p className="text-sm font-black uppercase tracking-widest text-aaj-gray">
                Aucune annonce pour le moment.
              </p>
            </div>
          );
        }
        return (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {visible.map((it) => {
              const isOffer = it.kind === 'offer';
              const date = it.createdAt?.toDate?.()?.toLocaleDateString('fr-FR', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              });
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setJobDetail(it)}
                  className="text-left border border-aaj-border rounded bg-white p-6 hover:border-aaj-royal hover:shadow-md transition-all flex flex-col h-full"
                >
                  <div className="flex items-center justify-between mb-3">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[2px] px-2.5 py-1 rounded border ${
                        isOffer
                          ? 'bg-aaj-soft text-aaj-royal border-aaj-royal/20'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {isOffer ? 'Offre' : 'Demande'}
                    </span>
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border px-2 py-0.5 rounded">
                      {it.contractType || '—'}
                    </span>
                  </div>
                  <h3 className="text-base font-black uppercase tracking-tight text-aaj-dark mb-2 line-clamp-2">
                    {it.title}
                  </h3>
                  <p className="text-[12px] text-aaj-gray font-medium leading-relaxed mb-4 line-clamp-3 flex-1">
                    {it.description}
                  </p>
                  <div className="space-y-1.5 text-[10px] font-bold text-aaj-gray uppercase tracking-tight">
                    {it.company && (
                      <div className="flex items-center gap-2">
                        <Building2 size={11} className="text-aaj-royal" />
                        <span className="truncate">{it.company}</span>
                      </div>
                    )}
                    {!it.company && it.authorName && (
                      <div className="flex items-center gap-2">
                        <UserCircle size={11} className="text-aaj-royal" />
                        <span className="truncate">{it.authorName}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <MapPin size={11} className="text-aaj-royal" />
                      <span>{it.city}</span>
                    </div>
                    {date && (
                      <div className="flex items-center gap-2">
                        <FileText size={11} className="text-aaj-royal" />
                        <span>{date}</span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        );
      })()}
      <JobDetailModal job={jobDetail} onClose={() => setJobDetail(null)} />
    </>
  );
};
