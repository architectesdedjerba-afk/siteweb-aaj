/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Loader2 } from 'lucide-react';

/** Indicateur de chargement affiché pendant le chargement d'un onglet paresseux. */
export const TabLoader = () => (
  <div
    className="flex items-center justify-center py-12"
    role="status"
    aria-live="polite"
  >
    <Loader2 className="animate-spin text-aaj-royal" size={24} aria-label="Chargement" />
  </div>
);
