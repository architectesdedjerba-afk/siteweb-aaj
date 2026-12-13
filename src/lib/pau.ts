/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Cartes PAU (plans d'aménagement urbain) — outils partagés par la carte de
 * la Bibliothèque et l'écran d'administration. Logique reprise du module
 * « Cartes PAU » de la plateforme Cortoba :
 *   - normalisation des zones (code, libellé, couleur, périmètre) ;
 *   - calage (décalage en mètres, rotation, échelle autour du centre du plan) ;
 *   - lecture des fichiers GeoJSON, KML et KMZ (export Google Earth ou
 *     « Exporter en KMZ » de la plateforme Cortoba).
 */

import { http } from './api';
import { fetchMapBlob, fetchMapJson } from './mapGuard';

export type PauLayerPart = 'zones' | 'voirie' | 'textes';

export const PAU_PART_LABELS: Record<PauLayerPart, string> = {
  zones: 'Zones et périmètre',
  voirie: 'Voirie projetée',
  textes: 'Textes du plan',
};

export interface PauCalage {
  dx: number;
  dy: number;
  rot: number;
  sc: number;
}

export interface PauZoneRule {
  nom?: string;
  page?: number | string;
  caractere?: string;
  typologie?: string;
  parcelle?: string;
  cos?: string;
  cuf?: string;
  hauteur?: string;
  retrait_voie?: string;
  retrait_limites?: string;
  activites?: string;
  stationnement?: string;
  [k: string]: unknown;
}

export interface PauReglement {
  titre?: string;
  date?: string;
  source?: string;
  avertissement?: string;
  communes?: { titre: string; texte: string }[];
  zones?: Record<string, PauZoneRule>;
}

/** Réglages d'affichage d'une carte (0 à 1) : zones, plan scanné, fond blanc. */
export interface PauAffichage {
  zones: number;
  image: number;
  fond: number;
}

export const PAU_AFFICHAGE_DEFAUT: PauAffichage = { zones: 0.45, image: 0.85, fond: 0 };

export function cleanPauAffichage(a: Partial<PauAffichage> | null | undefined, base = PAU_AFFICHAGE_DEFAUT): PauAffichage {
  const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : d);
  return { zones: n(a?.zones, base.zones), image: n(a?.image, base.image), fond: n(a?.fond, base.fond) };
}

export interface PauCarte {
  id: string;
  nom: string;
  commune: string;
  actif: boolean;
  ordre: number;
  reglement: PauReglement | null;
  docIds: string[];
  calage: PauCalage;
  /** Affichage par défaut (réglé par l'admin ; chaque visiteur peut l'ajuster). */
  affichage?: PauAffichage;
  layers: Partial<Record<PauLayerPart | 'image', { size: number; version: string }>>;
  updatedAt: string | null;
}

export const PAU_REG_CHAMPS: [keyof PauZoneRule, string][] = [
  ['caractere', 'Caractère de la zone'],
  ['typologie', 'Typologie'],
  ['parcelle', 'Parcelle minimale'],
  ['cos', 'COS'],
  ['cuf', 'CUF'],
  ['hauteur', 'Hauteur maximale'],
  ['retrait_voie', 'Retrait / voie'],
  ['retrait_limites', 'Retrait / limites séparatives'],
  ['activites', 'Activités'],
  ['stationnement', 'Stationnement'],
];

export const pauApi = {
  list: () => http<{ items: PauCarte[] }>('/pau'),
  create: (body: Partial<PauCarte>) =>
    http<{ item: PauCarte }>('/pau', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: Partial<PauCarte>) =>
    http<{ item: PauCarte }>(`/pau/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  remove: (id: string) =>
    http<{ ok: true }>(`/pau/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  putLayer: (id: string, part: PauLayerPart | 'image', gj: unknown) =>
    http<{ item: PauCarte }>(`/pau/${encodeURIComponent(id)}/layers/${part}`, {
      method: 'PUT',
      body: JSON.stringify(gj),
    }),
  putImage: (id: string, blob: Blob) =>
    http<{ ok: true; w: number; h: number; size: number }>(`/pau/${encodeURIComponent(id)}/image`, {
      method: 'PUT',
      body: blob,
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
    }),
  deleteLayer: (id: string, part: PauLayerPart | 'image') =>
    http<{ item: PauCarte }>(`/pau/${encodeURIComponent(id)}/layers/${part}`, {
      method: 'DELETE',
    }),
};

// ---------------------------------------------------------------------------
// Chargement des couches (cache mémoire par version)
// ---------------------------------------------------------------------------

const layerCache = new Map<string, Promise<any>>();

export function fetchPauLayer(carte: PauCarte, part: PauLayerPart | 'image'): Promise<any> | null {
  const meta = carte.layers[part];
  if (!meta) return null;
  const url = `/pau/${encodeURIComponent(carte.id)}/layers/${part}?v=${meta.version}`;
  let p = layerCache.get(url);
  if (!p) {
    p = fetchMapJson<any>(url).catch((e) => {
      layerCache.delete(url);
      throw e;
    });
    layerCache.set(url, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// Plan scanné (image calée par points, comme dans Cortoba)
// ---------------------------------------------------------------------------

export interface PauImageCfg {
  w: number;
  h: number;
  /** px : position dans l'image ; ll : [lat, lng] sur la carte */
  points: { px?: [number, number]; ll?: [number, number] }[];
  mode?: 'affine' | 'perspective';
}

export interface PauImageFit {
  /** pixel (x, y) -> [lng, lat] */
  M: number[];
  /** [lng, lat] -> pixel */
  Mi: number[];
}

/** Plan scanné déchiffré en mémoire (aucune URL publique, cf. mapGuard). */
export function fetchPauImage(carte: PauCarte): Promise<Blob> | null {
  const meta = carte.layers.image;
  return meta ? fetchMapBlob(`/pau/${encodeURIComponent(carte.id)}/image?v=${meta.version}`) : null;
}

const m3mul = (A: number[], B: number[]) => {
  const R: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += A[i * 3 + k] * B[k * 3 + j];
      R[i * 3 + j] = s;
    }
  return R;
};
const m3inv = (m: number[]): number[] | null => {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-18) return null;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det,
    -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
};
export const pauMapply = (M: number[], x: number, y: number): [number, number] => {
  const w = M[6] * x + M[7] * y + M[8];
  return [(M[0] * x + M[1] * y + M[2]) / w, (M[3] * x + M[4] * y + M[5]) / w];
};
const solve = (A: number[][], b: number[]): number[] | null => {
  const n = b.length;
  const M = A.map((r, i) => r.concat([b[i]]));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
};
const norm = (P: number[][]) => {
  let mx = 0, my = 0;
  P.forEach((p) => { mx += p[0]; my += p[1]; });
  mx /= P.length; my /= P.length;
  let d = 0;
  P.forEach((p) => { d += Math.hypot(p[0] - mx, p[1] - my); });
  d = d / P.length || 1;
  const s = Math.SQRT2 / d;
  return { T: [s, 0, -s * mx, 0, s, -s * my, 0, 0, 1], P: P.map((p) => [(p[0] - mx) * s, (p[1] - my) * s]) };
};

/** Moindres carrés : pixels -> [lng, lat], affine (≥ 3 points) ou perspective (≥ 4). */
export function pauImageFit(cfg: PauImageCfg | null | undefined): PauImageFit | null {
  if (!cfg?.points) return null;
  const pts = cfg.points.filter((p) => p.px && p.ll) as { px: [number, number]; ll: [number, number] }[];
  const mode = cfg.mode === 'perspective' && pts.length >= 4 ? 'perspective' : 'affine';
  const src = pts.map((p) => p.px);
  const dst = pts.map((p) => [p.ll[1], p.ll[0]]);
  const n = src.length;
  if (n < 3) return null;
  const S = norm(src), D = norm(dst);
  let H: number[];
  if (mode === 'perspective') {
    const AtA = Array.from({ length: 8 }, () => [0, 0, 0, 0, 0, 0, 0, 0]);
    const Atb = [0, 0, 0, 0, 0, 0, 0, 0];
    const add = (row: number[], v: number) => {
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j];
        Atb[i] += row[i] * v;
      }
    };
    for (let k = 0; k < n; k++) {
      const [x, y] = S.P[k], [u, v] = D.P[k];
      add([x, y, 1, 0, 0, 0, -x * u, -y * u], u);
      add([0, 0, 0, x, y, 1, -x * v, -y * v], v);
    }
    const h = solve(AtA, Atb);
    if (!h) return null;
    H = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  } else {
    const A3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bu = [0, 0, 0], bv = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      const r = [S.P[k][0], S.P[k][1], 1];
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) A3[i][j] += r[i] * r[j];
        bu[i] += r[i] * D.P[k][0];
        bv[i] += r[i] * D.P[k][1];
      }
    }
    const pu = solve(A3, bu), pv = solve(A3.map((r) => r.slice()), bv);
    if (!pu || !pv) return null;
    H = [pu[0], pu[1], pu[2], pv[0], pv[1], pv[2], 0, 0, 1];
  }
  const Dinv = m3inv(D.T);
  if (!Dinv) return null;
  const M = m3mul(Dinv, m3mul(H, S.T));
  const Mi = m3inv(M);
  return Mi ? { M, Mi } : null;
}

/** Homographie exacte par 4 couples (matrice CSS du calque image). */
export function pauHomog4(src: number[][], dst: number[][]): number[] | null {
  const A: number[][] = [], b: number[] = [];
  for (let k = 0; k < 4; k++) {
    const [x, y] = src[k], [u, v] = dst[k];
    A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -x * v, -y * v]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1] : null;
}

// ---------------------------------------------------------------------------
// Zones
// ---------------------------------------------------------------------------

export const PAU_PALETTE = [
  '#ffe79e', '#ffcf9e', '#ff7f7f', '#ffa3ff', '#ffc2ff', '#ffe6d6',
  '#9a72cb', '#92c992', '#00b85c', '#e0f6e2', '#9ecbff', '#c9a26e',
];

export interface PauZoneProps {
  zone: string;
  libelle: string;
  famille: string;
  couleur: string;
  surface_m2: number | null;
}

export interface PauZoneFeature {
  type: 'Feature';
  properties: PauZoneProps;
  geometry: { type: 'Polygon'; coordinates: number[][][] };
  bbox: [number, number, number, number];
}

export interface PauZones {
  features: PauZoneFeature[];
  bbox: [number, number, number, number];
  pivot: [number, number];
}

/** Code de zone plausible : UAa1, NAa, UBb, Ua4, UVa… */
const PAU_CODE_RE = /^(?!NULL$)[UN](?=[A-Za-z]*[A-Z\d])[A-Za-z]{1,3}\d{0,2}[a-z]?$/;
const isNumericName = (s: string) => /^-?\d+(?:[.,]\d+)?$/.test(s.replace(/\s/g, ''));

/** Éclate les MultiPolygon, normalise les propriétés et calcule les emprises. */
export function normalizePauZones(gj: any): PauZones {
  const features: PauZoneFeature[] = [];
  const B: [number, number, number, number] = [180, 90, -180, -90];
  const list = gj?.type === 'Feature' ? [gj] : gj?.features || [];
  const sansCode: PauZoneFeature[] = [];
  for (const f of list) {
    if (!f?.geometry) continue;
    const p = f.properties || {};
    let z = String(p.zone ?? p.code ?? p.ZONE ?? p.Zone ?? p.name ?? p.Name ?? '').trim();
    // Nom purement numérique (souvent la surface exportée par le SIG) : ce n'est
    // pas un code de zone. On cherche un vrai code dans les autres propriétés.
    if (!z || isNumericName(z)) {
      const code = Object.values(p).find((v) => typeof v === 'string' && PAU_CODE_RE.test(v.trim()));
      z = code ? String(code).trim() : '?';
    }
    if (/^p[ée]rim[eè]tre/i.test(z)) z = 'PERIMETRE';
    let hash = 0;
    for (let k = 0; k < z.length; k++) hash = (hash * 31 + z.charCodeAt(k)) >>> 0;
    const props: PauZoneProps = {
      zone: z,
      libelle: p.libelle || p.nom || p.label || '',
      famille: p.famille || '',
      couleur: p.couleur || p.color || p.fill || PAU_PALETTE[hash % PAU_PALETTE.length],
      surface_m2: p.surface_m2 ? Number(p.surface_m2) : null,
    };
    const g = f.geometry;
    const polys: number[][][][] =
      g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) {
      if (!rings?.[0] || rings[0].length < 3) continue;
      const bb: [number, number, number, number] = [180, 90, -180, -90];
      for (const c of rings[0]) {
        if (c[0] < bb[0]) bb[0] = c[0];
        if (c[1] < bb[1]) bb[1] = c[1];
        if (c[0] > bb[2]) bb[2] = c[0];
        if (c[1] > bb[3]) bb[3] = c[1];
      }
      if (bb[0] < B[0]) B[0] = bb[0];
      if (bb[1] < B[1]) B[1] = bb[1];
      if (bb[2] > B[2]) B[2] = bb[2];
      if (bb[3] > B[3]) B[3] = bb[3];
      const feat: PauZoneFeature = {
        type: 'Feature',
        properties: { ...props },
        geometry: { type: 'Polygon', coordinates: rings },
        bbox: bb,
      };
      features.push(feat);
      if (z === '?') sansCode.push(feat);
    }
  }
  // Polygones sans code : ceux qui englobent les zones codées sont des périmètres
  // (contour du PAU), les autres restent des zones « sans code ».
  const codees = features.filter((f) => f.properties.zone !== '?' && f.properties.zone !== 'PERIMETRE');
  for (const f of sansCode) {
    const [x0, y0, x1, y1] = f.bbox;
    const dedans = codees.filter((c) => {
      const cx = (c.bbox[0] + c.bbox[2]) / 2;
      const cy = (c.bbox[1] + c.bbox[3]) / 2;
      return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
    }).length;
    if (!codees.length || dedans >= Math.max(2, codees.length * 0.3)) {
      f.properties.zone = 'PERIMETRE';
      f.properties.libelle = 'Périmètre du PAU';
    } else {
      f.properties.libelle = f.properties.libelle || 'Zone sans code';
    }
  }
  const pivot: [number, number] = features.length
    ? [(B[0] + B[2]) / 2, (B[1] + B[3]) / 2]
    : [10.9, 33.8];
  return { features, bbox: B, pivot };
}

// ---------------------------------------------------------------------------
// Calage
// ---------------------------------------------------------------------------

/**
 * Transformation (plan d'origine -> carte) en mètres autour du pivot.
 * Renvoie une fonction [lng, lat] -> [lng, lat]. Identique à Cortoba
 * (paramètre « pau_calage ») pour que les valeurs puissent être reprises.
 */
export function pauTransform(
  calage: PauCalage | undefined,
  pivot: [number, number],
  inverse = false
): (lng: number, lat: number) => [number, number] {
  const c = calage || { dx: 0, dy: 0, rot: 0, sc: 1 };
  if (!c.dx && !c.dy && !c.rot && (c.sc || 1) === 1) return (lng, lat) => [lng, lat];
  const [P0, P1] = pivot;
  const kx = 111320 * Math.cos((P1 * Math.PI) / 180);
  const ky = 110540;
  const a = ((inverse ? -c.rot : c.rot) * Math.PI) / 180;
  const s = inverse ? 1 / (c.sc || 1) : c.sc || 1;
  const ca = Math.cos(a) * s;
  const sa = Math.sin(a) * s;
  return (lng, lat) => {
    let x = (lng - P0) * kx;
    let y = (lat - P1) * ky;
    if (inverse) {
      x -= c.dx;
      y -= c.dy;
    }
    let X = ca * x - sa * y;
    let Y = sa * x + ca * y;
    if (!inverse) {
      X += c.dx;
      Y += c.dy;
    }
    return [P0 + X / kx, P1 + Y / ky];
  };
}

/** Point dans un polygone (anneau extérieur moins les trous). */
export function pauPolygonContains(rings: number[][][], x: number, y: number): boolean {
  const inRing = (r: number[][]) => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  if (!inRing(rings[0])) return false;
  for (let k = 1; k < rings.length; k++) if (inRing(rings[k])) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Import de fichiers (GeoJSON, KML, KMZ)
// ---------------------------------------------------------------------------

interface ZipEntry {
  name: string;
  read: () => Promise<Uint8Array>;
}

/** Entrées d'une archive ZIP / KMZ (stockées ou compressées « deflate »). */
export function readZipEntries(buf: ArrayBuffer): ZipEntry[] {
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= 0 && i > buf.byteLength - 70000; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Archive KMZ illisible');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out: ZipEntry[] = [];
  for (let k = 0; k < n; k++) {
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true);
    const xl = dv.getUint16(p + 30, true);
    const cl = dv.getUint16(p + 32, true);
    const lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
    out.push({
      name,
      read: async () => {
        const start = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
        const data = u8.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8 && typeof DecompressionStream !== 'undefined') {
          return new Uint8Array(
            await new Response(
              new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
            ).arrayBuffer()
          );
        }
        throw new Error('Compression KMZ non prise en charge par ce navigateur');
      },
    });
    p += 46 + nl + xl + cl;
  }
  return out;
}

async function readZipKml(buf: ArrayBuffer): Promise<string> {
  const e = readZipEntries(buf).find((x) => /\.kml$/i.test(x.name));
  if (!e) throw new Error('Aucun fichier KML dans le KMZ');
  return new TextDecoder().decode(await e.read());
}

function kmlToGeoJSON(text: string): { zones: any; lignes: any } {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const styles: Record<string, string | null> = {};
  const hexOf = (kc: string) => {
    kc = (kc || '').trim();
    return kc.length === 8 ? '#' + kc.substr(6, 2) + kc.substr(4, 2) + kc.substr(2, 2) : null;
  };
  Array.from(doc.getElementsByTagName('Style')).forEach((s) => {
    const pc = s.getElementsByTagName('PolyStyle')[0];
    const lc = s.getElementsByTagName('LineStyle')[0];
    const c = pc?.getElementsByTagName('color')[0] || lc?.getElementsByTagName('color')[0];
    if (s.getAttribute('id') && c) styles['#' + s.getAttribute('id')] = hexOf(c.textContent || '');
  });
  Array.from(doc.getElementsByTagName('StyleMap')).forEach((sm) => {
    for (const pair of Array.from(sm.getElementsByTagName('Pair'))) {
      const key = pair.getElementsByTagName('key')[0];
      const u = pair.getElementsByTagName('styleUrl')[0];
      if (key && key.textContent?.trim() === 'normal' && u) {
        styles['#' + sm.getAttribute('id')] = styles[u.textContent?.trim() || ''];
      }
    }
  });
  const coords = (el: Element | undefined) =>
    (el?.textContent || '')
      .trim()
      .split(/\s+/)
      .map((t) => {
        const a = t.split(',');
        return [parseFloat(a[0]), parseFloat(a[1])];
      })
      .filter((c) => !isNaN(c[0]) && !isNaN(c[1]));
  const features: any[] = [];
  const lines: number[][][] = [];
  Array.from(doc.getElementsByTagName('Placemark')).forEach((pm) => {
    const props: Record<string, string> = {};
    const nm = pm.getElementsByTagName('name')[0];
    const su = pm.getElementsByTagName('styleUrl')[0];
    Array.from(pm.getElementsByTagName('Data')).forEach((d) => {
      const v = d.getElementsByTagName('value')[0];
      props[d.getAttribute('name') || ''] = v ? v.textContent || '' : '';
    });
    Array.from(pm.getElementsByTagName('SimpleData')).forEach((d) => {
      props[d.getAttribute('name') || ''] = d.textContent || '';
    });
    const nmTxt = (nm?.textContent || '').trim();
    // Un nom numérique est une surface ou un identifiant, pas un code de zone
    if (!props.zone && nmTxt && !isNumericName(nmTxt)) props.zone = nmTxt;
    const sk = su?.textContent?.trim() || '';
    if (!props.couleur && styles[sk]) props.couleur = styles[sk] as string;
    if (/p[ée]rim[eè]tre/i.test(props.zone || '')) props.zone = 'PERIMETRE';
    Array.from(pm.getElementsByTagName('Polygon')).forEach((pg) => {
      const ob = pg.getElementsByTagName('outerBoundaryIs')[0];
      if (!ob) return;
      const rings = [coords(ob.getElementsByTagName('coordinates')[0])];
      Array.from(pg.getElementsByTagName('innerBoundaryIs')).forEach((ib) =>
        rings.push(coords(ib.getElementsByTagName('coordinates')[0]))
      );
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: rings } });
    });
    Array.from(pm.getElementsByTagName('LineString')).forEach((ls) =>
      lines.push(coords(ls.getElementsByTagName('coordinates')[0]))
    );
  });
  return {
    zones: { type: 'FeatureCollection', features },
    lignes: { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } },
  };
}

/**
 * Lit un fichier importé et renvoie le GeoJSON de la couche demandée.
 * Pour un KMZ / KML : polygones -> zones (ou textes), lignes -> voirie.
 */
export async function readPauLayerFile(file: File, part: PauLayerPart): Promise<any> {
  const name = file.name.toLowerCase();
  const fromKml = (t: string) => {
    const g = kmlToGeoJSON(t);
    return part === 'voirie' ? g.lignes : g.zones;
  };
  if (name.endsWith('.kmz')) return fromKml(await readZipKml(await file.arrayBuffer()));
  if (name.endsWith('.kml')) return fromKml(await file.text());
  const g = JSON.parse(await file.text());
  if (!g || !g.type) throw new Error('GeoJSON invalide');
  return g;
}

/** Plan calé d'un KML (GroundOverlay) : image et coins [lng, lat] NO, NE, SE, SO. */
export interface PauKmlOverlay {
  nom: string;
  blob: Blob | null;
  href: string;
  corners: [number, number][];
}

export interface PauKmlContent {
  overlays: PauKmlOverlay[];
  zones: any;
  lignes: any;
  nbZones: number;
  nbLignes: number;
}

function overlayCorners(go: Element): [number, number][] | null {
  const quad = go.getElementsByTagNameNS('*', 'LatLonQuad')[0];
  const num = (el: Element, tag: string) => parseFloat(el.getElementsByTagName(tag)[0]?.textContent || '');
  if (quad) {
    // Ordre KML : bas-gauche, bas-droite, haut-droite, haut-gauche
    const c = (quad.getElementsByTagName('coordinates')[0]?.textContent || '')
      .trim()
      .split(/\s+/)
      .map((t) => t.split(',').map(parseFloat));
    if (c.length >= 4 && c.every((x) => !isNaN(x[0]) && !isNaN(x[1]))) {
      return [c[3], c[2], c[1], c[0]].map((x) => [x[0], x[1]] as [number, number]);
    }
  }
  const box = go.getElementsByTagName('LatLonBox')[0];
  if (!box) return null;
  const N = num(box, 'north');
  const S = num(box, 'south');
  const E = num(box, 'east');
  const W = num(box, 'west');
  if ([N, S, E, W].some(isNaN)) return null;
  const rot = ((num(box, 'rotation') || 0) * Math.PI) / 180;
  const cx = (E + W) / 2;
  const cy = (N + S) / 2;
  const kx = Math.cos((cy * Math.PI) / 180);
  // Rotation (sens trigonométrique) autour du centre, dans un plan localement isotrope
  return (
    [
      [W, N],
      [E, N],
      [E, S],
      [W, S],
    ] as [number, number][]
  ).map(([x, y]) => {
    const dx = (x - cx) * kx;
    const dy = y - cy;
    return [cx + (dx * Math.cos(rot) - dy * Math.sin(rot)) / kx, cy + dx * Math.sin(rot) + dy * Math.cos(rot)];
  });
}

/** Lit un KML ou KMZ : plans calés (GroundOverlay), polygones et lignes. */
export async function readPauKml(file: File): Promise<PauKmlContent> {
  const isKmz = /\.kmz$/i.test(file.name);
  let text: string;
  let entries: ZipEntry[] = [];
  if (isKmz) {
    entries = readZipEntries(await file.arrayBuffer());
    const k = entries.find((x) => /\.kml$/i.test(x.name));
    if (!k) throw new Error('Aucun fichier KML dans le KMZ');
    text = new TextDecoder().decode(await k.read());
  } else {
    text = await file.text();
  }
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const overlays: PauKmlOverlay[] = [];
  for (const go of Array.from(doc.getElementsByTagName('GroundOverlay'))) {
    const corners = overlayCorners(go);
    const href = (go.getElementsByTagName('Icon')[0]?.getElementsByTagName('href')[0]?.textContent || '').trim();
    if (!corners || !href) continue;
    let blob: Blob | null = null;
    const clean = decodeURIComponent(href).replace(/^\.?\//, '');
    const e = entries.find((x) => x.name === clean || x.name === href || decodeURIComponent(x.name) === clean);
    if (e) {
      const ext = (clean.split('.').pop() || '').toLowerCase();
      const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
      blob = new Blob([await e.read()], { type });
    }
    overlays.push({
      nom: (go.getElementsByTagName('name')[0]?.textContent || '').trim(),
      blob,
      href,
      corners,
    });
  }
  const g = kmlToGeoJSON(text);
  return {
    overlays,
    zones: g.zones,
    lignes: g.lignes,
    nbZones: g.zones.features.length,
    nbLignes: g.lignes.geometry.coordinates.length,
  };
}

/** Nombre d'éléments d'une couche (affichage dans l'administration). */
export function countPauFeatures(gj: any): number {
  if (!gj) return 0;
  if (gj.type === 'FeatureCollection') return (gj.features || []).length;
  const g = gj.geometry;
  if (g?.type?.startsWith('Multi')) return (g.coordinates || []).length;
  return 1;
}

// ---------------------------------------------------------------------------
// Import des cartes de la plateforme Cortoba
// ---------------------------------------------------------------------------

/**
 * Script à coller dans la console du navigateur, sur la plateforme Cortoba
 * (connecté en administrateur). Lecture seule : il télécharge toutes les
 * cartes PAU (couches, règlement, calage) dans un fichier JSON unique.
 */
export const CORTOBA_EXPORT_SNIPPET = `(async () => {
  const r = await apiFetch('api/pau.php');
  const cartes = (r && r.data) || [];
  let cal = {};
  try { cal = Object.assign({}, typeof getSetting === 'function' ? getSetting('pau_calage', {}) : {}); } catch (e) {}
  const out = [];
  for (const c of cartes) {
    const couches = {};
    for (const p of ['zones', 'voirie', 'textes']) {
      if (c.couches && c.couches[p]) {
        try { couches[p] = await _pauFetchJSON(c.couches[p]); } catch (e) { console.warn(c.nom, p, e); }
      }
    }
    let image = null;
    if (c.couches && c.couches.image) {
      try {
        const ic = await _pauFetchJSON(c.couches.image);
        const blob = await (await fetch(ic.disp || ic.url)).blob();
        const data = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(blob); });
        image = { cfg: { w: ic.w, h: ic.h, points: ic.points || [], mode: ic.mode || 'affine' }, data };
      } catch (e) { console.warn(c.nom, 'plan scanné', e); }
    }
    out.push({ id: c.id, nom: c.nom, actif: c.actif, ordre: c.ordre, reglement: c.reglement,
      calage: cal[c.id] || null, planImage: !!(c.couches && c.couches.image), image, couches });
    console.log('Carte exportée :', c.nom, Object.keys(couches).join(', '));
  }
  const blob = new Blob([JSON.stringify({ format: 'cortoba-pau', version: 1, date: new Date().toISOString(), cartes: out })], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'cartes-pau-cortoba.json';
  document.body.appendChild(a); a.click(); a.remove();
  console.log('Terminé : ' + out.length + ' cartes dans cartes-pau-cortoba.json');
})();`;

export interface CortobaBundleCarte {
  id: string;
  nom: string;
  actif?: boolean;
  ordre?: number;
  reglement?: PauReglement | null;
  calage?: Partial<PauCalage> | null;
  planImage?: boolean;
  /** Plan scanné : calage + image en data URL */
  image?: { cfg: PauImageCfg; data: string } | null;
  couches?: Partial<Record<PauLayerPart, any>>;
}

export interface CortobaImportLine {
  nom: string;
  status: 'cree' | 'maj' | 'ignore' | 'erreur';
  detail: string;
}

/** Lit le fichier produit par CORTOBA_EXPORT_SNIPPET. */
export async function readCortobaBundle(file: File): Promise<CortobaBundleCarte[]> {
  const j = JSON.parse(await file.text());
  if (!j || j.format !== 'cortoba-pau' || !Array.isArray(j.cartes)) {
    throw new Error('Fichier non reconnu : utilisez le fichier « cartes-pau-cortoba.json » exporté depuis Cortoba');
  }
  return j.cartes as CortobaBundleCarte[];
}

function cleanCalage(c?: Partial<PauCalage> | null): PauCalage {
  const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || d);
  return { dx: n(c?.dx, 0), dy: n(c?.dy, 0), rot: n(c?.rot, 0), sc: n(c?.sc, 1) || 1 };
}

export function guessCommune(nom: string): string {
  const s = nom.replace(/^\s*(PAU|PAT|PA)\s+/i, '').replace(/^Djerba\s+/i, '').replace(/\s+(\d{4}|P\d+)\s*$/i, '');
  return s.trim();
}

/**
 * Crée ou met à jour les cartes AAJ à partir de l'export Cortoba (même
 * identifiant). Conserve la commune et les documents liés des cartes
 * existantes ; remplace couches, règlement et calage.
 */
export async function importCortobaBundle(
  cartes: CortobaBundleCarte[],
  existing: PauCarte[],
  onProgress: (msg: string) => void
): Promise<CortobaImportLine[]> {
  const report: CortobaImportLine[] = [];
  const byId = new Map(existing.map((c) => [c.id, c]));
  for (const src of cartes) {
    const nom = String(src.nom || src.id || 'Carte');
    const couches = src.couches || {};
    const hasZones = !!couches.zones && countPauFeatures(couches.zones) > 0;
    const hasImage = !!src.image?.data && !!pauImageFit(src.image.cfg);
    if (!hasZones && !hasImage) {
      report.push({
        nom,
        status: 'ignore',
        detail: src.planImage
          ? 'Plan scanné non calé ou illisible (réexportez avec la dernière version du script)'
          : 'Aucune zone ni plan',
      });
      continue;
    }
    onProgress(`${nom}…`);
    try {
      const fields: Partial<PauCarte> = {
        nom,
        actif: src.actif !== false,
        ordre: Number(src.ordre) || 0,
        calage: cleanCalage(src.calage),
      };
      if (src.reglement && typeof src.reglement === 'object') fields.reglement = src.reglement;
      const prev = byId.get(src.id);
      const item = prev
        ? (await pauApi.update(prev.id, fields)).item
        : (await pauApi.create({ ...fields, id: src.id, commune: guessCommune(nom) })).item;
      const errors: string[] = [];
      const done: string[] = [];
      for (const part of ['zones', 'voirie', 'textes'] as PauLayerPart[]) {
        const gj = couches[part];
        if (!gj) continue;
        onProgress(`${nom} : ${PAU_PART_LABELS[part]}…`);
        try {
          await pauApi.putLayer(item.id, part, gj);
          done.push(PAU_PART_LABELS[part].toLowerCase());
        } catch (e: any) {
          errors.push(`${PAU_PART_LABELS[part]} : ${e?.message || 'échec'}`);
        }
      }
      if (hasImage && src.image) {
        onProgress(`${nom} : plan scanné…`);
        try {
          const blob = await (await fetch(src.image.data)).blob();
          await pauApi.putImage(item.id, blob);
          await pauApi.putLayer(item.id, 'image', src.image.cfg);
          done.push('plan scanné');
        } catch (e: any) {
          errors.push(`Plan scanné : ${e?.message || 'échec'}`);
        }
      }
      const nz = Object.keys(src.reglement?.zones || {}).length;
      report.push({
        nom,
        status: errors.length ? 'erreur' : prev ? 'maj' : 'cree',
        detail:
          [done.length ? done.join(', ') : '', nz ? `règlement ${nz} zones` : 'sans règlement', ...errors]
            .filter(Boolean)
            .join(' · '),
      });
    } catch (e: any) {
      report.push({ nom, status: 'erreur', detail: e?.message || 'échec' });
    }
  }
  return report;
}
