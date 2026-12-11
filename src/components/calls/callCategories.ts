/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Catégories des appels à candidatures, modifiables dans Paramètres.
// Stockées dans le document config/callCategories ({ list: string[] }),
// comme les catégories d'annonces.

import { useEffect, useState } from 'react';
import { doc, getDoc, setDoc, serverTimestamp, db } from '../../lib/firebase';
import { CALL_CATEGORIES } from './callsShared';

export const CALL_CATEGORIES_DOC_PATH = { col: 'config', id: 'callCategories' } as const;
export const DEFAULT_CALL_CATEGORIES: string[] = [...CALL_CATEGORIES];

export async function loadCallCategories(): Promise<string[]> {
  try {
    const snap = await getDoc(doc(db, CALL_CATEGORIES_DOC_PATH.col, CALL_CATEGORIES_DOC_PATH.id));
    if (snap.exists()) {
      const data = snap.data() as { list?: unknown };
      if (Array.isArray(data.list)) {
        const list = data.list.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
        if (list.length > 0) return list;
      }
    }
  } catch (err) {
    console.warn('loadCallCategories fallback to defaults:', err);
  }
  return [...DEFAULT_CALL_CATEGORIES];
}

export async function saveCallCategories(list: string[]): Promise<void> {
  await setDoc(
    doc(db, CALL_CATEGORIES_DOC_PATH.col, CALL_CATEGORIES_DOC_PATH.id),
    { list, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

/** Liste courante (valeurs par défaut tant que rien n'est enregistré). */
export function useCallCategories() {
  const [categories, setCategories] = useState<string[]>(DEFAULT_CALL_CATEGORIES);
  useEffect(() => {
    let cancelled = false;
    loadCallCategories().then((list) => {
      if (!cancelled) setCategories(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return { categories, setCategories };
}
