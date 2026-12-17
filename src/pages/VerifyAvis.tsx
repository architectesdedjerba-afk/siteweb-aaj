/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page publique ouverte par le QR code d'un avis INP (sur l'avis et sur
 * chaque page des plans visés) : confirme que l'avis existe, son numéro,
 * son sens et le dossier concerné. Aucune coordonnée personnelle.
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { api, type UnescoAvisVerification } from '../lib/api';

export const VerifyAvisPage = () => {
  const { code = '' } = useParams();
  const [res, setRes] = useState<UnescoAvisVerification | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'notfound' | 'error'>('loading');

  useEffect(() => {
    api.unesco
      .verifyAvis(code)
      .then((r) => {
        setRes(r.item);
        setState('ok');
      })
      .catch((e) => setState((e as { status?: number })?.status === 404 ? 'notfound' : 'error'));
  }, [code]);

  let body;
  if (state === 'loading') {
    body = <Loader2 className="animate-spin mx-auto text-aaj-royal" />;
  } else if (state === 'error') {
    body = (
      <p className="text-sm font-bold text-aaj-gray">
        Vérification momentanément impossible. Réessayez plus tard.
      </p>
    );
  } else if (state === 'notfound' || !res) {
    body = (
      <div className="space-y-3">
        <ShieldAlert size={44} className="mx-auto text-red-600" />
        <p className="text-lg font-black uppercase tracking-tight text-red-700">Code inconnu</p>
        <p className="text-sm font-bold text-aaj-gray">
          Aucun avis ne correspond au code « {code} ». Le document présenté n&apos;est peut-être pas
          authentique.
        </p>
      </div>
    );
  } else {
    const negative = res.status === 'rejected';
    const rows: Array<[string, string | null]> = [
      ['Projet', res.title],
      ['Référence', res.projectRef],
      ['Municipalité', res.municipality],
      ['Adresse', res.address],
      ['Architecte', res.architect],
      ['Avis rendu le', res.issuedAt ? new Date(res.issuedAt).toLocaleDateString('fr-FR') : null],
      ['Dossier architecture', `${res.architectureFiles} pièce(s) visée(s)`],
    ];
    body = (
      <div className="space-y-5">
        {negative ? (
          <XCircle size={48} className="mx-auto text-red-600" />
        ) : (
          <CheckCircle2 size={48} className="mx-auto text-green-600" />
        )}
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-aaj-gray">Avis INP n°</p>
          <p className="text-2xl font-black tracking-tight text-aaj-dark">{res.number}</p>
          <p className="text-[11px] font-mono text-aaj-gray mt-1">{res.code}</p>
        </div>
        <p
          className={`inline-block px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest border ${
            negative
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-green-50 text-green-700 border-green-200'
          }`}
        >
          {res.statusLabel}
        </p>
        <dl className="text-left text-sm space-y-2 border-t border-aaj-border pt-4">
          {rows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex gap-3">
                <dt className="text-[10px] uppercase tracking-widest font-black text-aaj-gray min-w-[110px] pt-0.5">
                  {k}
                </dt>
                <dd className="text-aaj-dark">{v}</dd>
              </div>
            ))}
        </dl>
        <p className="text-xs text-aaj-gray">
          Vérifiez que le numéro et le code ci-dessus correspondent à ceux imprimés sur l&apos;avis
          et sur chaque page des plans.
        </p>
      </div>
    );
  }

  return (
    <div className="pt-16 min-h-screen bg-slate-50 flex items-center justify-center px-6">
      <div className="bg-white border border-aaj-border rounded p-10 max-w-lg w-full text-center space-y-6 my-16">
        <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block">
          Vérification d&apos;un avis INP — Djerba
        </span>
        {body}
        <p className="text-[10px] font-bold text-aaj-gray border-t border-aaj-border pt-4">
          Vérification en temps réel depuis le registre des avis de la plateforme Djerba UNESCO.
        </p>
      </div>
    </div>
  );
};
