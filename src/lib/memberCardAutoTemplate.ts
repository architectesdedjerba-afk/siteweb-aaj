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
}

/**
 * Isole les signes d'un élément autour de sa boîte approximative `core` :
 * séparation encre / fond (k-moyennes à 2 classes), puis composantes
 * connexes. On ne garde que les composantes centrées dans la boîte et de
 * taille compatible : un logo ou un filet qui traverse la zone, ou un texte
 * fixe voisin (`avoid`), n'est pas pris pour l'élément.
 */
export function analyzeElement(im: Img, core: Rect, cardBg: RGB, avoid: Rect[], kind: 'text' | 'qr'): InkAnalysis | null {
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

  // 1. Encre / fond.
  const pts: RGB[] = [];
  const step = Math.max(1, Math.round(Math.sqrt((rw * rh) / 8000)));
  for (let y = r.y0; y < r.y1; y += step) for (let x = r.x0; x < r.x1; x += step) pts.push(px(im, x, y));
  if (pts.length < 20) return null;
  const lum = (c: RGB) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  let c1 = pts.reduce((a, b) => (lum(b) < lum(a) ? b : a));
  let c2 = pts.reduce((a, b) => (lum(b) > lum(a) ? b : a));
  for (let it = 0; it < 10; it++) {
    const s1: RGB = [0, 0, 0]; const s2: RGB = [0, 0, 0];
    let n1 = 0; let n2 = 0;
    for (const p of pts) {
      if (rgbDist(p, c1) <= rgbDist(p, c2)) { s1[0] += p[0]; s1[1] += p[1]; s1[2] += p[2]; n1++; }
      else { s2[0] += p[0]; s2[1] += p[1]; s2[2] += p[2]; n2++; }
    }
    if (n1) c1 = [s1[0] / n1, s1[1] / n1, s1[2] / n1];
    if (n2) c2 = [s2[0] / n2, s2[1] / n2, s2[2] / n2];
  }
  const [ink, paper] = rgbDist(c1, cardBg) > rgbDist(c2, cardBg) ? [c1, c2] : [c2, c1];
  const contrast = rgbDist(ink, paper);
  if (contrast < 35) return null;

  // 2. Masque d'encre et composantes connexes (8-voisinage).
  const m = new Uint8Array(rw * rh);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const c = px(im, r.x0 + x, r.y0 + y);
      if (rgbDist(c, ink) < rgbDist(c, paper)) m[y * rw + x] = 1;
    }
  }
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
  if (kind === 'qr') {
    for (const c of cands) {
      if (c.y1 - c.y0 + 1 > 1.15 * gh || c.x1 - c.x0 + 1 > 1.15 * gw) continue;
      chosen.push(...c.px);
    }
  } else {
    // Ligne de texte estimée sur les signes « normaux » (étroits, pas plus
    // hauts que la boîte) ; accents et points écartés par la hauteur médiane.
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const glyphs = cands.filter((c) => c.y1 - c.y0 + 1 <= 1.2 * gh && c.x1 - c.x0 + 1 <= 0.6 * gw);
    const hMed = glyphs.length ? med(glyphs.map((c) => c.y1 - c.y0 + 1)) : 0;
    const body = glyphs.filter((c) => c.y1 - c.y0 + 1 >= 0.6 * hMed);
    if (body.length) {
      const mt = med(body.map((c) => c.y0));
      const mb = med(body.map((c) => c.y1));
      const lh = mb - mt + 1;
      const bandTop = mt - 0.45 * lh;
      const bandBot = mb + 0.3 * lh;
      for (const c of cands) {
        if (c.y0 >= bandTop && c.y1 <= bandBot) {
          chosen.push(...c.px);
        } else if (c.y0 < mt + 0.5 * lh && c.y1 > mt + 0.5 * lh) {
          // Signe soudé à un logo ou un filet qui traverse la ligne : ne
          // garder que sa partie dans la ligne de texte.
          for (const j of c.px) {
            const y = Math.floor(j / rw);
            if (y >= mt && y <= mb) chosen.push(j);
          }
        }
      }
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
    const col = px(im, x, y);
    if (rgbDist(col, ink) < contrast * 0.35) { acc[0] += col[0]; acc[1] += col[1]; acc[2] += col[2]; n++; }
  }

  return { box, ink: n ? [acc[0] / n, acc[1] / n, acc[2] / n] : ink, pixels };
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
  weight: CardWeight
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
  if (s.length > 1 && boxW > w0) {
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

const FONT_NAMES: Record<CardFont, string> = {
  helvetica: 'Helvetica', times: 'Times', courier: 'Courier', montserrat: 'Montserrat', oswald: 'Oswald', playfair: 'Playfair Display',
};
const WEIGHT_NAMES: Record<CardWeight, string> = { normal: 'normal', bold: 'gras', extrabold: 'extra-gras' };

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

  // Police générale : celle du nom (ou du matricule).
  const ref = byRole('name') || byRole('matricule');
  if (ref) t.font = ref.font;
  await ensureCssFonts(els.map((e) => [e.font, e.weight] as [CardFont, CardWeight]));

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
  const measureText = (e: LayoutEl, label: string) => {
    const gem = toRect(e);
    const ink = analyzeElement(im, gem, cardBg, otherRects(e), 'text');
    let box = gem;
    let refined = false;
    if (ink) {
      const gh = gem.y1 - gem.y0;
      const gw = gem.x1 - gem.x0;
      const hR = (ink.box.y1 - ink.box.y0) / gh;
      const wR = (ink.box.x1 - ink.box.x0) / gw;
      const dy = Math.abs((ink.box.y0 + ink.box.y1) / 2 - (gem.y0 + gem.y1) / 2) / gh;
      if (hR >= 0.55 && hR <= 1.3 && wR >= 0.6 && wR <= 1.25 && dy < 0.5) {
        box = ink.box;
        refined = true;
      }
    }
    if (!refined) approx.push(label);
    const mm = { left: box.x0 / pxPerMm, right: box.x1 / pxPerMm, top: box.y0 / pxPerMm, bottom: box.y1 / pxPerMm };
    const fit = fitText(e.uppercase ? e.text.toLocaleUpperCase('fr-FR') : e.text, mm, e.font, e.weight);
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
    return { el, ink: refined ? ink : null, box };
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
        const { el } = measureText(e, `« ${e.text.trim()} »`);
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
    let ink = analyzeElement(im, gem, cardBg, otherRects(q), 'qr');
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
    };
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
    const qc = fromHex(t.qr.color || '');
    if (qc && rgbDist(qc, main) < 30) t.qr.color = null;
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
