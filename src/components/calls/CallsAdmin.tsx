/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer les appels » (administration) : publication des appels à
// candidatures et traitement des candidatures reçues.

import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  Mail,
  Megaphone,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Save,
  Users,
} from 'lucide-react';
import { collection, addDoc, doc, updateDoc, deleteDoc, db, type User } from '../../lib/firebase';
import { uploadFile } from '../../lib/storage';
import { useToast } from '../../lib/toast';
import { useCallCategories } from './callCategories';
import {
  APPLICATION_STATUS_META,
  CALL_STATUS_META,
  DeadlineBadge,
  StatusPill,
  fileUrl,
  formatCreatedAt,
  formatDeadline,
  type ApplicationStatus,
  type CallStatus,
} from './callsShared';

interface CallsAdminProps {
  calls: any[];
  applications: any[];
  user: User | null;
  userProfile: any;
  onChanged: () => void;
  /** Ouvre directement le formulaire « Nouvel appel ». */
  startNew?: boolean;
  onStartNewHandled?: () => void;
}

const EMPTY_FORM = {
  title: '',
  category: '',
  organizer: 'AAJ — Association des Architectes de Jerba',
  location: '',
  description: '',
  eligibility: '',
  requiredDocuments: '',
  deadline: '',
  externalLink: '',
  status: 'open' as CallStatus,
};

const inputCls =
  'w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none transition-all';
const labelCls = 'text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1';

const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

// ------------------------------------------------------------------
// Carte d'une candidature (utilisée dans « À traiter » et par appel)
// ------------------------------------------------------------------
const ApplicationCard = ({
  app,
  showCallTitle,
  reviewerUid,
  onChanged,
}: {
  app: any;
  showCallTitle?: boolean;
  reviewerUid?: string;
  onChanged: () => void;
}) => {
  const toast = useToast();
  const [note, setNote] = useState<string>(app.adminNote || '');
  const [busy, setBusy] = useState(false);
  const meta = APPLICATION_STATUS_META[app.status as ApplicationStatus] || APPLICATION_STATUS_META.submitted;

  const update = async (patch: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try {
      await updateDoc(doc(db, 'call_applications', app.id), {
        ...patch,
        reviewedBy: reviewerUid || null,
        reviewedAt: new Date().toISOString(),
      });
      toast.success(msg);
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la mise à jour.');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (status: ApplicationStatus) =>
    update({ status, adminNote: note.trim() || null }, `Candidature : ${APPLICATION_STATUS_META[status].label.toLowerCase()}.`);

  return (
    <article data-notif-target={app.id} className="border border-aaj-border rounded bg-white overflow-hidden">
      <div className="px-6 py-4 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center gap-3 justify-between">
        <div className="min-w-0">
          <p className="text-sm font-black uppercase tracking-tight text-aaj-dark truncate">{app.applicantName || '—'}</p>
          {showCallTitle && (
            <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-royal truncate">{app.callTitle}</p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">{formatCreatedAt(app.createdAt)}</span>
          <StatusPill {...meta} />
        </div>
      </div>
      <div className="p-6 space-y-4">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-[11px] font-bold text-aaj-gray">
          {app.applicantEmail && (
            <a href={`mailto:${app.applicantEmail}`} className="inline-flex items-center gap-1.5 hover:text-aaj-royal">
              <Mail size={12} className="text-aaj-royal" /> {app.applicantEmail}
            </a>
          )}
          {app.applicantPhone && (
            <a href={`tel:${app.applicantPhone}`} className="inline-flex items-center gap-1.5 hover:text-aaj-royal">
              <Phone size={12} className="text-aaj-royal" /> {app.applicantPhone}
            </a>
          )}
        </div>
        <p className="text-[12px] text-aaj-dark font-medium leading-relaxed whitespace-pre-wrap">{app.motivation}</p>
        {app.fileId && (
          <a
            href={fileUrl(app.fileId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
          >
            <Paperclip size={12} /> {app.fileName || 'Dossier joint'}
          </a>
        )}
        {app.status !== 'withdrawn' && (
          <div className="space-y-2">
            <label className={labelCls}>Note interne (non visible du candidat)</label>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
          </div>
        )}
      </div>
      {app.status !== 'withdrawn' && (
        <div className="px-6 py-4 bg-slate-50 border-t border-aaj-border flex flex-wrap justify-end gap-3">
          {busy && <Loader2 size={16} className="animate-spin text-aaj-gray self-center" />}
          {note.trim() !== (app.adminNote || '') && (
            <button
              type="button"
              disabled={busy}
              onClick={() => update({ adminNote: note.trim() || null }, 'Note enregistrée.')}
              className="px-4 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:border-aaj-dark inline-flex items-center gap-1.5"
            >
              <Save size={12} /> Note
            </button>
          )}
          {app.status !== 'rejected' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStatus('rejected')}
              className="px-4 py-2 border border-red-200 text-red-500 rounded text-[10px] font-black uppercase tracking-widest hover:bg-red-50"
            >
              Non retenue
            </button>
          )}
          {app.status !== 'shortlisted' && app.status !== 'accepted' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStatus('shortlisted')}
              className="px-4 py-2 border border-amber-200 text-amber-700 rounded text-[10px] font-black uppercase tracking-widest hover:bg-amber-50"
            >
              Présélectionner
            </button>
          )}
          {app.status !== 'accepted' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setStatus('accepted')}
              className="px-4 py-2 bg-emerald-600 text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700"
            >
              Retenir
            </button>
          )}
        </div>
      )}
    </article>
  );
};

// ------------------------------------------------------------------
// Formulaire de création / modification d'un appel
// ------------------------------------------------------------------
const CallForm = ({
  initial,
  user,
  userProfile,
  onDone,
}: {
  initial: any | null;
  user: User | null;
  userProfile: any;
  onDone: (saved: boolean) => void;
}) => {
  const toast = useToast();
  const [form, setForm] = useState(() =>
    initial
      ? {
          ...EMPTY_FORM,
          ...Object.fromEntries(Object.keys(EMPTY_FORM).map((k) => [k, initial[k] ?? ''])),
          status: (initial.status || 'open') as CallStatus,
        }
      : EMPTY_FORM
  );
  const { categories } = useCallCategories();
  // Une catégorie supprimée des Paramètres reste affichée pour l'appel qui l'utilise.
  const categoryOptions =
    form.category && !categories.includes(form.category) ? [form.category, ...categories] : categories;
  const [file, setFile] = useState<File | null>(null);
  const [removeAttachment, setRemoveAttachment] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof EMPTY_FORM, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      toast.error('Le titre et la présentation sont requis.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        ...form,
        category: form.category || categoryOptions[0] || null,
        title: form.title.trim(),
        description: form.description.trim(),
        externalLink: form.externalLink.trim(),
      };
      if (file) {
        const res = await uploadFile(file, 'calls');
        payload.attachmentFileId = res.path;
        payload.attachmentFileName = file.name;
      } else if (removeAttachment) {
        payload.attachmentFileId = null;
        payload.attachmentFileName = null;
      }
      if (initial) {
        await updateDoc(doc(db, 'calls', initial.id), payload);
        toast.success('Appel mis à jour.');
      } else {
        payload.createdByName =
          [userProfile?.firstName, userProfile?.lastName].filter(Boolean).join(' ').trim() ||
          userProfile?.displayName ||
          user?.email ||
          null;
        await addDoc(collection(db, 'calls'), payload);
        toast.success(form.status === 'open' ? 'Appel publié — les adhérents sont notifiés.' : 'Brouillon enregistré.');
      }
      onDone(true);
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'enregistrement.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-slate-50/50 p-8 md:p-10 border border-aaj-border rounded space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-black uppercase tracking-tight">{initial ? "Modifier l'appel" : 'Nouvel appel à candidatures'}</h3>
        <button
          type="button"
          onClick={() => onDone(false)}
          className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal flex items-center gap-2"
        >
          <ArrowLeft size={14} /> Retour
        </button>
      </div>

      <div className="space-y-2">
        <label className={labelCls}>Intitulé *</label>
        <input required value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Ex : Concours d'idées — réhabilitation du souk de Houmt Souk" className={inputCls} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="space-y-2">
          <label className={labelCls}>Catégorie</label>
          <select value={form.category || categoryOptions[0] || ''} onChange={(e) => set('category', e.target.value)} className={inputCls}>
            {categoryOptions.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <label className={labelCls}>Date limite</label>
          <input type="date" value={form.deadline} onChange={(e) => set('deadline', e.target.value)} className={inputCls} />
        </div>
        <div className="space-y-2">
          <label className={labelCls}>Statut</label>
          <select value={form.status} onChange={(e) => set('status', e.target.value)} className={inputCls}>
            <option value="open">Ouvert (publié)</option>
            <option value="draft">Brouillon (non visible)</option>
            <option value="closed">Clos</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <label className={labelCls}>Organisateur</label>
          <input value={form.organizer} onChange={(e) => set('organizer', e.target.value)} className={inputCls} />
        </div>
        <div className="space-y-2">
          <label className={labelCls}>Lieu</label>
          <input value={form.location} onChange={(e) => set('location', e.target.value)} placeholder="Ex : Djerba Midoun" className={inputCls} />
        </div>
      </div>

      <div className="space-y-2">
        <label className={labelCls}>Présentation *</label>
        <textarea required rows={6} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Objet de l'appel, contexte, calendrier…" className={inputCls} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <label className={labelCls}>Conditions d&apos;éligibilité</label>
          <textarea rows={4} value={form.eligibility} onChange={(e) => set('eligibility', e.target.value)} placeholder="Adhérents à jour de cotisation, années d'expérience…" className={inputCls} />
        </div>
        <div className="space-y-2">
          <label className={labelCls}>Pièces à fournir</label>
          <textarea rows={4} value={form.requiredDocuments} onChange={(e) => set('requiredDocuments', e.target.value)} placeholder="CV, portfolio (PDF, 10 pages max), note d'intention…" className={inputCls} />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <label className={labelCls}>Lien externe (optionnel)</label>
          <input type="url" value={form.externalLink} onChange={(e) => set('externalLink', e.target.value)} placeholder="https://…" className={inputCls} />
        </div>
        <div className="space-y-2">
          <label className={labelCls}>Règlement / cahier des charges (optionnel)</label>
          <input
            type="file"
            accept=".pdf,image/*,.doc,.docx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="w-full bg-white border border-aaj-border rounded px-4 py-2.5 text-xs font-medium file:mr-3 file:border-0 file:bg-aaj-soft file:text-aaj-royal file:text-[10px] file:font-black file:uppercase file:px-3 file:py-1.5 file:rounded"
          />
          {initial?.attachmentFileId && !file && (
            <label className="flex items-center gap-2 text-[10px] font-bold text-aaj-gray ml-1">
              <input type="checkbox" checked={removeAttachment} onChange={(e) => setRemoveAttachment(e.target.checked)} />
              Retirer « {initial.attachmentFileName || 'pièce jointe'} »
            </label>
          )}
        </div>
      </div>

      <button
        type="submit"
        disabled={saving}
        className="w-full bg-aaj-royal text-white py-4 rounded font-black uppercase tracking-widest text-[11px] shadow-lg shadow-aaj-royal/20 flex justify-center items-center gap-2 disabled:opacity-60"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
        {initial ? 'Enregistrer' : form.status === 'open' ? "Publier l'appel" : 'Enregistrer'}
      </button>
    </form>
  );
};

// ------------------------------------------------------------------
// Onglet principal
// ------------------------------------------------------------------
export const CallsAdmin = ({ calls, applications, user, userProfile, onChanged, startNew, onStartNewHandled }: CallsAdminProps) => {
  const toast = useToast();
  const [editing, setEditing] = useState<any | 'new' | null>(startNew ? 'new' : null);
  useEffect(() => {
    if (startNew) onStartNewHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [viewCallId, setViewCallId] = useState<string | null>(null);
  const [appFilter, setAppFilter] = useState<'all' | ApplicationStatus>('all');

  const appsFor = (callId: string) => applications.filter((a) => a.callId === callId);
  const pending = applications.filter((a) => a.status === 'submitted');

  const setCallStatus = async (call: any, status: CallStatus) => {
    try {
      await updateDoc(doc(db, 'calls', call.id), { status });
      toast.success(`Appel : ${CALL_STATUS_META[status].label.toLowerCase()}.`);
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la mise à jour.');
    }
  };

  const removeCall = async (call: any) => {
    const n = appsFor(call.id).length;
    if (!window.confirm(`Supprimer définitivement « ${call.title} »${n ? ` et ses ${n} candidature(s)` : ''} ?`)) return;
    try {
      for (const a of appsFor(call.id)) await deleteDoc(doc(db, 'call_applications', a.id));
      await deleteDoc(doc(db, 'calls', call.id));
      toast.success('Appel supprimé.');
      onChanged();
    } catch (err: any) {
      toast.error(err?.message || 'Erreur lors de la suppression.');
    }
  };

  const exportCsv = (call: any) => {
    const rows = appsFor(call.id);
    const header = ['Nom', 'Email', 'Téléphone', 'Statut', 'Date', 'Motivation', 'Dossier', 'Note interne'];
    const lines = rows.map((a) =>
      [
        a.applicantName,
        a.applicantEmail,
        a.applicantPhone,
        APPLICATION_STATUS_META[a.status as ApplicationStatus]?.label || a.status,
        formatCreatedAt(a.createdAt),
        a.motivation,
        a.fileId ? `${window.location.origin}${fileUrl(a.fileId)}` : '',
        a.adminNote,
      ]
        .map(csvCell)
        .join(';')
    );
    const blob = new Blob(['﻿' + [header.map(csvCell).join(';'), ...lines].join('\n')], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `candidatures-${call.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (editing) {
    return (
      <CallForm
        key={editing === 'new' ? 'new' : editing.id}
        initial={editing === 'new' ? null : editing}
        user={user}
        userProfile={userProfile}
        onDone={(saved) => {
          setEditing(null);
          if (saved) onChanged();
        }}
      />
    );
  }

  const viewCall = calls.find((c) => c.id === viewCallId);
  if (viewCall) {
    const list = appsFor(viewCall.id).filter((a) => appFilter === 'all' || a.status === appFilter);
    return (
      <>
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-4 border-b border-aaj-border">
          <div>
            <button
              type="button"
              onClick={() => setViewCallId(null)}
              className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal flex items-center gap-2 mb-3"
            >
              <ArrowLeft size={14} /> Tous les appels
            </button>
            <h2 className="text-2xl font-black uppercase tracking-tighter">{viewCall.title}</h2>
            <p className="text-[11px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
              {appsFor(viewCall.id).length} candidature(s) · Date limite : {formatDeadline(viewCall.deadline)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportCsv(viewCall)}
            disabled={appsFor(viewCall.id).length === 0}
            className="inline-flex items-center gap-2 border border-aaj-border px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-aaj-dark disabled:opacity-40"
          >
            <Download size={14} /> Exporter (CSV)
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['all', 'submitted', 'shortlisted', 'accepted', 'rejected', 'withdrawn'] as const).map((k) => {
            const active = appFilter === k;
            const n = k === 'all' ? appsFor(viewCall.id).length : appsFor(viewCall.id).filter((a) => a.status === k).length;
            return (
              <button
                key={k}
                type="button"
                onClick={() => setAppFilter(k)}
                className={`px-4 py-2 text-[10px] font-black uppercase tracking-[2px] rounded transition-all ${
                  active ? 'bg-aaj-dark text-white' : 'border border-aaj-border text-aaj-gray hover:border-aaj-dark'
                }`}
              >
                {k === 'all' ? 'Toutes' : APPLICATION_STATUS_META[k].label} ({n})
              </button>
            );
          })}
        </div>
        {list.length === 0 ? (
          <div className="p-10 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
            <Users size={32} className="mx-auto text-aaj-gray/40 mb-3" />
            <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray">Aucune candidature.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {list.map((a) => (
              <ApplicationCard key={a.id} app={a} reviewerUid={user?.uid} onChanged={onChanged} />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-4 border-b border-aaj-border">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tighter">Gestion des appels à candidatures</h2>
          <p className="text-[11px] font-bold text-aaj-gray uppercase tracking-widest mt-2">
            Publiez des appels et traitez les candidatures des adhérents.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="inline-flex items-center gap-2 bg-aaj-dark text-white px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all"
        >
          <Plus size={14} /> Nouvel appel
        </button>
      </div>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal flex items-center gap-2">
          <Clock size={12} /> Candidatures à traiter
          <span className="ml-2 px-2 py-0.5 rounded bg-aaj-soft text-aaj-royal text-[9px]">{pending.length}</span>
        </h3>
        {pending.length === 0 ? (
          <div className="p-8 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
            <CheckCircle2 size={32} className="mx-auto text-emerald-200 mb-3" />
            <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray">Aucune nouvelle candidature.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {pending.map((a) => (
              <ApplicationCard key={a.id} app={a} showCallTitle reviewerUid={user?.uid} onChanged={onChanged} />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="text-[10px] font-black uppercase tracking-[3px] text-aaj-royal flex items-center gap-2">
          <FileText size={12} /> Tous les appels
        </h3>
        {calls.length === 0 ? (
          <div className="p-10 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
            <Megaphone size={32} className="mx-auto text-aaj-gray/40 mb-3" />
            <p className="text-[11px] font-black uppercase tracking-widest text-aaj-gray">Aucun appel publié.</p>
          </div>
        ) : (
          <div className="border border-aaj-border rounded overflow-x-auto">
            <table className="w-full text-left text-[11px] min-w-[720px]">
              <thead className="bg-slate-50 border-b border-aaj-border">
                <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                  <th className="px-4 py-3">Appel</th>
                  <th className="px-4 py-3">Échéance</th>
                  <th className="px-4 py-3">Candidatures</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => {
                  const apps = appsFor(c.id).filter((a) => a.status !== 'withdrawn');
                  const fresh = apps.filter((a) => a.status === 'submitted').length;
                  return (
                    <tr key={c.id} className="border-t border-aaj-border hover:bg-slate-50/50 align-top">
                      <td className="px-4 py-3">
                        <button type="button" onClick={() => setViewCallId(c.id)} className="text-left font-bold text-aaj-dark hover:text-aaj-royal">
                          {c.title}
                        </button>
                        <div className="text-[9px] font-black uppercase tracking-widest text-aaj-gray mt-1">{c.category}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <DeadlineBadge call={c} />
                          <span className="text-aaj-gray">{c.deadline ? formatDeadline(c.deadline) : '—'}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setViewCallId(c.id)}
                          className="inline-flex items-center gap-2 font-black text-aaj-dark hover:text-aaj-royal"
                        >
                          <Users size={12} /> {apps.length}
                          {fresh > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500 text-white text-[9px]">{fresh} nouv.</span>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end items-center gap-3">
                          <button type="button" onClick={() => setEditing(c)} className="text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:underline inline-flex items-center gap-1">
                            <Pencil size={10} /> Modifier
                          </button>
                          {c.status !== 'open' && (
                            <button type="button" onClick={() => setCallStatus(c, 'open')} className="text-[9px] font-black uppercase tracking-widest text-emerald-700 hover:underline">
                              {c.status === 'draft' ? 'Publier' : 'Rouvrir'}
                            </button>
                          )}
                          {c.status === 'open' && (
                            <button type="button" onClick={() => setCallStatus(c, 'closed')} className="text-[9px] font-black uppercase tracking-widest text-amber-700 hover:underline">
                              Clôturer
                            </button>
                          )}
                          <button type="button" onClick={() => removeCall(c)} className="text-[9px] font-black uppercase tracking-widest text-red-600 hover:underline">
                            Supprimer
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};
