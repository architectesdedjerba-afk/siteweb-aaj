/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Emplacements & formats d'une publicité :
 *  - AdPlacementsEditor : activer / retirer chaque emplacement, choisir son
 *    format, le cadrage, la couleur de fond et un visuel dédié ;
 *  - AdContextPreview   : aperçu de chaque format dans son espace réel
 *    (tableau de bord, vitrine, menu latéral), à l'échelle.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ImagePlus, Loader2, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import {
  AD_SLOTS,
  AD_SLOT_BY_ID,
  type AdFit,
  type AdPlacements,
  type AdSlot,
  type PartnerAd,
} from '../../lib/partnerAds';
import { AdBanner, AdCard } from './AdSpace';

const labelCls = 'block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-2';

export const formatWidth = (size: string) => parseInt(size.split('·')[1] || '1200', 10) || 1200;

const BG_SWATCHES = ['#0a192f', '#ffffff', '#f1f5f9', '#000000', '#1d4ed8', '#b45309'];

export const AdPlacementsEditor = ({
  value,
  onChange,
  mainImage,
  uploadingSlot,
  onPickImage,
}: {
  value: AdPlacements;
  onChange: (next: AdPlacements) => void;
  mainImage: string;
  uploadingSlot: AdSlot | null;
  /** Ouvre le recadrage d'un visuel dédié pour cet emplacement. */
  onPickImage: (slot: AdSlot, file: File) => void;
}) => {
  const patch = (slot: AdSlot, p: Partial<AdPlacements[AdSlot]>) =>
    onChange({ ...value, [slot]: { ...value[slot], ...p } });
  const enabledCount = AD_SLOTS.filter((s) => value[s.id].enabled).length;

  return (
    <div className="space-y-3">
      <span className={labelCls}>Emplacements &amp; formats</span>
      {AD_SLOTS.map((slot) => {
        const c = value[slot.id];
        const fmt = slot.formats.find((f) => f.id === c.format) || slot.formats[0];
        const img = c.imageUrl || mainImage;
        return (
          <div
            key={slot.id}
            className={`border rounded bg-white transition-colors ${
              c.enabled ? 'border-aaj-royal/40' : 'border-aaj-border opacity-70'
            }`}
          >
            <div className="flex items-center gap-3 p-4">
              <button
                type="button"
                role="switch"
                aria-checked={c.enabled}
                aria-label={`Diffuser dans : ${slot.label}`}
                disabled={c.enabled && enabledCount === 1}
                title={
                  c.enabled && enabledCount === 1 ? 'Au moins un emplacement est requis' : undefined
                }
                onClick={() => patch(slot.id, { enabled: !c.enabled })}
                className={`w-10 h-5 rounded-full relative transition-all shrink-0 disabled:cursor-not-allowed ${
                  c.enabled ? 'bg-aaj-royal' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${
                    c.enabled ? 'left-6' : 'left-1'
                  }`}
                />
              </button>
              <div className="min-w-0">
                <p className="text-xs font-black uppercase tracking-tight text-aaj-dark">
                  {slot.label}
                </p>
                <p className="text-[10px] text-aaj-gray">{slot.where}</p>
              </div>
              {!c.enabled && (
                <span className="ml-auto text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                  Non diffusée
                </span>
              )}
            </div>

            {c.enabled && (
              <div className="border-t border-aaj-border p-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {slot.formats.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => patch(slot.id, { format: f.id })}
                      aria-pressed={c.format === f.id}
                      className={`text-left border rounded p-2.5 flex gap-2.5 items-center transition-colors ${
                        c.format === f.id
                          ? 'border-aaj-dark bg-aaj-dark text-white'
                          : 'border-aaj-border hover:border-aaj-royal'
                      }`}
                    >
                      {/* Pictogramme du ratio */}
                      <span className="w-8 h-8 flex items-center justify-center shrink-0">
                        <span
                          className={`block border-2 rounded-sm ${
                            c.format === f.id ? 'border-white/80' : 'border-aaj-gray/60'
                          }`}
                          style={
                            f.aspect >= 1
                              ? { width: 28, height: Math.round(28 / f.aspect) }
                              : { height: 28, width: Math.round(28 * f.aspect) }
                          }
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] font-black uppercase tracking-wide leading-tight">
                          {f.label}
                        </span>
                        <span
                          className={`block text-[9px] ${
                            c.format === f.id ? 'text-white/70' : 'text-aaj-gray'
                          }`}
                        >
                          {f.size}
                          {f.showText ? '' : ' · sans texte'}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  {/* Visuel dédié */}
                  <div className="flex items-center gap-3">
                    <div
                      className="relative w-16 border border-aaj-border rounded overflow-hidden shrink-0"
                      style={{ aspectRatio: String(fmt.aspect), backgroundColor: c.bg }}
                    >
                      {img && (
                        <img
                          src={img}
                          alt=""
                          className={`absolute inset-0 w-full h-full ${
                            c.fit === 'contain' ? 'object-contain' : 'object-cover'
                          }`}
                        />
                      )}
                      {uploadingSlot === slot.id && (
                        <span className="absolute inset-0 bg-white/70 flex items-center justify-center">
                          <Loader2 size={14} className="animate-spin text-aaj-royal" />
                        </span>
                      )}
                    </div>
                    <div className="space-y-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:underline">
                        <ImagePlus size={12} />
                        {c.imageUrl ? 'Changer le visuel dédié' : 'Visuel dédié à ce format'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) onPickImage(slot.id, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {c.imageUrl ? (
                        <button
                          type="button"
                          onClick={() => patch(slot.id, { imageUrl: null, imageFileId: null })}
                          className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-aaj-gray hover:text-red-600"
                        >
                          <RotateCcw size={11} /> Reprendre le visuel principal
                        </button>
                      ) : (
                        <p className="text-[9px] text-aaj-gray">
                          Sinon : visuel principal, cadré en {fmt.size.split('·')[0].trim()}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Cadrage */}
                  <div className="flex rounded border border-aaj-border overflow-hidden ml-auto">
                    {(
                      [
                        ['cover', 'Remplir', <Maximize2 key="i" size={11} />],
                        ['contain', 'Image entière', <Minimize2 key="i" size={11} />],
                      ] as Array<[AdFit, string, ReactNode]>
                    ).map(([fit, label, icon]) => (
                      <button
                        key={fit}
                        type="button"
                        onClick={() => patch(slot.id, { fit })}
                        aria-pressed={c.fit === fit}
                        className={`flex items-center gap-1.5 px-3 py-2 text-[9px] font-black uppercase tracking-widest ${
                          c.fit === fit
                            ? 'bg-aaj-dark text-white'
                            : 'text-aaj-gray hover:bg-slate-50'
                        }`}
                      >
                        {icon} {label}
                      </button>
                    ))}
                  </div>
                </div>

                {c.fit === 'contain' && (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray mr-1">
                      Fond
                    </span>
                    {BG_SWATCHES.map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        aria-label={`Fond ${bg}`}
                        onClick={() => patch(slot.id, { bg })}
                        className="w-6 h-6 rounded border border-aaj-border flex items-center justify-center"
                        style={{ backgroundColor: bg }}
                      >
                        {c.bg === bg && (
                          <Check
                            size={12}
                            className={
                              bg === '#ffffff' || bg === '#f1f5f9' ? 'text-aaj-dark' : 'text-white'
                            }
                          />
                        )}
                      </button>
                    ))}
                    <input
                      type="color"
                      value={c.bg}
                      onChange={(e) => patch(slot.id, { bg: e.target.value })}
                      aria-label="Couleur de fond personnalisée"
                      className="w-8 h-6 border border-aaj-border rounded cursor-pointer"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

/** Rend `children` à une largeur réelle puis réduit l'ensemble pour tenir dans le conteneur. */
const ScaledFrame = ({ width, children }: { width: number; children: ReactNode }) => {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const update = () => {
      if (!outer.current || !inner.current) return;
      const s = Math.min(1, outer.current.clientWidth / width);
      setScale(s);
      setHeight(inner.current.offsetHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    if (outer.current) ro.observe(outer.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, [width]);

  return (
    <div ref={outer} className="w-full overflow-hidden" style={{ height }}>
      <div
        ref={inner}
        style={{ width, transform: `scale(${scale})`, transformOrigin: 'top left' }}
        className="pointer-events-none select-none"
      >
        {children}
      </div>
    </div>
  );
};

const Ghost = ({ className = '' }: { className?: string }) => (
  <div className={`bg-slate-100 rounded ${className}`} />
);

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black flex items-center gap-4 mb-4">
    {children} <span className="h-px flex-1 bg-aaj-border" />
  </h3>
);

const ContextFrame = ({ slot, ad }: { slot: AdSlot; ad: PartnerAd }) => {
  if (slot === 'banner') {
    // Colonne principale du tableau de bord (~ 900 px).
    return (
      <ScaledFrame width={900}>
        <div className="bg-white p-6 space-y-6">
          <div className="grid grid-cols-3 gap-4">
            <Ghost className="h-20" />
            <Ghost className="h-20" />
            <Ghost className="h-20" />
          </div>
          <div>
            <SectionTitle>Offres partenaires</SectionTitle>
            <AdBanner ad={ad} />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Ghost className="h-24" />
            <Ghost className="h-24" />
            <Ghost className="h-24" />
          </div>
        </div>
      </ScaledFrame>
    );
  }
  if (slot === 'showcase') {
    const fmt = AD_SLOT_BY_ID.showcase.formats.find(
      (f) => f.id === ad.placements?.showcase?.format
    );
    const ghostAspect = String(fmt?.aspect || 1.6);
    return (
      <ScaledFrame width={900}>
        <div className="bg-white p-6">
          <SectionTitle>Vitrine des partenaires</SectionTitle>
          <div className="grid grid-cols-3 gap-6 items-start">
            <AdCard ad={ad} />
            {[0, 1].map((i) => (
              <div key={i} className="border border-aaj-border rounded overflow-hidden">
                <div className="bg-slate-100" style={{ aspectRatio: ghostAspect }} />
                <div className="p-4 space-y-2">
                  <Ghost className="h-2 w-1/3" />
                  <Ghost className="h-3 w-4/5" />
                  <Ghost className="h-2 w-2/3" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </ScaledFrame>
    );
  }
  // Menu latéral (288 px), affiché à taille réelle.
  return (
    <div className="flex justify-center bg-slate-50 rounded p-4">
      <div className="w-72 bg-white p-4 rounded border border-aaj-border">
        {['Vue d’ensemble', 'Avis commissions', 'Bibliothèque', 'Nos partenaires'].map((l) => (
          <div key={l} className="flex items-center gap-3 px-2 py-2.5">
            <Ghost className="w-4 h-4" />
            <span className="text-[10px] font-black uppercase tracking-[2px] text-aaj-gray/60">
              {l}
            </span>
          </div>
        ))}
        <div className="mt-4 pt-4 border-t border-aaj-border/60">
          <span className="block text-[9px] uppercase tracking-[3px] text-aaj-gray font-black mb-3 px-2">
            Partenaires
          </span>
          <AdCard ad={ad} compact />
        </div>
      </div>
    </div>
  );
};

/** Aperçu de chaque emplacement actif, dans son espace. */
export const AdContextPreview = ({ ad }: { ad: PartnerAd }) => {
  const enabled = AD_SLOTS.filter((s) => ad.placements?.[s.id]?.enabled);
  const [tab, setTab] = useState<AdSlot>(enabled[0]?.id || 'banner');
  useEffect(() => {
    if (enabled.length && !enabled.some((s) => s.id === tab)) setTab(enabled[0].id);
  }, [enabled, tab]);
  const current = enabled.find((s) => s.id === tab) || enabled[0];

  return (
    <div className="space-y-3">
      <span className={labelCls}>Aperçu dans l’espace adhérents</span>
      <div className="flex flex-wrap gap-2" role="tablist">
        {enabled.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={current?.id === s.id}
            onClick={() => setTab(s.id)}
            className={`px-3 py-1.5 rounded text-[9px] font-black uppercase tracking-[2px] border transition-colors ${
              current?.id === s.id
                ? 'bg-aaj-dark text-white border-aaj-dark'
                : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {current && (
        <>
          <div className="border border-aaj-border rounded overflow-hidden bg-white">
            <ContextFrame slot={current.id} ad={ad} />
          </div>
          <p className="text-[10px] text-aaj-gray">
            {current.where} · format{' '}
            {
              (
                current.formats.find((f) => f.id === ad.placements?.[current.id]?.format) ||
                current.formats[0]
              ).label
            }
          </p>
        </>
      )}
    </div>
  );
};
