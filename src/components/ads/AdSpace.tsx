/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Espace publicitaire de l'espace adhérents :
 *  - AdCarousel     : bannière défilante « Offres partenaires » (vue d'ensemble)
 *  - AdSidebarSlot  : encart « Sponsorisé » sous la navigation
 *  - AdShowcase     : vitrine complète (onglet « Nos Partenaires »)
 *  - AdDetailModal  : fiche détaillée (grand visuel, code promo, lien)
 * Chaque publicité choisit ses emplacements et, pour chacun, un format
 * (ratio, texte ou image seule, visuel dédié, cadrage) — voir AD_SLOTS.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Megaphone,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import {
  AD_KIND_LABEL,
  adPlacement,
  adsForSlot,
  defaultPlacements,
  defaultPanelBg,
  isDarkColor,
  AD_SLOT_BY_ID,
  type AdSlot,
  type ResolvedPlacement,
  formatAdDate,
  safeAdLink,
  trackAdClick,
  type PartnerAd,
  type PartnerAdKind,
} from '../../lib/partnerAds';

const SponsoredLabel = ({ dark = false }: { dark?: boolean }) => (
  <span
    className={`inline-flex items-center gap-1 text-[8px] font-black uppercase tracking-[2px] px-1.5 py-0.5 rounded ${
      dark ? 'bg-white/15 text-white' : 'bg-slate-100 text-aaj-gray'
    }`}
  >
    Sponsorisé
  </span>
);

const KindBadge = ({ kind }: { kind: PartnerAdKind }) => (
  <span
    className={`inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-[2px] px-2 py-1 rounded ${
      kind === 'offer' ? 'bg-amber-400 text-aaj-dark' : 'bg-aaj-royal text-white'
    }`}
  >
    {kind === 'offer' ? <Tag size={10} /> : <Sparkles size={10} />}
    {AD_KIND_LABEL[kind]}
  </span>
);

const PartnerIdentity = ({ ad, dark = false }: { ad: PartnerAd; dark?: boolean }) => (
  <div className="flex items-center gap-2 min-w-0">
    {ad.partnerLogo ? (
      <img
        src={ad.partnerLogo}
        alt=""
        className="w-7 h-7 rounded object-contain bg-white border border-aaj-border shrink-0"
      />
    ) : (
      <div className="w-7 h-7 rounded bg-aaj-soft text-aaj-royal flex items-center justify-center text-[11px] font-black shrink-0">
        {(ad.partnerName || '?').slice(0, 1).toUpperCase()}
      </div>
    )}
    <span
      className={`text-[10px] font-black uppercase tracking-[2px] truncate ${
        dark ? 'text-white/80' : 'text-aaj-gray'
      }`}
    >
      {ad.partnerName || 'Partenaire AAJ'}
    </span>
  </div>
);

/** Placement résolu, avec repli sur le format par défaut (aperçus, anciennes pubs). */
export const placementOrDefault = (ad: PartnerAd, slot: AdSlot): ResolvedPlacement => {
  const p = adPlacement(ad, slot);
  if (p) return p;
  const c = defaultPlacements()[slot];
  return { ...c, def: AD_SLOT_BY_ID[slot].formats[0], image: ad.imageUrl };
};

/** Couleurs du panneau de texte (auto : clair sur la bannière, foncé dans les cartes). */
const panelStyle = (p: ResolvedPlacement, slot: AdSlot) => {
  const bg = p.panelBg || defaultPanelBg(slot);
  const light = p.textColor
    ? p.textColor === 'light'
    : !p.panelBg
      ? slot === 'banner'
      : isDarkColor(bg);
  return { bg, light };
};

/** Visuel d'un emplacement : rempli (recadré) ou entier sur fond coloré, avec zoom et cadrage. */
const AdVisual = ({
  p,
  alt,
  hoverZoom = true,
  lazy = false,
}: {
  p: ResolvedPlacement;
  alt: string;
  hoverZoom?: boolean;
  lazy?: boolean;
}) => {
  if (!p.image) {
    return (
      <div className="absolute inset-0 flex items-center justify-center text-aaj-gray text-[10px] font-black uppercase tracking-widest text-center px-2">
        Visuel {p.def.size.split('·')[1]?.trim()}
      </div>
    );
  }
  const zoom = p.zoom && p.zoom > 1 ? p.zoom : 1;
  const pos = `${p.posX ?? 50}% ${p.posY ?? 50}%`;
  return (
    <img
      src={p.image}
      alt={alt}
      loading={lazy ? 'lazy' : undefined}
      style={{
        objectPosition: pos,
        ...(zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: pos } : {}),
      }}
      className={`absolute inset-0 w-full h-full ${
        p.fit === 'contain' ? 'object-contain' : 'object-cover'
      } ${
        hoverZoom && zoom === 1 && p.fit !== 'contain'
          ? 'group-hover:scale-[1.03] transition-transform duration-700'
          : ''
      }`}
    />
  );
};

/** Publicité « image seule » : tout le visuel est cliquable. */
const AdImageOnly = ({
  ad,
  p,
  onOpen,
  compact = false,
}: {
  ad: PartnerAd;
  p: ResolvedPlacement;
  onOpen?: () => void;
  compact?: boolean;
}) => (
  <button
    type="button"
    onClick={onOpen}
    aria-label={ad.title}
    title={ad.title}
    className="group relative block w-full rounded overflow-hidden border border-aaj-border hover:border-aaj-royal hover:shadow-lg transition-all"
    style={{ aspectRatio: String(p.def.aspect), backgroundColor: p.image ? p.bg : '#e2e8f0' }}
  >
    <AdVisual p={p} alt={ad.title} />
    {!compact && p.showBadge !== false && (
      <div className="absolute top-2 left-2">
        <KindBadge kind={ad.kind} />
      </div>
    )}
    {/* Pastille opaque : lisible quel que soit le visuel ou le fond. */}
    <span className="absolute top-2 right-2 text-[8px] font-black uppercase tracking-[2px] px-1.5 py-0.5 rounded bg-aaj-dark/75 text-white">
      Sponsorisé
    </span>
    {!compact && (
      <span className="absolute bottom-3 right-3 inline-flex items-center gap-2 bg-white text-aaj-dark px-3 py-2 rounded text-[9px] font-black uppercase tracking-[2px] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shadow">
        {ad.ctaLabel || 'Découvrir'} <ExternalLink size={11} />
      </span>
    )}
  </button>
);

/** Visuel de bannière (utilisé aussi comme aperçu dans le portail partenaire). */
export const AdBanner = ({ ad, onOpen }: { ad: PartnerAd; onOpen?: () => void }) => {
  const p = placementOrDefault(ad, 'banner');
  if (!p.def.showText) return <AdImageOnly ad={ad} p={p} onOpen={onOpen} />;
  const { bg, light } = panelStyle(p, 'banner');
  const right = p.imageSide === 'right';
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{ backgroundColor: bg }}
      className={`group w-full text-left grid grid-cols-1 ${
        right ? 'md:grid-cols-[1fr_1.5fr]' : 'md:grid-cols-[1.5fr_1fr]'
      } rounded overflow-hidden border border-aaj-border hover:border-aaj-royal transition-colors`}
    >
      {/* La cellule garde au moins le ratio du format et s'étire si le texte est plus haut. */}
      <div
        className={`relative overflow-hidden ${right ? 'md:order-2' : ''}`}
        style={{ backgroundColor: p.image ? p.bg : '#e2e8f0' }}
      >
        <div style={{ aspectRatio: String(p.def.aspect) }} aria-hidden="true" />
        <AdVisual p={p} alt={ad.title} />
        {p.showBadge !== false && (
          <div className="absolute top-3 left-3">
            <KindBadge kind={ad.kind} />
          </div>
        )}
      </div>
      <div
        className={`p-6 md:p-8 flex flex-col justify-between gap-6 ${
          light ? 'text-white' : 'text-aaj-dark'
        }`}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <PartnerIdentity ad={ad} dark={light} />
            <SponsoredLabel dark={light} />
          </div>
          <h3
            className={`text-xl md:text-2xl font-black uppercase tracking-tight leading-tight break-words ${
              light ? '!text-white' : '!text-aaj-dark'
            }`}
          >
            {ad.title || 'Titre de votre publicité'}
          </h3>
          {ad.description && (
            <p
              className={`text-sm leading-relaxed line-clamp-3 ${
                light ? 'text-white/70' : 'text-aaj-gray'
              }`}
            >
              {ad.description}
            </p>
          )}
          {ad.promoCode && (
            <div
              className={`inline-flex items-center gap-2 border border-dashed px-3 py-1.5 rounded text-[11px] font-black tracking-[2px] uppercase ${
                light ? 'border-amber-300/70 text-amber-300' : 'border-amber-500 text-amber-700'
              }`}
            >
              <Tag size={12} /> Code : {ad.promoCode}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded text-[10px] font-black uppercase tracking-[2px] group-hover:bg-aaj-royal group-hover:text-white transition-colors ${
              light ? 'bg-white text-aaj-dark' : 'bg-aaj-dark text-white'
            }`}
          >
            {ad.ctaLabel || 'Découvrir'} <ExternalLink size={12} />
          </span>
          {ad.endsAt && (
            <span
              className={`text-[9px] font-bold uppercase tracking-widest ${
                light ? 'text-white/50' : 'text-aaj-gray'
              }`}
            >
              Jusqu&apos;au {formatAdDate(ad.endsAt)}
            </span>
          )}
        </div>
      </div>
    </button>
  );
};

/** Carte de la vitrine (slot « showcase ») ou de l'encart latéral (compact, slot « sidebar »). */
export const AdCard = ({
  ad,
  onOpen,
  compact = false,
}: {
  ad: PartnerAd;
  onOpen?: () => void;
  compact?: boolean;
}) => {
  const slot: AdSlot = compact ? 'sidebar' : 'showcase';
  const p = placementOrDefault(ad, slot);
  if (!p.def.showText) return <AdImageOnly ad={ad} p={p} onOpen={onOpen} compact={compact} />;
  const { bg, light } = panelStyle(p, slot);
  return (
    <button
      type="button"
      onClick={onOpen}
      style={{ backgroundColor: bg }}
      className="group w-full text-left rounded overflow-hidden border border-aaj-border hover:border-aaj-royal hover:shadow-lg transition-all"
    >
      <div
        className="relative overflow-hidden"
        style={{ aspectRatio: String(p.def.aspect), backgroundColor: p.image ? p.bg : '#f1f5f9' }}
      >
        <AdVisual p={p} alt={ad.title} lazy />
        {p.showBadge !== false && (
          <div className="absolute top-2 left-2">
            <KindBadge kind={ad.kind} />
          </div>
        )}
        {ad.promoCode && !compact && (
          <span className="absolute bottom-2 right-2 bg-aaj-dark/85 text-amber-300 text-[9px] font-black uppercase tracking-[2px] px-2 py-1 rounded">
            Code promo
          </span>
        )}
      </div>
      <div className={compact ? 'p-3 space-y-1.5' : 'p-4 space-y-2'}>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-[9px] font-black uppercase tracking-[2px] truncate ${
              light ? 'text-white/80' : 'text-aaj-royal'
            }`}
          >
            {ad.partnerName || 'Partenaire AAJ'}
          </span>
          {compact && <SponsoredLabel dark={light} />}
        </div>
        <p
          className={`font-black uppercase tracking-tight leading-snug ${
            light ? 'text-white' : 'text-aaj-dark'
          } ${compact ? 'text-[11px] line-clamp-2' : 'text-sm line-clamp-2'}`}
        >
          {ad.title}
        </p>
        {!compact && ad.description && (
          <p className={`text-xs line-clamp-2 ${light ? 'text-white/70' : 'text-aaj-gray'}`}>
            {ad.description}
          </p>
        )}
        {!compact && (
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-[2px] group-hover:underline ${
              light ? 'text-white' : 'text-aaj-royal'
            }`}
          >
            {ad.ctaLabel || 'Découvrir'} →
          </span>
        )}
      </div>
    </button>
  );
};

export const AdDetailModal = ({ ad, onClose }: { ad: PartnerAd | null; onClose: () => void }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!ad) return;
    setCopied(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ad, onClose]);

  if (typeof document === 'undefined') return null;
  const link = ad ? safeAdLink(ad.linkUrl) : null;

  return createPortal(
    <AnimatePresence>
      {ad && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={ad.title}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            className="relative bg-white w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded shadow-2xl"
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded bg-white/90 text-aaj-dark flex items-center justify-center hover:bg-white shadow"
            >
              <X size={18} />
            </button>
            <div className="relative aspect-[16/10] bg-slate-100">
              <img
                src={ad.imageUrl}
                alt={ad.title}
                className="absolute inset-0 w-full h-full object-cover"
              />
              <div className="absolute top-3 left-3">
                <KindBadge kind={ad.kind} />
              </div>
            </div>
            <div className="p-6 md:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <PartnerIdentity ad={ad} />
                <SponsoredLabel />
              </div>
              <h3 className="text-2xl font-black uppercase tracking-tight text-aaj-dark leading-tight">
                {ad.title}
              </h3>
              {ad.description && (
                <p className="text-sm text-aaj-gray leading-relaxed whitespace-pre-line">
                  {ad.description}
                </p>
              )}
              {(ad.startsAt || ad.endsAt) && (
                <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                  {ad.startsAt && `Du ${formatAdDate(ad.startsAt)} `}
                  {ad.endsAt && `jusqu'au ${formatAdDate(ad.endsAt)}`}
                </p>
              )}
              <div className="flex flex-col sm:flex-row gap-3">
                {ad.promoCode && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(ad.promoCode || '').then(
                        () => setCopied(true),
                        () => {}
                      );
                    }}
                    className="flex-1 flex items-center justify-center gap-2 border-2 border-dashed border-amber-400 bg-amber-50 text-amber-800 px-4 py-3 rounded text-xs font-black uppercase tracking-[2px]"
                  >
                    <Copy size={14} /> {copied ? 'Code copié !' : `Code adhérent : ${ad.promoCode}`}
                  </button>
                )}
                {link && (
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer sponsored"
                    className="flex-1 flex items-center justify-center gap-2 bg-aaj-dark text-white px-4 py-3 rounded text-xs font-black uppercase tracking-[2px] hover:bg-aaj-royal transition-colors"
                  >
                    {ad.ctaLabel || 'Découvrir'} <ExternalLink size={14} />
                  </a>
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

/** Ouvre la fiche + compte le clic. */
const useAdOpener = () => {
  const [selected, setSelected] = useState<PartnerAd | null>(null);
  const open = (ad: PartnerAd) => {
    trackAdClick(ad);
    setSelected(ad);
  };
  return { selected, open, close: () => setSelected(null) };
};

export const AdCarousel = ({
  ads: allAds,
  onSeeAll,
}: {
  ads: PartnerAd[];
  onSeeAll?: () => void;
}) => {
  const ads = adsForSlot(allAds, 'banner');
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const { selected, open, close } = useAdOpener();
  const count = ads.length;

  useEffect(() => {
    if (index >= count) setIndex(0);
  }, [count, index]);

  useEffect(() => {
    if (count < 2 || paused || selected) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    const iv = setInterval(() => setIndex((i) => (i + 1) % count), 7000);
    return () => clearInterval(iv);
  }, [count, paused, selected]);

  if (count === 0) return null;
  const ad = ads[Math.min(index, count - 1)];
  const split = placementOrDefault(ad, 'banner').def.showText;

  return (
    <section
      aria-roledescription="carrousel"
      aria-label="Offres de nos partenaires"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black flex items-center gap-4 flex-1">
          <Megaphone size={14} /> Offres partenaires <span className="h-px flex-1 bg-aaj-border" />
        </h3>
        {onSeeAll && (
          <button
            type="button"
            onClick={onSeeAll}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-royal ml-4 hover:underline"
          >
            Toute la vitrine ({adsForSlot(allAds, 'showcase').length || count})
          </button>
        )}
      </div>
      <div className="relative">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={ad.id}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.35 }}
          >
            <AdBanner ad={ad} onOpen={() => open(ad)} />
          </motion.div>
        </AnimatePresence>
        {count > 1 && (
          <>
            <button
              type="button"
              aria-label="Publicité précédente"
              onClick={() => setIndex((i) => (i - 1 + count) % count)}
              className={`absolute left-2 ${split ? 'top-[25%] md:top-1/2' : 'top-1/2'} -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-aaj-dark shadow flex items-center justify-center hover:bg-white`}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              aria-label="Publicité suivante"
              onClick={() => setIndex((i) => (i + 1) % count)}
              className={`absolute right-2 ${
                split ? 'md:right-auto md:left-[calc(60%-2.75rem)] top-[25%] md:top-1/2' : 'top-1/2'
              } -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 text-aaj-dark shadow flex items-center justify-center hover:bg-white`}
            >
              <ChevronRight size={18} />
            </button>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="flex justify-center gap-2 mt-4">
          {ads.map((a, i) => (
            <button
              key={a.id}
              type="button"
              aria-label={`Afficher la publicité ${i + 1}`}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              className={`h-1.5 rounded-full transition-all ${
                i === index ? 'w-8 bg-aaj-royal' : 'w-3 bg-aaj-border hover:bg-aaj-gray-light'
              }`}
            />
          ))}
        </div>
      )}
      <AdDetailModal ad={selected} onClose={close} />
    </section>
  );
};

export const AdSidebarSlot = ({ ads: allAds }: { ads: PartnerAd[] }) => {
  const ads = adsForSlot(allAds, 'sidebar');
  const [index, setIndex] = useState(0);
  const { selected, open, close } = useAdOpener();
  const count = ads.length;

  useEffect(() => {
    if (count < 2) return;
    // Décalé par rapport au carrousel pour ne pas afficher la même pub.
    setIndex(1 % count);
    const iv = setInterval(() => setIndex((i) => (i + 1) % count), 11000);
    return () => clearInterval(iv);
  }, [count]);

  if (count === 0) return null;
  const ad = ads[index % count];
  return (
    <div className="hidden lg:block mt-6 pt-6 border-t border-aaj-border/60">
      <span className="block text-[9px] uppercase tracking-[3px] text-aaj-gray font-black mb-3 px-2">
        Partenaires
      </span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={ad.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4 }}
        >
          <AdCard ad={ad} compact onOpen={() => open(ad)} />
        </motion.div>
      </AnimatePresence>
      <AdDetailModal ad={selected} onClose={close} />
    </div>
  );
};

export const AdShowcase = ({ ads: allAds }: { ads: PartnerAd[] }) => {
  const ads = adsForSlot(allAds, 'showcase');
  const [filter, setFilter] = useState<'all' | PartnerAdKind>('all');
  const { selected, open, close } = useAdOpener();
  if (ads.length === 0) return null;
  const visible = filter === 'all' ? ads : ads.filter((a) => a.kind === filter);
  const filters: Array<{ id: 'all' | PartnerAdKind; label: string }> = [
    { id: 'all', label: 'Tout' },
    { id: 'offer', label: 'Offres' },
    { id: 'product', label: 'Nouveaux produits' },
  ];
  return (
    <section className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black flex items-center gap-3">
          <Megaphone size={14} /> Vitrine des partenaires
        </h3>
        <div className="flex gap-2">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-3 py-1.5 rounded text-[10px] font-black uppercase tracking-[2px] border transition-colors ${
                filter === f.id
                  ? 'bg-aaj-dark text-white border-aaj-dark'
                  : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6 items-start">
        {visible.map((ad) => (
          <AdCard key={ad.id} ad={ad} onOpen={() => open(ad)} />
        ))}
      </div>
      {visible.length === 0 && (
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest italic">
          Aucune publicité dans cette catégorie.
        </p>
      )}
      <AdDetailModal ad={selected} onClose={close} />
    </section>
  );
};
