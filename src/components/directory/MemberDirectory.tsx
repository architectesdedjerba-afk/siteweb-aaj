/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Annuaire des Membres » de l'espace adhérents (vue grille ou liste).
// Extrait de MemberSpace.tsx ; la page parente fournit la liste déjà filtrée
// (adhérents actifs, à jour de leur cotisation, hors comptes techniques).

import { useState } from 'react';
import { Grid, List, Mail, MapPin, Phone, UserCircle } from 'lucide-react';

export const MemberDirectory = ({ members: annuaireMembers }: { members: any[] }) => {
  const [annuaireViewMode, setAnnuaireViewMode] = useState<'grid' | 'list'>('grid');

  return (
    <>
      <div className="flex flex-col md:flex-row justify-between md:items-center gap-6 mb-8 pb-6 border-b border-aaj-border">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Annuaire des Adhérents
        </h2>
        <div className="flex items-center gap-6">
          <div className="flex bg-slate-100 p-1 rounded">
            <button
              onClick={() => setAnnuaireViewMode('grid')}
              className={`p-2 rounded transition-all ${annuaireViewMode === 'grid' ? 'bg-white shadow text-aaj-royal' : 'text-aaj-gray hover:text-aaj-dark'}`}
            >
              <Grid size={16} />
            </button>
            <button
              onClick={() => setAnnuaireViewMode('list')}
              className={`p-2 rounded transition-all ${annuaireViewMode === 'list' ? 'bg-white shadow text-aaj-royal' : 'text-aaj-gray hover:text-aaj-dark'}`}
            >
              <List size={16} />
            </button>
          </div>
          <div className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
            {annuaireMembers.length} Architectes
          </div>
        </div>
      </div>

      {annuaireViewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {annuaireMembers
            .map((member) => (
              <div
                key={member.uid}
                className="p-6 border border-aaj-border rounded bg-white hover:shadow-xl transition-shadow group"
              >
                <div className="flex gap-6">
                  <div className="w-16 h-16 bg-slate-50 border border-aaj-border rounded flex items-center justify-center text-aaj-royal group-hover:bg-aaj-royal group-hover:text-white transition-colors overflow-hidden">
                    {member.photoBase64 ? (
                      <img
                        src={member.photoBase64}
                        alt={member.displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UserCircle size={32} />
                    )}
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-black uppercase tracking-tight mb-1">
                      {member.displayName}
                    </h3>
                    <p className="text-[10px] font-black text-aaj-royal uppercase tracking-widest mb-4">
                      {member.category}
                    </p>
                    <div className="space-y-2">
                      {member.mobile && (
                        <div className="flex items-center gap-2 text-[11px] text-aaj-gray font-bold uppercase tracking-wide">
                          <Phone size={12} /> {member.mobile}
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-[11px] text-aaj-gray font-bold uppercase tracking-wide">
                        <Mail size={12} /> {member.email}
                      </div>
                      {member.address && (
                        <div className="flex items-center gap-2 text-[11px] text-aaj-gray font-bold uppercase tracking-wide">
                          <MapPin size={12} /> {member.address}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
        </div>
      ) : (
        <div className="border border-aaj-border rounded overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-aaj-border">
              <tr>
                <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                  Architecte
                </th>
                <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                  Contact
                </th>
                <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray text-right">
                  Localité
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-aaj-border">
              {annuaireMembers
                .map((member) => (
                  <tr
                    key={member.uid}
                    className="hover:bg-slate-50/50 transition-all group"
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-aaj-gray group-hover:text-aaj-royal transition-colors overflow-hidden">
                          {member.photoBase64 ? (
                            <img
                              src={member.photoBase64}
                              alt={member.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserCircle size={18} />
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-black uppercase tracking-tight">
                            {member.displayName}
                          </p>
                          <p className="text-[9px] text-aaj-royal font-black uppercase tracking-widest">
                            {member.category}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="space-y-1">
                        <p className="text-[10px] font-bold text-aaj-dark uppercase">
                          {member.email}
                        </p>
                        <p className="text-[10px] font-bold text-aaj-gray uppercase">
                          {member.mobile || 'N/A'}
                        </p>
                      </div>
                    </td>
                    <td className="p-4 text-right">
                      <span className="text-[10px] font-black uppercase tracking-widest text-aaj-dark">
                        {member.address || 'N/A'}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};
