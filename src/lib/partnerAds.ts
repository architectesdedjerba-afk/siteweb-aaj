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
  /** Emplacements / formats ; null = tous les emplacements, format par défaut. */
  placements?: AdPlacements | null;
  status: PartnerAdStatus;
  ownerUid?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  clicks?: number | null;
  updatedAt?: string | null;
  createdAt?: string | null;
}

// ---------------------------------------------------------------------------
// Emplacements et formats. Miroir : PARTNER_AD_FORMATS (collections.php).
// ---------------------------------------------------------------------------

export type AdSlot = 'banner' | 'showcase' | 'sidebar';
export type AdFit = 'cover' | 'contain';

export interface AdPlacementConfig {
  enabled: boolean;
  format: string;
  fit: AdFit;
  /** Couleur de fond (visible en mode « image entière »). */
  bg: string;
  /** Visuel spécifique à cet emplacement (sinon : visuel principal). */
  imageUrl?: string | null;
  imageFileId?: string | null;
  /** Format « sur mesure » : ratio largeur:hauteur et présence du texte. */
  ratioW?: number;
  ratioH?: number;
  withText?: boolean;
  /** Réglage du visuel : zoom (1 = 100 %) et point de cadrage (0–100 %). */
  zoom?: number;
  posX?: number;
  posY?: number;
  /** Formats avec texte : couleur du panneau, couleur du texte, côté du visuel. */
  panelBg?: string | null;
  textColor?: 'light' | 'dark' | null;
  imageSide?: 'left' | 'right';
  /** Badge « Offre » / « Nouveau produit » sur le visuel. */
  showBadge?: boolean;
}

export type AdPlacements = Record<AdSlot, AdPlacementConfig>;

export interface AdFormatDef {
  id: string;
  label: string;
  /** largeur / hauteur du visuel */
  aspect: number;
  /** Libellé du ratio + taille conseillée */
  size: string;
  /** Titre, description et bouton affichés à côté / sous le visuel */
  showText: boolean;
}

export interface AdSlotDef {
  id: AdSlot;
  label: string;
  where: string;
  formats: AdFormatDef[];
}

export const AD_SLOTS: AdSlotDef[] = [
  {
    id: 'banner',
    label: 'Bannière d’accueil',
    where: 'Vue d’ensemble, en haut du tableau de bord (carrousel)',
    formats: [
      {
        id: 'split',
        label: 'Visuel + texte',
        aspect: 16 / 10,
        size: '16:10 · 1200 × 750',
        showText: true,
      },
      {
        id: 'wide',
        label: 'Bandeau image seule',
        aspect: 3,
        size: '3:1 · 1800 × 600',
        showText: false,
      },
      {
        id: 'cinema',
        label: 'Grande image seule',
        aspect: 16 / 9,
        size: '16:9 · 1600 × 900',
        showText: false,
      },
    ],
  },
  {
    id: 'showcase',
    label: 'Vitrine',
    where: 'Onglet « Nos Partenaires », grille des offres',
    formats: [
      {
        id: 'card',
        label: 'Carte paysage',
        aspect: 16 / 10,
        size: '16:10 · 1200 × 750',
        showText: true,
      },
      {
        id: 'portrait',
        label: 'Carte portrait',
        aspect: 4 / 5,
        size: '4:5 · 960 × 1200',
        showText: true,
      },
      { id: 'square', label: 'Carte carrée', aspect: 1, size: '1:1 · 1080 × 1080', showText: true },
      {
        id: 'image',
        label: 'Affiche image seule',
        aspect: 4 / 5,
        size: '4:5 · 960 × 1200',
        showText: false,
      },
    ],
  },
  {
    id: 'sidebar',
    label: 'Menu latéral',
    where: 'Sous la navigation, sur ordinateur',
    formats: [
      {
        id: 'card',
        label: 'Carte compacte',
        aspect: 16 / 10,
        size: '16:10 · 800 × 500',
        showText: true,
      },
      {
        id: 'square',
        label: 'Carré image seule',
        aspect: 1,
        size: '1:1 · 800 × 800',
        showText: false,
      },
      {
        id: 'tall',
        label: 'Vertical image seule',
        aspect: 2 / 3,
        size: '2:3 · 600 × 900',
        showText: false,
      },
    ],
  },
];

export const AD_SLOT_BY_ID = Object.fromEntries(AD_SLOTS.map((s) => [s.id, s])) as Record<
  AdSlot,
  AdSlotDef
>;

export const DEFAULT_AD_BG = '#0a192f';

export const defaultPlacements = (): AdPlacements => ({
  banner: { enabled: true, format: 'split', fit: 'cover', bg: DEFAULT_AD_BG },
  showcase: { enabled: true, format: 'card', fit: 'cover', bg: DEFAULT_AD_BG },
  sidebar: { enabled: true, format: 'card', fit: 'cover', bg: DEFAULT_AD_BG },
});

/** Configuration complète (valeurs par défaut pour les pubs anciennes). */
export const CUSTOM_FORMAT_ID = 'custom';
export const RATIO_MIN = 0.25;
export const RATIO_MAX = 5;

/** Définition du format retenu (y compris « sur mesure »). */
export const formatDefFor = (slot: AdSlot, c: AdPlacementConfig): AdFormatDef => {
  if (c.format === CUSTOM_FORMAT_ID) {
    const w = c.ratioW || 16;
    const h = c.ratioH || 10;
    const aspect = Math.min(RATIO_MAX, Math.max(RATIO_MIN, w / h));
    return {
      id: CUSTOM_FORMAT_ID,
      label: 'Sur mesure',
      aspect,
      size: `${w}:${h} · 1200 × ${Math.round(1200 / aspect)}`,
      showText: !!c.withText,
    };
  }
  const slotDef = AD_SLOT_BY_ID[slot];
  return slotDef.formats.find((f) => f.id === c.format) || slotDef.formats[0];
};

/** Couleur sombre ? (pour choisir un texte clair). */
export const isDarkColor = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum < 0.55;
};

/** Couleur du panneau de texte par défaut selon l'emplacement. */
export const defaultPanelBg = (slot: AdSlot) => (slot === 'banner' ? DEFAULT_AD_BG : '#ffffff');

export const resolvePlacements = (ad: Pick<PartnerAd, 'placements'>): AdPlacements => {
  const def = defaultPlacements();
  const p = ad.placements;
  if (!p) return def;
  const out = {} as AdPlacements;
  for (const slot of AD_SLOTS) {
    const c = p[slot.id];
    const fmt =
      c?.format === CUSTOM_FORMAT_ID || slot.formats.some((f) => f.id === c?.format)
        ? c!.format
        : slot.formats[0].id;
    out[slot.id] = c ? { ...def[slot.id], ...c, format: fmt } : { ...def[slot.id], enabled: false };
  }
  return out;
};

export interface ResolvedPlacement extends AdPlacementConfig {
  def: AdFormatDef;
  /** Visuel à afficher dans cet emplacement */
  image: string;
}

export const adPlacement = (ad: PartnerAd, slot: AdSlot): ResolvedPlacement | null => {
  const c = resolvePlacements(ad)[slot];
  if (!c.enabled) return null;
  return { ...c, def: formatDefFor(slot, c), image: c.imageUrl || ad.imageUrl };
};

export const adsForSlot = (ads: PartnerAd[], slot: AdSlot) =>
  ads.filter((a) => adPlacement(a, slot) !== null);

/** Fichiers à supprimer avec la publicité (visuel principal + visuels dédiés). */
export const adFileIds = (ad: PartnerAd): string[] => {
  const ids = [ad.imageFileId];
  if (ad.placements) for (const s of AD_SLOTS) ids.push(ad.placements[s.id]?.imageFileId);
  return [...new Set(ids.filter((x): x is string => !!x))];
};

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
