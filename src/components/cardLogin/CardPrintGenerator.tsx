/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Générateur de cartes de membre pour l'imprimerie (onglet « Cartes des
 * membres » de Connexions par carte) : lot de membres, modèle de la carte
 * actuelle (import analysé automatiquement : format, positions, polices,
 * couleurs ; réglages fins élément par élément), aperçu, PDF imprimeur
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
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useToast } from '../../lib/toast';
import { api } from '../../lib/api';
import { cardLogin, type CardMember } from '../../lib/cardLogin';
import {
  BLEED,
  CR80_LONG,
  CR80_SHORT,
  DEFAULT_TEMPLATE,
  FONT_LABELS,
  TEXT_KEYS,
  TEXT_LABELS,
  buildCsv,
  buildPrinterPdf,
  buildProofSheetPdf,
  canvasMeasure,
  cardSize,
  cloneTemplate,
  cssFontFamily,
  cssFontWeight,
  defaultValidity,
  downloadBlob,
  ensureCssFonts,
  fontsOf,
  imageBackground,
  layoutCard,
  loadCardTemplate,
  normalizeValidity,
  saveCardTemplate,
  type CardFont,
  type CardTemplate,
  type ExtraText,
  type PrintCard,
  type TextEl,
  type TextKey,
} from '../../lib/memberCardPrint';
import { autoTemplateFromFile, flattenFile, plainImport } from '../../lib/memberCardAutoTemplate';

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

/** Aperçu à l'échelle : même mise en page que le PDF. */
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
  const [fontsReady, setFontsReady] = useState(0);
  const fontKey = JSON.stringify(fontsOf(t));
  useEffect(() => {
    let alive = true;
    ensureCssFonts(JSON.parse(fontKey)).then(() => alive && setFontsReady((n) => n + 1)).catch(() => {});
    return () => { alive = false; };
  }, [fontKey]);
  const { w, h } = cardSize(t.orientation);
  // fontsReady : recalculer les mesures une fois les polices chargées.
  const L = useMemo(() => layoutCard(t, card, canvasMeasure), [t, card, fontsReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const img = side === 'front' ? (imageBackground(t) ? t.frontUrl : null) : t.backUrl;
  const clipId = useMemo(() => `card-clip-${Math.random().toString(36).slice(2)}`, []);
  const gradId = `${clipId}-g`;
  const scale = width / w;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={width}
      height={h * scale}
      className="rounded-[10px] shadow-lg"
      role="img"
      aria-label={side === 'front' ? `Carte de ${card.name}` : 'Verso de la carte'}
    >
      <defs>
        <clipPath id={clipId}><rect width={w} height={h} rx={3.18} /></clipPath>
        {t.bgColor2 && (
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={t.bgColor} />
            <stop offset="1" stopColor={t.bgColor2} />
          </linearGradient>
        )}
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width={w} height={h} fill={t.bgColor2 ? `url(#${gradId})` : t.bgColor} />
        {img && <image href={img} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />}
        {side === 'front' && (
          <>
            {L.texts.map((r, i) => (
              <text key={i} x={r.x} y={r.y} fill={r.color} fontSize={r.size * (25.4 / 72)}
                fontFamily={cssFontFamily(r.font)} fontWeight={cssFontWeight(r.font, r.weight)}
                letterSpacing={r.spacing} style={{ whiteSpace: 'pre' }}>
                {r.text}
              </text>
            ))}
            {L.qr && (
              <g fill={L.qr.color}>
                {L.qr.modules.map((m, i) => (L.qr!.modules_ === 'dots'
                  ? <circle key={i} cx={m.x} cy={m.y} r={L.qr!.cell * 0.42} />
                  : <rect key={i} x={m.x - L.qr!.cell / 2} y={m.y - L.qr!.cell / 2} width={L.qr!.cell * 1.02} height={L.qr!.cell * 1.02} />))}
                {L.qr.finders.map((f, i) => (L.qr!.finders_ === 'round' ? (
                  <g key={`f${i}`}>
                    <circle cx={f.x} cy={f.y} r={L.qr!.cell * 3} fill="none" stroke={L.qr!.color} strokeWidth={L.qr!.cell} />
                    <circle cx={f.x} cy={f.y} r={L.qr!.cell * 1.5} />
                  </g>
                ) : (
                  <g key={`f${i}`}>
                    <rect x={f.x - L.qr!.cell * 3} y={f.y - L.qr!.cell * 3} width={L.qr!.cell * 6} height={L.qr!.cell * 6} fill="none" stroke={L.qr!.color} strokeWidth={L.qr!.cell} />
                    <rect x={f.x - L.qr!.cell * 1.5} y={f.y - L.qr!.cell * 1.5} width={L.qr!.cell * 3} height={L.qr!.cell * 3} />
                  </g>
                )))}
              </g>
            )}
          </>
        )}
      </g>
    </svg>
  );
}

const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';
const cellInput = 'w-full px-1.5 py-1 border border-aaj-border rounded text-xs';

function NumberCell({ value, step = 0.25, onChange }: { value: number; step?: number; onChange: (n: number) => void }) {
  return (
    <input type="number" step={step} value={Math.round(value * 100) / 100}
      onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); if (Number.isFinite(n)) onChange(n); }}
      className={`${cellInput} w-16`} />
  );
}

function ColorCell({ value, fallback, onChange }: { value: string | null; fallback: string; onChange: (c: string | null) => void }) {
  return (
    <span className="flex items-center gap-1">
      <input type="color" value={value ?? fallback} onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="w-7 h-7 border border-aaj-border rounded" title={value ?? 'couleur générale'} />
      {value && (
        <button type="button" onClick={() => onChange(null)} className="text-[10px] text-aaj-gray hover:text-aaj-dark" title="Revenir à la couleur générale">
          <Undo2 size={12} />
        </button>
      )}
    </span>
  );
}

const uploadPng = async (blob: Blob, name: string) => {
  const type = blob.type || 'image/png';
  const res = await api.uploadFile(new File([blob], name, { type }), 'misc', 'private');
  return { id: res.id, url: res.url };
};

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
  const [busy, setBusy] = useState<'front' | 'back' | 'reanalyze' | null>(null);
  const [progress, setProgress] = useState('');
  const frontInput = useRef<HTMLInputElement>(null);
  const backInput = useRef<HTMLInputElement>(null);
  const [showFine, setShowFine] = useState(false);

  /** Import + analyse automatique ; si l'analyse échoue, import simple. */
  const importFront = async (file: File, keepSource?: { id: string; url: string }) => {
    try {
      const res = await autoTemplateFromFile(file, t, setProgress);
      setProgress('Enregistrement des images…');
      const front = await uploadPng(res.front, 'carte-aaj-recto.png');
      const source = keepSource ?? await uploadPng(res.source, 'carte-aaj-modele-origine.jpg');
      const back = res.back ? await uploadPng(res.back, 'carte-aaj-verso.png') : null;
      setTemplate((cur) => ({
        ...res.template,
        frontId: front.id, frontUrl: front.url,
        sourceId: source.id, sourceUrl: source.url,
        backId: back ? back.id : cur.backId, backUrl: back ? back.url : cur.backUrl,
      }));
      toast.success('Paramètres de la carte relevés : la carte est redessinée. Vérifiez l\'aperçu puis enregistrez.');
    } catch (err: any) {
      toast.error(`${err?.message || 'Analyse impossible.'} Import simple sans adaptation automatique.`);
      setProgress('Import simple…');
      const { blob, orientation } = await plainImport(file);
      const front = await uploadPng(blob, 'carte-aaj-recto.png');
      setTemplate((cur) => ({ ...cur, orientation, frontId: front.id, frontUrl: front.url, useImage: true, analysis: null }));
    }
  };

  const onFile = async (side: 'front' | 'back', file: File | undefined) => {
    if (!file) return;
    setBusy(side);
    try {
      if (side === 'front') {
        await importFront(file);
      } else {
        setProgress('Détection et redressement du verso…');
        let blob: Blob;
        try {
          blob = (await flattenFile(file)).blob;
        } catch {
          blob = (await plainImport(file)).blob;
        }
        const back = await uploadPng(blob, 'carte-aaj-verso.png');
        setTemplate((cur) => ({ ...cur, backId: back.id, backUrl: back.url }));
        toast.success('Verso importé.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Import impossible.');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const reanalyze = async () => {
    if (!t.sourceUrl || !t.sourceId) return;
    setBusy('reanalyze');
    try {
      const blob = await (await fetch(t.sourceUrl, { credentials: 'same-origin' })).blob();
      await importFront(new File([blob], 'modele.jpg', { type: blob.type || 'image/jpeg' }), { id: t.sourceId, url: t.sourceUrl });
    } catch (err: any) {
      toast.error(err?.message || 'Analyse impossible.');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  const setEl = (key: TextKey, patch: Partial<TextEl>) =>
    setTemplate((c) => ({ ...c, [key]: { ...c[key], ...patch } }));
  const setExtra = (i: number, patch: Partial<ExtraText>) =>
    setTemplate((c) => ({ ...c, extras: c.extras.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));
  const addExtra = () =>
    setTemplate((c) => {
      const { w, h } = cardSize(c.orientation);
      return { ...c, extras: [...c.extras, { ...c.name, x: w / 2, y: h - 6, size: 7, spacing: 0, weight: 'bold', align: 'center', color: null, font: null, show: true, text: 'CARTE ADHÉRENT', inBackground: true }] };
    });

  /** Cellules communes d'une ligne de texte (position, corps, police…). */
  const textCells = (el: TextEl, set: (p: Partial<TextEl>) => void) => (
    <>
      <td className="pr-2"><input type="checkbox" checked={el.show} onChange={(e) => set({ show: e.target.checked })} /></td>
      <td className="pr-2"><NumberCell value={el.x} onChange={(n) => set({ x: n })} /></td>
      <td className="pr-2"><NumberCell value={el.y} onChange={(n) => set({ y: n })} /></td>
      <td className="pr-2"><NumberCell value={el.size} step={0.5} onChange={(n) => set({ size: Math.max(2, n) })} /></td>
      <td className="pr-2"><NumberCell value={el.spacing} step={0.05} onChange={(n) => set({ spacing: n })} /></td>
      <td className="pr-2">
        <select value={el.font ?? ''} onChange={(e) => set({ font: (e.target.value || null) as CardFont | null })} className={cellInput}>
          <option value="">(générale)</option>{fontOptions}
        </select>
      </td>
      <td className="pr-2">
        <select value={el.weight} onChange={(e) => set({ weight: e.target.value as TextEl['weight'] })} className={cellInput}>
          <option value="normal">Normal</option><option value="medium">Medium</option><option value="semibold">Semi-gras</option>
          <option value="bold">Gras</option><option value="extrabold">Extra-gras</option>
        </select>
      </td>
      <td className="pr-2">
        <select value={el.align} onChange={(e) => set({ align: e.target.value as TextEl['align'] })} className={cellInput}>
          <option value="left">Gauche</option><option value="center">Centre</option><option value="right">Droite</option>
        </select>
      </td>
      <td><ColorCell value={el.color} fallback={t.textColor} onChange={(c) => set({ color: c })} /></td>
    </>
  );
  const setQr = (patch: Partial<CardTemplate['qr']>) => setTemplate((c) => ({ ...c, qr: { ...c.qr, ...patch } }));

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
        {side === 'front' && t.sourceUrl && (
          <button type="button" disabled={busy !== null} onClick={reanalyze}
            className={`${btn} border border-aaj-border hover:bg-slate-50`} title="Relancer l'analyse automatique sur l'image importée">
            {busy === 'reanalyze' ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Ré-analyser
          </button>
        )}
        {has && (
          <button type="button" disabled={busy !== null}
            onClick={() => setTemplate((cur) => (side === 'front'
              ? { ...cur, frontId: null, frontUrl: null, useImage: false }
              : { ...cur, backId: null, backUrl: null }))}
            className={`${btn} border border-aaj-border hover:bg-red-50 text-red-700`}>
            <X size={14} /> Retirer
          </button>
        )}
        {!has && <span className="text-xs text-aaj-gray">{side === 'front' ? (t.sourceUrl ? 'paramètres relevés, sans image de fond' : 'gabarit par défaut (bleu marine)') : 'aucun verso'}</span>}
        {has && side === 'front' && <span className="text-xs text-aaj-gray">{imageBackground(t) ? 'image utilisée comme fond' : 'paramètres relevés, carte redessinée'}</span>}
      </div>
    );
  };

  const fontOptions = (Object.keys(FONT_LABELS) as CardFont[]).map((f) => <option key={f} value={f}>{FONT_LABELS[f]}</option>);

  return (
    <div className="space-y-4 border-t border-aaj-border pt-4">
      <p className="text-xs text-aaj-gray max-w-3xl leading-relaxed">
        <Sparkles size={12} className="inline mr-1 text-aaj-royal" />
        Importez la carte actuellement utilisée (PDF du graphiste, image ou même photo). Le générateur
        l&apos;analyse automatiquement : il détoure et redresse la carte, puis relève le format, le fond,
        la position, la police, la taille, l&apos;espacement et la couleur de chaque élément ainsi que les
        textes fixes. La carte est ensuite <b>entièrement redessinée</b> en vectoriel avec ces paramètres ;
        l&apos;image importée ne sert de fond que si vous le demandez. Les images restent privées
        (administrateurs).
      </p>
      <div className="space-y-2">
        {sideRow('front', 'Recto')}
        {sideRow('back', 'Verso')}
        {progress && (
          <p className="text-xs text-aaj-royal flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> {progress}</p>
        )}
      </div>

      {t.analysis && (
        <div className="text-xs bg-slate-50 border border-aaj-border rounded p-3 space-y-1">
          <p className="font-bold text-aaj-dark">Analyse automatique du modèle</p>
          {t.analysis.summary && <p className="text-aaj-gray">{t.analysis.summary}</p>}
          <ul className="list-disc pl-4 text-aaj-gray space-y-0.5">
            {t.analysis.notes.map((n, i) => (
              <li key={i} className={/photo|non repér|non standard/i.test(n) ? 'text-amber-700' : ''}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <label className="text-xs text-aaj-gray">
          Format
          <select value={t.orientation} onChange={(e) => setTemplate((c) => ({ ...c, orientation: e.target.value as CardTemplate['orientation'] }))}
            className="block mt-1 px-2 py-2 border border-aaj-border rounded text-sm">
            <option value="portrait">CR80 portrait ({CR80_SHORT} × {CR80_LONG})</option>
            <option value="landscape">CR80 paysage ({CR80_LONG} × {CR80_SHORT})</option>
          </select>
        </label>
        <label className="text-xs text-aaj-gray">
          Police générale
          <select value={t.font} onChange={(e) => setTemplate((c) => ({ ...c, font: e.target.value as CardFont }))}
            className="block mt-1 px-2 py-2 border border-aaj-border rounded text-sm">{fontOptions}</select>
        </label>
        <label className="text-xs text-aaj-gray">
          Couleur générale
          <span className="flex items-center gap-2 mt-1">
            <input type="color" value={t.textColor} onChange={(e) => setTemplate((c) => ({ ...c, textColor: e.target.value.toUpperCase() }))} className="w-9 h-9 border border-aaj-border rounded" />
            <span className="font-mono">{t.textColor}</span>
          </span>
        </label>
        <label className="text-xs text-aaj-gray">
          Fond{t.bgColor2 ? ' (dégradé haut → bas)' : ''}
          <span className="flex items-center gap-2 mt-1">
            <input type="color" value={t.bgColor} onChange={(e) => setTemplate((c) => ({ ...c, bgColor: e.target.value.toUpperCase() }))} className="w-9 h-9 border border-aaj-border rounded" />
            {t.bgColor2 && (
              <input type="color" value={t.bgColor2} onChange={(e) => setTemplate((c) => ({ ...c, bgColor2: e.target.value.toUpperCase() }))} className="w-9 h-9 border border-aaj-border rounded" />
            )}
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={!!t.bgColor2}
                onChange={(e) => setTemplate((c) => ({ ...c, bgColor2: e.target.checked ? c.bgColor : null }))} />
              dégradé
            </label>
          </span>
        </label>
        <label className={`flex items-center gap-2 text-xs pb-2 ${t.frontUrl ? 'text-aaj-gray' : 'text-slate-300'}`}
          title="Sinon la carte importée sert seulement à relever les paramètres et tout est redessiné.">
          <input type="checkbox" disabled={!t.frontUrl} checked={imageBackground(t)}
            onChange={(e) => setTemplate((c) => ({ ...c, useImage: e.target.checked }))} />
          Utiliser l&apos;image importée comme fond
        </label>
        <button type="button" onClick={() => setShowFine((s) => !s)} className={`${btn} border border-aaj-border hover:bg-slate-50`}>
          Réglages fins {showFine ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {showFine && (
        <div className="overflow-x-auto">
          <table className="text-xs text-aaj-gray border-collapse">
            <thead>
              <tr className="text-left">
                <th className="pr-2 py-1">Élément</th><th className="pr-2">Afficher</th><th className="pr-2">X (mm)</th>
                <th className="pr-2">Ligne de base (mm)</th><th className="pr-2">Corps (pt)</th><th className="pr-2">Interlettrage (mm)</th>
                <th className="pr-2">Police</th><th className="pr-2">Graisse</th><th className="pr-2">Alignement</th><th>Couleur</th>
              </tr>
            </thead>
            <tbody>
              {TEXT_KEYS.map((k) => {
                const el = t[k];
                return (
                  <tr key={k} className="border-t border-aaj-border">
                    <td className="pr-2 py-1 font-bold text-aaj-dark whitespace-nowrap">
                      {k === 'matLabel' || k === 'valLabel' ? (
                        <input value={k === 'matLabel' ? t.matLabelText : t.valLabelText}
                          onChange={(e) => setTemplate((c) => ({ ...c, [k === 'matLabel' ? 'matLabelText' : 'valLabelText']: e.target.value }))}
                          className={`${cellInput} w-28`} title={TEXT_LABELS[k]} />
                      ) : TEXT_LABELS[k]}
                    </td>
                    {textCells(el, (patch) => setEl(k, patch))}
                  </tr>
                );
              })}
              {t.extras.map((ex, i) => (
                <tr key={`x${i}`} className="border-t border-aaj-border">
                  <td className="pr-2 py-1 whitespace-nowrap">
                    <span className="flex items-center gap-1">
                      <input value={ex.text} onChange={(e) => setExtra(i, { text: e.target.value })} className={`${cellInput} w-28`} title="Texte fixe" />
                      <button type="button" onClick={() => setTemplate((c) => ({ ...c, extras: c.extras.filter((_, j) => j !== i) }))}
                        className="text-aaj-gray hover:text-red-700" title="Supprimer ce texte"><X size={12} /></button>
                    </span>
                  </td>
                  {textCells(ex, (patch) => setExtra(i, patch))}
                </tr>
              ))}
              <tr className="border-t border-aaj-border">
                <td className="pr-2 py-1 font-bold text-aaj-dark">QR code</td>
                <td className="pr-2"><input type="checkbox" checked={t.qr.show} onChange={(e) => setQr({ show: e.target.checked })} /></td>
                <td className="pr-2"><NumberCell value={t.qr.x} onChange={(n) => setQr({ x: n })} /></td>
                <td className="pr-2" title="Haut du QR code"><NumberCell value={t.qr.y} onChange={(n) => setQr({ y: n })} /></td>
                <td className="pr-2" title="Côté du QR code (mm)"><NumberCell value={t.qr.size} step={0.5} onChange={(n) => setQr({ size: Math.max(5, n) })} /></td>
                <td className="pr-2 text-[10px]">côté en mm</td>
                <td className="pr-2">
                  <select value={t.qr.modules} onChange={(e) => setQr({ modules: e.target.value as CardTemplate['qr']['modules'] })} className={cellInput}>
                    <option value="dots">Points</option><option value="squares">Carrés</option>
                  </select>
                </td>
                <td className="pr-2" colSpan={2}>
                  <select value={t.qr.finders} onChange={(e) => setQr({ finders: e.target.value as CardTemplate['qr']['finders'] })} className={cellInput}>
                    <option value="round">Repères ronds</option><option value="square">Repères carrés</option>
                  </select>
                </td>
                <td><ColorCell value={t.qr.color} fallback={t.textColor} onChange={(c) => setQr({ color: c })} /></td>
              </tr>
            </tbody>
          </table>
          <button type="button" onClick={addExtra} className={`${btn} border border-aaj-border hover:bg-slate-50 mt-2`}>
            + Texte fixe
          </button>
          <div className="flex flex-wrap items-center gap-2 mt-3 text-xs">
            <label className="flex items-center gap-1 whitespace-nowrap">
              Contenu du QR
              <input value={t.qr.content} onChange={(e) => setQr({ content: e.target.value })}
                className={`${cellInput} w-56`} placeholder="{matricule}"
                title="Texte encodé ; {matricule}, {nom} et {validite} sont remplacés pour chaque membre" />
            </label>
            <label className="flex items-center gap-1 whitespace-nowrap" title="Plus la version est élevée, plus le QR est dense (21 + 4 × (v − 1) modules de côté)">
              Densité
              <select value={t.qr.version ?? ''} onChange={(e) => setQr({ version: e.target.value ? Number(e.target.value) : null })} className={cellInput}>
                <option value="">Minimale</option>
                {Array.from({ length: 15 }, (_, i) => i + 2).map((v) => (
                  <option key={v} value={v}>Version {v} ({17 + 4 * v} modules)</option>
                ))}
              </select>
            </label>
          </div>
          <p className="text-[11px] text-aaj-gray mt-2">
            Textes fixes et intitulés : redessinés, sauf quand l&apos;image importée sert de fond (ils y figurent déjà).
            X : centre, bord gauche ou bord droit selon l&apos;alignement. Ligne de base : bas des capitales.
            Le QR code se règle par son centre (X), son haut et son côté. Un nom trop long est réduit puis passe sur deux lignes.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={saving || !dirty} onClick={onSave}
          className={`${btn} bg-aaj-dark text-white hover:opacity-90`}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          Enregistrer le modèle
        </button>
        <button type="button"
          onClick={() => setTemplate((c) => ({ ...cloneTemplate(DEFAULT_TEMPLATE), frontId: c.frontId, frontUrl: c.frontUrl, backId: c.backId, backUrl: c.backUrl, sourceId: c.sourceId, sourceUrl: c.sourceUrl, analysis: c.analysis, useImage: false }))}
          className={`${btn} border border-aaj-border hover:bg-slate-50`}>
          <Undo2 size={14} /> Réglages par défaut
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
  const [template, setTemplateState] = useState<CardTemplate>(() => cloneTemplate(DEFAULT_TEMPLATE));
  const [savedTemplate, setSavedTemplate] = useState<CardTemplate>(() => cloneTemplate(DEFAULT_TEMPLATE));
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
  const cards: PrintCard[] = useMemo(
    () => batch.map((b) => ({ name: b.name, matricule: b.matricule, validity: v || validity })),
    [batch, v, validity]
  );
  const sample = useMemo(() => ({ ...SAMPLE, validity: v || validity }), [v, validity]);
  const preview = cards.length ? cards[Math.min(previewIdx, cards.length - 1)] : sample;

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
      else downloadBlob(buildCsv(cards, template), `cartes-aaj-${v}-donnees-${stamp}.csv`);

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

  const { w: cw, h: ch } = cardSize(template.orientation);

  return (
    <div className="border border-aaj-border rounded bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">Imprimerie</p>
          <h3 className="text-xl font-black uppercase tracking-tight">Générateur de cartes ({batch.length})</h3>
          <p className="text-xs text-aaj-gray mt-1 max-w-2xl">
            Ajoutez des membres avec le bouton « Imprimer » de la liste. Le fichier imprimeur est au format CR80
            ({cw} × {ch} mm) avec {BLEED} mm de fond perdu : une page par carte, ou recto puis verso si un
            verso est importé. Le texte et le QR code sont en vectoriel.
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

      <div className="grid lg:grid-cols-[minmax(0,1fr)_auto] gap-6">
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
            <div className="flex flex-wrap justify-center gap-3">
              <CardPreview card={preview} template={template} width={template.orientation === 'portrait' ? 230 : 320} />
              {template.backUrl && <CardPreview card={preview} template={template} side="back" width={template.orientation === 'portrait' ? 230 : 320} />}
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
