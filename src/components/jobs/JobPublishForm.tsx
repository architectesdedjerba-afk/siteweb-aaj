/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Publier une offre » (Emplois & Stages). Extrait de MemberSpace.tsx.

import { useState, FormEvent } from 'react';
import { Briefcase, CheckCircle2, Loader2 } from 'lucide-react';
import { collection, addDoc, serverTimestamp, db, type User } from '../../lib/firebase';

interface JobPublishFormProps {
  can: (key: string) => boolean;
  user: User | null;
  userProfile: any;
  villesList: string[];
  onBack: () => void;
}

export const JobPublishForm = ({ can, user, userProfile, villesList, onBack }: JobPublishFormProps) => {
  const [isSaving, setIsSaving] = useState(false);
  const [newJob, setNewJob] = useState<{
    contractType: string;
    title: string;
    description: string;
    city: string;
    company: string;
    contactEmail: string;
    contactPhone: string;
  }>({
    contractType: 'CDI',
    title: '',
    description: '',
    city: 'Houmt Souk',
    company: '',
    contactEmail: '',
    contactPhone: '',
  });

  const handlePublishJobOffer = async (e: FormEvent) => {
    e.preventDefault();
    if (!can('jobs_create')) return;
    if (!newJob.title.trim() || !newJob.description.trim() || !newJob.contactEmail.trim()) {
      alert('Veuillez remplir le titre, la description et un email de contact.');
      return;
    }
    setIsSaving(true);
    try {
      const authorName = [userProfile?.firstName, userProfile?.lastName]
        .filter(Boolean)
        .join(' ')
        .trim() || userProfile?.displayName || user?.email || 'Adhérent AAJ';
      await addDoc(collection(db, 'jobs'), {
        kind: 'offer',
        contractType: newJob.contractType,
        title: newJob.title.trim(),
        description: newJob.description.trim(),
        city: newJob.city,
        company: newJob.company.trim(),
        authorUid: user?.uid || null,
        authorName,
        authorRole: userProfile?.category || '',
        authorEmail: newJob.contactEmail.trim(),
        authorPhone: newJob.contactPhone.trim(),
        source: 'member',
        status: 'approved',
        createdAt: serverTimestamp(),
      });
      setNewJob({
        contractType: 'CDI',
        title: '',
        description: '',
        city: 'Houmt Souk',
        company: '',
        contactEmail: userProfile?.email || user?.email || '',
        contactPhone: userProfile?.mobile || '',
      });
      alert('Offre publiée avec succès.');
    } catch (err) {
      console.error('Error publishing job offer:', err);
      alert("Erreur lors de la publication de l'offre.");
    } finally {
      setIsSaving(false);
    }
  };


  return (
    <>
      <div className="flex justify-between items-center pb-4 border-b border-aaj-border">
        <h2 className="text-2xl font-black uppercase tracking-tighter">
          Publier une offre d&apos;emploi ou de stage
        </h2>
        <button
          type="button"
          onClick={() => onBack()}
          className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-royal flex items-center gap-2 border border-aaj-border px-4 py-2 rounded"
        >
          <Briefcase size={14} /> Voir le tableau
        </button>
      </div>

      <form
        onSubmit={handlePublishJobOffer}
        className="max-w-3xl bg-slate-50/50 p-10 border border-aaj-border rounded space-y-8"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Type de contrat
            </label>
            <select
              value={newJob.contractType}
              onChange={(e) =>
                setNewJob({ ...newJob, contractType: e.target.value })
              }
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
            >
              <option>CDI</option>
              <option>CDD</option>
              <option>Stage</option>
              <option>Apprentissage</option>
              <option>Freelance</option>
              <option>Autre</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Ville
            </label>
            <select
              value={newJob.city}
              onChange={(e) => setNewJob({ ...newJob, city: e.target.value })}
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold uppercase tracking-widest"
            >
              {villesList.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
            Intitulé du poste
          </label>
          <input
            type="text"
            required
            value={newJob.title}
            onChange={(e) => setNewJob({ ...newJob, title: e.target.value })}
            placeholder="Ex: Architecte de projet senior"
            className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
            Cabinet / Entreprise
          </label>
          <input
            type="text"
            value={newJob.company}
            onChange={(e) => setNewJob({ ...newJob, company: e.target.value })}
            placeholder="Nom du cabinet ou de la structure"
            className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
            Description du poste
          </label>
          <textarea
            required
            rows={6}
            value={newJob.description}
            onChange={(e) =>
              setNewJob({ ...newJob, description: e.target.value })
            }
            placeholder="Missions, profil recherché, compétences attendues, modalités…"
            className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Email de contact
            </label>
            <input
              type="email"
              required
              value={newJob.contactEmail}
              onChange={(e) =>
                setNewJob({ ...newJob, contactEmail: e.target.value })
              }
              placeholder="contact@cabinet.com"
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
            />
          </div>
          <div className="space-y-2">
            <label className="text-[10px] font-black uppercase tracking-widest text-aaj-gray ml-1">
              Téléphone (optionnel)
            </label>
            <input
              type="tel"
              value={newJob.contactPhone}
              onChange={(e) =>
                setNewJob({ ...newJob, contactPhone: e.target.value })
              }
              placeholder="+216 ..."
              className="w-full bg-white border border-aaj-border rounded px-4 py-3 text-xs font-medium focus:ring-1 focus:ring-aaj-royal outline-none transition-all"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="w-full bg-aaj-royal text-white py-4 rounded font-black uppercase tracking-widest text-[11px] shadow-lg shadow-aaj-royal/20 active:scale-95 transition-all flex justify-center items-center gap-2"
        >
          {isSaving ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <CheckCircle2 size={16} />
          )}
          Publier l&apos;offre
        </button>
      </form>
    </>
  );
};
