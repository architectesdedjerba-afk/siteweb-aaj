/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Rôles & Permissions » (admin) : rôle et statut de chaque compte,
// matrice des permissions par rôle. Extrait de MemberSpace.tsx ; la page
// parente garde la liste des rôles (partagée avec la gestion des adhésions)
// et la fenêtre « Nouveau rôle ».

import { useState, Fragment } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { Plus, Search, Trash2, UserCircle } from 'lucide-react';
import { doc, updateDoc, deleteDoc, db } from '../../lib/firebase';
import { PERMISSION_GROUPS } from '../../lib/permissions';
import type { Role } from '../../types';
import { DJERBA_MUNICIPALITIES } from '../unesco/UnescoCommon';

interface RolesAdminProps {
  allUsers: any[];
  rolesList: Role[];
  setRolesList: Dispatch<SetStateAction<Role[]>>;
  can: (key: string) => boolean;
  currentUid: string | undefined;
  onAddRole: () => void;
}

export const RolesAdmin = ({
  allUsers,
  rolesList,
  setRolesList,
  can,
  currentUid,
  onAddRole,
}: RolesAdminProps) => {
  const [rolesSearch, setRolesSearch] = useState('');
  const [rolesRoleFilter, setRolesRoleFilter] = useState<string>('all');
  const [rolesUpdatingUid, setRolesUpdatingUid] = useState<string | null>(null);
  const [savingRoleId, setSavingRoleId] = useState<string | null>(null);

  const handleUpdateRole = async (targetUser: any, newRole: string) => {
    if (!can('users_editRole')) return;
    if (targetUser.uid === currentUid) {
      alert('Vous ne pouvez pas modifier votre propre rôle.');
      return;
    }
    if ((targetUser.role || 'member') === newRole) return;
    if (!window.confirm(`Changer le rôle de ${targetUser.displayName} en « ${newRole} » ?`)) {
      return;
    }
    setRolesUpdatingUid(targetUser.uid);
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), { role: newRole });
    } catch (err) {
      console.error('Error updating role:', err);
      alert('Erreur lors de la mise à jour du rôle.');
    } finally {
      setRolesUpdatingUid(null);
    }
  };

  // Comptes « Municipalité » (circuit des avis INP) : la municipalité suivie
  // détermine les dossiers visibles et les avis reçus.
  const handleUpdateMunicipality = async (targetUser: any, municipality: string) => {
    if (!can('users_editRole')) return;
    setRolesUpdatingUid(targetUser.uid);
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), { municipality: municipality || null });
    } catch (err) {
      console.error('Error updating municipality:', err);
      alert('Erreur lors de la mise à jour de la municipalité.');
    } finally {
      setRolesUpdatingUid(null);
    }
  };

  const handleUpdateStatus = async (
    targetUser: any,
    newStatus: 'pending' | 'active' | 'suspended'
  ) => {
    if (!can('users_editStatus')) return;
    if (targetUser.uid === currentUid) {
      alert('Vous ne pouvez pas modifier votre propre statut.');
      return;
    }
    if ((targetUser.status || 'pending') === newStatus) return;
    setRolesUpdatingUid(targetUser.uid);
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), { status: newStatus });
    } catch (err) {
      console.error('Error updating status:', err);
      alert('Erreur lors de la mise à jour du statut.');
    } finally {
      setRolesUpdatingUid(null);
    }
  };

  const handleTogglePermission = async (role: Role, permKey: string, value: boolean) => {
    if (!can('roles_manage')) return;
    if (role.isAllAccess) return;
    setSavingRoleId(role.id);
    // Optimistic update so the checkbox flips immediately, even while the
    // request is in flight.
    setRolesList((prev) =>
      prev.map((r) =>
        r.id === role.id
          ? { ...r, permissions: { ...(r.permissions ?? {}), [permKey]: value } }
          : r
      )
    );
    try {
      const nextPermissions = { ...(role.permissions ?? {}), [permKey]: value };
      await updateDoc(doc(db, 'roles', role.id), { permissions: nextPermissions });
    } catch (err) {
      console.error('Error toggling permission:', err);
      alert('Erreur lors de la mise à jour de la permission.');
      // Roll back optimistic change on failure.
      setRolesList((prev) =>
        prev.map((r) =>
          r.id === role.id
            ? { ...r, permissions: { ...(r.permissions ?? {}), [permKey]: !value } }
            : r
        )
      );
    } finally {
      setSavingRoleId(null);
    }
  };

  const handleDeleteRole = async (role: Role) => {
    if (!can('roles_manage')) return;
    if (role.isSystem) {
      alert('Les rôles système ne peuvent pas être supprimés.');
      return;
    }
    const affected = allUsers.filter((u) => (u.role || 'member') === role.id).length;
    if (affected > 0) {
      alert(`${affected} utilisateur(s) ont ce rôle. Réassignez-les avant de supprimer le rôle.`);
      return;
    }
    if (!window.confirm(`Supprimer le rôle « ${role.name} » ?`)) return;
    try {
      await deleteDoc(doc(db, 'roles', role.id));
    } catch (err) {
      console.error('Error deleting role:', err);
      alert('Erreur lors de la suppression du rôle.');
    }
  };


  return (
    <>
      <div className="flex flex-col md:flex-row md:justify-between md:items-end gap-4">
        <div>
          <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-2 block">
            Super Admin
          </span>
          <h2 className="text-2xl font-black uppercase tracking-tighter">
            Rôles & Permissions
          </h2>
          <p className="text-[11px] text-aaj-gray font-bold uppercase tracking-wider mt-2">
            Gérer finement les autorisations de chaque rôle
          </p>
        </div>
        <button
          onClick={() => onAddRole()}
          className="bg-aaj-dark text-white px-6 py-3 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-2"
        >
          <Plus size={14} /> Ajouter un rôle
        </button>
      </div>

      {/* Permission Matrix */}
      <div className="border border-aaj-border rounded overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-aaj-border">
          <h3 className="text-[11px] font-black uppercase tracking-widest text-aaj-dark">
            Matrice des permissions
          </h3>
          <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
            Cochez pour activer une permission sur un rôle. Le super-admin a toujours
            tous les droits.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-white border-b border-aaj-border">
              <tr>
                <th className="sticky left-0 bg-white p-3 text-[10px] font-black uppercase tracking-widest text-aaj-gray min-w-[220px] border-r border-aaj-border">
                  Permission
                </th>
                {rolesList.map((r) => (
                  <th
                    key={r.id}
                    className="p-3 text-center text-[10px] font-black uppercase tracking-widest text-aaj-dark min-w-[140px]"
                  >
                    <div className="flex flex-col items-center gap-1">
                      <span>{r.name}</span>
                      {!r.isSystem && (
                        <button
                          onClick={() => handleDeleteRole(r)}
                          className="text-red-500 hover:text-red-700 transition-colors"
                          title="Supprimer ce rôle"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                      {r.isSystem && (
                        <span className="text-[8px] font-bold text-aaj-gray">
                          Système
                        </span>
                      )}
                    </div>
                  </th>
                ))}
                {rolesList.length === 0 && (
                  <th className="p-3 text-[10px] text-aaj-gray italic">
                    Chargement des rôles...
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-aaj-border">
              {PERMISSION_GROUPS.map((group) => (
                <Fragment key={group.label}>
                  <tr className="bg-slate-50/60">
                    <td
                      colSpan={rolesList.length + 1}
                      className="p-3 text-[10px] font-black uppercase tracking-[2px] text-aaj-royal"
                    >
                      {group.label}
                    </td>
                  </tr>
                  {group.permissions.map((perm) => (
                    <tr
                      key={perm.key}
                      className="hover:bg-slate-50/30 transition-colors"
                    >
                      <td className="sticky left-0 bg-white p-3 text-[11px] font-bold text-aaj-dark border-r border-aaj-border">
                        <div>{perm.label}</div>
                        <div className="text-[9px] text-aaj-gray font-mono mt-0.5">
                          {perm.key}
                        </div>
                      </td>
                      {rolesList.map((r) => {
                        const checked =
                          r.isAllAccess === true ||
                          r.permissions?.[perm.key] === true;
                        const disabled =
                          r.isAllAccess === true || savingRoleId === r.id;
                        return (
                          <td key={r.id} className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={disabled}
                              onChange={(e) =>
                                handleTogglePermission(r, perm.key, e.target.checked)
                              }
                              className={`w-4 h-4 accent-aaj-royal ${
                                disabled
                                  ? 'cursor-not-allowed opacity-60'
                                  : 'cursor-pointer'
                              }`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* User role assignment */}
      <div className="border border-aaj-border rounded overflow-hidden">
        <div className="p-4 bg-slate-50 border-b border-aaj-border">
          <h3 className="text-[11px] font-black uppercase tracking-widest text-aaj-dark">
            Attribution des rôles aux utilisateurs
          </h3>
        </div>
        <div className="p-4 flex flex-col md:flex-row gap-4 border-b border-aaj-border">
          <div className="flex-1 relative">
            <Search
              size={14}
              className="absolute left-4 top-1/2 -translate-y-1/2 text-aaj-gray"
            />
            <input
              type="text"
              value={rolesSearch}
              onChange={(e) => setRolesSearch(e.target.value)}
              placeholder="Rechercher par nom ou email..."
              className="w-full pl-11 pr-4 py-3 border border-aaj-border rounded text-sm font-medium focus:border-aaj-royal focus:outline-none"
            />
          </div>
          <select
            value={rolesRoleFilter}
            onChange={(e) => setRolesRoleFilter(e.target.value)}
            className="px-4 py-3 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest bg-white text-aaj-dark focus:outline-none focus:border-aaj-royal"
          >
            <option value="all">Tous les rôles</option>
            {rolesList.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>
        <table className="w-full text-left border-collapse">
          <thead className="bg-white border-b border-aaj-border">
            <tr>
              <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Utilisateur
              </th>
              <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Rôle
              </th>
              <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Statut
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-aaj-border">
            {allUsers
              .filter((m) => m.status !== 'archived')
              .filter(
                (m) =>
                  rolesRoleFilter === 'all' ||
                  (m.role || 'member') === rolesRoleFilter
              )
              .filter((m) => {
                const s = rolesSearch.trim().toLowerCase();
                if (!s) return true;
                return (
                  (m.displayName || '').toLowerCase().includes(s) ||
                  (m.email || '').toLowerCase().includes(s)
                );
              })
              .map((member) => {
                const isSelf = member.uid === currentUid;
                const isUpdating = rolesUpdatingUid === member.uid;
                const currentRole = member.role || 'member';
                const currentStatus = member.status || 'pending';
                return (
                  <tr
                    key={member.uid}
                    className="hover:bg-slate-50/50 transition-colors"
                  >
                    <td className="p-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-aaj-gray flex-shrink-0 overflow-hidden">
                          {member.photoBase64 ? (
                            <img
                              src={member.photoBase64}
                              alt={member.displayName || ''}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <UserCircle size={18} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-black uppercase tracking-tight">
                              {member.displayName || '—'}
                            </p>
                            {isSelf && (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-aaj-royal text-[8px] font-black uppercase tracking-widest border border-blue-100">
                                Vous
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest">
                            {member.email}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <select
                        value={currentRole}
                        disabled={isSelf || isUpdating}
                        onChange={(e) => handleUpdateRole(member, e.target.value)}
                        className={`w-full border rounded px-3 py-2 text-[10px] font-black uppercase tracking-widest bg-white ${
                          isSelf || isUpdating
                            ? 'text-aaj-gray border-aaj-border cursor-not-allowed'
                            : 'text-aaj-dark border-aaj-border hover:border-aaj-royal focus:outline-none focus:border-aaj-royal'
                        }`}
                      >
                        {rolesList.length === 0 && (
                          <option value={currentRole}>{currentRole}</option>
                        )}
                        {rolesList.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                      {rolesList.find((r) => r.id === currentRole)?.permissions?.unesco_municipality ===
                        true && (
                        <select
                          value={member.municipality || ''}
                          disabled={isUpdating}
                          onChange={(e) => void handleUpdateMunicipality(member, e.target.value)}
                          title="Municipalité suivie (dossiers visibles et avis reçus)"
                          className={`mt-2 w-full border rounded px-3 py-2 text-[10px] font-black uppercase tracking-widest bg-white ${
                            member.municipality ? 'border-aaj-border' : 'border-amber-400 text-amber-700'
                          }`}
                        >
                          <option value="">— Municipalité à choisir —</option>
                          {DJERBA_MUNICIPALITIES.map((m) => (
                            <option key={m} value={m}>
                              Municipalité : {m}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="p-4">
                      <select
                        value={currentStatus}
                        disabled={isSelf || isUpdating}
                        onChange={(e) =>
                          handleUpdateStatus(
                            member,
                            e.target.value as 'pending' | 'active' | 'suspended'
                          )
                        }
                        className={`w-full border rounded px-3 py-2 text-[10px] font-black uppercase tracking-widest bg-white ${
                          isSelf || isUpdating
                            ? 'text-aaj-gray border-aaj-border cursor-not-allowed'
                            : 'text-aaj-dark border-aaj-border hover:border-aaj-royal focus:outline-none focus:border-aaj-royal'
                        }`}
                      >
                        <option value="pending">En attente</option>
                        <option value="active">Actif</option>
                        <option value="suspended">Suspendu</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            {allUsers.length === 0 && (
              <tr>
                <td
                  colSpan={3}
                  className="p-8 text-center text-[11px] font-bold text-aaj-gray uppercase tracking-widest"
                >
                  Aucun utilisateur
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
};
