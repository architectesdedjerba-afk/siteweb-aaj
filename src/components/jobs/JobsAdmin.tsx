/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Modérer Emplois » (admin). Extrait de MemberSpace.tsx ; les
// annonces sont chargées par la page parente.

import { useState } from 'react';
import { CheckCircle2, Clock, FileText } from 'lucide-react';
import { doc, updateDoc, deleteDoc, db } from '../../lib/firebase';
import { JobDetailModal } from './JobDetailModal';

interface JobsAdminProps {
  jobs: any[];
  can: (key: string) => boolean;
}

export const JobsAdmin = ({ jobs: jobItems, can }: JobsAdminProps) => {
  const [jobDetail, setJobDetail] = useState<any | null>(null);

  const handleApproveJob = async (id: string) => {
    if (!can('jobs_manage')) return;
    try {
      await updateDoc(doc(db, 'jobs', id), { status: 'approved' });
    } catch (err) {
      console.error('Error approving job:', err);
      alert('Erreur lors de la validation.');
    }
  };

  const handleRejectJob = async (id: string) => {
    if (!can('jobs_manage')) return;
    if (!window.confirm('Rejeter cette annonce ?')) return;
    try {
      await updateDoc(doc(db, 'jobs', id), { status: 'rejected' });
    } catch (err) {
      console.error('Error rejecting job:', err);
      alert('Erreur lors du rejet.');
    }
  };

  const handleDeleteJob = async (id: string) => {
    if (!can('jobs_manage')) return;
    if (!window.confirm('Supprimer définitivement cette annonce ?')) return;
    try {
      await deleteDoc(doc(db, 'jobs', id));
    } catch (err) {
      console.error('Error deleting job:', err);
      alert('Erreur lors de la suppression.');
    }
  };


  return (
    <>
      <div className="pb-4 border-b border-aaj-border">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Modération des Emplois & Stages
        </h2>
        <p className="text-[11px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
          Validez les demandes envoyées via l&apos;espace public et gérez toutes les
          annonces.
        </p>
      </div>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal flex items-center gap-2">
          <Clock size={12} /> En attente de validation
          <span className="ml-2 px-2 py-0.5 rounded bg-aaj-soft text-aaj-royal text-[9px]">
            {jobItems.filter((j) => (j.status || 'pending') === 'pending').length}
          </span>
        </h3>
        {jobItems.filter((j) => (j.status || 'pending') === 'pending').length ===
        0 ? (
          <div className="p-8 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
            <CheckCircle2 size={32} className="mx-auto text-emerald-200 mb-3" />
            <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray">
              Toutes les demandes ont été traitées.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {jobItems
              .filter((j) => (j.status || 'pending') === 'pending')
              .map((j) => (
                <article
                  key={j.id}
                  className="border border-aaj-border rounded bg-white overflow-hidden"
                >
                  <div className="px-6 py-4 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center gap-3 justify-between">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[2px] px-2.5 py-1 rounded border ${
                          j.kind === 'offer'
                            ? 'bg-aaj-soft text-aaj-royal border-aaj-royal/20'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {j.kind === 'offer' ? 'Offre' : 'Demande'}
                      </span>
                      <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border px-2 py-0.5 rounded">
                        {j.contractType || '—'}
                      </span>
                      <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        {j.source === 'public' ? 'Espace public' : 'Espace adhérent'}
                      </span>
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                      {j.createdAt?.toDate?.()?.toLocaleDateString('fr-FR') || ''}
                    </span>
                  </div>
                  <div className="p-6 space-y-3">
                    <h4 className="text-base font-black uppercase tracking-tight">
                      {j.title}
                    </h4>
                    <p className="text-[12px] text-aaj-gray font-medium leading-relaxed whitespace-pre-wrap">
                      {j.description}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-bold text-aaj-gray uppercase tracking-tight pt-2 border-t border-aaj-border">
                      <span>{j.authorName || '—'} · {j.city}</span>
                      <span className="md:text-right">
                        {j.authorEmail || ''}
                        {j.authorPhone ? ` · ${j.authorPhone}` : ''}
                      </span>
                    </div>
                    {j.cvFileId && (
                      <a
                        href={`/api/files/${encodeURIComponent(j.cvFileId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                      >
                        <FileText size={12} />
                        {j.cvFileName || 'CV / Portfolio'}
                      </a>
                    )}
                  </div>
                  <div className="px-6 py-4 bg-slate-50 border-t border-aaj-border flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => handleRejectJob(j.id)}
                      className="px-5 py-2 border border-red-200 text-red-500 rounded text-[10px] font-black uppercase tracking-widest hover:bg-red-50 transition-colors"
                    >
                      Rejeter
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproveJob(j.id)}
                      className="px-5 py-2 bg-emerald-600 text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-colors shadow-lg shadow-emerald-100"
                    >
                      Publier
                    </button>
                  </div>
                </article>
              ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal flex items-center gap-2">
          <FileText size={12} /> Toutes les annonces
        </h3>
        <div className="border border-aaj-border rounded overflow-hidden">
          <table className="w-full text-left text-[11px]">
            <thead className="bg-slate-50 border-b border-aaj-border">
              <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Titre</th>
                <th className="px-4 py-3">Auteur</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-aaj-gray font-bold uppercase tracking-widest"
                  >
                    Aucune annonce.
                  </td>
                </tr>
              ) : (
                jobItems.map((j) => {
                  const status = j.status || 'pending';
                  const statusClass =
                    status === 'approved'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : status === 'rejected'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200';
                  return (
                    <tr
                      key={j.id}
                      className="border-t border-aaj-border hover:bg-slate-50/50"
                    >
                      <td className="px-4 py-3 font-black uppercase tracking-widest text-aaj-dark text-[10px]">
                        {j.kind === 'offer' ? 'Offre' : 'Demande'}
                      </td>
                      <td className="px-4 py-3 font-bold text-aaj-dark">
                        <button
                          type="button"
                          onClick={() => setJobDetail(j)}
                          className="text-left hover:text-aaj-royal"
                        >
                          {j.title}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-aaj-gray">
                        {j.authorName || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border ${statusClass}`}
                        >
                          {status === 'approved'
                            ? 'Publié'
                            : status === 'rejected'
                              ? 'Rejeté'
                              : 'En attente'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleApproveJob(j.id)}
                              className="text-[9px] font-black uppercase tracking-widest text-emerald-700 hover:underline"
                            >
                              Publier
                            </button>
                          )}
                          {status !== 'rejected' && (
                            <button
                              type="button"
                              onClick={() => handleRejectJob(j.id)}
                              className="text-[9px] font-black uppercase tracking-widest text-amber-700 hover:underline"
                            >
                              Rejeter
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteJob(j.id)}
                            className="text-[9px] font-black uppercase tracking-widest text-red-600 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
      <JobDetailModal job={jobDetail} onClose={() => setJobDetail(null)} />
    </>
  );
};
