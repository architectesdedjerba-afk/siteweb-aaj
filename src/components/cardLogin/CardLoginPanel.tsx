/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Computer side of the card login: shows a single-use QR code (90 s) and a
 * 2-digit code, then waits while the member verifies their card on the phone.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, CreditCard, Loader2, RefreshCw, ShieldAlert, Smartphone } from 'lucide-react';
import { isAndroidAppShell } from '../../lib/appMode';
import { auth } from '../../lib/firebase';
import {
  cardLogin,
  cardLoginScanUrl,
  cardSelfLogin,
  type CardLoginStart,
  type CardLoginStatus,
} from '../../lib/cardLogin';

const FINAL: CardLoginStatus[] = ['consumed', 'rejected', 'cancelled', 'expired'];

/**
 * In the AAJ Android app there is no computer: the phone checks the card
 * itself (the QR would be shown on the phone that has to scan it).
 */
function CardLoginSelfStart({ onCancel }: { onCancel?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      const s = await cardLogin.start();
      cardSelfLogin.save({ id: s.id, pcSecret: s.pcSecret, pairCode: s.pairCode });
      const u = new URL(cardLoginScanUrl(s));
      window.location.assign(u.pathname + u.search);
    } catch (err: any) {
      setError(
        err?.code === 'rate_limited'
          ? 'Trop de tentatives. Réessayez dans un moment.'
          : 'Impossible de lancer la vérification de la carte.'
      );
      setBusy(false);
    }
  };
  return (
    <div className="rounded border border-aaj-border bg-slate-50 p-6 text-center flex flex-col items-center gap-4">
      <CreditCard className="text-aaj-royal" size={36} />
      <p className="text-aaj-dark font-bold max-w-sm">Connexion avec votre carte adhérent</p>
      <p className="text-aaj-gray text-sm max-w-sm">
        Préparez votre carte : ce téléphone va la photographier en 2 étapes. Ensuite, l’application
        pourra autoriser vos connexions sur ordinateur sans la carte pendant 6 mois.
      </p>
      {error && <p className="text-aaj-error text-sm">{error}</p>}
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="bg-aaj-dark text-white px-6 py-3 rounded font-black uppercase tracking-[2px] text-[11px] hover:bg-aaj-royal transition-colors flex items-center gap-2 disabled:opacity-50"
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <CreditCard size={14} />}
        Vérifier ma carte
      </button>
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="text-aaj-gray hover:text-aaj-royal text-[10px] font-black uppercase tracking-[2.5px]"
        >
          Annuler
        </button>
      )}
    </div>
  );
}

export function CardLoginPanel({ onCancel }: { onCancel?: () => void }) {
  if (isAndroidAppShell()) return <CardLoginSelfStart onCancel={onCancel} />;
  return <CardLoginQrPanel onCancel={onCancel} />;
}

function CardLoginQrPanel({ onCancel }: { onCancel?: () => void }) {
  const [start, setStart] = useState<CardLoginStart | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [status, setStatus] = useState<CardLoginStatus | 'starting' | 'error'>('starting');
  const [message, setMessage] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const startRef = useRef<CardLoginStart | null>(null);
  const statusRef = useRef<string>('starting');
  statusRef.current = status;

  const begin = useCallback(async () => {
    setStatus('starting');
    setReason(null);
    setQr(null);
    try {
      const s = await cardLogin.start();
      startRef.current = s;
      setStart(s);
      setQr(
        await QRCode.toDataURL(cardLoginScanUrl(s), {
          errorCorrectionLevel: 'M',
          margin: 2,
          width: 280,
          color: { dark: '#000000', light: '#ffffff' },
        })
      );
      setStatus('pending');
      setMessage(
        'Scannez ce QR code avec l’application AAJ (« Connecter un ordinateur ») ou avec l’appareil photo de votre téléphone.'
      );
    } catch (err: any) {
      setStatus('error');
      setMessage(
        err?.code === 'rate_limited'
          ? 'Trop de tentatives. Réessayez dans un moment.'
          : 'Impossible de lancer la connexion par carte.'
      );
    }
  }, []);

  useEffect(() => {
    begin();
    return () => {
      // Leaving the panel: cancel the pending request so the QR can't be used.
      const s = startRef.current;
      if (s && !FINAL.includes(statusRef.current as CardLoginStatus)) {
        cardLogin.cancel(s.id, s.pcSecret).catch(() => undefined);
      }
    };
  }, [begin]);

  // Countdown of the QR validity (only while not yet scanned).
  useEffect(() => {
    if (!start || status !== 'pending') return;
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(start.scanExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(left);
    };
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [start, status]);

  // Poll the request status.
  useEffect(() => {
    if (!start || FINAL.includes(status as CardLoginStatus) || status === 'starting' || status === 'error') {
      return;
    }
    let stopped = false;
    const poll = async () => {
      try {
        const res = await cardLogin.status(start.id, start.pcSecret);
        if (stopped) return;
        setStatus(res.status);
        setMessage(res.message);
        if (res.reason) setReason(res.reason);
        if (res.status === 'consumed' && res.user) {
          auth.setUser(res.user);
        }
      } catch {
        /* network hiccup: keep polling */
      }
    };
    const t = window.setInterval(poll, 2000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [start, status]);

  const box =
    'rounded border border-aaj-border bg-slate-50 p-6 text-center flex flex-col items-center gap-5';

  if (status === 'starting') {
    return (
      <div className={box}>
        <Loader2 className="animate-spin text-aaj-royal" size={32} />
        <p className="text-aaj-gray text-sm">Préparation du QR code…</p>
      </div>
    );
  }

  if (status === 'device_conflict' || status === 'release_requested') {
    const requested = status === 'release_requested';
    const askRelease = async () => {
      if (!start) return;
      setReleaseBusy(true);
      try {
        const res = await cardLogin.releaseRequest(start.id, start.pcSecret);
        setStatus(res.status);
        setMessage(res.message);
      } catch (err: any) {
        setMessage(err?.message || 'Impossible d’envoyer la demande. Réessayez.');
      } finally {
        setReleaseBusy(false);
      }
    };
    return (
      <div className={box}>
        <Smartphone className={requested ? 'text-aaj-royal' : 'text-amber-600'} size={40} />
        <p className="text-aaj-dark font-bold max-w-sm">
          {requested
            ? 'Demande envoyée à l’administration.'
            : 'Votre compte est déjà connecté sur un autre téléphone.'}
        </p>
        <p className="text-aaj-gray text-sm max-w-sm">
          {requested
            ? 'Restez sur cet écran : vous serez connecté dès que l’administration aura déconnecté votre ancien téléphone. Vous recevrez aussi un e-mail.'
            : 'Déconnectez-vous d’abord de l’autre téléphone. S’il est perdu ou cassé, demandez à l’administration de le déconnecter : votre carte vient d’être vérifiée et sert de preuve d’identité.'}
        </p>
        {requested ? (
          <Loader2 className="animate-spin text-aaj-gray-light" size={20} />
        ) : (
          <button
            type="button"
            onClick={askRelease}
            disabled={releaseBusy}
            className="bg-aaj-dark text-white px-6 py-3 rounded font-black uppercase tracking-[2px] text-[11px] hover:bg-aaj-royal transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {releaseBusy ? <Loader2 size={14} className="animate-spin" /> : <ShieldAlert size={14} />}
            Demander la déconnexion de mon ancien téléphone
          </button>
        )}
        {!requested && message && <p className="text-aaj-gray-light text-xs max-w-sm">{message}</p>}
        <button
          type="button"
          onClick={begin}
          className="text-aaj-gray hover:text-aaj-royal text-[10px] font-black uppercase tracking-[2.5px] flex items-center gap-2"
        >
          <RefreshCw size={12} /> Recommencer
        </button>
      </div>
    );
  }

  if (status === 'consumed' || status === 'approved') {
    return (
      <div className={box}>
        <CheckCircle2 className="text-aaj-royal" size={40} />
        <p className="text-aaj-dark font-bold">Carte vérifiée — connexion…</p>
      </div>
    );
  }

  if (status === 'rejected' || status === 'expired' || status === 'cancelled' || status === 'error') {
    return (
      <div className={box}>
        <ShieldAlert className="text-aaj-error" size={36} />
        <p className="text-aaj-dark font-bold">{message}</p>
        {reason && <p className="text-aaj-gray text-sm max-w-sm">{reason}</p>}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={begin}
            className="bg-aaj-dark text-white px-6 py-3 rounded font-black uppercase tracking-[2px] text-[11px] hover:bg-aaj-royal transition-colors flex items-center gap-2"
          >
            <RefreshCw size={14} /> Recommencer
          </button>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-aaj-gray hover:text-aaj-royal px-4 py-3 text-[11px] font-black uppercase tracking-[2px]"
            >
              Retour
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={box}>
      {status === 'pending' && qr ? (
        <>
          <div className="bg-white rounded border border-aaj-border p-2">
            <img src={qr} alt="QR code de connexion" width={240} height={240} />
          </div>
          <div>
            <p className="text-[10px] uppercase font-black tracking-[2.5px] text-aaj-gray-light mb-1">
              Code à saisir sur le téléphone
            </p>
            <p className="font-display text-5xl font-bold tracking-[0.3em] text-aaj-royal pl-[0.3em]">
              {start?.pairCode}
            </p>
          </div>
          <p className="text-aaj-gray text-sm max-w-sm">{message}</p>
          <p className="text-aaj-gray-light text-[11px] uppercase tracking-[2px]">
            {secondsLeft > 0 ? `QR valable encore ${secondsLeft} s — usage unique` : 'QR expiré'}
          </p>
        </>
      ) : (
        <>
          <Smartphone className="text-aaj-royal" size={40} />
          {start && (
            <div>
              <p className="text-[10px] uppercase font-black tracking-[2.5px] text-aaj-gray-light mb-1">
                Code à saisir sur le téléphone
              </p>
              <p className="font-display text-5xl font-bold tracking-[0.3em] text-aaj-royal pl-[0.3em]">
                {start.pairCode}
              </p>
            </div>
          )}
          <p className="text-aaj-dark font-bold max-w-sm">{message}</p>
          <Loader2 className="animate-spin text-aaj-gray-light" size={20} />
        </>
      )}
      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="text-aaj-gray-light hover:text-aaj-royal text-[10px] font-black uppercase tracking-[2.5px]"
        >
          Annuler
        </button>
      )}
    </div>
  );
}
