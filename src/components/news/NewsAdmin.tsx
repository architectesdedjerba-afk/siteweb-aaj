/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Actions & Infos » (admin) : diffusion d'une annonce interne
// (avec pièce jointe) et historique des annonces publiées. Extrait de
// MemberSpace.tsx ; les annonces et catégories sont chargées par la page
// parente (elles servent aussi au tableau de bord).

import { useState, useRef, FormEvent } from 'react';
import { FileText, Loader2, Send, Trash2, Upload, XCircle } from 'lucide-react';
import { doc, collection, addDoc, deleteDoc, serverTimestamp, db, type User } from '../../lib/firebase';
import { api as apiClient } from '../../lib/api';
import { newsCategoryStyle } from '../../lib/memberConfig';

interface NewsAdminProps {
  newsItems: any[];
  newsCategoriesList: string[];
  can: (key: string) => boolean;
  user: User | null;
  userProfile: any;
}

export const NewsAdmin = ({ newsItems, newsCategoriesList, can, user, userProfile }: NewsAdminProps) => {
  const [isSaving, setIsSaving] = useState(false);
  const newsFileInputRef = useRef<HTMLInputElement>(null);
  const [newNews, setNewNews] = useState({
    title: '',
    content: '',
    category: '',
    date: '',
    fileUrl: '',
    fileName: '',
    fileMimeType: '',
  });
  const [newsUploading, setNewsUploading] = useState(false);

  const handleNewsFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setNewsUploading(true);
    try {
      const res = await apiClient.uploadFile(file, 'news', 'members');
      setNewNews({
        ...newNews,
        fileUrl: res.url,
        fileName: res.name,
        fileMimeType: res.type || file.type || '',
      });
    } catch (err: any) {
      console.error('Error uploading news file:', err);
      alert(err?.message || "Erreur lors de l'upload du fichier.");
    } finally {
      setNewsUploading(false);
      if (newsFileInputRef.current) newsFileInputRef.current.value = '';
    }
  };

  const handleAddNews = async (e: FormEvent) => {
    e.preventDefault();
    if (!can('news_manage')) return;
    setIsSaving(true);
    try {
      const { date: eventDate, ...rest } = newNews;
      await addDoc(collection(db, 'news'), {
        ...rest,
        // Date facultative : l'annonce apparaît alors dans l'agenda de l'accueil.
        ...(eventDate ? { date: eventDate } : {}),
        createdAt: serverTimestamp(),
        authorEmail: user?.email,
        authorDisplayName: userProfile?.displayName || user?.email || '',
        authorPhotoBase64: userProfile?.photoBase64 || '',
      });
      setNewNews({
        title: '',
        content: '',
        category: '',
        date: '',
        fileUrl: '',
        fileName: '',
        fileMimeType: '',
      });
      if (newsFileInputRef.current) newsFileInputRef.current.value = '';
      alert('Annonce publiée !');
    } catch (err) {
      console.error('Error adding news:', err);
      alert('Erreur lors de la diffusion.');
    } finally {
      setIsSaving(false);
    }
  };


  return (
    <>
      <h2 className="text-2xl font-black uppercase tracking-tighter">
        Actions & Informations Internes
      </h2>
      <form
        onSubmit={handleAddNews}
        className="max-w-2xl bg-white p-10 border border-aaj-border rounded space-y-8 shadow-sm"
      >
        <div className="space-y-2">
          <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
            Titre de l&apos;annonce
          </label>
          <input
            type="text"
            required
            value={newNews.title}
            onChange={(e) => setNewNews({ ...newNews, title: e.target.value })}
            placeholder="Ex: Réunion extraordinaire..."
            className="w-full bg-slate-50 border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          />
        </div>
        <div className="space-y-2">
          <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
            Catégorie
          </label>
          <select
            value={newNews.category}
            onChange={(e) => setNewNews({ ...newNews, category: e.target.value })}
            className="w-full bg-slate-50 border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          >
            <option value="">— Aucune catégorie —</option>
            {newsCategoriesList.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="news-event-date"
            className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1"
          >
            Date de l&apos;évènement (facultatif)
          </label>
          <input
            id="news-event-date"
            type="date"
            value={newNews.date}
            onChange={(e) => setNewNews({ ...newNews, date: e.target.value })}
            className="w-full bg-slate-50 border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          />
          <p className="text-[10px] text-aaj-gray ml-1">
            Si renseignée, l&apos;annonce apparaît dans l&apos;agenda de l&apos;accueil des adhérents.
          </p>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
            Message (Détails)
          </label>
          <textarea
            rows={6}
            required
            value={newNews.content}
            onChange={(e) => setNewNews({ ...newNews, content: e.target.value })}
            className="w-full bg-slate-50 border border-aaj-border rounded px-4 py-3 text-xs font-bold leading-relaxed resize-none focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          ></textarea>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] uppercase font-black tracking-widest text-aaj-gray ml-1">
            Document Joint (Optionnel)
          </label>
          <div className="flex gap-4">
            <input
              type="file"
              ref={newsFileInputRef}
              onChange={handleNewsFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => newsFileInputRef.current?.click()}
              disabled={newsUploading}
              className="flex-1 bg-slate-50 border border-dashed border-aaj-border hover:border-aaj-royal hover:bg-white px-5 py-3.5 rounded text-left flex items-center justify-between group transition-all disabled:opacity-60"
            >
              <span className="text-[10px] font-bold uppercase tracking-widest text-aaj-gray group-hover:text-aaj-royal truncate">
                {newsUploading
                  ? 'Envoi en cours...'
                  : newNews.fileName || 'Uploader une image, un PDF...'}
              </span>
              {newsUploading ? (
                <Loader2 size={14} className="animate-spin text-aaj-gray shrink-0" />
              ) : (
                <Upload
                  size={14}
                  className="text-aaj-gray group-hover:text-aaj-royal shrink-0"
                />
              )}
            </button>
            {newNews.fileUrl && (
              <button
                type="button"
                onClick={() =>
                  setNewNews({
                    ...newNews,
                    fileUrl: '',
                    fileName: '',
                    fileMimeType: '',
                  })
                }
                className="bg-red-50 text-red-500 px-4 rounded hover:bg-red-100 transition-colors"
              >
                <XCircle size={16} />
              </button>
            )}
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving || newsUploading}
          className="w-full bg-aaj-dark text-white px-12 py-4 rounded font-black uppercase tracking-widest text-[11px] hover:bg-aaj-royal transition-all flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {isSaving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Send size={14} />
          )}
          Diffuser le message
        </button>
      </form>

      <div className="pt-12 border-t border-aaj-border">
        <h3 className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-8 flex items-center gap-4">
          Dernières Diffusions <span className="h-px flex-1 bg-aaj-border"></span>
        </h3>
        <div className="space-y-4">
          {newsItems.map((item, idx) => {
            const catStyle = item.category
              ? newsCategoryStyle(item.category)
              : null;
            return (
              <div
                key={idx}
                className="p-6 border border-aaj-border rounded bg-white flex justify-between items-center gap-4 group"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    {catStyle && item.category && (
                      <span
                        className="inline-flex items-center text-[9px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: catStyle.bg,
                          color: catStyle.text,
                        }}
                      >
                        {item.category}
                      </span>
                    )}
                    <p className="text-[11px] font-black uppercase tracking-widest truncate">
                      {item.title}
                    </p>
                  </div>
                  <p className="text-[9px] font-bold text-aaj-gray uppercase tracking-widest">
                    {item.createdAt?.toDate?.()?.toLocaleDateString('fr-FR')}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  {(item.fileUrl || item.fileBase64) && (
                    <FileText size={16} className="text-aaj-gray" />
                  )}
                  <button
                    onClick={async () => {
                      if (window.confirm('Supprimer cette annonce ?')) {
                        await deleteDoc(doc(db, 'news', item.id));
                      }
                    }}
                    className="text-aaj-gray hover:text-red-500 transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
};
