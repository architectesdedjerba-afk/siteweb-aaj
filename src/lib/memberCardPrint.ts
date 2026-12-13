/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Générateur des cartes de membre AAJ à envoyer à l'imprimerie.
 *
 * Gabarit par défaut (celui que la connexion par carte s'attend à voir,
 * cf. api/lib/card_login.php) : carte PVC portrait au format CR80
 * (53,98 × 85,6 mm), fond bleu marine, texte argent métallisé :
 *   - en haut, le NOM COMPLET en capitales ;
 *   - « MATRICULE » puis le code AAJ000000A ;
 *   - « VALIDITÉ » puis les années (ex. 2026-2027) ;
 *   - en bas, un QR code en points dont les trois repères sont des cercles.
 *
 * Le modèle de la carte actuellement utilisée peut être importé (recto et
 * verso, image ou PDF) : il sert alors de fond, et les positions des données
 * variables sont réglables. Il est enregistré dans config/memberCardTemplate,
 * les images en fichiers privés (lisibles par les administrateurs seulement).
 *
 * Les données variables sont dessinées en vectoriel (jsPDF).
 */

import QRCode from 'qrcode';
import { api } from './api';

export const CARD_W = 53.98;
export const CARD_H = 85.6;
/** Fond perdu demandé par la plupart des imprimeurs. */
export const BLEED = 2;
/** 1 pt en mm. */
export const PT = 25.4 / 72;

export interface PrintCard {
  name: string;
  matricule: string;
  validity: string;
}

export interface CardTemplate {
  /** Fond du recto importé (fichier privé /api/files/{id}). */
  frontId: string | null;
  frontUrl: string | null;
  /** Verso importé, identique pour toutes les cartes. */
  backId: string | null;
  backUrl: string | null;
  bgColor: string;
  textColor: string;
  showLabels: boolean;
  /** Décalage horizontal du bloc de texte et du QR (mm, + vers la droite). */
  offsetX: number;
  // Positions verticales (mm depuis le haut, centre du texte) et tailles (pt).
  nameY: number;
  nameSize: number;
  matLabelY: number;
  matValueY: number;
  matSize: number;
  valLabelY: number;
  valValueY: number;
  valSize: number;
  labelSize: number;
  /** QR : côté et haut, en mm. */
  qrSize: number;
  qrTop: number;
}

export const DEFAULT_TEMPLATE: CardTemplate = {
  frontId: null,
  frontUrl: null,
  backId: null,
  backUrl: null,
  bgColor: '#0B1F3A',
  textColor: '#C9CED6',
  showLabels: true,
  offsetX: 0,
  nameY: 14,
  nameSize: 11,
  matLabelY: 30,
  matValueY: 37,
  matSize: 14,
  valLabelY: 46,
  valValueY: 52.5,
  valSize: 12,
  labelSize: 6.5,
  qrSize: 22,
  qrTop: 58,
};

export const NAME_MARGIN_X = 5;

/** Années d'adhésion par défaut : année en cours – suivante. */
export function defaultValidity(d = new Date()): string {
  const y = d.getFullYear();
  return `${y}-${y + 1}`;
}

export const VALIDITY_RE = /^(\d{4})\s*[-/–]\s*(\d{4})$/;

export function normalizeValidity(v: string): string | null {
  const m = v.trim().match(VALIDITY_RE);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (b < a || b - a > 1) return null;
  return `${a}-${b}`;
}

export const printedName = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('fr-FR');

// ---------------------------------------------------------------------------
// Modèle enregistré
// ---------------------------------------------------------------------------

const TEMPLATE_DOC_ID = 'memberCardTemplate';

const sanitizeTemplate = (raw: Record<string, unknown> | null | undefined): CardTemplate => {
  const t: CardTemplate = { ...DEFAULT_TEMPLATE };
  if (!raw) return t;
  for (const k of Object.keys(DEFAULT_TEMPLATE) as Array<keyof CardTemplate>) {
    const v = raw[k];
    const def = DEFAULT_TEMPLATE[k];
    if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) (t as any)[k] = v;
    else if (typeof def === 'boolean' && typeof v === 'boolean') (t as any)[k] = v;
    else if ((typeof def === 'string' || def === null) && (typeof v === 'string' || v === null)) (t as any)[k] = v;
  }
  return t;
};

export async function loadCardTemplate(): Promise<CardTemplate> {
  try {
    const res = await api.get('config', TEMPLATE_DOC_ID);
    return sanitizeTemplate(res.item);
  } catch (err: any) {
    if (err?.status === 404) return { ...DEFAULT_TEMPLATE };
    throw err;
  }
}

export async function saveCardTemplate(t: CardTemplate): Promise<CardTemplate> {
  const payload = { ...t } as Record<string, unknown>;
  try {
    return sanitizeTemplate((await api.update('config', TEMPLATE_DOC_ID, payload)).item);
  } catch (err: any) {
    if (err?.status === 404) {
      return sanitizeTemplate((await api.create('config', { id: TEMPLATE_DOC_ID, ...payload })).item);
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Import de la carte actuelle (image ou PDF) → PNG portrait au format carte
// ---------------------------------------------------------------------------

/** Résolution d'import : ~600 dpi sur la largeur de la carte. */
const IMPORT_WIDTH_PX = 1276;

const canvasToBlob = (c: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Conversion impossible.'))), 'image/png')
  );

/** Met une source à la taille de la carte (portrait), en pivotant si elle est en paysage. */
function toCardCanvas(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const landscape = w > h;
  const outW = IMPORT_WIDTH_PX;
  const outH = Math.round((IMPORT_WIDTH_PX * CARD_H) / CARD_W);
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  if (landscape) {
    ctx.translate(outW, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(src, 0, 0, w, h, 0, 0, outH, outW);
  } else {
    ctx.drawImage(src, 0, 0, w, h, 0, 0, outW, outH);
  }
  return c;
}

/** Pivote un PNG déjà importé de 180° (carte à l'envers). */
export async function rotateImage180(url: string): Promise<Blob> {
  const bmp = await createImageBitmap(await (await fetch(url, { credentials: 'same-origin' })).blob());
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width, c.height);
  ctx.rotate(Math.PI);
  ctx.drawImage(bmp, 0, 0);
  return canvasToBlob(c);
}

/**
 * Convertit le fichier importé en PNG(s) au format carte. Un PDF donne une
 * image par page (2 au plus : recto puis verso).
 */
export async function importCardFile(file: File): Promise<Blob[]> {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const out: Blob[] = [];
    for (let p = 1; p <= Math.min(2, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const scale = (IMPORT_WIDTH_PX * 1.2) / Math.min(base.width, base.height);
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width);
      c.height = Math.ceil(vp.height);
      await page.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
      out.push(await canvasToBlob(toCardCanvas(c, c.width, c.height)));
    }
    return out;
  }
  if (!file.type.startsWith('image/')) throw new Error('Formats acceptés : PNG, JPG, WEBP ou PDF.');
  const bmp = await createImageBitmap(file);
  return [await canvasToBlob(toCardCanvas(bmp, bmp.width, bmp.height))];
}

/** Couleur moyenne des bords d'une image (pour le fond perdu). */
export async function edgeColor(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 100;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (x > 1 && x < c.width - 2 && y > 1 && y < c.height - 2) continue;
      const i = (y * c.width + x) * 4;
      r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    }
  }
  const h = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

// ---------------------------------------------------------------------------
// QR code à points
// ---------------------------------------------------------------------------

export interface QrShape {
  /** Taille d'un module en mm. */
  cell: number;
  dots: Array<{ x: number; y: number; r: number }>;
  finders: Array<{ x: number; y: number; ring: number; ringWidth: number; dot: number }>;
}

/** QR « à points » avec repères circulaires, dans un carré de `size` mm. */
export function qrShape(text: string, size: number, left: number, top: number): QrShape {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const cell = size / n;
  const inFinder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const dots: QrShape['dots'] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (inFinder(r, c) || !qr.modules.get(r, c)) continue;
      dots.push({ x: left + (c + 0.5) * cell, y: top + (r + 0.5) * cell, r: cell * 0.42 });
    }
  }
  const finders = [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ].map(([r, c]) => ({
    x: left + (c + 3.5) * cell,
    y: top + (r + 3.5) * cell,
    ring: cell * 3, // rayon au milieu du trait (anneau de 1 module d'épaisseur)
    ringWidth: cell,
    dot: cell * 1.5,
  }));
  return { cell, dots, finders };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

type Pdf = import('jspdf').jsPDF;

interface LoadedImage { data: string; }
interface Assets { front: LoadedImage | null; back: LoadedImage | null; }

const hex = (h: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h.trim());
  const s = m ? m[1] : '000000';
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
};

async function loadImage(url: string | null): Promise<LoadedImage | null> {
  if (!url) return null;
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error('Impossible de charger le modèle de carte importé.');
  const blob = await res.blob();
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return { data };
}

const loadAssets = async (t: CardTemplate): Promise<Assets> => ({
  front: await loadImage(t.frontUrl),
  back: await loadImage(t.backUrl),
});

/** Ajuste la taille (et au besoin passe sur 2 lignes) pour tenir dans la largeur. */
function fitName(pdf: Pdf, name: string, maxW: number, maxSize: number): { lines: string[]; size: number } {
  pdf.setFont('helvetica', 'bold');
  for (let size = maxSize; size >= maxSize * 0.68; size -= 0.5) {
    pdf.setFontSize(size);
    if (pdf.getTextWidth(name) <= maxW) return { lines: [name], size };
  }
  const words = name.split(' ');
  if (words.length > 1) {
    // Coupure la plus équilibrée.
    let best = 1;
    let bestDiff = Infinity;
    for (let i = 1; i < words.length; i++) {
      const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    const lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
    for (let size = maxSize * 0.9; size >= 6; size -= 0.5) {
      pdf.setFontSize(size);
      if (lines.every((l) => pdf.getTextWidth(l) <= maxW)) return { lines, size };
    }
    return { lines, size: 6 };
  }
  return { lines: [name], size: Math.max(6, maxSize * 0.65) };
}

/** Texte centré avec interlettrage (jsPDF ne compte pas charSpace en align: center). */
function centered(pdf: Pdf, text: string, cx: number, y: number, charSpace = 0) {
  const w = pdf.getTextWidth(text) + charSpace * (text.length - 1);
  pdf.text(text, cx - w / 2, y, { baseline: 'middle', charSpace });
}

function drawBackground(pdf: Pdf, t: CardTemplate, img: LoadedImage | null, ox: number, oy: number, bleed: number) {
  pdf.setFillColor(...hex(t.bgColor));
  pdf.rect(ox - bleed, oy - bleed, CARD_W + 2 * bleed, CARD_H + 2 * bleed, 'F');
  if (img) pdf.addImage(img.data, 'PNG', ox, oy, CARD_W, CARD_H, undefined, 'FAST');
}

function drawFront(pdf: Pdf, t: CardTemplate, a: Assets, card: PrintCard, ox: number, oy: number, bleed: number) {
  const cx = ox + CARD_W / 2 + t.offsetX;
  drawBackground(pdf, t, a.front, ox, oy, bleed);

  const color = hex(t.textColor);
  pdf.setTextColor(...color);
  pdf.setFillColor(...color);
  pdf.setDrawColor(...color);

  // Nom
  const name = printedName(card.name);
  const { lines, size } = fitName(pdf, name, CARD_W - 2 * NAME_MARGIN_X, t.nameSize);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(size);
  const lineH = size * PT * 1.2;
  const firstY = lines.length === 1 ? oy + t.nameY : oy + t.nameY - lineH / 2;
  lines.forEach((l, i) => pdf.text(l, cx, firstY + i * lineH, { align: 'center', baseline: 'middle' }));

  // Matricule
  if (t.showLabels) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(t.labelSize);
    centered(pdf, 'MATRICULE', cx, oy + t.matLabelY, 0.6);
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(t.matSize);
  centered(pdf, card.matricule.toUpperCase(), cx, oy + t.matValueY, 0.3);

  // Validité
  if (t.showLabels) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(t.labelSize);
    centered(pdf, 'VALIDITÉ', cx, oy + t.valLabelY, 0.6);
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(t.valSize);
  centered(pdf, card.validity, cx, oy + t.valValueY, 0.3);

  // QR code
  if (t.qrSize > 0) {
    const qr = qrShape(card.matricule.toUpperCase(), t.qrSize, cx - t.qrSize / 2, oy + t.qrTop);
    for (const d of qr.dots) pdf.circle(d.x, d.y, d.r, 'F');
    for (const f of qr.finders) {
      pdf.setLineWidth(f.ringWidth);
      pdf.circle(f.x, f.y, f.ring, 'S');
      pdf.circle(f.x, f.y, f.dot, 'F');
    }
  }
}

/** Traits de coupe autour d'une carte (hors fond perdu). */
function cropMarks(pdf: Pdf, ox: number, oy: number, bleed: number) {
  const len = 3;
  const gap = bleed + 0.5;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.15);
  for (const x of [ox, ox + CARD_W]) {
    pdf.line(x, oy - gap - len, x, oy - gap);
    pdf.line(x, oy + CARD_H + gap, x, oy + CARD_H + gap + len);
  }
  for (const y of [oy, oy + CARD_H]) {
    pdf.line(ox - gap - len, y, ox - gap, y);
    pdf.line(ox + CARD_W + gap, y, ox + CARD_W + gap + len, y);
  }
}

/**
 * Fichier pour l'imprimeur : au format carte + 2 mm de fond perdu de chaque
 * côté (57,98 × 89,6 mm). Une page par carte, ou recto puis verso si un verso
 * a été importé.
 */
export async function buildPrinterPdf(cards: PrintCard[], t: CardTemplate = DEFAULT_TEMPLATE): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const a = await loadAssets(t);
  const w = CARD_W + 2 * BLEED;
  const h = CARD_H + 2 * BLEED;
  const pdf = new jsPDF({ unit: 'mm', format: [w, h], orientation: 'portrait' });
  pdf.setProperties({ title: 'Cartes de membre AAJ — fichier imprimeur', creator: 'AAJ' });
  let first = true;
  const page = () => { if (!first) pdf.addPage([w, h], 'portrait'); first = false; };
  for (const c of cards) {
    page();
    drawFront(pdf, t, a, c, BLEED, BLEED, BLEED);
    if (a.back) {
      page();
      drawBackground(pdf, t, a.back, BLEED, BLEED, BLEED);
    }
  }
  return pdf.output('blob');
}

/** Planche A4 de contrôle (9 rectos par page) avec traits de coupe. */
export async function buildProofSheetPdf(cards: PrintCard[], t: CardTemplate = DEFAULT_TEMPLATE): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const a = await loadAssets(t);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  pdf.setProperties({ title: 'Cartes de membre AAJ — planche de contrôle', creator: 'AAJ' });
  const cols = 3;
  const rows = 3;
  const gx = 8;
  const gy = 6;
  const left = (210 - (cols * CARD_W + (cols - 1) * gx)) / 2;
  const top = (297 - (rows * CARD_H + (rows - 1) * gy)) / 2 + 3;
  const perPage = cols * rows;
  cards.forEach((c, i) => {
    const k = i % perPage;
    if (i > 0 && k === 0) pdf.addPage('a4', 'portrait');
    if (k === 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(90, 90, 90);
      pdf.text(
        `Cartes AAJ — planche ${Math.floor(i / perPage) + 1}/${Math.ceil(cards.length / perPage)} — format CR80 53,98 × 85,6 mm — à l'échelle 100 %`,
        105, 8, { align: 'center' }
      );
    }
    const ox = left + (k % cols) * (CARD_W + gx);
    const oy = top + Math.floor(k / cols) * (CARD_H + gy);
    drawFront(pdf, t, a, c, ox, oy, 0);
    cropMarks(pdf, ox, oy, 0);
  });
  return pdf.output('blob');
}

/** Données variables pour un imprimeur qui compose lui-même (CSV UTF-8, « ; »). */
export function buildCsv(cards: PrintCard[]): Blob {
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [
    'NOM;MATRICULE;VALIDITE;QR',
    ...cards.map((c) =>
      [printedName(c.name), c.matricule.toUpperCase(), c.validity, c.matricule.toUpperCase()].map(esc).join(';')
    ),
  ];
  return new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}
