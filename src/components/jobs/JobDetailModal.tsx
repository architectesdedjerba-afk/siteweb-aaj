/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Fenêtre de détail d'une annonce (offre ou demande) — partagée par
// l'onglet Emplois & Stages et la modération.

import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Building2, FileText, Mail, Phone, UserCircle, X } from 'lucide-react';

export const JobDetailModal = ({ job, onClose }: { job: any | null; onClose: () => void }) =>
  createPortal(
    <AnimatePresence>
        {job && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => onClose()}
              className="absolute inset-0 bg-aaj-dark/90 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="relative bg-white w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl rounded"
            >
              <div className="p-8 border-b border-aaj-border bg-slate-50 flex justify-between items-start gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-3 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[2px] px-2.5 py-1 rounded border ${
                        job.kind === 'offer'
                          ? 'bg-aaj-soft text-aaj-royal border-aaj-royal/20'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}
                    >
                      {job.kind === 'offer' ? 'Offre' : 'Demande'}
                    </span>
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border px-2.5 py-1 rounded">
                      {job.contractType || '—'}
                    </span>
                  </div>
                  <h3 className="text-2xl font-black uppercase tracking-tighter text-aaj-dark">
                    {job.title}
                  </h3>
                  <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
                    {job.city}
                    {job.createdAt?.toDate?.()
                      ? ` · Publié le ${job.createdAt.toDate().toLocaleDateString('fr-FR')}`
                      : ''}
                  </p>
                </div>
                <button
                  onClick={() => onClose()}
                  className="p-2 hover:bg-white transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-8 overflow-y-auto flex-1 custom-scrollbar space-y-6">
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal mb-3">
                    Description
                  </h4>
                  <p className="text-sm text-aaj-dark font-medium leading-relaxed whitespace-pre-wrap">
                    {job.description}
                  </p>
                </div>
                <div className="border-t border-aaj-border pt-6">
                  <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal mb-3">
                    Contact
                  </h4>
                  <div className="space-y-2 text-sm">
                    {job.company && (
                      <div className="flex items-center gap-3">
                        <Building2 size={14} className="text-aaj-royal" />
                        <span className="font-bold uppercase tracking-tight">
                          {job.company}
                        </span>
                      </div>
                    )}
                    {job.authorName && (
                      <div className="flex items-center gap-3">
                        <UserCircle size={14} className="text-aaj-royal" />
                        <span className="font-bold uppercase tracking-tight">
                          {job.authorName}
                          {job.authorRole ? ` · ${job.authorRole}` : ''}
                        </span>
                      </div>
                    )}
                    {job.authorEmail && (
                      <div className="flex items-center gap-3">
                        <Mail size={14} className="text-aaj-royal" />
                        <a
                          href={`mailto:${job.authorEmail}`}
                          className="font-bold text-aaj-royal hover:underline"
                        >
                          {job.authorEmail}
                        </a>
                      </div>
                    )}
                    {job.authorPhone && (
                      <div className="flex items-center gap-3">
                        <Phone size={14} className="text-aaj-royal" />
                        <a
                          href={`tel:${job.authorPhone}`}
                          className="font-bold text-aaj-royal hover:underline"
                        >
                          {job.authorPhone}
                        </a>
                      </div>
                    )}
                    {job.cvFileId && (
                      <div className="flex items-center gap-3">
                        <FileText size={14} className="text-aaj-royal" />
                        <a
                          href={`/api/files/${encodeURIComponent(job.cvFileId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-aaj-royal hover:underline"
                        >
                          {job.cvFileName || 'CV / Portfolio'}
                        </a>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="p-6 border-t border-aaj-border bg-slate-50 flex justify-end">
                <button
                  onClick={() => onClose()}
                  className="px-8 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-dark hover:bg-white transition-all shadow-sm"
                >
                  Fermer
                </button>
              </div>
            </motion.div>
          </div>
        )}
    </AnimatePresence>,
    document.body
  );
