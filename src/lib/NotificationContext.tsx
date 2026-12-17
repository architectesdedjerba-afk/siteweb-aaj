/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * NotificationContext — source unique pour les notifications in-app.
 * Polling toutes les 30 s quand l'utilisateur est connecté ; rafraîchit
 * également au retour de visibilité (onglet refocus). Expose le compteur
 * non-lu, la liste complète et toutes les actions de gestion (lecture,
 * archivage, suppression, actions groupées).
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { api } from './api';
import { MODULES, getModules } from './modules';
import { useAuth } from './AuthContext';

export type NotificationPriority = 'low' | 'normal' | 'high';

export interface Notification {
  id: string;
  recipientUid: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  icon: string | null;
  priority: NotificationPriority;
  data: Record<string, any> | null;
  senderUid: string | null;
  senderName: string | null;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string | null;
}

export interface NotificationPreference {
  id: string;
  uid: string;
  type: string;
  inApp: boolean;
  email: boolean;
  updatedAt: string | null;
  createdAt: string | null;
}

interface NotificationContextValue {
  notifications: Notification[];
  preferences: NotificationPreference[];
  loading: boolean;
  refreshing: boolean;
  unreadCount: number;
  activeCount: number;
  totalCount: number;
  refresh: () => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markUnread: (id: string) => Promise<void>;
  archive: (id: string) => Promise<void>;
  unarchive: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  archiveAllRead: () => Promise<void>;
  clearArchived: () => Promise<void>;
  bulk: (
    action: 'read' | 'unread' | 'archive' | 'unarchive' | 'delete',
    ids: string[]
  ) => Promise<void>;
  setPreference: (type: string, channels: { inApp?: boolean; email?: boolean }) => Promise<void>;
  getPreference: (type: string) => NotificationPreference | undefined;
  /** État du panneau (tiroir) ouvert depuis la cloche de la navbar. */
  panelOpen: boolean;
  panelView: NotificationPanelView;
  openPanel: (view?: NotificationPanelView) => void;
  closePanel: () => void;
  setPanelView: (view: NotificationPanelView) => void;
}

export type NotificationPanelView = 'list' | 'preferences';

const NotificationContext = createContext<NotificationContextValue | null>(null);

const POLL_INTERVAL_MS = 30_000;

export const NotificationProvider = ({ children }: { children: ReactNode }) => {
  const { user, profile } = useAuth();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreference[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [activeCount, setActiveCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const inFlight = useRef(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelView, setPanelView] = useState<NotificationPanelView>('list');
  const openPanel = useCallback((view: NotificationPanelView = 'list') => {
    setPanelView(view);
    setPanelOpen(true);
  }, []);
  const closePanel = useCallback(() => setPanelOpen(false), []);

  const isAuthed = Boolean(user && profile);

  const refresh = useCallback(async () => {
    if (!isAuthed) {
      setNotifications([]);
      setPreferences([]);
      setUnreadCount(0);
      setActiveCount(0);
      setTotalCount(0);
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    try {
      const [list, count, prefs] = await Promise.all([
        api.list('notifications', { orderBy: 'created_at:desc' }),
        api.notifications.unreadCount(),
        api.list('notification_preferences'),
      ]);
      setNotifications(((list?.items ?? []) as Notification[]));
      setUnreadCount(count.unread || 0);
      setActiveCount(count.active || 0);
      setTotalCount(count.total || 0);
      setPreferences(((prefs?.items ?? []) as NotificationPreference[]));
    } catch (err) {
      // Silent fail to avoid spamming errors during transient outages —
      // the polling loop will retry on its own.
      console.error('[notifications] refresh failed:', err);
    } finally {
      inFlight.current = false;
      setRefreshing(false);
      setLoading(false);
    }
  }, [isAuthed]);

  // Initial load + polling.
  useEffect(() => {
    if (!isAuthed) return;
    setLoading(true);
    refresh();
    // Pas d'interrogation quand l'onglet est caché : `onVisible` ci-dessous
    // rafraîchit dès le retour sur la page.
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isAuthed, refresh]);

  // Refresh when tab regains focus.
  useEffect(() => {
    if (!isAuthed) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [isAuthed, refresh]);

  // ---- Single-item actions (optimistic) ----------------------------
  const patchLocal = (id: string, patch: Partial<Notification>) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, ...patch } : n)));
  };

  const removeLocal = (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const recomputeCounts = useCallback(() => {
    setNotifications((prev) => {
      let unread = 0;
      let active = 0;
      for (const n of prev) {
        if (!n.archivedAt) {
          active += 1;
          if (!n.readAt) unread += 1;
        }
      }
      setUnreadCount(unread);
      setActiveCount(active);
      setTotalCount(prev.length);
      return prev;
    });
  }, []);

  const markRead = useCallback(async (id: string) => {
    patchLocal(id, { readAt: new Date().toISOString() });
    recomputeCounts();
    try {
      await api.update('notifications', id, { readAt: new Date().toISOString() });
    } catch (err) {
      console.error('[notifications] markRead failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const markUnread = useCallback(async (id: string) => {
    patchLocal(id, { readAt: null });
    recomputeCounts();
    try {
      await api.update('notifications', id, { readAt: null });
    } catch (err) {
      console.error('[notifications] markUnread failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const archive = useCallback(async (id: string) => {
    patchLocal(id, { archivedAt: new Date().toISOString() });
    recomputeCounts();
    try {
      await api.update('notifications', id, { archivedAt: new Date().toISOString() });
    } catch (err) {
      console.error('[notifications] archive failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const unarchive = useCallback(async (id: string) => {
    patchLocal(id, { archivedAt: null });
    recomputeCounts();
    try {
      await api.update('notifications', id, { archivedAt: null });
    } catch (err) {
      console.error('[notifications] unarchive failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const remove = useCallback(async (id: string) => {
    removeLocal(id);
    recomputeCounts();
    try {
      await api.remove('notifications', id);
    } catch (err) {
      console.error('[notifications] remove failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  // ---- Bulk actions ------------------------------------------------
  const markAllRead = useCallback(async () => {
    setNotifications((prev) =>
      prev.map((n) => (n.readAt || n.archivedAt ? n : { ...n, readAt: new Date().toISOString() }))
    );
    setUnreadCount(0);
    try {
      await api.notifications.markAllRead();
    } catch (err) {
      console.error('[notifications] markAllRead failed:', err);
      refresh();
    }
  }, [refresh]);

  const archiveAllRead = useCallback(async () => {
    setNotifications((prev) =>
      prev.map((n) =>
        n.readAt && !n.archivedAt ? { ...n, archivedAt: new Date().toISOString() } : n
      )
    );
    recomputeCounts();
    try {
      await api.notifications.archiveAllRead();
    } catch (err) {
      console.error('[notifications] archiveAllRead failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const clearArchived = useCallback(async () => {
    setNotifications((prev) => prev.filter((n) => !n.archivedAt));
    recomputeCounts();
    try {
      await api.notifications.clearArchived();
    } catch (err) {
      console.error('[notifications] clearArchived failed:', err);
      refresh();
    }
  }, [refresh, recomputeCounts]);

  const bulk = useCallback(
    async (action: 'read' | 'unread' | 'archive' | 'unarchive' | 'delete', ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const now = new Date().toISOString();
      setNotifications((prev) => {
        if (action === 'delete') return prev.filter((n) => !idSet.has(n.id));
        return prev.map((n) => {
          if (!idSet.has(n.id)) return n;
          switch (action) {
            case 'read':      return { ...n, readAt: n.readAt ?? now };
            case 'unread':    return { ...n, readAt: null };
            case 'archive':   return { ...n, archivedAt: n.archivedAt ?? now };
            case 'unarchive': return { ...n, archivedAt: null };
            default:          return n;
          }
        });
      });
      recomputeCounts();
      try {
        await api.notifications.bulk(action, ids);
      } catch (err) {
        console.error('[notifications] bulk failed:', err);
        refresh();
      }
    },
    [refresh, recomputeCounts]
  );

  // ---- Preferences -------------------------------------------------
  const getPreference = useCallback(
    (type: string) => preferences.find((p) => p.type === type),
    [preferences]
  );

  const setPreference = useCallback(
    async (type: string, channels: { inApp?: boolean; email?: boolean }) => {
      if (!user) return;
      const existing = preferences.find((p) => p.type === type);
      const inApp = channels.inApp ?? existing?.inApp ?? true;
      const email = channels.email ?? existing?.email ?? defaultEmailFor(type);
      const optimistic: NotificationPreference = existing
        ? { ...existing, inApp, email, updatedAt: new Date().toISOString() }
        : {
            id: `${user.uid}_${type}`,
            uid: user.uid,
            type,
            inApp,
            email,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
      setPreferences((prev) => {
        const others = prev.filter((p) => p.type !== type);
        return [...others, optimistic];
      });
      try {
        if (existing) {
          await api.update('notification_preferences', existing.id, { inApp, email });
        } else {
          await api.create('notification_preferences', {
            uid: user.uid,
            type,
            inApp,
            email,
          });
        }
      } catch (err) {
        console.error('[notifications] setPreference failed:', err);
        refresh();
      }
    },
    [user, preferences, refresh]
  );

  const value: NotificationContextValue = useMemo(
    () => ({
      notifications,
      preferences,
      loading,
      refreshing,
      unreadCount,
      activeCount,
      totalCount,
      refresh,
      markRead,
      markUnread,
      archive,
      unarchive,
      remove,
      markAllRead,
      archiveAllRead,
      clearArchived,
      bulk,
      setPreference,
      getPreference,
      panelOpen,
      panelView,
      openPanel,
      closePanel,
      setPanelView,
    }),
    [
      notifications,
      preferences,
      loading,
      refreshing,
      unreadCount,
      activeCount,
      totalCount,
      refresh,
      markRead,
      markUnread,
      archive,
      unarchive,
      remove,
      markAllRead,
      archiveAllRead,
      clearArchived,
      bulk,
      setPreference,
      getPreference,
      panelOpen,
      panelView,
      openPanel,
      closePanel,
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = (): NotificationContextValue => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return ctx;
};

// -------------------------------------------------------------------
// Catalogue partagé : tous les types de notifications connus + leurs
// libellés FR. Sert à alimenter le filtre dans le panneau et la liste
// dans les préférences. Toute nouvelle valeur côté backend doit y être
// ajoutée pour apparaître dans l'UI.
// -------------------------------------------------------------------
export interface NotificationTypeMeta {
  type: string;
  label: string;
  description: string;
  icon: string;
  /**
   * Si d\u00e9fini, l'utilisateur doit poss\u00e9der au moins une de ces permissions
   * pour que ce type soit pertinent (ex. masquer les notifications admin
   * aux membres simples). Absence = visible par tous.
   */
  requiresAnyPermission?: string[];
  /** Email envoyé par défaut (l'adhérent peut le désactiver). */
  emailDefault?: boolean;
}

export const NOTIFICATION_TYPES: NotificationTypeMeta[] = [
  {
    type: 'membership_application',
    label: 'Demandes d\u2019adh\u00e9sion',
    description: 'Quand une nouvelle demande d\u2019adh\u00e9sion arrive (admin).',
    icon: 'user-plus',
    requiresAnyPermission: ['members_manage'],
  },
  {
    type: 'partner_application',
    label: 'Demandes de partenariat',
    description: 'Quand un partenaire potentiel se manifeste (admin).',
    icon: 'briefcase',
    requiresAnyPermission: ['partners_manage'],
  },
  {
    type: 'profile_update_request',
    label: 'Demandes de mise \u00e0 jour de profil',
    description: 'Quand un membre demande \u00e0 modifier son profil (admin).',
    icon: 'user-cog',
    requiresAnyPermission: ['profileRequests_manage'],
  },
  {
    type: 'contact_message',
    label: 'Messages internes',
    description: 'Nouveau message envoy\u00e9 via le formulaire de contact (admin).',
    icon: 'mail',
    requiresAnyPermission: ['messages_inbox'],
  },
  {
    type: 'commission_pv',
    label: 'Avis de commission',
    description: 'Nouvel avis de commission technique d\u00e9pos\u00e9.',
    icon: 'clipboard-list',
    requiresAnyPermission: ['commissions_view'],
  },
  {
    type: 'news',
    label: 'Actualit\u00e9s & Infos',
    description: 'Nouvelle publication dans \u00ab Actions & Infos \u00bb.',
    icon: 'newspaper',
  },
  {
    type: 'unesco_permit_submitted',
    label: 'Demandes de permis UNESCO',
    description: 'Nouveau dossier UNESCO d\u00e9pos\u00e9 (instructeurs).',
    icon: 'file-check',
    requiresAnyPermission: ['unesco_permits_review', 'unesco_requests_manage'],
  },
  {
    type: 'unesco_permit_status',
    label: 'Mes demandes d\u2019avis INP',
    description:
      'Chaque \u00e9tape de vos dossiers : r\u00e9ception INP, enqu\u00eate sur terrain, corrections demand\u00e9es, avis d\u00e9finitif.',
    icon: 'file-check',
    requiresAnyPermission: ['unesco_permits_submit'],
  },
  {
    type: 'unesco_permit_workflow',
    label: 'Circuit des avis INP',
    description:
      'Avancement des dossiers (INP Djerba, Sfax, Tunis, municipalit\u00e9) : nouvelle \u00e9tape, avis rendu.',
    icon: 'file-check',
    requiresAnyPermission: [
      'unesco_inp_local',
      'unesco_inp_regional',
      'unesco_inp_national',
      'unesco_municipality',
    ],
  },
  {
    type: 'call',
    label: 'Appels \u00e0 candidatures',
    description: 'Nouvel appel \u00e0 candidatures publi\u00e9 par l\u2019association.',
    icon: 'megaphone',
    requiresAnyPermission: ['calls_view'],
    emailDefault: true,
  },
  {
    type: 'call_deadline',
    label: 'Rappels de date limite',
    description: 'Rappel 7 jours puis la veille de la cl\u00f4ture d\u2019un appel auquel vous n\u2019avez pas candidat\u00e9.',
    icon: 'megaphone',
    requiresAnyPermission: ['calls_apply'],
    emailDefault: true,
  },
  {
    type: 'call_application_status',
    label: 'Suivi de mes candidatures',
    description: 'R\u00e9ponse \u00e0 une candidature que vous avez d\u00e9pos\u00e9e.',
    icon: 'check-circle',
    requiresAnyPermission: ['calls_apply'],
    emailDefault: true,
  },
  {
    type: 'call_application',
    label: 'Candidatures re\u00e7ues',
    description: 'Nouvelle candidature d\u2019un adh\u00e9rent (gestionnaires).',
    icon: 'file-check',
    requiresAnyPermission: ['calls_manage'],
    emailDefault: true,
  },
  {
    type: 'broadcast',
    label: 'Annonces de l\u2019\u00e9quipe',
    description: 'Diffusions ponctuelles de l\u2019\u00e9quipe AAJ.',
    icon: 'megaphone',
  },
  {
    type: 'system',
    label: 'Syst\u00e8me',
    description: 'Notifications techniques diverses.',
    icon: 'info',
  },
];

/**
 * Filtre les types de notifications selon les permissions de l'utilisateur :
 * un type sans `requiresAnyPermission` est toujours visible ; sinon il faut
 * matcher au moins une permission. Le super-admin voit tout.
 */
export const filterNotificationTypesForUser = (
  types: NotificationTypeMeta[],
  ctx: { isSuperAdmin?: boolean; can: (key: string) => boolean },
): NotificationTypeMeta[] => {
  // Types rattachés à un module désactivé (Paramètres → Modules) : masqués.
  const modules = getModules();
  types = types.filter((t) => {
    const m = MODULES.find((mod) => mod.notificationTypes.includes(t.type));
    return !m || modules[m.key] !== false;
  });
  if (ctx.isSuperAdmin) return types;
  return types.filter((t) => {
    if (!t.requiresAnyPermission || t.requiresAnyPermission.length === 0) return true;
    return t.requiresAnyPermission.some((p) => ctx.can(p));
  });
};

/** Valeur email par défaut d'un type (false sauf si emailDefault). */
export const defaultEmailFor = (type: string): boolean =>
  NOTIFICATION_TYPES.find((t) => t.type === type)?.emailDefault === true;

export const getNotificationTypeMeta = (type: string): NotificationTypeMeta => {
  return (
    NOTIFICATION_TYPES.find((t) => t.type === type) || {
      type,
      label: type,
      description: '',
      icon: 'bell',
    }
  );
};

// -------------------------------------------------------------------
// Destination d'une notification. Les anciennes notifications pointent
// toutes vers « /espace-adherents » sans préciser l'onglet : on déduit
// la section à partir du type.
// -------------------------------------------------------------------
const TYPE_TARGET_TAB: Record<string, string> = {
  membership_application: 'admin-members',
  partner_application: 'admin-partners',
  profile_update_request: 'admin-profile-requests',
  contact_message: 'admin-messages',
  commission_pv: 'commissions',
  unesco_permit_submitted: 'admin-unesco-requests',
  unesco_permit_status: 'unesco',
  unesco_permit_workflow: 'admin-unesco-requests',
  call: 'calls',
  call_deadline: 'calls',
  call_application: 'admin-calls',
  call_application_status: 'calls',
  partner_ad_submitted: 'admin-ads',
  partner_ad_reviewed: 'partner-ads',
};

const DATA_ID_KEYS = ['applicationId', 'requestId', 'messageId', 'pvId', 'permitId', 'callId'];

export const resolveNotificationLink = (
  n: Pick<Notification, 'type' | 'link' | 'data'>
): string | null => {
  const tab = TYPE_TARGET_TAB[n.type];
  let link = (n.link || '').trim();
  if (!link || (tab && /^\/espace-adherents\/?$/.test(link))) {
    link = tab ? `/espace-adherents?tab=${tab}` : '';
  }
  if (!link) return null;
  // Cible précise : ajoute ?open=<id> pour ouvrir directement l'élément.
  if (link.startsWith('/espace-adherents') && !/[?&]open=/.test(link)) {
    const data = (n.data || {}) as Record<string, unknown>;
    const key = DATA_ID_KEYS.find((k) => data[k] != null && String(data[k]) !== '');
    if (key) {
      link += `${link.includes('?') ? '&' : '?'}open=${encodeURIComponent(String(data[key]))}`;
    }
  }
  return link;
};
