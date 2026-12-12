/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Validations profils » (admin) : demandes de modification de
// profil envoyées par les adhérents, à approuver (appliquées au compte) ou
// rejeter. Extrait de MemberSpace.tsx.

import { CheckCircle2 } from 'lucide-react';
import { doc, setDoc, updateDoc, db } from '../../lib/firebase';

interface ProfileRequestsAdminProps {
  profileRequests: any[];
  can: (key: string) => boolean;
}

export const ProfileRequestsAdmin = ({ profileRequests, can }: ProfileRequestsAdminProps) => {
  const handleApproveProfileChange = async (request: any) => {
    if (!can('profileRequests_manage')) return;
    try {
      // 1. Update the user document (using setDoc with merge to avoid 'no document to update' error)
      const userRef = doc(db, 'users', request.uid);
      await setDoc(
        userRef,
        {
          firstName: request.firstName,
          lastName: request.lastName,
          displayName: request.displayName,
          mobile: request.mobile,
          email: request.email,
          category: request.category,
          licenseNumber: request.licenseNumber,
          address: request.address,
        },
        { merge: true }
      );

      // 2. Mark request as approved
      const requestRef = doc(db, 'profile_updates', request.id);
      await updateDoc(requestRef, {
        status: 'approved',
      });

      alert('Modification approuvée et appliquée au profil.');
    } catch (err) {
      console.error('Error approving profile update:', err);
      alert("Erreur lors de l'approbation.");
    }
  };

  const handleRejectProfileChange = async (requestId: string) => {
    if (!can('profileRequests_manage')) return;
    if (window.confirm('Êtes-vous sûr de vouloir rejeter cette demande ?')) {
      try {
        await updateDoc(doc(db, 'profile_updates', requestId), {
          status: 'rejected',
        });
      } catch (err) {
        console.error('Error rejecting profile update:', err);
        alert('Erreur lors du rejet.');
      }
    }
  };

  return (
    <>
      <h2 className="text-2xl font-black uppercase tracking-tighter">
        Validations des Modifications de Profil
      </h2>

      <div className="space-y-6">
        {profileRequests.filter((r) => r.status === 'pending').length === 0 ? (
          <div className="p-12 border border-dashed border-aaj-border rounded text-center bg-slate-50/50">
            <CheckCircle2 size={48} className="mx-auto text-green-200 mb-4" />
            <p className="text-sm font-black uppercase tracking-widest text-aaj-gray">
              Toutes les demandes ont été traitées
            </p>
          </div>
        ) : (
          profileRequests
            .filter((r) => r.status === 'pending')
            .map((request) => (
              <div
                key={request.id}
                data-notif-target={request.id}
                className="border border-aaj-border rounded bg-white overflow-hidden shadow-sm"
              >
                <div className="p-6 bg-slate-50 border-b border-aaj-border flex justify-between items-center">
                  <div>
                    <span className="text-[9px] font-black uppercase tracking-widest text-aaj-royal bg-white px-2 py-1 border border-aaj-royal/20 rounded mb-2 inline-block">
                      Demande ID: {request.id.slice(0, 8)}
                    </span>
                    <h3 className="text-lg font-black uppercase tracking-tight">
                      {request.displayName}
                    </h3>
                    <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-widest">
                      {request.userEmail}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-black text-aaj-gray uppercase tracking-widest">
                      Soumis le
                    </p>
                    <p className="text-xs font-bold">
                      {request.createdAt?.toDate?.()?.toLocaleDateString() ||
                        'récemment'}
                    </p>
                  </div>
                </div>
                <div className="p-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  <div>
                    <label className="text-[9px] font-black uppercase tracking-widest text-aaj-gray block mb-1">
                      Prénom & Nom
                    </label>
                    <p className="text-sm font-bold uppercase">
                      {request.firstName} {request.lastName}
                    </p>
                  </div>
                  <div>
                    <label className="text-[9px] font-black uppercase tracking-widest text-aaj-gray block mb-1">
                      Mobile
                    </label>
                    <p className="text-sm font-bold">{request.mobile || '-'}</p>
                  </div>
                  <div>
                    <label className="text-[9px] font-black uppercase tracking-widest text-aaj-gray block mb-1">
                      Catégorie
                    </label>
                    <p className="text-sm font-bold uppercase">{request.category}</p>
                  </div>
                  <div>
                    <label className="text-[9px] font-black uppercase tracking-widest text-aaj-gray block mb-1">
                      Matricule
                    </label>
                    <p className="text-sm font-bold uppercase">
                      {request.licenseNumber || '-'}
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <label className="text-[9px] font-black uppercase tracking-widest text-aaj-gray block mb-1">
                      Adresse
                    </label>
                    <p className="text-sm font-bold uppercase">
                      {request.address || '-'}
                    </p>
                  </div>
                </div>
                <div className="p-6 bg-slate-50 border-t border-aaj-border flex justify-end gap-4">
                  <button
                    onClick={() => handleRejectProfileChange(request.id)}
                    className="px-6 py-2 border border-red-200 text-red-500 rounded text-[10px] font-black uppercase tracking-widest hover:bg-red-50 transition-colors"
                  >
                    Rejeter
                  </button>
                  <button
                    onClick={() => handleApproveProfileChange(request)}
                    className="px-6 py-2 bg-green-600 text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-green-700 transition-colors shadow-lg shadow-green-100"
                  >
                    Approuver & Appliquer
                  </button>
                </div>
              </div>
            ))
        )}
      </div>
    </>
  );
};
