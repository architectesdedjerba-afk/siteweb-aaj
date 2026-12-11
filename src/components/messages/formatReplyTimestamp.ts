/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Format a contact-message reply timestamp. The firebase shim wraps `*At`
 * fields in {seconds, toDate()}; the optimistic-update path right after a
 * POST puts the raw ISO string from the API. Accept either, return ' • DD/MM/YYYY HH:MM'.
 */
export const formatReplyTimestamp = (raw: any): string => {
  if (!raw) return '';
  let d: Date | null = null;
  if (typeof raw === 'string') d = new Date(raw);
  else if (typeof raw?.toDate === 'function') d = raw.toDate();
  if (!d || isNaN(d.getTime())) return '';
  return (
    ' • ' +
    d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  );
};
