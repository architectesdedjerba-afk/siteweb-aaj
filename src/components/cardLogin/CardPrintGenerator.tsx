/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Générateur de cartes de membre pour l'imprimerie (onglet « Cartes des
 * membres » de Connexions par carte) : lot de membres, aperçu, PDF imprimeur
 * (1 carte/page avec fond perdu), planche A4 de contrôle et CSV.
 */

import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Loader2, Printer, Trash2, X } from 'lucide-react';
import { useToast } from '../../lib/toast';
import { cardLogin, type CardMember } from '../../lib/cardLogin';
import {
  BLEED,
  CARD_H,
  CARD_NAVY,
  CARD_SILVER,
  CARD_W,
  LAYOUT,
  buildCsv,
  buildPrinterPdf,
  buildProofSheetPdf,
  defaultValidity,
  downloadBlob,
  normalizeValidity,
  printedName,
  qrShape,
  type PrintCard,
} from '../../lib/memberCardPrint';

export interface BatchEntry {
  uid: string;
  name: string;
  matricule: string;
}

export const toBatchEntry = (m: CardMember): BatchEntry => ({
  uid: m.uid,
  name: m.name,
  matricule: (m.matricule || '').toUpperCase(),
});

const MATRICULE_RE = /^AAJ\d{6}[A-Z]$/;

/** Aperçu à l'échelle, même géométrie que le PDF. */
export function CardPreview({ card, width = 200 }: { card: PrintCard; width?: number }) {
  const L = LAYOUT;
  const cx = CARD_W / 2;
  const mat = card.matricule.toUpperCase();
  const qr = useMemo(
    () => (mat ? qrShape(mat, L.qrSize, cx - L.qrSize / 2, L.qrTop) : null),
    [mat, L.qrSize, L.qrTop, cx]
  );
  const name = printedName(card.name);
  const nameSize = 3.9; // 11 pt, comme le PDF
  const maxW = CARD_W - 2 * L.marginX;
  const tooLong = name.length * nameSize * 0.7 > maxW;
  const text = { fill: CARD_SILVER, textAnchor: 'middle' as const, dominantBaseline: 'middle' as const, fontFamily: 'Helvetica, Arial, sans-serif' };
  return (
    <svg
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
      width={width}
      height={(width * CARD_H) / CARD_W}
      className="rounded-[10px] shadow-lg"
      role="img"
      aria-label={`Carte de ${name}`}
    >
      <rect width={CARD_W} height={CARD_H} rx={3.18} fill={CARD_NAVY} />
      <text x={cx} y={L.nameY} fontSize={nameSize} fontWeight={700} textLength={tooLong ? maxW : undefined} lengthAdjust="spacingAndGlyphs" {...text}>
        {name || 'NOM PRÉNOM'}
      </text>
      <text x={cx} y={L.matLabelY} fontSize={2.3} letterSpacing={0.6} {...text}>MATRICULE</text>
      <text x={cx} y={L.matValueY} fontSize={4.9} fontWeight={700} letterSpacing={0.3} {...text}>{mat || 'AAJ000000A'}</text>
      <text x={cx} y={L.valLabelY} fontSize={2.3} letterSpacing={0.6} {...text}>VALIDITÉ</text>
      <text x={cx} y={L.valValueY} fontSize={4.2} fontWeight={700} letterSpacing={0.3} {...text}>{card.validity}</text>
      {qr && (
        <g fill={CARD_SILVER}>
          {qr.dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} />)}
          {qr.finders.map((f, i) => (
            <g key={`f${i}`}>
              <circle cx={f.x} cy={f.y} r={f.ring} fill="none" stroke={CARD_SILVER} strokeWidth={f.ringWidth} />
              <circle cx={f.x} cy={f.y} r={f.dot} />
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

export function CardPrintGenerator({
  batch,
  setBatch,
  onSaved,
}: {
  batch: BatchEntry[];
  setBatch: (fn: (b: BatchEntry[]) => BatchEntry[]) => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [validity, setValidity] = useState(defaultValidity());
  const [saveValidity, setSaveValidity] = useState(true);
  const [busy, setBusy] = useState<'pdf' | 'proof' | 'csv' | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);

  const v = normalizeValidity(validity);
  const invalid = batch.filter((b) => !MATRICULE_RE.test(b.matricule) || !b.name.trim());
  const cards: PrintCard[] = batch.map((b) => ({ name: b.name, matricule: b.matricule, validity: v || validity }));
  const preview = cards[Math.min(previewIdx, cards.length - 1)];

  const update = (uid: string, patch: Partial<BatchEntry>) =>
    setBatch((list) => list.map((b) => (b.uid === uid ? { ...b, ...patch } : b)));

  const run = async (kind: 'pdf' | 'proof' | 'csv') => {
    if (!v) { toast.error('Validité attendue au format 2026-2027.'); return; }
    if (invalid.length) {
      toast.error(`Matricule ou nom manquant/incorrect pour : ${invalid.map((b) => b.name || b.uid).join(', ')}.`);
      return;
    }
    setBusy(kind);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (kind === 'pdf') downloadBlob(await buildPrinterPdf(cards), `cartes-aaj-${v}-imprimeur-${stamp}.pdf`);
      else if (kind === 'proof') downloadBlob(await buildProofSheetPdf(cards), `cartes-aaj-${v}-planche-A4-${stamp}.pdf`);
      else downloadBlob(buildCsv(cards), `cartes-aaj-${v}-donnees-${stamp}.csv`);

      if (kind === 'pdf' && saveValidity) {
        const results = await Promise.allSettled(batch.map((b) => cardLogin.adminCard(b.uid, 'validity', v)));
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed) toast.error(`Validité non enregistrée pour ${failed} membre(s).`);
        else toast.success(`PDF généré, validité ${v} enregistrée pour ${batch.length} membre(s).`);
        onSaved();
      } else {
        toast.success('Fichier généré.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Génération impossible.');
    } finally {
      setBusy(null);
    }
  };

  const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';

  return (
    <div className="border border-aaj-border rounded bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">Imprimerie</p>
          <h3 className="text-xl font-black uppercase tracking-tight">Générateur de cartes ({batch.length})</h3>
          <p className="text-xs text-aaj-gray mt-1 max-w-2xl">
            Ajoutez des membres avec le bouton « Imprimer » de la liste. Le fichier imprimeur contient une carte
            par page au format CR80 ({CARD_W} × {CARD_H} mm) avec {BLEED} mm de fond perdu, en vectoriel. Le texte
            et le QR code (matricule) sont prévus en argent métallisé sur fond bleu marine : le gris du PDF
            indique l&apos;encre argent à l&apos;imprimeur.
          </p>
        </div>
        {batch.length > 0 && (
          <button type="button" onClick={() => setBatch(() => [])} className={`${btn} border border-aaj-border hover:bg-slate-50`}>
            <Trash2 size={14} /> Vider
          </button>
        )}
      </div>

      {batch.length === 0 ? (
        <p className="text-sm text-aaj-gray italic">Aucun membre dans le lot.</p>
      ) : (
        <div className="grid lg:grid-cols-[1fr_auto] gap-6">
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-end gap-4">
              <label className="text-xs text-aaj-gray">
                Validité imprimée
                <input
                  value={validity}
                  onChange={(e) => setValidity(e.target.value)}
                  className={`block mt-1 px-3 py-2 border rounded text-sm w-36 ${v ? 'border-aaj-border' : 'border-red-400'}`}
                  placeholder="2026-2027"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-aaj-gray pb-2">
                <input type="checkbox" checked={saveValidity} onChange={(e) => setSaveValidity(e.target.checked)} />
                Enregistrer cette validité sur la fiche des membres (contrôlée à la connexion par carte)
              </label>
            </div>

            <div className="max-h-80 overflow-auto border border-aaj-border rounded divide-y divide-aaj-border">
              {batch.map((b, i) => {
                const bad = !MATRICULE_RE.test(b.matricule);
                return (
                  <div key={b.uid} className={`flex flex-wrap items-center gap-2 p-2 ${i === previewIdx ? 'bg-slate-50' : ''}`}>
                    <button type="button" onClick={() => setPreviewIdx(i)} className="text-[10px] text-aaj-gray w-6" title="Aperçu">
                      {i + 1}
                    </button>
                    <input
                      value={b.name}
                      onChange={(e) => update(b.uid, { name: e.target.value })}
                      onFocus={() => setPreviewIdx(i)}
                      className="flex-1 min-w-40 px-2 py-1 border border-aaj-border rounded text-sm"
                      aria-label="Nom imprimé"
                    />
                    <input
                      value={b.matricule}
                      onChange={(e) => update(b.uid, { matricule: e.target.value.toUpperCase().trim() })}
                      onFocus={() => setPreviewIdx(i)}
                      className={`w-32 px-2 py-1 border rounded text-sm font-mono ${bad ? 'border-red-400 text-red-700' : 'border-aaj-border'}`}
                      placeholder="AAJ000000A"
                      aria-label="Matricule"
                    />
                    <button
                      type="button"
                      onClick={() => setBatch((list) => list.filter((x) => x.uid !== b.uid))}
                      className="p-1 text-aaj-gray hover:text-red-700"
                      aria-label="Retirer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
            {invalid.length > 0 && (
              <p className="text-xs text-red-700">
                {invalid.length} carte(s) sans matricule valide (format AAJ + 6 chiffres + 1 lettre).
              </p>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" disabled={busy !== null} onClick={() => run('pdf')}
                className={`${btn} bg-aaj-dark text-white hover:opacity-90`}>
                {busy === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                PDF imprimeur
              </button>
              <button type="button" disabled={busy !== null} onClick={() => run('proof')}
                className={`${btn} border border-aaj-border hover:bg-slate-50`}>
                {busy === 'proof' ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                Planche A4 de contrôle
              </button>
              <button type="button" disabled={busy !== null} onClick={() => run('csv')}
                className={`${btn} border border-aaj-border hover:bg-slate-50`}>
                {busy === 'csv' ? <Loader2 size={14} className="animate-spin" /> : <FileSpreadsheet size={14} />}
                Données CSV
              </button>
            </div>
          </div>

          {preview && (
            <div className="flex flex-col items-center gap-2">
              <CardPreview card={preview} width={210} />
              <p className="text-[10px] text-aaj-gray uppercase tracking-[2px]">Aperçu {Math.min(previewIdx, cards.length - 1) + 1}/{cards.length}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
