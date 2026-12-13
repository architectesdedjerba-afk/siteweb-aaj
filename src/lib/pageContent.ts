/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Editable content for the three public-facing pages
 * (Home, About, Partners). Stored in the `config` collection at IDs
 * `pageHome`, `pageAbout`, `pagePartners`. Public read is allowed
 * server-side; writes require super-admin / config_manage.
 */

import { doc, getDoc, setDoc, serverTimestamp, db } from './firebase';

// ---------------- shared shapes ----------------

export interface StatItem {
  value: string;
  label: string;
}

// ---------------- Home ----------------

export interface HomeEventPreview {
  d: string;
  m: string;
  t: string;
  loc: string;
}

export interface HomeSponsor {
  name: string;
}

export interface PageHomeContent {
  hero: {
    eyebrow: string;
    titleLine1: string;
    titleHighlight: string;
    titleLine3: string;
    subtitle: string;
    ctaLabel: string;
  };
  stats: StatItem[];
  eventsTitle: string;
  events: HomeEventPreview[];
  eventsCta: string;
  sponsorsTitle: string;
  sponsors: HomeSponsor[];
  sponsorsBlurb: string;
  sponsorsCta: string;
  cta: {
    eyebrow: string;
    title: string;
    buttonLabel: string;
  };
}

export const DEFAULT_PAGE_HOME: PageHomeContent = {
  hero: {
    eyebrow: 'Association des Architectes de Jerba',
    titleLine1: "L'excellence",
    titleHighlight: 'Architecturale',
    titleLine3: 'à Djerba.',
    subtitle:
      "L'AAJ s'engage pour une architecture qui respecte l'âme millénaire de l'île tout en embrassant l'innovation contemporaine.",
    ctaLabel: "Découvrir l'AAJ",
  },
  stats: [
    { value: '120+', label: 'Architectes adhérents' },
    { value: '15', label: "Années d'engagement" },
    { value: '30+', label: 'Projets patrimoniaux' },
    { value: '50+', label: 'Évènements organisés' },
  ],
  eventsTitle: 'Évènements',
  events: [
    { d: '22', m: 'Oct', t: "Colloque International d'Architecture", loc: 'Houmt Souk — 09:00' },
    { d: '15', m: 'Nov', t: 'Patrimoine & Modernité', loc: 'Centre Culturel de Jerba' },
  ],
  eventsCta: 'Tous les évènements',
  sponsorsTitle: 'Partenariats',
  sponsors: [{ name: 'Platine' }, { name: 'Or' }, { name: 'Argent' }],
  sponsorsBlurb:
    "L'AAJ remercie ses partenaires pour leur engagement constant envers le développement de notre profession.",
  sponsorsCta: 'Devenir Partenaire',
  cta: {
    eyebrow: 'Rejoignez le mouvement',
    title: "Façonnez l'avenir de l'architecture à Djerba.",
    buttonLabel: 'Devenir partenaire',
  },
};

// ---------------- About ----------------

export interface AboutHistoryEntry {
  period: string;
  president: string;
}

export interface PageAboutContent {
  header: {
    eyebrow: string;
    title: string;
    subtitle: string;
  };
  stats: StatItem[];
  mission: {
    title: string;
    content: string;
  };
  objectives: {
    title: string;
    items: string[];
  };
  imageQuote: string;
  bureau: {
    eyebrow: string;
    title: string;
    description: string;
  };
  history: {
    eyebrow: string;
    title: string;
    description: string;
    items: AboutHistoryEntry[];
    legend: string;
  };
  closingTitle: string;
}

export const DEFAULT_PAGE_ABOUT: PageAboutContent = {
  header: {
    eyebrow: 'Manifeste',
    title: "À Propos de l'AAJ",
    subtitle: 'Engagement, Patrimoine et Innovation.',
  },
  stats: [
    { value: '120+', label: 'Architectes adhérents' },
    { value: '15', label: "Années d'engagement" },
    { value: '30+', label: 'Projets patrimoniaux' },
    { value: '50+', label: 'Évènements organisés' },
  ],
  mission: {
    title: 'Notre Mission',
    content:
      "L'Association des Architectes de Jerba (AAJ) œuvre pour la promotion de l'excellence architecturale et la préservation de l'identité unique de l'île. Nous croyons en une architecture durable qui dialogue avec l'histoire tout en répondant aux défis de demain.",
  },
  objectives: {
    title: 'Nos Objectifs',
    items: [
      'Protéger le patrimoine architectural jerbien (Menzels, Mosquées, Souks).',
      'Soutenir les jeunes architectes dans leur insertion professionnelle.',
      'Organiser des workshops et colloques internationaux.',
      'Collaborer avec les autorités pour un urbanisme maîtrisé.',
    ],
  },
  imageQuote: "L'architecture est l'expression de la culture.",
  bureau: {
    eyebrow: 'Gouvernance',
    title: 'Le Bureau Exécutif Actuel',
    description:
      "L'association est dirigée par un bureau de professionnels passionnés, élus par leurs pairs, engagés pour le rayonnement de Djerba.",
  },
  history: {
    eyebrow: 'Héritage',
    title: 'Chronologie des Bureaux',
    description:
      "Une succession de visions et d'engagements qui ont façonné l'histoire de l'association depuis sa fondation.",
    items: [
      { period: '2024 - Présent', president: 'Bureau Actuel' },
      { period: '2021 - 2023', president: 'Mandat Précédent' },
      { period: '2018 - 2020', president: 'Mandat Historique' },
    ],
    legend:
      'Chaque bureau travaille bénévolement pour la pérennité de notre patrimoine insulaire.',
  },
  closingTitle:
    "L'AAJ engagée au service de l'architecture et du patrimoine de l'ile",
};

// ---------------- Partners ----------------

export type PartnerIconKey = 'trophy' | 'star' | 'shield';

export interface PartnerCategory {
  name: string;
  iconKey: PartnerIconKey;
  price: string;
  benefits: string[];
}

export type PartnerServiceIconKey = 'megaphone' | 'calendar' | 'building' | 'users' | 'star';

export interface PartnerService {
  iconKey: PartnerServiceIconKey;
  title: string;
  description: string;
}

export interface PagePartnersContent {
  /** Services offerts par l'AAJ à ses partenaires (en plus du sponsoring). */
  services: {
    title: string;
    intro: string;
    items: PartnerService[];
  };
  header: {
    eyebrow: string;
    title: string;
    subtitle: string;
  };
  categoriesTitle: string;
  categories: PartnerCategory[];
  featuredIndex: number;
  trustTitle: string;
  trustPlaceholders: number;
  cta: {
    title: string;
    description: string;
    buttonLabel: string;
  };
}

export const DEFAULT_PAGE_PARTNERS: PagePartnersContent = {
  header: {
    eyebrow: 'Partenariats',
    title: 'Nos Partenaires',
    subtitle: "Ils soutiennent le rayonnement de l'architecture tunisienne.",
  },
  services: {
    title: 'Ce que l’AAJ offre à ses partenaires',
    intro:
      'Au-delà de la visibilité, l’AAJ accompagne ses partenaires et met à leur disposition son réseau et ses locaux.',
    items: [
      {
        iconKey: 'megaphone',
        title: 'Bannière publicitaire',
        description:
          'Votre marque affichée sur le site de l’AAJ et dans l’espace adhérents, au plus près des architectes de Jerba.',
      },
      {
        iconKey: 'calendar',
        title: 'Communication de vos événements',
        description:
          'L’AAJ communique elle-même auprès des architectes pour vos événements et assure le système d’inscription des participants.',
      },
      {
        iconKey: 'building',
        title: 'Location du siège',
        description:
          'Le siège de l’AAJ peut être loué pour accueillir vos événements : présentations, formations, rencontres professionnelles.',
      },
    ],
  },
  categoriesTitle: 'Catégories de Sponsoring',
  categories: [
    {
      name: 'Platine',
      iconKey: 'trophy',
      price: 'Partenaire Fondateur',
      benefits: ['Logo sur tous supports', 'Stand prioritaire', 'Accès base de données'],
    },
    {
      name: 'Or',
      iconKey: 'star',
      price: 'Mécène Culturel',
      benefits: ['Logo site web', 'Invitation VIP', 'Mention réseaux'],
    },
    {
      name: 'Argent',
      iconKey: 'shield',
      price: 'Support Technique',
      benefits: ['Logo site web', 'Mention événements'],
    },
  ],
  featuredIndex: 1,
  trustTitle: 'Ils nous font confiance',
  trustPlaceholders: 5,
  cta: {
    title: 'Devenir un acteur du changement ?',
    description:
      'Rejoignez-nous pour soutenir des projets innovants et valoriser le patrimoine architectural de Djerba.',
    buttonLabel: 'Devenir Sponsor',
  },
};

// ---------------- shared loader/saver ----------------

export const PAGE_HOME_DOC = { col: 'config', id: 'pageHome' } as const;
export const PAGE_ABOUT_DOC = { col: 'config', id: 'pageAbout' } as const;
export const PAGE_PARTNERS_DOC = { col: 'config', id: 'pagePartners' } as const;

async function loadPageDoc<T>(
  col: string,
  id: string,
  fallback: T,
  pick: (data: any) => Partial<T>
): Promise<T> {
  try {
    const snap = await getDoc(doc(db, col, id));
    if (snap.exists()) {
      const data = snap.data() as any;
      const picked = pick(data);
      return mergeDeep(fallback, picked) as T;
    }
  } catch (err) {
    console.warn(`load ${col}/${id} fallback to defaults:`, err);
  }
  return fallback;
}

async function savePageDoc(col: string, id: string, content: unknown): Promise<void> {
  await setDoc(
    doc(db, col, id),
    { content, updatedAt: serverTimestamp() },
    { merge: true }
  );
}

/** Shallow-deep merge: arrays are replaced wholesale, plain objects merged. */
function mergeDeep<T>(base: T, patch: any): T {
  if (patch == null) return base;
  if (Array.isArray(base) || typeof base !== 'object') return patch ?? base;
  const out: any = { ...base };
  for (const key of Object.keys(patch)) {
    const bv = (base as any)[key];
    const pv = patch[key];
    if (bv && typeof bv === 'object' && !Array.isArray(bv) && pv && typeof pv === 'object' && !Array.isArray(pv)) {
      out[key] = mergeDeep(bv, pv);
    } else if (pv !== undefined) {
      out[key] = pv;
    }
  }
  return out as T;
}

export async function loadPageHome(): Promise<PageHomeContent> {
  return loadPageDoc(PAGE_HOME_DOC.col, PAGE_HOME_DOC.id, DEFAULT_PAGE_HOME, (d) => d?.content ?? d);
}
export async function savePageHome(content: PageHomeContent): Promise<void> {
  await savePageDoc(PAGE_HOME_DOC.col, PAGE_HOME_DOC.id, content);
}

export async function loadPageAbout(): Promise<PageAboutContent> {
  return loadPageDoc(PAGE_ABOUT_DOC.col, PAGE_ABOUT_DOC.id, DEFAULT_PAGE_ABOUT, (d) => d?.content ?? d);
}
export async function savePageAbout(content: PageAboutContent): Promise<void> {
  await savePageDoc(PAGE_ABOUT_DOC.col, PAGE_ABOUT_DOC.id, content);
}

export async function loadPagePartners(): Promise<PagePartnersContent> {
  return loadPageDoc(PAGE_PARTNERS_DOC.col, PAGE_PARTNERS_DOC.id, DEFAULT_PAGE_PARTNERS, (d) => d?.content ?? d);
}
export async function savePagePartners(content: PagePartnersContent): Promise<void> {
  await savePageDoc(PAGE_PARTNERS_DOC.col, PAGE_PARTNERS_DOC.id, content);
}

// ---------------- Comité directeur ----------------
//
// Section à part, modifiable par les admins (onglet « Comité directeur ») :
// à chaque changement de comité après les élections, on met à jour ici les
// rôles, noms et numéros. C'est la source unique utilisée par :
//   - la page publique « À propos » (liste du comité),
//   - les écrans « Cotisation requise » / « Essai 24h » (trésoriers + RIB),
//   - l'email de rappel de cotisation (api/lib/cotisation_reminders.php).
// Stocké dans config/pageComite (lecture publique). Côté serveur, les
// numéros des membres non-trésoriers sont masqués aux visiteurs non connectés
// sauf si « téléphone public » est coché.

export interface ComiteMember {
  role: string;
  name: string;
  city: string;
  phone: string;
  /** Contact pour le paiement des cotisations (écrans de blocage, email). */
  treasurer: boolean;
  /** Afficher le téléphone sur la page publique « À propos ». */
  phonePublic: boolean;
  /** Adhérent du site dont la fiche a servi à remplir ce membre (facultatif). */
  uid?: string;
  /**
   * Années du mandat effectivement siégées (ex. ["2025"] si la personne n'a
   * siégé que la 1re année). Absent = toutes les années du mandat.
   */
  years?: string[];
}

/** Ancien comité (historique public) — pas de téléphone conservé. */
export interface ComitePastMember {
  role: string;
  name: string;
  /** Années siégées ; absent = tout le mandat. */
  years?: string[];
}
export interface ComitePast {
  /** Ex. « 2021 – 2024 ». */
  mandate: string;
  members: ComitePastMember[];
}

/** Mandat défini une fois (libellé + années), à choisir ensuite dans les listes. */
export interface ComiteMandate {
  /** Ex. « 2025 – 2027 ». */
  label: string;
  years: string[];
}

export interface PageComiteContent {
  eyebrow: string;
  title: string;
  /** Ex. « Mandat 2024 – 2027 ». */
  mandate: string;
  members: ComiteMember[];
  bankName: string;
  rib: string;
  /** Anciens comités, du plus récent au plus ancien. */
  history: ComitePast[];
  /** Mandats saisis une fois, proposés dans les listes « Mandat ». */
  mandates: ComiteMandate[];
}

export const COMITE_ROLE_SUGGESTIONS = [
  'Président(e)',
  'Vice-président(e)',
  'Secrétaire général(e)',
  'Secrétaire général(e) adjoint(e)',
  'Trésorier(ère)',
  'Trésorier(ère) adjoint(e)',
  'Membre',
];

export const DEFAULT_PAGE_COMITE: PageComiteContent = {
  eyebrow: 'Gouvernance',
  title: 'Le Comité Directeur',
  mandate: '',
  members: [
    { role: 'Trésorier', name: 'M. Salah Najaa', city: 'Houmt Souk', phone: '52 655 382', treasurer: true, phonePublic: false },
    { role: 'Trésorière', name: 'Mme Oumayma Engadi', city: 'Midoun', phone: '94 053 286', treasurer: true, phonePublic: false },
  ],
  bankName: 'BNA',
  rib: '03 902 013 0101 106688 12',
  history: [],
  mandates: [],
};

/**
 * Années couvertes par un mandat saisi en texte libre :
 * « 2025 – 2026 » → ["2025", "2026"], « 2024-2027 » → 2024…2027,
 * « 2025 » → ["2025"]. Vide si aucune année n'est reconnue.
 */
export function mandateYears(mandate: string, mandates?: ComiteMandate[]): string[] {
  const known = mandate.trim()
    ? mandates?.find((m) => m.label.trim() === mandate.trim() && m.years.length)
    : undefined;
  if (known) return [...known.years].sort();
  const found = (mandate.match(/\b(19|20)\d{2}\b/g) ?? []).map(Number);
  if (found.length === 0) return [];
  const from = Math.min(...found);
  const to = Math.max(...found);
  if (to - from > 10) return [String(from), String(to)];
  const out: string[] = [];
  for (let y = from; y <= to; y++) out.push(String(y));
  return out;
}

const sortYears = (ys: string[]) => [...new Set(ys)].sort();

/**
 * Années siégées par un membre : celles cochées dans sa fiche, ou à défaut
 * toutes celles du mandat.
 */
export function memberYears(member: { years?: string[] }, mandate: string, mandates?: ComiteMandate[]): string[] {
  return member.years ? sortYears(member.years) : mandateYears(mandate, mandates);
}

/**
 * Libellé à afficher sous le nom quand les années de la personne diffèrent
 * de celles du mandat (ex. « 2025 ») ; vide sinon.
 */
export function partialYearsLabel(member: { years?: string[] }, mandate: string, mandates?: ComiteMandate[]): string {
  if (!member.years) return '';
  const mine = sortYears(member.years);
  const all = mandateYears(mandate, mandates);
  if (mine.length === all.length && mine.every((y, i) => y === all[i])) return '';
  return mine.join(', ') || '—';
}

/**
 * Le membre siège-t-il l'année en cours ? Sans années cochées : vrai (on ne
 * masque rien par erreur).
 */
export function sitsThisYear(member: { years?: string[] }, _mandate: string, now: Date = new Date()): boolean {
  if (!member.years) return true;
  return member.years.includes(String(now.getFullYear()));
}

/** Libellé automatique d'un mandat : « 2025 – 2027 », « 2025 », ou « 2019, 2021 ». */
export function mandateLabelFromYears(years: string[]): string {
  const ys = [...new Set(years)].map(Number).filter(Boolean).sort((a, b) => a - b);
  if (ys.length === 0) return '';
  if (ys.length === 1) return String(ys[0]);
  const contiguous = ys.every((y, i) => i === 0 || y === ys[i - 1] + 1);
  return contiguous ? `${ys[0]} – ${ys[ys.length - 1]}` : ys.join(', ');
}

export const PAGE_COMITE_DOC = { col: 'config', id: 'pageComite' } as const;

export async function loadPageComite(): Promise<PageComiteContent> {
  const c = await loadPageDoc(PAGE_COMITE_DOC.col, PAGE_COMITE_DOC.id, DEFAULT_PAGE_COMITE, (d) => d?.content ?? d);
  // Normalise les entrées (anciens enregistrements, champs manquants).
  return {
    ...c,
    members: (Array.isArray(c.members) ? c.members : []).map((m: any) => ({
      role: String(m?.role ?? ''),
      name: String(m?.name ?? ''),
      city: String(m?.city ?? ''),
      phone: String(m?.phone ?? ''),
      treasurer: !!m?.treasurer,
      phonePublic: !!m?.phonePublic,
      ...(m?.uid ? { uid: String(m.uid) } : {}),
      ...(Array.isArray(m?.years) ? { years: m.years.map(String) } : {}),
    })),
    mandates: (Array.isArray((c as any).mandates) ? (c as any).mandates : []).map((m: any) => ({
      label: String(m?.label ?? ''),
      years: (Array.isArray(m?.years) ? m.years : []).map(String).sort(),
    })),
    history: (Array.isArray(c.history) ? c.history : []).map((h: any) => ({
      mandate: String(h?.mandate ?? ''),
      members: (Array.isArray(h?.members) ? h.members : []).map((m: any) => ({
        role: String(m?.role ?? ''),
        name: String(m?.name ?? ''),
        ...(Array.isArray(m?.years) ? { years: m.years.map(String) } : {}),
      })),
    })),
  };
}
export async function savePageComite(content: PageComiteContent): Promise<void> {
  await savePageDoc(PAGE_COMITE_DOC.col, PAGE_COMITE_DOC.id, content);
}
