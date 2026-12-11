/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Avis Commissions » de l'espace adhérents : avis par commune, et
// pour les représentants, modification / archivage / suppression.
// Extrait de MemberSpace.tsx. La page parente garde la commune choisie et
// l'affichage des archives (utilisés aussi par le tableau de bord et les
// liens de notification) ainsi que l'aperçu de fichiers.

import { useState, lazy, Suspense } from 'react';
import { Archive, ArchiveRestore, Building2, Eye, FileText, Loader2, Pencil, Save, Trash2, XCircle } from 'lucide-react';
import { doc, updateDoc, deleteDoc, db } from '../../lib/firebase';
import type { PreviewFile } from '../FilePreview';
import { colorForTown } from '../../lib/memberConfig';
import { TabLoader } from '../TabLoader';

const CommissionCalendar = lazy(() => import('../CommissionCalendar'));

type PVFile = { id: string; url: string; name: string; type: string };

interface CommissionsViewProps {
  pvs: any[];
  can: (key: string) => boolean;
  selectedCommune: string | null;
  setSelectedCommune: (commune: string | null) => void;
  showArchived: boolean;
  setShowArchived: (value: boolean | ((prev: boolean) => boolean)) => void;
  commissionColors: Record<string, string>;
  commissionTypesList: string[];
  openFilePreview: (files: PreviewFile[], index: number) => void;
}

export const CommissionsView = ({
  pvs: commissionPVs,
  can,
  selectedCommune,
  setSelectedCommune,
  showArchived: showArchivedPVs,
  setShowArchived: setShowArchivedPVs,
  commissionColors,
  commissionTypesList,
  openFilePreview,
}: CommissionsViewProps) => {
  // Edit mode state for a single existing PV (admin / representative only).
  const [editingPVId, setEditingPVId] = useState<string | null>(null);
  const [editPVForm, setEditPVForm] = useState<{
    date: string;
    count: string;
    type: string;
  }>({ date: '', count: '0', type: '' });
  const [pvActionInFlight, setPvActionInFlight] = useState<string | null>(null);


  // ---- PV management (delete / archive / edit) ---------------------------

  const handleDeletePV = async (pv: any) => {
    if (!can('commissions_create')) return;
    if (!pv?.id) return;
    if (!window.confirm("Supprimer définitivement cet avis ? Cette action est irréversible.")) {
      return;
    }
    setPvActionInFlight(pv.id);
    try {
      await deleteDoc(doc(db, 'commission_pvs', pv.id));
    } catch (err) {
      console.error('Error deleting PV:', err);
      alert("Erreur lors de la suppression de l'avis.");
    } finally {
      setPvActionInFlight(null);
    }
  };

  const handleArchivePV = async (pv: any) => {
    if (!can('commissions_create')) return;
    if (!pv?.id) return;
    const archiving = !pv.archivedAt;
    if (
      archiving &&
      !window.confirm(
        "Archiver cet avis ? Il restera accessible via la bascule « Voir les archives »."
      )
    ) {
      return;
    }
    setPvActionInFlight(pv.id);
    try {
      await updateDoc(doc(db, 'commission_pvs', pv.id), {
        // `serverTimestamp()` est retiré du payload par le client avant envoi :
        // l'avis n'était donc jamais archivé. L'API horodate elle-même toute
        // valeur non-ISO « vraie » (cf. api/endpoints/collections.php).
        archivedAt: archiving ? true : null,
      });
    } catch (err) {
      console.error('Error archiving PV:', err);
      alert("Erreur lors de l'archivage.");
    } finally {
      setPvActionInFlight(null);
    }
  };

  const handleStartEditPV = (pv: any) => {
    if (!can('commissions_create')) return;
    if (!pv?.id) return;
    setEditingPVId(pv.id);
    setEditPVForm({
      date: pv.date || '',
      count: String(pv.count ?? '0'),
      type: pv.type || '',
    });
  };

  const handleCancelEditPV = () => {
    setEditingPVId(null);
    setEditPVForm({ date: '', count: '0', type: '' });
  };

  const handleSaveEditPV = async (pvId: string) => {
    if (!can('commissions_create')) return;
    if (!pvId) return;
    if (!editPVForm.date) {
      alert('La date est requise.');
      return;
    }
    setPvActionInFlight(pvId);
    try {
      await updateDoc(doc(db, 'commission_pvs', pvId), {
        date: editPVForm.date,
        count: editPVForm.count,
        type: editPVForm.type.trim(),
      });
      handleCancelEditPV();
    } catch (err) {
      console.error('Error updating PV:', err);
      alert("Erreur lors de la modification de l'avis.");
    } finally {
      setPvActionInFlight(null);
    }
  };


  return (
    <>
      <div className="flex justify-between items-center mb-8 pb-4 border-b border-aaj-border">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          {selectedCommune
            ? `Avis Commissions : ${selectedCommune}`
            : 'Avis des Commissions Techniques'}
        </h2>
        {selectedCommune && (
          <button
            onClick={() => setSelectedCommune(null)}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal flex items-center gap-2 border border-aaj-border px-4 py-2 rounded"
          >
            <XCircle size={14} /> Vue d&apos;ensemble
          </button>
        )}
      </div>

      {selectedCommune ? (
        <div className="space-y-4">
          {can('commissions_create') && (() => {
            const archivedCount = commissionPVs.filter(
              (pv) => pv.town === selectedCommune && pv.archivedAt
            ).length;
            if (archivedCount === 0 && !showArchivedPVs) return null;
            return (
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setShowArchivedPVs((v) => !v)}
                  className={[
                    'inline-flex items-center gap-2 px-3 py-2 rounded text-[10px] font-black uppercase tracking-widest border transition-colors',
                    showArchivedPVs
                      ? 'bg-aaj-dark text-white border-aaj-dark'
                      : 'bg-white text-aaj-dark border-aaj-border hover:border-aaj-royal',
                  ].join(' ')}
                >
                  {showArchivedPVs ? (
                    <ArchiveRestore size={12} />
                  ) : (
                    <Archive size={12} />
                  )}
                  {showArchivedPVs
                    ? 'Masquer les archives'
                    : `Voir les archives (${archivedCount})`}
                </button>
              </div>
            );
          })()}
          {commissionPVs
            .filter((pv) => pv.town === selectedCommune)
            .filter((pv) => (showArchivedPVs ? true : !pv.archivedAt))
            .map((pv, idx) => {
              const pvFiles: PVFile[] = Array.isArray(pv.files) && pv.files.length > 0
                ? pv.files
                : pv.fileBase64
                  ? [{
                      id: `legacy-${idx}`,
                      url: pv.fileBase64,
                      name: pv.fileName || `PV_Commission_${selectedCommune}_${pv.date}.pdf`,
                      type: 'application/pdf',
                    }]
                  : [];
              const isEditing = editingPVId === pv.id;
              const isArchived = !!pv.archivedAt;
              const inFlight = pvActionInFlight === pv.id;
              return (
              <div
                key={pv.id || idx}
                data-notif-target={pv.id}
                className={[
                  'p-6 border rounded bg-white hover:border-aaj-royal group transition-all space-y-4',
                  isArchived
                    ? 'border-amber-300 bg-amber-50/40'
                    : 'border-aaj-border',
                ].join(' ')}
              >
                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3 mb-1 flex-wrap">
                      <span
                        className="text-[10px] font-black uppercase tracking-widest"
                        style={{ color: colorForTown(pv.town, commissionColors) }}
                      >
                        Commission du{' '}
                        {new Date(pv.date).toLocaleDateString('fr-FR', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                        })}
                      </span>
                      <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                      <span className="text-[11px] font-black uppercase tracking-tighter">
                        {pv.count} Dossiers traités
                      </span>
                      {pv.type && (
                        <>
                          <span className="w-1 h-1 bg-slate-300 rounded-full"></span>
                          <span
                            className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded border"
                            style={{
                              color: colorForTown(pv.town, commissionColors),
                              borderColor: colorForTown(pv.town, commissionColors) + '40',
                            }}
                          >
                            {pv.type}
                          </span>
                        </>
                      )}
                      {isArchived && (
                        <span className="text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 flex items-center gap-1">
                          <Archive size={10} /> Archivé
                        </span>
                      )}
                    </div>
                    <p className="text-[9px] font-bold text-aaj-gray uppercase tracking-widest">
                      {pvFiles.length} fichier{pvFiles.length > 1 ? 's' : ''} joint{pvFiles.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  {can('commissions_create') && !isEditing && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEditPV(pv)}
                        disabled={inFlight}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal transition-colors disabled:opacity-50"
                        title="Modifier"
                      >
                        <Pencil size={12} /> Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => handleArchivePV(pv)}
                        disabled={inFlight}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-amber-500 hover:text-amber-600 transition-colors disabled:opacity-50"
                        title={isArchived ? 'Désarchiver' : 'Archiver'}
                      >
                        {isArchived ? (
                          <>
                            <ArchiveRestore size={12} /> Désarchiver
                          </>
                        ) : (
                          <>
                            <Archive size={12} /> Archiver
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePV(pv)}
                        disabled={inFlight}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-red-500 hover:text-red-600 transition-colors disabled:opacity-50"
                        title="Supprimer"
                      >
                        <Trash2 size={12} /> Supprimer
                      </button>
                    </div>
                  )}
                </div>
                {isEditing && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 border border-aaj-border rounded bg-slate-50">
                    <div>
                      <label className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        value={editPVForm.date}
                        onChange={(e) =>
                          setEditPVForm({ ...editPVForm, date: e.target.value })
                        }
                        className="w-full bg-white border border-aaj-border rounded px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">
                        Dossiers
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={editPVForm.count}
                        onChange={(e) =>
                          setEditPVForm({ ...editPVForm, count: e.target.value })
                        }
                        className="w-full bg-white border border-aaj-border rounded px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">
                        Type
                      </label>
                      <input
                        type="text"
                        list="commission-types-edit"
                        value={editPVForm.type}
                        onChange={(e) =>
                          setEditPVForm({ ...editPVForm, type: e.target.value })
                        }
                        placeholder="Ordinaire, Extraordinaire..."
                        className="w-full bg-white border border-aaj-border rounded px-3 py-2 text-xs"
                      />
                      <datalist id="commission-types-edit">
                        {commissionTypesList.map((t) => (
                          <option key={t} value={t} />
                        ))}
                      </datalist>
                    </div>
                    <div className="sm:col-span-3 flex items-center justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleCancelEditPV}
                        disabled={inFlight}
                        className="px-4 py-2 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark transition-colors disabled:opacity-50"
                      >
                        Annuler
                      </button>
                      <button
                        type="button"
                        onClick={() => pv.id && handleSaveEditPV(pv.id)}
                        disabled={inFlight}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded bg-aaj-royal text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-dark transition-colors disabled:opacity-50"
                      >
                        {inFlight ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Save size={12} />
                        )}
                        Enregistrer
                      </button>
                    </div>
                  </div>
                )}
                {pvFiles.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {pvFiles.map((f, fi) => {
                      const isImg = (f.type || '').startsWith('image/');
                      return (
                        <button
                          key={f.id || fi}
                          type="button"
                          onClick={() => openFilePreview(pvFiles, fi)}
                          className="text-left block border border-aaj-border rounded overflow-hidden bg-slate-50 hover:border-aaj-royal transition-all w-full"
                          title={`Aperçu : ${f.name}`}
                        >
                          {isImg ? (
                            <img
                              src={f.url}
                              alt={f.name}
                              className="w-full aspect-square object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div className="w-full aspect-square flex flex-col items-center justify-center gap-2 bg-white">
                              <FileText size={28} className="text-aaj-royal" />
                              <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                                PDF
                              </span>
                            </div>
                          )}
                          <div className="px-2 py-1.5 bg-white border-t border-aaj-border flex items-center gap-1">
                            <Eye size={10} className="shrink-0 text-aaj-gray" />
                            <span className="text-[9px] font-bold truncate text-aaj-dark">
                              {f.name}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              );
            })}
          {commissionPVs.filter((pv) => pv.town === selectedCommune).length === 0 && (
            <div className="p-12 border border-dashed border-aaj-border rounded text-center opacity-50">
              <p className="text-xs font-black uppercase tracking-widest text-aaj-gray">
                Aucun PV publié pour cette commune
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {['Houmt Souk', 'Midoun', 'Ajim'].map((town) => {
              const townPVs = commissionPVs.filter((pv) => pv.town === town);
              const latestPV = townPVs[0];
              const townColor = colorForTown(town, commissionColors);
              const formattedDate = latestPV?.date
                ? new Date(latestPV.date).toLocaleDateString('fr-FR', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })
                : null;
              return (
                <div
                  key={town}
                  className="border border-aaj-border rounded bg-white flex flex-col justify-between hover:border-aaj-royal transition-all group overflow-hidden"
                >
                  <div
                    className="h-1.5"
                    style={{ backgroundColor: townColor }}
                    aria-hidden="true"
                  />
                  <div className="p-8 text-center flex-1 flex flex-col justify-between">
                    <div>
                      <Building2
                        size={32}
                        className="mx-auto mb-4"
                        style={{ color: townColor }}
                      />
                      <h3 className="text-xl font-black uppercase tracking-tighter mb-2">
                        {town}
                      </h3>
                      <p className="text-[10px] font-black text-aaj-gray uppercase tracking-widest mb-2">
                        Total PVs : {townPVs.length}
                      </p>
                      {latestPV ? (
                        <div className="text-[10px] font-bold text-aaj-dark uppercase tracking-wider mb-6 space-y-0.5">
                          <p>Dernière : {formattedDate}</p>
                          <p className="text-aaj-gray">
                            {latestPV.type
                              ? `Type : ${latestPV.type}`
                              : 'Type non renseigné'}
                          </p>
                        </div>
                      ) : (
                        <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-wider mb-6 italic">
                          Aucun avis publié
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedCommune(town)}
                      className="w-full bg-aaj-dark text-white py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all group-hover:scale-[1.02]"
                    >
                      Consulter les PV
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <Suspense fallback={<TabLoader />}>
            <CommissionCalendar
              events={commissionPVs.map((pv) => ({
                date: pv.date,
                town: pv.town,
                type: pv.type || '',
                count: parseInt(pv.count) || 0,
              }))}
              colors={commissionColors}
              onDayClick={(_date, evs) => {
                // If all events on that day belong to the same town, jump to it.
                const towns = Array.from(new Set(evs.map((e) => e.town)));
                if (towns.length === 1) setSelectedCommune(towns[0]);
              }}
            />
          </Suspense>
        </div>
      )}
    </>
  );
};
