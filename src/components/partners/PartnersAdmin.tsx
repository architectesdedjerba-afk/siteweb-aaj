/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer Partenaires » (admin) : demandes « Devenir partenaire »,
// création / modification / retrait des partenaires et visibilité.
// La liste est chargée par la page parente.

import { useState, type FormEvent } from 'react';
import { Plus, X, Upload, Loader2, Globe, KeyRound } from 'lucide-react';
import { doc, updateDoc, addDoc, deleteDoc, collection, db } from '../../lib/firebase';
import { api } from '../../lib/api';
import { PartnerApplicationsPanel } from '../PartnerApplicationsPanel';

interface PartnersAdminProps {
  partners: any[];
  can: (key: string) => boolean;
  focusId: string | null;
}

const LEVELS = ['Platine', 'Or', 'Argent'] as const;

interface PartnerDraft {
  name: string;
  level: string;
  joined: string;
  website: string;
  logoUrl: string;
  isVisible: boolean;
}

const emptyDraft = (): PartnerDraft => ({
  name: '',
  level: 'Argent',
  joined: String(new Date().getFullYear()),
  website: '',
  logoUrl: '',
  isVisible: true,
});

const inputCls =
  'w-full border border-aaj-border rounded px-4 py-3 text-sm focus:outline-none focus:border-aaj-royal';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-2';

const PartnerFormModal = ({
  initial,
  editingId,
  onClose,
}: {
  initial: PartnerDraft;
  editingId: string | null;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState<PartnerDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof PartnerDraft>(k: K, v: PartnerDraft[K]) =>
    setDraft((d) => ({ ...d, [k]: v }));

  const onLogo = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const r = await api.uploadFile(file, 'partners', 'public');
      set('logoUrl', r.url);
    } catch (e: any) {
      setError(e?.message || 'Échec du téléversement du logo.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) return setError('Le nom est obligatoire.');
    let website = draft.website.trim();
    if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;
    const payload = {
      name,
      level: draft.level,
      joined: draft.joined.trim(),
      website: website || null,
      logoUrl: draft.logoUrl || null,
      isVisible: draft.isVisible,
    };
    setSaving(true);
    setError(null);
    try {
      if (editingId) await updateDoc(doc(db, 'partners', editingId), payload);
      else await addDoc(collection(db, 'partners'), payload);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Erreur lors de l’enregistrement.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded w-full max-w-lg max-h-[90vh] overflow-y-auto p-8 space-y-5"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-black uppercase tracking-tighter">
            {editingId ? 'Modifier le partenaire' : 'Nouveau partenaire'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Fermer" className="text-aaj-gray hover:text-aaj-dark">
            <X size={20} />
          </button>
        </div>

        <div className="flex items-center gap-4">
          <div className="w-20 h-20 border border-aaj-border rounded flex items-center justify-center overflow-hidden bg-slate-50 shrink-0">
            {draft.logoUrl ? (
              <img src={draft.logoUrl} alt="" className="max-w-full max-h-full object-contain" />
            ) : (
              <span className="text-2xl font-black text-aaj-gray">{draft.name.charAt(0) || '?'}</span>
            )}
          </div>
          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[10px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 px-4 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all">
              {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
              {draft.logoUrl ? 'Changer le logo' : 'Ajouter un logo'}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => onLogo(e.target.files?.[0])} />
            </label>
            {draft.logoUrl && (
              <button
                type="button"
                onClick={() => set('logoUrl', '')}
                className="block text-[10px] font-bold uppercase tracking-widest text-red-500"
              >
                Retirer le logo
              </button>
            )}
          </div>
        </div>

        <div>
          <label className={labelCls}>Nom *</label>
          <input className={inputCls} value={draft.name} onChange={(e) => set('name', e.target.value)} maxLength={200} required />
        </div>

        <div>
          <label className={labelCls}>Niveau</label>
          <div className="grid grid-cols-3 gap-2">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => set('level', l)}
                className={`py-3 rounded text-[10px] font-black uppercase tracking-widest border transition-all ${
                  draft.level === l ? 'bg-aaj-dark text-white border-aaj-dark' : 'border-aaj-border text-aaj-gray hover:border-aaj-royal'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-aaj-gray mt-2">
            Quota de publicités actives : Platine 3 · Or 2 · Argent 1.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Partenaire depuis</label>
            <input className={inputCls} value={draft.joined} onChange={(e) => set('joined', e.target.value)} placeholder="2025" maxLength={32} />
          </div>
          <div>
            <label className={labelCls}>Site web</label>
            <input className={inputCls} value={draft.website} onChange={(e) => set('website', e.target.value)} placeholder="www.exemple.tn" maxLength={300} />
          </div>
        </div>

        <label className="flex items-center gap-3 text-sm cursor-pointer">
          <input type="checkbox" checked={draft.isVisible} onChange={(e) => set('isVisible', e.target.checked)} />
          Visible par les membres
        </label>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3 pt-2">
          <button type="button" onClick={onClose} className="flex-1 border border-aaj-border py-3 rounded text-[10px] font-black uppercase tracking-widest">
            Annuler
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="flex-1 bg-aaj-dark text-white py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all disabled:opacity-50"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </div>
  );
};

export const PartnersAdmin = ({ partners: partnersList, can, focusId }: PartnersAdminProps) => {
  const canManage = can('partners_manage');
  const [editor, setEditor] = useState<{ id: string | null; draft: PartnerDraft } | null>(null);

  const handleTogglePartnerVisibility = async (partnerId: string, currentVisibility: boolean) => {
    if (!canManage) return;
    try {
      await updateDoc(doc(db, 'partners', partnerId), {
        isVisible: !currentVisibility,
      });
    } catch (err) {
      console.error('Error toggling partner visibility:', err);
      alert('Erreur lors de la mise à jour de la visibilité.');
    }
  };

  const openEdit = (p: any) =>
    setEditor({
      id: p.id,
      draft: {
        name: p.name || '',
        level: p.level || 'Argent',
        joined: p.joined || '',
        website: p.website || '',
        logoUrl: p.logoUrl || '',
        isVisible: p.isVisible !== false,
      },
    });

  const handleRemove = async (p: any) => {
    const msg =
      `Retirer définitivement le partenaire « ${p.name} » ?\n\n` +
      'Ses publicités seront supprimées' +
      (p.accountUid ? ' et son accès partenaire sera suspendu.' : '.') +
      '\nAstuce : pour le masquer temporairement, utilisez plutôt « Visibilité membres ».';
    if (!window.confirm(msg)) return;
    try {
      await deleteDoc(doc(db, 'partners', p.id));
    } catch (err: any) {
      alert(err?.message || 'Erreur lors du retrait du partenaire.');
    }
  };

  return (
    <>
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Gestion des Partenaires
        </h2>
        {canManage && (
          <button
            onClick={() => setEditor({ id: null, draft: emptyDraft() })}
            className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2"
          >
            <Plus size={14} /> Nouveau Partenaire
          </button>
        )}
      </div>

      {/* Demandes reçues via le formulaire « Devenir partenaire » */}
      <PartnerApplicationsPanel focusId={focusId} />

      {partnersList.length === 0 && (
        <p className="text-sm text-aaj-gray border border-dashed border-aaj-border rounded p-8 text-center">
          Aucun partenaire pour l’instant. Cliquez sur « Nouveau Partenaire » pour en ajouter un.
        </p>
      )}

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
            <div className="flex items-center gap-3 mb-2 pr-16">
              {partner.logoUrl && (
                <img src={partner.logoUrl} alt="" className="w-10 h-10 object-contain border border-aaj-border rounded bg-white" />
              )}
              <h3 className="text-lg font-black uppercase tracking-tight">
                {partner.name}
              </h3>
            </div>
            <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest mb-4 border-b border-aaj-border pb-2">
              Actif depuis : {partner.joined || '—'}
            </p>
            <div className="space-y-1 mb-4 text-[11px] text-aaj-gray">
              {partner.website && (
                <a href={partner.website} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 hover:text-aaj-royal truncate">
                  <Globe size={12} /> {partner.website.replace(/^https?:\/\//, '')}
                </a>
              )}
              <p className="flex items-center gap-2">
                <KeyRound size={12} />
                {partner.accountUid ? 'Accès partenaire actif' : 'Pas d’accès partenaire'}
              </p>
            </div>

            <div className="flex items-center justify-between gap-4 mb-6">
              <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Visibilité membres
              </span>
              <button
                onClick={() =>
                  handleTogglePartnerVisibility(partner.id, partner.isVisible)
                }
                aria-label="Basculer la visibilité"
                className={`w-10 h-5 rounded-full relative transition-all ${partner.isVisible ? 'bg-aaj-royal' : 'bg-slate-200'}`}
              >
                <div
                  className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${partner.isVisible ? 'left-6' : 'left-1'}`}
                />
              </button>
            </div>

            {canManage && (
              <div className="flex gap-4">
                <button
                  onClick={() => openEdit(partner)}
                  className="flex-1 text-[9px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all"
                >
                  Gérer
                </button>
                <button
                  onClick={() => handleRemove(partner)}
                  className="flex-1 text-[9px] font-black uppercase tracking-widest text-red-500 border border-red-500/20 py-2 rounded hover:bg-red-50 transition-all"
                >
                  Retirer
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {editor && (
        <PartnerFormModal
          key={editor.id ?? 'new'}
          initial={editor.draft}
          editingId={editor.id}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
};
