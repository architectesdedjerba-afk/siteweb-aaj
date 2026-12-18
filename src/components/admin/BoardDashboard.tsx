/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tableau de bord du bureau : adhésions, trésorerie, évènements, élections
 * et sondages sur une page, imprimable pour les réunions de bureau.
 */
import { useEffect, useState } from 'react';
import { Loader2, Printer, RefreshCw } from 'lucide-react';
import { http } from '../../lib/api';
import { PAYMENT_METHODS } from '../../lib/cotisationReceipt';

interface Board {
  year: number;
  generatedAt: string;
  members: { total: number; upToDate: number; paid: number; grace: number; new: number };
  byCategory: Record<string, { total: number; paid: number }>;
  treasury: {
    cotisations: number;
    dons: number;
    online: { count: number; sum: number };
    events: number;
    byMonth: number[];
    byMethod: Record<string, number>;
    pendingDeclarations: number;
  };
  events: { upcoming: number; signups: number; collected: number };
  election: {
    id: string;
    title: string;
    phase: string;
    registered: number;
    voted: number;
    quorum: number;
    quorumReached: boolean;
  } | null;
  openPolls: number;
}

const MONTHS = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
];
const dt = (n: number) => `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="border border-aaj-border rounded p-4 bg-white break-inside-avoid">
      <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">{label}</p>
      <p className="text-2xl font-black text-aaj-dark mt-1">{value}</p>
      {sub && <p className="text-xs font-bold text-aaj-gray mt-1">{sub}</p>}
    </div>
  );
}

export function BoardDashboard() {
  const [b, setB] = useState<Board | null>(null);
  const [err, setErr] = useState('');
  const [table, setTable] = useState(false);

  const load = () => {
    setErr('');
    http<Board>('/members/board')
      .then(setB)
      .catch((e) => setErr(e?.message || 'Chargement impossible.'));
  };
  useEffect(load, []);

  if (err) return <p className="text-sm font-bold text-red-700">{err}</p>;
  if (!b) return <Loader2 className="animate-spin text-aaj-gray" />;

  const max = Math.max(1, ...b.treasury.byMonth);
  const total = b.treasury.cotisations + b.treasury.dons + b.treasury.events;
  const cats = Object.entries(b.byCategory);

  return (
    <div id="board-print" className="space-y-6">
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #board-print, #board-print * { visibility: visible !important; }
        #board-print { position: absolute; left: 0; top: 0; width: 100%; padding: 12mm; }
        .no-print { display: none !important; }
      }`}</style>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-2xl font-black uppercase tracking-tight text-aaj-dark">
            Tableau de bord du bureau — {b.year}
          </h2>
          <p className="text-xs font-bold text-aaj-gray mt-1">
            Situation au {new Date(b.generatedAt).toLocaleString('fr-FR')}
          </p>
        </div>
        <div className="flex gap-2 no-print">
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest"
          >
            <RefreshCw size={14} /> Actualiser
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-aaj-dark text-white text-[10px] font-black uppercase tracking-widest"
          >
            <Printer size={14} /> Imprimer / PDF
          </button>
        </div>
      </div>

      <section className="space-y-3">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-royal">Adhésions</h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Tile
            label="Adhérents"
            value={String(b.members.total)}
            sub={`${b.members.new} nouveau(x) en ${b.year}`}
          />
          <Tile
            label="À jour"
            value={`${pct(b.members.upToDate, b.members.total)} %`}
            sub={`${b.members.upToDate} adhérent(s)`}
          />
          <Tile
            label={`Cotisation ${b.year} payée`}
            value={String(b.members.paid)}
            sub={b.members.grace ? `+ ${b.members.grace} en période de grâce` : undefined}
          />
          <Tile
            label="Restant à régler"
            value={String(b.members.total - b.members.upToDate)}
            sub={
              b.treasury.pendingDeclarations
                ? `${b.treasury.pendingDeclarations} déclaration(s) à valider`
                : undefined
            }
          />
        </div>
        {cats.length > 0 && (
          <table className="w-full text-xs border border-aaj-border rounded">
            <caption className="sr-only">Cotisations par catégorie</caption>
            <thead className="bg-slate-50 text-[10px] uppercase tracking-widest text-aaj-gray">
              <tr>
                <th className="text-left p-2">Catégorie</th>
                <th className="text-right p-2">Adhérents</th>
                <th className="text-right p-2">Payé {b.year}</th>
                <th className="text-left p-2 w-1/3">Taux</th>
              </tr>
            </thead>
            <tbody>
              {cats.map(([cat, c]) => (
                <tr key={cat} className="border-t border-aaj-border">
                  <td className="p-2 font-bold">{cat}</td>
                  <td className="p-2 text-right">{c.total}</td>
                  <td className="p-2 text-right">{c.paid}</td>
                  <td className="p-2">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 bg-slate-100 rounded">
                        <div
                          className="h-2 rounded bg-[#257de0]"
                          style={{ width: `${pct(c.paid, c.total)}%` }}
                        />
                      </div>
                      <span className="font-bold w-10 text-right">{pct(c.paid, c.total)} %</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-black uppercase tracking-widest text-aaj-royal">
          Trésorerie {b.year}
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Tile label="Total encaissé" value={dt(total)} />
          <Tile label="Cotisations" value={dt(b.treasury.cotisations)} />
          <Tile label="Dons" value={dt(b.treasury.dons)} />
          <Tile
            label="Évènements"
            value={dt(b.treasury.events)}
            sub={
              b.treasury.online.count
                ? `dont en ligne : ${dt(b.treasury.online.sum)} (${b.treasury.online.count})`
                : undefined
            }
          />
        </div>
        <div className="border border-aaj-border rounded p-4 break-inside-avoid">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[10px] uppercase font-black tracking-widest text-aaj-gray">
              Cotisations encaissées par mois
            </p>
            <button
              type="button"
              onClick={() => setTable(!table)}
              className="text-[10px] font-black uppercase tracking-widest text-aaj-royal no-print"
            >
              {table ? 'Graphique' : 'Tableau'}
            </button>
          </div>
          {table ? (
            <table className="w-full text-xs">
              <tbody>
                {b.treasury.byMonth.map((v, i) => (
                  <tr key={i} className="border-t border-aaj-border">
                    <td className="p-1.5 font-bold">{MONTHS[i]}</td>
                    <td className="p-1.5 text-right">{dt(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div
              className="flex items-end gap-1.5 h-40"
              role="img"
              aria-label="Cotisations encaissées par mois"
            >
              {b.treasury.byMonth.map((v, i) => (
                <div
                  key={i}
                  className="flex-1 flex flex-col items-center justify-end h-full group"
                  title={`${MONTHS[i]} : ${dt(v)}`}
                >
                  <div
                    className="w-full max-w-[28px] bg-[#257de0] rounded-t-[4px] group-hover:opacity-80"
                    style={{ height: `${(v / max) * 100}%`, minHeight: v > 0 ? 2 : 0 }}
                  />
                  <span className="text-[9px] font-bold text-aaj-gray mt-1">{MONTHS[i]}</span>
                </div>
              ))}
            </div>
          )}
          {Object.keys(b.treasury.byMethod).length > 0 && (
            <p className="text-xs font-bold text-aaj-gray mt-3">
              Par mode :{' '}
              {Object.entries(b.treasury.byMethod)
                .map(([k, v]) => `${PAYMENT_METHODS[k] || k} ${dt(v)}`)
                .join(' · ')}
            </p>
          )}
        </div>
      </section>

      <section className="grid md:grid-cols-3 gap-3">
        <Tile
          label="Évènements à venir"
          value={String(b.events.upcoming)}
          sub={`${b.events.signups} inscription(s) en ${b.year}`}
        />
        <Tile
          label="Élection en cours"
          value={b.election ? `${pct(b.election.voted, b.election.registered)} %` : '—'}
          sub={
            b.election
              ? `${b.election.title} : ${b.election.voted}/${b.election.registered} votants, quorum ${b.election.quorum} ${b.election.quorumReached ? 'atteint' : 'non atteint'}`
              : 'Aucune élection ouverte'
          }
        />
        <Tile label="Sondages ouverts" value={String(b.openPolls)} />
      </section>
    </div>
  );
}
