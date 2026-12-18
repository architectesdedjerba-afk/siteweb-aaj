/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Carte de membre numérique : dessinée dans un canvas (aperçu, plein écran
 * et téléchargement en PNG), avec le QR code de vérification publique
 * (/verifier/…), lisible par n'importe quel téléphone.
 *
 * Apple Wallet / Google Wallet exigent un certificat Apple Developer et un
 * compte émetteur Google : la carte s'ajoute ici à l'écran d'accueil ou
 * s'enregistre en image dans la galerie.
 */
import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Expand, Loader2, Smartphone, X } from 'lucide-react';
import { api } from '../../lib/api';

const W = 1012; // 85,6 × 53,98 mm à ~300 dpi
const H = 638;

function statusOf(p: any): { ok: boolean; label: string; validity: string } {
  const now = new Date();
  const y = now.getFullYear();
  const paid = (yy: number) => !!p?.cotisations?.[String(yy)]?.paid;
  if (paid(y + 1)) return { ok: true, label: 'À JOUR', validity: `31/12/${y + 1}` };
  if (paid(y)) return { ok: true, label: 'À JOUR', validity: `31/12/${y}` };
  if (paid(y - 1) && now.getMonth() < 3)
    return { ok: true, label: 'PÉRIODE DE GRÂCE', validity: `31/03/${y}` };
  return { ok: false, label: 'COTISATION À RÉGLER', validity: '—' };
}

const loadImg = (src: string) =>
  new Promise<HTMLImageElement | null>((res) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });

async function drawCard(canvas: HTMLCanvasElement, p: any, verifyUrl: string) {
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const r = 36;
  c.save();
  c.beginPath();
  c.roundRect(0, 0, W, H, r);
  c.clip();
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0b1f4d');
  g.addColorStop(1, '#16367f');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // Filet décoratif
  c.strokeStyle = 'rgba(255,255,255,0.08)';
  c.lineWidth = 2;
  for (let i = -H; i < W; i += 46) {
    c.beginPath();
    c.moveTo(i, H);
    c.lineTo(i + H, 0);
    c.stroke();
  }

  const logo = await loadImg('/logo.png');
  if (logo) c.drawImage(logo, 48, 40, 84, 84);
  c.fillStyle = '#ffffff';
  c.font = '800 34px Montserrat, Arial, sans-serif';
  c.fillText('ARCHITECTES DE JERBA', logo ? 150 : 48, 82);
  c.font = '600 20px Montserrat, Arial, sans-serif';
  c.fillStyle = '#c7d2fe';
  c.fillText('CARTE DE MEMBRE', logo ? 150 : 48, 114);

  // Photo
  const photoSrc = p?.photoBase64 || p?.photoURL || '';
  const photo = photoSrc ? await loadImg(photoSrc) : null;
  const px = 48;
  const py = 176;
  const ps = 200;
  c.save();
  c.beginPath();
  c.roundRect(px, py, ps, ps * 1.2, 18);
  c.clip();
  c.fillStyle = '#1e3a8a';
  c.fillRect(px, py, ps, ps * 1.2);
  if (photo) {
    const s = Math.max(ps / photo.width, (ps * 1.2) / photo.height);
    c.drawImage(
      photo,
      px + (ps - photo.width * s) / 2,
      py + (ps * 1.2 - photo.height * s) / 2,
      photo.width * s,
      photo.height * s
    );
  } else {
    c.fillStyle = '#93c5fd';
    c.font = '800 90px Montserrat, Arial, sans-serif';
    c.textAlign = 'center';
    const ini =
      `${(p?.firstName || p?.displayName || '?')[0] || ''}${(p?.lastName || '')[0] || ''}`.toUpperCase();
    c.fillText(ini, px + ps / 2, py + ps * 0.72);
    c.textAlign = 'left';
  }
  c.restore();

  const name = (p?.displayName || `${p?.firstName || ''} ${p?.lastName || ''}`)
    .trim()
    .toLocaleUpperCase('fr-FR');
  const tx = 290;
  c.fillStyle = '#ffffff';
  let size = 44;
  c.font = `800 ${size}px Montserrat, Arial, sans-serif`;
  while (c.measureText(name).width > 420 && size > 24) {
    size -= 2;
    c.font = `800 ${size}px Montserrat, Arial, sans-serif`;
  }
  c.fillText(name, tx, 218);
  const st = statusOf(p);
  const rows: [string, string][] = [
    ['CATÉGORIE', p?.category || '—'],
    ['MATRICULE', p?.licenseNumber || '—'],
    ['VALIDITÉ', st.validity],
  ];
  let y = 270;
  for (const [k, v] of rows) {
    c.font = '700 17px Montserrat, Arial, sans-serif';
    c.fillStyle = '#a5b4fc';
    c.fillText(k, tx, y);
    c.font = '700 27px Montserrat, Arial, sans-serif';
    c.fillStyle = '#ffffff';
    c.fillText(String(v), tx, y + 32);
    y += 72;
  }
  // Pastille statut
  c.font = '800 20px Montserrat, Arial, sans-serif';
  const tw = c.measureText(st.label).width + 36;
  c.fillStyle = st.ok ? '#16a34a' : '#dc2626';
  c.beginPath();
  c.roundRect(tx, H - 78, tw, 42, 21);
  c.fill();
  c.fillStyle = '#ffffff';
  c.fillText(st.label, tx + 18, H - 50);

  // QR code de vérification
  if (verifyUrl) {
    const qs = 236;
    const qx = W - qs - 48;
    const qy = H - qs - 48;
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.roundRect(qx - 14, qy - 14, qs + 28, qs + 28, 16);
    c.fill();
    const qr = document.createElement('canvas');
    await QRCode.toCanvas(qr, verifyUrl, {
      width: qs,
      margin: 0,
      color: { dark: '#0b1f4d', light: '#ffffff' },
    });
    c.drawImage(qr, qx, qy, qs, qs);
    c.font = '600 15px Montserrat, Arial, sans-serif';
    c.fillStyle = '#c7d2fe';
    c.textAlign = 'center';
    c.fillText('Scanner pour vérifier', qx + qs / 2, qy - 26);
    c.textAlign = 'left';
  }
  c.restore();
}

export function MemberCardView({ userProfile }: { userProfile: any }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState('');
  const [ready, setReady] = useState(false);
  const [full, setFull] = useState(false);
  const [img, setImg] = useState('');

  useEffect(() => {
    api
      .memberVerifyLink()
      .then((r) => setUrl(r.url))
      .catch(() => setUrl(''));
  }, []);

  useEffect(() => {
    if (!ref.current) return;
    void (async () => {
      await document.fonts?.ready;
      await drawCard(ref.current!, userProfile, url);
      setImg(ref.current!.toDataURL('image/png'));
      setReady(true);
    })();
  }, [userProfile, url]);

  const download = () => {
    const a = document.createElement('a');
    a.href = img;
    a.download = `carte-membre-aaj-${(userProfile?.licenseNumber || 'aaj').replace(/[^\w-]+/g, '')}.png`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">
          Ma carte de membre
        </h2>
        <p className="text-sm text-aaj-gray font-bold mt-1">
          Présentez-la à l&apos;entrée des évènements, chez les partenaires ou lors du vote en salle
          : le QR code permet de vérifier votre adhésion en temps réel.
        </p>
      </div>
      <canvas ref={ref} className="hidden" aria-hidden="true" />
      {!ready ? (
        <Loader2 className="animate-spin text-aaj-gray" />
      ) : (
        <button
          type="button"
          onClick={() => setFull(true)}
          className="block w-full max-w-xl rounded-[18px] overflow-hidden shadow-xl focus:outline-none focus:ring-4 focus:ring-aaj-royal/30"
          aria-label="Afficher la carte en plein écran"
        >
          <img src={img} alt="Carte de membre AAJ" className="w-full h-auto" />
        </button>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!ready}
          onClick={() => setFull(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
        >
          <Expand size={14} /> Plein écran
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={download}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest disabled:opacity-50"
        >
          <Download size={14} /> Télécharger (image)
        </button>
      </div>
      <div className="border border-aaj-border rounded p-4 text-sm text-aaj-dark space-y-2">
        <p className="font-black flex items-center gap-2">
          <Smartphone size={16} /> Toujours l&apos;avoir sur son téléphone
        </p>
        <ul className="list-disc pl-5 space-y-1 text-aaj-gray font-bold text-xs">
          <li>
            iPhone (Safari) : bouton Partager → « Sur l&apos;écran d&apos;accueil » sur cette page,
            ou « Télécharger » puis enregistrer l&apos;image dans Photos.
          </li>
          <li>Android (Chrome) : menu ⋮ → « Ajouter à l&apos;écran d&apos;accueil ».</li>
          <li>La carte se met à jour toute seule après le paiement de votre cotisation.</li>
        </ul>
      </div>
      {full && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Carte de membre en plein écran"
          className="fixed inset-0 z-[100] bg-black flex items-center justify-center p-3"
          onClick={() => setFull(false)}
        >
          <button
            type="button"
            aria-label="Fermer"
            className="absolute top-4 right-4 text-white p-2"
            onClick={() => setFull(false)}
          >
            <X size={28} />
          </button>
          <img
            src={img}
            alt="Carte de membre AAJ"
            className="max-w-full max-h-full rounded-2xl portrait:rotate-90 portrait:max-w-[96vh] portrait:max-h-[96vw]"
          />
        </div>
      )}
    </div>
  );
}
