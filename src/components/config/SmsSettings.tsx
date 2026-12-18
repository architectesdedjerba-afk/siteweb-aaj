/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Réglages de la passerelle SMS (super-admin) : n'importe quel prestataire
 * offrant une API HTTP (URL + paramètres), jeton chiffré, SMS de test.
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, MessageSquareText, Send, XCircle } from 'lucide-react';
import { http } from '../../lib/api';

interface Settings {
  enabled: boolean;
  url: string;
  method: 'GET' | 'POST';
  format: 'form' | 'json';
  params: string;
  headerName: string;
  hasToken: boolean;
  sender: string;
  success: string;
  events: { cotisation: boolean; election: boolean; event: boolean };
  stats: { sent: number; failed: number; pending: number };
}

const input = 'w-full border border-aaj-border rounded px-3 py-2.5 text-sm bg-white';
const label = 'block text-[10px] uppercase font-black tracking-[2px] text-aaj-gray mb-1';
const btn =
  'inline-flex items-center gap-2 px-4 py-3 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';

export function SmsSettings() {
  const [s, setS] = useState<Settings | null>(null);
  const [token, setToken] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    http<Settings>('/sms/settings')
      .then(setS)
      .catch((e) => setMsg({ ok: false, text: e?.message || 'Chargement impossible.' }));
  }, []);

  const save = async (extra: Record<string, unknown> = {}) => {
    if (!s) return;
    setBusy('save');
    setMsg(null);
    try {
      const r = await http<Settings>('/sms/settings', {
        method: 'POST',
        body: JSON.stringify({ ...s, ...(token.trim() ? { token } : {}), ...extra }),
      });
      setS(r);
      setToken('');
      setMsg({ ok: true, text: 'Réglages enregistrés.' });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Enregistrement impossible.' });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    setMsg(null);
    try {
      const r = await http<{ ok: boolean; message: string }>('/sms/test', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setMsg({ ok: r.ok, text: r.message });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Test impossible.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="border border-aaj-border rounded overflow-hidden">
      <div className="p-5 bg-slate-50 border-b border-aaj-border">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark flex items-center gap-2">
          <MessageSquareText size={16} /> SMS
        </h3>
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
          Rappels de cotisation, jour du vote, confirmations d&apos;inscription
        </p>
      </div>
      {!s ? (
        <div className="p-5 text-sm text-aaj-gray">
          {msg ? msg.text : <Loader2 className="animate-spin" />}
        </div>
      ) : (
        <div className="p-5 space-y-5">
          <p className="text-xs text-aaj-gray">
            Renseignez l&apos;API HTTP de votre prestataire SMS. Dans les paramètres, utilisez{' '}
            <code>{'{to}'}</code> (numéro 216XXXXXXXX), <code>{'{message}'}</code>,{' '}
            <code>{'{sender}'}</code> et, si la clé se passe en paramètre, <code>{'{token}'}</code>.
            30 derniers jours : {s.stats.sent} envoyé(s), {s.stats.failed} échec(s),{' '}
            {s.stats.pending} en attente.
          </p>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className={label} htmlFor="sms-url">
                URL de l&apos;API (https)
              </label>
              <input
                id="sms-url"
                className={input}
                value={s.url}
                onChange={(e) => setS({ ...s, url: e.target.value })}
                placeholder="https://api.prestataire.tn/sms/send"
              />
            </div>
            <div>
              <label className={label} htmlFor="sms-method">
                Méthode
              </label>
              <select
                id="sms-method"
                className={input}
                value={s.method}
                onChange={(e) => setS({ ...s, method: e.target.value as Settings['method'] })}
              >
                <option>POST</option>
                <option>GET</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="sms-format">
                Format du corps (POST)
              </label>
              <select
                id="sms-format"
                className={input}
                value={s.format}
                onChange={(e) => setS({ ...s, format: e.target.value as Settings['format'] })}
              >
                <option value="form">Formulaire (x-www-form-urlencoded)</option>
                <option value="json">JSON</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className={label} htmlFor="sms-params">
                Paramètres (JSON)
              </label>
              <textarea
                id="sms-params"
                rows={3}
                className={`${input} font-mono`}
                value={s.params}
                onChange={(e) => setS({ ...s, params: e.target.value })}
              />
            </div>
            <div>
              <label className={label} htmlFor="sms-hname">
                En-tête d&apos;authentification (facultatif)
              </label>
              <input
                id="sms-hname"
                className={input}
                value={s.headerName}
                onChange={(e) => setS({ ...s, headerName: e.target.value })}
                placeholder="Authorization ou X-Api-Key"
              />
            </div>
            <div>
              <label className={label} htmlFor="sms-token">
                {s.hasToken ? 'Remplacer la clé / le jeton' : 'Clé / jeton'}
              </label>
              <input
                id="sms-token"
                type="password"
                autoComplete="new-password"
                className={input}
                value={token}
                placeholder={s.hasToken ? '•••••• (enregistré)' : ''}
                onChange={(e) => setToken(e.target.value)}
              />
            </div>
            <div>
              <label className={label} htmlFor="sms-sender">
                Expéditeur (11 caractères max.)
              </label>
              <input
                id="sms-sender"
                maxLength={11}
                className={input}
                value={s.sender}
                onChange={(e) => setS({ ...s, sender: e.target.value })}
              />
            </div>
            <div>
              <label className={label} htmlFor="sms-success">
                Texte de succès attendu (facultatif)
              </label>
              <input
                id="sms-success"
                className={input}
                value={s.success}
                onChange={(e) => setS({ ...s, success: e.target.value })}
                placeholder='ex. "status":"ok"'
              />
            </div>
          </div>
          <fieldset className="space-y-2">
            <legend className={label}>Envoyer un SMS pour</legend>
            {(
              [
                ['cotisation', 'Les rappels de cotisation (décembre, période de grâce, relances)'],
                ['election', "L'ouverture du vote et le dernier jour pour voter"],
                ['event', "La confirmation d'inscription aux évènements"],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={!!s.events[k]}
                  onChange={(e) => setS({ ...s, events: { ...s.events, [k]: e.target.checked } })}
                />
                {l}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2 text-sm font-bold">
            <input
              type="checkbox"
              checked={s.enabled}
              onChange={(e) => setS({ ...s, enabled: e.target.checked })}
            />
            SMS activés
          </label>
          <div className="flex flex-wrap gap-3 items-end">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void save()}
              className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
            >
              {busy === 'save' && <Loader2 size={14} className="animate-spin" />} Enregistrer
            </button>
            <div className="flex gap-2 items-end">
              <div>
                <label className={label} htmlFor="sms-test">
                  Numéro de test
                </label>
                <input
                  id="sms-test"
                  className={input}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="22 123 456"
                />
              </div>
              <button
                type="button"
                disabled={busy !== null || !phone.trim() || !s.url}
                onClick={() => void test()}
                className={`${btn} border border-aaj-border`}
              >
                {busy === 'test' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}{' '}
                Envoyer un test
              </button>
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
              <span className="break-all">{msg.text}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
