/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Fenêtre « Nouveau partenaire » / « Modifier le partenaire » (admin).
// Champs alignés sur la collection `partners` de l'API : nom, niveau,
// catégorie, année d'adhésion, site web, logo et visibilité membres.

import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Save, Upload, X } from 'lucide-react';
import { api as apiClient } from '../../lib/api';

export const PARTNER_LEVELS = ['Platine', 'Or', 'Argent'] as const;

export interface PartnerFormValues {
  name: string;
  level: string;
  category: string;
  joined: string;
  website: string;
  logoUrl: string;
  isVisible: boolean;
}

const emptyValues = (): PartnerFormValues => ({
  name: '',
  level: 'Argent',
  category: '',
  joined: String(new Date().getFullYear()),
  website: '',
  logoUrl: '',
  isVisible: true,
});

export const partnerToFormValues = (p: any): PartnerFormValues => ({
  name: p?.name || '',
  level: p?.level || 'Argent',
  category: p?.category || '',
  joined: p?.joined || '',
  website: p?.website || '',
  logoUrl: p?.logoUrl || '',
  isVisible: p?.isVisible !== false,
});

interface PartnerFormModalProps {
  /** Partenaire à modifier, ou `null` pour en créer un nouveau. */
  partner: any | null;
  onClose: () => void;
  onSubmit: (values: PartnerFormValues) => Promise<void>;
}

const inputCls =
  'w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal focus:border-aaj-royal outline-none transition-all';
const labelCls = 'block text-[10px] uppercase font-black tracking-widest text-aaj-gray mb-2';

export const PartnerFormModal = ({ partner, onClose, onSubmit }: PartnerFormModalProps) => {
  const [values, setValues] = useState<PartnerFormValues>(() =>
    partner ? partnerToFormValues(partner) : emptyValues()
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof PartnerFormValues>(k: K, v: PartnerFormValues[K]) =>
    setValues((prev) => ({ ...prev, [k]: v }));

  const handleLogoFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Veuillez choisir une image (PNG, JPG, SVG…).');
      return;
    }
    setUploading(true);
    try {
      // Logo public : il est aussi affiché sur la page publique Partenaires.
      const res = await apiClient.uploadFile(file, 'partners', 'public');
      set('logoUrl', res.url);
    } catch (err: any) {
      console.error('Error uploading partner logo:', err);
      alert(err?.message || "Erreur lors de l'envoi du logo.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!values.name.trim()) {
      alert('Le nom du partenaire est requis.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        ...values,
        name: values.name.trim(),
        category: values.category.trim(),
        joined: values.joined.trim(),
        website: values.website.trim(),
        logoUrl: values.logoUrl.trim(),
      });
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-form-title"
        className="relative bg-white rounded shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between p-8 border-b border-aaj-border bg-slate-50">
          <h3 id="partner-form-title" className="text-xl font-black uppercase tracking-tighter">
            {partner ? 'Modifier le partenaire' : 'Nouveau partenaire'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="text-aaj-gray hover:text-aaj-dark transition-colors"
          >
            <X size={22} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-8 space-y-6">
          <div>
            <label className={labelCls} htmlFor="partner-name">
              Nom du partenaire *
            </label>
            <input
              id="partner-name"
              type="text"
              required
              value={values.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Ex : Bati Jerba"
              className={inputCls}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label className={labelCls} htmlFor="partner-level">
                Niveau
              </label>
              <select
                id="partner-level"
                value={values.level}
                onChange={(e) => set('level', e.target.value)}
                className={inputCls}
              >
                {PARTNER_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
                {values.level && !PARTNER_LEVELS.includes(values.level as any) && (
                  <option value={values.level}>{values.level}</option>
                )}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="partner-category">
                Catégorie
              </label>
              <input
                id="partner-category"
                type="text"
                value={values.category}
                onChange={(e) => set('category', e.target.value)}
                placeholder="Ex : Matériaux"
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="partner-joined">
                Partenaire depuis
              </label>
              <input
                id="partner-joined"
                type="text"
                value={values.joined}
                onChange={(e) => set('joined', e.target.value)}
                placeholder="Ex : 2025"
                className={inputCls}
              />
            </div>
          </div>

          <div>
            <label className={labelCls} htmlFor="partner-website">
              Site web
            </label>
            <input
              id="partner-website"
              type="text"
              value={values.website}
              onChange={(e) => set('website', e.target.value)}
              placeholder="https://…"
              className={inputCls}
            />
          </div>

          <div>
            <label className={labelCls} htmlFor="partner-logo">
              Logo
            </label>
            <div className="flex items-center gap-4">
              {values.logoUrl ? (
                <img
                  src={values.logoUrl}
                  alt=""
                  className="w-14 h-14 object-contain border border-aaj-border rounded bg-white shrink-0"
                />
              ) : null}
              <input
                id="partner-logo"
                type="text"
                value={values.logoUrl}
                onChange={(e) => set('logoUrl', e.target.value)}
                placeholder="Lien de l'image, ou bouton « Envoyer »"
                className={inputCls}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleLogoFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="shrink-0 inline-flex items-center gap-2 px-4 py-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:bg-slate-50 disabled:opacity-50"
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                Envoyer
              </button>
            </div>
          </div>

          <label className="flex items-center gap-3 text-[11px] font-black uppercase tracking-widest text-aaj-dark">
            <input
              type="checkbox"
              checked={values.isVisible}
              onChange={(e) => set('isVisible', e.target.checked)}
              className="w-4 h-4 accent-aaj-royal"
            />
            Visible des membres et sur la page publique
          </label>

          <div className="flex justify-end gap-3 pt-4 border-t border-aaj-border">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-6 py-3 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving || uploading}
              className="inline-flex items-center gap-2 px-6 py-3 bg-aaj-dark text-white rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal disabled:opacity-50"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              Enregistrer
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
