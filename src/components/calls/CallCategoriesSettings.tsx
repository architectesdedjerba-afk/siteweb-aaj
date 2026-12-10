/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Bloc « Catégories des appels à candidatures » de l'onglet Paramètres.

import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useToast } from '../../lib/toast';
import { DEFAULT_CALL_CATEGORIES, saveCallCategories, useCallCategories } from './callCategories';

export const CallCategoriesSettings = () => {
  const toast = useToast();
  const { categories, setCategories } = useCallCategories();
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);

  const persist = async (next: string[], msg: string) => {
    setSaving(true);
    try {
      await saveCallCategories(next);
      setCategories(next);
      toast.success(msg);
      return true;
    } catch (err: any) {
      console.error('Error saving call categories:', err);
      toast.error(err?.message || "Erreur lors de l'enregistrement des catégories.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const add = async () => {
    const cat = input.trim();
    if (!cat) return;
    if (categories.some((c) => c.toLowerCase() === cat.toLowerCase())) {
      toast.error('Cette catégorie existe déjà.');
      return;
    }
    if (await persist([...categories, cat], `Catégorie « ${cat} » ajoutée.`)) setInput('');
  };

  const remove = (cat: string) => {
    if (categories.length <= 1) {
      toast.error('Gardez au moins une catégorie.');
      return;
    }
    if (!window.confirm(`Supprimer la catégorie « ${cat} » ? Les appels existants la conservent.`)) return;
    persist(categories.filter((c) => c !== cat), `Catégorie « ${cat} » supprimée.`);
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= categories.length) return;
    const next = [...categories];
    [next[i], next[j]] = [next[j], next[i]];
    persist(next, 'Ordre enregistré.');
  };

  const reset = () => {
    if (!window.confirm('Réinitialiser les catégories des appels aux valeurs par défaut ?')) return;
    persist([...DEFAULT_CALL_CATEGORIES], 'Catégories réinitialisées.');
  };

  return (
    <section className="border border-aaj-border rounded overflow-hidden">
      <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
            Catégories des appels à candidatures
          </h3>
          <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
            {categories.length} catégorie{categories.length > 1 ? 's' : ''} proposée
            {categories.length > 1 ? 's' : ''} lors de la publication d&apos;un appel
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          disabled={saving}
          className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
        >
          Réinitialiser
        </button>
      </div>
      <div className="p-5 bg-slate-50 border-b border-aaj-border flex gap-3">
        <input
          type="text"
          value={input}
          maxLength={50}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
          placeholder="Ajouter une catégorie (ex : Appel d'offres)"
          className="flex-1 bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
        />
        <button
          type="button"
          onClick={add}
          disabled={saving}
          className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
        >
          <Plus size={12} /> Ajouter
        </button>
      </div>
      <div className="max-h-96 overflow-y-auto custom-scrollbar divide-y divide-aaj-border">
        {categories.map((cat, i) => (
          <div key={cat} className="flex items-center justify-between px-5 py-2.5 gap-3">
            <span className="text-[10px] font-black uppercase tracking-widest text-aaj-royal bg-aaj-soft border border-aaj-royal/20 px-3 py-1 rounded">
              {cat}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={saving || i === 0}
                className="text-aaj-gray hover:text-aaj-dark disabled:opacity-30"
                title="Monter"
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={saving || i === categories.length - 1}
                className="text-aaj-gray hover:text-aaj-dark disabled:opacity-30"
                title="Descendre"
              >
                <ArrowDown size={12} />
              </button>
              <button
                type="button"
                onClick={() => remove(cat)}
                disabled={saving}
                className="text-red-500 hover:text-red-700 transition-colors"
                title="Supprimer"
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
