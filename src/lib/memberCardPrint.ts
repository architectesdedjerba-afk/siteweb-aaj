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
 * Le modèle de la carte actuellement utilisée peut être importé : il est
 * analysé (cf. memberCardAutoTemplate.ts) pour en déduire le format, la
 * position, la police, la taille, l'interlettrage et la couleur de chaque
 * élément, et sert de fond une fois les données d'exemple effacées. Le
 * modèle est enregistré dans config/memberCardTemplate, les images en
 * fichiers privés (lisibles par les administrateurs seulement).
 *
 * Une même mise en page (layoutCard) sert à l'aperçu et au PDF ; les données
 * variables sont dessinées en vectoriel (jsPDF).
 */

import QRCode from 'qrcode';
import { api } from './api';

/** Format CR80 (carte bancaire), en mm, côté court × côté long. */
export const CR80_SHORT = 53.98;
export const CR80_LONG = 85.6;
/** Rétrocompatibilité : dimensions portrait. */
export const CARD_W = CR80_SHORT;
export const CARD_H = CR80_LONG;
/** Fond perdu demandé par la plupart des imprimeurs. */
export const BLEED = 2;
/** 1 pt en mm. */
export const PT = 25.4 / 72;
/** Marge intérieure minimale pour le nom (mm). */
export const SAFE_MARGIN = 2.5;

export type CardOrientation = 'portrait' | 'landscape';
export type CardFont = 'helvetica' | 'times' | 'courier' | 'montserrat' | 'oswald' | 'playfair';
export type CardWeight = 'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold';
export const CARD_WEIGHTS: readonly CardWeight[] = ['normal', 'medium', 'semibold', 'bold', 'extrabold'];
export type CardAlign = 'left' | 'center' | 'right';

export const FONT_LABELS: Record<CardFont, string> = {
  helvetica: 'Helvetica / Arial',
  montserrat: 'Montserrat',
  oswald: 'Oswald (condensée)',
  times: 'Times (serif)',
  playfair: 'Playfair Display (serif)',
  courier: 'Courier (chasse fixe)',
};

/** Hauteur des capitales, en fraction du corps. */
export const CAP_HEIGHT: Record<CardFont, number> = {
  helvetica: 0.718,
  times: 0.662,
  courier: 0.571,
  montserrat: 0.7,
  oswald: 0.81,
  playfair: 0.708,
};

export interface TextEl {
  show: boolean;
  /** Point d'ancrage horizontal (mm) : centre, bord gauche ou bord droit selon align. */
  x: number;
  /** Ligne de base (mm depuis le haut). */
  y: number;
  /** Corps en pt. */
  size: number;
  /** Interlettrage en mm. */
  spacing: number;
  /** null = police / couleur générales du modèle. */
  font: CardFont | null;
  weight: CardWeight;
  color: string | null;
  align: CardAlign;
  /** Déjà imprimé sur l'image de fond importée : pas redessiné quand elle sert de fond. */
  inBackground?: boolean;
}

/** Texte fixe relevé sur la carte importée (association, « CARTE ADHÉRENT »…). */
export interface ExtraText extends TextEl {
  text: string;
}

export interface QrEl {
  show: boolean;
  /** Centre horizontal (mm). */
  x: number;
  /** Haut (mm). */
  y: number;
  /** Côté (mm). */
  size: number;
  color: string | null;
  modules: 'dots' | 'squares';
  finders: 'round' | 'square';
  /** Contenu encodé : {matricule}, {nom} et {validite} sont remplacés. */
  content: string;
  /** Version minimale (densité : 21 + 4 × (v − 1) modules de côté) ; null = la plus petite possible. */
  version: number | null;
}

export const QR_DEFAULT_CONTENT = '{matricule}';

export interface CardTemplate {
  version: 2;
  orientation: CardOrientation;
  /** Fond du recto (fichier privé /api/files/{id}), données d'exemple effacées. */
  frontId: string | null;
  frontUrl: string | null;
  /** Verso, identique pour toutes les cartes. */
  backId: string | null;
  backUrl: string | null;
  /** Image importée d'origine (pour relancer l'analyse). */
  sourceId: string | null;
  sourceUrl: string | null;
  /**
   * true : l'image importée (nettoyée) sert de fond. false (par défaut) : la
   * carte importée ne sert qu'à relever les paramètres, le fond est redessiné
   * (couleur ou dégradé détectés) et tout est vectoriel.
   */
  useImage: boolean;
  /** Couleur du fond (et du fond perdu). */
  bgColor: string;
  /** Si renseignée : dégradé vertical de bgColor (haut) à bgColor2 (bas). */
  bgColor2: string | null;
  textColor: string;
  font: CardFont;
  name: TextEl;
  matLabel: TextEl;
  mat: TextEl;
  valLabel: TextEl;
  val: TextEl;
  qr: QrEl;
  matLabelText: string;
  valLabelText: string;
  /** Textes fixes de la carte, redessinés quand l'image ne sert pas de fond. */
  extras: ExtraText[];
  /** Résumé de la dernière analyse automatique. */
  analysis: { summary: string; isPhoto: boolean; model: string; at: string; notes: string[] } | null;
}

export type TextKey = 'name' | 'matLabel' | 'mat' | 'valLabel' | 'val';
export const TEXT_KEYS: TextKey[] = ['name', 'matLabel', 'mat', 'valLabel', 'val'];
export const TEXT_LABELS: Record<TextKey, string> = {
  name: 'Nom',
  matLabel: 'Intitulé « Matricule »',
  mat: 'Matricule',
  valLabel: 'Intitulé « Validité »',
  val: 'Validité',
};

export function cardSize(o: CardOrientation): { w: number; h: number } {
  return o === 'portrait' ? { w: CR80_SHORT, h: CR80_LONG } : { w: CR80_LONG, h: CR80_SHORT };
}

/** Ligne de base d'un texte en capitales centré verticalement sur `middle`. */
const baselineFor = (middle: number, sizePt: number, font: CardFont = 'helvetica') =>
  Math.round((middle + (CAP_HEIGHT[font] * sizePt * PT) / 2) * 100) / 100;

const text = (y: number, size: number, spacing: number, weight: CardWeight, show = true): TextEl => ({
  show, x: CR80_SHORT / 2, y: baselineFor(y, size), size, spacing, font: null, weight, color: null, align: 'center',
});

export const DEFAULT_TEMPLATE: CardTemplate = {
  version: 2,
  orientation: 'portrait',
  frontId: null,
  frontUrl: null,
  backId: null,
  backUrl: null,
  sourceId: null,
  sourceUrl: null,
  useImage: false,
  bgColor: '#0B1F3A',
  bgColor2: null,
  textColor: '#C9CED6',
  font: 'helvetica',
  name: text(14, 11, 0, 'bold'),
  matLabel: text(30, 6.5, 0.6, 'normal'),
  mat: text(37, 14, 0.3, 'bold'),
  valLabel: text(46, 6.5, 0.6, 'normal'),
  val: text(52.5, 12, 0.3, 'bold'),
  qr: { show: true, x: CR80_SHORT / 2, y: 58, size: 22, color: null, modules: 'dots', finders: 'round', content: QR_DEFAULT_CONTENT, version: null },
  matLabelText: 'MATRICULE',
  valLabelText: 'VALIDITÉ',
  extras: [],
  analysis: null,
};

export const cloneTemplate = (t: CardTemplate): CardTemplate => JSON.parse(JSON.stringify(t));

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
// Modèle enregistré (avec reprise du format v1)
// ---------------------------------------------------------------------------

const TEMPLATE_DOC_ID = 'memberCardTemplate';
const HEX_RE = /^#[0-9a-f]{6}$/i;
const FONTS = Object.keys(FONT_LABELS) as CardFont[];

const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const str = (v: unknown, def: string | null) => (typeof v === 'string' ? v : v === null ? null : def);
const color = (v: unknown, def: string | null) => (typeof v === 'string' && HEX_RE.test(v) ? v.toUpperCase() : v === null ? null : def);
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);

function sanitizeText(raw: any, def: TextEl): TextEl {
  if (!raw || typeof raw !== 'object') return { ...def };
  return {
    show: typeof raw.show === 'boolean' ? raw.show : def.show,
    x: num(raw.x, def.x),
    y: num(raw.y, def.y),
    size: Math.max(2, num(raw.size, def.size)),
    spacing: num(raw.spacing, def.spacing),
    font: raw.font === null ? null : oneOf(raw.font, FONTS, def.font ?? 'helvetica'),
    weight: oneOf(raw.weight, CARD_WEIGHTS, def.weight),
    color: color(raw.color, def.color),
    align: oneOf(raw.align, ['left', 'center', 'right'] as const, def.align),
    ...(raw.inBackground ? { inBackground: true } : {}),
  };
}

/** Modèle v1 (positions simples, tout centré) → v2. */
function fromV1(raw: Record<string, any>): CardTemplate {
  const d = DEFAULT_TEMPLATE;
  const cx = CR80_SHORT / 2 + num(raw.offsetX, 0);
  const show = typeof raw.showLabels === 'boolean' ? raw.showLabels : true;
  const el = (yMid: unknown, defMid: number, size: unknown, defSize: number, base: TextEl, s = true): TextEl => {
    const sz = num(size, defSize);
    return { ...base, show: s, x: cx, y: baselineFor(num(yMid, defMid), sz), size: sz };
  };
  return {
    ...cloneTemplate(d),
    frontId: str(raw.frontId, null),
    frontUrl: str(raw.frontUrl, null),
    backId: str(raw.backId, null),
    backUrl: str(raw.backUrl, null),
    useImage: typeof raw.frontUrl === 'string',
    bgColor: color(raw.bgColor, d.bgColor) ?? d.bgColor,
    textColor: color(raw.textColor, d.textColor) ?? d.textColor,
    name: el(raw.nameY, 14, raw.nameSize, 11, d.name),
    matLabel: el(raw.matLabelY, 30, raw.labelSize, 6.5, d.matLabel, show),
    mat: el(raw.matValueY, 37, raw.matSize, 14, d.mat),
    valLabel: el(raw.valLabelY, 46, raw.labelSize, 6.5, d.valLabel, show),
    val: el(raw.valValueY, 52.5, raw.valSize, 12, d.val),
    qr: { ...d.qr, x: cx, y: num(raw.qrTop, 58), size: num(raw.qrSize, 22), show: num(raw.qrSize, 22) > 0 },
  };
}

export function sanitizeTemplate(raw: Record<string, any> | null | undefined): CardTemplate {
  const d = DEFAULT_TEMPLATE;
  if (!raw) return cloneTemplate(d);
  if (raw.version !== 2) return fromV1(raw);
  const q = raw.qr && typeof raw.qr === 'object' ? raw.qr : {};
  return {
    version: 2,
    orientation: oneOf(raw.orientation, ['portrait', 'landscape'] as const, 'portrait'),
    frontId: str(raw.frontId, null),
    frontUrl: str(raw.frontUrl, null),
    backId: str(raw.backId, null),
    backUrl: str(raw.backUrl, null),
    sourceId: str(raw.sourceId, null),
    sourceUrl: str(raw.sourceUrl, null),
    useImage: typeof raw.useImage === 'boolean' ? raw.useImage : typeof raw.frontUrl === 'string',
    bgColor: color(raw.bgColor, d.bgColor) ?? d.bgColor,
    bgColor2: color(raw.bgColor2, null),
    textColor: color(raw.textColor, d.textColor) ?? d.textColor,
    font: oneOf(raw.font, FONTS, d.font),
    name: sanitizeText(raw.name, d.name),
    matLabel: sanitizeText(raw.matLabel, d.matLabel),
    mat: sanitizeText(raw.mat, d.mat),
    valLabel: sanitizeText(raw.valLabel, d.valLabel),
    val: sanitizeText(raw.val, d.val),
    qr: {
      show: typeof q.show === 'boolean' ? q.show : d.qr.show,
      x: num(q.x, d.qr.x),
      y: num(q.y, d.qr.y),
      size: Math.max(5, num(q.size, d.qr.size)),
      color: color(q.color, null),
      modules: oneOf(q.modules, ['dots', 'squares'] as const, d.qr.modules),
      finders: oneOf(q.finders, ['round', 'square'] as const, d.qr.finders),
      content: typeof q.content === 'string' && q.content.trim() ? q.content.slice(0, 500) : d.qr.content,
      version: typeof q.version === 'number' && q.version >= 1 && q.version <= 40 ? Math.round(q.version) : null,
    },
    matLabelText: typeof raw.matLabelText === 'string' && raw.matLabelText.trim() ? raw.matLabelText : d.matLabelText,
    valLabelText: typeof raw.valLabelText === 'string' && raw.valLabelText.trim() ? raw.valLabelText : d.valLabelText,
    extras: Array.isArray(raw.extras)
      ? raw.extras
          .filter((e: any) => e && typeof e.text === 'string' && e.text.trim())
          .slice(0, 20)
          .map((e: any) => ({ ...sanitizeText(e, { ...d.name, weight: 'normal' }), text: String(e.text), inBackground: true }))
      : [],
    analysis: raw.analysis && typeof raw.analysis === 'object'
      ? {
          summary: String(raw.analysis.summary ?? ''),
          isPhoto: !!raw.analysis.isPhoto,
          model: String(raw.analysis.model ?? ''),
          at: String(raw.analysis.at ?? ''),
          notes: Array.isArray(raw.analysis.notes) ? raw.analysis.notes.map(String) : [],
        }
      : null,
  };
}

export async function loadCardTemplate(): Promise<CardTemplate> {
  try {
    const res = await api.get('config', TEMPLATE_DOC_ID);
    return sanitizeTemplate(res.item);
  } catch (err: any) {
    if (err?.status === 404) return cloneTemplate(DEFAULT_TEMPLATE);
    throw err;
  }
}

export async function saveCardTemplate(t: CardTemplate): Promise<CardTemplate> {
  const payload = JSON.parse(JSON.stringify(t)) as Record<string, unknown>;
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
// Polices
// ---------------------------------------------------------------------------

const FONT_FILES: Partial<Record<CardFont, Partial<Record<CardWeight, string>>>> = {
  montserrat: {
    normal: 'Montserrat-400.ttf', medium: 'Montserrat-500.ttf', semibold: 'Montserrat-600.ttf',
    bold: 'Montserrat-700.ttf', extrabold: 'Montserrat-800.ttf',
  },
  oswald: { normal: 'Oswald-400.ttf', medium: 'Oswald-500.ttf', semibold: 'Oswald-600.ttf', bold: 'Oswald-700.ttf' },
  playfair: { normal: 'PlayfairDisplay-400.ttf', bold: 'PlayfairDisplay-700.ttf' },
};

const CSS_FAMILY: Record<CardFont, string> = {
  helvetica: 'Helvetica, Arial, sans-serif',
  times: '"Times New Roman", Times, serif',
  courier: '"Courier New", Courier, monospace',
  montserrat: '"AAJCard Montserrat", Montserrat, sans-serif',
  oswald: '"AAJCard Oswald", sans-serif',
  playfair: '"AAJCard Playfair", serif',
};
const CSS_FACE: Partial<Record<CardFont, string>> = {
  montserrat: 'AAJCard Montserrat',
  oswald: 'AAJCard Oswald',
  playfair: 'AAJCard Playfair',
};
const WEIGHT_NUM: Record<CardWeight, number> = { normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800 };
/** Graisse la plus proche parmi celles disponibles (ordre de repli). */
const WEIGHT_FALLBACK: Record<CardWeight, CardWeight[]> = {
  normal: ['normal'], medium: ['medium', 'normal'], semibold: ['semibold', 'bold', 'normal'],
  bold: ['bold', 'normal'], extrabold: ['extrabold', 'bold', 'normal'],
};
const availWeight = (font: CardFont, w: CardWeight): CardWeight => {
  const files = FONT_FILES[font];
  if (!files) return w === 'normal' || w === 'medium' ? 'normal' : 'bold';
  return WEIGHT_FALLBACK[w].find((x) => files[x]) ?? 'normal';
};

/** Fichier TTF utilisé pour une police et une graisse (la plus proche disponible). */
function fontFile(font: CardFont, weight: CardWeight): string | null {
  const files = FONT_FILES[font];
  if (!files) return null;
  return files[availWeight(font, weight)] ?? null;
}

export const cssFontFamily = (f: CardFont) => CSS_FAMILY[f];
export const cssFontWeight = (font: CardFont, w: CardWeight) => {
  return WEIGHT_NUM[availWeight(font, w)];
};

const fontDataCache = new Map<string, Promise<ArrayBuffer>>();
const fetchFont = (file: string) => {
  let p = fontDataCache.get(file);
  if (!p) {
    p = fetch(`/fonts/card/${file}`).then((r) => {
      if (!r.ok) throw new Error(`Police ${file} introuvable.`);
      return r.arrayBuffer();
    });
    fontDataCache.set(file, p);
  }
  return p;
};

const loadedCss = new Set<string>();
/** Charge dans la page les polices utilisées par le modèle (aperçu, mesures). */
export async function ensureCssFonts(fonts: Array<[CardFont, CardWeight]>): Promise<void> {
  await Promise.all(fonts.map(async ([font, weight]) => {
    const file = fontFile(font, weight);
    const face = CSS_FACE[font];
    if (!file || !face || loadedCss.has(file) || typeof FontFace === 'undefined') return;
    loadedCss.add(file);
    const ff = new FontFace(face, await fetchFont(file), { weight: String(cssFontWeight(font, weight)) });
    await ff.load();
    document.fonts.add(ff);
  }));
}

export function fontsOf(t: CardTemplate): Array<[CardFont, CardWeight]> {
  return [...TEXT_KEYS.map((k) => t[k]), ...t.extras].map((e) => [e.font ?? t.font, e.weight] as [CardFont, CardWeight]);
}

/** L'image importée sert-elle de fond ? */
export const imageBackground = (t: CardTemplate) => t.useImage && !!t.frontUrl;

// ---------------------------------------------------------------------------
// QR code
// ---------------------------------------------------------------------------

export interface QrShape {
  /** Taille d'un module en mm. */
  cell: number;
  /** Centres des modules sombres (hors repères). */
  modules: Array<{ x: number; y: number }>;
  /** Centres des trois repères. */
  finders: Array<{ x: number; y: number }>;
}

/** Contenu du QR d'une carte (modèle de contenu avec ses champs remplacés). */
export function qrContent(t: CardTemplate, card: PrintCard): string {
  const out = (t.qr.content || QR_DEFAULT_CONTENT)
    .replace(/\{matricule\}/gi, card.matricule.toUpperCase())
    .replace(/\{nom\}/gi, printedName(card.name))
    .replace(/\{validit[eé]\}/gi, card.validity);
  return out.trim() || card.matricule.toUpperCase();
}

/** QR dans un carré de `size` mm dont le coin haut-gauche est (left, top). */
export function qrShape(content: string, size: number, left: number, top: number, minVersion: number | null = null): QrShape {
  let qr = QRCode.create(content, { errorCorrectionLevel: 'M' });
  // Densité imposée (pour ressembler à la carte existante) : version supérieure.
  if (minVersion && minVersion > qr.version) qr = QRCode.create(content, { errorCorrectionLevel: 'M', version: Math.min(40, minVersion) });
  const n = qr.modules.size;
  const cell = size / n;
  const inFinder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const modules: QrShape['modules'] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (inFinder(r, c) || !qr.modules.get(r, c)) continue;
      modules.push({ x: left + (c + 0.5) * cell, y: top + (r + 0.5) * cell });
    }
  }
  const finders = [[0, 0], [0, n - 7], [n - 7, 0]].map(([r, c]) => ({
    x: left + (c + 3.5) * cell,
    y: top + (r + 3.5) * cell,
  }));
  return { cell, modules, finders };
}

// ---------------------------------------------------------------------------
// Mise en page commune (aperçu + PDF)
// ---------------------------------------------------------------------------

/** Largeur (mm) d'un texte sans interlettrage. */
export type Measure = (text: string, font: CardFont, weight: CardWeight, sizePt: number) => number;

export interface TextRun {
  key: TextKey | 'extra';
  text: string;
  /** Début de la ligne (mm), après calcul de l'alignement. */
  x: number;
  y: number;
  font: CardFont;
  weight: CardWeight;
  size: number;
  spacing: number;
  color: string;
}

export interface CardLayout {
  w: number;
  h: number;
  texts: TextRun[];
  qr: (QrShape & { color: string; modules_: QrEl['modules']; finders_: QrEl['finders'] }) | null;
}

const runWidth = (m: Measure, s: string, font: CardFont, weight: CardWeight, size: number, spacing: number) =>
  m(s, font, weight, size) + spacing * Math.max(0, s.length - 1);

function place(el: TextEl, width: number): number {
  if (el.align === 'left') return el.x;
  if (el.align === 'right') return el.x - width;
  return el.x - width / 2;
}

export function layoutCard(t: CardTemplate, card: PrintCard, measure: Measure): CardLayout {
  const { w, h } = cardSize(t.orientation);
  const texts: TextRun[] = [];
  const withImage = imageBackground(t);
  const add = (key: TextKey | 'extra', s: string, extra?: ExtraText) => {
    const el = extra ?? t[key as TextKey];
    if (!el.show || !s) return;
    if (withImage && el.inBackground) return;
    const font = el.font ?? t.font;
    const col = el.color ?? t.textColor;
    if (key !== 'name') {
      const width = runWidth(measure, s, font, el.weight, el.size, el.spacing);
      texts.push({ key, text: s, x: place(el, width), y: el.y, font, weight: el.weight, size: el.size, spacing: el.spacing, color: col });
      return;
    }
    // Nom : réduire, puis passer sur deux lignes, pour rester dans la carte.
    const avail = el.align === 'left' ? w - SAFE_MARGIN - el.x
      : el.align === 'right' ? el.x - SAFE_MARGIN
      : 2 * Math.min(el.x - SAFE_MARGIN, w - SAFE_MARGIN - el.x);
    const fits = (line: string, size: number) => runWidth(measure, line, font, el.weight, size, el.spacing * size / el.size) <= avail;
    let size = el.size;
    while (size > el.size * 0.7 && !fits(s, size)) size -= 0.25;
    let lines = [s];
    if (!fits(s, size)) {
      const words = s.split(' ');
      if (words.length > 1) {
        let best = 1;
        let bestDiff = Infinity;
        for (let i = 1; i < words.length; i++) {
          const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
          if (diff < bestDiff) { bestDiff = diff; best = i; }
        }
        lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
        size = el.size * 0.9;
        while (size > 5 && !lines.every((l) => fits(l, size))) size -= 0.25;
      } else {
        while (size > 5 && !fits(s, size)) size -= 0.25;
      }
    }
    const spacing = el.spacing * size / el.size;
    const lineH = size * PT * 1.15;
    lines.forEach((line, i) => {
      const width = runWidth(measure, line, font, el.weight, size, spacing);
      const y = lines.length === 1 ? el.y : el.y + (i - 0.5) * lineH;
      texts.push({ key, text: line, x: place(el, width), y, font, weight: el.weight, size, spacing, color: col });
    });
  };
  add('name', printedName(card.name));
  add('matLabel', t.matLabelText);
  add('mat', card.matricule.toUpperCase());
  add('valLabel', t.valLabelText);
  add('val', card.validity);
  for (const e of t.extras) add('extra', e.text, e);

  const mat = card.matricule.toUpperCase();
  const qr = t.qr.show && mat
    ? { ...qrShape(qrContent(t, card), t.qr.size, t.qr.x - t.qr.size / 2, t.qr.y, t.qr.version), color: t.qr.color ?? t.textColor, modules_: t.qr.modules, finders_: t.qr.finders }
    : null;
  return { w, h, texts, qr };
}

/** Mesure via le canvas du navigateur (aperçu). Charger les polices avant (ensureCssFonts). */
let measureCtx: CanvasRenderingContext2D | null = null;
export const canvasMeasure: Measure = (s, font, weight, sizePt) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  if (!measureCtx) return s.length * sizePt * PT * 0.6;
  measureCtx.font = `${cssFontWeight(font, weight)} 100px ${CSS_FAMILY[font]}`;
  return (measureCtx.measureText(s).width / 100) * sizePt * PT;
};

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

type Pdf = import('jspdf').jsPDF;

interface LoadedImage { data: string; format: 'PNG' | 'JPEG'; }
interface Assets { front: LoadedImage | null; back: LoadedImage | null; }

export const hexRgb = (h: string): [number, number, number] => {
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
  return { data, format: blob.type === 'image/jpeg' ? 'JPEG' : 'PNG' };
}

const loadAssets = async (t: CardTemplate): Promise<Assets> => ({
  front: imageBackground(t) ? await loadImage(t.frontUrl) : null,
  back: await loadImage(t.backUrl),
});

const arrayBufferToBase64 = (buf: ArrayBuffer) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Nom de police jsPDF pour (police, graisse). */
function pdfFont(font: CardFont, weight: CardWeight): [string, string] {
  const file = fontFile(font, weight);
  if (file) return [file.replace(/\.ttf$/, ''), 'normal'];
  return [font, availWeight(font, weight)];
}

async function registerFonts(pdf: Pdf, fonts: Array<[CardFont, CardWeight]>) {
  const files = new Set(fonts.map(([f, w]) => fontFile(f, w)).filter((x): x is string => !!x));
  for (const file of files) {
    const b64 = arrayBufferToBase64(await fetchFont(file));
    pdf.addFileToVFS(file, b64);
    pdf.addFont(file, file.replace(/\.ttf$/, ''), 'normal');
  }
}

const pdfMeasure = (pdf: Pdf): Measure => (s, font, weight, sizePt) => {
  const [family, style] = pdfFont(font, weight);
  pdf.setFont(family, style);
  pdf.setFontSize(sizePt);
  return pdf.getTextWidth(s);
};

function drawBackground(pdf: Pdf, t: CardTemplate, img: LoadedImage | null, ox: number, oy: number, bleed: number) {
  const { w, h } = cardSize(t.orientation);
  const x = ox - bleed;
  const y = oy - bleed;
  const W = w + 2 * bleed;
  const H = h + 2 * bleed;
  if (t.bgColor2) {
    // Dégradé vertical en fines bandes (rendu identique sur toutes les RIP).
    const a = hexRgb(t.bgColor);
    const b = hexRgb(t.bgColor2);
    const n = 160;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      pdf.setFillColor(...(a.map((v, k) => Math.round(v + (b[k] - v) * f)) as [number, number, number]));
      pdf.rect(x, y + (H * i) / n, W, H / n + 0.05, 'F');
    }
  } else {
    pdf.setFillColor(...hexRgb(t.bgColor));
    pdf.rect(x, y, W, H, 'F');
  }
  if (img) pdf.addImage(img.data, img.format, ox, oy, w, h, undefined, 'FAST');
}

function drawQr(pdf: Pdf, q: NonNullable<CardLayout['qr']>, ox: number, oy: number) {
  const c = hexRgb(q.color);
  pdf.setFillColor(...c);
  pdf.setDrawColor(...c);
  const cell = q.cell;
  for (const m of q.modules) {
    if (q.modules_ === 'dots') pdf.circle(ox + m.x, oy + m.y, cell * 0.42, 'F');
    else pdf.rect(ox + m.x - cell / 2, oy + m.y - cell / 2, cell * 1.02, cell * 1.02, 'F');
  }
  for (const f of q.finders) {
    pdf.setLineWidth(cell);
    if (q.finders_ === 'round') {
      pdf.circle(ox + f.x, oy + f.y, cell * 3, 'S');
      pdf.circle(ox + f.x, oy + f.y, cell * 1.5, 'F');
    } else {
      pdf.rect(ox + f.x - cell * 3, oy + f.y - cell * 3, cell * 6, cell * 6, 'S');
      pdf.rect(ox + f.x - cell * 1.5, oy + f.y - cell * 1.5, cell * 3, cell * 3, 'F');
    }
  }
}

function drawFront(pdf: Pdf, t: CardTemplate, a: Assets, card: PrintCard, ox: number, oy: number, bleed: number) {
  drawBackground(pdf, t, a.front, ox, oy, bleed);
  const L = layoutCard(t, card, pdfMeasure(pdf));
  for (const r of L.texts) {
    const [family, style] = pdfFont(r.font, r.weight);
    pdf.setFont(family, style);
    pdf.setFontSize(r.size);
    pdf.setTextColor(...hexRgb(r.color));
    pdf.text(r.text, ox + r.x, oy + r.y, { baseline: 'alphabetic', charSpace: r.spacing });
  }
  if (L.qr) drawQr(pdf, L.qr, ox, oy);
}

/** Traits de coupe autour d'une carte (hors fond perdu). */
function cropMarks(pdf: Pdf, ox: number, oy: number, w: number, h: number) {
  const len = 3;
  const gap = 0.5;
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.15);
  for (const x of [ox, ox + w]) {
    pdf.line(x, oy - gap - len, x, oy - gap);
    pdf.line(x, oy + h + gap, x, oy + h + gap + len);
  }
  for (const y of [oy, oy + h]) {
    pdf.line(ox - gap - len, y, ox - gap, y);
    pdf.line(ox + w + gap, y, ox + w + gap + len, y);
  }
}

/**
 * Fichier pour l'imprimeur : au format carte + 2 mm de fond perdu de chaque
 * côté. Une page par carte, ou recto puis verso si un verso a été importé.
 */
export async function buildPrinterPdf(cards: PrintCard[], t: CardTemplate = DEFAULT_TEMPLATE): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const a = await loadAssets(t);
  const { w: cw, h: ch } = cardSize(t.orientation);
  const w = cw + 2 * BLEED;
  const h = ch + 2 * BLEED;
  const orient = t.orientation === 'portrait' ? 'portrait' : 'landscape';
  const pdf = new jsPDF({ unit: 'mm', format: [w, h], orientation: orient });
  await registerFonts(pdf, fontsOf(t));
  pdf.setProperties({ title: 'Cartes de membre AAJ — fichier imprimeur', creator: 'AAJ' });
  let first = true;
  const page = () => { if (!first) pdf.addPage([w, h], orient); first = false; };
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

/** Planche A4 de contrôle avec traits de coupe (rectos). */
export async function buildProofSheetPdf(cards: PrintCard[], t: CardTemplate = DEFAULT_TEMPLATE): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const a = await loadAssets(t);
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  await registerFonts(pdf, fontsOf(t));
  pdf.setProperties({ title: 'Cartes de membre AAJ — planche de contrôle', creator: 'AAJ' });
  const { w, h } = cardSize(t.orientation);
  const cols = t.orientation === 'portrait' ? 3 : 2;
  const rows = t.orientation === 'portrait' ? 3 : 5;
  const gx = 8;
  const gy = 6;
  const left = (210 - (cols * w + (cols - 1) * gx)) / 2;
  const top = (297 - (rows * h + (rows - 1) * gy)) / 2 + 3;
  const perPage = cols * rows;
  cards.forEach((c, i) => {
    const k = i % perPage;
    if (i > 0 && k === 0) pdf.addPage('a4', 'portrait');
    if (k === 0) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7);
      pdf.setTextColor(90, 90, 90);
      pdf.text(
        `Cartes AAJ — planche ${Math.floor(i / perPage) + 1}/${Math.ceil(cards.length / perPage)} — format CR80 ${CR80_SHORT} × ${CR80_LONG} mm — à l'échelle 100 %`,
        105, 8, { align: 'center' }
      );
    }
    const ox = left + (k % cols) * (w + gx);
    const oy = top + Math.floor(k / cols) * (h + gy);
    drawFront(pdf, t, a, c, ox, oy, 0);
    cropMarks(pdf, ox, oy, w, h);
  });
  return pdf.output('blob');
}

/** Données variables pour un imprimeur qui compose lui-même (CSV UTF-8, « ; »). */
export function buildCsv(cards: PrintCard[], t?: CardTemplate): Blob {
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [
    'NOM;MATRICULE;VALIDITE;QR',
    ...cards.map((c) =>
      [printedName(c.name), c.matricule.toUpperCase(), c.validity, t ? qrContent(t, c) : c.matricule.toUpperCase()].map(esc).join(';')
    ),
  ];
  return new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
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
