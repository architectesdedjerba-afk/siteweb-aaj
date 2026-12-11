/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Dépôt des Avis Commissions » (représentants). Extrait de
// MemberSpace.tsx.

import { useState, useRef, FormEvent } from 'react';
import { CheckCircle2, FileText, Loader2, Upload, X } from 'lucide-react';
import { collection, addDoc, serverTimestamp, db } from '../../lib/firebase';
import { api as apiClient } from '../../lib/api';

interface CommissionPublishFormProps {
  can: (key: string) => boolean;
  commissionTypesList: string[];
}

export const CommissionPublishForm = ({ can, commissionTypesList }: CommissionPublishFormProps) => {
  const [isSaving, setIsSaving] = useState(false);
  const pvFileInputRef = useRef<HTMLInputElement>(null);
  type PVFile = { id: string; url: string; name: string; type: string };
  const [newPV, setNewPV] = useState<{
    town: string;
    date: string;
    count: string;
    type: string;
    files: PVFile[];
  }>({
    town: 'Houmt Souk',
    date: '',
    count: '0',
    type: '',
    files: [],
  });
  const [pvUploading, setPvUploading] = useState(false);

  const handleAddPV = async (e: FormEvent) => {
    e.preventDefault();
    if (!can('commissions_create')) return;
    if (newPV.files.length === 0) {
      alert('Veuillez sélectionner au moins un fichier (image ou PDF).');
      return;
    }
    setIsSaving(true);
    try {
      let filesToSave: PVFile[] = newPV.files;

      // Auto-convert: if the user uploaded ≥2 images (and only images),
      // bundle them into a single PDF so members get a clean PV instead of a
      // sprawl of loose photos. Mixed selections (image+PDF) keep the raw
      // files — merging a PDF into a PDF is out of scope here.
      const allImages =
        newPV.files.length >= 2 &&
        newPV.files.every((f) => (f.type || '').startsWith('image/'));

      if (allImages) {
        try {
          const { imagesToPdfBlob } = await import('../../lib/imagesToPdf');
          const blob = await imagesToPdfBlob(
            newPV.files.map((f) => ({ src: f.url, name: f.name, type: f.type }))
          );
          const datePart = newPV.date || new Date().toISOString().slice(0, 10);
          const safeTown = (newPV.town || 'commission').replace(/[^a-zA-Z0-9_-]+/g, '_');
          const pdfName = `PV_${safeTown}_${datePart}.pdf`;
          const pdfFile = new File([blob], pdfName, { type: 'application/pdf' });
          const res = await apiClient.uploadFile(pdfFile, 'commission_pvs', 'members');
          filesToSave = [{ id: res.id, url: res.url, name: res.name, type: res.type }];
        } catch (convErr) {
          console.error('Auto-PDF conversion failed, falling back to raw images:', convErr);
          // Fall through with the original images — non-fatal.
        }
      }

      await addDoc(collection(db, 'commission_pvs'), {
        town: newPV.town,
        date: newPV.date,
        count: newPV.count,
        type: newPV.type.trim(),
        files: filesToSave,
        createdAt: serverTimestamp(),
      });
      setNewPV({ town: 'Houmt Souk', date: '', count: '0', type: '', files: [] });
      if (pvFileInputRef.current) pvFileInputRef.current.value = '';
      alert('Avis publié avec succès !');
    } catch (err) {
      console.error('Error adding PV:', err);
      alert("Erreur lors de la publication de l'avis.");
    } finally {
      setIsSaving(false);
    }
  };

  const handlePvFilesSelected = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setPvUploading(true);
    try {
      const uploaded: PVFile[] = [];
      for (const file of Array.from(list)) {
        const res = await apiClient.uploadFile(file, 'commission_pvs', 'members');
        uploaded.push({ id: res.id, url: res.url, name: res.name, type: res.type });
      }
      setNewPV((prev) => ({ ...prev, files: [...prev.files, ...uploaded] }));
    } catch (err: any) {
      console.error('Error uploading PV files:', err);
      alert(err?.message || "Erreur lors de l'upload des fichiers.");
    } finally {
      setPvUploading(false);
      if (pvFileInputRef.current) pvFileInputRef.current.value = '';
    }
  };

  const removePvFile = (idx: number) => {
    setNewPV((prev) => ({ ...prev, files: prev.files.filter((_, i) => i !== idx) }));
  };


  return (
    <>
      <h2 className="text-2xl font-black uppercase tracking-tighter">
        Dépôt des Avis Commissions
      </h2>
      <form
        onSubmit={handleAddPV}
        className="max-w-2xl bg-slate-50/50 p-10 border border-aaj-border rounded space-y-8"
      >
        <div className="grid grid-cols-2 gap-8">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Commune
            </label>
            <select
              value={newPV.town}
              onChange={(e) => setNewPV({ ...newPV, town: e.target.value })}
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
            >
              <option>Houmt Souk</option>
              <option>Midoun</option>
              <option>Ajim</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Date Commission
            </label>
            <input
              type="date"
              required
              value={newPV.date}
              onChange={(e) => setNewPV({ ...newPV, date: e.target.value })}
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
            Fichiers PV (images ou PDF)
          </label>
          <div className="border border-aaj-border rounded bg-white p-8 text-center relative group overflow-hidden">
            <input
              ref={pvFileInputRef}
              type="file"
              multiple
              accept="image/*,application/pdf"
              disabled={pvUploading}
              onChange={(e) => handlePvFilesSelected(e.target.files)}
              className="absolute inset-0 opacity-0 cursor-pointer z-10 disabled:cursor-not-allowed"
            />
            {pvUploading ? (
              <Loader2 size={24} className="mx-auto text-aaj-royal mb-2 animate-spin" />
            ) : (
              <Upload size={24} className="mx-auto text-aaj-royal mb-2" />
            )}
            <p className="text-[10px] font-black uppercase tracking-widest group-hover:text-aaj-royal transition-colors">
              {pvUploading
                ? 'Envoi en cours…'
                : newPV.files.length > 0
                  ? `Ajouter d'autres fichiers (${newPV.files.length} sélectionné${newPV.files.length > 1 ? 's' : ''})`
                  : 'Sélectionner une ou plusieurs images / PDF'}
            </p>
          </div>
          {newPV.files.length > 0 && (
            <ul className="mt-4 space-y-2">
              {newPV.files.map((f, idx) => {
                const isImg = (f.type || '').startsWith('image/');
                return (
                  <li
                    key={f.id}
                    className="flex items-center gap-3 p-2 border border-aaj-border rounded bg-white"
                  >
                    {isImg ? (
                      <img
                        src={f.url}
                        alt={f.name}
                        className="w-10 h-10 object-cover rounded border border-aaj-border"
                      />
                    ) : (
                      <div className="w-10 h-10 flex items-center justify-center rounded border border-aaj-border bg-slate-50">
                        <FileText size={16} className="text-aaj-royal" />
                      </div>
                    )}
                    <span className="flex-1 text-[11px] font-bold truncate text-aaj-dark">
                      {f.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => removePvFile(idx)}
                      className="text-aaj-gray hover:text-red-600 transition-colors"
                      aria-label="Retirer ce fichier"
                    >
                      <X size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Nombre de dossiers
            </label>
            <input
              type="number"
              required
              placeholder="Ex: 15"
              value={newPV.count}
              onChange={(e) => setNewPV({ ...newPV, count: e.target.value })}
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold"
            />
          </div>

          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Type de commission
            </label>
            <input
              type="text"
              list="commission-types"
              placeholder="Ex: Ordinaire, Extraordinaire…"
              value={newPV.type}
              onChange={(e) => setNewPV({ ...newPV, type: e.target.value })}
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold"
            />
            <datalist id="commission-types">
              {commissionTypesList.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="w-full bg-aaj-royal text-white py-4 rounded font-black uppercase tracking-widest text-[11px] shadow-lg shadow-aaj-royal/20 active:scale-95 transition-all flex justify-center items-center gap-2"
        >
          {isSaving ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <CheckCircle2 size={16} />
          )}
          Publier les avis
        </button>
      </form>
    </>
  );
};
