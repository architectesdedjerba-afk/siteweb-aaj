/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer Partenaires » (admin) : demandes « Devenir partenaire » et
// visibilité des partenaires. Extrait de MemberSpace.tsx ; la liste est
// chargée par la page parente.

import { Plus } from 'lucide-react';
import { doc, updateDoc, db } from '../../lib/firebase';
import { PartnerApplicationsPanel } from '../PartnerApplicationsPanel';

interface PartnersAdminProps {
  partners: any[];
  can: (key: string) => boolean;
  focusId: string | null;
}

export const PartnersAdmin = ({ partners: partnersList, can, focusId }: PartnersAdminProps) => {
  const handleTogglePartnerVisibility = async (partnerId: string, currentVisibility: boolean) => {
    if (!can('partners_manage')) return;
    try {
      await updateDoc(doc(db, 'partners', partnerId), {
        isVisible: !currentVisibility,
      });
    } catch (err) {
      console.error('Error toggling partner visibility:', err);
      alert('Erreur lors de la mise à jour de la visibilité.');
    }
  };


  return (
    <>
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Gestion des Partenaires
        </h2>
        <button className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2">
          <Plus size={14} /> Nouveau Partenaire
        </button>
      </div>

      {/* Demandes reçues via le formulaire « Devenir partenaire » */}
      <PartnerApplicationsPanel focusId={focusId} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {partnersList.map((partner) => (
          <div
            key={partner.id}
            className="p-8 border border-aaj-border rounded bg-white relative"
          >
            <div
              className={`absolute top-4 right-4 text-[9px] font-black uppercase tracking-widest px-2 py-1 rounded border ${
                partner.level === 'Platine'
                  ? 'bg-amber-50 text-amber-700 border-amber-100'
                  : partner.level === 'Or'
                    ? 'bg-yellow-50 text-yellow-700 border-yellow-100'
                    : 'bg-slate-50 text-slate-700 border-slate-100'
              }`}
            >
              {partner.level}
            </div>
            <h3 className="text-lg font-black uppercase tracking-tight mb-2">
              {partner.name}
            </h3>
            <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest mb-4 border-b border-aaj-border pb-2">
              Actif depuis : {partner.joined}
            </p>

            <div className="flex items-center justify-between gap-4 mb-6">
              <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Visibilité membres
              </span>
              <button
                onClick={() =>
                  handleTogglePartnerVisibility(partner.id, partner.isVisible)
                }
                className={`w-10 h-5 rounded-full relative transition-all ${partner.isVisible ? 'bg-aaj-royal' : 'bg-slate-200'}`}
              >
                <div
                  className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${partner.isVisible ? 'left-6' : 'left-1'}`}
                />
              </button>
            </div>

            <div className="flex gap-4">
              <button className="flex-1 text-[9px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all">
                Gérer
              </button>
              <button className="flex-1 text-[9px] font-black uppercase tracking-widest text-red-500 border border-red-500/20 py-2 rounded hover:bg-red-50 transition-all">
                Retirer
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
};
