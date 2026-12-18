/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Payer ma cotisation par carte » (ClicToPay) : bouton qui redirige vers la
 * page de paiement sécurisée, et message au retour (?payment=ok|failed|…).
 * N'affiche rien si le paiement en ligne n'est pas activé.
 */
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  Heart,
  Loader2,
  Lock,
  XCircle,
} from 'lucide-react';
import {
  downloadDonationReceipt,
  fmtTnd,
  paymentsApi,
  type PaymentOptions,
} from '../../lib/payments';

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

const DON_MESSAGES: Record<string, string> = {
  ok: 'Merci pour votre don ! Votre reçu de don vous a été envoyé par e-mail.',
};
const DON_PRESETS = [20, 50, 100, 200];

export function OnlinePaymentBox({
  className = '',
  donation = false,
  donorName = '',
}: {
  className?: string;
  /** Afficher « Faire un don » (Mon profil). */
  donation?: boolean;
  donorName?: string;
}) {
  const [donAmount, setDonAmount] = useState('50');
  const [donError, setDonError] = useState('');
  const [retKind] = useState(() => new URLSearchParams(window.location.search).get('kind'));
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
      url.searchParams.delete('kind');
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

  const give = async () => {
    setDonError('');
    const n = Number(donAmount.replace(',', '.'));
    if (!Number.isFinite(n) || n < 5) return setDonError('Montant minimum : 5 DT.');
    setBusy(-1);
    try {
      const r = await paymentsApi.donate(n);
      window.location.assign(r.formUrl);
    } catch (e: any) {
      setDonError(e?.message || 'Paiement indisponible pour le moment.');
      setBusy(null);
    }
  };

  const baseMsg = ret ? RETURN_MESSAGES[ret] || RETURN_MESSAGES.unknown : null;
  const msg =
    baseMsg && retKind === 'don' && ret && DON_MESSAGES[ret]
      ? { ...baseMsg, text: DON_MESSAGES[ret] }
      : baseMsg;
  const myDons = (opt?.items || []).filter((p) => p.kind === 'don' && p.status === 'paid' && p.receiptNo);
  if (!opt?.enabled && !msg && myDons.length === 0) return null;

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
      {donation && opt?.enabled && (
        <div className="border border-aaj-border rounded p-4 space-y-3">
          <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray flex items-center gap-1.5">
            <Heart size={13} /> Faire un don à l&apos;association
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {DON_PRESETS.map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={donAmount === String(v)}
                onClick={() => setDonAmount(String(v))}
                className={`px-3 py-2 rounded border text-xs font-black ${
                  donAmount === String(v)
                    ? 'bg-aaj-dark text-white border-aaj-dark'
                    : 'border-aaj-border text-aaj-dark hover:border-aaj-royal'
                }`}
              >
                {v} DT
              </button>
            ))}
            <label className="flex items-center gap-1 text-xs font-bold text-aaj-gray">
              Autre :
              <input
                inputMode="decimal"
                value={donAmount}
                onChange={(e) => setDonAmount(e.target.value)}
                aria-label="Montant du don en dinars"
                className="w-24 px-2 py-2 border border-aaj-border rounded text-sm font-bold"
              />
              DT
            </label>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void give()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-royal text-white text-xs font-black uppercase tracking-widest hover:bg-aaj-dark disabled:opacity-60"
            >
              {busy === -1 ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
              Donner par carte
            </button>
          </div>
          {donError && <p className="text-xs font-bold text-red-700">{donError}</p>}
        </div>
      )}
      {donation && myDons.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
            Mes dons en ligne
          </p>
          {myDons.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 text-xs font-bold">
              <span>
                {new Date(d.paidAt || d.createdAt).toLocaleDateString('fr-FR')} — {fmtTnd(d.amount)} —
                reçu {d.receiptNo}
              </span>
              <button
                type="button"
                onClick={() => void downloadDonationReceipt(d, donorName)}
                className="inline-flex items-center gap-1 text-aaj-royal hover:underline"
              >
                <Download size={12} /> PDF
              </button>
            </div>
          ))}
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
