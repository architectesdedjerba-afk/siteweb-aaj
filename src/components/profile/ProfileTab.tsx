/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Mon Profil » de l'espace adhérents : photo, informations et
// demandes de modification en attente. Extrait de MemberSpace.tsx ; la page
// parente garde le chargement des demandes, la fenêtre de recadrage de
// photo et la fenêtre « Demander une modification ».

import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import { Camera, Download, Loader2, Settings, UserCircle } from 'lucide-react';
import {
  downloadCotisationReceipt,
  downloadMembershipAttestation,
} from '../../lib/cotisationReceipt';
import { PaymentDeclarationBox } from './PaymentDeclaration';
import { DirectoryOptIn } from './DirectoryOptIn';

interface ProfileTabProps {
  userProfile: any;
  pendingUserRequests: any[];
  onRequestChange: () => void;
  onPhotoSelected: (e: ChangeEvent<HTMLInputElement>) => void;
}

export const ProfileTab = ({
  userProfile,
  pendingUserRequests,
  onRequestChange,
  onPhotoSelected,
}: ProfileTabProps) => {
  const profileFileInputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-8 border-b border-aaj-border pb-8">
        <h2 className="text-2xl font-black uppercase tracking-tighter">Mon Profil</h2>
        <button
          onClick={() => onRequestChange()}
          className="bg-aaj-dark text-white px-8 py-3 rounded text-[11px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-3"
        >
          <Settings size={16} />
          Demander une modification
        </button>
      </div>

      {pendingUserRequests.some((r) => r.status === 'pending') && (
        <div className="p-4 bg-amber-50 border border-amber-100 rounded flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Loader2 size={16} className="text-amber-600 animate-spin" />
            <p className="text-[10px] font-black uppercase tracking-widest text-amber-700">
              Une demande de modification est en cours d&apos;examen
            </p>
          </div>
          <span className="text-[9px] font-bold text-amber-600 italic">
            Soumis le{' '}
            {pendingUserRequests
              .find((r) => r.status === 'pending')
              ?.createdAt?.toDate?.()
              ?.toLocaleDateString() || 'récemment'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-16">
        {/* Left side: Photo and basic info */}
        <div className="flex flex-col items-center text-center space-y-8">
          <div
            className="relative group cursor-pointer"
            onClick={() => profileFileInputRef.current?.click()}
          >
            <input
              type="file"
              ref={profileFileInputRef}
              onChange={onPhotoSelected}
              accept="image/*"
              className="hidden"
            />
            <div className="w-48 h-48 rounded bg-slate-100 border-2 border-aaj-border flex items-center justify-center overflow-hidden">
              {userProfile?.photoBase64 ? (
                <img
                  src={userProfile.photoBase64}
                  alt="Profile"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <UserCircle size={120} className="text-aaj-gray" />
              )}
            </div>
            <div className="absolute inset-0 bg-aaj-dark/40 text-white opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-2">
              <Camera size={24} />
              <span className="text-[9px] font-black uppercase tracking-widest text-center px-4">
                Changer la photo
              </span>
            </div>
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-aaj-royal">
              {userProfile?.category}
            </p>
            <h3 className="text-xl font-black uppercase tracking-tight mt-1">
              {userProfile?.displayName || 'Architecte AAJ'}
            </h3>
          </div>
        </div>

        {/* Right side: Form details (Read only) */}
        <div className="lg:col-span-2 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                Prénom
              </label>
              <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
                {userProfile?.firstName || '-'}
              </p>
            </div>
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                Nom
              </label>
              <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
                {userProfile?.lastName || '-'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                Mobile / WhatsApp
              </label>
              <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
                {userProfile?.mobile || '-'}
              </p>
            </div>
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                Email de contact
              </label>
              <p className="mt-2 text-sm font-bold border-b border-slate-100 pb-2">
                {userProfile?.email || '-'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                Catégorie
              </label>
              <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
                {userProfile?.category || '-'}
              </p>
            </div>
            <div>
              <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                {userProfile?.category === 'Architecte' ? 'Matricule AAJ' : 'Matricule Étudiant'}
              </label>
              <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
                {userProfile?.licenseNumber || '-'}
              </p>
            </div>
          </div>

          <div>
            <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
              Adresse professionnelle
            </label>
            <p className="mt-2 text-sm font-bold uppercase border-b border-slate-100 pb-2">
              {userProfile?.address || '-'}
            </p>
          </div>

          {(() => {
            const entries = Object.entries(userProfile?.cotisations || {})
              .filter(([, e]: [string, any]) => e?.paid || Number(e?.don) > 0)
              .sort(([a], [b]) => b.localeCompare(a));
            const totalDons = entries.reduce(
              (sum, [, e]: [string, any]) => sum + (Number(e?.don) || 0),
              0
            );
            return (
              <div>
                <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                  Cotisations &amp; dons
                </label>
                {entries.length === 0 ? (
                  <p className="mt-2 text-sm font-bold border-b border-slate-100 pb-2">-</p>
                ) : (
                  <table className="mt-2 w-full text-left text-xs">
                    <thead>
                      <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        <th className="py-1">Année</th>
                        <th className="py-1">Cotisation</th>
                        <th className="py-1 text-right">Don (TND)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {entries.map(([year, e]: [string, any]) => (
                        <tr key={year}>
                          <td className="py-2 font-black">{year}</td>
                          <td className="py-2 font-bold">
                            {e?.paid ? (
                              <span className="inline-flex flex-wrap items-center gap-2">
                                <span className="text-green-700">
                                  Payée{e?.amount ? ` (${e.amount} TND)` : ''}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadCotisationReceipt(userProfile, year).catch((err) =>
                                      alert(err?.message || 'Reçu indisponible.')
                                    )
                                  }
                                  className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-aaj-royal hover:underline"
                                  title="Télécharger le reçu de cotisation (PDF)"
                                >
                                  <Download size={10} /> Reçu
                                </button>
                              </span>
                            ) : (
                              <span className="text-amber-700">Non payée</span>
                            )}
                          </td>
                          <td className="py-2 font-bold text-right">
                            {Number(e?.don) > 0 ? e.don : '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {totalDons > 0 && (
                      <tfoot>
                        <tr>
                          <td
                            colSpan={2}
                            className="pt-2 text-[10px] font-black uppercase tracking-widest text-aaj-gray"
                          >
                            Total des dons
                          </td>
                          <td className="pt-2 font-black text-right">{totalDons} TND</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
                {(() => {
                  // Attestation : dernière année payée (année en cours de préférence).
                  const y = [new Date().getFullYear(), new Date().getFullYear() - 1]
                    .map(String)
                    .find((yy) => userProfile?.cotisations?.[yy]?.paid);
                  return y ? (
                    <button
                      type="button"
                      onClick={() =>
                        downloadMembershipAttestation(userProfile, y).catch((err) =>
                          alert(err?.message || 'Attestation indisponible.')
                        )
                      }
                      className="mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:border-aaj-royal"
                    >
                      <Download size={12} /> Attestation d&apos;adhésion {y}
                    </button>
                  ) : null;
                })()}
                <PaymentDeclarationBox userProfile={userProfile} />
              </div>
            );
          })()}
          <div className="mt-6">
            <DirectoryOptIn />
          </div>
        </div>
      </div>
    </>
  );
};
