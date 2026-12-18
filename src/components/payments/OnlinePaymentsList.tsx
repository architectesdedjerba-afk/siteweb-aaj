/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Transactions de paiement en ligne (trésorier / gestion des adhésions).
 */
import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import {
  fmtTnd,
  paymentsApi,
  PAYMENT_KIND_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONES,
  type OnlinePayment,
} from '../../lib/payments';

export function OnlinePaymentsList({ title = 'Transactions en ligne' }: { title?: string }) {
  const [items, setItems] = useState<OnlinePayment[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  const load = () =>
    paymentsApi
      .adminList()
      .then((r) => setItems(r.items))
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
  useEffect(() => {
    void load();
  }, []);

  const check = async (id: number) => {
    setBusy(id);
    try {
      const r = await paymentsApi.adminCheck(id);
      setItems((list) => (list || []).map((p) => (p.id === id ? { ...p, ...r.item } : p)));
    } catch (e: any) {
      alert(e?.message || 'Vérification impossible.');
    } finally {
      setBusy(null);
    }
  };

  const paid = (items || []).filter((p) => p.status === 'paid' && p.mode === 'prod');
  const total = paid.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">{title}</p>
        {items && items.length > 0 && (
          <p className="text-xs font-bold text-aaj-dark">
            {paid.length} paiement(s) en production — {fmtTnd(total)}
          </p>
        )}
      </div>
      {err && <p className="text-sm text-red-700 font-bold">{err}</p>}
      {!items && !err && (
        <p className="text-sm text-aaj-gray flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Chargement…
        </p>
      )}
      {items && items.length === 0 && (
        <p className="text-sm text-aaj-gray">Aucune transaction pour le moment.</p>
      )}
      {items && items.length > 0 && (
        <div className="overflow-x-auto border border-aaj-border rounded">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-widest text-aaj-gray">
              <tr>
                <th className="text-left p-2">Date</th>
                <th className="text-left p-2">Adhérent</th>
                <th className="text-left p-2">Objet</th>
                <th className="text-right p-2">Montant</th>
                <th className="text-left p-2">Statut</th>
                <th className="text-left p-2">Détail</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t border-aaj-border align-top">
                  <td className="p-2 whitespace-nowrap">
                    {new Date(p.createdAt).toLocaleString('fr-FR')}
                  </td>
                  <td className="p-2 font-bold">{p.memberName || p.uid}</td>
                  <td className="p-2">
                    {PAYMENT_KIND_LABELS[p.kind || 'cotisation']}{' '}
                    {p.kind === 'event' ? '' : p.year}
                  </td>
                  <td className="p-2 text-right whitespace-nowrap">{fmtTnd(p.amount)}</td>
                  <td className="p-2">
                    <span
                      className={`px-2 py-0.5 rounded font-black text-[10px] uppercase ${PAYMENT_STATUS_TONES[p.status]}`}
                    >
                      {PAYMENT_STATUS_LABELS[p.status] || p.status}
                    </span>
                    {p.mode === 'test' && (
                      <span className="ml-1 text-[10px] font-black text-amber-700">TEST</span>
                    )}
                  </td>
                  <td className="p-2 text-aaj-gray">
                    {[
                      p.receiptNo && `Reçu ${p.receiptNo}`,
                      p.pan,
                      p.approvalCode && `autor. ${p.approvalCode}`,
                      p.message,
                      p.orderNumber,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </td>
                  <td className="p-2">
                    {['pending', 'created', 'mismatch', 'expired'].includes(p.status) && (
                      <button
                        type="button"
                        title="Re-vérifier auprès de ClicToPay"
                        aria-label="Re-vérifier auprès de ClicToPay"
                        disabled={busy !== null}
                        onClick={() => void check(p.id)}
                        className="p-1.5 rounded border border-aaj-border hover:border-aaj-royal disabled:opacity-50"
                      >
                        {busy === p.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <RefreshCw size={12} />
                        )}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
