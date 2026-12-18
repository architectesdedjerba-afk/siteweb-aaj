/**
 * Protection des cartes (PAU, Djerba UNESCO) — côté navigateur.
 *
 * Les données cartographiques arrivent chiffrées (cf. api/lib/map_guard.php) :
 *   "AAJM" | kid (8 octets, AAAAMMJJ) | iv (16) | AES-128-CTR(gzip(données))
 * La clé du jour, propre au compte connecté, est importée une fois en
 * CryptoKey non exportable et n'est jamais conservée en clair. Les plans
 * scannés sont affichés depuis une URL blob révoquée dès le chargement :
 * aucune adresse ne permet de les rouvrir ou de les enregistrer.
 */

const API_BASE = '/api';
const MAP_HEADERS = { 'X-AAJ-Map': '1' };
const MAGIC = 'AAJM';
/** Événement window émis quand une ressource cartographique ne peut être chargée. */
export const MAP_ERROR_EVENT = 'aaj-map-error';

const keys = new Map<string, Promise<CryptoKey>>();

async function guardedFetch(path: string): Promise<Response> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    cache: 'no-store',
    headers: MAP_HEADERS,
  });
  if (!res.ok) {
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      /* non-json */
    }
    const err: any = new Error(data?.message || data?.error || `HTTP ${res.status}`);
    err.code = data?.error || `http_${res.status}`;
    err.status = res.status;
    throw err;
  }
  return res;
}

function loadKey(kid: string): Promise<CryptoKey> {
  let p = keys.get(kid);
  if (!p) {
    p = (async () => {
      const res = await guardedFetch('/map-key');
      const { kid: got, k } = (await res.json()) as { kid: string; k: string };
      if (got !== kid) throw Object.assign(new Error('Clé de carte périmée'), { code: 'stale_key' });
      const raw = Uint8Array.from(atob(k), (c) => c.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', raw, { name: 'AES-CTR' }, false, ['decrypt']);
      raw.fill(0);
      return key;
    })();
    p.catch(() => keys.delete(kid));
    keys.set(kid, p);
  }
  return p;
}

async function gunzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

async function decode(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buf, 0, Math.min(28, buf.byteLength));
  const ascii = String.fromCharCode(...head);
  if (buf.byteLength < 28 || ascii.slice(0, 4) !== MAGIC) {
    throw new Error('Réponse cartographique invalide');
  }
  const kid = ascii.slice(4, 12);
  const iv = new Uint8Array(buf.slice(12, 28));
  let key: CryptoKey;
  try {
    key = await loadKey(kid);
  } catch (e: any) {
    // Changement de jour entre la clé et la donnée : on redemande la clé.
    if (e?.code !== 'stale_key') throw e;
    keys.delete(kid);
    key = await loadKey(kid);
  }
  const plain = await crypto.subtle.decrypt({ name: 'AES-CTR', counter: iv, length: 128 }, key, buf.slice(28));
  return gunzip(plain);
}

/** Charge une ressource cartographique protégée et renvoie ses octets en clair. */
export async function fetchMapBytes(path: string): Promise<ArrayBuffer> {
  try {
    const res = await guardedFetch(path);
    return await decode(await res.arrayBuffer());
  } catch (e: any) {
    // Signalé à l'interface (bandeau sur la carte) plutôt que seulement en console.
    window.dispatchEvent(
      new CustomEvent(MAP_ERROR_EVENT, {
        detail: { path, status: e?.status ?? null, message: e?.message || String(e) },
      })
    );
    throw e;
  }
}

/** Charge une ressource cartographique protégée au format JSON. */
export async function fetchMapJson<T = any>(path: string): Promise<T> {
  const buf = await fetchMapBytes(path);
  return JSON.parse(new TextDecoder().decode(buf)) as T;
}

/** Charge un plan scanné protégé sous forme de Blob (jamais d'URL publique). */
export async function fetchMapBlob(path: string): Promise<Blob> {
  const buf = await fetchMapBytes(path);
  const b = new Uint8Array(buf, 0, Math.min(12, buf.byteLength));
  const type =
    b[0] === 0x89 && b[1] === 0x50
      ? 'image/png'
      : b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57
        ? 'image/webp'
        : 'image/jpeg';
  return new Blob([buf], { type });
}

/**
 * Affiche un Blob dans une <img> via une URL révoquée dès le chargement :
 * l'image reste affichée mais son adresse ne mène plus à rien.
 */
export function setProtectedImageSrc(img: HTMLImageElement, blob: Blob, onload?: () => void): void {
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    URL.revokeObjectURL(url);
    onload?.();
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

const block = (e: Event) => {
  e.preventDefault();
  e.stopPropagation();
};

/**
 * Protège le conteneur d'une carte : pas de clic droit (« Enregistrer
 * l'image… »), de glisser-déposer, de sélection ni de copie ; masquée à
 * l'impression (cf. .aaj-protected-map dans index.css). Renvoie la fonction
 * de nettoyage.
 */
export function protectMapElement(el: HTMLElement): () => void {
  el.classList.add('aaj-protected-map');
  const evs = ['contextmenu', 'dragstart', 'selectstart', 'copy', 'cut'] as const;
  evs.forEach((ev) => el.addEventListener(ev, block, true));
  return () => {
    evs.forEach((ev) => el.removeEventListener(ev, block, true));
    el.classList.remove('aaj-protected-map');
  };
}
