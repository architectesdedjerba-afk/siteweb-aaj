/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Paramètres → Modules : active / désactive des modules entiers de
// l'espace membre. Un module désactivé disparaît des menus, du tableau
// de bord et des notifications ; ses endpoints API répondent 404. Les
// données (demandes, documents, zones…) sont conservées et réapparaissent
// à la réactivation.

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { MODULES, saveModules, useModules, type ModuleKey } from '../../lib/modules';

export const ModulesSettings = () => {
  const modules = useModules();
  const [busy, setBusy] = useState<ModuleKey | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const toggle = async (key: ModuleKey, label: string, value: boolean) => {
    if (
      !value &&
      !window.confirm(
        `Masquer le module « ${label} » pour tous les utilisateurs ? Les données sont conservées et le module pourra être réactivé ici.`
      )
    )
      return;
    setBusy(key);
    setMessage(null);
    try {
      await saveModules({ ...modules, [key]: value });
      setMessage({
        type: 'success',
        text: `Module « ${label} » ${value ? 'activé' : 'désactivé'}.`,
      });
    } catch (err) {
      console.error('Error saving modules:', err);
      setMessage({ type: 'error', text: "Erreur lors de l'enregistrement." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="border border-aaj-border rounded overflow-hidden">
      <div className="p-5 bg-slate-50 border-b border-aaj-border">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">Modules</h3>
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
          Afficher ou masquer des modules de l&apos;espace membre
        </p>
      </div>
      <div className="p-5 space-y-3">
        {MODULES.map((m) => (
          <label key={m.key} className="flex items-start gap-3 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={modules[m.key]}
              disabled={busy !== null}
              onChange={(e) => toggle(m.key, m.label, e.target.checked)}
              className="mt-1"
            />
            <span>
              <b>{m.label}</b>
              {busy === m.key && <Loader2 className="inline ml-2 animate-spin" size={12} />}
              <br />
              <span className="text-aaj-gray">{m.description}</span>
            </span>
          </label>
        ))}
        {message && (
          <div
            className={`p-3 rounded border text-[11px] font-bold uppercase tracking-widest ${
              message.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {message.text}
          </div>
        )}
      </div>
    </section>
  );
};
