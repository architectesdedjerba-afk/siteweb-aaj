/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Accueil » de l'espace adhérents : une grille de widgets dont
// l'adhérent choisit l'ordre, la visibilité et la largeur (Mon profil ›
// Mon écran d'accueil, ou bouton « Personnaliser »). Toutes les données
// sont chargées par la page parente ; les liens appellent ses fonctions de
// navigation.

import type { ReactNode } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Megaphone,
  Newspaper,
  SlidersHorizontal,
  Building2,
  CalendarDays,
  Zap,
} from 'lucide-react';
import { AdCarousel } from '../ads/AdSpace';
import { NewsPostCard } from '../NewsPostCard';
import { colorForTown } from '../../lib/memberConfig';
import { DeadlineBadge, isCallAcceptingApplications } from '../calls/callsShared';
import {
  WIDGET_CATALOG,
  WIDGET_SIZE_CLASS,
  WIDGET_SIZE_CLASS_DESKTOP,
  type DashboardLayout,
  type WidgetId,
  type WidgetPlacement,
} from '../../lib/dashboardLayout';
import type { NavItem } from '../memberspace/memberNav';
import { AgendaWidget, toAgendaDate, type AgendaItem } from './AgendaWidget';

export interface DashboardAction {
  id: string;
  label: string;
  detail: string;
  tone: 'info' | 'warn' | 'danger';
  tab: string;
  count?: number;
}

export interface MembershipSummary {
  statusLabel: string;
  tone: 'ok' | 'warn' | 'bad' | 'neutral';
  roleLabel: string;
  matricule?: string | null;
  year: number;
}

interface DashboardOverviewProps {
  layout: DashboardLayout;
  firstName: string;
  can: (key: string) => boolean;
  actions: DashboardAction[];
  membership: MembershipSummary;
  newsItems: any[];
  commissionPVs: any[];
  commissionColors: Record<string, string>;
  liveAds: Parameters<typeof AdCarousel>[0]['ads'];
  callItems: any[];
  jobItems: any[];
  quickLinkItems: NavItem[];
  unescoPendingReview: number;
  unescoStatusCounts: Record<string, number>;
  setActiveTab: (tab: string) => void;
  setSelectedCommune: (commune: string | null) => void;
  setSelectedNews: (item: any) => void;
  onCustomize: () => void;
  /**
   * Mode aperçu (réglages) : grille 12 colonnes fixe, pas de bouton
   * « Personnaliser », et un bloc fantôme pour les widgets sans contenu.
   */
  preview?: boolean;
  /** Widget mis en évidence dans l'aperçu (survolé ou modifié). */
  highlightId?: WidgetId | null;
  /**
   * Aperçu modifiable : enveloppe chaque widget (contenu déjà inerte) avec
   * les commandes d'édition fournies par le panneau de réglage.
   */
  decorateWidget?: (w: WidgetPlacement, node: ReactNode) => ReactNode;
}

const WidgetCard = ({
  title,
  icon,
  action,
  children,
  className = '',
}: {
  title: string;
  icon?: ReactNode;
  action?: { label: string; onClick: () => void };
  children: ReactNode;
  className?: string;
}) => (
  <section
    className={`h-full bg-white border border-aaj-border rounded-xl p-5 sm:p-6 flex flex-col ${className}`}
  >
    <div className="flex items-center justify-between gap-3 mb-4">
      <h2 className="text-[16px] font-bold tracking-tight text-aaj-dark flex items-center gap-2">
        {icon && <span className="text-aaj-royal">{icon}</span>}
        {title}
      </h2>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="text-[13px] font-semibold text-aaj-royal hover:text-aaj-dark inline-flex items-center gap-1 shrink-0"
        >
          {action.label} <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
    <div className="flex-1 min-h-0">{children}</div>
  </section>
);

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="text-[13px] text-aaj-gray py-6 text-center">{children}</p>
);

const ACTION_TONES: Record<DashboardAction['tone'], string> = {
  info: 'bg-aaj-soft text-aaj-royal',
  warn: 'bg-amber-100 text-amber-800',
  danger: 'bg-red-100 text-red-700',
};

const MEMBERSHIP_TONES: Record<MembershipSummary['tone'], string> = {
  ok: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warn: 'bg-amber-50 text-amber-800 border-amber-200',
  bad: 'bg-red-50 text-red-700 border-red-200',
  neutral: 'bg-slate-50 text-aaj-gray border-aaj-border',
};

const COMMISSION_TOWNS = ['Houmt Souk', 'Midoun', 'Ajim'];

const formatShortDate = (value: any) => {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime())
    ? null
    : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const DashboardOverview = (props: DashboardOverviewProps) => {
  const {
    layout,
    firstName,
    can,
    actions,
    membership,
    newsItems,
    commissionPVs,
    commissionColors,
    liveAds,
    callItems,
    jobItems,
    quickLinkItems,
    unescoPendingReview,
    unescoStatusCounts,
    setActiveTab,
    setSelectedCommune,
    setSelectedNews,
    onCustomize,
    preview = false,
    highlightId = null,
    decorateWidget,
  } = props;

  const available = new Set(
    WIDGET_CATALOG.filter((w) => !w.available || w.available(can)).map((w) => w.id)
  );

  const renderWidget = (id: WidgetId): ReactNode => {
    switch (id) {
      case 'actions':
        return (
          <WidgetCard title="À traiter" icon={<Zap size={17} />}>
            {actions.length === 0 ? (
              <div className="flex items-center gap-3 text-[14px] text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-4 py-3">
                <CheckCircle2 size={18} aria-hidden="true" />
                Rien en attente — tout est à jour.
              </div>
            ) : (
              <div className="grid gap-2.5 grid-cols-[repeat(auto-fill,minmax(min(220px,100%),1fr))]">
                {actions.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setActiveTab(a.tab)}
                    className="text-left flex items-start gap-3 p-3.5 rounded-lg border border-aaj-border hover:border-aaj-royal hover:bg-aaj-soft/30 transition-colors"
                  >
                    <span
                      className={`shrink-0 min-w-8 h-8 px-1.5 rounded-lg flex items-center justify-center text-[13px] font-bold tabular-nums ${ACTION_TONES[a.tone]}`}
                    >
                      {a.count ?? <AlertCircle size={16} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-aaj-dark leading-snug">
                        {a.label}
                      </span>
                      <span className="block text-[12px] text-aaj-gray mt-0.5">{a.detail}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </WidgetCard>
        );

      case 'news':
        return (
          <WidgetCard
            title="Annonces internes"
            icon={<Newspaper size={17} />}
            action={{ label: 'Historique', onClick: () => setActiveTab('news-history') }}
          >
            <div className="space-y-3">
              {newsItems.slice(0, 2).map((item, idx) => (
                <NewsPostCard
                  key={item.id || idx}
                  item={item}
                  compact
                  onClick={() => setSelectedNews(item)}
                />
              ))}
              {newsItems.length === 0 && <Empty>Aucune annonce publiée.</Empty>}
            </div>
          </WidgetCard>
        );

      case 'membership':
        return (
          <WidgetCard title="Mon adhésion" icon={<CreditCard size={17} />}>
            <div className="rounded-xl bg-aaj-dark text-white p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-blue-200">
                  Carte de membre {membership.year}
                </span>
                <span
                  className={`shrink-0 whitespace-nowrap text-[11px] font-bold px-2.5 py-1 rounded-full border ${MEMBERSHIP_TONES[membership.tone]}`}
                >
                  {membership.statusLabel}
                </span>
              </div>
              <div>
                <div className="text-[18px] font-extrabold leading-tight">{firstName}</div>
                <div className="text-[12px] text-blue-100 mt-1">
                  {membership.roleLabel}
                  {membership.matricule ? ` · ${membership.matricule}` : ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="mt-3 w-full h-10 rounded-lg border border-aaj-border text-[13px] font-semibold text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal"
            >
              Voir mon profil
            </button>
          </WidgetCard>
        );

      case 'commissions':
        return (
          <WidgetCard
            title="Avis des commissions"
            icon={<Building2 size={17} />}
            action={{
              label: 'Tout voir',
              onClick: () => {
                setSelectedCommune(null);
                setActiveTab('commissions');
              },
            }}
          >
            <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(170px,100%),1fr))]">
              {COMMISSION_TOWNS.map((town) => {
                const townPVs = commissionPVs.filter((pv) => pv.town === town);
                const latestPV = townPVs[0];
                const totalAvis = townPVs.reduce((acc, cur) => acc + (parseInt(cur.count) || 0), 0);
                const townColor = colorForTown(town, commissionColors);
                const date = formatShortDate(latestPV?.date);
                return (
                  <button
                    key={town}
                    type="button"
                    onClick={() => {
                      setSelectedCommune(town);
                      setActiveTab('commissions');
                    }}
                    className="text-left rounded-lg border border-aaj-border overflow-hidden hover:border-aaj-royal transition-colors"
                  >
                    <div
                      className="h-1"
                      style={{ backgroundColor: townColor }}
                      aria-hidden="true"
                    />
                    <div className="p-4">
                      <span className="text-[12px] font-bold" style={{ color: townColor }}>
                        {town}
                      </span>
                      <p className="text-[22px] font-extrabold tracking-tight text-aaj-dark mt-1">
                        {totalAvis}{' '}
                        <span className="text-[13px] font-semibold text-aaj-gray">avis</span>
                      </p>
                      <p className="text-[12px] text-aaj-gray mt-0.5">
                        {latestPV
                          ? `Dernière séance : ${date ?? '—'}${latestPV.type ? ` · ${latestPV.type}` : ''}`
                          : 'Aucun avis'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </WidgetCard>
        );

      case 'agenda': {
        const items: AgendaItem[] = [];
        for (const n of newsItems) {
          const d = toAgendaDate(n.date);
          if (!d) continue;
          items.push({
            id: `news-${n.id}`,
            date: d,
            title: n.title,
            detail: n.category || 'Évènement',
            kind: 'event',
            onOpen: () => setSelectedNews(n),
          });
        }
        if (can('calls_view')) {
          for (const c of callItems) {
            const d = toAgendaDate(c.deadline);
            if (!d || c.status === 'draft') continue;
            items.push({
              id: `call-${c.id}`,
              date: d,
              title: c.title,
              detail: "Clôture de l'appel à candidatures",
              kind: 'call',
              onOpen: () => setActiveTab('calls'),
            });
          }
        }
        if (can('commissions_view')) {
          for (const pv of commissionPVs) {
            const d = toAgendaDate(pv.date);
            if (!d) continue;
            items.push({
              id: `pv-${pv.id}`,
              date: d,
              title: `Commission ${pv.town || ''}`.trim(),
              detail: pv.type ? `Séance · ${pv.type}` : 'Séance de la commission',
              kind: 'commission',
              color: pv.town ? colorForTown(pv.town, commissionColors) : undefined,
              onOpen: () => {
                setSelectedCommune(pv.town || null);
                setActiveTab('commissions');
              },
            });
          }
        }
        return (
          <WidgetCard title="Agenda" icon={<CalendarDays size={17} />}>
            <AgendaWidget items={items} />
          </WidgetCard>
        );
      }

      case 'quickLinks':
        return (
          <WidgetCard title="Accès rapides" icon={<Zap size={17} />}>
            {quickLinkItems.length === 0 ? (
              <Empty>
                Aucun raccourci.{' '}
                <button
                  type="button"
                  onClick={onCustomize}
                  className="font-semibold text-aaj-royal"
                >
                  En choisir
                </button>
              </Empty>
            ) : (
              <div className="grid gap-2 grid-cols-[repeat(auto-fill,minmax(min(140px,100%),1fr))]">
                {quickLinkItems.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setActiveTab(it.id)}
                    className="flex items-center gap-2.5 min-h-12 px-3 py-2 rounded-lg border border-aaj-border text-left text-[13px] font-semibold text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal"
                  >
                    <span className="text-aaj-royal shrink-0">{it.icon}</span>
                    <span className="min-w-0 truncate">{it.label}</span>
                    {!!it.badge && (
                      <span className="ml-auto min-w-5 h-5 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                        {it.badge}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </WidgetCard>
        );

      case 'calls': {
        const open = callItems.filter((c) => isCallAcceptingApplications(c)).slice(0, 4);
        return (
          <WidgetCard
            title="Appels à candidatures"
            icon={<Megaphone size={17} />}
            action={{ label: 'Tout voir', onClick: () => setActiveTab('calls') }}
          >
            {open.length === 0 ? (
              <Empty>Aucun appel ouvert actuellement.</Empty>
            ) : (
              <ul className="divide-y divide-aaj-border/70">
                {open.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => setActiveTab('calls')}
                      className="w-full flex items-center gap-3 py-3 text-left group"
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-semibold text-aaj-dark truncate group-hover:text-aaj-royal">
                          {c.title}
                        </span>
                        {c.organizer && (
                          <span className="block text-[12px] text-aaj-gray truncate">
                            {c.organizer}
                          </span>
                        )}
                      </span>
                      <DeadlineBadge call={c} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </WidgetCard>
        );
      }

      case 'jobs': {
        const latest = jobItems.filter((j) => (j.status || 'pending') === 'approved').slice(0, 4);
        return (
          <WidgetCard
            title="Emplois & stages"
            icon={<Briefcase size={17} />}
            action={{ label: 'Tout voir', onClick: () => setActiveTab('jobs') }}
          >
            {latest.length === 0 ? (
              <Empty>Aucune annonce pour le moment.</Empty>
            ) : (
              <ul className="divide-y divide-aaj-border/70">
                {latest.map((j) => (
                  <li key={j.id}>
                    <button
                      type="button"
                      onClick={() => setActiveTab('jobs')}
                      className="w-full flex items-center gap-3 py-3 text-left group"
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-semibold text-aaj-dark truncate group-hover:text-aaj-royal">
                          {j.title}
                        </span>
                        <span className="block text-[12px] text-aaj-gray truncate">
                          {j.company || j.authorName || ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-aaj-gray">
                        {j.kind === 'request' ? 'Demande' : 'Offre'}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </WidgetCard>
        );
      }

      case 'ads':
        if (liveAds.length === 0) return null;
        return (
          <AdCarousel
            ads={liveAds}
            onSeeAll={can('partners_view') ? () => setActiveTab('member-partners') : undefined}
          />
        );

      case 'unescoAdmin':
        return (
          <WidgetCard
            title="Gestion des demandes UNESCO"
            icon={<ClipboardList size={17} />}
            action={{ label: 'Gérer', onClick: () => setActiveTab('admin-unesco-requests') }}
          >
            <div className="grid grid-cols-3 gap-3">
              {[
                {
                  label: 'En attente',
                  value: unescoPendingReview || 0,
                  cls: 'bg-amber-50 text-amber-800',
                },
                {
                  label: 'Favorables',
                  value: unescoStatusCounts.approved || 0,
                  cls: 'bg-emerald-50 text-emerald-700',
                },
                {
                  label: 'Défavorables',
                  value: unescoStatusCounts.rejected || 0,
                  cls: 'bg-red-50 text-red-700',
                },
              ].map((st) => (
                <div key={st.label} className={`rounded-lg p-4 ${st.cls}`}>
                  <div className="text-[24px] font-extrabold tabular-nums leading-none">
                    {st.value}
                  </div>
                  <div className="text-[12px] font-semibold mt-1.5">{st.label}</div>
                </div>
              ))}
            </div>
          </WidgetCard>
        );
    }
    return null;
  };

  const visible = layout.widgets.filter((w) => w.visible && available.has(w.id));

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="text-[13px] font-medium text-aaj-gray first-letter:uppercase">
            {new Date().toLocaleDateString('fr-FR', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-aaj-dark mt-1">
            Bonjour {firstName}
          </h1>
        </div>
        {!preview && (
          <button
            type="button"
            onClick={onCustomize}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg border border-aaj-border bg-white text-[13px] font-semibold text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal"
          >
            <SlidersHorizontal size={16} aria-hidden="true" />
            Personnaliser l&apos;accueil
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="border border-dashed border-aaj-border rounded-xl p-10 text-center">
          <p className="text-[14px] text-aaj-gray">Votre écran d&apos;accueil est vide.</p>
          {!preview && (
            <button
              type="button"
              onClick={onCustomize}
              className="mt-3 h-10 px-4 rounded-lg bg-aaj-royal text-white text-[13px] font-semibold"
            >
              Ajouter des widgets
            </button>
          )}
        </div>
      ) : (
        <div
          className={`grid gap-5 grid-flow-row-dense ${
            preview ? 'grid-cols-12' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-12'
          }`}
        >
          {visible.map((w) => {
            let node = renderWidget(w.id);
            if (!node && preview) {
              const def = WIDGET_CATALOG.find((d) => d.id === w.id);
              node = (
                <div className="h-full min-h-28 rounded-xl border-2 border-dashed border-aaj-border flex flex-col items-center justify-center text-center p-5">
                  <span className="text-[15px] font-bold text-aaj-gray">{def?.label}</span>
                  <span className="text-[12px] text-aaj-gray-light mt-1">
                    Rien à afficher pour le moment
                  </span>
                </div>
              );
            }
            if (!node) return null;
            if (preview) {
              // Contenu non cliquable dans l'aperçu ; seules les commandes
              // d'édition (decorateWidget) restent actives.
              node = (
                <div inert className="h-full pointer-events-none select-none">
                  {node}
                </div>
              );
              if (decorateWidget) node = decorateWidget(w, node);
            }
            const highlighted = preview && highlightId === w.id;
            return (
              <div
                key={w.id}
                data-widget-id={w.id}
                className={`min-w-0 ${
                  preview ? WIDGET_SIZE_CLASS_DESKTOP[w.size] : WIDGET_SIZE_CLASS[w.size]
                } ${
                  preview
                    ? `rounded-xl transition-shadow duration-300 ${
                        highlighted ? 'ring-4 ring-aaj-royal ring-offset-4' : ''
                      }`
                    : ''
                }`}
              >
                {node}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
