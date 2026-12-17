/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Réglages du paiement en ligne (ClicToPay) — super-admin. Le mot de passe
 * marchand est stocké chiffré et n'est jamais renvoyé au navigateur.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, KeyRound, Loader2, PlugZap, XCircle } from 'lucide-react';
import { paymentsApi, type ClicToPaySettings as Settings } from '../../lib/payments';
import { OnlinePaymentsList } from './OnlinePaymentsList';

export function ClicToPaySettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    paymentsApi
      .settings()
      .then((r) => {
        setS(r);
        setUsername(r.username);
      })
      .catch((e) => setMsg({ ok: false, text: e?.message || 'Chargement impossible.' }));
  }, []);

  const save = async (
    patch: Parameters<typeof paymentsApi.saveSettings>[0],
    key: string,
    ok: string
  ) => {
    setBusy(key);
    setMsg(null);
    try {
      const r = await paymentsApi.saveSettings(patch);
      setS(r);
      setUsername(r.username);
      setMsg({ ok: true, text: ok });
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
      setMsg(await paymentsApi.testSettings().then((r) => ({ ok: r.ok, text: r.message })));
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
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark flex items-center gap-2">
          <CreditCard size={16} /> Paiement en ligne — ClicToPay
        </h3>
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
          Cotisation payée par carte, enregistrée et reçu envoyé automatiquement
        </p>
      </div>

      {!s ? (
        <div className="p-5 text-aaj-gray text-sm flex items-center gap-2">
          {msg ? (
            msg.text
          ) : (
            <>
              <Loader2 size={16} className="animate-spin" /> Chargement…
            </>
          )}
        </div>
      ) : (
        <div className="p-5 space-y-6">
          <div className="text-sm space-y-1">
            {s.enabled && s.ready ? (
              <p className="flex items-center gap-2 text-emerald-700 font-bold">
                <CheckCircle2 size={16} /> Activé —{' '}
                {s.mode === 'test'
                  ? 'environnement de TEST : bouton visible des seuls administrateurs, cotisations jamais modifiées'
                  : 'PRODUCTION'}
              </p>
            ) : (
              <p className="flex items-center gap-2 text-amber-700 font-bold">
                <XCircle size={16} />{' '}
                {s.ready
                  ? 'Désactivé : les adhérents ne voient pas le bouton de paiement.'
                  : 'Identifiants marchands à renseigner.'}
              </p>
            )}
            {s.source === 'config' && (
              <p className="text-xs text-aaj-gray">Mot de passe défini dans api/config.php.</p>
            )}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={label} htmlFor="ctp-user">
                Identifiant marchand (API)
              </label>
              <input
                id="ctp-user"
                autoComplete="off"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className={input}
              />
            </div>
            <div className="space-y-2">
              <label className={label} htmlFor="ctp-pass">
                {s.hasPassword ? 'Remplacer le mot de passe' : 'Mot de passe (API)'}
              </label>
              <input
                id="ctp-pass"
                type="password"
                autoComplete="new-password"
                value={password}
                placeholder={s.hasPassword ? '•••••••• (enregistré)' : ''}
                onChange={(e) => setPassword(e.target.value)}
                className={input}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy !== null || (!password.trim() && username === s.username)}
              onClick={async () => {
                const patch: { username: string; password?: string } = {
                  username: username.trim(),
                };
                if (password.trim()) patch.password = password;
                if (await save(patch, 'creds', 'Identifiants enregistrés (mot de passe chiffré).'))
                  setPassword('');
              }}
              className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
            >
              {busy === 'creds' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <KeyRound size={14} />
              )}
              Enregistrer
            </button>
            <button
              type="button"
              disabled={busy !== null || !s.ready}
              onClick={() => void test()}
              className={`${btn} border border-aaj-border text-aaj-dark hover:border-aaj-royal`}
            >
              {busy === 'test' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <PlugZap size={14} />
              )}
              Tester les identifiants
            </button>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className={label}>Environnement</span>
              <div className="flex gap-2">
                {(['test', 'prod'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={busy !== null}
                    aria-pressed={s.mode === m}
                    onClick={() => {
                      if (
                        m === 'prod' &&
                        !window.confirm(
                          'Passer en production ? Les cartes des adhérents seront réellement débitées.'
                        )
                      )
                        return;
                      void save(
                        { mode: m },
                        'mode',
                        m === 'prod' ? 'Production activée.' : 'Environnement de test activé.'
                      );
                    }}
                    className={`${btn} ${s.mode === m ? 'bg-aaj-royal text-white' : 'border border-aaj-border text-aaj-dark'}`}
                  >
                    {m === 'test' ? 'Test' : 'Production'}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <span className={label}>Proposer aux adhérents</span>
              <label className="flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={s.enabled}
                  disabled={busy !== null || (!s.ready && !s.enabled)}
                  onChange={(e) =>
                    void save(
                      { enabled: e.target.checked },
                      'enabled',
                      e.target.checked
                        ? 'Paiement en ligne activé.'
                        : 'Paiement en ligne désactivé.'
                    )
                  }
                />
                Afficher « Payer par carte » dans l&apos;espace adhérent
              </label>
            </div>
          </div>

          {msg && (
            <p
              className={`text-sm font-bold flex items-start gap-2 ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
            >
              {msg.ok ? (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              ) : (
                <XCircle size={16} className="shrink-0 mt-0.5" />
              )}
              {msg.text}
            </p>
          )}

          <p className="text-xs text-aaj-gray">
            Les identifiants (utilisateur « API » et mot de passe) sont fournis par ClicToPay / SMT
            à la signature du contrat marchand, d&apos;abord pour l&apos;environnement de test, puis
            pour la production. Adresse de retour à communiquer si elle est demandée :{' '}
            <code className="text-aaj-dark">{s.returnUrl}</code>. Le montant facturé est le tarif de
            la catégorie de l&apos;adhérent (Gérer adhésions → Tarifs).
          </p>

          <OnlinePaymentsList />
        </div>
      )}
    </section>
  );
}
