/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Générateur des cartes de membre AAJ à envoyer à l'imprimerie.
 *
 * Gabarit (le même que celui que la connexion par carte s'attend à voir,
 * cf. api/lib/card_login.php) : carte PVC portrait au format CR80
 * (53,98 × 85,6 mm), fond bleu marine, texte argent métallisé :
 *   - en haut, le NOM COMPLET en capitales ;
 *   - « MATRICULE » puis le code AAJ000000A ;
 *   - « VALIDITÉ » puis les années (ex. 2026-2027) ;
 *   - en bas, un QR code en points dont les trois repères sont des cercles.
 *
 * Tout est dessiné en vectoriel (jsPDF) pour une impression nette.
 */

import QRCode from 'qrcode';

export const CARD_W = 53.98;
export const CARD_H = 85.6;
/** Fond perdu demandé par la plupart des imprimeurs. */
export const BLEED = 2;

export const CARD_NAVY = '#0B1F3A';
export const CARD_SILVER = '#C9CED6';

export interface PrintCard {
  name: string;
  matricule: string;
  validity: string;
}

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
// Géométrie commune (aperçu SVG + PDF), en mm, origine = coin haut-gauche
// de la carte (hors fond perdu).
// ---------------------------------------------------------------------------

export const LAYOUT = {
  marginX: 5,
  nameY: 14,
  matLabelY: 30,
  matValueY: 37,
  valLabelY: 46,
  valValueY: 52.5,
  qrSize: 22,
  qrTop: 58,
};

export interface QrShape {
  /** Taille d'un module en mm. */
  cell: number;
  dots: Array<{ x: number; y: number; r: number }>;
  finders: Array<{ x: number; y: number; ring: number; ringWidth: number; dot: number }>;
}

/** QR « à points » avec repères circulaires, centré dans un carré de `size` mm. */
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

const hex = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
];

/** Ajuste la taille (et au besoin passe sur 2 lignes) pour tenir dans la largeur. */
function fitName(pdf: Pdf, name: string, maxW: number): { lines: string[]; size: number } {
  pdf.setFont('helvetica', 'bold');
  for (let size = 11; size >= 7.5; size -= 0.5) {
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
    for (let size = 10; size >= 6; size -= 0.5) {
      pdf.setFontSize(size);
      if (lines.every((l) => pdf.getTextWidth(l) <= maxW)) return { lines, size };
    }
    return { lines, size: 6 };
  }
  return { lines: [name], size: 7 };
}

/** Texte centré avec interlettrage (jsPDF ne compte pas charSpace en align: center). */
function centered(pdf: Pdf, text: string, cx: number, y: number, charSpace = 0) {
  const w = pdf.getTextWidth(text) + charSpace * (text.length - 1);
  pdf.text(text, cx - w / 2, y, { baseline: 'middle', charSpace });
}

function drawCard(pdf: Pdf, card: PrintCard, ox: number, oy: number, bleed: number) {
  const L = LAYOUT;
  const cx = ox + CARD_W / 2;

  pdf.setFillColor(...hex(CARD_NAVY));
  pdf.rect(ox - bleed, oy - bleed, CARD_W + 2 * bleed, CARD_H + 2 * bleed, 'F');

  pdf.setTextColor(...hex(CARD_SILVER));
  pdf.setFillColor(...hex(CARD_SILVER));
  pdf.setDrawColor(...hex(CARD_SILVER));

  // Nom
  const name = printedName(card.name);
  const { lines, size } = fitName(pdf, name, CARD_W - 2 * L.marginX);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(size);
  const lineH = (size * 0.3528) * 1.2;
  const firstY = lines.length === 1 ? oy + L.nameY : oy + L.nameY - lineH / 2;
  lines.forEach((l, i) => pdf.text(l, cx, firstY + i * lineH, { align: 'center', baseline: 'middle' }));

  // Matricule
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.5);
  centered(pdf, 'MATRICULE', cx, oy + L.matLabelY, 0.6);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  centered(pdf, card.matricule.toUpperCase(), cx, oy + L.matValueY, 0.3);

  // Validité
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(6.5);
  centered(pdf, 'VALIDITÉ', cx, oy + L.valLabelY, 0.6);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(12);
  centered(pdf, card.validity, cx, oy + L.valValueY, 0.3);

  // QR code
  const qr = qrShape(card.matricule.toUpperCase(), L.qrSize, cx - L.qrSize / 2, oy + L.qrTop);
  for (const d of qr.dots) pdf.circle(d.x, d.y, d.r, 'F');
  for (const f of qr.finders) {
    pdf.setLineWidth(f.ringWidth);
    pdf.circle(f.x, f.y, f.ring, 'S');
    pdf.circle(f.x, f.y, f.dot, 'F');
  }
}

/** Traits de coupe autour d'une carte (hors fond perdu). */
function cropMarks(pdf: Pdf, ox: number, oy: number, bleed: number) {
  const len = 3;
  const gap = bleed + 0.5;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.15);
  const xs = [ox, ox + CARD_W];
  const ys = [oy, oy + CARD_H];
  for (const x of xs) {
    pdf.line(x, oy - gap - len, x, oy - gap);
    pdf.line(x, oy + CARD_H + gap, x, oy + CARD_H + gap + len);
  }
  for (const y of ys) {
    pdf.line(ox - gap - len, y, ox - gap, y);
    pdf.line(ox + CARD_W + gap, y, ox + CARD_W + gap + len, y);
  }
}

/**
 * Fichier pour l'imprimeur : une carte par page, au format carte + 2 mm de
 * fond perdu de chaque côté (57,98 × 89,6 mm).
 */
export async function buildPrinterPdf(cards: PrintCard[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const w = CARD_W + 2 * BLEED;
  const h = CARD_H + 2 * BLEED;
  const pdf = new jsPDF({ unit: 'mm', format: [w, h], orientation: 'portrait' });
  pdf.setProperties({ title: 'Cartes de membre AAJ — fichier imprimeur', creator: 'AAJ' });
  cards.forEach((c, i) => {
    if (i > 0) pdf.addPage([w, h], 'portrait');
    drawCard(pdf, c, BLEED, BLEED, BLEED);
  });
  return pdf.output('blob');
}

/** Planche A4 de contrôle (9 cartes par page) avec traits de coupe. */
export async function buildProofSheetPdf(cards: PrintCard[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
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
    drawCard(pdf, c, ox, oy, 0);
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
