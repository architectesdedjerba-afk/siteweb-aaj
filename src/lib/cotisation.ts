/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Règle « adhérent à jour de sa cotisation ».
 *
 * Délai de grâce : du 1er janvier au 31 mars, un adhérent qui a payé la
 * cotisation de l'année précédente reste considéré à jour, le temps de
 * régler celle de la nouvelle année. À partir du 1er avril, seule la
 * cotisation de l'année en cours compte.
 */

/** Dernier mois (0 = janvier) inclus dans le délai de grâce : mars. */
export const COTISATION_GRACE_LAST_MONTH = 2;

type Cotisations = Record<string, { paid?: boolean } | null | undefined> | null | undefined;

export function isInCotisationGracePeriod(now: Date = new Date()): boolean {
  return now.getMonth() <= COTISATION_GRACE_LAST_MONTH;
}

export function isCotisationUpToDate(cotisations: Cotisations, now: Date = new Date()): boolean {
  const year = now.getFullYear();
  if (cotisations?.[String(year)]?.paid) return true;
  return isInCotisationGracePeriod(now) && !!cotisations?.[String(year - 1)]?.paid;
}

/**
 * Vrai pendant le délai de grâce pour un adhérent qui n'a pas encore réglé
 * l'année en cours (sert à afficher un simple rappel, non bloquant).
 */
export function isCotisationInGrace(cotisations: Cotisations, now: Date = new Date()): boolean {
  const year = now.getFullYear();
  return (
    !cotisations?.[String(year)]?.paid &&
    isInCotisationGracePeriod(now) &&
    !!cotisations?.[String(year - 1)]?.paid
  );
}
