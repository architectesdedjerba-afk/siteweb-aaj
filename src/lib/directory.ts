/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Annuaire public des architectes à jour (opt-in) — /api/directory.
 */
import { http } from './api';

export interface DirectoryEntry {
  name: string;
  category: string | null;
  licenseNumber: string | null;
  city: string | null;
  specialty: string | null;
  website: string | null;
  phone: string | null;
  bio: string | null;
  photoUrl: string | null;
}

export interface DirectoryMe {
  visible: boolean;
  city: string;
  specialty: string;
  website: string;
  showPhone: boolean;
  bio: string;
  upToDate: boolean;
}

export const directoryApi = {
  list: (q = '', city = '') =>
    http<{ items: DirectoryEntry[]; cities: string[] }>(
      `/directory?q=${encodeURIComponent(q)}&city=${encodeURIComponent(city)}`
    ),
  me: () => http<DirectoryMe>('/directory/me'),
  save: (p: Omit<DirectoryMe, 'upToDate'>) =>
    http<DirectoryMe>('/directory/me', { method: 'PUT', body: JSON.stringify(p) }),
};
