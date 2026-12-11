/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Trophy, Star, ShieldCheck, Megaphone, CalendarCheck, Building2, Users } from "lucide-react";
import {
  DEFAULT_PAGE_PARTNERS,
  loadPagePartners,
  type PagePartnersContent,
  type PartnerIconKey,
  type PartnerServiceIconKey,
} from "../lib/pageContent";

const SERVICE_ICONS: Record<PartnerServiceIconKey, typeof Trophy> = {
  megaphone: Megaphone,
  calendar: CalendarCheck,
  building: Building2,
  users: Users,
  star: Star,
};

const ICONS: Record<PartnerIconKey, typeof Trophy> = {
  trophy: Trophy,
  star: Star,
  shield: ShieldCheck,
};

const TIER_COLORS = ["bg-aaj-dark", "bg-aaj-royal", "bg-aaj-gray"];

interface PublicPartner {
  id: string;
  name: string;
  logoUrl: string | null;
  level: string | null;
  isVisible: boolean;
  website: string | null;
}

const LEVEL_RANK: Record<string, number> = { platine: 0, or: 1, argent: 2 };

const normalizeUrl = (url: string | null) => {
  if (!url) return null;
  const u = url.trim();
  if (!u) return null;
  return /^https?:\/\//i.test(u) ? u : `https://${u}`;
};

export const PartnersPage = () => {
  const [content, setContent] = useState<PagePartnersContent>(DEFAULT_PAGE_PARTNERS);
  const [partners, setPartners] = useState<PublicPartner[]>([]);

  // Partenaires actuels (collection « partners », lecture publique) pour
  // le bloc « Ils nous font confiance ». Triés par niveau puis par nom.
  useEffect(() => {
    let cancelled = false;
    api
      .list("partners")
      .then((res) => {
        if (cancelled) return;
        const list = ((res?.items ?? []) as PublicPartner[])
          .filter((p) => p.isVisible !== false && p.name)
          .sort(
            (a, b) =>
              (LEVEL_RANK[(a.level || "").toLowerCase()] ?? 9) -
                (LEVEL_RANK[(b.level || "").toLowerCase()] ?? 9) ||
              a.name.localeCompare(b.name, "fr")
          );
        setPartners(list);
      })
      .catch(() => {
        /* bloc affiché avec les seuls emplacements « à venir » */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadPagePartners().then((c) => {
      if (!cancelled) setContent(c);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="pt-16 min-h-screen bg-white">
      <header className="border-b border-aaj-border py-20 text-center">
        <div className="max-w-7xl mx-auto px-6">
          <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-4 block">{content.header.eyebrow}</span>
          <h1 className="text-4xl md:text-5xl lg:text-7xl font-black mb-6 uppercase tracking-tighter leading-none">{content.header.title}</h1>
          <p className="text-aaj-gray text-sm md:text-base max-w-2xl mx-auto font-medium uppercase tracking-widest leading-relaxed">{content.header.subtitle}</p>
        </div>
      </header>

      <section className="py-24 max-w-7xl mx-auto px-6">
        {content.services?.items?.length > 0 && (
          <div className="mb-32">
            <h2 className="text-[12px] uppercase tracking-[2px] text-aaj-gray font-bold mb-6 flex items-center gap-4">
              {content.services.title} <span className="flex-1 h-px bg-aaj-border" aria-hidden="true"></span>
            </h2>
            {content.services.intro && (
              <p className="text-aaj-gray text-sm font-medium max-w-3xl mb-12 leading-relaxed">
                {content.services.intro}
              </p>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              {content.services.items.map((svc, i) => {
                const Icon = SERVICE_ICONS[svc.iconKey] ?? Star;
                return (
                  <div
                    key={i}
                    className="p-8 border border-aaj-border rounded bg-white hover:border-aaj-royal transition-all"
                  >
                    <div className="w-12 h-12 rounded-full bg-aaj-soft text-aaj-royal flex items-center justify-center mb-6">
                      <Icon className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-aaj-dark mb-3">
                      {svc.title}
                    </h3>
                    <p className="text-sm text-aaj-gray font-medium leading-relaxed">{svc.description}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <h2 className="text-[12px] uppercase tracking-[2px] text-aaj-gray font-bold mb-12 flex items-center gap-4">
          {content.categoriesTitle} <span className="flex-1 h-px bg-aaj-border"></span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {content.categories.map((cat, idx) => {
             const colors = TIER_COLORS[idx % TIER_COLORS.length];
             const featured = idx === content.featuredIndex;
             const Icon = ICONS[cat.iconKey] ?? Trophy;
             return (
              <div
                key={idx}
                className={`flex flex-col h-full border group hover:border-aaj-royal transition-all rounded overflow-hidden ${
                  featured ? "border-aaj-royal shadow-xl md:-translate-y-2" : "border-aaj-border"
                }`}
              >
                {featured && (
                  <div className="bg-aaj-royal text-white text-center py-2 text-[9px] uppercase tracking-[3px] font-black">
                    Recommandé
                  </div>
                )}
                <div className={`${colors} p-10 text-white text-center flex flex-col items-center`}>
                  <Icon className="mb-4 w-8 h-8 opacity-70" />
                  <span className="block text-[10px] uppercase tracking-[3px] font-black opacity-70 mb-2">{cat.name}</span>
                  <p className="text-sm font-bold">{cat.price}</p>
                </div>
                <div className="p-8 flex-1 flex flex-col bg-slate-50/30">
                  <ul className="space-y-4 mb-10 flex-1">
                    {cat.benefits.map((benefit, bIdx) => (
                      <li key={bIdx} className="text-[11px] flex gap-3 text-aaj-gray font-bold uppercase tracking-wider">
                        <span className="text-aaj-royal" aria-hidden="true">/</span> {benefit}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to="/devenir-partenaire"
                    className={`w-full py-4 rounded text-[10px] font-black uppercase tracking-[2px] transition-all text-center ${
                      featured
                        ? "bg-aaj-royal text-white hover:bg-aaj-dark"
                        : "border border-aaj-border hover:bg-aaj-dark hover:text-white hover:border-aaj-dark"
                    }`}
                  >
                    Nous Contacter
                  </Link>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-32">
          <h2 className="text-[12px] uppercase tracking-[2px] text-aaj-gray font-bold mb-12 flex items-center gap-4">
             {content.trustTitle} <span className="flex-1 h-px bg-aaj-border" aria-hidden="true"></span>
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
            {partners.map((p) => {
              const href = normalizeUrl(p.website);
              const inner = (
                <>
                  {p.logoUrl ? (
                    <img
                      src={p.logoUrl}
                      alt={p.name}
                      loading="lazy"
                      className="max-h-14 max-w-[80%] object-contain"
                    />
                  ) : (
                    <span className="px-3 text-center text-sm font-black uppercase tracking-wider text-aaj-dark leading-tight">
                      {p.name}
                    </span>
                  )}
                  {p.level && (
                    <span className="absolute bottom-2 text-[8px] uppercase tracking-[2px] font-black text-aaj-royal/70">
                      {p.level}
                    </span>
                  )}
                </>
              );
              const cls =
                "relative aspect-[3/2] bg-white flex items-center justify-center border border-aaj-border rounded hover:border-aaj-royal hover:shadow-sm transition-all";
              return href ? (
                <a
                  key={p.id}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cls}
                  title={p.name}
                >
                  {inner}
                </a>
              ) : (
                <div key={p.id} className={cls} title={p.name}>
                  {inner}
                </div>
              );
            })}
            {Array.from({ length: Math.max(0, content.trustPlaceholders - partners.length) }).map((_, i) => (
              <div
                key={i}
                className="aspect-[3/2] bg-slate-50 flex items-center justify-center border border-aaj-border rounded hover:border-aaj-royal hover:bg-white transition-all"
                aria-hidden="true"
              >
                <span className="text-[9px] uppercase tracking-[3px] font-black text-aaj-gray-light">
                  À venir
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-32 p-12 bg-aaj-soft rounded text-center border border-aaj-royal/10">
          <h3 className="text-xl font-black text-aaj-dark mb-4 uppercase tracking-tight text-balance">{content.cta.title}</h3>
          <p className="text-aaj-gray mb-8 max-w-xl mx-auto text-sm font-medium">{content.cta.description}</p>
          <Link to="/devenir-partenaire" className="inline-block bg-aaj-royal text-white px-10 py-4 rounded text-[11px] font-black uppercase tracking-[3px] hover:bg-aaj-dark transition-all">
            {content.cta.buttonLabel}
          </Link>
        </div>
      </section>
    </div>
  );
};
