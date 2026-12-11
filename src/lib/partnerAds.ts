/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Espace publicitaire partenaires — types et helpers partagés entre la
 * vitrine adhérents (AdSpace), le portail partenaire et la modération.
 */

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export type PartnerAdKind = 'offer' | 'product';
export type PartnerAdStatus = 'pending' | 'approved' | 'rejected' | 'paused';

export interface PartnerAd {
  id: string;
  partnerId?: string | null;
  partnerName?: string | null;
  partnerLogo?: string | null;
  partnerTier?: string | null;
  kind: PartnerAdKind;
  title: string;
  description?: string | null;
  imageUrl: string;
  imageFileId?: string | null;
  linkUrl?: string | null;
  ctaLabel?: string | null;
  promoCode?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  status: PartnerAdStatus;
  ownerUid?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  clicks?: number | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export const AD_COLLECTION = 'partner_ads';
export const AD_UPLOAD_FOLDER = 'partner_ads';

export const AD_KIND_LABEL: Record<PartnerAdKind, string> = {
  offer: 'Offre',
  product: 'Nouveau produit',
};

export const AD_STATUS_META: Record<PartnerAdStatus, { label: string; className: string }> = {
  pending: { label: 'En validation', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  approved: { label: 'En ligne', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  rejected: { label: 'Refusée', className: 'bg-red-50 text-red-700 border-red-200' },
  paused: { label: 'En pause', className: 'bg-slate-100 text-slate-600 border-slate-200' },
};

/**
 * Nombre maximal de publicités actives (en ligne ou en validation, non
 * expirées) par niveau de partenaire. Miroir de PARTNER_AD_QUOTAS
 * (api/endpoints/collections.php) — le serveur fait foi.
 */
export const AD_QUOTAS: Record<string, number> = { Platine: 3, Or: 2, Argent: 1 };
export const AD_DEFAULT_QUOTA = 1;
export const adQuotaForTier = (tier?: string | null) => AD_QUOTAS[tier || ''] ?? AD_DEFAULT_QUOTA;

/** Occupe une place du quota : en validation, ou approuvée et non expirée. */
export const countsTowardQuota = (ad: PartnerAd) =>
  ad.status === 'pending' || (ad.status === 'approved' && adSchedule(ad) !== 'expired');

const TIER_RANK: Record<string, number> = { Platine: 0, Or: 1, Argent: 2 };

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Statut « effectif » : une pub approuvée peut être programmée ou expirée. */
export const adSchedule = (ad: PartnerAd): 'live' | 'scheduled' | 'expired' | null => {
  if (ad.status !== 'approved') return null;
  const today = todayIso();
  if (ad.startsAt && ad.startsAt > today) return 'scheduled';
  if (ad.endsAt && ad.endsAt < today) return 'expired';
  return 'live';
};

export const isAdLive = (ad: PartnerAd) => adSchedule(ad) === 'live';

/** Platine d'abord, puis Or, Argent ; à niveau égal, la plus récente. */
export const sortAdsForDisplay = (ads: PartnerAd[]) =>
  [...ads].sort((a, b) => {
    const ta = TIER_RANK[a.partnerTier || ''] ?? 9;
    const tb = TIER_RANK[b.partnerTier || ''] ?? 9;
    if (ta !== tb) return ta - tb;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

export const formatAdDate = (iso?: string | null) =>
  iso
    ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '';

/** N'accepte que des liens http(s) — jamais javascript: & co. */
export const safeAdLink = (url?: string | null): string | null => {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
};

/** Un clic compté par publicité et par session de navigation. */
export const trackAdClick = (ad: PartnerAd) => {
  const key = `aaj_ad_click_${ad.id}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    /* sessionStorage indisponible : on compte quand même */
  }
  api.trackAdClick(ad.id).catch(() => {});
};

/**
 * Publicités en ligne pour l'espace adhérents. Le serveur ne renvoie aux
 * adhérents que les pubs approuvées dans leur période ; on refiltre quand
 * même côté client pour les gestionnaires (qui reçoivent tout).
 */
export const useLiveAds = (enabled: boolean) => {
  const [ads, setAds] = useState<PartnerAd[]>([]);
  useEffect(() => {
    if (!enabled) {
      setAds([]);
      return;
    }
    let cancelled = false;
    const load = () =>
      api
        .list(AD_COLLECTION)
        .then((r) => {
          if (!cancelled) setAds(sortAdsForDisplay((r.items as PartnerAd[]).filter(isAdLive)));
        })
        .catch(() => {});
    load();
    const iv = setInterval(load, 5 * 60_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [enabled]);
  return ads;
};

/** Liste brute (portail partenaire = ses pubs ; modération = toutes). */
export const useAdsList = () => {
  const [ads, setAds] = useState<PartnerAd[]>([]);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    try {
      const r = await api.list(AD_COLLECTION);
      setAds(r.items as PartnerAd[]);
    } catch (err) {
      console.error('partner_ads list failed', err);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ads, loading, reload, setAds };
};
