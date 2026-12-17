/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Adaptation automatique du générateur de cartes au modèle importé.
 *
 *  1. le fichier (image ou PDF) est rastérisé ;
 *  2. Gemini repère la carte et ses 4 coins (même sur une photo tenue en
 *     main, inclinée) → la carte est redressée (homographie) au format CR80,
 *     en portrait ou en paysage selon le modèle ;
 *  3. Gemini repère sur la carte redressée chaque élément (nom, matricule,
 *     validité, intitulés, QR code, textes fixes) et propose police, graisse
 *     et couleur ;
 *  4. les mesures sont affinées sur les pixels : boîte serrée, couleur
 *     d'encre, couleur de fond, puis corps, ligne de base et interlettrage
 *     déduits de la police choisie ;
 *  5. les données d'exemple (nom, matricule, validité, QR) sont effacées du
 *     fond, qui devient l'arrière-plan des cartes générées.
 *
 * Les appels à Gemini passent par le serveur
 * (POST /api/auth/card/admin/template/analyze), qui détient la clé.
 */

import { http } from './api';
import {
  CAP_HEIGHT,
  PT,
  canvasMeasure,
  cardSize,
  cloneTemplate,
  cssFontFamily,
  cssFontWeight,
  ensureCssFonts,
  type CardAlign,
  type CardFont,
  type CardOrientation,
  type CardTemplate,
  type CardWeight,
  type TextEl,
} from './memberCardPrint';

/** Résolution du fond redressé : ~600 dpi sur le côté court de la carte. */
const OUT_SHORT_PX = 1276;
const OUT_LONG_PX = Math.round((OUT_SHORT_PX * 85.6) / 53.98);

type P = { x: number; y: number };

interface CornersResp {
  card_found: boolean;
  is_photo: boolean;
  orientation: CardOrientation;
  top_left: P;
  top_right: P;
  bottom_right: P;
  bottom_left: P;
  notes: string;
  model?: string;
}

type Role = 'name' | 'matricule_label' | 'matricule' | 'validity_label' | 'validity' | 'qr_code' | 'static_text' | 'logo' | 'other';

interface LayoutEl {
  role: Role;
  text: string;
  box_2d: number[];
  color: string;
  font: CardFont;
  weight: CardWeight;
  uppercase: boolean;
  letter_spacing: string;
  align: CardAlign;
}

interface LayoutResp {
  orientation: CardOrientation;
  background_color: string;
  qr_style: 'dots_round_finders' | 'dots_square_finders' | 'squares' | 'none';
  elements: LayoutEl[];
  summary: string;
  model?: string;
}

export interface AutoTemplateResult {
  template: CardTemplate;
  /** Recto redressé, données d'exemple effacées (PNG). */
  front: Blob;
  /** Verso redressé si le PDF importé en contient un. */
  back: Blob | null;
  /** Image d'origine (pour relancer l'analyse). */
  source: Blob;
  notes: string[];
}

// ---------------------------------------------------------------------------
// Utilitaires image
// ---------------------------------------------------------------------------

const canvasToBlob = (c: HTMLCanvasElement, type = 'image/png', q?: number): Promise<Blob> =>
  new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Conversion impossible.'))), type, q)
  );

function newCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas indisponible.');
  return [c, ctx];
}

/** Rastérise le fichier importé : une toile par page (2 au plus pour un PDF). */
export async function rasterize(file: File | Blob, name = ''): Promise<HTMLCanvasElement[]> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(name);
  if (isPdf) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const out: HTMLCanvasElement[] = [];
    for (let p = 1; p <= Math.min(2, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: (OUT_LONG_PX * 1.15) / Math.max(base.width, base.height) });
      const [c, ctx] = newCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
      out.push(c);
    }
    return out;
  }
  if (!file.type.startsWith('image/')) throw new Error('Formats acceptés : PNG, JPG, WEBP ou PDF.');
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
  const [c, ctx] = newCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return [c];
}

async function toJpegB64(src: HTMLCanvasElement, maxSide: number): Promise<string> {
  const s = Math.min(1, maxSide / Math.max(src.width, src.height));
  const [c, ctx] = newCanvas(Math.round(src.width * s), Math.round(src.height * s));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const blob = await canvasToBlob(c, 'image/jpeg', 0.9);
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

const analyze = <T>(mode: 'corners' | 'layout', image: string) =>
  http<T>('/auth/card/admin/template/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ mode, image, mime: 'image/jpeg' }),
  });

// ---------------------------------------------------------------------------
// Redressement (homographie)
// ---------------------------------------------------------------------------

/** Homographie qui envoie dst[i] sur src[i] (4 couples de points). */
function homography(dst: P[], src: P[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = dst[i];
    const { x, y } = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
  }
  // Élimination de Gauss avec pivot partiel.
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    if (Math.abs(A[c][c]) < 1e-12) throw new Error('Coins de la carte incohérents.');
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k];
    h[r] = s / A[r][r];
  }
  return h;
}

function warp(src: HTMLCanvasElement, corners: [P, P, P, P], outW: number, outH: number): HTMLCanvasElement {
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  const sd = sctx.getImageData(0, 0, src.width, src.height).data;
  const SW = src.width;
  const SH = src.height;
  const H = homography(
    [{ x: 0, y: 0 }, { x: outW, y: 0 }, { x: outW, y: outH }, { x: 0, y: outH }],
    corners
  );
  const [c, ctx] = newCanvas(outW, outH);
  const out = ctx.createImageData(outW, outH);
  const od = out.data;
  for (let v = 0; v < outH; v++) {
    for (let u = 0; u < outW; u++) {
      const uu = u + 0.5;
      const vv = v + 0.5;
      const den = H[6] * uu + H[7] * vv + 1;
      let x = (H[0] * uu + H[1] * vv + H[2]) / den - 0.5;
      let y = (H[3] * uu + H[4] * vv + H[5]) / den - 0.5;
      x = Math.min(SW - 1.001, Math.max(0, x));
      y = Math.min(SH - 1.001, Math.max(0, y));
      const x0 = x | 0;
      const y0 = y | 0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * SW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + SW * 4;
      const i11 = i01 + 4;
      const o = (v * outW + u) * 4;
      for (let k = 0; k < 3; k++) {
        const top = sd[i00 + k] * (1 - fx) + sd[i10 + k] * fx;
        const bot = sd[i01 + k] * (1 - fx) + sd[i11 + k] * fx;
        od[o + k] = top * (1 - fy) + bot * fy;
      }
      od[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

interface Flattened {
  card: HTMLCanvasElement;
  orientation: CardOrientation;
  isPhoto: boolean;
  notes: string[];
  model: string;
}

/** Trouve la carte dans l'image et la redresse au format CR80. */
export async function flatten(src: HTMLCanvasElement): Promise<Flattened> {
  const notes: string[] = [];
  let resp: CornersResp;
  try {
    resp = await analyze<CornersResp>('corners', await toJpegB64(src, 1600));
  } catch (err: any) {
    throw new Error(err?.message || 'Analyse du modèle impossible.');
  }
  if (!resp.card_found) throw new Error('Aucune carte détectée sur l\'image importée.');
  const W = src.width;
  const H = src.height;
  const toPx = (p: P): P => ({
    x: Math.min(W, Math.max(0, (p.x / 1000) * W)),
    y: Math.min(H, Math.max(0, (p.y / 1000) * H)),
  });
  let corners: [P, P, P, P] = [toPx(resp.top_left), toPx(resp.top_right), toPx(resp.bottom_right), toPx(resp.bottom_left)];

  // Fichier à plat déjà cadré : se caler exactement sur les bords de l'image
  // (en gardant le sens de lecture trouvé par l'analyse).
  const imgCorners: P[] = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  const tol = 0.05 * Math.max(W, H);
  const snapped = corners.map((c) => imgCorners.reduce((best, ic) => (dist(c, ic) < dist(c, best) ? ic : best)));
  const allNear = corners.every((c, i) => dist(c, snapped[i]) < tol) && new Set(snapped.map((p) => `${p.x},${p.y}`)).size === 4;
  if (allNear) {
    corners = snapped as [P, P, P, P];
  } else if (resp.is_photo) {
    notes.push('Photo détectée : carte détourée et redressée (perspective corrigée).');
  } else {
    notes.push('Carte détourée dans l\'image importée.');
  }

  const [tl, tr, br, bl] = corners;
  const wAvg = (dist(tl, tr) + dist(bl, br)) / 2;
  const hAvg = (dist(tl, bl) + dist(tr, br)) / 2;
  if (wAvg < 20 || hAvg < 20) throw new Error('Carte trop petite sur l\'image importée.');
  const orientation: CardOrientation = hAvg >= wAvg ? 'portrait' : 'landscape';
  const ratio = Math.max(wAvg, hAvg) / Math.min(wAvg, hAvg);
  if (!resp.is_photo && Math.abs(ratio - 85.6 / 53.98) > 0.08) {
    notes.push(`Format non standard (rapport ${ratio.toFixed(2)} au lieu de 1,59) : la carte est ramenée au format CR80.`);
  }
  const [outW, outH] = orientation === 'portrait' ? [OUT_SHORT_PX, OUT_LONG_PX] : [OUT_LONG_PX, OUT_SHORT_PX];
  const card = warp(src, corners, outW, outH);
  notes.unshift(`Format détecté : CR80 ${orientation === 'portrait' ? 'portrait' : 'paysage'}.`);
  return { card, orientation, isPhoto: !!resp.is_photo, notes, model: resp.model || '' };
}

// ---------------------------------------------------------------------------
// Couleurs et boîtes serrées
// ---------------------------------------------------------------------------

type RGB = [number, number, number];
const rgbDist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const toHex = (c: RGB) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const fromHex = (h: string): RGB | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec((h || '').trim());
  return m ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)] : null;
};

interface Img { d: Uint8ClampedArray; w: number; h: number }
const px = (im: Img, x: number, y: number): RGB => {
  const i = (y * im.w + x) * 4;
  return [im.d[i], im.d[i + 1], im.d[i + 2]];
};

/** Couleur moyenne d'une bande intérieure le long des bords (fond de la carte). */
export function borderColor(im: Img): RGB {
  const s: RGB = [0, 0, 0];
  let n = 0;
  const a = Math.round(Math.min(im.w, im.h) * 0.015);
  const b = Math.round(Math.min(im.w, im.h) * 0.04);
  for (let y = a; y < im.h - a; y += 3) {
    for (let x = a; x < im.w - a; x += 3) {
      const edge = x < b || y < b || x >= im.w - b || y >= im.h - b;
      if (!edge) continue;
      const c = px(im, x, y);
      s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n++;
    }
  }
  return n ? [s[0] / n, s[1] / n, s[2] / n] : [0, 0, 0];
}

interface Rect { x0: number; y0: number; x1: number; y1: number }

interface InkAnalysis {
  /** Boîte serrée (px) des seuls signes de l'élément. */
  box: Rect;
  ink: RGB;
  /** Pixels (indices globaux) des signes de l'élément, à effacer. */
  pixels: number[];
  /** QR : côté (px) des repères de position (7 modules), s'ils sont repérés. */
  finder?: number;
}

/**
 * Isole les signes d'un élément autour de sa boîte approximative `core` :
 * séparation encre / fond (k-moyennes à 2 classes), puis composantes
 * connexes. On ne garde que les composantes centrées dans la boîte et de
 * taille compatible : un logo ou un filet qui traverse la zone, ou un texte
 * fixe voisin (`avoid`), n'est pas pris pour l'élément.
 */
export function analyzeElement(
  im: Img,
  core: Rect,
  avoid: Rect[],
  kind: 'text' | 'qr',
  /** Texte attendu : sans accent ni minuscule, la ligne est bornée au plus près. */
  text = ''
): InkAnalysis | null {
  const gh = Math.max(4, core.y1 - core.y0);
  const gw = Math.max(4, core.x1 - core.x0);
  const padY = kind === 'qr' ? 0.08 * gh : 0.35 * gh;
  const padX = kind === 'qr' ? 0.08 * gw : 0.04 * gw + 0.4 * gh;
  const r: Rect = {
    x0: Math.max(0, Math.floor(core.x0 - padX - 4)), x1: Math.min(im.w, Math.ceil(core.x1 + padX + 4)),
    y0: Math.max(0, Math.floor(core.y0 - padY - 4)), y1: Math.min(im.h, Math.ceil(core.y1 + padY + 4)),
  };
  const rw = r.x1 - r.x0;
  const rh = r.y1 - r.y0;
  if (rw < 4 || rh < 4) return null;

  // 1. Encre / fond. Sur une photo, l'éclairage (reflets, ombre) fait varier
  // le fond d'un bout à l'autre : l'encre est ce qui se détache du fond LOCAL,
  // dans la direction fond → encre.
  const pts: RGB[] = [];
  const step = Math.max(1, Math.round(Math.sqrt((rw * rh) / 8000)));
  for (let y = r.y0; y < r.y1; y += step) for (let x = r.x0; x < r.x1; x += step) pts.push(px(im, x, y));
  if (pts.length < 20) return null;
  const pct = (a: ArrayLike<number>, q: number) => {
    const v = Float64Array.from(a).sort();
    return v[Math.min(v.length - 1, Math.max(0, Math.floor(q * (v.length - 1))))];
  };
  const paper0: RGB = [0, 1, 2].map((k) => pct(pts.map((c) => c[k]), 0.5)) as RGB;
  // Encre provisoire : les pixels les plus éloignés du fond, dans la boîte de Gemini.
  const corePts: RGB[] = [];
  const cstep = Math.max(1, Math.round(Math.sqrt(((core.x1 - core.x0) * (core.y1 - core.y0)) / 6000)));
  for (let y = Math.max(0, core.y0); y < Math.min(im.h, core.y1); y += cstep) {
    for (let x = Math.max(0, core.x0); x < Math.min(im.w, core.x1); x += cstep) corePts.push(px(im, x, y));
  }
  if (corePts.length < 20) return null;
  const dists = corePts.map((c) => rgbDist(c, paper0));
  const dCut = pct(dists, 0.92);
  const far = corePts.filter((_, i) => dists[i] >= dCut);
  const ink0: RGB = [0, 1, 2].map((k) => far.reduce((s2, c) => s2 + c[k], 0) / far.length) as RGB;
  const len = rgbDist(ink0, paper0);
  if (len < 35) return null;
  const dir = [(ink0[0] - paper0[0]) / len, (ink0[1] - paper0[1]) / len, (ink0[2] - paper0[2]) / len];
  const P = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const i = ((r.y0 + y) * im.w + r.x0 + x) * 4;
      P[y * rw + x] = (im.d[i] - paper0[0]) * dir[0] + (im.d[i + 1] - paper0[1]) * dir[1] + (im.d[i + 2] - paper0[2]) * dir[2];
    }
  }
  // Fond local : bas centile par cases (l'encre n'occupe qu'une part de chaque case).
  const win = Math.max(6, Math.round(kind === 'qr' ? 0.12 * gh : 1.5 * gh));
  const gx = Math.ceil(rw / win);
  const gy = Math.ceil(rh / win);
  const cell = new Float32Array(gx * gy);
  for (let cy = 0; cy < gy; cy++) {
    for (let cx = 0; cx < gx; cx++) {
      const v: number[] = [];
      const s2 = Math.max(1, Math.floor(win / 12));
      for (let y = cy * win; y < Math.min(rh, (cy + 1) * win); y += s2) {
        for (let x = cx * win; x < Math.min(rw, (cx + 1) * win); x += s2) v.push(P[y * rw + x]);
      }
      cell[cy * gx + cx] = pct(v, 0.12);
    }
  }
  const bgAt = (x: number, y: number) => {
    const fx = Math.min(gx - 1, Math.max(0, x / win - 0.5));
    const fy = Math.min(gy - 1, Math.max(0, y / win - 0.5));
    const x0 = Math.floor(fx); const y0 = Math.floor(fy);
    const x1 = Math.min(gx - 1, x0 + 1); const y1 = Math.min(gy - 1, y0 + 1);
    const ax = fx - x0; const ay = fy - y0;
    return (cell[y0 * gx + x0] * (1 - ax) + cell[y0 * gx + x1] * ax) * (1 - ay) + (cell[y1 * gx + x0] * (1 - ax) + cell[y1 * gx + x1] * ax) * ay;
  };
  const D = new Float32Array(rw * rh);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) D[y * rw + x] = P[y * rw + x] - bgAt(x, y);
  const coreD: number[] = [];
  for (let y = Math.max(0, core.y0 - r.y0); y < Math.min(rh, core.y1 - r.y0); y += cstep) {
    for (let x = Math.max(0, core.x0 - r.x0); x < Math.min(rw, core.x1 - r.x0); x += cstep) coreD.push(D[y * rw + x]);
  }
  const inkLevel = pct(coreD, 0.95);
  if (inkLevel < 30) return null;

  // 2. Masque d'encre et composantes connexes (8-voisinage).
  const m = new Uint8Array(rw * rh);
  for (let i = 0; i < m.length; i++) if (D[i] > 0.5 * inkLevel) m[i] = 1;
  const label = new Int32Array(rw * rh).fill(-1);
  type Comp = { x0: number; y0: number; x1: number; y1: number; px: number[] };
  const comps: Comp[] = [];
  const stack: number[] = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || label[i] >= 0) continue;
    const comp: Comp = { x0: Infinity, y0: Infinity, x1: -1, y1: -1, px: [] };
    label[i] = comps.length;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % rw;
      const y = (j - x) / rw;
      comp.px.push(j);
      if (x < comp.x0) comp.x0 = x;
      if (x > comp.x1) comp.x1 = x;
      if (y < comp.y0) comp.y0 = y;
      if (y > comp.y1) comp.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= rh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= rw) continue;
          const k = yy * rw + xx;
          if (m[k] && label[k] < 0) { label[k] = comps.length; stack.push(k); }
        }
      }
    }
    comps.push(comp);
  }

  // 3. Sélection des composantes de l'élément.
  const inRect = (x: number, y: number, q: Rect) => x >= q.x0 && x < q.x1 && y >= q.y0 && y < q.y1;
  const mx = kind === 'qr' ? 0.05 * gw : 0.03 * gw + 0.3 * gh;
  const my = kind === 'qr' ? 0.05 * gh : 0.3 * gh;
  const zone: Rect = { x0: core.x0 - mx, x1: core.x1 + mx, y0: core.y0 - my, y1: core.y1 + my };
  const cands = comps.filter((c) => {
    if (c.px.length < 4) return false;
    const cx = r.x0 + (c.x0 + c.x1) / 2;
    const cy = r.y0 + (c.y0 + c.y1) / 2;
    if (!inRect(cx, cy, zone)) return false;
    return inRect(cx, cy, core) || !avoid.some((q) => inRect(cx, cy, q));
  });
  if (!cands.length) return null;

  /** Pixels retenus (coordonnées locales) : composantes entières ou découpées. */
  const chosen: number[] = [];
  let finder: number | undefined;
  if (kind === 'qr') {
    const parts = cands.filter((c) => c.y1 - c.y0 + 1 <= 1.15 * gh && c.x1 - c.x0 + 1 <= 1.15 * gw);
    // Grains isolés autour du QR (texture, poussière) : écartés par la densité
    // d'encre des lignes et colonnes, nettement plus forte dans le QR.
    const rows = new Float32Array(rh);
    const cols = new Float32Array(rw);
    for (const c of parts) for (const j of c.px) { rows[Math.floor(j / rw)]++; cols[j % rw]++; }
    const span = (a: Float32Array) => {
      const nz = Array.from(a).filter((v) => v > 0).sort((x, y) => x - y);
      if (!nz.length) return [0, a.length - 1];
      const cut = 0.2 * nz[Math.floor(nz.length * 0.75)];
      // Plus longue suite (tolérant de petits creux) au-dessus du seuil.
      let best: [number, number] = [0, a.length - 1];
      let bestLen = -1;
      let start = -1;
      let gap = 0;
      const maxGap = Math.max(3, Math.round(0.04 * a.length));
      for (let i = 0; i <= a.length; i++) {
        if (i < a.length && a[i] >= cut) {
          if (start < 0) start = i;
          gap = 0;
        } else if (start >= 0 && (++gap > maxGap || i === a.length)) {
          const end = i - gap;
          if (end - start > bestLen) { bestLen = end - start; best = [start, end]; }
          start = -1;
          gap = 0;
        }
      }
      return best;
    };
    const [ry0, ry1] = span(rows);
    const [rx0, rx1] = span(cols);
    const kept: Comp[] = [];
    for (const c of parts) {
      const cx = (c.x0 + c.x1) / 2;
      const cy = (c.y0 + c.y1) / 2;
      if (cx >= rx0 && cx <= rx1 && cy >= ry0 && cy <= ry1) { chosen.push(...c.px); kept.push(c); }
    }
    // Repères : les trois plus grands signes à peu près carrés (anneaux ou carrés).
    const sq = kept
      .filter((c) => { const a = (c.x1 - c.x0 + 1) / (c.y1 - c.y0 + 1); return a > 0.8 && a < 1.25; })
      .sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0))
      .slice(0, 3);
    if (sq.length === 3) {
      const ws = sq.map((c) => (c.x1 - c.x0 + c.y1 - c.y0 + 2) / 2).sort((a, b) => a - b);
      if (ws[2] < 1.25 * ws[0]) finder = ws[1];
    }
  } else {
    // Ligne de texte estimée sur les signes « normaux » (étroits, pas plus
    // hauts que la boîte) ; accents et points écartés par la hauteur médiane.
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    // Signes : pas plus hauts que la boîte (un logo voisin l'est), ni minuscules
    // (grains de texture, poussière). Les lettres séparées servent de
    // référence ; sur une photo floue elles peuvent toutes être soudées en blocs
    // larges : ces blocs servent alors à leur place.
    const sized = (c: Comp) => c.y1 - c.y0 + 1 <= 1.2 * gh && c.y1 - c.y0 + 1 >= 0.25 * gh;
    const groupLines = (pool: Comp[]) => {
      const ls: Comp[][] = [];
      const sp: Array<[number, number]> = [];
      for (const c of [...pool].sort((a2, b2) => (a2.y0 + a2.y1) - (b2.y0 + b2.y1))) {
        const cy = (c.y0 + c.y1) / 2;
        const i = sp.findIndex(([a2, b2]) => cy >= a2 && cy <= b2);
        if (i >= 0) {
          ls[i].push(c);
          sp[i] = [Math.min(sp[i][0], c.y0), Math.max(sp[i][1], c.y1)];
        } else {
          ls.push([c]);
          sp.push([c.y0, c.y1]);
        }
      }
      return { ls, sp };
    };
    const narrow = cands.filter((c) => sized(c) && c.x1 - c.x0 + 1 <= 0.6 * gw);
    let allGlyphs = narrow;
    let { ls: lines, sp: lineSpan } = groupLines(narrow);
    if (!lines.some((l) => l.length >= 2)) {
      allGlyphs = cands.filter((c) => sized(c) && c.x1 - c.x0 + 1 <= 1.05 * gw);
      ({ ls: lines, sp: lineSpan } = groupLines(allGlyphs));
    }
    let glyphs = allGlyphs;
    const others = new Set<Comp>();
    if (lines.length > 1) {
      const cy0 = core.y0 - r.y0;
      const cy1 = core.y1 - r.y0;
      const score = (k: number) => {
        // Recouvrement vertical avec la boîte de Gemini, pondéré par la largeur d'encre.
        const [a, b] = lineSpan[k];
        const ov = Math.max(0, Math.min(b, cy1) - Math.max(a, cy0));
        const ink = lines[k].reduce((s, c) => s + c.px.length, 0);
        return (ov / Math.max(1, b - a)) * Math.sqrt(ink);
      };
      let best = 0;
      for (let k = 1; k < lines.length; k++) if (score(k) > score(best)) best = k;
      glyphs = lines[best];
      // Signes des autres lignes de texte (au moins 3 signes : pas un accent isolé).
      lines.forEach((l, k) => { if (k !== best && l.length >= 3) l.forEach((c) => others.add(c)); });
    }
    const hMed = glyphs.length ? med(glyphs.map((c) => c.y1 - c.y0 + 1)) : 0;
    const body = glyphs.filter((c) => c.y1 - c.y0 + 1 >= 0.6 * hMed);
    if (body.length) {
      const mt = med(body.map((c) => c.y0));
      const mb = med(body.map((c) => c.y1));
      const lh = mb - mt + 1;
      const known = text.trim() !== '';
      const tallTop = !known || /[a-zà-ÿ]/.test(text) || ACCENT_TOP.test(text);
      const tallBot = !known || /[a-zà-ÿ]/.test(text) || DESCENDER.test(text);
      const bandTop = mt - (tallTop ? 0.45 : 0.08) * lh;
      const bandBot = mb + (tallBot ? 0.3 : 0.08) * lh;
      // Morceaux de la ligne : signes entiers dans la bande, ou partie dans la
      // ligne d'un signe soudé à un logo ou un filet qui la traverse.
      // Grains (texture, poussière) écartés : trop petits, ou isolés.
      const minArea = Math.max(6, 0.03 * hMed * hMed);
      type Piece = { px: number[]; x0: number; x1: number };
      const pieces: Piece[] = [];
      for (const c of cands) {
        if (others.has(c) || c.px.length < minArea) continue;
        if (c.y0 >= bandTop && c.y1 <= bandBot) {
          pieces.push({ px: c.px, x0: c.x0, x1: c.x1 });
        } else if (c.y0 < mt + 0.5 * lh && c.y1 > mt + 0.5 * lh) {
          const part = c.px.filter((j) => { const y = Math.floor(j / rw); return y >= mt && y <= mb; });
          if (!part.length) continue;
          const xs = part.map((j) => j % rw);
          pieces.push({ px: part, x0: Math.min(...xs), x1: Math.max(...xs) });
        }
      }
      // De proche en proche à partir des lettres de référence.
      let ex0 = Math.min(...body.map((c) => c.x0));
      let ex1 = Math.max(...body.map((c) => c.x1));
      const taken = new Set<Piece>();
      for (let grew = true; grew;) {
        grew = false;
        for (const pc of pieces) {
          if (taken.has(pc) || pc.x1 < ex0 - 0.6 * lh || pc.x0 > ex1 + 0.6 * lh) continue;
          taken.add(pc);
          if (pc.x0 < ex0) ex0 = pc.x0;
          if (pc.x1 > ex1) ex1 = pc.x1;
          grew = true;
        }
      }
      for (const pc of taken) chosen.push(...pc.px);
    } else {
      for (const c of cands) chosen.push(...c.px);
    }
  }
  if (!chosen.length) return null;

  const box: Rect = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
  const pixels: number[] = [];
  const acc: RGB = [0, 0, 0];
  let n = 0;
  for (const j of chosen) {
    const x = r.x0 + (j % rw);
    const y = r.y0 + Math.floor(j / rw);
    if (x < box.x0) box.x0 = x;
    if (x + 1 > box.x1) box.x1 = x + 1;
    if (y < box.y0) box.y0 = y;
    if (y + 1 > box.y1) box.y1 = y + 1;
    pixels.push(y * im.w + x);
    // Couleur : cœur des traits seulement (les bords sont mêlés au fond).
    if (D[j] > 0.8 * inkLevel) {
      const col = px(im, x, y);
      acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]; n++;
    }
  }

  return { box, ink: n ? [acc[0] / n, acc[1] / n, acc[2] / n] : ink0, pixels, finder };
}

// ---------------------------------------------------------------------------
// Effacement (remplissage « push-pull »)
// ---------------------------------------------------------------------------

function inpaint(im: Img, mask: Uint8Array, r: Rect) {
  const w = r.x1 - r.x0;
  const h = r.y1 - r.y0;
  if (w <= 0 || h <= 0) return;
  type Level = { w: number; h: number; c: Float32Array; wt: Float32Array };
  const L0: Level = { w, h, c: new Float32Array(w * h * 3), wt: new Float32Array(w * h) };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gi = (r.y0 + y) * im.w + (r.x0 + x);
      const li = y * w + x;
      if (mask[gi]) continue;
      L0.wt[li] = 1;
      L0.c[li * 3] = im.d[gi * 4];
      L0.c[li * 3 + 1] = im.d[gi * 4 + 1];
      L0.c[li * 3 + 2] = im.d[gi * 4 + 2];
    }
  }
  const levels: Level[] = [L0];
  while (levels[levels.length - 1].w > 1 || levels[levels.length - 1].h > 1) {
    const p = levels[levels.length - 1];
    const nw = Math.ceil(p.w / 2);
    const nh = Math.ceil(p.h / 2);
    const q: Level = { w: nw, h: nh, c: new Float32Array(nw * nh * 3), wt: new Float32Array(nw * nh) };
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sw = 0; let sr = 0; let sg = 0; let sb = 0;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const xx = 2 * x + dx; const yy = 2 * y + dy;
            if (xx >= p.w || yy >= p.h) continue;
            const i = yy * p.w + xx;
            const wv = p.wt[i];
            sw += wv; sr += p.c[i * 3] * wv; sg += p.c[i * 3 + 1] * wv; sb += p.c[i * 3 + 2] * wv;
          }
        }
        const o = y * nw + x;
        if (sw > 0) { q.c[o * 3] = sr / sw; q.c[o * 3 + 1] = sg / sw; q.c[o * 3 + 2] = sb / sw; }
        q.wt[o] = Math.min(1, sw);
      }
    }
    levels.push(q);
  }
  for (let li = levels.length - 2; li >= 0; li--) {
    const f = levels[li];
    const c = levels[li + 1];
    for (let y = 0; y < f.h; y++) {
      for (let x = 0; x < f.w; x++) {
        const i = y * f.w + x;
        const a = f.wt[i];
        if (a >= 1) continue;
        // Valeur du niveau grossier, interpolée (bilinéaire).
        const cx = Math.min(c.w - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
        const cy = Math.min(c.h - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
        const x0 = Math.floor(cx); const y0 = Math.floor(cy);
        const x1 = Math.min(c.w - 1, x0 + 1); const y1 = Math.min(c.h - 1, y0 + 1);
        const fx = cx - x0; const fy = cy - y0;
        for (let k = 0; k < 3; k++) {
          const v = (c.c[(y0 * c.w + x0) * 3 + k] * (1 - fx) + c.c[(y0 * c.w + x1) * 3 + k] * fx) * (1 - fy)
            + (c.c[(y1 * c.w + x0) * 3 + k] * (1 - fx) + c.c[(y1 * c.w + x1) * 3 + k] * fx) * fy;
          f.c[i * 3 + k] = f.c[i * 3 + k] * a + v * (1 - a);
        }
        f.wt[i] = 1;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gi = (r.y0 + y) * im.w + (r.x0 + x);
      if (!mask[gi]) continue;
      const li = y * w + x;
      im.d[gi * 4] = L0.c[li * 3];
      im.d[gi * 4 + 1] = L0.c[li * 3 + 1];
      im.d[gi * 4 + 2] = L0.c[li * 3 + 2];
    }
  }
}

function dilate(mask: Uint8Array, W: number, H: number, r: Rect, radius: number) {
  const src = mask.slice();
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      if (!src[y * W + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W || dx * dx + dy * dy > radius * radius) continue;
          mask[yy * W + xx] = 1;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Adaptation du modèle
// ---------------------------------------------------------------------------

const ACCENT_TOP = /[ÀÂÄÉÈÊËÎÏÔÖÙÛÜŸÁÍÓÚ]/;
const DESCENDER = /[gjpqyÇ,;]/;
const ROUND = /[0235689OQCGSoceas]/;

/** Ligne de base, corps et interlettrage d'un texte d'après sa boîte (mm). */
function fitText(
  text: string,
  box: { left: number; right: number; top: number; bottom: number },
  font: CardFont,
  weight: CardWeight,
  /** Faux si la boîte est approximative : sa largeur ne dit rien de l'interlettrage. */
  allowSpacing = true
): { y: number; size: number; spacing: number } {
  const s = text.trim() || 'X';
  const cap = CAP_HEIGHT[font];
  const hasLower = /[a-zà-ÿ]/.test(s);
  // Les signes ronds (O, 0, C, S…) dépassent légèrement la ligne de base et
  // la hauteur des capitales.
  const over = ROUND.test(s) ? 0.012 : 0;
  const top = (hasLower ? cap + 0.03 : cap) + (ACCENT_TOP.test(s) ? 0.21 : over);
  const desc = DESCENDER.test(s) ? 0.21 : over;
  const hMm = Math.max(0.5, box.bottom - box.top);
  let sizeMm = hMm / (top + desc);
  let sizePt = sizeMm / PT;
  const boxW = box.right - box.left;
  const w0 = canvasMeasure(s, font, weight, sizePt);
  let spacing = 0;
  if (s.length > 1 && boxW > w0 * 1.03 && allowSpacing) {
    spacing = Math.min(3, (boxW - w0) / (s.length - 1));
  } else if (w0 > boxW * 1.04) {
    // Police plus large que l'original : caler sur la largeur.
    sizePt *= boxW / w0;
    sizeMm = sizePt * PT;
  }
  return {
    y: Math.round((box.bottom - desc * sizeMm) * 100) / 100,
    size: Math.round(sizePt * 4) / 4,
    spacing: Math.round(spacing * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Reconnaissance de la police par la forme des lettres
// ---------------------------------------------------------------------------

/** Polices et graisses candidates (celles que le générateur sait dessiner). */
const FONT_CANDIDATES: Array<[CardFont, CardWeight[]]> = [
  ['montserrat', ['normal', 'medium', 'semibold', 'bold', 'extrabold']],
  ['helvetica', ['normal', 'bold']],
  ['oswald', ['normal', 'medium', 'semibold', 'bold']],
  ['times', ['normal', 'bold']],
  ['playfair', ['normal', 'bold']],
  ['courier', ['normal', 'bold']],
];

/** Échantillon d'encre relevé sur la carte : texte attendu et masque dans sa boîte. */
interface InkSample { text: string; mask: Uint8Array; gw: number; gh: number; aspect: number }

const GRID_H = 32;

/** Réduit un masque binaire (largeur w) à une grille gw × gh (cases encrées à plus de 50 %). */
function toGrid(inked: (x: number, y: number) => boolean, w: number, h: number, gw: number, gh: number): Uint8Array {
  const cnt = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1, Math.floor((y * gh) / h));
    for (let x = 0; x < w; x++) if (inked(x, y)) cnt[gy * gw + Math.min(gw - 1, Math.floor((x * gw) / w))]++;
  }
  const area = (w / gw) * (h / gh);
  const g = new Uint8Array(gw * gh);
  for (let i = 0; i < g.length; i++) g[i] = cnt[i] >= 0.5 * area ? 1 : 0;
  return g;
}

function inkSample(text: string, ink: InkAnalysis, imW: number): InkSample | null {
  const { box } = ink;
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  if (w < 8 || h < 6 || !text.trim()) return null;
  const local = new Uint8Array(w * h);
  for (const j of ink.pixels) {
    const x = (j % imW) - box.x0;
    const y = Math.floor(j / imW) - box.y0;
    if (x >= 0 && x < w && y >= 0 && y < h) local[y * w + x] = 1;
  }
  const gh = GRID_H;
  const gw = Math.max(4, Math.min(640, Math.round((gh * w) / h)));
  return { text: text.trim(), mask: toGrid((x, y) => local[y * w + x] === 1, w, h, gw, gh), gw, gh, aspect: w / h };
}

const renderCache = new Map<string, { a: Uint8Array; w: number; h: number } | null>();
/** Rendu d'un texte (masque alpha recadré sur l'encre). */
function renderText(text: string, font: CardFont, weight: CardWeight) {
  const key = `${font}|${weight}|${text}`;
  if (renderCache.has(key)) return renderCache.get(key)!;
  const size = 80;
  const [c, ctx] = newCanvas(Math.ceil(size * (text.length * 1.1 + 2)), size * 2);
  ctx.font = `${cssFontWeight(font, weight)} ${size}px ${cssFontFamily(font)}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  ctx.fillText(text, size * 0.5, size * 1.4);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width; let y0 = c.height; let x1 = -1; let y1 = -1;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] < 128) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  let out: { a: Uint8Array; w: number; h: number } | null = null;
  if (x1 >= x0) {
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const a = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = d[((y0 + y) * c.width + x0 + x) * 4 + 3] >= 128 ? 1 : 0;
    out = { a, w, h };
  }
  renderCache.set(key, out);
  return out;
}

/** Écart (0 = identique) entre l'encre relevée et le texte rendu dans une police. */
function shapeScore(s: InkSample, font: CardFont, weight: CardWeight): number {
  const r = renderText(s.text, font, weight);
  if (!r) return 9;
  const g = toGrid((x, y) => r.a[y * r.w + x] === 1, r.w, r.h, s.gw, s.gh);
  let inter = 0; let uni = 0;
  for (let i = 0; i < g.length; i++) { inter += g[i] & s.mask[i]; uni += g[i] | s.mask[i]; }
  const iou = uni ? inter / uni : 0;
  // Proportions : une police plus étroite ou plus large se trahit ici.
  const aspectErr = Math.abs(Math.log((r.w / r.h) / s.aspect));
  return 1 - iou + 1.2 * aspectErr;
}

/**
 * Police et graisse les plus proches de l'encre relevée. Une seule famille
 * pour l'ensemble des échantillons (une carte n'en mélange guère) ; la graisse
 * peut varier d'un échantillon à l'autre si l'écart est net.
 */
async function matchFont(
  samples: InkSample[],
  hint: CardFont | null
): Promise<{ font: CardFont; weights: CardWeight[]; score: number } | null> {
  if (!samples.length) return null;
  await ensureCssFonts(FONT_CANDIDATES.flatMap(([f, ws]) => ws.map((w) => [f, w] as [CardFont, CardWeight])));
  let best: { font: CardFont; weights: CardWeight[]; score: number } | null = null;
  for (const [font, ws] of FONT_CANDIDATES) {
    const sc = samples.map((s) => ws.map((w) => shapeScore(s, font, w)));
    // Graisse commune la meilleure, puis écart individuel s'il est net.
    let gi = 0;
    const tot = ws.map((_, i) => sc.reduce((a, row) => a + row[i], 0));
    for (let i = 1; i < ws.length; i++) if (tot[i] < tot[gi]) gi = i;
    const weights = sc.map((row) => {
      let bi = gi;
      for (let i = 0; i < ws.length; i++) if (row[i] < row[bi] - 0.08) bi = i;
      return ws[bi];
    });
    const score = sc.reduce((a, row, k) => a + row[ws.indexOf(weights[k])], 0) / samples.length - (font === hint ? 0.02 : 0);
    if (!best || score < best.score) best = { font, weights, score };
  }
  return best;
}

const FONT_NAMES: Record<CardFont, string> = {
  helvetica: 'Helvetica', times: 'Times', courier: 'Courier', montserrat: 'Montserrat', oswald: 'Oswald', playfair: 'Playfair Display',
};
const WEIGHT_NAMES: Record<CardWeight, string> = {
  normal: 'normal', medium: 'medium', semibold: 'semi-gras', bold: 'gras', extrabold: 'extra-gras',
};

/** Adapte le modèle aux éléments repérés sur la carte redressée et efface les données d'exemple. */
export async function adaptToCard(
  flat: Flattened,
  base: CardTemplate,
  progress: (msg: string) => void = () => {}
): Promise<{ template: CardTemplate; front: Blob; notes: string[] }> {
  const notes = [...flat.notes];
  progress('Repérage des éléments de la carte…');
  const layout = await analyze<LayoutResp>('layout', await toJpegB64(flat.card, 1400));
  progress('Mesure des polices et des couleurs…');

  const { w: Wmm } = cardSize(flat.orientation);
  const ctx = flat.card.getContext('2d', { willReadFrequently: true })!;
  const imageData = ctx.getImageData(0, 0, flat.card.width, flat.card.height);
  const im: Img = { d: imageData.data, w: imageData.width, h: imageData.height };
  const pxPerMm = im.w / Wmm;
  const cardBg = borderColor(im);

  const t = cloneTemplate(base);
  t.version = 2;
  t.orientation = flat.orientation;
  // La carte importée sert à relever les paramètres ; le fond est redessiné.
  t.useImage = false;
  t.bgColor = toHex(cardBg);
  t.bgColor2 = null;
  // Dégradé vertical : comparer une bande en haut et une bande en bas.
  const band = (f0: number, f1: number): RGB => {
    const acc: RGB = [0, 0, 0];
    let n = 0;
    for (let y = Math.round(im.h * f0); y < Math.round(im.h * f1); y += 2) {
      for (let x = Math.round(im.w * 0.03); x < Math.round(im.w * 0.97); x += 2) {
        const c = px(im, x, y);
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++;
      }
    }
    return n ? [acc[0] / n, acc[1] / n, acc[2] / n] : cardBg;
  };
  const topC = band(0.015, 0.06);
  const botC = band(0.94, 0.985);
  if (rgbDist(topC, botC) > 22) {
    t.bgColor = toHex(topC);
    t.bgColor2 = toHex(botC);
  }

  const els = (layout.elements || []).filter((e) => Array.isArray(e.box_2d) && e.box_2d.length === 4);
  const byRole = (role: Role) => els.find((e) => e.role === role) || null;
  const toRect = (e: LayoutEl): Rect => {
    let [ymin, xmin, ymax, xmax] = e.box_2d.map((v) => Math.min(1000, Math.max(0, v)));
    if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
    if (xmin > xmax) [xmin, xmax] = [xmax, xmin];
    return {
      x0: Math.floor((xmin / 1000) * im.w), x1: Math.ceil((xmax / 1000) * im.w),
      y0: Math.floor((ymin / 1000) * im.h), y1: Math.ceil((ymax / 1000) * im.h),
    };
  };
  const otherRects = (self: LayoutEl) => els.filter((e) => e !== self && e.role !== 'logo' && e.role !== 'other').map(toRect);

  const mask = new Uint8Array(im.w * im.h);
  const eraseRects: Rect[] = [];
  const colors: RGB[] = [];
  const found: string[] = [];

  /**
   * Mesure d'un texte. La boîte affinée sur les pixels est retenue si elle
   * est cohérente avec celle de Gemini ; sinon (photo, reflets, texture qui
   * brouillent l'encre) on garde la boîte de Gemini.
   */
  const approx: string[] = [];
  /** Boîte d'encre d'un texte, retenue si elle est cohérente avec celle de Gemini. */
  const shown = (e: LayoutEl) => (e.uppercase ? e.text.toLocaleUpperCase('fr-FR') : e.text).trim();
  const probes = new Map<LayoutEl, { box: Rect; ink: InkAnalysis | null }>();
  const probe = (e: LayoutEl) => {
    let p = probes.get(e);
    if (p) return p;
    const gem = toRect(e);
    let ink = analyzeElement(im, gem, otherRects(e), 'text', shown(e));
    if (ink) {
      const gh = gem.y1 - gem.y0;
      const gw = gem.x1 - gem.x0;
      const hR = (ink.box.y1 - ink.box.y0) / gh;
      const wR = (ink.box.x1 - ink.box.x0) / gw;
      const dy = Math.abs((ink.box.y0 + ink.box.y1) / 2 - (gem.y0 + gem.y1) / 2) / gh;
      if (!(hR >= 0.45 && hR <= 1.4 && wR >= 0.6 && wR <= 1.3 && dy < 0.6)) ink = null;
    }
    p = { box: ink ? ink.box : gem, ink };
    probes.set(e, p);
    return p;
  };

  // Police : reconnue sur la forme des lettres relevées (nom, matricule,
  // intitulés, validité), plutôt que sur la seule estimation de Gemini.
  const roleEls = (['name', 'matricule', 'matricule_label', 'validity_label', 'validity'] as Role[])
    .map(byRole).filter((e): e is LayoutEl => !!e && !!e.text.trim());
  const sampled = roleEls
    .map((e) => ({ e, s: probe(e).ink ? inkSample(shown(e), probe(e).ink!, im.w) : null }))
    .filter((x): x is { e: LayoutEl; s: InkSample } => !!x.s);
  const match = await matchFont(sampled.map((x) => x.s), (byRole('name') || byRole('matricule'))?.font ?? null);
  if (match) {
    const geminiFont = (byRole('name') || byRole('matricule'))?.font;
    sampled.forEach(({ e }, k) => { e.font = match.font; e.weight = match.weights[k]; });
    // Éléments non mesurés : même famille, graisse la plus fréquente.
    const freq = new Map<CardWeight, number>();
    match.weights.forEach((w) => freq.set(w, (freq.get(w) || 0) + 1));
    const mainW = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
    for (const e of roleEls) if (!sampled.some((x) => x.e === e)) { e.font = match.font; e.weight = mainW; }
    if (geminiFont && geminiFont !== match.font) {
      notes.push(`Police reconnue d'après la forme des lettres : ${FONT_NAMES[match.font]} (estimation initiale : ${FONT_NAMES[geminiFont]}).`);
    }
  }
  const ref = byRole('name') || byRole('matricule');
  if (ref) t.font = ref.font;
  await ensureCssFonts(els.map((e) => [e.font, e.weight] as [CardFont, CardWeight]));

  const measureText = (e: LayoutEl, label: string, ownFont = false) => {
    const { box, ink } = probe(e);
    const refined = !!ink;
    if (!refined) approx.push(label);
    if (ownFont && ink) {
      // Texte fixe : sa propre police (souvent différente des données).
      const smp = inkSample(shown(e), ink, im.w);
      if (smp) {
        let bestScore = Infinity;
        for (const [f, ws] of FONT_CANDIDATES) {
          for (const w of ws) {
            const sc = shapeScore(smp, f, w) - (f === t.font ? 0.03 : 0);
            if (sc < bestScore) { bestScore = sc; e.font = f; e.weight = w; }
          }
        }
      }
    }
    const mm = { left: box.x0 / pxPerMm, right: box.x1 / pxPerMm, top: box.y0 / pxPerMm, bottom: box.y1 / pxPerMm };
    const fit = fitText(shown(e), mm, e.font, e.weight, refined);
    const cx = (mm.left + mm.right) / 2;
    const align: CardAlign = Math.abs(cx - Wmm / 2) < 1.5 ? 'center' : e.align;
    const color = refined && ink ? toHex(ink.ink) : (fromHex(e.color) ? e.color.toUpperCase() : null);
    if (refined && ink) colors.push(ink.ink);
    else if (fromHex(e.color)) colors.push(fromHex(e.color)!);
    const el: TextEl = {
      show: true,
      x: Math.round((align === 'left' ? mm.left : align === 'right' ? mm.right : cx) * 100) / 100,
      y: fit.y,
      size: Math.min(36, Math.max(3, fit.size)),
      spacing: fit.spacing,
      font: e.font,
      weight: e.weight,
      color,
      align,
    };
    return { el, ink, box };
  };

  const textRole: Array<[Role, 'name' | 'mat' | 'val' | 'matLabel' | 'valLabel', string]> = [
    ['name', 'name', 'nom'], ['matricule', 'mat', 'matricule'], ['validity', 'val', 'validité'],
    ['matricule_label', 'matLabel', 'intitulé « matricule »'], ['validity_label', 'valLabel', 'intitulé « validité »'],
  ];
  for (const [role, key, label] of textRole) {
    const e = byRole(role);
    if (!e) {
      if (key === 'matLabel' || key === 'valLabel') t[key].show = false;
      continue;
    }
    const { el, ink, box } = measureText(e, label);
    if (key === 'matLabel' || key === 'valLabel') {
      // Intitulé fixe : redessiné, sauf si l'image importée sert de fond.
      t[key] = { ...el, inBackground: true };
      if (e.text.trim()) t[key === 'matLabel' ? 'matLabelText' : 'valLabelText'] = e.text.trim();
      continue;
    }
    t[key] = el;
    found.push(`${label} (${FONT_NAMES[el.font ?? t.font]} ${WEIGHT_NAMES[el.weight]}, ${el.size} pt)`);
    // Données d'exemple à effacer de l'image (utile si elle sert de fond).
    if (ink) {
      for (const j of ink.pixels) mask[j] = 1;
    } else {
      for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) mask[y * im.w + x] = 1;
    }
    eraseRects.push(box);
  }

  // Textes fixes (nom de l'association, « CARTE ADHÉRENT »…) : relevés pour
  // être redessinés.
  t.extras = els
    .filter((e) => e.role === 'static_text' && e.text.trim())
    .slice(0, 12)
    .flatMap((e) => {
      // Un bloc de plusieurs lignes : une entrée par ligne, réparties dans la boîte.
      const lines = e.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
      if (lines.length <= 1) {
        const { el } = measureText(e, `« ${e.text.trim()} »`, true);
        return [{ ...el, text: e.uppercase ? e.text.trim().toLocaleUpperCase('fr-FR') : e.text.trim(), inBackground: true }];
      }
      const [ymin, xmin, ymax, xmax] = e.box_2d;
      const hh = (ymax - ymin) / lines.length;
      return lines.map((line, i) => {
        const sub: LayoutEl = { ...e, text: line, box_2d: [Math.round(ymin + i * hh), xmin, Math.round(ymin + (i + 1) * hh), xmax] };
        const { el } = measureText(sub, `« ${line} »`);
        return { ...el, text: e.uppercase ? line.toLocaleUpperCase('fr-FR') : line, inBackground: true };
      });
    });

  // QR code
  const q = byRole('qr_code');
  if (q && layout.qr_style !== 'none') {
    const gem = toRect(q);
    let ink = analyzeElement(im, gem, otherRects(q), 'qr');
    if (ink) {
      const r = (ink.box.x1 - ink.box.x0) / (gem.x1 - gem.x0);
      const rh = (ink.box.y1 - ink.box.y0) / (gem.y1 - gem.y0);
      if (r < 0.7 || r > 1.25 || rh < 0.7 || rh > 1.25) { ink = null; approx.push('QR code'); }
    }
    const box = ink ? ink.box : gem;
    const size = Math.max(box.x1 - box.x0, box.y1 - box.y0) / pxPerMm;
    t.qr = {
      show: true,
      x: Math.round(((box.x0 + box.x1) / 2 / pxPerMm) * 100) / 100,
      y: Math.round((box.y0 / pxPerMm) * 100) / 100,
      size: Math.round(size * 100) / 100,
      color: ink ? toHex(ink.ink) : (fromHex(q.color) ? q.color.toUpperCase() : null),
      modules: layout.qr_style === 'squares' ? 'squares' : 'dots',
      finders: layout.qr_style === 'dots_round_finders' ? 'round' : 'square',
      content: base.qr.content,
      version: null,
    };
    // Densité : le repère fait 7 modules ; on en déduit la version du QR
    // d'origine pour imprimer un QR aussi fin.
    if (ink?.finder) {
      const nMod = (7 * (box.x1 - box.x0)) / ink.finder;
      const v = Math.round((nMod - 17) / 4);
      if (v >= 2 && v <= 20) {
        t.qr.version = v;
        notes.push(`QR d'origine : environ ${17 + 4 * v} modules de côté (version ${v}) ; densité reproduite.`);
      }
    }
    // QR : toute sa surface (points serrés), légèrement élargie.
    const m = Math.round(0.4 * pxPerMm);
    const er: Rect = { x0: Math.max(0, box.x0 - m), x1: Math.min(im.w, box.x1 + m), y0: Math.max(0, box.y0 - m), y1: Math.min(im.h, box.y1 + m) };
    for (let y = er.y0; y < er.y1; y++) for (let x = er.x0; x < er.x1; x++) mask[y * im.w + x] = 1;
    eraseRects.push(er);
    found.push(`QR code (${size.toFixed(1)} mm, ${t.qr.modules === 'dots' ? 'points' : 'carrés'}, repères ${t.qr.finders === 'round' ? 'ronds' : 'carrés'})`);
  } else {
    t.qr.show = false;
    notes.push('Pas de QR code sur le modèle : aucun n\'est ajouté (activable dans les réglages).');
  }

  // Couleur générale = encre la plus fréquente ; couleurs proches fusionnées.
  if (colors.length) {
    t.textColor = toHex(colors[0]);
    const main = colors[0];
    for (const key of ['name', 'matLabel', 'mat', 'valLabel', 'val'] as const) {
      const c = fromHex(t[key].color || '');
      if (c && rgbDist(c, main) < 30) t[key].color = null;
    }
    for (const e of t.extras) {
      const c = fromHex(e.color || '');
      if (c && rgbDist(c, main) < 30) e.color = null;
    }
    // Points du QR très fins : sur une photo leur couleur se mêle au fond.
    // Si elle est entre le fond et l'encre du texte, c'est la même encre.
    const qc = fromHex(t.qr.color || '');
    if (qc) {
      const bg = fromHex(t.bgColor2 ? toHex([0, 1, 2].map((k) => (fromHex(t.bgColor)![k] + fromHex(t.bgColor2!)![k]) / 2) as RGB) : t.bgColor)!;
      const L = rgbDist(main, bg);
      const u = L ? ((qc[0] - bg[0]) * (main[0] - bg[0]) + (qc[1] - bg[1]) * (main[1] - bg[1]) + (qc[2] - bg[2]) * (main[2] - bg[2])) / (L * L) : 0;
      const off = rgbDist(qc, [0, 1, 2].map((k) => bg[k] + u * (main[k] - bg[k])) as RGB);
      if (rgbDist(qc, main) < 30 || (u > 0.3 && off < 40)) t.qr.color = null;
    }
  }

  progress('Effacement des données d\'exemple…');
  const pad = Math.round(0.15 * pxPerMm);
  for (const r of eraseRects) {
    dilate(mask, im.w, im.h, r, Math.max(2, pad));
    const big: Rect = {
      x0: Math.max(0, r.x0 - 40), x1: Math.min(im.w, r.x1 + 40),
      y0: Math.max(0, r.y0 - 40), y1: Math.min(im.h, r.y1 + 40),
    };
    inpaint(im, mask, big);
  }
  ctx.putImageData(imageData, 0, 0);
  const front = await canvasToBlob(flat.card);

  if (found.length) notes.push(`Repéré : ${found.join(' ; ')}.`);
  const labels = [byRole('matricule_label'), byRole('validity_label')].filter(Boolean);
  if (labels.length) notes.push(`Intitulés relevés : ${labels.map((l) => `« ${l!.text.trim()} »`).join(', ')}.`);
  if (t.extras.length) notes.push(`Textes fixes relevés : ${t.extras.map((e) => `« ${e.text} »`).join(', ')}.`);
  if (els.some((e) => e.role === 'logo')) {
    notes.push('Logo ou motif détecté : il n\'est pas redessiné. Pour le garder, cochez « Utiliser l\'image importée comme fond » (de préférence avec le fichier du graphiste).');
  }
  notes.push(t.bgColor2 ? `Fond : dégradé ${t.bgColor} → ${t.bgColor2}.` : `Fond : couleur ${t.bgColor}.`);
  if (approx.length) notes.push(`Mesure approximative (image peu nette) pour : ${approx.join(', ')}. Vérifiez l'aperçu.`);
  if (!byRole('name')) notes.push('Nom non repéré : position par défaut, à ajuster.');
  if (!byRole('matricule')) notes.push('Matricule non repéré : position par défaut, à ajuster.');
  if (!byRole('validity')) notes.push('Validité non repérée : position par défaut, à ajuster.');
  if (flat.isPhoto) {
    notes.push('Paramètres relevés sur une photo : vérifiez l\'aperçu. Le fichier du graphiste donne des mesures plus précises.');
  }
  t.analysis = {
    summary: layout.summary || '',
    isPhoto: flat.isPhoto,
    model: layout.model || flat.model,
    at: new Date().toISOString(),
    notes,
  };
  return { template: t, front, notes };
}

/** Chaîne complète : fichier importé → modèle adapté + fonds redressés. */
export async function autoTemplateFromFile(
  file: File,
  base: CardTemplate,
  progress: (msg: string) => void = () => {}
): Promise<AutoTemplateResult> {
  progress('Lecture du fichier…');
  const pages = await rasterize(file, file.name);
  progress('Détection de la carte et du format…');
  const flat = await flatten(pages[0]);
  const { template, front, notes } = await adaptToCard(flat, base, progress);
  let back: Blob | null = null;
  if (pages[1]) {
    progress('Redressement du verso…');
    back = await canvasToBlob((await flatten(pages[1])).card);
  }
  const source = await canvasToBlob(pages[0], 'image/jpeg', 0.92);
  return { template, front, back, source, notes };
}

/** Verso seul : détourage et redressement, sans analyse de mise en page. */
export async function flattenFile(file: File): Promise<{ blob: Blob; orientation: CardOrientation }> {
  const pages = await rasterize(file, file.name);
  const flat = await flatten(pages[0]);
  return { blob: await canvasToBlob(flat.card), orientation: flat.orientation };
}

/**
 * Import sans analyse (clé Gemini absente, analyse impossible) : l'image est
 * simplement mise au format CR80, dans son sens (portrait ou paysage).
 */
export async function plainImport(file: File): Promise<{ blob: Blob; orientation: CardOrientation }> {
  const [src] = await rasterize(file, file.name);
  const orientation: CardOrientation = src.height >= src.width ? 'portrait' : 'landscape';
  const [w, h] = orientation === 'portrait' ? [OUT_SHORT_PX, OUT_LONG_PX] : [OUT_LONG_PX, OUT_SHORT_PX];
  const [c, ctx] = newCanvas(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  return { blob: await canvasToBlob(c), orientation };
}
