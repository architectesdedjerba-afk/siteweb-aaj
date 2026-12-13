/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Modules activables / désactivables depuis Paramètres → Modules.
// Stockés dans config/modules ({ unesco: boolean, ... }). Un module absent
// du document prend sa valeur par défaut. Le serveur applique la même
// règle (api/lib/modules.php) : un module désactivé n'est pas seulement
// masqué, ses endpoints répondent 404.

import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc, serverTimestamp, db } from './firebase';

export type ModuleKey = 'unesco';

export interface ModuleMeta {
  key: ModuleKey;
  label: string;
  description: string;
  /** Préfixe des permissions rattachées au module. */
  permissionPrefix: string;
  /** Onglets de l'espace membre rattachés au module. */
  tabs: string[];
  /** Types de notifications rattachés au module. */
  notificationTypes: string[];
}

export const MODULES: ModuleMeta[] = [
  {
    key: 'unesco',
    label: 'Djerba UNESCO',
    description:
      'Carte Djerba UNESCO, demandes de permis, instruction des dossiers et paramètres UNESCO.',
    permissionPrefix: 'unesco_',
    tabs: ['unesco', 'admin-unesco', 'admin-unesco-requests', 'admin-unesco-permits'],
    notificationTypes: ['unesco_permit_submitted', 'unesco_permit_status'],
  },
];

export type ModulesState = Record<ModuleKey, boolean>;

/** Valeurs par défaut : UNESCO masqué tant qu'il n'est pas réactivé. */
export const MODULE_DEFAULTS: ModulesState = {
  unesco: false,
};

const MODULES_DOC = { col: 'config', id: 'modules' } as const;

let current: ModulesState = { ...MODULE_DEFAULTS };
let loaded = false;
let loading: Promise<ModulesState> | null = null;
const listeners = new Set<(s: ModulesState) => void>();

const emit = () => listeners.forEach((l) => l(current));

const normalize = (data: Record<string, unknown> | null | undefined): ModulesState => {
  const out = { ...MODULE_DEFAULTS };
  for (const m of MODULES) {
    if (data && typeof data[m.key] === 'boolean') out[m.key] = data[m.key] as boolean;
  }
  return out;
};

export async function loadModules(force = false): Promise<ModulesState> {
  if (loaded && !force) return current;
  if (loading && !force) return loading;
  loading = (async () => {
    try {
      const snap = await getDoc(doc(db, MODULES_DOC.col, MODULES_DOC.id));
      current = normalize(snap.exists() ? (snap.data() as Record<string, unknown>) : null);
      loaded = true;
    } catch (err) {
      console.warn('loadModules fallback to defaults:', err);
    }
    emit();
    loading = null;
    return current;
  })();
  return loading;
}

export async function saveModules(next: ModulesState): Promise<void> {
  await setDoc(
    doc(db, MODULES_DOC.col, MODULES_DOC.id),
    { ...next, updatedAt: serverTimestamp() },
    { merge: true }
  );
  current = { ...next };
  loaded = true;
  emit();
}

/** Remet l'état à zéro (déconnexion) pour forcer une relecture. */
export function resetModules(): void {
  current = { ...MODULE_DEFAULTS };
  loaded = false;
  emit();
}

/** true une fois config/modules lu avec succès. */
export function isModulesLoaded(): boolean {
  return loaded;
}

export function getModules(): ModulesState {
  return current;
}

/** Module auquel appartient une permission, s'il y en a un. */
export function moduleForPermission(key: string): ModuleMeta | undefined {
  return MODULES.find((m) => key.startsWith(m.permissionPrefix));
}

/** Module auquel appartient un onglet de l'espace membre, s'il y en a un. */
export function moduleForTab(tab: string): ModuleMeta | undefined {
  return MODULES.find((m) => m.tabs.includes(tab));
}

/** false si la permission relève d'un module désactivé. */
export function permissionModuleEnabled(key: string, state: ModulesState = current): boolean {
  const m = moduleForPermission(key);
  return !m || state[m.key] !== false;
}

/**
 * État des modules, rechargé dès que `enabled` passe à true (session ouverte)
 * et mis à jour en direct quand un admin les modifie depuis Paramètres.
 */
export function useModules(enabled = true): ModulesState {
  const [state, setState] = useState<ModulesState>(current);
  useEffect(() => {
    listeners.add(setState);
    setState(current);
    if (enabled) loadModules();
    return () => {
      listeners.delete(setState);
    };
  }, [enabled]);
  return state;
}
