/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Super-admin : campagne d'accès par mot de passe (connexion classique
 * temporaire). Réinitialise les accès de tous les comptes actifs (sauf
 * super-admin) et envoie à chacun un mot de passe temporaire. Cotisation à
 * jour : accès normal (jusqu'au 31 mars suivant) ; sinon : essai d'un mois à
 * partir de la première connexion, rappels J-7 / J-1, puis suspension.
 *
 * Le retour à la connexion par QR se fait avec l'interrupteur « Connexion par
 * carte » (bloc juste au-dessus).
 */

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Mail, RefreshCw, Send, XCircle } from 'lucide-react';
import { http } from '../../lib/api';

interface Preview {
  counts: { total: number; paid: number; trial: number; exempt: number; noEmail: number };
  noEmail: Array<{ uid: string; name: string; mobile: string; kind: string }>;
  cardLoginBlocks: boolean;
  trialDays: number;
  lastCampaign: {
    id: string;
    done: number;
    queued: number;
    remaining: number;
    startedAt: string | null;
    endedAt: string | null;
  } | null;
  queue: QueueStatus;
}

interface QueueStatus {
  pending: number;
  sent: number;
  failed: number;
  lastError: string | null;
}

interface BatchResult {
  campaign: string;
  processed: { paid: number; trial: number; exempt: number };
  remaining: number;
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });
const CONFIRM_WORD = 'REINITIALISER';

const KIND_LABEL: Record<string, string> = {
  paid: 'À jour',
  trial: 'Essai',
  exempt: 'Admin / bureau / partenaire',
};

export function AccessCampaignPanel() {
  const [p, setP] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(() => {
    http<Preview>('/auth/access-campaign')
      .then(setP)
      .catch((e) => setMsg({ ok: false, text: e?.message || 'Chargement impossible.' }));
  }, []);
  useEffect(load, [load]);

  /** Expédie la file d'attente par lots jusqu'à ce qu'elle soit vide. */
  const flushQueue = async () => {
    setBusy('flush');
    setMsg(null);
    let sent = 0;
    let capped = false;
    try {
      for (let guard = 0; guard < 40; guard++) {
        const r = await http<{ sent: number; failed: number; queue: QueueStatus }>(
          '/auth/access-campaign/flush',
          post({})
        );
        sent += r.sent;
        setP((prev) => (prev ? { ...prev, queue: r.queue } : prev));
        if (r.queue.pending === 0) break;
        if (r.sent === 0) {
          // Rien d'envoyé sans échec : plafond horaire atteint.
          capped = r.failed === 0;
          break;
        }
      }
      setMsg({
        ok: true,
        text: capped
          ? `${sent} e-mail(s) envoyé(s). Plafond d'envoi horaire atteint : la suite partira automatiquement dans l'heure.`
          : `${sent} e-mail(s) envoyé(s) pendant cette opération.`,
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Envoi impossible.' });
    } finally {
      setBusy(null);
    }
  };

  const retryFailed = async () => {
    setBusy('retry');
    setMsg(null);
    try {
      const r = await http<{ retried: number; queue: QueueStatus }>(
        '/auth/access-campaign/retry',
        post({})
      );
      setP((prev) => (prev ? { ...prev, queue: r.queue } : prev));
      setBusy(null);
      if (r.retried > 0) await flushQueue();
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Relance impossible.' });
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy('test');
    setMsg(null);
    try {
      const r = await http<{ ok: boolean; sent: number; to: string }>(
        '/auth/access-campaign/test',
        post({})
      );
      setMsg({
        ok: r.ok,
        text: r.ok
          ? `Deux e-mails d'exemple (à jour / essai) envoyés à ${r.to}.`
          : `Envoi incomplet (${r.sent}/2) : vérifiez la configuration SMTP.`,
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || 'Envoi impossible.' });
    } finally {
      setBusy(null);
    }
  };

  /** Lance (campaign vide) ou reprend une campagne, lot par lot, jusqu'au bout. */
  const run = async (campaign: string) => {
    if (!p) return;
    setBusy('run');
    setMsg(null);
    const total = p.counts.total - p.counts.noEmail;
    let id = campaign;
    let done = campaign ? (p.lastCampaign?.done ?? 0) : 0;
    setProgress({ done, total });
    try {
      for (let guard = 0; guard < 500; guard++) {
        const r = await http<BatchResult>(
          '/auth/access-campaign/run',
          post({ campaign: id, confirm: CONFIRM_WORD })
        );
        id = r.campaign;
        done += r.processed.paid + r.processed.trial + r.processed.exempt;
        setProgress({ done, total: Math.max(total, done + r.remaining) });
        if (r.remaining === 0) break;
      }
      setMsg({
        ok: true,
        text: `Terminé : ${done} compte(s) réinitialisé(s). Les e-mails partent par petits lots dans les minutes qui suivent.`,
      });
      setConfirm('');
    } catch (e: any) {
      setMsg({
        ok: false,
        text: `${e?.message || 'Erreur.'} — ${done} compte(s) déjà traité(s). Vous pouvez reprendre la campagne.`,
      });
    } finally {
      setBusy(null);
      load();
    }
  };

  const label = 'text-[10px] uppercase font-black tracking-[2px] text-aaj-gray';
  const btn =
    'inline-flex items-center gap-2 px-4 py-3 rounded text-[10px] font-black uppercase tracking-[2px] disabled:opacity-50';
  const resumable = p?.lastCampaign && p.lastCampaign.remaining > 0 ? p.lastCampaign : null;

  return (
    <section className="border border-aaj-border rounded overflow-hidden">
      <div className="p-5 bg-slate-50 border-b border-aaj-border">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
          Connexion par mot de passe — campagne d&apos;accès
        </h3>
        <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
          Réinitialiser les accès et envoyer un mot de passe temporaire à chaque adhérent
        </p>
      </div>

      {!p ? (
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
        <div className="p-5 space-y-6 text-sm text-aaj-dark">
          <ul className="list-disc pl-5 space-y-1 text-xs text-aaj-gray leading-relaxed">
            <li>
              Tous les comptes actifs, sauf super-admin : nouveau mot de passe temporaire (à changer
              à la première connexion), déconnexion des PC et téléphones.
            </li>
            <li>
              Cotisation à jour : accès normal jusqu&apos;au 31 mars de l&apos;année suivante.
            </li>
            <li>
              Cotisation non réglée : essai de {p.trialDays} jours à partir de la première
              connexion, rappels à J-7 et J-1, puis accès suspendu jusqu&apos;au paiement.
            </li>
            <li>
              Retour au QR : réactivez « Connexion par carte » (obligatoire) dans le bloc ci-dessus.
            </li>
          </ul>

          {p.cardLoginBlocks && (
            <p className="flex items-start gap-2 p-3 rounded border border-amber-200 bg-amber-50 text-amber-800 text-xs font-bold">
              <AlertTriangle size={16} className="shrink-0" />
              La connexion par carte est encore obligatoire. Désactivez-la (bloc ci-dessus) avant de
              lancer la campagne, sinon les mots de passe seront refusés.
              <button type="button" onClick={load} className="ml-auto underline shrink-0">
                Actualiser
              </button>
            </p>
          )}

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              ['Comptes', p.counts.total],
              ['À jour', p.counts.paid],
              ['Essai 1 mois', p.counts.trial],
              ['Admins / bureau', p.counts.exempt],
              ['Sans e-mail', p.counts.noEmail],
            ].map(([k, v]) => (
              <div key={k as string} className="border border-aaj-border rounded p-3">
                <div className={label}>{k}</div>
                <div className="text-xl font-black">{v}</div>
              </div>
            ))}
          </div>

          {p.noEmail.length > 0 && (
            <details className="border border-aaj-border rounded">
              <summary className="cursor-pointer p-3 text-xs font-black uppercase tracking-widest">
                {p.noEmail.length} compte(s) sans e-mail — à traiter manuellement
              </summary>
              <div className="max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <tbody>
                    {p.noEmail.map((u) => (
                      <tr key={u.uid} className="border-t border-aaj-border">
                        <td className="p-2 font-bold">{u.name}</td>
                        <td className="p-2">{u.mobile || '—'}</td>
                        <td className="p-2 text-aaj-gray">{KIND_LABEL[u.kind] ?? u.kind}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="p-3 text-[11px] text-aaj-gray border-t border-aaj-border">
                Ces comptes ne sont pas modifiés. Ajoutez leur e-mail dans la fiche du membre puis
                relancez la campagne : seuls les comptes pas encore traités seront concernés.
              </p>
            </details>
          )}

          {p.lastCampaign && (
            <p className="text-xs text-aaj-gray">
              Dernière campagne : {p.lastCampaign.done} compte(s) traité(s)
              {p.lastCampaign.endedAt &&
                ` (le ${new Date(p.lastCampaign.endedAt).toLocaleString('fr-FR')})`}
              {p.lastCampaign.remaining > 0 && ` — ${p.lastCampaign.remaining} restant(s)`}.
            </p>
          )}

          {p.queue.pending + p.queue.sent + p.queue.failed > 0 && (
            <div className="border border-aaj-border rounded p-4 space-y-3">
              <div className={label}>E-mails de la campagne</div>
              <p className="text-sm">
                <strong className="text-emerald-700">{p.queue.sent} envoyé(s)</strong>
                {' · '}
                <strong className="text-aaj-royal">{p.queue.pending} en attente</strong>
                {' · '}
                <strong className={p.queue.failed ? 'text-red-700' : ''}>
                  {p.queue.failed} en échec
                </strong>
              </p>
              {p.queue.lastError && (
                <p className="text-xs text-red-700">Dernière erreur : {p.queue.lastError}</p>
              )}
              <div className="flex flex-wrap gap-3">
                {p.queue.pending > 0 && (
                  <button
                    type="button"
                    onClick={flushQueue}
                    disabled={busy !== null}
                    className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
                  >
                    {busy === 'flush' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Send size={14} />
                    )}
                    Envoyer maintenant
                  </button>
                )}
                {p.queue.failed > 0 && (
                  <button
                    type="button"
                    onClick={retryFailed}
                    disabled={busy !== null}
                    className={`${btn} border border-red-300 text-red-700`}
                  >
                    <RefreshCw size={14} /> Relancer les échecs
                  </button>
                )}
                <button
                  type="button"
                  onClick={load}
                  disabled={busy !== null}
                  className={`${btn} border border-aaj-border`}
                >
                  <RefreshCw size={14} /> Actualiser
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={sendTest}
              disabled={busy !== null}
              className={`${btn} border border-aaj-border hover:border-aaj-royal`}
            >
              {busy === 'test' ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Mail size={14} />
              )}
              M&apos;envoyer un e-mail test
            </button>
            {resumable && (
              <button
                type="button"
                onClick={() => run(resumable.id)}
                disabled={busy !== null || p.cardLoginBlocks}
                className={`${btn} border border-aaj-royal text-aaj-royal`}
              >
                <RefreshCw size={14} /> Reprendre ({resumable.remaining} restant(s))
              </button>
            )}
          </div>

          <div className="space-y-2 border-t border-aaj-border pt-5">
            <label className={label} htmlFor="campaign-confirm">
              Pour lancer, tapez {CONFIRM_WORD}
            </label>
            <div className="flex flex-col md:flex-row gap-3">
              <input
                id="campaign-confirm"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="off"
                className="w-full border border-aaj-border rounded px-4 py-3 text-sm bg-white"
              />
              <button
                type="button"
                disabled={confirm.trim() !== CONFIRM_WORD || busy !== null || p.cardLoginBlocks}
                onClick={() => run('')}
                className={`${btn} bg-red-600 text-white hover:bg-red-700 shrink-0`}
              >
                {busy === 'run' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                Réinitialiser et envoyer
              </button>
            </div>
            <p className="text-xs text-aaj-gray">
              Une nouvelle campagne renvoie un nouveau mot de passe à tous les comptes. Pour
              compléter une campagne interrompue, utilisez « Reprendre ».
            </p>
          </div>

          {progress && busy === 'run' && (
            <div>
              <div className="h-2 bg-slate-100 rounded overflow-hidden">
                <div
                  className="h-full bg-aaj-royal transition-all"
                  style={{
                    width: `${progress.total ? (100 * progress.done) / progress.total : 0}%`,
                  }}
                />
              </div>
              <p className="text-xs text-aaj-gray mt-1">
                {progress.done} / {progress.total}
              </p>
            </div>
          )}

          {msg && (
            <p
              className={`flex items-start gap-2 text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}
            >
              {msg.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />} {msg.text}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
