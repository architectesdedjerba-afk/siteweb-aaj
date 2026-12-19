/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Fenêtre de détail d'un appel à candidatures + formulaire de candidature.

import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Paperclip,
  Send,
  X,
} from 'lucide-react';
import { collection, addDoc, doc, updateDoc, db, type User } from '../../lib/firebase';
import { uploadFile } from '../../lib/storage';
import { useToast } from '../../lib/toast';
import {
  APPLICATION_STATUS_META,
  DeadlineBadge,
  StatusPill,
  fileUrl,
  formatDeadline,
  isCallAcceptingApplications,
  type ApplicationStatus,
} from './callsShared';

interface CallDetailModalProps {
  call: any | null;
  application: any | null;
  canApply: boolean;
  user: User | null;
  userProfile: any;
  onClose: () => void;
  onChanged: () => void;
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div>
    <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal mb-3">{title}</h4>
    <div className="text-sm text-aaj-dark font-medium leading-relaxed whitespace-pre-wrap">{children}</div>
  </div>
);

/** Turns "LOT 3 - TERMES DE REFERENCE (1).pdf" into a readable title + extension. */
const describeAttachment = (fileName?: string) => {
  const raw = (fileName || '').trim();
  const dot = raw.lastIndexOf('.');
  const ext = dot > 0 ? raw.slice(dot + 1).toUpperCase() : '';
  let title = (dot > 0 ? raw.slice(0, dot) : raw)
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Fully upper-case names are hard to read: switch them to sentence case.
  if (title && title === title.toUpperCase() && /[A-Z]/.test(title)) {
    title = title.charAt(0) + title.slice(1).toLowerCase();
  }
  return { title: title || 'Règlement / cahier des charges', ext: ext || 'DOC' };
};

export const CallDetailModal = ({ call, application, canApply, user, userProfile, onClose, onChanged }: CallDetailModalProps) => {
  const toast = useToast();
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [motivation, setMotivation] = useState('');
  const [phone, setPhone] = useState('');
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    setShowForm(false);
    setMotivation('');
    setFile(null);
    setPhone(userProfile?.mobile || '');
  }, [call?.id, userProfile?.mobile]);

  const activeApplication = application && application.status !== 'withdrawn' ? application : null;
  const accepting = call ? isCallAcceptingApplications(call) : false;
  const attachments: { fileId: string; fileName?: string }[] = Array.isArray(call?.attachments)
    ? call.attachments
    : call?.attachmentFileId
      ? [{ fileId: call.attachmentFileId, fileName: call.attachmentFileName }]
      : [];

  const applicantName = () =>
    [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() ||
    userProfile?.displayName ||
    user?.email ||
    'Adhérent AAJ';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!call || !motivation.trim()) return;
    setSaving(true);
    try {
      let fileId: string | null = null;
      let fileName: string | null = null;
      if (file) {
        const res = await uploadFile(file, 'call_applications');
        fileId = res.path;
        fileName = file.name;
      }
      await addDoc(collection(db, 'call_applications'), {
        callId: call.id,
        applicantName: applicantName(),
        applicantEmail: userProfile?.email || user?.email || '',
        applicantPhone: phone.trim(),
        motivation: motivation.trim(),
        fileId,
        fileName,
      });
      toast.success('Candidature envoyée. Vous serez notifié de la suite donnée.');
      setShowForm(false);
      onChanged();
    } catch (err: any) {
      console.error('Error submitting application:', err);
      toast.error(err?.message || "Erreur lors de l'envoi de la candidature.");
    } finally {
      setSaving(false);
    }
  };

  const handleWithdraw = async () => {
    if (!activeApplication) return;
    if (!window.confirm('Retirer votre candidature ? Vous pourrez en déposer une nouvelle tant que l’appel est ouvert.')) return;
    try {
      await updateDoc(doc(db, 'call_applications', activeApplication.id), { status: 'withdrawn' });
      toast.info('Candidature retirée.');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors du retrait.');
    }
  };

  return createPortal(
    <AnimatePresence>
      {call && (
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
            className="relative bg-white w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden shadow-2xl rounded"
          >
            <div className="px-6 py-5 lg:px-10 lg:py-6 border-b border-aaj-border bg-slate-50 flex justify-between items-start gap-4">
              <div>
                <div className="flex items-center gap-2 mb-3 flex-wrap">
                  {call.category && (
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-royal bg-aaj-soft border border-aaj-royal/20 px-2.5 py-1 rounded">
                      {call.category}
                    </span>
                  )}
                  <DeadlineBadge call={call} />
                </div>
                <h3 className="text-2xl font-black uppercase tracking-tighter text-aaj-dark">{call.title}</h3>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-[10px] font-bold text-aaj-gray uppercase tracking-widest mt-3">
                  {call.organizer && (
                    <span className="inline-flex items-center gap-1.5">
                      <Building2 size={11} className="text-aaj-royal" /> {call.organizer}
                    </span>
                  )}
                  {call.location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin size={11} className="text-aaj-royal" /> {call.location}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock size={11} className="text-aaj-royal" /> Date limite : {formatDeadline(call.deadline)}
                  </span>
                </div>
              </div>
              <button onClick={() => onClose()} className="p-2 hover:bg-white transition-colors" aria-label="Fermer">
                <X size={20} />
              </button>
            </div>

            <div className="px-6 py-6 lg:px-10 overflow-y-auto flex-1 custom-scrollbar space-y-6">
              <Section title="Présentation">{call.description}</Section>
              {(call.eligibility || call.requiredDocuments) && (
                <div className="grid gap-6 lg:grid-cols-2 lg:gap-10">
                  {call.eligibility && <Section title="Conditions d'éligibilité">{call.eligibility}</Section>}
                  {call.requiredDocuments && <Section title="Pièces à fournir">{call.requiredDocuments}</Section>}
                </div>
              )}

              {attachments.length > 0 && (
                <div>
                  <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal mb-3">
                    Documents de l&apos;appel ({attachments.length})
                  </h4>
                  <ul className="space-y-2">
                    {attachments.map((a: { fileId: string; fileName?: string }) => {
                      const { title, ext } = describeAttachment(a.fileName);
                      return (
                        <li
                          key={a.fileId}
                          className="flex items-center gap-4 border border-aaj-border rounded-lg bg-slate-50 p-3 sm:p-4 hover:border-aaj-royal transition-colors"
                        >
                          <div className="shrink-0 w-11 h-12 rounded bg-white border border-aaj-border flex flex-col items-center justify-center text-aaj-royal">
                            <FileText size={18} />
                            <span className="text-[8px] font-black tracking-wider mt-0.5">{ext}</span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <a
                              href={fileUrl(a.fileId)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={a.fileName}
                              className="block text-sm font-bold text-aaj-dark leading-snug break-words hover:text-aaj-royal hover:underline"
                            >
                              {title}
                            </a>
                            <p className="text-xs text-aaj-gray mt-0.5">
                              Fichier {ext} · à lire avant de candidater
                            </p>
                          </div>
                          <div className="shrink-0 flex flex-col sm:flex-row gap-2">
                            <a
                              href={fileUrl(a.fileId)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-border bg-white text-xs font-bold text-aaj-royal hover:border-aaj-royal"
                            >
                              <ExternalLink size={13} /> Ouvrir
                            </a>
                            <a
                              href={fileUrl(a.fileId)}
                              download={a.fileName || true}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-aaj-royal text-white text-xs font-bold hover:opacity-90"
                            >
                              <Download size={13} /> Télécharger
                            </a>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {call.externalLink && (
                <a
                  href={call.externalLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 border border-aaj-border px-4 py-2 rounded text-xs font-bold text-aaj-royal hover:border-aaj-royal"
                >
                  <ExternalLink size={13} /> Plus d&apos;informations
                </a>
              )}

              <div className="border-t border-aaj-border pt-6">
                {activeApplication ? (
                  <div className="bg-slate-50 border border-aaj-border rounded p-6 space-y-3">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal flex items-center gap-2">
                        <CheckCircle2 size={12} /> Votre candidature
                      </h4>
                      <StatusPill {...APPLICATION_STATUS_META[activeApplication.status as ApplicationStatus]} />
                    </div>
                    <p className="text-[12px] text-aaj-gray font-medium whitespace-pre-wrap line-clamp-4">
                      {activeApplication.motivation}
                    </p>
                    {activeApplication.fileId && (
                      <a
                        href={fileUrl(activeApplication.fileId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                      >
                        <Paperclip size={12} /> {activeApplication.fileName || 'Dossier joint'}
                      </a>
                    )}
                    {activeApplication.status === 'submitted' && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={handleWithdraw}
                          className="text-[10px] font-black uppercase tracking-widest text-red-600 hover:underline"
                        >
                          Retirer ma candidature
                        </button>
                      </div>
                    )}
                  </div>
                ) : !accepting ? (
                  <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray text-center">
                    Les candidatures sont closes pour cet appel.
                  </p>
                ) : !canApply ? (
                  <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray text-center">
                    Votre rôle ne permet pas de candidater.
                  </p>
                ) : !showForm ? (
                  <button
                    type="button"
                    onClick={() => setShowForm(true)}
                    className="w-full bg-aaj-royal text-white py-4 rounded font-black uppercase tracking-widest text-[11px] shadow-lg shadow-aaj-royal/20 flex justify-center items-center gap-2 hover:bg-aaj-dark transition-all"
                  >
                    <Send size={15} /> Candidater à cet appel
                  </button>
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-5">
                    <h4 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal">Ma candidature</h4>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Lettre de motivation *
                      </label>
                      <textarea
                        required
                        rows={7}
                        maxLength={10000}
                        value={motivation}
                        onChange={(e) => setMotivation(e.target.value)}
                        placeholder="Présentez votre démarche, vos références et ce que vous apporteriez…"
                        className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Téléphone
                        </label>
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+216 ..."
                          className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Dossier / portfolio (PDF, image…)
                        </label>
                        <input
                          type="file"
                          accept=".pdf,image/*,.doc,.docx,.zip"
                          onChange={(e) => setFile(e.target.files?.[0] || null)}
                          className="w-full bg-white border border-aaj-border rounded px-4 py-2.5 text-xs font-medium file:mr-3 file:border-0 file:bg-aaj-soft file:text-aaj-royal file:text-[10px] file:font-black file:uppercase file:px-3 file:py-1.5 file:rounded"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-aaj-gray font-medium">
                      Votre nom et votre email d&apos;adhérent sont joints automatiquement. Le dossier n&apos;est visible
                      que par vous et par les gestionnaires de l&apos;appel.
                    </p>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setShowForm(false)}
                        className="px-6 py-4 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:border-aaj-dark"
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        disabled={saving || !motivation.trim()}
                        className="flex-1 bg-aaj-royal text-white py-4 rounded font-black uppercase tracking-widest text-[11px] shadow-lg shadow-aaj-royal/20 flex justify-center items-center gap-2 disabled:opacity-50"
                      >
                        {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
                        Envoyer ma candidature
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
