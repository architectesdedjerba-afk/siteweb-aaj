/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Rapports PDF de « Gérer adhésions » : liste d'émargement de l'assemblée
 * générale et rapport financier annuel. Générés dans le navigateur (jsPDF).
 */
import { loadLogo, PAYMENT_METHODS } from './cotisationReceipt';

type Pdf = InstanceType<(typeof import('jspdf'))['jsPDF']>;

const fmtTnd = (n: number) =>
  `${n.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 3 }).replace(/[\u202f\u00a0]/g, ' ')} DT`;

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-');

export const MONTHS_FR = [
  'Janv.',
  'Févr.',
  'Mars',
  'Avr.',
  'Mai',
  'Juin',
  'Juil.',
  'Août',
  'Sept.',
  'Oct.',
  'Nov.',
  'Déc.',
];

async function header(pdf: Pdf, title: string, subtitle: string): Promise<number> {
  const W = pdf.internal.pageSize.getWidth();
  const logo = await loadLogo();
  if (logo) {
    try {
      pdf.addImage(logo, 'PNG', 15, 12, 16, 16);
    } catch {
      /* sans logo */
    }
  }
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('Association des Architectes de Jerba', 35, 18);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('AAJ - aaj-web.com', 35, 23);
  pdf.setTextColor(30, 64, 175);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text(title, W / 2, 40, { align: 'center' });
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(subtitle, W / 2, 47, { align: 'center' });
  return 56;
}

function footer(pdf: Pdf) {
  const n = pdf.getNumberOfPages();
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    pdf.setPage(i);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Généré le ${new Date().toLocaleDateString('fr-FR')} - page ${i}/${n}`, W / 2, H - 8, {
      align: 'center',
    });
  }
}

/** Tableau simple avec en-tête répété à chaque page. Retourne le y final. */
function table(
  pdf: Pdf,
  y: number,
  cols: { label: string; w: number; align?: 'left' | 'right' | 'center' }[],
  rows: string[][],
  opts: { rowH?: number; x?: number; zebra?: boolean } = {}
): number {
  const x0 = opts.x ?? 15;
  const rowH = opts.rowH ?? 7;
  const H = pdf.internal.pageSize.getHeight();
  const totalW = cols.reduce((s, c) => s + c.w, 0);
  const head = () => {
    pdf.setFillColor(241, 245, 249);
    pdf.rect(x0, y, totalW, rowH, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(15, 23, 42);
    let x = x0;
    for (const c of cols) {
      const tx = c.align === 'right' ? x + c.w - 2 : c.align === 'center' ? x + c.w / 2 : x + 2;
      pdf.text(c.label, tx, y + rowH - 2.3, { align: c.align || 'left' });
      x += c.w;
    }
    y += rowH;
  };
  head();
  pdf.setDrawColor(216, 226, 239);
  rows.forEach((r, i) => {
    if (y + rowH > H - 15) {
      pdf.addPage();
      y = 15;
      head();
    }
    if (opts.zebra && i % 2 === 1) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(x0, y, totalW, rowH, 'F');
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(15, 23, 42);
    let x = x0;
    cols.forEach((c, j) => {
      const txt = pdf.splitTextToSize(r[j] ?? '', c.w - 3)[0] ?? '';
      const tx = c.align === 'right' ? x + c.w - 2 : c.align === 'center' ? x + c.w / 2 : x + 2;
      pdf.text(txt, tx, y + rowH - 2.3, { align: c.align || 'left' });
      x += c.w;
    });
    pdf.line(x0, y + rowH, x0 + totalW, y + rowH);
    y += rowH;
  });
  return y;
}

export interface QuorumRule {
  key: 'half' | 'third' | 'twoThirds';
  label: string;
  compute: (n: number) => number;
}

export const QUORUM_RULES: QuorumRule[] = [
  { key: 'half', label: 'Moitié des votants + 1', compute: (n) => Math.floor(n / 2) + 1 },
  { key: 'third', label: 'Un tiers des votants', compute: (n) => Math.ceil(n / 3) },
  { key: 'twoThirds', label: 'Deux tiers des votants', compute: (n) => Math.ceil((2 * n) / 3) },
];

/** Liste d'émargement de l'AG : adhérents à jour, colonne signature. */
export async function downloadAttendanceSheet(opts: {
  voters: any[];
  title: string;
  date: string;
  year: string;
  quorum: QuorumRule;
}): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const dateLabel = opts.date ? new Date(opts.date).toLocaleDateString('fr-FR') : '';
  let y = await header(
    pdf,
    "LISTE D'ÉMARGEMENT",
    `${opts.title}${dateLabel ? ` - ${dateLabel}` : ''}`
  );
  const n = opts.voters.length;
  pdf.setFontSize(9.5);
  pdf.text(
    `Adhérents à jour de cotisation ${opts.year} (droit de vote) : ${n}   -   Quorum (${opts.quorum.label.toLowerCase()}) : ${opts.quorum.compute(n)}`,
    15,
    y
  );
  y += 5;
  pdf.text('Présents : ______      Procurations : ______      Total votants : ______', 15, y + 1);
  y += 7;
  const sorted = [...opts.voters].sort((a, b) =>
    (a.displayName || '').localeCompare(b.displayName || '', 'fr')
  );
  y = table(
    pdf,
    y,
    [
      { label: 'N°', w: 10, align: 'center' },
      { label: 'Nom et prénom', w: 62 },
      { label: 'Catégorie', w: 34 },
      { label: 'Matricule', w: 24 },
      { label: 'Procuration de', w: 25 },
      { label: 'Signature', w: 25 },
    ],
    sorted.map((m, i) => [
      String(i + 1),
      m.displayName || `${m.firstName || ''} ${m.lastName || ''}`.trim(),
      m.category || '',
      m.licenseNumber || '',
      '',
      '',
    ]),
    { rowH: 9 }
  );
  pdf.setFontSize(9);
  if (y + 25 > pdf.internal.pageSize.getHeight() - 15) {
    pdf.addPage();
    y = 20;
  }
  pdf.text('Le Président', 30, y + 14);
  pdf.text('Le Secrétaire général', 140, y + 14);
  footer(pdf);
  pdf.save(`emargement-ag-${opts.date || opts.year}.pdf`);
}

export interface FinancialReportData {
  year: string;
  totalMembers: number;
  paidCount: number;
  newMembers: number;
  notRenewed: number;
  collected: number;
  dons: number;
  expected: number;
  byMonth: number[];
  byMethod: Record<string, { count: number; total: number }>;
  byCategory: { category: string; members: number; paid: number; collected: number }[];
}

/** Rapport financier annuel pour l'assemblée générale. */
export async function downloadFinancialReport(d: FinancialReportData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = await header(pdf, `RAPPORT FINANCIER ${d.year}`, 'Cotisations et dons des adhérents');
  const rate = d.totalMembers ? Math.round((d.paidCount / d.totalMembers) * 100) : 0;

  const section = (t: string) => {
    if (y + 20 > pdf.internal.pageSize.getHeight() - 15) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.setTextColor(30, 64, 175);
    pdf.text(t, 15, y);
    y += 4;
  };

  section('Synthèse');
  y = table(
    pdf,
    y,
    [
      { label: 'Indicateur', w: 110 },
      { label: 'Valeur', w: 70, align: 'right' },
    ],
    [
      ['Adhérents (non archivés)', String(d.totalMembers)],
      [`Cotisations ${d.year} réglées`, `${d.paidCount} (${rate} %)`],
      [`Nouveaux adhérents inscrits en ${d.year}`, String(d.newMembers)],
      [`À jour en ${Number(d.year) - 1}, non renouvelés en ${d.year}`, String(d.notRenewed)],
      ['Cotisations encaissées', fmtTnd(d.collected)],
      ...(d.expected > 0 ? [['Montant attendu (tarifs)', fmtTnd(d.expected)]] : []),
      ['Dons', fmtTnd(d.dons)],
      ['Total encaissé (cotisations + dons)', fmtTnd(d.collected + d.dons)],
    ],
    { zebra: true }
  );
  y += 8;

  section('Encaissements par mois (date de paiement)');
  y = table(
    pdf,
    y,
    [
      { label: 'Mois', w: 110 },
      { label: 'Montant', w: 70, align: 'right' },
    ],
    MONTHS_FR.map((m, i) => [m, d.byMonth[i] ? fmtTnd(d.byMonth[i]) : '-']),
    { zebra: true, rowH: 6 }
  );
  y += 8;

  section('Par mode de paiement');
  y = table(
    pdf,
    y,
    [
      { label: 'Mode', w: 90 },
      { label: 'Paiements', w: 40, align: 'right' },
      { label: 'Montant', w: 50, align: 'right' },
    ],
    Object.entries(d.byMethod).map(([k, v]) => [
      PAYMENT_METHODS[k] || (k === '' ? 'Non précisé' : k),
      String(v.count),
      fmtTnd(v.total),
    ]),
    { zebra: true }
  );
  y += 8;

  section('Recouvrement par catégorie');
  table(
    pdf,
    y,
    [
      { label: 'Catégorie', w: 70 },
      { label: 'Adhérents', w: 30, align: 'right' },
      { label: 'À jour', w: 25, align: 'right' },
      { label: 'Taux', w: 20, align: 'right' },
      { label: 'Encaissé', w: 35, align: 'right' },
    ],
    d.byCategory.map((c) => [
      c.category || 'Sans catégorie',
      String(c.members),
      String(c.paid),
      `${c.members ? Math.round((c.paid / c.members) * 100) : 0} %`,
      fmtTnd(c.collected),
    ]),
    { zebra: true }
  );
  footer(pdf);
  pdf.save(`rapport-financier-${ascii(d.year)}.pdf`);
}
