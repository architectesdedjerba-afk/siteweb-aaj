/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Nos Partenaires » de l'espace adhérents (vue grille ou liste).
// Extrait de MemberSpace.tsx ; la liste est chargée par la page parente.

import { useState } from 'react';
import { Building2, Grid, List } from 'lucide-react';
import { AdShowcase } from '../ads/AdSpace';
import { PartnerDetailsModal } from './PartnerDetailsModal';

export const PartnersView = ({
  partners: partnersList,
  ads: liveAds,
}: {
  partners: any[];
  ads: Parameters<typeof AdShowcase>[0]['ads'];
}) => {
  const [partnersViewMode, setPartnersViewMode] = useState<'grid' | 'list'>('grid');
  const [detailsPartner, setDetailsPartner] = useState<any | null>(null);

  return (
    <>
      <div className="flex flex-col md:flex-row justify-between items-end gap-8">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tighter mb-4">
            Nos Partenaires Privilégiés
          </h2>
          <p className="text-sm text-aaj-gray font-bold uppercase tracking-widest max-w-2xl leading-relaxed">
            Découvrez les partenaires qui soutiennent l&apos;AAJ et bénéficiez
            d&apos;offres exclusives réservées aux adhérents.
          </p>
        </div>
        <div className="flex border border-aaj-border rounded overflow-hidden shadow-sm">
          <button
            onClick={() => setPartnersViewMode('grid')}
            className={`p-3 transition-colors ${partnersViewMode === 'grid' ? 'bg-aaj-dark text-white' : 'bg-white text-aaj-gray hover:bg-slate-50'}`}
          >
            <Grid size={16} />
          </button>
          <button
            onClick={() => setPartnersViewMode('list')}
            className={`p-3 transition-colors ${partnersViewMode === 'list' ? 'bg-aaj-dark text-white' : 'bg-white text-aaj-gray hover:bg-slate-50'}`}
          >
            <List size={16} />
          </button>
        </div>
      </div>

      <AdShowcase ads={liveAds} />

      {partnersViewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {partnersList
            .filter((p) => p.isVisible)
            .map((partner) => (
              <div
                key={partner.id}
                className="p-8 border border-aaj-border rounded bg-white hover:border-aaj-royal transition-all group flex flex-col items-center text-center shadow-sm"
              >
                <div
                  className={`text-[9px] font-black uppercase tracking-[2px] px-3 py-1 rounded border mb-6 ${
                    partner.level === 'Platine'
                      ? 'bg-amber-50 text-amber-700 border-amber-100'
                      : partner.level === 'Or'
                        ? 'bg-yellow-50 text-yellow-700 border-yellow-100'
                        : 'bg-slate-50 text-slate-700 border-slate-100'
                  }`}
                >
                  Partenaire {partner.level}
                </div>
                <div className="w-20 h-20 bg-slate-50 rounded-full flex items-center justify-center mb-6 border border-aaj-border group-hover:border-aaj-royal transition-colors">
                  <Building2
                    size={32}
                    className="text-aaj-gray group-hover:text-aaj-royal"
                  />
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight text-aaj-dark mb-2">
                  {partner.name}
                </h3>
                <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest mb-6">
                  Actif depuis : {partner.joined}
                </p>
                <button
                  type="button"
                  onClick={() => setDetailsPartner(partner)}
                  className="w-full py-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:bg-aaj-dark hover:text-white transition-all"
                >
                  Consulter l&apos;offre
                </button>
              </div>
            ))}
          {partnersList.filter((p) => p.isVisible).length === 0 && (
            <div className="col-span-full py-20 text-center border border-dashed border-aaj-border rounded opacity-50 bg-slate-50/30">
              <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Aucun partenaire disponible pour le moment
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {partnersList
            .filter((p) => p.isVisible)
            .map((partner) => (
              <div
                key={partner.id}
                className="p-6 border border-aaj-border rounded bg-white hover:border-aaj-royal transition-all flex justify-between items-center group shadow-sm"
              >
                <div className="flex items-center gap-6">
                  <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center border border-aaj-border group-hover:border-aaj-royal transition-colors">
                    <Building2
                      size={18}
                      className="text-aaj-gray group-hover:text-aaj-royal"
                    />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-tight text-aaj-dark">
                      {partner.name}
                    </h3>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-widest">
                        Partenaire {partner.level}
                      </span>
                      <span className="text-[8px] text-aaj-border">•</span>
                      <span className="text-[8px] font-black uppercase tracking-widest text-aaj-gray">
                        Actif depuis {partner.joined}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsPartner(partner)}
                  className="px-6 py-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:bg-aaj-dark hover:text-white transition-all"
                >
                  Détails
                </button>
              </div>
            ))}
        </div>
      )}
      {detailsPartner && (
        <PartnerDetailsModal partner={detailsPartner} onClose={() => setDetailsPartner(null)} />
      )}
    </>
  );
};
