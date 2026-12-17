/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Bibliothèque » de l'espace adhérents (lecture seule pour les membres).
// Extrait de MemberSpace.tsx ; les documents sont chargés par la page parente.

import { useMemo, useRef, useState } from 'react';
import { Calendar, Download, FileSpreadsheet, FileText, Map as MapIcon, MapPin, Scale } from 'lucide-react';
import { DocumentThumbnail } from '../DocumentThumbnail';
import { PauExplorer, type PauExplorerHandle } from './pau/PauExplorer';
import type { PauCarte } from '../../lib/pau';

const SECTIONS = [
  { id: 'carte', label: 'Carte interactive', icon: MapIcon },
  { id: 'pau', label: "Plans d'aménagement", icon: MapPin },
  { id: 'legal', label: 'Cadre Contractuel & Légal', icon: Scale },
] as const;

export const LibraryView = ({ docs: libraryDocs }: { docs: any[] }) => {
  const [libraryFilterCommune, setLibraryFilterCommune] = useState<string>('Toutes');
  const [libraryFilterLegal, setLibraryFilterLegal] = useState<string>('Tous');
  const [pauCartes, setPauCartes] = useState<PauCarte[]>([]);
  const [section, setSection] = useState<'carte' | 'pau' | 'legal'>('carte');
  const explorerRef = useRef<PauExplorerHandle>(null);

  // Document -> carte PAU interactive qui le référence (active et avec zones)
  const carteByDoc = useMemo(() => {
    const m = new Map<string, PauCarte>();
    for (const c of pauCartes) {
      if (!c.actif || !c.layers.zones) continue;
      for (const id of c.docIds) if (!m.has(id)) m.set(id, c);
    }
    return m;
  }, [pauCartes]);

  const counts = useMemo(
    () => ({
      carte: pauCartes.filter((c) => c.actif && (c.layers.zones || c.layers.image)).length,
      pau: libraryDocs.filter((d) => d.category === "Plan d'Aménagement" && !d.archived).length,
      legal: libraryDocs.filter((d) => d.category === 'Cadre Contractuel & Légal' && !d.archived).length,
    }),
    [libraryDocs, pauCartes]
  );

  const showOnMap = (carteId: string) => {
    setSection('carte');
    explorerRef.current?.showCarte(carteId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 mb-4">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Bibliothèque Technique & Légale
        </h2>
        <p className="text-xs text-aaj-gray font-medium uppercase tracking-widest">
          Plans d&apos;aménagement et documents de référence de l&apos;île
        </p>
      </div>

      <div className="flex gap-1 border-b border-aaj-border mb-6" role="tablist">
        {SECTIONS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={section === t.id}
            onClick={() => setSection(t.id)}
            className={`flex items-center gap-2 px-4 py-2.5 -mb-px border-b-2 text-[10px] font-black uppercase tracking-widest transition-colors ${
              section === t.id
                ? 'border-aaj-royal text-aaj-royal'
                : 'border-transparent text-aaj-gray hover:text-aaj-dark'
            }`}
          >
            <t.icon size={14} />
            {t.label}
            <span className="text-[9px] font-bold text-aaj-gray-light">{counts[t.id]}</span>
          </button>
        ))}
      </div>

      {/* Carte interactive (reste montée pour garder l'état de la carte) */}
      <div className={section === 'carte' ? '' : 'hidden'} role="tabpanel">
        <PauExplorer
          ref={explorerRef}
          docs={libraryDocs}
          onCartes={setPauCartes}
          active={section === 'carte'}
        />
      </div>

      {/* Plans d'aménagement : documents */}
      <div className={section === 'pau' ? '' : 'hidden'} role="tabpanel">
        <div className="space-y-6">
          <div className="flex justify-between items-center bg-slate-50 p-4 border border-aaj-border rounded">
            <h3 className="text-[10px] uppercase font-black tracking-widest text-aaj-royal">
              Plan d&apos;Aménagement
            </h3>
            <select
              value={libraryFilterCommune}
              onChange={(e) => setLibraryFilterCommune(e.target.value)}
              className="text-[10px] font-black uppercase tracking-widest bg-white border border-aaj-border px-3 py-1.5 rounded outline-none"
            >
              <option value="Toutes">Toutes</option>
              <option value="Houmt Souk">Houmt Souk</option>
              <option value="Midoun">Midoun</option>
              <option value="Ajim">Ajim</option>
            </select>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {libraryDocs
              .filter((d) => d.category === "Plan d'Aménagement" && !d.archived)
              .filter(
                (d) =>
                  libraryFilterCommune === 'Toutes' ||
                  d.commune === libraryFilterCommune
              )
              .map((doc) => {
                const carte = carteByDoc.get(doc.id);
                return (
                <div
                  key={doc.id}
                  className="flex items-stretch border border-aaj-border rounded hover:bg-slate-50 transition-colors"
                >
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-4 p-4 flex-1 min-w-0 group"
                >
                  <DocumentThumbnail
                    url={doc.url}
                    name={doc.name}
                    fileType={doc.fileType}
                  />
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-3">
                      <MapPin size={12} className="text-aaj-royal shrink-0" />
                      <span className="truncate">{doc.name}</span>
                    </span>
                    {doc.subCategory && (
                      <span className="text-[9px] text-aaj-gray font-black uppercase tracking-widest mt-1 ml-6 truncate">
                        {doc.subCategory}
                      </span>
                    )}
                    {doc.approvalDate && (
                      <span className="text-[9px] text-aaj-gray font-black uppercase tracking-widest mt-1 ml-6 flex items-center gap-1.5">
                        <Calendar size={9} className="text-aaj-royal/70 shrink-0" />
                        Approuvé le{' '}
                        {new Date(doc.approvalDate).toLocaleDateString('fr-FR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[9px] font-black text-aaj-gray uppercase border border-aaj-border px-2 py-1 rounded group-hover:bg-white transition-colors">
                      {doc.fileType}
                    </span>
                    <Download
                      size={14}
                      className="text-aaj-gray group-hover:text-aaj-royal"
                    />
                  </div>
                </a>
                {carte && (
                  <button
                    type="button"
                    onClick={() => showOnMap(carte.id)}
                    title={`Voir ${carte.nom} sur la carte`}
                    className="shrink-0 px-3 border-l border-aaj-border flex flex-col items-center justify-center gap-1 text-aaj-royal hover:bg-aaj-royal hover:text-white transition-colors"
                  >
                    <MapIcon size={16} />
                    <span className="text-[8px] font-black uppercase tracking-widest">Carte</span>
                  </button>
                )}
                </div>
                );
              })}
            {libraryDocs.filter((d) => d.category === "Plan d'Aménagement" && !d.archived)
              .length === 0 && (
              <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest text-center py-4 italic lg:col-span-2">
                Aucun document disponible
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Cadre Contractuel & Légal */}
      {section === 'legal' && (
        <div className="space-y-6" role="tabpanel">
          <div className="flex justify-between items-center bg-slate-50 p-4 border border-aaj-border rounded">
            <h3 className="text-[10px] uppercase font-black tracking-widest text-aaj-royal">
              Cadre Contractuel & Légal
            </h3>
            <select
              value={libraryFilterLegal}
              onChange={(e) => setLibraryFilterLegal(e.target.value)}
              className="text-[10px] font-black uppercase tracking-widest bg-white border border-aaj-border px-3 py-1.5 rounded outline-none"
            >
              <option value="Tous">Tous</option>
              <option value="Contrat">Contrats</option>
              <option value="Texte & Loi">Textes & Lois</option>
            </select>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {libraryDocs
              .filter((d) => d.category === 'Cadre Contractuel & Légal' && !d.archived)
              .filter(
                (d) =>
                  libraryFilterLegal === 'Tous' ||
                  d.subCategory === libraryFilterLegal
              )
              .map((doc, i) => (
                <a
                  key={doc.id}
                  href={doc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-4 p-4 border border-aaj-border rounded hover:bg-slate-50 transition-colors group"
                >
                  <DocumentThumbnail
                    url={doc.url}
                    name={doc.name}
                    fileType={doc.fileType}
                  />
                  <div className="flex flex-col flex-1 min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-3">
                      {doc.fileType === 'xlsx' || doc.fileType === 'xls' ? (
                        <FileSpreadsheet size={12} className="text-aaj-royal shrink-0" />
                      ) : (
                        <FileText size={12} className="text-aaj-royal shrink-0" />
                      )}
                      <span className="truncate">{doc.name}</span>
                    </span>
                    {doc.subCategory && (
                      <span className="text-[9px] text-aaj-gray font-black uppercase tracking-widest mt-1 ml-6 truncate">
                        {doc.subCategory}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[9px] font-black text-aaj-gray uppercase border border-aaj-border px-2 py-1 rounded group-hover:bg-white transition-colors">
                      {doc.fileType}
                    </span>
                    <Download
                      size={14}
                      className="text-aaj-gray group-hover:text-aaj-royal"
                    />
                  </div>
                </a>
              ))}
            {libraryDocs.filter((d) => d.category === 'Cadre Contractuel & Légal' && !d.archived)
              .length === 0 && (
              <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest text-center py-4 italic lg:col-span-2">
                Aucun document disponible
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
