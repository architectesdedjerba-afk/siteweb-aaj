/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * PartnerApplicationsPanel — demandes de partenariat reçues via le
 * formulaire public (/devenir-partenaire). Affiché dans l'onglet
 * « Gérer partenaires » de l'espace adhérents.
 *
 * Chaque demande porte `data-notif-target={id}` : un clic sur la
 * notification correspondante fait défiler jusqu'à elle (voir
 * MemberSpace, paramètre ?open=). Si la demande ciblée n'est plus en
 * attente, l'historique s'ouvre automatiquement pour qu'elle soit visible.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Briefcase,
  CheckCircle2,
  XCircle,
  Trash2,
  Mail,
  Phone,
  RotateCcw,
  Loader2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';

interface PartnerApplication {
  id: string;
  contactName: string;
  email: string;
  phone: string;
  companyName: string;
  activity: string;
  sponsorshipType: string;
  message: string | null;
  status: string;
  createdAt: string | null;
}

const SPONSORSHIP_LABELS: Record<string, string> = {
  platine: 'Platine',
  or: 'Or',
  argent: 'Argent',
  autre: 'Autre / spécifique',
};

const STATUS_LABELS: Record<string, { label: string; className: string }> = {
  pending: { label: 'En attente', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  accepted: { label: 'Acceptée', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: 'Refusée', className: 'bg-red-50 text-red-700 border-red-200' },
};

const formatDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const PartnerApplicationsPanel = ({ focusId }: { focusId?: string | null }) => {
  const toast = useToast();
  const [items, setItems] = useState<PartnerApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [showProcessed, setShowProcessed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Fenêtre de décision (accepter / refuser) avec email au demandeur.
  const [deciding, setDeciding] = useState<{ app: PartnerApplication; status: 'accepted' | 'rejected' } | null>(null);
  const [decisionMsg, setDecisionMsg] = useState('');
  const [notifyApplicant, setNotifyApplicant] = useState(true);

  const openDecision = (app: PartnerApplication, status: 'accepted' | 'rejected') => {
    setDecisionMsg('');
    setNotifyApplicant(true);
    setDeciding({ app, status });
  };

  const load = useCallback(async () => {
    try {
      const res = await api.list('partner_applications', { orderBy: 'created_at:desc' });
      setItems((res?.items ?? []) as PartnerApplication[]);
    } catch (err) {
      console.error('[partner_applications] load failed', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Ouvre l'historique si la demande ciblée par une notification a déjà été traitée.
  useEffect(() => {
    if (!focusId) return;
    const target = items.find((a) => a.id === focusId);
    if (target && (target.status || 'pending') !== 'pending') setShowProcessed(true);
  }, [focusId, items]);

  const pending = useMemo(
    () => items.filter((a) => (a.status || 'pending') === 'pending'),
    [items]
  );
  const visible = showProcessed ? items : pending;

  const setStatus = async (
    app: PartnerApplication,
    status: string,
    opts: { notify?: boolean; message?: string } = {}
  ) => {
    setBusyId(app.id);
    try {
      const payload: Record<string, unknown> = { status };
      if (status === 'accepted' || status === 'rejected') {
        payload.notifyApplicant = opts.notify ?? false;
        if (opts.message?.trim()) payload.decisionMessage = opts.message.trim();
      }
      const res = await api.update('partner_applications', app.id, payload);
      setItems((prev) => prev.map((a) => (a.id === app.id ? { ...a, status } : a)));
      const base =
        status === 'accepted'
          ? 'Demande acceptée.'
          : status === 'rejected'
            ? 'Demande refusée.'
            : 'Demande remise en attente.';
      if ((status === 'accepted' || status === 'rejected') && opts.notify) {
        if (res?.emailSent) toast.success(`${base} Email envoyé à ${app.email}.`);
        else toast.error(`${base} L’email n’a pas pu être envoyé (modèle désactivé ou erreur d’envoi).`);
      } else {
        toast.success(base);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Action impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (app: PartnerApplication) => {
    if (!confirm(`Supprimer la demande de ${app.companyName} ?`)) return;
    setBusyId(app.id);
    try {
      await api.remove('partner_applications', app.id);
      setItems((prev) => prev.filter((a) => a.id !== app.id));
      toast.success('Demande supprimée.');
    } catch (err: any) {
      toast.error(err?.message || 'Suppression impossible.');
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="p-6 border border-aaj-border rounded text-xs text-aaj-gray flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" /> Chargement des demandes de partenariat…
      </div>
    );
  }

  if (items.length === 0) return null;

  return (
    <div className="border border-amber-200 rounded overflow-hidden bg-amber-50/50">
      <div className="bg-amber-100/60 px-5 py-3 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Briefcase size={16} className="text-amber-700" />
          <h3 className="text-[11px] font-black uppercase tracking-widest text-amber-800">
            Demandes de partenariat en attente ({pending.length})
          </h3>
        </div>
        <button
          type="button"
          onClick={() => setShowProcessed((v) => !v)}
          className="text-[10px] font-black uppercase tracking-widest text-amber-800 hover:underline"
        >
          {showProcessed ? 'Masquer les traitées' : `Voir l’historique (${items.length - pending.length})`}
        </button>
      </div>

      {visible.length === 0 ? (
        <p className="p-5 text-[11px] font-bold uppercase tracking-widest text-aaj-gray">
          Aucune demande en attente.
        </p>
      ) : (
        <ul className="divide-y divide-amber-100">
          {visible.map((app) => {
            const status = STATUS_LABELS[app.status || 'pending'] || STATUS_LABELS.pending;
            const busy = busyId === app.id;
            const isPending = (app.status || 'pending') === 'pending';
            return (
              <li key={app.id} data-notif-target={app.id} className="p-5 space-y-3">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-black uppercase tracking-tight text-aaj-dark">
                        {app.companyName}
                      </p>
                      <span
                        className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded border ${status.className}`}
                      >
                        {status.label}
                      </span>
                      <span className="text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded border bg-white text-aaj-royal border-aaj-royal/20">
                        {SPONSORSHIP_LABELS[app.sponsorshipType] || app.sponsorshipType}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                      <span>{app.contactName}</span>
                      <span>{app.activity}</span>
                      <span>{formatDate(app.createdAt)}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                      <a href={`mailto:${app.email}`} className="inline-flex items-center gap-1 text-aaj-royal hover:underline">
                        <Mail size={12} /> {app.email}
                      </a>
                      {app.phone && (
                        <a href={`tel:${app.phone}`} className="inline-flex items-center gap-1 text-aaj-royal hover:underline">
                          <Phone size={12} /> {app.phone}
                        </a>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openDecision(app, 'accepted')}
                          className="inline-flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 size={12} /> Accepter
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openDecision(app, 'rejected')}
                          className="inline-flex items-center gap-1.5 border border-aaj-border bg-white px-3 py-2 rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-red-300 hover:text-red-700 disabled:opacity-50"
                        >
                          <XCircle size={12} /> Refuser
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setStatus(app, 'pending')}
                        className="inline-flex items-center gap-1.5 border border-aaj-border bg-white px-3 py-2 rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-aaj-royal disabled:opacity-50"
                      >
                        <RotateCcw size={12} /> Remettre en attente
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => remove(app)}
                      className="p-2 text-aaj-gray hover:text-red-600 disabled:opacity-50"
                      aria-label="Supprimer la demande"
                      title="Supprimer"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                {app.message && (
                  <p className="text-xs text-slate-700 whitespace-pre-line bg-white border border-amber-100 rounded p-3">
                    {app.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {deciding &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] bg-black/40 flex items-center justify-center p-4"
            onClick={() => busyId === null && setDeciding(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="partner-decision-title"
              className="w-full max-w-lg bg-white rounded shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-aaj-border">
                <h3
                  id="partner-decision-title"
                  className="text-sm font-black uppercase tracking-widest text-aaj-dark"
                >
                  {deciding.status === 'accepted' ? 'Accepter' : 'Refuser'} la demande —{' '}
                  {deciding.app.companyName}
                </h3>
                <button
                  type="button"
                  onClick={() => setDeciding(null)}
                  className="p-1 text-aaj-gray hover:text-aaj-dark"
                  aria-label="Fermer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 space-y-4">
                <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyApplicant}
                    onChange={(e) => setNotifyApplicant(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-aaj-royal focus:ring-aaj-royal"
                  />
                  <span>
                    Envoyer un email à <strong>{deciding.app.contactName}</strong> ({deciding.app.email})
                  </span>
                </label>
                {notifyApplicant && (
                  <div>
                    <label
                      htmlFor="partner-decision-msg"
                      className="block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1.5"
                    >
                      Message personnel (facultatif)
                    </label>
                    <textarea
                      id="partner-decision-msg"
                      value={decisionMsg}
                      onChange={(e) => setDecisionMsg(e.target.value)}
                      rows={4}
                      placeholder={
                        deciding.status === 'accepted'
                          ? 'Ex. : nous vous appellerons la semaine prochaine pour fixer un rendez-vous.'
                          : 'Ex. : nos partenariats 2027 sont déjà complets.'
                      }
                      className="w-full border border-aaj-border rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-aaj-royal/30"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      Ajouté au modèle d’email « Partenariat{' '}
                      {deciding.status === 'accepted' ? 'accepté' : 'refusé'} », modifiable dans
                      Paramètres → Mails de notifications.
                    </p>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 px-5 py-4 border-t border-aaj-border bg-slate-50">
                <button
                  type="button"
                  onClick={() => setDeciding(null)}
                  className="px-4 py-2 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-dark"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={async () => {
                    const { app, status } = deciding;
                    await setStatus(app, status, { notify: notifyApplicant, message: decisionMsg });
                    setDeciding(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50 ${
                    deciding.status === 'accepted'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  {busyId !== null && <Loader2 size={12} className="animate-spin" />}
                  {deciding.status === 'accepted' ? 'Confirmer l’acceptation' : 'Confirmer le refus'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
