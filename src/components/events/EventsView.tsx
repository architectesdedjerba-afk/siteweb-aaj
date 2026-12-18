/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Évènements & formations — inscription (adhérent connecté ou visiteur),
 * paiement par carte ou sur place, et « Mes inscriptions ».
 * Utilisé dans l'espace adhérent (member) et sur la page publique.
 */
import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Loader2,
  Lock,
  MapPin,
  Users,
  XCircle,
} from 'lucide-react';
import {
  eventsApi,
  fmtEventDate,
  fmtPrice,
  SIGNUP_STATUS_LABELS,
  SIGNUP_STATUS_TONES,
  type AajEvent,
  type EventSignup,
} from '../../lib/events';

const RETURN: Record<string, { ok: boolean; text: string }> = {
  ok: {
    ok: true,
    text: 'Paiement accepté : votre inscription est confirmée. Un e-mail vous a été envoyé.',
  },
  test: { ok: true, text: 'Paiement TEST accepté (aucune inscription réellement payée).' },
  failed: {
    ok: false,
    text: "Le paiement n'a pas abouti. Votre place est réservée : vous pouvez réessayer ou régler sur place.",
  },
  pending: { ok: false, text: 'Paiement en cours de confirmation par la banque.' },
  check: { ok: false, text: "Paiement reçu, en cours de vérification par l'association." },
};

export function EventsView({ publicMode = false }: { publicMode?: boolean }) {
  const [items, setItems] = useState<AajEvent[] | null>(null);
  const [isMember, setIsMember] = useState(false);
  const [card, setCard] = useState(false);
  const [mine, setMine] = useState<EventSignup[]>([]);
  const [err, setErr] = useState('');
  const [ret] = useState(() => new URLSearchParams(window.location.search).get('payment'));

  const load = () => {
    eventsApi
      .list()
      .then((r) => {
        setItems(r.items);
        setIsMember(r.isMember);
        setCard(r.cardPayment);
      })
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
    if (!publicMode) {
      eventsApi
        .mine()
        .then((r) => setMine(r.items))
        .catch(() => setMine([]));
    }
  };
  useEffect(() => {
    load();
    if (ret) {
      const url = new URL(window.location.href);
      ['payment', 'order', 'event'].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(null, '', url.toString());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const msg = ret ? RETURN[ret] : null;
  const past = mine.filter((s) => s.eventStartsAt && new Date(s.eventStartsAt) < new Date());

  return (
    <div className="space-y-6">
      {!publicMode && (
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">
            Évènements & formations
          </h2>
          <p className="text-sm text-aaj-gray font-bold mt-1">
            Inscrivez-vous aux évènements, formations et voyages de l&apos;association.
          </p>
        </div>
      )}
      {msg && (
        <p
          role="status"
          className={`flex items-start gap-2 text-sm font-bold rounded p-3 border ${
            msg.ok
              ? 'text-green-800 bg-green-50 border-green-100'
              : 'text-amber-800 bg-amber-50 border-amber-100'
          }`}
        >
          {msg.ok ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          )}
          {msg.text}
        </p>
      )}
      {err && <p className="text-sm text-red-700 font-bold">{err}</p>}
      {!items && !err && (
        <p className="text-sm text-aaj-gray flex items-center gap-2">
          <Loader2 size={16} className="animate-spin" /> Chargement…
        </p>
      )}
      {items && items.length === 0 && (
        <p className="text-sm text-aaj-gray border border-dashed border-aaj-border rounded p-6 text-center">
          Aucun évènement à venir pour le moment.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {items?.map((e) => (
          <EventCard
            key={e.id}
            e={e}
            isMember={isMember}
            card={card}
            publicMode={publicMode}
            onChange={load}
          />
        ))}
      </div>
      {!publicMode && past.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
            Mes participations passées
          </p>
          {past.map((s) => (
            <p key={s.id} className="text-sm font-bold text-aaj-dark">
              {s.eventTitle} —{' '}
              {s.eventStartsAt && new Date(s.eventStartsAt).toLocaleDateString('fr-FR')}{' '}
              <span
                className={`ml-1 px-2 py-0.5 rounded text-[10px] uppercase ${SIGNUP_STATUS_TONES[s.status]}`}
              >
                {SIGNUP_STATUS_LABELS[s.status]}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function EventCard({
  e,
  isMember,
  card,
  publicMode,
  onChange,
}: {
  e: AajEvent;
  isMember: boolean;
  card: boolean;
  publicMode: boolean;
  onChange: () => void;
}) {
  const price = isMember ? e.priceMember : e.pricePublic;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ fullName: '', email: '', phone: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const s = e.mySignup;
  const full = e.remaining !== null && e.remaining <= 0;

  const submit = async (pay: 'card' | 'onsite') => {
    setError('');
    if (
      !isMember &&
      (form.fullName.trim().length < 3 || !/^\S+@\S+\.\S+$/.test(form.email.trim()))
    ) {
      return setError('Indiquez votre nom complet et une adresse e-mail valide.');
    }
    setBusy(pay);
    try {
      const r = await eventsApi.signup(e.id, { ...form, pay });
      if (r.formUrl) {
        window.location.assign(r.formUrl);
        return;
      }
      setDone(
        r.signup.status === 'free'
          ? 'Inscription confirmée ! Un e-mail de confirmation vous a été envoyé.'
          : 'Inscription enregistrée. Le montant est à régler sur place ou auprès du trésorier.'
      );
      setOpen(false);
      onChange();
    } catch (ex: any) {
      setError(ex?.message || "L'inscription a échoué.");
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!window.confirm('Annuler votre inscription ?')) return;
    try {
      await eventsApi.cancel(e.id);
      onChange();
    } catch (ex: any) {
      alert(ex?.message || 'Annulation impossible.');
    }
  };

  const btn =
    'inline-flex items-center gap-2 px-4 py-2.5 rounded text-xs font-black uppercase tracking-widest disabled:opacity-60';

  return (
    <article className="border border-aaj-border rounded overflow-hidden bg-white flex flex-col">
      {e.imageUrl && (
        <img src={e.imageUrl} alt="" className="w-full h-40 object-cover" loading="lazy" />
      )}
      <div className="p-5 space-y-3 flex-1 flex flex-col">
        <h3 className="text-lg font-black text-aaj-dark leading-tight">{e.title}</h3>
        <div className="text-xs font-bold text-aaj-gray space-y-1">
          <p className="flex items-center gap-1.5">
            <CalendarDays size={13} /> {fmtEventDate(e.startsAt)}
          </p>
          {e.location && (
            <p className="flex items-center gap-1.5">
              <MapPin size={13} /> {e.location}
            </p>
          )}
          {e.remaining !== null && (
            <p className="flex items-center gap-1.5">
              <Users size={13} /> {full ? 'Complet' : `${e.remaining} place(s) restante(s)`}
            </p>
          )}
        </div>
        {e.description && (
          <p className="text-sm text-aaj-dark whitespace-pre-line">{e.description}</p>
        )}
        <p className="text-sm font-black text-aaj-royal">
          {isMember ? 'Tarif adhérent : ' : 'Tarif : '}
          {fmtPrice(price)}
          {isMember && e.pricePublic !== null && e.pricePublic !== e.priceMember && (
            <span className="text-aaj-gray font-bold"> (public : {fmtPrice(e.pricePublic)})</span>
          )}
        </p>
        <div className="mt-auto space-y-2">
          {done && (
            <p className="text-xs font-bold text-green-700 flex items-center gap-1.5">
              <CheckCircle2 size={14} /> {done}
            </p>
          )}
          {s && !publicMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-1 rounded text-[10px] font-black uppercase ${SIGNUP_STATUS_TONES[s.status]}`}
              >
                Inscrit(e) — {SIGNUP_STATUS_LABELS[s.status]}
              </span>
              {s.status === 'pending' && card && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void submit('card')}
                  className={`${btn} bg-aaj-royal text-white`}
                >
                  {busy === 'card' ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Lock size={14} />
                  )}{' '}
                  Payer {fmtPrice(s.price)} par carte
                </button>
              )}
              {s.status !== 'paid' && (
                <button
                  type="button"
                  onClick={() => void cancel()}
                  className="text-xs font-bold text-red-700 hover:underline"
                >
                  Annuler mon inscription
                </button>
              )}
            </div>
          ) : !e.registrationOpen ? (
            <p className="text-xs font-bold text-aaj-gray">Inscriptions closes.</p>
          ) : full ? (
            <p className="text-xs font-bold text-aaj-gray">Complet.</p>
          ) : !open ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={`${btn} bg-aaj-dark text-white hover:bg-aaj-royal`}
            >
              S&apos;inscrire
            </button>
          ) : (
            <div className="space-y-2 border-t border-aaj-border pt-3">
              {!isMember && (
                <>
                  <input
                    placeholder="Nom complet"
                    aria-label="Nom complet"
                    value={form.fullName}
                    onChange={(ev) => setForm({ ...form, fullName: ev.target.value })}
                    className="w-full px-3 py-2 border border-aaj-border rounded text-sm"
                  />
                  <input
                    placeholder="E-mail"
                    aria-label="E-mail"
                    type="email"
                    value={form.email}
                    onChange={(ev) => setForm({ ...form, email: ev.target.value })}
                    className="w-full px-3 py-2 border border-aaj-border rounded text-sm"
                  />
                </>
              )}
              <input
                placeholder="Téléphone (facultatif)"
                aria-label="Téléphone"
                value={form.phone}
                onChange={(ev) => setForm({ ...form, phone: ev.target.value })}
                className="w-full px-3 py-2 border border-aaj-border rounded text-sm"
              />
              {error && (
                <p className="text-xs font-bold text-red-700 flex items-center gap-1.5">
                  <XCircle size={13} /> {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {price !== null && price > 0 && card && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void submit('card')}
                    className={`${btn} bg-aaj-royal text-white`}
                  >
                    {busy === 'card' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Lock size={14} />
                    )}
                    Payer {fmtPrice(price)} par carte
                  </button>
                )}
                {(price === 0 || e.allowOnsite) && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void submit('onsite')}
                    className={`${btn} bg-aaj-dark text-white`}
                  >
                    {busy === 'onsite' && <Loader2 size={14} className="animate-spin" />}
                    {price === 0 ? "Confirmer l'inscription" : 'Régler sur place'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-xs font-bold text-aaj-gray"
                >
                  Annuler
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
