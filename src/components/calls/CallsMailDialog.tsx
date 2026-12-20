/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Envoi groupé d'un ou plusieurs appels à candidatures par email : un seul
// email par adhérent, avec un message pré-rempli et modifiable, puis une
// fiche par appel. Tous les adhérents sont cochés au départ ; on peut en
// décocher un par un ou par catégorie (ex. fonction publique, autre).

import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Mail, Search, Send, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { CALL_STATUS_META, formatDeadline, type CallStatus } from './callsShared';

type Member = { uid: string; name: string; email: string; category: string; optedOut: boolean };

const NO_CATEGORY = 'Sans catégorie';

const inputCls =
  'w-full bg-white border border-aaj-border rounded px-3 py-2.5 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none';
const labelCls = 'text-[10px] font-black uppercase tracking-widest text-aaj-gray';

function defaultSubject(calls: any[]): string {
  if (calls.length === 1) return `[AAJ] Appel à candidatures : ${calls[0].title}`;
  const orgs = Array.from(
    new Set(calls.map((c) => String(c.organizer || '').trim()).filter(Boolean))
  );
  const suffix = orgs.length === 1 ? ` — ${orgs[0].split('/')[0].trim()}` : '';
  return `[AAJ] ${calls.length} appels à candidatures${suffix}`;
}

const siteOrigin = () =>
  typeof window !== 'undefined' ? window.location.origin : 'https://aaj-web.com';
const callLink = (id: string) =>
  `${siteOrigin()}/espace-adherents?tab=calls&open=${encodeURIComponent(id)}`;

function defaultMessage(calls: any[]): string {
  const list = calls
    .map(
      (c) =>
        `• ${c.title}${c.deadline ? ` (date limite : ${formatDeadline(c.deadline)})` : ''}\n  ${callLink(c.id)}`
    )
    .join('\n\n');
  const intro =
    calls.length === 1
      ? "L'AAJ a le plaisir de vous informer de la publication de l'appel à candidatures suivant :"
      : `L'AAJ a le plaisir de vous informer de la publication de ${calls.length} appels à candidatures :`;
  return [
    'Bonjour {prenom},',
    '',
    intro,
    '',
    list,
    '',
    calls.length === 1
      ? "Vous trouverez ci-dessous le détail de l'appel et les documents associés. Les candidatures se déposent directement depuis votre espace adhérent."
      : 'Vous trouverez ci-dessous le détail de chaque appel et les documents associés. Les candidatures se déposent directement depuis votre espace adhérent, appel par appel.',
    '',
    `Tous les appels en cours : ${siteOrigin()}/espace-adherents?tab=calls`,
    '',
    'Bien cordialement,',
    "Le bureau de l'AAJ",
  ].join('\n');
}

export const CallsMailDialog = ({
  calls,
  initialIds,
  onClose,
}: {
  /** Appels envoyables (hors brouillons). */
  calls: any[];
  initialIds: string[];
  onClose: () => void;
}) => {
  const toast = useToast();
  const [callIds, setCallIds] = useState<string[]>(initialIds);
  const selectedCalls = useMemo(
    () => calls.filter((c) => callIds.includes(c.id)),
    [calls, callIds]
  );

  const [subject, setSubject] = useState(() => defaultSubject(selectedCalls));
  const [message, setMessage] = useState(() => defaultMessage(selectedCalls));
  const [subjectEdited, setSubjectEdited] = useState(false);
  const [messageEdited, setMessageEdited] = useState(false);
  // Tant que le texte n'a pas été retouché, il suit la sélection d'appels.
  useEffect(() => {
    if (selectedCalls.length === 0) return;
    if (!subjectEdited) setSubject(defaultSubject(selectedCalls));
    if (!messageEdited) setMessage(defaultMessage(selectedCalls));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCalls]);

  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<false | 'test' | 'send'>(false);

  useEffect(() => {
    let alive = true;
    api
      .callsMailRecipients()
      .then((res) => {
        if (!alive) return;
        setMembers(res.members);
        setOpen(new Set(res.members.map((m) => m.category?.trim() || NO_CATEGORY)));
        setChecked(new Set(res.members.filter((m) => !m.optedOut).map((m) => m.uid)));
      })
      .catch(
        (err) => alive && setLoadError(err?.message || 'Impossible de charger les adhérents.')
      );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const groups = useMemo(() => {
    const map = new Map<string, Member[]>();
    for (const m of members || []) {
      const k = m.category?.trim() || NO_CATEGORY;
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(m);
    }
    return Array.from(map.entries()).sort(([a], [b]) =>
      a === NO_CATEGORY ? 1 : b === NO_CATEGORY ? -1 : a.localeCompare(b, 'fr')
    );
  }, [members]);

  const q = query.trim().toLowerCase();
  const matches = (m: Member) => !q || m.name.toLowerCase().includes(q) || m.email.includes(q);

  const setMany = (uids: string[], on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const u of uids) {
        if (on) next.add(u);
        else next.delete(u);
      }
      return next;
    });
  const toggleOpen = (k: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const send = async (test: boolean) => {
    if (selectedCalls.length === 0) return toast.error('Sélectionnez au moins un appel.');
    if (!subject.trim()) return toast.error("L'objet est obligatoire.");
    if (!test) {
      if (checked.size === 0) return toast.error('Aucun destinataire coché.');
      const ok = window.confirm(
        `Envoyer ${selectedCalls.length > 1 ? `les ${selectedCalls.length} appels` : "l'appel"} à ${checked.size} adhérent(s) ?`
      );
      if (!ok) return;
    }
    setBusy(test ? 'test' : 'send');
    try {
      const res = await api.callsMailSend({
        callIds: selectedCalls.map((c) => c.id),
        uids: test ? [] : Array.from(checked),
        subject,
        message,
        test,
      });
      if (test) {
        toast.success('Email de test envoyé à votre adresse.');
      } else {
        toast.success(`${res.queued} email(s) en cours d'envoi.`);
        onClose();
      }
    } catch (err: any) {
      toast.error(err?.message || "Erreur lors de l'envoi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-aaj-dark/60 flex items-start md:items-center justify-center p-2 md:p-6 overflow-y-auto"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="bg-white rounded shadow-2xl w-full max-w-5xl max-h-[95vh] flex flex-col">
        <div className="px-6 py-4 border-b border-aaj-border flex items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tighter flex items-center gap-2">
              <Mail size={18} className="text-aaj-royal" /> Envoyer aux adhérents
            </h3>
            <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray mt-1">
              Un seul email par adhérent, regroupant les appels cochés.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={!!busy}
            className="p-2 text-aaj-gray hover:text-aaj-dark"
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-2">
          {/* Colonne gauche : appels + message */}
          <div className="p-6 space-y-5 lg:border-r border-aaj-border">
            <div className="space-y-2">
              <p className={labelCls}>
                Appels à inclure ({selectedCalls.length}/{calls.length})
              </p>
              <div className="border border-aaj-border rounded divide-y divide-aaj-border max-h-56 overflow-y-auto">
                {calls.map((c) => (
                  <label
                    key={c.id}
                    className="flex items-start gap-3 px-3 py-2.5 cursor-pointer hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 accent-aaj-royal"
                      checked={callIds.includes(c.id)}
                      onChange={(e) =>
                        setCallIds((prev) =>
                          e.target.checked
                            ? calls
                                .filter((x) => x.id === c.id || prev.includes(x.id))
                                .map((x) => x.id)
                            : prev.filter((id) => id !== c.id)
                        )
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-[12px] font-bold text-aaj-dark leading-snug">
                        {c.title}
                      </span>
                      <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray mt-0.5">
                        {CALL_STATUS_META[(c.status as CallStatus) || 'open']?.label} · Date limite
                        : {formatDeadline(c.deadline)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className={labelCls} htmlFor="calls-mail-subject">
                Objet
              </label>
              <input
                id="calls-mail-subject"
                className={inputCls}
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setSubjectEdited(true);
                }}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className={labelCls} htmlFor="calls-mail-message">
                  Message
                </label>
                {(subjectEdited || messageEdited) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSubject(defaultSubject(selectedCalls));
                      setMessage(defaultMessage(selectedCalls));
                      setSubjectEdited(false);
                      setMessageEdited(false);
                    }}
                    className="text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                  >
                    Rétablir le texte proposé
                  </button>
                )}
              </div>
              <textarea
                id="calls-mail-message"
                rows={13}
                className={`${inputCls} leading-relaxed`}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  setMessageEdited(true);
                }}
              />
              <p className="text-[10px] text-aaj-gray leading-relaxed">
                <strong>{'{prenom}'}</strong> et <strong>{'{nom}'}</strong> sont remplacés pour
                chaque adhérent. La fiche de chaque appel (organisateur, date limite, résumé, pièces
                jointes et lien pour candidater) est ajoutée automatiquement sous le message.
              </p>
            </div>
          </div>

          {/* Colonne droite : destinataires */}
          <div className="p-6 space-y-3 flex flex-col min-h-0">
            <div className="flex items-center justify-between gap-2">
              <p className={labelCls}>
                Destinataires ({checked.size}
                {members ? `/${members.length}` : ''})
              </p>
              {members && (
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setMany(
                        members.map((m) => m.uid),
                        true
                      )
                    }
                    className="text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                  >
                    Tout cocher
                  </button>
                  <button
                    type="button"
                    onClick={() => setChecked(new Set())}
                    className="text-[9px] font-black uppercase tracking-widest text-aaj-gray hover:underline"
                  >
                    Tout décocher
                  </button>
                </div>
              )}
            </div>
            {members && groups.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {groups.map(([cat, list]) => {
                  const n = list.filter((m) => checked.has(m.uid)).length;
                  const all = n === list.length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        setMany(
                          list.map((m) => m.uid),
                          !all
                        )
                      }
                      title={all ? `Décocher : ${cat}` : `Cocher : ${cat}`}
                      className={`px-2.5 py-1 rounded border text-[9px] font-black uppercase tracking-widest transition-all ${
                        all
                          ? 'bg-aaj-dark text-white border-aaj-dark'
                          : n > 0
                            ? 'bg-aaj-soft text-aaj-royal border-aaj-royal/40'
                            : 'bg-white text-aaj-gray border-aaj-border line-through'
                      }`}
                    >
                      {cat} {n}/{list.length}
                    </button>
                  );
                })}
              </div>
            )}
            <div className="relative">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray"
              />
              <input
                className={`${inputCls} pl-8`}
                placeholder="Rechercher un adhérent…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <div className="border border-aaj-border rounded flex-1 min-h-[240px] max-h-[52vh] overflow-y-auto">
              {loadError ? (
                <p className="p-4 text-[11px] font-bold text-red-600">{loadError}</p>
              ) : !members ? (
                <p className="p-4 text-[11px] font-bold text-aaj-gray flex items-center gap-2">
                  <Loader2 size={14} className="animate-spin" /> Chargement des adhérents…
                </p>
              ) : members.length === 0 ? (
                <p className="p-4 text-[11px] font-bold text-aaj-gray">Aucun adhérent actif.</p>
              ) : (
                groups.map(([cat, list]) => {
                  const visible = list.filter(matches);
                  if (visible.length === 0) return null;
                  const n = list.filter((m) => checked.has(m.uid)).length;
                  const expanded = !!q || open.has(cat);
                  return (
                    <div key={cat} className="border-b border-aaj-border last:border-b-0">
                      <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 sticky top-0 z-[1]">
                        <input
                          type="checkbox"
                          className="accent-aaj-royal"
                          checked={n === list.length}
                          ref={(el) => {
                            if (el) el.indeterminate = n > 0 && n < list.length;
                          }}
                          onChange={(e) =>
                            setMany(
                              list.map((m) => m.uid),
                              e.target.checked
                            )
                          }
                          aria-label={`Catégorie ${cat}`}
                        />
                        <button
                          type="button"
                          onClick={() => toggleOpen(cat)}
                          className="flex-1 flex items-center gap-1.5 text-left text-[10px] font-black uppercase tracking-widest text-aaj-dark"
                        >
                          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          {cat}
                          <span className="ml-auto text-aaj-gray">
                            {n}/{list.length}
                          </span>
                        </button>
                      </div>
                      {expanded &&
                        visible.map((m) => (
                          <label
                            key={m.uid}
                            className="flex items-center gap-3 px-3 py-1.5 pl-8 cursor-pointer hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              className="accent-aaj-royal"
                              checked={checked.has(m.uid)}
                              onChange={(e) => setMany([m.uid], e.target.checked)}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block text-[12px] font-bold text-aaj-dark truncate">
                                {m.name}
                              </span>
                              <span className="block text-[10px] text-aaj-gray truncate">
                                {m.email}
                              </span>
                            </span>
                            {m.optedOut && (
                              <span
                                className="text-[8px] font-black uppercase tracking-widest text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded shrink-0"
                                title="A désactivé les emails « appels » dans ses préférences"
                              >
                                Désabonné
                              </span>
                            )}
                          </label>
                        ))}
                    </div>
                  );
                })
              )}
            </div>
            {members?.some((m) => m.optedOut) && (
              <p className="text-[10px] text-aaj-gray">
                Les adhérents « désabonnés » des emails d'appels sont décochés par défaut.
              </p>
            )}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-aaj-border flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-3">
          <button
            type="button"
            onClick={() => send(true)}
            disabled={!!busy || selectedCalls.length === 0}
            className="inline-flex items-center justify-center gap-2 border border-aaj-border px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:border-aaj-dark disabled:opacity-40"
          >
            {busy === 'test' ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}{' '}
            M'envoyer un test
          </button>
          <button
            type="button"
            onClick={() => send(false)}
            disabled={!!busy || selectedCalls.length === 0 || checked.size === 0}
            className="inline-flex items-center justify-center gap-2 bg-aaj-dark text-white px-5 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal disabled:opacity-40"
          >
            {busy === 'send' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}{' '}
            Envoyer à {checked.size} adhérent(s)
          </button>
        </div>
      </div>
    </div>
  );
};
