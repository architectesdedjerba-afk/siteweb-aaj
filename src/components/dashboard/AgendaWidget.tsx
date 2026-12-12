/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Widget « Agenda » de l'accueil : mini-calendrier du mois et liste des
// prochaines échéances (évènements annoncés, clôtures d'appels à
// candidatures, séances des commissions). Un clic sur un jour affiche les
// éléments de ce jour.

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export type AgendaKind = 'event' | 'call' | 'commission';

export interface AgendaItem {
  id: string;
  /** Date ISO `YYYY-MM-DD`. */
  date: string;
  title: string;
  detail?: string;
  kind: AgendaKind;
  /** Couleur du point (sinon celle du type). */
  color?: string;
  onOpen: () => void;
}

export const AGENDA_KIND_META: Record<AgendaKind, { label: string; color: string }> = {
  event: { label: 'Évènement', color: '#0047AB' },
  call: { label: "Clôture d'appel", color: '#D97706' },
  commission: { label: 'Commission', color: '#059669' },
};

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

const MONTHS_SHORT = [
  'janv',
  'févr',
  'mars',
  'avr',
  'mai',
  'juin',
  'juil',
  'août',
  'sept',
  'oct',
  'nov',
  'déc',
];

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const iso = (y: number, m0: number, d: number) => `${y}-${pad(m0 + 1)}-${pad(d)}`;
const todayIso = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
};

/** Normalise une date venue de la base (ISO, avec ou sans heure). */
export function toAgendaDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

const formatDay = (d: string) => {
  const [y, m, day] = d.split('-').map((x) => parseInt(x, 10));
  return { day, month: MONTHS_SHORT[m - 1] ?? '', year: y };
};

const formatLong = (d: string) => {
  const [y, m, day] = d.split('-').map((x) => parseInt(x, 10));
  return `${day} ${MONTHS[m - 1]} ${y}`;
};

export const AgendaWidget = ({ items }: { items: AgendaItem[] }) => {
  const today = todayIso();
  const [cursor, setCursor] = useState(() => {
    const t = new Date();
    return { y: t.getFullYear(), m: t.getMonth() };
  });
  const [selected, setSelected] = useState<string | null>(null);

  const byDate = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const it of items) {
      const list = map.get(it.date) ?? [];
      list.push(it);
      map.set(it.date, list);
    }
    return map;
  }, [items]);

  const cells = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1);
    const offset = (first.getDay() + 6) % 7; // lundi = 0
    const days = new Date(cursor.y, cursor.m + 1, 0).getDate();
    const out: (string | null)[] = Array.from({ length: offset }, () => null);
    for (let d = 1; d <= days; d++) out.push(iso(cursor.y, cursor.m, d));
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [cursor]);

  const upcoming = useMemo(
    () =>
      items
        .filter((it) => it.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 5),
    [items, today]
  );

  const list = selected ? (byDate.get(selected) ?? []) : upcoming;

  const shift = (delta: number) => {
    setSelected(null);
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <button
            type="button"
            onClick={() => shift(-1)}
            aria-label="Mois précédent"
            className="w-8 h-8 rounded-md flex items-center justify-center text-aaj-gray hover:bg-slate-100 hover:text-aaj-dark"
          >
            <ChevronLeft size={16} />
          </button>
          <span
            className="text-[13px] font-bold text-aaj-dark first-letter:uppercase"
            aria-live="polite"
          >
            {MONTHS[cursor.m]} {cursor.y}
          </span>
          <button
            type="button"
            onClick={() => shift(1)}
            aria-label="Mois suivant"
            className="w-8 h-8 rounded-md flex items-center justify-center text-aaj-gray hover:bg-slate-100 hover:text-aaj-dark"
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center" role="grid" aria-label="Calendrier">
          {WEEKDAYS.map((w, i) => (
            <div
              key={i}
              className="text-[11px] font-semibold text-aaj-gray py-1"
              aria-hidden="true"
            >
              {w}
            </div>
          ))}
          {cells.map((d, i) => {
            if (!d) return <div key={`e${i}`} />;
            const dayItems = byDate.get(d) ?? [];
            const isToday = d === today;
            const isSel = d === selected;
            const dayNum = parseInt(d.slice(8), 10);
            return (
              <button
                key={d}
                type="button"
                disabled={dayItems.length === 0}
                onClick={() => setSelected(isSel ? null : d)}
                aria-pressed={isSel}
                aria-label={`${formatLong(d)}${dayItems.length ? `, ${dayItems.length} élément${dayItems.length > 1 ? 's' : ''}` : ''}`}
                className={`relative h-9 rounded-md text-[12px] flex flex-col items-center justify-center transition-colors ${
                  isSel
                    ? 'bg-aaj-royal text-white font-bold'
                    : isToday
                      ? 'bg-aaj-soft text-aaj-royal font-bold'
                      : dayItems.length
                        ? 'text-aaj-dark font-semibold hover:bg-slate-100'
                        : 'text-aaj-gray'
                }`}
              >
                {dayNum}
                {dayItems.length > 0 && (
                  <span className="absolute bottom-1 flex gap-0.5" aria-hidden="true">
                    {dayItems.slice(0, 3).map((it) => (
                      <span
                        key={it.id}
                        className="w-1 h-1 rounded-full"
                        style={{
                          backgroundColor: isSel
                            ? '#fff'
                            : it.color || AGENDA_KIND_META[it.kind].color,
                        }}
                      />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <h3 className="text-[12px] font-bold uppercase tracking-[0.08em] text-aaj-gray">
            {selected ? formatLong(selected) : 'À venir'}
          </h3>
          {selected && (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-[12px] font-semibold text-aaj-royal hover:text-aaj-dark"
            >
              Voir à venir
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <p className="text-[13px] text-aaj-gray py-3">Aucune échéance à venir.</p>
        ) : (
          <ul className="divide-y divide-aaj-border/70">
            {list.map((it) => {
              const f = formatDay(it.date);
              const meta = AGENDA_KIND_META[it.kind];
              return (
                <li key={it.id}>
                  <button
                    type="button"
                    onClick={it.onOpen}
                    className="w-full flex items-center gap-3 py-2.5 text-left group"
                  >
                    <span className="shrink-0 w-11 text-center rounded-md border border-aaj-border py-1">
                      <span className="block text-[10px] font-bold uppercase text-aaj-royal leading-none">
                        {f.month}
                      </span>
                      <span className="block text-[16px] font-extrabold text-aaj-dark leading-tight">
                        {f.day}
                      </span>
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] font-semibold text-aaj-dark truncate group-hover:text-aaj-royal">
                        {it.title}
                      </span>
                      <span className="flex items-center gap-1.5 text-[12px] text-aaj-gray truncate">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: it.color || meta.color }}
                          aria-hidden="true"
                        />
                        {it.detail || meta.label}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
};
