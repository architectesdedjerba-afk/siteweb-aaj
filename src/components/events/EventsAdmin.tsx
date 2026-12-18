/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Gestion des évènements & formations : création, inscrits, paiements
 * sur place, pointage à l'entrée, export CSV.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  EVENT_STATUS_LABELS,
  eventsApi,
  fmtEventDate,
  fmtPrice,
  SIGNUP_STATUS_LABELS,
  SIGNUP_STATUS_TONES,
  type AajEvent,
  type EventInput,
  type EventSignup,
  type EventStatus,
} from '../../lib/events';
import { PAYMENT_METHODS } from '../../lib/cotisationReceipt';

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
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : '');

export function EventsAdmin() {
  const [items, setItems] = useState<AajEvent[] | null>(null);
  const [editing, setEditing] = useState<AajEvent | 'new' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [err, setErr] = useState('');

  const load = () =>
    eventsApi
      .adminList()
      .then((r) => setItems(r.items))
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
  useEffect(() => {
    void load();
  }, []);

  if (editing) {
    return (
      <EventForm
        initial={editing === 'new' ? null : editing}
        onDone={() => {
          setEditing(null);
          void load();
        }}
      />
    );
  }
  const opened = items?.find((e) => e.id === openId);
  if (opened)
    return (
      <Signups
        e={opened}
        onBack={() => {
          setOpenId(null);
          void load();
        }}
        onEdit={() => setEditing(opened)}
      />
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">
            Gérer les évènements
          </h2>
          <p className="text-sm text-aaj-gray font-bold mt-1">
            Évènements, formations et voyages : inscriptions, paiements et pointage.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
        >
          <Plus size={14} /> Nouvel évènement
        </button>
      </div>
      {err && <p className="text-sm text-red-700 font-bold">{err}</p>}
      {!items && !err && <Loader2 size={18} className="animate-spin text-aaj-gray" />}
      {items && items.length === 0 && (
        <p className="text-sm text-aaj-gray border border-dashed border-aaj-border rounded p-6 text-center">
          Aucun évènement. Créez le premier !
        </p>
      )}
      <div className="space-y-3">
        {items?.map((e) => (
          <div
            key={e.id}
            className="border border-aaj-border rounded p-4 flex flex-wrap items-center gap-4 justify-between"
          >
            <button
              type="button"
              onClick={() => setOpenId(e.id)}
              className="text-left flex-1 min-w-[220px]"
            >
              <p className="font-black text-aaj-dark">{e.title}</p>
              <p className="text-xs font-bold text-aaj-gray">
                {fmtEventDate(e.startsAt)} {e.location ? `— ${e.location}` : ''}
              </p>
              <p className="text-[10px] font-black uppercase tracking-widest text-aaj-royal mt-1">
                {EVENT_STATUS_LABELS[e.status]}
              </p>
            </button>
            <div className="text-xs font-bold text-aaj-dark text-right">
              <p>
                {e.counts?.total ?? 0} inscrit(s){e.capacity ? ` / ${e.capacity}` : ''}
              </p>
              <p className="text-aaj-gray">
                Encaissé {fmtPrice(e.counts?.collected ?? 0)} — attendu{' '}
                {fmtPrice(e.counts?.expected ?? 0)}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpenId(e.id)}
                className={`${btn} border border-aaj-border`}
              >
                Inscrits
              </button>
              <button
                type="button"
                aria-label="Modifier"
                onClick={() => setEditing(e)}
                className={`${btn} border border-aaj-border`}
              >
                <Pencil size={13} />
              </button>
              {(e.counts?.total ?? 0) === 0 && (
                <button
                  type="button"
                  aria-label="Supprimer"
                  onClick={async () => {
                    if (!window.confirm(`Supprimer « ${e.title} » ?`)) return;
                    await eventsApi.remove(e.id).catch((ex) => alert(ex?.message));
                    void load();
                  }}
                  className={`${btn} border border-aaj-border text-red-700`}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function EventForm({ initial, onDone }: { initial: AajEvent | null; onDone: () => void }) {
  const [f, setF] = useState<EventInput>(() => ({
    title: initial?.title || '',
    description: initial?.description || '',
    location: initial?.location || '',
    startsAt: toLocal(initial?.startsAt || null),
    endsAt: toLocal(initial?.endsAt || null),
    deadline: toLocal(initial?.deadline || null),
    capacity: initial?.capacity ? String(initial.capacity) : '',
    priceMember: String(initial?.priceMember ?? 0),
    pricePublic:
      initial?.pricePublic !== null && initial?.pricePublic !== undefined
        ? String(initial.pricePublic)
        : '',
    allowOnsite: initial?.allowOnsite ?? true,
    status: initial?.status || 'draft',
    imageUrl: initial?.imageUrl || '',
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof EventInput, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));

  const save = async (status: EventStatus) => {
    setErr('');
    if (f.title.trim().length < 3) return setErr('Titre requis.');
    if (!f.startsAt) return setErr('Date de début requise.');
    setBusy(true);
    try {
      await eventsApi.save(initial?.id || null, {
        ...f,
        status,
        startsAt: fromLocal(f.startsAt),
        endsAt: fromLocal(f.endsAt),
        deadline: fromLocal(f.deadline),
        priceMember: f.priceMember.replace(',', '.'),
        pricePublic: f.pricePublic.replace(',', '.'),
      });
      onDone();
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
        onClick={onDone}
        className="text-xs font-bold text-aaj-gray flex items-center gap-1"
      >
        <ArrowLeft size={14} /> Retour
      </button>
      <h2 className="text-xl font-black uppercase text-aaj-dark">
        {initial ? 'Modifier' : 'Nouvel'} évènement
      </h2>
      <div className="grid md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <label className={label} htmlFor="ev-title">
            Titre
          </label>
          <input
            id="ev-title"
            className={input}
            value={f.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </div>
        <div className="md:col-span-2">
          <label className={label} htmlFor="ev-desc">
            Description
          </label>
          <textarea
            id="ev-desc"
            rows={5}
            className={input}
            value={f.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-loc">
            Lieu
          </label>
          <input
            id="ev-loc"
            className={input}
            value={f.location}
            onChange={(e) => set('location', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-img">
            Image (URL, facultatif)
          </label>
          <input
            id="ev-img"
            className={input}
            value={f.imageUrl}
            onChange={(e) => set('imageUrl', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-start">
            Début
          </label>
          <input
            id="ev-start"
            type="datetime-local"
            className={input}
            value={f.startsAt}
            onChange={(e) => set('startsAt', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-end">
            Fin (facultatif)
          </label>
          <input
            id="ev-end"
            type="datetime-local"
            className={input}
            value={f.endsAt}
            onChange={(e) => set('endsAt', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-deadline">
            Date limite d&apos;inscription (facultatif)
          </label>
          <input
            id="ev-deadline"
            type="datetime-local"
            className={input}
            value={f.deadline}
            onChange={(e) => set('deadline', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-cap">
            Nombre de places (vide = illimité)
          </label>
          <input
            id="ev-cap"
            inputMode="numeric"
            className={input}
            value={f.capacity}
            onChange={(e) => set('capacity', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-pm">
            Tarif adhérent (DT, 0 = gratuit)
          </label>
          <input
            id="ev-pm"
            inputMode="decimal"
            className={input}
            value={f.priceMember}
            onChange={(e) => set('priceMember', e.target.value)}
          />
        </div>
        <div>
          <label className={label} htmlFor="ev-pp">
            Tarif public (DT, vide = réservé aux adhérents)
          </label>
          <input
            id="ev-pp"
            inputMode="decimal"
            className={input}
            value={f.pricePublic}
            onChange={(e) => set('pricePublic', e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-bold md:col-span-2">
          <input
            type="checkbox"
            checked={f.allowOnsite}
            onChange={(e) => set('allowOnsite', e.target.checked)}
          />
          Autoriser le règlement sur place / par virement (sinon carte uniquement)
        </label>
      </div>
      {err && <p className="text-sm font-bold text-red-700">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void save('draft')}
          className={`${btn} border border-aaj-border`}
        >
          Enregistrer en brouillon
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save('open')}
          className={`${btn} bg-aaj-royal text-white`}
        >
          {busy && <Loader2 size={14} className="animate-spin" />} Publier (inscriptions ouvertes)
        </button>
        {initial && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save('closed')}
              className={`${btn} border border-aaj-border`}
            >
              Clore les inscriptions
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => window.confirm("Annuler l'évènement ?") && void save('cancelled')}
              className={`${btn} border border-red-200 text-red-700`}
            >
              Annuler l&apos;évènement
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Signups({ e, onBack, onEdit }: { e: AajEvent; onBack: () => void; onEdit: () => void }) {
  const [items, setItems] = useState<EventSignup[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [add, setAdd] = useState({ fullName: '', email: '', phone: '', price: '' });

  const load = () =>
    eventsApi
      .signups(e.id)
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.id]);

  const act = async (s: EventSignup, action: Parameters<typeof eventsApi.signupAction>[1]) => {
    let payload = {};
    if (action === 'paid') {
      const m = window.prompt(
        `Mode de paiement (${Object.keys(PAYMENT_METHODS).join(', ')}) :`,
        'especes'
      );
      if (m === null) return;
      payload = { method: m.trim() || 'especes' };
    }
    if (action === 'cancel' && !window.confirm(`Annuler l'inscription de ${s.fullName} ?`)) return;
    setBusy(s.id);
    try {
      const r = await eventsApi.signupAction(s.id, action, payload);
      setItems((list) => (list || []).map((x) => (x.id === s.id ? r.item : x)));
    } catch (ex: any) {
      alert(ex?.message || 'Action impossible.');
    } finally {
      setBusy(null);
    }
  };

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (items || []).filter(
      (s) => !n || `${s.fullName} ${s.email} ${s.phone || ''}`.toLowerCase().includes(n)
    );
  }, [items, q]);
  const active = (items || []).filter((s) => s.status !== 'cancelled');
  const present = active.filter((s) => s.checkedInAt).length;

  const csv = () => {
    const rows = [
      [
        'Nom',
        'E-mail',
        'Téléphone',
        'Adhérent',
        'Montant',
        'Statut',
        'Mode',
        'Reçu',
        'Inscrit le',
        'Présent',
      ],
      ...(items || []).map((s) => [
        s.fullName,
        s.email,
        s.phone || '',
        s.uid ? 'oui' : 'non',
        String(s.price).replace('.', ','),
        SIGNUP_STATUS_LABELS[s.status],
        s.payMethod ? PAYMENT_METHODS[s.payMethod] || s.payMethod : '',
        s.receiptNo || '',
        new Date(s.createdAt).toLocaleString('fr-FR'),
        s.checkedInAt ? 'oui' : '',
      ]),
    ];
    const body = rows
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8' }));
    a.download = `inscrits-${e.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40)}.csv`;
    a.click();
  };

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="text-xs font-bold text-aaj-gray flex items-center gap-1"
      >
        <ArrowLeft size={14} /> Tous les évènements
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-aaj-dark">{e.title}</h2>
          <p className="text-xs font-bold text-aaj-gray">
            {fmtEventDate(e.startsAt)} — {EVENT_STATUS_LABELS[e.status]}
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onEdit} className={`${btn} border border-aaj-border`}>
            <Pencil size={13} /> Modifier
          </button>
          <button type="button" onClick={csv} className={`${btn} border border-aaj-border`}>
            <Download size={13} /> CSV
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          ['Inscrits', `${active.length}${e.capacity ? ` / ${e.capacity}` : ''}`],
          ['Payés', String(active.filter((s) => s.status === 'paid').length)],
          ['À régler', String(active.filter((s) => s.status === 'pending').length)],
          ['Présents', `${present} / ${active.length}`],
        ].map(([k, v]) => (
          <div key={k} className="border border-aaj-border rounded p-3">
            <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">{k}</p>
            <p className="text-xl font-black text-aaj-dark">{v}</p>
          </div>
        ))}
      </div>
      <input
        placeholder="Rechercher un inscrit…"
        aria-label="Rechercher un inscrit"
        value={q}
        onChange={(ev) => setQ(ev.target.value)}
        className={input}
      />
      {!items ? (
        <Loader2 size={18} className="animate-spin text-aaj-gray" />
      ) : (
        <div className="overflow-x-auto border border-aaj-border rounded">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-widest text-aaj-gray">
              <tr>
                <th className="text-left p-2">Nom</th>
                <th className="text-left p-2">Contact</th>
                <th className="text-right p-2">Montant</th>
                <th className="text-left p-2">Statut</th>
                <th className="text-left p-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((s) => (
                <tr
                  key={s.id}
                  className={`border-t border-aaj-border ${s.status === 'cancelled' ? 'opacity-50' : ''}`}
                >
                  <td className="p-2 font-bold">
                    {s.fullName}{' '}
                    {s.uid && <span className="text-[10px] text-aaj-royal">(adhérent)</span>}
                  </td>
                  <td className="p-2">
                    {s.email}
                    {s.phone && <span className="block text-aaj-gray">{s.phone}</span>}
                  </td>
                  <td className="p-2 text-right">{fmtPrice(s.price)}</td>
                  <td className="p-2">
                    <span
                      className={`px-2 py-0.5 rounded font-black text-[10px] uppercase ${SIGNUP_STATUS_TONES[s.status]}`}
                    >
                      {SIGNUP_STATUS_LABELS[s.status]}
                    </span>
                    {s.receiptNo && <span className="block text-aaj-gray">Reçu {s.receiptNo}</span>}
                    {s.checkedInAt && (
                      <span className="block text-green-700 font-bold">
                        <CheckCircle2 size={11} className="inline" /> présent
                      </span>
                    )}
                  </td>
                  <td className="p-2">
                    {s.status !== 'cancelled' && (
                      <div className="flex flex-wrap gap-1">
                        {s.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s, 'paid')}
                            className="px-2 py-1 rounded border border-aaj-border font-bold"
                          >
                            Marquer payé
                          </button>
                        )}
                        {s.status === 'paid' && s.payMethod !== 'carte' && (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s, 'unpaid')}
                            className="px-2 py-1 rounded border border-aaj-border font-bold"
                          >
                            Annuler le paiement
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy === s.id}
                          onClick={() => void act(s, s.checkedInAt ? 'uncheckin' : 'checkin')}
                          className="px-2 py-1 rounded border border-aaj-border font-bold inline-flex items-center gap-1"
                        >
                          <UserCheck size={11} /> {s.checkedInAt ? 'Dépointer' : 'Pointer'}
                        </button>
                        {s.status !== 'paid' && (
                          <button
                            type="button"
                            disabled={busy === s.id}
                            onClick={() => void act(s, 'cancel')}
                            className="px-2 py-1 rounded border border-red-200 text-red-700 font-bold"
                          >
                            Annuler
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="border border-aaj-border rounded p-4 space-y-2">
        <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
          Inscrire quelqu&apos;un
        </p>
        <div className="grid md:grid-cols-4 gap-2">
          <input
            placeholder="Nom complet"
            aria-label="Nom complet"
            className={input}
            value={add.fullName}
            onChange={(ev) => setAdd({ ...add, fullName: ev.target.value })}
          />
          <input
            placeholder="E-mail"
            aria-label="E-mail"
            className={input}
            value={add.email}
            onChange={(ev) => setAdd({ ...add, email: ev.target.value })}
          />
          <input
            placeholder="Téléphone"
            aria-label="Téléphone"
            className={input}
            value={add.phone}
            onChange={(ev) => setAdd({ ...add, phone: ev.target.value })}
          />
          <input
            placeholder="Montant (défaut : tarif)"
            aria-label="Montant"
            className={input}
            value={add.price}
            onChange={(ev) => setAdd({ ...add, price: ev.target.value })}
          />
        </div>
        <button
          type="button"
          onClick={async () => {
            try {
              const r = await eventsApi.addSignup(e.id, add);
              setItems(r.items);
              setAdd({ fullName: '', email: '', phone: '', price: '' });
            } catch (ex: any) {
              alert(ex?.message || 'Inscription impossible.');
            }
          }}
          className={`${btn} bg-aaj-dark text-white`}
        >
          <Plus size={13} /> Ajouter
        </button>
      </div>
    </div>
  );
}
