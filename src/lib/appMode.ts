/**
 * Détecte si le site tourne dans l'application mobile « AAJ Adhérents » :
 * - Android : l'APK ajoute « AAJApp » au user-agent de sa WebView ;
 * - iPhone / Android : site installé sur l'écran d'accueil (mode standalone).
 *
 * En mode application, seules les pages de l'espace adhérents sont
 * présentées (pas de menu ni de pied de page du site public).
 */
export function isMobileApp(): boolean {
  if (typeof window === 'undefined') return false;
  if (/AAJApp/i.test(navigator.userAgent)) return true;
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(standalone);
}

/**
 * L'application Android « AAJ Adhérents » (WebView, user-agent « AAJApp »).
 * C'est la seule que le serveur reconnaît comme application (session d'un
 * seul téléphone) : elle seule peut autoriser un ordinateur sans la carte.
 */
export function isAndroidAppShell(): boolean {
  return typeof navigator !== 'undefined' && /AAJApp/i.test(navigator.userAgent);
}

export function isAndroidDevice(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    // iPadOS se présente comme un Mac avec écran tactile
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}
