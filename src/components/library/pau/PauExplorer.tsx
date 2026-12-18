/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Carte interactive des plans d'aménagement (Bibliothèque).
 * Liste des PAU à afficher, carte Leaflet, légende du zonage et fiche de la
 * zone cliquée (règles d'urbanisme résumées + documents liés à télécharger).
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Download, FileText, Layers, Map as MapIcon, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  PAU_REG_CHAMPS,
  cleanPauAffichage,
  pauApi,
  type PauAffichage,
  type PauCarte,
  type PauZoneProps,
} from '../../../lib/pau';
import { PauMap, type PauBasemap, type PauLegendEntry } from './PauMap';
import { MAP_ERROR_EVENT } from '../../../lib/mapGuard';

export interface PauExplorerHandle {
  /** Affiche et centre une carte (bouton « Voir sur la carte » de la liste). */
  showCarte: (id: string) => void;
}

interface Props {
  docs: any[];
  /** Appelé quand la liste des cartes est chargée (pour lier les documents). */
  onCartes?: (cartes: PauCarte[]) => void;
  /** Onglet visible : recalcule la hauteur pour que la carte tienne dans l'écran. */
  active?: boolean;
}

const LS_KEY = 'aaj_pau_view';
/** Réglages personnels par carte (écrasent ceux de l'admin). */
const LS_CARTES = 'aaj_pau_cartes';

function loadCartePrefs(): Record<string, Partial<PauAffichage>> {
  try {
    const v = JSON.parse(localStorage.getItem(LS_CARTES) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || '{}') as Partial<{
      voirie: boolean;
      textes: boolean;
      image: boolean;
      basemap: PauBasemap;
    }>;
  } catch {
    return {};
  }
}

export const PauExplorer = forwardRef<PauExplorerHandle, Props>(({ docs, onCartes, active = true }, ref) => {
  const prefs = useMemo(loadPrefs, []);
  const [cartes, setCartes] = useState<PauCarte[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [layerError, setLayerError] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ status: number | null; message: string }>).detail;
      setLayerError(
        d?.status === 429
          ? 'Trop de requêtes sur les cartes : réessayez dans une heure.'
          : `Un plan n'a pas pu être chargé${d?.status ? ` (erreur ${d.status})` : ''} : ${d?.message || 'erreur inconnue'}`
      );
    };
    window.addEventListener(MAP_ERROR_EVENT, on);
    return () => window.removeEventListener(MAP_ERROR_EVENT, on);
  }, []);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [cartePrefs, setCartePrefs] = useState(loadCartePrefs);
  const [reglageOuvert, setReglageOuvert] = useState<string | null>(null);
  const [showVoirie, setShowVoirie] = useState(prefs.voirie ?? false);
  const [showTextes, setShowTextes] = useState(prefs.textes ?? false);
  const [showImage, setShowImage] = useState(prefs.image ?? true);
  const [basemap, setBasemap] = useState<PauBasemap>(prefs.basemap ?? 'satellite');
  const [legends, setLegends] = useState<Record<string, PauLegendEntry[]>>({});
  const [selected, setSelected] = useState<{
    carte: PauCarte;
    props: PauZoneProps;
    at: { x: number; y: number };
  } | null>(null);
  const mapBoxRef = useRef<HTMLDivElement>(null);
  // Hauteur de la carte : jusqu'en bas de l'écran (page sans défilement)
  const [mapH, setMapH] = useState(600);
  useLayoutEffect(() => {
    if (!active) return;
    const calc = () => {
      const el = mapBoxRef.current;
      if (!el || !el.offsetParent) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      // Ce qui suit la carte : marge basse du conteneur et pied de page.
      const footer = document.querySelector('body footer') as HTMLElement | null;
      let below = footer?.offsetHeight ?? 0;
      for (let p = el.parentElement; p && p.tagName !== 'MAIN'; p = p.parentElement) {
        below += parseFloat(getComputedStyle(p).paddingBottom) || 0;
      }
      setMapH(Math.max(360, Math.floor(window.innerHeight - top - below)));
    };
    calc();
    window.addEventListener('resize', calc);
    return () => window.removeEventListener('resize', calc);
  }, [active, loading]);

  useEffect(() => {
    let alive = true;
    pauApi
      .list()
      .then((r) => {
        if (!alive) return;
        const list = r.items.filter((c) => c.actif && (c.layers.zones || c.layers.image));
        setCartes(list);
        // Carte vide au chargement : l'utilisateur coche les plans à afficher.
        setVisibleIds([]);
        onCartes?.(r.items);
      })
      .catch((e) => alive && setError(e?.message || 'Chargement impossible'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        LS_KEY,
        JSON.stringify({
          voirie: showVoirie,
          textes: showTextes,
          image: showImage,
          basemap,
        })
      );
      localStorage.setItem(LS_CARTES, JSON.stringify(cartePrefs));
    } catch {
      /* stockage indisponible */
    }
  }, [showVoirie, showTextes, showImage, basemap, cartePrefs]);

  /** Réglages effectifs : défaut de l'admin, puis réglages personnels. */
  const affichage = useMemo(() => {
    const out: Record<string, PauAffichage> = {};
    for (const c of cartes) out[c.id] = cleanPauAffichage(cartePrefs[c.id], cleanPauAffichage(c.affichage));
    return out;
  }, [cartes, cartePrefs]);
  const setReglage = (id: string, k: keyof PauAffichage, v: number) =>
    setCartePrefs((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));
  const resetReglage = (id: string) =>
    setCartePrefs((p) => {
      const n = { ...p };
      delete n[id];
      return n;
    });

  const showCarte = useCallback((id: string) => {
    setVisibleIds((v) => (v.includes(id) ? v : [...v, id]));
    setFocus({ id, nonce: Date.now() });
  }, []);
  useImperativeHandle(ref, () => ({ showCarte }), [showCarte]);

  const onLegend = useCallback((id: string, entries: PauLegendEntry[]) => {
    setLegends((l) => ({ ...l, [id]: entries }));
  }, []);
  const onZoneClick = useCallback(
    (carte: PauCarte, props: PauZoneProps, at: { x: number; y: number }) => {
      setSelected({ carte, props, at });
    },
    []
  );
  const closeZone = useCallback(() => setSelected(null), []);

  useEffect(() => {
    if (!selected) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setSelected(null);
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [selected]);

  const toggleVisible = (id: string) =>
    setVisibleIds((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]));

  const docsById = useMemo(() => {
    const m = new Map<string, any>();
    for (const d of docs) if (!d.archived) m.set(d.id, d);
    return m;
  }, [docs]);

  const legend = useMemo(() => {
    const m = new Map<string, PauLegendEntry>();
    for (const id of visibleIds) for (const e of legends[id] || []) if (!m.has(e.zone)) m.set(e.zone, e);
    return [...m.values()].sort((a, b) => a.zone.localeCompare(b.zone, 'fr', { numeric: true }));
  }, [legends, visibleIds]);

  if (loading) {
    return (
      <div className="h-40 flex items-center justify-center border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray">
        Chargement de la carte des PAU…
      </div>
    );
  }
  if (error || cartes.length === 0) {
    return null;
  }

  const hasVoirie = cartes.some((c) => visibleIds.includes(c.id) && c.layers.voirie);
  const hasTextes = cartes.some((c) => visibleIds.includes(c.id) && c.layers.textes);
  const hasImage = cartes.some((c) => visibleIds.includes(c.id) && c.layers.image);

  return (
    <section aria-labelledby="pau-map-title">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
        <div>
          <h3
            id="pau-map-title"
            className="text-[10px] uppercase font-black tracking-widest text-aaj-royal flex items-center gap-2"
          >
            <MapIcon size={14} /> Carte interactive des plans d&apos;aménagement
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-black uppercase tracking-widest">
          <div className="inline-flex border border-aaj-border rounded overflow-hidden">
            {(['satellite', 'plan'] as PauBasemap[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBasemap(b)}
                className={`px-3 py-1.5 ${basemap === b ? 'bg-aaj-dark text-white' : 'bg-white text-aaj-gray hover:text-aaj-royal'}`}
              >
                {b === 'satellite' ? 'Satellite' : 'Plan'}
              </button>
            ))}
          </div>
          {hasImage && (
            <label className="flex items-center gap-1.5 text-aaj-gray cursor-pointer">
              <input type="checkbox" checked={showImage} onChange={(e) => setShowImage(e.target.checked)} />
              Plans scannés
            </label>
          )}
          {hasVoirie && (
            <label className="flex items-center gap-1.5 text-aaj-gray cursor-pointer" title="Visible à partir du zoom 13">
              <input type="checkbox" checked={showVoirie} onChange={(e) => setShowVoirie(e.target.checked)} />
              Voirie projetée
              <span className="inline-block w-4 border-t-2 border-[#ff9f1a]" />
            </label>
          )}
          {hasTextes && (
            <label className="flex items-center gap-1.5 text-aaj-gray cursor-pointer" title="Visibles à partir du zoom 15">
              <input type="checkbox" checked={showTextes} onChange={(e) => setShowTextes(e.target.checked)} />
              Textes du plan
            </label>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] gap-4">
        <div className="relative" ref={mapBoxRef}>
          {layerError && (
            <div
              role="alert"
              className="absolute top-2 left-14 right-2 z-[1000] flex items-start gap-3 bg-red-50 border border-red-300 text-red-800 text-xs rounded px-3 py-2 shadow"
            >
              <span className="flex-1">{layerError}</span>
              <button type="button" className="font-bold" onClick={() => setLayerError(null)} aria-label="Fermer">
                ×
              </button>
            </div>
          )}
          <PauMap
            cartes={cartes}
            visibleIds={visibleIds}
            focus={focus}
            affichage={affichage}
            showVoirie={showVoirie}
            showTextes={showTextes}
            showImage={showImage}
            basemap={basemap}
            selected={selected ? { carteId: selected.carte.id, zone: selected.props.zone } : null}
            onZoneClick={onZoneClick}
            onMapClick={closeZone}
            onLegend={onLegend}
            className="w-full border border-aaj-border rounded z-0"
            style={{ height: mapH }}
          />
          {legend.length > 0 && (
            <details
              open
              className="absolute left-2 bottom-2 z-[500] bg-white/95 border border-aaj-border rounded shadow-md px-3 py-2 max-h-[45%] overflow-auto max-w-[min(360px,80%)]"
            >
              <summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest text-aaj-dark flex items-center gap-1.5">
                <Layers size={12} /> Zonage
              </summary>
              <div className="mt-2 space-y-0.5">
                {legend.map((e) => (
                  <div key={e.zone} className="flex items-center gap-2 text-[11px] whitespace-nowrap">
                    <span
                      className="shrink-0 w-3 h-2.5 border border-black/30"
                      style={{ background: e.couleur }}
                    />
                    <b className="min-w-[40px]">{e.zone}</b>
                    <span className="text-aaj-gray truncate">{e.libelle}</span>
                  </div>
                ))}
                <div className="flex items-center gap-2 text-[11px] pt-1">
                  <span className="w-3 border-t-2 border-dashed border-[#ff00ff]" />
                  <span className="text-aaj-gray">Périmètre du PAU</span>
                </div>
              </div>
            </details>
          )}
          {selected && (
            <FloatingZone at={selected.at} boxRef={mapBoxRef}>
              <ZonePanel
                key={`${selected.carte.id}:${selected.props.zone}`}
                carte={selected.carte}
                props={selected.props}
                docsById={docsById}
                onClose={closeZone}
              />
            </FloatingZone>
          )}
        </div>

        <aside className="space-y-4 min-w-0 lg:overflow-y-auto lg:pr-1" style={{ maxHeight: mapH }}>
          <p className="text-[11px] text-aaj-gray border border-dashed border-aaj-border rounded p-4">
            Cliquez sur une zone de la carte : une fenêtre affiche le résumé de son règlement (COS,
            CUF, hauteur, retraits…) et les documents officiels.
          </p>

          {cartes.length > 0 && (
            <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
              <span className="text-aaj-gray">
                {visibleIds.length === 0
                  ? 'Cochez les plans à afficher'
                  : `${visibleIds.length} / ${cartes.length} affiché${visibleIds.length > 1 ? 's' : ''}`}
              </span>
              <span className="flex gap-3">
                <button type="button" className="text-aaj-royal hover:underline" onClick={() => setVisibleIds(cartes.map((c) => c.id))}>
                  Tout cocher
                </button>
                <button type="button" className="text-aaj-gray hover:underline disabled:opacity-40" disabled={visibleIds.length === 0} onClick={() => setVisibleIds([])}>
                  Tout décocher
                </button>
              </span>
            </div>
          )}

          <div className="border border-aaj-border rounded divide-y divide-aaj-border">
            {cartes.map((c) => {
              const on = visibleIds.includes(c.id);
              const linked = c.docIds.filter((id) => docsById.has(id)).length;
              const r = affichage[c.id];
              const ouvert = reglageOuvert === c.id;
              return (
                <div key={c.id}>
                <div className="flex items-center gap-2 px-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggleVisible(c.id)}
                    title={on ? 'Masquer sur la carte' : 'Afficher sur la carte'}
                    aria-label={`Afficher ${c.nom}`}
                    className="shrink-0 w-4 h-4 accent-aaj-royal cursor-pointer"
                  />
                  <div className="flex-1 min-w-0">
                    <div className={`text-[11px] font-black uppercase tracking-wider truncate ${on ? '' : 'text-aaj-gray-light'}`}>
                      {c.nom}
                    </div>
                    {(c.reglement?.date || linked > 0) && (
                      <div className="text-[10px] text-aaj-gray truncate">
                        {c.reglement?.date}
                        {c.reglement?.date && linked > 0 ? ' · ' : ''}
                        {linked > 0 ? `${linked} document${linked > 1 ? 's' : ''}` : ''}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReglageOuvert(ouvert ? null : c.id)}
                    title="Opacité et fond blanc"
                    aria-expanded={ouvert}
                    className={`shrink-0 p-1.5 border rounded hover:text-aaj-royal hover:border-aaj-royal ${
                      ouvert ? 'border-aaj-royal text-aaj-royal' : 'border-aaj-border text-aaj-gray'
                    }`}
                  >
                    <SlidersHorizontal size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => showCarte(c.id)}
                    title="Centrer la carte"
                    className="shrink-0 p-1.5 border border-aaj-border rounded text-aaj-gray hover:text-aaj-royal hover:border-aaj-royal"
                  >
                    <Crosshair size={14} />
                  </button>
                </div>
                {ouvert && r && (
                  <div className="px-3 pb-3 pt-1 space-y-2 bg-slate-50/60">
                    {(
                      [
                        ['zones', 'Zones', !!c.layers.zones],
                        ['image', 'Plan scanné', !!c.layers.image],
                        ['fond', 'Fond blanc', true],
                      ] as [keyof PauAffichage, string, boolean][]
                    )
                      .filter(([, , ok]) => ok)
                      .map(([k, label]) => (
                        <label key={k} className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                          <span className="w-24 shrink-0">{label}</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={r[k]}
                            onChange={(e) => {
                              setReglage(c.id, k, parseFloat(e.target.value));
                              if (!on) toggleVisible(c.id);
                            }}
                            className="flex-1 min-w-0 accent-aaj-royal"
                          />
                          <span className="w-9 text-right tabular-nums">{Math.round(r[k] * 100)}%</span>
                        </label>
                      ))}
                    {cartePrefs[c.id] && (
                      <button
                        type="button"
                        onClick={() => resetReglage(c.id)}
                        className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal"
                      >
                        <RotateCcw size={11} /> Réglages par défaut
                      </button>
                    )}
                  </div>
                )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </section>
  );
});
PauExplorer.displayName = 'PauExplorer';

/**
 * Fenêtre flottante posée près du point cliqué, maintenue dans le cadre de
 * la carte (à droite du clic, ou à gauche s'il n'y a pas la place).
 */
const FloatingZone = ({
  at,
  boxRef,
  children,
}: {
  at: { x: number; y: number };
  boxRef: React.RefObject<HTMLDivElement | null>;
  children: React.ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const el = ref.current;
    if (!box || !el) return;
    const W = box.clientWidth;
    const H = box.clientHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = 14;
    let left = at.x + gap;
    if (left + w > W - 8) left = at.x - gap - w;
    left = Math.max(8, Math.min(left, W - w - 8));
    const top = Math.max(8, Math.min(at.y - 40, H - h - 8));
    setPos({ left, top });
  }, [at, boxRef]);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Règlement de la zone"
      className="absolute z-[600] w-[min(360px,calc(100%-16px))] shadow-2xl"
      style={pos ? { left: pos.left, top: pos.top } : { left: 8, top: 8, visibility: 'hidden' }}
      onMouseDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
};

const nl = (t: unknown) =>
  String(t ?? '')
    .split('\n')
    .map((line, i, arr) => (
      <span key={i}>
        {line}
        {i < arr.length - 1 && <br />}
      </span>
    ));

const ZonePanel = ({
  carte,
  props,
  docsById,
  onClose,
}: {
  carte: PauCarte;
  props: PauZoneProps;
  docsById: Map<string, any>;
  onClose: () => void;
}) => {
  const reg = carte.reglement || {};
  const rule = reg.zones?.[props.zone];
  const lib = props.libelle || rule?.nom || '';
  const linked = carte.docIds.map((id) => docsById.get(id)).filter(Boolean);
  const kpi = (label: string, v?: unknown) => (
    <div className="flex-1 min-w-[80px] border border-aaj-border rounded p-2 bg-slate-50">
      <div className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">{label}</div>
      <div className="text-[12px] mt-0.5 leading-snug">{v ? nl(v) : '—'}</div>
    </div>
  );

  return (
    <div className="border border-aaj-border rounded bg-white">
      <div className="flex items-start gap-3 p-4 border-b border-aaj-border">
        <span
          className="shrink-0 mt-1 w-4 h-4 rounded-sm border border-black/30"
          style={{ background: props.couleur }}
        />
        <div className="flex-1 min-w-0">
          <div className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">{carte.nom}</div>
          <div className="text-lg font-black leading-tight">{props.zone}</div>
          {lib && <div className="text-[12px] text-aaj-gray">{lib}</div>}
          {props.surface_m2 ? (
            <div className="text-[10px] text-aaj-gray-light mt-1">
              Îlot ≈ {Number(props.surface_m2).toLocaleString('fr-FR')} m²
            </div>
          ) : null}
        </div>
        <button type="button" onClick={onClose} className="text-aaj-gray hover:text-aaj-dark" aria-label="Fermer">
          <X size={16} />
        </button>
      </div>

      <div className="p-4 space-y-3 max-h-[300px] md:max-h-[420px] overflow-auto">
        {rule ? (
          <>
            <div className="flex flex-wrap gap-2">
              {kpi('COS', rule.cos)}
              {kpi('CUF', rule.cuf)}
              {kpi('Hauteur', rule.hauteur)}
            </div>
            <dl className="text-[12px]">
              {PAU_REG_CHAMPS.filter(([k]) => !['cos', 'cuf', 'hauteur'].includes(k as string) && rule[k]).map(
                ([k, label]) => (
                  <div key={k as string} className="py-2 border-t border-aaj-border">
                    <dt className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">{label}</dt>
                    <dd className="mt-0.5 leading-relaxed">{nl(rule[k])}</dd>
                  </div>
                )
              )}
            </dl>
            {rule.page && (
              <div className="text-[10px] text-aaj-gray">Référence : règlement, page {String(rule.page)}.</div>
            )}
          </>
        ) : (
          <p className="text-[11px] text-aaj-gray">Aucune règle résumée pour cette zone.</p>
        )}

        {reg.communes && reg.communes.length > 0 && (
          <details className="border border-aaj-border rounded px-3 py-2">
            <summary className="cursor-pointer text-[10px] font-black uppercase tracking-widest">
              Dispositions communes
            </summary>
            {reg.communes.map((c, i) => (
              <div key={i} className="mt-2">
                <div className="text-[11px] font-black text-aaj-royal">{c.titre}</div>
                <div className="text-[11px] leading-relaxed text-aaj-gray">{nl(c.texte)}</div>
              </div>
            ))}
          </details>
        )}

        {linked.length > 0 && (
          <div>
            <div className="text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1.5">
              Documents officiels
            </div>
            <div className="space-y-1.5">
              {linked.map((d: any) => (
                <a
                  key={d.id}
                  href={d.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 p-2 border border-aaj-border rounded hover:bg-slate-50 group"
                >
                  <FileText size={14} className="text-aaj-royal shrink-0" />
                  <span className="flex-1 min-w-0 text-[10px] font-bold uppercase tracking-wider truncate">
                    {d.name}
                  </span>
                  <Download size={13} className="text-aaj-gray group-hover:text-aaj-royal shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}

        <p className="text-[10px] text-aaj-gray-light leading-relaxed">
          {reg.avertissement || 'Résumé indicatif : seul le règlement officiel fait foi.'}
          {reg.titre ? (
            <>
              <br />
              {reg.titre}
              {reg.date ? ` — ${reg.date}` : ''}
            </>
          ) : null}
          <br />
          Plan calé sur l&apos;image satellite : précision de quelques mètres.
        </p>
      </div>
    </div>
  );
};
