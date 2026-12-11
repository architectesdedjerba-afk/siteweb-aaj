/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Import d'un plan de PAU dans une carte, comme sur la plateforme Cortoba :
 *   - KMZ / KML : plan calé (GroundOverlay, calage automatique), polygones
 *     (zones ou périmètre) et lignes (voirie) ;
 *   - JPG / PNG / WebP : scan ou photo, calé par points sur le satellite ;
 *   - PDF : rendu de la page + zones reconnues par couleur si le PDF est
 *     vectoriel ;
 *   - DWG / DXF : hachures par calque -> zones, périmètre, voirie, textes ;
 *     calage automatique si le dessin est en coordonnées Carthage ;
 *   - GeoJSON : zones.
 * Le même outil sert à recaler le plan scanné déjà enregistré.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Loader2, Trash2, Upload, X } from 'lucide-react';
import { useToast } from '../../../lib/toast';
import {
  fetchPauLayer,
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

interface Source {
  kind: Kind;
  nom: string;
  raster: (PauPlanRaster & { blob: Blob; url: string }) | null;
  prims: any | null;
  stats: any | null;
  georef: { id: string; nom: string; points: CalPt[] }[];
  kml: PauKmlContent | null;
  geojson: any | null;
}

const ACCEPT = '.kmz,.kml,.pdf,.dwg,.dxf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.geojson,.json';
const labelCls = 'text-[10px] uppercase font-black tracking-widest text-aaj-gray';
const btnCls =
  'inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal disabled:opacity-40';

const DJERBA: L.LatLngExpression = [33.81, 10.88];

function kindOf(name: string): Kind | null {
  const n = name.toLowerCase();
  if (/\.(kmz|kml)$/.test(n)) return 'kml';
  if (/\.pdf$/.test(n)) return 'pdf';
  if (/\.(dwg|dxf)$/.test(n)) return 'dwg';
  if (/\.(jpe?g|png|webp|gif|bmp)$/.test(n)) return 'image';
  if (/\.(geo)?json$/.test(n)) return 'geojson';
  return null;
}

async function withBlob(r: PauPlanRaster): Promise<PauPlanRaster & { blob: Blob; url: string }> {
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

const ptIcon = (i: number, color: string, pending = false) =>
  L.divIcon({
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${pending ? '#fff' : color};color:${
      pending ? color : '#fff'
    };border:2px solid ${color};font:700 11px/18px sans-serif;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.5)">${i + 1}</div>`,
  });

export const PauPlanImport = ({
  carte,
  recaler,
  onSaved,
  onClose,
}: {
  carte: PauCarte;
  /** Ouvre directement le plan scanné enregistré pour en reprendre le calage. */
  recaler?: boolean;
  onSaved: (c: PauCarte) => void;
  onClose: () => void;
}) => {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [src, setSrc] = useState<Source | null>(null);
  const [points, setPoints] = useState<CalPt[]>([]);
  const [mode, setMode] = useState<'affine' | 'perspective'>('affine');
  const [pdf, setPdf] = useState<{ file: File; doc: any; pdfjs: any; pages: number; page: number } | null>(null);
  // Options d'enregistrement
  const [saveImage, setSaveImage] = useState(true);
  const [saveZones, setSaveZones] = useState(true);
  const [saveVoirie, setSaveVoirie] = useState(true);
  const [saveTextes, setSaveTextes] = useState(true);
  const [zonesMerge, setZonesMerge] = useState<'replace' | 'add'>('replace');
  const [kmlRole, setKmlRole] = useState<'zones' | 'perimetre'>('zones');
  const [colors, setColors] = useState<PauVectorColor[]>([]);
  const [perimColor, setPerimColor] = useState('');

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose, busy]);

  useEffect(() => () => src?.raster && URL.revokeObjectURL(src.raster.url), [src]);

  // Recalage du plan enregistré
  useEffect(() => {
    if (!recaler || !carte.layers.image) return;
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
  };

  const applyVector = (stats: any) => {
    setColors((stats?.colors || []).map((c: PauVectorColor) => ({ ...c })));
    setPerimColor(stats?.perimColor || '');
  };

  const loadPdfPage = async (p: { file: File; doc: any; pdfjs: any; pages: number }, page: number) => {
    setBusy('Lecture du PDF…');
    try {
      const r = await pauReadPdfPage(p, page, setBusy);
      setPdf({ ...p, page });
      setPoints([]);
      setSrc({
        kind: 'pdf',
        nom: `${p.file.name}${p.pages > 1 ? ` · page ${page}` : ''}`,
        raster: await withBlob(r.raster),
        prims: r.prims,
        stats: r.stats,
        georef: [],
        kml: null,
        geojson: null,
      });
      applyVector(r.stats);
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
    setBusy('Lecture du fichier…');
    try {
      if (kind === 'kml') {
        const k = await readPauKml(file);
        const ov = k.overlays.find((o) => o.blob);
        let raster: Source['raster'] = null;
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
        // Repères numérotés (« Zone tampon 1 », « Zone tampon 2 »…) : un seul code, le numéro en libellé
        const feats = k.zones.features as any[];
        const prefix = (z: string) => z.replace(/[\s_-]*\d+[a-z]?$/i, '').trim();
        const counts = new Map<string, number>();
        feats.forEach((f) => {
          const pz = prefix(String(f.properties?.zone || ''));
          if (pz && pz !== f.properties?.zone) counts.set(pz.toLowerCase(), (counts.get(pz.toLowerCase()) || 0) + 1);
        });
        feats.forEach((f) => {
          const z = String(f.properties?.zone || '');
          const pz = prefix(z);
          if (pz && pz !== z && (counts.get(pz.toLowerCase()) || 0) >= 3) {
            f.properties = { ...f.properties, zone: pz.charAt(0).toUpperCase() + pz.slice(1).toLowerCase(), libelle: f.properties?.libelle || z };
          }
        });
        // Périmètre probable : nom de fichier, repères nommés « périmètre », ou quelques
        // polygones sans code de zone reconnaissable (ex. une surface en m²)
        const allPerim = feats.length > 0 && feats.every((f) => f.properties?.zone === 'PERIMETRE');
        const sansCode =
          feats.length > 0 && feats.length <= 3 && feats.every((f) => !/^[UN][A-Z]/i.test(String(f.properties?.zone || '')));
        const perim = allPerim || (/p[ée]rim/i.test(file.name) && feats.length <= 5) || sansCode;
        setKmlRole(perim ? 'perimetre' : 'zones');
        setZonesMerge(perim ? 'add' : 'replace');
        setPoints(pts);
        setSrc({ kind, nom: file.name, raster, prims: null, stats: null, georef: [], kml: k, geojson: null });
      } else if (kind === 'image') {
        const raster = await withBlob(await pauRasterImage(file));
        setSrc({ kind, nom: file.name, raster, prims: null, stats: null, georef: [], kml: null, geojson: null });
      } else if (kind === 'pdf') {
        const p = await pauOpenPdf(file);
        const base = { file, doc: p.doc, pdfjs: p.pdfjs, pages: p.pages };
        setPdf({ ...base, page: 1 });
        await loadPdfPage(base, 1);
        return;
      } else if (kind === 'dwg') {
        const r = await pauReadDwg(file, setBusy);
        const raster = await withBlob(r.raster);
        setSrc({ kind, nom: file.name, raster, prims: r.prims, stats: r.stats, georef: r.georef, kml: null, geojson: null });
        applyVector(r.stats);
        if (r.georef.length) setPoints(r.georef[0].points);
      } else {
        const g = JSON.parse(await file.text());
        if (!g?.type) throw new Error('GeoJSON invalide');
        setSrc({ kind, nom: file.name, raster: null, prims: null, stats: null, georef: [], kml: null, geojson: g });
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
  const canTextes = hasVector && (src?.kind === 'dwg' ? src.stats?.textN > 0 : src?.stats?.textN > 0);
  const needFit = !!src?.raster && ((saveImage && src.kind !== 'existing') || src.kind === 'existing' || hasVector);

  const save = async () => {
    if (!src) return;
    if (needFit && !fit) {
      toast.error('Calage incomplet : placez au moins 3 points (sur le plan puis sur le satellite)');
      return;
    }
    setBusy('Enregistrement…');
    try {
      let item: PauCarte | null = null;
      const done: string[] = [];
      const putZones = async (gj: any) => {
        let feats = gj.features || [];
        if (zonesMerge === 'add' && carte.layers.zones) {
          const old = await fetchPauLayer(carte, 'zones');
          const newPerim = feats.some((f: any) => f.properties?.zone === 'PERIMETRE');
          const keep = (old?.features || []).filter(
            (f: any) => !(newPerim && /^p[ée]rim/i.test(String(f.properties?.zone || f.properties?.name || '')))
          );
          feats = [...keep, ...feats];
        }
        item = (await pauApi.putLayer(carte.id, 'zones', { type: 'FeatureCollection', features: feats })).item;
        done.push(`${gj.features?.length || 0} zone(s)`);
      };
      // Plan scanné
      if (src.raster && cfg && fit && (saveImage || src.kind === 'existing')) {
        if (src.kind !== 'existing') {
          setBusy('Envoi du plan…');
          await pauApi.putImage(carte.id, src.raster.blob);
        }
        item = (await pauApi.putLayer(carte.id, 'image', cfg)).item;
        done.push(src.kind === 'existing' ? 'calage' : 'plan calé');
      }
      // Couches vectorielles (PDF / DWG)
      if (hasVector && fit && (saveZones || saveVoirie || saveTextes)) {
        const out = await pauVectorExtract(
          src.prims,
          {
            colors: colors,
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
          item = (await pauApi.putLayer(carte.id, 'voirie', out.voirie)).item;
          done.push('voirie');
        }
        if (saveTextes && out.textes) {
          item = (await pauApi.putLayer(carte.id, 'textes', out.textes)).item;
          done.push('textes');
        }
      }
      // KML / GeoJSON
      if (saveZones && (kmlZones > 0 || src.geojson)) {
        const base = src.kml ? src.kml.zones : src.geojson.type === 'Feature' ? { type: 'FeatureCollection', features: [src.geojson] } : src.geojson;
        const feats = (base.features || []).map((f: any) =>
          kmlRole === 'perimetre'
            ? { ...f, properties: { ...(f.properties || {}), zone: 'PERIMETRE', libelle: 'Périmètre du PAU', couleur: '#ff00ff' } }
            : f
        );
        await putZones({ type: 'FeatureCollection', features: feats });
      }
      if (saveVoirie && kmlLignes > 0 && src.kml) {
        item = (await pauApi.putLayer(carte.id, 'voirie', src.kml.lignes)).item;
        done.push('voirie');
      }
      if (!item) throw new Error('Rien à enregistrer : cochez au moins une couche');
      onSaved(item);
      toast.success(`Enregistré : ${done.join(', ')}`);
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'Enregistrement impossible');
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] bg-aaj-dark/70 flex items-start justify-center p-2 md:p-6 overflow-auto">
      <div className="bg-white rounded shadow-2xl w-full max-w-7xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-aaj-border">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight">
              {recaler ? 'Recaler le plan' : 'Importer un plan'} · {carte.nom}
            </h3>
            {src && <div className="text-[11px] text-aaj-gray">{src.nom}</div>}
          </div>
          <button type="button" onClick={onClose} disabled={!!busy} aria-label="Fermer" className="text-aaj-gray hover:text-aaj-dark">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {!src && !recaler && (
            <label className="block border-2 border-dashed border-aaj-border rounded p-10 text-center cursor-pointer hover:border-aaj-royal">
              <Upload className="mx-auto mb-3 text-aaj-gray" />
              <div className="text-sm font-black">Choisir un fichier</div>
              <div className="text-[11px] text-aaj-gray mt-2 max-w-2xl mx-auto">
                <b>KMZ / KML</b> : plan déjà calé (superposition Google Earth), polygones des zones ou du
                périmètre, lignes de voirie. <b>DWG / DXF</b> AutoCAD : zones lues sur les hachures de chaque
                calque, calage automatique en coordonnées Carthage (Nord ou Sud Tunisie). <b>PDF</b> : zones
                reconnues par leur couleur si le PDF est vectoriel, plan à caler. <b>Scan ou photo</b> (JPG,
                PNG, WebP) : à caler par points sur le satellite. <b>GeoJSON</b> : zones.
              </div>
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
          )}

          {busy && (
            <div className="flex items-center gap-2 text-xs font-bold text-aaj-royal">
              <Loader2 size={14} className="animate-spin" /> {busy}
            </div>
          )}

          {src && (
            <>
              <div className="flex flex-wrap items-center gap-3">
                {!recaler && (
                  <button type="button" className={btnCls} disabled={!!busy} onClick={reset}>
                    Autre fichier
                  </button>
                )}
                {pdf && pdf.pages > 1 && (
                  <label className="flex items-center gap-2 text-xs">
                    <span className={labelCls}>Page</span>
                    <select
                      value={pdf.page}
                      disabled={!!busy}
                      onChange={(e) => loadPdfPage(pdf, parseInt(e.target.value, 10))}
                      className="border border-aaj-border rounded px-2 py-1"
                    >
                      {Array.from({ length: pdf.pages }, (_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {src.georef.length > 0 && (
                  <label className="flex items-center gap-2 text-xs">
                    <span className={labelCls}>Géoréférencement</span>
                    <select
                      className="border border-aaj-border rounded px-2 py-1 max-w-[420px]"
                      onChange={(e) => {
                        const g = src.georef.find((x) => x.id === e.target.value);
                        setPoints(g ? g.points : []);
                      }}
                    >
                      {src.georef.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.nom}
                        </option>
                      ))}
                      <option value="">Aucun : caler à la main</option>
                    </select>
                  </label>
                )}
                {src.kind === 'dwg' && !src.georef.length && (
                  <span className="text-[11px] text-amber-700">
                    Coordonnées du dessin non reconnues (ni Carthage Nord ni Sud) : calez le plan à la main.
                  </span>
                )}
              </div>

              {src.raster && (
                <CalageEditor
                  raster={src.raster}
                  points={points}
                  setPoints={setPoints}
                  fit={fit}
                  carte={carte}
                />
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {src.raster && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={labelCls}>Points de calage</span>
                      <select
                        value={mode}
                        onChange={(e) => setMode(e.target.value as any)}
                        className="border border-aaj-border rounded px-2 py-1 text-xs"
                      >
                        <option value="affine">Affine (scan, plan, ≥ 3 points)</option>
                        <option value="perspective">Perspective (photo, ≥ 4 points)</option>
                      </select>
                      {rms != null && (
                        <span className={`text-[11px] font-bold ${rms < 5 ? 'text-green-700' : rms < 20 ? 'text-amber-700' : 'text-red-700'}`}>
                          Écart moyen : {rms.toFixed(1)} m
                        </span>
                      )}
                      {points.length > 0 && (
                        <button type="button" className={btnCls} onClick={() => setPoints([])}>
                          Effacer les points
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-aaj-gray">
                      Cliquez un repère sur le plan (à gauche) puis le même endroit sur le satellite (à droite) :
                      carrefours, angles de bâtiments… Au moins 3 points bien répartis. Les points se déplacent
                      à la souris ; l&apos;aperçu se met à jour. {complete < 3 && <b>{complete}/3 point(s) complet(s).</b>}
                    </p>
                    {points.length > 0 && (
                      <div className="border border-aaj-border rounded divide-y divide-aaj-border max-h-48 overflow-auto">
                        {points.map((p, i) => (
                          <div key={i} className="flex items-center gap-3 px-3 py-1.5 text-[11px]">
                            <b className="w-5">{i + 1}</b>
                            <span className="flex-1 text-aaj-gray">
                              {p.px ? `plan ${Math.round(p.px[0])}, ${Math.round(p.px[1])}` : 'plan : à placer'} ·{' '}
                              {p.ll ? `${p.ll[0].toFixed(5)}, ${p.ll[1].toFixed(5)}` : 'satellite : à placer'}
                            </span>
                            {res[i] != null && <span className="tabular-nums">{(res[i] as number).toFixed(1)} m</span>}
                            <button
                              type="button"
                              onClick={() => setPoints((ps) => ps.filter((_, j) => j !== i))}
                              className="text-red-600"
                              title="Retirer ce point"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-3">
                  <span className={labelCls}>Enregistrer dans la carte</span>
                  {src.raster && src.kind !== 'existing' && (
                    <Check label={`Plan ${src.kind === 'dwg' || hasVector ? 'en fond (rendu du dessin)' : 'scanné'} (${src.raster.w}×${src.raster.h} px)`} checked={saveImage} onChange={setSaveImage} note={carte.layers.image ? 'remplace le plan actuel' : undefined} />
                  )}
                  {canZones && (
                    <Check
                      label={
                        hasVector
                          ? `Zones reconnues (${colors.filter((c) => c.include).length} couleur(s))`
                          : `${kmlZones || src.geojson?.features?.length || 1} polygone(s)`
                      }
                      checked={saveZones}
                      onChange={setSaveZones}
                    />
                  )}
                  {canZones && saveZones && src.kml && (
                    <div className="ml-6 flex flex-wrap gap-4 text-xs">
                      <Radio name="role" checked={kmlRole === 'zones'} onChange={() => setKmlRole('zones')} label="Zones (code = nom du repère)" />
                      <Radio name="role" checked={kmlRole === 'perimetre'} onChange={() => setKmlRole('perimetre')} label="Périmètre du PAU" />
                    </div>
                  )}
                  {canZones && saveZones && carte.layers.zones && (
                    <div className="ml-6 flex flex-wrap gap-4 text-xs">
                      <Radio name="merge" checked={zonesMerge === 'replace'} onChange={() => setZonesMerge('replace')} label="Remplacer les zones actuelles" />
                      <Radio name="merge" checked={zonesMerge === 'add'} onChange={() => setZonesMerge('add')} label="Ajouter aux zones actuelles" />
                    </div>
                  )}
                  {canVoirie && <Check label="Voirie projetée" checked={saveVoirie} onChange={setSaveVoirie} note={carte.layers.voirie ? 'remplace' : undefined} />}
                  {canTextes && <Check label="Textes du plan" checked={saveTextes} onChange={setSaveTextes} note={carte.layers.textes ? 'remplace' : undefined} />}
                  {src.kind === 'pdf' && !hasVector && (
                    <p className="text-[11px] text-aaj-gray">
                      PDF scanné (sans tracés vectoriels) : seul le plan est importé. Les zones pourront être
                      importées ensuite depuis un KMZ, un DWG ou Cortoba.
                    </p>
                  )}

                  {hasVector && saveZones && colors.length > 0 && (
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
                  )}
                  {hasVector && saveZones && src.stats?.perims?.length > 0 && (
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
                  {hasVector && saveZones && src.kind === 'pdf' && (
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={!!perimColor} onChange={(e) => setPerimColor(e.target.checked ? '255,0,255' : '')} />
                      Périmètre en tirets magenta
                    </label>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-aaj-border">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={!!busy}
                  className="px-6 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={save}
                  disabled={!!busy || (needFit && !fit)}
                  className="px-6 py-3 bg-aaj-dark text-white rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal disabled:opacity-40"
                >
                  Enregistrer
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

const Check = ({ label, checked, onChange, note }: { label: string; checked: boolean; onChange: (v: boolean) => void; note?: string }) => (
  <label className="flex items-center gap-2 text-xs font-bold">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
    {note && <span className="font-normal text-aaj-gray">({note})</span>}
  </label>
);

const Radio = ({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) => (
  <label className="flex items-center gap-1.5">
    <input type="radio" name={name} checked={checked} onChange={onChange} />
    {label}
  </label>
);

/**
 * Deux cartes côte à côte : le plan (pixels) et le satellite, avec les points
 * de calage numérotés (déplaçables) et l'aperçu du plan déformé.
 */
const CalageEditor = ({
  raster,
  points,
  setPoints,
  fit,
  carte,
}: {
  raster: PauPlanRaster & { url: string };
  points: CalPt[];
  setPoints: React.Dispatch<React.SetStateAction<CalPt[]>>;
  fit: ReturnType<typeof pauImageFit>;
  carte: PauCarte;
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
    // Vue initiale : points déjà calés, sinon la carte existante
    const lls = pointsRef.current.filter((p) => p.ll).map((p) => L.latLng(p.ll![0], p.ll![1]));
    if (lls.length >= 2) sat.fitBounds(L.latLngBounds(lls), { padding: [30, 30] });
    else {
      const z = fetchPauLayer(carte, 'zones');
      z?.then((gj) => {
        const b = L.geoJSON(gj).getBounds();
        if (b.isValid() && pointsRef.current.every((p) => !p.ll)) sat.fitBounds(b);
      }).catch(() => {});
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
    return () => {
      ro.disconnect();
      img.remove();
      sat.remove();
      maps.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raster.url]);

  // Points
  useEffect(() => {
    const m = maps.current;
    if (!m) return;
    m.li.clearLayers();
    m.ri.clearLayers();
    points.forEach((p, i) => {
      const pend = !(p.px && p.ll);
      if (p.px) {
        L.marker(px2ll(p.px), { icon: ptIcon(i, '#e11d48', pend), draggable: true })
          .on('dragend', (e) => {
            const px = ll2px((e.target as L.Marker).getLatLng());
            setPoints((ps) => ps.map((q, j) => (j === i ? { ...q, px } : q)));
          })
          .addTo(m.li);
      }
      if (p.ll) {
        L.marker(L.latLng(p.ll[0], p.ll[1]), { icon: ptIcon(i, '#e11d48', pend), draggable: true })
          .on('dragend', (e) => {
            const l = (e.target as L.Marker).getLatLng();
            setPoints((ps) => ps.map((q, j) => (j === i ? { ...q, ll: [+l.lat.toFixed(7), +l.lng.toFixed(7)] } : q)));
          })
          .addTo(m.ri);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  // Aperçu du plan déformé
  useEffect(() => {
    const m = maps.current;
    if (!m) return;
    if (m.preview) {
      m.sat.removeLayer(m.preview);
      m.preview = null;
    }
    if (fit) {
      m.preview = new PauImageLayer(raster.url, raster.w, raster.h, fit, opac);
      m.preview.addTo(m.sat);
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
    <div className="space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <div className={`${labelCls} mb-1`}>Plan ({raster.w}×{raster.h} px)</div>
          <div ref={leftRef} className="h-[420px] md:h-[520px] border border-aaj-border rounded bg-slate-100 z-0" />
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
                Aperçu
                <input type="range" min={0} max={1} step={0.05} value={opac} onChange={(e) => setOpac(parseFloat(e.target.value))} className="w-20 accent-aaj-royal" />
              </label>
            </span>
          </div>
          <div ref={rightRef} className="h-[420px] md:h-[520px] border border-aaj-border rounded z-0" />
        </div>
      </div>
      <div className="text-[10px] text-aaj-gray">Image enregistrée réduite à {PAU_IMG_MAX} px au plus grand côté.</div>
    </div>
  );
};
