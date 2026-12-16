/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Carte Leaflet des PAU (plans d'aménagement urbain) de la Bibliothèque.
 *
 * Affiche, pour chaque carte visible : les zones colorées (cliquables), le
 * périmètre en tirets magenta, la voirie projetée et les textes du plan
 * (à partir du zoom 15). Le calage de chaque carte est appliqué à la volée.
 * Comme UnescoMap, la gestion de Leaflet est impérative (pas de react-leaflet).
 */

import { useEffect, useRef, type CSSProperties } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  fetchPauLayer,
  normalizePauZones,
  pauHomog4,
  pauImageFit,
  fetchPauImage,
  pauMapply,
  pauTransform,
  PAU_AFFICHAGE_DEFAUT,
  type PauAffichage,
  type PauImageCfg,
  type PauImageFit,
  type PauCarte,
  type PauZoneProps,
  type PauZones,
} from '../../../lib/pau';
import { protectMapElement, setProtectedImageSrc } from '../../../lib/mapGuard';

export type PauBasemap = 'satellite' | 'plan';

export interface PauLegendEntry {
  zone: string;
  couleur: string;
  libelle: string;
}

interface Props {
  cartes: PauCarte[];
  visibleIds: string[];
  /** Change de valeur pour recentrer la carte sur `focus.id`. */
  focus: { id: string; nonce: number } | null;
  /** Réglages d'affichage par carte (opacité des zones, du plan scanné, fond blanc). */
  affichage: Record<string, PauAffichage>;
  showVoirie: boolean;
  showTextes: boolean;
  /** Plan scanné (cartes qui en ont un) */
  showImage: boolean;
  basemap: PauBasemap;
  selected: { carteId: string; zone: string } | null;
  /** Zone cliquée, avec la position du clic dans le conteneur de la carte (px). */
  onZoneClick: (carte: PauCarte, props: PauZoneProps, at: { x: number; y: number }) => void;
  /** Clic sur la carte hors des zones (ferme la fenêtre de la zone). */
  onMapClick?: () => void;
  onLegend: (carteId: string, entries: PauLegendEntry[]) => void;
  className?: string;
  style?: CSSProperties;
}

const DJERBA_CENTER: L.LatLngExpression = [33.81, 10.88];
const TEXT_MIN_ZOOM = 15;
/** En dessous, la voirie projetée recouvre tout le plan : masquée. */
const VOIRIE_MIN_ZOOM = 13;

interface CarteState {
  key: string;
  zones: PauZones | null;
  zonesLayer: L.GeoJSON | null;
  voirie: L.GeoJSON | null;
  textes: L.GeoJSON | null;
  image: PauImageLayer | null;
  /** Fond blanc sous la carte (périmètre, sinon emprise du plan scanné). */
  fond: L.Polygon | null;
  bounds: L.LatLngBounds | null;
  loading: Promise<void> | null;
}

/** Clé de cache : change si les couches ou le calage changent. */
function carteKey(c: PauCarte): string {
  const l = c.layers;
  return [l.zones?.version, l.voirie?.version, l.textes?.version, l.image?.version, JSON.stringify(c.calage)].join('|');
}

export const PauMap = ({
  cartes,
  visibleIds,
  focus,
  affichage,
  showVoirie,
  showTextes,
  showImage,
  basemap,
  selected,
  onZoneClick,
  onMapClick,
  onLegend,
  className,
  style,
}: Props) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseRef = useRef<{ satellite: L.TileLayer; plan: L.TileLayer } | null>(null);
  const statesRef = useRef<Map<string, CarteState>>(new Map());
  // Valeurs courantes lues par les callbacks Leaflet (évite les closures périmées)
  const live = useRef({ affichage, selected, onZoneClick, onMapClick, onLegend, cartes });
  live.current = { affichage, selected, onZoneClick, onMapClick, onLegend, cartes };
  const reglage = (id: string) => live.current.affichage[id] || PAU_AFFICHAGE_DEFAUT;
  const fondRenderer = useRef<L.Renderer | null>(null);
  const syncRef = useRef<() => void>(() => {});

  // --- Création de la carte -------------------------------------------------
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: DJERBA_CENTER,
      zoom: 11,
      zoomControl: true,
      preferCanvas: true,
    });
    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 20, maxNativeZoom: 19, attribution: 'Tiles &copy; Esri' }
    );
    const plan = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    });
    baseRef.current = { satellite, plan };
    map.on('zoomend', () => syncRef.current());
    map.on('click', () => live.current.onMapClick?.());
    // Fond blanc : sous le plan scanné (mélange « multiply ») et sous les zones.
    const fp = map.createPane('pauFond');
    fp.style.zIndex = '340';
    fp.style.pointerEvents = 'none';
    fondRenderer.current = L.svg({ pane: 'pauFond' });
    mapRef.current = map;
    // Le conteneur peut changer de taille (onglets animés) : recalcul différé.
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);
    const unprotect = protectMapElement(containerRef.current);
    return () => {
      ro.disconnect();
      unprotect();
      map.remove();
      mapRef.current = null;
      statesRef.current.clear();
    };
  }, []);

  // --- Fond de carte --------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    const b = baseRef.current;
    if (!map || !b) return;
    const on = basemap === 'plan' ? b.plan : b.satellite;
    const off = basemap === 'plan' ? b.satellite : b.plan;
    if (map.hasLayer(off)) map.removeLayer(off);
    if (!map.hasLayer(on)) on.addTo(map).bringToBack();
  }, [basemap]);

  // --- Style des zones ------------------------------------------------------
  const zoneStyle = (carteId: string) => (f?: GeoJSON.Feature): L.PathOptions => {
    const p = (f?.properties || {}) as PauZoneProps;
    if (p.zone === 'PERIMETRE') {
      return { color: '#ff00ff', weight: 2.5, dashArray: '8 5', fill: false, interactive: false };
    }
    const sel = live.current.selected;
    const isSel = !!sel && sel.carteId === carteId && sel.zone === p.zone;
    const op = reglage(carteId).zones;
    return {
      color: isSel ? '#0a192f' : p.couleur,
      weight: isSel ? 2.2 : 0.6,
      opacity: isSel ? 1 : op <= 0 ? 0 : Math.min(0.9, op + 0.3),
      fillColor: p.couleur,
      fillOpacity: isSel ? Math.min(0.9, op + 0.25) : op,
    };
  };

  // --- Chargement d'une carte -----------------------------------------------
  const ensureLoaded = (carte: PauCarte): CarteState => {
    const key = carteKey(carte);
    const map = mapRef.current!;
    let st = statesRef.current.get(carte.id);
    if (st && st.key !== key) {
      // Couches ou calage modifiés : on reconstruit.
      [st.zonesLayer, st.voirie, st.textes].forEach((l) => l && (l as L.GeoJSON).getLayers && map.removeLayer(l));
      if (st.image) map.removeLayer(st.image);
      if (st.fond) map.removeLayer(st.fond);
      st = undefined;
    }
    if (st) return st;
    const fresh: CarteState = {
      key,
      zones: null,
      zonesLayer: null,
      voirie: null,
      textes: null,
      image: null,
      fond: null,
      bounds: null,
      loading: null,
    };
    statesRef.current.set(carte.id, fresh);
    const zonesP = fetchPauLayer(carte, 'zones');
    // Plan scanné : calage par points -> calque image déformé
    const imageP = (fetchPauLayer(carte, 'image') || Promise.resolve(null))
      .then(async (cfg: PauImageCfg | null) => {
        const fit = pauImageFit(cfg);
        const blobP = cfg && fit ? fetchPauImage(carte) : null;
        if (!cfg || !fit || !blobP || statesRef.current.get(carte.id) !== fresh) return;
        const blob = await blobP;
        if (statesRef.current.get(carte.id) !== fresh) return;
        fresh.image = new PauImageLayer(blob, cfg.w, cfg.h, fit, reglage(carte.id).image);
      })
      .catch((e) => console.warn('[PAU] plan scanné', carte.id, e));
    const zonesDone = (zonesP || Promise.resolve({ type: 'FeatureCollection', features: [] }))
      .then((raw) => {
        if (statesRef.current.get(carte.id) !== fresh) return;
        const zones = normalizePauZones(raw);
        fresh.zones = zones;
        const T = pauTransform(carte.calage, zones.pivot);
        const c2l = (c: number[]) => {
          const t = T(c[0], c[1]);
          return L.latLng(t[1], t[0]);
        };
        const layer = L.geoJSON(
          { type: 'FeatureCollection', features: zones.features } as unknown as GeoJSON.FeatureCollection,
          {
            style: zoneStyle(carte.id),
            coordsToLatLng: c2l as unknown as (c: [number, number]) => L.LatLng,
            onEachFeature: (f, l) => {
              const p = f.properties as PauZoneProps;
              if (p.zone === 'PERIMETRE') return;
              const rule = carte.reglement?.zones?.[p.zone];
              const lib = p.libelle || rule?.nom || '';
              l.bindTooltip(`<b>${escapeHtml(p.zone)}</b>${lib ? ' · ' + escapeHtml(lib) : ''}`, {
                sticky: true,
                opacity: 0.95,
              });
              l.on('click', (e: L.LeafletMouseEvent) => {
                L.DomEvent.stopPropagation(e);
                live.current.onZoneClick(carte, p, { x: e.containerPoint.x, y: e.containerPoint.y });
              });
            },
          }
        );
        fresh.zonesLayer = layer;
        const b = layer.getBounds();
        fresh.bounds = b.isValid() ? b : null;
        // Légende : une entrée par code de zone
        const seen = new Map<string, PauLegendEntry>();
        for (const f of zones.features) {
          const p = f.properties;
          if (p.zone === 'PERIMETRE' || seen.has(p.zone)) continue;
          seen.set(p.zone, {
            zone: p.zone,
            couleur: p.couleur,
            libelle: p.libelle || carte.reglement?.zones?.[p.zone]?.nom || '',
          });
        }
        live.current.onLegend(
          carte.id,
          [...seen.values()].sort((a, b) => a.zone.localeCompare(b.zone, 'fr', { numeric: true }))
        );
      })
      .catch((e) => console.warn('[PAU] zones', carte.id, e));
    fresh.loading = Promise.all([zonesDone, imageP]).then(() => {
      if (statesRef.current.get(carte.id) !== fresh) return;
      // Fond blanc : périmètre (avec calage), sinon emprise du plan, sinon des zones
      let ring: L.LatLng[] | null = null;
      const perim = fresh.zones?.features.find((f) => f.properties.zone === 'PERIMETRE');
      if (perim && fresh.zones) {
        const T = pauTransform(carte.calage, fresh.zones.pivot);
        ring = perim.geometry.coordinates[0].map((c) => {
          const t = T(c[0], c[1]);
          return L.latLng(t[1], t[0]);
        });
      } else if (fresh.image) {
        ring = fresh.image.getCorners();
      } else if (fresh.bounds) {
        const b = fresh.bounds;
        ring = [b.getSouthWest(), b.getNorthWest(), b.getNorthEast(), b.getSouthEast()];
      }
      if (ring && ring.length >= 3) {
        fresh.fond = L.polygon(ring, {
          pane: 'pauFond',
          renderer: fondRenderer.current || undefined,
          interactive: false,
          stroke: false,
          fillColor: '#ffffff',
          fillOpacity: reglage(carte.id).fond,
        });
      }
      if (fresh.image) {
        // Découpe au périmètre du PAU (avec le calage des zones), comme Cortoba
        const per = fresh.zones?.features.find((f) => f.properties.zone === 'PERIMETRE');
        if (per && fresh.zones) {
          const T = pauTransform(carte.calage, fresh.zones.pivot);
          fresh.image.setClip(per.geometry.coordinates[0].map((c) => T(c[0], c[1])));
        }
        if (!fresh.bounds) fresh.bounds = fresh.image.getBounds();
      }
      syncRef.current();
    });
    return fresh;
  };

  const ensurePart = (carte: PauCarte, st: CarteState, part: 'voirie' | 'textes') => {
    if (st[part] || !st.zones) return;
    const p = fetchPauLayer(carte, part);
    if (!p) return;
    const marker = {} as L.GeoJSON;
    st[part] = marker; // évite les doubles requêtes
    p.then((gj) => {
      if (statesRef.current.get(carte.id) !== st || !st.zones) return;
      const T = pauTransform(carte.calage, st.zones.pivot);
      const c2l = (c: number[]) => {
        const t = T(c[0], c[1]);
        return L.latLng(t[1], t[0]);
      };
      st[part] =
        part === 'textes' && isPointsLayer(gj)
          ? textPointsLayer(gj, c2l)
          : L.geoJSON(gj, {
              interactive: false,
              coordsToLatLng: c2l as unknown as (c: [number, number]) => L.LatLng,
              style:
                part === 'voirie'
                  ? { color: '#ff9f1a', weight: 1.6, opacity: 0.95, fill: false }
                  : { stroke: true, color: '#ffffff', weight: 1.2, opacity: 0.85, fill: true, fillColor: '#111111', fillOpacity: 1 },
            });
      syncRef.current();
    }).catch((e) => {
      st[part] = null;
      console.warn('[PAU]', part, carte.id, e);
    });
  };

  // --- Synchronisation des couches affichées --------------------------------
  const sync = () => {
    const map = mapRef.current;
    if (!map) return;
    const visible = new Set(visibleIds);
    const zoom = map.getZoom();
    for (const carte of cartes) {
      const want = visible.has(carte.id);
      const st = want ? ensureLoaded(carte) : statesRef.current.get(carte.id);
      if (!st) continue;
      const toggle = (l: L.Layer | null, on: boolean) => {
        if (!l || !(l as L.GeoJSON).getLayers) return;
        if (on && !map.hasLayer(l)) l.addTo(map);
        if (!on && map.hasLayer(l)) map.removeLayer(l);
      };
      toggle(st.zonesLayer, want);
      if (st.fond) {
        const on = want && reglage(carte.id).fond > 0;
        if (on && !map.hasLayer(st.fond)) st.fond.addTo(map);
        if (!on && map.hasLayer(st.fond)) map.removeLayer(st.fond);
      }
      if (st.image) {
        const on = want && showImage;
        if (on && !map.hasLayer(st.image)) st.image.addTo(map);
        if (!on && map.hasLayer(st.image)) map.removeLayer(st.image);
      }
      const voirieOn = want && showVoirie && zoom >= VOIRIE_MIN_ZOOM;
      if (voirieOn) ensurePart(carte, st, 'voirie');
      toggle(st.voirie, voirieOn);
      const textesOn = want && showTextes && zoom >= TEXT_MIN_ZOOM;
      if (textesOn) ensurePart(carte, st, 'textes');
      toggle(st.textes, textesOn);
    }
    // Cartes supprimées de la liste
    for (const [id, st] of statesRef.current) {
      if (!cartes.some((c) => c.id === id)) {
        [st.zonesLayer, st.voirie, st.textes].forEach((l) => l && (l as L.GeoJSON).getLayers && map.removeLayer(l));
        if (st.image) map.removeLayer(st.image);
        if (st.fond) map.removeLayer(st.fond);
        statesRef.current.delete(id);
      }
    }
  };
  syncRef.current = sync;

  useEffect(() => {
    sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartes, visibleIds, showVoirie, showTextes, showImage]);

  // --- Réglages par carte / sélection ---------------------------------------
  useEffect(() => {
    for (const [id, st] of statesRef.current) {
      const r = reglage(id);
      st.zonesLayer?.setStyle(zoneStyle(id));
      st.image?.setOpacity(r.image);
      st.fond?.setStyle({ fillOpacity: r.fond });
    }
    sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [affichage, selected]);

  // --- Recentrage -----------------------------------------------------------
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    const carte = cartes.find((c) => c.id === focus.id);
    if (!carte) return;
    const st = ensureLoaded(carte);
    const go = () => {
      if (st.bounds) map.flyToBounds(st.bounds, { padding: [20, 20], duration: 0.8 });
    };
    if (st.bounds) go();
    else st.loading?.then(go);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  return <div ref={containerRef} className={className} style={style} />;
};

/**
 * Plan scanné déformé sur la carte (CSS matrix3d), d'après le calage par
 * points de Cortoba. Le blanc du scan devient transparent (mélange
 * « multiply » avec le satellite) ; découpe facultative au périmètre.
 */
export class PauImageLayer extends L.Layer {
  private img: HTMLImageElement | null = null;
  private clip: [number, number][] | null = null;
  constructor(
    private blob: Blob,
    private w: number,
    private h: number,
    private fit: PauImageFit,
    private opacity: number
  ) {
    super();
  }
  onAdd(map: L.Map): this {
    if (!map.getPane('pauImage')) {
      const p = map.createPane('pauImage');
      p.style.zIndex = '350';
      p.style.pointerEvents = 'none';
      p.style.mixBlendMode = 'multiply';
    }
    const img = (this.img = L.DomUtil.create('img', 'leaflet-zoom-hide') as HTMLImageElement);
    img.draggable = false;
    img.alt = '';
    img.style.cssText =
      'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;max-width:none;max-height:none;user-select:none;' +
      `width:${this.w}px;height:${this.h}px;opacity:${this.opacity};visibility:hidden`;
    // URL blob révoquée dès l'affichage : l'image ne peut être ni rouverte ni enregistrée.
    setProtectedImageSrc(img, this.blob, () => (img.style.visibility = ''));
    map.getPane('pauImage')!.appendChild(img);
    map.on('zoomend viewreset', this.reset, this);
    this.reset();
    return this;
  }
  onRemove(map: L.Map): this {
    if (this.img) L.DomUtil.remove(this.img);
    this.img = null;
    map.off('zoomend viewreset', this.reset, this);
    return this;
  }
  setOpacity(o: number) {
    this.opacity = o;
    if (this.img) this.img.style.opacity = String(o);
  }
  /** Anneau [lng, lat] (périmètre du PAU) ; null = feuille entière. */
  setClip(ring: [number, number][] | null) {
    this.clip = ring && ring.length >= 3 ? ring : null;
    this.reset();
  }
  /** Coins de la feuille sur la carte. */
  getCorners(): L.LatLng[] {
    return [[0, 0], [this.w, 0], [this.w, this.h], [0, this.h]].map((p) => {
      const q = pauMapply(this.fit.M, p[0], p[1]);
      return L.latLng(q[1], q[0]);
    });
  }
  getBounds(): L.LatLngBounds {
    return L.latLngBounds(this.getCorners());
  }
  private reset() {
    const map = this._map;
    const img = this.img;
    if (!map || !img) return;
    const { M, Mi } = this.fit;
    const src = [[0, 0], [this.w, 0], [this.w, this.h], [0, this.h]];
    const dst = src.map((p) => {
      const ll = pauMapply(M, p[0], p[1]);
      const lp = map.latLngToLayerPoint([ll[1], ll[0]]);
      return [lp.x, lp.y];
    });
    const H = pauHomog4(src, dst);
    if (!H) {
      img.style.display = 'none';
      return;
    }
    img.style.display = '';
    img.style.clipPath = this.clip
      ? 'polygon(' +
        this.clip
          .map((c) => {
            const p = pauMapply(Mi, c[0], c[1]);
            return `${p[0].toFixed(1)}px ${p[1].toFixed(1)}px`;
          })
          .join(',') +
        ')'
      : '';
    img.style.transform = `matrix3d(${[H[0], H[3], 0, H[6], H[1], H[4], 0, H[7], 0, 0, 1, 0, H[2], H[5], 0, H[8]].join(',')})`;
  }
}

/** Textes d'un DWG : points { t, h (m), r (degrés), ax, ay } (format Cortoba). */
function isPointsLayer(gj: any): boolean {
  return gj?.type === 'FeatureCollection' && gj.features?.[0]?.geometry?.type === 'Point';
}

/** Textes dessinés à leur taille réelle selon le zoom (masqués s'ils sont illisibles). */
function textPointsLayer(gj: any, c2l: (c: number[]) => L.LatLng): L.GeoJSON {
  let mp: L.Map | null = null;
  const g = L.geoJSON(gj, {
    interactive: false,
    coordsToLatLng: c2l as unknown as (c: [number, number]) => L.LatLng,
    pointToLayer: (f, ll) => {
      const p = (f.properties || {}) as { t?: string; r?: number; ax?: number; ay?: number };
      const ax = -(p.ax || 0) * 100;
      const ay = -(p.ay == null ? 1 : p.ay) * 100;
      return L.marker(ll, {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: '',
          iconSize: [0, 0],
          html:
            `<span style="position:absolute;left:0;top:0;transform-origin:0 0;transform:rotate(${-(p.r || 0)}deg) translate(${ax}%,${ay}%);` +
            'white-space:nowrap;line-height:1;font-family:Arial,sans-serif;font-weight:600;color:#111;pointer-events:none;' +
            `text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 3px #fff">${escapeHtml(String(p.t ?? ''))}</span>`,
        }),
      });
    },
  });
  const fit = () => {
    if (!mp) return;
    const ppm = Math.pow(2, mp.getZoom()) / (156543.03 * Math.cos((mp.getCenter().lat * Math.PI) / 180));
    g.eachLayer((m) => {
      const el = (m as L.Marker).getElement?.();
      const span = el?.firstChild as HTMLElement | null;
      if (!el || !span) return;
      const h = ((m as L.Marker).feature?.properties?.h as number) || 2;
      const size = h * 1.35 * ppm; // hauteur des capitales -> corps de police
      span.style.fontSize = `${Math.min(size, 400).toFixed(1)}px`;
      el.style.display = size < 6 ? 'none' : '';
    });
  };
  g.on('add', () => {
    mp = (g as unknown as { _map: L.Map })._map;
    mp?.on('zoomend', fit);
    fit();
  });
  g.on('remove', () => {
    mp?.off('zoomend', fit);
    mp = null;
  });
  return g;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
