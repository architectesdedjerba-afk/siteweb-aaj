/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gestion des sondages : création, ouverture (notification des adhérents),
 * clôture, résultats et commentaires.
 */
import { useEffect, useState } from 'react';
import { ArrowLeft, Download, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { pollsApi, type Poll, type PollInput } from '../../lib/polls';
import { PollResults } from './PollResults';

const input = 'w-full px-3 py-2.5 border border-aaj-border rounded text-sm bg-white';
const label = 'block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1';
const btn =
  'inline-flex items-center gap-2 px-4 py-2.5 rounded text-[10px] font-black uppercase tracking-widest disabled:opacity-50';

const toLocal = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function PollsAdmin() {
  const [items, setItems] = useState<Poll[] | null>(null);
  const [members, setMembers] = useState(0);
  const [editing, setEditing] = useState<Poll | 'new' | null>(null);
  const [err, setErr] = useState('');

  const apply = (r: { items: Poll[]; members: number }) => {
    setItems(r.items);
    setMembers(r.members);
  };
  useEffect(() => {
    pollsApi
      .adminList()
      .then(apply)
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
  }, []);

  if (editing) {
    return (
      <PollForm
        initial={editing === 'new' ? null : editing}
        onCancel={() => setEditing(null)}
        onSaved={(r) => {
          apply(r);
          setEditing(null);
        }}
      />
    );
  }

  const csv = (p: Poll) => {
    const rows = [
      ['Réponse', 'Votes'],
      ...p.options.map((o) => [o.label, String(p.tally?.counts[o.id] || 0)]),
    ];
    if (p.comments?.length) rows.push([], ['Commentaires'], ...p.comments.map((c) => [c.comment]));
    const body = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' }));
    a.download = `sondage-${p.id}.csv`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">
            Gérer les sondages
          </h2>
          <p className="text-sm text-aaj-gray font-bold mt-1">
            Consultations rapides des adhérents, anonymes ou nominatives.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
        >
          <Plus size={14} /> Nouveau sondage
        </button>
      </div>
      {err && <p className="text-sm text-red-700 font-bold">{err}</p>}
      {!items && !err && <Loader2 className="animate-spin text-aaj-gray" />}
      {items?.length === 0 && (
        <p className="text-sm text-aaj-gray border border-dashed border-aaj-border rounded p-6 text-center">
          Aucun sondage.
        </p>
      )}
      {items?.map((p) => (
        <article key={p.id} className="border border-aaj-border rounded p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-black text-aaj-dark">{p.title}</h3>
              <p className="text-xs font-bold text-aaj-gray">
                {p.status === 'draft' ? 'Brouillon' : p.open ? 'Ouvert' : 'Clos'} — participation{' '}
                {p.tally?.answers ?? 0}/{members} (
                {members ? Math.round(((p.tally?.answers ?? 0) / members) * 100) : 0} %)
                {p.anonymous ? ' — anonyme' : ' — nominatif'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setEditing(p)}
                className={`${btn} border border-aaj-border`}
              >
                <Pencil size={13} /> Modifier
              </button>
              {p.status === 'draft' && (
                <button
                  type="button"
                  onClick={() =>
                    void pollsApi.save(p.id, { ...toInput(p), status: 'open' }).then(apply)
                  }
                  className={`${btn} bg-aaj-royal text-white`}
                >
                  Ouvrir
                </button>
              )}
              {p.open && (
                <button
                  type="button"
                  onClick={() =>
                    window.confirm('Clore ce sondage ?') && void pollsApi.close(p.id).then(apply)
                  }
                  className={`${btn} border border-aaj-border`}
                >
                  <X size={13} /> Clore
                </button>
              )}
              <button
                type="button"
                onClick={() => csv(p)}
                className={`${btn} border border-aaj-border`}
              >
                <Download size={13} /> CSV
              </button>
              {(p.tally?.answers ?? 0) === 0 && (
                <button
                  type="button"
                  aria-label="Supprimer"
                  onClick={() =>
                    window.confirm('Supprimer ce sondage ?') &&
                    void pollsApi
                      .remove(p.id)
                      .then(apply)
                      .catch((e) => alert(e?.message))
                  }
                  className={`${btn} border border-aaj-border text-red-700`}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
          <PollResults poll={p} />
          {!!p.comments?.length && (
            <details>
              <summary className="text-xs font-black uppercase tracking-widest text-aaj-royal cursor-pointer">
                {p.comments.length} commentaire(s)
              </summary>
              <ul className="mt-2 space-y-1 text-sm">
                {p.comments.map((c, i) => (
                  <li key={i} className="border-l-2 border-aaj-border pl-3">
                    {c.comment}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!!p.ballots?.length && (
            <details>
              <summary className="text-xs font-black uppercase tracking-widest text-aaj-royal cursor-pointer">
                Réponses nominatives
              </summary>
              <ul className="mt-2 space-y-1 text-xs">
                {p.ballots.map((b) => (
                  <li key={b.uid}>
                    <strong>{b.name || b.uid}</strong> :{' '}
                    {b.choices.map((c) => p.options.find((o) => o.id === c)?.label || c).join(', ')}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </article>
      ))}
    </div>
  );
}

const toInput = (p: Poll): PollInput => ({
  title: p.title,
  description: p.description || '',
  options: p.options,
  maxChoices: p.maxChoices,
  anonymous: p.anonymous,
  allowComment: p.allowComment,
  results: p.results,
  audience: p.audience,
  closesAt: p.closesAt || '',
  status: p.status,
});

function PollForm({
  initial,
  onCancel,
  onSaved,
}: {
  initial: Poll | null;
  onCancel: () => void;
  onSaved: (r: { items: Poll[]; members: number }) => void;
}) {
  const locked = (initial?.tally?.answers ?? 0) > 0;
  const [f, setF] = useState<PollInput>(() =>
    initial
      ? { ...toInput(initial), closesAt: toLocal(initial.closesAt) }
      : {
          title: '',
          description: '',
          options: [
            { id: '', label: '' },
            { id: '', label: '' },
          ],
          maxChoices: 1,
          anonymous: true,
          allowComment: false,
          results: 'after_vote',
          audience: 'all',
          closesAt: '',
          status: 'draft',
        }
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (status: PollInput['status']) => {
    setErr('');
    setBusy(true);
    try {
      onSaved(
        await pollsApi.save(initial?.id || null, {
          ...f,
          status,
          options: f.options.filter((o) => o.label.trim()),
          closesAt: f.closesAt ? new Date(f.closesAt).toISOString() : '',
        })
      );
    } catch (e: any) {
      setErr(e?.message || 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onCancel}
        className="text-xs font-bold text-aaj-gray flex items-center gap-1"
      >
        <ArrowLeft size={14} /> Retour
      </button>
      <h2 className="text-xl font-black uppercase text-aaj-dark">
        {initial ? 'Modifier le' : 'Nouveau'} sondage
      </h2>
      {locked && (
        <p className="text-xs font-bold text-amber-700">
          Des réponses ont déjà été données : la question, les réponses possibles et l&apos;anonymat
          ne peuvent plus changer.
        </p>
      )}
      <div>
        <label className={label} htmlFor="pl-title">
          Question
        </label>
        <input
          id="pl-title"
          disabled={locked}
          className={input}
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
      </div>
      <div>
        <label className={label} htmlFor="pl-desc">
          Précisions (facultatif)
        </label>
        <textarea
          id="pl-desc"
          rows={3}
          className={input}
          value={f.description}
          onChange={(e) => setF({ ...f, description: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <span className={label}>Réponses possibles</span>
        {f.options.map((o, i) => (
          <div key={i} className="flex gap-2">
            <input
              disabled={locked}
              aria-label={`Réponse ${i + 1}`}
              className={input}
              value={o.label}
              onChange={(e) =>
                setF({
                  ...f,
                  options: f.options.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                })
              }
            />
            {!locked && f.options.length > 2 && (
              <button
                type="button"
                aria-label="Retirer"
                onClick={() => setF({ ...f, options: f.options.filter((_, j) => j !== i) })}
                className="px-2 text-red-700"
              >
                <X size={16} />
              </button>
            )}
          </div>
        ))}
        {!locked && (
          <button
            type="button"
            onClick={() => setF({ ...f, options: [...f.options, { id: '', label: '' }] })}
            className="text-xs font-black text-aaj-royal"
          >
            + Ajouter une réponse
          </button>
        )}
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <label className={label} htmlFor="pl-max">
            Nombre de réponses par personne
          </label>
          <input
            id="pl-max"
            type="number"
            min={1}
            max={Math.max(1, f.options.length)}
            disabled={locked}
            className={input}
            value={f.maxChoices}
            onChange={(e) => setF({ ...f, maxChoices: Number(e.target.value) || 1 })}
          />
        </div>
        <div>
          <label className={label} htmlFor="pl-close">
            Clôture automatique (facultatif)
          </label>
          <input
            id="pl-close"
            type="datetime-local"
            className={input}
            value={f.closesAt}
            onChange={(e) => setF({ ...f, closesAt: e.target.value })}
          />
        </div>
        <div>
          <label className={label} htmlFor="pl-res">
            Résultats visibles
          </label>
          <select
            id="pl-res"
            className={input}
            value={f.results}
            onChange={(e) => setF({ ...f, results: e.target.value as PollInput['results'] })}
          >
            <option value="after_vote">Après avoir répondu</option>
            <option value="always">Toujours</option>
            <option value="after_close">À la clôture seulement</option>
          </select>
        </div>
        <div>
          <label className={label} htmlFor="pl-aud">
            Qui peut répondre
          </label>
          <select
            id="pl-aud"
            disabled={locked}
            className={input}
            value={f.audience}
            onChange={(e) => setF({ ...f, audience: e.target.value as PollInput['audience'] })}
          >
            <option value="all">Tous les adhérents</option>
            <option value="upToDate">Adhérents à jour de cotisation</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input
            type="checkbox"
            disabled={locked}
            checked={f.anonymous}
            onChange={(e) => setF({ ...f, anonymous: e.target.checked })}
          />
          Réponses anonymes
        </label>
        <label className="flex items-center gap-2 text-sm font-bold">
          <input
            type="checkbox"
            disabled={locked}
            checked={f.allowComment}
            onChange={(e) => setF({ ...f, allowComment: e.target.checked })}
          />
          Autoriser un commentaire libre
        </label>
      </div>
      {err && <p className="text-sm font-bold text-red-700">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save(initial?.status === 'open' ? 'open' : 'draft')}
          className={`${btn} border border-aaj-border`}
        >
          Enregistrer
        </button>
        {initial?.status !== 'open' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save('open')}
            className={`${btn} bg-aaj-royal text-white`}
          >
            {busy && <Loader2 size={14} className="animate-spin" />} Ouvrir et prévenir les
            adhérents
          </button>
        )}
      </div>
    </div>
  );
}
