/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Phone side of the card login (/connexion-carte?r=…&t=…), opened by scanning
 * the QR code displayed on the computer:
 *   1. shows which computer asked to log in, the member types its 2-digit code;
 *   2. the camera films the card while the member follows random gestures;
 *   3. the frames are sent to the server (AI check, admin review as fallback).
 */

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  Monitor,
  ShieldAlert,
} from 'lucide-react';
import {
  cardLogin,
  cardSelfLogin,
  type CardAppApprovalState,
  type CardLoginStep,
} from '../lib/cardLogin';
import { auth } from '../lib/firebase';
import { GuideZone, StepAnimation } from '../components/cardLogin/StepGuide';

type Phase =
  | 'claiming'
  | 'pair'
  | 'approve'
  | 'intro'
  | 'capturing'
  | 'uploading'
  | 'review'
  | 'done'
  | 'failed';

/** Pictures taken each time the member presses the capture button. */
const FRAMES_PER_STEP = 3;
/** Gap between those pictures (natural hand movement helps the check). */
const FRAME_GAP_MS = 350;

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  const max = 1024;
  const w = video.videoWidth;
  const h = video.videoHeight;
  const scale = Math.min(1, max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('canvas'));
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.85)
  );
}

export const CardLoginPage = () => {
  const [params] = useSearchParams();
  const requestId = params.get('r') || '';
  const scanToken = params.get('t') || '';

  const [phase, setPhase] = useState<Phase>('claiming');
  const [error, setError] = useState<string | null>(null);
  const [phoneSecret, setPhoneSecret] = useState('');
  const [device, setDevice] = useState('');
  const [requestedAt, setRequestedAt] = useState<string | null>(null);
  const [steps, setSteps] = useState<CardLoginStep[]>([]);
  const [pairCode, setPairCode] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [resultMessage, setResultMessage] = useState('');
  const [hints, setHints] = useState<string[]>([]);
  const [canRetry, setCanRetry] = useState(false);
  const [retryBusy, setRetryBusy] = useState(false);
  const [appApproval, setAppApproval] = useState<CardAppApprovalState | null>(null);
  const [approveBusy, setApproveBusy] = useState(false);
  // Card check started by the AAJ app on this same phone (login to the app,
  // or the 6-monthly re-check): no computer, the code is known.
  const [self] = useState(() => cardSelfLogin.load(requestId));

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const claimedRef = useRef(false);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  // 1. Claim the QR code (single use).
  useEffect(() => {
    if (claimedRef.current) return; // StrictMode double-invoke guard
    claimedRef.current = true;
    if (!requestId || !scanToken) {
      setError('Lien invalide. Scannez le QR code affiché sur votre ordinateur.');
      setPhase('failed');
      return;
    }
    cardLogin
      .claim(requestId, scanToken)
      .then((res) => {
        setPhoneSecret(res.phoneSecret);
        setDevice(res.device);
        setRequestedAt(res.requestedAt);
        setSteps(res.steps);
        setAppApproval(res.appApproval ?? null);
        // Remove the one-time token from the address bar / history.
        window.history.replaceState(null, '', '/connexion-carte');
        if (self) {
          setPairCode(self.pairCode);
          return cardLogin.pair(requestId, res.phoneSecret, self.pairCode).then(() => setPhase('intro'));
        }
        setPhase('pair');
      })
      .catch((err: any) => {
        setError(err?.message || 'QR code invalide.');
        setPhase('failed');
      });
    return () => stopCamera();
  }, [requestId, scanToken]);

  // Card check started from the app itself: once the card is accepted, this
  // phone (the "computer" of the request) collects the app session.
  useEffect(() => {
    if (!self || (phase !== 'done' && phase !== 'review')) return;
    let stopped = false;
    const t = window.setInterval(async () => {
      try {
        const res = await cardLogin.status(self.id, self.pcSecret);
        if (stopped) return;
        if (res.status === 'consumed' && res.user) {
          stopped = true;
          window.clearInterval(t);
          cardSelfLogin.clear();
          auth.setUser(res.user);
          window.location.replace('/espace-adherents');
        } else if (res.status === 'device_conflict' || res.status === 'rejected' || res.status === 'expired') {
          stopped = true;
          window.clearInterval(t);
          cardSelfLogin.clear();
          setError(res.reason || res.message);
          setPhase('failed');
        }
      } catch {
        /* keep polling */
      }
    }, 2000);
    return () => {
      stopped = true;
      window.clearInterval(t);
    };
  }, [self, phase]);

  const approveFromApp = async () => {
    setApproveBusy(true);
    setError(null);
    try {
      const res = await cardLogin.appApprove(requestId, phoneSecret, pairCode);
      setResultMessage(res.message);
      setPhase('done');
    } catch (err: any) {
      setError(err?.message || 'Autorisation impossible.');
      // Not (or no longer) allowed without the card: fall back to the card.
      if (err?.code === 'pair_mismatch' || err?.code === 'bad_state' || err?.code === 'expired') {
        setPhase('failed');
      } else {
        setAppApproval(null);
        setPhase('intro');
      }
    } finally {
      setApproveBusy(false);
    }
  };

  // Poll while an administrator reviews the card.
  useEffect(() => {
    if (phase !== 'review') return;
    const t = window.setInterval(async () => {
      try {
        const res = await cardLogin.phoneStatus(requestId, phoneSecret);
        if (res.hints) setHints(res.hints);
        setCanRetry(!!res.canRetry);
        if (res.status === 'approved' || res.status === 'consumed') {
          setResultMessage(res.message);
          setPhase('done');
        } else if (res.status !== 'review') {
          setError(res.reason || res.message);
          setPhase('failed');
        }
      } catch {
        /* keep polling */
      }
    }, 3000);
    return () => window.clearInterval(t);
  }, [phase, requestId, phoneSecret]);

  const submitPair = async () => {
    setPairBusy(true);
    setError(null);
    try {
      await cardLogin.pair(requestId, phoneSecret, pairCode);
      setPhase(appApproval?.ok ? 'approve' : 'intro');
    } catch (err: any) {
      setError(err?.message || 'Code incorrect.');
      setPhase('failed');
    } finally {
      setPairBusy(false);
    }
  };

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      return true;
    } catch {
      setError(
        "Impossible d'accéder à la caméra. Autorisez l'accès à l'appareil photo pour ce site, puis réessayez."
      );
      return false;
    }
  };

  const framesRef = useRef<Array<{ step: string; blob: Blob }>>([]);
  const [shooting, setShooting] = useState(false);

  const run = async () => {
    framesRef.current = [];
    setStepIndex(0);
    setPhase('capturing');
    // Let React mount the <video> before attaching the stream.
    await sleep(50);
    if (!(await startCamera())) {
      setPhase('intro');
    }
  };

  const cancelCapture = () => {
    stopCamera();
    setPhase('intro');
  };

  /** The member presses the button once the step is in place. */
  const captureStep = async () => {
    const video = videoRef.current;
    if (!video || shooting) return;
    setShooting(true);
    try {
      for (let i = 0; i < 40 && video.videoWidth === 0; i++) await sleep(100);
      for (let k = 0; k < FRAMES_PER_STEP; k++) {
        if (k > 0) await sleep(FRAME_GAP_MS);
        framesRef.current.push({ step: steps[stepIndex].id, blob: await captureFrame(video) });
      }
    } catch {
      setShooting(false);
      stopCamera();
      setError('La capture a échoué. Réessayez.');
      setPhase('intro');
      return;
    }
    setShooting(false);
    if (stepIndex + 1 < steps.length) {
      setStepIndex(stepIndex + 1);
      return;
    }
    stopCamera();
    await upload(framesRef.current);
  };

  const upload = async (frames: Array<{ step: string; blob: Blob }>) => {
    setPhase('uploading');
    try {
      const res = await cardLogin.verify(requestId, phoneSecret, pairCode, frames);
      setResultMessage(res.message);
      setHints(res.hints ?? []);
      setCanRetry(!!res.canRetry);
      if (res.status === 'approved' || res.status === 'consumed') setPhase('done');
      else if (res.status === 'review') setPhase('review');
      else {
        setError(res.reason || res.message);
        setPhase('failed');
      }
    } catch (err: any) {
      setError(err?.message || "L'envoi a échoué.");
      setPhase('failed');
    }
  };

  const retry = async () => {
    setRetryBusy(true);
    try {
      const res = await cardLogin.retry(requestId, phoneSecret);
      setSteps(res.steps);
      setHints([]);
      setError(null);
      setCanRetry(false);
      setPhase('intro');
    } catch (err: any) {
      setError(err?.message || 'Impossible de refaire un essai.');
      setCanRetry(false);
      setPhase('failed');
    } finally {
      setRetryBusy(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div className="pt-24 pb-16 min-h-screen bg-white text-aaj-dark px-4 flex justify-center">
      <div className="w-full max-w-md">
        <div className="flex items-center gap-3 mb-6">
          <CreditCard className="text-aaj-royal" size={28} />
          <h1 className="font-display text-2xl font-bold">Connexion avec ma carte</h1>
        </div>
        {children}
      </div>
    </div>
  );

  const button =
    'w-full bg-aaj-dark text-white py-4 rounded font-black uppercase tracking-[3px] text-[11px] hover:bg-aaj-royal transition-colors disabled:opacity-50 flex items-center justify-center gap-2';

  if (phase === 'claiming') {
    return shell(
      <div className="flex justify-center py-20">
        <Loader2 className="animate-spin text-aaj-royal" size={40} />
      </div>
    );
  }

  const hintsList = hints.length > 0 && (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-left space-y-2">
      <p className="text-sm font-bold">Points non validés lors de la vérification :</p>
      <ul className="list-disc pl-5 space-y-1 text-sm text-aaj-gray">
        {hints.map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ul>
    </div>
  );

  const retryButton = canRetry && (
    <button type="button" className={button} onClick={retry} disabled={retryBusy}>
      {retryBusy ? <Loader2 className="animate-spin" size={16} /> : <Camera size={16} />}
      Refaire un essai
    </button>
  );

  if (phase === 'failed') {
    return shell(
      <div className="rounded-2xl border border-red-200 bg-aaj-error-soft p-6 space-y-3">
        <ShieldAlert className="text-aaj-error" size={32} />
        <p className="font-bold">{error || 'Connexion refusée.'}</p>
        {hintsList}
        {retryButton}
        <p className="text-aaj-gray text-sm">
          Pour réessayer, relancez la connexion par carte depuis votre ordinateur et scannez le nouveau
          QR code.
        </p>
      </div>
    );
  }

  if (phase === 'approve') {
    return shell(
      <div className="space-y-6">
        <div className="rounded-2xl border border-aaj-border bg-slate-50 p-5 flex gap-4">
          <Monitor className="text-aaj-royal shrink-0" size={28} />
          <div className="text-sm space-y-2">
            <p className="font-bold">Autoriser la connexion de {device} ?</p>
            <p className="text-aaj-gray">
              Ce téléphone est enregistré et votre carte y a été vérifiée
              {appApproval?.verifiedAt
                ? ` le ${new Date(appApproval.verifiedAt).toLocaleDateString('fr-FR')}`
                : ''}
              {appApproval?.name ? ` (${appApproval.name})` : ''} : pas besoin de la carte.
            </p>
            <p className="text-aaj-gray">
              Si ce n&apos;est pas vous qui êtes devant cet ordinateur, n&apos;autorisez pas.
            </p>
          </div>
        </div>
        {error && <p className="text-aaj-error text-sm">{error}</p>}
        <button type="button" className={button} onClick={approveFromApp} disabled={approveBusy}>
          {approveBusy ? <Loader2 className="animate-spin" size={16} /> : <CheckCircle2 size={16} />}
          Autoriser
        </button>
        <button
          type="button"
          onClick={() => setPhase('intro')}
          disabled={approveBusy}
          className="w-full text-aaj-gray hover:text-aaj-royal text-[10px] font-black uppercase tracking-[2.5px] py-2"
        >
          Vérifier plutôt avec ma carte
        </button>
      </div>
    );
  }

  if (phase === 'pair') {
    return shell(
      <div className="space-y-6">
        <div className="rounded-2xl border border-aaj-border bg-slate-50 p-5 flex gap-4">
          <Monitor className="text-aaj-royal shrink-0" size={28} />
          <div className="text-sm">
            <p className="font-bold">Connexion demandée depuis {device}</p>
            {requestedAt && (
              <p className="text-aaj-gray">
                à {new Date(requestedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
            <p className="text-aaj-gray mt-2">
              Si ce n&apos;est pas vous qui êtes devant cet ordinateur, arrêtez-vous ici.
            </p>
          </div>
        </div>
        <div className="space-y-2">
          <label className="text-[10px] uppercase font-black tracking-[2.5px] text-aaj-gray">
            Code à 2 chiffres affiché sur l&apos;ordinateur
          </label>
          <input
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={2}
            autoFocus
            value={pairCode}
            onChange={(e) => setPairCode(e.target.value.replace(/\D/g, '').slice(0, 2))}
            className="w-full bg-white border border-aaj-border rounded-xl px-5 py-4 text-center text-4xl tracking-[0.5em] font-bold focus:outline-none focus:border-aaj-royal"
          />
          <p className="text-aaj-gray-light text-xs">Attention : un code erroné annule la demande.</p>
        </div>
        <button
          type="button"
          className={button}
          disabled={pairCode.length !== 2 || pairBusy}
          onClick={submitPair}
        >
          {pairBusy ? <Loader2 className="animate-spin" size={16} /> : 'Continuer'}
        </button>
      </div>
    );
  }

  if (phase === 'intro') {
    return shell(
      <div className="space-y-6">
        <div className="rounded-2xl border border-aaj-border bg-slate-50 p-5 space-y-3 text-sm">
          <p className="font-bold">Préparez votre carte adhérent (la vraie carte, pas une photo).</p>
          <ul className="list-disc pl-5 text-aaj-gray space-y-1">
            <li>Placez-vous dans un endroit bien éclairé.</li>
            <li>Tenez la carte dans la main, la face avec votre nom et le QR code visible.</li>
            <li>
              {steps.length} étapes : pour chacune, mettez-vous en place puis appuyez sur
              « Capturer ». Vous avez tout votre temps.
            </li>
          </ul>
        </div>
        {(self || appApproval?.code === 'card_required' || appApproval?.code === 'card_expired') && (
          <p className="text-aaj-gray text-sm">
            {appApproval?.code === 'card_expired'
              ? 'Votre carte doit être revérifiée sur ce téléphone (tous les 6 mois). '
              : ''}
            Une fois la carte vérifiée ici, l&apos;application pourra autoriser vos connexions sur
            ordinateur sans la carte pendant 6 mois.
          </p>
        )}
        {error && <p className="text-aaj-error text-sm">{error}</p>}
        <button type="button" className={button} onClick={run}>
          <Camera size={16} /> Ouvrir la caméra
        </button>
      </div>
    );
  }

  if (phase === 'capturing') {
    const step = steps[stepIndex];
    return (
      <div className="fixed inset-0 z-[1000] bg-black flex flex-col">
        <div className="relative flex-1 overflow-hidden">
          <video
            ref={videoRef}
            playsInline
            muted
            className="absolute inset-0 w-full h-full object-cover"
          />
          {/* Card-shaped guide (portrait, ID-1 ratio 54 × 85.6 mm). */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div
              className="relative border-2 border-white/90 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]"
              style={{ height: '62%', aspectRatio: '54 / 85.6' }}
            >
              {step && <GuideZone stepId={step.id} />}
            </div>
          </div>
        </div>
        <div className="bg-aaj-dark text-white p-5 space-y-2">
          <p className="text-[10px] uppercase font-black tracking-[2.5px] text-white/60">
            Étape {stepIndex + 1} / {steps.length}
          </p>
          <div className="flex items-center gap-4">
            {step && <StepAnimation key={step.id} stepId={step.id} />}
            <p className="text-xl font-bold">{step?.instruction}</p>
          </div>
          <p className="text-sky-300 text-sm h-5">
            {shooting ? 'Ne bougez plus…' : 'Appuyez sur « Capturer » quand vous êtes prêt.'}
          </p>
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={cancelCapture}
              disabled={shooting}
              className="px-4 py-4 rounded border border-white/30 text-[11px] font-black uppercase tracking-[2px] disabled:opacity-50"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={captureStep}
              disabled={shooting}
              className="flex-1 bg-white text-aaj-dark py-4 rounded font-black uppercase tracking-[3px] text-[11px] disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {shooting ? <Loader2 className="animate-spin" size={16} /> : <Camera size={16} />}
              Capturer
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === 'uploading') {
    return shell(
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <Loader2 className="animate-spin text-aaj-royal" size={40} />
        <p className="font-bold">Vérification de votre carte…</p>
        <p className="text-aaj-gray text-sm">Cela peut prendre jusqu&apos;à 30 secondes.</p>
      </div>
    );
  }

  if (phase === 'review') {
    return shell(
      <div className="rounded-2xl border border-aaj-border bg-slate-50 p-6 space-y-3 text-center">
        <Clock className="text-aaj-royal mx-auto" size={36} />
        <p className="font-bold">
          {self
            ? 'Un administrateur doit confirmer votre carte. Gardez cette page ouverte ; vous serez connecté automatiquement.'
            : resultMessage}
        </p>
        <Loader2 className="animate-spin text-aaj-gray-light mx-auto" size={20} />
        {hintsList}
        {retryButton}
      </div>
    );
  }

  return shell(
    <div className="rounded-2xl border border-aaj-border bg-aaj-soft p-6 space-y-3 text-center">
      <CheckCircle2 className="text-aaj-royal mx-auto" size={40} />
      <p className="font-bold">{self ? 'Carte vérifiée ! Connexion…' : resultMessage || 'Carte vérifiée !'}</p>
      {self ? (
        <Loader2 className="animate-spin text-aaj-gray-light mx-auto" size={20} />
      ) : (
        <p className="text-aaj-gray text-sm">Vous pouvez fermer cette page.</p>
      )}
    </div>
  );
};
