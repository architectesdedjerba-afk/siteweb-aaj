/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Administration des cartes PAU interactives (onglet « Gérer Bibliothèque »).
 * Pour chaque carte : couches (KMZ / KML / GeoJSON), règlement résumé par
 * zone (import / export JSON compatible avec la plateforme Cortoba),
 * documents de la Bibliothèque associés et calage.
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Crosshair, Download, FileUp, Loader2, Map as MapIcon, Pencil, PlusCircle, Save, Trash2, Upload, X } from 'lucide-react';
import { PauPlanImport } from './PauPlanImport';
import { useToast } from '../../../lib/toast';
import {
  CORTOBA_EXPORT_SNIPPET,
  importCortobaBundle,
  readCortobaBundle,
  type CortobaImportLine,
  PAU_PART_LABELS,
  PAU_REG_CHAMPS,
  countPauFeatures,
  pauApi,
  readPauLayerFile,
  type PauCalage,
  type PauAffichage,
  cleanPauAffichage,
  type PauCarte,
  type PauLayerPart,
  type PauReglement,
  type PauZoneRule,
} from '../../../lib/pau';

const PARTS: PauLayerPart[] = ['zones', 'voirie', 'textes'];

const PART_HELP: Record<PauLayerPart, string> = {
  zones:
    'Polygones portant le code de zone (propriété « zone » ou nom du repère KML) et sa couleur. Un polygone nommé « PERIMETRE » définit le périmètre.',
  voirie: 'Lignes de la voirie projetée.',
  textes: 'Textes du plan vectorisés (affichés à partir du zoom 15).',
};

type FicheTab = 'plan' | 'reglement' | 'documents' | 'reglages';

const smallBtn =
  'inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal disabled:opacity-40';

const Pastille = ({ on }: { on: boolean }) => (
  <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-green-600' : 'border-2 border-aaj-border'}`} />
);

const inputCls =
  'w-full bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold focus:ring-1 focus:ring-aaj-royal focus:border-aaj-royal outline-none';
const labelCls = 'text-[10px] uppercase font-black tracking-widest text-aaj-gray';

function fmtSize(n: number): string {
  if (n > 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} Mo`;
  return `${Math.max(1, Math.round(n / 1024))} Ko`;
}

export const PauAdmin = ({ docs }: { docs: any[] }) => {
  const toast = useToast();
  const [cartes, setCartes] = useState<PauCarte[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<PauCarte | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [importNew, setImportNew] = useState(false);

  const reload = () =>
    pauApi
      .list()
      .then((r) => setCartes(r.items))
      .catch((e) => toast.error(e?.message || 'Chargement des cartes PAU impossible'))
      .finally(() => setLoading(false));

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const replace = (c: PauCarte) => setCartes((l) => l.map((x) => (x.id === c.id ? c : x)));

  const create = async () => {
    const nom = newName.trim();
    if (!nom) return;
    setCreating(true);
    try {
      const { item } = await pauApi.create({ nom, actif: true, ordre: cartes.length });
      setCartes((l) => [...l, item]);
      setNewName('');
      setShowNew(false);
      setEditing(item);
    } catch (e: any) {
      toast.error(e?.message || 'Création impossible');
    } finally {
      setCreating(false);
    }
  };

  const remove = async (c: PauCarte) => {
    if (!window.confirm(`Supprimer la carte « ${c.nom} » et toutes ses couches ?`)) return;
    try {
      await pauApi.remove(c.id);
      setCartes((l) => l.filter((x) => x.id !== c.id));
      toast.success('Carte supprimée');
    } catch (e: any) {
      toast.error(e?.message || 'Suppression impossible');
    }
  };

  const nbZones = (c: PauCarte) => Object.keys(c.reglement?.zones || {}).length;

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <p className="text-[11px] text-aaj-gray max-w-2xl leading-relaxed">
          Plans d&apos;aménagement affichés sur la carte interactive de la Bibliothèque. Les pastilles
          vides montrent ce qu&apos;il reste à compléter.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportNew(true)}
            className="inline-flex items-center gap-2 bg-aaj-dark text-white px-4 py-2.5 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal"
          >
            <FileUp size={14} /> Nouvelle carte depuis un fichier
          </button>
          {showNew ? (
            <span className="inline-flex gap-2">
              <input
                autoFocus
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') create();
                  if (e.key === 'Escape') setShowNew(false);
                }}
                placeholder="Nom (ex. PAU Djerba Ajim)"
                className={`${inputCls} w-56`}
              />
              <button
                type="button"
                onClick={create}
                disabled={creating || !newName.trim()}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal disabled:opacity-40"
              >
                {creating ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Créer
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowNew(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal"
            >
              <PlusCircle size={14} /> Carte vide
            </button>
          )}
        </div>
      </div>

      {loading && <p className="text-[11px] text-aaj-gray py-6">Chargement…</p>}
      {!loading && cartes.length === 0 && (
        <p className="text-[11px] text-aaj-gray py-6">Aucune carte. Commencez par « Nouvelle carte depuis un fichier ».</p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {cartes.map((c) => {
          const nz = nbZones(c);
          const etats: [string, boolean][] = [
            ['Plan', !!c.layers.image],
            ['Zones', !!c.layers.zones],
            ['Voirie', !!c.layers.voirie],
            [nz ? `Règlement (${nz})` : 'Règlement', nz > 0],
            [c.docIds.length ? `${c.docIds.length} document${c.docIds.length > 1 ? 's' : ''}` : 'Documents', c.docIds.length > 0],
          ];
          return (
            <div
              key={c.id}
              className={`group border rounded p-4 flex flex-col gap-3 transition-colors ${
                c.actif ? 'border-aaj-border hover:border-aaj-royal' : 'border-dashed border-aaj-border bg-slate-50/60'
              }`}
            >
              <div className="flex items-start gap-2">
                <button type="button" onClick={() => setEditing(c)} className="flex-1 min-w-0 text-left">
                  <div className="text-xs font-black uppercase tracking-wider truncate">{c.nom}</div>
                  <div className="text-[10px] text-aaj-gray truncate">
                    {c.commune || '—'}
                    {!c.actif && ' · masquée'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => remove(c)}
                  className="p-1 text-aaj-gray-light hover:text-red-600 opacity-60 group-hover:opacity-100"
                  title="Supprimer la carte"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {etats.map(([label, on]) => (
                  <span key={label} className={`inline-flex items-center gap-1.5 text-[10px] ${on ? 'text-aaj-dark font-bold' : 'text-aaj-gray-light'}`}>
                    <Pastille on={on} /> {label}
                  </span>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setEditing(c)}
                className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal"
              >
                <Pencil size={12} /> Ouvrir
              </button>
            </div>
          );
        })}
      </div>

      {importNew && (
        <PauPlanImport
          carte={null}
          ordreNouvelle={cartes.length}
          onSaved={(c) => {
            setCartes((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...l, c]));
            setEditing(c);
          }}
          onClose={() => setImportNew(false)}
        />
      )}

      {editing &&
        createPortal(
          <PauEditModal
            carte={editing}
            docs={docs}
            onClose={() => setEditing(null)}
            onSaved={(c) => {
              replace(c);
              setEditing(c);
            }}
          />,
          document.body
        )}
    </section>
  );
};

/** Onglet « Import Cortoba » : charge la liste des cartes puis l'import groupé. */
export const PauCortobaImport = () => {
  const toast = useToast();
  const [cartes, setCartes] = useState<PauCarte[]>([]);
  const reload = () =>
    pauApi
      .list()
      .then((r) => setCartes(r.items))
      .catch((e) => toast.error(e?.message || 'Chargement des cartes PAU impossible'));
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <CortobaImport existing={cartes} onDone={reload} />;
};

const PauEditModal = ({
  carte,
  docs,
  onClose,
  onSaved,
}: {
  carte: PauCarte;
  docs: any[];
  onClose: () => void;
  onSaved: (c: PauCarte) => void;
}) => {
  const toast = useToast();
  const [nom, setNom] = useState(carte.nom);
  const [commune, setCommune] = useState(carte.commune);
  const [ordre, setOrdre] = useState(carte.ordre);
  const [actif, setActif] = useState(carte.actif);
  const [docIds, setDocIds] = useState<string[]>(carte.docIds);
  const [calage, setCalage] = useState<PauCalage>(carte.calage);
  const [affichage, setAffichage] = useState<PauAffichage>(cleanPauAffichage(carte.affichage));
  const [reglement, setReglement] = useState<PauReglement | null>(carte.reglement);
  const [newZone, setNewZone] = useState('');
  const [openZone, setOpenZone] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyPart, setBusyPart] = useState<PauLayerPart | 'image' | null>(null);
  const regInput = useRef<HTMLInputElement>(null);
  const [planTool, setPlanTool] = useState<null | 'import' | 'recaler'>(null);
  const [tab, setTab] = useState<FicheTab>('plan');

  useEffect(() => {
    if (planTool) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose, planTool]);

  const planDocs = docs.filter((d) => d.category === "Plan d'Aménagement");

  const uploadLayer = async (part: PauLayerPart, file: File) => {
    setBusyPart(part);
    try {
      const gj = await readPauLayerFile(file, part);
      const n = countPauFeatures(gj);
      if (!n) throw new Error('Aucun élément trouvé dans ce fichier pour cette couche');
      const { item } = await pauApi.putLayer(carte.id, part, gj);
      onSaved(item);
      toast.success(`${PAU_PART_LABELS[part]} : ${n} élément${n > 1 ? 's' : ''} importé${n > 1 ? 's' : ''}`);
    } catch (e: any) {
      toast.error(e?.message || 'Import impossible');
    } finally {
      setBusyPart(null);
    }
  };

  const deleteLayer = async (part: PauLayerPart | 'image') => {
    const label = part === 'image' ? 'Plan scanné' : PAU_PART_LABELS[part];
    if (!window.confirm(`Retirer la couche « ${label} » ?`)) return;
    setBusyPart(part);
    try {
      const { item } = await pauApi.deleteLayer(carte.id, part);
      onSaved(item);
    } catch (e: any) {
      toast.error(e?.message || 'Suppression impossible');
    } finally {
      setBusyPart(null);
    }
  };

  const importReglement = async (file: File) => {
    try {
      const r = JSON.parse(await file.text());
      if (!r || typeof r !== 'object' || (r.zones && typeof r.zones !== 'object')) {
        throw new Error('Fichier de règlement invalide');
      }
      setReglement(r);
      toast.success(`Règlement importé (${Object.keys(r.zones || {}).length} zones) — pensez à enregistrer`);
    } catch (e: any) {
      toast.error(e?.message || 'JSON invalide');
    }
  };

  const exportReglement = () => {
    const blob = new Blob([JSON.stringify(reglement || {}, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `reglement-${carte.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const setRegField = (k: keyof PauReglement, v: string) =>
    setReglement((r) => ({ ...(r || {}), [k]: v }));
  const setZoneField = (zone: string, k: keyof PauZoneRule, v: string) =>
    setReglement((r) => {
      const zones = { ...(r?.zones || {}) };
      zones[zone] = { ...(zones[zone] || {}), [k]: v };
      return { ...(r || {}), zones };
    });
  const addZone = () => {
    const z = newZone.trim();
    if (!z) return;
    setReglement((r) => ({ ...(r || {}), zones: { ...(r?.zones || {}), [z]: r?.zones?.[z] || {} } }));
    setOpenZone(z);
    setNewZone('');
  };
  const removeZone = (z: string) => {
    if (!window.confirm(`Retirer les règles de la zone ${z} ?`)) return;
    setReglement((r) => {
      const zones = { ...(r?.zones || {}) };
      delete zones[z];
      return { ...(r || {}), zones };
    });
  };

  const save = async () => {
    if (!nom.trim()) return toast.error('Nom de la carte manquant');
    setSaving(true);
    try {
      const { item } = await pauApi.update(carte.id, {
        nom,
        commune,
        ordre,
        actif,
        docIds,
        calage,
        affichage,
        reglement,
      });
      onSaved(item);
      toast.success('Carte enregistrée');
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'Enregistrement impossible');
    } finally {
      setSaving(false);
    }
  };

  const zoneCodes = Object.keys(reglement?.zones || {}).sort((a, b) =>
    a.localeCompare(b, 'fr', { numeric: true })
  );

  return (
    <div
      className="fixed inset-0 z-[150] bg-aaj-dark/60 flex items-start justify-center p-4 md:p-8 overflow-auto"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {planTool && (
        <PauPlanImport
          carte={carte}
          recaler={planTool === 'recaler'}
          onSaved={onSaved}
          onClose={() => setPlanTool(null)}
        />
      )}
      <div className="bg-white rounded shadow-2xl w-full max-w-4xl">
        <div className="px-6 pt-4 border-b border-aaj-border">
          <div className="flex items-center gap-4">
            <h3 className="flex-1 min-w-0 text-lg font-black uppercase tracking-tight truncate">{nom || carte.nom}</h3>
            <label className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-gray cursor-pointer">
              <input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} />
              Visible
            </label>
            <button type="button" onClick={onClose} aria-label="Fermer" className="text-aaj-gray hover:text-aaj-dark">
              <X size={20} />
            </button>
          </div>
          <div className="flex gap-1 mt-3 -mb-px overflow-x-auto">
            {(
              [
                ['plan', 'Plan & couches'],
                ['reglement', `Règlement${zoneCodes.length ? ` (${zoneCodes.length})` : ''}`],
                ['documents', `Documents${docIds.length ? ` (${docIds.length})` : ''}`],
                ['reglages', 'Réglages'],
              ] as [FicheTab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 whitespace-nowrap ${
                  tab === k ? 'border-aaj-royal text-aaj-royal' : 'border-transparent text-aaj-gray hover:text-aaj-dark'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-8 min-h-[420px]">
          {tab === 'plan' && (
            <>
          {/* Plan et couches */}
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => setPlanTool('import')}
              disabled={busyPart !== null}
              className="w-full flex items-center gap-4 border-2 border-dashed border-aaj-border rounded p-5 text-left hover:border-aaj-royal hover:bg-blue-50/40 transition-colors"
            >
              <FileUp size={24} className="text-aaj-royal shrink-0" />
              <span>
                <span className="block text-sm font-black uppercase tracking-tight">Importer un plan</span>
                <span className="block text-[11px] text-aaj-gray">
                  PDF, DWG, DXF, KMZ, KML, image ou GeoJSON : assistant en 3 étapes (fichier, calage, contenu).
                </span>
              </span>
            </button>
            <div className="border border-aaj-border rounded divide-y divide-aaj-border">
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Pastille on={!!carte.layers.image} />
                <div className="flex-1 min-w-[180px]">
                  <div className="text-xs font-black">Plan scanné</div>
                  <div className="text-[10px] text-aaj-gray">
                    {carte.layers.image ? 'Calé sur le satellite, affiché sous les zones' : 'Absent'}
                  </div>
                </div>
                {carte.layers.image && (
                  <>
                    <button type="button" disabled={busyPart !== null} onClick={() => setPlanTool('recaler')} className={smallBtn}>
                      <Crosshair size={12} /> Recaler
                    </button>
                    <button
                      type="button"
                      disabled={busyPart !== null}
                      onClick={() => deleteLayer('image')}
                      className="p-1.5 border border-red-200 text-red-600 rounded hover:bg-red-50"
                      title="Retirer le plan scanné"
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </div>
              {PARTS.map((part) => {
                const meta = carte.layers[part];
                return (
                  <div key={part} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Pastille on={!!meta} />
                    <div className="flex-1 min-w-[180px]">
                      <div className="text-xs font-black">{PAU_PART_LABELS[part]}</div>
                      <div className="text-[10px] text-aaj-gray">{meta ? `Importée · ${fmtSize(meta.size)}` : 'Absente'}</div>
                    </div>
                    <label className={`${smallBtn} cursor-pointer`} title={`Remplacer par un fichier KMZ, KML ou GeoJSON. ${PART_HELP[part]}`}>
                      {busyPart === part ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                      {meta ? 'Remplacer' : 'Importer'}
                      <input
                        type="file"
                        accept=".kmz,.kml,.geojson,.json"
                        className="hidden"
                        disabled={busyPart !== null}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) uploadLayer(part, f);
                        }}
                      />
                    </label>
                    {meta && (
                      <button
                        type="button"
                        disabled={busyPart !== null}
                        onClick={() => deleteLayer(part)}
                        className="p-1.5 border border-red-200 text-red-600 rounded hover:bg-red-50"
                        title="Retirer la couche"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
            </>
          )}
          {tab === 'reglement' && (
            <>
          {/* Règlement */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className={labelCls}>Règlement d&apos;urbanisme (résumé par zone)</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => regInput.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal"
                >
                  <Upload size={12} /> Importer JSON
                </button>
                <button
                  type="button"
                  onClick={exportReglement}
                  disabled={!reglement}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal disabled:opacity-40"
                >
                  <Download size={12} /> Exporter JSON
                </button>
                <input
                  ref={regInput}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) importReglement(f);
                  }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
              <input
                value={reglement?.titre || ''}
                onChange={(e) => setRegField('titre', e.target.value)}
                placeholder="Titre (ex. Règlement d'urbanisme du PAU de Midoun)"
                className={inputCls}
              />
              <input
                value={reglement?.date || ''}
                onChange={(e) => setRegField('date', e.target.value)}
                placeholder="Date d'approbation"
                className={inputCls}
              />
              <input
                value={reglement?.avertissement || ''}
                onChange={(e) => setRegField('avertissement', e.target.value)}
                placeholder="Résumé indicatif extrait du règlement. Seul le texte officiel fait foi."
                className={`${inputCls} md:col-span-2`}
              />
            </div>
            <div className="border border-aaj-border rounded divide-y divide-aaj-border">
              {zoneCodes.length === 0 && (
                <p className="px-4 py-3 text-[11px] text-aaj-gray">Aucune zone. Importez un JSON ou ajoutez un code.</p>
              )}
              {zoneCodes.map((z) => {
                const rule = reglement?.zones?.[z] || {};
                const open = openZone === z;
                return (
                  <div key={z}>
                    <div className="flex items-center gap-3 px-4 py-2">
                      <button
                        type="button"
                        onClick={() => setOpenZone(open ? null : z)}
                        className="flex-1 text-left text-[11px]"
                      >
                        <b className="mr-2">{z}</b>
                        <span className="text-aaj-gray">{rule.nom || ''}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeZone(z)}
                        className="text-red-500 hover:text-red-700"
                        title="Retirer la zone"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    {open && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 px-4 pb-4">
                        <label className="space-y-1 md:col-span-2">
                          <span className={labelCls}>Intitulé</span>
                          <input
                            value={String(rule.nom || '')}
                            onChange={(e) => setZoneField(z, 'nom', e.target.value)}
                            className={inputCls}
                          />
                        </label>
                        {PAU_REG_CHAMPS.map(([k, label]) => (
                          <label key={k as string} className="space-y-1">
                            <span className={labelCls}>{label}</span>
                            <textarea
                              rows={2}
                              value={String(rule[k] || '')}
                              onChange={(e) => setZoneField(z, k, e.target.value)}
                              className={`${inputCls} font-medium`}
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="flex gap-2 px-4 py-2">
                <input
                  value={newZone}
                  onChange={(e) => setNewZone(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addZone()}
                  placeholder="Code (ex. UAa1)"
                  className={`${inputCls} max-w-[200px]`}
                />
                <button
                  type="button"
                  onClick={addZone}
                  className="px-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal"
                >
                  + Zone
                </button>
              </div>
            </div>
          </div>

            </>
          )}
          {tab === 'documents' && (
            <>
          {/* Documents liés */}
          <div>
            <p className="text-[11px] text-aaj-gray mb-3">
              Cochez les documents « Plan d&apos;Aménagement » de cette carte : ils apparaissent dans la fenêtre
              des zones, et un bouton « Carte » s&apos;affiche à côté d&apos;eux dans la Bibliothèque.
            </p>
            {planDocs.length === 0 ? (
              <p className="text-[11px] text-aaj-gray">Aucun document « Plan d&apos;Aménagement ».</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-[420px] overflow-auto border border-aaj-border rounded p-3">
                {planDocs.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={docIds.includes(d.id)}
                      onChange={(e) =>
                        setDocIds((l) => (e.target.checked ? [...l, d.id] : l.filter((x) => x !== d.id)))
                      }
                    />
                    <span className={`truncate ${d.archived ? 'text-aaj-gray-light line-through' : ''}`}>{d.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

            </>
          )}
          {tab === 'reglages' && (
            <div className="space-y-8">
          {/* Identité */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <label className="md:col-span-2 space-y-1.5">
              <span className={labelCls}>Nom de la carte</span>
              <input value={nom} onChange={(e) => setNom(e.target.value)} className={inputCls} />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>Commune</span>
              <input value={commune} onChange={(e) => setCommune(e.target.value)} className={inputCls} />
            </label>
            <label className="space-y-1.5">
              <span className={labelCls}>Ordre</span>
              <input
                type="number"
                value={ordre}
                onChange={(e) => setOrdre(parseInt(e.target.value, 10) || 0)}
                className={inputCls}
              />
            </label>
          </div>

          {/* Affichage par défaut */}
          <div>
            <div className={`${labelCls} mb-1`}>Affichage par défaut</div>
            <p className="text-[10px] text-aaj-gray mb-2">
              Réglages de cette carte sur la carte de la Bibliothèque. Chaque membre peut ensuite les
              ajuster pour lui-même. Le fond blanc masque le satellite à l&apos;intérieur du périmètre.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(
                [
                  ['zones', 'Opacité des zones'],
                  ['image', 'Opacité du plan scanné'],
                  ['fond', 'Fond blanc'],
                ] as [keyof PauAffichage, string][]
              ).map(([k, label]) => (
                <label key={k} className="space-y-1">
                  <span className={labelCls}>
                    {label} · {Math.round(affichage[k] * 100)} %
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={affichage[k]}
                    onChange={(e) => setAffichage((a) => ({ ...a, [k]: parseFloat(e.target.value) }))}
                    className="w-full accent-aaj-royal"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Calage */}
          <details className="border border-aaj-border rounded px-4 py-3">
            <summary className={`${labelCls} cursor-pointer`}>Réglage avancé : calage numérique des couches</summary>
            <div className="mt-3" />
            <p className="text-[10px] text-aaj-gray mb-2">
              Laisser à 0 si les couches sont déjà calées (export KMZ Cortoba). Mêmes valeurs que le
              calage de la plateforme Cortoba : décalage en mètres (Est / Nord), rotation en degrés,
              échelle autour du centre du plan.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(
                [
                  ['dx', 'Décalage Est (m)', 0.5],
                  ['dy', 'Décalage Nord (m)', 0.5],
                  ['rot', 'Rotation (°)', 0.05],
                  ['sc', 'Échelle', 0.0005],
                ] as [keyof PauCalage, string, number][]
              ).map(([k, label, step]) => (
                <label key={k} className="space-y-1">
                  <span className={labelCls}>{label}</span>
                  <input
                    type="number"
                    step={step}
                    value={calage[k]}
                    onChange={(e) => setCalage((c) => ({ ...c, [k]: parseFloat(e.target.value) || (k === 'sc' ? 1 : 0) }))}
                    className={inputCls}
                  />
                </label>
              ))}
            </div>
          </details>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-aaj-border">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="bg-aaj-dark text-white px-8 py-3 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal flex items-center gap-2 disabled:bg-aaj-gray"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            Enregistrer
          </button>
        </div>
      </div>
    </div>
  );
};

const STATUS_LABEL: Record<CortobaImportLine['status'], [string, string]> = {
  cree: ['Créée', 'text-green-700'],
  maj: ['Mise à jour', 'text-aaj-royal'],
  ignore: ['Ignorée', 'text-aaj-gray'],
  erreur: ['Erreur', 'text-red-600'],
};

/** Import groupé des cartes de la plateforme Cortoba (script + fichier JSON). */
const CortobaImport = ({ existing, onDone }: { existing: PauCarte[]; onDone: () => void }) => {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [report, setReport] = useState<CortobaImportLine[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CORTOBA_EXPORT_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Copie impossible : sélectionnez le script ci-dessous et copiez-le');
    }
  };

  const run = async (file: File) => {
    setReport(null);
    try {
      const cartes = await readCortobaBundle(file);
      const known = new Set(existing.map((c) => c.id));
      const upd = cartes.filter((c) => known.has(c.id)).map((c) => c.nom);
      if (
        !window.confirm(
          `${cartes.length} carte(s) dans le fichier.` +
            (upd.length ? `\n\nDéjà présentes, elles seront mises à jour (couches, règlement, calage) :\n- ${upd.join('\n- ')}` : '') +
            '\n\nContinuer ?'
        )
      )
        return;
      setBusy('Import…');
      const r = await importCortobaBundle(cartes, existing, setBusy);
      setReport(r);
      onDone();
      const ok = r.filter((l) => l.status === 'cree' || l.status === 'maj').length;
      toast.success(`${ok} carte(s) importée(s) depuis Cortoba`);
    } catch (e: any) {
      toast.error(e?.message || 'Import impossible');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="border border-aaj-border rounded bg-slate-50 max-w-4xl">
      <div className="px-5 py-4 space-y-4 text-[11px] text-aaj-dark">
        <p className="text-aaj-gray">
          Récupère en une fois toutes les cartes PAU de la plateforme Cortoba (zones, voirie, textes,
          plans scannés, règlement et calage). À utiliser après des modifications faites sur Cortoba.
        </p>
        <ol className="list-decimal ml-5 space-y-2 leading-relaxed">
          <li>
            Ouvrez la plateforme Cortoba (connecté en administrateur), puis la console du navigateur
            (<b>F12</b> → onglet <b>Console</b>).
          </li>
          <li>
            Collez ce script et validez avec Entrée. Il ne modifie rien sur Cortoba : il télécharge le
            fichier <b>cartes-pau-cortoba.json</b> (zones, voirie, textes, règlement et calage de
            chaque carte).
            <div className="mt-2 flex items-start gap-2">
              <pre className="flex-1 min-w-0 max-h-28 overflow-auto bg-white border border-aaj-border rounded p-2 text-[10px] leading-snug select-all">
                {CORTOBA_EXPORT_SNIPPET}
              </pre>
              <button
                type="button"
                onClick={copy}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 border border-aaj-border bg-white rounded text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal"
              >
                {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? 'Copié' : 'Copier'}
              </button>
            </div>
          </li>
          <li>
            Importez le fichier ici. Les cartes déjà présentes (même identifiant) sont mises à jour ;
            leurs documents liés sont conservés.
          </li>
        </ol>
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 bg-aaj-dark text-white px-4 py-2.5 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:bg-aaj-gray"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            Importer cartes-pau-cortoba.json
          </button>
          {busy && <span className="text-aaj-gray">{busy}</span>}
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) run(f);
            }}
          />
        </div>
        {report && (
          <table className="w-full bg-white border border-aaj-border rounded">
            <tbody>
              {report.map((l, i) => (
                <tr key={i} className="border-t border-aaj-border first:border-t-0">
                  <td className="px-3 py-2 font-black uppercase tracking-wider whitespace-nowrap">{l.nom}</td>
                  <td className={`px-3 py-2 font-bold whitespace-nowrap ${STATUS_LABEL[l.status][1]}`}>
                    {STATUS_LABEL[l.status][0]}
                  </td>
                  <td className="px-3 py-2 text-aaj-gray">{l.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
