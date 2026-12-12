/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Modération de l'espace publicitaire (permission ads_manage) :
 *  - file de validation des visuels déposés par les partenaires ;
 *  - création des accès partenaires (compte au rôle « partner », limité au
 *    dépôt de publicités) et liaison à la fiche partenaire.
 */

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Check,
  KeyRound,
  Link2Off,
  Loader2,
  MousePointerClick,
  Pause,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  AD_COLLECTION,
  AD_KIND_LABEL,
  adQuotaForTier,
  adSchedule,
  formatAdDate,
  adFileIds,
  adPlacement,
  AD_SLOTS,
  safeAdLink,
  useAdsList,
  type PartnerAd,
  type PartnerAdStatus,
} from '../../lib/partnerAds';
import { AdDetailModal } from './AdSpace';
import { AdEditorForm, AdStatusBadge } from './PartnerAdsPortal';

type Filter = PartnerAdStatus | 'all';

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'pending', label: 'À valider' },
  { id: 'approved', label: 'Publiées' },
  { id: 'paused', label: 'En pause' },
  { id: 'rejected', label: 'Refusées' },
  { id: 'all', label: 'Toutes' },
];

const inputCls =
  'w-full border border-aaj-border rounded px-4 py-3 text-sm focus:outline-none focus:border-aaj-royal bg-white';

const PartnerAccessPanel = ({ canCreateAccounts }: { canCreateAccounts: boolean }) => {
  const toast = useToast();
  const [partners, setPartners] = useState<any[]>([]);
  const [openFor, setOpenFor] = useState<any | null>(null);
  const [form, setForm] = useState({ email: '', contact: '' });
  const [busy, setBusy] = useState(false);

  const load = () =>
    api
      .list('partners')
      .then((r) => setPartners(r.items))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const createAccess = async (e: FormEvent) => {
    e.preventDefault();
    if (!openFor) return;
    setBusy(true);
    try {
      const res = await api.createAccount({
        email: form.email.trim(),
        displayName: form.contact.trim() || openFor.name,
        role: 'partner',
        status: 'active',
      });
      await api.update('partners', openFor.id, { accountUid: res.user.uid || res.user.id });
      toast.success(
        res.emailSent
          ? `Accès créé : identifiants envoyés à ${form.email}.`
          : `Accès créé. E-mail non envoyé — mot de passe temporaire : ${res.tempPassword ?? '(voir admin)'}`
      );
      setOpenFor(null);
      setForm({ email: '', contact: '' });
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Création de l’accès impossible.');
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (p: any) => {
    if (
      !window.confirm(
        `Retirer l’accès publicitaire de « ${p.name} » ? (Le compte reste à désactiver dans Gérer Adhésions.)`
      )
    )
      return;
    try {
      await api.update('partners', p.id, { accountUid: null });
      load();
    } catch (err: any) {
      toast.error(err?.message || 'Action impossible.');
    }
  };

  return (
    <div className="border border-aaj-border rounded bg-white">
      <div className="p-6 border-b border-aaj-border flex items-center gap-3">
        <KeyRound size={18} className="text-aaj-royal" />
        <div>
          <h3 className="text-sm font-black uppercase tracking-tight">Accès partenaires</h3>
          <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-0.5">
            Compte limité au dépôt de publicités — aucun accès aux contenus adhérents
          </p>
        </div>
      </div>
      <ul className="divide-y divide-aaj-border">
        {partners.map((p) => (
          <li key={p.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="font-black uppercase tracking-tight text-sm truncate">{p.name}</p>
              <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                {p.level || 'Sans niveau'} · {adQuotaForTier(p.level)} pub(s) active(s) max
              </p>
            </div>
            {p.accountUid ? (
              <div className="flex items-center gap-3">
                <span className="text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border bg-emerald-50 text-emerald-700 border-emerald-200">
                  Accès actif
                </span>
                <button
                  type="button"
                  onClick={() => unlink(p)}
                  className="text-[9px] font-black uppercase tracking-widest text-red-600 hover:underline flex items-center gap-1"
                >
                  <Link2Off size={12} /> Retirer
                </button>
              </div>
            ) : canCreateAccounts ? (
              <button
                type="button"
                onClick={() => {
                  setOpenFor(p);
                  setForm({ email: '', contact: '' });
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded border border-aaj-royal/30 text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:bg-aaj-royal hover:text-white transition-colors"
              >
                <UserPlus size={12} /> Créer un accès
              </button>
            ) : (
              <span className="text-[9px] font-bold uppercase tracking-widest text-aaj-gray">
                Sans accès (création réservée au super-admin)
              </span>
            )}
          </li>
        ))}
        {partners.length === 0 && (
          <li className="px-6 py-6 text-[10px] font-bold uppercase tracking-widest text-aaj-gray italic">
            Aucune fiche partenaire — créez-en une dans « Gérer Partenaires ».
          </li>
        )}
      </ul>
      {openFor && (
        <form
          onSubmit={createAccess}
          className="p-6 border-t border-aaj-border bg-slate-50 space-y-4"
        >
          <p className="text-xs font-black uppercase tracking-tight">
            Nouvel accès pour « {openFor.name} »
          </p>
          <input
            required
            type="email"
            placeholder="E-mail du contact partenaire"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            className={inputCls}
          />
          <input
            placeholder="Nom du contact (optionnel)"
            value={form.contact}
            onChange={(e) => setForm((f) => ({ ...f, contact: e.target.value }))}
            className={inputCls}
          />
          <p className="text-[10px] text-aaj-gray">
            Un mot de passe temporaire est envoyé par e-mail. Le partenaire ne verra que l’onglet «
            Mes publicités » et son profil.
          </p>
          <div className="flex gap-3">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 bg-aaj-dark text-white py-3 rounded text-[10px] font-black uppercase tracking-[3px] hover:bg-aaj-royal disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />} Créer
              l’accès
            </button>
            <button
              type="button"
              onClick={() => setOpenFor(null)}
              className="px-5 py-3 rounded border border-aaj-border text-[10px] font-black uppercase tracking-[3px] text-aaj-gray"
            >
              Annuler
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export const AdsAdmin = ({ canCreateAccounts }: { canCreateAccounts: boolean }) => {
  const toast = useToast();
  const { ads, loading, reload } = useAdsList();
  const [filter, setFilter] = useState<Filter>('pending');
  const [preview, setPreview] = useState<PartnerAd | null>(null);
  const [rejecting, setRejecting] = useState<PartnerAd | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingAd, setEditingAd] = useState<PartnerAd | null>(null);
  const [newAdPartnerId, setNewAdPartnerId] = useState('');
  const [partners, setPartners] = useState<any[]>([]);

  useEffect(() => {
    api
      .list('partners')
      .then((r) => setPartners(r.items))
      .catch(() => {});
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: ads.length };
    for (const a of ads) c[a.status] = (c[a.status] || 0) + 1;
    return c;
  }, [ads]);
  const visible = filter === 'all' ? ads : ads.filter((a) => a.status === filter);

  const setStatus = async (ad: PartnerAd, status: PartnerAdStatus, reviewNote?: string) => {
    try {
      await api.update(AD_COLLECTION, ad.id, {
        status,
        ...(reviewNote !== undefined ? { reviewNote } : {}),
      });
      toast.success(
        status === 'approved'
          ? 'Publicité publiée.'
          : status === 'rejected'
            ? 'Publicité refusée.'
            : 'Statut mis à jour.'
      );
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Action impossible.');
    }
  };

  const remove = async (ad: PartnerAd) => {
    if (!window.confirm(`Supprimer définitivement « ${ad.title} » ?`)) return;
    try {
      await api.remove(AD_COLLECTION, ad.id);
      adFileIds(ad).forEach((id) => api.deleteFile(id).catch(() => {}));
      if (editingAd?.id === ad.id) setEditingAd(null);
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Suppression impossible.');
    }
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tighter">Publicités partenaires</h2>
          <p className="text-xs text-aaj-gray mt-2 max-w-2xl">
            Validez les visuels déposés par les partenaires avant leur diffusion dans l’espace
            adhérents. Ordre d’affichage : Platine, Or, Argent, puis les plus récentes.
          </p>
        </div>
        {!creating && !editingAd && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2 shrink-0"
          >
            <Plus size={14} /> Publier pour un partenaire
          </button>
        )}
      </div>

      {creating && (
        <div className="border border-aaj-border rounded p-6 md:p-8 bg-slate-50/50 space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-black uppercase tracking-tight">
              Nouvelle publicité (publiée directement)
            </h3>
            <button
              type="button"
              onClick={() => setCreating(false)}
              aria-label="Fermer"
              className="text-aaj-gray"
            >
              <X size={20} />
            </button>
          </div>
          <select
            value={newAdPartnerId}
            onChange={(e) => setNewAdPartnerId(e.target.value)}
            className={inputCls}
            aria-label="Partenaire"
          >
            <option value="">— Choisir le partenaire —</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.level ? `(${p.level})` : ''}
              </option>
            ))}
          </select>
          <AdEditorForm
            partnerName={partners.find((p) => p.id === newAdPartnerId)?.name}
            partnerLogo={partners.find((p) => p.id === newAdPartnerId)?.logoUrl}
            submitLabel="Publier"
            extraPayload={{ partnerId: newAdPartnerId || undefined }}
            onCancel={() => setCreating(false)}
            onSaved={() => {
              toast.success('Publicité publiée.');
              setCreating(false);
              reload();
            }}
          />
        </div>
      )}

      {editingAd && (
        <div
          id="ad-edit-panel"
          className="border border-aaj-royal/30 rounded p-6 md:p-8 bg-slate-50/50 space-y-6 scroll-mt-24"
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-black uppercase tracking-tight">Modifier la publicité</h3>
              <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray mt-1">
                {editingAd.partnerName || '—'} · <AdStatusBadge ad={editingAd} />
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingAd(null)}
              aria-label="Fermer"
              className="text-aaj-gray"
            >
              <X size={20} />
            </button>
          </div>
          <p className="text-[11px] text-aaj-gray">
            Vos modifications sont appliquées immédiatement, sans repasser en validation ; le statut
            actuel est conservé.
          </p>
          <AdEditorForm
            key={editingAd.id}
            initial={editingAd}
            submitLabel="Enregistrer"
            onCancel={() => setEditingAd(null)}
            onSaved={() => {
              toast.success('Publicité mise à jour.');
              setEditingAd(null);
              reload();
            }}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`px-4 py-2 rounded text-[10px] font-black uppercase tracking-[2px] border transition-colors flex items-center gap-2 ${
              filter === f.id
                ? 'bg-aaj-dark text-white border-aaj-dark'
                : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
            }`}
          >
            {f.label}
            {(counts[f.id] || 0) > 0 && (
              <span
                className={`min-w-5 h-5 px-1 rounded-full flex items-center justify-center text-[9px] ${
                  f.id === 'pending'
                    ? 'bg-red-500 text-white'
                    : filter === f.id
                      ? 'bg-white/20'
                      : 'bg-slate-100'
                }`}
              >
                {counts[f.id]}
              </span>
            )}
          </button>
        ))}
      </div>

      {loading ? (
        <Loader2 className="animate-spin text-aaj-royal" size={24} />
      ) : visible.length === 0 ? (
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest italic">
          Aucune publicité.
        </p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {visible.map((ad) => {
            const link = safeAdLink(ad.linkUrl);
            return (
              <div
                key={ad.id}
                className="border border-aaj-border rounded bg-white overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setPreview(ad)}
                  className="relative aspect-[16/10] bg-slate-100 group"
                >
                  <img
                    src={ad.imageUrl}
                    alt={ad.title}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <span className="absolute inset-0 bg-aaj-dark/0 group-hover:bg-aaj-dark/40 transition-colors flex items-center justify-center text-white text-[10px] font-black uppercase tracking-[3px] opacity-0 group-hover:opacity-100">
                    Aperçu adhérent
                  </span>
                </button>
                <div className="p-5 space-y-3 flex-1 flex flex-col">
                  <div className="flex flex-wrap items-center gap-2">
                    <AdStatusBadge ad={ad} />
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-royal">
                      {ad.partnerName || '—'}
                      {ad.partnerTier ? ` · ${ad.partnerTier}` : ''}
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-widest text-aaj-gray">
                      · {AD_KIND_LABEL[ad.kind]}
                    </span>
                  </div>
                  <p className="font-black uppercase tracking-tight text-aaj-dark">{ad.title}</p>
                  {ad.description && (
                    <p className="text-xs text-aaj-gray line-clamp-3">{ad.description}</p>
                  )}
                  <dl className="text-[10px] text-aaj-gray space-y-1">
                    {link && (
                      <div className="truncate">
                        <dt className="inline font-black uppercase tracking-widest">Lien : </dt>
                        <dd className="inline">
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-aaj-royal hover:underline"
                          >
                            {link}
                          </a>
                        </dd>
                      </div>
                    )}
                    {ad.promoCode && (
                      <div>
                        <dt className="inline font-black uppercase tracking-widest">Code : </dt>
                        <dd className="inline">{ad.promoCode}</dd>
                      </div>
                    )}
                    {(ad.startsAt || ad.endsAt) && (
                      <div>
                        <dt className="inline font-black uppercase tracking-widest">
                          Diffusion :{' '}
                        </dt>
                        <dd className="inline">
                          {ad.startsAt ? formatAdDate(ad.startsAt) : 'dès validation'} →{' '}
                          {ad.endsAt ? formatAdDate(ad.endsAt) : 'sans limite'}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-center gap-1">
                      <MousePointerClick size={11} /> {ad.clicks || 0} clic(s)
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-1.5">
                    {AD_SLOTS.map((slot) => {
                      const p = adPlacement(ad, slot.id);
                      return (
                        <span
                          key={slot.id}
                          className={`text-[9px] font-bold uppercase tracking-wider px-2 py-1 rounded border ${
                            p
                              ? 'border-aaj-royal/30 text-aaj-royal bg-aaj-soft/50'
                              : 'border-aaj-border text-aaj-gray/60 line-through'
                          }`}
                        >
                          {slot.label}
                          {p ? ` · ${p.def.label}` : ''}
                        </span>
                      );
                    })}
                  </div>
                  {ad.status === 'rejected' && ad.reviewNote && (
                    <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded px-3 py-2">
                      Motif : {ad.reviewNote}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-2 mt-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setCreating(false);
                        setEditingAd(ad);
                        requestAnimationFrame(() =>
                          document
                            .getElementById('ad-edit-panel')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        );
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-royal/30 text-aaj-royal text-[9px] font-black uppercase tracking-widest hover:bg-aaj-soft"
                    >
                      <Pencil size={12} /> Modifier
                    </button>
                    {ad.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => setStatus(ad, 'approved', '')}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-emerald-600 text-white text-[9px] font-black uppercase tracking-widest hover:bg-emerald-700"
                      >
                        <Check size={12} /> Valider
                      </button>
                    )}
                    {ad.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => {
                          setRejecting(ad);
                          setRejectNote('');
                        }}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-red-200 text-red-600 text-[9px] font-black uppercase tracking-widest hover:bg-red-50"
                      >
                        <X size={12} /> Refuser
                      </button>
                    )}
                    {ad.status === 'approved' && adSchedule(ad) !== 'expired' && (
                      <button
                        type="button"
                        onClick={() => setStatus(ad, 'paused')}
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-border text-aaj-gray text-[9px] font-black uppercase tracking-widest hover:bg-slate-50"
                      >
                        <Pause size={12} /> Suspendre
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => remove(ad)}
                      aria-label="Supprimer"
                      className="px-3 py-2 rounded border border-aaj-border text-red-500 hover:bg-red-50"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PartnerAccessPanel canCreateAccounts={canCreateAccounts} />

      <AdDetailModal ad={preview} onClose={() => setPreview(null)} />

      {rejecting && (
        <div
          className="fixed inset-0 z-[160] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="absolute inset-0 bg-aaj-dark/70" onClick={() => setRejecting(null)} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setStatus(rejecting, 'rejected', rejectNote.trim());
              setRejecting(null);
            }}
            className="relative bg-white rounded shadow-2xl w-full max-w-md p-6 space-y-4"
          >
            <h3 className="font-black uppercase tracking-tight">Refuser « {rejecting.title} »</h3>
            <textarea
              rows={3}
              maxLength={500}
              value={rejectNote}
              onChange={(e) => setRejectNote(e.target.value)}
              placeholder="Motif communiqué au partenaire (visuel flou, lien cassé, contenu hors sujet…)"
              className={inputCls}
            />
            <div className="flex gap-3">
              <button
                type="submit"
                className="flex-1 bg-red-600 text-white py-3 rounded text-[10px] font-black uppercase tracking-[3px] hover:bg-red-700"
              >
                Refuser
              </button>
              <button
                type="button"
                onClick={() => setRejecting(null)}
                className="px-5 py-3 rounded border border-aaj-border text-[10px] font-black uppercase tracking-[3px] text-aaj-gray"
              >
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
