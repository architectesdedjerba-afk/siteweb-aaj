// Anciens comités directeurs de l'AAJ, reconstitués à partir des
// publications de la page Facebook de l'association (annonces des résultats
// d'élection) et de l'avis de constitution paru au JORT (19 août 2010).
// Utilisés par le bouton « Importer les anciens comités » de l'onglet
// « Comité directeur » : seuls les mandats absents de l'historique sont ajoutés.

import type { ComiteMandate, ComitePast, PageComiteContent } from './pageContent';

const P = 'Président(e)';
const VP = 'Vice-président(e)';
const SG = 'Secrétaire général(e)';
const SGA = 'Secrétaire général(e) adjoint(e)';
const T = 'Trésorier(ère)';
const TA = 'Trésorier(ère) adjoint(e)';
const COM = 'Membre chargé(e) de la communication';
const M = 'Membre';

const m = (role: string, name: string) => ({ role, name });

/** Du plus récent au plus ancien (le comité 2025-2027 est le comité actuel). */
export const COMITE_ARCHIVE: ComitePast[] = [
  {
    // Élu (par consensus, 7 candidatures pour 7 sièges) le 22 octobre 2023.
    mandate: '2023-2025',
    members: [
      m(P, 'Nizar Akkari'),
      m(VP, 'Khaled Dridi'),
      m(SG, 'Yassine Mestiri'),
      m(SGA, 'Safa Kadhi'),
      m(T, 'Ayoub Houari'),
      m(TA, 'Wael Barraj'),
      m(COM, 'Sabrine Ourir'),
    ],
  },
  {
    // Élu le 16 octobre 2021 (AG reportée à cause du Covid).
    mandate: '2021-2023',
    members: [
      m(P, 'Ltaief Ben Dermech'),
      m(VP, 'Abdelaziz Ben Hamouda'),
      m(SG, 'Kamel Mezdari'),
      m(SGA, 'Rim Jebali'),
      m(T, 'Farid Satouri'),
      m(TA, 'Sami Jedoui'),
      m(M, 'Marwa Ben Aziz'),
    ],
  },
  {
    // Élu le 22 juin 2019.
    mandate: '2019-2021',
    members: [
      m(P, 'Khaled Dridi'),
      m(VP, 'Abdelkarim Ben Helal'),
      m(SG, 'Manel Cherki Bassi'),
      m(SGA, 'Haithem Ben Ramdhane'),
      m(T, 'Haithem Hamrouni'),
      m(TA, 'Mongi Labadi'),
      m(COM, 'Haithem Ben Yakhlef'),
    ],
  },
  {
    // Élu le 20 mai 2017.
    mandate: '2017-2019',
    members: [
      m(P, 'Rached Ben Jemaa'),
      m(VP, 'Anis Ben Damech'),
      m(SG, 'Houcine Daghfas'),
      m(SGA, 'Maroua Ben Azayez'),
      m(T, 'Walid Berkaoui'),
      m(TA, 'Kilani Jdaa'),
      m(COM, 'Chamsseddine Mkachar'),
    ],
  },
  {
    // Élu le 17 avril 2015.
    mandate: '2015-2017',
    members: [
      m(P, 'Abdelkarim Ben Helal'),
      m(VP, 'Houcine Beltaief'),
      m(SG, 'Ltaief Ben Dermech'),
      m(SGA, 'Hajer Chaabane Jrad'),
      m(T, 'Rached Ben Jemaa'),
      m(TA, 'Haythem Hamrouni'),
      m(COM, 'Haythem Ben Yakhlef'),
    ],
  },
  {
    // Élu le 9 avril 2013.
    mandate: '2013-2015',
    members: [
      m(P, 'Abdelaziz Ben Hamouda'),
      m(VP, 'Faouzi Bousoffara'),
      m(SG, 'Ltaief Ben Dermech'),
      m(SGA, 'Hajer Chaabane Jrad'),
      m(T, 'Kilani Jdaa'),
      m(TA, 'Khaled Dridi'),
      m(COM, 'Haythem Ben Yakhlef'),
    ],
  },
  {
    // Bureau fondateur (AG constitutive du 15 janvier 2009, JORT du 19 août 2010).
    mandate: '2010-2013',
    members: [
      m(P, 'Salah Younsi'),
      m(SG, 'Kamel Mezdari'),
      m(T, 'Houcine Daghfas'),
    ],
  },
];

const MANDATE_YEARS: Record<string, string[]> = {
  '2023-2025': ['2023', '2024', '2025'],
  '2021-2023': ['2021', '2022', '2023'],
  '2019-2021': ['2019', '2020', '2021'],
  '2017-2019': ['2017', '2018', '2019'],
  '2015-2017': ['2015', '2016', '2017'],
  '2013-2015': ['2013', '2014', '2015'],
  '2010-2013': ['2010', '2011', '2012', '2013'],
};

const norm = (s: string) => s.replace(/\s+/g, '').replace(/[–—]/g, '-');

/**
 * Ajoute à `content` les mandats et anciens comités de l'archive qui n'y
 * figurent pas encore (comparaison sur le libellé du mandat). L'historique
 * est ensuite trié du plus récent au plus ancien. Retourne aussi le nombre
 * de comités ajoutés.
 */
export function mergeComiteArchive(content: PageComiteContent): { content: PageComiteContent; added: number } {
  const known = new Set([content.mandate, ...content.history.map((h) => h.mandate)].map(norm));
  const toAdd = COMITE_ARCHIVE.filter((h) => !known.has(norm(h.mandate)));

  const knownMandates = new Set(content.mandates.map((md) => norm(md.label)));
  const newMandates: ComiteMandate[] = COMITE_ARCHIVE.filter((h) => !knownMandates.has(norm(h.mandate))).map((h) => ({
    label: h.mandate,
    years: MANDATE_YEARS[h.mandate] ?? [],
  }));

  const firstYear = (label: string) => Number(label.match(/\b(19|20)\d{2}\b/)?.[0] ?? 0);
  const history = [...content.history, ...toAdd.map((h) => ({ ...h, members: h.members.map((x) => ({ ...x })) }))].sort(
    (a, b) => firstYear(b.mandate) - firstYear(a.mandate),
  );
  const mandates = [...content.mandates, ...newMandates].sort((a, b) => firstYear(b.label) - firstYear(a.label));

  return { content: { ...content, history, mandates }, added: toAdd.length };
}
