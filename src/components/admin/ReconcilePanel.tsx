/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Rapprochement bancaire : import du relevé (CSV / Excel), recherche des
 * virements correspondant aux déclarations en attente ou aux adhérents non
 * à jour (nom dans le libellé, montant = tarif), puis validation groupée.
 * Tout est calculé dans le navigateur ; rien n'est enregistré sans validation.
 */
import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, FileUp, Loader2 } from 'lucide-react';
import { api } from '../../lib/api';
import type { PaymentDeclaration } from '../../lib/api';
import { tarifFor, type CotisationTarifs } from '../../lib/cotisationTarifs';
import { parseCsv } from './MembersAdminExtras';

const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** « 1 234,500 » / « 1234.5 » / « -80,000 » → nombre. */
const parseAmount = (v: unknown): number | null => {
  let s = String(v ?? '')
    .replace(/[\s\u00a0]/g, '')
    .replace(/(dt|tnd)$/i, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.'))
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.')
        ? s.replace(/\./g, '').replace(',', '.')
        : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** « 15/01/2027 », « 2027-01-15 », date Excel → ISO. */
const parseDate = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString();
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1]), 12)).toISOString();
  }
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).toISOString();
  return null;
};

interface BankLine {
  i: number;
  date: string | null;
  label: string;
  amount: number;
}

type Match =
  | {
      kind: 'declaration';
      key: string;
      score: number;
      d: PaymentDeclaration;
      member: any;
      why: string;
    }
  | { kind: 'member'; key: string; score: number; member: any; why: string };

const nameTokens = (m: any) =>
  [m.lastName, m.firstName, ...String(m.displayName || '').split(' ')]
    .map(norm)
    .flatMap((t) => t.split(' '))
    .filter((t) => t.length >= 3);

export function ReconcilePanel({
  members,
  year,
  tarifs,
  onApplyMembers,
  onDeclarationApproved,
}: {
  members: any[];
  year: string;
  tarifs: CotisationTarifs;
  /** Enregistre des paiements (virement) pour des adhérents. */
  onApplyMembers: (
    rows: { member: any; amount: number; paidAt: string; reference: string }[]
  ) => Promise<void>;
  onDeclarationApproved: (uid: string, user: any) => void;
}) {
  const [raw, setRaw] = useState<unknown[][] | null>(null);
  const [cols, setCols] = useState({ date: -1, label: -1, amount: -1, credit: -1 });
  const [decls, setDecls] = useState<PaymentDeclaration[]>([]);
  const [choice, setChoice] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Set<number>>(new Set());

  useEffect(() => {
    api
      .paymentDeclarations('pending')
      .then((r) => setDecls(r.items.filter((d) => String(d.year) === year)))
      .catch(() => setDecls([]));
  }, [year]);

  const membersByUid = useMemo(() => new Map(members.map((m) => [m.uid, m])), [members]);

  const onFile = async (file: File) => {
    setErr('');
    setDone(new Set());
    try {
      let rows: unknown[][];
      if (/\.(xlsx|xlsm)$/i.test(file.name)) {
        const { readSheet } = await import('read-excel-file/browser');
        rows = (await readSheet(file)) as unknown[][];
      } else rows = parseCsv(await file.text());
      // Ligne d'en-tête : la première qui contient « date » et un libellé ou un montant.
      const h = rows.findIndex(
        (r) =>
          r.some((c) => /date/i.test(String(c))) &&
          r.some((c) => /libell|descri|op[ée]ration|motif|montant|cr[ée]dit/i.test(String(c)))
      );
      const head = (h >= 0 ? rows[h] : rows[0]).map((c) => norm(c));
      const find = (re: RegExp) => head.findIndex((c) => re.test(c));
      setCols({
        date: find(/date/),
        label: find(/libell|descri|operation|motif|detail/),
        amount: find(/montant/),
        credit: find(/credit/),
      });
      setRaw(rows.slice(h >= 0 ? h + 1 : 1));
    } catch (e: any) {
      setErr(`Lecture impossible : ${e?.message || 'fichier illisible'}.`);
    }
  };

  const lines: BankLine[] = useMemo(() => {
    if (!raw) return [];
    const out: BankLine[] = [];
    raw.forEach((r, i) => {
      const amt = parseAmount(cols.credit >= 0 ? r[cols.credit] : r[cols.amount]);
      if (amt === null || amt <= 0) return;
      out.push({
        i,
        date: parseDate(r[cols.date]),
        label: String(r[cols.label] ?? '').trim(),
        amount: amt,
      });
    });
    return out;
  }, [raw, cols]);

  const unpaid = useMemo(
    () => members.filter((m) => !m.cotisations?.[year]?.paid),
    [members, year]
  );

  const matchesFor = (l: BankLine): Match[] => {
    const lab = ` ${norm(l.label)} `;
    const out: Match[] = [];
    for (const d of decls) {
      const m = membersByUid.get(d.uid);
      if (!m) continue;
      const amtOk = d.amount !== null && Math.abs(d.amount - l.amount) < 0.01;
      const refOk =
        !!d.reference && norm(d.reference).length >= 4 && lab.includes(norm(d.reference));
      const nameHits = nameTokens(m).filter((t) => lab.includes(` ${t} `)).length;
      const score = (amtOk ? 2 : 0) + (refOk ? 3 : 0) + Math.min(nameHits, 2);
      if (score >= 3) {
        out.push({
          kind: 'declaration',
          key: `d${d.id}`,
          score: score + 1,
          d,
          member: m,
          why: [amtOk && 'montant', refOk && 'référence', nameHits && 'nom']
            .filter(Boolean)
            .join(' + '),
        });
      }
    }
    for (const m of unpaid) {
      const toks = [...new Set(nameTokens(m))];
      const hits = toks.filter((t) => lab.includes(` ${t} `)).length;
      if (hits === 0) continue;
      const t = tarifFor(tarifs, m.category);
      const amtOk = t !== undefined && Math.abs(t - l.amount) < 0.01;
      const score = Math.min(hits, 2) + (amtOk ? 2 : 0);
      if (score >= 2)
        out.push({
          kind: 'member',
          key: `m${m.uid}`,
          score,
          member: m,
          why: [`nom (${hits})`, amtOk && 'montant = tarif'].filter(Boolean).join(' + '),
        });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, 5);
  };

  const suggestions = useMemo(() => {
    const map = new Map<number, Match[]>();
    for (const l of lines) map.set(l.i, matchesFor(l));
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, decls, unpaid, tarifs]);

  // Choix par défaut : la meilleure correspondance si elle est nette.
  useEffect(() => {
    const next: Record<number, string> = {};
    for (const [i, ms] of suggestions) {
      if (ms.length && ms[0].score >= 4 && (ms.length === 1 || ms[0].score > ms[1].score))
        next[i] = ms[0].key;
    }
    setChoice(next);
  }, [suggestions]);

  const selected = lines.filter((l) => choice[l.i] && !done.has(l.i));

  const apply = async () => {
    setBusy(true);
    setErr('');
    const memberRows: { member: any; amount: number; paidAt: string; reference: string }[] = [];
    const ok = new Set(done);
    try {
      for (const l of selected) {
        const m = suggestions.get(l.i)?.find((x) => x.key === choice[l.i]);
        if (!m) continue;
        if (m.kind === 'declaration') {
          const r = await api.approvePaymentDeclaration(m.d.id, { amount: l.amount });
          onDeclarationApproved(m.d.uid, r.user);
        } else {
          memberRows.push({
            member: m.member,
            amount: l.amount,
            paidAt: l.date || new Date().toISOString(),
            reference: `Virement : ${l.label}`.slice(0, 120),
          });
        }
        ok.add(l.i);
      }
      if (memberRows.length) await onApplyMembers(memberRows);
      setDone(ok);
      setDecls((list) => list.filter((d) => !selected.some((l) => choice[l.i] === `d${d.id}`)));
    } catch (e: any) {
      setErr(e?.message || 'Validation interrompue.');
    } finally {
      setBusy(false);
    }
  };

  const header = raw ? (raw.length ? Object.keys(raw[0] ?? []).length : 0) : 0;
  const colOptions = (raw?.[0] || []).map((_, i) => i);

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm font-bold text-aaj-dark">
          Importez le relevé de compte (CSV ou Excel exporté depuis la banque en ligne) : les
          virements reçus sont rapprochés des déclarations en attente et des adhérents non à jour
          pour {year}.
        </p>
        <p className="text-xs text-aaj-gray mt-1">
          Le fichier reste sur votre ordinateur ; seuls les paiements que vous validez sont
          enregistrés.
        </p>
      </div>
      <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest cursor-pointer hover:bg-aaj-royal">
        <FileUp size={14} /> Choisir le relevé
        <input
          type="file"
          accept=".csv,.txt,.tsv,.xlsx,.xlsm"
          className="sr-only"
          onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])}
        />
      </label>
      {err && <p className="text-sm font-bold text-red-700">{err}</p>}
      {raw && header > 0 && (
        <div className="flex flex-wrap gap-3 text-xs font-bold">
          {(
            [
              ['date', 'Colonne date'],
              ['label', 'Colonne libellé'],
              ['credit', 'Colonne crédit'],
              ['amount', 'Colonne montant (si pas de crédit)'],
            ] as const
          ).map(([k, lab]) => (
            <label key={k} className="flex items-center gap-1">
              {lab}
              <select
                value={cols[k]}
                onChange={(e) => setCols({ ...cols, [k]: Number(e.target.value) })}
                className="border border-aaj-border rounded px-2 py-1"
              >
                <option value={-1}>—</option>
                {colOptions.map((i) => (
                  <option key={i} value={i}>
                    {i + 1} : {String(raw[0]?.[i] ?? '').slice(0, 20)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {raw && (
        <p className="text-xs font-bold text-aaj-gray">
          {lines.length} crédit(s) lu(s) —{' '}
          {[...suggestions.values()].filter((m) => m.length).length} avec une correspondance
          possible — {selected.length} sélectionné(s).
        </p>
      )}
      {lines.length > 0 && (
        <div className="overflow-x-auto border border-aaj-border rounded">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-widest text-aaj-gray">
              <tr>
                <th className="text-left p-2">Date</th>
                <th className="text-left p-2">Libellé</th>
                <th className="text-right p-2">Crédit</th>
                <th className="text-left p-2">Correspondance</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const ms = suggestions.get(l.i) || [];
                return (
                  <tr
                    key={l.i}
                    className={`border-t border-aaj-border ${done.has(l.i) ? 'bg-green-50' : ''}`}
                  >
                    <td className="p-2 whitespace-nowrap">
                      {l.date ? new Date(l.date).toLocaleDateString('fr-FR') : '—'}
                    </td>
                    <td className="p-2">{l.label}</td>
                    <td className="p-2 text-right whitespace-nowrap font-bold">
                      {l.amount.toLocaleString('fr-FR')} DT
                    </td>
                    <td className="p-2 min-w-[260px]">
                      {done.has(l.i) ? (
                        <span className="text-green-700 font-bold flex items-center gap-1">
                          <CheckCircle2 size={12} /> Enregistré
                        </span>
                      ) : ms.length === 0 ? (
                        <span className="text-aaj-gray">Aucune</span>
                      ) : (
                        <select
                          aria-label={`Correspondance pour ${l.label}`}
                          value={choice[l.i] || ''}
                          onChange={(e) => setChoice({ ...choice, [l.i]: e.target.value })}
                          className="w-full border border-aaj-border rounded px-2 py-1"
                        >
                          <option value="">— Ne pas enregistrer —</option>
                          {ms.map((m) => (
                            <option key={m.key} value={m.key}>
                              {m.kind === 'declaration' ? 'Déclaration' : 'Adhérent'} :{' '}
                              {m.member.displayName ||
                                `${m.member.firstName || ''} ${m.member.lastName || ''}`}{' '}
                              ({m.why})
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {selected.length > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void apply()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-royal text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
          Enregistrer {selected.length} paiement(s) (cotisation {year})
        </button>
      )}
    </div>
  );
}
