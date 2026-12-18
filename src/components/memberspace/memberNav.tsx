/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Navigation de l'espace adhérent, regroupée par thème. Deux menus :
// « Membre » (rubriques de tous les adhérents) et « Administration »
// (gestion, visible selon les permissions). Les identifiants sont ceux des
// onglets de MemberSpace (?tab=...), inchangés.

import type { ReactNode } from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  FileText,
  GraduationCap,
  Inbox,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Mail,
  MapPinned,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  Settings,
  Shield,
  UserCircle,
  Users,
  Vote,
  CalendarDays,
  IdCard,
  ListChecks,
  Gauge,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: number;
}

export interface NavGroup {
  id: string;
  label: string | null;
  items: NavItem[];
}

export interface NavBadges {
  callsToDiscover: number;
  membershipPending: number;
  adsPending: number;
  profileRequestsPending: number;
  jobsPending: number;
  callApplicationsSubmitted: number;
  adminMessagesUnread: number;
  chatPendingApprovals: number;
  unescoPendingReview: number;
  cardReviewCount: number;
}

interface NavContext {
  can: (key: string) => boolean;
  canManageAds: boolean;
  badges: NavBadges;
  /** Adhérent (pas un compte partenaire) : accès à l'onglet Élections. */
  isMember?: boolean;
  canManageElections?: boolean;
  canManageEvents?: boolean;
  canManagePolls?: boolean;
  /** Tableau de bord du bureau (admins, gestion des adhésions). */
  canViewBoard?: boolean;
}

type Def = NavItem & { allowed: boolean };

const group = (id: string, label: string | null, defs: Def[]): NavGroup => ({
  id,
  label,
  items: defs.filter((d) => d.allowed).map(({ allowed: _a, ...item }) => item),
});

const nonEmpty = (groups: NavGroup[]) => groups.filter((g) => g.items.length > 0);

export function buildMemberNav({ can, canManageAds, badges, isMember }: NavContext): NavGroup[] {
  const s = 18;
  return nonEmpty([
    group('home', null, [
      {
        id: 'dashboard',
        label: 'Accueil',
        icon: <LayoutDashboard size={s} />,
        allowed: can('dashboard_view'),
      },
      {
        id: 'documents',
        label: 'Messages admins',
        icon: <MessageSquare size={s} />,
        allowed: can('messages_send'),
      },
    ]),
    group('pro', 'Pratique professionnelle', [
      {
        id: 'commissions',
        label: 'Avis des commissions',
        icon: <Building2 size={s} />,
        allowed: can('commissions_view'),
      },
      {
        id: 'unesco',
        label: 'Djerba UNESCO',
        icon: <Landmark size={s} />,
        allowed: can('unesco_view'),
      },
      {
        id: 'bibliotheque',
        label: 'Bibliothèque',
        icon: <BookOpen size={s} />,
        allowed: can('library_view'),
      },
      {
        id: 'calls',
        label: 'Appels à candidatures',
        icon: <Megaphone size={s} />,
        badge: badges.callsToDiscover,
        allowed: can('calls_view'),
      },
    ]),
    group('community', 'Communauté', [
      {
        id: 'annuaire',
        label: 'Annuaire des membres',
        icon: <Users size={s} />,
        allowed: can('annuaire_view'),
      },
      {
        id: 'jobs',
        label: 'Emplois & stages',
        icon: <Briefcase size={s} />,
        allowed: can('jobs_view'),
      },
      {
        id: 'member-partners',
        label: 'Nos partenaires',
        icon: <Shield size={s} />,
        allowed: can('partners_view'),
      },
      {
        id: 'events',
        label: 'Évènements & formations',
        icon: <CalendarDays size={s} />,
        allowed: !!isMember,
      },
      {
        id: 'elections',
        label: 'Élections',
        icon: <Vote size={s} />,
        allowed: !!isMember,
      },
      {
        id: 'polls',
        label: 'Sondages',
        icon: <ListChecks size={s} />,
        allowed: !!isMember,
      },
    ]),
    group('account', 'Mon compte', [
      { id: 'settings', label: 'Mon profil', icon: <UserCircle size={s} />, allowed: true },
      { id: 'my-card', label: 'Ma carte de membre', icon: <IdCard size={s} />, allowed: !!isMember },
      // « Mes publicités » est le portail des comptes partenaires ; les
      // gestionnaires passent par « Publicités partenaires ».
      {
        id: 'partner-ads',
        label: 'Mes publicités',
        icon: <Megaphone size={s} />,
        allowed: can('ads_submit') && !canManageAds,
      },
    ]),
  ]);
}

export function buildAdminNav({
  can,
  badges,
  canManageElections,
  canManageEvents,
  canManagePolls,
  canViewBoard,
}: NavContext): NavGroup[] {
  const s = 18;
  return nonEmpty([
    group('members', 'Adhérents', [
      {
        id: 'admin-members',
        label: 'Gérer les adhésions',
        icon: <Users size={s} />,
        badge: badges.membershipPending,
        allowed: can('members_manage'),
      },
      {
        id: 'admin-board',
        label: 'Tableau de bord du bureau',
        icon: <Gauge size={s} />,
        allowed: !!canViewBoard,
      },
      {
        id: 'admin-elections',
        label: 'Gérer les élections',
        icon: <Vote size={s} />,
        allowed: !!canManageElections,
      },
      {
        id: 'admin-events',
        label: 'Gérer les évènements',
        icon: <CalendarDays size={s} />,
        allowed: !!canManageEvents,
      },
      {
        id: 'admin-polls',
        label: 'Gérer les sondages',
        icon: <ListChecks size={s} />,
        allowed: !!canManagePolls,
      },
      {
        id: 'admin-profile-requests',
        label: 'Validations profils',
        icon: <CheckCircle2 size={s} />,
        badge: badges.profileRequestsPending,
        allowed: can('profileRequests_manage'),
      },
      {
        id: 'admin-card-logins',
        label: 'Connexions carte',
        icon: <CreditCard size={s} />,
        badge: badges.cardReviewCount,
        allowed: can('members_manage'),
      },
      {
        id: 'admin-roles',
        label: 'Rôles & permissions',
        icon: <KeyRound size={s} />,
        allowed: can('roles_manage'),
      },
    ]),
    group('content', 'Contenus', [
      {
        id: 'admin-news',
        label: 'Actions & infos',
        icon: <FileText size={s} />,
        allowed: can('news_manage'),
      },
      {
        id: 'admin-commissions',
        label: 'Dépôts des avis',
        icon: <Building2 size={s} />,
        allowed: can('commissions_create'),
      },
      {
        id: 'admin-documents',
        label: 'Gérer la bibliothèque',
        icon: <BookOpen size={s} />,
        allowed: can('library_manage'),
      },
      {
        id: 'publish-job',
        label: 'Publier une offre',
        icon: <Briefcase size={s} />,
        allowed: can('jobs_create'),
      },
      {
        id: 'admin-jobs',
        label: 'Modérer les emplois',
        icon: <GraduationCap size={s} />,
        badge: badges.jobsPending,
        allowed: can('jobs_manage'),
      },
      {
        id: 'admin-calls',
        label: 'Gérer les appels',
        icon: <Inbox size={s} />,
        badge: badges.callApplicationsSubmitted,
        allowed: can('calls_manage'),
      },
    ]),
    group('unesco', 'Djerba UNESCO', [
      {
        id: 'admin-unesco-requests',
        label: 'Demandes UNESCO',
        icon: <ClipboardList size={s} />,
        badge: badges.unescoPendingReview,
        // L'onglet fusionné reste ouvert aux anciens « unesco_permits_review ».
        allowed: can('unesco_requests_manage') || can('unesco_permits_review'),
      },
      {
        id: 'admin-unesco',
        label: 'Paramètres UNESCO',
        icon: <MapPinned size={s} />,
        allowed: can('unesco_manage'),
      },
    ]),
    group('partners', 'Partenaires', [
      {
        id: 'admin-partners',
        label: 'Gérer les partenaires',
        icon: <Shield size={s} />,
        allowed: can('partners_manage'),
      },
      {
        id: 'admin-ads',
        label: 'Publicités partenaires',
        icon: <Megaphone size={s} />,
        badge: badges.adsPending,
        allowed: can('ads_manage'),
      },
    ]),
    group('communication', 'Communication', [
      {
        id: 'admin-messages',
        label: 'Messages entrants',
        icon: <Mail size={s} />,
        badge: badges.adminMessagesUnread,
        allowed: can('messages_inbox'),
      },
      {
        id: 'admin-chat',
        label: 'Modération discussions',
        icon: <MessagesSquare size={s} />,
        badge: badges.chatPendingApprovals,
        allowed: can('chat_manage'),
      },
    ]),
    group('site', 'Site & paramètres', [
      {
        id: 'admin-page-home',
        label: "Page d'accueil",
        icon: <LayoutDashboard size={s} />,
        allowed: can('config_manage'),
      },
      {
        id: 'admin-comite',
        label: 'Comité directeur',
        icon: <Users size={s} />,
        allowed: can('config_manage'),
      },
      {
        id: 'admin-page-about',
        label: 'Page À propos',
        icon: <BookOpen size={s} />,
        allowed: can('config_manage'),
      },
      {
        id: 'admin-page-partners',
        label: 'Page Partenaires',
        icon: <Shield size={s} />,
        allowed: can('config_manage'),
      },
      {
        id: 'admin-config',
        label: 'Paramètres',
        icon: <Settings size={s} />,
        allowed: can('config_manage'),
      },
    ]),
  ]);
}

export const flattenNav = (groups: NavGroup[]): NavItem[] => groups.flatMap((g) => g.items);

export const sumBadges = (groups: NavGroup[]): number =>
  flattenNav(groups).reduce((n, it) => n + (it.badge || 0), 0);

/** Un onglet d'administration (pour basculer le menu automatiquement). */
export const isAdminTab = (id: string) => id.startsWith('admin-') || id === 'publish-job';
