/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Fiche d'un partenaire côté adhérent (boutons « Détails » et
// « Consulter l'offre » de l'onglet Nos Partenaires).

import { createPortal } from 'react-dom';
import { Building2, ExternalLink, X } from 'lucide-react';

const normalizeUrl = (url: string | null | undefined) => {
  const u = (url || '').trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
};

export const PartnerDetailsModal = ({
  partner,
  onClose,
}: {
  partner: any;
  onClose: () => void;
}) => {
  const website = normalizeUrl(partner?.website);
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="partner-details-title"
        className="relative bg-white rounded shadow-2xl w-full max-w-lg overflow-hidden"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute top-4 right-4 text-aaj-gray hover:text-aaj-dark transition-colors"
        >
          <X size={22} />
        </button>
        <div className="p-10 flex flex-col items-center text-center">
          <div className="w-24 h-24 bg-slate-50 rounded-full flex items-center justify-center mb-6 border border-aaj-border overflow-hidden">
            {partner?.logoUrl ? (
              <img src={partner.logoUrl} alt="" className="w-full h-full object-contain p-2" />
            ) : (
              <Building2 size={36} className="text-aaj-gray" />
            )}
          </div>
          {partner?.level && (
            <span className="text-[9px] font-black uppercase tracking-[2px] px-3 py-1 rounded border border-aaj-border mb-4 text-aaj-royal">
              Partenaire {partner.level}
            </span>
          )}
          <h3
            id="partner-details-title"
            className="text-2xl font-black uppercase tracking-tighter text-aaj-dark mb-2"
          >
            {partner?.name}
          </h3>
          <div className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest space-y-1 mb-8">
            {partner?.category && <p>{partner.category}</p>}
            {partner?.joined && <p>Partenaire depuis {partner.joined}</p>}
          </div>
          {website ? (
            <a
              href={website}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 bg-aaj-dark text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all"
            >
              Visiter le site <ExternalLink size={12} />
            </a>
          ) : (
            <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest italic">
              Aucun site web renseigné
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
