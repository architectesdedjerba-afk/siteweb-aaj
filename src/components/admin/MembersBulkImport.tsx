/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * « Importer des membres » : compare une ou plusieurs listes (Excel / CSV,
 * un ou plusieurs onglets) avec les comptes du site, puis crée les comptes
 * des personnes cochées une par une. Rien n'est créé avant la confirmation.
 */
import { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileUp, Loader2, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { buildMatricule, computeNextIndex } from '../../lib/memberConfig';
import {
  COLUMN_LABELS,
  matchCandidates,
  membersMissingFromFiles,
  mergeSourceRows,
  joinAddress,
  normText,
  profileCompletion,
  readMemberSheet,
} from '../../lib/memberImport';
import type { Candidate, ImportColumn, ProfileCompletion, SourceRow } from '../../lib/memberImport';
import { buildPaidEntry, Modal } from './MembersAdminExtras';

interface LoadedSheet {
  id: string;
  label: string;
  rows: SourceRow[];
  columns: Partial<Record<ImportColumn, string>>;
  error?: string;
}

interface RowEdit {
  checked: boolean;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthDate: string;
}

type RowResult = { ok: true; matricule: string } | { ok: false; message: string };

type Tab = 'new' | 'close' | 'found' | 'complete' | 'missing';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

const cellCls =
  'w-full px-2 py-1 border border-aaj-border rounded text-xs bg-white focus:outline-none focus:border-aaj-royal';

const csvCell = (v: unknown): string => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Lit un CSV (séparateur « ; », « , » ou tabulation, guillemets gérés). */
const parseCsv = (text: string): string[][] => {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const sep = [';', '\t', ','].sort(
    (a, b) => firstLine.split(b).length - firstLine.split(a).length
  )[0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
};

const memberLabel = (m: any) =>
  m?.displayName || `${m?.firstName || ''} ${m?.lastName || ''}`.trim() || m?.email || '—';

export function MembersImportModal({
  members,
  memberTypes,
  year,
  onCancel,
  onCreated,
}: {
  /** Comptes adhérents du site (archivés compris). */
  members: any[];
  memberTypes: { letter: string; label: string }[];
  year: string;
  onCancel: () => void;
  onCreated: () => void;
}) {
  const [sheets, setSheets] = useState<LoadedSheet[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [tab, setTab] = useState<Tab>('new');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [typeLetter, setTypeLetter] = useState(memberTypes[0]?.letter || 'A');
  const [sendWelcome, setSendWelcome] = useState(false);
  const [recordPayment, setRecordPayment] = useState(true);
  const [creating, setCreating] = useState(false);
  const [results, setResults] = useState<Record<string, RowResult>>({});
  const [completeChecked, setCompleteChecked] = useState<Record<string, boolean>>({});
  const [completing, setCompleting] = useState(false);
  const [completeResults, setCompleteResults] = useState<Record<string, RowResult>>({});

  /* ------------------------------------------------------------ Lecture */

  const onFiles = async (files: FileList) => {
    setError('');
    setLoading(true);
    const added: LoadedSheet[] = [];
    try {
      for (const file of Array.from(files)) {
        if (/\.(xlsx|xlsm)$/i.test(file.name)) {
          const { default: readXlsxFile } = await import('read-excel-file/browser');
          const all = await readXlsxFile(file);
          for (const s of all) {
            const label = all.length > 1 ? `${file.name} › ${s.sheet}` : file.name;
            const r = readMemberSheet(s.data as unknown[][], label);
            added.push({ id: `${file.name}::${s.sheet}`, label, ...r });
          }
        } else if (/\.(csv|txt|tsv)$/i.test(file.name)) {
          const r = readMemberSheet(parseCsv(await file.text()), file.name);
          added.push({ id: file.name, label: file.name, ...r });
        } else {
          setError(
            `« ${file.name} » : format non pris en charge. Utilisez un fichier .xlsx ou .csv (Google Sheets : Fichier → Télécharger).`
          );
        }
      }
    } catch (e: any) {
      console.error(e);
      setError(`Lecture impossible : ${e?.message || 'fichier illisible'}.`);
    } finally {
      setLoading(false);
    }
    if (!added.length) return;
    setSheets((prev) => [...prev.filter((p) => !added.some((a) => a.id === p.id)), ...added]);
    // Onglets lisibles cochés d'office, sauf ceux qui sont des listes de travail.
    setSelected((prev) => {
      const next = new Set(prev);
      for (const s of added) {
        if (!s.error && s.rows.length && !/valider|brouillon|archive/i.test(s.label))
          next.add(s.id);
      }
      return next;
    });
  };

  /* ------------------------------------------------------- Comparaison */

  const candidates = useMemo<Candidate[]>(() => {
    const rows = sheets.filter((s) => selected.has(s.id)).flatMap((s) => s.rows);
    return matchCandidates(mergeSourceRows(rows), members);
  }, [sheets, selected, members]);

  const edit = (c: Candidate): RowEdit =>
    edits[c.key] || {
      checked: c.preselected && !c.member,
      firstName: c.firstName,
      lastName: c.lastName,
      email: c.emails[0] || '',
      phone: c.phone,
      birthDate: c.birthDate,
    };
  const setEdit = (c: Candidate, patch: Partial<RowEdit>) =>
    setEdits((e) => ({ ...e, [c.key]: { ...edit(c), ...patch } }));

  const groups = useMemo(() => {
    const missing = membersMissingFromFiles(candidates, members).filter(
      (m) => m.status !== 'archived'
    );
    return {
      new: candidates.filter((c) => !c.member),
      close: candidates.filter((c) => c.match === 'close'),
      found: candidates.filter(
        (c) => c.match === 'email' || c.match === 'name' || c.match === 'phone'
      ),
      complete: candidates
        .filter((c) => c.member)
        .map((c) => ({ c, fields: profileCompletion(c) }))
        .filter((x) => Object.keys(x.fields).length > 0),
      missing,
    };
  }, [candidates, members]);

  const emailTaken = (email: string) =>
    members.some((m) => String(m.email || '').toLowerCase() === email.toLowerCase());

  const problemOf = (c: Candidate): string => {
    const e = edit(c);
    if (!e.email) return 'Pas d’e-mail : impossible de créer le compte.';
    if (!EMAIL_RE.test(e.email)) return 'E-mail invalide.';
    if (emailTaken(e.email)) return 'Cet e-mail est déjà utilisé sur le site.';
    if (!e.lastName && !e.firstName) return 'Nom manquant.';
    return '';
  };

  const creatable = [...groups.new, ...groups.close].filter((c) => !results[c.key]?.ok);
  const toCreate = creatable.filter((c) => edit(c).checked && !problemOf(c));

  /* ---------------------------------------------------------- Création */

  const createAccounts = async () => {
    const welcome = sendWelcome
      ? 'Chaque personne recevra un e-mail de bienvenue avec un mot de passe provisoire.'
      : 'Aucun e-mail ne sera envoyé : les membres pourront utiliser « Mot de passe oublié » pour se connecter.';
    if (!window.confirm(`Créer ${toCreate.length} compte(s) adhérent ?\n\n${welcome}`)) return;
    setCreating(true);
    const typeLabel = memberTypes.find((t) => t.letter === typeLetter)?.label || 'Architecte';
    const matricules = members.map((m) => String(m.licenseNumber || '')).filter(Boolean);
    const out: Record<string, RowResult> = {};
    for (const c of toCreate) {
      const e = edit(c);
      const idx = computeNextIndex(matricules, e.birthDate, typeLetter);
      const matricule = buildMatricule(e.birthDate, typeLetter, idx);
      try {
        const res = await api.createAccount({
          email: e.email.trim().toLowerCase(),
          displayName: `${e.firstName} ${e.lastName}`.trim(),
          firstName: e.firstName.trim(),
          lastName: e.lastName.trim(),
          mobile: e.phone.trim() || undefined,
          birthDate: e.birthDate || undefined,
          licenseNumber: matricule || undefined,
          address: joinAddress(c.address, c.city) || undefined,
          category: typeLabel,
          memberType: typeLabel,
          memberTypeLetter: typeLetter,
          role: 'member',
          status: 'active',
          sendWelcomeEmail: sendWelcome,
        });
        if (matricule) matricules.push(matricule);
        // Le paiement est enregistré par une mise à jour pour que le serveur
        // attribue le numéro de reçu, comme pour un paiement saisi à la main.
        if (recordPayment && c.amount !== undefined && res.user?.uid) {
          await api.update('users', res.user.uid, {
            cotisations: {
              [year]: buildPaidEntry(undefined, {
                amount: c.amount,
                paidAt: new Date().toISOString(),
                method: '',
                reference: '',
                receivedBy: '',
              }),
            },
          });
        }
        out[c.key] = { ok: true, matricule };
      } catch (err: any) {
        console.error('import membre', c.fullName, err);
        out[c.key] = {
          ok: false,
          message:
            err?.code === 'email_taken'
              ? 'Un compte existe déjà avec cet e-mail.'
              : err?.message || 'Erreur',
        };
      }
      setResults((r) => ({ ...r, [c.key]: out[c.key] }));
    }
    setCreating(false);
    const ok = Object.values(out).filter((r) => r.ok).length;
    const ko = Object.values(out).length - ok;
    if (ok) onCreated();
    alert(`${ok} compte(s) créé(s).${ko ? `\n${ko} en échec (voir la colonne Résultat).` : ''}`);
  };

  /* ------------------------------------------- Compléter les fiches */

  // Les rapprochements par nom proche restent à cocher à la main.
  const isCompleteChecked = (c: Candidate) => completeChecked[c.key] ?? c.match !== 'close';
  const toComplete = groups.complete.filter(
    (x) => isCompleteChecked(x.c) && !completeResults[x.c.key]?.ok
  );

  const completeProfiles = async () => {
    if (
      !window.confirm(
        `Compléter ${toComplete.length} fiche(s) ?\n\nSeuls les champs vides sur le site sont remplis (GSM, adresse, date de naissance) ; rien n'est remplacé.`
      )
    )
      return;
    setCompleting(true);
    let ok = 0;
    for (const { c, fields } of toComplete) {
      let res: RowResult;
      try {
        await api.update('users', c.member.uid, fields as Record<string, string>);
        Object.assign(c.member, fields);
        res = { ok: true, matricule: '' };
        ok++;
      } catch (err: any) {
        console.error('compléter fiche', c.fullName, err);
        res = { ok: false, message: err?.message || 'Erreur' };
      }
      setCompleteResults((r) => ({ ...r, [c.key]: res }));
    }
    setCompleting(false);
    if (ok) onCreated();
    const ko = toComplete.length - ok;
    alert(
      `${ok} fiche(s) complétée(s).${ko ? `\n${ko} en échec (voir la colonne Résultat).` : ''}`
    );
  };

  const FIELD_LABELS: Record<keyof ProfileCompletion, string> = {
    mobile: 'GSM',
    address: 'Adresse',
    birthDate: 'Naissance',
  };

  /* ------------------------------------------------------------- Export */

  const exportReport = () => {
    const header = [
      'Résultat',
      'Nom (fichiers)',
      'E-mail',
      'GSM',
      'Date de naissance',
      `Montant ${year} (fichier)`,
      'Compte du site',
      'E-mail sur le site',
      `Cotisation ${year} sur le site`,
      'Sources',
    ];
    const label: Record<string, string> = {
      email: 'Sur le site (même e-mail)',
      name: 'Sur le site (même nom)',
      phone: 'Sur le site (même GSM)',
      close: 'À vérifier (nom proche)',
    };
    const rows = candidates.map((c) => [
      c.match ? label[c.match] : 'Absent du site',
      c.fullName,
      c.emails.join(' / '),
      c.phone,
      c.birthDate,
      c.amount ?? '',
      c.member ? memberLabel(c.member) : '',
      c.member?.email || '',
      c.member ? (c.member.cotisations?.[year]?.paid ? 'Payée' : 'Non payée') : '',
      c.sources.join(' + '),
    ]);
    for (const m of groups.missing) {
      rows.push([
        'Sur le site, absent des fichiers',
        '',
        '',
        '',
        '',
        '',
        memberLabel(m),
        m.email || '',
        m.cotisations?.[year]?.paid ? 'Payée' : 'Non payée',
        '',
      ]);
    }
    const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `comparaison-membres-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* -------------------------------------------------------------- Rendu */

  const TABS: { key: Tab; label: string; n: number; cls: string }[] = [
    {
      key: 'new',
      label: 'Absents du site',
      n: groups.new.length,
      cls: 'text-green-700 bg-green-50 border-green-200',
    },
    {
      key: 'close',
      label: 'À vérifier (nom proche)',
      n: groups.close.length,
      cls: 'text-amber-700 bg-amber-50 border-amber-200',
    },
    {
      key: 'found',
      label: 'Déjà sur le site',
      n: groups.found.length,
      cls: 'text-slate-600 bg-slate-50 border-slate-200',
    },
    {
      key: 'complete',
      label: 'Fiches à compléter',
      n: groups.complete.length,
      cls: 'text-violet-700 bg-violet-50 border-violet-200',
    },
    {
      key: 'missing',
      label: 'Sur le site, absents des fichiers',
      n: groups.missing.length,
      cls: 'text-aaj-royal bg-blue-50 border-blue-200',
    },
  ];

  // Filtre libre : nom, ville, adresse ou e-mail (ex. « Djerba », « Midoun »).
  const q = normText(search);
  const matchesSearch = (...parts: unknown[]) => !q || parts.some((p) => normText(p).includes(q));
  const candidateMatches = (c: Candidate) =>
    matchesSearch(c.fullName, c.city, c.address, c.rawEmail, ...c.emails);
  const editableRows = (tab === 'new' ? groups.new : groups.close).filter(candidateMatches);
  const foundRows = groups.found.filter(candidateMatches);
  const missingRows = groups.missing.filter((m) =>
    matchesSearch(memberLabel(m), m.email, m.address)
  );

  const resultCell = (c: Candidate) => {
    const r = results[c.key];
    if (r?.ok)
      return (
        <span className="flex items-center gap-1 text-green-700 font-bold">
          <CheckCircle2 size={12} /> Créé{r.matricule ? ` (${r.matricule})` : ''}
        </span>
      );
    if (r && r.ok === false)
      return (
        <span className="flex items-center gap-1 text-red-600 font-bold">
          <XCircle size={12} /> {r.message}
        </span>
      );
    const p = problemOf(c);
    return p ? <span className="text-amber-700 font-bold">{p}</span> : null;
  };

  return (
    <Modal title="Importer des membres" onClose={onCancel} wide>
      <div className="space-y-4">
        <p className="text-xs text-aaj-gray font-bold leading-relaxed">
          Ajoutez un ou plusieurs fichiers Excel (.xlsx, tous les onglets sont lus) ou CSV. Colonnes
          reconnues : Nom et prénom (ou Nom + Prénom), E-mail, GSM, Date de naissance, Ville,
          Adresse, Montant, et « À importer » (seules les lignes cochées sont reprises, déjà cochées
          ici). L&apos;onglet « Fiches à compléter » remplit les champs vides des comptes existants.
          Les personnes présentes dans plusieurs onglets sont regroupées, puis comparées aux comptes
          du site par e-mail, puis par nom (orthographes proches comprises). Rien n&apos;est créé
          avant votre confirmation.
        </p>

        <label className="flex items-center justify-center gap-3 border-2 border-dashed border-aaj-border rounded p-5 cursor-pointer hover:border-aaj-royal">
          {loading ? <Loader2 size={18} className="animate-spin" /> : <FileUp size={18} />}
          <span className="text-[11px] font-black uppercase tracking-widest">
            {sheets.length ? 'Ajouter un autre fichier' : 'Choisir un ou plusieurs fichiers'}
          </span>
          <input
            type="file"
            multiple
            accept=".xlsx,.xlsm,.csv,.txt,.tsv"
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) void onFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}

        {sheets.length > 0 && (
          <div className="border border-aaj-border rounded divide-y divide-aaj-border">
            {sheets.map((s) => (
              <label key={s.id} className="flex items-start gap-3 p-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  disabled={!!s.error || !s.rows.length}
                  checked={selected.has(s.id)}
                  onChange={(e) =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                      return next;
                    })
                  }
                />
                <span className="flex-1">
                  <span className="font-bold">{s.label}</span>{' '}
                  <span className="text-aaj-gray">
                    {s.error
                      ? `— ${s.error}`
                      : `— ${s.rows.length} ligne(s) · ${(Object.keys(s.columns) as ImportColumn[])
                          .map((k) => `${COLUMN_LABELS[k]} ← « ${s.columns[k]} »`)
                          .join(' · ')}`}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}

        {candidates.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  className={`px-2.5 py-1.5 rounded border text-[10px] font-black uppercase tracking-widest ${t.cls} ${
                    tab === t.key ? 'ring-2 ring-aaj-royal/40' : 'opacity-80'
                  }`}
                >
                  {t.label} : {t.n}
                </button>
              ))}
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer : nom, ville, e-mail…"
                className="ml-auto w-52 px-2.5 py-1.5 border border-aaj-border rounded text-xs bg-white focus:outline-none focus:border-aaj-royal"
              />
              <button
                onClick={exportReport}
                className="px-2.5 py-1.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 hover:border-aaj-royal hover:text-aaj-royal"
                title="Télécharger la comparaison complète (s'ouvre dans Excel)"
              >
                <Download size={12} /> Exporter la comparaison
              </button>
            </div>

            {(tab === 'new' || tab === 'close') && (
              <>
                {tab === 'close' && (
                  <p className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                    Ces personnes ressemblent à un compte du site (orthographe proche). Ne cochez
                    que celles qui sont bien des personnes différentes.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-3 text-[10px] font-black uppercase tracking-widest">
                  <button
                    className="px-2 py-1 border border-aaj-border rounded hover:border-aaj-royal"
                    onClick={() =>
                      editableRows.forEach((c) => !problemOf(c) && setEdit(c, { checked: true }))
                    }
                  >
                    Tout cocher
                  </button>
                  <button
                    className="px-2 py-1 border border-aaj-border rounded hover:border-aaj-royal"
                    onClick={() => editableRows.forEach((c) => setEdit(c, { checked: false }))}
                  >
                    Tout décocher
                  </button>
                </div>
                <div className="border border-aaj-border rounded overflow-auto max-h-[45vh]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 sticky top-0 z-10">
                      <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        <th className="p-2">Créer</th>
                        <th className="p-2">Nom</th>
                        <th className="p-2">Prénom</th>
                        <th className="p-2">E-mail</th>
                        <th className="p-2">GSM</th>
                        <th className="p-2">Naissance</th>
                        <th className="p-2">{year}</th>
                        {tab === 'close' && <th className="p-2">Compte proche</th>}
                        <th className="p-2">Résultat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-aaj-border">
                      {editableRows.map((c) => {
                        const e = edit(c);
                        const done = results[c.key]?.ok;
                        const blocked = !!problemOf(c) || done;
                        return (
                          <tr key={c.key} className={done ? 'bg-green-50/60' : ''}>
                            <td className="p-2">
                              <input
                                type="checkbox"
                                disabled={blocked || creating}
                                checked={e.checked && !blocked}
                                onChange={(ev) => setEdit(c, { checked: ev.target.checked })}
                                aria-label={`Créer le compte de ${c.fullName}`}
                              />
                            </td>
                            <td className="p-1 min-w-[120px]">
                              <input
                                className={cellCls}
                                value={e.lastName}
                                disabled={done}
                                onChange={(ev) => setEdit(c, { lastName: ev.target.value })}
                                title={c.sources.join(' + ')}
                              />
                            </td>
                            <td className="p-1 min-w-[110px]">
                              <input
                                className={cellCls}
                                value={e.firstName}
                                disabled={done}
                                onChange={(ev) => setEdit(c, { firstName: ev.target.value })}
                              />
                            </td>
                            <td className="p-1 min-w-[190px]">
                              <input
                                className={cellCls}
                                value={e.email}
                                disabled={done}
                                placeholder={c.rawEmail || 'e-mail'}
                                onChange={(ev) => setEdit(c, { email: ev.target.value.trim() })}
                              />
                            </td>
                            <td className="p-1 min-w-[95px]">
                              <input
                                className={cellCls}
                                value={e.phone}
                                disabled={done}
                                onChange={(ev) => setEdit(c, { phone: ev.target.value })}
                              />
                            </td>
                            <td className="p-1 min-w-[125px]">
                              <input
                                type="date"
                                className={cellCls}
                                value={e.birthDate}
                                disabled={done}
                                onChange={(ev) => setEdit(c, { birthDate: ev.target.value })}
                              />
                            </td>
                            <td className="p-2 whitespace-nowrap">
                              {c.amount !== undefined ? `${c.amount} DT` : ''}
                            </td>
                            {tab === 'close' && (
                              <td className="p-2">
                                {memberLabel(c.member)}
                                <div className="text-[10px] text-aaj-gray">{c.member?.email}</div>
                              </td>
                            )}
                            <td className="p-2 min-w-[150px]">{resultCell(c)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === 'found' && (
              <div className="border border-aaj-border rounded overflow-auto max-h-[45vh]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                      <th className="p-2">Dans les fichiers</th>
                      <th className="p-2">Compte du site</th>
                      <th className="p-2">Rapproché par</th>
                      <th className="p-2">Cotisation {year}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-aaj-border">
                    {foundRows.map((c) => {
                      const paidSite = !!c.member.cotisations?.[year]?.paid;
                      return (
                        <tr key={c.key}>
                          <td className="p-2 font-bold">{c.fullName}</td>
                          <td className="p-2">
                            {memberLabel(c.member)}
                            {c.member.status === 'archived' && (
                              <span className="ml-1 text-[9px] font-black uppercase text-slate-500">
                                (archivé)
                              </span>
                            )}
                            <div className="text-[10px] text-aaj-gray">{c.member.email}</div>
                          </td>
                          <td className="p-2">
                            {c.match === 'email' ? 'E-mail' : c.match === 'phone' ? 'GSM' : 'Nom'}
                          </td>
                          <td className="p-2">
                            {paidSite ? (
                              <span className="text-green-700 font-bold">Payée sur le site</span>
                            ) : c.amount !== undefined ? (
                              <span className="text-amber-700 font-bold">
                                {c.amount} DT dans le fichier, non enregistrée sur le site
                              </span>
                            ) : (
                              <span className="text-aaj-gray">Non payée</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {tab === 'complete' && (
              <>
                <p className="text-[11px] font-bold text-violet-800 bg-violet-50 border border-violet-200 rounded p-2">
                  Comptes du site dont certains champs sont vides alors que le fichier les
                  renseigne. Seuls ces champs vides seront remplis ; une valeur déjà saisie sur le
                  site n&apos;est jamais remplacée. Les rapprochements par nom proche ne sont pas
                  cochés : vérifiez qu&apos;il s&apos;agit bien de la même personne.
                </p>
                <div className="border border-aaj-border rounded overflow-auto max-h-[45vh]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 sticky top-0 z-10">
                      <tr className="text-[9px] font-black uppercase tracking-widest text-aaj-gray">
                        <th className="p-2">Compléter</th>
                        <th className="p-2">Dans les fichiers</th>
                        <th className="p-2">Compte du site</th>
                        <th className="p-2">Rapproché par</th>
                        <th className="p-2">Champs ajoutés</th>
                        <th className="p-2">Résultat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-aaj-border">
                      {groups.complete
                        .filter((x) => candidateMatches(x.c))
                        .map(({ c, fields }) => {
                          const r = completeResults[c.key];
                          return (
                            <tr key={c.key} className={r?.ok ? 'bg-green-50/60' : ''}>
                              <td className="p-2">
                                <input
                                  type="checkbox"
                                  disabled={!!r?.ok || completing}
                                  checked={isCompleteChecked(c) && !r?.ok}
                                  onChange={(ev) =>
                                    setCompleteChecked((x) => ({
                                      ...x,
                                      [c.key]: ev.target.checked,
                                    }))
                                  }
                                  aria-label={`Compléter la fiche de ${memberLabel(c.member)}`}
                                />
                              </td>
                              <td className="p-2 font-bold">{c.fullName}</td>
                              <td className="p-2">
                                {memberLabel(c.member)}
                                <div className="text-[10px] text-aaj-gray">{c.member.email}</div>
                              </td>
                              <td className="p-2">
                                {c.match === 'email'
                                  ? 'E-mail'
                                  : c.match === 'phone'
                                    ? 'GSM'
                                    : c.match === 'close'
                                      ? 'Nom proche'
                                      : 'Nom'}
                              </td>
                              <td className="p-2">
                                {(Object.keys(fields) as (keyof ProfileCompletion)[]).map((k) => (
                                  <div key={k}>
                                    <span className="text-[9px] font-black uppercase text-aaj-gray">
                                      {FIELD_LABELS[k]} :
                                    </span>{' '}
                                    {fields[k]}
                                  </div>
                                ))}
                              </td>
                              <td className="p-2 min-w-[120px]">
                                {r?.ok ? (
                                  <span className="flex items-center gap-1 text-green-700 font-bold">
                                    <CheckCircle2 size={12} /> Complétée
                                  </span>
                                ) : r && r.ok === false ? (
                                  <span className="flex items-center gap-1 text-red-600 font-bold">
                                    <XCircle size={12} /> {r.message}
                                  </span>
                                ) : null}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === 'missing' && (
              <div className="border border-aaj-border rounded overflow-auto max-h-[45vh]">
                <p className="p-2 text-[11px] font-bold text-aaj-gray">
                  Comptes actifs du site qu&apos;on ne retrouve dans aucun des onglets cochés.
                </p>
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-aaj-border">
                    {missingRows.map((m) => (
                      <tr key={m.uid}>
                        <td className="p-2 font-bold">{memberLabel(m)}</td>
                        <td className="p-2 text-aaj-gray">{m.email}</td>
                        <td className="p-2">{m.licenseNumber}</td>
                        <td className="p-2">
                          {m.cotisations?.[year]?.paid ? 'Payée' : 'Non payée'} {year}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(tab === 'new' || tab === 'close') && (
              <div className="grid sm:grid-cols-3 gap-3 text-xs border-t border-aaj-border pt-3">
                <label className="block">
                  <span className="block text-[10px] font-black uppercase tracking-widest text-aaj-gray mb-1">
                    Type de membre
                  </span>
                  <select
                    className={cellCls}
                    value={typeLetter}
                    onChange={(e) => setTypeLetter(e.target.value)}
                  >
                    {memberTypes.map((t) => (
                      <option key={t.letter} value={t.letter}>
                        {t.label} ({t.letter})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-start gap-2 font-bold">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={recordPayment}
                    onChange={(e) => setRecordPayment(e.target.checked)}
                  />
                  <span>
                    Enregistrer la cotisation {year} quand le fichier indique un montant
                    <span className="block font-normal text-aaj-gray">
                      Les autres comptes sont créés « non payés ».
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 font-bold">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={sendWelcome}
                    onChange={(e) => setSendWelcome(e.target.checked)}
                  />
                  <span>
                    Envoyer l&apos;e-mail de bienvenue (identifiants)
                    <span className="block font-normal text-aaj-gray">
                      Sinon, le membre se connecte avec « Mot de passe oublié ».
                    </span>
                  </span>
                </label>
              </div>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            onClick={onCancel}
            className="px-4 py-2.5 rounded border border-aaj-border text-[10px] font-black uppercase tracking-widest text-aaj-gray"
          >
            Fermer
          </button>
          {tab === 'complete' ? (
            <button
              disabled={toComplete.length === 0 || completing}
              onClick={() => void completeProfiles()}
              className="px-4 py-2.5 rounded bg-violet-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-violet-700 disabled:opacity-50 flex items-center gap-2"
            >
              {completing && <Loader2 size={12} className="animate-spin" />}
              Compléter {toComplete.length} fiche(s)
            </button>
          ) : (
            <button
              disabled={toCreate.length === 0 || creating}
              onClick={() => void createAccounts()}
              className="px-4 py-2.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50 flex items-center gap-2"
            >
              {creating && <Loader2 size={12} className="animate-spin" />}
              Créer {toCreate.length} compte(s)
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
