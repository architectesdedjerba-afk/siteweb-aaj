/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Avis définitif de la commission nationale : numéro, code de vérification,
 * QR code et téléchargements (avis seul, ou avis + dossier architecture visé
 * d'un QR code sur chaque page). Utilisé par l'architecte, l'INP et la
 * municipalité.
 */

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, FileCheck2, Loader2, QrCode, ShieldCheck } from 'lucide-react';
import type { UnescoPermit, UnescoZone } from '../../lib/api';
import { formatDate, isVerdictStatus, permitOriginLabel, usePermitStatuses } from './UnescoCommon';

// pdf-lib est lourd : chargé seulement au moment du téléchargement.
const avisVerifyUrl = (code: string) =>
  `${window.location.origin}/verification-avis/${encodeURIComponent(code)}`;

export function UnescoAvisPanel({
  permit,
  zone,
}: {
  permit: UnescoPermit;
  zone: UnescoZone | null;
}) {
  const statuses = usePermitStatuses();
  const def = statuses.find((s) => s.key === permit.status);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState<'avis' | 'plans' | null>(null);
  const [progress, setProgress] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const avis = permit.avis;
  const verifyUrl = avis ? avisVerifyUrl(avis.code) : '';

  useEffect(() => {
    if (!verifyUrl) return;
    let cancelled = false;
    QRCode.toDataURL(verifyUrl, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
      .then((u) => !cancelled && setQr(u))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [verifyUrl]);

  if (!avis || !isVerdictStatus(def)) return null;

  const plans = permit.files.filter((f) => f.kind === 'architecture');
  const negative = permit.status === 'rejected';

  const run = async (includePlans: boolean) => {
    setBusy(includePlans ? 'plans' : 'avis');
    setErr(null);
    setNotice(null);
    try {
      const { buildAvisPdf, downloadPdf } = await import('./avisPdf');
      const res = await buildAvisPdf(permit, {
        includePlans,
        verdictLabel: def?.label ?? permit.status,
        zone,
        originLabel: permitOriginLabel(permit.origin),
        onProgress: setProgress,
      });
      downloadPdf(res.bytes, res.fileName);
      if (includePlans) {
        setNotice(
          `${res.plansPages} page(s) du dossier architecture visée(s) du QR code.` +
            (res.skipped.length ? ` Non visé(s) : ${res.skipped.join(' ; ')}.` : '')
        );
      }
    } catch (e: any) {
      setErr(e?.message || 'Génération du PDF impossible.');
    } finally {
      setBusy(null);
      setProgress('');
    }
  };

  return (
    <section
      className={`border rounded p-4 ${negative ? 'border-red-200 bg-red-50/40' : 'border-emerald-200 bg-emerald-50/40'}`}
    >
      <h4 className="text-[10px] uppercase tracking-[3px] font-black mb-3 flex items-center gap-2 text-aaj-dark">
        <FileCheck2 size={13} /> Avis définitif — commission nationale
      </h4>
      <div className="flex flex-col sm:flex-row gap-4">
        {qr && (
          <a
            href={verifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 self-start bg-white border border-aaj-border rounded p-1"
            title="Page de vérification de l'avis"
          >
            <img
              src={qr}
              alt={`QR code de vérification de l'avis ${avis.number}`}
              className="w-28 h-28"
            />
          </a>
        )}
        <div className="min-w-0 flex-1 space-y-1.5 text-sm">
          <p className="font-black text-base">{def?.label}</p>
          <p>
            Avis n° <strong>{avis.number}</strong> — rendu le {formatDate(avis.issuedAt)}
          </p>
          <p className="text-xs text-aaj-gray flex items-center gap-1.5">
            <QrCode size={12} /> Code de vérification :{' '}
            <span className="font-mono font-bold text-aaj-dark">{avis.code}</span>
          </p>
          <a
            href={verifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-aaj-royal hover:underline inline-flex items-center gap-1"
          >
            <ShieldCheck size={12} /> Page de vérification publique ↗
          </a>
          {permit.decisionNote && (
            <p className="text-sm whitespace-pre-line border-t border-black/5 pt-2 mt-2">
              {permit.decisionNote}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mt-4">
        <button
          type="button"
          onClick={() => void run(false)}
          disabled={busy !== null}
          className="inline-flex items-center gap-2 px-3 py-2 border border-aaj-border bg-white text-[10px] uppercase tracking-[2px] font-black rounded hover:bg-slate-50 disabled:opacity-50"
        >
          {busy === 'avis' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Download size={14} />
          )}
          Avis (PDF)
        </button>
        <button
          type="button"
          onClick={() => void run(true)}
          disabled={busy !== null || plans.length === 0}
          title={plans.length === 0 ? 'Aucun dossier architecture joint.' : undefined}
          className="inline-flex items-center gap-2 px-3 py-2 bg-aaj-royal text-white text-[10px] uppercase tracking-[2px] font-black rounded hover:bg-aaj-dark disabled:opacity-50"
        >
          {busy === 'plans' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Download size={14} />
          )}
          Avis + plans visés (QR sur chaque page)
        </button>
      </div>
      {busy && progress && <p className="text-xs text-aaj-gray mt-2">{progress}</p>}
      {notice && <p className="text-xs text-aaj-gray mt-2">{notice}</p>}
      {err && <p className="text-sm text-red-600 mt-2">{err}</p>}
    </section>
  );
}
