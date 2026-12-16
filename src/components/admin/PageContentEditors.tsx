/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Admin editors for the public-facing pages (Home, About, Partners).
 * Each editor loads `config/page*` on mount, renders an editable form,
 * and saves back through the existing helpers in `lib/pageContent`.
 */

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, Trash2, Save, ArrowUp, ArrowDown, ChevronDown } from 'lucide-react';
import {
  DEFAULT_PAGE_HOME,
  DEFAULT_PAGE_ABOUT,
  DEFAULT_PAGE_PARTNERS,
  loadPageHome,
  loadPageAbout,
  loadPagePartners,
  savePageHome,
  savePageAbout,
  savePagePartners,
  type PageHomeContent,
  type PageAboutContent,
  type PagePartnersContent,
  type PartnerService,
  type PartnerServiceIconKey,
  type PartnerIconKey,
  DEFAULT_PAGE_COMITE,
  COMITE_ROLE_SUGGESTIONS,
  loadPageComite,
  savePageComite,
  type PageComiteContent,
  type ComiteMember,
  type ComitePast,
  type ComiteMandate,
  mandateYears,
  mandateLabelFromYears,
} from '../../lib/pageContent';
import { COMITE_ARCHIVE, mergeComiteArchive } from '../../lib/comiteArchive';

// ----------------------------------------------------------------------
// shared building blocks
// ----------------------------------------------------------------------

const labelCls = 'text-[10px] uppercase font-black tracking-widest text-aaj-gray block mb-2';
const inputCls =
  'w-full bg-slate-50 border border-aaj-border rounded px-4 py-3 text-xs font-bold focus:outline-none focus:border-aaj-royal';
const sectionCls = 'border border-aaj-border rounded p-6 space-y-5 bg-white';
const sectionTitleCls = 'text-sm font-black uppercase tracking-widest text-aaj-dark';

type Banner = { type: 'success' | 'error'; text: string } | null;

const Field = ({
  label,
  value,
  onChange,
  textarea,
  rows,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  textarea?: boolean;
  rows?: number;
}) => (
  <div>
    <label className={labelCls}>{label}</label>
    {textarea ? (
      <textarea
        rows={rows ?? 3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputCls} resize-none`}
      />
    ) : (
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
      />
    )}
  </div>
);

const SaveButton = ({
  saving,
  banner,
}: {
  saving: boolean;
  banner: Banner;
}) => (
  <div className="space-y-4">
    {banner && (
      <div
        className={`p-4 rounded border text-[11px] font-bold uppercase tracking-widest ${
          banner.type === 'success'
            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
            : 'bg-red-50 border-red-200 text-red-700'
        }`}
      >
        {banner.text}
      </div>
    )}
    <button
      type="submit"
      disabled={saving}
      className="inline-flex items-center gap-3 bg-aaj-dark text-white px-10 py-4 rounded font-black uppercase tracking-[2px] text-[11px] hover:bg-aaj-royal transition-all disabled:opacity-60"
    >
      <Save size={14} /> {saving ? 'Enregistrement…' : 'Enregistrer'}
    </button>
  </div>
);

const Header = ({ eyebrow, title }: { eyebrow: string; title: string }) => (
  <div>
    <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-2 block">
      {eyebrow}
    </span>
    <h2 className="text-2xl font-black uppercase tracking-tighter text-aaj-dark">{title}</h2>
  </div>
);

const Loading = () => (
  <div className="text-[11px] uppercase tracking-widest text-aaj-gray font-bold">Chargement…</div>
);

const motionWrap = {
  initial: { opacity: 0, x: 10 },
  animate: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -10 },
};

// ----------------------------------------------------------------------
// HomePageEditor
// ----------------------------------------------------------------------

export const HomePageEditor = () => {
  const [content, setContent] = useState<PageHomeContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => {
    let cancelled = false;
    loadPageHome().then((c) => {
      if (!cancelled) setContent(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content) return;
    try {
      setSaving(true);
      await savePageHome(content);
      setBanner({ type: 'success', text: "Page d'accueil mise à jour." });
      setTimeout(() => setBanner(null), 3000);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Erreur lors de la sauvegarde.' });
    } finally {
      setSaving(false);
    }
  };

  if (!content) {
    return (
      <motion.div key="admin-page-home" {...motionWrap} className="space-y-8">
        <Header eyebrow="Pages publiques" title="Page d'Accueil" />
        <Loading />
      </motion.div>
    );
  }

  const set = <K extends keyof PageHomeContent>(key: K, val: PageHomeContent[K]) =>
    setContent((c) => (c ? { ...c, [key]: val } : c));

  return (
    <motion.div key="admin-page-home" {...motionWrap} className="space-y-8">
      <Header eyebrow="Pages publiques" title="Page d'Accueil" />
      <p className="text-[11px] uppercase tracking-widest text-aaj-gray font-bold max-w-2xl leading-relaxed">
        Modifiez les textes affichés sur la page d'accueil du site public. Les valeurs vides
        reviendront aux textes par défaut au prochain rechargement.
      </p>

      <form onSubmit={submit} className="space-y-6 max-w-3xl">
        {/* Hero */}
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Section Hero</h3>
          <Field label="Surtitre" value={content.hero.eyebrow} onChange={(v) => set('hero', { ...content.hero, eyebrow: v })} />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Field label="Titre — ligne 1" value={content.hero.titleLine1} onChange={(v) => set('hero', { ...content.hero, titleLine1: v })} />
            <Field label="Titre — mot mis en avant" value={content.hero.titleHighlight} onChange={(v) => set('hero', { ...content.hero, titleHighlight: v })} />
            <Field label="Titre — ligne 3" value={content.hero.titleLine3} onChange={(v) => set('hero', { ...content.hero, titleLine3: v })} />
          </div>
          <Field label="Sous-titre" value={content.hero.subtitle} onChange={(v) => set('hero', { ...content.hero, subtitle: v })} textarea />
          <Field label="Texte du bouton" value={content.hero.ctaLabel} onChange={(v) => set('hero', { ...content.hero, ctaLabel: v })} />
        </div>

        {/* Stats */}
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Statistiques (4 chiffres)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {content.stats.map((s, i) => (
              <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50">
                <Field label={`Valeur #${i + 1}`} value={s.value} onChange={(v) => {
                  const next = [...content.stats];
                  next[i] = { ...next[i], value: v };
                  set('stats', next);
                }} />
                <Field label={`Libellé #${i + 1}`} value={s.label} onChange={(v) => {
                  const next = [...content.stats];
                  next[i] = { ...next[i], label: v };
                  set('stats', next);
                }} />
              </div>
            ))}
          </div>
        </div>

        {/* Events */}
        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Aperçu Évènements</h3>
            <button
              type="button"
              onClick={() => set('events', [...content.events, { d: '', m: '', t: '', loc: '' }])}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter
            </button>
          </div>
          <Field label="Titre du bloc" value={content.eventsTitle} onChange={(v) => set('eventsTitle', v)} />
          {content.events.map((ev, i) => (
            <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50 relative">
              <button
                type="button"
                onClick={() => set('events', content.events.filter((_, j) => j !== i))}
                className="absolute top-3 right-3 text-aaj-gray hover:text-red-500"
                aria-label="Supprimer"
              >
                <Trash2 size={14} />
              </button>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Jour" value={ev.d} onChange={(v) => {
                  const next = [...content.events]; next[i] = { ...next[i], d: v }; set('events', next);
                }} />
                <Field label="Mois (3 lettres)" value={ev.m} onChange={(v) => {
                  const next = [...content.events]; next[i] = { ...next[i], m: v }; set('events', next);
                }} />
              </div>
              <Field label="Titre" value={ev.t} onChange={(v) => {
                const next = [...content.events]; next[i] = { ...next[i], t: v }; set('events', next);
              }} />
              <Field label="Lieu / horaire" value={ev.loc} onChange={(v) => {
                const next = [...content.events]; next[i] = { ...next[i], loc: v }; set('events', next);
              }} />
            </div>
          ))}
          <Field label="Texte du lien « voir tous »" value={content.eventsCta} onChange={(v) => set('eventsCta', v)} />
        </div>

        {/* Partenariats preview */}
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Bloc Partenariats</h3>
          <Field label="Titre du bloc" value={content.sponsorsTitle} onChange={(v) => set('sponsorsTitle', v)} />
          <div className="grid grid-cols-3 gap-3">
            {content.sponsors.map((s, i) => (
              <Field key={i} label={`Niveau #${i + 1}`} value={s.name} onChange={(v) => {
                const next = [...content.sponsors]; next[i] = { name: v }; set('sponsors', next);
              }} />
            ))}
          </div>
          <Field label="Phrase de remerciement" value={content.sponsorsBlurb} onChange={(v) => set('sponsorsBlurb', v)} textarea />
          <Field label="Texte du lien" value={content.sponsorsCta} onChange={(v) => set('sponsorsCta', v)} />
        </div>

        {/* Bottom CTA */}
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Bandeau d'appel à l'action</h3>
          <Field label="Surtitre" value={content.cta.eyebrow} onChange={(v) => set('cta', { ...content.cta, eyebrow: v })} />
          <Field label="Titre" value={content.cta.title} onChange={(v) => set('cta', { ...content.cta, title: v })} textarea />
          <Field label="Texte du bouton" value={content.cta.buttonLabel} onChange={(v) => set('cta', { ...content.cta, buttonLabel: v })} />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setContent(DEFAULT_PAGE_HOME)}
            className="text-[10px] uppercase font-black tracking-widest text-aaj-gray hover:text-aaj-royal"
          >
            Réinitialiser aux valeurs par défaut
          </button>
          <SaveButton saving={saving} banner={banner} />
        </div>
      </form>
    </motion.div>
  );
};

// ----------------------------------------------------------------------
// AboutPageEditor
// ----------------------------------------------------------------------

export const AboutPageEditor = () => {
  const [content, setContent] = useState<PageAboutContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => {
    let cancelled = false;
    loadPageAbout().then((c) => {
      if (!cancelled) setContent(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content) return;
    try {
      setSaving(true);
      await savePageAbout(content);
      setBanner({ type: 'success', text: 'Page « À propos » mise à jour.' });
      setTimeout(() => setBanner(null), 3000);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Erreur lors de la sauvegarde.' });
    } finally {
      setSaving(false);
    }
  };

  if (!content) {
    return (
      <motion.div key="admin-page-about" {...motionWrap} className="space-y-8">
        <Header eyebrow="Pages publiques" title="Page À Propos" />
        <Loading />
      </motion.div>
    );
  }

  const set = <K extends keyof PageAboutContent>(key: K, val: PageAboutContent[K]) =>
    setContent((c) => (c ? { ...c, [key]: val } : c));

  return (
    <motion.div key="admin-page-about" {...motionWrap} className="space-y-8">
      <Header eyebrow="Pages publiques" title="Page À Propos" />

      <form onSubmit={submit} className="space-y-6 max-w-3xl">
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>En-tête</h3>
          <Field label="Surtitre" value={content.header.eyebrow} onChange={(v) => set('header', { ...content.header, eyebrow: v })} />
          <Field label="Titre" value={content.header.title} onChange={(v) => set('header', { ...content.header, title: v })} />
          <Field label="Sous-titre" value={content.header.subtitle} onChange={(v) => set('header', { ...content.header, subtitle: v })} textarea />
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Statistiques (4 chiffres)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {content.stats.map((s, i) => (
              <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50">
                <Field label={`Valeur #${i + 1}`} value={s.value} onChange={(v) => {
                  const next = [...content.stats]; next[i] = { ...next[i], value: v }; set('stats', next);
                }} />
                <Field label={`Libellé #${i + 1}`} value={s.label} onChange={(v) => {
                  const next = [...content.stats]; next[i] = { ...next[i], label: v }; set('stats', next);
                }} />
              </div>
            ))}
          </div>
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Notre Mission</h3>
          <Field label="Titre" value={content.mission.title} onChange={(v) => set('mission', { ...content.mission, title: v })} />
          <Field label="Texte" value={content.mission.content} onChange={(v) => set('mission', { ...content.mission, content: v })} textarea rows={5} />
        </div>

        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Nos Objectifs</h3>
            <button
              type="button"
              onClick={() => set('objectives', { ...content.objectives, items: [...content.objectives.items, ''] })}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter
            </button>
          </div>
          <Field label="Titre" value={content.objectives.title} onChange={(v) => set('objectives', { ...content.objectives, title: v })} />
          {content.objectives.items.map((it, i) => (
            <div key={i} className="flex gap-2 items-start">
              <div className="flex-1">
                <Field label={`Objectif #${i + 1}`} value={it} onChange={(v) => {
                  const next = [...content.objectives.items]; next[i] = v;
                  set('objectives', { ...content.objectives, items: next });
                }} />
              </div>
              <button
                type="button"
                onClick={() => set('objectives', { ...content.objectives, items: content.objectives.items.filter((_, j) => j !== i) })}
                className="mt-7 text-aaj-gray hover:text-red-500"
                aria-label="Supprimer"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Citation sur l'image</h3>
          <Field label="Phrase" value={content.imageQuote} onChange={(v) => set('imageQuote', v)} textarea />
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Bloc Bureau Exécutif</h3>
          <Field label="Surtitre" value={content.bureau.eyebrow} onChange={(v) => set('bureau', { ...content.bureau, eyebrow: v })} />
          <Field label="Titre" value={content.bureau.title} onChange={(v) => set('bureau', { ...content.bureau, title: v })} />
          <Field label="Description" value={content.bureau.description} onChange={(v) => set('bureau', { ...content.bureau, description: v })} textarea rows={4} />
        </div>

        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Chronologie des Bureaux</h3>
            <button
              type="button"
              onClick={() => set('history', { ...content.history, items: [...content.history.items, { period: '', president: '' }] })}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter
            </button>
          </div>
          <Field label="Surtitre" value={content.history.eyebrow} onChange={(v) => set('history', { ...content.history, eyebrow: v })} />
          <Field label="Titre" value={content.history.title} onChange={(v) => set('history', { ...content.history, title: v })} />
          <Field label="Description" value={content.history.description} onChange={(v) => set('history', { ...content.history, description: v })} textarea />
          {content.history.items.map((it, i) => (
            <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50 relative">
              <button
                type="button"
                onClick={() => set('history', { ...content.history, items: content.history.items.filter((_, j) => j !== i) })}
                className="absolute top-3 right-3 text-aaj-gray hover:text-red-500"
                aria-label="Supprimer"
              >
                <Trash2 size={14} />
              </button>
              <Field label="Période" value={it.period} onChange={(v) => {
                const next = [...content.history.items]; next[i] = { ...next[i], period: v };
                set('history', { ...content.history, items: next });
              }} />
              <Field label="Administration" value={it.president} onChange={(v) => {
                const next = [...content.history.items]; next[i] = { ...next[i], president: v };
                set('history', { ...content.history, items: next });
              }} />
            </div>
          ))}
          <Field label="Légende (carte sombre)" value={content.history.legend} onChange={(v) => set('history', { ...content.history, legend: v })} textarea />
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Titre de clôture</h3>
          <Field label="Phrase finale" value={content.closingTitle} onChange={(v) => set('closingTitle', v)} textarea />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setContent(DEFAULT_PAGE_ABOUT)}
            className="text-[10px] uppercase font-black tracking-widest text-aaj-gray hover:text-aaj-royal"
          >
            Réinitialiser aux valeurs par défaut
          </button>
          <SaveButton saving={saving} banner={banner} />
        </div>
      </form>
    </motion.div>
  );
};

// ----------------------------------------------------------------------
// PartnersPageEditor
// ----------------------------------------------------------------------

const PARTNER_ICONS: { value: PartnerIconKey; label: string }[] = [
  { value: 'trophy', label: 'Trophée' },
  { value: 'star', label: 'Étoile' },
  { value: 'shield', label: 'Bouclier' },
];

export const PartnersPageEditor = () => {
  const [content, setContent] = useState<PagePartnersContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => {
    let cancelled = false;
    loadPagePartners().then((c) => {
      if (!cancelled) setContent(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content) return;
    try {
      setSaving(true);
      await savePagePartners(content);
      setBanner({ type: 'success', text: 'Page « Partenaires » mise à jour.' });
      setTimeout(() => setBanner(null), 3000);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Erreur lors de la sauvegarde.' });
    } finally {
      setSaving(false);
    }
  };

  if (!content) {
    return (
      <motion.div key="admin-page-partners" {...motionWrap} className="space-y-8">
        <Header eyebrow="Pages publiques" title="Page Partenaires" />
        <Loading />
      </motion.div>
    );
  }

  const set = <K extends keyof PagePartnersContent>(key: K, val: PagePartnersContent[K]) =>
    setContent((c) => (c ? { ...c, [key]: val } : c));

  return (
    <motion.div key="admin-page-partners" {...motionWrap} className="space-y-8">
      <Header eyebrow="Pages publiques" title="Page Partenaires" />

      <form onSubmit={submit} className="space-y-6 max-w-3xl">
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>En-tête</h3>
          <Field label="Surtitre" value={content.header.eyebrow} onChange={(v) => set('header', { ...content.header, eyebrow: v })} />
          <Field label="Titre" value={content.header.title} onChange={(v) => set('header', { ...content.header, title: v })} />
          <Field label="Sous-titre" value={content.header.subtitle} onChange={(v) => set('header', { ...content.header, subtitle: v })} textarea />
        </div>

        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Services aux partenaires</h3>
            <button
              type="button"
              onClick={() =>
                set('services', {
                  ...content.services,
                  items: [...content.services.items, { iconKey: 'star', title: '', description: '' }],
                })
              }
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter un service
            </button>
          </div>
          <Field label="Titre du bloc" value={content.services.title} onChange={(v) => set('services', { ...content.services, title: v })} />
          <Field label="Introduction" value={content.services.intro} onChange={(v) => set('services', { ...content.services, intro: v })} textarea />
          {content.services.items.map((svc, i) => {
            const update = (patch: Partial<PartnerService>) => {
              const items = [...content.services.items];
              items[i] = { ...items[i], ...patch };
              set('services', { ...content.services, items });
            };
            return (
              <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-white">
                <div className="flex items-center gap-3">
                  <select
                    value={svc.iconKey}
                    onChange={(e) => update({ iconKey: e.target.value as PartnerServiceIconKey })}
                    className={inputCls + ' max-w-[180px]'}
                    aria-label="Icône"
                  >
                    <option value="megaphone">Mégaphone</option>
                    <option value="calendar">Événement</option>
                    <option value="building">Bâtiment</option>
                    <option value="users">Personnes</option>
                    <option value="star">Étoile</option>
                  </select>
                  <input
                    value={svc.title}
                    onChange={(e) => update({ title: e.target.value })}
                    placeholder="Titre du service"
                    className={inputCls + ' flex-1'}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      set('services', {
                        ...content.services,
                        items: content.services.items.filter((_, k) => k !== i),
                      })
                    }
                    className="p-2 text-aaj-gray hover:text-red-600"
                    aria-label="Supprimer le service"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <textarea
                  value={svc.description}
                  onChange={(e) => update({ description: e.target.value })}
                  placeholder="Description"
                  rows={3}
                  className={inputCls}
                />
              </div>
            );
          })}
        </div>

        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Catégories de Sponsoring</h3>
            <button
              type="button"
              onClick={() => set('categories', [...content.categories, { name: '', iconKey: 'trophy', price: '', benefits: [] }])}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter une catégorie
            </button>
          </div>
          <Field label="Titre du bloc" value={content.categoriesTitle} onChange={(v) => set('categoriesTitle', v)} />
          <div className="space-y-4">
            <label className={labelCls}>Catégorie mise en avant (« recommandé »)</label>
            <select
              value={content.featuredIndex}
              onChange={(e) => set('featuredIndex', Number(e.target.value))}
              className={inputCls}
            >
              {content.categories.map((c, i) => (
                <option key={i} value={i}>
                  #{i + 1} — {c.name || '(sans nom)'}
                </option>
              ))}
            </select>
          </div>
          {content.categories.map((cat, i) => (
            <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50 relative">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                  Catégorie #{i + 1}
                </span>
                <button
                  type="button"
                  onClick={() => set('categories', content.categories.filter((_, j) => j !== i))}
                  className="text-aaj-gray hover:text-red-500"
                  aria-label="Supprimer"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Field label="Nom" value={cat.name} onChange={(v) => {
                  const next = [...content.categories]; next[i] = { ...next[i], name: v }; set('categories', next);
                }} />
                <div>
                  <label className={labelCls}>Icône</label>
                  <select
                    value={cat.iconKey}
                    onChange={(e) => {
                      const next = [...content.categories];
                      next[i] = { ...next[i], iconKey: e.target.value as PartnerIconKey };
                      set('categories', next);
                    }}
                    className={inputCls}
                  >
                    {PARTNER_ICONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <Field label="Sous-titre" value={cat.price} onChange={(v) => {
                const next = [...content.categories]; next[i] = { ...next[i], price: v }; set('categories', next);
              }} />
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className={labelCls}>Avantages</label>
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...content.categories];
                      next[i] = { ...next[i], benefits: [...next[i].benefits, ''] };
                      set('categories', next);
                    }}
                    className="text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
                  >
                    + Ajouter
                  </button>
                </div>
                {cat.benefits.map((b, bi) => (
                  <div key={bi} className="flex gap-2 items-center">
                    <input
                      type="text"
                      value={b}
                      onChange={(e) => {
                        const next = [...content.categories];
                        const benefits = [...next[i].benefits];
                        benefits[bi] = e.target.value;
                        next[i] = { ...next[i], benefits };
                        set('categories', next);
                      }}
                      className={inputCls}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = [...content.categories];
                        next[i] = { ...next[i], benefits: next[i].benefits.filter((_, k) => k !== bi) };
                        set('categories', next);
                      }}
                      className="text-aaj-gray hover:text-red-500"
                      aria-label="Supprimer l'avantage"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Bloc « Ils nous font confiance »</h3>
          <Field label="Titre" value={content.trustTitle} onChange={(v) => set('trustTitle', v)} />
          <div>
            <label className={labelCls}>Nombre total de cases (partenaires + emplacements « à venir »)</label>
            <p className="text-[11px] text-slate-500 -mt-1 mb-2">
              Les partenaires visibles de « Gérer partenaires » s'affichent automatiquement ; les cases restantes montrent « À venir ».
            </p>
            <input
              type="number"
              min={0}
              max={20}
              value={content.trustPlaceholders}
              onChange={(e) => set('trustPlaceholders', Math.max(0, Math.min(20, Number(e.target.value) || 0)))}
              className={inputCls}
            />
          </div>
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Bandeau d'appel à l'action</h3>
          <Field label="Titre" value={content.cta.title} onChange={(v) => set('cta', { ...content.cta, title: v })} />
          <Field label="Description" value={content.cta.description} onChange={(v) => set('cta', { ...content.cta, description: v })} textarea />
          <Field label="Texte du bouton" value={content.cta.buttonLabel} onChange={(v) => set('cta', { ...content.cta, buttonLabel: v })} />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setContent(DEFAULT_PAGE_PARTNERS)}
            className="text-[10px] uppercase font-black tracking-widest text-aaj-gray hover:text-aaj-royal"
          >
            Réinitialiser aux valeurs par défaut
          </button>
          <SaveButton saving={saving} banner={banner} />
        </div>
      </form>
    </motion.div>
  );
};

// ----------------------------------------------------------------------
// ComiteEditor — Comité directeur (rôles, noms, numéros, RIB)
// ----------------------------------------------------------------------

const EMPTY_MEMBER: ComiteMember = {
  role: '',
  name: '',
  city: '',
  phone: '',
  treasurer: false,
  phonePublic: false,
};

// Adhérent du site proposé dans la liste de sélection du comité.
type ComiteCandidate = { uid: string; label: string; name: string; city: string; phone: string };

const toCandidates = (members: any[]): ComiteCandidate[] =>
  members
    .filter(
      (u) =>
        u &&
        u.status !== 'archived' &&
        !['super-admin', 'agent-administration'].includes(u.role) &&
        (u.displayName || u.firstName || u.lastName)
    )
    .map((u) => {
      const name =
        String(u.displayName || `${u.firstName ?? ''} ${u.lastName ?? ''}`).trim();
      const ref = u.licenseNumber || u.email || '';
      return {
        uid: String(u.uid ?? u.id),
        label: ref ? `${name} — ${ref}` : name,
        name,
        city: String(u.address ?? ''),
        phone: String(u.mobile ?? ''),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

// Champ « Nom » avec liste déroulante des adhérents : un clic ouvre la
// liste, la saisie filtre (sans tenir compte des accents ni de la casse),
// un clic sur un adhérent remplit la fiche. Saisie libre toujours possible.
const fold = (v: string) =>
  v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const NameCombobox = ({
  value,
  onChange,
  onPick,
  candidates,
  label = 'Nom',
}: {
  value: string;
  onChange: (v: string) => void;
  onPick: (c: ComiteCandidate) => void;
  candidates: ComiteCandidate[];
  label?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const q = fold(value.trim());
  const exact = candidates.some((c) => c.name === value);
  // Liste complète au clic (ou quand le nom correspond déjà à un adhérent),
  // filtrée dès que l'on tape autre chose.
  const list = (q && !exact
    ? candidates.filter((c) => fold(c.label).includes(q))
    : candidates
  ).slice(0, 50);

  const pick = (c: ComiteCandidate) => {
    onPick(c);
    setOpen(false);
  };

  return (
    <div ref={boxRef} className="relative">
      <label className={labelCls}>{label}</label>
      <input
        type="text"
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        placeholder={candidates.length ? 'Choisir un adhérent ou saisir un nom…' : ''}
        className={inputCls}
        data-testid="comite-name"
        onFocus={() => { setOpen(true); setActive(0); }}
        onClick={() => setOpen(true)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (!open || list.length === 0) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); pick(list[active]); }
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open && candidates.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-30 left-0 right-0 mt-1 max-h-64 overflow-y-auto bg-white border border-aaj-border rounded shadow-xl"
        >
          {list.length === 0 ? (
            <li className="px-4 py-3 text-[11px] font-bold text-aaj-gray">
              Aucun adhérent trouvé — le nom saisi sera utilisé tel quel.
            </li>
          ) : (
            list.map((c, k) => (
              <li
                key={c.uid}
                role="option"
                aria-selected={k === active}
                onMouseDown={(e) => { e.preventDefault(); pick(c); }}
                onMouseEnter={() => setActive(k)}
                className={`px-4 py-2.5 cursor-pointer ${k === active ? 'bg-aaj-soft' : ''}`}
              >
                <span className="block text-xs font-black text-aaj-dark">{c.name}</span>
                <span className="block text-[10px] font-bold text-aaj-gray">
                  {[c.city, c.phone, c.label.split(' — ')[1]].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
};

// Années siégées par un membre : liste déroulante à cocher, avec recherche.
// Par défaut = années du mandat ; toute autre année peut être cochée.
const YEAR_MIN = 1990;

const sameYears = (a: string[], b: string[]) => {
  const x = [...new Set(a)].sort();
  const y = [...new Set(b)].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

// Liste « Mandat » : choisir un mandat défini dans la section Mandats.
const MandateSelect = ({
  mandates,
  value,
  onPick,
  testId,
}: {
  mandates: ComiteMandate[];
  value: string;
  onPick: (m: ComiteMandate) => void;
  testId?: string;
}) => {
  const usable = mandates.filter((m) => m.years.length);
  if (usable.length === 0) return null;
  return (
    <select
      value={value}
      onChange={(e) => {
        const m = usable.find((x) => x.label === e.target.value);
        if (m) onPick(m);
      }}
      className="bg-white border border-aaj-border rounded px-3 py-2 text-[11px] font-black text-aaj-dark hover:border-aaj-royal"
      data-testid={testId}
    >
      <option value="">Choisir un mandat…</option>
      {usable.map((m) => (
        <option key={m.label} value={m.label}>
          {m.label}
        </option>
      ))}
    </select>
  );
};

const MandateYearChecks = ({
  mandate,
  years,
  onChange,
  mandates = [],
  label = 'Années du mandat :',
}: {
  mandate: string;
  years?: string[];
  onChange: (years: string[] | undefined) => void;
  mandates?: ComiteMandate[];
  label?: string;
}) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const def = mandateYears(mandate, mandates);
  const selected = years ? [...new Set(years)].sort() : def;
  const pickedMandate = mandates.find((m) => m.years.length && sameYears(m.years, selected));
  const maxYear = new Date().getFullYear() + 5;
  const allYears: string[] = [];
  for (let y = maxYear; y >= YEAR_MIN; y--) allYears.push(String(y));
  // Années du mandat et années cochées en tête, puis le reste.
  const head = [...new Set([...def, ...selected])].sort().reverse();
  const ordered = [...head, ...allYears.filter((y) => !head.includes(y))];
  const shown = q.trim() ? ordered.filter((y) => y.includes(q.trim())) : ordered;

  const commit = (next: string[]) => {
    const sorted = [...new Set(next)].sort();
    const same = sorted.length === def.length && sorted.every((y, i) => y === def[i]);
    onChange(same ? undefined : sorted);
  };
  const toggle = (y: string) =>
    commit(selected.includes(y) ? selected.filter((x) => x !== y) : [...selected, y]);

  return (
    <div ref={boxRef} className="relative" data-testid="mandate-years">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">{label}</span>
        <MandateSelect
          mandates={mandates}
          value={pickedMandate?.label ?? ''}
          onPick={(m) => commit(m.years)}
          testId="member-mandate-select"
        />
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center gap-2 min-w-[180px] justify-between bg-white border border-aaj-border rounded px-3 py-2 text-[11px] font-black text-aaj-dark hover:border-aaj-royal"
          data-testid="years-button"
        >
          <span>{selected.length ? selected.join(', ') : 'Choisir les années…'}</span>
          <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {years && def.length > 0 && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
          >
            Rétablir le mandat
          </button>
        )}
      </div>
      {open && (
        <div className="absolute z-30 mt-1 w-64 bg-white border border-aaj-border rounded shadow-xl">
          <div className="p-2 border-b border-aaj-border">
            <input
              ref={searchRef}
              type="search"
              inputMode="numeric"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Rechercher une année…"
              className={inputCls}
              data-testid="years-search"
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (shown.length === 1) toggle(shown[0]);
                }
              }}
            />
          </div>
          <ul className="max-h-56 overflow-y-auto py-1" role="listbox" aria-multiselectable="true">
            {shown.length === 0 ? (
              <li className="px-4 py-2 text-[11px] font-bold text-aaj-gray">Aucune année trouvée.</li>
            ) : (
              shown.map((y) => (
                <li key={y}>
                  <label className="flex items-center gap-3 px-4 py-1.5 cursor-pointer hover:bg-aaj-soft text-xs font-black text-aaj-dark">
                    <input type="checkbox" checked={selected.includes(y)} onChange={() => toggle(y)} />
                    {y}
                    {def.includes(y) && (
                      <span className="ml-auto text-[9px] font-bold uppercase tracking-widest text-aaj-gray">mandat</span>
                    )}
                  </label>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
};

export const ComiteEditor = ({ members = [] }: { members?: any[] }) => {
  const candidates = toCandidates(members);
  const [content, setContent] = useState<PageComiteContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);

  useEffect(() => {
    let cancelled = false;
    loadPageComite().then((c) => {
      if (!cancelled) setContent(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content) return;
    const cleaned: PageComiteContent = {
      ...content,
      members: content.members.filter((m) => m.name.trim() || m.role.trim()),
      mandates: content.mandates
        .filter((m) => m.years.length)
        .map((m) => ({ label: m.label.trim() || mandateLabelFromYears(m.years), years: [...m.years].sort() })),
      history: content.history
        .map((h) => ({ ...h, members: h.members.filter((m) => m.name.trim() || m.role.trim()) }))
        .filter((h) => h.mandate.trim() || h.members.length > 0),
    };
    if (!cleaned.members.some((m) => m.treasurer && m.phone.trim())) {
      setBanner({
        type: 'error',
        text: 'Cochez au moins un trésorier avec un numéro : il est affiché aux membres pour régler leur cotisation.',
      });
      return;
    }
    try {
      setSaving(true);
      await savePageComite(cleaned);
      setContent(cleaned);
      setBanner({ type: 'success', text: 'Comité directeur mis à jour.' });
      setTimeout(() => setBanner(null), 3000);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message ?? 'Erreur lors de la sauvegarde.' });
    } finally {
      setSaving(false);
    }
  };

  if (!content) {
    return (
      <motion.div key="admin-comite" {...motionWrap} className="space-y-8">
        <Header eyebrow="Association" title="Comité Directeur" />
        <Loading />
      </motion.div>
    );
  }

  const setMember = (i: number, patch: Partial<ComiteMember>) =>
    setContent((c) => {
      if (!c) return c;
      const members = [...c.members];
      members[i] = { ...members[i], ...patch };
      return { ...c, members };
    });
  const move = (i: number, dir: -1 | 1) =>
    setContent((c) => {
      if (!c) return c;
      const j = i + dir;
      if (j < 0 || j >= c.members.length) return c;
      const members = [...c.members];
      [members[i], members[j]] = [members[j], members[i]];
      return { ...c, members };
    });

  const setPast = (i: number, patch: Partial<ComitePast>) =>
    setContent((c) => {
      if (!c) return c;
      const history = [...c.history];
      history[i] = { ...history[i], ...patch };
      return { ...c, history };
    });
  const archiveCurrent = () => {
    if (!content) return;
    const members = content.members
      .filter((m) => m.name.trim())
      .map((m) => ({ role: m.role, name: m.name, ...(m.years ? { years: m.years } : {}) }));
    if (members.length === 0) return;
    if (
      !window.confirm(
        `Copier le comité actuel (${members.length} membres${content.mandate ? `, ${content.mandate}` : ''}) dans l'historique ?\n` +
          "Vous pourrez ensuite saisir le nouveau comité ci-dessus, puis enregistrer."
      )
    )
      return;
    setContent({
      ...content,
      history: [{ mandate: content.mandate || 'Mandat précédent', members }, ...content.history],
    });
  };

  const importArchive = () => {
    if (!content) return;
    const { content: next, added } = mergeComiteArchive(content);
    if (added === 0) {
      setBanner({ type: 'success', text: 'Les anciens comités (2010 – 2025) figurent déjà dans l\'historique.' });
      return;
    }
    if (
      !window.confirm(
        `Ajouter ${added} ancien(s) comité(s) à l'historique (mandats ${COMITE_ARCHIVE[COMITE_ARCHIVE.length - 1].mandate} à ${COMITE_ARCHIVE[0].mandate}, d'après la page Facebook de l'AAJ) ?\n` +
          'Les comités déjà présents ne sont pas modifiés. Vérifiez puis enregistrez.'
      )
    )
      return;
    setContent(next);
    setBanner({ type: 'success', text: `${added} ancien(s) comité(s) ajouté(s). Vérifiez les noms puis cliquez sur « Enregistrer ».` });
  };

  return (
    <motion.div key="admin-comite" {...motionWrap} className="space-y-8">
      <Header eyebrow="Association" title="Comité Directeur" />
      <p className="text-xs text-aaj-gray font-medium leading-relaxed max-w-3xl">
        À mettre à jour après chaque élection. Ces informations sont reprises
        automatiquement sur la page « À propos », sur les écrans « Cotisation
        requise » / « Essai 24h » (trésoriers et RIB) et dans l&apos;email de
        rappel de cotisation.
      </p>

      <form onSubmit={submit} className="space-y-6 max-w-3xl">
        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Présentation</h3>
          <Field label="Surtitre" value={content.eyebrow} onChange={(v) => setContent({ ...content, eyebrow: v })} />
          <Field label="Titre" value={content.title} onChange={(v) => setContent({ ...content, title: v })} />
          <div>
            <Field label="Mandat (ex. 2024 – 2027)" value={content.mandate} onChange={(v) => setContent({ ...content, mandate: v })} />
            <div className="mt-2">
              <MandateSelect
                mandates={content.mandates}
                value={content.mandates.some((m) => m.label === content.mandate) ? content.mandate : ''}
                onPick={(m) => setContent({ ...content, mandate: m.label })}
                testId="comite-mandate-select"
              />
            </div>
          </div>
        </div>

        <div className={sectionCls} data-testid="comite-mandates">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className={sectionTitleCls}>Mandats</h3>
            <button
              type="button"
              onClick={() => setContent({ ...content, mandates: [...content.mandates, { label: '', years: [] }] })}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter un mandat
            </button>
          </div>
          <p className="text-[11px] text-aaj-gray font-medium leading-relaxed">
            Saisissez une fois les années de chaque mandat. Il suffit ensuite de
            choisir le mandat dans la liste « Choisir un mandat… » d&apos;un membre
            (ou du comité) : ses années se remplissent automatiquement.
          </p>
          {content.mandates.length === 0 && (
            <p className="text-[11px] uppercase tracking-widest text-aaj-gray font-bold">Aucun mandat.</p>
          )}
          {content.mandates.map((md, i) => {
            const setMd = (patch: Partial<ComiteMandate>) => {
              const ms = [...content.mandates];
              ms[i] = { ...md, ...patch };
              setContent({ ...content, mandates: ms });
            };
            return (
              <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50" data-testid="mandate-row">
                <div className="flex items-end gap-3">
                  <div className="flex-1">
                    <Field
                      label="Libellé"
                      value={md.label}
                      onChange={(v) => setMd({ label: v })}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Supprimer ce mandat"
                    className="mb-3 text-aaj-gray hover:text-red-500"
                    onClick={() => setContent({ ...content, mandates: content.mandates.filter((_, j) => j !== i) })}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <MandateYearChecks
                  mandate=""
                  label="Années :"
                  years={md.years}
                  onChange={(ys) => {
                    const years = ys ?? [];
                    // Libellé automatique tant qu'il n'a pas été personnalisé.
                    const auto = !md.label.trim() || md.label === mandateLabelFromYears(md.years);
                    setMd({ years, ...(auto ? { label: mandateLabelFromYears(years) } : {}) });
                  }}
                />
              </div>
            );
          })}
        </div>

        <div className={sectionCls}>
          <div className="flex items-center justify-between">
            <h3 className={sectionTitleCls}>Membres du comité</h3>
            <button
              type="button"
              onClick={() => setContent({ ...content, members: [...content.members, { ...EMPTY_MEMBER }] })}
              className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
            >
              <Plus size={14} /> Ajouter un membre
            </button>
          </div>
          <datalist id="comite-roles">
            {COMITE_ROLE_SUGGESTIONS.map((r) => (
              <option key={r} value={r} />
            ))}
          </datalist>
          {content.members.length === 0 && (
            <p className="text-[11px] uppercase tracking-widest text-aaj-gray font-bold">Aucun membre.</p>
          )}
          {content.members.map((m, i) => (
            <div key={i} className="border border-aaj-border rounded p-4 space-y-3 bg-slate-50/50" data-testid="comite-member">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-widest text-aaj-royal">
                  #{i + 1} {m.treasurer ? '· Trésorier (paiement)' : ''}
                </span>
                <div className="flex items-center gap-3 text-aaj-gray">
                  <button type="button" onClick={() => move(i, -1)} aria-label="Monter" className="hover:text-aaj-dark disabled:opacity-30" disabled={i === 0}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" onClick={() => move(i, 1)} aria-label="Descendre" className="hover:text-aaj-dark disabled:opacity-30" disabled={i === content.members.length - 1}>
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setContent({ ...content, members: content.members.filter((_, j) => j !== i) })}
                    aria-label="Supprimer"
                    className="hover:text-red-500"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Rôle</label>
                  <input list="comite-roles" type="text" value={m.role} onChange={(e) => setMember(i, { role: e.target.value })} className={inputCls} placeholder="Président(e)…" />
                </div>
                <div>
                  <NameCombobox
                    value={m.name}
                    candidates={candidates}
                    onChange={(v) => setMember(i, { name: v, uid: undefined })}
                    onPick={(c) =>
                      setMember(i, { name: c.name, city: c.city || m.city, phone: c.phone || m.phone, uid: c.uid })
                    }
                  />
                  {m.uid && (
                    <p className="mt-1 text-[10px] font-bold uppercase tracking-widest text-aaj-gray">
                      Fiche adhérent — ville et téléphone repris, modifiables
                    </p>
                  )}
                </div>
                <Field label="Ville" value={m.city} onChange={(v) => setMember(i, { city: v })} />
                <Field label="Téléphone" value={m.phone} onChange={(v) => setMember(i, { phone: v })} />
              </div>
              <div className="flex flex-wrap gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-dark cursor-pointer">
                  <input type="checkbox" checked={m.treasurer} onChange={(e) => setMember(i, { treasurer: e.target.checked })} />
                  Contact pour les cotisations
                </label>
                <label className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-dark cursor-pointer">
                  <input type="checkbox" checked={m.phonePublic} onChange={(e) => setMember(i, { phonePublic: e.target.checked })} />
                  Téléphone visible sur la page publique
                </label>
              </div>
              <MandateYearChecks
                mandate={content.mandate}
                mandates={content.mandates}
                years={m.years}
                onChange={(years) => setMember(i, { years })}
              />
            </div>
          ))}
        </div>

        <div className={sectionCls} data-testid="comite-history">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className={sectionTitleCls}>Anciens comités (historique public)</h3>
            <div className="flex flex-wrap gap-4">
              <button
                type="button"
                onClick={archiveCurrent}
                className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
              >
                <ArrowDown size={14} /> Archiver le comité actuel
              </button>
              <button
                type="button"
                onClick={importArchive}
                data-testid="comite-import-archive"
                className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
              >
                <Plus size={14} /> Importer les comités 2010 – 2025
              </button>
              <button
                type="button"
                onClick={() =>
                  setContent({
                    ...content,
                    history: [...content.history, { mandate: '', members: [{ role: '', name: '' }] }],
                  })
                }
                className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark"
              >
                <Plus size={14} /> Ajouter un ancien comité
              </button>
            </div>
          </div>
          <p className="text-[11px] text-aaj-gray font-medium leading-relaxed">
            Affichés sur la page « À propos » (section « Les anciens comités »), du plus
            récent au plus ancien. Après une élection : « Archiver le comité actuel »,
            puis saisissez le nouveau comité plus haut, et enregistrez. Aucun numéro de
            téléphone n&apos;est conservé dans l&apos;historique.
          </p>
          {content.history.length === 0 && (
            <p className="text-[11px] uppercase tracking-widest text-aaj-gray font-bold">Aucun ancien comité.</p>
          )}
          {content.history.map((h, i) => (
            <details key={i} className="border border-aaj-border rounded bg-slate-50/50" data-testid="comite-past">
              <summary className="flex items-center justify-between gap-3 p-4 cursor-pointer">
                <span className="text-xs font-black uppercase tracking-widest text-aaj-dark">
                  {h.mandate || 'Mandat sans titre'} · {h.members.filter((m) => m.name.trim()).length} membres
                </span>
                <span className="flex items-center gap-3 text-aaj-gray">
                  <button type="button" aria-label="Monter" disabled={i === 0} className="hover:text-aaj-dark disabled:opacity-30"
                    onClick={(e) => { e.preventDefault(); const hs = [...content.history]; [hs[i - 1], hs[i]] = [hs[i], hs[i - 1]]; setContent({ ...content, history: hs }); }}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" aria-label="Descendre" disabled={i === content.history.length - 1} className="hover:text-aaj-dark disabled:opacity-30"
                    onClick={(e) => { e.preventDefault(); const hs = [...content.history]; [hs[i + 1], hs[i]] = [hs[i], hs[i + 1]]; setContent({ ...content, history: hs }); }}>
                    <ArrowDown size={14} />
                  </button>
                  <button type="button" aria-label="Supprimer ce comité" className="hover:text-red-500"
                    onClick={(e) => {
                      e.preventDefault();
                      if (window.confirm(`Supprimer « ${h.mandate || 'ce comité'} » de l'historique ?`))
                        setContent({ ...content, history: content.history.filter((_, j) => j !== i) });
                    }}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </summary>
              <div className="p-4 pt-0 space-y-3">
                <Field label="Mandat (ex. 2021 – 2024)" value={h.mandate} onChange={(v) => setPast(i, { mandate: v })} />
                <MandateSelect
                  mandates={content.mandates}
                  value={content.mandates.some((m) => m.label === h.mandate) ? h.mandate : ''}
                  onPick={(m) => setPast(i, { mandate: m.label })}
                />
                {h.members.map((pm, j) => (
                  <div key={j} className="space-y-2 border-b border-aaj-border/60 pb-3">
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                    <div>
                      <label className={labelCls}>Rôle</label>
                      <input list="comite-roles" type="text" value={pm.role} className={inputCls}
                        onChange={(e) => { const ms = [...h.members]; ms[j] = { ...pm, role: e.target.value }; setPast(i, { members: ms }); }} />
                    </div>
                    <NameCombobox
                      value={pm.name}
                      candidates={candidates}
                      onChange={(v) => { const ms = [...h.members]; ms[j] = { ...pm, name: v }; setPast(i, { members: ms }); }}
                      onPick={(c) => { const ms = [...h.members]; ms[j] = { ...pm, name: c.name }; setPast(i, { members: ms }); }}
                    />
                    <button type="button" aria-label="Retirer" className="mb-3 text-aaj-gray hover:text-red-500"
                      onClick={() => setPast(i, { members: h.members.filter((_, k) => k !== j) })}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {(
                    <MandateYearChecks
                      mandate={h.mandate}
                      mandates={content.mandates}
                      years={pm.years}
                      onChange={(years) => { const ms = [...h.members]; ms[j] = { ...pm, years }; setPast(i, { members: ms }); }}
                    />
                  )}
                  </div>
                ))}
                <button type="button" onClick={() => setPast(i, { members: [...h.members, { role: '', name: '' }] })}
                  className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-royal hover:text-aaj-dark">
                  <Plus size={14} /> Ajouter une personne
                </button>
              </div>
            </details>
          ))}
        </div>

        <div className={sectionCls}>
          <h3 className={sectionTitleCls}>Paiement de la cotisation</h3>
          <Field label="Banque" value={content.bankName} onChange={(v) => setContent({ ...content, bankName: v })} />
          <Field label="RIB" value={content.rib} onChange={(v) => setContent({ ...content, rib: v })} />
        </div>

        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => setContent(DEFAULT_PAGE_COMITE)}
            className="text-[10px] uppercase font-black tracking-widest text-aaj-gray hover:text-aaj-royal"
          >
            Réinitialiser aux valeurs par défaut
          </button>
          <SaveButton saving={saving} banner={banner} />
        </div>
      </form>
    </motion.div>
  );
};
