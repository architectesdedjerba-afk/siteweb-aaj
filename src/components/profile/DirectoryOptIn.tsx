/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Mon profil → « Annuaire public » : apparaître (ou non) dans /annuaire.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { directoryApi, type DirectoryMe } from '../../lib/directory';

const input = 'w-full px-3 py-2.5 border border-aaj-border rounded text-sm bg-white';
const label = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';

export function DirectoryOptIn() {
  const [f, setF] = useState<DirectoryMe | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    directoryApi
      .me()
      .then(setF)
      .catch(() => setF(null));
  }, []);
  if (!f) return null;
  const set = (k: keyof DirectoryMe, v: string | boolean) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { upToDate: _u, ...payload } = f;
      setF(await directoryApi.save(payload));
      setMsg({ ok: true, text: 'Fiche enregistrée.' });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Enregistrement impossible.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="border border-aaj-border rounded p-5 space-y-4">
      <div>
        <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
          Annuaire public
        </p>
        <p className="text-sm font-bold text-aaj-dark mt-1">
          Apparaître sur la page publique{' '}
          <a href="/annuaire" target="_blank" rel="noreferrer" className="text-aaj-royal underline">
            « Trouver un architecte »
          </a>{' '}
          (nom, catégorie, matricule et les informations ci-dessous ; jamais votre e-mail).
        </p>
        {f.visible && !f.upToDate && (
          <p className="text-xs font-bold text-amber-700 mt-1">
            Votre fiche n&apos;est pas affichée tant que votre cotisation n&apos;est pas à jour.
          </p>
        )}
      </div>
      <label className="flex items-center gap-2 text-sm font-bold">
        <input
          type="checkbox"
          checked={f.visible}
          onChange={(e) => set('visible', e.target.checked)}
        />
        Je souhaite apparaître dans l&apos;annuaire public
      </label>
      {f.visible && (
        <div className="grid md:grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="dir-city">
              Ville
            </label>
            <input
              id="dir-city"
              className={input}
              value={f.city}
              onChange={(e) => set('city', e.target.value)}
            />
          </div>
          <div>
            <label className={label} htmlFor="dir-spec">
              Spécialité
            </label>
            <input
              id="dir-spec"
              className={input}
              placeholder="Ex. : patrimoine, maisons individuelles…"
              value={f.specialty}
              onChange={(e) => set('specialty', e.target.value)}
            />
          </div>
          <div>
            <label className={label} htmlFor="dir-web">
              Site web
            </label>
            <input
              id="dir-web"
              className={input}
              value={f.website}
              onChange={(e) => set('website', e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-bold md:mt-5">
            <input
              type="checkbox"
              checked={f.showPhone}
              onChange={(e) => set('showPhone', e.target.checked)}
            />
            Afficher mon téléphone
          </label>
          <div className="md:col-span-2">
            <label className={label} htmlFor="dir-bio">
              Présentation (600 caractères max.)
            </label>
            <textarea
              id="dir-bio"
              rows={3}
              maxLength={600}
              className={input}
              value={f.bio}
              onChange={(e) => set('bio', e.target.value)}
            />
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
        >
          {busy && <Loader2 size={14} className="animate-spin" />} Enregistrer
        </button>
        {msg && (
          <span className={`text-xs font-bold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>
            {msg.ok && <CheckCircle2 size={12} className="inline mr-1" />}
            {msg.text}
          </span>
        )}
      </div>
    </div>
  );
}
