/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Affichage public du Comité directeur (page d'accueil, page « À propos »).
 * Les données viennent de la section admin « Comité Directeur »
 * (config/pageComite).
 */

import { ChevronDown, Phone } from 'lucide-react';
import { partialYearsLabel, type PageComiteContent } from '../lib/pageContent';

const tel = (phone: string) => `tel:${phone.replace(/[^0-9+]/g, '')}`;

/** Grille du comité en exercice. `compact` : version page d'accueil. */
export const ComiteGrid = ({
  comite,
  compact = false,
}: {
  comite: PageComiteContent;
  compact?: boolean;
}) => {
  const members = comite.members.filter((m) => m.name.trim());
  if (members.length === 0) return null;
  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 ${compact ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} border-l border-t border-aaj-border`}
    >
      {members.map((m, i) => (
        <div key={i} className={`${compact ? 'p-6' : 'p-8'} border-r border-b border-aaj-border bg-white`}>
          <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block mb-3">
            {m.role}
          </span>
          <p className={`${compact ? 'text-base' : 'text-lg'} font-black uppercase tracking-tight text-aaj-dark`}>
            {m.name}
          </p>
          {m.city && (
            <p className="text-[10px] uppercase tracking-widest text-aaj-gray font-bold mt-1">{m.city}</p>
          )}
          {partialYearsLabel(m, comite.mandate, comite.mandates) && (
            <p className="text-[10px] uppercase tracking-widest text-aaj-gray font-bold mt-1">
              Mandat : {partialYearsLabel(m, comite.mandate, comite.mandates)}
            </p>
          )}
          {m.phonePublic && m.phone && (
            <a href={tel(m.phone)} className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold text-aaj-royal">
              <Phone size={12} /> {m.phone}
            </a>
          )}
        </div>
      ))}
    </div>
  );
};

/** Historique des anciens comités (dépliable, le plus récent en premier). */
export const ComiteHistory = ({ comite }: { comite: PageComiteContent }) => {
  const past = comite.history.filter((h) => h.mandate.trim() || h.members.some((m) => m.name.trim()));
  if (past.length === 0) return null;
  return (
    <div className="border-t border-aaj-border">
      {past.map((h, i) => (
        <details key={i} className="group border-b border-aaj-border" open={i === 0}>
          <summary className="flex items-center justify-between gap-4 py-6 cursor-pointer list-none">
            <span className="text-lg md:text-2xl font-black uppercase tracking-tighter text-aaj-dark">
              {h.mandate || 'Mandat précédent'}
            </span>
            <span className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[3px] text-aaj-gray">
              {h.members.filter((m) => m.name.trim()).length} membres
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <ul className="pb-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
            {h.members
              .filter((m) => m.name.trim())
              .map((m, j) => (
                <li key={j}>
                  <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block">{m.role}</span>
                  <span className="text-sm font-black uppercase tracking-tight text-aaj-dark">{m.name}</span>
                  {partialYearsLabel(m, h.mandate, comite.mandates) && (
                    <span className="block text-[10px] uppercase tracking-widest text-aaj-gray font-bold">
                      {partialYearsLabel(m, h.mandate, comite.mandates)}
                    </span>
                  )}
                </li>
              ))}
          </ul>
        </details>
      ))}
    </div>
  );
};
