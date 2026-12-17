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
  const [models, setModels] = useState<string[]>([]);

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
    setModels([]);
    try {
      const r = await cardLogin.testSettings();
      setMsg({ ok: r.ok, text: r.message });
      setModels(r.models || []);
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
          {s.aiAlert && (
            <div className="rounded border border-red-200 bg-aaj-error-soft p-4 text-sm">
              <p className="font-bold text-aaj-error">
                Analyse automatique en panne depuis le{' '}
                {new Date(s.aiAlert.since).toLocaleString('fr-FR')}
              </p>
              <p className="text-aaj-gray mt-1">
                {s.aiAlert.error} — les connexions attendent une validation manuelle. Cliquez sur
                « Tester la clé » ; l&apos;alerte disparaît à la prochaine analyse réussie.
              </p>
            </div>
          )}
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
                  Le formulaire email / mot de passe disparaît pour les membres, et le serveur
                  refuse leur mot de passe. À activer après un premier essai réussi.
                </span>
              </span>
            </label>
            <label className="flex items-start gap-3 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={s.requireForAdmins}
                disabled={busy !== null || !s.enabled}
                onChange={(e) => {
                  if (
                    e.target.checked &&
                    !window.confirm(
                      'Les administrateurs devront aussi se connecter avec leur carte. Seul le super-admin garde son mot de passe (accès de secours). Une connexion d’administrateur à vérifier devra être validée par un autre administrateur ou par le super-admin. Continuer ?'
                    )
                  )
                    return;
                  save({ requireForAdmins: e.target.checked }, 'admins', 'Enregistré.');
                }}
                className="mt-1"
              />
              <span>
                <b>Carte obligatoire aussi pour les administrateurs</b>
                <br />
                <span className="text-aaj-gray">
                  Seul le super-admin garde un mot de passe, comme accès de secours (par exemple si
                  Gemini ou l&apos;hébergement tombe en panne). Personne ne peut valider sa propre
                  connexion.
                </span>
              </span>
            </label>
          </div>

          {msg && (
            <p className={`text-sm font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</p>
          )}
          {models.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-aaj-gray">
                Modèles disponibles avec cette clé (cliquez pour l&apos;utiliser, puis testez à
                nouveau) :
              </p>
              <div className="flex flex-wrap gap-2">
                {models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={busy !== null}
                    onClick={async () => {
                      if (await save({ model: m }, 'model', `Modèle « ${m} » enregistré. Cliquez sur « Tester la clé ».`))
                        setModels([]);
                    }}
                    className="px-3 py-2 border border-aaj-border rounded text-xs font-mono hover:bg-aaj-soft hover:border-aaj-royal"
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          )}
          <CardsRenewal s={s} onChange={setS} />
        </div>
      )}
    </section>
  );
}

/**
 * Card renewal: record the validity of newly issued cards (the old ones are
 * then refused) and, during the hand-over, a provisional extension that keeps
 * the old cards accepted until a date.
 */
function CardsRenewal({ s, onChange }: { s: Settings; onChange: (s: Settings) => void }) {
  const year = new Date().getFullYear();
  const [validity, setValidity] = useState(`${year + 1}-${year + 2}`);
  const [from, setFrom] = useState('all');
  const [graceYear, setGraceYear] = useState(String(s.grace.endYear ?? year + 1));
  const [graceUntil, setGraceUntil] = useState(s.grace.until ?? `${year + 2}-03-31`);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const counts = s.cardValidities;
  const total = counts.reduce((n, c) => n + c.members, 0);
  const affected =
    from === 'all' ? total : counts.find((c) => (from === 'none' ? c.validity === '' : c.validity === from))?.members ?? 0;

  const renew = async () => {
    if (!/^\d{4}-\d{4}$/.test(validity)) {
      setMsg({ ok: false, text: 'Format attendu : 2028-2029.' });
      return;
    }
    if (
      !window.confirm(
        `Enregistrer la validité ${validity} pour ${affected} membre(s) ?\n\n` +
          'Leur carte actuelle sera refusée à la connexion, sauf prolongation provisoire.'
      )
    )
      return;
    setBusy('renew');
    setMsg(null);
    try {
      const r = await cardLogin.renewCards(validity, from);
      onChange({ ...s, cardValidities: r.cardValidities });
      setMsg({ ok: true, text: `${r.updated} membre(s) mis à jour.` });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Enregistrement impossible.' });
    } finally {
      setBusy(null);
    }
  };

  const saveGrace = async (clear: boolean) => {
    setBusy('grace');
    setMsg(null);
    try {
      const r = await cardLogin.saveSettings({
        grace: clear ? null : { endYear: Number(graceYear), until: graceUntil },
      });
      onChange(r);
      setMsg({
        ok: true,
        text: clear
          ? 'Prolongation provisoire supprimée.'
          : `Cartes valables jusqu'à ${graceYear} acceptées jusqu'au ${new Date(graceUntil).toLocaleDateString('fr-FR')}.`,
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Enregistrement impossible.' });
    } finally {
      setBusy(null);
    }
  };

  const label = 'text-[10px] uppercase font-black tracking-[2px] text-aaj-gray';
  const input = 'border border-aaj-border rounded px-3 py-2 text-sm';
  const btn =
    'px-4 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50 disabled:opacity-50 flex items-center gap-2';

  return (
    <div className="border-t border-aaj-border pt-6 space-y-6">
      <div>
        <h4 className="text-xs font-black uppercase tracking-widest text-aaj-dark">Renouvellement des cartes</h4>
        <p className="text-xs text-aaj-gray mt-1">
          Cartes enregistrées :{' '}
          {counts.length === 0
            ? 'aucune'
            : counts.map((c) => `${c.validity || 'non renseignée'} (${c.members})`).join(', ')}
          . Une carte dont la validité ne correspond pas à celle enregistrée pour le membre est
          refusée.
        </p>
      </div>

      <div className="space-y-2">
        <p className={label}>Nouvelles cartes émises</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Validité</span>
          <input className={`${input} w-32`} value={validity} onChange={(e) => setValidity(e.target.value.trim())} />
          <span>pour</span>
          <select className={input} value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="all">tous les membres actifs</option>
            {counts.map((c) => (
              <option key={c.validity || 'none'} value={c.validity || 'none'}>
                les membres {c.validity ? `en ${c.validity}` : 'sans validité enregistrée'}
              </option>
            ))}
          </select>
          <button type="button" className={btn} disabled={busy !== null} onClick={renew}>
            {busy === 'renew' && <Loader2 size={12} className="animate-spin" />}
            Enregistrer ({affected})
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <p className={label}>Prolongation provisoire</p>
        <p className="text-xs text-aaj-gray">
          Pendant la distribution des nouvelles cartes : les cartes valables jusqu&apos;à l&apos;année
          choisie restent acceptées (même expirées ou remplacées) jusqu&apos;à la date choisie.
        </p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Cartes valables jusqu&apos;à</span>
          <input
            className={`${input} w-24`}
            inputMode="numeric"
            value={graceYear}
            onChange={(e) => setGraceYear(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
          <span>acceptées jusqu&apos;au</span>
          <input type="date" className={input} value={graceUntil} onChange={(e) => setGraceUntil(e.target.value)} />
          <button type="button" className={btn} disabled={busy !== null} onClick={() => saveGrace(false)}>
            {busy === 'grace' && <Loader2 size={12} className="animate-spin" />}
            Enregistrer
          </button>
          {s.grace.endYear && (
            <button type="button" className={`${btn} text-aaj-error`} disabled={busy !== null} onClick={() => saveGrace(true)}>
              Supprimer
            </button>
          )}
        </div>
        {s.grace.endYear && s.grace.until && (
          <p className={`text-xs font-bold ${s.grace.active ? 'text-emerald-700' : 'text-aaj-gray'}`}>
            {s.grace.active ? 'En cours' : 'Terminée'} : cartes {s.grace.endYear} acceptées jusqu&apos;au{' '}
            {new Date(s.grace.until).toLocaleDateString('fr-FR')}.
          </p>
        )}
      </div>

      {msg && <p className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-aaj-error'}`}>{msg.text}</p>}
    </div>
  );
}
