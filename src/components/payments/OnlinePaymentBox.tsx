/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Payer ma cotisation par carte » (ClicToPay) : bouton qui redirige vers la
 * page de paiement sécurisée, et message au retour (?payment=ok|failed|…).
 * N'affiche rien si le paiement en ligne n'est pas activé.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, Lock, XCircle } from 'lucide-react';
import { fmtTnd, paymentsApi, type PaymentOptions } from '../../lib/payments';

const RETURN_MESSAGES: Record<string, { tone: 'ok' | 'ko' | 'wait'; text: string }> = {
  ok: {
    tone: 'ok',
    text: 'Paiement accepté, merci ! Votre cotisation est enregistrée et votre reçu vous a été envoyé par e-mail.',
  },
  test: {
    tone: 'ok',
    text: 'Paiement TEST accepté : le circuit ClicToPay fonctionne. Aucune cotisation n’a été modifiée.',
  },
  failed: {
    tone: 'ko',
    text: "Le paiement n'a pas abouti (refusé ou annulé). Aucun montant n'a été débité. Vous pouvez réessayer.",
  },
  check: {
    tone: 'wait',
    text: 'Votre paiement a été reçu mais doit être vérifié par le trésorier. Vous serez notifié.',
  },
  pending: {
    tone: 'wait',
    text: 'Paiement en cours de confirmation par la banque. Cette page se mettra à jour dans quelques instants.',
  },
  unknown: { tone: 'wait', text: 'Retour de paiement non reconnu.' },
};

export function OnlinePaymentBox({ className = '' }: { className?: string }) {
  const [opt, setOpt] = useState<PaymentOptions | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [ret] = useState(() => new URLSearchParams(window.location.search).get('payment'));

  const load = () =>
    paymentsApi
      .options()
      .then((o) => {
        // Paiement confirmé entre-temps : le profil a changé, on recharge.
        if (o.profile) {
          const url = new URL(window.location.href);
          url.searchParams.set('payment', 'ok');
          window.location.replace(url.toString());
          return;
        }
        setOpt(o);
      })
      .catch(() => setOpt(null));

  useEffect(() => {
    void load();
    if (ret) {
      // Ne pas réafficher le message à chaque rechargement.
      const url = new URL(window.location.href);
      url.searchParams.delete('payment');
      url.searchParams.delete('order');
      window.history.replaceState(null, '', url.toString());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Paiement « en cours » : on re-vérifie quelques fois.
  const hasPending = !!opt?.items.some(
    (p) => p.status === 'pending' && Date.now() - new Date(p.createdAt).getTime() < 3600_000
  );
  useEffect(() => {
    if (!hasPending || ret !== 'pending') return;
    const t = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPending, ret]);

  const pay = async (year: number) => {
    setError('');
    setBusy(year);
    try {
      const r = await paymentsApi.payCotisation(year);
      window.location.assign(r.formUrl);
    } catch (e: any) {
      setError(e?.message || 'Paiement indisponible pour le moment.');
      setBusy(null);
    }
  };

  const msg = ret ? RETURN_MESSAGES[ret] || RETURN_MESSAGES.unknown : null;
  if (!opt?.enabled && !msg) return null;

  return (
    <div className={`space-y-3 ${className}`}>
      {msg && (
        <p
          role="status"
          className={`flex items-start gap-2 text-xs font-bold rounded p-3 border ${
            msg.tone === 'ok'
              ? 'text-green-800 bg-green-50 border-green-100'
              : msg.tone === 'ko'
                ? 'text-red-700 bg-red-50 border-red-100'
                : 'text-aaj-royal bg-blue-50 border-blue-100'
          }`}
        >
          {msg.tone === 'ok' ? (
            <CheckCircle2 size={14} className="flex-shrink-0 mt-0.5" />
          ) : msg.tone === 'ko' ? (
            <XCircle size={14} className="flex-shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle size={14} className="flex-shrink-0 mt-0.5" />
          )}
          <span>{msg.text}</span>
        </p>
      )}
      {opt?.enabled && opt.years.length > 0 && (
        <div className="border border-aaj-royal/30 bg-blue-50/40 rounded p-4 space-y-3">
          <p className="text-[10px] uppercase font-black tracking-widest text-aaj-royal flex items-center gap-1.5">
            <CreditCard size={13} /> Payer en ligne par carte bancaire
          </p>
          <div className="flex flex-wrap gap-2">
            {opt.years.map(({ year, amount }) => (
              <button
                key={year}
                type="button"
                disabled={busy !== null}
                onClick={() => void pay(year)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-royal text-white text-xs font-black uppercase tracking-widest hover:bg-aaj-dark disabled:opacity-60"
              >
                {busy === year ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Lock size={14} />
                )}
                Cotisation {year} — {fmtTnd(amount)}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-aaj-gray font-bold">
            Paiement sécurisé sur la page ClicToPay (cartes CIB, e-Dinar, Visa, Mastercard). La
            cotisation est enregistrée et le reçu envoyé automatiquement.
            {opt.test && (
              <span className="block text-amber-700 mt-1">
                Mode test (visible des seuls administrateurs) : utilisez une carte de test ClicToPay
                ; aucune cotisation ne sera modifiée.
              </span>
            )}
          </p>
          {error && <p className="text-xs font-bold text-red-700">{error}</p>}
        </div>
      )}
      {opt?.enabled && opt.noTarif && (
        <p className="text-[11px] text-aaj-gray font-bold">
          Paiement en ligne indisponible : le montant de votre cotisation n&apos;est pas défini.
          Contactez le trésorier.
        </p>
      )}
    </div>
  );
}
