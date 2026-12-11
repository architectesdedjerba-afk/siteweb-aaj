/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Messages Admins » côté adhérent : historique des messages envoyés
// à l'administration et leurs réponses. Extrait de MemberSpace.tsx ; les
// messages sont chargés par la page parente, qui garde aussi la fenêtre
// « Contacter l'administration » (ouverte aussi depuis la barre latérale).

import { CheckCircle2, Download, MessageSquare } from 'lucide-react';
import { formatReplyTimestamp } from './formatReplyTimestamp';

interface MemberMessagesProps {
  messages: any[];
  onContact: () => void;
}

export const MemberMessages = ({ messages: userMessages, onContact }: MemberMessagesProps) => (
  <>
      <div className="flex flex-col md:flex-row justify-between items-start gap-8">
        <div className="flex-1">
          <h2 className="text-2xl font-black uppercase tracking-tighter mb-4">
            Messagerie
          </h2>
          <p className="text-sm text-aaj-gray font-bold uppercase tracking-widest max-w-2xl mb-8 leading-relaxed">
            Contactez le bureau exécutif et déposez vos documents officiels. Toute
            demande sera traitée dans les plus brefs délais.
          </p>

          <div
            onClick={() => onContact()}
            className="border-2 border-dashed border-aaj-border p-12 rounded text-center bg-slate-50/30 hover:bg-slate-50 transition-colors group cursor-pointer"
          >
            <MessageSquare
              size={40}
              className="mx-auto text-aaj-gray group-hover:text-aaj-royal transition-colors mb-4"
            />
            <p className="text-sm font-black uppercase tracking-widest mb-1">
              Nouveau Message ou Dépôt
            </p>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest">
              Cliquez pour ouvrir le formulaire
            </p>
          </div>
        </div>

        <div className="w-full md:w-80 bg-slate-50 p-8 border border-aaj-border rounded">
          <h3 className="text-[10px] font-black uppercase tracking-[2px] text-aaj-dark mb-4 pb-2 border-b border-aaj-border">
            Instructions
          </h3>
          <ul className="space-y-4">
            <li className="flex gap-3 items-start">
              <CheckCircle2 size={12} className="text-aaj-royal mt-0.5" />
              <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-wide">
                Réponses par email sous 48h
              </span>
            </li>
            <li className="flex gap-3 items-start">
              <CheckCircle2 size={12} className="text-aaj-royal mt-0.5" />
              <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-wide">
                Documents PDF/Images uniquement
              </span>
            </li>
            <li className="flex gap-3 items-start">
              <CheckCircle2 size={12} className="text-aaj-royal mt-0.5" />
              <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-wide">
                Suivi en temps réel de l&apos;état
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div>
        <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-8 flex items-center gap-4">
          Historique de mes demandes{' '}
          <span className="h-px flex-1 bg-aaj-border"></span>
        </h3>
        <div className="space-y-4">
          {userMessages.map((msg) => (
            <div
              key={msg.id}
              className="p-6 border border-aaj-border rounded bg-white hover:border-aaj-royal transition-all group"
            >
              <div className="flex flex-col md:flex-row justify-between md:items-center gap-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                      {msg.subject}
                    </span>
                    <span className="text-[8px] text-aaj-gray">•</span>
                    <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-widest">
                      {msg.createdAt?.toDate?.()?.toLocaleDateString('fr-FR', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-aaj-dark font-medium line-clamp-1">
                    {msg.message}
                  </p>
                  {msg.fileName && (
                    <div className="mt-2 flex items-center gap-2 text-[8px] font-black uppercase tracking-widest text-aaj-gray bg-slate-50 px-2 py-0.5 rounded w-fit">
                      <Download size={10} /> {msg.fileName}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {msg.replied ? (
                    <span className="text-[9px] font-black text-green-600 bg-green-50 px-2.5 py-1 rounded border border-green-100 uppercase tracking-widest">
                      Traité
                    </span>
                  ) : (
                    <span className="text-[9px] font-black text-amber-600 bg-amber-50 px-2.5 py-1 rounded border border-amber-100 uppercase tracking-widest">
                      En attente
                    </span>
                  )}
                </div>
              </div>

              {msg.replied && msg.replyMessage && (
                <div className="mt-4 border-l-4 border-green-500 bg-green-50/60 p-4 rounded">
                  <div className="flex items-center gap-2 mb-2">
                    <CheckCircle2 size={12} className="text-green-600" />
                    <span className="text-[9px] font-black uppercase tracking-widest text-green-700">
                      Réponse de l&apos;administration
                      {formatReplyTimestamp(msg.repliedAt)}
                    </span>
                  </div>
                  <div className="text-xs text-aaj-dark leading-relaxed font-medium whitespace-pre-wrap">
                    {msg.replyMessage}
                  </div>
                </div>
              )}
            </div>
          ))}
          {userMessages.length === 0 && (
            <div className="text-center py-12 border border-dashed border-aaj-border rounded opacity-50">
              <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Aucun message envoyé pour le moment
              </p>
            </div>
          )}
        </div>
      </div>
  </>
);
