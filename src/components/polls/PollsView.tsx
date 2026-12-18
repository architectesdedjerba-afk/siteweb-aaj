/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sondages — côté adhérent : répondre, voir les résultats.
 */
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Lock } from 'lucide-react';
import { pollsApi, type Poll } from '../../lib/polls';
import { PollResults } from './PollResults';

export function PollsView({ initialOpenId }: { initialOpenId?: string | null }) {
  const [items, setItems] = useState<Poll[] | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    pollsApi
      .list()
      .then((r) => setItems(r.items))
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
  }, []);

  const open = (items || []).filter((p) => p.open);
  const closed = (items || []).filter((p) => !p.open);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">Sondages</h2>
        <p className="text-sm text-aaj-gray font-bold mt-1">
          Donnez votre avis sur les projets et décisions de l&apos;association.
        </p>
      </div>
      {err && <p className="text-sm text-red-700 font-bold">{err}</p>}
      {!items && !err && <Loader2 className="animate-spin text-aaj-gray" />}
      {items && items.length === 0 && (
        <p className="text-sm text-aaj-gray border border-dashed border-aaj-border rounded p-6 text-center">
          Aucun sondage pour le moment.
        </p>
      )}
      {open.map((p) => (
        <PollCard
          key={p.id}
          poll={p}
          highlight={p.id === initialOpenId}
          onVoted={(np) => setItems((l) => (l || []).map((x) => (x.id === np.id ? np : x)))}
        />
      ))}
      {closed.length > 0 && (
        <div className="space-y-4">
          <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
            Sondages clos
          </p>
          {closed.map((p) => (
            <PollCard
              key={p.id}
              poll={p}
              highlight={p.id === initialOpenId}
              onVoted={() => undefined}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PollCard({
  poll,
  highlight,
  onVoted,
}: {
  poll: Poll;
  highlight: boolean;
  onVoted: (p: Poll) => void;
}) {
  const [sel, setSel] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [highlight]);

  const multi = poll.maxChoices > 1;
  const toggle = (id: string) =>
    setSel((s) =>
      multi
        ? s.includes(id)
          ? s.filter((x) => x !== id)
          : s.length < poll.maxChoices
            ? [...s, id]
            : s
        : [id]
    );

  const send = async () => {
    setErr('');
    setBusy(true);
    try {
      const r = await pollsApi.vote(poll.id, sel, comment);
      onVoted(r.item);
    } catch (e: any) {
      setErr(e?.message || 'Envoi impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article
      ref={ref}
      className={`border rounded p-5 space-y-4 bg-white ${highlight ? 'border-aaj-royal ring-2 ring-aaj-royal/20' : 'border-aaj-border'}`}
    >
      <div>
        <h3 className="text-lg font-black text-aaj-dark">{poll.title}</h3>
        {poll.description && (
          <p className="text-sm text-aaj-dark whitespace-pre-line mt-1">{poll.description}</p>
        )}
        <p className="text-[11px] font-bold text-aaj-gray mt-2 flex flex-wrap gap-x-3">
          {poll.anonymous && (
            <span className="inline-flex items-center gap-1">
              <Lock size={11} /> Réponses anonymes
            </span>
          )}
          {multi && <span>Jusqu&apos;à {poll.maxChoices} réponses</span>}
          {poll.closesAt && (
            <span>
              {poll.open ? 'Clôture' : 'Clos'} le {new Date(poll.closesAt).toLocaleString('fr-FR')}
            </span>
          )}
        </p>
      </div>
      {poll.open && !poll.voted && poll.eligible && (
        <fieldset className="space-y-2">
          <legend className="sr-only">{poll.title}</legend>
          {poll.options.map((o) => (
            <label
              key={o.id}
              className={`flex items-center gap-3 p-3 rounded border cursor-pointer text-sm font-bold ${sel.includes(o.id) ? 'border-aaj-royal bg-blue-50' : 'border-aaj-border'}`}
            >
              <input
                type={multi ? 'checkbox' : 'radio'}
                name={`poll-${poll.id}`}
                checked={sel.includes(o.id)}
                onChange={() => toggle(o.id)}
              />
              {o.label}
            </label>
          ))}
          {poll.allowComment && (
            <textarea
              rows={2}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Commentaire (facultatif)"
              aria-label="Commentaire"
              className="w-full px-3 py-2 border border-aaj-border rounded text-sm"
            />
          )}
          {err && <p className="text-xs font-bold text-red-700">{err}</p>}
          <button
            type="button"
            disabled={busy || sel.length === 0}
            onClick={() => void send()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-royal text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Envoyer ma réponse
          </button>
        </fieldset>
      )}
      {poll.open && !poll.eligible && !poll.voted && (
        <p className="text-xs font-bold text-amber-700">
          Ce sondage est réservé aux adhérents à jour de cotisation.
        </p>
      )}
      {poll.voted && (
        <p className="text-xs font-bold text-green-700 flex items-center gap-1.5">
          <CheckCircle2 size={14} /> Merci, votre réponse est enregistrée.
        </p>
      )}
      {poll.tally ? (
        <PollResults poll={poll} />
      ) : (
        poll.voted && (
          <p className="text-xs text-aaj-gray font-bold">
            Les résultats seront publiés à la clôture.
          </p>
        )
      )}
    </article>
  );
}
