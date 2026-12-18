/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Panneaux et fenêtres complémentaires de « Gérer adhésions » :
 *   - PaymentModal   : enregistrement d'un paiement (montant, mode, référence…)
 *   - ImportModal    : import des paiements depuis un fichier Excel / CSV
 *   - YearHistory    : comparaison des cotisations d'une année à l'autre
 *   - DuplicatesPanel: comptes en double probables
 *   - AuditJournal   : journal « qui a fait quoi »
 */
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileUp,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../../lib/api';
import type { PaymentDeclaration } from '../../lib/api';
import { DEFAULT_TARIF_KEY, saveCotisationTarifs } from '../../lib/cotisationTarifs';
import type { CotisationTarifs } from '../../lib/cotisationTarifs';
import {
  downloadCotisationReceipt,
  downloadMembershipAttestation,
  PAYMENT_METHODS,
} from '../../lib/cotisationReceipt';

const RECEIVED_BY_KEY = 'aaj.adminMembers.receivedBy';

export interface PaymentInput {
  amount?: number;
  paidAt: string;
  method: string;
  reference: string;
  receivedBy: string;
  sendReceipt: boolean;
}

/** Entrée de cotisation « payée » à partir d'une saisie. */
export const buildPaidEntry = (prev: any, p: Omit<PaymentInput, 'sendReceipt'>) => {
  const entry: Record<string, any> = { ...(prev || {}), paid: true, paidAt: p.paidAt };
  const set = (k: string, v: unknown) => {
    if (v === undefined || v === '') delete entry[k];
    else entry[k] = v;
  };
  set('amount', p.amount);
  set('method', p.method);
  set('reference', p.reference.trim());
  set('receivedBy', p.receivedBy.trim());
  return entry;
};

const inputCls =
  'w-full px-3 py-2.5 border border-aaj-border rounded text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-aaj-dark/70" onClick={onClose} />
      <div
        className={`relative bg-white w-full ${wide ? 'max-w-5xl' : 'max-w-md'} max-h-[92vh] overflow-y-auto rounded shadow-2xl`}
      >
        <div className="sticky top-0 bg-white flex items-center justify-between px-5 py-4 border-b border-aaj-border">
          <h3 className="text-sm font-black uppercase tracking-widest">{title}</h3>
          <button
            onClick={onClose}
            className="p-1 text-aaj-gray hover:text-aaj-dark"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/* ================================================================ Paiement */

export function PaymentModal({
  title,
  suggestedAmount,
  defaultReceivedBy,
  initial,
  onCancel,
  onConfirm,
}: {
  title: string;
  suggestedAmount?: number;
  defaultReceivedBy?: string;
  /** Correction d'un paiement déjà saisi : valeurs actuelles. */
  initial?: any;
  onCancel: () => void;
  onConfirm: (p: PaymentInput) => void;
}) {
  const initAmount = initial?.amount ?? suggestedAmount;
  const [amount, setAmount] = useState(initAmount !== undefined ? String(initAmount) : '');
  const [date, setDate] = useState(() => {
    const d = initial?.paidAt ? new Date(initial.paidAt) : new Date();
    return (Number.isNaN(d.getTime()) ? new Date() : d).toISOString().slice(0, 10);
  });
  const [method, setMethod] = useState(initial?.method || 'especes');
  const [reference, setReference] = useState(initial?.reference || '');
  const [receivedBy, setReceivedBy] = useState(
    () => initial?.receivedBy ?? (localStorage.getItem(RECEIVED_BY_KEY) || defaultReceivedBy || '')
  );
  const [sendReceipt, setSendReceipt] = useState(!initial);
  const [error, setError] = useState('');

  const submit = () => {
    const cleaned = amount.trim().replace(',', '.');
    const n = cleaned === '' ? undefined : Number(cleaned);
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) {
      setError('Montant invalide.');
      return;
    }
    const d = new Date(`${date}T12:00:00`);
    if (Number.isNaN(d.getTime())) {
      setError('Date invalide.');
      return;
    }
    try {
      localStorage.setItem(RECEIVED_BY_KEY, receivedBy.trim());
    } catch {
      /* ignore */
    }
    onConfirm({ amount: n, paidAt: d.toISOString(), method, reference, receivedBy, sendReceipt });
  };

  return (
    <Modal title={title} onClose={onCancel}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Montant (DT)</label>
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              placeholder="ex. 150"
              className={inputCls}
              autoFocus
            />
          </div>
          <div>
            <label className={labelCls}>Date du paiement</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>
        <div>
          <label className={labelCls}>Mode de paiement</label>
          <div className="grid grid-cols-4 gap-2">
            {Object.entries(PAYMENT_METHODS).map(([k, label]) => (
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
        <div>
          <label className={labelCls}>
            Référence{' '}
            {method === 'cheque'
              ? '(n° de chèque)'
              : method === 'virement'
                ? '(réf. du virement)'
                : '(facultatif)'}
          </label>
          <input
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label className={labelCls}>Reçu par (trésorier)</label>
          <input
            value={receivedBy}
            onChange={(e) => setReceivedBy(e.target.value)}
            placeholder="Nom du trésorier"
            className={inputCls}
          />
        </div>
        <label className="flex items-center gap-2 text-xs font-bold">
          <input
            type="checkbox"
            checked={sendReceipt}
            onChange={(e) => setSendReceipt(e.target.checked)}
            className="w-4 h-4 accent-aaj-royal"
          />
          Envoyer le reçu par e-mail à l&apos;adhérent
        </label>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-gray"
          >
            Annuler
          </button>
          <button
            onClick={submit}
            className="px-4 py-2.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700"
          >
            {initial ? 'Enregistrer la correction' : 'Enregistrer le paiement'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ================================================================== Import */

const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9@.]+/g, ' ')
    .trim();
const nameKey = (s: unknown) => norm(s).split(' ').filter(Boolean).sort().join(' ');
const digits = (s: unknown) => String(s ?? '').replace(/\D+/g, '');

type ColKey =
  | 'email'
  | 'matricule'
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'amount'
  | 'date'
  | 'method'
  | 'reference'
  | 'paid';

const guessColumn = (header: string, year: string): ColKey | null => {
  const h = norm(header);
  if (!h) return null;
  if (/mail/.test(h)) return 'email';
  if (/matricule|licen|inscription|n ordre|numero oaat/.test(h)) return 'matricule';
  if (/nom et prenom|nom prenom|prenom et nom|prenom nom|nom complet/.test(h)) return 'name';
  if (/prenom/.test(h)) return 'firstName';
  if (/montant|somme|tnd|\bdt\b/.test(h)) return 'amount';
  if (/date/.test(h)) return 'date';
  if (/mode|moyen|paiement par/.test(h)) return 'method';
  if (/ref|cheque n|n cheque/.test(h)) return 'reference';
  if (/paye|statut|etat|regle/.test(h) || h === `cotisation ${year}` || h === year) return 'paid';
  if (/^nom$|nom et prenom|nom prenom|nom complet|adherent|architecte|membre|name/.test(h))
    return 'name';
  if (/^nom/.test(h)) return 'lastName';
  if (/cotisation/.test(h)) return 'amount';
  return null;
};

const truthy = (v: unknown) => {
  if (v === true) return true;
  if (typeof v === 'number') return v > 0;
  const s = norm(v);
  return [
    'oui',
    'o',
    'yes',
    'y',
    'x',
    'ok',
    'paye',
    'payee',
    'regle',
    'reglee',
    'true',
    '1',
    'vrai',
  ].includes(s);
};

const parseDate = (v: unknown): string | null => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    const y = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
    const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]), 12));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

const parseMethod = (v: unknown): string => {
  const s = norm(v);
  if (!s) return '';
  if (/esp|cash|liquide/.test(s)) return 'especes';
  if (/vir|banc|rib/.test(s)) return 'virement';
  if (/cheq|chq/.test(s)) return 'cheque';
  return 'autre';
};

/** Lit un CSV (séparateur « ; », « , » ou tabulation, guillemets gérés). */
export const parseCsv = (text: string): string[][] => {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const sep = [';', '\t', ','].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length
  )[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

export interface ImportRow {
  line: number;
  label: string;
  member: any | null;
  amount?: number;
  paidAt: string | null;
  method: string;
  reference: string;
  status: 'ok' | 'already' | 'notfound' | 'unpaid' | 'duplicate';
}

const IMPORT_STATUS: Record<ImportRow['status'], { label: string; cls: string }> = {
  ok: { label: 'À enregistrer', cls: 'text-green-700 bg-green-50 border-green-100' },
  already: { label: 'Déjà payée', cls: 'text-slate-600 bg-slate-50 border-slate-200' },
  notfound: { label: 'Membre introuvable', cls: 'text-red-600 bg-red-50 border-red-100' },
  unpaid: {
    label: 'Non payée dans le fichier',
    cls: 'text-amber-700 bg-amber-50 border-amber-100',
  },
  duplicate: { label: 'Ligne en double', cls: 'text-amber-700 bg-amber-50 border-amber-100' },
};

export function ImportModal({
  members,
  year,
  onCancel,
  onApply,
}: {
  members: any[];
  year: string;
  onCancel: () => void;
  onApply: (rows: ImportRow[]) => Promise<void>;
}) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);

  const analyse = (table: unknown[][]) => {
    // Ligne d'en-tête : la première qui contient au moins deux colonnes reconnues.
    let headerIdx = -1;
    let map: Partial<Record<ColKey, number>> = {};
    for (let i = 0; i < Math.min(table.length, 15); i++) {
      const m: Partial<Record<ColKey, number>> = {};
      (table[i] || []).forEach((cell, j) => {
        const k = guessColumn(String(cell ?? ''), year);
        if (k && m[k] === undefined) m[k] = j;
      });
      if (Object.keys(m).length >= 2) {
        headerIdx = i;
        map = m;
        break;
      }
    }
    if (
      headerIdx < 0 ||
      (map.email === undefined &&
        map.matricule === undefined &&
        map.name === undefined &&
        map.lastName === undefined)
    ) {
      setError(
        "Colonnes non reconnues. Le fichier doit avoir une ligne d'en-têtes avec au moins une colonne « Email », « Matricule » ou « Nom », et une colonne « Montant » ou « Payé »."
      );
      return;
    }
    const labels: Record<ColKey, string> = {
      email: 'E-mail',
      matricule: 'Matricule',
      name: 'Nom',
      firstName: 'Prénom',
      lastName: 'Nom de famille',
      amount: 'Montant',
      date: 'Date',
      method: 'Mode',
      reference: 'Référence',
      paid: 'Payé',
    };
    setColumns(
      (Object.keys(map) as ColKey[]).map(
        (k) => `${labels[k]} ← « ${String(table[headerIdx][map[k]!] ?? '')} »`
      )
    );

    const byEmail = new Map<string, any>();
    const byMatricule = new Map<string, any>();
    const byName = new Map<string, any>();
    for (const m of members) {
      if (m.email) byEmail.set(String(m.email).toLowerCase().trim(), m);
      const mat = norm(m.licenseNumber || m.matricule).replace(/\s+/g, '');
      if (mat) byMatricule.set(mat, m);
      for (const n of [m.displayName, `${m.firstName || ''} ${m.lastName || ''}`]) {
        const k = nameKey(n);
        if (k) byName.set(k, m);
      }
    }

    const cell = (r: unknown[], k: ColKey) => (map[k] !== undefined ? r[map[k]!] : undefined);
    const seen = new Set<string>();
    const out: ImportRow[] = [];
    table.slice(headerIdx + 1).forEach((r, i) => {
      if (!r || r.every((c) => String(c ?? '').trim() === '')) return;
      const email = String(cell(r, 'email') ?? '')
        .toLowerCase()
        .trim();
      const mat = norm(cell(r, 'matricule')).replace(/\s+/g, '');
      const fullName =
        String(cell(r, 'name') ?? '').trim() ||
        `${cell(r, 'firstName') ?? ''} ${cell(r, 'lastName') ?? ''}`.trim();
      const member =
        (email && byEmail.get(email)) ||
        (mat && byMatricule.get(mat)) ||
        (fullName && byName.get(nameKey(fullName))) ||
        null;
      const rawAmount = cell(r, 'amount');
      const amountNum =
        typeof rawAmount === 'number'
          ? rawAmount
          : Number(
              String(rawAmount ?? '')
                .replace(/[^\d.,]/g, '')
                .replace(',', '.')
            );
      const amount = Number.isFinite(amountNum) && amountNum > 0 ? amountNum : undefined;
      const pv = cell(r, 'paid');
      const paid =
        map.paid !== undefined
          ? truthy(pv) || ((pv == null || String(pv).trim() === '') && amount !== undefined)
          : amount !== undefined;
      let status: ImportRow['status'] = 'ok';
      if (!member) status = 'notfound';
      else if (!paid) status = 'unpaid';
      else if (seen.has(member.uid)) status = 'duplicate';
      else if (member.cotisations?.[year]?.paid) status = 'already';
      if (member && paid) seen.add(member.uid);
      out.push({
        line: headerIdx + i + 2,
        label: fullName || email || mat || `Ligne ${headerIdx + i + 2}`,
        member,
        amount,
        paidAt: parseDate(cell(r, 'date')),
        method: parseMethod(cell(r, 'method')),
        reference: String(cell(r, 'reference') ?? '').trim(),
        status,
      });
    });
    setRows(out);
  };

  const onFile = async (file: File) => {
    setError('');
    setRows(null);
    setFileName(file.name);
    setLoading(true);
    try {
      if (/\.(xlsx|xlsm)$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        analyse((await readSheet(file)) as unknown[][]);
      } else if (/\.(csv|txt|tsv)$/i.test(file.name)) {
        analyse(parseCsv(await file.text()));
      } else {
        setError(
          'Format non pris en charge : utilisez un fichier .xlsx ou .csv (Google Sheets : Fichier → Télécharger).'
        );
      }
    } catch (e: any) {
      console.error(e);
      setError(`Lecture impossible : ${e?.message || 'fichier illisible'}.`);
    } finally {
      setLoading(false);
    }
  };

  const toApply = rows?.filter((r) => r.status === 'ok') ?? [];

  return (
    <Modal title={`Importer les paiements ${year}`} onClose={onCancel} wide>
      <div className="space-y-4">
        <p className="text-xs text-aaj-gray font-bold leading-relaxed">
          Fichier Excel (.xlsx) ou CSV avec une ligne d&apos;en-têtes. Colonnes reconnues : E-mail,
          Matricule, Nom (ou Nom + Prénom), Montant, Payé, Date, Mode, Référence. Chaque ligne est
          rapprochée d&apos;un adhérent par e-mail, puis matricule, puis nom. Rien n&apos;est
          enregistré avant votre confirmation.
        </p>
        <label className="flex items-center justify-center gap-3 border-2 border-dashed border-aaj-border rounded p-6 cursor-pointer hover:border-aaj-royal">
          {loading ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
          <span className="text-[11px] font-black uppercase tracking-widest">
            {fileName || 'Choisir un fichier .xlsx ou .csv'}
          </span>
          <input
            type="file"
            accept=".xlsx,.xlsm,.csv,.txt,.tsv"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          />
        </label>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        {columns.length > 0 && (
          <p className="text-[10px] font-bold text-aaj-gray">Colonnes : {columns.join(' · ')}</p>
        )}
        {rows && (
          <>
            <div className="flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-widest">
              {(Object.keys(IMPORT_STATUS) as ImportRow['status'][]).map((s) => {
                const n = rows.filter((r) => r.status === s).length;
                return n ? (
                  <span key={s} className={`px-2 py-1 rounded border ${IMPORT_STATUS[s].cls}`}>
                    {IMPORT_STATUS[s].label} : {n}
                  </span>
                ) : null;
              })}
            </div>
            <div className="border border-aaj-border rounded overflow-auto max-h-[45vh]">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 sticky top-0">
                  <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                    <th className="p-2">Ligne</th>
                    <th className="p-2">Dans le fichier</th>
                    <th className="p-2">Adhérent trouvé</th>
                    <th className="p-2">Montant</th>
                    <th className="p-2">Date</th>
                    <th className="p-2">Mode</th>
                    <th className="p-2">Résultat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-aaj-border">
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td className="p-2 text-aaj-gray">{r.line}</td>
                      <td className="p-2 font-bold">{r.label}</td>
                      <td className="p-2">{r.member?.displayName || '—'}</td>
                      <td className="p-2">{r.amount ?? ''}</td>
                      <td className="p-2">
                        {r.paidAt ? new Date(r.paidAt).toLocaleDateString('fr-FR') : ''}
                      </td>
                      <td className="p-2">{PAYMENT_METHODS[r.method] || ''}</td>
                      <td className="p-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[9px] font-black uppercase tracking-widest ${IMPORT_STATUS[r.status].cls}`}
                        >
                          {IMPORT_STATUS[r.status].label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-gray"
          >
            Annuler
          </button>
          <button
            disabled={toApply.length === 0 || applying}
            onClick={async () => {
              if (
                !window.confirm(
                  `Marquer la cotisation ${year} comme payée pour ${toApply.length} adhérent(s) ?`
                )
              )
                return;
              setApplying(true);
              try {
                await onApply(toApply);
              } finally {
                setApplying(false);
              }
            }}
            className="px-4 py-2.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50 flex items-center gap-2"
          >
            {applying && <Loader2 size={12} className="animate-spin" />}
            Enregistrer {toApply.length} paiement(s)
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ======================================================= Historique annuel */

const yearEndMs = (y: number) => Date.UTC(y, 11, 31, 23, 59, 59);
const createdMs = (m: any) => {
  const v = m.createdAt;
  const ms = typeof v?.toMillis === 'function' ? v.toMillis() : new Date(v).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

export function YearHistory({
  members,
  onShowLapsed,
}: {
  members: any[];
  onShowLapsed: (year: string) => void;
}) {
  const current = new Date().getFullYear();
  const rows = useMemo(() => {
    let first = current;
    for (const m of members)
      for (const [y, e] of Object.entries(m.cotisations || {}))
        if ((e as any)?.paid && /^\d{4}$/.test(y)) first = Math.min(first, Number(y));
    const out = [];
    for (let y = current; y >= Math.max(first, current - 9); y--) {
      const base = members.filter((m) => createdMs(m) <= yearEndMs(y));
      let paid = 0;
      let collected = 0;
      let dons = 0;
      let lapsed = 0;
      for (const m of base) {
        const e = m.cotisations?.[String(y)];
        if (e?.paid) {
          paid++;
          collected += Number(e.amount) || 0;
        }
        dons += Number(e?.don) || 0;
        if (!e?.paid && m.cotisations?.[String(y - 1)]?.paid) lapsed++;
      }
      out.push({ year: y, base: base.length, paid, collected, dons, lapsed });
    }
    return out;
  }, [members, current]);

  const fmt = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
  return (
    <div className="border border-aaj-border rounded overflow-x-auto">
      <table className="w-full text-left text-sm min-w-[640px]">
        <thead className="bg-slate-50 border-b border-aaj-border">
          <tr className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
            <th className="p-3">Année</th>
            <th className="p-3">Adhérents</th>
            <th className="p-3">Payé</th>
            <th className="p-3">Taux</th>
            <th className="p-3">Encaissé</th>
            <th className="p-3">Dons</th>
            <th className="p-3">Payé l&apos;année d&apos;avant, pas celle-ci</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-aaj-border">
          {rows.map((r, i) => {
            const rate = r.base ? Math.round((r.paid / r.base) * 100) : 0;
            const prev = rows[i + 1];
            const prevRate = prev?.base ? Math.round((prev.paid / prev.base) * 100) : null;
            return (
              <tr key={r.year}>
                <td className="p-3 font-black">{r.year}</td>
                <td className="p-3 font-bold">{r.base}</td>
                <td className="p-3 font-bold text-green-700">{r.paid}</td>
                <td className="p-3">
                  <div className="flex items-center gap-2">
                    <div className="w-24 h-2 bg-slate-100 rounded overflow-hidden">
                      <div className="h-full bg-green-600" style={{ width: `${rate}%` }} />
                    </div>
                    <span className="text-xs font-black">{rate} %</span>
                    {prevRate !== null && (
                      <span
                        className={`text-[10px] font-black ${rate >= prevRate ? 'text-green-700' : 'text-red-600'}`}
                      >
                        {rate >= prevRate ? '▲' : '▼'} {Math.abs(rate - prevRate)} pts
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-3 font-bold">{fmt(r.collected)}</td>
                <td className="p-3 font-bold">{r.dons ? fmt(r.dons) : '—'}</td>
                <td className="p-3">
                  {r.lapsed > 0 ? (
                    <button
                      onClick={() => onShowLapsed(String(r.year))}
                      className="text-xs font-black text-amber-700 hover:underline"
                    >
                      {r.lapsed} membre(s) → voir la liste
                    </button>
                  ) : (
                    <span className="text-aaj-gray">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="p-3 text-[10px] font-bold text-aaj-gray border-t border-aaj-border">
        « Adhérents » : membres non archivés inscrits avant la fin de l&apos;année. Les montants ne
        comptent que les cotisations dont le montant a été saisi.
      </p>
    </div>
  );
}

/* ================================================================ Doublons */

export const findDuplicateGroups = (members: any[]) => {
  const groups: { reason: string; value: string; members: any[] }[] = [];
  const collect = (reason: string, keyOf: (m: any) => string) => {
    const map = new Map<string, any[]>();
    for (const m of members) {
      const k = keyOf(m);
      if (!k) continue;
      map.set(k, [...(map.get(k) || []), m]);
    }
    for (const [value, list] of map)
      if (list.length > 1) groups.push({ reason, value, members: list });
  };
  collect('Même téléphone', (m) => {
    const d = digits(m.mobile || m.phone);
    return d.length >= 8 ? d.slice(-8) : '';
  });
  collect('Même matricule', (m) => norm(m.licenseNumber || m.matricule).replace(/\s+/g, ''));
  collect('Même nom', (m) => nameKey(m.displayName || `${m.firstName || ''} ${m.lastName || ''}`));
  return groups;
};

export function DuplicatesPanel({
  groups,
  onEdit,
}: {
  groups: ReturnType<typeof findDuplicateGroups>;
  onEdit: (m: any) => void;
}) {
  if (groups.length === 0)
    return (
      <p className="p-8 text-center text-[11px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border rounded">
        Aucun doublon probable.
      </p>
    );
  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-aaj-gray">
        Comptes qui partagent un téléphone, un matricule ou un nom. Vérifiez-les puis archivez le
        compte en trop depuis sa fiche (les e-mails, eux, sont toujours uniques).
      </p>
      {groups.map((g) => (
        <div
          key={`${g.reason}-${g.value}`}
          className="border border-amber-200 bg-amber-50/40 rounded p-3"
        >
          <p className="text-[10px] font-black uppercase tracking-widest text-amber-800 flex items-center gap-1.5 mb-2">
            <AlertTriangle size={12} /> {g.reason}
          </p>
          <ul className="divide-y divide-amber-100">
            {g.members.map((m) => (
              <li key={m.uid} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="text-xs">
                  <span className="font-black uppercase">{m.displayName}</span>{' '}
                  <span className="text-aaj-gray">
                    · {m.email}
                    {m.mobile ? ` · ${m.mobile}` : ''}
                    {m.licenseNumber ? ` · mat. ${m.licenseNumber}` : ''}
                    {m.status !== 'active' ? ` · ${m.status}` : ''}
                  </span>
                </span>
                <button
                  onClick={() => onEdit(m)}
                  className="text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                >
                  Ouvrir la fiche
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ================================================================= Journal */

const STATUS_LABELS: Record<string, string> = {
  active: 'actif',
  suspended: 'suspendu',
  archived: 'archivé',
  pending: 'en attente',
};

const describeAudit = (a: { action: string; details: any }): string => {
  const d = a.details || {};
  switch (a.action) {
    case 'cotisation_paid':
      return `Cotisation ${d.year} marquée payée${d.amount ? ` (${d.amount} DT` : ''}${
        d.method ? `${d.amount ? ', ' : ' ('}${PAYMENT_METHODS[d.method] || d.method}` : ''
      }${d.amount || d.method ? ')' : ''}${d.receiptNo ? ` — reçu ${d.receiptNo}` : ''}`;
    case 'email_sent':
      return `E-mail envoyé : « ${d.subject || ''} »`;
    case 'cotisation_unpaid':
      return `Cotisation ${d.year} repassée « non payée »${d.receiptNo ? ` — reçu ${d.receiptNo} annulé` : ''}`;
    case 'cotisation_updated':
      return `Cotisation ${d.year} modifiée (${Object.keys(d.changes || {}).join(', ')})`;
    case 'status':
      return `Statut : ${STATUS_LABELS[d.from] || d.from || '—'} → ${STATUS_LABELS[d.to] || d.to}`;
    case 'role':
      return `Rôle : ${d.from || '—'} → ${d.to}`;
    case 'profile':
      return `Fiche modifiée : ${(d.fields || []).join(', ')}`;
    case 'declaration':
      return `Paiement ${d.year} déclaré par l'adhérent (${PAYMENT_METHODS[d.method] || d.method || '—'}${d.amount ? `, ${d.amount} DT` : ''}${d.reference ? `, réf. ${d.reference}` : ''})`;
    case 'declaration_rejected':
      return `Déclaration de paiement ${d.year} refusée${d.reason ? ` : ${d.reason}` : ''}`;
    case 'deleted':
      return `Compte supprimé définitivement${d.email ? ` (${d.email})` : ''}`;
    default:
      return a.action;
  }
};

export function AuditJournal({ membersByUid }: { membersByUid: Map<string, any> }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof api.memberAudit>>['items'] | null>(
    null
  );
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  const load = () => {
    setError('');
    api
      .memberAudit(undefined, 500)
      .then((r) => setItems(r.items))
      .catch((e) => setError(e?.message || 'Journal indisponible.'));
  };
  useEffect(load, []);

  const query = norm(q);
  const shown = (items || []).filter((a) => {
    if (!query) return true;
    const name = membersByUid.get(a.uid)?.displayName || a.details?.memberName || '';
    return norm(`${name} ${a.actorName || ''} ${describeAudit(a)}`).includes(query);
  });

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filtrer par membre, administrateur ou action…"
            className="w-full pl-9 pr-3 py-2.5 border border-aaj-border rounded text-xs font-bold"
          />
        </div>
        <button
          onClick={load}
          className="px-3 border border-aaj-border rounded text-aaj-gray hover:text-aaj-royal"
          title="Actualiser"
        >
          <RefreshCw size={14} />
        </button>
      </div>
      {error && <p className="text-xs font-bold text-red-600">{error}</p>}
      {!items && !error && <Loader2 size={18} className="animate-spin text-aaj-royal" />}
      {items && shown.length === 0 && (
        <p className="p-8 text-center text-[11px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border rounded">
          {items.length === 0
            ? 'Aucune modification enregistrée pour le moment.'
            : 'Aucun résultat.'}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="border border-aaj-border rounded divide-y divide-aaj-border">
          {shown.map((a) => (
            <li key={a.id} className="p-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
              <span className="text-[10px] font-bold text-aaj-gray whitespace-nowrap sm:w-32">
                {new Date(a.createdAt).toLocaleString('fr-FR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </span>
              <span className="text-xs flex-1">
                <span className="font-black uppercase">
                  {membersByUid.get(a.uid)?.displayName || a.details?.memberName || a.uid}
                </span>{' '}
                — {describeAudit(a)}
              </span>
              <span className="text-[10px] font-bold text-aaj-gray">
                par {a.actorUid === a.uid ? "l'adhérent lui-même" : a.actorName || '—'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ================================================================= Tarifs */

export function TarifsPanel({
  tarifs,
  categories,
  canEdit,
  onSaved,
}: {
  tarifs: CotisationTarifs;
  categories: string[];
  canEdit: boolean;
  onSaved: (t: CotisationTarifs) => void;
}) {
  const keys = [DEFAULT_TARIF_KEY, ...categories];
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(keys.map((k) => [k, tarifs[k] ? String(tarifs[k]) : '']))
  );
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const save = async () => {
    const out: CotisationTarifs = {};
    for (const [k, v] of Object.entries(draft)) {
      if (v.trim() === '') continue;
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) {
        setMsg(`Montant invalide pour « ${k === DEFAULT_TARIF_KEY ? 'Par défaut' : k} ».`);
        return;
      }
      if (n > 0) out[k] = n;
    }
    setSaving(true);
    setMsg('');
    try {
      await saveCotisationTarifs(out);
      onSaved(out);
      setMsg('Tarifs enregistrés.');
    } catch (e: any) {
      setMsg(`Erreur : ${e?.message || 'enregistrement impossible'}.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-aaj-border rounded p-4 space-y-4 max-w-2xl">
      <p className="text-xs font-bold text-aaj-gray">
        Montant annuel de la cotisation par catégorie. Il pré-remplit « Marquer payée »,
        l&apos;import et le formulaire de déclaration des adhérents, et sert à calculer la somme
        attendue. Le tarif « Par défaut » s&apos;applique aux catégories laissées vides.
        {!canEdit &&
          ' Seuls les administrateurs autorisés à modifier les paramètres peuvent changer ces tarifs.'}
      </p>
      <div className="divide-y divide-aaj-border border border-aaj-border rounded">
        {keys.map((k) => (
          <div key={k} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="text-xs font-black uppercase tracking-widest">
              {k === DEFAULT_TARIF_KEY ? 'Par défaut' : k}
            </span>
            <div className="flex items-center gap-2">
              <input
                value={draft[k] ?? ''}
                onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))}
                disabled={!canEdit}
                inputMode="decimal"
                placeholder="—"
                className="w-28 px-3 py-2 border border-aaj-border rounded text-sm font-bold text-right disabled:bg-slate-50"
              />
              <span className="text-xs font-bold text-aaj-gray">DT</span>
            </div>
          </div>
        ))}
      </div>
      {canEdit && (
        <div className="flex items-center justify-end gap-3">
          {msg && <span className="text-xs font-bold text-aaj-gray">{msg}</span>}
          <button
            onClick={save}
            disabled={saving}
            className="px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:opacity-50 flex items-center gap-2"
          >
            {saving && <Loader2 size={12} className="animate-spin" />} Enregistrer les tarifs
          </button>
        </div>
      )}
    </div>
  );
}

/* =========================================================== Déclarations */

export function DeclarationsPanel({
  membersByUid,
  defaultReceivedBy,
  onApproved,
}: {
  membersByUid: Map<string, any>;
  defaultReceivedBy?: string;
  onApproved: (uid: string, user: any) => void;
}) {
  const [items, setItems] = useState<PaymentDeclaration[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = () =>
    api
      .paymentDeclarations('pending')
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  useEffect(() => {
    void load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, []);

  if (items.length === 0) return null;

  const approve = async (d: PaymentDeclaration) => {
    const m = membersByUid.get(d.uid);
    if (
      !window.confirm(
        `Valider le paiement ${d.year} de ${m?.displayName || 'cet adhérent'} ?\n\n` +
          `La cotisation sera marquée payée et le reçu envoyé par e-mail.`
      )
    )
      return;
    setBusyId(d.id);
    try {
      const r = await api.approvePaymentDeclaration(d.id, {
        receivedBy: localStorage.getItem(RECEIVED_BY_KEY) || defaultReceivedBy || '',
      });
      onApproved(d.uid, r.user);
      if (!r.emailSent) alert("Paiement validé, mais le reçu n'a pas pu être envoyé par e-mail.");
      await load();
    } catch (e: any) {
      alert(`Erreur : ${e?.message || 'validation impossible'}.`);
    } finally {
      setBusyId(null);
    }
  };

  const reject = async (d: PaymentDeclaration) => {
    const reason = window.prompt(
      "Motif du refus (envoyé à l'adhérent), par exemple « virement introuvable » :",
      ''
    );
    if (reason === null) return;
    setBusyId(d.id);
    try {
      await api.rejectPaymentDeclaration(d.id, reason.trim());
      await load();
    } catch (e: any) {
      alert(`Erreur : ${e?.message || 'refus impossible'}.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="border border-blue-200 rounded overflow-hidden bg-blue-50/40">
      <div className="bg-blue-100/60 px-4 py-3 border-b border-blue-200">
        <h3 className="text-[11px] font-black uppercase tracking-widest text-aaj-royal">
          Paiements déclarés par les adhérents ({items.length})
        </h3>
      </div>
      <ul className="divide-y divide-blue-100">
        {items.map((d) => {
          const m = membersByUid.get(d.uid);
          return (
            <li key={d.id} className="p-4 flex flex-col md:flex-row md:items-center gap-3">
              <div className="flex-1 min-w-0 space-y-0.5">
                <p className="text-sm font-black uppercase tracking-tight">
                  {m?.displayName || d.uid}{' '}
                  <span className="text-aaj-gray normal-case font-bold text-xs">
                    · cotisation {d.year}
                  </span>
                </p>
                <p className="text-xs font-bold text-aaj-dark">
                  {PAYMENT_METHODS[d.method || ''] || d.method}
                  {d.amount ? ` · ${d.amount} DT` : ''}
                  {d.paidAt ? ` · payé le ${new Date(d.paidAt).toLocaleDateString('fr-FR')}` : ''}
                  {d.reference ? ` · réf. ${d.reference}` : ''}
                </p>
                {d.note && <p className="text-xs text-aaj-gray italic">« {d.note} »</p>}
                <p className="text-[10px] font-bold text-aaj-gray">
                  Déclaré le{' '}
                  {new Date(d.createdAt).toLocaleString('fr-FR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {m?.email ? ` · ${m.email}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {d.proofUrl && (
                  <a
                    href={d.proofUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-royal flex items-center gap-1.5"
                  >
                    <ExternalLink size={12} /> Justificatif
                  </a>
                )}
                <button
                  onClick={() => approve(d)}
                  disabled={busyId === d.id}
                  className="px-3 py-2 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {busyId === d.id ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={12} />
                  )}
                  Valider
                </button>
                <button
                  onClick={() => reject(d)}
                  disabled={busyId === d.id}
                  className="px-3 py-2 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-red-600 disabled:opacity-50 flex items-center gap-1.5"
                >
                  <XCircle size={12} /> Refuser
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ======================================================== Export comptable */

export function AccountingExport({ members }: { members: any[] }) {
  const y = new Date().getFullYear();
  const [from, setFrom] = useState(`${y}-01-01`);
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));

  const run = () => {
    const start = new Date(`${from}T00:00:00`).getTime();
    const end = new Date(`${to}T23:59:59`).getTime();
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
      alert('Période invalide.');
      return;
    }
    type Line = { date: number; m: any; year: string; e: any };
    const lines: Line[] = [];
    for (const m of members)
      for (const [yr, e] of Object.entries<any>(m.cotisations || {})) {
        if (!e?.paid) continue;
        const t = new Date(e.paidAt).getTime();
        if (Number.isFinite(t) && t >= start && t <= end) lines.push({ date: t, m, year: yr, e });
      }
    if (lines.length === 0) {
      alert('Aucun paiement enregistré sur cette période.');
      return;
    }
    lines.sort((a, b) => a.date - b.date);
    const num = (v: unknown) => {
      const n = Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    const fmt = (n: number) => (n ? n.toFixed(3).replace('.', ',') : '');
    const rows: unknown[][] = [
      [
        'Date',
        'N° reçu',
        'Adhérent',
        'Matricule',
        'Catégorie',
        'Cotisation',
        'Montant (DT)',
        'Don (DT)',
        'Mode',
        'Référence',
        'Reçu par',
      ],
      ...lines.map(({ date, m, year, e }) => [
        new Date(date).toLocaleDateString('fr-FR'),
        e.receiptNo || '',
        m.displayName,
        m.licenseNumber || '',
        m.category || '',
        year,
        fmt(num(e.amount)),
        fmt(num(e.don)),
        PAYMENT_METHODS[e.method] || (e.method ? e.method : 'Non précisé'),
        e.reference || '',
        e.receivedBy || '',
      ]),
      [],
      ['Totaux par mode de paiement'],
    ];
    const byMethod = new Map<string, { n: number; total: number }>();
    let total = 0;
    let dons = 0;
    for (const { e } of lines) {
      const k = PAYMENT_METHODS[e.method] || 'Non précisé';
      const cur = byMethod.get(k) || { n: 0, total: 0 };
      cur.n++;
      cur.total += num(e.amount);
      byMethod.set(k, cur);
      total += num(e.amount);
      dons += num(e.don);
    }
    for (const [k, v] of byMethod)
      rows.push([k, `${v.n} paiement(s)`, '', '', '', '', fmt(v.total)]);
    rows.push([
      'Total cotisations',
      `${lines.length} paiement(s)`,
      '',
      '',
      '',
      '',
      fmt(total),
      fmt(dons),
    ]);
    const cell = (v: unknown) => {
      const s = v === undefined || v === null ? '' : String(v);
      return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `paiements-aaj-${from}-au-${to}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="border border-aaj-border rounded p-3 flex flex-wrap items-end gap-3">
      <div>
        <span className={labelCls}>Export comptable — du</span>
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="px-3 py-2 border border-aaj-border rounded text-xs font-bold"
        />
      </div>
      <div>
        <span className={labelCls}>au</span>
        <input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="px-3 py-2 border border-aaj-border rounded text-xs font-bold"
        />
      </div>
      <button
        onClick={run}
        className="px-3 py-2 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest hover:border-aaj-royal hover:text-aaj-royal flex items-center gap-1.5"
        title="Tous les paiements enregistrés sur la période (date de paiement), avec totaux par mode"
      >
        <Download size={12} /> Paiements de la période (Excel)
      </button>
      <span className="text-[10px] font-bold text-aaj-gray">
        Date, n° de reçu, adhérent, montant, mode, référence, trésorier + totaux par mode.
      </span>
    </div>
  );
}

/* ============================================ Fiche membre : cotisations */

export function MemberCotisationDetails({ member }: { member: any }) {
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof api.memberAudit>>['items'] | null>(
    null
  );
  useEffect(() => {
    if (!member?.uid) return;
    api
      .memberAudit(member.uid, 50)
      .then((r) => setAudit(r.items))
      .catch(() => setAudit([]));
  }, [member?.uid]);

  const years = Object.entries<any>(member?.cotisations || {})
    .filter(([, e]) => e?.paid || Number(e?.don) > 0)
    .sort(([a], [b]) => b.localeCompare(a));

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-2">
          Détail des paiements
        </p>
        {years.length === 0 ? (
          <p className="text-xs font-bold text-aaj-gray">Aucun paiement enregistré.</p>
        ) : (
          <ul className="border border-aaj-border rounded divide-y divide-aaj-border">
            {years.map(([y, e]) => (
              <li
                key={y}
                className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <span>
                  <span className="font-black">{y}</span>{' '}
                  {e.paid ? (
                    <span className="font-bold text-green-700">
                      Payée{Number(e.amount) > 0 ? ` ${e.amount} DT` : ''}
                    </span>
                  ) : (
                    <span className="font-bold text-amber-700">Non payée</span>
                  )}
                  <span className="text-aaj-gray">
                    {e.paidAt ? ` · ${new Date(e.paidAt).toLocaleDateString('fr-FR')}` : ''}
                    {e.method ? ` · ${PAYMENT_METHODS[e.method] || e.method}` : ''}
                    {e.reference ? ` · réf. ${e.reference}` : ''}
                    {e.receivedBy ? ` · par ${e.receivedBy}` : ''}
                    {e.receiptNo ? ` · reçu ${e.receiptNo}` : ''}
                    {Number(e.don) > 0 ? ` · don ${e.don} DT` : ''}
                  </span>
                </span>
                {e.paid && (
                  <span className="flex gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        downloadCotisationReceipt(member, y).catch((err) => alert(err?.message))
                      }
                      className="text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                    >
                      Reçu
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadMembershipAttestation(member, y).catch((err) => alert(err?.message))
                      }
                      className="text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                    >
                      Attestation
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-2">
          Historique de ce membre
        </p>
        {!audit ? (
          <Loader2 size={14} className="animate-spin text-aaj-royal" />
        ) : audit.length === 0 ? (
          <p className="text-xs font-bold text-aaj-gray">Aucune modification enregistrée.</p>
        ) : (
          <ul className="border border-aaj-border rounded divide-y divide-aaj-border max-h-56 overflow-y-auto">
            {audit.map((a) => (
              <li key={a.id} className="px-3 py-2 text-xs flex flex-wrap gap-x-3">
                <span className="text-aaj-gray font-bold">
                  {new Date(a.createdAt).toLocaleString('fr-FR', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                </span>
                <span className="flex-1">{describeAudit(a)}</span>
                <span className="text-aaj-gray">
                  {a.actorUid === a.uid
                    ? "par l'adhérent"
                    : a.actorName
                      ? `par ${a.actorName}`
                      : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
