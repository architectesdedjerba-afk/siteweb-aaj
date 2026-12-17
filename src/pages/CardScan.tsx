/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Connecter un ordinateur » (application AAJ) : scanne le QR code affiché
 * par l'ordinateur, puis ouvre la page de connexion par carte, où le membre
 * tape le code à 2 chiffres et autorise l'ordinateur sans la carte (si la
 * carte a été vérifiée sur ce téléphone depuis moins de 6 mois).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import jsQR from 'jsqr';
import { CreditCard, Loader2, LogOut, Monitor, QrCode, ShieldAlert } from 'lucide-react';
import {
  cardLogin,
  cardLoginScanUrl,
  cardSelfLogin,
  parseCardLoginQr,
  type CardAppApprovalState,
  type CardSession,
} from '../lib/cardLogin';

/** « Ordinateurs connectés » : computers logged in with the card or this app. */
function ConnectedComputers() {
  const [items, setItems] = useState<CardSession[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    cardLogin
      .sessions()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 30000);
    return () => window.clearInterval(t);
  }, [load]);

  const revoke = async (id: string | 'all') => {
    setBusy(id);
    try {
      await cardLogin.revokeSession(id);
    } finally {
      setBusy(null);
      load();
    }
  };

  if (items === null) return null;
  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className="space-y-3 pt-4 border-t border-aaj-border">
      <p className="text-[10px] uppercase font-black tracking-[2.5px] text-aaj-gray">Ordinateurs connectés</p>
      {items.length === 0 ? (
        <p className="text-sm text-aaj-gray">Aucun ordinateur connecté avec votre carte ou cette application.</p>
      ) : (
        <>
          <ul className="space-y-2">
            {items.map((it) => (
              <li key={it.id} className="rounded-xl border border-aaj-border p-3 flex items-center gap-3">
                <Monitor className="text-aaj-royal shrink-0" size={20} />
                <div className="flex-1 text-sm min-w-0">
                  <p className="font-bold truncate">
                    {it.device}
                    {it.current && <span className="text-aaj-royal font-normal"> (cet appareil)</span>}
                  </p>
                  <p className="text-aaj-gray text-xs">
                    {it.via === 'app' ? 'Autorisé depuis l’application' : 'Connecté avec la carte'} le{' '}
                    {time(it.since)} · actif {time(it.lastSeen)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => revoke(it.id)}
                  disabled={busy !== null}
                  className="shrink-0 px-3 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-[1.5px] text-aaj-error disabled:opacity-50"
                >
                  {busy === it.id ? <Loader2 size={12} className="animate-spin" /> : 'Déconnecter'}
                </button>
              </li>
            ))}
          </ul>
          {items.length > 1 && (
            <button
              type="button"
              onClick={() => revoke('all')}
              disabled={busy !== null}
              className="w-full py-3 border border-red-200 rounded text-[10px] font-black uppercase tracking-[2px] text-aaj-error flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <LogOut size={14} /> Déconnecter tous les ordinateurs
            </button>
          )}
        </>
      )}
      <p className="text-xs text-aaj-gray-light">
        Un ordinateur est aussi déconnecté automatiquement après 30 minutes d’inactivité.
      </p>
    </div>
  );
}

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

export const CardScanPage = () => {
  const navigate = useNavigate();
  const [state, setState] = useState<CardAppApprovalState | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    cardLogin
      .appState()
      .then(setState)
      .catch(() => setState({ ok: false, code: 'not_logged_in', verifiedAt: null, expiresAt: null, name: '' }));
  }, []);

  const stop = useCallback(() => {
    runningRef.current = false;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stop, [stop]);

  const scan = async () => {
    setError(null);
    setScanning(true);
    await sleep(50);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
    } catch {
      setScanning(false);
      setError("Impossible d'accéder à la caméra. Autorisez l'appareil photo pour l'application, puis réessayez.");
      return;
    }
    runningRef.current = true;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    while (runningRef.current) {
      const video = videoRef.current;
      if (video && ctx && video.videoWidth > 0) {
        const scale = Math.min(1, 800 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
        if (code?.data) {
          const target = parseCardLoginQr(code.data);
          if (target) {
            stop();
            navigate(target);
            return;
          }
          setError('Ce QR code n’est pas celui de la connexion à l’espace adhérents.');
        }
      }
      await sleep(250);
    }
  };

  /** Card check on this phone: unlocks approvals for 6 months. */
  const checkCard = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await cardLogin.start();
      cardSelfLogin.save({ id: s.id, pcSecret: s.pcSecret, pairCode: s.pairCode });
      const u = new URL(cardLoginScanUrl(s));
      navigate(u.pathname + u.search);
    } catch (err: any) {
      setError(err?.message || 'Impossible de lancer la vérification de la carte.');
      setBusy(false);
    }
  };

  const button =
    'w-full bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-[3px] text-[11px] hover:bg-aaj-royal transition-colors disabled:opacity-50 flex items-center justify-center gap-2';

  if (scanning) {
    return (
      <div className="fixed inset-0 z-[1000] bg-black flex flex-col">
        <div className="relative flex-1 overflow-hidden">
          <video ref={videoRef} playsInline muted className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="w-[68vw] max-w-[320px] aspect-square border-2 border-white/90 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
          </div>
        </div>
        <div className="bg-aaj-dark text-white p-5 space-y-3">
          <p className="text-lg font-bold">Visez le QR code affiché sur l’ordinateur</p>
          {error && <p className="text-amber-300 text-sm">{error}</p>}
          <button
            type="button"
            onClick={stop}
            className="w-full py-4 rounded border border-white/30 text-[11px] font-black uppercase tracking-[2px]"
          >
            Annuler
          </button>
        </div>
      </div>
    );
  }

  const verifiedUntil = state?.expiresAt ? new Date(state.expiresAt).toLocaleDateString('fr-FR') : null;

  return (
    <div className="pt-24 pb-16 min-h-screen bg-white text-aaj-dark px-4 flex justify-center">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center gap-3">
          <Monitor className="text-aaj-royal" size={28} />
          <h1 className="font-display text-2xl font-bold">Connecter un ordinateur</h1>
        </div>

        {!state ? (
          <div className="flex justify-center py-10">
            <Loader2 className="animate-spin text-aaj-royal" size={32} />
          </div>
        ) : state.ok ? (
          <>
            <div className="rounded-2xl border border-aaj-border bg-slate-50 p-5 text-sm space-y-2">
              <p>
                Sur l’ordinateur, ouvrez l’espace adhérents et choisissez « Se connecter avec ma carte
                adhérent ». Scannez ensuite le QR code affiché, tapez le code à 2 chiffres et autorisez
                la connexion : pas besoin de la carte.
              </p>
              {verifiedUntil && (
                <p className="text-aaj-gray">Carte vérifiée sur ce téléphone, valable jusqu’au {verifiedUntil}.</p>
              )}
            </div>
            {error && <p className="text-aaj-error text-sm">{error}</p>}
            <button type="button" className={button} onClick={scan}>
              <QrCode size={16} /> Scanner le QR code
            </button>
          </>
        ) : state.code === 'card_required' || state.code === 'card_expired' ? (
          <>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm space-y-2">
              <p className="font-bold">
                {state.code === 'card_expired'
                  ? 'Votre carte doit être revérifiée sur ce téléphone (tous les 6 mois).'
                  : 'Vérifiez d’abord votre carte sur ce téléphone.'}
              </p>
              <p className="text-aaj-gray">
                Une seule vérification, et l’application pourra autoriser vos connexions sur ordinateur
                sans la carte pendant 6 mois.
              </p>
            </div>
            {error && <p className="text-aaj-error text-sm">{error}</p>}
            <button type="button" className={button} onClick={checkCard} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" size={16} /> : <CreditCard size={16} />}
              Vérifier ma carte
            </button>
          </>
        ) : (
          <div className="rounded-2xl border border-red-200 bg-aaj-error-soft p-5 space-y-2 text-sm">
            <ShieldAlert className="text-aaj-error" size={28} />
            <p className="font-bold">
              {state.code === 'card_revoked'
                ? 'Compte inactif ou carte désactivée. Contactez l’administration.'
                : state.code === 'not_app'
                  ? 'Cette fonction est disponible dans l’application Android AAJ Adhérents.'
                  : 'Connectez-vous d’abord à l’application.'}
            </p>
          </div>
        )}
        {state && state.code !== 'not_logged_in' && <ConnectedComputers />}
      </div>
    </div>
  );
};
