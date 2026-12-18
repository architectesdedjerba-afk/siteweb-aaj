/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Élections de l'association : types, appels API (/api/elections) et
 * procès-verbal en PDF.
 */
import { http } from './api';
import { loadLogo } from './cotisationReceipt';

export type ElectionPhase =
  | 'draft'
  | 'cancelled'
  | 'upcoming'
  | 'candidacy'
  | 'campaign'
  | 'voting'
  | 'counting'
  | 'published';
export type ElectionMode = 'online' | 'hall' | 'mixed';
export type QuorumRuleKey = 'half' | 'third' | 'twoThirds' | 'none';

export interface ElectionPosition {
  id: string;
  label: string;
  seats: number;
}

export interface ElectionCandidate {
  id: number;
  uid: string;
  positionId: string;
  name: string;
  category: string | null;
  licenseNumber: string | null;
  photoUrl: string | null;
  statement: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  reviewNote?: string | null;
  reviewedBy?: string | null;
  createdAt: string | null;
}

export interface PositionResult {
  positionId: string;
  label: string;
  seats: number;
  candidates: {
    candidateId: number;
    uid: string;
    name: string;
    online: number;
    paper: number;
    votes: number;
    elected: boolean;
    tie: boolean;
  }[];
  blank: number;
  null: number;
  tie: boolean;
}

export interface ElectionResults {
  registered: number;
  voted: number;
  votedOnline: number;
  votedHall: number;
  ballots?: number;
  quorum: number;
  quorumReached: boolean;
  positions?: PositionResult[];
}

export interface Election {
  id: string;
  title: string;
  description: string | null;
  status: 'draft' | 'open' | 'cancelled';
  phase: ElectionPhase;
  mode: ElectionMode;
  quorumRule: QuorumRuleKey;
  referenceDate: string | null;
  candidacyStart: string | null;
  candidacyEnd: string | null;
  votingStart: string;
  votingEnd: string;
  resultsAt: string | null;
  positions: ElectionPosition[];
  votersFrozen: boolean;
  publishedAt: string | null;
  parentId: string | null;
  round: number;
  createdAt: string | null;
  me?: {
    onList: boolean;
    canApply: boolean;
    voted: boolean;
    channel: 'online' | 'hall' | null;
    candidacies: ElectionCandidate[];
  };
  candidates?: ElectionCandidate[];
  results?: ElectionResults;
  turnout?: { registered: number; voted: number; quorum: number };
  myClaims?: {
    id: number;
    message: string;
    status: string;
    response: string | null;
    createdAt: string;
  }[];
}

export interface ElectionAdmin extends Election {
  voterAdds: string[];
  voterRemoves: string[];
  paperTally: Record<
    string,
    { candidates?: Record<string, number>; blank?: number; null?: number }
  >;
  candidates: ElectionCandidate[];
  voters: {
    uid: string;
    name: string;
    category: string;
    licenseNumber: string;
    votedAt: string | null;
    channel: 'online' | 'hall' | null;
    signedBy: string | null;
  }[];
  claims: {
    id: number;
    uid: string;
    name: string | null;
    message: string;
    status: 'open' | 'resolved';
    response: string | null;
    createdAt: string;
  }[];
  results: ElectionResults;
}

export type ElectionInput = Pick<
  Election,
  | 'title'
  | 'description'
  | 'status'
  | 'mode'
  | 'quorumRule'
  | 'referenceDate'
  | 'candidacyStart'
  | 'candidacyEnd'
  | 'votingStart'
  | 'votingEnd'
  | 'resultsAt'
  | 'positions'
>;

const j = (body: unknown) => ({ body: JSON.stringify(body) });
const base = (id: string) => `/elections/${encodeURIComponent(id)}`;

export const electionsApi = {
  list: () => http<{ items: Election[] }>('/elections'),
  get: (id: string) => http<{ item: Election }>(base(id)),
  voters: (id: string) =>
    http<{ items: { name: string; category: string }[] }>(`${base(id)}/voters`),
  apply: (id: string, positionId: string, statement: string) =>
    http<{ ok: true }>(`${base(id)}/candidacies`, {
      method: 'POST',
      ...j({ positionId, statement }),
    }),
  withdraw: (id: string, cid: number) =>
    http<{ ok: boolean }>(`${base(id)}/candidacies/${cid}`, { method: 'DELETE' }),
  vote: (id: string, choices: Record<string, number[]>) =>
    http<{ ok: true; receipt: string }>(`${base(id)}/vote`, { method: 'POST', ...j({ choices }) }),
  checkReceipt: (id: string, code: string) =>
    http<{ counted: boolean }>(`${base(id)}/receipt`, { method: 'POST', ...j({ code }) }),
  claim: (id: string, message: string) =>
    http<{ ok: true }>(`${base(id)}/claims`, { method: 'POST', ...j({ message }) }),
  // Gestion
  create: (input: ElectionInput) =>
    http<{ item: Election }>('/elections', { method: 'POST', ...j(input) }),
  update: (id: string, input: ElectionInput) =>
    http<{ item: Election }>(base(id), { method: 'PUT', ...j(input) }),
  remove: (id: string) => http<{ ok: true }>(base(id), { method: 'DELETE' }),
  admin: (id: string) => http<{ item: ElectionAdmin }>(`${base(id)}/admin`),
  review: (id: string, cid: number, status: string, note = '') =>
    http<{ ok: true }>(`${base(id)}/candidacies/${cid}/review`, {
      method: 'POST',
      ...j({ status, note }),
    }),
  sign: (id: string, uid: string, undo = false, offline = false) =>
    http<{ ok: true; voted: number; registered: number; quorum: number }>(`${base(id)}/sign`, {
      method: 'POST',
      ...j({ uid, undo, offline }),
    }),
  editVoters: (id: string, add: string[], remove: string[]) =>
    http<{ ok: true }>(`${base(id)}/voters`, { method: 'PUT', ...j({ add, remove }) }),
  paper: (id: string, tally: ElectionAdmin['paperTally']) =>
    http<{ ok: true }>(`${base(id)}/paper`, { method: 'PUT', ...j({ tally }) }),
  publish: (id: string) => http<{ ok: true }>(`${base(id)}/publish`, { method: 'POST' }),
  secondRound: (id: string, votingStart: string, votingEnd: string) =>
    http<{ item: Election }>(`${base(id)}/second-round`, {
      method: 'POST',
      ...j({ votingStart, votingEnd }),
    }),
  resolveClaim: (id: string, cid: number, response: string) =>
    http<{ ok: true }>(`${base(id)}/claims/${cid}/resolve`, { method: 'POST', ...j({ response }) }),
};

/** Garde l'élection ouverte dans l'URL (?open=…) pour survivre à un rechargement. */
export const syncOpenParam = (id: string | null) => {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set('open', id);
  else url.searchParams.delete('open');
  window.history.replaceState(window.history.state, '', url.toString());
};

export const PHASE_LABELS: Record<ElectionPhase, string> = {
  draft: 'Brouillon',
  cancelled: 'Annulée',
  upcoming: 'À venir',
  candidacy: 'Candidatures ouvertes',
  campaign: 'Campagne',
  voting: 'Vote en cours',
  counting: 'Dépouillement',
  published: 'Résultats publiés',
};

export const PHASE_TONES: Record<ElectionPhase, string> = {
  draft: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-slate-100 text-slate-500 border-slate-200',
  upcoming: 'bg-blue-50 text-aaj-royal border-blue-100',
  candidacy: 'bg-violet-50 text-violet-700 border-violet-100',
  campaign: 'bg-amber-50 text-amber-700 border-amber-100',
  voting: 'bg-green-50 text-green-700 border-green-200',
  counting: 'bg-orange-50 text-orange-700 border-orange-100',
  published: 'bg-slate-50 text-aaj-dark border-aaj-border',
};

export const MODE_LABELS: Record<ElectionMode, string> = {
  online: 'Vote en ligne',
  hall: 'Vote en salle (papier)',
  mixed: 'Mixte : en ligne et en salle',
};

export const QUORUM_LABELS: Record<QuorumRuleKey, string> = {
  half: 'Moitié des inscrits + 1',
  third: 'Un tiers des inscrits',
  twoThirds: 'Deux tiers des inscrits',
  none: 'Pas de quorum',
};

export const fmtDateTime = (iso: string | null | undefined): string =>
  iso
    ? new Date(iso).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

/** Valeur pour <input type="datetime-local"> (heure locale). */
export const toLocalInput = (iso: string | null | undefined): string => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);

/* ================================================================== PV PDF */

export async function downloadElectionMinutes(e: ElectionAdmin | Election): Promise<void> {
  const r = e.results;
  if (!r?.positions) throw new Error('Résultats indisponibles : le vote doit être clos.');
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 18;
  let y = 14;
  const logo = await loadLogo();
  if (logo) {
    try {
      pdf.addImage(logo, 'PNG', M, y, 16, 16);
    } catch {
      /* sans logo */
    }
  }
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(15, 23, 42);
  pdf.text('Association des Architectes de Jerba', M + 20, y + 6);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('AAJ - aaj-web.com', M + 20, y + 11);
  y += 30;
  pdf.setTextColor(30, 64, 175);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text('PROCÈS-VERBAL DES ÉLECTIONS', W / 2, y, { align: 'center' });
  y += 7;
  pdf.setTextColor(15, 23, 42);
  pdf.setFontSize(11);
  pdf.text(e.title, W / 2, y, { align: 'center' });
  y += 10;

  const line = (label: string, value: string) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(10);
    pdf.text(label, M, y);
    pdf.setFont('helvetica', 'bold');
    pdf.text(value, W - M, y, { align: 'right' });
    y += 6;
  };
  line('Mode de scrutin', MODE_LABELS[e.mode]);
  line('Ouverture du vote', fmtDateTime(e.votingStart));
  line('Clôture du vote', fmtDateTime(e.votingEnd));
  line('Électeurs inscrits', String(r.registered));
  line(
    'Votants',
    `${r.voted} (${r.registered ? Math.round((r.voted / r.registered) * 100) : 0} %)` +
      (e.mode === 'mixed' ? ` - en ligne ${r.votedOnline}, en salle ${r.votedHall}` : '')
  );
  line(
    `Quorum (${QUORUM_LABELS[e.quorumRule].toLowerCase()})`,
    `${r.quorum} - ${r.quorumReached ? 'atteint' : 'non atteint'}`
  );
  y += 4;

  for (const p of r.positions) {
    if (y > H - 60) {
      pdf.addPage();
      y = 20;
    }
    pdf.setFillColor(241, 245, 249);
    pdf.rect(M, y - 5, W - 2 * M, 8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.text(`${p.label} - ${p.seats} siège(s)`, M + 2, y);
    y += 8;
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text('Candidat', M + 2, y);
    if (e.mode === 'mixed') {
      pdf.text('En ligne', W - M - 62, y, { align: 'right' });
      pdf.text('Papier', W - M - 42, y, { align: 'right' });
    }
    pdf.text('Voix', W - M - 24, y, { align: 'right' });
    pdf.text('Résultat', W - M, y, { align: 'right' });
    pdf.setTextColor(15, 23, 42);
    y += 5;
    for (const c of p.candidates) {
      pdf.setFont('helvetica', c.elected ? 'bold' : 'normal');
      pdf.setFontSize(9.5);
      pdf.text(c.name, M + 2, y);
      if (e.mode === 'mixed') {
        pdf.text(String(c.online), W - M - 62, y, { align: 'right' });
        pdf.text(String(c.paper), W - M - 42, y, { align: 'right' });
      }
      pdf.text(String(c.votes), W - M - 24, y, { align: 'right' });
      pdf.text(c.elected ? 'Élu(e)' : c.tie ? 'Égalité' : '-', W - M, y, { align: 'right' });
      y += 5.5;
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Bulletins blancs : ${p.blank}   -   Nuls : ${p.null}`, M + 2, y);
    pdf.setTextColor(15, 23, 42);
    y += p.tie ? 5 : 9;
    if (p.tie) {
      pdf.setTextColor(194, 65, 12);
      pdf.text('Égalité de voix : second tour ou départage selon les statuts.', M + 2, y);
      pdf.setTextColor(15, 23, 42);
      y += 9;
    }
  }

  if (y > H - 45) {
    pdf.addPage();
    y = 25;
  }
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.text(`Fait à Djerba, le ${new Date().toLocaleDateString('fr-FR')}`, W - M, y + 6, {
    align: 'right',
  });
  y += 18;
  pdf.text('Le Président de séance', M + 10, y);
  pdf.text('Le Secrétaire', W / 2 - 10, y);
  pdf.text('Les assesseurs', W - M - 30, y);
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text(
    'Vote en ligne anonyme : les bulletins ne sont pas reliés aux électeurs.',
    W / 2,
    H - 10,
    { align: 'center' }
  );
  pdf.save(`pv-elections-${e.id}.pdf`);
}
