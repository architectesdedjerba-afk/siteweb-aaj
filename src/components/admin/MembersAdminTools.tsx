/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Gérer adhésions » — outils complémentaires : rapports (trésorerie,
 * émargement AG, rapport financier, archivage suggéré), notes internes,
 * relance WhatsApp, e-mail groupé et modèles d'e-mails.
 */
import { useEffect, useMemo, useState } from 'react';
import { Archive, FileText, Loader2, Mail, Table2, Users } from 'lucide-react';
import { api } from '../../lib/api';
import type { MemberNote } from '../../lib/api';
import { doc, getDoc, setDoc, serverTimestamp, db } from '../../lib/firebase';
import { isCotisationUpToDate } from '../../lib/cotisation';
import { tarifFor } from '../../lib/cotisationTarifs';
import type { CotisationTarifs } from '../../lib/cotisationTarifs';
import {
  downloadAttendanceSheet,
  downloadFinancialReport,
  MONTHS_FR,
  QUORUM_RULES,
} from '../../lib/memberReports';
import type { FinancialReportData } from '../../lib/memberReports';
import { Modal } from './MembersAdminExtras';

const inputCls =
  'w-full px-3 py-2.5 border border-aaj-border rounded text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';
const btnDark =
  'px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:opacity-50 inline-flex items-center gap-2';
const btnLight =
  'px-4 py-2.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest hover:border-aaj-dark disabled:opacity-50 inline-flex items-center gap-2';
const card = 'border border-aaj-border rounded p-4 space-y-3';
const cardTitle = 'text-[11px] font-black uppercase tracking-widest text-aaj-dark';

const fmtTnd = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const toMs = (v: any) => {
  const ms = typeof v?.toMillis === 'function' ? v.toMillis() : new Date(v).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};

/* ============================================================ Rapports */

/** Encaissements mensuels (date de paiement) des cotisations de l'année `y`. */
const monthlyCollected = (members: any[], y: number): number[] => {
  const out = Array(12).fill(0);
  for (const m of members) {
    const e = m.cotisations?.[String(y)];
    if (!e?.paid) continue;
    const d = new Date(e.paidAt);
    // Paiement anticipé (décembre de l'année précédente) ou date absente : on
    // le range en janvier pour que le total annuel reste juste.
    const month =
      Number.isNaN(d.getTime()) || d.getFullYear() < y
        ? 0
        : d.getFullYear() > y
          ? 11
          : d.getMonth();
    out[month] += num(e.amount);
  }
  return out;
};

const SERIES_CUR = '#257de0';
const SERIES_PREV = '#f47230';

function TreasuryChart({ members, year }: { members: any[]; year: number }) {
  const cur = useMemo(() => monthlyCollected(members, year), [members, year]);
  const prev = useMemo(() => monthlyCollected(members, year - 1), [members, year]);
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(1, ...cur, ...prev);
  const cumCur = cur.reduce((a: number[], v, i) => [...a, (a[i - 1] || 0) + v], []);
  const cumPrev = prev.reduce((a: number[], v, i) => [...a, (a[i - 1] || 0) + v], []);
  const totalCur = cumCur[11];
  const totalPrev = cumPrev[11];

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className={cardTitle}>Encaissements par mois</p>
          <p className="text-xs font-bold text-aaj-gray">
            Cotisations {year} : {fmtTnd(totalCur)} · {year - 1} : {fmtTnd(totalPrev)}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-aaj-dark">
            <span className="w-3 h-3 rounded-sm" style={{ background: SERIES_CUR }} /> {year}
          </span>
          <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-aaj-dark">
            <span className="w-3 h-3 rounded-sm" style={{ background: SERIES_PREV }} /> {year - 1}
          </span>
          <button
            onClick={() => setAsTable((v) => !v)}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-royal inline-flex items-center gap-1 hover:underline"
          >
            <Table2 size={12} /> {asTable ? 'Graphique' : 'Tableau'}
          </button>
        </div>
      </div>
      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] font-black uppercase tracking-widest text-aaj-gray border-b border-aaj-border">
                <th className="text-left p-2">Mois</th>
                <th className="text-right p-2">{year}</th>
                <th className="text-right p-2">Cumul {year}</th>
                <th className="text-right p-2">{year - 1}</th>
                <th className="text-right p-2">Cumul {year - 1}</th>
              </tr>
            </thead>
            <tbody className="font-bold">
              {MONTHS_FR.map((m, i) => (
                <tr key={m} className="border-b border-aaj-border/60">
                  <td className="p-2">{m}</td>
                  <td className="p-2 text-right">{cur[i] ? fmtTnd(cur[i]) : '—'}</td>
                  <td className="p-2 text-right text-aaj-gray">{fmtTnd(cumCur[i])}</td>
                  <td className="p-2 text-right">{prev[i] ? fmtTnd(prev[i]) : '—'}</td>
                  <td className="p-2 text-right text-aaj-gray">{fmtTnd(cumPrev[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <div className="flex items-end gap-1 sm:gap-2 h-44 border-b border-aaj-border pt-6">
            {MONTHS_FR.map((m, i) => (
              <div
                key={m}
                className={`relative flex-1 h-full flex items-end justify-center gap-[2px] rounded-t ${
                  hover === i ? 'bg-slate-50' : ''
                }`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
              >
                {[
                  [cur[i], SERIES_CUR],
                  [prev[i], SERIES_PREV],
                ].map(([v, color], k) => (
                  <div
                    key={k}
                    className="w-full max-w-[14px] rounded-t"
                    style={{
                      height: `${((v as number) / max) * 100}%`,
                      minHeight: (v as number) > 0 ? 2 : 0,
                      background: color as string,
                    }}
                  />
                ))}
                {hover === i && (
                  <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 z-10 whitespace-nowrap bg-white border border-aaj-border shadow-lg rounded px-3 py-2 text-[11px] font-bold text-aaj-dark pointer-events-none">
                    <p className="font-black uppercase tracking-widest text-[10px] mb-1">{m}</p>
                    <p className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm" style={{ background: SERIES_CUR }} />
                      {year} : {fmtTnd(cur[i])}{' '}
                      <span className="text-aaj-gray">(cumul {fmtTnd(cumCur[i])})</span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm" style={{ background: SERIES_PREV }} />
                      {year - 1} : {fmtTnd(prev[i])}{' '}
                      <span className="text-aaj-gray">(cumul {fmtTnd(cumPrev[i])})</span>
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-1 sm:gap-2 mt-1">
            {MONTHS_FR.map((m) => (
              <span key={m} className="flex-1 text-center text-[9px] font-bold text-aaj-gray">
                {m}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const voterOf = (m: any, year: string, currentYear: number) =>
  m.status === 'active' &&
  (!!m.cotisations?.[year]?.paid ||
    (year === String(currentYear) && isCotisationUpToDate(m.cotisations)));

export function ReportsPanel({
  members,
  tarifs,
  year,
  canArchive,
  onArchived,
}: {
  /** Adhérents non archivés (hors comptes techniques). */
  members: any[];
  tarifs: CotisationTarifs;
  year: string;
  canArchive: boolean;
  onArchived: (uids: string[]) => void;
}) {
  const currentYear = new Date().getFullYear();
  const y = Number(year);

  // ---- Reste à encaisser par catégorie
  const byCategory = useMemo(() => {
    const map = new Map<
      string,
      { category: string; members: number; paid: number; collected: number; remaining: number }
    >();
    for (const m of members) {
      if (m.status !== 'active') continue;
      const k = m.category || '';
      const row = map.get(k) || { category: k, members: 0, paid: 0, collected: 0, remaining: 0 };
      row.members++;
      const e = m.cotisations?.[year];
      if (e?.paid) {
        row.paid++;
        row.collected += num(e.amount);
      } else {
        row.remaining += tarifFor(tarifs, m.category) ?? 0;
      }
      map.set(k, row);
    }
    return [...map.values()].sort((a, b) => b.members - a.members);
  }, [members, tarifs, year]);

  // ---- AG
  const [agTitle, setAgTitle] = useState(`Assemblée générale ordinaire ${year}`);
  const [agDate, setAgDate] = useState('');
  const [quorumKey, setQuorumKey] = useState<(typeof QUORUM_RULES)[number]['key']>('half');
  const voters = members.filter((m) => voterOf(m, year, currentYear));
  const quorum = QUORUM_RULES.find((q) => q.key === quorumKey)!;
  const [busy, setBusy] = useState('');

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e: any) {
      alert(e?.message || 'Génération impossible.');
    } finally {
      setBusy('');
    }
  };

  const financialData = (): FinancialReportData => {
    const yearStart = Date.UTC(y, 0, 1);
    const yearEnd = Date.UTC(y + 1, 0, 1);
    const byMethod: FinancialReportData['byMethod'] = {};
    let collected = 0;
    let dons = 0;
    let paidCount = 0;
    let expected = 0;
    let notRenewed = 0;
    let newMembers = 0;
    for (const m of members) {
      const e = m.cotisations?.[year];
      const c = toMs(m.createdAt);
      if (c >= yearStart && c < yearEnd) newMembers++;
      if (m.status === 'active') expected += tarifFor(tarifs, m.category) ?? 0;
      dons += num(e?.don);
      if (e?.paid) {
        paidCount++;
        collected += num(e.amount);
        const k = e.method || '';
        byMethod[k] = byMethod[k] || { count: 0, total: 0 };
        byMethod[k].count++;
        byMethod[k].total += num(e.amount);
      } else if (m.cotisations?.[String(y - 1)]?.paid) {
        notRenewed++;
      }
    }
    return {
      year,
      totalMembers: members.length,
      paidCount,
      newMembers,
      notRenewed,
      collected,
      dons,
      expected,
      byMonth: monthlyCollected(members, y),
      byMethod,
      byCategory,
    };
  };

  // ---- Archivage suggéré : rien payé sur l'année et les deux précédentes,
  // inscrit depuis plus de deux ans.
  const archiveCandidates = useMemo(() => {
    const limit = Date.now() - 2 * 365 * 86_400_000;
    return members.filter((m) => {
      if (m.status === 'archived') return false;
      const c = toMs(m.createdAt);
      if (Number.isFinite(c) && c > limit) return false;
      return ![currentYear, currentYear - 1, currentYear - 2].some(
        (yy) => m.cotisations?.[String(yy)]?.paid
      );
    });
  }, [members, currentYear]);
  const [archSel, setArchSel] = useState<Set<string>>(new Set());
  const lastPaid = (m: any) =>
    Object.keys(m.cotisations || {})
      .filter((k) => m.cotisations[k]?.paid)
      .sort()
      .pop();

  const archiveSelected = async () => {
    const todo = archiveCandidates.filter((m) => archSel.has(m.uid));
    if (!todo.length) return;
    if (
      !window.confirm(
        `Archiver ${todo.length} adhérent(s) ?\n\nIls perdent l'accès à leur compte ; leurs données sont conservées et ils peuvent être restaurés depuis « Archivés ».`
      )
    )
      return;
    setBusy('archive');
    const done: string[] = [];
    for (const m of todo) {
      try {
        await api.update('users', m.uid, {
          status: 'archived',
          archivedAt: new Date().toISOString(),
        });
        done.push(m.uid);
      } catch (err) {
        console.error('archive', m.uid, err);
      }
    }
    setBusy('');
    setArchSel(new Set());
    onArchived(done);
    if (done.length < todo.length) alert(`${todo.length - done.length} archivage(s) en échec.`);
  };

  return (
    <div className="space-y-6">
      <TreasuryChart members={members} year={y} />

      <div className={card}>
        <p className={cardTitle}>Reste à encaisser {year} par catégorie</p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[10px] font-black uppercase tracking-widest text-aaj-gray border-b border-aaj-border">
                <th className="text-left p-2">Catégorie</th>
                <th className="text-right p-2">Actifs</th>
                <th className="text-right p-2">À jour</th>
                <th className="text-left p-2 w-40">Taux</th>
                <th className="text-right p-2">Encaissé</th>
                <th className="text-right p-2">Reste (tarif)</th>
              </tr>
            </thead>
            <tbody className="font-bold">
              {byCategory.map((c) => {
                const pct = c.members ? Math.round((c.paid / c.members) * 100) : 0;
                return (
                  <tr key={c.category} className="border-b border-aaj-border/60">
                    <td className="p-2">{c.category || 'Sans catégorie'}</td>
                    <td className="p-2 text-right">{c.members}</td>
                    <td className="p-2 text-right">{c.paid}</td>
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 h-1.5 bg-slate-100 rounded">
                          <div
                            className="h-1.5 rounded"
                            style={{ width: `${pct}%`, background: SERIES_CUR }}
                          />
                        </div>
                        <span className="w-9 text-right">{pct} %</span>
                      </div>
                    </td>
                    <td className="p-2 text-right">{fmtTnd(c.collected)}</td>
                    <td className="p-2 text-right text-amber-700">
                      {c.remaining
                        ? fmtTnd(c.remaining)
                        : c.paid < c.members
                          ? 'tarif non défini'
                          : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className={card}>
          <p className={`${cardTitle} flex items-center gap-2`}>
            <Users size={14} /> Assemblée générale — liste d&apos;émargement
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={labelCls}>Intitulé</label>
              <input
                className={inputCls}
                value={agTitle}
                onChange={(e) => setAgTitle(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Date</label>
              <input
                type="date"
                className={inputCls}
                value={agDate}
                onChange={(e) => setAgDate(e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Quorum</label>
              <select
                className={inputCls}
                value={quorumKey}
                onChange={(e) => setQuorumKey(e.target.value as typeof quorumKey)}
              >
                {QUORUM_RULES.map((q) => (
                  <option key={q.key} value={q.key}>
                    {q.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs font-bold text-aaj-dark">
            {voters.length} adhérent(s) à jour {year} (droit de vote) · quorum :{' '}
            <span className="text-aaj-royal">{quorum.compute(voters.length)}</span>
          </p>
          <button
            className={btnDark}
            disabled={!!busy || voters.length === 0}
            onClick={() =>
              run('ag', () =>
                downloadAttendanceSheet({ voters, title: agTitle, date: agDate, year, quorum })
              )
            }
          >
            {busy === 'ag' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <FileText size={12} />
            )}
            Liste d&apos;émargement (PDF)
          </button>
        </div>

        <div className={card}>
          <p className={`${cardTitle} flex items-center gap-2`}>
            <FileText size={14} /> Rapport financier {year}
          </p>
          <p className="text-xs font-bold text-aaj-gray">
            Synthèse pour l&apos;assemblée générale : adhérents, nouveaux, non-renouvellements,
            encaissements par mois et par mode, dons, recouvrement par catégorie.
          </p>
          <button
            className={btnDark}
            disabled={!!busy}
            onClick={() => run('fin', () => downloadFinancialReport(financialData()))}
          >
            {busy === 'fin' ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <FileText size={12} />
            )}
            Rapport financier (PDF)
          </button>
        </div>
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={`${cardTitle} flex items-center gap-2`}>
            <Archive size={14} /> Archivage suggéré ({archiveCandidates.length})
          </p>
          {canArchive && archiveCandidates.length > 0 && (
            <div className="flex gap-2">
              <button
                className={btnLight}
                onClick={() =>
                  setArchSel(
                    archSel.size === archiveCandidates.length
                      ? new Set()
                      : new Set(archiveCandidates.map((m) => m.uid))
                  )
                }
              >
                {archSel.size === archiveCandidates.length
                  ? 'Tout désélectionner'
                  : 'Tout sélectionner'}
              </button>
              <button
                className={btnDark}
                disabled={!!busy || archSel.size === 0}
                onClick={archiveSelected}
              >
                {busy === 'archive' && <Loader2 size={12} className="animate-spin" />}
                Archiver ({archSel.size})
              </button>
            </div>
          )}
        </div>
        <p className="text-xs font-bold text-aaj-gray">
          Adhérents inscrits depuis plus de deux ans sans aucune cotisation réglée en{' '}
          {currentYear - 2}, {currentYear - 1} ni {currentYear}.
        </p>
        {archiveCandidates.length > 0 && (
          <ul className="divide-y divide-aaj-border border border-aaj-border rounded max-h-80 overflow-y-auto">
            {archiveCandidates.map((m) => (
              <li key={m.uid} className="flex items-center gap-3 px-3 py-2">
                {canArchive && (
                  <input
                    type="checkbox"
                    checked={archSel.has(m.uid)}
                    onChange={() =>
                      setArchSel((s) => {
                        const n = new Set(s);
                        if (n.has(m.uid)) n.delete(m.uid);
                        else n.add(m.uid);
                        return n;
                      })
                    }
                  />
                )}
                <span className="text-xs font-black uppercase tracking-tight flex-1 truncate">
                  {m.displayName}
                </span>
                <span className="text-[10px] font-bold text-aaj-gray">
                  {lastPaid(m) ? `Dernière cotisation : ${lastPaid(m)}` : 'Aucune cotisation'}
                  {m.status === 'suspended' ? ' · suspendu' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ========================================================= Notes internes */

export function NoteModal({
  member,
  note,
  onCancel,
  onSaved,
}: {
  member: any;
  note?: MemberNote;
  onCancel: () => void;
  onSaved: (n: MemberNote | null) => void;
}) {
  const [text, setText] = useState(note?.note || '');
  const [remindAt, setRemindAt] = useState(note?.remindAt || '');
  const [saving, setSaving] = useState(false);
  const save = async (clear = false) => {
    setSaving(true);
    try {
      const r = await api.saveMemberNote(
        member.uid,
        clear ? { note: '', remindAt: null } : { note: text, remindAt: remindAt || null }
      );
      onSaved(r.item);
    } catch (e: any) {
      alert(e?.message || 'Enregistrement impossible.');
      setSaving(false);
    }
  };
  return (
    <Modal title={`Note interne — ${member.displayName}`} onClose={onCancel}>
      <div className="space-y-4">
        <p className="text-xs font-bold text-aaj-gray">
          Visible uniquement par les gestionnaires des adhésions, jamais par l&apos;adhérent.
        </p>
        <div>
          <label className={labelCls}>Note</label>
          <textarea
            className={`${inputCls} min-h-[110px]`}
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            placeholder="Ex. : a promis de régler fin janvier par virement"
          />
        </div>
        <div>
          <label className={labelCls}>Me le rappeler le (facultatif)</label>
          <input
            type="date"
            className={inputCls}
            value={remindAt}
            onChange={(e) => setRemindAt(e.target.value)}
          />
        </div>
        {note?.updatedName && (
          <p className="text-[10px] font-bold text-aaj-gray">
            Modifiée par {note.updatedName} le{' '}
            {new Date(note.updatedAt).toLocaleDateString('fr-FR')}
          </p>
        )}
        <div className="flex justify-between gap-2">
          {note ? (
            <button
              className={`${btnLight} text-red-600`}
              disabled={saving}
              onClick={() => save(true)}
            >
              Supprimer la note
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button className={btnLight} onClick={onCancel}>
              Annuler
            </button>
            <button
              className={btnDark}
              disabled={saving || (!text.trim() && !remindAt)}
              onClick={() => save()}
            >
              {saving && <Loader2 size={12} className="animate-spin" />} Enregistrer
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ================================================================ WhatsApp */

/** Numéro international pour wa.me (8 chiffres tunisiens → +216). */
export const whatsappNumber = (phone: unknown): string | null => {
  let d = String(phone ?? '').replace(/\D+/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 8) d = `216${d}`;
  return d.length >= 10 && d.length <= 15 ? d : null;
};

export interface PaymentInfo {
  rib?: string;
  bankName?: string;
}

export const loadPaymentInfo = async (): Promise<PaymentInfo> => {
  try {
    const snap = await getDoc(doc(db, 'config', 'pageComite'));
    if (!snap.exists()) return {};
    const data: any = snap.data();
    const c = data?.content || data || {};
    return { rib: c.rib || undefined, bankName: c.bankName || undefined };
  } catch {
    return {};
  }
};

export const whatsappUrl = (
  m: any,
  year: string,
  amount: number | undefined,
  info: PaymentInfo
): string | null => {
  const n = whatsappNumber(m.mobile || m.phone);
  if (!n) return null;
  const first = m.firstName || (m.displayName || '').split(' ')[0] || '';
  const site = typeof window !== 'undefined' ? window.location.origin : 'https://aaj-web.com';
  const lines = [
    `Bonjour ${first},`,
    `Sauf erreur, votre cotisation AAJ ${year}${amount ? ` (${amount} DT)` : ''} n'est pas encore réglée.`,
    info.rib ? `Virement${info.bankName ? ` (${info.bankName})` : ''} : RIB ${info.rib}` : '',
    `Après paiement, vous pouvez le déclarer depuis votre espace : ${site}/espace-adherents`,
    'Merci ! — Le trésorier de l’AAJ',
  ].filter(Boolean);
  return `https://wa.me/${n}?text=${encodeURIComponent(lines.join('\n'))}`;
};

/* ============================================================ E-mail groupé */

export function GroupEmailModal({
  recipients,
  onCancel,
  onSent,
}: {
  recipients: any[];
  onCancel: () => void;
  onSent: (queued: number) => void;
}) {
  const withEmail = recipients.filter((m) => /\S+@\S+\.\S+/.test(m.email || ''));
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('Bonjour {prenom},\n\n\n\nL’équipe AAJ');
  const [sending, setSending] = useState(false);
  const send = async () => {
    if (!window.confirm(`Envoyer cet e-mail à ${withEmail.length} adhérent(s) ?`)) return;
    setSending(true);
    try {
      const r = await api.sendGroupEmail({ uids: withEmail.map((m) => m.uid), subject, body });
      onSent(r.queued);
    } catch (e: any) {
      alert(e?.message || 'Envoi impossible.');
      setSending(false);
    }
  };
  return (
    <Modal title={`E-mail groupé — ${withEmail.length} destinataire(s)`} onClose={onCancel} wide>
      <div className="space-y-4">
        <p className="text-xs font-bold text-aaj-gray">
          Destinataires : la sélection en cours, sinon la liste filtrée.{' '}
          {recipients.length !== withEmail.length &&
            `${recipients.length - withEmail.length} sans adresse e-mail valide ignoré(s). `}
          Variables : <code>{'{prenom}'}</code>, <code>{'{nom}'}</code>.
        </p>
        <div className="max-h-20 overflow-y-auto text-[10px] font-bold text-aaj-gray border border-aaj-border rounded p-2">
          {withEmail.map((m) => m.displayName).join(' · ')}
        </div>
        <div>
          <label className={labelCls}>Objet</label>
          <input
            className={inputCls}
            value={subject}
            maxLength={200}
            onChange={(e) => setSubject(e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Message</label>
          <textarea
            className={`${inputCls} min-h-[220px] font-normal`}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </div>
        <div className="flex justify-end gap-2">
          <button className={btnLight} onClick={onCancel}>
            Annuler
          </button>
          <button
            className={btnDark}
            disabled={sending || !subject.trim() || !body.trim() || withEmail.length === 0}
            onClick={send}
          >
            {sending ? <Loader2 size={12} className="animate-spin" /> : <Mail size={12} />} Envoyer
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ======================================================= Modèles d'e-mails */

type TplKey = 'reminder' | 'overdue' | 'grace' | 'receipt';
const TEMPLATE_DEFS: { key: TplKey; label: string; hint: string; vars: string }[] = [
  {
    key: 'reminder',
    label: 'Rappel de décembre (année suivante)',
    hint: 'Envoyé automatiquement en décembre, avant l’échéance du 1er janvier.',
    vars: '{prenom} {nom} {annee} {lien} {contacts} {paiement}',
  },
  {
    key: 'overdue',
    label: 'Relance manuelle (cotisation échue)',
    hint: 'Envoyée par le bouton « Relancer ».',
    vars: '{prenom} {nom} {annee} {lien} {contacts} {paiement}',
  },
  {
    key: 'grace',
    label: 'Dernier rappel de mars (fin du délai de grâce)',
    hint: 'Envoyé automatiquement une fois en mars.',
    vars: '{prenom} {nom} {annee} {lien} {contacts} {paiement}',
  },
  {
    key: 'receipt',
    label: 'Reçu de cotisation',
    hint: 'Le tableau du reçu est ajouté à la place de {details} (ou à la fin).',
    vars: '{prenom} {nom} {annee} {montant} {recu} {lien} {details}',
  },
];

interface TemplatesDoc {
  reminder?: { subject?: string; body?: string };
  overdue?: { subject?: string; body?: string };
  grace?: { subject?: string; body?: string };
  receipt?: { subject?: string; body?: string };
  decemberEnabled?: boolean;
  decemberStartDay?: number;
  graceEnabled?: boolean;
  graceStartDay?: number;
  graceEndDay?: number;
}

export function TemplatesPanel({ canEdit }: { canEdit: boolean }) {
  const [tpl, setTpl] = useState<TemplatesDoc | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    getDoc(doc(db, 'config', 'emailTemplates'))
      .then((s) => setTpl(s.exists() ? (s.data() as TemplatesDoc) : {}))
      .catch(() => setTpl({}));
  }, []);
  if (!tpl) return <Loader2 className="animate-spin text-aaj-royal" />;

  const setField = (k: TplKey, f: 'subject' | 'body', v: string) =>
    setTpl((t) => ({ ...t, [k]: { ...(t?.[k] || {}), [f]: v } }));
  const setOpt = (k: keyof TemplatesDoc, v: any) => setTpl((t) => ({ ...t, [k]: v }));
  const dec = tpl.decemberEnabled !== false;
  const grace = tpl.graceEnabled !== false;

  const save = async () => {
    const gs = Number(tpl.graceStartDay ?? 1);
    const ge = Number(tpl.graceEndDay ?? 15);
    if (ge < gs) {
      setMsg('Le jour de fin du rappel de mars doit suivre le jour de début.');
      return;
    }
    setSaving(true);
    setMsg('');
    try {
      const { id: _id, updatedAt: _u, ...rest } = tpl as any;
      await setDoc(
        doc(db, 'config', 'emailTemplates'),
        { ...rest, updatedAt: serverTimestamp() },
        { merge: true }
      );
      setMsg('Modèles enregistrés.');
    } catch (e: any) {
      setMsg(`Erreur : ${e?.message || 'enregistrement impossible'}.`);
    } finally {
      setSaving(false);
    }
  };

  const dayInput = (k: keyof TemplatesDoc, def: number, disabled: boolean) => (
    <input
      type="number"
      min={1}
      max={31}
      disabled={!canEdit || disabled}
      value={(tpl[k] as number | undefined) ?? def}
      onChange={(e) => setOpt(k, Number(e.target.value))}
      className="w-16 px-2 py-1.5 border border-aaj-border rounded text-sm font-bold text-center disabled:bg-slate-50"
    />
  );

  return (
    <div className="space-y-6 max-w-4xl">
      <div className={card}>
        <p className={cardTitle}>Rappels automatiques</p>
        <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-aaj-dark">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={dec}
            onChange={(e) => setOpt('decemberEnabled', e.target.checked)}
          />
          Rappel de décembre, à partir du {dayInput('decemberStartDay', 24, !dec)} décembre
        </label>
        <label className="flex flex-wrap items-center gap-2 text-xs font-bold text-aaj-dark">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={grace}
            onChange={(e) => setOpt('graceEnabled', e.target.checked)}
          />
          Dernier rappel de mars, du {dayInput('graceStartDay', 1, !grace)} au{' '}
          {dayInput('graceEndDay', 15, !grace)} mars
        </label>
        <p className="text-[10px] font-bold text-aaj-gray">
          Chaque adhérent reçoit chaque rappel au plus une fois par an.
        </p>
      </div>

      {TEMPLATE_DEFS.map((d) => (
        <div key={d.key} className={card}>
          <div>
            <p className={cardTitle}>{d.label}</p>
            <p className="text-[10px] font-bold text-aaj-gray">
              {d.hint} Laisser vide pour garder le texte par défaut. Variables :{' '}
              <code>{d.vars}</code>
            </p>
          </div>
          <input
            className={inputCls}
            disabled={!canEdit}
            placeholder="Objet (vide = objet par défaut)"
            value={tpl[d.key]?.subject || ''}
            onChange={(e) => setField(d.key, 'subject', e.target.value)}
          />
          <textarea
            className={`${inputCls} min-h-[130px] font-normal`}
            disabled={!canEdit}
            placeholder={'Bonjour {prenom},\n\n…\n\n{contacts}\n\nL’équipe AAJ'}
            value={tpl[d.key]?.body || ''}
            onChange={(e) => setField(d.key, 'body', e.target.value)}
          />
        </div>
      ))}

      {canEdit ? (
        <div className="flex items-center justify-end gap-3">
          {msg && <span className="text-xs font-bold text-aaj-gray">{msg}</span>}
          <button className={btnDark} disabled={saving} onClick={save}>
            {saving && <Loader2 size={12} className="animate-spin" />} Enregistrer les modèles
          </button>
        </div>
      ) : (
        <p className="text-xs font-bold text-aaj-gray">
          Seuls les administrateurs autorisés à modifier les paramètres peuvent changer ces modèles.
        </p>
      )}
    </div>
  );
}
