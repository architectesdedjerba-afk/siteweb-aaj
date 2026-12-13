/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Générateur de cartes de membre pour l'imprimerie (onglet « Cartes des
 * membres » de Connexions par carte) : lot de membres, modèle de la carte
 * actuelle (import recto/verso + réglage des positions), aperçu, PDF imprimeur
 * (fond perdu, recto/verso), planche A4 de contrôle et CSV.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  ImageUp,
  Loader2,
  Printer,
  RotateCw,
  Save,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useToast } from '../../lib/toast';
import { api } from '../../lib/api';
import { cardLogin, type CardMember } from '../../lib/cardLogin';
import {
  BLEED,
  CARD_H,
  CARD_W,
  DEFAULT_TEMPLATE,
  NAME_MARGIN_X,
  PT,
  buildCsv,
  buildPrinterPdf,
  buildProofSheetPdf,
  defaultValidity,
  downloadBlob,
  edgeColor,
  importCardFile,
  loadCardTemplate,
  normalizeValidity,
  printedName,
  qrShape,
  rotateImage180,
  saveCardTemplate,
  type CardTemplate,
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
const SAMPLE: PrintCard = { name: 'Prénom Nom', matricule: 'AAJ000000A', validity: defaultValidity() };

/** Aperçu à l'échelle, même géométrie que le PDF. */
export function CardPreview({
  card,
  template: t,
  side = 'front',
  width = 200,
}: {
  card: PrintCard;
  template: CardTemplate;
  side?: 'front' | 'back';
  width?: number;
}) {
  const cx = CARD_W / 2 + t.offsetX;
  const mat = card.matricule.toUpperCase();
  const qr = useMemo(
    () => (mat && t.qrSize > 0 ? qrShape(mat, t.qrSize, cx - t.qrSize / 2, t.qrTop) : null),
    [mat, t.qrSize, t.qrTop, cx]
  );
  const name = printedName(card.name);
  const nameSize = t.nameSize * PT;
  const maxW = CARD_W - 2 * NAME_MARGIN_X;
  const tooLong = name.length * nameSize * 0.7 > maxW;
  const text = {
    fill: t.textColor,
    textAnchor: 'middle' as const,
    dominantBaseline: 'middle' as const,
    fontFamily: 'Helvetica, Arial, sans-serif',
  };
  const img = side === 'front' ? t.frontUrl : t.backUrl;
  return (
    <svg
      viewBox={`0 0 ${CARD_W} ${CARD_H}`}
      width={width}
      height={(width * CARD_H) / CARD_W}
      className="rounded-[10px] shadow-lg"
      role="img"
      aria-label={side === 'front' ? `Carte de ${name}` : 'Verso de la carte'}
    >
      <defs>
        <clipPath id="card-clip"><rect width={CARD_W} height={CARD_H} rx={3.18} /></clipPath>
      </defs>
      <g clipPath="url(#card-clip)">
        <rect width={CARD_W} height={CARD_H} fill={t.bgColor} />
        {img && <image href={img} x={0} y={0} width={CARD_W} height={CARD_H} preserveAspectRatio="none" />}
        {side === 'front' && (
          <>
            <text x={cx} y={t.nameY} fontSize={nameSize} fontWeight={700}
              textLength={tooLong ? maxW : undefined} lengthAdjust="spacingAndGlyphs" {...text}>
              {name || 'NOM PRÉNOM'}
            </text>
            {t.showLabels && <text x={cx} y={t.matLabelY} fontSize={t.labelSize * PT} letterSpacing={0.6} {...text}>MATRICULE</text>}
            <text x={cx} y={t.matValueY} fontSize={t.matSize * PT} fontWeight={700} letterSpacing={0.3} {...text}>{mat || 'AAJ000000A'}</text>
            {t.showLabels && <text x={cx} y={t.valLabelY} fontSize={t.labelSize * PT} letterSpacing={0.6} {...text}>VALIDITÉ</text>}
            <text x={cx} y={t.valValueY} fontSize={t.valSize * PT} fontWeight={700} letterSpacing={0.3} {...text}>{card.validity}</text>
            {qr && (
              <g fill={t.textColor}>
                {qr.dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.r} />)}
                {qr.finders.map((f, i) => (
                  <g key={`f${i}`}>
                    <circle cx={f.x} cy={f.y} r={f.ring} fill="none" stroke={t.textColor} strokeWidth={f.ringWidth} />
                    <circle cx={f.x} cy={f.y} r={f.dot} />
                  </g>
                ))}
              </g>
            )}
          </>
        )}
      </g>
    </svg>
  );
}

const POSITION_FIELDS: Array<{ key: keyof CardTemplate; label: string; unit: 'mm' | 'pt'; step: number }> = [
  { key: 'nameY', label: 'Nom — hauteur', unit: 'mm', step: 0.5 },
  { key: 'nameSize', label: 'Nom — taille', unit: 'pt', step: 0.5 },
  { key: 'matLabelY', label: '« Matricule » — hauteur', unit: 'mm', step: 0.5 },
  { key: 'matValueY', label: 'Matricule — hauteur', unit: 'mm', step: 0.5 },
  { key: 'matSize', label: 'Matricule — taille', unit: 'pt', step: 0.5 },
  { key: 'valLabelY', label: '« Validité » — hauteur', unit: 'mm', step: 0.5 },
  { key: 'valValueY', label: 'Validité — hauteur', unit: 'mm', step: 0.5 },
  { key: 'valSize', label: 'Validité — taille', unit: 'pt', step: 0.5 },
  { key: 'labelSize', label: 'Intitulés — taille', unit: 'pt', step: 0.5 },
  { key: 'qrTop', label: 'QR — haut', unit: 'mm', step: 0.5 },
  { key: 'qrSize', label: 'QR — côté (0 = sans)', unit: 'mm', step: 0.5 },
  { key: 'offsetX', label: 'Décalage horizontal', unit: 'mm', step: 0.25 },
];

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';

function TemplateEditor({
  template: t,
  setTemplate,
  dirty,
  onSave,
  saving,
}: {
  template: CardTemplate;
  setTemplate: (fn: (t: CardTemplate) => CardTemplate) => void;
  dirty: boolean;
  onSave: () => void;
  saving: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<'front' | 'back' | null>(null);
  const frontInput = useRef<HTMLInputElement>(null);
  const backInput = useRef<HTMLInputElement>(null);

  const uploadPng = async (blob: Blob, name: string) => {
    const res = await api.uploadFile(new File([blob], name, { type: 'image/png' }), 'misc', 'private');
    return { id: res.id, url: res.url };
  };

  const onFile = async (side: 'front' | 'back', file: File | undefined) => {
    if (!file) return;
    setBusy(side);
    try {
      const pages = await importCardFile(file);
      const front = side === 'front' ? await uploadPng(pages[0], 'carte-aaj-recto.png') : null;
      // PDF à 2 pages importé comme recto : la 2e page devient le verso.
      const backBlob = side === 'back' ? pages[0] : pages[1];
      const back = backBlob ? await uploadPng(backBlob, 'carte-aaj-verso.png') : null;
      const bg = side === 'front' ? await edgeColor(pages[0]) : null;
      setTemplate((cur) => ({
        ...cur,
        ...(front ? { frontId: front.id, frontUrl: front.url } : {}),
        ...(back ? { backId: back.id, backUrl: back.url } : {}),
        ...(bg ? { bgColor: bg } : {}),
      }));
      toast.success(back && front ? 'Recto et verso importés.' : 'Image importée. Ajustez puis enregistrez le modèle.');
    } catch (err: any) {
      toast.error(err?.message || 'Import impossible.');
    } finally {
      setBusy(null);
    }
  };

  const rotate = async (side: 'front' | 'back') => {
    const url = side === 'front' ? t.frontUrl : t.backUrl;
    if (!url) return;
    setBusy(side);
    try {
      const up = await uploadPng(await rotateImage180(url), `carte-aaj-${side === 'front' ? 'recto' : 'verso'}.png`);
      setTemplate((cur) => (side === 'front'
        ? { ...cur, frontId: up.id, frontUrl: up.url }
        : { ...cur, backId: up.id, backUrl: up.url }));
    } catch (err: any) {
      toast.error(err?.message || 'Rotation impossible.');
    } finally {
      setBusy(null);
    }
  };

  const setNum = (key: keyof CardTemplate, v: string) => {
    const n = Number(v.replace(',', '.'));
    if (Number.isFinite(n)) setTemplate((cur) => ({ ...cur, [key]: n }));
  };

  const sideRow = (side: 'front' | 'back', label: string) => {
    const has = side === 'front' ? !!t.frontUrl : !!t.backUrl;
    const input = side === 'front' ? frontInput : backInput;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-aaj-dark w-14">{label}</span>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="hidden"
          onChange={(e) => { onFile(side, e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" disabled={busy !== null} onClick={() => input.current?.click()}
          className={`${btn} border border-aaj-border hover:bg-slate-50`}>
          {busy === side ? <Loader2 size={14} className="animate-spin" /> : <ImageUp size={14} />}
          {has ? 'Remplacer' : 'Importer'}
        </button>
        {has && (
          <>
            <button type="button" disabled={busy !== null} onClick={() => rotate(side)}
              className={`${btn} border border-aaj-border hover:bg-slate-50`} title="Pivoter de 180°">
              <RotateCw size={14} /> 180°
            </button>
            <button type="button" disabled={busy !== null}
              onClick={() => setTemplate((cur) => (side === 'front'
                ? { ...cur, frontId: null, frontUrl: null }
                : { ...cur, backId: null, backUrl: null }))}
              className={`${btn} border border-aaj-border hover:bg-red-50 text-red-700`}>
              <X size={14} /> Retirer
            </button>
          </>
        )}
        {!has && <span className="text-xs text-aaj-gray">{side === 'front' ? 'gabarit par défaut (bleu marine)' : 'aucun verso'}</span>}
      </div>
    );
  };

  return (
    <div className="space-y-4 border-t border-aaj-border pt-4">
      <p className="text-xs text-aaj-gray max-w-3xl leading-relaxed">
        Importez la carte actuellement utilisée : de préférence le fichier du graphiste <b>sans les données
        personnelles</b> (nom, matricule, validité, QR), en PDF ou en image (PNG/JPG, 600 dpi idéalement).
        Un PDF de 2 pages importé comme recto donne aussi le verso. Une image en paysage est remise en portrait.
        Réglez ensuite les positions en vous aidant de l&apos;aperçu. Les images restent privées (administrateurs).
      </p>
      <div className="space-y-2">
        {sideRow('front', 'Recto')}
        {sideRow('back', 'Verso')}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <label className="text-xs text-aaj-gray">
          Couleur du texte et du QR
          <span className="flex items-center gap-2 mt-1">
            <input type="color" value={t.textColor} onChange={(e) => setTemplate((c) => ({ ...c, textColor: e.target.value.toUpperCase() }))} className="w-9 h-9 border border-aaj-border rounded" />
            <span className="font-mono">{t.textColor}</span>
          </span>
        </label>
        <label className="text-xs text-aaj-gray">
          Couleur du fond perdu
          <span className="flex items-center gap-2 mt-1">
            <input type="color" value={t.bgColor} onChange={(e) => setTemplate((c) => ({ ...c, bgColor: e.target.value.toUpperCase() }))} className="w-9 h-9 border border-aaj-border rounded" />
            <span className="font-mono">{t.bgColor}</span>
          </span>
        </label>
        <label className="flex items-center gap-2 text-xs text-aaj-gray pb-2">
          <input type="checkbox" checked={t.showLabels} onChange={(e) => setTemplate((c) => ({ ...c, showLabels: e.target.checked }))} />
          Imprimer les intitulés « MATRICULE » et « VALIDITÉ » (décocher s&apos;ils figurent déjà sur le fond)
        </label>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
        {POSITION_FIELDS.map((f) => (
          <label key={f.key} className="text-xs text-aaj-gray">
            {f.label} ({f.unit})
            <input type="number" step={f.step} value={t[f.key] as number}
              onChange={(e) => setNum(f.key, e.target.value)}
              className="block mt-1 px-2 py-1.5 border border-aaj-border rounded text-sm w-full" />
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving || !dirty} onClick={onSave}
          className={`${btn} bg-aaj-dark text-white hover:opacity-90`}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          Enregistrer le modèle
        </button>
        <button type="button"
          onClick={() => setTemplate((c) => ({ ...DEFAULT_TEMPLATE, frontId: c.frontId, frontUrl: c.frontUrl, backId: c.backId, backUrl: c.backUrl, bgColor: c.frontUrl ? c.bgColor : DEFAULT_TEMPLATE.bgColor }))}
          className={`${btn} border border-aaj-border hover:bg-slate-50`}>
          <Undo2 size={14} /> Positions par défaut
        </button>
        {dirty && <span className="text-xs text-amber-700 self-center">Modifications non enregistrées (utilisées quand même pour générer).</span>}
      </div>
    </div>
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
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [validity, setValidity] = useState(defaultValidity());
  const [saveValidity, setSaveValidity] = useState(true);
  const [busy, setBusy] = useState<'pdf' | 'proof' | 'csv' | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [template, setTemplateState] = useState<CardTemplate>(DEFAULT_TEMPLATE);
  const [savedTemplate, setSavedTemplate] = useState<CardTemplate>(DEFAULT_TEMPLATE);
  const [editing, setEditing] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);

  useEffect(() => {
    loadCardTemplate()
      .then((t) => { setTemplateState(t); setSavedTemplate(t); })
      .catch((err) => toastRef.current.error(err?.message || 'Modèle de carte non chargé.'));
  }, []);

  const setTemplate = (fn: (t: CardTemplate) => CardTemplate) => setTemplateState(fn);
  const dirty = JSON.stringify(template) !== JSON.stringify(savedTemplate);

  const saveTemplate = async () => {
    setSavingTemplate(true);
    try {
      const t = await saveCardTemplate(template);
      setTemplateState(t);
      setSavedTemplate(t);
      toast.success('Modèle de carte enregistré.');
    } catch (err: any) {
      toast.error(err?.message || 'Enregistrement impossible (droit « configuration » requis).');
    } finally {
      setSavingTemplate(false);
    }
  };

  const v = normalizeValidity(validity);
  const invalid = batch.filter((b) => !MATRICULE_RE.test(b.matricule) || !b.name.trim());
  const cards: PrintCard[] = batch.map((b) => ({ name: b.name, matricule: b.matricule, validity: v || validity }));
  const preview = cards.length ? cards[Math.min(previewIdx, cards.length - 1)] : { ...SAMPLE, validity: v || validity };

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
      if (kind === 'pdf') downloadBlob(await buildPrinterPdf(cards, template), `cartes-aaj-${v}-imprimeur-${stamp}.pdf`);
      else if (kind === 'proof') downloadBlob(await buildProofSheetPdf(cards, template), `cartes-aaj-${v}-planche-A4-${stamp}.pdf`);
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

  return (
    <div className="border border-aaj-border rounded bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">Imprimerie</p>
          <h3 className="text-xl font-black uppercase tracking-tight">Générateur de cartes ({batch.length})</h3>
          <p className="text-xs text-aaj-gray mt-1 max-w-2xl">
            Ajoutez des membres avec le bouton « Imprimer » de la liste. Le fichier imprimeur est au format CR80
            ({CARD_W} × {CARD_H} mm) avec {BLEED} mm de fond perdu : une page par carte, ou recto puis verso si un
            verso est importé. Le texte et le QR code (matricule) sont en vectoriel.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setEditing((e) => !e)}
            className={`${btn} border ${editing ? 'border-aaj-dark' : 'border-aaj-border'} hover:bg-slate-50`}>
            <ImageUp size={14} /> Modèle de carte {template.frontUrl ? '(importé)' : ''}
            {editing ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {batch.length > 0 && (
            <button type="button" onClick={() => setBatch(() => [])} className={`${btn} border border-aaj-border hover:bg-slate-50`}>
              <Trash2 size={14} /> Vider
            </button>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_auto] gap-6">
        <div className="space-y-3 min-w-0">
          {editing && (
            <TemplateEditor template={template} setTemplate={setTemplate} dirty={dirty} onSave={saveTemplate} saving={savingTemplate} />
          )}

          {batch.length === 0 ? (
            <p className="text-sm text-aaj-gray italic">Aucun membre dans le lot.</p>
          ) : (
            <>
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
            </>
          )}
        </div>

        {(batch.length > 0 || editing) && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex gap-3">
              <CardPreview card={preview} template={template} width={210} />
              {template.backUrl && <CardPreview card={preview} template={template} side="back" width={210} />}
            </div>
            <p className="text-[10px] text-aaj-gray uppercase tracking-[2px]">
              {cards.length ? `Aperçu ${Math.min(previewIdx, cards.length - 1) + 1}/${cards.length}` : 'Aperçu (exemple)'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
