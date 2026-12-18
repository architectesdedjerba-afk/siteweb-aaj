/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Résultats d'un sondage : barres horizontales (une seule série), valeur et
 * pourcentage écrits en clair à côté de chaque barre.
 */
import type { Poll } from '../../lib/polls';

export function PollResults({ poll }: { poll: Poll }) {
  const t = poll.tally;
  if (!t) return null;
  const max = Math.max(1, ...Object.values(t.counts));
  return (
    <div className="space-y-2">
      <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
        Résultats — {t.answers} réponse(s)
      </p>
      <ul className="space-y-2">
        {poll.options.map((o) => {
          const n = t.counts[o.id] || 0;
          const pct = t.answers ? Math.round((n / t.answers) * 100) : 0;
          return (
            <li key={o.id} className="text-sm" title={`${o.label} : ${n} (${pct} %)`}>
              <div className="flex justify-between gap-3 font-bold text-aaj-dark">
                <span>{o.label}</span>
                <span className="whitespace-nowrap text-aaj-gray">
                  {n} — {pct} %
                </span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded mt-1">
                <div
                  className="h-2.5 bg-[#257de0] rounded-r-[4px]"
                  style={{ width: `${(n / max) * 100}%`, minWidth: n ? 3 : 0 }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
