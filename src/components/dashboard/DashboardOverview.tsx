/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Vue d'ensemble » de l'espace adhérents : annonces internes,
// cotisation, avis par commune, publicités partenaires et cartes
// d'administration. Extrait de MemberSpace.tsx ; toutes les données sont
// chargées par la page parente, et les liens appellent ses fonctions de
// navigation.

import { ClipboardList } from 'lucide-react';
import { AdCarousel } from '../ads/AdSpace';
import { NewsPostCard } from '../NewsPostCard';
import { colorForTown } from '../../lib/memberConfig';

/**
 * Compact stat block (label + colored count) used inside dashboard cards
 * such as the UNESCO requests management card.
 */
const DASH_STAT_TONES: Record<string, string> = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  slate: 'bg-slate-50 text-slate-700 border-slate-200',
};
const DashStat = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: keyof typeof DASH_STAT_TONES;
}) => (
  <div
    className={`px-3 py-2 border rounded text-center min-w-[88px] ${DASH_STAT_TONES[tone] ?? DASH_STAT_TONES.slate}`}
  >
    <div className="text-2xl font-black tabular-nums leading-none">{value}</div>
    <div className="text-[9px] font-black uppercase tracking-[2px] mt-1">{label}</div>
  </div>
);

interface DashboardOverviewProps {
  newsItems: any[];
  commissionPVs: any[];
  commissionColors: Record<string, string>;
  liveAds: Parameters<typeof AdCarousel>[0]['ads'];
  can: (key: string) => boolean;
  unescoPendingReview: number;
  unescoStatusCounts: Record<string, number>;
  setActiveTab: (tab: string) => void;
  setSelectedCommune: (commune: string | null) => void;
  setSelectedNews: (item: any) => void;
}

export const DashboardOverview = ({
  newsItems,
  commissionPVs,
  commissionColors,
  liveAds,
  can,
  unescoPendingReview,
  unescoStatusCounts,
  setActiveTab,
  setSelectedCommune,
  setSelectedNews,
}: DashboardOverviewProps) => (
  <>
      {/* Bento Grid Info */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        <div className="md:col-span-2 border border-aaj-border p-10 bg-slate-50/50 rounded flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black flex items-center gap-4 flex-1">
                Annonces Internes <span className="h-px flex-1 bg-aaj-border"></span>
              </h3>
              <button
                onClick={() => setActiveTab('news-history')}
                className="text-[10px] font-black uppercase tracking-widest text-aaj-royal ml-4 hover:underline"
              >
                Voir Historique
              </button>
            </div>
            <div className="space-y-4">
              {newsItems.slice(0, 2).map((item, idx) => (
                <NewsPostCard
                  key={item.id || idx}
                  item={item}
                  compact
                  onClick={() => setSelectedNews(item)}
                />
              ))}
              {newsItems.length === 0 && (
                <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest italic py-4">
                  Aucune annonce publiée
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="border border-aaj-border p-10 flex flex-col text-center justify-center bg-white rounded">
            <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-4">
              Cotisation
            </span>
            <div className="text-4xl font-black text-aaj-dark mb-2">2026</div>
            <div className="inline-block px-3 py-1 bg-green-50 text-green-600 text-[10px] font-black uppercase tracking-[2px] rounded border border-green-100 mx-auto">
              À jour
            </div>
            <p className="text-[10px] text-aaj-gray mt-6 font-bold uppercase tracking-widest leading-relaxed">
              Prochain renouvellement : <br /> Janvier 2027
            </p>
          </div>
        </div>
      </div>

      {/* Espace publicitaire : offres & nouveaux produits des partenaires */}
      <AdCarousel
        ads={liveAds}
        onSeeAll={can('partners_view') ? () => setActiveTab('member-partners') : undefined}
      />

      {/* Quick Access Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
        {['Houmt Souk', 'Midoun', 'Ajim'].map((town) => {
          const townPVs = commissionPVs.filter((pv) => pv.town === town);
          const latestPV = townPVs[0];
          const totalAvis = townPVs.reduce(
            (acc, curr) => acc + (parseInt(curr.count) || 0),
            0
          );
          const townColor = colorForTown(town, commissionColors);
          const formattedDate = latestPV?.date
            ? new Date(latestPV.date).toLocaleDateString('fr-FR', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              })
            : null;

          return (
            <div
              key={town}
              onClick={() => {
                setSelectedCommune(town);
                setActiveTab('commissions');
              }}
              className="border border-aaj-border rounded bg-white group hover:border-aaj-royal transition-all cursor-pointer overflow-hidden"
            >
              <div
                className="h-1.5"
                style={{ backgroundColor: townColor }}
                aria-hidden="true"
              />
              <div className="p-6">
                <span
                  className="text-[9px] font-black uppercase tracking-widest mb-2 block"
                  style={{ color: townColor }}
                >
                  {town}
                </span>
                <div className="flex justify-between items-end">
                  <div>
                    <p className="text-2xl font-black uppercase tracking-tighter">
                      {totalAvis} Avis
                    </p>
                    {latestPV ? (
                      <p className="text-[10px] font-bold text-aaj-gray uppercase mt-1">
                        Dernière : {formattedDate}
                        {latestPV.type ? ` · ${latestPV.type}` : ''}
                      </p>
                    ) : (
                      <p className="text-[10px] font-bold text-aaj-gray uppercase mt-1 italic">
                        Aucun avis
                      </p>
                    )}
                  </div>
                  <div
                    className={`text-[9px] font-black px-2 py-1 uppercase rounded bg-green-50 text-green-600 group-hover:bg-aaj-royal group-hover:text-white transition-all`}
                  >
                    Consulter
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Carte Administration : gestion des demandes UNESCO.
          Visible uniquement pour les rôles ayant accès à
          l'onglet "Demandes UNESCO" (Agent d'administration
          ou Administrateur). Click → ouvre l'onglet de gestion. */}
      {(can('unesco_requests_manage') || can('unesco_permits_review')) && (
        <div>
          <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black flex items-center gap-4 mb-6">
            Administration <span className="h-px flex-1 bg-aaj-border"></span>
          </h3>
          <button
            type="button"
            onClick={() => setActiveTab('admin-unesco-requests')}
            aria-label="Ouvrir la gestion des demandes UNESCO"
            className="w-full text-left border border-aaj-border rounded bg-white group hover:border-aaj-royal transition-all overflow-hidden"
          >
            <div className="h-1.5 bg-aaj-royal" aria-hidden="true" />
            <div className="p-6 flex flex-col md:flex-row md:items-center gap-6 md:gap-10">
              <div className="flex items-center gap-4 md:flex-1">
                <div className="w-12 h-12 rounded bg-blue-50 border border-blue-100 flex items-center justify-center text-aaj-royal group-hover:bg-aaj-royal group-hover:text-white transition-colors shrink-0">
                  <ClipboardList size={20} />
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-black uppercase tracking-widest text-aaj-royal block">
                    Djerba UNESCO
                  </span>
                  <p className="text-lg font-black uppercase tracking-tight">
                    Gestion des demandes
                  </p>
                  <p className="text-[10px] font-bold text-aaj-gray uppercase tracking-wide mt-0.5">
                    Consultation, instruction, décision
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-4 md:gap-6 flex-wrap">
                <DashStat
                  label="En attente"
                  value={unescoPendingReview}
                  tone="indigo"
                />
                <DashStat
                  label="Favorables"
                  value={unescoStatusCounts.approved || 0}
                  tone="emerald"
                />
                <DashStat
                  label="Défavorables"
                  value={unescoStatusCounts.rejected || 0}
                  tone="red"
                />
              </div>
              <div className="text-[10px] font-black uppercase tracking-[2px] px-4 py-2 rounded bg-blue-50 text-aaj-royal group-hover:bg-aaj-royal group-hover:text-white transition-all md:ml-auto">
                Gérer →
              </div>
            </div>
          </button>
        </div>
      )}
  </>
);
