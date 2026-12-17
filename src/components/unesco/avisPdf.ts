/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Avis définitif INP en PDF : une page d'avis portant le QR code unique du
 * dossier, suivie (au choix) des pages du dossier architecture, chacune
 * visée du même QR code. Le QR code ouvre la page publique de vérification
 * (/verification-avis/<code>), qui confirme l'authenticité de l'avis.
 *
 * Tout est généré dans le navigateur (pdf-lib + qrcode) à partir des pièces
 * que l'utilisateur a le droit de consulter : architecte déposeur, INP
 * (Djerba, Sfax, Tunis) et municipalité concernée.
 */

import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import QRCode from 'qrcode';
import type { UnescoPermit, UnescoZone } from '../../lib/api';

export interface AvisPdfOptions {
  /** Ajoute les pages du dossier architecture, visées du QR code. */
  includePlans: boolean;
  /** Libellé de l'avis (ex. « Avis favorable »). */
  verdictLabel: string;
  zone?: UnescoZone | null;
  originLabel?: string;
  onProgress?: (message: string) => void;
}

export interface AvisPdfResult {
  bytes: Uint8Array;
  fileName: string;
  /** Pièces du dossier architecture qui n'ont pas pu être visées. */
  skipped: string[];
  plansPages: number;
}

export function avisVerifyUrl(code: string): string {
  return `${window.location.origin}/verification-avis/${encodeURIComponent(code)}`;
}

// Les polices standard PDF n'encodent que WinAnsi : on remplace le reste.
const WIN_ANSI_EXTRA = new Set(
  Array.from('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ').map((c) => c.charCodeAt(0))
);
function pdfSafe(text: string | null | undefined): string {
  return Array.from(String(text ?? ''))
    .map((ch) => {
      const c = ch.charCodeAt(0);
      if (ch === '\n') return ch;
      if (ch === '\t') return ' ';
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.has(c)) return ch;
      if (ch === '\u202f' || ch === '\u2009') return ' ';
      return '?';
    })
    .join('');
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of pdfSafe(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      const candidate = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
      } else {
        if (line) out.push(line);
        // Mot plus long que la ligne : coupé.
        let rest = w;
        while (font.widthOfTextAtSize(rest, size) > maxWidth && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut--;
          out.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
    }
    out.push(line);
  }
  return out;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

async function qrPng(text: string): Promise<Uint8Array> {
  const dataUrl = await QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 512,
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// ---------------------------------------------------------------------
// Page d'avis
// ---------------------------------------------------------------------

function drawAvisPage(
  doc: PDFDocument,
  permit: UnescoPermit,
  opts: AvisPdfOptions,
  fonts: { regular: PDFFont; bold: PDFFont },
  qr: PDFImage,
  verifyUrl: string
) {
  const avis = permit.avis!;
  const page = doc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();
  const M = 50;
  const ink = rgb(0.08, 0.1, 0.16);
  const grey = rgb(0.42, 0.45, 0.5);
  const royal = rgb(0.1, 0.24, 0.55);
  let y = height - M;

  const text = (t: string, x: number, size: number, font: PDFFont, color = ink) => {
    page.drawText(pdfSafe(t), { x, y, size, font, color });
  };

  // En-tête
  text('INSTITUT NATIONAL DU PATRIMOINE (INP)', M, 13, fonts.bold, royal);
  y -= 16;
  text(
    'Avis de la commission nationale — Site « Djerba » (patrimoine mondial UNESCO)',
    M,
    9.5,
    fonts.regular,
    grey
  );
  y -= 12;
  text("Circuit des demandes d'avis INP — Djerba", M, 9.5, fonts.regular, grey);
  y -= 14;
  page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 1.2, color: royal });
  y -= 28;

  text(`AVIS N° ${avis.number}`, M, 18, fonts.bold);
  y -= 18;
  text(
    `Rendu le ${fmtDate(avis.issuedAt)}  ·  Code de vérification : ${avis.code}`,
    M,
    10,
    fonts.regular,
    grey
  );
  y -= 30;

  // Sens de l'avis
  const verdict = pdfSafe(opts.verdictLabel).toUpperCase();
  const isNeg = permit.status === 'rejected';
  const boxColor = isNeg ? rgb(0.73, 0.11, 0.11) : rgb(0.02, 0.47, 0.34);
  page.drawRectangle({
    x: M,
    y: y - 10,
    width: width - 2 * M,
    height: 30,
    color: rgb(1, 1, 1),
    borderColor: boxColor,
    borderWidth: 1.5,
  });
  page.drawText(verdict, { x: M + 12, y: y, size: 13, font: fonts.bold, color: boxColor });
  y -= 42;

  // Dossier
  const zoneName = opts.zone ? opts.zone.name : '—';
  const applicant =
    [permit.applicant?.firstName, permit.applicant?.lastName].filter(Boolean).join(' ') ||
    permit.applicant?.displayName ||
    '—';
  const rows: Array<[string, string]> = [
    ['Projet', permit.title],
    ['Référence', permit.projectRef || '—'],
    ['Architecte', applicant],
    ['Municipalité', permit.city || '—'],
    ['Adresse', permit.address || '—'],
    ['Type de projet', permit.projectType || '—'],
    [
      'Surface / niveaux',
      `${permit.surfaceSqm ? `${permit.surfaceSqm} m²` : '—'}  ·  ${permit.floorsCount ?? '—'} niveau(x)`,
    ],
    ['Zone UNESCO', zoneName],
    ['Origine du dossier', opts.originLabel || '—'],
  ];
  if (permit.origin === 'commission_refusal') {
    rows.push([
      'Commission permis de bâtir',
      `${permit.commissionRef || 'réf. non précisée'}${permit.commissionDate ? ` du ${fmtDate(permit.commissionDate)}` : ''}`,
    ]);
  }
  rows.push(['Dépôt sur la plateforme', fmtDate(permit.submittedAt)]);
  if (permit.latitude != null && permit.longitude != null) {
    rows.push(['Coordonnées', `${permit.latitude.toFixed(5)}, ${permit.longitude.toFixed(5)}`]);
  }

  text('DOSSIER', M, 9, fonts.bold, grey);
  y -= 16;
  const labelW = 150;
  for (const [k, v] of rows) {
    const lines = wrap(v, fonts.regular, 10, width - 2 * M - labelW);
    page.drawText(pdfSafe(k), { x: M, y, size: 9, font: fonts.bold, color: grey });
    for (const l of lines) {
      page.drawText(l, { x: M + labelW, y, size: 10, font: fonts.regular, color: ink });
      y -= 14;
    }
    y -= 2;
  }
  y -= 12;

  // Texte de l'avis
  const qrSize = 120;
  const bottomReserved = M + qrSize + 40;
  text('AVIS DE LA COMMISSION NATIONALE', M, 9, fonts.bold, grey);
  y -= 16;
  const body = wrap(permit.decisionNote || '—', fonts.regular, 10.5, width - 2 * M);
  let truncated = false;
  for (const l of body) {
    if (y < bottomReserved) {
      truncated = true;
      break;
    }
    page.drawText(l, { x: M, y, size: 10.5, font: fonts.regular, color: ink });
    y -= 15;
  }
  if (truncated) {
    page.drawText('(suite du texte consultable sur la plateforme)', {
      x: M,
      y,
      size: 9,
      font: fonts.regular,
      color: grey,
    });
  }

  // QR code + vérification
  const qrX = width - M - qrSize;
  const qrY = M + 18;
  page.drawImage(qr, { x: qrX, y: qrY, width: qrSize, height: qrSize });
  const info = [
    "Vérifier l'authenticité de cet avis :",
    'scannez le QR code ou ouvrez',
    verifyUrl,
    `Code : ${avis.code}`,
  ];
  let iy = qrY + qrSize - 12;
  for (const [i, l] of info.entries()) {
    const lines = wrap(l, i === 3 ? fonts.bold : fonts.regular, 8.5, qrX - M - 16);
    for (const ll of lines) {
      page.drawText(ll, {
        x: M,
        y: iy,
        size: 8.5,
        font: i === 3 ? fonts.bold : fonts.regular,
        color: i === 2 ? royal : ink,
      });
      iy -= 11;
    }
  }
  page.drawText(
    pdfSafe(
      opts.includePlans
        ? 'Chaque page du dossier architecture jointe ci-après porte le même QR code.'
        : 'Les pages du dossier architecture visées portent le même QR code.'
    ),
    { x: M, y: qrY, size: 8, font: fonts.regular, color: grey }
  );
  page.drawText(pdfSafe(`Document généré le ${fmtDate(new Date().toISOString())}`), {
    x: M,
    y: M - 10,
    size: 7.5,
    font: fonts.regular,
    color: grey,
  });
}

// ---------------------------------------------------------------------
// Visa des plans : QR code en bas à droite de chaque page
// ---------------------------------------------------------------------

function stampPage(
  page: PDFPage,
  qr: PDFImage,
  font: PDFFont,
  avisNumber: string,
  code: string,
  pageNo: number,
  pageCount: number
) {
  const box = page.getMediaBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  const W = box.width;
  const H = box.height;
  // Dimensions « visibles » (après rotation d'affichage).
  const VW = rot === 90 || rot === 270 ? H : W;
  const VH = rot === 90 || rot === 270 ? W : H;
  const toPage = (u: number, v: number) => {
    switch (rot) {
      case 90:
        return { x: box.x + W - v, y: box.y + u };
      case 180:
        return { x: box.x + W - u, y: box.y + H - v };
      case 270:
        return { x: box.x + v, y: box.y + H - u };
      default:
        return { x: box.x + u, y: box.y + v };
    }
  };
  const r = degrees(rot);

  const size = Math.max(54, Math.min(110, Math.min(VW, VH) * 0.085));
  const margin = Math.max(10, size * 0.15);
  const fs = Math.max(5.5, size / 13);
  const label1 = pdfSafe(`Avis INP n° ${avisNumber}`);
  const label2 = pdfSafe(`Code ${code} · p. ${pageNo}/${pageCount}`);
  const textW = Math.max(font.widthOfTextAtSize(label1, fs), font.widthOfTextAtSize(label2, fs));
  const panelW = Math.max(size, textW) + 8;
  const panelH = size + fs * 2 + 12;
  const u0 = VW - margin - panelW;
  const v0 = margin;

  const p0 = toPage(u0, v0);
  page.drawRectangle({
    x: p0.x,
    y: p0.y,
    width: panelW,
    height: panelH,
    rotate: r,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.1, 0.24, 0.55),
    borderWidth: 0.8,
    opacity: 0.95,
  });
  const qp = toPage(u0 + (panelW - size) / 2, v0 + fs * 2 + 8);
  page.drawImage(qr, { x: qp.x, y: qp.y, width: size, height: size, rotate: r });
  const t1 = toPage(u0 + 4, v0 + fs + 6);
  page.drawText(label1, {
    x: t1.x,
    y: t1.y,
    size: fs,
    font,
    rotate: r,
    color: rgb(0.08, 0.1, 0.16),
  });
  const t2 = toPage(u0 + 4, v0 + 4);
  page.drawText(label2, {
    x: t2.x,
    y: t2.y,
    size: fs,
    font,
    rotate: r,
    color: rgb(0.3, 0.33, 0.38),
  });
}

async function fetchBytes(url: string): Promise<{ bytes: ArrayBuffer; type: string }> {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { bytes: await res.arrayBuffer(), type: res.headers.get('Content-Type') || '' };
}

export async function buildAvisPdf(
  permit: UnescoPermit,
  opts: AvisPdfOptions
): Promise<AvisPdfResult> {
  if (!permit.avis) throw new Error("L'avis définitif n'a pas encore été rendu.");
  const verifyUrl = avisVerifyUrl(permit.avis.code);
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Avis INP ${permit.avis.number} — ${permit.title}`));
  doc.setSubject(pdfSafe(`Vérification : ${verifyUrl}`));
  doc.setKeywords([permit.avis.number, permit.avis.code]);
  doc.setProducer('Plateforme Djerba UNESCO — AAJ');
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const qr = await doc.embedPng(await qrPng(verifyUrl));

  opts.onProgress?.("Génération de l'avis…");
  drawAvisPage(doc, permit, opts, { regular, bold }, qr, verifyUrl);

  const skipped: string[] = [];
  let plansPages = 0;
  if (opts.includePlans) {
    const plans = permit.files.filter((f) => f.kind === 'architecture');
    const pagesToStamp: PDFPage[] = [];
    for (const f of plans) {
      const name = f.title || f.originalName || 'Fichier';
      opts.onProgress?.(`Visa des plans : ${name}…`);
      try {
        const { bytes, type } = await fetchBytes(f.downloadUrl);
        const mime = (f.mimeType || type || '').toLowerCase();
        if (mime.includes('pdf')) {
          const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
          const copied = await doc.copyPages(src, src.getPageIndices());
          for (const p of copied) {
            doc.addPage(p);
            pagesToStamp.push(p);
          }
        } else if (mime.includes('png') || mime.includes('jpeg') || mime.includes('jpg')) {
          const img = mime.includes('png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
          // Page au format de l'image, ramenée à un A3 au plus.
          const scale = Math.min(1190.55 / Math.max(img.width, img.height), 1);
          const w = Math.max(200, img.width * scale);
          const h = Math.max(200, img.height * scale);
          const p = doc.addPage([w, h]);
          p.drawImage(img, { x: 0, y: 0, width: w, height: h });
          pagesToStamp.push(p);
        } else {
          skipped.push(`${name} (format non pris en charge : seuls PDF, JPG et PNG sont visés)`);
        }
      } catch (e) {
        skipped.push(`${name} (${e instanceof Error ? e.message : 'lecture impossible'})`);
      }
    }
    plansPages = pagesToStamp.length;
    pagesToStamp.forEach((p, i) =>
      stampPage(p, qr, regular, permit.avis!.number, permit.avis!.code, i + 1, pagesToStamp.length)
    );
  }

  opts.onProgress?.('Finalisation du PDF…');
  const bytes = await doc.save();
  const safeNumber = permit.avis.number.replace(/[^A-Za-z0-9-]/g, '_');
  return {
    bytes,
    fileName: opts.includePlans ? `Avis_${safeNumber}_plans_vises.pdf` : `Avis_${safeNumber}.pdf`,
    skipped,
    plansPages,
  };
}

export function downloadPdf(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
