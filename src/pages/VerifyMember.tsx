/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page publique ouverte par le QR code de l'attestation d'adhésion :
 * confirme qu'une personne est adhérente de l'AAJ et à jour de cotisation.
 * N'affiche aucune coordonnée (nom, catégorie, matricule, statut).
 */
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { MemberVerification } from '../lib/api';

export const VerifyMemberPage = () => {
  const { uid = '', sig = '' } = useParams();
  const [res, setRes] = useState<MemberVerification | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .verifyMember(uid, sig)
      .then(setRes)
      .catch(() => setError(true));
  }, [uid, sig]);

  let body;
  if (error) {
    body = (
      <p className="text-sm font-bold text-aaj-gray">
        Vérification momentanément impossible. Réessayez plus tard.
      </p>
    );
  } else if (!res) {
    body = <Loader2 className="animate-spin mx-auto text-aaj-royal" />;
  } else if (!res.valid) {
    body = (
      <div className="space-y-3">
        <ShieldAlert size={44} className="mx-auto text-red-600" />
        <p className="text-lg font-black uppercase tracking-tight text-red-700">Lien non valide</p>
        <p className="text-sm font-bold text-aaj-gray">
          Ce code ne correspond à aucun adhérent de l&apos;AAJ. Le document présenté n&apos;est
          peut-être pas authentique.
        </p>
      </div>
    );
  } else {
    const ok = !!res.upToDate;
    body = (
      <div className="space-y-4">
        {ok ? (
          <CheckCircle2 size={48} className="mx-auto text-green-600" />
        ) : (
          <XCircle size={48} className="mx-auto text-amber-600" />
        )}
        <div>
          <p className="text-2xl font-black uppercase tracking-tighter text-aaj-dark">{res.name}</p>
          <p className="text-xs font-bold uppercase tracking-widest text-aaj-gray mt-1">
            {[res.category, res.licenseNumber && `Matricule ${res.licenseNumber}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <p
          className={`inline-block px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest border ${
            ok
              ? 'bg-green-50 text-green-700 border-green-200'
              : 'bg-amber-50 text-amber-700 border-amber-200'
          }`}
        >
          {ok
            ? res.paidCurrent
              ? `Adhérent à jour ${res.year}`
              : 'Adhérent en règle'
            : res.active
              ? `Cotisation ${res.year} non réglée`
              : "N'est plus adhérent actif"}
        </p>
        {!ok && res.lastPaidYear && (
          <p className="text-xs font-bold text-aaj-gray">
            Dernière cotisation réglée : {res.lastPaidYear}
          </p>
        )}
        {res.checkedAt && (
          <p className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray/70">
            Vérifié le {new Date(res.checkedAt).toLocaleString('fr-FR')}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="pt-16 min-h-screen bg-slate-50 flex items-center justify-center px-6">
      <div className="bg-white border border-aaj-border rounded p-10 max-w-md w-full text-center space-y-6 my-16">
        <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black block">
          Vérification d&apos;adhésion
        </span>
        {body}
        <p className="text-[10px] font-bold text-aaj-gray border-t border-aaj-border pt-4">
          Association des Architectes de Jerba — vérification en temps réel depuis le registre des
          adhérents.
        </p>
      </div>
    </div>
  );
};
