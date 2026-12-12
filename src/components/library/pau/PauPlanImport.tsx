/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Assistant d'import d'un plan de PAU, en 3 étapes (repris de la plateforme
 * Cortoba) :
 *   ① Fichier : KMZ / KML, PDF, DWG / DXF, image (scan ou photo), GeoJSON ;
 *   ② Calage : automatique pour un KMZ calé ou un DWG en coordonnées
 *      Carthage, sinon par points plan / satellite (sautée sans plan) ;
 *   ③ Contenu : ce qui sera enregistré dans la carte.
 * Sans carte (`carte` null), l'assistant crée la carte à l'enregistrement.
 * Avec `recaler`, il ouvre le plan enregistré pour en reprendre le calage.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  FileImage,
  FileText,
  Globe2,
  Loader2,
  PenTool,
  Upload,
  X,
} from 'lucide-react';
import { useToast } from '../../../lib/toast';
import {
  fetchPauLayer,
  guessCommune,
  pauApi,
  pauImageFit,
  pauImageUrl,
  pauMapply,
  readPauKml,
  type PauCarte,
  type PauImageCfg,
  type PauKmlContent,
} from '../../../lib/pau';
import {
  PAU_IMG_MAX,
  pauCanvasToBlob,
  pauOpenPdf,
  pauPdfThumb,
  pauRasterImage,
  pauReadDwg,
  pauReadPdfPage,
  pauVectorExtract,
  type PauPlanRaster,
  type PauVectorColor,
} from '../../../lib/pauVector';
import { PauImageLayer } from './PauMap';

type CalPt = { px?: [number, number]; ll?: [number, number] };
type Kind = 'kml' | 'image' | 'pdf' | 'dwg' | 'geojson' | 'existing';
type Raster = PauPlanRaster & { blob: Blob; url: string };

interface Source {
  kind: Kind;
  nom: string;
  raster: Raster | null;
  prims: any | null;
  stats: any | null;
  georef: { id: string; nom: string; points: CalPt[] }[];
  kml: PauKmlContent | null;
  geojson: any | null;
  /** Calage fourni par le fichier (KMZ calé, DWG en coordonnées Carthage). */
  auto: boolean;
}

const ACCEPT = '.kmz,.kml,.pdf,.dwg,.dxf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.geojson,.json';
const labelCls = 'text-[10px] uppercase font-black tracking-widest text-aaj-gray';
const inputCls =
  'w-full bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold focus:ring-1 focus:ring-aaj-royal focus:border-aaj-royal outline-none';
const btnCls =
  'inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal disabled:opacity-40';
const DJERBA: L.LatLngExpression = [33.81, 10.88];

const TUILES = [
  { icon: Globe2, titre: 'KMZ / KML', texte: 'Plan déjà calé (Google Earth), zones, périmètre, voirie' },
  { icon: FileText, titre: 'PDF', texte: 'Zones reconnues par leur couleur si le PDF est vectoriel' },
  { icon: PenTool, titre: 'DWG / DXF', texte: 'Zones des hachures par calque, calage automatique Carthage' },
  { icon: FileImage, titre: 'Image', texte: 'Scan ou photo (JPG, PNG, WebP), calé par points' },
];

function kindOf(name: string): Kind | null {
  const n = name.toLowerCase();
  if (/\.(kmz|kml)$/.test(n)) return 'kml';
  if (/\.pdf$/.test(n)) return 'pdf';
  if (/\.(dwg|dxf)$/.test(n)) return 'dwg';
  if (/\.(jpe?g|png|webp|gif|bmp)$/.test(n)) return 'image';
  if (/\.(geo)?json$/.test(n)) return 'geojson';
  return null;
}

/** Nom de carte proposé d'après le fichier (« OUERSIGHEN_JUILLET2017.kmz » -> « PAU Ouersighen »). */
export function pauNomDepuisFichier(file: string): string {
  let s = file.replace(/\.[a-z0-9]+$/i, '');
  s = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\d)/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2');
  s = s.replace(/[_.]+/g, ' ').replace(/\s-\s|-(?=\D)/g, ' ');
  s = s.replace(
    /\b(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)?\s*(19|20)\d{2}\b/gi,
    ' '
  );
  s = s.replace(/\b(zip|copie|copy|final|planche|p[ée]rim[eè]tre|plan|scan)\b/gi, ' ').replace(/\b\d+\s*\d*\b/g, ' ');
  const mots = s
    .split(/\s+/)
    .filter((w) => /[a-zà-ÿ]/i.test(w))
    .map((w) => (/^(PAU|PAT|PA)$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()));
  let nom = mots.join(' ').trim();
  if (!/^(PAU|PAT|PA)\b/.test(nom)) nom = `PAU ${nom}`.trim();
  return nom;
}

async function withBlob(r: PauPlanRaster): Promise<Raster> {
  const blob = await pauCanvasToBlob(r.canvas);
  return { ...r, blob, url: URL.createObjectURL(blob) };
}

/** Écarts (m) de chaque point au calage calculé, et moyenne quadratique. */
function residuals(points: CalPt[], fit: { M: number[] } | null) {
  if (!fit) return { res: [] as (number | null)[], rms: null as number | null };
  let s = 0;
  let n = 0;
  const res = points.map((p) => {
    if (!p.px || !p.ll) return null;
    const q = pauMapply(fit.M, p.px[0], p.px[1]);
    const kx = 111320 * Math.cos((p.ll[0] * Math.PI) / 180);
    const d = Math.hypot((q[0] - p.ll[1]) * kx, (q[1] - p.ll[0]) * 110540);
    s += d * d;
    n++;
    return d;
  });
  return { res, rms: n ? Math.sqrt(s / n) : null };
}

/** Regroupe les repères numérotés (« Zone tampon 1 », « Zone tampon 2 »…) sous un seul code. */
function grouperReperes(feats: any[]) {
  const prefix = (z: string) => z.replace(/[\s_-]*\d+[a-z]?$/i, '').trim();
  const counts = new Map<string, number>();
  feats.forEach((f) => {
    const z = String(f.properties?.zone || '');
    const pz = prefix(z);
    if (pz && pz !== z) counts.set(pz.toLowerCase(), (counts.get(pz.toLowerCase()) || 0) + 1);
  });
  feats.forEach((f) => {
    const z = String(f.properties?.zone || '');
    const pz = prefix(z);
    if (pz && pz !== z && (counts.get(pz.toLowerCase()) || 0) >= 3) {
      f.properties = {
        ...f.properties,
        zone: pz.charAt(0).toUpperCase() + pz.slice(1).toLowerCase(),
        libelle: f.properties?.libelle || z,
      };
    }
  });
}

const ptIcon = (i: number, pending = false) =>
  L.divIcon({
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${pending ? '#fff' : '#e11d48'};color:${
      pending ? '#e11d48' : '#fff'
    };border:2px solid #e11d48;font:700 11px/18px sans-serif;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.5)">${i + 1}</div>`,
  });

export const PauPlanImport = ({
  carte,
  recaler,
  ordreNouvelle = 0,
  onSaved,
  onClose,
}: {
  /** Carte de destination ; null : la carte est créée à l'enregistrement. */
  carte: PauCarte | null;
  /** Ouvre directement le plan scanné enregistré pour en reprendre le calage. */
  recaler?: boolean;
  ordreNouvelle?: number;
  onSaved: (c: PauCarte, creee: boolean) => void;
  onClose: () => void;
}) => {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(recaler ? 2 : 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [points, setPoints] = useState<CalPt[]>([]);
  const [mode, setMode] = useState<'affine' | 'perspective'>('affine');
  const [ajuster, setAjuster] = useState(false);
  const [pdf, setPdf] = useState<{ file: File; doc: any; pdfjs: any; pages: number; thumbs: (string | null)[] } | null>(null);
  const [drag, setDrag] = useState(false);
  // Nouvelle carte
  const [nomCarte, setNomCarte] = useState('');
  const [communeCarte, setCommuneCarte] = useState('');
  // Contenu à enregistrer
  const [saveImage, setSaveImage] = useState(true);
  const [saveZones, setSaveZones] = useState(true);
  const [saveVoirie, setSaveVoirie] = useState(true);
  const [saveTextes, setSaveTextes] = useState(true);
  const [zonesMerge, setZonesMerge] = useState<'replace' | 'add'>('replace');
  const [kmlRole, setKmlRole] = useState<'zones' | 'perimetre'>('zones');
  const [colors, setColors] = useState<PauVectorColor[]>([]);
  const [perimColor, setPerimColor] = useState('');
  const [detail, setDetail] = useState(false);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose, busy]);

  useEffect(() => () => src?.raster && URL.revokeObjectURL(src.raster.url), [src]);

  // Recalage du plan enregistré
  useEffect(() => {
    if (!recaler || !carte?.layers.image) return;
    let alive = true;
    (async () => {
      setBusy('Chargement du plan enregistré…');
      try {
        const cfg = (await fetchPauLayer(carte, 'image')) as PauImageCfg | null;
        const url = pauImageUrl(carte);
        if (!cfg || !url) throw new Error('Plan scanné introuvable');
        const blob = await (await fetch(url, { credentials: 'include' })).blob();
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = cfg.w;
        c.height = cfg.h;
        c.getContext('2d')!.drawImage(bmp, 0, 0, cfg.w, cfg.h);
        bmp.close?.();
        if (!alive) return;
        setSrc({
          kind: 'existing',
          nom: 'Plan scanné enregistré',
          raster: { canvas: c, w: cfg.w, h: cfg.h, blob, url: URL.createObjectURL(blob) },
          prims: null,
          stats: null,
          georef: [],
          kml: null,
          geojson: null,
          auto: false,
        });
        setPoints((cfg.points || []).map((p) => ({ px: p.px, ll: p.ll })));
        setMode(cfg.mode === 'perspective' ? 'perspective' : 'affine');
      } catch (e: any) {
        toast.error(e?.message || 'Chargement impossible');
      } finally {
        alive && setBusy(null);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reset = () => {
    setSrc(null);
    setPoints([]);
    setColors([]);
    setPerimColor('');
    setPdf(null);
    setAjuster(false);
    setDetail(false);
    setStep(1);
  };

  /** Fichier lu : étape suivante (le calage est sauté s'il n'y a pas de plan). */
  const loaded = (s: Source, pts: CalPt[] = []) => {
    setSrc(s);
    setPoints(pts);
    setAjuster(false);
    setColors((s.stats?.colors || []).map((c: PauVectorColor) => ({ ...c })));
    setPerimColor(s.stats?.perimColor || '');
    setStep(s.raster ? 2 : 3);
  };

  const loadPdfPage = async (p: NonNullable<typeof pdf>, page: number) => {
    setBusy('Lecture du PDF…');
    try {
      const r = await pauReadPdfPage(p, page, setBusy);
      loaded({
        kind: 'pdf',
        nom: `${p.file.name}${p.pages > 1 ? ` · page ${page}` : ''}`,
        raster: await withBlob(r.raster),
        prims: r.prims,
        stats: r.stats,
        georef: [],
        kml: null,
        geojson: null,
        auto: false,
      });
    } catch (e: any) {
      toast.error(e?.message || 'PDF illisible');
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File) => {
    const kind = kindOf(file.name);
    if (!kind) {
      toast.error('Format non pris en charge : KMZ, KML, PDF, DWG, DXF, JPG, PNG, WebP ou GeoJSON');
      return;
    }
    reset();
    if (!carte) {
      const nom = pauNomDepuisFichier(file.name);
      setNomCarte(nom);
      setCommuneCarte(guessCommune(nom));
    }
    setBusy('Lecture du fichier…');
    try {
      if (kind === 'kml') {
        const k = await readPauKml(file);
        const ov = k.overlays.find((o) => o.blob);
        let raster: Raster | null = null;
        let pts: CalPt[] = [];
        if (ov?.blob) {
          setBusy('Préparation du plan…');
          const full = await createImageBitmap(ov.blob);
          const W = full.width;
          const H = full.height;
          full.close?.();
          raster = await withBlob(await pauRasterImage(ov.blob));
          const kx = raster.w / W;
          const ky = raster.h / H;
          const px: [number, number][] = [
            [0, 0],
            [W, 0],
            [W, H],
            [0, H],
          ];
          pts = ov.corners.map((c, i) => ({
            px: [+(px[i][0] * kx).toFixed(2), +(px[i][1] * ky).toFixed(2)],
            ll: [+c[1].toFixed(7), +c[0].toFixed(7)],
          }));
        }
        if (!raster && !k.nbZones && !k.nbLignes) {
          throw new Error(
            k.overlays.length
              ? 'Le plan du KML est un lien externe : utilisez le KMZ (image incluse).'
              : 'Aucun plan, polygone ni ligne dans ce fichier'
          );
        }
        const feats = k.zones.features as any[];
        grouperReperes(feats);
        // Périmètre probable : nom de fichier, repères « périmètre », ou quelques polygones sans code de zone
        const allPerim = feats.length > 0 && feats.every((f) => f.properties?.zone === 'PERIMETRE');
        const sansCode =
          feats.length > 0 && feats.length <= 3 && feats.every((f) => !/^[UN][A-Z]/i.test(String(f.properties?.zone || '')));
        const perim = allPerim || (/p[ée]rim/i.test(file.name) && feats.length <= 5) || sansCode;
        setKmlRole(perim ? 'perimetre' : 'zones');
        setZonesMerge(perim ? 'add' : 'replace');
        loaded({ kind, nom: file.name, raster, prims: null, stats: null, georef: [], kml: k, geojson: null, auto: !!raster }, pts);
      } else if (kind === 'image') {
        const raster = await withBlob(await pauRasterImage(file));
        loaded({ kind, nom: file.name, raster, prims: null, stats: null, georef: [], kml: null, geojson: null, auto: false });
      } else if (kind === 'pdf') {
        const p = await pauOpenPdf(file);
        const base = { file, doc: p.doc, pdfjs: p.pdfjs, pages: p.pages, thumbs: [] as (string | null)[] };
        if (p.pages === 1) {
          await loadPdfPage(base, 1);
          return;
        }
        // Plusieurs pages : vignettes pour choisir celle du plan
        const n = Math.min(p.pages, 24);
        base.thumbs = Array(n).fill(null);
        setPdf({ ...base });
        setBusy(null);
        for (let i = 1; i <= n; i++) {
          const t = await pauPdfThumb(base, i).catch(() => null);
          base.thumbs[i - 1] = t;
          setPdf({ ...base, thumbs: [...base.thumbs] });
        }
        return;
      } else if (kind === 'dwg') {
        const r = await pauReadDwg(file, setBusy);
        loaded(
          {
            kind,
            nom: file.name,
            raster: await withBlob(r.raster),
            prims: r.prims,
            stats: r.stats,
            georef: r.georef,
            kml: null,
            geojson: null,
            auto: r.georef.length > 0,
          },
          r.georef[0]?.points || []
        );
      } else {
        const g = JSON.parse(await file.text());
        if (!g?.type) throw new Error('GeoJSON invalide');
        loaded({ kind, nom: file.name, raster: null, prims: null, stats: null, georef: [], kml: null, geojson: g, auto: false });
      }
    } catch (e: any) {
      toast.error(e?.message || 'Lecture impossible');
      reset();
    } finally {
      setBusy(null);
    }
  };

  const cfg: PauImageCfg | null = src?.raster
    ? { w: src.raster.w, h: src.raster.h, points: points.filter((p) => p.px && p.ll) as any, mode }
    : null;
  const fit = useMemo(() => (cfg ? pauImageFit(cfg) : null), [cfg ? JSON.stringify(cfg) : '']); // eslint-disable-line react-hooks/exhaustive-deps
  const { res, rms } = residuals(points, fit);
  const complete = points.filter((p) => p.px && p.ll).length;

  const hasVector = !!src?.prims;
  const kmlZones = src?.kml?.nbZones || 0;
  const kmlLignes = src?.kml?.nbLignes || 0;
  const canZones = hasVector || kmlZones > 0 || !!src?.geojson;
  const canVoirie = (hasVector && !!src?.stats?.voirieW) || kmlLignes > 0;
  const canTextes = hasVector && src?.stats?.textN > 0;
  const preview = !!src?.auto && !ajuster;

  // Consigne de l'étape de calage : une seule action à la fois
  const consigne = (() => {
    const last = points[points.length - 1];
    if (last && last.px && !last.ll) return `Point ${points.length} : cliquez le même endroit sur le satellite (à droite).`;
    if (last && last.ll && !last.px) return `Point ${points.length} : cliquez le même endroit sur le plan (à gauche).`;
    if (complete >= 3)
      return `Calage prêt. Ajoutez des points pour l'affiner (cliquez sur le plan), ou passez à l'étape suivante.`;
    return `Point ${points.length + 1} : cliquez un repère net sur le plan (à gauche) : carrefour, angle de bâtiment… (${complete}/3)`;
  })();

  const save = async () => {
    if (!src) return;
    const needFit = !!src.raster && (saveImage || src.kind === 'existing' || hasVector);
    if (needFit && !fit) {
      toast.error('Calage incomplet : placez au moins 3 points');
      setStep(2);
      return;
    }
    if (!carte && !nomCarte.trim()) {
      toast.error('Nom de la carte manquant');
      return;
    }
    setBusy('Enregistrement…');
    let creee = false;
    try {
      let target = carte;
      if (!target) {
        target = (await pauApi.create({ nom: nomCarte.trim(), commune: communeCarte.trim(), actif: true, ordre: ordreNouvelle })).item;
        creee = true;
      }
      const id = target.id;
      let item: PauCarte = target;
      const done: string[] = [];
      const putZones = async (gj: any) => {
        let feats = gj.features || [];
        if (zonesMerge === 'add' && carte?.layers.zones) {
          const old = await fetchPauLayer(carte, 'zones');
          const newPerim = feats.some((f: any) => f.properties?.zone === 'PERIMETRE');
          const keep = (old?.features || []).filter(
            (f: any) => !(newPerim && /^p[ée]rim/i.test(String(f.properties?.zone || f.properties?.name || '')))
          );
          feats = [...keep, ...feats];
        }
        item = (await pauApi.putLayer(id, 'zones', { type: 'FeatureCollection', features: feats })).item;
        done.push(`${gj.features?.length || 0} zone(s)`);
      };
      if (src.raster && cfg && fit && (saveImage || src.kind === 'existing')) {
        if (src.kind !== 'existing') {
          setBusy('Envoi du plan…');
          await pauApi.putImage(id, src.raster.blob);
        }
        item = (await pauApi.putLayer(id, 'image', cfg)).item;
        done.push(src.kind === 'existing' ? 'calage' : 'plan calé');
      }
      if (hasVector && fit && (saveZones || saveVoirie || saveTextes)) {
        const out = await pauVectorExtract(
          src.prims,
          {
            colors,
            perimColor: saveZones ? perimColor : '',
            voirieW: saveVoirie ? src.stats?.voirieW : null,
            voiesW: null,
            textes: saveTextes,
          },
          fit,
          setBusy
        );
        if (saveZones && out.zones.features.length) await putZones(out.zones);
        if (saveVoirie && out.voirie) {
          item = (await pauApi.putLayer(id, 'voirie', out.voirie)).item;
          done.push('voirie');
        }
        if (saveTextes && out.textes) {
          item = (await pauApi.putLayer(id, 'textes', out.textes)).item;
          done.push('textes');
        }
      }
      if (saveZones && (kmlZones > 0 || src.geojson)) {
        const base = src.kml
          ? src.kml.zones
          : src.geojson.type === 'Feature'
            ? { type: 'FeatureCollection', features: [src.geojson] }
            : src.geojson;
        const feats = (base.features || []).map((f: any) =>
          kmlRole === 'perimetre'
            ? { ...f, properties: { ...(f.properties || {}), zone: 'PERIMETRE', libelle: 'Périmètre du PAU', couleur: '#ff00ff' } }
            : f
        );
        await putZones({ type: 'FeatureCollection', features: feats });
      }
      if (saveVoirie && kmlLignes > 0 && src.kml) {
        item = (await pauApi.putLayer(id, 'voirie', src.kml.lignes)).item;
        done.push('voirie');
      }
      if (!done.length && !creee) throw new Error('Rien à enregistrer : cochez au moins un élément');
      onSaved(item, creee);
      toast.success(`${creee ? `Carte « ${item.nom} » créée` : 'Enregistré'}${done.length ? ` : ${done.join(', ')}` : ''}`);
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'Enregistrement impossible');
      // La carte créée reste (vide) : on la remonte pour qu'elle apparaisse dans la liste
    } finally {
      setBusy(null);
    }
  };

  const titre = recaler ? 'Recaler le plan' : carte ? 'Importer un plan' : 'Nouvelle carte depuis un fichier';
  const etapes = [
    { n: 1, label: 'Fichier' },
    { n: 2, label: src && !src.raster ? 'Calage (inutile)' : 'Calage' },
    { n: 3, label: 'Contenu' },
  ] as const;
  const peutSuivre = step === 1 ? !!src : step === 2 ? !!fit : false;

  return createPortal(
    <div className="fixed inset-0 z-[200] bg-aaj-dark/70 flex items-start justify-center p-2 md:p-6 overflow-auto">
      <div className="bg-white rounded shadow-2xl w-full max-w-6xl flex flex-col">
        {/* En-tête + étapes */}
        <div className="px-6 py-4 border-b border-aaj-border">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="text-lg font-black uppercase tracking-tight truncate">
                {titre}
                {carte ? ` · ${carte.nom}` : ''}
              </h3>
              {src && <div className="text-[11px] text-aaj-gray truncate">{src.nom}</div>}
            </div>
            <button type="button" onClick={onClose} disabled={!!busy} aria-label="Fermer" className="text-aaj-gray hover:text-aaj-dark">
              <X size={20} />
            </button>
          </div>
          {!recaler && (
            <ol className="flex items-center gap-2 mt-4">
              {etapes.map((e, i) => {
                const fait = step > e.n;
                const actif = step === e.n;
                const saute = e.n === 2 && !!src && !src.raster;
                return (
                  <li key={e.n} className="flex items-center gap-2 flex-1 min-w-0">
                    <span
                      className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center text-[11px] font-black border-2 ${
                        actif
                          ? 'bg-aaj-dark border-aaj-dark text-white'
                          : fait && !saute
                            ? 'bg-aaj-royal border-aaj-royal text-white'
                            : 'border-aaj-border text-aaj-gray-light'
                      }`}
                    >
                      {fait && !saute ? <Check size={12} /> : e.n}
                    </span>
                    <span
                      className={`text-[10px] font-black uppercase tracking-widest truncate ${
                        actif ? 'text-aaj-dark' : saute ? 'text-aaj-gray-light line-through' : 'text-aaj-gray'
                      }`}
                    >
                      {e.label}
                    </span>
                    {i < 2 && <span className="flex-1 h-px bg-aaj-border min-w-4" />}
                  </li>
                );
              })}
            </ol>
          )}
        </div>

        <div className="p-6 space-y-5 min-h-[360px]">
          {busy && (
            <div className="flex items-center gap-2 text-xs font-bold text-aaj-royal">
              <Loader2 size={14} className="animate-spin" /> {busy}
            </div>
          )}

          {/* ① Fichier */}
          {step === 1 && !pdf && (
            <>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !busy) onFile(f);
                }}
                className={`block border-2 border-dashed rounded p-10 text-center cursor-pointer transition-colors ${
                  drag ? 'border-aaj-royal bg-blue-50' : 'border-aaj-border hover:border-aaj-royal'
                }`}
              >
                <Upload className="mx-auto mb-3 text-aaj-gray" />
                <div className="text-sm font-black">
                  {src ? `Fichier chargé : ${src.nom}` : 'Glissez un fichier ici, ou cliquez pour le choisir'}
                </div>
                {src && <div className="text-[11px] text-aaj-royal font-bold mt-1">Cliquez pour en choisir un autre</div>}
                <input
                  type="file"
                  accept={ACCEPT}
                  className="hidden"
                  disabled={!!busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) onFile(f);
                  }}
                />
              </label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {TUILES.map((t) => (
                  <div key={t.titre} className="border border-aaj-border rounded p-3">
                    <t.icon size={16} className="text-aaj-royal mb-1.5" />
                    <div className="text-[11px] font-black uppercase tracking-wider">{t.titre}</div>
                    <div className="text-[11px] text-aaj-gray leading-snug">{t.texte}</div>
                  </div>
                ))}
              </div>
            </>
          )}
          {step === 1 && pdf && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-sm font-black">
                  {pdf.file.name} : {pdf.pages} pages. Choisissez la page du plan.
                </div>
                <button type="button" className={btnCls} onClick={reset} disabled={!!busy}>
                  Autre fichier
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {pdf.thumbs.map((t, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={!!busy}
                    onClick={() => loadPdfPage(pdf, i + 1)}
                    className="border border-aaj-border rounded p-1.5 hover:border-aaj-royal text-center"
                  >
                    <div className="aspect-[3/4] bg-slate-50 flex items-center justify-center overflow-hidden">
                      {t ? <img src={t} alt="" className="max-w-full max-h-full" /> : <Loader2 size={14} className="animate-spin text-aaj-gray" />}
                    </div>
                    <div className="text-[10px] font-black mt-1">Page {i + 1}</div>
                  </button>
                ))}
              </div>
              {pdf.pages > pdf.thumbs.length && (
                <p className="text-[11px] text-aaj-gray">Seules les {pdf.thumbs.length} premières pages sont proposées.</p>
              )}
            </div>
          )}

          {/* ② Calage */}
          {step === 2 && src?.raster && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                {preview ? (
                  <div className="flex-1 flex flex-wrap items-center gap-3 bg-green-50 border border-green-200 rounded px-4 py-2.5">
                    <Check size={16} className="text-green-700" />
                    <span className="text-xs font-bold text-green-800">
                      Calé automatiquement {src.kind === 'dwg' ? '(coordonnées du dessin)' : '(superposition du KMZ)'}. Vérifiez
                      l&apos;aperçu sur le satellite.
                    </span>
                    <button type="button" onClick={() => setAjuster(true)} className="text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                      Ajuster à la main
                    </button>
                  </div>
                ) : (
                  <div className="flex-1 bg-blue-50 border border-blue-200 rounded px-4 py-2.5 text-xs font-bold text-aaj-dark">
                    {consigne}
                  </div>
                )}
                {src.georef.length > 0 && (
                  <select
                    className="border border-aaj-border rounded px-2 py-1.5 text-xs max-w-[320px]"
                    onChange={(e) => {
                      const g = src.georef.find((x) => x.id === e.target.value);
                      setPoints(g ? g.points : []);
                      setAjuster(!g);
                    }}
                    title="Système de coordonnées du dessin"
                  >
                    {src.georef.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nom}
                      </option>
                    ))}
                    <option value="">Aucun : caler à la main</option>
                  </select>
                )}
              </div>
              {src.kind === 'dwg' && !src.georef.length && (
                <p className="text-[11px] text-amber-700">
                  Coordonnées du dessin non reconnues (ni Carthage Nord ni Sud) : calez le plan à la main.
                </p>
              )}

              <CalageEditor raster={src.raster} points={points} setPoints={setPoints} fit={fit} carte={carte} apercu={preview} />

              {!preview && (
                <div className="flex flex-wrap items-center gap-2">
                  {points.map((p, i) => (
                    <span
                      key={i}
                      className={`inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full border text-[11px] ${
                        p.px && p.ll ? 'border-aaj-border' : 'border-amber-300 bg-amber-50'
                      }`}
                    >
                      <b>{i + 1}</b>
                      <span className="text-aaj-gray tabular-nums">
                        {res[i] != null ? `${(res[i] as number).toFixed(1)} m` : p.px ? 'satellite ?' : 'plan ?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPoints((ps) => ps.filter((_, j) => j !== i))}
                        className="text-aaj-gray hover:text-red-600"
                        title="Retirer ce point"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                  {rms != null && (
                    <span className={`text-[11px] font-black ${rms < 5 ? 'text-green-700' : rms < 20 ? 'text-amber-700' : 'text-red-700'}`}>
                      Écart moyen {rms.toFixed(1)} m
                    </span>
                  )}
                  <span className="flex-1" />
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as any)}
                    className="border border-aaj-border rounded px-2 py-1 text-[11px]"
                    title="Type de déformation"
                  >
                    <option value="affine">Scan / plan (≥ 3 points)</option>
                    <option value="perspective">Photo en biais (≥ 4 points)</option>
                  </select>
                  {points.length > 0 && (
                    <button type="button" className={btnCls} onClick={() => setPoints([])}>
                      Tout effacer
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* ③ Contenu */}
          {step === 3 && src && (
            <div className="max-w-2xl space-y-5">
              {!carte && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 border border-aaj-border rounded p-4 bg-slate-50">
                  <div className={`${labelCls} md:col-span-3`}>Nouvelle carte</div>
                  <label className="md:col-span-2 space-y-1">
                    <span className={labelCls}>Nom</span>
                    <input value={nomCarte} onChange={(e) => setNomCarte(e.target.value)} className={inputCls} />
                  </label>
                  <label className="space-y-1">
                    <span className={labelCls}>Commune</span>
                    <input value={communeCarte} onChange={(e) => setCommuneCarte(e.target.value)} className={inputCls} />
                  </label>
                </div>
              )}

              <div>
                <div className={`${labelCls} mb-2`}>Ce qui sera ajouté à la carte</div>
                <div className="border border-aaj-border rounded divide-y divide-aaj-border">
                  {src.raster && src.kind !== 'existing' && (
                    <Ligne
                      checked={saveImage}
                      onChange={setSaveImage}
                      label={src.kind === 'dwg' || hasVector ? 'Plan en fond (rendu du dessin)' : 'Plan scanné calé'}
                      note={carte?.layers.image ? 'remplace le plan actuel' : undefined}
                    />
                  )}
                  {canZones && (
                    <Ligne
                      checked={saveZones}
                      onChange={setSaveZones}
                      label={
                        hasVector
                          ? `${colors.filter((c) => c.include).length} type(s) de zone reconnu(s)${perimColor ? ' + périmètre' : ''}`
                          : kmlRole === 'perimetre'
                            ? 'Périmètre du PAU'
                            : `${kmlZones || src.geojson?.features?.length || 1} zone(s)`
                      }
                    >
                      {saveZones && src.kml && (
                        <div className="flex flex-wrap gap-4 text-xs mt-2">
                          <Radio name="role" checked={kmlRole === 'zones'} onChange={() => setKmlRole('zones')} label="Ce sont des zones" />
                          <Radio name="role" checked={kmlRole === 'perimetre'} onChange={() => setKmlRole('perimetre')} label="C'est le périmètre" />
                        </div>
                      )}
                      {saveZones && carte?.layers.zones && (
                        <div className="flex flex-wrap gap-4 text-xs mt-2">
                          <span className="text-aaj-gray">Zones déjà présentes :</span>
                          <Radio name="merge" checked={zonesMerge === 'replace'} onChange={() => setZonesMerge('replace')} label="remplacer" />
                          <Radio name="merge" checked={zonesMerge === 'add'} onChange={() => setZonesMerge('add')} label="ajouter" />
                        </div>
                      )}
                      {saveZones && hasVector && (
                        <button
                          type="button"
                          onClick={() => setDetail((d) => !d)}
                          className="mt-2 inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-aaj-royal"
                        >
                          <ChevronDown size={12} className={detail ? 'rotate-180' : ''} /> {detail ? 'Masquer le détail' : 'Voir le détail'}
                        </button>
                      )}
                    </Ligne>
                  )}
                  {canVoirie && (
                    <Ligne checked={saveVoirie} onChange={setSaveVoirie} label="Voirie projetée" note={carte?.layers.voirie ? 'remplace' : undefined} />
                  )}
                  {canTextes && (
                    <Ligne checked={saveTextes} onChange={setSaveTextes} label="Textes du plan" note={carte?.layers.textes ? 'remplace' : undefined} />
                  )}
                </div>
                {src.kind === 'pdf' && !hasVector && (
                  <p className="text-[11px] text-aaj-gray mt-2">
                    PDF scanné (sans tracés vectoriels) : seul le plan est importé. Les zones pourront venir ensuite d&apos;un KMZ, d&apos;un DWG
                    ou de Cortoba.
                  </p>
                )}
              </div>

              {hasVector && saveZones && detail && (
                <div className="space-y-3">
                  <div className="border border-aaj-border rounded max-h-64 overflow-auto divide-y divide-aaj-border">
                    {colors.map((c, i) => (
                      <div key={c.c} className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
                        <input
                          type="checkbox"
                          checked={c.include}
                          onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))}
                        />
                        <span className="w-4 h-3 border border-black/30 shrink-0" style={{ background: c.hex }} />
                        <input
                          value={c.code}
                          onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))}
                          className="w-20 border border-aaj-border rounded px-1.5 py-0.5 font-bold"
                        />
                        <span className="flex-1 truncate text-aaj-gray">{c.libelle || c.lay || ''}</span>
                        <span className="tabular-nums text-aaj-gray">{(c.part * 100).toFixed(1)} %</span>
                      </div>
                    ))}
                  </div>
                  {src.stats?.perims?.length > 0 && (
                    <label className="flex items-center gap-2 text-xs">
                      <span className={labelCls}>Périmètre</span>
                      <select value={perimColor} onChange={(e) => setPerimColor(e.target.value)} className="border border-aaj-border rounded px-2 py-1">
                        <option value="">Aucun</option>
                        {src.stats.perims.map((p: any) => (
                          <option key={p.k} value={p.k}>
                            calque « {p.lay} » ({Math.round(p.cover * 100)} % des zones)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {src.kind === 'pdf' && (
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={!!perimColor} onChange={(e) => setPerimColor(e.target.checked ? '255,0,255' : '')} />
                      Périmètre dessiné en tirets magenta
                    </label>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Pied : navigation */}
        <div className="flex items-center gap-3 px-6 py-4 border-t border-aaj-border">
          {!recaler && step > 1 && (
            <button
              type="button"
              disabled={!!busy}
              onClick={() => setStep(step === 3 && src?.raster ? 2 : 1)}
              className="inline-flex items-center gap-2 px-5 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50"
            >
              <ArrowLeft size={14} /> Précédent
            </button>
          )}
          <span className="flex-1 text-[10px] text-aaj-gray">
            {step === 2 && `Plan enregistré réduit à ${PAU_IMG_MAX} px au plus grand côté.`}
          </span>
          <button
            type="button"
            onClick={onClose}
            disabled={!!busy}
            className="px-5 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50"
          >
            Annuler
          </button>
          {step === 3 || recaler ? (
            <button
              type="button"
              onClick={save}
              disabled={!!busy || !src || (recaler && !fit)}
              className="inline-flex items-center gap-2 px-6 py-3 bg-aaj-dark text-white rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal disabled:opacity-40"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              {carte ? 'Enregistrer' : 'Créer la carte'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStep(step === 1 ? (src?.raster ? 2 : 3) : 3)}
              disabled={!!busy || !peutSuivre}
              className="inline-flex items-center gap-2 px-6 py-3 bg-aaj-dark text-white rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal disabled:opacity-40"
            >
              Suivant <ArrowRight size={14} />
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

const Ligne = ({
  label,
  checked,
  onChange,
  note,
  children,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  note?: string;
  children?: React.ReactNode;
}) => (
  <div className="px-4 py-3">
    <label className="flex items-center gap-2.5 text-xs font-bold cursor-pointer">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
      {note && <span className="font-normal text-aaj-gray">({note})</span>}
    </label>
    {children && <div className="ml-6">{children}</div>}
  </div>
);

const Radio = ({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) => (
  <label className="flex items-center gap-1.5 cursor-pointer">
    <input type="radio" name={name} checked={checked} onChange={onChange} />
    {label}
  </label>
);

/**
 * Le plan (pixels) et le satellite côte à côte, avec les points de calage
 * numérotés (déplaçables) et l'aperçu du plan déformé. En mode `apercu`
 * (calage automatique), seul le satellite est montré.
 */
const CalageEditor = ({
  raster,
  points,
  setPoints,
  fit,
  carte,
  apercu,
}: {
  raster: Raster;
  points: CalPt[];
  setPoints: React.Dispatch<React.SetStateAction<CalPt[]>>;
  fit: ReturnType<typeof pauImageFit>;
  carte: PauCarte | null;
  apercu: boolean;
}) => {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const maps = useRef<{ img: L.Map; sat: L.Map; li: L.LayerGroup; ri: L.LayerGroup; preview: PauImageLayer | null } | null>(null);
  const [opac, setOpac] = useState(0.6);
  const pointsRef = useRef(points);
  pointsRef.current = points;

  // Pixel du plan <-> coordonnées CRS.Simple (y vers le bas)
  const px2ll = (p: [number, number]) => L.latLng(-p[1], p[0]);
  const ll2px = (l: L.LatLng): [number, number] => [
    +Math.max(0, Math.min(raster.w, l.lng)).toFixed(2),
    +Math.max(0, Math.min(raster.h, -l.lat)).toFixed(2),
  ];

  useEffect(() => {
    if (!leftRef.current || !rightRef.current) return;
    const img = L.map(leftRef.current, { crs: L.CRS.Simple, minZoom: -6, maxZoom: 4, zoomSnap: 0.25, attributionControl: false });
    const bounds = L.latLngBounds([-raster.h, 0], [0, raster.w]);
    L.imageOverlay(raster.url, bounds).addTo(img);
    img.fitBounds(bounds);
    const sat = L.map(rightRef.current, { center: DJERBA, zoom: 12, maxZoom: 20 });
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution: 'Tiles &copy; Esri',
    }).addTo(sat);
    const li = L.layerGroup().addTo(img);
    const ri = L.layerGroup().addTo(sat);
    maps.current = { img, sat, li, ri, preview: null };
    const lls = pointsRef.current.filter((p) => p.ll).map((p) => L.latLng(p.ll![0], p.ll![1]));
    if (lls.length >= 2) sat.fitBounds(L.latLngBounds(lls), { padding: [30, 30] });
    else if (carte) {
      fetchPauLayer(carte, 'zones')
        ?.then((gj) => {
          const b = L.geoJSON(gj).getBounds();
          if (b.isValid() && pointsRef.current.every((p) => !p.ll)) sat.fitBounds(b);
        })
        .catch(() => {});
    }
    img.on('click', (e: L.LeafletMouseEvent) => {
      const px = ll2px(e.latlng);
      setPoints((ps) => {
        const i = ps.findIndex((p) => !p.px);
        if (i >= 0) return ps.map((p, j) => (j === i ? { ...p, px } : p));
        return [...ps, { px }];
      });
    });
    sat.on('click', (e: L.LeafletMouseEvent) => {
      const ll: [number, number] = [+e.latlng.lat.toFixed(7), +e.latlng.lng.toFixed(7)];
      setPoints((ps) => {
        const i = ps.findIndex((p) => !p.ll);
        if (i >= 0) return ps.map((p, j) => (j === i ? { ...p, ll } : p));
        return [...ps, { ll }];
      });
    });
    const ro = new ResizeObserver(() => {
      img.invalidateSize();
      sat.invalidateSize();
    });
    ro.observe(leftRef.current);
    ro.observe(rightRef.current);
    return () => {
      ro.disconnect();
      img.remove();
      sat.remove();
      maps.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raster.url]);

  // Passage aperçu <-> calage à la main : recadrage
  useEffect(() => {
    const m = maps.current;
    if (!m) return;
    setTimeout(() => {
      m.img.invalidateSize();
      m.sat.invalidateSize();
      if (m.preview) m.sat.fitBounds(m.preview.getBounds(), { padding: [20, 20] });
      else m.img.fitBounds(L.latLngBounds([-raster.h, 0], [0, raster.w]));
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apercu]);

  // Points
  useEffect(() => {
    const m = maps.current;
    if (!m) return;
    m.li.clearLayers();
    m.ri.clearLayers();
    if (apercu) return;
    points.forEach((p, i) => {
      const pend = !(p.px && p.ll);
      if (p.px) {
        L.marker(px2ll(p.px), { icon: ptIcon(i, pend), draggable: true })
          .on('dragend', (e) => {
            const px = ll2px((e.target as L.Marker).getLatLng());
            setPoints((ps) => ps.map((q, j) => (j === i ? { ...q, px } : q)));
          })
          .addTo(m.li);
      }
      if (p.ll) {
        L.marker(L.latLng(p.ll[0], p.ll[1]), { icon: ptIcon(i, pend), draggable: true })
          .on('dragend', (e) => {
            const l = (e.target as L.Marker).getLatLng();
            setPoints((ps) => ps.map((q, j) => (j === i ? { ...q, ll: [+l.lat.toFixed(7), +l.lng.toFixed(7)] } : q)));
          })
          .addTo(m.ri);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, apercu]);

  // Aperçu du plan déformé
  useEffect(() => {
    const m = maps.current;
    if (!m) return;
    const first = !m.preview;
    if (m.preview) {
      m.sat.removeLayer(m.preview);
      m.preview = null;
    }
    if (fit) {
      m.preview = new PauImageLayer(raster.url, raster.w, raster.h, fit, opac);
      m.preview.addTo(m.sat);
      if (first && apercu) m.sat.fitBounds(m.preview.getBounds(), { padding: [20, 20] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fit, raster.url]);
  useEffect(() => {
    maps.current?.preview?.setOpacity(opac);
  }, [opac]);

  const recentrer = () => {
    const m = maps.current;
    if (m?.preview) m.sat.fitBounds(m.preview.getBounds(), { padding: [20, 20] });
  };

  return (
    <div className={`grid grid-cols-1 gap-3 ${apercu ? '' : 'md:grid-cols-2'}`}>
      <div className={apercu ? 'hidden' : ''}>
        <div className={`${labelCls} mb-1`}>Plan</div>
        <div ref={leftRef} className="h-[400px] md:h-[480px] border border-aaj-border rounded bg-slate-100 z-0" />
      </div>
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className={labelCls}>Satellite</span>
          <span className="flex items-center gap-3">
            {fit && (
              <button type="button" onClick={recentrer} className="text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                Centrer sur le plan
              </button>
            )}
            <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
              Opacité
              <input type="range" min={0} max={1} step={0.05} value={opac} onChange={(e) => setOpac(parseFloat(e.target.value))} className="w-20 accent-aaj-royal" />
            </label>
          </span>
        </div>
        <div ref={rightRef} className="h-[400px] md:h-[480px] border border-aaj-border rounded z-0" />
      </div>
    </div>
  );
};
