/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer Partenaires » (admin) : demandes « Devenir partenaire » et
// visibilité des partenaires. Extrait de MemberSpace.tsx ; la liste est
// chargée par la page parente.

import { useState } from 'react';
import { Plus, ImagePlus, Trash2, Loader2, X, Globe } from 'lucide-react';
import { doc, updateDoc, db } from '../../lib/firebase';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { PartnerApplicationsPanel } from '../PartnerApplicationsPanel';

interface PartnersAdminProps {
  partners: any[];
  can: (key: string) => boolean;
  focusId: string | null;
}

interface PartnerForm {
  name: string;
  level: string;
  joined: string;
  website: string;
  logoUrl: string;
}

const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export const PartnersAdmin = ({ partners: rawPartners, can, focusId }: PartnersAdminProps) => {
  const toast = useToast();
  // Modifications enregistrées, affichées tout de suite en attendant le
  // prochain rafraîchissement de la liste par la page parente (~8 s).
  const [overrides, setOverrides] = useState<Record<string, Partial<PartnerForm>>>({});
  const partnersList = rawPartners.map((p) => ({ ...p, ...(overrides[p.id] || {}) }));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PartnerForm | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const startEdit = (partner: any) => {
    setEditingId(partner.id);
    setForm({
      name: partner.name || '',
      level: partner.level || 'Argent',
      joined: partner.joined || '',
      website: partner.website || '',
      logoUrl: partner.logoUrl || '',
    });
  };

  const onLogoFile = async (file: File | undefined) => {
    if (!file || !form) return;
    if (!LOGO_TYPES.includes(file.type)) {
      toast.error('Formats acceptés : PNG, JPG, WebP ou GIF.');
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadFile(file, 'partners', 'public');
      setForm({ ...form, logoUrl: res.url });
    } catch (err: any) {
      toast.error(err?.message || 'Envoi du logo impossible.');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (!editingId || !form || !can('partners_manage')) return;
    if (!form.name.trim()) {
      toast.error('Le nom est obligatoire.');
      return;
    }
    setSaving(true);
    const patch = {
      name: form.name.trim(),
      level: form.level,
      joined: form.joined.trim(),
      website: form.website.trim() || null,
      logoUrl: form.logoUrl || null,
    };
    try {
      await api.update('partners', editingId, patch);
      setOverrides((o) => ({ ...o, [editingId]: patch as Partial<PartnerForm> }));
      toast.success('Partenaire mis à jour.');
      setEditingId(null);
      setForm(null);
    } catch (err: any) {
      toast.error(err?.message || 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePartnerVisibility = async (partnerId: string, currentVisibility: boolean) => {
    if (!can('partners_manage')) return;
    try {
      await updateDoc(doc(db, 'partners', partnerId), {
        isVisible: !currentVisibility,
      });
    } catch (err) {
      console.error('Error toggling partner visibility:', err);
      alert('Erreur lors de la mise à jour de la visibilité.');
    }
  };


  return (
    <>
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Gestion des Partenaires
        </h2>
        <button className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2">
          <Plus size={14} /> Nouveau Partenaire
        </button>
      </div>

      {/* Demandes reçues via le formulaire « Devenir partenaire » */}
      <PartnerApplicationsPanel focusId={focusId} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {partnersList.map((partner) => (
          <div
            key={partner.id}
            className="p-8 border border-aaj-border rounded bg-white relative"
          >
            <div
              className={`absolute top-4 right-4 text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border ${
                partner.level === 'Platine'
                  ? 'bg-amber-50 text-amber-700 border-amber-100'
                  : partner.level === 'Or'
                    ? 'bg-yellow-50 text-yellow-700 border-yellow-100'
                    : 'bg-slate-50 text-slate-700 border-slate-100'
              }`}
            >
              {partner.level}
            </div>
            <div className="h-16 mb-4 flex items-center">
              {partner.logoUrl ? (
                <img
                  src={partner.logoUrl}
                  alt={`Logo ${partner.name}`}
                  className="max-h-16 max-w-[70%] object-contain"
                />
              ) : (
                <span className="text-[9px] font-black uppercase tracking-widest text-aaj-gray-light border border-dashed border-aaj-border rounded px-3 py-2">
                  Pas de logo
                </span>
              )}
            </div>
            <h3 className="text-lg font-black uppercase tracking-tight mb-2">
              {partner.name}
            </h3>
            <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest mb-4 border-b border-aaj-border pb-2">
              Actif depuis : {partner.joined}
            </p>

            <div className="flex items-center justify-between gap-4 mb-6">
              <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Visibilité membres
              </span>
              <button
                onClick={() =>
                  handleTogglePartnerVisibility(partner.id, partner.isVisible)
                }
                className={`w-10 h-5 rounded-full relative transition-all ${partner.isVisible ? 'bg-aaj-royal' : 'bg-slate-200'}`}
              >
                <div
                  className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${partner.isVisible ? 'left-6' : 'left-1'}`}
                />
              </button>
            </div>

            <div className="flex gap-4">
              <button
                type="button"
                onClick={() => startEdit(partner)}
                className="flex-1 text-[9px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all"
              >
                Gérer
              </button>
              <button className="flex-1 text-[9px] font-black uppercase tracking-widest text-red-500 border border-red-500/20 py-2 rounded hover:bg-red-50 transition-all">
                Retirer
              </button>
            </div>

            {editingId === partner.id && form && (
              <div className="mt-6 pt-6 border-t border-aaj-border space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-aaj-dark">
                    Modifier le partenaire
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setForm(null);
                    }}
                    className="p-1 text-aaj-gray hover:text-aaj-dark"
                    aria-label="Fermer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div>
                  <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-2">
                    Logo
                  </span>
                  <div className="flex items-center gap-3">
                    <div className="w-24 h-16 border border-aaj-border rounded bg-slate-50 flex items-center justify-center overflow-hidden">
                      {form.logoUrl ? (
                        <img src={form.logoUrl} alt="Aperçu du logo" className="max-h-14 max-w-[90%] object-contain" />
                      ) : (
                        <ImagePlus size={18} className="text-aaj-gray-light" />
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer text-[9px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 px-3 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all">
                        {uploading ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />}
                        {form.logoUrl ? 'Remplacer' : 'Choisir une image'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={uploading}
                          onChange={(e) => {
                            void onLogoFile(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {form.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, logoUrl: '' })}
                          className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-red-500 hover:text-red-700"
                        >
                          <Trash2 size={12} /> Retirer le logo
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-slate-500">
                    PNG à fond transparent conseillé. Affiché sur la page publique « Partenaires ».
                  </p>
                </div>

                <label className="block">
                  <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">Nom</span>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full border border-aaj-border rounded px-3 py-2 text-sm"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">Niveau</span>
                    <select
                      value={form.level}
                      onChange={(e) => setForm({ ...form, level: e.target.value })}
                      className="w-full border border-aaj-border rounded px-3 py-2 text-sm bg-white"
                    >
                      <option value="Platine">Platine</option>
                      <option value="Or">Or</option>
                      <option value="Argent">Argent</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">Depuis</span>
                    <input
                      value={form.joined}
                      onChange={(e) => setForm({ ...form, joined: e.target.value })}
                      placeholder="2025"
                      className="w-full border border-aaj-border rounded px-3 py-2 text-sm"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mb-1">Site web</span>
                  <div className="flex items-center gap-2 border border-aaj-border rounded px-3">
                    <Globe size={14} className="text-aaj-gray shrink-0" />
                    <input
                      value={form.website}
                      onChange={(e) => setForm({ ...form, website: e.target.value })}
                      placeholder="www.exemple.tn"
                      className="w-full py-2 text-sm outline-none"
                    />
                  </div>
                </label>

                <button
                  type="button"
                  onClick={save}
                  disabled={saving || uploading}
                  className="w-full inline-flex items-center justify-center gap-2 bg-aaj-dark text-white py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all disabled:opacity-50"
                >
                  {saving && <Loader2 size={12} className="animate-spin" />} Enregistrer
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </>
  );
};
