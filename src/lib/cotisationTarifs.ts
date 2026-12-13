/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tarifs de cotisation par catégorie d'adhérent (config/cotisationTarifs).
 * Sert à pré-remplir le montant (« Marquer payée », import, validation d'une
 * déclaration) et à calculer la somme attendue dans « Gérer adhésions ».
 */
import { doc, getDoc, setDoc, serverTimestamp, db } from './firebase';

export const COTISATION_TARIFS_DOC = { col: 'config', id: 'cotisationTarifs' } as const;
/** Clé du tarif appliqué aux catégories sans tarif propre. */
export const DEFAULT_TARIF_KEY = '*';

export type CotisationTarifs = Record<string, number>;

export async function loadCotisationTarifs(): Promise<CotisationTarifs> {
  try {
    const snap = await getDoc(doc(db, COTISATION_TARIFS_DOC.col, COTISATION_TARIFS_DOC.id));
    if (snap.exists()) {
      const data = snap.data() as { byCategory?: Record<string, unknown> };
      const out: CotisationTarifs = {};
      for (const [k, v] of Object.entries(data.byCategory || {})) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) out[k] = n;
      }
      return out;
    }
  } catch (err) {
    console.warn('loadCotisationTarifs:', err);
  }
  return {};
}

export async function saveCotisationTarifs(byCategory: CotisationTarifs): Promise<void> {
  await setDoc(
    doc(db, COTISATION_TARIFS_DOC.col, COTISATION_TARIFS_DOC.id),
    { byCategory, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

/** Tarif applicable à un membre (catégorie, sinon tarif par défaut). */
export const tarifFor = (tarifs: CotisationTarifs, category?: string): number | undefined =>
  (category && tarifs[category]) || tarifs[DEFAULT_TARIF_KEY] || undefined;
