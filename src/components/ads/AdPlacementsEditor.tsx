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
import {
  Check,
  ImagePlus,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AD_SLOTS,
  CUSTOM_FORMAT_ID,
  defaultPanelBg,
  formatDefFor,
  isDarkColor,
  type AdFit,
  type AdPlacementConfig,
  type AdPlacements,
  type AdSlot,
  type PartnerAd,
} from '../../lib/partnerAds';
import { AdBanner, AdCard, placementOrDefault } from './AdSpace';

const labelCls = 'block text-[10px] font-black uppercase tracking-[2px] text-aaj-gray mb-2';

export const formatWidth = (size: string) => parseInt(size.split('·')[1] || '1200', 10) || 1200;

const BG_SWATCHES = ['#0a192f', '#ffffff', '#f1f5f9', '#000000', '#1d4ed8', '#b45309'];

const PANEL_SWATCHES = [
  '#0a192f',
  '#ffffff',
  '#f8fafc',
  '#000000',
  '#1e3a8a',
  '#7c2d12',
  '#065f46',
];
const RATIO_PRESETS: Array<[number, number]> = [
  [21, 9],
  [2, 1],
  [3, 2],
  [4, 3],
  [1, 1],
  [3, 4],
  [9, 16],
];

const chipCls = (on: boolean) =>
  `px-3 py-2 text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5 ${
    on ? 'bg-aaj-dark text-white' : 'text-aaj-gray hover:bg-slate-50'
  }`;

const Segmented = <T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<[T, ReactNode]>;
  onChange: (v: T) => void;
  label: string;
}) => (
  <div
    className="inline-flex flex-wrap max-w-full rounded border border-aaj-border overflow-hidden"
    role="group"
    aria-label={label}
  >
    {options.map(([v, content]) => (
      <button
        key={v}
        type="button"
        aria-pressed={value === v}
        onClick={() => onChange(v)}
        className={chipCls(value === v)}
      >
        {content}
      </button>
    ))}
  </div>
);

const Swatches = ({
  value,
  colors,
  onChange,
  label,
}: {
  value: string;
  colors: string[];
  onChange: (c: string) => void;
  label: string;
}) => (
  <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
    {colors.map((bg) => (
      <button
        key={bg}
        type="button"
        aria-label={`${label} ${bg}`}
        onClick={() => onChange(bg)}
        className="w-6 h-6 rounded border border-aaj-border flex items-center justify-center"
        style={{ backgroundColor: bg }}
      >
        {value === bg && (
          <Check size={12} className={isDarkColor(bg) ? 'text-white' : 'text-aaj-dark'} />
        )}
      </button>
    ))}
    <input
      type="color"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={`${label} personnalisée`}
      className="w-8 h-6 border border-aaj-border rounded cursor-pointer"
    />
  </div>
);

const Slider = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '%',
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) => (
  <label className="flex items-center gap-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
    <span className="w-16 shrink-0">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="flex-1 min-w-0 accent-[#0038a8]"
    />
    <span className="w-10 text-right tabular-nums text-aaj-dark">
      {Math.round(value)}
      {unit}
    </span>
  </label>
);

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-2.5">
    <p className="text-[9px] font-black uppercase tracking-[2px] text-aaj-royal">{title}</p>
    {children}
  </div>
);

/**
 * Visuel ajustable : glisser pour déplacer le point de cadrage (le zoom se
 * règle au curseur). Reflète exactement le rendu final de l'emplacement.
 */
const FramingPad = ({
  img,
  c,
  aspect,
  onChange,
}: {
  img: string;
  c: AdPlacementConfig;
  aspect: number;
  onChange: (p: Partial<AdPlacementConfig>) => void;
}) => {
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const posX = c.posX ?? 50;
  const posY = c.posY ?? 50;
  const zoom = c.zoom ?? 1;
  const pos = `${posX}% ${posY}%`;
  return (
    <div
      className="relative w-full max-w-[260px] border border-aaj-border rounded overflow-hidden cursor-grab active:cursor-grabbing touch-none select-none"
      style={{ aspectRatio: String(aspect), backgroundColor: c.bg }}
      title="Glissez l’image pour choisir la partie visible"
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        drag.current = { x: e.clientX, y: e.clientY, px: posX, py: posY };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        // Glisser l'image vers la droite montre davantage sa partie gauche.
        const dx = ((e.clientX - drag.current.x) / r.width) * 100;
        const dy = ((e.clientY - drag.current.y) / r.height) * 100;
        onChange({
          posX: Math.max(0, Math.min(100, Math.round(drag.current.px - dx))),
          posY: Math.max(0, Math.min(100, Math.round(drag.current.py - dy))),
        });
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      {img && (
        <img
          src={img}
          alt=""
          draggable={false}
          className={`absolute inset-0 w-full h-full pointer-events-none ${
            c.fit === 'contain' ? 'object-contain' : 'object-cover'
          }`}
          style={{
            objectPosition: pos,
            ...(zoom > 1 ? { transform: `scale(${zoom})`, transformOrigin: pos } : {}),
          }}
        />
      )}
      <span className="absolute bottom-1 right-1 flex items-center gap-1 bg-aaj-dark/70 text-white text-[8px] font-black uppercase tracking-widest px-1.5 py-0.5 rounded">
        <Move size={9} /> Glisser
      </span>
    </div>
  );
};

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
  const patch = (slot: AdSlot, p: Partial<AdPlacementConfig>) =>
    onChange({ ...value, [slot]: { ...value[slot], ...p } });
  const enabledCount = AD_SLOTS.filter((s) => value[s.id].enabled).length;

  return (
    <div className="space-y-3">
      <span className={labelCls}>Emplacements &amp; formats</span>
      {AD_SLOTS.map((slot) => {
        const c = value[slot.id];
        const fmt = formatDefFor(slot.id, c);
        const img = c.imageUrl || mainImage;
        const isCustom = c.format === CUSTOM_FORMAT_ID;
        const panelBg = c.panelBg || defaultPanelBg(slot.id);
        const textMode: 'auto' | 'light' | 'dark' = c.textColor || 'auto';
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
              <span className="ml-auto text-[9px] font-black uppercase tracking-widest text-aaj-gray text-right">
                {c.enabled ? `${fmt.label} · ${fmt.size.split('·')[0].trim()}` : 'Non diffusée'}
              </span>
            </div>

            {c.enabled && (
              <div className="border-t border-aaj-border p-4 space-y-5">
                {/* 1. Format */}
                <Group title="Format">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      ...slot.formats,
                      {
                        id: CUSTOM_FORMAT_ID,
                        label: 'Sur mesure',
                        aspect: isCustom ? fmt.aspect : 1.6,
                        size: 'ratio libre',
                        showText: !!c.withText,
                      },
                    ].map((f) => (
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
                        <span className="w-8 h-8 flex items-center justify-center shrink-0">
                          {f.id === CUSTOM_FORMAT_ID ? (
                            <SlidersHorizontal size={18} />
                          ) : (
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
                          )}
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
                            {f.id !== CUSTOM_FORMAT_ID && !f.showText ? ' · sans texte' : ''}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>

                  {isCustom && (
                    <div className="bg-slate-50 border border-aaj-border rounded p-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray mr-1">
                          Ratio
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={c.ratioW ?? 16}
                          onChange={(e) =>
                            patch(slot.id, {
                              ratioW: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                            })
                          }
                          aria-label="Largeur (ratio)"
                          className="w-14 border border-aaj-border rounded px-2 py-1 text-sm text-center"
                        />
                        <span className="font-black text-aaj-gray">:</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={c.ratioH ?? 10}
                          onChange={(e) =>
                            patch(slot.id, {
                              ratioH: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                            })
                          }
                          aria-label="Hauteur (ratio)"
                          className="w-14 border border-aaj-border rounded px-2 py-1 text-sm text-center"
                        />
                        <div className="flex flex-wrap gap-1 ml-1">
                          {RATIO_PRESETS.map(([w, h]) => (
                            <button
                              key={`${w}:${h}`}
                              type="button"
                              onClick={() => patch(slot.id, { ratioW: w, ratioH: h })}
                              className={`px-2 py-1 rounded border text-[9px] font-black ${
                                c.ratioW === w && c.ratioH === h
                                  ? 'bg-aaj-dark text-white border-aaj-dark'
                                  : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
                              }`}
                            >
                              {w}:{h}
                            </button>
                          ))}
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-[10px] font-bold text-aaj-dark cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!c.withText}
                          onChange={(e) => patch(slot.id, { withText: e.target.checked })}
                        />
                        Afficher le titre, la description et le bouton
                        {slot.id === 'banner' ? ' à côté du visuel' : ' sous le visuel'}
                      </label>
                      <p className="text-[9px] text-aaj-gray">
                        Entre 1:4 (très vertical) et 5:1 (très large). Taille conseillée :{' '}
                        {fmt.size.split('·')[1]?.trim()} px.
                      </p>
                    </div>
                  )}
                </Group>

                {/* 2. Visuel & cadrage */}
                <Group title="Visuel & cadrage">
                  <div className="grid grid-cols-1 sm:grid-cols-[180px_minmax(0,1fr)] gap-4 items-start">
                    <div className="space-y-2">
                      <div className="relative">
                        <FramingPad
                          img={img}
                          c={c}
                          aspect={fmt.aspect}
                          onChange={(p) => patch(slot.id, p)}
                        />
                        {uploadingSlot === slot.id && (
                          <span className="absolute inset-0 bg-white/70 flex items-center justify-center">
                            <Loader2 size={16} className="animate-spin text-aaj-royal" />
                          </span>
                        )}
                      </div>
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
                        <p className="text-[9px] text-aaj-gray">Sinon : visuel principal</p>
                      )}
                    </div>
                    <div className="space-y-3 min-w-0">
                      <Segmented<AdFit>
                        label="Cadrage"
                        value={c.fit}
                        onChange={(fit) => patch(slot.id, { fit })}
                        options={[
                          [
                            'cover',
                            <>
                              <Maximize2 size={11} /> Remplir
                            </>,
                          ],
                          [
                            'contain',
                            <>
                              <Minimize2 size={11} /> Image entière
                            </>,
                          ],
                        ]}
                      />
                      <Slider
                        label="Zoom"
                        value={(c.zoom ?? 1) * 100}
                        min={100}
                        max={300}
                        step={5}
                        onChange={(v) => patch(slot.id, { zoom: v / 100 })}
                      />
                      <Slider
                        label="Horizontal"
                        value={c.posX ?? 50}
                        min={0}
                        max={100}
                        onChange={(v) => patch(slot.id, { posX: v })}
                      />
                      <Slider
                        label="Vertical"
                        value={c.posY ?? 50}
                        min={0}
                        max={100}
                        onChange={(v) => patch(slot.id, { posY: v })}
                      />
                      {(c.fit === 'contain' || (c.zoom ?? 1) > 1 || fmt.aspect !== 1.6) && (
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-16 shrink-0 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                            Fond
                          </span>
                          <Swatches
                            label="Fond"
                            value={c.bg}
                            colors={BG_SWATCHES}
                            onChange={(bg) => patch(slot.id, { bg })}
                          />
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-4">
                        <label className="flex items-center gap-2 text-[10px] font-bold text-aaj-dark cursor-pointer">
                          <input
                            type="checkbox"
                            checked={c.showBadge !== false}
                            onChange={(e) => patch(slot.id, { showBadge: e.target.checked })}
                          />
                          Pastille « Offre / Nouveau produit »
                        </label>
                        <button
                          type="button"
                          onClick={() => patch(slot.id, { zoom: 1, posX: 50, posY: 50 })}
                          className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark"
                        >
                          <RotateCcw size={11} /> Recentrer
                        </button>
                      </div>
                    </div>
                  </div>
                </Group>

                {/* 3. Texte */}
                {fmt.showText && (
                  <Group title="Bloc texte">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-16 shrink-0 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        Couleur
                      </span>
                      <Swatches
                        label="Couleur du bloc texte"
                        value={panelBg}
                        colors={PANEL_SWATCHES}
                        onChange={(bg) => patch(slot.id, { panelBg: bg })}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="w-16 shrink-0 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        Texte
                      </span>
                      <Segmented<'auto' | 'light' | 'dark'>
                        label="Couleur du texte"
                        value={textMode}
                        onChange={(m) => patch(slot.id, { textColor: m === 'auto' ? null : m })}
                        options={[
                          ['auto', 'Auto'],
                          ['light', 'Clair'],
                          ['dark', 'Foncé'],
                        ]}
                      />
                      {slot.id === 'banner' && (
                        <Segmented<'left' | 'right'>
                          label="Position du visuel"
                          value={c.imageSide === 'right' ? 'right' : 'left'}
                          onChange={(imageSide) => patch(slot.id, { imageSide })}
                          options={[
                            ['left', 'Visuel à gauche'],
                            ['right', 'Visuel à droite'],
                          ]}
                        />
                      )}
                      {c.panelBg && (
                        <button
                          type="button"
                          onClick={() => patch(slot.id, { panelBg: null, textColor: null })}
                          className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark"
                        >
                          <RotateCcw size={11} /> Couleurs AAJ
                        </button>
                      )}
                    </div>
                  </Group>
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
    const ghostAspect = String(placementOrDefault(ad, 'showcase').def.aspect);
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
            {current.where} · format {placementOrDefault(ad, current.id).def.label} (
            {placementOrDefault(ad, current.id).def.size.split('·')[0].trim()})
          </p>
        </>
      )}
    </div>
  );
};
