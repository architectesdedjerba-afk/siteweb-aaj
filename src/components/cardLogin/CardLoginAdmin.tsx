/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Admin tab "Connexions carte":
 *   - card logins the AI was unsure about, waiting for a human decision;
 *   - history of recent card logins;
 *   - per-member card management (lost card, log out everywhere, validity).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldOff,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useToast } from '../../lib/toast';
import {
  cardLogin,
  type CardLoginAdminItem,
  type CardLoginStats,
  type CardMember,
} from '../../lib/cardLogin';
import { CardPrintGenerator, toBatchEntry, type BatchEntry } from './CardPrintGenerator';

const STATUS_LABEL: Record<string, string> = {
  review: 'À valider',
  approved: 'Validée',
  consumed: 'Connecté',
  rejected: 'Refusée',
  expired: 'Expirée',
  cancelled: 'Annulée',
  scanned: 'En cours',
  analyzing: 'Analyse',
  device_conflict: 'Autre téléphone connecté',
  release_requested: 'Téléphone à déconnecter',
};

const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

function RequestCard({
  item,
  onDone,
}: {
  item: CardLoginAdminItem;
  onDone: () => void;
}) {
  const toast = useToast();
  const [matricule, setMatricule] = useState(item.memberMatricule || item.matriculeRead || '');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const ai = item.ai;

  const isRelease = item.status === 'release_requested';

  const decide = async (decision: 'approve' | 'reject') => {
    setBusy(decision);
    try {
      await cardLogin.adminDecide(item.id, decision, decision === 'approve' ? matricule : undefined);
      toast.success(
        isRelease
          ? decision === 'approve'
            ? 'Ancien téléphone déconnecté.'
            : 'Demande refusée.'
          : decision === 'approve'
            ? 'Connexion validée.'
            : 'Connexion refusée.'
      );
      onDone();
    } catch (err: any) {
      toast.error(err?.message || 'Action impossible.');
    } finally {
      setBusy(null);
    }
  };

  const minutesLeft = item.expiresAt
    ? Math.max(0, Math.round((new Date(item.expiresAt).getTime() - Date.now()) / 60000))
    : 0;

  return (
    <div className="border border-aaj-border rounded bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-black uppercase tracking-tight text-aaj-dark">
            {item.memberName || 'Membre non identifié'}
          </p>
          <p className="text-xs text-aaj-gray">
            Matricule lu : <b>{item.matriculeRead || 'illisible'}</b>
            {ai?.full_name ? ` · Nom lu : ${ai.full_name}` : ''}
            {ai?.validity ? ` · Validité lue : ${ai.validity}` : ''}
          </p>
          <p className="text-xs text-aaj-gray">
            Ordinateur : {item.device} ({item.pcIp}) · Téléphone : {item.phone} · {fmt(item.createdAt)}
          </p>
        </div>
        {isRelease ? (
          <span className="text-[10px] font-black uppercase tracking-[2px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded">
            Téléphone à déconnecter
          </span>
        ) : item.status === 'review' ? (
          <span className="text-[10px] font-black uppercase tracking-[2px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-1 rounded">
            Expire dans {minutesLeft} min
          </span>
        ) : (
          <span className="text-[10px] font-black uppercase tracking-[2px] text-aaj-gray border border-aaj-border px-2 py-1 rounded">
            {STATUS_LABEL[item.status] || item.status}
          </span>
        )}
      </div>

      {item.frameCount > 0 ? (
        <div className="grid grid-cols-4 md:grid-cols-8 gap-2">
          {Array.from({ length: item.frameCount }).map((_, n) => (
            <a key={n} href={cardLogin.adminFrameUrl(item.id, n)} target="_blank" rel="noreferrer">
              <img
                src={cardLogin.adminFrameUrl(item.id, n)}
                alt={`Image ${n + 1}`}
                loading="lazy"
                className="w-full aspect-[3/4] object-cover rounded border border-aaj-border bg-slate-100"
              />
            </a>
          ))}
        </div>
      ) : (
        <p className="text-xs text-aaj-gray italic">Images supprimées.</p>
      )}

      {item.steps.length > 0 && (
        <ol className="text-xs text-aaj-gray list-decimal pl-5 space-y-0.5">
          {item.steps.map((s, i) => (
            <li key={s.id}>
              {s.instruction}
              {ai?.steps_followed && ai.steps_followed[i] === false && (
                <span className="text-red-600 font-bold"> — non respecté</span>
              )}
            </li>
          ))}
        </ol>
      )}

      <div className="text-sm bg-slate-50 border border-aaj-border rounded p-3 space-y-1">
        {ai?.error ? (
          <p className="text-amber-700 flex items-center gap-2">
            <AlertTriangle size={14} /> Analyse automatique indisponible ({ai.error}).
          </p>
        ) : (
          ai && (
            <p>
              <b>IA :</b> {ai.verdict} ({Math.round((ai.confidence || 0) * 100)} %)
              {ai.screen_detected ? ' · écran détecté' : ''}
              {ai.paper_copy_detected ? ' · copie papier détectée' : ''}
              {ai.reflections_change === false ? ' · reflets immobiles' : ''}
            </p>
          )
        )}
        {ai?.explanation && <p className="text-aaj-gray">{ai.explanation}</p>}
        {ai?.fraud_signals && ai.fraud_signals.length > 0 && (
          <p className="text-red-700">Signaux : {ai.fraud_signals.join(' ; ')}</p>
        )}
        {item.reason && <p className="text-aaj-gray">{item.reason}</p>}
      </div>

      {isRelease && (
        <div className="space-y-3">
          <p className="text-sm text-aaj-dark bg-amber-50 border border-amber-200 rounded p-3">
            Le membre a vérifié sa carte sur un nouveau téléphone ({item.device}) et demande la
            déconnexion de son ancien téléphone (perdu ou changé). Comparez les images de la carte
            avec le membre avant de valider.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => decide('approve')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded bg-emerald-600 text-white text-[10px] font-black uppercase tracking-[2px] hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy === 'approve' ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
              Déconnecter l’ancien téléphone
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => decide('reject')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded border border-red-300 text-red-700 text-[10px] font-black uppercase tracking-[2px] hover:bg-red-50 disabled:opacity-50"
            >
              {busy === 'reject' ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
              Refuser
            </button>
          </div>
        </div>
      )}

      {item.status === 'review' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-aaj-gray">
            Matricule du membre
            <input
              value={matricule}
              onChange={(e) => setMatricule(e.target.value.toUpperCase())}
              className="block mt-1 px-3 py-2 border border-aaj-border rounded text-sm w-44"
              placeholder="AAJ000000A"
            />
          </label>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => decide('approve')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded bg-emerald-600 text-white text-[10px] font-black uppercase tracking-[2px] hover:bg-emerald-700 disabled:opacity-50"
          >
            {busy === 'approve' ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            Valider la carte
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => decide('reject')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded border border-red-300 text-red-700 text-[10px] font-black uppercase tracking-[2px] hover:bg-red-50 disabled:opacity-50"
          >
            {busy === 'reject' ? <Loader2 size={14} className="animate-spin" /> : <XCircle size={14} />}
            Refuser
          </button>
        </div>
      )}
    </div>
  );
}

/** The toast context value changes on every toast: keep it out of effect deps. */
function useStableToast() {
  const toast = useToast();
  const ref = useRef(toast);
  ref.current = toast;
  return ref;
}

function MemberCards() {
  const toastRef = useStableToast();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<CardMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [batch, setBatch] = useState<BatchEntry[]>([]);
  const inBatch = (uid: string) => batch.some((b) => b.uid === uid);
  const toggleBatch = (m: CardMember) =>
    setBatch((list) => (list.some((b) => b.uid === m.uid)
      ? list.filter((b) => b.uid !== m.uid)
      : [...list, toBatchEntry(m)]));
  const addAll = () =>
    setBatch((list) => [...list, ...items.filter((m) => !list.some((b) => b.uid === m.uid)).map(toBatchEntry)]);

  const search = useCallback(async (query: string) => {
    if (query.trim().length < 2) {
      setItems([]);
      return;
    }
    setLoading(true);
    try {
      setItems((await cardLogin.adminMembers(query.trim())).items);
    } catch (err: any) {
      toastRef.current.error(err?.message || 'Recherche impossible.');
    } finally {
      setLoading(false);
    }
  }, [toastRef]);

  useEffect(() => {
    const t = window.setTimeout(() => search(q), 300);
    return () => window.clearTimeout(t);
  }, [q, search]);

  const act = async (m: CardMember, action: 'revoke' | 'restore' | 'logout' | 'validity') => {
    let validity: string | undefined;
    if (action === 'revoke' &&
      !window.confirm(`Désactiver la carte de ${m.name} ? Il sera déconnecté de tous ses appareils.`)) return;
    if (action === 'validity') {
      const v = window.prompt(
        'Années de validité imprimées sur la carte actuelle (ex. 2026-2027). Laisser vide pour ne pas vérifier.',
        m.cardValidity || ''
      );
      if (v === null) return;
      validity = v.trim();
    }
    try {
      await cardLogin.adminCard(m.uid, action, validity);
      toastRef.current.success('Enregistré.');
      search(q);
    } catch (err: any) {
      toastRef.current.error(err?.message || 'Action impossible.');
    }
  };

  return (
    <div className="space-y-3">
      <CardPrintGenerator batch={batch} setBatch={setBatch} onSaved={() => search(q)} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 lg:flex-none">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray pointer-events-none" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nom, email ou matricule…"
            className="pl-8 pr-3 py-2 border border-aaj-border text-sm rounded w-full lg:w-96"
          />
        </div>
        {items.length > 1 && (
          <button type="button" onClick={addAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50">
            <Plus size={14} /> Tout ajouter à l&apos;impression ({items.length})
          </button>
        )}
      </div>
      {loading && <Loader2 className="animate-spin text-aaj-gray" size={18} />}
      {items.map((m) => (
        <div key={m.uid} className="border border-aaj-border rounded bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <p className="font-bold text-aaj-dark">{m.name}</p>
            <p className="text-xs text-aaj-gray">
              {m.matricule || 'sans matricule'} · {m.email} · validité : {m.cardValidity || 'non contrôlée'}
            </p>
            {m.cardRevokedAt && (
              <p className="text-xs text-red-700 font-bold">Carte désactivée le {fmt(m.cardRevokedAt)}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => toggleBatch(m)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 border rounded text-[10px] font-black uppercase tracking-[2px] ${
                inBatch(m.uid) ? 'bg-aaj-dark text-white border-aaj-dark' : 'border-aaj-border hover:bg-slate-50'
              }`}>
              <Printer size={14} /> {inBatch(m.uid) ? 'Dans le lot' : 'Imprimer'}
            </button>
            {m.cardRevokedAt ? (
              <button type="button" onClick={() => act(m, 'restore')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50">
                <ShieldCheck size={14} /> Réactiver
              </button>
            ) : (
              <button type="button" onClick={() => act(m, 'revoke')}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-300 text-red-700 rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-red-50">
                <ShieldOff size={14} /> Carte perdue
              </button>
            )}
            <button type="button" onClick={() => act(m, 'logout')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50">
              <LogOut size={14} /> Déconnecter partout
            </button>
            <button type="button" onClick={() => act(m, 'validity')}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[2px] hover:bg-slate-50">
              <CreditCard size={14} /> Validité
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function StatsView() {
  const [days, setDays] = useState(30);
  const [st, setSt] = useState<CardLoginStats | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setSt(null);
    setErr(null);
    cardLogin.stats(days).then(setSt).catch((e) => setErr(e?.message || 'Chargement impossible.'));
  }, [days]);

  const pct = (n: number, t: number) => (t > 0 ? `${Math.round((n * 100) / t)} %` : '—');
  const box = 'border border-aaj-border rounded p-4';
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm">
        <span className="text-aaj-gray">Période :</span>
        {[7, 30, 90, 365].map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setDays(d)}
            className={`px-3 py-1 border rounded text-xs font-bold ${
              days === d ? 'bg-aaj-dark text-white border-aaj-dark' : 'border-aaj-border hover:bg-slate-50'
            }`}
          >
            {d} j
          </button>
        ))}
      </div>
      {err ? (
        <p className="text-aaj-error text-sm">{err}</p>
      ) : !st ? (
        <div className="flex items-center gap-2 text-aaj-gray text-sm py-8 justify-center">
          <Loader2 className="animate-spin" size={18} /> Chargement…
        </div>
      ) : st.counts.total === 0 ? (
        <p className="text-aaj-gray text-sm py-8 text-center">Aucune connexion par carte sur la période.</p>
      ) : (
        (() => {
          const c = st.counts;
          const cardChecks = c.total - c.app;
          const tiles: Array<[string, string, string]> = [
            ['Connexions', String(c.total), `dont ${c.app} autorisée(s) depuis l’application`],
            ['Validées automatiquement', String(c.auto), pct(c.auto, cardChecks) + ' des vérifications de carte'],
            ['Validées par un admin', String(c.admin_ok), pct(c.admin_ok, cardChecks)],
            ['Refusées', String(c.refused + c.admin_ko), `${c.refused} par l’analyse, ${c.admin_ko} par un admin`],
            ['En attente', String(c.pending), 'à valider dans « À valider »'],
            ['Gemini indisponible', String(c.ai_errors), pct(c.ai_errors, cardChecks)],
            ['Avec « Refaire un essai »', String(c.retried), pct(c.retried, cardChecks)],
          ];
          return (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {tiles.map(([t, v, sub]) => (
                  <div key={t} className={box}>
                    <p className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray">{t}</p>
                    <p className="text-2xl font-black mt-1">{v}</p>
                    <p className="text-xs text-aaj-gray mt-1">{sub}</p>
                  </div>
                ))}
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div className={box}>
                  <p className="text-xs font-black uppercase tracking-widest mb-3">Points non validés les plus fréquents</p>
                  {st.hints.length === 0 ? (
                    <p className="text-sm text-aaj-gray">Aucun.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {st.hints.map((h) => (
                        <li key={h.key} className="flex justify-between gap-4">
                          <span>{h.label}</span>
                          <span className="font-bold">{h.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className={box}>
                  <p className="text-xs font-black uppercase tracking-widest mb-3">Geste de l’étape 2 : non reconnu</p>
                  {st.gestures.length === 0 ? (
                    <p className="text-sm text-aaj-gray">Pas encore de données.</p>
                  ) : (
                    <ul className="space-y-2 text-sm">
                      {st.gestures.map((g) => (
                        <li key={g.id} className="flex justify-between gap-4">
                          <span>{g.label}</span>
                          <span className="font-bold">
                            {g.missed} / {g.total} ({pct(g.missed, g.total)})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}

export function CardLoginAdmin() {
  const toastRef = useStableToast();
  const [view, setView] = useState<'review' | 'all' | 'cards' | 'stats'>('review');
  const [items, setItems] = useState<CardLoginAdminItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (view === 'cards' || view === 'stats') return;
    try {
      setItems((await cardLogin.adminRequests(view)).items);
    } catch (err: any) {
      toastRef.current.error(err?.message || 'Chargement impossible.');
    } finally {
      setLoading(false);
    }
  }, [view, toastRef]);

  useEffect(() => {
    setLoading(true);
    load();
    if (view !== 'review') return;
    // Members are waiting in front of their screen: refresh often.
    const t = window.setInterval(load, 10000);
    return () => window.clearInterval(t);
  }, [load, view]);

  const tab = (id: typeof view, label: string) => (
    <button
      type="button"
      onClick={() => setView(id)}
      className={`px-3 py-2 border rounded text-[10px] font-black uppercase tracking-[2px] ${
        view === id ? 'bg-aaj-dark text-white border-aaj-dark' : 'border-aaj-border hover:bg-slate-50'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div>
      <div className="mb-8 pb-6 border-b border-aaj-border">
        <p className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black">Sécurité</p>
        <h2 className="text-3xl md:text-4xl font-black uppercase tracking-tight mt-2">Connexions par carte</h2>
        <p className="mt-3 text-sm text-aaj-gray max-w-3xl leading-relaxed">
          Quand l&apos;analyse automatique a un doute (ou est indisponible), la connexion attend votre
          validation. Vérifiez sur les images que c&apos;est une vraie carte tenue en main (pas un écran
          ni une photocopie), que le geste demandé est fait et que la carte correspond au membre.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-6">
        {tab('review', 'À valider')}
        {tab('all', 'Historique')}
        {tab('cards', 'Cartes des membres')}
        {tab('stats', 'Statistiques')}
        {view !== 'cards' && view !== 'stats' && (
          <button
            type="button"
            onClick={() => { setLoading(true); load(); }}
            className="inline-flex items-center justify-center w-9 h-9 border border-aaj-border rounded text-aaj-gray hover:bg-slate-50"
            aria-label="Actualiser"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {view === 'cards' ? (
        <MemberCards />
      ) : view === 'stats' ? (
        <StatsView />
      ) : loading ? (
        <div className="flex items-center gap-2 text-aaj-gray text-sm py-12 justify-center">
          <Loader2 className="animate-spin" size={18} /> Chargement…
        </div>
      ) : items.length === 0 ? (
        <p className="text-aaj-gray text-sm py-12 text-center">
          {view === 'review' ? 'Aucune connexion ni demande en attente de validation.' : 'Aucune connexion récente.'}
        </p>
      ) : (
        <div className="space-y-4">
          {items.map((it) => (
            <RequestCard key={it.id} item={it} onDone={load} />
          ))}
        </div>
      )}
    </div>
  );
}
