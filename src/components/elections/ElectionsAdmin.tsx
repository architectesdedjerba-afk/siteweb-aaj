/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Gérer les élections » : création (calendrier, postes, mode, quorum),
 * recevabilité des candidatures, liste électorale et réclamations,
 * émargement en salle avec quorum en direct, saisie des votes papier,
 * dépouillement, second tour, publication et procès-verbal.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  downloadElectionMinutes,
  electionsApi,
  syncOpenParam,
  fmtDateTime,
  fromLocalInput,
  MODE_LABELS,
  QUORUM_LABELS,
  toLocalInput,
} from '../../lib/elections';
import type {
  Election,
  ElectionAdmin,
  ElectionInput,
  ElectionMode,
  ElectionPosition,
  QuorumRuleKey,
} from '../../lib/elections';
import { PhaseBadge, ResultsBlock, Timeline } from './ElectionsView';

const inputCls =
  'w-full px-3 py-2.5 border border-aaj-border rounded text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal disabled:bg-slate-50';
const labelCls = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';
const btnDark =
  'px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:opacity-50 inline-flex items-center gap-2';
const btnLight =
  'px-4 py-2.5 rounded border border-aaj-border bg-white text-[10px] font-black uppercase tracking-widest hover:border-aaj-dark disabled:opacity-50 inline-flex items-center gap-2';
const card = 'border border-aaj-border rounded p-5 space-y-4 bg-white';
const h3 = 'text-[11px] font-black uppercase tracking-widest text-aaj-dark';

const errMsg = (x: any) => alert(x?.message || 'Opération impossible.');

/* ============================================================== Éditeur */

function ElectionForm({
  initial,
  locked,
  onSaved,
  onCancel,
}: {
  initial?: Election;
  locked?: boolean;
  onSaved: (e: Election) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({
    title: initial?.title || `Élection du bureau ${new Date().getFullYear() + 1}`,
    description: initial?.description || '',
    status: initial?.status || 'draft',
    mode: (initial?.mode || 'online') as ElectionMode,
    quorumRule: (initial?.quorumRule || 'half') as QuorumRuleKey,
    referenceDate: initial?.referenceDate || '',
    withCandidacy: initial ? !!initial.candidacyStart : true,
    candidacyStart: toLocalInput(initial?.candidacyStart),
    candidacyEnd: toLocalInput(initial?.candidacyEnd),
    votingStart: toLocalInput(initial?.votingStart),
    votingEnd: toLocalInput(initial?.votingEnd),
    resultsAt: toLocalInput(initial?.resultsAt),
  });
  const [positions, setPositions] = useState<ElectionPosition[]>(
    initial?.positions || [
      { id: 'president', label: 'Président(e)', seats: 1 },
      { id: 'bureau', label: 'Membres du bureau', seats: 6 },
    ]
  );
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((s) => ({ ...s, [k]: v }));

  const save = async (status?: Election['status']) => {
    const input: ElectionInput = {
      title: f.title,
      description: f.description,
      status: status || f.status,
      mode: f.mode,
      quorumRule: f.quorumRule,
      referenceDate: f.referenceDate || null,
      candidacyStart: f.withCandidacy ? fromLocalInput(f.candidacyStart) : null,
      candidacyEnd: f.withCandidacy ? fromLocalInput(f.candidacyEnd) : null,
      votingStart: fromLocalInput(f.votingStart) || '',
      votingEnd: fromLocalInput(f.votingEnd) || '',
      resultsAt: fromLocalInput(f.resultsAt),
      positions,
    };
    setBusy(true);
    try {
      const r = initial
        ? await electionsApi.update(initial.id, input)
        : await electionsApi.create(input);
      onSaved(r.item);
    } catch (x) {
      errMsg(x);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card}>
      <p className={h3}>{initial ? 'Paramètres de l’élection' : 'Nouvelle élection'}</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className={labelCls}>Intitulé</label>
          <input
            className={inputCls}
            value={f.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </div>
        <div className="md:col-span-2">
          <label className={labelCls}>Présentation (facultatif)</label>
          <textarea
            className={`${inputCls} min-h-[80px] font-normal`}
            value={f.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Mode de scrutin</label>
          <select
            className={inputCls}
            value={f.mode}
            disabled={locked}
            onChange={(e) => set('mode', e.target.value)}
          >
            {Object.entries(MODE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Quorum</label>
          <select
            className={inputCls}
            value={f.quorumRule}
            onChange={(e) => set('quorumRule', e.target.value)}
          >
            {Object.entries(QUORUM_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={labelCls}>Date de référence de la liste électorale</label>
          <input
            type="date"
            className={inputCls}
            disabled={locked}
            value={f.referenceDate}
            onChange={(e) => set('referenceDate', e.target.value)}
          />
          <p className="text-[10px] font-bold text-aaj-gray mt-1">
            À jour de la cotisation de cette année (vide : année du vote). Délai de grâce jusqu’au
            31 mars.
          </p>
        </div>
        <div />
        <label className="md:col-span-2 flex items-center gap-2 text-xs font-bold">
          <input
            type="checkbox"
            disabled={locked}
            checked={f.withCandidacy}
            onChange={(e) => set('withCandidacy', e.target.checked)}
          />
          Appel à candidatures en ligne
        </label>
        {f.withCandidacy && (
          <>
            <div>
              <label className={labelCls}>Début des candidatures</label>
              <input
                type="datetime-local"
                className={inputCls}
                disabled={locked}
                value={f.candidacyStart}
                onChange={(e) => set('candidacyStart', e.target.value)}
              />
            </div>
            <div>
              <label className={labelCls}>Fin des candidatures</label>
              <input
                type="datetime-local"
                className={inputCls}
                disabled={locked}
                value={f.candidacyEnd}
                onChange={(e) => set('candidacyEnd', e.target.value)}
              />
            </div>
          </>
        )}
        <div>
          <label className={labelCls}>Ouverture du vote</label>
          <input
            type="datetime-local"
            className={inputCls}
            disabled={locked}
            value={f.votingStart}
            onChange={(e) => set('votingStart', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Clôture du vote</label>
          <input
            type="datetime-local"
            className={inputCls}
            value={f.votingEnd}
            onChange={(e) => set('votingEnd', e.target.value)}
          />
        </div>
        <div>
          <label className={labelCls}>Publication automatique des résultats (facultatif)</label>
          <input
            type="datetime-local"
            className={inputCls}
            value={f.resultsAt}
            onChange={(e) => set('resultsAt', e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-2">
        <p className={labelCls}>Postes à pourvoir</p>
        {positions.map((p, i) => (
          <div key={i} className="flex items-center gap-2">
            <input
              className={inputCls}
              value={p.label}
              disabled={locked}
              placeholder="Intitulé du poste"
              onChange={(e) =>
                setPositions((ps) =>
                  ps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x))
                )
              }
            />
            <input
              type="number"
              min={1}
              max={50}
              className={`${inputCls} w-24 text-center`}
              value={p.seats}
              disabled={locked}
              title="Nombre de sièges"
              onChange={(e) =>
                setPositions((ps) =>
                  ps.map((x, j) => (j === i ? { ...x, seats: Number(e.target.value) } : x))
                )
              }
            />
            <span className="text-[10px] font-bold text-aaj-gray">siège(s)</span>
            {!locked && positions.length > 1 && (
              <button
                className="text-aaj-gray hover:text-red-600"
                onClick={() => setPositions((ps) => ps.filter((_, j) => j !== i))}
              >
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {!locked && (
          <button
            className="text-[10px] font-black uppercase tracking-widest text-aaj-royal inline-flex items-center gap-1"
            onClick={() => setPositions((ps) => [...ps, { id: '', label: '', seats: 1 }])}
          >
            <Plus size={12} /> Ajouter un poste
          </button>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t border-aaj-border pt-4">
        <button className={btnLight} onClick={onCancel}>
          Annuler
        </button>
        {initial?.status === 'open' && initial.phase !== 'published' && (
          <button
            className={`${btnLight} text-red-600 mr-auto`}
            disabled={busy}
            onClick={() =>
              window.confirm('Annuler ce scrutin ? Il restera visible comme « annulé ».') &&
              void save('cancelled')
            }
          >
            Annuler le scrutin
          </button>
        )}
        {(!initial || initial.status === 'draft') && (
          <button className={btnLight} disabled={busy} onClick={() => save('draft')}>
            Enregistrer en brouillon
          </button>
        )}
        <button
          className={btnDark}
          disabled={busy}
          onClick={() => save(initial?.status === 'draft' || !initial ? 'open' : undefined)}
        >
          {busy && <Loader2 size={12} className="animate-spin" />}
          {!initial || initial.status === 'draft' ? 'Publier le calendrier' : 'Enregistrer'}
        </button>
      </div>
    </div>
  );
}

/* ================================================================ Gestion */

type Tab = 'candidates' | 'voters' | 'hall' | 'count' | 'settings';

function ElectionManage({ id, onBack }: { id: string; onBack: () => void }) {
  const [e, setE] = useState<ElectionAdmin | null>(null);
  const [tab, setTab] = useState<Tab>('candidates');
  const load = useCallback(
    () =>
      electionsApi
        .admin(id)
        .then((r) => {
          setE(r.item);
          hallCacheSave(r.item);
        })
        .catch((x) => {
          // Hors ligne (salle sans réseau) : on garde la dernière liste connue
          // au lieu d'afficher une alerte toutes les 10 secondes.
          if (isNetworkError(x)) {
            setE((cur) => cur || hallCacheLoad(id));
            return;
          }
          errMsg(x);
        }),
    [id]
  );
  useEffect(() => {
    void load();
  }, [load]);
  // Émargement : rafraîchi toutes les 10 s (plusieurs tablettes à l'entrée).
  useEffect(() => {
    if (tab !== 'hall') return;
    const t = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(t);
  }, [tab, load]);

  if (!e) return <Loader2 className="animate-spin text-aaj-royal" />;
  const pendingCands = e.candidates.filter((c) => c.status === 'pending').length;
  const openClaims = e.claims.filter((c) => c.status === 'open').length;
  const locked = ['voting', 'counting', 'published'].includes(e.phase);
  const tabs: [Tab, string][] = [
    ['candidates', `Candidatures${pendingCands ? ` (${pendingCands})` : ''}`],
    ['voters', `Liste électorale${openClaims ? ` (${openClaims})` : ''}`],
    ...(e.mode !== 'online' ? ([['hall', 'Émargement']] as [Tab, string][]) : []),
    ['count', 'Dépouillement'],
    ['settings', 'Paramètres'],
  ];
  const r = e.results;

  return (
    <div className="space-y-6">
      <button
        onClick={onBack}
        className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark inline-flex items-center gap-1"
      >
        <ArrowLeft size={12} /> Toutes les élections
      </button>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tighter">{e.title}</h2>
        <PhaseBadge phase={e.phase} />
      </div>
      <Timeline e={e} />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Inscrits', r.registered],
          [
            'Votants',
            `${r.voted}${e.mode === 'mixed' ? ` (${r.votedOnline} en ligne · ${r.votedHall} salle)` : ''}`,
          ],
          ['Participation', `${r.registered ? Math.round((r.voted / r.registered) * 100) : 0} %`],
          ['Quorum', `${r.quorum} — ${r.quorumReached ? 'atteint' : 'non atteint'}`],
        ].map(([l, v]) => (
          <div key={l as string} className="border border-aaj-border rounded p-4 bg-white">
            <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">{l}</p>
            <p
              className={`text-lg font-black ${l === 'Quorum' ? (r.quorumReached ? 'text-green-700' : 'text-amber-700') : ''}`}
            >
              {v}
            </p>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 border-b border-aaj-border">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 -mb-px ${
              tab === k
                ? 'border-aaj-royal text-aaj-royal'
                : 'border-transparent text-aaj-gray hover:text-aaj-dark'
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'candidates' && <CandidatesTab e={e} locked={locked} onChanged={load} />}
      {tab === 'voters' && <VotersTab e={e} onChanged={load} />}
      {tab === 'hall' && <HallTab e={e} onChanged={load} />}
      {tab === 'count' && <CountTab e={e} onChanged={load} />}
      {tab === 'settings' && (
        <ElectionForm
          initial={e}
          locked={locked}
          onSaved={() => void load()}
          onCancel={() => setTab('candidates')}
        />
      )}
    </div>
  );
}

function CandidatesTab({
  e,
  locked,
  onChanged,
}: {
  e: ElectionAdmin;
  locked: boolean;
  onChanged: () => void;
}) {
  const STATUS: Record<string, [string, string]> = {
    pending: ['En attente', 'text-amber-700'],
    accepted: ['Recevable', 'text-green-700'],
    rejected: ['Refusée', 'text-red-600'],
    withdrawn: ['Retirée', 'text-aaj-gray'],
  };
  const review = async (cid: number, status: string) => {
    let note = '';
    if (status === 'rejected') {
      const n = window.prompt('Motif du refus (communiqué au candidat) :');
      if (n === null) return;
      note = n;
    }
    await electionsApi.review(e.id, cid, status, note).catch(errMsg);
    onChanged();
  };
  return (
    <div className="space-y-4">
      {e.positions.map((p) => {
        const list = e.candidates.filter((c) => c.positionId === p.id);
        return (
          <div key={p.id} className={card}>
            <p className={h3}>
              {p.label}{' '}
              <span className="text-aaj-gray">
                · {p.seats} siège(s) · {list.filter((c) => c.status === 'accepted').length}{' '}
                recevable(s)
              </span>
            </p>
            {list.length === 0 && (
              <p className="text-xs font-bold text-aaj-gray">Aucune candidature.</p>
            )}
            {list.map((c) => (
              <div key={c.id} className="border border-aaj-border rounded p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-black uppercase tracking-tight">
                    {c.name}{' '}
                    <span className={`text-[10px] tracking-widest ${STATUS[c.status][1]}`}>
                      · {STATUS[c.status][0]}
                    </span>
                  </p>
                  {!locked && c.status !== 'withdrawn' && (
                    <div className="flex gap-2">
                      {c.status !== 'accepted' && (
                        <button
                          className={`${btnLight} text-green-700`}
                          onClick={() => review(c.id, 'accepted')}
                        >
                          <CheckCircle2 size={12} /> Recevable
                        </button>
                      )}
                      {c.status !== 'rejected' && (
                        <button
                          className={`${btnLight} text-red-600`}
                          onClick={() => review(c.id, 'rejected')}
                        >
                          <XCircle size={12} /> Refuser
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-[10px] font-bold text-aaj-gray">
                  {[
                    c.category,
                    c.licenseNumber && `Mat. ${c.licenseNumber}`,
                    `déposée le ${fmtDateTime(c.createdAt)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  {c.reviewNote ? ` · motif : ${c.reviewNote}` : ''}
                </p>
                {c.statement && <p className="text-xs whitespace-pre-line">{c.statement}</p>}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function VotersTab({ e, onChanged }: { e: ElectionAdmin; onChanged: () => void }) {
  const [q, setQ] = useState('');
  const [addUid, setAddUid] = useState('');
  const closed = ['counting', 'published'].includes(e.phase);
  const list = e.voters.filter((v) =>
    `${v.name} ${v.licenseNumber}`.toLowerCase().includes(q.toLowerCase())
  );
  return (
    <div className="space-y-4">
      {e.claims.length > 0 && (
        <div className={card}>
          <p className={h3}>Réclamations</p>
          {e.claims.map((c) => (
            <div
              key={c.id}
              className="border border-aaj-border rounded p-3 flex flex-wrap items-start justify-between gap-2"
            >
              <div className="text-xs font-bold space-y-1">
                <p>
                  <span className="font-black">{c.name}</span> · {fmtDateTime(c.createdAt)}
                </p>
                <p>{c.message}</p>
                {c.status === 'resolved' && (
                  <p className="text-green-700">Traitée{c.response ? ` — ${c.response}` : ''}</p>
                )}
              </div>
              {c.status === 'open' && (
                <div className="flex gap-2">
                  {!e.voters.some((v) => v.uid === c.uid) && !closed && (
                    <button
                      className={btnLight}
                      onClick={async () => {
                        await electionsApi.editVoters(e.id, [c.uid], []).catch(errMsg);
                        await electionsApi
                          .resolveClaim(
                            e.id,
                            c.id,
                            'Vous avez été ajouté(e) à la liste électorale.'
                          )
                          .catch(errMsg);
                        onChanged();
                      }}
                    >
                      Ajouter à la liste
                    </button>
                  )}
                  <button
                    className={btnDark}
                    onClick={async () => {
                      const resp = window.prompt('Réponse à l’adhérent :', '');
                      if (resp === null) return;
                      await electionsApi.resolveClaim(e.id, c.id, resp).catch(errMsg);
                      onChanged();
                    }}
                  >
                    Répondre
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className={h3}>
            {e.voters.length} électeur(s) · liste{' '}
            {e.votersFrozen ? 'arrêtée' : 'provisoire (calculée en direct)'}
          </p>
          {!closed && (
            <div className="flex items-center gap-2">
              <input
                className={`${inputCls} w-56`}
                placeholder="Identifiant (uid) à ajouter"
                value={addUid}
                onChange={(x) => setAddUid(x.target.value)}
              />
              <button
                className={btnLight}
                disabled={!addUid.trim()}
                onClick={async () => {
                  await electionsApi.editVoters(e.id, [addUid.trim()], []).catch(errMsg);
                  setAddUid('');
                  onChanged();
                }}
              >
                Ajouter
              </button>
            </div>
          )}
        </div>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray" />
          <input
            className={`${inputCls} pl-9`}
            placeholder="Rechercher"
            value={q}
            onChange={(x) => setQ(x.target.value)}
          />
        </div>
        <ul className="divide-y divide-aaj-border border border-aaj-border rounded max-h-[480px] overflow-y-auto">
          {list.map((v) => (
            <li key={v.uid} className="flex items-center justify-between gap-2 px-3 py-2">
              <span className="text-xs font-black uppercase tracking-tight">
                {v.name}{' '}
                <span className="text-aaj-gray font-bold normal-case tracking-normal">
                  {v.category}
                </span>
              </span>
              <span className="flex items-center gap-3">
                {v.votedAt && (
                  <span className="text-[10px] font-black uppercase tracking-widest text-green-700">
                    A voté {v.channel === 'hall' ? 'en salle' : 'en ligne'}
                  </span>
                )}
                {!closed && !v.votedAt && (
                  <button
                    className="text-aaj-gray hover:text-red-600"
                    title="Retirer de la liste"
                    onClick={async () => {
                      if (!window.confirm(`Retirer ${v.name} de la liste électorale ?`)) return;
                      await electionsApi.editVoters(e.id, [], [v.uid]).catch(errMsg);
                      onChanged();
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ----------------------------------------------- Émargement hors ligne
 * Le jour de l'AG la connexion de la salle peut être mauvaise : la liste
 * électorale est gardée dans le navigateur et les émargements faits sans
 * réseau sont mis en file d'attente puis envoyés dès que la connexion revient.
 */
type HallOp = { uid: string; undo: boolean; at: string };

const isNetworkError = (x: any) => !x?.status;
const hallCacheKey = (id: string) => `aaj_hall_election_${id}`;
const hallQueueKey = (id: string) => `aaj_hall_queue_${id}`;

function hallCacheSave(e: ElectionAdmin) {
  if (e.mode === 'online' || e.phase !== 'voting') return;
  try {
    localStorage.setItem(hallCacheKey(e.id), JSON.stringify(e));
  } catch {
    /* stockage plein ou désactivé */
  }
}
function hallCacheLoad(id: string): ElectionAdmin | null {
  try {
    const raw = localStorage.getItem(hallCacheKey(id));
    return raw ? (JSON.parse(raw) as ElectionAdmin) : null;
  } catch {
    return null;
  }
}
function hallQueueLoad(id: string): HallOp[] {
  try {
    const raw = localStorage.getItem(hallQueueKey(id));
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function hallQueueSave(id: string, ops: HallOp[]) {
  try {
    if (ops.length) localStorage.setItem(hallQueueKey(id), JSON.stringify(ops));
    else localStorage.removeItem(hallQueueKey(id));
  } catch {
    /* ignore */
  }
}

function HallTab({ e, onChanged }: { e: ElectionAdmin; onChanged: () => void }) {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [queue, setQueue] = useState<HallOp[]>(() => hallQueueLoad(e.id));
  const [online, setOnline] = useState(() => navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const open = e.phase === 'voting';

  const updateQueue = useCallback(
    (fn: (cur: HallOp[]) => HallOp[]) =>
      setQueue((cur) => {
        const next = fn(cur);
        hallQueueSave(e.id, next);
        return next;
      }),
    [e.id]
  );

  // État local = serveur + opérations en attente (la dernière l'emporte).
  const pending = useMemo(() => {
    const m = new Map<string, HallOp>();
    for (const op of queue) m.set(op.uid, op);
    return m;
  }, [queue]);
  const voters = useMemo(
    () =>
      e.voters.map((v) => {
        const op = pending.get(v.uid);
        if (!op) return { ...v, pendingSync: false };
        return op.undo
          ? { ...v, votedAt: null, channel: null, pendingSync: true }
          : {
              ...v,
              votedAt: v.votedAt || op.at,
              channel: v.channel || ('hall' as const),
              pendingSync: true,
            };
      }),
    [e.voters, pending]
  );
  const list = useMemo(
    () =>
      voters
        .filter((v) => `${v.name} ${v.licenseNumber}`.toLowerCase().includes(q.toLowerCase()))
        .slice(0, 60),
    [voters, q]
  );

  const sync = useCallback(async () => {
    const ops = hallQueueLoad(e.id);
    if (!ops.length || syncing) return;
    setSyncing(true);
    let done = 0;
    const failed: string[] = [];
    try {
      for (const op of ops) {
        try {
          await electionsApi.sign(e.id, op.uid, op.undo, true);
        } catch (x) {
          if (isNetworkError(x)) break; // toujours hors ligne : on réessaiera
          const v = e.voters.find((w) => w.uid === op.uid);
          failed.push(`${v?.name || op.uid} : ${(x as any)?.message || 'refusé'}`);
        }
        done++;
      }
    } finally {
      if (done) {
        const sent = ops.slice(0, done);
        updateQueue((cur) =>
          cur.filter((op) => !sent.some((o) => o.uid === op.uid && o.at === op.at))
        );
        onChanged();
      }
      if (failed.length) setConflicts((c) => [...c, ...failed]);
      setSyncing(false);
    }
  }, [e.id, e.voters, syncing, updateQueue, onChanged]);

  useEffect(() => {
    const on = () => {
      setOnline(true);
      void sync();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const t = window.setInterval(() => {
      if (navigator.onLine) void sync();
    }, 15_000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.clearInterval(t);
    };
  }, [sync]);

  const enqueue = (uid: string, undo: boolean) =>
    updateQueue((cur) => [
      ...cur.filter((op) => op.uid !== uid),
      { uid, undo, at: new Date().toISOString() },
    ]);

  const sign = async (uid: string, undo = false) => {
    if (!undo) setQ('');
    // Une opération déjà en attente pour cet électeur : on reste en local.
    if (!navigator.onLine || pending.has(uid)) {
      const op = pending.get(uid);
      if (op && op.undo !== undo && !op.undo) {
        // Émargement hors ligne pas encore envoyé puis annulé : on l'oublie.
        updateQueue((cur) => cur.filter((o) => o.uid !== uid));
      } else enqueue(uid, undo);
      return;
    }
    setBusy(uid);
    try {
      await electionsApi.sign(e.id, uid, undo);
      onChanged();
    } catch (x) {
      if (isNetworkError(x)) {
        setOnline(false);
        enqueue(uid, undo);
      } else errMsg(x);
    } finally {
      setBusy('');
    }
  };

  const r = e.results;
  const localVoted = voters.filter((v) => v.votedAt).length;
  const shownVoted = queue.length ? localVoted : r.voted;
  const quorumOk = shownVoted >= r.quorum;
  return (
    <div className="space-y-4">
      {(!online || queue.length > 0) && (
        <div
          className={`border-2 rounded p-3 flex flex-wrap items-center justify-between gap-2 ${online ? 'border-blue-300 bg-blue-50' : 'border-amber-400 bg-amber-50'}`}
        >
          <p className="text-xs font-black uppercase tracking-widest">
            {online ? 'Connexion rétablie' : 'Hors ligne'}
            {queue.length > 0 &&
              ` — ${queue.length} émargement${queue.length > 1 ? 's' : ''} en attente d’envoi`}
          </p>
          <p className="text-[11px] font-bold text-aaj-gray">
            {online
              ? syncing
                ? 'Envoi en cours…'
                : 'Envoi automatique.'
              : 'Continuez à émarger : tout sera envoyé au retour de la connexion. Ne fermez pas cet onglet.'}
          </p>
          {online && queue.length > 0 && !syncing && (
            <button className={btnDark} onClick={() => void sync()}>
              Envoyer maintenant
            </button>
          )}
        </div>
      )}
      {conflicts.length > 0 && (
        <div className="border-2 border-red-300 bg-red-50 rounded p-3">
          <p className="text-xs font-black uppercase tracking-widest text-red-700">
            Émargements hors ligne refusés par le serveur
          </p>
          <ul className="text-xs font-bold text-red-700 mt-1 list-disc pl-5">
            {conflicts.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
          <button
            className="text-[10px] font-black uppercase tracking-widest text-red-700 hover:underline mt-1"
            onClick={() => setConflicts([])}
          >
            Fermer
          </button>
        </div>
      )}
      <div
        className={`border-2 rounded p-5 text-center ${quorumOk ? 'border-green-300 bg-green-50' : 'border-amber-300 bg-amber-50'}`}
      >
        <p className="text-4xl font-black">
          {shownVoted} <span className="text-lg text-aaj-gray">/ {r.registered}</span>
        </p>
        <p className="text-[11px] font-black uppercase tracking-widest mt-1">
          Quorum {r.quorum} —{' '}
          {quorumOk ? 'atteint' : `il manque ${Math.max(0, r.quorum - shownVoted)} votant(s)`}
        </p>
        <p className="text-[10px] font-bold text-aaj-gray mt-1">
          {online
            ? 'Mise à jour automatique toutes les 10 secondes.'
            : 'Décompte local (hors ligne) : les émargements des autres tablettes ne sont pas visibles.'}
        </p>
      </div>
      {!open && (
        <p className="text-xs font-bold text-amber-700">
          L’émargement est possible uniquement pendant la période de vote.
        </p>
      )}
      <div className={card}>
        <input
          className={`${inputCls} text-lg`}
          autoFocus
          placeholder="Nom ou matricule de l’électeur…"
          value={q}
          onChange={(x) => setQ(x.target.value)}
        />
        <ul className="divide-y divide-aaj-border border border-aaj-border rounded">
          {list.map((v) => (
            <li key={v.uid} className="flex items-center justify-between gap-2 px-3 py-2.5">
              <span className="text-sm font-black uppercase tracking-tight">
                {v.name}{' '}
                <span className="text-[10px] font-bold text-aaj-gray normal-case tracking-normal">
                  {[v.category, v.licenseNumber].filter(Boolean).join(' · ')}
                </span>
              </span>
              {v.votedAt ? (
                <span className="flex items-center gap-3">
                  <span className="text-[10px] font-black uppercase tracking-widest text-green-700">
                    {v.channel === 'online'
                      ? 'A voté en ligne'
                      : v.pendingSync
                        ? 'Émargé (en attente d’envoi)'
                        : `Émargé${v.signedBy ? ` (${v.signedBy})` : ''}`}
                  </span>
                  {v.channel === 'hall' && open && (
                    <button
                      className="text-[10px] font-black uppercase tracking-widest text-red-600 hover:underline"
                      onClick={() => sign(v.uid, true)}
                    >
                      Annuler
                    </button>
                  )}
                </span>
              ) : (
                <button
                  className={`${btnDark} bg-green-700 hover:bg-green-800`}
                  disabled={!open || busy === v.uid}
                  onClick={() => sign(v.uid)}
                >
                  {busy === v.uid && <Loader2 size={12} className="animate-spin" />} Émarger
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function CountTab({ e, onChanged }: { e: ElectionAdmin; onChanged: () => void }) {
  const [tally, setTally] = useState(e.paperTally || {});
  const [busy, setBusy] = useState('');
  const accepted = e.candidates.filter((c) => c.status === 'accepted');
  const canPaper = e.mode !== 'online' && ['voting', 'counting'].includes(e.phase);
  const setN = (pid: string, key: string, n: number, cand = false) =>
    setTally((t) => {
      const cur = { candidates: {}, blank: 0, null: 0, ...(t[pid] || {}) };
      return {
        ...t,
        [pid]: cand
          ? { ...cur, candidates: { ...cur.candidates, [key]: n } }
          : { ...cur, [key]: n },
      };
    });
  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      onChanged();
    } catch (x) {
      errMsg(x);
    } finally {
      setBusy('');
    }
  };
  const hasResults = !!e.results.positions;
  const hasTie = e.results.positions?.some((p) => p.tie);
  const numCls = 'w-24 px-2 py-1.5 border border-aaj-border rounded text-sm font-bold text-right';

  return (
    <div className="space-y-4">
      {canPaper && (
        <div className={card}>
          <p className={h3}>Votes papier (salle)</p>
          <p className="text-xs font-bold text-aaj-gray">
            Après dépouillement de l’urne, saisissez les voix par candidat, les blancs et les nuls.
          </p>
          {e.positions.map((p) => (
            <div key={p.id} className="border border-aaj-border rounded p-3 space-y-2">
              <p className="text-xs font-black uppercase tracking-widest">{p.label}</p>
              {accepted
                .filter((c) => c.positionId === p.id)
                .map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <span className="text-xs font-bold">{c.name}</span>
                    <input
                      type="number"
                      min={0}
                      className={numCls}
                      value={tally[p.id]?.candidates?.[c.id] ?? 0}
                      onChange={(x) => setN(p.id, String(c.id), Number(x.target.value), true)}
                    />
                  </div>
                ))}
              {(['blank', 'null'] as const).map((k) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold text-aaj-gray">
                    {k === 'blank' ? 'Blancs' : 'Nuls'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    className={numCls}
                    value={tally[p.id]?.[k] ?? 0}
                    onChange={(x) => setN(p.id, k, Number(x.target.value))}
                  />
                </div>
              ))}
            </div>
          ))}
          <div className="flex justify-end">
            <button
              className={btnDark}
              disabled={!!busy}
              onClick={() => act('paper', () => electionsApi.paper(e.id, tally))}
            >
              {busy === 'paper' && <Loader2 size={12} className="animate-spin" />} Enregistrer les
              votes papier
            </button>
          </div>
        </div>
      )}

      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={h3}>Résultats</p>
          {hasResults && (
            <div className="flex flex-wrap gap-2">
              <button className={btnLight} onClick={() => downloadElectionMinutes(e).catch(errMsg)}>
                <FileText size={12} /> Procès-verbal (PDF)
              </button>
              {e.phase === 'counting' && (
                <button
                  className={btnDark}
                  disabled={!!busy}
                  onClick={() =>
                    window.confirm(
                      'Publier les résultats à tous les adhérents ? (notification et e-mail)'
                    ) && act('publish', () => electionsApi.publish(e.id))
                  }
                >
                  Publier les résultats
                </button>
              )}
              {hasTie && (
                <button
                  className={`${btnLight} text-orange-700`}
                  disabled={!!busy}
                  onClick={() => {
                    const s = window.prompt(
                      'Ouverture du second tour (AAAA-MM-JJ HH:MM) :',
                      toLocalInput(new Date(Date.now() + 86_400_000).toISOString()).replace(
                        'T',
                        ' '
                      )
                    );
                    if (!s) return;
                    const end = window.prompt('Clôture du second tour (AAAA-MM-JJ HH:MM) :', '');
                    if (!end) return;
                    void act('round', () =>
                      electionsApi.secondRound(
                        e.id,
                        new Date(s.replace(' ', 'T')).toISOString(),
                        new Date(end.replace(' ', 'T')).toISOString()
                      )
                    );
                  }}
                >
                  Organiser un second tour
                </button>
              )}
            </div>
          )}
        </div>
        {hasResults ? (
          <ResultsBlock e={e} />
        ) : (
          <p className="text-xs font-bold text-aaj-gray">
            Les résultats s’affichent après la clôture du vote ({fmtDateTime(e.votingEnd)}). Pendant
            le vote, seule la participation est visible.
          </p>
        )}
      </div>
    </div>
  );
}

/* ================================================================== Liste */

export function ElectionsAdmin({ initialOpenId }: { initialOpenId?: string | null }) {
  const [items, setItems] = useState<Election[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpenId || null);
  useEffect(() => syncOpenParam(openId), [openId]);
  const [creating, setCreating] = useState(false);
  const load = () =>
    electionsApi
      .list()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  useEffect(() => {
    void load();
  }, [openId, creating]);

  if (openId) return <ElectionManage id={openId} onBack={() => setOpenId(null)} />;
  if (creating)
    return (
      <ElectionForm
        onSaved={(e) => {
          setCreating(false);
          setOpenId(e.id);
        }}
        onCancel={() => setCreating(false)}
      />
    );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tighter">
          Gérer les élections
        </h2>
        <button className={btnDark} onClick={() => setCreating(true)}>
          <Plus size={14} /> Nouvelle élection
        </button>
      </div>
      {!items ? (
        <Loader2 className="animate-spin text-aaj-royal" />
      ) : items.length === 0 ? (
        <p className="text-sm font-bold text-aaj-gray">Aucune élection pour l’instant.</p>
      ) : (
        <div className="divide-y divide-aaj-border border border-aaj-border rounded bg-white">
          {items.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <button onClick={() => setOpenId(e.id)} className="text-left min-w-0">
                <p className="text-sm font-black uppercase tracking-tight">{e.title}</p>
                <p className="text-[10px] font-bold text-aaj-gray">
                  Vote : {fmtDateTime(e.votingStart)} → {fmtDateTime(e.votingEnd)} ·{' '}
                  {MODE_LABELS[e.mode]}
                </p>
              </button>
              <div className="flex items-center gap-3">
                <PhaseBadge phase={e.phase} />
                {e.status === 'draft' && (
                  <button
                    className="text-aaj-gray hover:text-red-600"
                    title="Supprimer le brouillon"
                    onClick={async () => {
                      if (!window.confirm('Supprimer ce brouillon ?')) return;
                      await electionsApi.remove(e.id).catch(errMsg);
                      void load();
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
