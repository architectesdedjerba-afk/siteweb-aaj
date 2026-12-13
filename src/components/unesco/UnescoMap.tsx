/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Leaflet-backed map for the Djerba UNESCO feature.
 *
 * Renders a GeoJSON FeatureCollection (served by /api/unesco/geojson),
 * colour-codes each zone using the admin-defined palette, and exposes
 * two optional callbacks:
 *
 *   - `onZoneClick` fires with the full feature properties when a zone
 *     polygon is clicked — consumers show a floating panel with the
 *     regulation excerpt + a link to the full document.
 *
 *   - `onPick` fires with a {lat, lng} when the map itself is clicked
 *     outside any zone — used by the permit form to let the architect
 *     drop a pin on the project location.
 *
 * The component does not depend on react-leaflet; a single useEffect
 * handles imperative Leaflet setup/teardown. This keeps the bundle
 * lean and avoids wrestling with the React-leaflet lifecycle.
 */

import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { protectMapElement } from '../../lib/mapGuard';

// Leaflet's default icon assumes the marker assets live next to the JS
// file, which Vite doesn't preserve. Point to the canonical CDN URLs so
// markers render without 404s. Called once at module load.
const iconDefault = (L.Icon.Default.prototype as unknown as { _getIconUrl?: () => string }) || {};
delete iconDefault._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

export interface UnescoGeoJson {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: Record<string, any>;
    geometry: { type: string; coordinates: any };
  }>;
  bbox: [number, number, number, number] | null;
  sources?: Array<{
    id: string;
    title: string;
    description: string | null;
    featureCount: number;
    sortOrder: number;
    bbox: [number, number, number, number] | null;
  }>;
}

/**
 * A single point of interest rendered on top of the zone GeoJSON. Used
 * for the multi-pin overview (e.g. all UNESCO permit requests). Distinct
 * from the singular `marker` prop, which keeps the legacy single-pin
 * behaviour for the permit submission form and the admin detail drawer.
 */
export interface UnescoMapMarker {
  id: string;
  lat: number;
  lng: number;
  label?: string;
  /** Hex / CSS colour for the circle (default: aaj royal blue). */
  color?: string;
  /** Tooltip / aria label shown on hover. Falls back to `label`. */
  tooltip?: string;
  onClick?: () => void;
}

interface UnescoMapProps {
  geojson: UnescoGeoJson | null;
  onZoneClick?: (props: Record<string, any>) => void;
  onPick?: (coords: { lat: number; lng: number }) => void;
  marker?: { lat: number; lng: number; label?: string } | null;
  /**
   * Multi-pin overlay. Re-rendered as a fresh layer whenever the array
   * identity changes — pass a stable reference (useMemo) when the same
   * dataset is shown twice in a row to avoid flicker.
   */
  markers?: UnescoMapMarker[];
  /** When true, fits the view to the markers' combined bounding box on first render. */
  fitToMarkers?: boolean;
  height?: number | string;
  fitKey?: string | number;
  /**
   * When set, the map zooms to this bounding box ([minLng, minLat,
   * maxLng, maxLat]). Used when a legend entry is clicked so the user
   * jumps straight to that zone. Re-applied whenever the tuple changes.
   */
  focusBbox?: [number, number, number, number] | null;
}

// Djerba's approximate centre — used when the FeatureCollection has no
// bbox (e.g. empty collection, first load before KMZ upload).
const DJERBA_CENTER: [number, number] = [33.807, 10.852];
const DJERBA_ZOOM = 11;

export function UnescoMap({
  geojson,
  onZoneClick,
  onPick,
  marker,
  markers,
  fitToMarkers = false,
  height = 480,
  fitKey,
  focusBbox,
}: UnescoMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const geoLayerRef = useRef<L.GeoJSON | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const multiMarkersLayerRef = useRef<L.LayerGroup | null>(null);
  const pickHandlerRef = useRef<UnescoMapProps['onPick']>(onPick);
  const zoneHandlerRef = useRef<UnescoMapProps['onZoneClick']>(onZoneClick);
  // Snapshot of every rendered feature's geometry + properties, kept in
  // sync with the GeoJSON layer. Used to detect overlapping zones at a
  // click point so the user can disambiguate from a popup menu.
  const featuresRef = useRef<Array<{ properties: Record<string, any>; geometry: { type: string; coordinates: any } }>>([]);

  pickHandlerRef.current = onPick;
  zoneHandlerRef.current = onZoneClick;

  const features = useMemo(() => geojson?.features ?? [], [geojson]);

  // --- mount / unmount ---
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: DJERBA_CENTER,
      zoom: DJERBA_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    // Each base-layer entry below uses its OWN tile-layer instance — even
    // though Hybride re-uses the same Esri imagery and OSM URLs. Sharing
    // a single `imagery` instance between the Hybride layer-group and the
    // Satellite option confused Leaflet's L.Control.Layers: because
    // `hybrid.addTo(map)` registers the inner imagery layer on the map
    // directly, `map.hasLayer(imagery)` was true even in Hybride mode,
    // and any later `layeradd` event (e.g. dropping the pin marker)
    // triggered a control `_update()` that flipped the radio back to
    // Hybride. Distinct instances keep the radio state unambiguous.
    const ESRI_IMAGERY_URL =
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
    const ESRI_ATTRIBUTION =
      'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community';
    const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    const OSM_ATTRIBUTION = '&copy; OpenStreetMap contributors';
    // OSM-France serves richer Djerba data (village names, road
    // numbers, parcel boundaries) than the standard OSM tile set,
    // which returns near-empty rasters for the island. Used only by
    // the Hybride overlay; the Plan view stays on standard OSM.
    const OSMFR_URL = 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png';
    const OSMFR_ATTRIBUTION =
      'Tiles &copy; <a href="https://www.openstreetmap.fr/">OSM France</a> | Data &copy; OpenStreetMap contributors';

    // Plan (OSM)
    const osm = L.tileLayer(OSM_URL, { maxZoom: 19, attribution: OSM_ATTRIBUTION });
    // Satellite (standalone Esri World Imagery)
    const imagery = L.tileLayer(ESRI_IMAGERY_URL, {
      maxZoom: 19,
      attribution: ESRI_ATTRIBUTION,
    });
    // Hybrid overlay — choosing the OSM tile source for Djerba is
    // surprisingly fiddly. Standard OSM, Esri `World_Boundaries_and_Places`,
    // CartoDB's `voyager_only_labels` and most labels-only providers
    // return effectively empty tiles for Djerba (~100-870 bytes, no
    // rendered features). OSM France (tile.openstreetmap.fr/osmfr) is
    // the only free provider with rich Djerba data: village names
    // (red text like "Guellala"), road numbers, building outlines
    // and parcel boundaries.
    //
    // The catch: OSM-FR renders everything in light pastels — red
    // village labels, yellow road fills, cream background. None of
    // these compose readably with the tan satellite via plain blend
    // modes. The CSS rule for `.unesco-hybrid-osm` in index.css
    // binarises the tile (`saturate(0) brightness(0.8) contrast(10)`)
    // so features clamp to pure black and bg clamps to pure white,
    // then `multiply`-blends — black features fully darken the
    // satellite, white bg shows it through unchanged. A second pass
    // (`.unesco-hybrid-osm-halo`) inverts and blurs the same tile
    // and `screen`-blends a soft white halo, so the black labels
    // stay readable even on dark imagery (tarmac, vegetation,
    // shadows). End result reads like Google Maps' Hybrid mode.
    const hybridImagery = L.tileLayer(ESRI_IMAGERY_URL, {
      maxZoom: 19,
      attribution: ESRI_ATTRIBUTION,
    });
    // The OSM-FR overlay is rendered TWICE: a blurred "halo" pass
    // (`screen`-blended, light pixels) sits underneath a crisp "ink"
    // pass (`multiply`-blended, dark pixels). The halo brightens the
    // satellite around every label so the dark text on top stays
    // readable on dark imagery (roads, vegetation, shadows) — without
    // the halo, labels like "Mosquée Midoun" disappear into the
    // tarmac. CSS for both classes is in `src/index.css`.
    const hybridOsmHalo = L.tileLayer(OSMFR_URL, {
      maxZoom: 19,
      className: 'unesco-hybrid-osm-halo',
      // Attribution lives on the ink layer below so it's not duplicated.
    });
    const hybridOsm = L.tileLayer(OSMFR_URL, {
      maxZoom: 19,
      className: 'unesco-hybrid-osm',
      attribution: OSMFR_ATTRIBUTION,
    });
    // Hybride is composed of THREE tile layers (satellite + halo + ink),
    // but we deliberately don't register them as a layerGroup with
    // L.Control.Layers. When several inner tile layers share a group,
    // every inner-layer `layeradd` (e.g. on a zoom-triggered tile
    // reload, or when the marker / GeoJSON layer mutates) flows through
    // the control's `_onLayerChange`, which can re-run `_update()`
    // against a transient `map._layers` snapshot and pick the wrong
    // base layer's radio (we saw it flip to "Plan" on zoom). We
    // register an empty `hybridSentinel` instead, and toggle the real
    // tile layers ourselves on `baselayerchange`. The control's tracked
    // list is then only `[hybridSentinel, imagery, osm]`, so the inner
    // tiles can come and go without confusing it.
    const hybridSentinel = L.layerGroup();
    const setHybridVisible = (on: boolean) => {
      if (on) {
        if (!map.hasLayer(hybridImagery)) hybridImagery.addTo(map);
        if (!map.hasLayer(hybridOsmHalo)) hybridOsmHalo.addTo(map);
        if (!map.hasLayer(hybridOsm)) hybridOsm.addTo(map);
      } else {
        if (map.hasLayer(hybridImagery)) map.removeLayer(hybridImagery);
        if (map.hasLayer(hybridOsmHalo)) map.removeLayer(hybridOsmHalo);
        if (map.hasLayer(hybridOsm)) map.removeLayer(hybridOsm);
      }
    };

    // Default = Hybride (satellite + labels), matching the Google-Maps
    // satellite experience. Users can switch to plain satellite or OSM.
    setHybridVisible(true);
    hybridSentinel.addTo(map);
    L.control
      .layers(
        { Hybride: hybridSentinel, Satellite: imagery, Plan: osm },
        {},
        { position: 'topright' }
      )
      .addTo(map);
    map.on('baselayerchange', (e: L.LayersControlEvent) => {
      setHybridVisible(e.layer === hybridSentinel);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      // When `onZoneClick` is set, zone clicks stop propagation so this
      // handler doesn't fire on top of the zone popup. When it isn't
      // (e.g. the permit form), zone clicks bubble through and we drop
      // the pin even if the user clicked inside a coloured polygon.
      if (!pickHandlerRef.current) return;
      pickHandlerRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    mapRef.current = map;

    const unprotect = protectMapElement(containerRef.current);
    return () => {
      unprotect();
      map.remove();
      mapRef.current = null;
      geoLayerRef.current = null;
      markerRef.current = null;
      multiMarkersLayerRef.current = null;
    };
  }, []);

  // --- redraw the GeoJSON layer when features change ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (geoLayerRef.current) {
      map.removeLayer(geoLayerRef.current);
      geoLayerRef.current = null;
    }

    featuresRef.current = features.map((f) => ({
      properties: (f.properties ?? {}) as Record<string, any>,
      geometry: f.geometry,
    }));

    if (features.length === 0) return;

    const layer = L.geoJSON({ type: 'FeatureCollection', features } as any, {
      style: (feat) => {
        const p = (feat?.properties ?? {}) as Record<string, any>;
        const color = typeof p.color === 'string' ? p.color : '#2563EB';
        return {
          color,
          weight: 2,
          opacity: 0.9,
          fillColor: color,
          fillOpacity: 0.25,
        };
      },
      pointToLayer: (feat, latlng) => {
        const p = (feat?.properties ?? {}) as Record<string, any>;
        const color = typeof p.color === 'string' ? p.color : '#2563EB';
        return L.circleMarker(latlng, {
          radius: 8,
          color,
          weight: 2,
          fillColor: color,
          fillOpacity: 0.5,
        });
      },
      onEachFeature: (feat, lyr) => {
        const props = (feat?.properties ?? {}) as Record<string, any>;
        const name = typeof props.name === 'string' ? props.name : 'Zone';
        const short =
          typeof props.regulationShort === 'string' && props.regulationShort
            ? props.regulationShort
            : null;
        const tooltip = `<strong>${escapeHtml(name)}</strong>${
          short ? `<br><span style="font-size:11px">${escapeHtml(truncate(short, 120))}</span>` : ''
        }`;
        lyr.bindTooltip(tooltip, { direction: 'top', sticky: true });
        lyr.on('click', (e) => {
          // No zone-click consumer (e.g. in the permit form): let the
          // click bubble up so the map's `click` listener can place the
          // pin even when the user clicked inside a coloured polygon.
          if (!zoneHandlerRef.current) return;
          // Halt both Leaflet's own event and the underlying DOM event so
          // document-level listeners (e.g. the ZonePopup click-outside
          // handler) don't fire when the user switches from one zone to
          // another.
          L.DomEvent.stopPropagation(e as unknown as Event);
          const oe = (e as unknown as { originalEvent?: MouseEvent }).originalEvent;
          if (oe && typeof oe.stopPropagation === 'function') oe.stopPropagation();

          // Leaflet only fires the click on the topmost feature, but
          // zones genuinely overlap (e.g. a buffer zone inscribed in a
          // protected zone). Hit-test every feature at the click point
          // — when more than one matches, show a disambiguation popup
          // so the user can pick the layer they meant.
          const handler = zoneHandlerRef.current;
          const me = e as L.LeafletMouseEvent;
          const hits = collectOverlapping(me.latlng, props, featuresRef.current);
          if (hits.length > 1) {
            openOverlapPopup(map, me.latlng, hits, (chosen) => handler(chosen));
          } else {
            handler(props);
          }
        });
      },
    });
    layer.addTo(map);
    geoLayerRef.current = layer;
  }, [features]);

  // --- fit to bbox when the geojson or a caller-provided key changes ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const bbox = geojson?.bbox ?? null;
    if (bbox) {
      map.fitBounds(
        [
          [bbox[1], bbox[0]],
          [bbox[3], bbox[2]],
        ],
        { padding: [24, 24] }
      );
    } else {
      map.setView(DJERBA_CENTER, DJERBA_ZOOM);
    }
  }, [geojson?.bbox, fitKey]);

  // --- marker sync ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }
    if (marker) {
      const m = L.marker([marker.lat, marker.lng], { draggable: false });
      if (marker.label) m.bindTooltip(marker.label, { permanent: true, direction: 'top' });
      m.addTo(map);
      markerRef.current = m;
    }
  }, [marker?.lat, marker?.lng, marker?.label]);

  // --- focusBbox : zoom on a specific zone when the parent requests it ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusBbox) return;
    map.fitBounds(
      [
        [focusBbox[1], focusBbox[0]],
        [focusBbox[3], focusBbox[2]],
      ],
      { padding: [32, 32], maxZoom: 16 }
    );
  }, [focusBbox?.[0], focusBbox?.[1], focusBbox?.[2], focusBbox?.[3]]);

  // --- multi-marker overlay (admin overview of all permit requests) ---
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Always tear down the previous layer first, then rebuild — simpler
    // than diffing and avoids stale onClick handlers when the parent
    // re-renders with a new array.
    if (multiMarkersLayerRef.current) {
      map.removeLayer(multiMarkersLayerRef.current);
      multiMarkersLayerRef.current = null;
    }
    const list = markers ?? [];
    if (list.length === 0) return;

    const group = L.layerGroup();
    list.forEach((m) => {
      const c = L.circleMarker([m.lat, m.lng], {
        radius: 8,
        weight: 2,
        color: '#ffffff',
        fillColor: m.color ?? '#2563EB',
        fillOpacity: 0.95,
        // Native cursor hint when the pin is interactive
        bubblingMouseEvents: false,
      });
      const tip = m.tooltip ?? m.label;
      if (tip) c.bindTooltip(tip, { direction: 'top', offset: L.point(0, -4) });
      if (m.onClick) {
        c.on('click', (ev: L.LeafletMouseEvent) => {
          // Prevent the underlying map click (which would otherwise
          // trigger onPick handlers in the picker mode) from firing.
          L.DomEvent.stopPropagation(ev);
          m.onClick!();
        });
      }
      c.addTo(group);
    });
    group.addTo(map);
    multiMarkersLayerRef.current = group;

    if (fitToMarkers && list.length > 0) {
      const bounds = L.latLngBounds(list.map((m) => [m.lat, m.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
    }
  }, [markers, fitToMarkers]);

  const heightStyle = typeof height === 'number' ? `${height}px` : height;
  return (
    <div
      ref={containerRef}
      className="w-full border border-aaj-border rounded overflow-hidden"
      style={{ height: heightStyle, minHeight: 240 }}
      aria-label="Carte Djerba UNESCO"
    />
  );
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'
  );
}
function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

// --- Overlap detection --------------------------------------------------
// Used when a zone is clicked: returns every feature whose geometry
// contains the click point, deduped by zoneId. The clicked feature is
// always included first so point-only features (which the polygon hit
// test can't match) still appear.
function collectOverlapping(
  latlng: L.LatLng,
  clickedProps: Record<string, any>,
  pool: Array<{ properties: Record<string, any>; geometry: { type: string; coordinates: any } }>
): Record<string, any>[] {
  const lng = latlng.lng;
  const lat = latlng.lat;
  const out: Record<string, any>[] = [];
  const seen = new Set<string>();
  const keyOf = (p: Record<string, any>): string | null => {
    if (typeof p.zoneId === 'string' && p.zoneId) return `z:${p.zoneId}`;
    if (typeof p.featureKey === 'string' && p.featureKey) return `f:${p.featureKey}`;
    return null;
  };
  const push = (p: Record<string, any>) => {
    const k = keyOf(p);
    if (k && seen.has(k)) return;
    if (k) seen.add(k);
    out.push(p);
  };
  push(clickedProps);
  for (const f of pool) {
    if (pointInGeometry(lng, lat, f.geometry)) push(f.properties);
  }
  return out;
}

function pointInGeometry(lng: number, lat: number, geom: { type: string; coordinates: any } | null | undefined): boolean {
  if (!geom) return false;
  if (geom.type === 'Polygon') return pointInRings(lng, lat, geom.coordinates as number[][][]);
  if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates as number[][][][]) {
      if (pointInRings(lng, lat, poly)) return true;
    }
  }
  return false;
}

function pointInRings(lng: number, lat: number, rings: number[][][]): boolean {
  if (!Array.isArray(rings) || rings.length === 0) return false;
  if (!pointInRing(lng, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) return false;
  }
  return true;
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// --- Disambiguation popup ----------------------------------------------
// Renders a small list of overlapping zones at the click point. Picking
// one closes the popup and forwards the choice to `onZoneClick`. Built
// with raw DOM to stay consistent with the rest of this component (no
// react-leaflet dependency).
function openOverlapPopup(
  map: L.Map,
  latlng: L.LatLng,
  hits: Record<string, any>[],
  onPick: (props: Record<string, any>) => void
) {
  const root = document.createElement('div');
  root.className = 'unesco-overlap-menu';

  const title = document.createElement('p');
  title.className = 'unesco-overlap-title';
  title.textContent = `${hits.length} zones ici`;
  root.appendChild(title);

  const list = document.createElement('div');
  list.className = 'unesco-overlap-list';
  for (const props of hits) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'unesco-overlap-item';

    const swatch = document.createElement('span');
    swatch.className = 'unesco-overlap-swatch';
    swatch.style.background = typeof props.color === 'string' ? props.color : '#2563EB';
    btn.appendChild(swatch);

    const label = document.createElement('span');
    label.className = 'unesco-overlap-label';
    label.textContent = typeof props.name === 'string' && props.name ? props.name : 'Zone';
    btn.appendChild(label);

    L.DomEvent.on(btn, 'click', (ev) => {
      L.DomEvent.stopPropagation(ev);
      L.DomEvent.preventDefault(ev);
      map.closePopup();
      onPick(props);
    });
    list.appendChild(btn);
  }
  root.appendChild(list);

  L.popup({
    closeButton: true,
    autoClose: true,
    maxWidth: 280,
    className: 'unesco-overlap-popup',
  })
    .setLatLng(latlng)
    .setContent(root)
    .openOn(map);
}
