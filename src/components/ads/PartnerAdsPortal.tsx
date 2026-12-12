/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Portail partenaire : le partenaire (rôle « partner », accès limité) dépose
 * ses visuels cliquables — offres et nouveaux produits — et suit leur
 * validation et leurs clics. Toute modification repasse en validation.
 */

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Gauge,
  ImagePlus,
  Loader2,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  AD_COLLECTION,
  AD_KIND_LABEL,
  AD_STATUS_META,
  AD_UPLOAD_FOLDER,
  adQuotaForTier,
  adSchedule,
  countsTowardQuota,
  formatAdDate,
  adFileIds,
  resolvePlacements,
  AD_SLOT_BY_ID,
  type AdPlacements,
  type AdSlot,
  useAdsList,
  type PartnerAd,
  type PartnerAdKind,
} from '../../lib/partnerAds';
import { PhotoCropperModal } from '../PhotoCropperModal';
import { AdContextPreview, AdPlacementsEditor, formatWidth } from './AdPlacementsEditor';

interface AdForm {
  kind: PartnerAdKind;
  title: string;
  description: string;
  linkUrl: string;
  ctaLabel: string;
  promoCode: string;
  startsAt: string;
  endsAt: string;
  imageUrl: string;
  imageFileId: string;
  placements: AdPlacements;
}

const EMPTY_FORM: AdForm = {
  kind: 'offer',
  title: '',
  description: '',
  linkUrl: '',
  ctaLabel: '',
  promoCode: '',
  startsAt: '',
  endsAt: '',
  imageUrl: '',
  imageFileId: '',
  placements: resolvePlacements({ placements: null }),
};

const CTA_SUGGESTIONS = ['Voir l’offre', 'Découvrir', 'Demander un devis', 'Voir le catalogue'];
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

const inputCls =
  'w-full border border-aaj-border rounded px-4 py-3 text-sm focus:outline-none focus:border-aaj-royal bg-white';
const labelCls = 'block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-2';

export const AdStatusBadge = ({ ad }: { ad: PartnerAd }) => {
  const sched = adSchedule(ad);
  if (sched === 'scheduled' || sched === 'expired') {
    return (
      <span className="text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border bg-sky-50 text-sky-700 border-sky-200">
        {sched === 'scheduled' ? `Programmée · ${formatAdDate(ad.startsAt)}` : 'Expirée'}
      </span>
    );
  }
  const meta = AD_STATUS_META[ad.status] || AD_STATUS_META.pending;
  return (
    <span
      className={`text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border ${meta.className}`}
    >
      {meta.label}
    </span>
  );
};

export const AdEditorForm = ({
  initial,
  onCancel,
  onSaved,
  submitLabel,
  extraPayload,
  partnerName,
  partnerLogo,
}: {
  initial?: PartnerAd | null;
  onCancel: () => void;
  onSaved: (ad: PartnerAd) => void;
  submitLabel: string;
  /** Champs ajoutés au payload (ex. partnerId côté modération). */
  extraPayload?: Record<string, unknown>;
  /** Identité affichée dans l'aperçu (sinon celle enregistrée sur la pub). */
  partnerName?: string | null;
  partnerLogo?: string | null;
}) => {
  const toast = useToast();
  const [form, setForm] = useState<AdForm>(() =>
    initial
      ? {
          kind: initial.kind,
          title: initial.title || '',
          description: initial.description || '',
          linkUrl: initial.linkUrl || '',
          ctaLabel: initial.ctaLabel || '',
          promoCode: initial.promoCode || '',
          startsAt: initial.startsAt || '',
          endsAt: initial.endsAt || '',
          imageUrl: initial.imageUrl || '',
          imageFileId: initial.imageFileId || '',
          placements: resolvePlacements(initial),
        }
      : EMPTY_FORM
  );
  const [cropFile, setCropFile] = useState<File | null>(null);
  /** null = visuel principal ; sinon visuel dédié à un emplacement. */
  const [cropSlot, setCropSlot] = useState<AdSlot | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<AdSlot | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof AdForm>(k: K, v: AdForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const pickFile = (file: File | undefined, slot: AdSlot | null = null) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast.error('Formats acceptés : JPG, PNG ou WebP.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      toast.error('Image trop lourde (15 Mo maximum).');
      return;
    }
    setCropSlot(slot);
    setCropFile(file);
  };

  const cropFormat = cropSlot
    ? AD_SLOT_BY_ID[cropSlot].formats.find((f) => f.id === form.placements[cropSlot].format) ||
      AD_SLOT_BY_ID[cropSlot].formats[0]
    : null;

  const uploadCropped = async (dataUrl: string) => {
    const slot = cropSlot;
    setCropFile(null);
    setUploading(true);
    setUploadingSlot(slot);
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const file = new File([blob], `publicite-${slot || 'principal'}-${Date.now()}.jpg`, {
        type: 'image/jpeg',
      });
      const res = await api.uploadFile(file, AD_UPLOAD_FOLDER);
      setForm((f) =>
        slot
          ? {
              ...f,
              placements: {
                ...f.placements,
                [slot]: { ...f.placements[slot], imageUrl: res.url, imageFileId: res.id },
              },
            }
          : { ...f, imageUrl: res.url, imageFileId: res.id }
      );
    } catch (err: any) {
      toast.error(err?.message || 'Échec de l’envoi du visuel.');
    } finally {
      setUploading(false);
      setUploadingSlot(null);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.imageUrl) {
      toast.error('Ajoutez un visuel.');
      return;
    }
    if (form.linkUrl && !/^https?:\/\//i.test(form.linkUrl)) {
      toast.error('Le lien doit commencer par https://');
      return;
    }
    if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) {
      toast.error('La date de fin précède la date de début.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        title: form.title.trim(),
        description: form.description.trim(),
        linkUrl: form.linkUrl.trim(),
        ctaLabel: form.ctaLabel.trim(),
        promoCode: form.promoCode.trim().toUpperCase(),
        ...(extraPayload || {}),
      };
      const res = initial
        ? await api.update(AD_COLLECTION, initial.id, payload)
        : await api.create(AD_COLLECTION, payload);
      onSaved(res.item as PartnerAd);
    } catch (err: any) {
      toast.error(err?.message || 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const preview: PartnerAd = {
    id: 'preview',
    status: 'pending',
    partnerName: partnerName || initial?.partnerName || 'Votre société',
    partnerLogo: partnerLogo || initial?.partnerLogo,
    ...form,
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 xl:grid-cols-2 gap-8 items-start">
      <div className="space-y-5">
        {/* Visuel */}
        <div>
          <span className={labelCls}>
            Visuel principal · 16:10 (1200 × 750 px){' '}
            <span className="normal-case tracking-normal font-bold">
              — fiche détaillée et emplacements sans visuel dédié
            </span>
          </span>
          <label
            className={`relative flex flex-col items-center justify-center aspect-[16/10] w-full border-2 border-dashed rounded cursor-pointer overflow-hidden transition-colors ${
              form.imageUrl
                ? 'border-aaj-border'
                : 'border-aaj-royal/40 bg-aaj-soft/40 hover:bg-aaj-soft'
            }`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pickFile(e.dataTransfer.files?.[0]);
            }}
          >
            {form.imageUrl ? (
              <>
                <img
                  src={form.imageUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <span className="absolute bottom-2 right-2 bg-aaj-dark/85 text-white text-[10px] font-black uppercase tracking-[2px] px-3 py-1.5 rounded">
                  Changer le visuel
                </span>
              </>
            ) : uploading ? (
              <Loader2 className="animate-spin text-aaj-royal" size={28} />
            ) : (
              <div className="text-center px-6">
                <ImagePlus className="mx-auto text-aaj-royal mb-3" size={32} />
                <p className="text-xs font-black uppercase tracking-[2px] text-aaj-dark">
                  Déposez une photo ou cliquez
                </p>
                <p className="text-[10px] text-aaj-gray mt-1">
                  JPG, PNG ou WebP · recadrage automatique au bon format
                </p>
              </div>
            )}
            {uploading && form.imageUrl && (
              <div className="absolute inset-0 bg-white/70 flex items-center justify-center">
                <Loader2 className="animate-spin text-aaj-royal" size={28} />
              </div>
            )}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={(e) => {
                pickFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {(['offer', 'product'] as PartnerAdKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => set('kind', k)}
              className={`py-3 rounded border text-[10px] font-black uppercase tracking-[2px] transition-colors ${
                form.kind === k
                  ? 'bg-aaj-dark text-white border-aaj-dark'
                  : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
              }`}
            >
              {AD_KIND_LABEL[k]}
            </button>
          ))}
        </div>

        <div>
          <label htmlFor="ad-title" className={labelCls}>
            Titre *
          </label>
          <input
            id="ad-title"
            required
            maxLength={120}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder="Ex. −20 % sur la gamme de carrelage grand format"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="ad-desc" className={labelCls}>
            Description{' '}
            <span className="normal-case tracking-normal font-bold">
              ({form.description.length}/300)
            </span>
          </label>
          <textarea
            id="ad-desc"
            rows={3}
            maxLength={300}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Quelques lignes : conditions, avantages pour les architectes…"
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="ad-link" className={labelCls}>
            Lien de destination (clic sur la publicité)
          </label>
          <input
            id="ad-link"
            type="url"
            value={form.linkUrl}
            onChange={(e) => set('linkUrl', e.target.value)}
            placeholder="https://www.votre-site.tn/offre-aaj"
            className={inputCls}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ad-cta" className={labelCls}>
              Texte du bouton
            </label>
            <input
              id="ad-cta"
              maxLength={40}
              list="ad-cta-suggestions"
              value={form.ctaLabel}
              onChange={(e) => set('ctaLabel', e.target.value)}
              placeholder="Découvrir"
              className={inputCls}
            />
            <datalist id="ad-cta-suggestions">
              {CTA_SUGGESTIONS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label htmlFor="ad-promo" className={labelCls}>
              Code promo adhérents
            </label>
            <input
              id="ad-promo"
              maxLength={40}
              value={form.promoCode}
              onChange={(e) => set('promoCode', e.target.value)}
              placeholder="AAJ2027"
              className={`${inputCls} uppercase`}
            />
          </div>
          <div>
            <label htmlFor="ad-start" className={labelCls}>
              Début de diffusion
            </label>
            <input
              id="ad-start"
              type="date"
              value={form.startsAt}
              onChange={(e) => set('startsAt', e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="ad-end" className={labelCls}>
              Fin de diffusion
            </label>
            <input
              id="ad-end"
              type="date"
              value={form.endsAt}
              min={form.startsAt || undefined}
              onChange={(e) => set('endsAt', e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <AdPlacementsEditor
          value={form.placements}
          onChange={(placements) => set('placements', placements)}
          mainImage={form.imageUrl}
          uploadingSlot={uploadingSlot}
          onPickImage={(slot, file) => pickFile(file, slot)}
        />

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="submit"
            disabled={saving || uploading}
            className="flex-1 bg-aaj-dark text-white py-3.5 rounded text-[10px] font-black uppercase tracking-[3px] hover:bg-aaj-royal transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            {submitLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-6 py-3.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-[3px] text-aaj-gray hover:bg-slate-50"
          >
            Annuler
          </button>
        </div>
      </div>

      {/* Aperçu en direct, emplacement par emplacement */}
      <div className="xl:sticky xl:top-24">
        <AdContextPreview ad={preview} />
      </div>

      <PhotoCropperModal
        file={cropFile}
        onCancel={() => setCropFile(null)}
        onConfirm={uploadCropped}
        aspect={cropFormat ? cropFormat.aspect : 16 / 10}
        outputSize={cropFormat ? formatWidth(cropFormat.size) : 1200}
        quality={0.86}
        cropShape="rect"
        title={
          cropSlot && cropFormat
            ? `Cadrer le visuel · ${AD_SLOT_BY_ID[cropSlot].label} (${cropFormat.size.split('·')[0].trim()})`
            : 'Cadrer votre visuel principal'
        }
      />
    </form>
  );
};

export const PartnerAdsPortal = ({ uid }: { uid: string }) => {
  const toast = useToast();
  const { ads, loading, reload } = useAdsList();
  const [editing, setEditing] = useState<PartnerAd | 'new' | null>(null);
  const [partner, setPartner] = useState<any | null>(null);

  useEffect(() => {
    api
      .list('partners')
      .then((r) => setPartner(r.items.find((p: any) => p.accountUid === uid) || null))
      .catch(() => {});
  }, [uid]);

  const mine = useMemo(() => ads.filter((a) => a.ownerUid === uid), [ads, uid]);
  const stats = useMemo(
    () => ({
      live: mine.filter((a) => adSchedule(a) === 'live').length,
      pending: mine.filter((a) => a.status === 'pending').length,
      clicks: mine.reduce((s, a) => s + (a.clicks || 0), 0),
      used: mine.filter(countsTowardQuota).length,
    }),
    [mine]
  );
  const quota = adQuotaForTier(partner?.level || partner?.category);
  const quotaFull = stats.used >= quota;
  const quotaHint = `Quota atteint (${quota} publicité${quota > 1 ? 's' : ''} active${
    quota > 1 ? 's' : ''
  }) : mettez en pause ou supprimez une publicité.`;

  const setStatus = async (ad: PartnerAd, status: 'paused' | 'pending') => {
    try {
      await api.update(AD_COLLECTION, ad.id, { status });
      toast.success(
        status === 'paused' ? 'Publicité mise en pause.' : 'Publicité renvoyée en validation.'
      );
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Action impossible.');
    }
  };

  const remove = async (ad: PartnerAd) => {
    if (!window.confirm(`Supprimer « ${ad.title} » ?`)) return;
    try {
      await api.remove(AD_COLLECTION, ad.id);
      adFileIds(ad).forEach((id) => api.deleteFile(id).catch(() => {}));
      toast.success('Publicité supprimée.');
      reload();
    } catch (err: any) {
      toast.error(err?.message || 'Suppression impossible.');
    }
  };

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div>
          <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block mb-1">
            Espace partenaire{partner?.level ? ` · ${partner.level}` : ''}
          </span>
          <h2 className="text-2xl font-black uppercase tracking-tighter">
            Mes publicités{partner?.name ? ` — ${partner.name}` : ''}
          </h2>
          <p className="text-xs text-aaj-gray mt-2 max-w-2xl leading-relaxed">
            Vos visuels sont diffusés aux architectes adhérents dans leur espace privé (bannière
            d’accueil, menu latéral et vitrine). Chaque dépôt ou modification est validé par l’AAJ
            avant mise en ligne.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing('new')}
            disabled={quotaFull}
            title={quotaFull ? quotaHint : undefined}
            className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2 shrink-0 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-aaj-dark"
          >
            <Plus size={14} /> Nouvelle publicité
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: `Places utilisées${partner?.level ? ` · ${partner.level}` : ''}`,
            value: `${stats.used} / ${quota}`,
            icon: <Gauge size={18} />,
            tone: quotaFull ? 'text-red-600 bg-red-50' : 'text-aaj-dark bg-slate-100',
          },
          {
            label: 'En ligne',
            value: stats.live,
            icon: <CheckCircle2 size={18} />,
            tone: 'text-emerald-600 bg-emerald-50',
          },
          {
            label: 'En validation',
            value: stats.pending,
            icon: <Clock size={18} />,
            tone: 'text-amber-600 bg-amber-50',
          },
          {
            label: 'Clics adhérents',
            value: stats.clicks,
            icon: <MousePointerClick size={18} />,
            tone: 'text-aaj-royal bg-aaj-soft',
          },
        ].map((s) => (
          <div
            key={s.label}
            className="border border-aaj-border rounded p-5 flex items-center gap-4 bg-white"
          >
            <div className={`w-11 h-11 rounded flex items-center justify-center ${s.tone}`}>
              {s.icon}
            </div>
            <div>
              <p className="text-2xl font-black text-aaj-dark leading-none">{s.value}</p>
              <p className="text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mt-1">
                {s.label}
              </p>
            </div>
          </div>
        ))}
      </div>

      {quotaFull && !editing && (
        <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
          {quotaHint} Les publicités en pause, refusées ou expirées ne comptent pas.
        </p>
      )}

      {editing && (
        <div className="border border-aaj-border rounded p-6 md:p-8 bg-slate-50/50">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-black uppercase tracking-tight">
              {editing === 'new' ? 'Nouvelle publicité' : 'Modifier la publicité'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Fermer"
              className="text-aaj-gray hover:text-aaj-dark"
            >
              <X size={20} />
            </button>
          </div>
          {editing !== 'new' && editing.status === 'approved' && (
            <p className="mb-6 text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
              Cette publicité est en ligne : après modification, elle sera masquée jusqu’à sa
              nouvelle validation.
            </p>
          )}
          <AdEditorForm
            partnerName={partner?.name}
            partnerLogo={partner?.logoUrl}
            initial={editing === 'new' ? null : editing}
            submitLabel={editing === 'new' ? 'Soumettre à validation' : 'Enregistrer et soumettre'}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              toast.success('Publicité envoyée : elle sera visible après validation par l’AAJ.');
              setEditing(null);
              reload();
            }}
          />
        </div>
      )}

      <div className="space-y-4">
        {loading && <Loader2 className="animate-spin text-aaj-royal" size={24} />}
        {!loading && mine.length === 0 && !editing && (
          <div className="border-2 border-dashed border-aaj-border rounded p-12 text-center">
            <ImagePlus className="mx-auto text-aaj-royal mb-4" size={36} />
            <p className="text-sm font-black uppercase tracking-tight text-aaj-dark">
              Aucune publicité pour le moment
            </p>
            <p className="text-xs text-aaj-gray mt-2">
              Présentez une offre ou un nouveau produit aux architectes de Djerba.
            </p>
          </div>
        )}
        {mine.map((ad) => (
          <div
            key={ad.id}
            className="border border-aaj-border rounded bg-white p-4 flex flex-col md:flex-row gap-5 md:items-center"
          >
            <img
              src={ad.imageUrl}
              alt=""
              className="w-full md:w-48 aspect-[16/10] object-cover rounded border border-aaj-border shrink-0"
            />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <AdStatusBadge ad={ad} />
                <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                  {AD_KIND_LABEL[ad.kind]}
                </span>
                {ad.endsAt && (
                  <span className="text-[9px] font-bold uppercase tracking-widest text-aaj-gray">
                    · jusqu’au {formatAdDate(ad.endsAt)}
                  </span>
                )}
              </div>
              <p className="font-black uppercase tracking-tight text-aaj-dark truncate">
                {ad.title}
              </p>
              {ad.status === 'rejected' && ad.reviewNote && (
                <p className="text-[11px] text-red-700 bg-red-50 border border-red-100 rounded px-3 py-2">
                  Motif : {ad.reviewNote}
                </p>
              )}
              <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray flex items-center gap-1.5">
                <MousePointerClick size={12} /> {ad.clicks || 0} clic
                {(ad.clicks || 0) > 1 ? 's' : ''}
              </p>
            </div>
            <div className="flex md:flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditing(ad)}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-border text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:bg-aaj-soft"
              >
                <Pencil size={12} /> Modifier
              </button>
              {ad.status === 'approved' && (
                <button
                  type="button"
                  onClick={() => setStatus(ad, 'paused')}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-border text-[9px] font-black uppercase tracking-widest text-aaj-gray hover:bg-slate-50"
                >
                  <Pause size={12} /> Pause
                </button>
              )}
              {(ad.status === 'paused' || ad.status === 'rejected') && (
                <button
                  type="button"
                  onClick={() => setStatus(ad, 'pending')}
                  disabled={quotaFull}
                  title={quotaFull ? quotaHint : undefined}
                  className="disabled:opacity-40 disabled:cursor-not-allowed flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-aaj-border text-[9px] font-black uppercase tracking-widest text-emerald-700 hover:bg-emerald-50"
                >
                  <Play size={12} /> Relancer
                </button>
              )}
              <button
                type="button"
                onClick={() => remove(ad)}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded border border-red-200 text-[9px] font-black uppercase tracking-widest text-red-600 hover:bg-red-50"
              >
                <Trash2 size={12} /> Supprimer
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
