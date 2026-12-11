/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Messagerie » (admin) : messages reçus des adhérents, statut et
// réponse par email. Extrait de MemberSpace.tsx ; les messages sont chargés
// par la page parente (ils alimentent aussi le badge du menu).

import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CheckCircle2, Download, FileText, Loader2, Send } from 'lucide-react';
import { formatReplyTimestamp } from './formatReplyTimestamp';
import { doc, updateDoc, db } from '../../lib/firebase';
import { api as apiClient } from '../../lib/api';

interface AdminInboxProps {
  messages: any[];
  setMessages: Dispatch<SetStateAction<any[]>>;
  can: (key: string) => boolean;
}

export const AdminInbox = ({ messages: adminMessages, setMessages: setAdminMessages, can }: AdminInboxProps) => {
  // Inline reply form state (admin → contact_message author)
  const [replyingMessageId, setReplyingMessageId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [isSendingReply, setIsSendingReply] = useState(false);

  const handleUpdateMessageStatus = async (messageId: string, updates: any) => {
    if (!can('messages_inbox')) return;
    try {
      await updateDoc(doc(db, 'contact_messages', messageId), updates);
    } catch (err) {
      console.error('Error updating message status:', err);
      alert('Erreur lors de la mise à jour du message.');
    }
  };

  // Send an email reply via the admin inbox. The backend updates the row
  // (replied + replied_at + reply_message + status) and returns the fresh
  // view, so we patch local state immediately instead of waiting for the
  // 8s onSnapshot poll.
  const handleSendReply = async (messageId: string) => {
    if (!can('messages_inbox')) return;
    const body = replyBody.trim();
    if (!body) {
      alert('Veuillez saisir une réponse avant d\'envoyer.');
      return;
    }
    setIsSendingReply(true);
    try {
      const res = await apiClient.replyToContactMessage(messageId, body);
      setAdminMessages((prev) => prev.map((m) => (m.id === messageId ? res.item : m)));
      setReplyingMessageId(null);
      setReplyBody('');
      if (res.emailSent) {
        alert('Réponse envoyée par email.');
      } else {
        alert(
          'Réponse enregistrée, mais l\'envoi de l\'email a échoué. Vérifiez la configuration SMTP.',
        );
      }
    } catch (err: any) {
      console.error('Error sending reply:', err);
      alert(err?.message || 'Erreur lors de l\'envoi de la réponse.');
    } finally {
      setIsSendingReply(false);
    }
  };


  return (
    <>
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Messages Entrants & Dépôts
        </h2>
        <div className="flex gap-4">
          <div className="bg-slate-100 px-4 py-2 rounded border border-slate-200 text-[10px] font-black uppercase tracking-widest text-aaj-gray flex items-center gap-2">
            {adminMessages.filter((m) => m.status === 'unread').length} Non lus
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {adminMessages.map((msg) => (
          <div
            key={msg.id}
            data-notif-target={msg.id}
            className={`p-8 border rounded transition-all ${msg.status === 'unread' ? 'bg-blue-50/30 border-aaj-royal/30' : 'bg-white border-aaj-border opacity-70'}`}
          >
            <div className="flex flex-col md:flex-row justify-between gap-8">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <span
                    className={`text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded ${msg.status === 'unread' ? 'bg-aaj-royal text-white' : 'bg-slate-100 text-aaj-gray'}`}
                  >
                    {msg.status === 'unread' ? 'Nouveau' : 'Lu'}
                  </span>
                  <span className="text-[10px] font-black uppercase tracking-widest text-aaj-dark underline decoration-aaj-royal/30 decoration-2">
                    {msg.userName}
                  </span>
                  <span className="text-[9px] font-bold text-aaj-gray uppercase tracking-widest">
                    • {msg.userEmail}
                  </span>
                </div>
                <h4 className="text-sm font-black uppercase tracking-tight text-aaj-dark mb-4">
                  {msg.subject}
                </h4>
                <div className="text-xs text-aaj-gray leading-relaxed font-medium mb-6 bg-slate-50/50 p-4 rounded-lg italic">
                  &quot;{msg.message}&quot;
                </div>

                {msg.fileBase64 && (
                  <div className="flex items-center gap-4 bg-white border border-aaj-border p-4 rounded group w-fit">
                    <FileText size={20} className="text-aaj-royal" />
                    <div className="flex flex-col">
                      <span className="text-[10px] font-black uppercase tracking-widest text-aaj-dark">
                        {msg.fileName}
                      </span>
                      <a
                        href={msg.fileBase64}
                        download={msg.fileName}
                        className="text-[8px] font-black uppercase text-aaj-royal hover:underline mt-1 flex items-center gap-1"
                      >
                        <Download size={10} /> Télécharger le dépôt
                      </a>
                    </div>
                  </div>
                )}

                {msg.replied && msg.replyMessage && (
                  <div className="mt-6 border-l-4 border-green-500 bg-green-50/60 p-4 rounded">
                    <div className="flex items-center gap-2 mb-2">
                      <CheckCircle2 size={12} className="text-green-600" />
                      <span className="text-[9px] font-black uppercase tracking-widest text-green-700">
                        Réponse envoyée
                        {formatReplyTimestamp(msg.repliedAt)}
                      </span>
                    </div>
                    <div className="text-xs text-aaj-dark leading-relaxed font-medium whitespace-pre-wrap">
                      {msg.replyMessage}
                    </div>
                  </div>
                )}

                {replyingMessageId === msg.id && (
                  <div className="mt-6 border border-aaj-royal/30 bg-aaj-royal/5 p-4 rounded">
                    <label className="block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-2">
                      Votre réponse à {msg.userName || msg.userEmail}
                    </label>
                    <textarea
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      rows={6}
                      maxLength={10000}
                      placeholder="Saisissez votre réponse — elle sera envoyée par email à l'expéditeur."
                      className="w-full p-3 border border-aaj-border rounded text-xs font-medium text-aaj-dark focus:outline-none focus:border-aaj-royal resize-y"
                      disabled={isSendingReply}
                    />
                    <div className="flex gap-3 mt-3">
                      <button
                        onClick={() => handleSendReply(msg.id)}
                        disabled={isSendingReply || !replyBody.trim()}
                        className="px-4 py-2 bg-aaj-royal text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-dark transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                      >
                        {isSendingReply ? (
                          <>
                            <Loader2 size={12} className="animate-spin" /> Envoi…
                          </>
                        ) : (
                          <>
                            <Send size={12} /> Envoyer la réponse
                          </>
                        )}
                      </button>
                      <button
                        onClick={() => {
                          setReplyingMessageId(null);
                          setReplyBody('');
                        }}
                        disabled={isSendingReply}
                        className="px-4 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:bg-slate-50 transition-all disabled:opacity-50"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}
              </div>
              <div className="md:w-64 flex flex-col gap-4 justify-between border-l border-aaj-border pl-8">
                <div className="space-y-4">
                  <div className="flex items-center gap-3 justify-between">
                    <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                      Statut de réponse
                    </label>
                    <div
                      onClick={() =>
                        handleUpdateMessageStatus(msg.id, { replied: !msg.replied })
                      }
                      className={`w-10 h-5 rounded-full relative transition-all cursor-pointer ${msg.replied ? 'bg-green-500' : 'bg-slate-200'}`}
                    >
                      <div
                        className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${msg.replied ? 'left-6' : 'left-1'}`}
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {msg.replied ? (
                      <CheckCircle2 size={12} className="text-green-600" />
                    ) : (
                      <Loader2 size={12} className="text-amber-500" />
                    )}
                    <span
                      className={`text-[9px] font-black uppercase tracking-widest ${msg.replied ? 'text-green-600' : 'text-amber-600'}`}
                    >
                      {msg.replied ? 'Déjà Répondu' : 'En attente de réponse'}
                    </span>
                  </div>
                </div>

                <div className="space-y-2">
                  <button
                    onClick={() => {
                      if (replyingMessageId === msg.id) {
                        setReplyingMessageId(null);
                        setReplyBody('');
                      } else {
                        setReplyingMessageId(msg.id);
                        setReplyBody('');
                      }
                    }}
                    className="w-full py-2 bg-aaj-royal text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-dark transition-all flex items-center justify-center gap-2"
                  >
                    <Send size={12} />
                    {msg.replied ? 'Répondre à nouveau' : 'Répondre'}
                  </button>
                  {msg.status === 'unread' && (
                    <button
                      onClick={() =>
                        handleUpdateMessageStatus(msg.id, { status: 'read' })
                      }
                      className="w-full py-2 bg-aaj-dark text-white rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all"
                    >
                      Marquer comme lu
                    </button>
                  )}
                  <button
                    onClick={() =>
                      handleUpdateMessageStatus(msg.id, {
                        status: msg.status === 'unread' ? 'read' : 'unread',
                      })
                    }
                    className="w-full py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:bg-slate-50 transition-all"
                  >
                    {msg.status === 'unread' ? 'Archiver' : 'Remettre en non-lu'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        ))}
        {adminMessages.length === 0 && (
          <div className="text-center py-20 border border-dashed border-aaj-border rounded">
            <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray opacity-50">
              Aucun message reçu pour le moment
            </p>
          </div>
        )}
      </div>
    </>
  );
};
