/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Super-admin settings for the card login: Gemini API key (stored encrypted,
 * never sent back to the browser), model, on/off and "card mandatory".
 */

import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, PlugZap, Trash2, XCircle } from 'lucide-react';
import { cardLogin, type CardLoginSettings as Settings } from '../../lib/cardLogin';

export function CardLoginSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    cardLogin
      .settings()
      .then((r) => {
        setS(r);
        setModel(r.model);
      })
      .catch((e) => setMsg({ ok: false, text: e?.message || 'Chargement impossible.' }));
  }, []);

  const save = async (
    patch: Parameters<typeof cardLogin.saveSettings>[0],
    label: string,
    okText: string
  ) => {
    setBusy(label);
    setMsg(null);
    try {
      const r = await cardLogin.saveSettings(patch);
      setS(r);
      setModel(r.model);
      setMsg({ ok: true, text: okText });
      return true;
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Enregistrement impossible.' });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setMsg(null);
    try {
      const r = await cardLogin.testSettings();
      setMsg({ ok: r.ok, text: r.message });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Test impossible.' });
    } finally {
      setBusy(null);
    }
  };

  const label = 'text-[10px] uppercase font-black tracking-[2px] text-aaj-gray';
  const input = 'w-full border border-aaj-border rounded px-4 py-3 text-sm bg-white';
  const btn =
    'inline-flex items-center gap-2 px-4 py-3 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';

  return (
    <section className="border border-aaj-border rounded overflow-hidden">
      <div className="p-5 bg-slate-50 border-b border-aaj-border">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
          Connexion par carte adhérent
        </h3>
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
          Clé Gemini pour la vérification automatique des cartes
        </p>
      </div>

      {!s ? (
        <div className="p-5 text-aaj-gray text-sm flex items-center gap-2">
          {msg ? msg.text : (<><Loader2 size={16} className="animate-spin" /> Chargement…</>)}
        </div>
      ) : (
        <div className="p-5 space-y-6">
          {/* État de la clé */}
          <div className="text-sm">
            {s.hasKey ? (
              <p className="flex items-center gap-2 text-emerald-700 font-bold">
                <CheckCircle2 size={16} /> Clé enregistrée ({s.keyHint})
                {s.keySource === 'config' && (
                  <span className="text-aaj-gray font-normal">— définie dans api/config.php</span>
                )}
              </p>
            ) : (
              <p className="flex items-center gap-2 text-amber-700 font-bold">
                <XCircle size={16} /> Aucune clé : toutes les connexions par carte attendent la
                validation d&apos;un admin.
              </p>
            )}
            {s.keyUnreadable && (
              <p className="text-red-700 text-xs mt-1">
                La clé enregistrée ne peut plus être lue (le secret du serveur a changé).
                Saisissez-la à nouveau.
              </p>
            )}
          </div>

          {/* Nouvelle clé */}
          <div className="space-y-2">
            <label className={label} htmlFor="gemini-key">
              {s.hasKey ? 'Remplacer la clé API Gemini' : 'Clé API Gemini'}
            </label>
            <div className="flex flex-col md:flex-row gap-3">
              <input
                id="gemini-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza…"
                className={input}
              />
              <button
                type="button"
                disabled={!apiKey.trim() || busy !== null}
                onClick={async () => {
                  if (await save({ apiKey: apiKey.trim() }, 'key', 'Clé enregistrée (chiffrée).')) setApiKey('');
                }}
                className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal shrink-0`}
              >
                {busy === 'key' ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                Enregistrer
              </button>
            </div>
            <p className="text-xs text-aaj-gray">
              Créez une clé gratuite sur{' '}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-aaj-royal underline">
                aistudio.google.com/apikey
              </a>{' '}
              (compte Google → « Create API key »), puis collez-la ici. Elle est stockée chiffrée et
              n&apos;est jamais réaffichée. En offre gratuite, Google peut utiliser les images envoyées
              pour améliorer ses produits.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!s.hasKey || busy !== null}
              onClick={test}
              className={`${btn} border border-aaj-border hover:bg-slate-50`}
            >
              {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <PlugZap size={14} />}
              Tester la clé
            </button>
            {s.keySource === 'admin' && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm('Supprimer la clé Gemini enregistrée ?'))
                    save({ clearKey: true }, 'clear', 'Clé supprimée.');
                }}
                className={`${btn} border border-red-300 text-red-700 hover:bg-red-50`}
              >
                <Trash2 size={14} /> Supprimer la clé
              </button>
            )}
          </div>

          {/* Modèle */}
          <div className="space-y-2">
            <label className={label} htmlFor="gemini-model">Modèle Gemini</label>
            <div className="flex flex-col md:flex-row gap-3">
              <input
                id="gemini-model"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className={input}
              />
              <button
                type="button"
                disabled={busy !== null || model.trim() === s.model}
                onClick={() => save({ model: model.trim() }, 'model', 'Modèle enregistré.')}
                className={`${btn} border border-aaj-border hover:bg-slate-50 shrink-0`}
              >
                Enregistrer
              </button>
            </div>
            <p className="text-xs text-aaj-gray">
              Laisser la valeur par défaut sauf si Google retire ce modèle (le test de la clé le
              signalera).
            </p>
          </div>

          {/* Interrupteurs */}
          <div className="space-y-3">
            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={s.enabled}
                disabled={busy !== null}
                onChange={(e) => save({ enabled: e.target.checked }, 'enabled', 'Enregistré.')}
                className="mt-1"
              />
              <span>
                <b>Activer la connexion par carte</b>
                <br />
                <span className="text-aaj-gray">Affiche le bouton « Se connecter avec ma carte adhérent ».</span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={s.requireForMembers}
                disabled={busy !== null || !s.enabled}
                onChange={(e) => {
                  if (
                    e.target.checked &&
                    !window.confirm(
                      'Les membres ne pourront plus se connecter avec leur mot de passe, uniquement avec leur carte. Les administrateurs gardent le mot de passe. Continuer ?'
                    )
                  )
                    return;
                  save({ requireForMembers: e.target.checked }, 'required', 'Enregistré.');
                }}
                className="mt-1"
              />
              <span>
                <b>Carte obligatoire pour les membres</b>
                <br />
                <span className="text-aaj-gray">
                  À activer après la phase de test. Les administrateurs gardent leur mot de passe.
                </span>
              </span>
            </label>
          </div>

          {msg && (
            <p className={`text-sm font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>
          )}
        </div>
      )}
    </section>
  );
}
