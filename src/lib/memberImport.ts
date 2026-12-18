/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Import groupé de nouveaux membres : lecture des tableaux (Excel / CSV),
 * fusion des onglets, et rapprochement avec les comptes déjà présents sur le
 * site. Fonctions pures, sans accès réseau : l'écran d'import
 * (components/admin/MembersBulkImport.tsx) s'appuie dessus.
 */

/* ------------------------------------------------------------ Normalisation */

/** Minuscules, sans accents ni ponctuation. */
export const normText = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Mots ignorés pour comparer deux noms (« BEN », « EP », « EL »…).
const NAME_STOPWORDS = new Set([
  'ben',
  'bel',
  'el',
  'ep',
  'epse',
  'epouse',
  'mme',
  'mr',
  'm',
  'ou',
]);

/** Mots significatifs d'un nom, sans accents, triés. */
export const nameTokens = (s: unknown): string[] =>
  normText(s)
    .split(' ')
    .filter((t) => t.length > 1 && !NAME_STOPWORDS.has(t))
    .sort();

/** Distance d'édition (Levenshtein), plafonnée pour rester rapide. */
const editDistance = (a: string, b: string): number => {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
};

/**
 * Squelette phonétique d'un mot, pour les transcriptions de l'arabe :
 * « ou » et « w » se valent, les voyelles et lettres doublées sont ignorées
 * (OUIRIEMMI / Weriemmi → wrm, JEBAHI / jbehi → jbh, CORTOBA / KORTOBA → krtb).
 */
const skeleton = (w: string): string => {
  const s = w
    .replace(/ou/g, 'w')
    .replace(/ph/g, 'f')
    .replace(/c(?!h)/g, 'k')
    .replace(/q/g, 'k')
    .replace(/(.)\1+/g, '$1');
  return (s[0] + s.slice(1).replace(/[aeiouy]/g, '')).replace(/(.)\1+/g, '$1');
};

/** Deux mots de nom « se ressemblent » (BEKALTI / BAKALTI, BOURAS / BOURASS…). */
const similarToken = (a: string, b: string): boolean => {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 3) return false;
  if (min >= 4 && editDistance(a, b) <= (min >= 7 ? 2 : 1)) return true;
  const sa = skeleton(a);
  return sa.length >= 3 && sa === skeleton(b);
};

/**
 * Compare deux noms.
 *  - 'exact'  : mêmes mots (dans n'importe quel ordre) ;
 *  - 'close'  : au moins deux mots proches, ou un nom d'un seul mot proche ;
 *  - null     : pas de ressemblance.
 */
export const compareNames = (a: unknown, b: unknown): 'exact' | 'close' | null => {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return null;
  if (ta.join(' ') === tb.join(' ')) return 'exact';
  const used = new Set<number>();
  let matches = 0;
  for (const x of ta) {
    const j = tb.findIndex((y, k) => !used.has(k) && similarToken(x, y));
    if (j >= 0) {
      used.add(j);
      matches++;
    }
  }
  const shortest = Math.min(ta.length, tb.length);
  if (matches >= 2 || (shortest === 1 && matches === 1)) return 'close';
  return null;
};

/* --------------------------------------------------------- Champs d'un tableau */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * Extrait les e-mails d'une cellule (« a@x.fr / b@y.com »). Corrige les
 * fautes de frappe courantes : « gmail;com », « gmail,com ».
 */
export const extractEmails = (v: unknown): string[] =>
  String(v ?? '')
    .split(/[\s/|]+|;(?![a-z]{2,4}\b)/i)
    .map((s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/[;,](?=[a-z]{2,4}$)/, '.')
        .replace(/^[<("']+|[>)"'.,;]+$/g, '')
    )
    .filter((s) => EMAIL_RE.test(s));

/** Premier numéro de téléphone lisible (8 chiffres en Tunisie). */
export const extractPhone = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(Math.round(v));
  const first = String(v).split(/[/;,-]|\s{2,}/)[0] || '';
  const digits = first.replace(/\D+/g, '');
  return digits || String(v).replace(/\D+/g, '').slice(0, 8);
};

/** Tous les numéros d'une cellule, ramenés à leurs 8 derniers chiffres. */
export const extractPhones = (v: unknown): string[] => {
  if (v === null || v === undefined) return [];
  const raw = typeof v === 'number' ? String(Math.round(v)) : String(v);
  const out: string[] = [];
  for (const part of raw.split(/[/;,]|\s-\s|-(?=\d{8})|\s{2,}/)) {
    const d = part.replace(/\D+/g, '');
    if (d.length >= 8) out.push(d.slice(-8));
  }
  return [...new Set(out)];
};

/** Date de naissance → « AAAA-MM-JJ », ou '' si illisible. */
export const parseBirthDate = (v: unknown): string => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 1000 && v < 80000) {
    // Numéro de série Excel (jours depuis le 30/12/1899).
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{1,2})[/.\\-](\d{1,2})[/.\\-](\d{2,4})$/);
  if (m) {
    let y = Number(m[3]);
    if (m[3].length === 2) y += y > 30 ? 1900 : 2000;
    const mo = Number(m[2]);
    const d = Number(m[1]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : '';
};

const capitalize = (w: string) =>
  w
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());

/**
 * Sépare « NOM Prénom » en nom et prénom. Les mots écrits en MAJUSCULES sont
 * le nom de famille ; sans majuscules (« Haddouk asma »), le premier mot est
 * pris comme nom, comme dans les listes de l'association. L'administrateur
 * peut corriger avant la création.
 */
export const splitFullName = (full: string): { firstName: string; lastName: string } => {
  const words = full.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return { firstName: '', lastName: '' };
  if (words.length === 1) return { firstName: '', lastName: words[0].toUpperCase() };
  const isUpper = (w: string) => w.length > 1 && w === w.toUpperCase() && /\p{L}/u.test(w);
  const upper = words.filter(isUpper);
  if (upper.length > 0 && upper.length < words.length) {
    return {
      lastName: upper.join(' '),
      firstName: capitalize(words.filter((w) => !isUpper(w)).join(' ')),
    };
  }
  // « Ben Youssef Ghaith », « El Haj Rim » : la particule fait partie du nom.
  let n = 1;
  while (n < words.length - 1 && NAME_STOPWORDS.has(normText(words[n - 1]))) n++;
  return {
    lastName: words.slice(0, n).join(' ').toUpperCase(),
    firstName: capitalize(words.slice(n).join(' ')),
  };
};

/* -------------------------------------------------------- Lecture d'un onglet */

export type ImportColumn =
  | 'name'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'birthDate'
  | 'city'
  | 'address'
  | 'amount'
  | 'selected';

export const COLUMN_LABELS: Record<ImportColumn, string> = {
  name: 'Nom et prénom',
  firstName: 'Prénom',
  lastName: 'Nom',
  email: 'E-mail',
  phone: 'GSM',
  birthDate: 'Date de naissance',
  city: 'Ville',
  address: 'Adresse',
  amount: 'Montant',
  selected: 'À importer (case cochée)',
};

export const guessImportColumn = (header: unknown): ImportColumn | null => {
  const h = normText(header);
  if (!h) return null;
  if (/mail/.test(h)) return 'email';
  if (/^(a )?(importer|ajouter|valider)\b/.test(h)) return 'selected';
  if (/nom et prenom|nom prenom|prenom et nom|prenom nom|nom complet/.test(h)) return 'name';
  if (/prenom/.test(h)) return 'firstName';
  if (/naissance|ne le|date nais/.test(h)) return 'birthDate';
  if (/gsm|mobile|portable|tel|phone/.test(h)) return 'phone';
  if (/montant|cotisation|somme|\bdt\b|tnd/.test(h)) return 'amount';
  if (/ville|delegation|localite/.test(h)) return 'city';
  if (/adresse/.test(h)) return 'address';
  if (/^nom$|^name$|architecte|adherent|membre/.test(h)) return 'name';
  if (/^nom/.test(h)) return 'lastName';
  return null;
};

export interface SourceRow {
  source: string;
  line: number;
  fullName: string;
  firstName: string;
  lastName: string;
  emails: string[];
  rawEmail: string;
  phone: string;
  /** Tous les numéros connus (8 chiffres), pour le rapprochement. */
  phones: string[];
  birthDate: string;
  city: string;
  address: string;
  amount?: number;
  /** Ligne cochée dans une colonne « À importer » du fichier. */
  preselected: boolean;
}

export interface SheetReadResult {
  rows: SourceRow[];
  columns: Partial<Record<ImportColumn, string>>;
  error?: string;
}

const isChecked = (v: unknown): boolean =>
  v === true ||
  (typeof v === 'number' && v > 0) ||
  ['oui', 'o', 'x', 'ok', 'true', 'vrai', '1', 'yes'].includes(normText(v));

/** Lit un onglet : repère la ligne d'en-têtes puis chaque ligne de membre. */
export const readMemberSheet = (table: unknown[][], source: string): SheetReadResult => {
  let headerIdx = -1;
  let map: Partial<Record<ImportColumn, number>> = {};
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const m: Partial<Record<ImportColumn, number>> = {};
    (table[i] || []).forEach((cell, j) => {
      const k = guessImportColumn(cell);
      if (!k) return;
      // Une colonne GSM / mobile l'emporte sur une colonne « Téléphone » (fixe).
      const isMobile = k === 'phone' && /gsm|mobile|portable/.test(normText(cell));
      if (m[k] === undefined || isMobile) m[k] = j;
    });
    const hasName = m.name !== undefined || m.lastName !== undefined;
    if (hasName && Object.keys(m).length >= 1) {
      headerIdx = i;
      map = m;
      break;
    }
  }
  if (headerIdx < 0) {
    return {
      rows: [],
      columns: {},
      error: `« ${source} » : pas de colonne « Nom et prénom » (ou « Nom ») dans les premières lignes.`,
    };
  }
  const columns: Partial<Record<ImportColumn, string>> = {};
  (Object.keys(map) as ImportColumn[]).forEach((k) => {
    columns[k] = String(table[headerIdx][map[k]!] ?? '').trim();
  });

  const cell = (r: unknown[], k: ImportColumn) => (map[k] !== undefined ? r[map[k]!] : undefined);
  const rows: SourceRow[] = [];
  table.slice(headerIdx + 1).forEach((r, i) => {
    if (!r) return;
    // Colonne « À importer » : seules les lignes cochées sont reprises.
    const sel = cell(r, 'selected');
    if (map.selected !== undefined && !isChecked(sel)) return;
    let fullName = String(cell(r, 'name') ?? '').trim();
    let firstName = String(cell(r, 'firstName') ?? '').trim();
    let lastName = String(cell(r, 'lastName') ?? '').trim();
    if (!fullName) fullName = `${lastName} ${firstName}`.trim();
    if (!fullName || nameTokens(fullName).length === 0) return;
    // Ligne d'en-tête répétée plus bas dans l'onglet.
    if (guessImportColumn(fullName) === 'name') return;
    if (!firstName && !lastName) ({ firstName, lastName } = splitFullName(fullName));
    const rawAmount = cell(r, 'amount');
    const amountNum =
      typeof rawAmount === 'number'
        ? rawAmount
        : Number(
            String(rawAmount ?? '')
              .replace(/[^\d.,]/g, '')
              .replace(',', '.')
          );
    rows.push({
      source,
      line: headerIdx + i + 2,
      fullName: fullName.replace(/\s+/g, ' '),
      firstName,
      lastName,
      emails: extractEmails(cell(r, 'email')),
      rawEmail: String(cell(r, 'email') ?? '').trim(),
      phone: extractPhone(cell(r, 'phone')),
      phones: extractPhones(cell(r, 'phone')),
      birthDate: parseBirthDate(cell(r, 'birthDate')),
      city: String(cell(r, 'city') ?? '').trim(),
      address: String(cell(r, 'address') ?? '').trim(),
      amount: Number.isFinite(amountNum) && amountNum > 0 ? amountNum : undefined,
      preselected: map.selected !== undefined,
    });
  });
  return { rows, columns };
};

/* ------------------------------------------------- Fusion et rapprochement */

/** Une personne des fichiers, après fusion des lignes qui la désignent. */
export interface Candidate {
  key: string;
  fullName: string;
  firstName: string;
  lastName: string;
  emails: string[];
  rawEmail: string;
  phone: string;
  /** Tous les numéros connus (8 chiffres), pour le rapprochement. */
  phones: string[];
  birthDate: string;
  city: string;
  address: string;
  amount?: number;
  preselected: boolean;
  sources: string[];
  /** Compte du site correspondant, s'il y en a un. */
  member: any | null;
  match: 'email' | 'name' | 'phone' | 'close' | null;
}

const fill = (a: string, b: string) => a || b;

/**
 * Regroupe les lignes de tous les onglets : deux lignes qui partagent un
 * e-mail, ou dont les noms sont identiques ou très proches, désignent la
 * même personne. Les champs manquants sont complétés d'une ligne à l'autre.
 */
export const mergeSourceRows = (rows: SourceRow[]): Omit<Candidate, 'member' | 'match'>[] => {
  const out: Omit<Candidate, 'member' | 'match'>[] = [];
  for (const r of rows) {
    const label = `${r.source} (l. ${r.line})`;
    const same = out.find(
      (c) =>
        r.emails.some((e) => c.emails.includes(e)) ||
        compareNames(c.fullName, r.fullName) === 'exact' ||
        (compareNames(c.fullName, r.fullName) === 'close' && !(r.emails.length && c.emails.length))
    );
    if (!same) {
      out.push({
        key: `${r.source}#${r.line}`,
        fullName: r.fullName,
        firstName: r.firstName,
        lastName: r.lastName,
        emails: [...r.emails],
        rawEmail: r.rawEmail,
        phone: r.phone,
        phones: [...r.phones],
        birthDate: r.birthDate,
        city: r.city,
        address: r.address,
        amount: r.amount,
        preselected: r.preselected,
        sources: [label],
      });
      continue;
    }
    for (const e of r.emails) if (!same.emails.includes(e)) same.emails.push(e);
    same.rawEmail = fill(same.rawEmail, r.rawEmail);
    same.phone = fill(same.phone, r.phone);
    for (const t of r.phones) if (!same.phones.includes(t)) same.phones.push(t);
    same.birthDate = fill(same.birthDate, r.birthDate);
    same.city = fill(same.city, r.city);
    same.address = fill(same.address, r.address);
    if (same.amount === undefined) same.amount = r.amount;
    same.preselected = same.preselected || r.preselected;
    // Garde la graphie « NOM Prénom » quand elle existe.
    if (!/\p{Lu}{2,}/u.test(same.fullName) && /\p{Lu}{2,}/u.test(r.fullName)) {
      same.fullName = r.fullName;
      same.firstName = r.firstName;
      same.lastName = r.lastName;
    }
    same.sources.push(label);
  }
  return out;
};

const memberNames = (m: any): string[] =>
  [m.displayName, `${m.lastName || ''} ${m.firstName || ''}`].filter(
    (s) => typeof s === 'string' && s.trim()
  );

/** Rapproche chaque personne des fichiers d'un compte du site. */
export const matchCandidates = (
  people: Omit<Candidate, 'member' | 'match'>[],
  members: any[]
): Candidate[] => {
  const byEmail = new Map<string, any>();
  for (const m of members) {
    if (m.email) byEmail.set(String(m.email).toLowerCase().trim(), m);
  }
  return people.map((p) => {
    for (const e of p.emails) {
      const m = byEmail.get(e);
      if (m) return { ...p, member: m, match: 'email' as const };
    }
    let close: any = null;
    let byPhone: any = null;
    for (const m of members) {
      // Même GSM et au moins un mot du nom en commun (« Karim » / « Abdelkérim »
      // BEN HELAL) : c'est la même personne. Un numéro seul ne suffit pas
      // (ligne de bureau partagée).
      if (!byPhone && p.phones.length) {
        const mp = extractPhones(m.mobile ?? m.phone ?? m.gsm);
        if (
          mp.some((x) => p.phones.includes(x)) &&
          memberNames(m).some((n) =>
            nameTokens(n).some((a) => nameTokens(p.fullName).some((b) => similarToken(a, b)))
          )
        )
          byPhone = m;
      }
      for (const n of memberNames(m)) {
        const c = compareNames(p.fullName, n);
        if (c === 'exact') return { ...p, member: m, match: 'name' as const };
        if (c === 'close' && !close) close = m;
      }
    }
    if (byPhone) return { ...p, member: byPhone, match: 'phone' as const };
    return close
      ? { ...p, member: close, match: 'close' as const }
      : { ...p, member: null, match: null };
  });
};

/** Comptes du site qui ne correspondent à personne dans les fichiers. */
export const membersMissingFromFiles = (candidates: Candidate[], members: any[]): any[] => {
  const seen = new Set(candidates.filter((c) => c.member).map((c) => c.member.uid));
  return members.filter((m) => !seen.has(m.uid));
};

/* ------------------------------------------ Compléter les fiches existantes */

/** GSM tunisien (commence par 2, 4, 5 ou 9) : les fixes (7x, 3x) sont écartés. */
export const isMobileNumber = (v: string): boolean => /^[2459]\d{7}$/.test(v);

/** Adresse et ville réunies, sans répéter la ville déjà écrite dans l'adresse. */
export const joinAddress = (address: string, city: string): string => {
  const a = address.trim();
  const c = city.trim();
  if (!a) return c;
  if (!c || normText(a).includes(normText(c))) return a;
  return `${a}, ${c}`;
};

export interface ProfileCompletion {
  mobile?: string;
  address?: string;
  birthDate?: string;
}

/**
 * Champs vides de la fiche du site que le fichier permet de remplir. Une
 * valeur déjà saisie sur le site n'est jamais remplacée.
 */
export const profileCompletion = (c: Candidate): ProfileCompletion => {
  const m = c.member;
  if (!m) return {};
  const empty = (v: unknown) => !String(v ?? '').trim();
  const out: ProfileCompletion = {};
  if (empty(m.mobile) && empty(m.phone)) {
    const gsm = c.phones.find(isMobileNumber);
    if (gsm) out.mobile = gsm;
  }
  if (empty(m.address)) {
    const address = joinAddress(c.address, c.city);
    if (address) out.address = address;
  }
  if (empty(m.birthDate) && c.birthDate) out.birthDate = c.birthDate;
  return out;
};
