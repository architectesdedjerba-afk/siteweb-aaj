/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « J'ai payé ma cotisation » : l'adhérent déclare un paiement (virement,
 * chèque…) avec sa référence et une photo du reçu. Le trésorier le valide
 * dans « Gérer adhésions », ce qui marque la cotisation payée et envoie le
 * reçu. Utilisé dans Mon profil et sur l'écran « Cotisation requise ».
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, FileUp, Loader2, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import type { PaymentDeclaration as Declaration } from '../../lib/api';
import { PAYMENT_METHODS } from '../../lib/cotisationReceipt';
import { loadCotisationTarifs, tarifFor } from '../../lib/cotisationTarifs';
import { OnlinePaymentBox } from '../payments/OnlinePaymentBox';

const inputCls =
  'w-full px-3 py-2.5 border border-aaj-border rounded text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';

/** Paiement par carte (si activé) + déclaration d'un paiement déjà effectué. */
export function PaymentDeclarationBox(props: { userProfile: any; compact?: boolean }) {
  return (
    <>
      <OnlinePaymentBox
        className={props.compact ? '' : 'mt-4'}
        donation={!props.compact}
        donorName={
          props.userProfile?.displayName ||
          `${props.userProfile?.firstName || ''} ${props.userProfile?.lastName || ''}`.trim()
        }
      />
      <DeclarationForm {...props} />
    </>
  );
}

function DeclarationForm({
  userProfile,
  compact,
}: {
  userProfile: any;
  /** Sur l'écran de blocage : formulaire ouvert d'emblée, sans titre. */
  compact?: boolean;
}) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const paid = (y: number) => !!userProfile?.cotisations?.[String(y)]?.paid;
  // Années déclarables : l'année en cours si elle n'est pas payée ; en
  // décembre, l'année suivante aussi.
  const years = [currentYear, currentYear + 1].filter(
    (y) => !paid(y) && (y === currentYear || now.getMonth() === 11)
  );

  const [mine, setMine] = useState<Declaration[]>([]);
  const [open, setOpen] = useState(!!compact);
  const [year, setYear] = useState(String(years[0] ?? currentYear));
  const [method, setMethod] = useState('virement');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(now.toISOString().slice(0, 10));
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const reload = () =>
    api
      .myPaymentDeclarations()
      .then((r) => setMine(r.items))
      .catch(() => setMine([]));
  useEffect(() => {
    void reload();
    loadCotisationTarifs().then((t) => {
      const v = tarifFor(t, userProfile?.category);
      if (v) setAmount((a) => a || String(v));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pending = mine.filter((d) => d.status === 'pending');
  const lastRejected = mine.find((d) => d.status === 'rejected' && !paid(d.year));
  if (years.length === 0 && pending.length === 0) return null;

  const submit = async () => {
    setError('');
    const n = amount.trim() === '' ? undefined : Number(amount.replace(',', '.'));
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) return setError('Montant invalide.');
    if (method !== 'especes' && !reference.trim() && !file)
      return setError('Indiquez la référence du paiement ou joignez une photo du reçu.');
    setSending(true);
    try {
      let proofFileId: string | undefined;
      if (file) {
        const up = await api.uploadFile(file, 'payment_proofs', 'private');
        proofFileId = up.id;
      }
      await api.declarePayment({
        year: Number(year),
        method,
        amount: n,
        reference: reference.trim(),
        paidAt: date,
        proofFileId,
        note: note.trim(),
      });
      setDone(true);
      setOpen(false);
      await reload();
    } catch (e: any) {
      setError(e?.message || "L'envoi a échoué. Réessayez.");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={compact ? 'space-y-3' : 'mt-4 border border-aaj-border rounded p-4 space-y-3'}>
      {!compact && (
        <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
          Déclarer un paiement
        </p>
      )}
      {pending.map((d) => (
        <p
          key={d.id}
          className="flex items-start gap-2 text-xs font-bold text-aaj-royal bg-blue-50 border border-blue-100 rounded p-3"
        >
          <Clock size={14} className="flex-shrink-0 mt-0.5" />
          <span>
            Paiement {d.year} déclaré le {new Date(d.createdAt).toLocaleDateString('fr-FR')} (
            {PAYMENT_METHODS[d.method || ''] || d.method}
            {d.amount ? `, ${d.amount} DT` : ''}) — en attente de validation par le trésorier.
          </span>
        </p>
      ))}
      {done && pending.length === 0 && (
        <p className="flex items-center gap-2 text-xs font-bold text-green-700">
          <CheckCircle2 size={14} /> Déclaration envoyée.
        </p>
      )}
      {lastRejected && pending.length === 0 && (
        <p className="flex items-start gap-2 text-xs font-bold text-red-700 bg-red-50 border border-red-100 rounded p-3">
          <XCircle size={14} className="flex-shrink-0 mt-0.5" />
          <span>
            Votre paiement {lastRejected.year} n&apos;a pas pu être confirmé
            {lastRejected.reviewNote ? ` : ${lastRejected.reviewNote}` : '.'} Vous pouvez en
            déclarer un nouveau.
          </span>
        </p>
      )}
      {years.length > 0 && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal"
        >
          {pending.length ? 'Corriger ma déclaration' : "J'ai payé ma cotisation"}
        </button>
      )}
      {years.length > 0 && open && (
        <div className="space-y-3">
          <p className="text-xs text-aaj-gray font-bold">
            Vous avez réglé par virement, chèque ou en espèces ? Signalez-le ici : le trésorier
            vérifie puis valide, et vous recevez votre reçu par e-mail.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Cotisation</label>
              <select value={year} onChange={(e) => setYear(e.target.value)} className={inputCls}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Montant (DT)</label>
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Mode de paiement</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {Object.entries(PAYMENT_METHODS).filter(([k]) => k !== 'carte').map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMethod(k)}
                  className={`py-2 rounded border text-[10px] font-black uppercase tracking-widest ${
                    method === k
                      ? 'bg-aaj-dark text-white border-aaj-dark'
                      : 'bg-white text-aaj-gray border-aaj-border hover:border-aaj-royal'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Date du paiement</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls}>
                {method === 'cheque'
                  ? 'N° de chèque'
                  : method === 'virement'
                    ? 'Réf. du virement'
                    : 'Référence'}
              </label>
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          <div>
            <label className={labelCls}>Photo ou PDF du reçu (facultatif)</label>
            <label className="flex items-center gap-2 border border-dashed border-aaj-border rounded px-3 py-2.5 cursor-pointer hover:border-aaj-royal text-xs font-bold">
              <FileUp size={14} />
              <span className="truncate">{file ? file.name : 'Choisir un fichier'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
          <div>
            <label className={labelCls}>Message au trésorier (facultatif)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
          </div>
          {error && <p className="text-xs font-bold text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            {!compact && (
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-gray"
              >
                Annuler
              </button>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={sending}
              className="px-4 py-2.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50 flex items-center gap-2"
            >
              {sending && <Loader2 size={12} className="animate-spin" />}
              Envoyer la déclaration
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
