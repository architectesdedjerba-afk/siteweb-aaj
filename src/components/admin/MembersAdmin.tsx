/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Gérer adhésions » (admin) : demandes d'adhésion en attente et
// liste des membres (MembersAdminList). Extrait de MemberSpace.tsx ; la page
// parente garde l'approbation des demandes (fenêtre des identifiants), la
// fiche d'édition d'un membre et l'archivage / suppression des comptes.

import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CheckCircle2, Clock, Loader2, Plus, Shield, Trash2, XCircle } from 'lucide-react';
import { doc, updateDoc, deleteDoc, db } from '../../lib/firebase';
import type { MemberType } from '../../lib/memberConfig';
import type { Role } from '../../types';
import { MembersAdminList } from './MembersAdminList';

interface MembersAdminProps {
  allUsers: any[];
  setAllUsers: Dispatch<SetStateAction<any[]>>;
  membershipApplications: any[];
  rolesList: Role[];
  memberTypesList: MemberType[];
  villesList: string[];
  can: (key: string) => boolean;
  currentUid: string | undefined;
  currentUserName?: string;
  approvingApplicationId: string | null;
  onApproveApplication: (app: any) => void;
  onGrantTrialApplication: (app: any) => void;
  onRejectApplication: (app: any) => void;
  onAddMember: () => void;
  onEditMember: (member: any) => void;
  onArchiveMember: (member: any) => void;
  onRestoreMember: (member: any) => void;
  onDeleteMember: (member: any) => void;
}

export const MembersAdmin = ({
  allUsers,
  setAllUsers,
  membershipApplications,
  rolesList,
  memberTypesList,
  villesList,
  can,
  currentUid,
  currentUserName,
  approvingApplicationId,
  onApproveApplication,
  onGrantTrialApplication,
  onRejectApplication,
  onAddMember,
  onEditMember,
  onArchiveMember,
  onRestoreMember,
  onDeleteMember,
}: MembersAdminProps) => {
  const [showArchivedMembers, setShowArchivedMembers] = useState(false);

  const handleDeleteApplication = async (app: any) => {
    if (!can('members_manage')) return;
    if (!window.confirm('Supprimer définitivement cette demande ?')) return;
    try {
      await deleteDoc(doc(db, 'membership_applications', app.id));
    } catch (err) {
      console.error('Error deleting application:', err);
      alert('Erreur lors de la suppression de la demande.');
    }
  };

  const handleToggleSuspense = async (targetUser: any) => {
    if (!can('users_editStatus')) return;
    const newStatus = targetUser.status === 'suspended' ? 'active' : 'suspended';
    const action = newStatus === 'suspended' ? 'suspendre' : 'reprendre';

    if (
      window.confirm(`Êtes-vous sûr de vouloir ${action} l'accès pour ${targetUser.displayName}?`)
    ) {
      try {
        await updateDoc(doc(db, 'users', targetUser.uid), {
          status: newStatus,
        });
      } catch (err) {
        console.error('Error toggling suspense:', err);
        alert('Erreur lors de la mise à jour du statut.');
      }
    }
  };

  return (
    <>
      <div className="flex flex-col md:flex-row md:justify-between md:items-center gap-3 md:gap-4">
        <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tighter break-words">
          Gestion des Adhésions
        </h2>
        <div className="flex flex-wrap items-center gap-2 md:gap-3">
          <button
            onClick={() => setShowArchivedMembers((v) => !v)}
            className={`px-3 sm:px-4 py-2.5 sm:py-3 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 border ${
              showArchivedMembers
                ? 'bg-slate-200 text-aaj-dark border-slate-300'
                : 'bg-white text-aaj-gray border-aaj-border hover:text-aaj-dark'
            }`}
            title={
              showArchivedMembers
                ? 'Revenir aux membres actifs'
                : 'Afficher les membres archivés'
            }
          >
            {showArchivedMembers
              ? `Membres actifs (${allUsers.filter((m) => m.status !== 'archived').length})`
              : `Archivés (${allUsers.filter((m) => m.status === 'archived').length})`}
          </button>
          <button
            onClick={() => onAddMember()}
            className="bg-aaj-dark text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2"
          >
            <Plus size={14} /> Ajouter un Membre
          </button>
        </div>
      </div>

      {/* Demandes d'adhésion en attente (/demander-adhesion) */}
      {(() => {
        const pendingApps = membershipApplications.filter(
          (a: any) => (a.status || 'pending') === 'pending'
        );
        if (pendingApps.length === 0) return null;
        return (
          <div className="border border-amber-200 rounded overflow-hidden bg-amber-50/50">
            <div className="bg-amber-100/60 px-5 py-3 border-b border-amber-200 flex items-center gap-3">
              <Shield size={16} className="text-amber-700" />
              <h3 className="text-[11px] font-black uppercase tracking-widest text-amber-800">
                Demandes d&apos;adhésion en attente ({pendingApps.length})
              </h3>
            </div>
            <ul className="divide-y divide-amber-100">
              {pendingApps.map((app: any) => {
                const displayName =
                  app.fullName ||
                  `${app.firstName ?? ''} ${app.lastName ?? ''}`.trim() ||
                  app.email;
                const createdAtIso =
                  typeof app.createdAt?.toDate === 'function'
                    ? app.createdAt.toDate().toISOString()
                    : app.createdAt;
                return (
                  <li
                    key={app.id}
                    data-notif-target={app.id}
                    className="p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-black uppercase tracking-tight text-aaj-dark truncate">
                        {displayName}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                        <span>{app.email}</span>
                        {app.phone && <span>{app.phone}</span>}
                        {app.category && (
                          <span>
                            {app.category}
                            {app.memberTypeLetter ? ` (${app.memberTypeLetter})` : ''}
                          </span>
                        )}
                        {app.city && <span>{app.city}</span>}
                        {app.birthDate && <span>Né(e) {app.birthDate}</span>}
                        {app.cvFileName && <span>CV : {app.cvFileName}</span>}
                        {createdAtIso && (
                          <span className="text-aaj-gray/60">
                            {new Date(createdAtIso).toLocaleDateString('fr-FR')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 flex-shrink-0 flex-wrap">
                      <button
                        onClick={() => onApproveApplication(app)}
                        disabled={approvingApplicationId === app.id}
                        className="px-4 py-2 bg-green-600 text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {approvingApplicationId === app.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <CheckCircle2 size={12} />
                        )}
                        Valider
                      </button>
                      <button
                        onClick={() => onGrantTrialApplication(app)}
                        disabled={approvingApplicationId === app.id}
                        title="Créer le compte avec un accès d'essai de 24h à partir de la première connexion"
                        className="px-4 py-2 bg-aaj-royal text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-dark transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <Clock size={12} />
                        Essai 24h
                      </button>
                      <button
                        onClick={() => onRejectApplication(app)}
                        disabled={approvingApplicationId === app.id}
                        className="px-4 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:bg-white transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <XCircle size={12} /> Rejeter
                      </button>
                      <button
                        onClick={() => handleDeleteApplication(app)}
                        disabled={approvingApplicationId === app.id}
                        className="px-3 py-2 text-aaj-gray hover:text-red-600 transition-colors"
                        title="Supprimer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })()}

      <MembersAdminList
        allUsers={allUsers}
        rolesList={rolesList}
        memberTypes={memberTypesList}
        villes={villesList}
        showArchived={showArchivedMembers}
        currentUserUid={currentUid}
        currentUserName={currentUserName}
        canEditStatus={can('users_editStatus')}
        canManageConfig={can('config_manage')}
        onEdit={onEditMember}
        onToggleSuspense={handleToggleSuspense}
        onArchive={onArchiveMember}
        onRestore={onRestoreMember}
        onDelete={onDeleteMember}
        onPatched={(uid, patch) =>
          setAllUsers((prev) =>
            prev.map((m) => (m.uid === uid ? { ...m, ...patch } : m))
          )
        }
      />
    </>
  );
};
