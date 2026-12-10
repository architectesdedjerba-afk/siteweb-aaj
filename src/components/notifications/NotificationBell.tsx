/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * NotificationBell — bouton cloche pour la Navbar (desktop + menu mobile).
 * NotificationPanel — tiroir unique (monté une seule fois dans App) qui
 * contient toute la gestion des notifications : liste, filtres, actions
 * et préférences. C'est désormais le seul point d'entrée : l'espace
 * adhérents n'a plus d'onglet « Notifications ».
 *
 * Le tiroir est rendu via un portail dans <body> : la Navbar utilise
 * `backdrop-filter`, qui crée un bloc conteneur pour les éléments
 * `position: fixed` — rendu à l'intérieur, le tiroir était rogné à la
 * hauteur de la barre (liste invisible).
 */

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Settings as SettingsIcon, ArrowLeft, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useLocation } from 'react-router-dom';
import { useNotifications } from '../../lib/NotificationContext';
import { useI18n } from '../../lib/i18n';
import {
  NotificationsList,
  NotificationCountBadge,
  NotificationsClose,
} from './NotificationsList';
import { NotificationPreferences } from './NotificationPreferences';

interface NotificationBellProps {
  /** Style du bouton ; "navbar" pour le header desktop, "mobile" pour le menu burger. */
  variant?: 'navbar' | 'mobile';
  /** Appelé après ouverture (ex. fermer le menu burger). */
  onOpen?: () => void;
}

export const NotificationBell = ({ variant = 'navbar', onOpen }: NotificationBellProps) => {
  const { unreadCount, openPanel, panelOpen } = useNotifications();
  const { t } = useI18n();

  const buttonClass =
    variant === 'mobile'
      ? 'relative flex items-center justify-between gap-3 w-full px-2 py-3 text-lg font-medium text-slate-900 hover:text-aaj-royal'
      : `relative inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors ${
          panelOpen ? 'bg-aaj-soft text-aaj-royal' : 'text-aaj-dark hover:text-aaj-royal hover:bg-slate-100'
        }`;

  return (
    <button
      type="button"
      onClick={() => {
        openPanel('list');
        onOpen?.();
      }}
      aria-label={`${t('nav.notifications')}${
        unreadCount > 0 ? ` (${unreadCount} ${t('notifications.unread')})` : ''
      }`}
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      className={buttonClass}
    >
      {variant === 'mobile' ? (
        <>
          <span className="inline-flex items-center gap-3">
            <Bell size={20} aria-hidden="true" />
            {t('nav.notifications')}
          </span>
          <NotificationCountBadge count={unreadCount} />
        </>
      ) : (
        <>
          <Bell size={20} aria-hidden="true" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1">
              <NotificationCountBadge count={unreadCount} />
            </span>
          )}
        </>
      )}
    </button>
  );
};

export const NotificationPanel = () => {
  const {
    unreadCount,
    panelOpen,
    panelView,
    closePanel,
    setPanelView,
    refresh,
    refreshing,
  } = useNotifications();
  const { t } = useI18n();
  const location = useLocation();
  const drawerRef = useRef<HTMLDivElement | null>(null);

  // Ferme le panneau lors d'un changement de page.
  useEffect(() => {
    closePanel();
  }, [location.pathname, closePanel]);

  // Escape : revient à la liste depuis les préférences, sinon ferme.
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (panelView === 'preferences') setPanelView('list');
      else closePanel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen, panelView, closePanel, setPanelView]);

  // Verrouille le scroll du body + rafraîchit à l'ouverture.
  useEffect(() => {
    if (!panelOpen) return;
    refresh();
    const original = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.focus();
    return () => {
      document.body.style.overflow = original;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {panelOpen && (
        <>
          <motion.div
            key="notif-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={closePanel}
            className="fixed inset-0 bg-black/30 z-[110]"
            aria-hidden="true"
          />

          <motion.div
            key="notif-drawer"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 32 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('nav.notifications')}
            tabIndex={-1}
            ref={drawerRef}
            className="fixed top-0 right-0 bottom-0 w-full sm:max-w-md lg:max-w-lg z-[120] bg-white shadow-2xl flex flex-col outline-none"
          >
            {/* En-tête */}
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 bg-aaj-soft/30 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                {panelView === 'preferences' ? (
                  <button
                    type="button"
                    onClick={() => setPanelView('list')}
                    className="p-1 -ml-1 rounded hover:bg-white text-slate-500 hover:text-aaj-royal"
                    aria-label="Retour aux notifications"
                    title="Retour"
                  >
                    <ArrowLeft size={18} aria-hidden="true" />
                  </button>
                ) : (
                  <Bell size={18} className="text-aaj-royal shrink-0" aria-hidden="true" />
                )}
                <h2 className="text-sm font-bold uppercase tracking-wider text-aaj-dark truncate">
                  {panelView === 'preferences' ? 'Préférences' : t('nav.notifications')}
                </h2>
                {panelView === 'list' && unreadCount > 0 && (
                  <NotificationCountBadge count={unreadCount} />
                )}
              </div>
              <div className="flex items-center gap-1">
                {panelView === 'list' && (
                  <>
                    <button
                      type="button"
                      onClick={() => refresh()}
                      disabled={refreshing}
                      className="p-1.5 rounded hover:bg-white text-slate-500 hover:text-aaj-royal disabled:opacity-50"
                      aria-label="Actualiser"
                      title="Actualiser"
                    >
                      <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPanelView('preferences')}
                      className="p-1.5 rounded hover:bg-white text-slate-500 hover:text-aaj-royal"
                      aria-label="Préférences de notification"
                      title="Préférences"
                    >
                      <SettingsIcon size={16} aria-hidden="true" />
                    </button>
                  </>
                )}
                <NotificationsClose onClick={closePanel} />
              </div>
            </div>

            {/* Corps */}
            <div className="flex-1 min-h-0 overflow-hidden">
              {panelView === 'preferences' ? (
                <div className="h-full overflow-y-auto">
                  <NotificationPreferences compact />
                </div>
              ) : (
                <NotificationsList compact onItemNavigate={closePanel} />
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
};
