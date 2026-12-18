/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Garde de session :
 * - PC (navigateur) : mise en veille après 30 min sans activité de
 *   l'utilisateur (souris, clavier, toucher, défilement). Pendant 8 h, le
 *   membre reprend sa session en retapant seulement son mot de passe ; au-delà
 *   (ou après une déconnexion volontaire), reconnexion complète. Les requêtes automatiques
 *   (notifications, compteurs) ne comptent pas comme de l'activité. Tant que
 *   le membre est actif, la session est prolongée côté serveur via
 *   POST /auth/refresh (au plus une fois par minute, partagé entre onglets).
 * - Application mobile : la session reste ouverte, un seul téléphone à la fois
 *   (le premier connecté garde la session ; le serveur refuse les autres).
 *   À chaque retour dans l'application (et régulièrement), on vérifie auprès
 *   du serveur que ce téléphone est toujours enregistré (un admin peut le
 *   libérer avec « Déconnecter partout »).
 */

import { useEffect } from 'react';
import { http } from './api';
import { auth, signOut, type User } from './firebase';

type RefreshResponse = {
  user: true | null;
  kind?: 'web' | 'app';
  idleSeconds?: number | null;
  reason?: string;
};

const LAST_ACTIVITY_KEY = 'aaj_last_activity';
const LAST_REFRESH_KEY = 'aaj_last_refresh';
const LOGOUT_REASON_KEY = 'aaj_logout_reason';
const REFRESH_EVERY_MS = 60_000;
const APP_CHECK_EVERY_MS = 2 * 60_000;
const DEFAULT_IDLE_SECONDS = 30 * 60;

const ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;

function readNumber(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}

function writeNumber(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* stockage indisponible : la valeur reste en mémoire seulement */
  }
}

/** Message à afficher sur l'écran de connexion après une déconnexion forcée (lu une seule fois). */
export function consumeLogoutReason(): string | null {
  try {
    const msg = sessionStorage.getItem(LOGOUT_REASON_KEY);
    if (msg) sessionStorage.removeItem(LOGOUT_REASON_KEY);
    return msg;
  } catch {
    return null;
  }
}

function messageFor(reason: string): string {
  if (reason === 'device_released') {
    return 'Ce téléphone a été déconnecté de votre compte. Veuillez vous reconnecter.';
  }
  return 'Votre session a été mise en veille après 30 minutes d’inactivité. Reconnectez-vous pour continuer.';
}

let loggingOut = false;
async function forceLogout(reason: string) {
  if (loggingOut) return;
  loggingOut = true;
  try {
    sessionStorage.setItem(LOGOUT_REASON_KEY, messageFor(reason));
  } catch {
    /* ignore */
  }
  try {
    localStorage.removeItem(LAST_ACTIVITY_KEY);
  } catch {
    /* ignore */
  }
  try {
    // Inactivité : mise en veille (reprise par mot de passe). Téléphone
    // libéré par un admin : déconnexion complète.
    await signOut(auth, { keepResume: reason !== 'device_released' });
  } finally {
    loggingOut = false;
  }
}

export function useSessionGuard(user: User | null) {
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!uid) return;

    let disposed = false;
    let kind: 'web' | 'app' | null = null;
    let idleMs = DEFAULT_IDLE_SECONDS * 1000;
    let refreshing = false;
    const timers: number[] = [];

    const refresh = async () => {
      if (refreshing || disposed) return;
      refreshing = true;
      writeNumber(LAST_REFRESH_KEY, Date.now());
      try {
        const res = await http<RefreshResponse>('/auth/refresh', { method: 'POST' });
        if (disposed) return;
        if (!res.user) {
          await forceLogout(res.reason || 'expired');
          return;
        }
        kind = res.kind || 'web';
        if (res.idleSeconds) idleMs = res.idleSeconds * 1000;
      } catch {
        /* réseau indisponible : on réessaiera à la prochaine activité */
      } finally {
        refreshing = false;
      }
    };

    // ---- PC : suivi de l'activité ----
    let lastLocalWrite = 0;
    const onActivity = () => {
      if (kind === 'app') return;
      const now = Date.now();
      // Limite les écritures localStorage (mousemove est très fréquent).
      if (now - lastLocalWrite > 5_000) {
        lastLocalWrite = now;
        writeNumber(LAST_ACTIVITY_KEY, now);
      }
      if (now - readNumber(LAST_REFRESH_KEY) >= REFRESH_EVERY_MS) void refresh();
    };

    const checkIdle = () => {
      if (kind !== 'web' || disposed) return;
      const last = readNumber(LAST_ACTIVITY_KEY);
      if (last && Date.now() - last >= idleMs) void forceLogout('expired');
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (kind === 'app') void refresh();
      else checkIdle();
    };

    // Au démarrage (connexion, onglet rouvert, ordinateur sorti de veille) :
    // le serveur fait foi. Son cookie expire 30 min après la dernière
    // activité, donc si /auth/refresh accepte la session, elle est encore
    // valide et le compteur repart de maintenant. (Avant, une ancienne date
    // d'activité restée dans le navigateur pouvait couper une session toute
    // neuve juste après la connexion.)
    writeNumber(LAST_ACTIVITY_KEY, Date.now());
    void refresh();

    for (const ev of ACTIVITY_EVENTS) {
      window.addEventListener(ev, onActivity, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', onVisible);
    timers.push(window.setInterval(checkIdle, 15_000));
    timers.push(
      window.setInterval(() => {
        if (kind === 'app' && document.visibilityState === 'visible') void refresh();
      }, APP_CHECK_EVERY_MS)
    );

    return () => {
      disposed = true;
      for (const ev of ACTIVITY_EVENTS) {
        window.removeEventListener(ev, onActivity, { capture: true });
      }
      document.removeEventListener('visibilitychange', onVisible);
      timers.forEach((t) => window.clearInterval(t));
    };
  }, [uid]);
}
