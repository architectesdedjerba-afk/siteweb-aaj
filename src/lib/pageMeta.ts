/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Titre et description de chaque page publique (onglet du navigateur,
// résultats Google, partage sur les réseaux sociaux). Appliqués à chaque
// changement de page par `usePageMeta` (App.tsx).

import { useEffect } from 'react';

const SITE = 'AAJ — Association des Architectes de Jerba';
const DEFAULT_DESCRIPTION =
  "Site officiel de l'Association des Architectes de Jerba (AAJ). Actualités, événements, partenaires et espace adhérents dédié à la promotion de l'excellence architecturale à Djerba.";

interface PageMeta {
  title: string;
  description: string;
  /** Pages privées ou utilitaires : à ne pas indexer. */
  noindex?: boolean;
}

export const PAGE_META: Record<string, PageMeta> = {
  '/': { title: SITE, description: DEFAULT_DESCRIPTION },
  '/aaj': {
    title: "L'association — AAJ",
    description:
      "Présentation de l'Association des Architectes de Jerba : missions, comité directeur et local de l'association.",
  },
  '/evennements': {
    title: 'Actualités & événements — AAJ',
    description: "Actualités, conférences, formations et événements de l'Association des Architectes de Jerba.",
  },
  '/partenaires': {
    title: 'Partenaires — AAJ',
    description: "Les entreprises et institutions partenaires de l'Association des Architectes de Jerba.",
  },
  '/emplois': {
    title: 'Emplois & stages — AAJ',
    description: "Offres d'emploi et de stage en architecture à Djerba, publiées par l'AAJ et ses membres.",
  },
  '/demander-adhesion': {
    title: 'Devenir adhérent — AAJ',
    description: "Demande d'adhésion à l'Association des Architectes de Jerba.",
  },
  '/devenir-partenaire': {
    title: 'Devenir partenaire — AAJ',
    description: "Proposer un partenariat à l'Association des Architectes de Jerba.",
  },
  '/inscription-evenement': {
    title: 'Inscription à un événement — AAJ',
    description: "Inscription aux événements de l'Association des Architectes de Jerba.",
  },
  '/mentions-legales': {
    title: 'Mentions légales — AAJ',
    description: "Mentions légales du site de l'Association des Architectes de Jerba.",
  },
  '/application': {
    title: "Application mobile — AAJ",
    description: "Installer l'application de l'espace adhérents de l'Association des Architectes de Jerba.",
  },
  '/espace-adherents': { title: 'Espace adhérents — AAJ', description: DEFAULT_DESCRIPTION, noindex: true },
  '/reset-password': { title: 'Nouveau mot de passe — AAJ', description: DEFAULT_DESCRIPTION, noindex: true },
  '/connexion-carte': { title: 'Connexion par carte — AAJ', description: DEFAULT_DESCRIPTION, noindex: true },
};

const NOT_FOUND: PageMeta = { title: 'Page introuvable — AAJ', description: DEFAULT_DESCRIPTION, noindex: true };

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function usePageMeta(pathname: string) {
  useEffect(() => {
    const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
    const meta = PAGE_META[path] ?? NOT_FOUND;
    document.title = meta.title;
    setMeta('name', 'description', meta.description);
    setMeta('property', 'og:title', meta.title);
    setMeta('property', 'og:description', meta.description);
    setMeta('property', 'og:url', `https://aaj-web.com${path}`);
    setMeta('name', 'twitter:title', meta.title);
    setMeta('name', 'twitter:description', meta.description);
    setMeta('name', 'robots', meta.noindex ? 'noindex, nofollow' : 'index, follow');
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `https://aaj-web.com${path}`;
  }, [pathname]);
}
