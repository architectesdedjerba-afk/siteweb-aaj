/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer Partenaires » (admin) : demandes « Devenir partenaire »,
// ajout / modification / retrait des partenaires et visibilité membres.
// La liste est chargée par la page parente ; on la met à jour localement
// après chaque action pour ne pas attendre le prochain rafraîchissement.

import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { Plus } from 'lucide-react';
import { doc, collection, addDoc, updateDoc, deleteDoc, serverTimestamp, db } from '../../lib/firebase';
import { PartnerApplicationsPanel } from '../PartnerApplicationsPanel';
import { PartnerFormModal, type PartnerFormValues } from './PartnerFormModal';

interface PartnersAdminProps {
  partners: any[];
  setPartners: Dispatch<SetStateAction<any[]>>;
  can: (key: string) => boolean;
  focusId: string | null;
}

export const PartnersAdmin = ({
  partners: partnersList,
  setPartners,
  can,
  focusId,
}: PartnersAdminProps) => {
  // `undefined` : fenêtre fermée ; `null` : nouveau partenaire ; objet : modification.
  const [editing, setEditing] = useState<any | null | undefined>(undefined);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const handleSavePartner = async (values: PartnerFormValues) => {
    if (!can('partners_manage')) return;
    try {
      if (editing) {
        await updateDoc(doc(db, 'partners', editing.id), { ...values });
        setPartners((prev) => prev.map((p) => (p.id === editing.id ? { ...p, ...values } : p)));
      } else {
        const ref = await addDoc(collection(db, 'partners'), {
          ...values,
          createdAt: serverTimestamp(),
        });
        setPartners((prev) =>
          [...prev, { id: ref.id, ...values }].sort((a, b) =>
            String(a.name || '').localeCompare(String(b.name || ''), 'fr')
          )
        );
      }
      setEditing(undefined);
    } catch (err: any) {
      console.error('Error saving partner:', err);
      alert(err?.message || "Erreur lors de l'enregistrement du partenaire.");
    }
  };

  const handleRemovePartner = async (partner: any) => {
    if (!can('partners_manage')) return;
    const linked = partner.accountUid
      ? '\nUn compte partenaire y est rattaché : il perdra ce lien.'
      : '';
    if (
      !window.confirm(
        `Retirer définitivement « ${partner.name} » ?\nIl disparaîtra aussi de la page publique Partenaires.${linked}`
      )
    ) {
      return;
    }
    setRemovingId(partner.id);
    try {
      await deleteDoc(doc(db, 'partners', partner.id));
      setPartners((prev) => prev.filter((p) => p.id !== partner.id));
    } catch (err: any) {
      console.error('Error removing partner:', err);
      alert(err?.message || 'Erreur lors du retrait du partenaire.');
    } finally {
      setRemovingId(null);
    }
  };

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
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2"
        >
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
              <button
                type="button"
                onClick={() => setEditing(partner)}
                className="flex-1 text-[9px] font-black uppercase tracking-widest text-aaj-royal border border-aaj-royal/20 py-2 rounded hover:bg-aaj-royal hover:text-white transition-all">
                Gérer
              </button>
              <button
                type="button"
                onClick={() => handleRemovePartner(partner)}
                disabled={removingId === partner.id}
                className="flex-1 text-[9px] font-black uppercase tracking-widest text-red-500 border border-red-500/20 py-2 rounded hover:bg-red-50 transition-all disabled:opacity-50"
              >
                {removingId === partner.id ? 'Retrait…' : 'Retirer'}
              </button>
            </div>
          </div>
        ))}
      </div>
      {editing !== undefined && (
        <PartnerFormModal
          partner={editing}
          onClose={() => setEditing(undefined)}
          onSubmit={handleSavePartner}
        />
      )}
    </>
  );
};
