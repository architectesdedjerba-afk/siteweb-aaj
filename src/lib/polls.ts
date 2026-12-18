/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sondages et consultations des adhérents — /api/polls.
 */
import { http } from './api';

export interface PollOption {
  id: string;
  label: string;
}

export interface Poll {
  id: string;
  title: string;
  description: string | null;
  options: PollOption[];
  maxChoices: number;
  anonymous: boolean;
  allowComment: boolean;
  results: 'always' | 'after_vote' | 'after_close';
  audience: 'all' | 'upToDate';
  closesAt: string | null;
  status: 'draft' | 'open' | 'closed';
  open: boolean;
  voted: boolean;
  eligible: boolean;
  createdAt: string;
  tally: { answers: number; counts: Record<string, number> } | null;
  comments?: { comment: string; uid: string | null }[];
  ballots?: { uid: string; name: string | null; choices: string[] }[];
}

export interface PollInput {
  title: string;
  description: string;
  options: PollOption[];
  maxChoices: number;
  anonymous: boolean;
  allowComment: boolean;
  results: Poll['results'];
  audience: Poll['audience'];
  closesAt: string;
  status: Poll['status'];
}

export const pollsApi = {
  list: () => http<{ items: Poll[] }>('/polls'),
  vote: (id: string, choices: string[], comment = '') =>
    http<{ item: Poll }>(`/polls/${id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ choices, comment }),
    }),
  adminList: () => http<{ items: Poll[]; members: number }>('/polls/admin'),
  save: (id: string | null, p: PollInput) =>
    http<{ items: Poll[]; members: number }>(id ? `/polls/admin/${id}` : '/polls/admin', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(p),
    }),
  close: (id: string) =>
    http<{ items: Poll[]; members: number }>(`/polls/admin/${id}/close`, { method: 'POST' }),
  remove: (id: string) =>
    http<{ items: Poll[]; members: number }>(`/polls/admin/${id}`, { method: 'DELETE' }),
};
