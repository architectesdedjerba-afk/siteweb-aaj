/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Onglet « Élections » de l'adhérent : calendrier, liste électorale et
 * réclamations, candidature, candidats, vote en ligne anonyme (avec reçu),
 * participation, résultats et archives.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  Loader2,
  ShieldCheck,
  UserCircle,
  Vote,
} from 'lucide-react';
import {
  downloadElectionMinutes,
  electionsApi,
  syncOpenParam,
  fmtDateTime,
  MODE_LABELS,
  PHASE_LABELS,
  PHASE_TONES,
} from '../../lib/elections';
import type { Election, ElectionCandidate } from '../../lib/elections';

const inputCls =
  'w-full px-3 py-2.5 border border-aaj-border rounded text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';
const btnDark =
  'px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:opacity-50 inline-flex items-center gap-2';
const btnLight =
  'px-4 py-2.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest hover:border-aaj-dark disabled:opacity-50 inline-flex items-center gap-2';
const card = 'border border-aaj-border rounded p-5 space-y-4 bg-white';
const h3 = 'text-[11px] font-black uppercase tracking-widest text-aaj-dark';

export const PhaseBadge = ({ phase }: { phase: Election['phase'] }) => (
  <span
    className={`inline-flex px-2.5 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest ${PHASE_TONES[phase]}`}
  >
    {PHASE_LABELS[phase]}
  </span>
);

const Photo = ({ c, size = 48 }: { c: ElectionCandidate; size?: number }) =>
  c.photoUrl ? (
    <img
      src={c.photoUrl}
      alt={c.name}
      className="rounded-full object-cover border border-aaj-border flex-shrink-0"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      className="rounded-full bg-slate-100 flex items-center justify-center text-aaj-gray flex-shrink-0"
      style={{ width: size, height: size }}
    >
      <UserCircle size={size * 0.55} />
    </span>
  );

/* ------------------------------------------------------------- Calendrier */

export function Timeline({ e }: { e: Election }) {
  const steps = [
    ...(e.candidacyStart
      ? [
          { key: 'candidacy', label: 'Candidatures', from: e.candidacyStart, to: e.candidacyEnd },
          { key: 'campaign', label: 'Campagne', from: e.candidacyEnd, to: e.votingStart },
        ]
      : []),
    { key: 'voting', label: 'Vote', from: e.votingStart, to: e.votingEnd },
    { key: 'published', label: 'Résultats', from: e.resultsAt || e.votingEnd, to: null },
  ];
  const order = ['upcoming', 'candidacy', 'campaign', 'voting', 'counting', 'published'];
  const cur = order.indexOf(e.phase === 'counting' ? 'published' : e.phase);
  return (
    <ol className="grid gap-2 sm:grid-cols-4">
      {steps.map((s) => {
        const idx = order.indexOf(s.key);
        const state =
          e.phase === 'counting' && s.key === 'published'
            ? 'current'
            : idx < cur
              ? 'done'
              : idx === cur
                ? 'current'
                : 'next';
        return (
          <li
            key={s.key}
            className={`rounded border px-3 py-2.5 ${
              state === 'current'
                ? 'border-aaj-royal bg-aaj-soft'
                : state === 'done'
                  ? 'border-aaj-border bg-slate-50'
                  : 'border-aaj-border bg-white'
            }`}
          >
            <p
              className={`text-[10px] font-black uppercase tracking-widest flex items-center gap-1 ${
                state === 'current'
                  ? 'text-aaj-royal'
                  : state === 'done'
                    ? 'text-aaj-gray'
                    : 'text-aaj-dark'
              }`}
            >
              {state === 'done' && <CheckCircle2 size={11} />}
              {s.label}
            </p>
            <p className="text-[10px] font-bold text-aaj-gray mt-0.5">
              {s.to
                ? `${fmtDateTime(s.from)} → ${fmtDateTime(s.to)}`
                : s.key === 'published' && !e.resultsAt
                  ? 'Après le dépouillement'
                  : fmtDateTime(s.from)}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

/* --------------------------------------------------------------- Résultats */

export function ResultsBlock({ e }: { e: Election }) {
  const r = e.results;
  if (!r?.positions) return null;
  return (
    <div className="space-y-4">
      <p className="text-xs font-bold text-aaj-dark">
        {r.voted} votant(s) sur {r.registered} inscrit(s) (
        {r.registered ? Math.round((r.voted / r.registered) * 100) : 0} %) · quorum {r.quorum} :{' '}
        <span className={r.quorumReached ? 'text-green-700' : 'text-red-600'}>
          {r.quorumReached ? 'atteint' : 'non atteint'}
        </span>
      </p>
      {r.positions.map((p) => {
        const max = Math.max(1, ...p.candidates.map((c) => c.votes));
        return (
          <div key={p.positionId} className="border border-aaj-border rounded p-4 space-y-2">
            <p className={h3}>
              {p.label} <span className="text-aaj-gray">· {p.seats} siège(s)</span>
            </p>
            {p.candidates.map((c) => (
              <div
                key={c.candidateId}
                className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3"
              >
                <span
                  className={`text-xs truncate ${c.elected ? 'font-black' : 'font-bold text-aaj-gray'}`}
                >
                  {c.name}
                </span>
                <div className="h-2 bg-slate-100 rounded">
                  <div
                    className="h-2 rounded"
                    style={{
                      width: `${(c.votes / max) * 100}%`,
                      background: c.elected ? '#257de0' : '#94a3b8',
                    }}
                  />
                </div>
                <span className="text-xs font-black whitespace-nowrap">
                  {c.votes} voix{' '}
                  {c.elected && (
                    <span className="ml-1 inline-flex items-center gap-1 text-green-700">
                      <Award size={12} /> Élu(e)
                    </span>
                  )}
                  {c.tie && <span className="ml-1 text-orange-700">Égalité</span>}
                </span>
              </div>
            ))}
            <p className="text-[10px] font-bold text-aaj-gray">
              Blancs : {p.blank} · Nuls : {p.null}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/* ================================================================== Détail */

function ElectionDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [e, setE] = useState<Election | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(
    () =>
      electionsApi
        .get(id)
        .then((r) => setE(r.item))
        .catch((x) => setErr(x?.message || 'Élection introuvable.')),
    [id]
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (err) return <p className="text-sm font-bold text-red-600">{err}</p>;
  if (!e) return <Loader2 className="animate-spin text-aaj-royal" />;
  const me = e.me!;
  const byPos = (pid: string) => (e.candidates || []).filter((c) => c.positionId === pid);

  return (
    <div className="space-y-6">
      <button
        onClick={onBack}
        className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark inline-flex items-center gap-1"
      >
        <ArrowLeft size={12} /> Toutes les élections
      </button>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tighter">{e.title}</h2>
          <PhaseBadge phase={e.phase} />
        </div>
        <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
          {MODE_LABELS[e.mode]}
          {e.round > 1 ? ` · ${e.round}e tour` : ''}
        </p>
        {e.description && (
          <p className="text-sm text-aaj-gray whitespace-pre-line">{e.description}</p>
        )}
      </div>
      <Timeline e={e} />

      <MySituation e={e} onChanged={load} />

      {e.phase === 'voting' && e.mode !== 'hall' && me.onList && !me.voted && (
        <VoteForm e={e} onVoted={load} />
      )}

      {e.phase === 'candidacy' && <CandidacyBox e={e} onChanged={load} />}

      {e.phase === 'published' && (
        <div className={card}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={h3}>Résultats</p>
            <button
              className={btnLight}
              onClick={() => downloadElectionMinutes(e).catch((x) => alert(x.message))}
            >
              <FileText size={12} /> Procès-verbal (PDF)
            </button>
          </div>
          <ResultsBlock e={e} />
        </div>
      )}

      {!!e.candidates?.length && e.phase !== 'published' && (
        <div className={card}>
          <p className={h3}>Candidats</p>
          {e.positions.map((p) => (
            <div key={p.id} className="space-y-2">
              <p className="text-xs font-black uppercase tracking-widest text-aaj-royal">
                {p.label} <span className="text-aaj-gray">· {p.seats} siège(s)</span>
              </p>
              {byPos(p.id).length === 0 ? (
                <p className="text-xs font-bold text-aaj-gray">
                  Aucun candidat recevable pour l&apos;instant.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {byPos(p.id).map((c) => (
                    <CandidateCard key={c.id} c={c} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <ElectoralList e={e} onChanged={load} />
    </div>
  );
}

function CandidateCard({ c }: { c: ElectionCandidate }) {
  const [open, setOpen] = useState(false);
  const long = (c.statement || '').length > 220;
  return (
    <div className="border border-aaj-border rounded p-4 flex gap-3">
      <Photo c={c} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-black uppercase tracking-tight">{c.name}</p>
        <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest">
          {[c.category, c.licenseNumber && `Mat. ${c.licenseNumber}`].filter(Boolean).join(' · ')}
        </p>
        {c.statement && (
          <p className="mt-2 text-xs text-aaj-dark whitespace-pre-line">
            {open || !long ? c.statement : `${c.statement.slice(0, 220)}…`}
          </p>
        )}
        {long && (
          <button
            onClick={() => setOpen((v) => !v)}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-royal mt-1"
          >
            {open ? 'Réduire' : 'Lire la profession de foi'}
          </button>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------- Ma situation */

function MySituation({ e, onChanged: _onChanged }: { e: Election; onChanged: () => void }) {
  const me = e.me!;
  const [code, setCode] = useState('');
  const [check, setCheck] = useState<null | boolean>(null);
  const [busy, setBusy] = useState(false);
  const verify = async () => {
    setBusy(true);
    try {
      setCheck((await electionsApi.checkReceipt(e.id, code.trim())).counted);
    } catch (x: any) {
      alert(x?.message || 'Vérification impossible.');
    } finally {
      setBusy(false);
    }
  };
  let msg: string;
  let tone = 'border-aaj-border bg-slate-50 text-aaj-dark';
  if (!me.onList) {
    msg =
      e.phase === 'voting' || e.phase === 'counting' || e.phase === 'published'
        ? "Vous n'êtes pas inscrit(e) sur la liste électorale de ce scrutin."
        : "Vous n'êtes pas (encore) sur la liste électorale : seuls les adhérents à jour de cotisation peuvent voter. Une erreur ? Faites une réclamation ci-dessous.";
    tone = 'border-amber-200 bg-amber-50 text-amber-800';
  } else if (me.voted) {
    msg =
      me.channel === 'hall'
        ? 'Vous avez émargé et voté en salle.'
        : 'Vous avez voté en ligne. Merci !';
    tone = 'border-green-200 bg-green-50 text-green-800';
  } else if (e.phase === 'voting') {
    msg =
      e.mode === 'hall'
        ? 'Vous êtes électeur : le vote a lieu en salle, pensez à émarger.'
        : 'Vous êtes électeur : votez ci-dessous.';
    tone = 'border-aaj-royal/30 bg-aaj-soft text-aaj-royal';
  } else {
    msg = 'Vous êtes inscrit(e) sur la liste électorale.';
  }
  return (
    <div className={`border rounded p-4 space-y-3 ${tone}`}>
      <p className="text-xs font-black flex items-center gap-2">
        <ShieldCheck size={14} /> {msg}
      </p>
      {e.turnout && (
        <p className="text-[11px] font-bold">
          Participation : {e.turnout.voted} / {e.turnout.registered} · quorum {e.turnout.quorum}
        </p>
      )}
      {me.voted && me.channel === 'online' && (
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label className={labelCls}>Vérifier mon reçu de vote</label>
            <input
              className={`${inputCls} w-44 uppercase`}
              placeholder="XXXXX-XXXXX"
              value={code}
              onChange={(x) => setCode(x.target.value)}
            />
          </div>
          <button className={btnLight} disabled={busy || code.trim().length < 5} onClick={verify}>
            Vérifier
          </button>
          {check !== null && (
            <span className={`text-xs font-black ${check ? 'text-green-700' : 'text-red-600'}`}>
              {check ? 'Bulletin bien compté dans l’urne.' : 'Code inconnu.'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------- Vote */

function VoteForm({ e, onVoted }: { e: Election; onVoted: () => void }) {
  const [sel, setSel] = useState<Record<string, number[]>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState('');
  const cands = e.candidates || [];
  const toggle = (pid: string, seats: number, cid: number) =>
    setSel((s) => {
      const cur = s[pid] || [];
      if (cur.includes(cid)) return { ...s, [pid]: cur.filter((x) => x !== cid) };
      if (seats === 1) return { ...s, [pid]: [cid] };
      if (cur.length >= seats) return s;
      return { ...s, [pid]: [...cur, cid] };
    });
  const submit = async () => {
    setBusy(true);
    try {
      const r = await electionsApi.vote(e.id, sel);
      setReceipt(r.receipt);
      setConfirm(false);
    } catch (x: any) {
      alert(x?.message || 'Vote impossible.');
    } finally {
      setBusy(false);
    }
  };
  const name = (cid: number) => cands.find((c) => c.id === cid)?.name || '';

  if (receipt) {
    return (
      <div className="border-2 border-green-300 bg-green-50 rounded p-6 space-y-3 text-center">
        <CheckCircle2 size={40} className="mx-auto text-green-600" />
        <p className="text-lg font-black uppercase tracking-tight text-green-800">A voté !</p>
        <p className="text-xs font-bold text-green-900">
          Votre bulletin est enregistré de façon anonyme. Notez votre reçu : il permet de vérifier
          que votre bulletin est compté, sans révéler votre choix. Il ne sera plus affiché.
        </p>
        <p className="inline-flex items-center gap-3 text-2xl font-black tracking-[4px] text-aaj-dark bg-white border border-green-200 rounded px-5 py-3">
          {receipt}
          <button
            onClick={() => navigator.clipboard?.writeText(receipt)}
            className="text-aaj-gray hover:text-aaj-dark"
            title="Copier"
          >
            <Copy size={16} />
          </button>
        </p>
        <div>
          <button className={btnDark} onClick={onVoted}>
            J&apos;ai noté mon reçu
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="border-2 border-aaj-royal/40 rounded p-5 space-y-5 bg-white">
      <p className={`${h3} flex items-center gap-2 text-aaj-royal`}>
        <Vote size={14} /> Bulletin de vote
      </p>
      <p className="text-xs font-bold text-aaj-gray">
        Cochez vos choix (au plus le nombre de sièges). Un poste laissé sans choix compte comme vote
        blanc. Le vote est définitif et anonyme. Clôture : {fmtDateTime(e.votingEnd)}.
      </p>
      {e.positions.map((p) => {
        const list = cands.filter((c) => c.positionId === p.id);
        const cur = sel[p.id] || [];
        return (
          <fieldset key={p.id} className="border border-aaj-border rounded p-4 space-y-2">
            <legend className="px-2 text-[11px] font-black uppercase tracking-widest">
              {p.label} — {p.seats > 1 ? `jusqu’à ${p.seats} choix` : '1 choix'}{' '}
              <span className="text-aaj-gray">
                ({cur.length}/{p.seats})
              </span>
            </legend>
            {list.length === 0 && (
              <p className="text-xs font-bold text-aaj-gray">Aucun candidat.</p>
            )}
            {list.map((c) => {
              const checked = cur.includes(c.id);
              const disabled = !checked && p.seats > 1 && cur.length >= p.seats;
              return (
                <label
                  key={c.id}
                  className={`flex items-center gap-3 rounded border px-3 py-2 cursor-pointer ${
                    checked ? 'border-aaj-royal bg-aaj-soft' : 'border-aaj-border'
                  } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <input
                    type={p.seats === 1 ? 'radio' : 'checkbox'}
                    name={`pos-${p.id}`}
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(p.id, p.seats, c.id)}
                    onClick={() => p.seats === 1 && checked && toggle(p.id, p.seats, c.id)}
                    className="w-4 h-4 accent-aaj-royal"
                  />
                  <Photo c={c} size={32} />
                  <span className="text-sm font-black uppercase tracking-tight">{c.name}</span>
                </label>
              );
            })}
          </fieldset>
        );
      })}
      {!confirm ? (
        <button className={btnDark} onClick={() => setConfirm(true)}>
          Valider mon vote
        </button>
      ) : (
        <div className="border border-amber-300 bg-amber-50 rounded p-4 space-y-3">
          <p className="text-xs font-black text-amber-900">Confirmez votre vote (définitif) :</p>
          <ul className="text-xs font-bold text-aaj-dark space-y-1">
            {e.positions.map((p) => (
              <li key={p.id}>
                {p.label} :{' '}
                {(sel[p.id] || []).length ? (
                  (sel[p.id] || []).map(name).join(', ')
                ) : (
                  <em>vote blanc</em>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button className={btnLight} disabled={busy} onClick={() => setConfirm(false)}>
              Modifier
            </button>
            <button
              className={`${btnDark} bg-green-700 hover:bg-green-800`}
              disabled={busy}
              onClick={submit}
            >
              {busy && <Loader2 size={12} className="animate-spin" />} Je confirme mon vote
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- Candidature */

function CandidacyBox({ e, onChanged }: { e: Election; onChanged: () => void }) {
  const me = e.me!;
  const active = me.candidacies.filter((c) => c.status === 'pending' || c.status === 'accepted');
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(e.positions[0]?.id || '');
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const STATUS: Record<string, string> = {
    pending: 'En cours d’examen',
    accepted: 'Recevable',
    rejected: 'Non retenue',
    withdrawn: 'Retirée',
  };
  const submit = async () => {
    setBusy(true);
    try {
      await electionsApi.apply(e.id, pos, statement);
      setOpen(false);
      setStatement('');
      onChanged();
    } catch (x: any) {
      alert(x?.message || 'Candidature impossible.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={h3}>Ma candidature</p>
        {me.canApply && !open && (
          <button className={btnDark} onClick={() => setOpen(true)}>
            Me porter candidat(e)
          </button>
        )}
      </div>
      <p className="text-xs font-bold text-aaj-gray">
        Candidatures jusqu’au {fmtDateTime(e.candidacyEnd)}.{' '}
        {!me.canApply && 'Seuls les adhérents à jour de cotisation peuvent se porter candidats.'}
      </p>
      {me.candidacies.map((c) => (
        <div
          key={c.id}
          className="flex flex-wrap items-center justify-between gap-2 border border-aaj-border rounded px-3 py-2"
        >
          <span className="text-xs font-black">
            {e.positions.find((p) => p.id === c.positionId)?.label} · {STATUS[c.status]}
            {c.reviewNote ? ` — ${c.reviewNote}` : ''}
          </span>
          {(c.status === 'pending' || c.status === 'accepted') && (
            <button
              className="text-[10px] font-black uppercase tracking-widest text-red-600 hover:underline"
              onClick={async () => {
                if (!window.confirm('Retirer cette candidature ?')) return;
                await electionsApi.withdraw(e.id, c.id).catch((x) => alert(x.message));
                onChanged();
              }}
            >
              Retirer
            </button>
          )}
        </div>
      ))}
      {open && (
        <div className="space-y-3 border-t border-aaj-border pt-4">
          <div>
            <label className={labelCls}>Poste</label>
            <select className={inputCls} value={pos} onChange={(x) => setPos(x.target.value)}>
              {e.positions.map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                  disabled={active.some((c) => c.positionId === p.id)}
                >
                  {p.label} ({p.seats} siège(s))
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Profession de foi</label>
            <textarea
              className={`${inputCls} min-h-[160px] font-normal`}
              maxLength={5000}
              value={statement}
              onChange={(x) => setStatement(x.target.value)}
              placeholder="Présentez-vous, votre parcours et vos engagements pour l’association…"
            />
            <p className="text-[10px] font-bold text-aaj-gray mt-1">
              Votre photo de profil sera affichée. {statement.length}/5000
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <button className={btnLight} onClick={() => setOpen(false)}>
              Annuler
            </button>
            <button
              className={btnDark}
              disabled={busy || statement.trim().length < 20}
              onClick={submit}
            >
              {busy && <Loader2 size={12} className="animate-spin" />} Déposer ma candidature
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------- Liste électorale */

function ElectoralList({ e, onChanged }: { e: Election; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ name: string; category: string }[] | null>(null);
  const [q, setQ] = useState('');
  const [claim, setClaim] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && !items)
      electionsApi
        .voters(e.id)
        .then((r) => setItems(r.items))
        .catch(() => setItems([]));
  }, [open, items, e.id]);
  const filtered = useMemo(
    () => (items || []).filter((v) => v.name.toLowerCase().includes(q.toLowerCase())),
    [items, q]
  );
  const canClaim = !['counting', 'published', 'cancelled'].includes(e.phase);
  return (
    <div className={card}>
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between"
      >
        <span className={h3}>Liste électorale {e.votersFrozen ? '(arrêtée)' : '(provisoire)'}</span>
        <ChevronDown size={16} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-4">
          <p className="text-xs font-bold text-aaj-gray">
            Adhérents à jour de cotisation
            {e.referenceDate ? ` au ${new Date(e.referenceDate).toLocaleDateString('fr-FR')}` : ''}.
            {!e.votersFrozen && ' La liste est arrêtée à l’ouverture du vote.'}
          </p>
          {items === null ? (
            <Loader2 className="animate-spin text-aaj-royal" />
          ) : (
            <>
              <input
                className={inputCls}
                placeholder={`Rechercher parmi ${items.length} électeurs…`}
                value={q}
                onChange={(x) => setQ(x.target.value)}
              />
              <ul className="max-h-64 overflow-y-auto divide-y divide-aaj-border border border-aaj-border rounded">
                {filtered.map((v, i) => (
                  <li key={i} className="px-3 py-1.5 flex justify-between text-xs font-bold">
                    <span>{v.name}</span>
                    <span className="text-aaj-gray">{v.category}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {(e.myClaims || []).map((c) => (
            <div
              key={c.id}
              className="text-xs font-bold border border-aaj-border rounded px-3 py-2"
            >
              <p>Ma réclamation : {c.message}</p>
              <p className={c.status === 'resolved' ? 'text-green-700' : 'text-amber-700'}>
                {c.status === 'resolved'
                  ? `Traitée${c.response ? ` — ${c.response}` : ''}`
                  : 'En cours de traitement'}
              </p>
            </div>
          ))}
          {canClaim && (
            <div className="space-y-2">
              <label className={labelCls}>Réclamation (absence, erreur…)</label>
              <textarea
                className={`${inputCls} min-h-[70px] font-normal`}
                value={claim}
                onChange={(x) => setClaim(x.target.value)}
              />
              <button
                className={btnLight}
                disabled={busy || claim.trim().length < 5}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await electionsApi.claim(e.id, claim);
                    setClaim('');
                    onChanged();
                  } catch (x: any) {
                    alert(x?.message || 'Envoi impossible.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Envoyer la réclamation
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* =================================================================== Liste */

export function ElectionsView({ initialOpenId }: { initialOpenId?: string | null }) {
  const [items, setItems] = useState<Election[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId || null);
  useEffect(() => syncOpenParam(openId), [openId]);
  useEffect(() => {
    electionsApi
      .list()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, [openId]);
  useEffect(() => {
    if (initialOpenId) setOpenId(initialOpenId);
  }, [initialOpenId]);

  if (openId) return <ElectionDetail id={openId} onBack={() => setOpenId(null)} />;
  if (!items) return <Loader2 className="animate-spin text-aaj-royal" />;

  const visible = items.filter((e) => e.status !== 'draft');
  const current = visible.filter((e) => !['published', 'cancelled'].includes(e.phase));
  const archives = visible.filter((e) => ['published', 'cancelled'].includes(e.phase));

  const Card = ({ e }: { e: Election }) => (
    <button
      onClick={() => setOpenId(e.id)}
      className="text-left w-full border border-aaj-border rounded p-5 bg-white hover:border-aaj-royal transition-colors space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black uppercase tracking-tight">{e.title}</p>
        <PhaseBadge phase={e.phase} />
      </div>
      <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest">
        {e.positions.map((p) => p.label).join(' · ')}
      </p>
      <p className="text-xs font-bold text-aaj-dark">
        {e.phase === 'candidacy' && `Candidatures jusqu’au ${fmtDateTime(e.candidacyEnd)}`}
        {(e.phase === 'upcoming' || e.phase === 'campaign') &&
          `Vote le ${fmtDateTime(e.votingStart)}`}
        {e.phase === 'voting' && `Vote ouvert jusqu’au ${fmtDateTime(e.votingEnd)}`}
        {e.phase === 'counting' && 'Vote clos — dépouillement en cours'}
        {e.phase === 'published' && `Résultats publiés le ${fmtDateTime(e.publishedAt)}`}
        {e.phase === 'cancelled' && 'Scrutin annulé'}
      </p>
      {e.phase === 'voting' && e.me?.onList && !e.me.voted && e.mode !== 'hall' && (
        <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-green-700 text-white text-[10px] font-black uppercase tracking-widest">
          <Vote size={12} /> Voter maintenant
        </span>
      )}
      {e.me?.voted && (
        <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-green-700">
          <CheckCircle2 size={12} /> A voté
        </span>
      )}
    </button>
  );

  return (
    <div className="space-y-8">
      <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tighter">Élections</h2>
      {current.length === 0 ? (
        <p className="text-sm font-bold text-aaj-gray">Aucune élection en cours.</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {current.map((e) => (
            <Card key={e.id} e={e} />
          ))}
        </div>
      )}
      {archives.length > 0 && (
        <div className="space-y-3">
          <p className={h3}>Archives</p>
          <div className="grid gap-4 md:grid-cols-2">
            {archives.map((e) => (
              <Card key={e.id} e={e} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
