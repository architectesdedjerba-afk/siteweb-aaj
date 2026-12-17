/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Écran d'accueil personnalisable de l'espace adhérent.
 *
 * L'accueil est une grille de widgets. Chaque adhérent choisit lesquels
 * afficher, leur ordre et leur largeur, ainsi que ses raccourcis
 * (users.dashboardLayout). À défaut, on prend la disposition fixée par
 * l'administration (config/dashboardDefaults), sinon celle du code.
 */

import { doc, getDoc, serverTimestamp, setDoc, db } from './firebase';
import { INP_REQUESTS_PERMISSIONS } from './permissions';

export type WidgetSize = 'full' | 'large' | 'half' | 'third';

export interface WidgetPlacement {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
}

export interface DashboardLayout {
  v: 1;
  widgets: WidgetPlacement[];
  /** Onglets proposés dans le widget « Accès rapides ». */
  quickLinks: string[];
}

export type WidgetId =
  | 'actions'
  | 'news'
  | 'membership'
  | 'commissions'
  | 'quickLinks'
  | 'agenda'
  | 'calls'
  | 'jobs'
  | 'ads'
  | 'unescoAdmin';

export interface WidgetDefinition {
  id: WidgetId;
  label: string;
  description: string;
  sizes: WidgetSize[];
  /** Le widget n'est proposé que si cette fonction renvoie vrai. */
  available?: (can: (key: string) => boolean) => boolean;
}

export const WIDGET_SIZE_LABELS: Record<WidgetSize, string> = {
  third: '1/3',
  half: '1/2',
  large: '2/3',
  full: 'Pleine largeur',
};

/** Classes de grille (12 colonnes à partir de lg, 2 colonnes en md). */
export const WIDGET_SIZE_CLASS: Record<WidgetSize, string> = {
  full: 'md:col-span-2 lg:col-span-12',
  large: 'md:col-span-2 lg:col-span-8',
  half: 'md:col-span-1 lg:col-span-6',
  third: 'md:col-span-1 lg:col-span-4',
};

/** Mêmes largeurs, en grille 12 colonnes fixe (aperçu, indépendant de l'écran). */
export const WIDGET_SIZE_CLASS_DESKTOP: Record<WidgetSize, string> = {
  full: 'col-span-12',
  large: 'col-span-8',
  half: 'col-span-6',
  third: 'col-span-4',
};

const ALL_SIZES: WidgetSize[] = ['third', 'half', 'large', 'full'];

export const WIDGET_CATALOG: WidgetDefinition[] = [
  {
    id: 'actions',
    label: 'À traiter',
    description: 'Ce qui attend une action de votre part : demandes, validations, échéances.',
    sizes: ['large', 'full'],
  },
  {
    id: 'news',
    label: 'Annonces internes',
    description: "Les dernières annonces de l'association.",
    sizes: ALL_SIZES,
    available: (can) => can('dashboard_view'),
  },
  {
    id: 'membership',
    label: 'Mon adhésion',
    description: 'Statut de cotisation et matricule.',
    sizes: ['third', 'half'],
  },
  {
    id: 'commissions',
    label: 'Avis des commissions',
    description: 'Nombre d’avis et dernière séance par commune.',
    sizes: ['half', 'large', 'full'],
    available: (can) => can('commissions_view'),
  },
  {
    id: 'quickLinks',
    label: 'Accès rapides',
    description: 'Vos raccourcis vers les rubriques les plus utilisées.',
    sizes: ALL_SIZES,
  },
  {
    id: 'agenda',
    label: 'Agenda',
    description: "Calendrier des évènements, clôtures d'appels et séances des commissions.",
    sizes: ['third', 'half', 'large'],
  },
  {
    id: 'calls',
    label: 'Appels à candidatures',
    description: 'Les appels ouverts et leur date limite.',
    sizes: ALL_SIZES,
    available: (can) => can('calls_view'),
  },
  {
    id: 'jobs',
    label: 'Emplois & stages',
    description: 'Les dernières annonces publiées.',
    sizes: ALL_SIZES,
    available: (can) => can('jobs_view'),
  },
  {
    id: 'ads',
    label: 'Offres partenaires',
    description: 'Les offres et nouveautés de nos partenaires.',
    sizes: ['large', 'full'],
  },
  {
    id: 'unescoAdmin',
    label: 'Gestion des demandes UNESCO',
    description: 'Demandes en attente, favorables et défavorables (gestionnaires).',
    sizes: ['half', 'large', 'full'],
    available: (can) => INP_REQUESTS_PERMISSIONS.some((k) => can(k)),
  },
];

export const DEFAULT_QUICK_LINKS = ['annuaire', 'bibliotheque', 'jobs', 'settings'];

export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayout = {
  v: 1,
  widgets: [
    { id: 'actions', visible: true, size: 'full' },
    { id: 'news', visible: true, size: 'large' },
    { id: 'agenda', visible: true, size: 'third' },
    { id: 'commissions', visible: true, size: 'large' },
    { id: 'membership', visible: true, size: 'third' },
    { id: 'calls', visible: true, size: 'third' },
    { id: 'jobs', visible: true, size: 'third' },
    { id: 'quickLinks', visible: true, size: 'third' },
    { id: 'ads', visible: true, size: 'full' },
    { id: 'unescoAdmin', visible: true, size: 'full' },
  ],
  quickLinks: DEFAULT_QUICK_LINKS,
};

const CATALOG_BY_ID = new Map(WIDGET_CATALOG.map((w) => [w.id, w]));

/**
 * Remet une disposition (venue de la base, donc potentiellement ancienne ou
 * abîmée) en forme : widgets inconnus retirés, doublons ignorés, tailles
 * invalides corrigées, nouveaux widgets ajoutés à la fin.
 */
export function normalizeLayout(
  raw: unknown,
  fallback: DashboardLayout = DEFAULT_DASHBOARD_LAYOUT
): DashboardLayout {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<DashboardLayout>;
  const seen = new Set<string>();
  const widgets: WidgetPlacement[] = [];
  const fallbackById = new Map(fallback.widgets.map((w) => [w.id, w]));
  for (const w of Array.isArray(src.widgets) ? src.widgets : []) {
    const def = w && CATALOG_BY_ID.get(w.id as WidgetId);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    const fb = fallbackById.get(def.id);
    const size = def.sizes.includes(w.size as WidgetSize)
      ? (w.size as WidgetSize)
      : fb?.size && def.sizes.includes(fb.size)
        ? fb.size
        : def.sizes[def.sizes.length - 1];
    widgets.push({ id: def.id, visible: w.visible !== false, size });
  }
  for (const w of fallback.widgets) {
    if (!seen.has(w.id) && CATALOG_BY_ID.has(w.id)) {
      seen.add(w.id);
      widgets.push({ ...w });
    }
  }
  for (const def of WIDGET_CATALOG) {
    if (!seen.has(def.id)) {
      widgets.push({ id: def.id, visible: true, size: def.sizes[def.sizes.length - 1] });
    }
  }
  const quickLinks = Array.isArray(src.quickLinks)
    ? src.quickLinks.filter((x): x is string => typeof x === 'string').slice(0, 12)
    : [...fallback.quickLinks];
  return { v: 1, widgets, quickLinks };
}

export const DASHBOARD_DEFAULTS_DOC_PATH = { col: 'config', id: 'dashboardDefaults' } as const;

/** Disposition par défaut fixée par l'administration (ou celle du code). */
export async function loadDashboardDefaults(): Promise<DashboardLayout> {
  try {
    const snap = await getDoc(
      doc(db, DASHBOARD_DEFAULTS_DOC_PATH.col, DASHBOARD_DEFAULTS_DOC_PATH.id)
    );
    if (snap.exists()) {
      const data = snap.data() as { layout?: unknown };
      if (data.layout) return normalizeLayout(data.layout);
    }
  } catch (err) {
    console.warn('loadDashboardDefaults fallback to built-in layout:', err);
  }
  return normalizeLayout(DEFAULT_DASHBOARD_LAYOUT);
}

export async function saveDashboardDefaults(layout: DashboardLayout): Promise<void> {
  await setDoc(
    doc(db, DASHBOARD_DEFAULTS_DOC_PATH.col, DASHBOARD_DEFAULTS_DOC_PATH.id),
    { layout: normalizeLayout(layout), updatedAt: serverTimestamp() },
    { merge: true }
  );
}
