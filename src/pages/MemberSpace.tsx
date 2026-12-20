/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, FormEvent, useRef, lazy, Suspense, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { CardLoginPanel } from '../components/cardLogin/CardLoginPanel';
import { cardLogin } from '../lib/cardLogin';
import {
  UserCircle,
  LogOut,
  Settings,
  Shield,
  LayoutDashboard,
  Loader2,
  Upload,
  Phone,
  CheckCircle2,
  XCircle,
  Plus,
  Save,
  MessageSquare,
  Trash2,
  Send,
  X,
  KeyRound,
  Search,
  PanelLeftOpen,
  Clock,
  Smartphone,
  MonitorSmartphone,
  CreditCard,
  Lock,
} from 'lucide-react';
import {
  // auth API
  signInWithEmailAndPassword,
  resumeSession,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
  changePassword,
  adminCreateAccount,
  type User,
  // firestore-shaped API
  doc,
  getDoc,
  collection,
  onSnapshot,
  query,
  orderBy,
  addDoc,
  deleteDoc,
  serverTimestamp,
  updateDoc,
  setDoc,
  where,
  // singletons
  auth,
  db,
} from '../lib/firebase';
import { consumeLogoutReason } from '../lib/sessionGuard';
import { motion, AnimatePresence } from 'motion/react';
import type { Role } from '../types';
import {
  PERMISSION_GROUPS,
  ALL_PERMISSION_KEYS,
  DEFAULT_ROLES,
  sanitizeRoleId,
} from '../lib/permissions';
import {
  COMMISSION_COLORS_DOC_PATH,
  COMMISSION_TYPES_DOC_PATH,
  DEFAULT_COMMISSION_COLORS,
  DEFAULT_COMMISSION_TYPES,
  DEFAULT_MEMBER_TYPES,
  DEFAULT_NEWS_CATEGORIES,
  DEFAULT_VILLES,
  MEMBER_TYPES_DOC_PATH,
  NEWS_CATEGORIES_DOC_PATH,
  VILLES_DOC_PATH,
  buildMatricule,
  computeNextIndex,
  saveMemberTypes,
  saveNewsCategories,
  saveVilles,
  type MemberType,
} from '../lib/memberConfig';
import { isModulesLoaded, moduleForTab, permissionModuleEnabled, useModules } from '../lib/modules';
// Composants lourds chargés paresseusement — chacun se retrouve dans son
// propre chunk, ce qui retire ~plusieurs centaines de KB du bundle initial
// de MemberSpace. Chaque usage est enveloppé dans un <Suspense
// fallback={<TabLoader />}> au point d'utilisation.
import FilePreview, { type PreviewFile } from '../components/FilePreview';
import { NewsPostCard } from '../components/NewsPostCard';
import { PasswordInput } from '../components/PasswordInput';
import { useCallsData } from '../components/calls/useCallsData';
import { isCallAcceptingApplications } from '../components/calls/callsShared';
import { TabLoader } from '../components/TabLoader';
// Onglets chargés à la demande : chaque onglet a son propre fichier JS,
// téléchargé seulement quand on l'ouvre (zone des onglets dans un <Suspense>).
const ElectionsView = lazy(() =>
  import('../components/elections/ElectionsView').then((m) => ({ default: m.ElectionsView }))
);
const EventsView = lazy(() =>
  import('../components/events/EventsView').then((m) => ({ default: m.EventsView }))
);
const EventsAdmin = lazy(() =>
  import('../components/events/EventsAdmin').then((m) => ({ default: m.EventsAdmin }))
);
const PollsView = lazy(() =>
  import('../components/polls/PollsView').then((m) => ({ default: m.PollsView }))
);
const PollsAdmin = lazy(() =>
  import('../components/polls/PollsAdmin').then((m) => ({ default: m.PollsAdmin }))
);
const MemberCardView = lazy(() =>
  import('../components/profile/MemberCardView').then((m) => ({ default: m.MemberCardView }))
);
const BoardDashboard = lazy(() =>
  import('../components/admin/BoardDashboard').then((m) => ({ default: m.BoardDashboard }))
);
const ElectionsAdmin = lazy(() =>
  import('../components/elections/ElectionsAdmin').then((m) => ({ default: m.ElectionsAdmin }))
);
const LibraryView = lazy(() =>
  import('../components/library/LibraryView').then((m) => ({ default: m.LibraryView }))
);
const LibraryAdmin = lazy(() =>
  import('../components/library/LibraryAdmin').then((m) => ({ default: m.LibraryAdmin }))
);
const JobsView = lazy(() =>
  import('../components/jobs/JobsView').then((m) => ({ default: m.JobsView }))
);
const JobPublishForm = lazy(() =>
  import('../components/jobs/JobPublishForm').then((m) => ({ default: m.JobPublishForm }))
);
const JobsAdmin = lazy(() =>
  import('../components/jobs/JobsAdmin').then((m) => ({ default: m.JobsAdmin }))
);
const CallsView = lazy(() =>
  import('../components/calls/CallsView').then((m) => ({ default: m.CallsView }))
);
const CallsAdmin = lazy(() =>
  import('../components/calls/CallsAdmin').then((m) => ({ default: m.CallsAdmin }))
);
const MemberDirectory = lazy(() =>
  import('../components/directory/MemberDirectory').then((m) => ({ default: m.MemberDirectory }))
);
const PartnersView = lazy(() =>
  import('../components/partners/PartnersView').then((m) => ({ default: m.PartnersView }))
);
const PartnersAdmin = lazy(() =>
  import('../components/partners/PartnersAdmin').then((m) => ({ default: m.PartnersAdmin }))
);
const RolesAdmin = lazy(() =>
  import('../components/roles/RolesAdmin').then((m) => ({ default: m.RolesAdmin }))
);
const NewsAdmin = lazy(() =>
  import('../components/news/NewsAdmin').then((m) => ({ default: m.NewsAdmin }))
);
const ProfileTab = lazy(() =>
  import('../components/profile/ProfileTab').then((m) => ({ default: m.ProfileTab }))
);
const ConfigAdmin = lazy(() =>
  import('../components/config/ConfigAdmin').then((m) => ({ default: m.ConfigAdmin }))
);
const MembersAdmin = lazy(() =>
  import('../components/admin/MembersAdmin').then((m) => ({ default: m.MembersAdmin }))
);
const ProfileRequestsAdmin = lazy(() =>
  import('../components/admin/ProfileRequestsAdmin').then((m) => ({ default: m.ProfileRequestsAdmin }))
);
const MemberMessages = lazy(() =>
  import('../components/messages/MemberMessages').then((m) => ({ default: m.MemberMessages }))
);
const AdminInbox = lazy(() =>
  import('../components/messages/AdminInbox').then((m) => ({ default: m.AdminInbox }))
);
const CommissionsView = lazy(() =>
  import('../components/commissions/CommissionsView').then((m) => ({ default: m.CommissionsView }))
);
const CommissionPublishForm = lazy(() =>
  import('../components/commissions/CommissionPublishForm').then((m) => ({ default: m.CommissionPublishForm }))
);
const PartnerAdsPortal = lazy(() =>
  import('../components/ads/PartnerAdsPortal').then((m) => ({ default: m.PartnerAdsPortal }))
);
const AdsAdmin = lazy(() =>
  import('../components/ads/AdsAdmin').then((m) => ({ default: m.AdsAdmin }))
);
import {
  DashboardOverview,
  type DashboardAction,
  type MembershipSummary,
} from '../components/dashboard/DashboardOverview';
import { DashboardSettingsPanel } from '../components/dashboard/DashboardCustomizer';
import {
  DEFAULT_DASHBOARD_LAYOUT,
  loadDashboardDefaults,
  normalizeLayout,
  saveDashboardDefaults,
  type DashboardLayout,
  type WidgetId,
  type WidgetPlacement,
} from '../lib/dashboardLayout';
import { MemberSidebar, type NavMode } from '../components/memberspace/MemberSidebar';
import { CommandPalette, type PaletteEntry } from '../components/memberspace/CommandPalette';
import {
  buildAdminNav,
  buildMemberNav,
  flattenNav,
  isAdminTab,
  sumBadges,
  type NavBadges,
} from '../components/memberspace/memberNav';
import { uploadFile, deleteFile } from '../lib/storage';
import { SearchableSelect } from '../components/SearchableSelect';
import { PhotoCropperModal } from '../components/PhotoCropperModal';
const ChannelApprovals = lazy(() =>
  import('../components/chat/ChannelApprovals').then((m) => ({ default: m.ChannelApprovals }))
);
const ChatFloatingWidget = lazy(() =>
  import('../components/chat/ChatFloatingWidget').then((m) => ({ default: m.ChatFloatingWidget }))
);
import { useChatBadge } from '../lib/useChat';
import { MemberCotisationDetails } from '../components/admin/MembersAdminExtras';
import { PaymentDeclarationBox } from '../components/profile/PaymentDeclaration';
const UnescoMemberView = lazy(() =>
  import('../components/unesco/UnescoMemberView').then((m) => ({ default: m.UnescoMemberView }))
);
const UnescoAdminParams = lazy(() =>
  import('../components/unesco/UnescoAdminParams').then((m) => ({ default: m.UnescoAdminParams }))
);
const UnescoAdminRequests = lazy(() =>
  import('../components/unesco/UnescoAdminRequests').then((m) => ({
    default: m.UnescoAdminRequests,
  }))
);
const CardLoginAdmin = lazy(() =>
  import('../components/cardLogin/CardLoginAdmin').then((m) => ({ default: m.CardLoginAdmin }))
);
// Page-content editors (admin only) — tab-gated, also lazy.
const HomePageEditor = lazy(() =>
  import('../components/admin/PageContentEditors').then((m) => ({ default: m.HomePageEditor }))
);
const AboutPageEditor = lazy(() =>
  import('../components/admin/PageContentEditors').then((m) => ({ default: m.AboutPageEditor }))
);
const ComiteEditor = lazy(() =>
  import('../components/admin/PageContentEditors').then((m) => ({ default: m.ComiteEditor }))
);
const PartnersPageEditor = lazy(() =>
  import('../components/admin/PageContentEditors').then((m) => ({ default: m.PartnersPageEditor }))
);
import { api as apiClient } from '../lib/api';
import { isAndroidAppShell, isMobileApp } from '../lib/appMode';
import { useNotifications } from '../lib/NotificationContext';
import { useToast } from '../lib/toast';
import { AdCarousel, AdShowcase, AdSidebarSlot } from '../components/ads/AdSpace';
import { useLiveAds } from '../lib/partnerAds';
import {
  DEFAULT_PAGE_COMITE,
  loadPageComite,
  sitsThisYear,
  type PageComiteContent,
} from '../lib/pageContent';
import { isCotisationUpToDate, isCotisationInGrace } from '../lib/cotisation';

// Les champs `…At` arrivent soit en chaîne ISO, soit en objet Timestamp
// (cf. src/lib/firebase.ts) : `new Date(timestamp)` donnerait NaN.
const dateFieldToMs = (v: any): number => {
  if (!v) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return new Date(v).getTime();
};

// Contacts de paiement (trésoriers + RIB) — lus depuis la section
// « Comité directeur » (config/pageComite), mise à jour après chaque élection.
const PaymentContacts = ({ comite }: { comite: PageComiteContent }) => {
  const treasurers = comite.members.filter(
    (m) => m.treasurer && (m.name || m.phone) && sitsThisYear(m, comite.mandate)
  );
  return (
    <>
      {treasurers.length > 0 && (
        <div>
          <p className="text-[10px] font-black uppercase tracking-[2px] text-aaj-royal mb-2">
            {treasurers.length > 1 ? 'Trésoriers AAJ' : 'Trésorier AAJ'}
          </p>
          <ul className="space-y-1.5 text-sm">
            {treasurers.map((t, i) => (
              <li key={i} className="flex items-center gap-2 flex-wrap">
                <span className="font-bold">{t.name}</span>
                {t.city && <span className="text-aaj-gray">({t.city})</span>}
                {t.phone && (
                  <a
                    href={`tel:${t.phone.replace(/[^0-9+]/g, '')}`}
                    className="ml-auto inline-flex items-center gap-1 text-aaj-royal font-bold"
                  >
                    <Phone size={12} /> {t.phone}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {comite.rib && (
        <div className="border border-aaj-border rounded p-4 bg-slate-50/50">
          <p className="text-[10px] font-black uppercase tracking-[2px] text-aaj-royal mb-2">
            Virement bancaire{comite.bankName ? ` — ${comite.bankName}` : ''}
          </p>
          <p className="font-mono text-sm tracking-wide">RIB : {comite.rib}</p>
        </div>
      )}
    </>
  );
};

export const MemberSpacePage = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [userRole, setUserRole] = useState<Role | null>(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [searchParams, setSearchParams] = useSearchParams();
  const { openPanel: openNotifPanel } = useNotifications();
  const { info: toastInfo } = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const [editingMember, setEditingMember] = useState<any>(null);
  const [editSelectedYears, setEditSelectedYears] = useState<string[]>([]);
  const [editBulkAmount, setEditBulkAmount] = useState<string>('');
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [rolesList, setRolesList] = useState<Role[]>([]);
  const [isAddRoleModalOpen, setIsAddRoleModalOpen] = useState(false);
  const [newRoleForm, setNewRoleForm] = useState({ name: '', description: '' });
  const [resetSent, setResetSent] = useState(false);
  const [isResetMode, setIsResetMode] = useState(false);
  // Connexion par carte adhérent (QR + vérification de la carte au téléphone).
  const [cardLoginEnabled, setCardLoginEnabled] = useState(false);
  const [cardLoginRequired, setCardLoginRequired] = useState(false);
  const [cardMode, setCardMode] = useState(false);
  const [showPasswordLogin, setShowPasswordLogin] = useState(false);
  const [cardReviewCount, setCardReviewCount] = useState(0);
  const [libraryDocs, setLibraryDocs] = useState<any[]>([]);
  const [allUsers, setAllUsers] = useState<any[]>([]);
  const [profileRequests, setProfileRequests] = useState<any[]>([]);
  const [membershipApplications, setMembershipApplications] = useState<any[]>([]);
  const [approvingApplicationId, setApprovingApplicationId] = useState<string | null>(null);
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [pendingUserRequests, setPendingUserRequests] = useState<any[]>([]);
  const [newsItems, setNewsItems] = useState<any[]>([]);
  const [commissionPVs, setCommissionPVs] = useState<any[]>([]);
  const [jobItems, setJobItems] = useState<any[]>([]);
  const [selectedCommune, setSelectedCommune] = useState<string | null>(null);
  const [showNewsHistory, setShowNewsHistory] = useState(false);
  const [selectedNews, setSelectedNews] = useState<any | null>(null);
  const [partnersList, setPartnersList] = useState<any[]>([]);
  const [isContactModalOpen, setIsContactModalOpen] = useState(false);
  const [contactForm, setContactForm] = useState({ subject: '', message: '' });
  const [isAddMemberModalOpen, setIsAddMemberModalOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<null | {
    matricule: string;
    email: string;
    tempPassword?: string;
    emailSent: boolean;
    mode: 'created' | 'approved';
  }>(null);
  const [credentialsCopied, setCredentialsCopied] = useState<'all' | 'pwd' | null>(null);
  const [adminMessages, setAdminMessages] = useState<any[]>([]);
  const [userMessages, setUserMessages] = useState<any[]>([]);
  const [newContactFile, setNewContactFile] = useState({ base64: '', name: '' });
  const contactFileInputRef = useRef<HTMLInputElement>(null);
  const [newMember, setNewMember] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    category: 'Architecte',
    memberTypeLetter: 'A',
    birthDate: '',
    matricule: '',
    city: 'Houmt Souk',
  });
  const [villesList, setVillesList] = useState<string[]>(DEFAULT_VILLES);
  const [newsCategoriesList, setNewsCategoriesList] = useState<string[]>(DEFAULT_NEWS_CATEGORIES);
  const [memberTypesList, setMemberTypesList] = useState<MemberType[]>(DEFAULT_MEMBER_TYPES);
  // Category dropdown options = configured member types, plus the member's
  // current value if it is no longer in the list (so it isn't silently lost).
  const memberCategoryOptions = (current?: string | null): string[] => {
    const labels = memberTypesList.map((t) => t.label);
    if (current && !labels.includes(current)) labels.push(current);
    return labels;
  };
  const [commissionColors, setCommissionColors] = useState<Record<string, string>>(
    () => ({ ...DEFAULT_COMMISSION_COLORS })
  );
  const [commissionTypesList, setCommissionTypesList] =
    useState<string[]>(DEFAULT_COMMISSION_TYPES);
  // Forced password change on first login (admin-issued temp password).
  const [forcePwdForm, setForcePwdForm] = useState({ password: '', confirm: '' });
  const [forcePwdError, setForcePwdError] = useState<string | null>(null);
  const [forcePwdSubmitting, setForcePwdSubmitting] = useState(false);
  const mustChangePassword = Boolean(userProfile?.mustReset);

  const isSuperAdmin = userProfile?.role === 'super-admin' || userRole?.isAllAccess === true;
  const isAdmin = userProfile?.role === 'admin' || isSuperAdmin;
  const isRepresentative = userProfile?.role === 'representative' || isAdmin;
  const isElectionsMember =
    !!userProfile && !['partner', 'agent-administration'].includes(userProfile.role);

  // 24h trial access — the admin grants the trial when validating an
  // adhesion request before the cotisation is paid. The countdown starts on
  // the user's first dashboard load (after the forced password change) and
  // the welcome reminder keeps showing until the cotisation for the current
  // year is marked paid by a super-admin. Admins/representatives are never
  // subjected to the trial gate.
  const trialDays = Number(userProfile?.trialDays) || 0;
  const trialDurationMs = (trialDays > 0 ? trialDays : 1) * 24 * 60 * 60 * 1000;
  const trialLabel = trialDays > 0 ? (trialDays === 30 ? 'un mois' : `${trialDays} jours`) : '24h';
  const trialState = (() => {
    if (!userProfile || mustChangePassword) return 'none' as const;
    if (isAdmin || isRepresentative) return 'none' as const;
    const startedAtRaw = userProfile.trialStartedAt;
    if (!startedAtRaw) return 'none' as const;
    // Dès qu'une cotisation a été réglée (quelle que soit l'année), l'essai
    // est terminé : sinon, au 1er janvier, un ancien membre "essai" qui a
    // payé l'année précédente serait bloqué alors que les autres non.
    // Essai d'un mois (campagne d'accès, trialDays) : terminé dès que la
    // cotisation de l'année est à jour.
    if (trialDays > 0) {
      if (isCotisationUpToDate(userProfile.cotisations)) return 'none' as const;
    } else {
      const anyPaid = Object.values(userProfile.cotisations ?? {}).some(
        (c: any) => !!c?.paid
      );
      if (anyPaid) return 'none' as const;
    }
    const firstUsedRaw = userProfile.trialFirstUsedAt;
    if (!firstUsedRaw) return 'pre-use' as const;
    const firstUsedMs = dateFieldToMs(firstUsedRaw);
    if (!Number.isFinite(firstUsedMs)) return 'pre-use' as const;
    const expiresMs = firstUsedMs + trialDurationMs;
    return Date.now() < expiresMs ? ('in-trial' as const) : ('expired' as const);
  })();
  // Accès réservé aux adhérents à jour : un membre dont la cotisation de
  // l'année en cours n'est pas payée (après le délai de grâce) est bloqué (même écran que la fin
  // d'essai). Exemptés : admins / représentants / super-admin, comptes
  // d'administration externes (INP) et membres en période d'essai de 24h.
  const cotisationBlocked = (() => {
    if (!userProfile || mustChangePassword) return false;
    if (isAdmin || isRepresentative) return false;
    if (userProfile.role === 'agent-administration') return false;
    // Les comptes partenaires (sponsors) ne paient pas de cotisation.
    if (userProfile.role === 'partner') return false;
    if (trialState === 'pre-use' || trialState === 'in-trial' || trialState === 'expired') return false;
    // Délai de grâce jusqu'au 31 mars si l'année précédente est payée.
    return !isCotisationUpToDate(userProfile.cotisations);
  })();
  // Délai de grâce (1er janvier → 31 mars) : simple rappel, non bloquant.
  const cotisationGraceReminder =
    !!userProfile &&
    !mustChangePassword &&
    !isAdmin &&
    !isRepresentative &&
    userProfile.role !== 'agent-administration' &&
    userProfile.role !== 'partner' &&
    trialState === 'none' &&
    isCotisationInGrace(userProfile.cotisations);
  const trialFirstUsedMs = dateFieldToMs(userProfile?.trialFirstUsedAt);
  const trialExpiresAtMs = Number.isFinite(trialFirstUsedMs)
    ? trialFirstUsedMs + trialDurationMs
    : null;

  // Le compteur de 24h (trial_first_used_at) est démarré côté serveur à la
  // première requête authentifiée après le changement du mot de passe
  // temporaire ; le serveur refuse ensuite toute requête une fois l'essai
  // expiré (voir api/lib/auth.php).

  // Welcome / cotisation reminder banner — visible while a trial is active
  // (pre-use, in-trial). The user can dismiss it for the current session;
  // it reappears on every fresh login until the cotisation is paid.
  const [welcomeBannerDismissed, setWelcomeBannerDismissed] = useState(false);

  // Comité directeur (trésoriers, RIB) — chargé une fois ; valeurs par défaut
  // en attendant ou si la lecture échoue.
  const [comite, setComite] = useState<PageComiteContent>(DEFAULT_PAGE_COMITE);
  useEffect(() => {
    let cancelled = false;
    loadPageComite().then((c) => {
      if (!cancelled) setComite(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const showWelcomeBanner =
    (trialState === 'pre-use' || trialState === 'in-trial') && !welcomeBannerDismissed;

  // Modules désactivables (Paramètres → Modules) : leurs permissions sont
  // refusées à tous, ce qui masque menus, onglets et widgets associés.
  const modules = useModules(!!user);
  const can = (key: string): boolean => {
    if (!permissionModuleEnabled(key, modules)) return false;
    if (isSuperAdmin) return true;
    return userRole?.permissions?.[key] === true;
  };
  const canManageElections = isAdmin || can('elections_manage');
  const canManageEvents = isAdmin || can('events_manage');
  const canManagePolls = isAdmin || can('polls_manage');
  const canViewBoard = isAdmin || can('members_manage');

  // Appels à candidatures — le serveur filtre selon les droits (un adhérent
  // ne reçoit que les appels publiés et ses propres candidatures).
  const callsEnabled = !!user && (can('calls_view') || can('calls_manage'));
  const {
    calls: callItems,
    applications: callApplications,
    refresh: refreshCalls,
  } = useCallsData(callsEnabled);
  const callsToDiscover = callItems.filter(
    (c) =>
      isCallAcceptingApplications(c) &&
      !callApplications.some(
        (a) => a.callId === c.id && a.applicantUid === user?.uid && a.status !== 'withdrawn'
      )
  ).length;
  // Espace publicitaire partenaires. Les comptes « partner » (accès limité)
  // ne voient pas la vitrine adhérents, seulement leur portail.
  const isPartnerAccount = userProfile?.role === 'partner';
  const liveAds = useLiveAds(
    Boolean(user) && !isPartnerAccount && (isAdmin || userProfile?.status === 'active')
  );
  const canManageAds = can('ads_manage');
  const [adsPendingCount, setAdsPendingCount] = useState(0);
  useEffect(() => {
    if (!user || !canManageAds) {
      setAdsPendingCount(0);
      return;
    }
    let cancelled = false;
    const fetchCount = () =>
      apiClient
        .list('partner_ads', { where: [['status', '=', 'pending']] })
        .then((r) => !cancelled && setAdsPendingCount(r.items.length))
        .catch(() => {});
    fetchCount();
    const iv = setInterval(fetchCount, 60_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [user, canManageAds]);

  const chatModerator = isAdmin || userRole?.permissions?.chat_manage === true;
  // Only the admin "Modération Discussions" tab badge is needed here; the
  // floating widget computes its own unread count for members.
  const { pendingApproval: chatPendingApprovals } = useChatBadge(
    // Seulement pour les rôles ayant accès à la messagerie (pas les
    // comptes partenaires) — et une fois le rôle chargé.
    chatModerator || can('chat_use') ? (user?.uid ?? null) : null,
    chatModerator
  );

  // Sidebar preference — pinned (default) or auto-hidden behind an overlay.
  // Persisted in localStorage so the member's choice survives reloads.
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(true);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem('aaj_sidebar_pinned');
      if (v === 'false') setSidebarPinned(false);
    } catch {
      // ignore
    }
  }, []);
  const toggleSidebarPinned = () => {
    setSidebarPinned((v) => {
      const next = !v;
      try {
        localStorage.setItem('aaj_sidebar_pinned', String(next));
      } catch {
        // ignore
      }
      if (!next) setSidebarOpen(false);
      return next;
    });
  };
  // Pick a tab in the sidebar — closes the overlay (mobile or unpinned).
  const selectTab = (id: string, extra?: Record<string, string>) => {
    setActiveTab(id);
    setSidebarOpen(false);
    // Garde l'URL synchro pour les liens profonds (?tab=...).
    const next = new URLSearchParams(searchParams);
    next.set('tab', id);
    next.delete('new');
    for (const [k, v] of Object.entries(extra || {})) next.set(k, v);
    setSearchParams(next, { replace: true });
  };

  // Menu « Membre » / « Administration ». Bascule automatiquement sur le
  // menu d'administration quand on ouvre un onglet de gestion.
  const [navMode, setNavMode] = useState<NavMode>('member');
  useEffect(() => {
    if (isAdminTab(activeTab)) setNavMode('admin');
  }, [activeTab]);

  // Recherche rapide (Ctrl K / ⌘K).
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Emplacements fournis par la Navbar pour fusionner la barre d'outils de
  // l'espace adhérent avec la navigation du site (une seule ligne).
  const [navSlots, setNavSlots] = useState<{ start: HTMLElement; end: HTMLElement } | null>(null);
  useEffect(() => {
    const start = document.getElementById('navbar-member-start');
    const end = document.getElementById('navbar-member-end');
    setNavSlots((prev) =>
      start && end
        ? prev && prev.start === start && prev.end === end
          ? prev
          : { start, end }
        : null,
    );
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Écran d'accueil personnalisable : disposition par défaut (fixée par
  // l'administration) et disposition enregistrée localement juste après un
  // enregistrement, en attendant que le profil soit relu.
  const [dashboardDefaults, setDashboardDefaults] = useState<DashboardLayout>(() =>
    normalizeLayout(DEFAULT_DASHBOARD_LAYOUT)
  );
  const [savedLayout, setSavedLayout] = useState<DashboardLayout | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  useEffect(() => {
    if (!customizeOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCustomizeOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [customizeOpen]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    loadDashboardDefaults().then((l) => {
      if (!cancelled) setDashboardDefaults(l);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Lien profond depuis une notification : ?open=<id>. On attend que
  // l'élément soit rendu (données chargées), on le fait défiler à l'écran
  // et on le met en surbrillance. Les composants UNESCO ouvrent eux-mêmes
  // le dossier (prop dédiée) ; ici on se contente de nettoyer l'URL.
  const notifOpenId = searchParams.get('open');
  useEffect(() => {
    if (!notifOpenId) return;
    const tab = searchParams.get('tab') || activeTab;
    const clearParam = () => {
      const next = new URLSearchParams(window.location.search);
      next.delete('open');
      setSearchParams(next, { replace: true });
    };
    if (tab === 'admin-unesco-requests' || tab === 'unesco') {
      // Laisse le temps au composant (lazy) de lire la prop puis nettoie.
      const t = window.setTimeout(clearParam, 4000);
      return () => window.clearTimeout(t);
    }
    if (tab === 'commissions') {
      const pv = commissionPVs.find((p: any) => p.id === notifOpenId);
      if (pv) {
        if (pv.town && pv.town !== selectedCommune) setSelectedCommune(pv.town);
        if (pv.archivedAt && !showArchivedPVs) setShowArchivedPVs(true);
      }
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      const el = document.querySelector<HTMLElement>(
        `[data-notif-target="${CSS.escape(notifOpenId)}"]`
      );
      if (el) {
        window.clearInterval(timer);
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const prev = { boxShadow: el.style.boxShadow, background: el.style.backgroundColor, transition: el.style.transition };
        el.style.transition = 'box-shadow .4s, background-color .4s';
        el.style.boxShadow = 'inset 0 0 0 3px rgba(37, 99, 235, .55)';
        el.style.backgroundColor = 'rgba(219, 234, 254, .7)';
        window.setTimeout(() => {
          el.style.boxShadow = prev.boxShadow;
          el.style.backgroundColor = prev.background;
          window.setTimeout(() => (el.style.transition = prev.transition), 500);
        }, 4000);
        clearParam();
      } else if (tries >= 40) {
        window.clearInterval(timer);
        toastInfo('Cet élément a déjà été traité ou n’est plus disponible.');
        clearParam();
      }
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifOpenId, activeTab, commissionPVs.length]);

  // Lit ?tab=... au chargement (ex: lien depuis le drawer cloche).
  useEffect(() => {
    let tab = searchParams.get('tab');
    // Backward compat: l'ancien onglet "Instruction UNESCO" a fusionné
    // dans "Demandes UNESCO". Redirige les liens / bookmarks éventuels.
    if (tab === 'admin-unesco-permits') tab = 'admin-unesco-requests';
    // Les notifications ne sont plus un onglet : elles vivent dans le
    // panneau de la cloche (navbar). Les anciens liens l'ouvrent.
    if (tab === 'notifications' || tab === 'notifications-prefs') {
      openNotifPanel(tab === 'notifications-prefs' ? 'preferences' : 'list');
      const next = new URLSearchParams(searchParams);
      next.delete('tab');
      setSearchParams(next, { replace: true });
      return;
    }
    if (tab && tab !== activeTab) setActiveTab(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Fallback: si l'onglet courant n'est plus accessible (rôle restreint qui
  // n'a pas dashboard_view, par ex.), bascule sur le premier onglet autorisé.
  useEffect(() => {
    // Onglet d'un module désactivé (lien ou favori) : retour au tableau de bord.
    const tabModule = moduleForTab(activeTab);
    if (tabModule && isModulesLoaded() && !modules[tabModule.key]) {
      setActiveTab('dashboard');
      return;
    }
    if (!userRole) return;
    const tabPerm: Record<string, string | null> = {
      dashboard: 'dashboard_view',
      commissions: 'commissions_view',
      bibliotheque: 'library_view',
      documents: 'messages_send',
      'member-partners': 'partners_view',
      annuaire: 'annuaire_view',
      jobs: 'jobs_view',
      calls: 'calls_view',
      unesco: 'unesco_view',
      'partner-ads': 'ads_submit',
      settings: null,
    };
    const currentPerm = tabPerm[activeTab];
    if (currentPerm === undefined) return; // admin tabs handled by their own can() guards
    if (currentPerm === null || can(currentPerm)) return;
    const fallbackOrder = [
      'dashboard',
      'commissions',
      'bibliotheque',
      'annuaire',
      'member-partners',
      'jobs',
      'calls',
      'unesco',
      'partner-ads',
      'documents',
      'settings',
    ];
    const next = fallbackOrder.find((id) => {
      const p = tabPerm[id];
      return p === null || can(p);
    });
    if (next && next !== activeTab) setActiveTab(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, userRole, modules]);

  const canReviewUnesco =
    modules.unesco &&
    (isAdmin ||
    userRole?.permissions?.unesco_manage === true ||
    userRole?.permissions?.unesco_permits_review === true ||
    userRole?.permissions?.unesco_requests_manage === true);
  const [unescoPendingReview, setUnescoPendingReview] = useState(0);
  const [unescoStatusCounts, setUnescoStatusCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!user || !canReviewUnesco) {
      setUnescoPendingReview(0);
      setUnescoStatusCounts({});
      return;
    }
    let cancelled = false;
    const fetchCounts = () => {
      apiClient.unesco
        .statusCounts()
        .then((r) => {
          if (cancelled) return;
          setUnescoPendingReview(r.pendingReview);
          setUnescoStatusCounts(r.counts || {});
        })
        .catch(() => {});
    };
    fetchCounts();
    const iv = setInterval(fetchCounts, 60_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [user, canReviewUnesco]);

  // Badge "Connexions carte" : connexions en attente de validation admin.
  const canReviewCards = !!user && can('members_manage');
  useEffect(() => {
    if (!canReviewCards || !cardLoginEnabled) {
      setCardReviewCount(0);
      return;
    }
    let cancelled = false;
    const fetchCount = () => {
      cardLogin
        .adminRequests('review')
        .then((r) => {
          if (!cancelled) setCardReviewCount(r.items.length);
        })
        .catch(() => {});
    };
    fetchCount();
    const iv = setInterval(fetchCount, 30_000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [canReviewCards, cardLoginEnabled]);


  // Preview modal state — used when a member clicks an attachment in the
  // Avis Commissions list. Holds the file list to navigate through and the
  // initial index to focus.
  const [previewState, setPreviewState] = useState<{
    files: PreviewFile[];
    index: number;
  } | null>(null);

  // Whether to show archived avis in the per-commune list. Off by default so
  // archived items don't clutter the day-to-day view.
  const [showArchivedPVs, setShowArchivedPVs] = useState(false);

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
    });
  };

  useEffect(() => {
    if (!user) return;

    const unsubVilles = onSnapshot(
      doc(db, VILLES_DOC_PATH.col, VILLES_DOC_PATH.id),
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { list?: string[] };
          if (Array.isArray(data.list) && data.list.length > 0) {
            setVillesList(data.list);
            return;
          }
        }
        if (isSuperAdmin) {
          try {
            await saveVilles(DEFAULT_VILLES);
          } catch (err) {
            console.warn('Seeding default villes failed:', err);
          }
        }
        setVillesList(DEFAULT_VILLES);
      },
      (err) => {
        console.warn('Villes config read blocked, using defaults.', err);
        setVillesList(DEFAULT_VILLES);
      }
    );

    const unsubTypes = onSnapshot(
      doc(db, MEMBER_TYPES_DOC_PATH.col, MEMBER_TYPES_DOC_PATH.id),
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { list?: MemberType[] };
          if (Array.isArray(data.list) && data.list.length > 0) {
            setMemberTypesList(data.list);
            return;
          }
        }
        if (isSuperAdmin) {
          try {
            await saveMemberTypes(DEFAULT_MEMBER_TYPES);
          } catch (err) {
            console.warn('Seeding default member types failed:', err);
          }
        }
        setMemberTypesList(DEFAULT_MEMBER_TYPES);
      },
      (err) => {
        console.warn('Member types config read blocked, using defaults.', err);
        setMemberTypesList(DEFAULT_MEMBER_TYPES);
      }
    );

    const unsubColors = onSnapshot(
      doc(db, COMMISSION_COLORS_DOC_PATH.col, COMMISSION_COLORS_DOC_PATH.id),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { colors?: Record<string, string> };
          if (data.colors && typeof data.colors === 'object') {
            const cleaned: Record<string, string> = {};
            for (const [town, hex] of Object.entries(data.colors)) {
              if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) cleaned[town] = hex;
            }
            setCommissionColors({ ...DEFAULT_COMMISSION_COLORS, ...cleaned });
            return;
          }
        }
        setCommissionColors({ ...DEFAULT_COMMISSION_COLORS });
      },
      (err) => {
        console.warn('Commission colors config read blocked, using defaults.', err);
        setCommissionColors({ ...DEFAULT_COMMISSION_COLORS });
      }
    );

    const unsubCommissionTypes = onSnapshot(
      doc(db, COMMISSION_TYPES_DOC_PATH.col, COMMISSION_TYPES_DOC_PATH.id),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { list?: string[] };
          if (Array.isArray(data.list) && data.list.length > 0) {
            setCommissionTypesList(
              data.list.filter((t) => typeof t === 'string' && t.trim().length > 0)
            );
            return;
          }
        }
        setCommissionTypesList([...DEFAULT_COMMISSION_TYPES]);
      },
      (err) => {
        console.warn('Commission types config read blocked, using defaults.', err);
        setCommissionTypesList([...DEFAULT_COMMISSION_TYPES]);
      }
    );

    const unsubNewsCategories = onSnapshot(
      doc(db, NEWS_CATEGORIES_DOC_PATH.col, NEWS_CATEGORIES_DOC_PATH.id),
      async (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { list?: string[] };
          if (Array.isArray(data.list) && data.list.length > 0) {
            setNewsCategoriesList(data.list);
            return;
          }
        }
        if (isSuperAdmin) {
          try {
            await saveNewsCategories(DEFAULT_NEWS_CATEGORIES);
          } catch (err) {
            console.warn('Seeding default news categories failed:', err);
          }
        }
        setNewsCategoriesList([...DEFAULT_NEWS_CATEGORIES]);
      },
      (err) => {
        console.warn('News categories config read blocked, using defaults.', err);
        setNewsCategoriesList([...DEFAULT_NEWS_CATEGORIES]);
      }
    );

    const qNews = query(collection(db, 'news'), orderBy('createdAt', 'desc'));
    const unsubscribeNews = onSnapshot(qNews, (snapshot) => {
      const newsData = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setNewsItems(newsData);
    });

    const qPVs = query(collection(db, 'commission_pvs'), orderBy('createdAt', 'desc'));
    const unsubscribePVs = onSnapshot(qPVs, (snapshot) => {
      const pvsData = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setCommissionPVs(pvsData);
    });

    const qJobs = query(collection(db, 'jobs'), orderBy('createdAt', 'desc'));
    const unsubscribeJobs = onSnapshot(
      qJobs,
      (snapshot) => {
        setJobItems(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('Jobs subscription error:', err);
      }
    );

    const qAllMessages = query(collection(db, 'contact_messages'), orderBy('createdAt', 'desc'));
    let unsubscribeAdminMessages = () => {};
    if (isAdmin) {
      unsubscribeAdminMessages = onSnapshot(
        qAllMessages,
        (snapshot) => {
          setAdminMessages(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
        },
        (err) => {
          console.warn('Restricted access to admin messaging queue.', err);
        }
      );
    }

    const qUserMessages = query(
      collection(db, 'contact_messages'),
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );
    const unsubscribeUserMessages = onSnapshot(qUserMessages, (snapshot) => {
      setUserMessages(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });

    const qPartners = query(collection(db, 'partners'), orderBy('name', 'asc'));
    // Plus de partenaires d'exemple créés automatiquement : la liste est
    // gérée depuis « Gérer Partenaires » (création / modification / retrait).
    const unsubscribePartners = onSnapshot(qPartners, (snapshot) => {
      setPartnersList(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
    });

    return () => {
      unsubVilles();
      unsubTypes();
      unsubColors();
      unsubCommissionTypes();
      unsubNewsCategories();
      unsubscribeNews();
      unsubscribePVs();
      unsubscribeJobs();
      unsubscribeAdminMessages();
      unsubscribeUserMessages();
      unsubscribePartners();
    };
  }, [user, isSuperAdmin]);

  useEffect(() => {
    if (!user) return;

    const q = query(collection(db, 'documents'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docsData = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));
      setLibraryDocs(docsData);
    });

    return () => unsubscribe();
  }, [user]);

  const needsAdminData =
    isAdmin ||
    can('members_manage') ||
    can('profileRequests_manage') ||
    can('roles_manage') ||
    can('users_editRole') ||
    can('users_editStatus');

  useEffect(() => {
    if (!user || !needsAdminData) {
      setAllUsers([]);
      setProfileRequests([]);
      setRolesList([]);
      return;
    }

    const qUsers = query(collection(db, 'users'), orderBy('displayName', 'asc'));
    const unsubscribeUsers = onSnapshot(qUsers, (snapshot) => {
      const usersData = snapshot.docs.map((doc) => ({
        uid: doc.id,
        ...doc.data(),
      }));
      setAllUsers(usersData);
    });

    const qRequests = query(collection(db, 'profile_updates'), orderBy('createdAt', 'desc'));
    const unsubscribeRequests = onSnapshot(
      qRequests,
      (snapshot) => {
        const requestsData = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        }));
        setProfileRequests(requestsData);
      },
      (err) => {
        console.warn('Permission restricted for profile updates list (Admin only).', err);
      }
    );

    const qApps = query(collection(db, 'membership_applications'), orderBy('createdAt', 'desc'));
    const unsubscribeApps = onSnapshot(
      qApps,
      (snapshot) => {
        setMembershipApplications(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('Permission restricted for membership applications list.', err);
      }
    );

    // The 4 system roles are seeded server-side on every API boot
    // (see api/lib/permissions.php → seed_default_roles_if_missing).
    // The client only needs to subscribe and render.
    const qRoles = query(collection(db, 'roles'), orderBy('name', 'asc'));
    const unsubscribeRoles = onSnapshot(
      qRoles,
      (snapshot) => {
        setRolesList(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Role));
      },
      (err) => {
        console.warn('Permission restricted for roles list.', err);
      }
    );

    return () => {
      unsubscribeUsers();
      unsubscribeRequests();
      unsubscribeApps();
      unsubscribeRoles();
    };
  }, [user, needsAdminData, isSuperAdmin]);

  useEffect(() => {
    if (!user) {
      setPendingUserRequests([]);
      return;
    }
    const q = query(
      collection(db, 'profile_updates'),
      where('uid', '==', user.uid),
      orderBy('createdAt', 'desc')
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const requests = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        setPendingUserRequests(requests);
      },
      (err) => {
        console.error('Error fetching user profile requests:', err);
      }
    );
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (userProfile?.status === 'suspended') {
      handleLogout();
      setError("Votre accès a été suspendu par l'administration.");
    } else if (userProfile?.status === 'archived') {
      handleLogout();
      setError("Votre compte a été archivé. Contactez l'administration pour plus d'informations.");
    }
  }, [userProfile]);

  // Auto-generate Matricule AAJ when birthDate + type letter are set
  useEffect(() => {
    if (!newMember.birthDate || !newMember.memberTypeLetter) return;
    const existing = allUsers
      .map((u: any) => (u?.licenseNumber ? String(u.licenseNumber) : ''))
      .filter(Boolean);
    const idx = computeNextIndex(existing, newMember.birthDate, newMember.memberTypeLetter);
    const generated = buildMatricule(newMember.birthDate, newMember.memberTypeLetter, idx);
    if (generated && generated !== newMember.matricule) {
      setNewMember((prev) => ({ ...prev, matricule: generated }));
    }
  }, [newMember.birthDate, newMember.memberTypeLetter, allUsers]);

  // Profile Edit State
  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    mobile: '',
    category: 'Architecte',
    address: '',
    email: '',
    licenseNumber: '',
  });

  useEffect(() => {
    if (userProfile) {
      const names = (userProfile.displayName || '').split(' ');
      setProfileForm({
        firstName: userProfile.firstName || names[0] || '',
        lastName: userProfile.lastName || names.slice(1).join(' ') || '',
        mobile: userProfile.mobile || '',
        category: userProfile.category || userProfile.specialty || 'Architecte',
        address: userProfile.address || '',
        email: userProfile.email || user?.email || '',
        licenseNumber: userProfile.licenseNumber || '',
      });
    }
  }, [userProfile, user]);

  // Mock data for commissions
  const commissions = [
    { town: 'Houmt Souk', date: '15 AVR 2026', status: 'Terminé', count: 12 },
    { town: 'Midoun', date: '18 AVR 2026', status: 'En attente', count: 8 },
    { town: 'Ajim', date: '22 AVR 2026', status: 'Prévu', count: 5 },
  ];

  // Déconnexion forcée (30 min d'inactivité sur PC, ou téléphone libéré par
  // un admin) : on explique pourquoi sur l'écran de connexion.
  useEffect(() => {
    if (user) return;
    const reason = consumeLogoutReason();
    if (reason) setError(reason);
  }, [user]);

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Session PC en veille (30 min d'inactivité, moins de 8 h) : reprise avec
  // le seul mot de passe. null = rien à reprendre, connexion complète.
  const [resumeUser, setResumeUser] = useState<{
    email: string;
    displayName: string;
    firstName: string | null;
  } | null>(null);
  useEffect(() => {
    if (user) {
      setResumeUser(null);
      return;
    }
    let cancelled = false;
    apiClient
      .resumeInfo()
      .then((r) => {
        if (!cancelled) setResumeUser(r.user);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleResume = async (e: FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setError(null);
    try {
      await resumeSession(password);
      setPassword('');
    } catch (err: any) {
      if (err.code === 'rate_limited') {
        setError('Trop de tentatives de connexion. Réessayez dans quelques minutes.');
      } else if (err.code === 'resume_expired' || err.code === 'card_login_required') {
        setResumeUser(null);
        setError(
          err.code === 'card_login_required'
            ? 'La connexion se fait avec votre carte adhérent.'
            : 'Votre session a expiré. Veuillez vous reconnecter.'
        );
      } else {
        setError('Mot de passe incorrect.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  // « Ce n'est pas moi » : oublie la session en veille, connexion complète.
  const handleForgetResume = async () => {
    setError(null);
    setPassword('');
    try {
      await apiClient.logout();
    } catch {
      /* ignore */
    }
    setResumeUser(null);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        setLoading(true);
        const docRef = doc(db, 'users', currentUser.uid);
        const unSubProfile = onSnapshot(
          docRef,
          (docSnap) => {
            if (docSnap.exists()) {
              setUserProfile(docSnap.data());
            }
            setLoading(false);
          },
          (err) => {
            console.error('Error fetching profile:', err);
            setLoading(false);
          }
        );
        return () => unSubProfile();
      } else {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const roleId = userProfile?.role;
    if (!roleId) {
      setUserRole(null);
      return;
    }
    const unsubscribe = onSnapshot(
      doc(db, 'roles', roleId),
      (snap) => {
        if (snap.exists()) {
          setUserRole({ id: snap.id, ...snap.data() } as Role);
        } else {
          const fallback = DEFAULT_ROLES.find((r) => r.id === roleId);
          setUserRole(fallback ? { ...fallback } : null);
        }
      },
      (err) => {
        console.warn('Role subscription error (falling back to defaults):', err);
        const fallback = DEFAULT_ROLES.find((r) => r.id === roleId);
        setUserRole(fallback ? { ...fallback } : null);
      }
    );
    return () => unsubscribe();
  }, [userProfile?.role]);

  // Fichier en attente de recadrage. Quand non-null, on affiche la modal.
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);

  const handleUpdatePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user || !e.target.files?.[0]) return;
    const file = e.target.files[0];

    // Garde-fou contre des fichiers énormes (raw JPEG/HEIC d'appareil photo
    // pro). 20 Mo en entrée, on compresse ensuite à ~100 Ko.
    if (file.size > 20 * 1024 * 1024) {
      alert("L'image est trop lourde (max 20 Mo en entrée).");
      e.target.value = '';
      return;
    }
    if (!file.type.startsWith('image/')) {
      alert('Veuillez choisir un fichier image.');
      e.target.value = '';
      return;
    }

    setPendingCropFile(file);
    // Reset l'input pour que choisir le même fichier deux fois de suite
    // re-déclenche bien onChange.
    e.target.value = '';
  };

  const handleCroppedPhotoConfirm = async (dataUrl: string) => {
    if (!user) return;
    setPendingCropFile(null);
    try {
      setIsSaving(true);
      await setDoc(
        doc(db, 'users', user.uid),
        {
          photoBase64: dataUrl,
        },
        { merge: true }
      );
      alert('Photo de profil mise à jour avec succès.');
    } catch (err) {
      console.error('Error updating photo:', err);
      alert('Erreur lors de la mise à jour de la photo.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleForcedPasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setForcePwdError(null);
    if (forcePwdForm.password.length < 6) {
      setForcePwdError('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    if (forcePwdForm.password !== forcePwdForm.confirm) {
      setForcePwdError('Les mots de passe ne correspondent pas.');
      return;
    }
    setForcePwdSubmitting(true);
    try {
      await changePassword(forcePwdForm.password);
      // Refresh local profile state immediately; AuthContext + the users/{uid}
      // subscription will also pick up `mustReset = false` on next tick.
      setUserProfile((prev: any) => (prev ? { ...prev, mustReset: false } : prev));
      setForcePwdForm({ password: '', confirm: '' });
    } catch (err: any) {
      console.error('Forced password change failed:', err);
      setForcePwdError(
        err?.code === 'weak_password'
          ? 'Le mot de passe doit contenir au moins 6 caractères.'
          : 'Impossible de modifier le mot de passe. Veuillez réessayer.'
      );
    } finally {
      setForcePwdSubmitting(false);
    }
  };

  useEffect(() => {
    cardLogin
      .config()
      .then((c) => {
        setCardLoginEnabled(c.enabled);
        setCardLoginRequired(c.requiredForMembers);
      })
      .catch(() => undefined);
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err: any) {
      console.error('Login Error:', err);
      if (err.code === 'rate_limited') {
        setError('Trop de tentatives de connexion. Réessayez dans quelques minutes.');
      } else if (err.code === 'device_already_connected') {
        setError(
          "Votre compte est déjà connecté sur un autre téléphone. Déconnectez-vous d'abord de ce téléphone pour vous connecter ici."
        );
      } else if (err.code === 'card_login_required') {
        setError('La connexion se fait avec votre carte adhérent.');
        setCardMode(true);
      } else if (err.status === 401 || err.code === 'invalid_credentials') {
        setError('Email ou mot de passe incorrect.');
      } else if (err.status === 503 || err.code === 'server_misconfigured') {
        setError(
          "Le service d'authentification est momentanément indisponible. Veuillez contacter l'administrateur."
        );
      } else {
        setError('Email ou mot de passe incorrect.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      setError('Veuillez saisir votre adresse email pour réinitialiser votre mot de passe.');
      return;
    }
    setError(null);
    setAuthLoading(true);
    try {
      const actionCodeSettings = {
        url: window.location.origin + '/reset-password',
        handleCodeInApp: true,
      };
      await sendPasswordResetEmail(auth, email, actionCodeSettings);
      setResetSent(true);
    } catch (err: any) {
      console.error('Reset Error:', err);
      if (err.code === 'rate_limited') {
        setError('Trop de demandes de réinitialisation. Réessayez dans un moment.');
      } else if (err.code === 'auth/user-not-found') {
        setError('Aucun utilisateur trouvé avec cet email.');
      } else {
        setError("Erreur lors de l'envoi de l'email de réinitialisation.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleToggleResetMode = () => {
    setIsResetMode(!isResetMode);
    setError(null);
    setResetSent(false);
  };

  // Open the FilePreview modal on a specific file. Used everywhere we
  // previously had `<a download>` links so members can review the attachment
  // before grabbing it.
  const openFilePreview = (files: PreviewFile[], index: number) => {
    if (!Array.isArray(files) || files.length === 0) return;
    setPreviewState({ files, index: Math.max(0, Math.min(index, files.length - 1)) });
  };

  const getMemberStartYear = (member: any): number => {
    const now = new Date().getFullYear();
    const raw = member?.createdAt;
    if (!raw) return now;
    try {
      if (typeof raw?.toDate === 'function') return raw.toDate().getFullYear();
      const d = new Date(raw);
      if (!isNaN(d.getTime())) return d.getFullYear();
    } catch {
      return now;
    }
    return now;
  };

  const getCotisationYears = (member: any): string[] => {
    const currentYear = new Date().getFullYear();
    const startYear = Math.min(getMemberStartYear(member), currentYear);
    const endYear = currentYear + 3;
    const years: string[] = [];
    for (let y = startYear; y <= endYear; y++) years.push(String(y));
    Object.keys(member?.cotisations || {}).forEach((y) => {
      if (!years.includes(y)) years.push(y);
    });
    return years.sort();
  };

  const currentYearLabel = String(new Date().getFullYear());

  // Annuaire : uniquement les adhérents actifs à jour de leur cotisation de
  // l'année en cours. Les comptes techniques (super-admin, agents
  // d'administration externes type INP) ne sont pas des adhérents.
  const NON_MEMBER_ROLES = ['super-admin', 'agent-administration', 'partner'];
  const annuaireMembers = allUsers.filter(
    (m) =>
      m.status === 'active' &&
      !NON_MEMBER_ROLES.includes(m.role) &&
      isCotisationUpToDate(m.cotisations)
  );

  const openMemberEditor = (member: any) => {
    setEditingMember({
      ...member,
      cotisations: { ...(member.cotisations || {}) },
    });
    setEditSelectedYears([]);
    setEditBulkAmount('');
  };

  const toggleCotisationYear = (year: string) => {
    setEditingMember((prev: any) => {
      if (!prev) return prev;
      const current = prev.cotisations || {};
      const entry = current[year];
      const nextEntry = entry?.paid
        ? { ...entry, paid: false, paidAt: '' }
        : { ...entry, paid: true, paidAt: new Date().toISOString() };
      return { ...prev, cotisations: { ...current, [year]: nextEntry } };
    });
  };

  const updateCotisationAmount = (year: string, amount: string) => {
    setEditingMember((prev: any) => {
      if (!prev) return prev;
      const current = prev.cotisations || {};
      const entry = current[year] || { paid: false };
      const n = amount === '' ? undefined : Number(amount);
      return {
        ...prev,
        cotisations: { ...current, [year]: { ...entry, amount: n } },
      };
    });
  };

  // Dons (donations) are stored alongside the cotisation of the same year,
  // in `cotisations[year].don` (TND). A don never marks the year as paid.
  const updateDonAmount = (year: string, amount: string) => {
    setEditingMember((prev: any) => {
      if (!prev) return prev;
      const current = prev.cotisations || {};
      const entry = current[year] || { paid: false };
      const n = amount === '' ? undefined : Number(amount);
      return {
        ...prev,
        cotisations: { ...current, [year]: { ...entry, don: n } },
      };
    });
  };

  const toggleYearSelection = (year: string) => {
    setEditSelectedYears((prev) =>
      prev.includes(year) ? prev.filter((y) => y !== year) : [...prev, year]
    );
  };

  const payMultipleYears = () => {
    if (editSelectedYears.length === 0) return;
    const amountNum = editBulkAmount === '' ? undefined : Number(editBulkAmount);
    setEditingMember((prev: any) => {
      if (!prev) return prev;
      const current = { ...(prev.cotisations || {}) };
      const nowIso = new Date().toISOString();
      editSelectedYears.forEach((year) => {
        current[year] = {
          ...(current[year] || {}),
          paid: true,
          paidAt: nowIso,
          ...(amountNum !== undefined ? { amount: amountNum } : {}),
        };
      });
      return { ...prev, cotisations: current };
    });
    setEditSelectedYears([]);
    setEditBulkAmount('');
  };

  const handleSaveMember = async () => {
    if (!can('members_manage') || !editingMember) return;
    setIsSaving(true);
    try {
      const displayName =
        `${editingMember.firstName || ''} ${editingMember.lastName || ''}`.trim() ||
        editingMember.displayName;
      const payload: any = {
        firstName: editingMember.firstName || '',
        lastName: editingMember.lastName || '',
        displayName,
        email: editingMember.email || '',
        mobile: editingMember.mobile || '',
        category: editingMember.category || 'Architecte',
        ...(editingMember.memberTypeLetter
          ? {
              memberTypeLetter: editingMember.memberTypeLetter,
              memberType: editingMember.memberType || editingMember.category || 'Architecte',
            }
          : {}),
        licenseNumber: editingMember.licenseNumber || '',
        address: editingMember.address || '',
        role: editingMember.role || 'member',
        status: editingMember.status || 'active',
        cotisations: editingMember.cotisations || {},
      };
      await updateDoc(doc(db, 'users', editingMember.uid), payload);
      alert('Fiche adhérent mise à jour avec succès.');
      setEditingMember(null);
      setEditSelectedYears([]);
      setEditBulkAmount('');
    } catch (err) {
      console.error('Error updating member:', err);
      alert("Erreur lors de la mise à jour de l'adhérent.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!can('members_manage')) return;
    if (!newMember.birthDate) {
      alert('La date de naissance est requise pour générer le matricule AAJ.');
      return;
    }
    if (!newMember.memberTypeLetter) {
      alert('Le type de membre est requis pour générer le matricule AAJ.');
      return;
    }
    setIsSaving(true);
    try {
      // Recompute matricule at submit to guard against concurrent additions
      const existing = allUsers
        .map((u: any) => (u?.licenseNumber ? String(u.licenseNumber) : ''))
        .filter(Boolean);
      const idx = computeNextIndex(existing, newMember.birthDate, newMember.memberTypeLetter);
      const matricule =
        buildMatricule(newMember.birthDate, newMember.memberTypeLetter, idx) || newMember.matricule;

      const typeEntry = memberTypesList.find((t) => t.letter === newMember.memberTypeLetter);
      const memberTypeLabel = typeEntry?.label || newMember.category;

      const { emailSent, tempPassword } = await adminCreateAccount({
        email: newMember.email,
        displayName: `${newMember.firstName} ${newMember.lastName}`.trim(),
        firstName: newMember.firstName,
        lastName: newMember.lastName,
        mobile: newMember.phone,
        category: memberTypeLabel,
        memberType: memberTypeLabel,
        memberTypeLetter: newMember.memberTypeLetter,
        birthDate: newMember.birthDate,
        licenseNumber: matricule,
        address: newMember.city,
        role: 'member',
        status: 'active',
      });
      setCreatedCredentials({
        matricule,
        email: newMember.email,
        tempPassword,
        emailSent,
        mode: 'created',
      });
      setIsAddMemberModalOpen(false);
      setNewMember({
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        category: 'Architecte',
        memberTypeLetter: 'A',
        birthDate: '',
        matricule: '',
        city: 'Houmt Souk',
      });
    } catch (err) {
      console.error('Error adding member:', err);
      alert("Erreur lors de l'ajout du membre.");
    } finally {
      setIsSaving(false);
    }
  };

  const approveApplication = async (
    app: any,
    options: { trial?: boolean } = {}
  ): Promise<void> => {
    if (!can('members_manage')) return;
    if (!app.birthDate || !app.memberTypeLetter) {
      alert(
        'Cette demande ne contient pas la date de naissance ou le type de membre — impossible de générer le matricule AAJ. Demandez au candidat de soumettre une nouvelle demande.'
      );
      return;
    }
    const fullName = `${app.firstName || app.fullName} ${app.lastName || ''}`.trim();
    const confirmMessage = options.trial
      ? `Accorder un accès d'essai de 24h à ${fullName} ?\nUn compte adhérent sera créé et un email contenant le mot de passe temporaire lui sera envoyé. Le compteur de 24h démarre à sa première connexion.`
      : `Valider la demande de ${fullName} ?\nUn compte adhérent sera créé et un email contenant le mot de passe temporaire lui sera envoyé.`;
    if (!window.confirm(confirmMessage)) return;

    // Un compte existe déjà avec cet e-mail (membre actif, suspendu ou
    // archivé) : le backend refuserait la création (email_taken). On propose
    // plutôt de rattacher la demande au compte existant.
    const appEmail = String(app.email || '').trim().toLowerCase();
    const existingAccount = allUsers.find(
      (u: any) => String(u?.email || '').trim().toLowerCase() === appEmail
    );
    if (existingAccount) {
      await resolveApplicationWithExistingAccount(app, existingAccount);
      return;
    }

    setApprovingApplicationId(app.id);
    try {
      const existing = allUsers
        .map((u: any) => (u?.licenseNumber ? String(u.licenseNumber) : ''))
        .filter(Boolean);
      const idx = computeNextIndex(existing, app.birthDate, app.memberTypeLetter);
      const matricule = buildMatricule(app.birthDate, app.memberTypeLetter, idx);

      const typeEntry = memberTypesList.find((t) => t.letter === app.memberTypeLetter);
      const memberTypeLabel = typeEntry?.label || app.category || 'Architecte';

      const firstName = app.firstName || (app.fullName || '').split(/\s+/)[0] || '';
      const lastName = app.lastName || (app.fullName || '').split(/\s+/).slice(1).join(' ') || '';

      const { emailSent, tempPassword } = await adminCreateAccount({
        email: app.email,
        displayName: `${firstName} ${lastName}`.trim() || app.fullName || app.email,
        firstName,
        lastName,
        mobile: app.phone,
        category: memberTypeLabel,
        memberType: memberTypeLabel,
        memberTypeLetter: app.memberTypeLetter,
        birthDate: app.birthDate,
        licenseNumber: matricule,
        address: app.city,
        role: 'member',
        status: 'active',
        ...(options.trial ? { trialStartedAt: new Date().toISOString() } : {}),
      });

      await updateDoc(doc(db, 'membership_applications', app.id), {
        status: 'approved',
        licenseNumber: matricule,
      });

      setCreatedCredentials({
        matricule,
        email: app.email,
        tempPassword,
        emailSent,
        mode: 'approved',
      });
    } catch (err: any) {
      console.error('Error approving application:', err);
      if (err?.code === 'email_taken') {
        await resolveApplicationWithExistingAccount(app, null);
        return;
      }
      const base = options.trial
        ? "Erreur lors de l'octroi de l'essai de 24h."
        : 'Erreur lors de la validation de la demande.';
      alert(err?.message ? `${base}\n\nDétail : ${err.message}` : base);
    } finally {
      setApprovingApplicationId(null);
    }
  };

  /**
   * La demande correspond à un compte déjà présent (même e-mail). On ne crée
   * pas de doublon : on propose de restaurer le compte s'il est archivé, puis
   * de marquer la demande comme validée.
   */
  const resolveApplicationWithExistingAccount = async (app: any, account: any | null) => {
    const label = account ? getMemberLabel(account) : app.email;
    const isArchived = account?.status === 'archived';
    const statusLabel = account
      ? isArchived
        ? 'archivé'
        : account.status === 'suspended'
          ? 'suspendu'
          : 'actif'
      : null;
    const msg =
      `Un compte existe déjà avec l'adresse ${app.email}` +
      (account ? ` (${label}, compte ${statusLabel}` +
        (account.licenseNumber ? `, matricule ${account.licenseNumber}` : '') + ')' : '') +
      `.\n\nAucun nouveau compte ne sera créé.\n` +
      (isArchived
        ? 'Restaurer ce compte et marquer la demande comme validée ?'
        : 'Marquer la demande comme validée (rattachée au compte existant) ?');
    if (!window.confirm(msg)) return;
    setApprovingApplicationId(app.id);
    try {
      if (isArchived) {
        await updateDoc(doc(db, 'users', account.uid), { status: 'active', archivedAt: null });
      }
      await updateDoc(doc(db, 'membership_applications', app.id), { status: 'approved' });
      alert(
        isArchived
          ? `Compte de ${label} restauré et demande validée. Le membre peut se connecter avec son mot de passe habituel (ou « mot de passe oublié »).`
          : `Demande validée et rattachée au compte existant de ${label}.`
      );
    } catch (err: any) {
      console.error('Error resolving application with existing account:', err);
      alert(`Erreur lors du rattachement de la demande.${err?.message ? `\n\nDétail : ${err.message}` : ''}`);
    } finally {
      setApprovingApplicationId(null);
    }
  };

  const handleApproveApplication = (app: any) => approveApplication(app, { trial: false });
  const handleGrantTrialApplication = (app: any) => approveApplication(app, { trial: true });

  const handleRejectApplication = async (app: any) => {
    if (!can('members_manage')) return;
    if (!window.confirm(`Rejeter la demande de ${app.firstName || app.fullName} ?`)) return;
    setApprovingApplicationId(app.id);
    try {
      await updateDoc(doc(db, 'membership_applications', app.id), { status: 'rejected' });
    } catch (err) {
      console.error('Error rejecting application:', err);
      alert('Erreur lors du rejet de la demande.');
    } finally {
      setApprovingApplicationId(null);
    }
  };

  const getMemberLabel = (m: any) =>
    m?.displayName ||
    `${m?.firstName || ''} ${m?.lastName || ''}`.trim() ||
    m?.email ||
    'ce membre';

  const handleArchiveMember = async (targetMember: any) => {
    if (!can('members_manage')) return;
    if (targetMember.uid === user?.uid) {
      alert('Vous ne pouvez pas archiver votre propre compte.');
      return;
    }
    if (targetMember.role === 'super-admin') {
      alert('Les super-administrateurs ne peuvent pas être archivés.');
      return;
    }
    const memberLabel = getMemberLabel(targetMember);
    const confirmMessage =
      `Archiver ${memberLabel} ?\n\n` +
      `Le membre perdra l'accès à son compte mais toutes ses données (cotisations, historique) seront conservées. ` +
      `Vous pourrez le restaurer à tout moment depuis la vue « Archivés ».`;
    if (!window.confirm(confirmMessage)) return;
    try {
      await updateDoc(doc(db, 'users', targetMember.uid), {
        status: 'archived',
        archivedAt: new Date().toISOString(),
      });
      if (editingMember?.uid === targetMember.uid) {
        setEditingMember(null);
      }
    } catch (err) {
      console.error('Error archiving member:', err);
      alert("Erreur lors de l'archivage du membre.");
    }
  };

  const handleRestoreMember = async (targetMember: any) => {
    if (!can('members_manage')) return;
    const memberLabel = getMemberLabel(targetMember);
    if (!window.confirm(`Restaurer ${memberLabel} ?\n\nLe membre retrouvera l'accès à son compte.`))
      return;
    try {
      await updateDoc(doc(db, 'users', targetMember.uid), {
        status: 'active',
        archivedAt: null,
      });
      if (editingMember?.uid === targetMember.uid) {
        setEditingMember(null);
      }
    } catch (err) {
      console.error('Error restoring member:', err);
      alert('Erreur lors de la restauration du membre.');
    }
  };

  const handleDeleteMember = async (targetMember: any) => {
    if (!can('members_manage')) return;
    if (targetMember.uid === user?.uid) {
      alert('Vous ne pouvez pas supprimer votre propre compte.');
      return;
    }
    if (targetMember.role === 'super-admin') {
      alert('Les super-administrateurs ne peuvent pas être supprimés.');
      return;
    }
    const memberLabel = getMemberLabel(targetMember);
    const confirmMessage =
      `⚠️ SUPPRESSION DÉFINITIVE\n\n` +
      `Supprimer définitivement ${memberLabel} ?\n\n` +
      `Cette action est IRRÉVERSIBLE et effacera toutes les données (cotisations, historique, accès). ` +
      `Pour conserver l'historique, utilisez plutôt l'archivage.`;
    if (!window.confirm(confirmMessage)) return;
    if (!window.confirm(`Confirmer la suppression définitive de ${memberLabel} ?`)) return;
    try {
      await deleteDoc(doc(db, 'users', targetMember.uid));
      if (editingMember?.uid === targetMember.uid) {
        setEditingMember(null);
      }
      alert('Membre supprimé définitivement.');
    } catch (err) {
      console.error('Error deleting member:', err);
      alert('Erreur lors de la suppression du membre.');
    }
  };

  const handleContactAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsSaving(true);
    try {
      await addDoc(collection(db, 'contact_messages'), {
        userId: user.uid,
        userEmail: user.email,
        userName: userProfile?.displayName || user.email,
        subject: contactForm.subject,
        message: contactForm.message,
        fileBase64: newContactFile.base64,
        fileName: newContactFile.name,
        createdAt: serverTimestamp(),
        status: 'unread',
        replied: false,
      });
      alert("Votre message a été envoyé à l'administration.");
      setIsContactModalOpen(false);
      setContactForm({ subject: '', message: '' });
      setNewContactFile({ base64: '', name: '' });
    } catch (err) {
      console.error('Error sending message:', err);
      alert("Erreur lors de l'envoi du message.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateRole = async () => {
    if (!can('roles_manage')) return;
    const name = newRoleForm.name.trim();
    if (!name) {
      alert('Le nom du rôle est requis.');
      return;
    }
    const id = sanitizeRoleId(name);
    if (!id) {
      alert('Nom de rôle invalide.');
      return;
    }
    if (rolesList.some((r) => r.id === id)) {
      alert('Un rôle avec cet identifiant existe déjà.');
      return;
    }
    setIsSaving(true);
    try {
      const initialPerms: Record<string, boolean> = Object.fromEntries(
        ALL_PERMISSION_KEYS.map((k) => [k, false])
      );
      await setDoc(doc(db, 'roles', id), {
        id,
        name,
        description: newRoleForm.description.trim() || '',
        permissions: initialPerms,
        isSystem: false,
        isAllAccess: false,
        createdAt: serverTimestamp(),
      });
      setNewRoleForm({ name: '', description: '' });
      setIsAddRoleModalOpen(false);
    } catch (err: any) {
      console.error('Error creating role:', err);
      alert(`Erreur lors de la création du rôle.\n${err?.code || ''} ${err?.message || err}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmitProfileChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsSaving(true);
    try {
      await addDoc(collection(db, 'profile_updates'), {
        uid: user.uid,
        userEmail: user.email,
        ...profileForm,
        displayName: `${profileForm.firstName} ${profileForm.lastName}`,
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setIsRequestModalOpen(false);
      alert("Votre demande de modification a été soumise à l'administration pour validation.");
    } catch (err) {
      console.error('Error submitting profile update:', err);
      alert('Erreur lors de la soumission de la demande.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setUserProfile(null);
    } catch (err) {
      console.error('Logout Error:', err);
    }
  };

  if (loading) {
    return (
      <div className="pt-16 min-h-[90vh] flex items-center justify-center bg-white">
        <Loader2 className="animate-spin text-aaj-royal" size={48} />
      </div>
    );
  }

  if (user) {
    // ---- Navigation (menus Membre / Administration) ----
    const navBadges: NavBadges = {
      callsToDiscover,
      membershipPending: membershipApplications.filter(
        (a: any) => (a.status || 'pending') === 'pending'
      ).length,
      adsPending: adsPendingCount,
      profileRequestsPending: profileRequests.filter((r) => r.status === 'pending').length,
      jobsPending: jobItems.filter((j) => (j.status || 'pending') === 'pending').length,
      callApplicationsSubmitted: callApplications.filter((a) => a.status === 'submitted').length,
      adminMessagesUnread: adminMessages.filter((m) => m.status === 'unread').length,
      chatPendingApprovals,
      unescoPendingReview,
      cardReviewCount,
    };
    const navCtx = {
      can,
      canManageAds,
      badges: navBadges,
      isMember: isElectionsMember,
      canManageElections,
      canManageEvents,
      canManagePolls,
      canViewBoard,
    };
    const memberNav = buildMemberNav(navCtx);
    const adminNav = buildAdminNav(navCtx);
    const memberNavItems = flattenNav(memberNav);
    const adminNavItems = flattenNav(adminNav);
    const adminBadgeTotal = sumBadges(adminNav);

    // ---- Écran d'accueil ----
    const dashboardLayout: DashboardLayout =
      savedLayout ??
      (userProfile?.dashboardLayout
        ? normalizeLayout(userProfile.dashboardLayout, dashboardDefaults)
        : dashboardDefaults);
    const quickLinkOptions = [...memberNavItems, ...adminNavItems].filter(
      (it) => it.id !== 'dashboard'
    );
    const quickLinkItems = dashboardLayout.quickLinks
      .map((id) => quickLinkOptions.find((it) => it.id === id))
      .filter((it): it is NonNullable<typeof it> => !!it);
    const renderDashboardPreview = (
      layout: DashboardLayout,
      highlightId: WidgetId | null,
      decorate: (w: WidgetPlacement, node: ReactNode) => ReactNode,
      allWidgets = false
    ) => (
      <DashboardOverview
        preview
        highlightId={highlightId}
        decorateWidget={decorate}
        layout={layout}
        firstName={firstName}
        actions={dashboardActions}
        membership={membership}
        newsItems={newsItems}
        commissionPVs={commissionPVs}
        commissionColors={commissionColors}
        liveAds={liveAds}
        callItems={callItems}
        jobItems={jobItems}
        quickLinkItems={layout.quickLinks
          .map((id) => quickLinkOptions.find((it) => it.id === id))
          .filter((it): it is NonNullable<typeof it> => !!it)}
        can={allWidgets ? () => true : can}
        unescoPendingReview={unescoPendingReview}
        unescoStatusCounts={unescoStatusCounts}
        setActiveTab={() => {}}
        setSelectedCommune={() => {}}
        setSelectedNews={() => {}}
        onCustomize={() => {}}
      />
    );
    const saveMyLayout = async (layout: DashboardLayout) => {
      if (!user) return;
      const clean = normalizeLayout(layout, dashboardDefaults);
      await updateDoc(doc(db, 'users', user.uid), { dashboardLayout: clean });
      setSavedLayout(clean);
    };

    const firstName =
      userProfile?.firstName || userProfile?.displayName?.split(' ')[0] || 'Cher Confrère';
    const currentYear = new Date().getFullYear();
    const roleLabel =
      userProfile?.role === 'admin' || userProfile?.role === 'super-admin'
        ? 'Administrateur'
        : isPartnerAccount
          ? 'Partenaire'
          : userProfile?.role === 'representative'
            ? 'Représentant'
            : userProfile?.category || 'Membre';
    const membership: MembershipSummary = (() => {
      const base = { roleLabel, matricule: userProfile?.licenseNumber || null, year: currentYear };
      if (isPartnerAccount || isAdmin || isRepresentative || userProfile?.role === 'agent-administration') {
        return { ...base, statusLabel: 'Compte actif', tone: 'neutral' as const };
      }
      if (trialState === 'pre-use' || trialState === 'in-trial') {
        return { ...base, statusLabel: "Période d'essai", tone: 'warn' as const };
      }
      if (cotisationGraceReminder) {
        return { ...base, statusLabel: `À régler avant le 31 mars`, tone: 'warn' as const };
      }
      return isCotisationUpToDate(userProfile?.cotisations)
        ? { ...base, statusLabel: `Cotisation ${currentYear} à jour`, tone: 'ok' as const }
        : { ...base, statusLabel: 'Cotisation non réglée', tone: 'bad' as const };
    })();

    // « À traiter » : tout ce qui attend une action (membre puis gestion).
    const dashboardActions: DashboardAction[] = [];
    if (cotisationGraceReminder) {
      dashboardActions.push({
        id: 'cotisation',
        label: `Cotisation ${currentYear}`,
        detail: 'À régler avant le 31 mars',
        tone: 'warn',
        tab: 'settings',
      });
    }
    if (pendingUserRequests.some((r) => r.status === 'pending')) {
      dashboardActions.push({
        id: 'my-profile-request',
        label: 'Modification de profil',
        detail: "En cours d'examen par l'administration",
        tone: 'info',
        tab: 'settings',
      });
    }
    if (can('calls_view') && callsToDiscover > 0) {
      dashboardActions.push({
        id: 'calls',
        label: 'Appels à candidatures',
        detail: callsToDiscover > 1 ? 'Appels ouverts à découvrir' : 'Appel ouvert à découvrir',
        tone: 'info',
        tab: 'calls',
        count: callsToDiscover,
      });
    }
    for (const it of adminNavItems) {
      if (!it.badge) continue;
      dashboardActions.push({
        id: it.id,
        label: it.label,
        detail: 'Administration · en attente',
        tone: 'danger',
        tab: it.id,
        count: it.badge,
      });
    }

    // Recherche rapide : toutes les rubriques accessibles + actions.
    const paletteEntries: PaletteEntry[] = [
      ...memberNav.flatMap((g) =>
        g.items.map((it) => ({
          id: it.id,
          label: it.label,
          section: g.label || 'Espace membre',
          icon: it.icon,
          badge: it.badge,
          run: () => {
            setNavMode('member');
            selectTab(it.id);
          },
        }))
      ),
      ...adminNav.flatMap((g) =>
        g.items.map((it) => ({
          id: it.id,
          label: it.label,
          section: `Administration · ${g.label}`,
          icon: it.icon,
          badge: it.badge,
          run: () => selectTab(it.id),
        }))
      ),
      {
        id: 'customize',
        label: "Personnaliser l'écran d'accueil",
        section: 'Actions',
        icon: <Settings size={18} />,
        run: () => setCustomizeOpen(true),
      },
      {
        id: 'contact',
        label: "Contacter l'administration",
        section: 'Actions',
        icon: <MessageSquare size={18} />,
        run: () => setIsContactModalOpen(true),
      },
      {
        id: 'logout',
        label: 'Se déconnecter',
        section: 'Actions',
        icon: <LogOut size={18} />,
        run: () => handleLogout(),
      },
    ];

    // Sidebar inner content — defined once so it can be rendered either
    // inline (pinned, desktop) or inside a body-portal overlay (mobile or
    // auto-hidden). We portal the overlay because the `fixed` positioning
    // gets anchored to the nearest transformed ancestor when rendered
    // inside the normal page flow.
    const renderSidebar = (overlay: boolean) => (
      <MemberSidebar
        memberGroups={memberNav}
        adminGroups={adminNav}
        adminBadgeTotal={adminBadgeTotal}
        mode={navMode}
        onModeChange={setNavMode}
        activeTab={activeTab}
        onSelect={(id) => selectTab(id)}
        pinned={sidebarPinned}
        onTogglePinned={toggleSidebarPinned}
        onClose={overlay ? () => setSidebarOpen(false) : undefined}
        onOpenSearch={() => {
          setSidebarOpen(false);
          setPaletteOpen(true);
        }}
        onContact={() => {
          setIsContactModalOpen(true);
          setSidebarOpen(false);
        }}
        footer={<AdSidebarSlot ads={liveAds} />}
      />
    );

    const toolbarStart = (
      <>
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          aria-label="Ouvrir le menu de l'espace adhérent"
          title="Menu de l'espace adhérent"
          className={`relative h-9 shrink-0 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-aaj-border bg-white text-[13px] font-semibold text-aaj-dark hover:bg-slate-50 ${
            sidebarPinned ? 'lg:hidden' : ''
          }`}
        >
          <PanelLeftOpen size={16} />
          <span className="hidden sm:inline">Menu</span>
          {navBadges.callsToDiscover + adminBadgeTotal > 0 && (
            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-600 ring-2 ring-white" aria-hidden="true" />
          )}
        </button>
        <span
          className="hidden sm:block min-w-0 max-w-[11rem] truncate text-[13px] font-bold text-aaj-dark"
          title={`Espace adhérent — ${userProfile?.displayName || 'Cher Confrère'}`}
        >
          {userProfile?.displayName || 'Cher Confrère'}
        </span>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden 2xl:flex flex-1 min-w-0 max-w-sm h-9 items-center gap-2 px-3 rounded-lg border border-aaj-border bg-slate-50 text-[13px] text-aaj-gray hover:bg-white hover:border-aaj-royal/50"
        >
          <Search size={15} aria-hidden="true" />
          <span className="flex-1 text-left truncate">Rechercher…</span>
          <kbd className="text-[10px] font-semibold border border-aaj-border rounded px-1.5 py-0.5 bg-white">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          aria-label="Rechercher (Ctrl K)"
          title="Rechercher (Ctrl K)"
          className="2xl:hidden w-9 h-9 shrink-0 rounded-lg border border-aaj-border flex items-center justify-center text-aaj-dark hover:bg-slate-50"
        >
          <Search size={16} />
        </button>
      </>
    );

    const toolbarEnd = (
      <>
        <span
          className={`hidden 2xl:inline-flex items-center h-7 px-2.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${
            membership.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : membership.tone === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : membership.tone === 'bad'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-aaj-soft border-aaj-royal/20 text-aaj-royal'
          }`}
        >
          {membership.tone === 'neutral' ? roleLabel : membership.statusLabel}
        </span>
        {isAndroidAppShell() && (
          <Link
            to="/scanner-connexion"
            aria-label="Connecter un ordinateur"
            title="Connecter un ordinateur"
            className="h-9 px-3 rounded-lg border border-aaj-border flex items-center gap-2 text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal text-[10px] font-black uppercase tracking-[1.5px]"
          >
            <MonitorSmartphone size={16} aria-hidden="true" />
            PC
          </Link>
        )}
        {!isMobileApp() && (
          <Link
            to="/application"
            aria-label="Application mobile"
            title="Application mobile"
            className="hidden sm:flex w-9 h-9 rounded-lg border border-aaj-border items-center justify-center text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal"
          >
            <Smartphone size={16} aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          onClick={handleLogout}
          aria-label="Se déconnecter"
          title="Se déconnecter"
          className="w-9 h-9 rounded-lg border border-aaj-border flex items-center justify-center text-red-600 hover:bg-red-50 transition-colors"
        >
          <LogOut size={16} />
        </button>
      </>
    );

    return (
      <div className="pt-16 bg-white">
        {mustChangePassword && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-aaj-dark/95 backdrop-blur-sm" />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative bg-white w-full max-w-md shadow-2xl rounded overflow-hidden"
            >
              <div className="p-8 border-b border-aaj-border bg-slate-50">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-aaj-soft rounded flex items-center justify-center text-aaj-royal flex-shrink-0 border border-aaj-royal/10">
                    <KeyRound size={24} />
                  </div>
                  <div>
                    <h3 className="text-lg font-black uppercase tracking-tight text-aaj-dark">
                      Changement de mot de passe requis
                    </h3>
                    <p className="text-[11px] text-aaj-gray font-bold uppercase tracking-widest mt-2 leading-relaxed">
                      Votre mot de passe temporaire doit être remplacé avant de continuer.
                    </p>
                  </div>
                </div>
              </div>
              <form onSubmit={handleForcedPasswordChange} className="p-8 space-y-6">
                {forcePwdError && (
                  <div className="p-4 bg-red-50 text-red-600 rounded border border-red-100 text-[11px] font-bold uppercase tracking-wider flex items-center gap-3">
                    <XCircle size={16} />
                    {forcePwdError}
                  </div>
                )}
                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray ml-1">
                    Nouveau mot de passe
                  </label>
                  <PasswordInput
                    value={forcePwdForm.password}
                    onChange={(e) => setForcePwdForm({ ...forcePwdForm, password: e.target.value })}
                    minLength={6}
                    required
                    autoFocus
                    className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-4 focus:outline-none focus:ring-1 focus:ring-aaj-royal focus:bg-white transition-all text-sm font-medium"
                    placeholder="••••••••"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray ml-1">
                    Confirmer le mot de passe
                  </label>
                  <PasswordInput
                    value={forcePwdForm.confirm}
                    onChange={(e) => setForcePwdForm({ ...forcePwdForm, confirm: e.target.value })}
                    minLength={6}
                    required
                    className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-4 focus:outline-none focus:ring-1 focus:ring-aaj-royal focus:bg-white transition-all text-sm font-medium"
                    placeholder="••••••••"
                  />
                </div>
                <button
                  type="submit"
                  disabled={forcePwdSubmitting}
                  className="w-full bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal transition-all active:scale-[0.98] flex items-center justify-center gap-3"
                >
                  {forcePwdSubmitting ? (
                    <Loader2 className="animate-spin" size={20} />
                  ) : (
                    <>
                      <Save size={16} />
                      Enregistrer et continuer
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full text-[10px] font-black uppercase tracking-[3px] text-aaj-gray hover:text-aaj-dark transition-colors py-2"
                >
                  Se déconnecter
                </button>
              </form>
            </motion.div>
          </div>
        )}
        {showWelcomeBanner && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm" />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative bg-white w-full max-w-lg shadow-2xl rounded overflow-hidden"
            >
              <div className="p-8 border-b border-aaj-border bg-gradient-to-br from-aaj-soft to-white">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-aaj-royal/10 rounded flex items-center justify-center text-aaj-royal flex-shrink-0">
                    <Clock size={24} />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block">
                      Accès d&apos;essai gratuit — {trialLabel}
                    </span>
                    <h3 className="text-xl font-black uppercase tracking-tight text-aaj-dark mt-1">
                      Bienvenue sur la plateforme AAJ
                    </h3>
                    {trialExpiresAtMs !== null && trialState === 'in-trial' && (() => {
                      const remainingMs = trialExpiresAtMs - Date.now();
                      const hours = Math.max(0, Math.floor(remainingMs / 3_600_000));
                      const minutes = Math.max(
                        0,
                        Math.floor((remainingMs % 3_600_000) / 60_000)
                      );
                      const days = Math.floor(hours / 24);
                      return (
                        <p className="mt-2 text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                          Temps restant :{' '}
                          {days >= 1
                            ? `${days} jour${days > 1 ? 's' : ''} ${hours % 24}h`
                            : `${hours}h ${String(minutes).padStart(2, '0')}min`}
                        </p>
                      );
                    })()}
                  </div>
                </div>
              </div>
              <div className="p-8 space-y-5 text-sm text-aaj-dark">
                <p className="leading-relaxed">
                  Pour continuer après cette période, merci de régler votre cotisation
                  annuelle :
                </p>
                <PaymentContacts comite={comite} />
                <button
                  type="button"
                  onClick={() => setWelcomeBannerDismissed(true)}
                  className="w-full bg-aaj-dark text-white py-3 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal transition-all active:scale-[0.98]"
                >
                  J&apos;ai compris — accéder à la plateforme
                </button>
              </div>
            </motion.div>
          </div>
        )}
        {(trialState === 'expired' || cotisationBlocked) && (
          <div className="fixed inset-0 z-[180] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-aaj-dark/95 backdrop-blur-sm" />
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="relative bg-white w-full max-w-lg shadow-2xl rounded max-h-[94vh] overflow-y-auto"
            >
              <div className="p-8 border-b border-aaj-border bg-red-50/60">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-red-100 rounded flex items-center justify-center text-red-600 flex-shrink-0">
                    <XCircle size={24} />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-[3px] text-red-600 font-black block">
                      {cotisationBlocked
                        ? `Cotisation ${new Date().getFullYear()} non réglée`
                        : <>Période d&apos;essai expirée</>}
                    </span>
                    <h3 className="text-xl font-black uppercase tracking-tight text-aaj-dark mt-1">
                      Cotisation requise pour continuer
                    </h3>
                    <p className="text-[11px] text-aaj-gray font-bold uppercase tracking-widest mt-2 leading-relaxed">
                      {cotisationBlocked ? (
                        <>
                          L&apos;espace adhérents est réservé aux membres à jour de leur
                          cotisation. Réglez votre cotisation {new Date().getFullYear()} pour
                          réactiver votre accès.
                        </>
                      ) : (
                        <>
                          Votre accès d&apos;essai ({trialLabel}) est terminé. Réglez votre
                          cotisation annuelle pour réactiver votre compte.
                        </>
                      )}
                    </p>
                  </div>
                </div>
              </div>
              <div className="p-8 space-y-5 text-sm text-aaj-dark">
                <PaymentContacts comite={comite} />
                {/* Paiement déjà fait : le déclarer pour que le trésorier le valide. */}
                <PaymentDeclarationBox userProfile={userProfile} />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full bg-aaj-dark text-white py-3 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal transition-all active:scale-[0.98] flex items-center justify-center gap-3"
                >
                  <LogOut size={16} /> Se déconnecter
                </button>
              </div>
            </motion.div>
          </div>
        )}
        <div className="w-full px-3 sm:px-4 md:px-6 lg:px-8 xl:px-10 py-4 md:py-6">
          {cotisationGraceReminder && (
            <div className="mb-4 p-4 rounded border border-amber-200 bg-amber-50 text-amber-900 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
              <Clock size={18} className="flex-shrink-0" />
              <p className="text-[11px] font-black uppercase tracking-widest leading-relaxed">
                Cotisation {new Date().getFullYear()} à régler avant le 31 mars — passé
                ce délai, l&apos;accès à l&apos;espace adhérents sera suspendu.
              </p>
              {comite.members.some((m) => m.treasurer && m.phone && sitsThisYear(m, comite.mandate)) && (
                <p className="sm:ml-auto text-[11px] font-bold">
                  {comite.members
                    .filter((m) => m.treasurer && m.phone && sitsThisYear(m, comite.mandate))
                    .map((m) => `${m.name} : ${m.phone}`)
                    .join(' · ')}
                </p>
              )}
            </div>
          )}
          {/* Barre d'outils (menu, recherche, statut, actions) : injectée dans
              la Navbar quand elle fournit ses emplacements, sinon affichée ici. */}
          {navSlots ? (
            <>
              {createPortal(toolbarStart, navSlots.start)}
              {createPortal(toolbarEnd, navSlots.end)}
            </>
          ) : (
            <div className="flex items-center gap-2 mb-6 pb-3 border-b border-aaj-border">
              <div className="flex-1 min-w-0 flex items-center gap-2">{toolbarStart}</div>
              {toolbarEnd}
            </div>
          )}

          <div className="flex gap-8 xl:gap-10 items-start">
            {/* Barre latérale fixe sur grand écran quand elle est épinglée ;
                sinon (mobile ou désépinglée) elle s'ouvre en surimpression
                via le portail plus bas. */}
            {sidebarPinned && (
              <aside className="hidden lg:block w-64 xl:w-72 shrink-0 sticky top-20 max-h-[calc(100vh-6rem)] overflow-y-auto pr-1 pb-6">
                {renderSidebar(false)}
              </aside>
            )}

            <main className="flex-1 min-w-0 space-y-12">
              <Suspense fallback={<TabLoader />}>
              <AnimatePresence mode="wait">
                {activeTab === 'dashboard' && can('dashboard_view') && (
                  <motion.div
                    key="dashboard"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <DashboardOverview
                      layout={dashboardLayout}
                      firstName={firstName}
                      actions={dashboardActions}
                      membership={membership}
                      newsItems={newsItems}
                      commissionPVs={commissionPVs}
                      commissionColors={commissionColors}
                      liveAds={liveAds}
                      callItems={callItems}
                      jobItems={jobItems}
                      quickLinkItems={quickLinkItems}
                      can={can}
                      unescoPendingReview={unescoPendingReview}
                      unescoStatusCounts={unescoStatusCounts}
                      setActiveTab={(tab) => selectTab(tab)}
                      setSelectedCommune={setSelectedCommune}
                      setSelectedNews={setSelectedNews}
                      onCustomize={() => setCustomizeOpen(true)}
                    />
                  </motion.div>
                )}

                {activeTab === 'annuaire' && can('annuaire_view') && (
                  <motion.div
                    key="annuaire"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <MemberDirectory members={annuaireMembers} />
                  </motion.div>
                )}

                {activeTab === 'commissions' && can('commissions_view') && (
                  <motion.div
                    key="commissions"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <CommissionsView
                      pvs={commissionPVs}
                      can={can}
                      selectedCommune={selectedCommune}
                      setSelectedCommune={setSelectedCommune}
                      showArchived={showArchivedPVs}
                      setShowArchived={setShowArchivedPVs}
                      commissionColors={commissionColors}
                      commissionTypesList={commissionTypesList}
                      openFilePreview={openFilePreview}
                    />
                  </motion.div>
                )}

                {activeTab === 'news-history' && (
                  <motion.div
                    key="news-history"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <div className="flex justify-between items-center mb-8 pb-4 border-b border-aaj-border">
                      <h2 className="text-2xl font-black uppercase tracking-tighter">
                        Historique des Annonces Internes
                      </h2>
                      <button
                        onClick={() => setActiveTab('dashboard')}
                        className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal flex items-center gap-2 border border-aaj-border px-4 py-2 rounded"
                      >
                        <LayoutDashboard size={14} /> Retour Dashboard
                      </button>
                    </div>

                    <div className="max-w-2xl mx-auto space-y-6">
                      {newsItems.map((item, idx) => (
                        <NewsPostCard
                          key={item.id || idx}
                          item={item}
                          onClick={() => setSelectedNews(item)}
                        />
                      ))}
                      {newsItems.length === 0 && (
                        <div className="p-12 border border-dashed border-aaj-border rounded text-center opacity-50">
                          <p className="text-xs font-black uppercase tracking-widest text-aaj-gray">
                            Aucune annonce dans l&apos;historique
                          </p>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {activeTab === 'bibliotheque' && can('library_view') && (
                  <motion.div
                    key="bibliotheque"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <LibraryView docs={libraryDocs} />
                  </motion.div>
                )}

                {can('library_manage') && activeTab === 'admin-documents' && (
                  <motion.div
                    key="admin-documents"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <LibraryAdmin docs={libraryDocs} can={can} />
                  </motion.div>
                )}

                {activeTab === 'admin-chat' && can('chat_manage') && (
                  <motion.div
                    key="admin-chat"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <div>
                      <h2 className="text-2xl font-black uppercase tracking-tighter mb-2">
                        Modération des Discussions
                      </h2>
                      <p className="text-[11px] text-aaj-gray font-bold uppercase tracking-[2px]">
                        Approuvez ou rejetez les demandes de canaux soumises par les adhérents.
                      </p>
                    </div>
                    {user?.uid && (
                      <Suspense fallback={<TabLoader />}>
                        <ChannelApprovals currentUid={user.uid} />
                      </Suspense>
                    )}
                  </motion.div>
                )}

                {activeTab === 'documents' && can('messages_send') && (
                  <motion.div
                    key="documents"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <MemberMessages messages={userMessages} onContact={() => setIsContactModalOpen(true)} />
                  </motion.div>
                )}

                {activeTab === 'settings' && (
                  <motion.div
                    key="settings"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <ProfileTab
                      userProfile={userProfile}
                      pendingUserRequests={pendingUserRequests}
                      onRequestChange={() => setIsRequestModalOpen(true)}
                      onPhotoSelected={handleUpdatePhoto}
                    />
                    {can('dashboard_view') && (
                      <section
                        id="mon-ecran-accueil"
                        className="border border-aaj-border rounded-xl p-5 sm:p-8 bg-white"
                      >
                        <DashboardSettingsPanel
                          title="Mon écran d'accueil"
                          description="Choisissez les widgets affichés sur votre page d'accueil, leur ordre, leur largeur et vos raccourcis."
                          initial={dashboardLayout}
                          resetTo={dashboardDefaults}
                          onSave={saveMyLayout}
                          can={can}
                          quickLinkOptions={quickLinkOptions}
                          renderPreview={renderDashboardPreview}
                        />
                      </section>
                    )}
                  </motion.div>
                )}

                {/* Admin Sections */}
                {activeTab === 'admin-members' && can('members_manage') && (
                  <motion.div
                    key="admin-members"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <MembersAdmin
                      allUsers={allUsers}
                      setAllUsers={setAllUsers}
                      membershipApplications={membershipApplications}
                      rolesList={rolesList}
                      memberTypesList={memberTypesList}
                      villesList={villesList}
                      can={can}
                      currentUid={user?.uid}
                      currentUserName={userProfile?.displayName}
                      approvingApplicationId={approvingApplicationId}
                      onApproveApplication={handleApproveApplication}
                      onGrantTrialApplication={handleGrantTrialApplication}
                      onRejectApplication={handleRejectApplication}
                      onAddMember={() => setIsAddMemberModalOpen(true)}
                      onEditMember={openMemberEditor}
                      onArchiveMember={handleArchiveMember}
                      onRestoreMember={handleRestoreMember}
                      onDeleteMember={handleDeleteMember}
                    />
                  </motion.div>
                )}

                {activeTab === 'admin-roles' && can('roles_manage') && (
                  <motion.div
                    key="admin-roles"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <RolesAdmin
                      allUsers={allUsers}
                      rolesList={rolesList}
                      setRolesList={setRolesList}
                      can={can}
                      currentUid={user?.uid}
                      onAddRole={() => setIsAddRoleModalOpen(true)}
                    />
                  </motion.div>
                )}

                {activeTab === 'admin-config' && can('config_manage') && (
                  <motion.div
                    key="admin-config"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-10"
                  >
                    <ConfigAdmin
                      villesList={villesList}
                      setVillesList={setVillesList}
                      newsCategoriesList={newsCategoriesList}
                      setNewsCategoriesList={setNewsCategoriesList}
                      memberTypesList={memberTypesList}
                      setMemberTypesList={setMemberTypesList}
                      commissionTypesList={commissionTypesList}
                      setCommissionTypesList={setCommissionTypesList}
                      commissionColors={commissionColors}
                      setCommissionColors={setCommissionColors}
                      can={can}
                      isSuperAdmin={isSuperAdmin}
                      userEmail={user?.email}
                    />

                    <section className="border border-aaj-border rounded-xl p-5 sm:p-8 bg-white">
                      <DashboardSettingsPanel
                        title="Écran d'accueil par défaut des adhérents"
                        description="Disposition proposée à tous les adhérents qui n'ont pas personnalisé leur accueil. Chacun peut ensuite l'adapter depuis Mon profil."
                        initial={dashboardDefaults}
                        resetTo={DEFAULT_DASHBOARD_LAYOUT}
                        resetLabel="Revenir à la disposition d'origine"
                        onSave={async (layout) => {
                          await saveDashboardDefaults(layout);
                          setDashboardDefaults(normalizeLayout(layout));
                        }}
                        can={can}
                        quickLinkOptions={quickLinkOptions}
                        showAll
                        renderPreview={(layout, hl, deco) => renderDashboardPreview(layout, hl, deco, true)}
                      />
                    </section>
                  </motion.div>
                )}

                {activeTab === 'admin-partners' && can('partners_manage') && (
                  <motion.div
                    key="admin-partners"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <PartnersAdmin partners={partnersList} can={can} focusId={notifOpenId} />
                  </motion.div>
                )}

                {activeTab === 'partner-ads' && can('ads_submit') && user && (
                  <motion.div
                    key="partner-ads"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                  >
                    <PartnerAdsPortal uid={user.uid} />
                  </motion.div>
                )}

                {activeTab === 'admin-ads' && can('ads_manage') && (
                  <motion.div
                    key="admin-ads"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                  >
                    <AdsAdmin canCreateAccounts={can('accounts_create')} />
                  </motion.div>
                )}

                {activeTab === 'admin-messages' && can('messages_inbox') && (
                  <motion.div
                    key="admin-messages"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <AdminInbox messages={adminMessages} setMessages={setAdminMessages} can={can} />
                  </motion.div>
                )}
                {activeTab === 'admin-commissions' && isRepresentative && (
                  <motion.div
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <CommissionPublishForm can={can} commissionTypesList={commissionTypesList} />
                  </motion.div>
                )}

                {activeTab === 'jobs' && can('jobs_view') && (
                  <motion.div
                    key="jobs"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <JobsView jobs={jobItems} can={can} onPublish={() => selectTab('publish-job')} />
                  </motion.div>
                )}

                {activeTab === 'publish-job' && can('jobs_create') && (
                  <motion.div
                    key="publish-job"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <JobPublishForm can={can} user={user} userProfile={userProfile} villesList={villesList} onBack={() => selectTab('jobs')} />
                  </motion.div>
                )}

                {activeTab === 'admin-jobs' && can('jobs_manage') && (
                  <motion.div
                    key="admin-jobs"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <JobsAdmin jobs={jobItems} can={can} />
                  </motion.div>
                )}

                {activeTab === 'calls' && can('calls_view') && (
                  <motion.div
                    key="calls"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <CallsView
                      calls={callItems}
                      applications={callApplications}
                      can={can}
                      user={user}
                      userProfile={userProfile}
                      onChanged={refreshCalls}
                      initialOpenId={notifOpenId}
                      onCreate={() => selectTab('admin-calls', { new: '1' })}
                    />
                  </motion.div>
                )}

                {activeTab === 'elections' && isElectionsMember && (
                  <motion.div
                    key="elections"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <ElectionsView initialOpenId={notifOpenId} />
                  </motion.div>
                )}

                {activeTab === 'admin-elections' && canManageElections && (
                  <motion.div
                    key="admin-elections"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <ElectionsAdmin initialOpenId={notifOpenId} />
                  </motion.div>
                )}

                {activeTab === 'events' && isElectionsMember && (
                  <motion.div
                    key="events"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <EventsView />
                  </motion.div>
                )}

                {activeTab === 'admin-events' && canManageEvents && (
                  <motion.div
                    key="admin-events"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <EventsAdmin />
                  </motion.div>
                )}

                {activeTab === 'polls' && isElectionsMember && (
                  <motion.div
                    key="polls"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <PollsView initialOpenId={notifOpenId} />
                  </motion.div>
                )}

                {activeTab === 'admin-polls' && canManagePolls && (
                  <motion.div
                    key="admin-polls"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <PollsAdmin />
                  </motion.div>
                )}

                {activeTab === 'my-card' && isElectionsMember && (
                  <motion.div
                    key="my-card"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <MemberCardView userProfile={userProfile} />
                  </motion.div>
                )}

                {activeTab === 'admin-board' && canViewBoard && (
                  <motion.div
                    key="admin-board"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <BoardDashboard />
                  </motion.div>
                )}

                {activeTab === 'admin-calls' && can('calls_manage') && (
                  <motion.div
                    key="admin-calls"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <CallsAdmin
                      calls={callItems}
                      applications={callApplications}
                      user={user}
                      userProfile={userProfile}
                      onChanged={refreshCalls}
                      startNew={searchParams.get('new') === '1'}
                      onStartNewHandled={() => {
                        const next = new URLSearchParams(window.location.search);
                        next.delete('new');
                        setSearchParams(next, { replace: true });
                      }}
                    />
                  </motion.div>
                )}

                {activeTab === 'admin-profile-requests' && can('profileRequests_manage') && (
                  <motion.div
                    key="admin-profile-requests"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <ProfileRequestsAdmin profileRequests={profileRequests} can={can} />
                  </motion.div>
                )}

                {activeTab === 'admin-news' && can('news_manage') && (
                  <motion.div
                    key="admin-news"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-8"
                  >
                    <NewsAdmin
                      newsItems={newsItems}
                      newsCategoriesList={newsCategoriesList}
                      can={can}
                      user={user}
                      userProfile={userProfile}
                    />
                  </motion.div>
                )}
                {activeTab === 'admin-page-home' && can('config_manage') && (
                  <Suspense fallback={<TabLoader />}>
                    <HomePageEditor />
                  </Suspense>
                )}
                {activeTab === 'admin-comite' && can('config_manage') && (
                  <Suspense fallback={<TabLoader />}>
                    <ComiteEditor members={allUsers} />
                  </Suspense>
                )}
                {activeTab === 'admin-page-about' && can('config_manage') && (
                  <Suspense fallback={<TabLoader />}>
                    <AboutPageEditor />
                  </Suspense>
                )}
                {activeTab === 'admin-page-partners' && can('config_manage') && (
                  <Suspense fallback={<TabLoader />}>
                    <PartnersPageEditor />
                  </Suspense>
                )}
                {activeTab === 'member-partners' && can('partners_view') && (
                  <motion.div
                    key="member-partners"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="space-y-12"
                  >
                    <PartnersView partners={partnersList} ads={liveAds} />
                  </motion.div>
                )}

                {activeTab === 'unesco' && can('unesco_view') && (
                  <motion.div
                    key="unesco"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                  >
                    <Suspense fallback={<TabLoader />}>
                      <UnescoMemberView canSubmit={can('unesco_permits_submit') || isAdmin} initialPermitId={notifOpenId} />
                    </Suspense>
                  </motion.div>
                )}

                {activeTab === 'admin-unesco' && can('unesco_manage') && (
                  <motion.div
                    key="admin-unesco"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                  >
                    <Suspense fallback={<TabLoader />}>
                      <UnescoAdminParams />
                    </Suspense>
                  </motion.div>
                )}

                {activeTab === 'admin-unesco-requests' &&
                  (can('unesco_requests_manage') || can('unesco_permits_review')) && (
                    <motion.div
                      key="admin-unesco-requests"
                      initial={{ opacity: 0, x: 10 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                    >
                      <Suspense fallback={<TabLoader />}>
                        <UnescoAdminRequests initialOpenId={notifOpenId} />
                      </Suspense>
                    </motion.div>
                  )}
                {activeTab === 'admin-card-logins' && can('members_manage') && (
                  <motion.div
                    key="admin-card-logins"
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                  >
                    <Suspense fallback={<TabLoader />}>
                      <CardLoginAdmin />
                    </Suspense>
                  </motion.div>
                )}
              </AnimatePresence>
              </Suspense>
            </main>
          </div>
        </div>

        {/* Photo Cropper Modal — recadrage / zoom avant upload */}
        <AnimatePresence>
          <PhotoCropperModal
            file={pendingCropFile}
            onCancel={() => setPendingCropFile(null)}
            onConfirm={handleCroppedPhotoConfirm}
          />
        </AnimatePresence>

        {/* Profile Change Request Modal */}
        <AnimatePresence>
          {isRequestModalOpen && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsRequestModalOpen(false)}
                className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="relative w-full max-w-2xl bg-white rounded shadow-2xl overflow-hidden"
              >
                <div className="p-8 border-b border-aaj-border flex justify-between items-center bg-slate-50">
                  <div>
                    <h3 className="text-xl font-black uppercase tracking-tight">
                      Demande de Modification
                    </h3>
                    <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-1">
                      Vos modifications seront soumises à approbation
                    </p>
                  </div>
                  <button
                    onClick={() => setIsRequestModalOpen(false)}
                    className="text-aaj-gray hover:text-aaj-dark transition-colors"
                  >
                    <XCircle size={24} />
                  </button>
                </div>

                <form onSubmit={handleSubmitProfileChange}>
                  <div className="p-8 space-y-8 max-h-[60vh] overflow-y-auto">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          Prénom
                        </label>
                        <input
                          type="text"
                          value={profileForm.firstName}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, firstName: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold uppercase focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                          required
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          Nom
                        </label>
                        <input
                          type="text"
                          value={profileForm.lastName}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, lastName: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold uppercase focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          Mobile / WhatsApp
                        </label>
                        <input
                          type="tel"
                          value={profileForm.mobile}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, mobile: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          Email de contact
                        </label>
                        <input
                          type="email"
                          value={profileForm.email}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, email: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          Catégorie
                        </label>
                        <select
                          value={profileForm.category}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, category: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold uppercase focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                        >
                          {memberCategoryOptions(profileForm.category).map((label) => (
                            <option key={label} value={label}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                          {profileForm.category === 'Architecte'
                            ? 'Matricule AAJ'
                            : 'Matricule Étudiant'}
                        </label>
                        <input
                          type="text"
                          value={profileForm.licenseNumber}
                          onChange={(e) =>
                            setProfileForm({ ...profileForm, licenseNumber: e.target.value })
                          }
                          className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold uppercase focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
                        Adresse professionnelle
                      </label>
                      <textarea
                        rows={2}
                        value={profileForm.address}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, address: e.target.value })
                        }
                        className="w-full bg-slate-50 border border-aaj-border rounded px-5 py-3 text-xs font-bold uppercase focus:bg-white focus:outline-none focus:ring-1 focus:ring-aaj-royal resize-none"
                      ></textarea>
                    </div>
                  </div>

                  <div className="p-8 bg-slate-50 border-t border-aaj-border flex justify-end gap-4">
                    <button
                      type="button"
                      onClick={() => setIsRequestModalOpen(false)}
                      className="px-8 py-3 rounded text-[11px] font-black uppercase tracking-widest hover:bg-slate-200 transition-colors"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="bg-aaj-dark text-white px-8 py-3 rounded text-[11px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center gap-3 shadow-lg shadow-aaj-dark/20"
                    >
                      {isSaving ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Save size={16} />
                      )}
                      Soumettre la demande
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Edit Member Modal */}
        <AnimatePresence>
          {editingMember && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setEditingMember(null)}
                className="absolute inset-0 bg-aaj-dark/80 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                className="relative w-full max-w-4xl max-h-[90vh] bg-white rounded shadow-2xl overflow-hidden flex flex-col"
              >
                <div className="p-8 border-b border-aaj-border flex justify-between items-center bg-slate-50">
                  <div>
                    <div className="flex items-center gap-3">
                      <h3 className="text-xl font-black uppercase tracking-tight">
                        Fiche Adhérent
                      </h3>
                      {editingMember.status === 'archived' && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 text-[9px] font-black uppercase tracking-widest border border-slate-300">
                          <Trash2 size={10} /> Archivé
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-1">
                      Édition de : {editingMember.firstName} {editingMember.lastName}
                    </p>
                  </div>
                  <button
                    onClick={() => setEditingMember(null)}
                    className="text-aaj-gray hover:text-aaj-dark transition-colors"
                  >
                    <X size={24} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar p-8 space-y-10">
                  {/* Informations personnelles */}
                  <section className="space-y-4">
                    <h4 className="text-[11px] font-black uppercase tracking-widest text-aaj-dark border-b border-aaj-border pb-2">
                      Informations personnelles
                    </h4>
                    <div className="grid grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Prénom
                        </label>
                        <input
                          type="text"
                          value={editingMember.firstName || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, firstName: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Nom
                        </label>
                        <input
                          type="text"
                          value={editingMember.lastName || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, lastName: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Email
                        </label>
                        <input
                          type="email"
                          value={editingMember.email || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, email: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Téléphone
                        </label>
                        <input
                          type="tel"
                          value={editingMember.mobile || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, mobile: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Catégorie
                        </label>
                        <select
                          value={editingMember.category || 'Architecte'}
                          onChange={(e) => {
                            const t = memberTypesList.find((x) => x.label === e.target.value);
                            setEditingMember({
                              ...editingMember,
                              category: e.target.value,
                              memberType: e.target.value,
                              ...(t ? { memberTypeLetter: t.letter } : {}),
                            });
                          }}
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
                        >
                          {memberCategoryOptions(editingMember.category).map((label) => (
                            <option key={label} value={label}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Matricule
                        </label>
                        <input
                          type="text"
                          value={editingMember.licenseNumber || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, licenseNumber: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-2 col-span-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Ville / Adresse
                        </label>
                        <input
                          type="text"
                          value={editingMember.address || ''}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, address: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Rôle & Statut */}
                  <section className="space-y-4">
                    <h4 className="text-[11px] font-black uppercase tracking-widest text-aaj-dark border-b border-aaj-border pb-2">
                      Rôle & Statut
                    </h4>
                    <div className="grid grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Rôle
                        </label>
                        <select
                          value={editingMember.role || 'member'}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, role: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
                        >
                          <option value="member">Membre Standard</option>
                          <option value="representative">Représentant Association</option>
                          <option value="admin">Administrateur (Bureau)</option>
                          <option value="super-admin">Super Admin</option>
                        </select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Statut
                        </label>
                        <select
                          value={editingMember.status || 'active'}
                          onChange={(e) =>
                            setEditingMember({ ...editingMember, status: e.target.value })
                          }
                          className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
                        >
                          <option value="active">Actif</option>
                          <option value="suspended">Suspendu</option>
                          <option value="pending">En attente</option>
                        </select>
                      </div>
                    </div>
                  </section>

                  {/* Cotisations */}
                  <section className="space-y-4">
                    <div className="flex justify-between items-center border-b border-aaj-border pb-2">
                      <h4 className="text-[11px] font-black uppercase tracking-widest text-aaj-dark">
                        Cotisations annuelles
                      </h4>
                      <span className="text-[9px] text-aaj-gray font-bold uppercase tracking-widest">
                        Année en cours : {currentYearLabel}
                      </span>
                    </div>

                    <div className="border border-aaj-border rounded overflow-hidden">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-slate-50 border-b border-aaj-border">
                          <tr>
                            <th className="p-3 w-10 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              <input
                                type="checkbox"
                                checked={
                                  editSelectedYears.length > 0 &&
                                  editSelectedYears.length ===
                                    getCotisationYears(editingMember).length
                                }
                                onChange={(e) => {
                                  if (e.target.checked)
                                    setEditSelectedYears(getCotisationYears(editingMember));
                                  else setEditSelectedYears([]);
                                }}
                              />
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              Année
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              Statut
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              Montant (TND)
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              Don (TND)
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                              Date de paiement
                            </th>
                            <th className="p-3 text-[9px] font-black uppercase tracking-widest text-aaj-gray text-right">
                              Action
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-aaj-border">
                          {getCotisationYears(editingMember).map((year) => {
                            const entry = editingMember.cotisations?.[year];
                            const isPaid = !!entry?.paid;
                            const isCurrent = year === currentYearLabel;
                            const isFuture = Number(year) > Number(currentYearLabel);
                            const paidAtStr = entry?.paidAt
                              ? typeof entry.paidAt === 'string'
                                ? new Date(entry.paidAt).toLocaleDateString('fr-FR')
                                : entry.paidAt?.toDate?.()?.toLocaleDateString('fr-FR') || '-'
                              : '-';
                            return (
                              <tr key={year} className={isCurrent ? 'bg-blue-50/30' : ''}>
                                <td className="p-3">
                                  <input
                                    type="checkbox"
                                    checked={editSelectedYears.includes(year)}
                                    onChange={() => toggleYearSelection(year)}
                                  />
                                </td>
                                <td className="p-3">
                                  <span className="text-xs font-black text-aaj-dark">{year}</span>
                                  {isFuture && (
                                    <span className="ml-2 text-[9px] font-black uppercase tracking-widest text-aaj-royal">
                                      Avance
                                    </span>
                                  )}
                                </td>
                                <td className="p-3">
                                  {isPaid ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 text-green-700 text-[9px] font-black uppercase tracking-widest border border-green-100">
                                      <CheckCircle2 size={9} /> Payée
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[9px] font-black uppercase tracking-widest border border-amber-100">
                                      <XCircle size={9} /> Non payée
                                    </span>
                                  )}
                                </td>
                                <td className="p-3">
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={entry?.amount ?? ''}
                                    onChange={(e) => updateCotisationAmount(year, e.target.value)}
                                    placeholder="—"
                                    className="w-24 bg-slate-50/50 border border-aaj-border rounded px-2 py-1 text-xs font-bold"
                                  />
                                </td>
                                <td className="p-3">
                                  <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    value={entry?.don ?? ''}
                                    onChange={(e) => updateDonAmount(year, e.target.value)}
                                    placeholder="—"
                                    className="w-24 bg-slate-50/50 border border-aaj-border rounded px-2 py-1 text-xs font-bold"
                                  />
                                </td>
                                <td className="p-3 text-xs font-bold text-aaj-gray">{paidAtStr}</td>
                                <td className="p-3 text-right">
                                  <button
                                    onClick={() => toggleCotisationYear(year)}
                                    className={`text-[10px] font-black uppercase tracking-widest hover:underline px-2 ${isPaid ? 'text-red-500' : 'text-green-600'}`}
                                  >
                                    {isPaid ? 'Annuler' : 'Valider'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 border border-aaj-border rounded p-4 flex flex-wrap items-end gap-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                          Montant par année (optionnel)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={editBulkAmount}
                          onChange={(e) => setEditBulkAmount(e.target.value)}
                          placeholder="Ex: 150"
                          className="w-32 bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
                        />
                      </div>
                      <button
                        onClick={payMultipleYears}
                        disabled={editSelectedYears.length === 0}
                        className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
                      >
                        <CheckCircle2 size={12} />
                        Payer{' '}
                        {editSelectedYears.length > 0
                          ? `${editSelectedYears.length} année(s)`
                          : 'les années cochées'}
                      </button>
                      <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest flex-1 min-w-[12rem]">
                        Cochez plusieurs années (y compris futures) pour les valider d&apos;un coup
                        — paiement en avance pris en charge.
                      </p>
                    </div>

                    {editingMember.uid && <MemberCotisationDetails member={editingMember} />}
                  </section>
                </div>

                <div className="p-8 bg-slate-50 border-t border-aaj-border flex gap-4">
                  <button
                    onClick={handleSaveMember}
                    disabled={isSaving}
                    className="flex-1 bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all flex items-center justify-center gap-3 disabled:opacity-60"
                  >
                    {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}{' '}
                    Enregistrer la fiche
                  </button>
                  {editingMember?.status === 'archived' ? (
                    <>
                      <button
                        onClick={() => handleRestoreMember(editingMember)}
                        disabled={isSaving}
                        className="px-6 border border-green-200 text-green-700 rounded font-black uppercase tracking-widest text-[11px] hover:bg-green-50 transition-all flex items-center gap-2 disabled:opacity-60"
                      >
                        <CheckCircle2 size={14} /> Restaurer
                      </button>
                      <button
                        onClick={() => handleDeleteMember(editingMember)}
                        disabled={isSaving}
                        className="px-6 border border-red-200 text-red-600 rounded font-black uppercase tracking-widest text-[11px] hover:bg-red-50 transition-all flex items-center gap-2 disabled:opacity-60"
                        title="Supprimer définitivement — irréversible"
                      >
                        <Trash2 size={14} /> Supprimer
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => handleArchiveMember(editingMember)}
                      disabled={isSaving}
                      className="px-6 border border-slate-200 text-slate-700 rounded font-black uppercase tracking-widest text-[11px] hover:bg-slate-100 transition-all flex items-center gap-2 disabled:opacity-60"
                      title="Archiver — conserve toutes les données"
                    >
                      <Trash2 size={14} /> Archiver
                    </button>
                  )}
                  <button
                    onClick={() => setEditingMember(null)}
                    className="px-8 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-white transition-all"
                  >
                    Annuler
                  </button>
                </div>
              </motion.div>
            </div>
          )}

          {/* Modal: News Details */}
          {selectedNews && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedNews(null)}
                className="absolute inset-0 bg-aaj-dark/95 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative bg-transparent w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
              >
                <button
                  onClick={() => setSelectedNews(null)}
                  className="self-end mb-3 p-2 bg-white/10 text-white hover:bg-white/20 transition-colors rounded-full"
                  aria-label="Fermer"
                >
                  <X size={18} />
                </button>
                <div className="overflow-y-auto custom-scrollbar">
                  <NewsPostCard item={selectedNews} />
                </div>
              </motion.div>
            </div>
          )}

          {/* Modal: Contact Admin */}
          {isContactModalOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsContactModalOpen(false)}
                className="absolute inset-0 bg-aaj-dark/90 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 20 }}
                className="relative bg-white w-full max-w-lg shadow-2xl rounded overflow-hidden"
              >
                <div className="p-8 border-b border-aaj-border bg-slate-50">
                  <h3 className="text-xl font-black uppercase tracking-tighter text-aaj-dark">
                    Contacter l&apos;administration
                  </h3>
                  <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-1">
                    L&apos;équipe bureau de l&apos;AAJ vous répondra par email.
                  </p>
                </div>
                <form onSubmit={handleContactAdmin} className="p-8 space-y-6">
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                      Objet du message
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Demande d'information sur ma cotisation"
                      value={contactForm.subject}
                      onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                      className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                      votre message
                    </label>
                    <textarea
                      required
                      placeholder="Écrivez votre message ici..."
                      rows={6}
                      value={contactForm.message}
                      onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                      className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold resize-none"
                    ></textarea>
                  </div>

                  <div className="space-y-4">
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                      Document joint (Optionnel)
                    </label>
                    <div
                      onClick={() => contactFileInputRef.current?.click()}
                      className="border border-dashed border-aaj-border p-4 rounded bg-slate-50 flex items-center justify-center gap-3 cursor-pointer hover:bg-slate-100 transition-all group"
                    >
                      <input
                        type="file"
                        ref={contactFileInputRef}
                        className="hidden"
                        accept=".pdf,image/*"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            const base64 = await fileToBase64(file);
                            setNewContactFile({ base64, name: file.name });
                          }
                        }}
                      />
                      <Upload size={14} className="text-aaj-gray group-hover:text-aaj-royal" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                        {newContactFile.name || 'Joindre un document (PDF / Image)'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-4 flex gap-4">
                    <button
                      type="submit"
                      disabled={isSaving}
                      className="flex-1 bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {isSaving ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Send size={16} />
                      )}{' '}
                      Envoyer le message
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsContactModalOpen(false)}
                      className="px-8 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50 transition-all font-bold"
                    >
                      Annuler
                    </button>
                  </div>
                </form>
              </motion.div>
            </div>
          )}

          {/* Modal: Add Member Admin */}
          {isAddMemberModalOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsAddMemberModalOpen(false)}
                className="absolute inset-0 bg-aaj-dark/95 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative bg-white w-full max-w-2xl max-h-[90vh] shadow-2xl rounded overflow-hidden flex flex-col"
              >
                <div className="p-8 border-b border-aaj-border bg-slate-50 flex justify-between items-center">
                  <div>
                    <h3 className="text-xl font-black uppercase tracking-tighter text-aaj-dark">
                      Ajouter un nouveau membre
                    </h3>
                    <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-1">
                      Saisie manuelle d&apos;un adhérent par l&apos;administration.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsAddMemberModalOpen(false)}
                    className="text-aaj-gray hover:text-aaj-dark"
                  >
                    <X size={24} />
                  </button>
                </div>
                <form
                  onSubmit={handleAddMember}
                  className="flex-1 overflow-y-auto p-10 space-y-10 custom-scrollbar"
                >
                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Prénom
                      </label>
                      <input
                        type="text"
                        required
                        value={newMember.firstName}
                        onChange={(e) => setNewMember({ ...newMember, firstName: e.target.value })}
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Nom
                      </label>
                      <input
                        type="text"
                        required
                        value={newMember.lastName}
                        onChange={(e) => setNewMember({ ...newMember, lastName: e.target.value })}
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Email
                      </label>
                      <input
                        type="email"
                        required
                        value={newMember.email}
                        onChange={(e) => setNewMember({ ...newMember, email: e.target.value })}
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Téléphone
                      </label>
                      <input
                        type="tel"
                        required
                        value={newMember.phone}
                        onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })}
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Date de naissance
                      </label>
                      <input
                        type="date"
                        required
                        value={newMember.birthDate}
                        onChange={(e) => setNewMember({ ...newMember, birthDate: e.target.value })}
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Type de membre
                      </label>
                      <select
                        value={newMember.memberTypeLetter}
                        onChange={(e) => {
                          const letter = e.target.value;
                          const t = memberTypesList.find((x) => x.letter === letter);
                          setNewMember({
                            ...newMember,
                            memberTypeLetter: letter,
                            category: t?.label || newMember.category,
                          });
                        }}
                        required
                        className="w-full bg-slate-50/50 border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
                      >
                        {memberTypesList.map((t) => (
                          <option key={t.letter} value={t.letter}>
                            {t.label} ({t.letter})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-8">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Matricule AAJ
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={newMember.matricule}
                        placeholder="Généré automatiquement"
                        className="w-full bg-slate-100 border border-aaj-border rounded px-4 py-3 text-xs font-bold text-aaj-royal tracking-widest cursor-not-allowed"
                      />
                      <p className="text-[9px] text-aaj-gray font-bold uppercase tracking-wider ml-1">
                        AAJ + mois + année (2 chiffres) + indice + lettre
                      </p>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
                        Ville
                      </label>
                      <SearchableSelect
                        value={newMember.city}
                        onChange={(v) => setNewMember({ ...newMember, city: v })}
                        options={villesList}
                        placeholder="Sélectionner une délégation"
                        required
                      />
                    </div>
                  </div>

                  <div className="bg-amber-50 border border-amber-100 p-6 rounded flex items-start gap-4">
                    <Shield size={20} className="text-amber-600 mt-1 flex-shrink-0" />
                    <p className="text-[10px] text-amber-800 font-bold uppercase tracking-tight leading-relaxed">
                      En ajoutant un membre manuellement, vous certifiez que ses documents ont été
                      vérifiés par le bureau national. Il recevra un accès immédiat avec le rôle
                      Adhérent.
                    </p>
                  </div>
                </form>
                <div className="p-8 bg-slate-50 border-t border-aaj-border flex gap-4">
                  <button
                    onClick={handleAddMember}
                    disabled={isSaving}
                    className="flex-1 bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all flex items-center justify-center gap-3"
                  >
                    {isSaving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}{' '}
                    Créer le compte Adhérent
                  </button>
                  <button
                    onClick={() => setIsAddMemberModalOpen(false)}
                    className="px-8 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-white transition-all font-bold"
                  >
                    Annuler
                  </button>
                </div>
              </motion.div>
            </div>
          )}

          {/* Modal: Add Role */}
          {isAddRoleModalOpen && can('roles_manage') && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setIsAddRoleModalOpen(false)}
                className="absolute inset-0 bg-aaj-dark/95 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="relative bg-white w-full max-w-lg shadow-2xl rounded overflow-hidden"
              >
                <div className="p-8 border-b border-aaj-border bg-slate-50 flex justify-between items-center">
                  <div>
                    <h3 className="text-xl font-black uppercase tracking-tighter text-aaj-dark">
                      Nouveau rôle
                    </h3>
                    <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest mt-1">
                      Les permissions sont vides par défaut. Cochez-les ensuite dans la matrice.
                    </p>
                  </div>
                  <button
                    onClick={() => setIsAddRoleModalOpen(false)}
                    className="text-aaj-gray hover:text-aaj-dark"
                  >
                    <X size={24} />
                  </button>
                </div>
                <div className="p-8 space-y-6">
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray block mb-2">
                      Nom du rôle *
                    </label>
                    <input
                      type="text"
                      value={newRoleForm.name}
                      onChange={(e) => setNewRoleForm({ ...newRoleForm, name: e.target.value })}
                      placeholder="Ex. Éditeur Bibliothèque"
                      className="w-full px-4 py-3 border border-aaj-border rounded text-sm focus:border-aaj-royal focus:outline-none"
                    />
                    {newRoleForm.name.trim() && (
                      <p className="text-[10px] text-aaj-gray font-mono mt-2">
                        ID généré :{' '}
                        <span className="font-bold">{sanitizeRoleId(newRoleForm.name)}</span>
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray block mb-2">
                      Description
                    </label>
                    <textarea
                      value={newRoleForm.description}
                      onChange={(e) =>
                        setNewRoleForm({ ...newRoleForm, description: e.target.value })
                      }
                      rows={3}
                      placeholder="À quoi sert ce rôle ?"
                      className="w-full px-4 py-3 border border-aaj-border rounded text-sm focus:border-aaj-royal focus:outline-none resize-none"
                    />
                  </div>
                </div>
                <div className="p-8 bg-slate-50 border-t border-aaj-border flex gap-3">
                  <button
                    onClick={handleCreateRole}
                    disabled={isSaving || !newRoleForm.name.trim()}
                    className="flex-1 bg-aaj-dark text-white py-3 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSaving ? 'Création...' : 'Créer le rôle'}
                  </button>
                  <button
                    onClick={() => setIsAddRoleModalOpen(false)}
                    className="px-6 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-white transition-all"
                  >
                    Annuler
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Credentials modal — shown after admin creates/approves a member account */}
        <AnimatePresence>
          {createdCredentials && (
            <div
              className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
              onClick={() => {
                setCreatedCredentials(null);
                setCredentialsCopied(null);
              }}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="bg-white max-w-lg w-full p-8 border border-aaj-border rounded"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <div className="flex items-center gap-3 mb-2">
                      {createdCredentials.emailSent ? (
                        <CheckCircle2 size={22} className="text-green-600" />
                      ) : (
                        <XCircle size={22} className="text-red-500" />
                      )}
                      <h3 className="text-xl font-black uppercase tracking-tight text-aaj-dark">
                        {createdCredentials.mode === 'approved'
                          ? 'Demande validée'
                          : 'Membre ajouté'}
                      </h3>
                    </div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                      {createdCredentials.emailSent
                        ? "Un email a été envoyé au membre (vérifier les spams)"
                        : "L'email n'a pas pu partir — transmettez ces identifiants manuellement"}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setCreatedCredentials(null);
                      setCredentialsCopied(null);
                    }}
                    className="text-aaj-gray hover:text-aaj-dark transition-colors"
                    aria-label="Fermer"
                  >
                    <X size={20} />
                  </button>
                </div>

                <div className="space-y-3 mb-6">
                  <div>
                    <div className="text-[9px] font-black uppercase tracking-[2px] text-aaj-gray mb-1">
                      Matricule
                    </div>
                    <div className="font-mono text-sm bg-slate-50 border border-aaj-border rounded px-3 py-2 select-all">
                      {createdCredentials.matricule}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-black uppercase tracking-[2px] text-aaj-gray mb-1">
                      Email
                    </div>
                    <div className="font-mono text-sm bg-slate-50 border border-aaj-border rounded px-3 py-2 select-all break-all">
                      {createdCredentials.email}
                    </div>
                  </div>
                  {createdCredentials.tempPassword && (
                    <div>
                      <div className="text-[9px] font-black uppercase tracking-[2px] text-aaj-gray mb-1">
                        Mot de passe temporaire
                      </div>
                      <div className="flex gap-2">
                        <div className="flex-1 font-mono text-sm bg-amber-50 border border-amber-200 rounded px-3 py-2 select-all">
                          {createdCredentials.tempPassword}
                        </div>
                        <button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                createdCredentials.tempPassword ?? ''
                              );
                              setCredentialsCopied('pwd');
                              setTimeout(() => setCredentialsCopied(null), 2000);
                            } catch {
                              /* clipboard blocked */
                            }
                          }}
                          className="px-3 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-dark hover:bg-slate-50 transition-all"
                        >
                          {credentialsCopied === 'pwd' ? 'Copié !' : 'Copier'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex gap-3">
                  <button
                    onClick={async () => {
                      const lines = [
                        `Matricule : ${createdCredentials.matricule}`,
                        `Email : ${createdCredentials.email}`,
                      ];
                      if (createdCredentials.tempPassword) {
                        lines.push(
                          `Mot de passe temporaire : ${createdCredentials.tempPassword}`
                        );
                      }
                      try {
                        await navigator.clipboard.writeText(lines.join('\n'));
                        setCredentialsCopied('all');
                        setTimeout(() => setCredentialsCopied(null), 2000);
                      } catch {
                        /* clipboard blocked */
                      }
                    }}
                    className="flex-1 bg-aaj-dark text-white py-3 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all"
                  >
                    {credentialsCopied === 'all' ? 'Copié !' : 'Copier tout'}
                  </button>
                  <button
                    onClick={() => {
                      setCreatedCredentials(null);
                      setCredentialsCopied(null);
                    }}
                    className="px-6 border border-aaj-border rounded font-black uppercase tracking-widest text-[11px] text-aaj-gray hover:bg-slate-50 transition-all"
                  >
                    Fermer
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>


        {/* Floating chat widget — sole bottom-right FAB. The "Contacter
            l'administration" entry now lives in the sidebar to avoid stacking
            two near-identical messaging icons. Lazy-loaded : pas de fallback
            visible (le widget est en bas-droite, son apparition différée
            d'~50ms est invisible). */}
        {can('chat_use') && (
          <Suspense fallback={null}>
            <ChatFloatingWidget />
          </Suspense>
        )}

        {/* Overlay sidebar — portaled to <body> so `position: fixed`
            anchors to the viewport regardless of any transform / filter /
            backdrop-filter on an ancestor inside the normal page flow. */}
        {(!sidebarPinned || sidebarOpen) &&
          typeof document !== 'undefined' &&
          createPortal(
            <>
              {/* Invisible hover strip on the viewport's left edge. Opens
                  the sidebar as soon as the pointer brushes it, giving
                  auto-hide mode a "push to show" feel without having to
                  aim for the Menu button. Rendered only while the sidebar
                  is closed so it can't swallow clicks meant for the
                  backdrop. */}
              {!sidebarOpen && !sidebarPinned && (
                <div
                  onMouseEnter={() => setSidebarOpen(true)}
                  aria-hidden="true"
                  className="fixed top-0 left-0 bottom-0 w-3 z-[9997]"
                />
              )}
              <div
                onClick={() => setSidebarOpen(false)}
                aria-hidden="true"
                className={`fixed inset-0 z-[9998] bg-black/50 transition-opacity duration-200 ${
                  sidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
              <aside
                className={`fixed top-0 left-0 z-[9999] h-screen w-80 max-w-[88vw] bg-white shadow-2xl overflow-y-auto p-5 transition-transform duration-200 ${
                  sidebarOpen ? 'translate-x-0' : '-translate-x-full'
                }`}
                aria-hidden={!sidebarOpen}
              >
                {renderSidebar(true)}
              </aside>
            </>,
            document.body
          )}
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          entries={paletteEntries}
        />
        {customizeOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div className="fixed inset-0 z-[10000] flex items-start justify-center p-3 sm:p-6 overflow-y-auto">
              <div
                className="fixed inset-0 bg-aaj-dark/60 backdrop-blur-sm"
                onClick={() => setCustomizeOpen(false)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Personnaliser l'écran d'accueil"
                className="relative w-full max-w-6xl my-4 bg-white rounded-xl shadow-2xl p-5 sm:p-8"
              >
                <button
                  type="button"
                  onClick={() => setCustomizeOpen(false)}
                  aria-label="Fermer"
                  className="absolute top-4 right-4 w-10 h-10 rounded-lg flex items-center justify-center text-aaj-gray hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
                <DashboardSettingsPanel
                  title="Personnaliser l'écran d'accueil"
                  description="Aussi accessible depuis Mon profil › Mon écran d'accueil."
                  initial={dashboardLayout}
                  resetTo={dashboardDefaults}
                  onSave={saveMyLayout}
                  onSaved={() => setCustomizeOpen(false)}
                  can={can}
                  quickLinkOptions={quickLinkOptions}
                  renderPreview={renderDashboardPreview}
                />
              </div>
            </div>,
            document.body
          )}
        {previewState && (
          <FilePreview
            files={previewState.files}
            initialIndex={previewState.index}
            onClose={() => setPreviewState(null)}
          />
        )}
      </div>
    );
  }

  if (resumeUser && !isResetMode) {
    const greeting = resumeUser.firstName || resumeUser.displayName || resumeUser.email;
    return (
      <div className="pt-16 min-h-[90vh] flex items-center justify-center bg-white px-4">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-white p-10 lg:p-14 border border-aaj-border"
        >
          <div className="text-center mb-10">
            <div className="w-16 h-16 bg-aaj-soft rounded flex items-center justify-center text-aaj-royal mx-auto mb-6 border border-aaj-royal/10">
              <Lock size={32} />
            </div>
            <h1 className="text-3xl font-black mb-2 uppercase tracking-tight">Session en veille</h1>
            <p className="text-aaj-dark font-bold text-sm mt-4">Bonjour {greeting}</p>
            <p className="text-aaj-gray text-xs mt-1">{resumeUser.email}</p>
          </div>

          {error && (
            <div className="mb-8 p-4 bg-aaj-soft text-aaj-dark rounded border border-aaj-border text-[11px] font-bold uppercase tracking-wider flex items-center gap-3">
              <Shield size={16} />
              {error}
            </div>
          )}

          <form className="space-y-6" onSubmit={handleResume}>
            <input type="email" value={resumeUser.email} autoComplete="username" readOnly hidden />
            <div className="space-y-2">
              <label className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray ml-1">
                Mot de passe
              </label>
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-aaj-border rounded px-6 py-4 focus:outline-none focus:ring-1 focus:ring-aaj-royal focus:bg-white transition-all text-sm font-medium"
                placeholder="••••••••"
                autoFocus
                required
              />
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full bg-aaj-dark text-white py-5 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal transition-all active:scale-[0.98] flex items-center justify-center gap-3"
            >
              {authLoading ? <Loader2 className="animate-spin" size={20} /> : 'Reprendre ma session'}
            </button>
          </form>

          <div className="mt-8 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setEmail(resumeUser.email);
                handleToggleResetMode();
              }}
              className="text-[11px] text-aaj-royal font-black uppercase tracking-widest hover:underline"
            >
              Mot de passe oublié ?
            </button>
            <button
              type="button"
              onClick={handleForgetResume}
              className="text-[10px] text-aaj-gray hover:text-aaj-royal font-black uppercase tracking-[2.5px] transition-colors"
            >
              Ce n&apos;est pas moi — changer de compte
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="pt-16 min-h-[90vh] flex items-center justify-center bg-white px-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-md w-full bg-white p-10 lg:p-14 border border-aaj-border"
      >
        <div className="text-center mb-12">
          <div className="w-16 h-16 bg-aaj-soft rounded flex items-center justify-center text-aaj-royal mx-auto mb-6 border border-aaj-royal/10">
            <UserCircle size={40} />
          </div>
          <h1 className="text-3xl font-black mb-2 uppercase tracking-tight">
            {isResetMode ? 'Réinitialisation' : 'Espace Adhérents'}
          </h1>
          <p className="text-aaj-gray font-bold text-[10px] uppercase tracking-[3px]">
            {isResetMode ? 'Saisissez votre email' : 'Veuillez vous identifier'}
          </p>
        </div>

        {error && (
          <div className="mb-8 p-4 bg-red-50 text-red-600 rounded border border-red-100 text-[11px] font-bold uppercase tracking-wider flex items-center gap-3">
            <Shield size={16} />
            {error}
          </div>
        )}

        {resetSent && (
          <div className="mb-8 p-4 bg-green-50 text-green-600 rounded border border-green-100 text-[11px] font-bold uppercase tracking-wider flex items-center gap-3">
            <CheckCircle2 size={16} />
            Email de réinitialisation envoyé ! Vérifiez votre boîte de réception.
          </div>
        )}

        {cardLoginEnabled && !isResetMode && (cardMode || cardLoginRequired) && (
          <div className="mb-8">
            <CardLoginPanel onCancel={cardLoginRequired ? undefined : () => setCardMode(false)} />
          </div>
        )}

        {cardLoginEnabled && !isResetMode && !cardMode && !cardLoginRequired && (
          <div className="mb-8 space-y-4">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setCardMode(true);
              }}
              className="w-full border-2 border-aaj-royal text-aaj-royal py-4 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal hover:text-white transition-all flex items-center justify-center gap-3"
            >
              <CreditCard size={18} /> Se connecter avec ma carte adhérent
            </button>
            <p className="text-center text-aaj-gray text-[10px] font-black uppercase tracking-[2.5px]">
              ou avec email et mot de passe
            </p>
          </div>
        )}

        {cardLoginEnabled && cardLoginRequired && !isResetMode && !showPasswordLogin && (
          <div className="text-center">
            <button
              type="button"
              onClick={() => setShowPasswordLogin(true)}
              className="text-[10px] text-aaj-gray hover:text-aaj-royal font-black uppercase tracking-[2.5px] transition-colors"
            >
              Accès administrateurs
            </button>
          </div>
        )}

        {(!cardLoginEnabled || isResetMode || (!cardMode && !cardLoginRequired) || showPasswordLogin) && (
        <form
          className="space-y-6"
          onSubmit={
            isResetMode
              ? (e) => {
                  e.preventDefault();
                  handleForgotPassword();
                }
              : handleLogin
          }
        >
          <div className="space-y-2">
            <label className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray ml-1">
              Email professionnel
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-slate-50 border border-aaj-border rounded px-6 py-4 focus:outline-none focus:ring-1 focus:ring-aaj-royal focus:bg-white transition-all text-sm font-medium"
              placeholder="architecte@aaj.tn"
              required
            />
          </div>
          {!isResetMode && (
            <div className="space-y-2">
              <label className="text-[10px] uppercase font-black tracking-[2px] text-aaj-gray ml-1">
                Mot de passe
              </label>
              <PasswordInput
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-slate-50 border border-aaj-border rounded px-6 py-4 focus:outline-none focus:ring-1 focus:ring-aaj-royal focus:bg-white transition-all text-sm font-medium"
                placeholder="••••••••"
                required
              />
            </div>
          )}
          <div className="flex justify-end">
            {!isResetMode ? (
              <button
                type="button"
                onClick={handleToggleResetMode}
                className="text-[11px] text-aaj-royal font-black uppercase tracking-widest hover:underline"
              >
                Mot de passe oublié ?
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleResetMode}
                className="text-[11px] text-aaj-royal font-black uppercase tracking-widest hover:underline"
              >
                Retour à la connexion
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={authLoading}
            className="w-full bg-aaj-dark text-white py-5 rounded font-black uppercase tracking-[3px] text-xs hover:bg-aaj-royal transition-all active:scale-[0.98] flex items-center justify-center gap-3"
          >
            {authLoading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : isResetMode ? (
              'Réinitialiser mon mot de passe'
            ) : (
              'Se connecter'
            )}
          </button>
        </form>
        )}

        <div className="mt-12 pt-8 border-t border-aaj-border text-center">
          <p className="text-aaj-gray text-[11px] font-medium leading-relaxed uppercase tracking-wider">
            Accès réservé aux membres de l&apos;AAJ. <br />
            <Link to="/demander-adhesion" className="text-aaj-royal font-black hover:underline">
              Demander une adhésion
            </Link>
          </p>
          {!isMobileApp() && (
            <Link
              to="/application"
              className="mt-6 inline-flex items-center gap-2 border border-aaj-border px-4 py-3 text-[11px] font-black uppercase tracking-[2px] text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal transition-colors"
            >
              <Smartphone size={16} aria-hidden="true" />
              Installer l&apos;application mobile
            </Link>
          )}
        </div>
      </motion.div>
    </div>
  );
};
