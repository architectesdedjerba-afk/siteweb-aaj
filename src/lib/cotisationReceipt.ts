/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Reçu de cotisation en PDF (A5), généré dans le navigateur. Utilisé par
 * « Gérer adhésions » (admin) et par l'adhérent dans Mon profil. Le numéro
 * de reçu est attribué par le serveur au moment où l'année est marquée payée.
 */

export const PAYMENT_METHODS: Record<string, string> = {
  especes: 'Espèces',
  virement: 'Virement',
  cheque: 'Chèque',
  carte: 'Carte bancaire (en ligne)',
  autre: 'Autre',
};

import { api } from './api';

export interface ReceiptMember {
  uid?: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  licenseNumber?: string;
  category?: string;
  cotisations?: Record<string, any>;
}

const formatAmount = (n: unknown): string => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0
    ? `${v.toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).replace(/[\u202f\u00a0]/g, ' ')} DT`
    : '';
};

const formatDate = (v: unknown): string => {
  if (!v) return '';
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR');
};

export const loadLogo = (): Promise<string | null> =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d')?.drawImage(img, 0, 0);
        resolve(c.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = '/logo.png';
  });

/** Télécharge le reçu de la cotisation `year` du membre. */
export async function downloadCotisationReceipt(
  member: ReceiptMember,
  year: string
): Promise<void> {
  const entry = member.cotisations?.[year];
  if (!entry?.paid) throw new Error(`La cotisation ${year} n'est pas marquée payée.`);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'landscape' });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 14;

  pdf.setDrawColor(15, 23, 42);
  pdf.setLineWidth(0.6);
  pdf.rect(8, 8, W - 16, H - 16);

  const logo = await loadLogo();
  if (logo) {
    try {
      pdf.addImage(logo, 'PNG', M, 13, 16, 16);
    } catch {
      /* logo illisible : on continue sans */
    }
  }
  const tx = logo ? M + 20 : M;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Association des Architectes de Jerba', tx, 19);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 116, 139);
  pdf.text('AAJ - aaj-web.com', tx, 25);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(30, 64, 175);
  pdf.text(`REÇU DE COTISATION ${year}`, W - M, 19, { align: 'right' });
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text(entry.receiptNo ? `N° ${entry.receiptNo}` : 'N° —', W - M, 25, { align: 'right' });

  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(M, 33, W - M, 33);

  const name =
    member.displayName ||
    `${member.firstName || ''} ${member.lastName || ''}`.trim() ||
    member.email ||
    '';
  const rows: [string, string][] = [
    ['Reçu de', name],
    ['Matricule', member.licenseNumber || ''],
    ['Catégorie', member.category || ''],
    ['Objet', `Cotisation annuelle ${year}`],
    ['Montant', formatAmount(entry.amount)],
    ['Mode de paiement', PAYMENT_METHODS[entry.method] || ''],
    ['Référence', entry.reference || ''],
    ['Date du paiement', formatDate(entry.paidAt)],
    ['Reçu par', entry.receivedBy || ''],
  ].filter(([, v]) => v !== '') as [string, string][];

  let y = 43;
  for (const [label, value] of rows) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.setTextColor(100, 116, 139);
    pdf.text(label, M, y);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(pdf.splitTextToSize(value, W - M - 60), M + 45, y);
    y += 8;
  }
  const don = Number(entry.don);
  if (Number.isFinite(don) && don > 0) {
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 116, 139);
    pdf.text('Don', M, y);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${formatAmount(don)} - merci pour votre générosité`, M + 45, y);
  }

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Document généré le ${new Date().toLocaleDateString('fr-FR')} depuis l'espace adhérents AAJ.`,
    M,
    H - 13
  );

  const safe = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-');
  pdf.save(`recu-cotisation-${year}-${entry.receiptNo || safe || 'aaj'}.pdf`);
}

/**
 * Attestation d'adhésion (A4) : « X est membre de l'AAJ, à jour de sa
 * cotisation pour l'année N ». Réservée aux années payées.
 */
export async function downloadMembershipAttestation(
  member: ReceiptMember,
  year: string
): Promise<void> {
  const entry = member.cotisations?.[year];
  if (!entry?.paid) throw new Error(`La cotisation ${year} n'est pas réglée : attestation indisponible.`);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const M = 22;

  const logo = await loadLogo();
  if (logo) {
    try {
      pdf.addImage(logo, 'PNG', W / 2 - 12, 20, 24, 24);
    } catch {
      /* sans logo */
    }
  }
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text('Association des Architectes de Jerba', W / 2, 54, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(100, 116, 139);
  pdf.text('AAJ - aaj-web.com', W / 2, 60, { align: 'center' });

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(20);
  pdf.setTextColor(30, 64, 175);
  pdf.text("ATTESTATION D'ADHÉSION", W / 2, 84, { align: 'center' });
  pdf.setDrawColor(30, 64, 175);
  pdf.setLineWidth(0.5);
  pdf.line(W / 2 - 40, 89, W / 2 + 40, 89);

  const name =
    member.displayName || `${member.firstName || ''} ${member.lastName || ''}`.trim() || member.email || '';
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(12);
  pdf.setTextColor(15, 23, 42);
  const paidDate = formatDate(entry.paidAt);
  const lines = [
    "L'Association des Architectes de Jerba atteste que :",
    '',
    `__${name}__`,
    [member.category, member.licenseNumber ? `matricule ${member.licenseNumber}` : '']
      .filter(Boolean)
      .join(' - '),
    '',
    `est membre de l'association et à jour de sa cotisation pour l'année ${year}` +
      (paidDate ? ` (réglée le ${paidDate}${entry.receiptNo ? `, reçu n° ${entry.receiptNo}` : ''}).` : '.'),
    '',
    'La présente attestation est délivrée à l’intéressé(e) pour servir et valoir ce que de droit.',
  ];
  let y = 108;
  for (const l of lines) {
    if (l.startsWith('__')) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(16);
      pdf.text(l.replace(/__/g, ''), W / 2, y, { align: 'center' });
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(12);
      y += 9;
      continue;
    }
    if (!l) {
      y += 5;
      continue;
    }
    const wrapped = pdf.splitTextToSize(l, W - 2 * M);
    pdf.text(wrapped, W / 2, y, { align: 'center' });
    y += 7 * wrapped.length;
  }

  pdf.text(`Fait à Djerba, le ${new Date().toLocaleDateString('fr-FR')}`, W - M, y + 18, { align: 'right' });
  pdf.setFont('helvetica', 'bold');
  pdf.text('Le Bureau de l’AAJ', W - M, y + 26, { align: 'right' });

  // QR code de vérification (page publique /verifier/...).
  try {
    const { url } = await api.memberVerifyLink(member.uid);
    const QRCode = (await import('qrcode')).default;
    const png = await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 0, width: 300 });
    const size = 30;
    pdf.addImage(png, 'PNG', M, y + 8, size, size);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(['Vérifier l’authenticité :', 'scannez ce code'], M + size + 3, y + 20);
    pdf.setTextColor(0, 0, 0);
  } catch (err) {
    console.warn('QR de vérification indisponible :', err);
  }

  pdf.setFont('helvetica', 'italic');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    `Document généré depuis l'espace adhérents AAJ. Valable pour l'année ${year}.`,
    W / 2,
    pdf.internal.pageSize.getHeight() - 15,
    { align: 'center' }
  );

  const safe = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-');
  pdf.save(`attestation-adhesion-${year}-${safe || 'aaj'}.pdf`);
}
