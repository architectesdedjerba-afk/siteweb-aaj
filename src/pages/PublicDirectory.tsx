/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Page publique /annuaire : architectes membres de l'AAJ à jour de leur
 * cotisation, ayant choisi d'apparaître dans l'annuaire.
 */
import { useEffect, useMemo, useState } from 'react';
import { Globe, Loader2, MapPin, Phone, Search } from 'lucide-react';
import { directoryApi, type DirectoryEntry } from '../lib/directory';

export const PublicDirectoryPage = () => {
  const [items, setItems] = useState<DirectoryEntry[] | null>(null);
  const [cities, setCities] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    directoryApi
      .list()
      .then((r) => {
        setItems(r.items);
        setCities(r.cities);
      })
      .catch(() => setErr("L'annuaire est momentanément indisponible."));
  }, []);

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (items || []).filter(
      (e) =>
        (!city || e.city === city) &&
        (!n ||
          `${e.name} ${e.specialty || ''} ${e.city || ''} ${e.licenseNumber || ''}`
            .toLowerCase()
            .includes(n))
    );
  }, [items, q, city]);

  return (
    <div className="pt-16 min-h-screen bg-white">
      <div className="max-w-6xl mx-auto px-6 py-16 space-y-10">
        <header>
          <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-4 block">
            Annuaire
          </span>
          <h1 className="text-4xl md:text-5xl font-black uppercase tracking-tighter text-aaj-dark">
            Trouver un architecte à Djerba
          </h1>
          <p className="text-aaj-gray text-sm font-bold mt-4 max-w-2xl">
            Architectes membres de l&apos;Association des Architectes de Jerba, à jour de leur
            cotisation. Chaque adhésion peut être vérifiée à l&apos;aide du QR code de sa carte de
            membre.
          </p>
        </header>
        <div className="flex flex-col md:flex-row gap-3">
          <label className="relative flex-1">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray"
              aria-hidden="true"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nom, spécialité, matricule…"
              aria-label="Rechercher un architecte"
              className="w-full pl-10 pr-3 py-3 border border-aaj-border rounded text-sm"
            />
          </label>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Filtrer par ville"
            className="px-3 py-3 border border-aaj-border rounded text-sm font-bold md:w-64"
          >
            <option value="">Toutes les villes</option>
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        {err && <p className="text-sm font-bold text-red-700">{err}</p>}
        {!items && !err && <Loader2 className="animate-spin text-aaj-gray" />}
        {items && (
          <p className="text-xs font-black uppercase tracking-widest text-aaj-gray">
            {shown.length} architecte(s)
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((e, i) => (
            <article
              key={`${e.name}-${i}`}
              className="border border-aaj-border rounded p-5 space-y-3"
            >
              <div className="flex items-center gap-3">
                {e.photoUrl ? (
                  <img
                    src={e.photoUrl}
                    alt=""
                    className="w-14 h-14 rounded-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-aaj-royal/10 text-aaj-royal font-black flex items-center justify-center">
                    {e.name
                      .split(' ')
                      .map((w) => w[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase()}
                  </div>
                )}
                <div>
                  <h2 className="font-black text-aaj-dark leading-tight">{e.name}</h2>
                  <p className="text-xs font-bold text-aaj-gray">
                    {[e.category, e.licenseNumber].filter(Boolean).join(' — ')}
                  </p>
                </div>
              </div>
              {e.specialty && <p className="text-sm font-bold text-aaj-royal">{e.specialty}</p>}
              {e.bio && <p className="text-sm text-aaj-dark">{e.bio}</p>}
              <div className="text-xs font-bold text-aaj-gray space-y-1">
                {e.city && (
                  <p className="flex items-center gap-1.5">
                    <MapPin size={12} /> {e.city}
                  </p>
                )}
                {e.phone && (
                  <p className="flex items-center gap-1.5">
                    <Phone size={12} />{' '}
                    <a href={`tel:${e.phone.replace(/\s+/g, '')}`} className="hover:text-aaj-royal">
                      {e.phone}
                    </a>
                  </p>
                )}
                {e.website && (
                  <p className="flex items-center gap-1.5">
                    <Globe size={12} />{' '}
                    <a
                      href={e.website}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="hover:text-aaj-royal truncate"
                    >
                      {e.website.replace(/^https?:\/\//, '')}
                    </a>
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
        {items && shown.length === 0 && (
          <p className="text-sm text-aaj-gray">Aucun architecte ne correspond à cette recherche.</p>
        )}
      </div>
    </div>
  );
};
