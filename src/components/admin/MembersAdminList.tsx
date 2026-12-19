/**
 * Liste « Gestion des Adhésions » (espace adhérents → Gérer adhésions).
 *
 * Tableau des adhérents avec : résumé chiffré, recherche et filtres
 * (mémorisés dans le navigateur), tri, sélection multiple et actions
 * groupées, « Marquer payée » en un clic, relance de cotisation par e-mail,
 * export CSV (Excel) de la liste filtrée, et affichage en cartes sur mobile.
 *
 * Les comptes techniques (super-admin, agents d'administration type INP)
 * ne sont pas des adhérents : ils sont listés à part, sans cotisation.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  StickyNote,
  Undo2,
  Upload,
  Search,
  Trash2,
  UserCircle,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { doc, updateDoc, db } from '../../lib/firebase';
import { api } from '../../lib/api';
import { isCotisationInGrace, isCotisationUpToDate } from '../../lib/cotisation';
import { downloadCotisationReceipt, PAYMENT_METHODS } from '../../lib/cotisationReceipt';
import { loadCotisationTarifs, tarifFor } from '../../lib/cotisationTarifs';
import type { CotisationTarifs } from '../../lib/cotisationTarifs';
import {
  AccountingExport,
  AuditJournal,
  buildPaidEntry,
  DeclarationsPanel,
  DuplicatesPanel,
  findDuplicateGroups,
  ImportModal,
  PaymentModal,
  TarifsPanel,
  YearHistory,
} from './MembersAdminExtras';
import type { ImportRow, PaymentInput } from './MembersAdminExtras';
import {
  GroupEmailModal,
  loadPaymentInfo,
  NoteModal,
  ReportsPanel,
  TemplatesPanel,
  whatsappUrl,
} from './MembersAdminTools';
import type { PaymentInfo } from './MembersAdminTools';
import type { MemberNote } from '../../lib/api';
import { MembersImportModal } from './MembersBulkImport';
import { OnlinePaymentsList } from '../payments/OnlinePaymentsList';
import { ReconcilePanel } from './ReconcilePanel';
import type { Role } from '../../types';

export const NON_MEMBER_ROLES = ['super-admin', 'agent-administration'];
const TRIAL_EXEMPT_ROLES = ['admin', 'super-admin', 'representative'];
const PREFS_KEY = 'aaj.adminMembers.prefs.v1';
const DAY_MS = 86_400_000;

type SortKey = 'name' | 'category' | 'cotisation';
type TrialFilter = 'all' | 'none' | 'pre-use' | 'in-trial' | 'expired';
type TrialState = 'none' | 'pre-use' | 'in-trial' | 'expired';

interface Prefs {
  search: string;
  status: 'all' | 'active' | 'suspended';
  cotisation: 'all' | 'paid' | 'unpaid' | 'lapsed';
  category: string;
  city: string;
  trial: TrialFilter;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
}

const DEFAULT_PREFS: Prefs = {
  search: '',
  status: 'all',
  cotisation: 'all',
  category: 'all',
  city: 'all',
  trial: 'all',
  sort: { key: 'name', dir: 'asc' },
};

const loadPrefs = (): Prefs => {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const p = JSON.parse(raw);
    const sortKey: SortKey = ['name', 'category', 'cotisation'].includes(p?.sort?.key)
      ? p.sort.key
      : 'name';
    return {
      ...DEFAULT_PREFS,
      ...p,
      sort: { key: sortKey, dir: p?.sort?.dir === 'desc' ? 'desc' : 'asc' },
    };
  } catch {
    return DEFAULT_PREFS;
  }
};

const dateToMs = (v: any): number => {
  if (!v) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  return new Date(v).getTime();
};

const formatDate = (v: any): string => {
  const ms = dateToMs(v);
  return Number.isFinite(ms) ? new Date(ms).toLocaleDateString('fr-FR') : '';
};

const formatTnd = (n: number): string =>
  `${n.toLocaleString('fr-FR', { maximumFractionDigits: 3 })} DT`;

const isPaid = (m: any, year: string) => !!m.cotisations?.[year]?.paid;

/** Dernier montant de cotisation connu pour ce membre (pré-remplissage). */
const lastKnownAmount = (m: any): number | undefined => {
  const years = Object.keys(m.cotisations || {})
    .sort()
    .reverse();
  for (const y of years) {
    const a = Number(m.cotisations[y]?.amount);
    if (Number.isFinite(a) && a > 0) return a;
  }
  return undefined;
};

const csvCell = (v: unknown): string => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

interface Props {
  allUsers: any[];
  rolesList: Role[];
  memberTypes: { letter: string; label: string }[];
  villes: string[];
  showArchived: boolean;
  currentUserUid?: string;
  currentUserName?: string;
  canEditStatus: boolean;
  /** Peut modifier les tarifs (config_manage). */
  canManageConfig?: boolean;
  onEdit: (member: any) => void;
  onToggleSuspense: (member: any) => void;
  onArchive: (member: any) => void;
  onRestore: (member: any) => void;
  onDelete: (member: any) => void;
  /** Applique localement une modification (la liste est rafraîchie par polling). */
  onPatched: (uid: string, patch: Record<string, any>) => void;
}

export function MembersAdminList({
  allUsers,
  rolesList,
  memberTypes,
  villes,
  showArchived,
  currentUserUid,
  currentUserName,
  canEditStatus,
  canManageConfig = false,
  onEdit,
  onToggleSuspense,
  onArchive,
  onRestore,
  onDelete,
  onPatched,
}: Props) {
  const currentYear = new Date().getFullYear();
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [year, setYear] = useState(String(currentYear));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<
    'list' | 'history' | 'reports' | 'reconcile' | 'duplicates' | 'journal' | 'tarifs' | 'templates'
  >('list');
  const [notes, setNotes] = useState<Map<string, MemberNote>>(new Map());
  const [noteTarget, setNoteTarget] = useState<any | null>(null);
  const [emailTargets, setEmailTargets] = useState<any[] | null>(null);
  const [paymentInfo, setPaymentInfo] = useState<PaymentInfo>({});
  useEffect(() => {
    api
      .memberNotes()
      .then((r) => setNotes(new Map(r.items.map((n) => [n.uid, n]))))
      .catch(() => setNotes(new Map()));
    void loadPaymentInfo().then(setPaymentInfo);
  }, []);
  const todayIso = new Date().toISOString().slice(0, 10);
  const noteDue = (uid: string) => {
    const n = notes.get(uid);
    return !!n?.remindAt && n.remindAt <= todayIso;
  };
  const [payTargets, setPayTargets] = useState<any[] | null>(null);
  const [editTarget, setEditTarget] = useState<any | null>(null);
  const [tarifs, setTarifs] = useState<CotisationTarifs>({});
  useEffect(() => {
    void loadCotisationTarifs().then(setTarifs);
  }, []);
  /** Montant suggéré : tarif de la catégorie, sinon dernier montant connu. */
  const suggestedFor = (m: any) => tarifFor(tarifs, m.category) ?? lastKnownAmount(m);
  const [importOpen, setImportOpen] = useState(false);
  const [membersImportOpen, setMembersImportOpen] = useState(false);
  const [reminders, setReminders] = useState<
    Map<string, { lastSentAt: string; count: number; auto: boolean }>
  >(new Map());

  const loadReminders = () =>
    api
      .memberReminders(Number(year))
      .then((r) => setReminders(new Map(r.items.map((it) => [it.uid, it]))))
      .catch(() => setReminders(new Map()));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void loadReminders(), [year]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* stockage indisponible : on ignore */
    }
  }, [prefs]);

  // La sélection ne survit pas au changement de vue (actifs / archivés).
  useEffect(() => setSelected(new Set()), [showArchived]);

  const setPref = <K extends keyof Prefs>(key: K, value: Prefs[K]) =>
    setPrefs((p) => ({ ...p, [key]: value }));

  const isTrialExempt = (m: any) =>
    TRIAL_EXEMPT_ROLES.includes(m.role) || rolesList.some((r) => r.id === m.role && r.isAllAccess);

  const trialOf = (m: any): { state: TrialState; leftMs?: number } => {
    if (!m.trialStartedAt || isTrialExempt(m)) return { state: 'none' };
    const days = Number(m.trialDays) || 0;
    if (days > 0) {
      if (isCotisationUpToDate(m.cotisations)) return { state: 'none' };
    } else if (Object.values(m.cotisations ?? {}).some((c: any) => !!c?.paid)) {
      return { state: 'none' };
    }
    const first = dateToMs(m.trialFirstUsedAt);
    if (!Number.isFinite(first)) return { state: 'pre-use' };
    const left = first + (days > 0 ? days : 1) * DAY_MS - Date.now();
    return left > 0 ? { state: 'in-trial', leftMs: left } : { state: 'expired' };
  };

  // Délai de grâce (1er janvier – 31 mars) : à jour de l'année précédente,
  // l'adhérent garde l'accès et n'est pas relancé pour l'année en cours.
  const inGrace = (m: any) => year === String(currentYear) && isCotisationInGrace(m.cotisations);
  const canRemind = (m: any) => m.status === 'active' && !isPaid(m, year) && !inGrace(m);

  // Adhérents (hors comptes techniques), vue actifs ou archivés.
  const members = useMemo(
    () =>
      allUsers.filter(
        (m) =>
          !NON_MEMBER_ROLES.includes(m.role) &&
          (showArchived ? m.status === 'archived' : m.status !== 'archived')
      ),
    [allUsers, showArchived]
  );
  const technicalAccounts = allUsers.filter(
    (m) => NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived'
  );

  // ---------------- Résumé chiffré ----------------
  const stats = useMemo(() => {
    const active = allUsers.filter(
      (m) => !NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived'
    );
    let paid = 0;
    let collected = 0;
    let expected = 0;
    let dons = 0;
    let inTrial = 0;
    let expired = 0;
    for (const m of active) {
      const entry = m.cotisations?.[year];
      if (m.status === 'active') expected += tarifFor(tarifs, m.category) ?? 0;
      if (entry?.paid) {
        paid++;
        const a = Number(entry.amount);
        if (Number.isFinite(a)) collected += a;
      }
      const d = Number(entry?.don);
      if (Number.isFinite(d)) dons += d;
      const t = trialOf(m).state;
      if (t === 'pre-use' || t === 'in-trial') inTrial++;
      if (t === 'expired') expired++;
    }
    return {
      total: active.length,
      paid,
      unpaid: active.length - paid,
      collected,
      expected,
      dons,
      inTrial,
      expired,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allUsers, year, rolesList, tarifs]);

  // ---------------- Filtres + tri ----------------
  const q = prefs.search.trim().toLowerCase();
  const filtered = members.filter((m) => {
    if (!showArchived && prefs.status !== 'all') {
      if (prefs.status === 'suspended' && m.status !== 'suspended') return false;
      if (prefs.status === 'active' && m.status === 'suspended') return false;
    }
    if (prefs.cotisation === 'paid' && !isPaid(m, year)) return false;
    if (prefs.cotisation === 'unpaid' && isPaid(m, year)) return false;
    if (prefs.cotisation === 'lapsed' && (isPaid(m, year) || !isPaid(m, String(Number(year) - 1))))
      return false;
    if (prefs.category !== 'all' && (m.category || '') !== prefs.category) return false;
    if (prefs.city !== 'all' && (m.city || '') !== prefs.city) return false;
    if (prefs.trial !== 'all' && trialOf(m).state !== prefs.trial) return false;
    if (q) {
      const hay = [
        m.displayName,
        m.firstName,
        m.lastName,
        m.email,
        m.matricule,
        m.licenseNumber,
        m.mobile,
        m.phone,
        m.city,
        m.category,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const byName = (a: any, b: any) =>
    (a.displayName || '').localeCompare(b.displayName || '', 'fr', { sensitivity: 'base' });
  filtered.sort((a, b) => {
    let cmp = 0;
    if (prefs.sort.key === 'name') cmp = byName(a, b);
    else if (prefs.sort.key === 'category')
      cmp =
        (a.category || '').localeCompare(b.category || '', 'fr') ||
        (a.city || '').localeCompare(b.city || '', 'fr');
    else cmp = Number(isPaid(a, year)) - Number(isPaid(b, year));
    if (cmp === 0) cmp = byName(a, b);
    return prefs.sort.dir === 'asc' ? cmp : -cmp;
  });

  const filtersActive =
    prefs.search !== '' ||
    prefs.status !== 'all' ||
    prefs.cotisation !== 'all' ||
    prefs.category !== 'all' ||
    prefs.city !== 'all' ||
    prefs.trial !== 'all';

  // Sélection : limitée aux lignes visibles.
  const visibleSelected = filtered.filter((m) => selected.has(m.uid));
  const allVisibleSelected = filtered.length > 0 && visibleSelected.length === filtered.length;
  const toggleOne = (uid: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  const toggleAllVisible = () =>
    setSelected(allVisibleSelected ? new Set() : new Set(filtered.map((m) => m.uid)));

  // ---------------- Actions ----------------
  const markPaid = (targets: any[]) => {
    const todo = targets.filter((m) => !isPaid(m, year));
    if (todo.length === 0) {
      alert(`Cotisation ${year} déjà payée.`);
      return;
    }
    setPayTargets(todo);
  };

  /** Enregistre le paiement, puis envoie le reçu si demandé. */
  const applyPayment = async (
    todo: any[],
    p: PaymentInput | (Omit<PaymentInput, 'sendReceipt'> & { sendReceipt?: boolean })
  ) => {
    setBusy('pay');
    let errors = 0;
    let receiptsSent = 0;
    let receiptsFailed = 0;
    for (const m of todo) {
      const cotisations = {
        ...(m.cotisations || {}),
        [year]: buildPaidEntry(m.cotisations?.[year], p),
      };
      try {
        // La réponse porte le n° de reçu attribué par le serveur.
        const { item } = await api.update('users', m.uid, { cotisations });
        onPatched(m.uid, { cotisations: item?.cotisations || cotisations });
      } catch (err) {
        console.error('markPaid', m.uid, err);
        errors++;
        continue;
      }
      if (p.sendReceipt) {
        try {
          const r = await api.sendCotisationReceipt(m.uid, Number(year));
          if (r.emailSent) receiptsSent++;
          else receiptsFailed++;
        } catch {
          receiptsFailed++;
        }
      }
    }
    setBusy(null);
    setSelected(new Set());
    const msgs = [];
    if (errors) msgs.push(`${errors} mise(s) à jour en échec. Réessayez ou passez par « Éditer ».`);
    if (receiptsFailed)
      msgs.push(
        `${receiptsFailed} reçu(s) non envoyé(s) par e-mail (adresse invalide ou serveur mail).`
      );
    if (p.sendReceipt && receiptsSent && !msgs.length)
      msgs.push(`Paiement enregistré, reçu envoyé (${receiptsSent}).`);
    if (msgs.length) alert(msgs.join('\n'));
  };

  const applyImport = async (rows: ImportRow[]) => {
    setBusy('pay');
    let ok = 0;
    let errors = 0;
    for (const r of rows) {
      const m = r.member;
      const cotisations = {
        ...(m.cotisations || {}),
        [year]: buildPaidEntry(m.cotisations?.[year], {
          amount: r.amount ?? tarifFor(tarifs, m.category),
          paidAt: r.paidAt || new Date().toISOString(),
          method: r.method,
          reference: r.reference,
          receivedBy: '',
        }),
      };
      try {
        // La réponse porte le n° de reçu attribué par le serveur.
        const { item } = await api.update('users', m.uid, { cotisations });
        onPatched(m.uid, { cotisations: item?.cotisations || cotisations });
        ok++;
      } catch (err) {
        console.error('import', m.uid, err);
        errors++;
      }
    }
    setBusy(null);
    setImportOpen(false);
    alert(`${ok} paiement(s) enregistré(s).${errors ? `\n${errors} en échec.` : ''}`);
  };

  const sendReceipt = async (m: any) => {
    if (!window.confirm(`Envoyer le reçu de cotisation ${year} à ${m.displayName} (${m.email}) ?`))
      return;
    try {
      const r = await api.sendCotisationReceipt(m.uid, Number(year));
      alert(
        r.emailSent
          ? 'Reçu envoyé par e-mail.'
          : "L'e-mail n'a pas pu être envoyé (adresse ou serveur mail)."
      );
    } catch (err: any) {
      alert(`Erreur : ${err?.message || 'envoi impossible'}.`);
    }
  };

  /** Correction d'un paiement déjà enregistré (le n° de reçu est conservé). */
  const applyCorrection = async (m: any, p: PaymentInput) => {
    setBusy('pay');
    const prev = m.cotisations?.[year] || {};
    const cotisations = {
      ...(m.cotisations || {}),
      [year]: { ...buildPaidEntry(prev, p), receiptNo: prev.receiptNo },
    };
    try {
      const { item } = await api.update('users', m.uid, { cotisations });
      onPatched(m.uid, { cotisations: item?.cotisations || cotisations });
      if (p.sendReceipt) {
        const r = await api.sendCotisationReceipt(m.uid, Number(year));
        if (!r.emailSent) alert("Correction enregistrée, mais le reçu n'a pas pu être envoyé.");
      }
    } catch (err: any) {
      alert(`Erreur : ${err?.message || 'correction impossible'}.`);
    } finally {
      setBusy(null);
    }
  };

  /** Annule un paiement saisi par erreur (le don éventuel est conservé). */
  const cancelPayment = async (m: any) => {
    const e = m.cotisations?.[year];
    if (
      !window.confirm(
        `Annuler le paiement de la cotisation ${year} de ${m.displayName}${
          e?.receiptNo ? ` (reçu ${e.receiptNo})` : ''
        } ?\n\nLa cotisation repassera « non payée ». L'opération est tracée dans le journal.`
      )
    )
      return;
    setBusy('pay');
    const entry: Record<string, any> = { paid: false };
    if (e?.don !== undefined) entry.don = e.don;
    const cotisations = { ...(m.cotisations || {}), [year]: entry };
    try {
      const { item } = await api.update('users', m.uid, { cotisations });
      onPatched(m.uid, { cotisations: item?.cotisations || cotisations });
    } catch (err: any) {
      alert(`Erreur : ${err?.message || 'annulation impossible'}.`);
    } finally {
      setBusy(null);
    }
  };

  const sendReminder = async (targets: any[]) => {
    const todo = targets.filter(canRemind);
    if (todo.length === 0) {
      alert(
        `Aucun adhérent à relancer dans la sélection (cotisation ${year} payée, compte inactif ou délai de grâce jusqu'au 31 mars).`
      );
      return;
    }
    const who = todo.length === 1 ? todo[0].displayName : `${todo.length} adhérents`;
    if (
      !window.confirm(
        `Envoyer un rappel de cotisation ${year} à ${who} ?\n\n` +
          `Chacun reçoit un e-mail (avec les contacts des trésoriers et le RIB) et une notification dans son espace.`
      )
    )
      return;
    setBusy('remind');
    let sent = 0;
    let failed = 0;
    try {
      for (let i = 0; i < todo.length; i += 100) {
        const r = await api.sendCotisationReminder(
          todo.slice(i, i + 100).map((m) => m.uid),
          Number(year)
        );
        sent += r.sent;
        failed += r.failed;
      }
      alert(
        `Rappel envoyé : ${sent} e-mail(s).` +
          (failed
            ? `\n${failed} e-mail(s) en échec (adresse invalide ou serveur mail) — la notification in-app a bien été créée.`
            : '')
      );
      setSelected(new Set());
      loadReminders();
    } catch (err: any) {
      console.error('sendReminder', err);
      alert(`Erreur lors de l'envoi des rappels${err?.message ? ` : ${err.message}` : ''}.`);
    } finally {
      setBusy(null);
    }
  };

  const bulkStatus = async (targets: any[], status: 'suspended' | 'active' | 'archived') => {
    const todo = targets.filter((m) => m.uid !== currentUserUid && m.status !== status);
    if (todo.length === 0) return;
    const verb =
      status === 'archived' ? 'Archiver' : status === 'suspended' ? 'Suspendre' : 'Réactiver';
    const extra =
      status === 'archived'
        ? "\n\nIls perdront l'accès mais leurs données sont conservées (restauration possible depuis « Archivés »)."
        : '';
    if (!window.confirm(`${verb} ${todo.length} adhérent(s) ?${extra}`)) return;
    setBusy('status');
    let errors = 0;
    for (const m of todo) {
      const patch: Record<string, any> = { status };
      if (status === 'archived') patch.archivedAt = new Date().toISOString();
      try {
        await updateDoc(doc(db, 'users', m.uid), patch);
        onPatched(m.uid, patch);
      } catch (err) {
        console.error('bulkStatus', m.uid, err);
        errors++;
      }
    }
    setBusy(null);
    setSelected(new Set());
    if (errors) alert(`${errors} mise(s) à jour en échec.`);
  };

  const exportCsv = () => {
    const header = [
      'Nom',
      'Prénom',
      'Nom affiché',
      'Email',
      'Téléphone',
      'Catégorie',
      'Ville',
      'Matricule',
      'Statut',
      `Cotisation ${year}`,
      'Montant (DT)',
      'Date paiement',
      'Don (DT)',
      'Essai 24h',
    ];
    const trialLabel: Record<TrialState, string> = {
      none: '',
      'pre-use': 'Pas encore connecté',
      'in-trial': 'En cours',
      expired: 'Expiré',
    };
    const rows = filtered.map((m) => {
      const e = m.cotisations?.[year] || {};
      return [
        m.lastName,
        m.firstName,
        m.displayName,
        m.email,
        m.mobile || m.phone,
        m.category,
        m.city,
        m.licenseNumber || m.matricule,
        m.status === 'archived' ? 'Archivé' : m.status === 'suspended' ? 'Suspendu' : 'Actif',
        e.paid ? 'Payée' : 'Non payée',
        e.amount ?? '',
        e.paid ? formatDate(e.paidAt) : '',
        e.don ?? '',
        trialLabel[trialOf(m).state],
      ];
    });
    // BOM + « ; » : s'ouvre directement dans Excel (version française).
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `adherents-aaj-${year}${showArchived ? '-archives' : ''}-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // ---------------- Rendu ----------------
  const yearOptions = [currentYear - 1, currentYear, currentYear + 1].map(String);
  const selectCls =
    'flex-none pl-2.5 pr-7 py-2 border border-aaj-border rounded text-[10px] font-black uppercase tracking-widest bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal';
  const toolBtn =
    'px-3 py-2 rounded border text-[10px] font-black uppercase tracking-widest transition-colors flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50';
  const linkBtn = 'text-[10px] font-black uppercase tracking-widest hover:underline px-2 py-1';

  const TrialBadge = ({ m }: { m: any }) => {
    const t = trialOf(m);
    if (t.state === 'none') return null;
    const days = Number(m.trialDays) || 0;
    const name = days > 0 ? `Essai ${days} j` : 'Essai 24h';
    let label = `${name} · pas encore connecté`;
    let cls = 'bg-blue-50 text-aaj-royal border-blue-100';
    if (t.state === 'in-trial' && t.leftMs !== undefined) {
      const h = Math.floor(t.leftMs / 3_600_000);
      const min = Math.floor((t.leftMs % 3_600_000) / 60_000);
      label =
        h >= 24
          ? `${name} · reste ${Math.floor(h / 24)} j`
          : `${name} · reste ${h}h${String(min).padStart(2, '0')}`;
    } else if (t.state === 'expired') {
      label = `${name} expiré`;
      cls = 'bg-red-50 text-red-600 border-red-100';
    }
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[9px] font-black uppercase tracking-widest ${cls}`}
      >
        <Clock size={10} /> {label}
      </span>
    );
  };

  const StatusBadge = ({ m }: { m: any }) =>
    m.status === 'archived' ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[9px] font-black uppercase tracking-widest border border-slate-200">
        <Trash2 size={9} /> Archivé
      </span>
    ) : m.status === 'suspended' ? (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 text-red-700 text-[9px] font-black uppercase tracking-widest border border-red-100">
        <XCircle size={9} /> Suspendu
      </span>
    ) : null;

  const cellLink =
    'inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-widest hover:underline disabled:opacity-50';

  const CotisationCell = ({ m }: { m: any }) => {
    const e = m.cotisations?.[year];
    if (e?.paid) {
      const amount = Number(e.amount);
      return (
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-50 text-green-700 text-[9px] font-black uppercase tracking-widest border border-green-100">
            <CheckCircle2 size={9} /> Payée {year}
          </span>
          <p className="text-[10px] font-bold text-aaj-gray">
            {Number.isFinite(amount) && amount > 0 ? formatTnd(amount) : 'Montant non saisi'}
            {e.paidAt ? ` · ${formatDate(e.paidAt)}` : ''}
            {e.method ? ` · ${PAYMENT_METHODS[e.method] || e.method}` : ''}
          </p>
          {(e.reference || e.receiptNo || e.receivedBy) && (
            <p className="text-[10px] font-bold text-aaj-gray/80">
              {[
                e.reference && `Réf. ${e.reference}`,
                e.receivedBy && `par ${e.receivedBy}`,
                e.receiptNo && `Reçu ${e.receiptNo}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
            <button
              type="button"
              onClick={() =>
                downloadCotisationReceipt(m, year).catch((err) =>
                  alert(err?.message || 'Reçu indisponible.')
                )
              }
              className={`${cellLink} text-green-700`}
              title={`Télécharger le reçu ${year} (PDF)`}
            >
              <Download size={10} /> Reçu
            </button>
            {m.status !== 'archived' && (
              <>
                <button
                  type="button"
                  onClick={() => sendReceipt(m)}
                  className={`${cellLink} text-green-700`}
                  title={`Envoyer le reçu ${year} par e-mail`}
                >
                  <Mail size={10} /> Envoyer
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => setEditTarget(m)}
                  className={`${cellLink} text-aaj-royal`}
                  title="Corriger le montant, la date, le mode ou la référence"
                >
                  <Pencil size={10} /> Modifier
                </button>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => cancelPayment(m)}
                  className={`${cellLink} text-red-600`}
                  title="Annuler ce paiement (saisi par erreur)"
                >
                  <Undo2 size={10} /> Annuler
                </button>
              </>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[9px] font-black uppercase tracking-widest border border-amber-100">
          <XCircle size={9} /> Non payée {year}
        </span>
        {inGrace(m) && (
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-aaj-royal text-[9px] font-black uppercase tracking-widest border border-blue-100"
            title={`À jour ${Number(year) - 1} : accès conservé et pas de relance jusqu'au 31 mars`}
          >
            <Clock size={9} /> Délai de grâce
          </span>
        )}
        {m.status !== 'archived' && (
          <button
            type="button"
            disabled={!!busy}
            onClick={() => markPaid([m])}
            className="px-2 py-0.5 rounded border border-green-600 text-green-700 text-[9px] font-black uppercase tracking-widest hover:bg-green-600 hover:text-white transition-colors disabled:opacity-50"
            title={`Marquer la cotisation ${year} comme payée`}
          >
            Marquer payée
          </button>
        )}
        {reminders.get(m.uid) && (
          <p className="w-full text-[10px] font-bold text-aaj-gray">
            Relancé le {formatDate(reminders.get(m.uid)!.lastSentAt)}
            {reminders.get(m.uid)!.auto ? ' (rappel auto)' : ''}
            {reminders.get(m.uid)!.count > 1 ? ` · ${reminders.get(m.uid)!.count} relances` : ''}
          </p>
        )}
      </div>
    );
  };

  const NoteLine = ({ uid }: { uid: string }) => {
    const n = notes.get(uid);
    if (!n) return null;
    const due = noteDue(uid);
    return (
      <p
        className={`mt-0.5 text-[10px] font-bold normal-case tracking-normal line-clamp-2 ${
          due ? 'text-red-600' : 'text-aaj-royal'
        }`}
        title={n.note}
      >
        <StickyNote size={10} className="inline -mt-0.5 mr-1" />
        {due && `Rappel ${new Date(n.remindAt!).toLocaleDateString('fr-FR')} · `}
        {!due && n.remindAt && `${new Date(n.remindAt).toLocaleDateString('fr-FR')} · `}
        {n.note}
      </p>
    );
  };

  const RowActions = ({ m }: { m: any }) => (
    <div className="flex flex-wrap items-center justify-end gap-x-1">
      <button onClick={() => onEdit(m)} className={`${linkBtn} text-aaj-royal`}>
        Éditer
      </button>
      {m.status === 'archived' ? (
        <>
          <button onClick={() => onRestore(m)} className={`${linkBtn} text-green-600`}>
            Restaurer
          </button>
          <button
            onClick={() => onDelete(m)}
            className={`${linkBtn} text-red-600 inline-flex items-center gap-1`}
            title="Supprimer définitivement — irréversible"
          >
            <Trash2 size={11} /> Supprimer
          </button>
        </>
      ) : (
        <>
          <button
            onClick={() => setNoteTarget(m)}
            className={`${linkBtn} ${notes.has(m.uid) ? 'text-aaj-royal' : 'text-aaj-gray'} inline-flex items-center gap-1`}
            title={
              notes.has(m.uid) ? 'Voir / modifier la note interne' : 'Ajouter une note interne'
            }
          >
            <StickyNote size={11} /> Note
          </button>
          {canRemind(m) && whatsappUrl(m, year, suggestedFor(m), paymentInfo) && (
            <a
              href={whatsappUrl(m, year, suggestedFor(m), paymentInfo)!}
              target="_blank"
              rel="noopener noreferrer"
              className={`${linkBtn} text-green-700 inline-flex items-center gap-1`}
              title="Relancer par WhatsApp (message pré-rempli)"
            >
              <MessageCircle size={11} /> WhatsApp
            </a>
          )}
          {canRemind(m) && (
            <button
              onClick={() => sendReminder([m])}
              disabled={!!busy}
              className={`${linkBtn} text-amber-700 disabled:opacity-50`}
              title={`Envoyer un rappel de cotisation ${year} par e-mail`}
            >
              Relancer
            </button>
          )}
          {canEditStatus && (
            <button
              onClick={() => onToggleSuspense(m)}
              className={`${linkBtn} ${m.status === 'suspended' ? 'text-green-600' : 'text-red-500'}`}
            >
              {m.status === 'suspended' ? 'Reprendre' : 'Suspendre'}
            </button>
          )}
          <button
            onClick={() => onArchive(m)}
            className={`${linkBtn} text-slate-600`}
            title="Archiver — conserve toutes les données"
          >
            Archiver
          </button>
        </>
      )}
    </div>
  );

  const Avatar = ({ m }: { m: any }) => (
    <div className="w-9 h-9 rounded bg-slate-100 flex items-center justify-center text-aaj-gray flex-shrink-0 overflow-hidden">
      {m.photoBase64 ? (
        <img src={m.photoBase64} alt={m.displayName} className="w-full h-full object-cover" />
      ) : (
        <UserCircle size={18} />
      )}
    </div>
  );

  const StatCard = ({
    label,
    value,
    sub,
    onClick,
    active,
    tone = 'text-aaj-dark',
  }: {
    label: string;
    value: string | number;
    sub?: string;
    onClick?: () => void;
    active?: boolean;
    tone?: string;
  }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`text-left border rounded p-3 sm:p-4 bg-white transition-colors ${
        active ? 'border-aaj-royal ring-2 ring-aaj-royal/20' : 'border-aaj-border'
      } ${onClick ? 'hover:border-aaj-royal cursor-pointer' : 'cursor-default'}`}
    >
      <span className="block text-[9px] font-black uppercase tracking-widest text-aaj-gray">
        {label}
      </span>
      <span className={`block text-xl sm:text-2xl font-black tracking-tight ${tone}`}>{value}</span>
      {sub && <span className="block text-[10px] font-bold text-aaj-gray mt-0.5">{sub}</span>}
    </button>
  );

  const duplicateGroups = findDuplicateGroups(
    allUsers.filter((m) => !NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived')
  );
  const membersByUid = new Map(allUsers.map((m) => [m.uid, m]));
  const pct = stats.total ? Math.round((stats.paid / stats.total) * 100) : 0;
  const unpaidVisible = filtered.filter(canRemind);

  return (
    <div className="space-y-6">
      {/* Résumé chiffré (adhérents non archivés) — clic = filtre */}
      {!showArchived && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <StatCard
            label="Adhérents"
            value={stats.total}
            sub="hors archivés"
            active={!filtersActive}
            onClick={() => setPrefs((p) => ({ ...DEFAULT_PREFS, sort: p.sort }))}
          />
          <StatCard
            label={`Payé ${year}`}
            value={stats.paid}
            sub={`${pct} % des adhérents`}
            tone="text-green-700"
            active={prefs.cotisation === 'paid'}
            onClick={() => setPref('cotisation', prefs.cotisation === 'paid' ? 'all' : 'paid')}
          />
          <StatCard
            label={`Non payé ${year}`}
            value={stats.unpaid}
            tone="text-amber-700"
            active={prefs.cotisation === 'unpaid'}
            onClick={() => setPref('cotisation', prefs.cotisation === 'unpaid' ? 'all' : 'unpaid')}
          />
          <StatCard
            label={`Encaissé ${year}`}
            value={formatTnd(stats.collected)}
            sub={
              [
                stats.expected > 0 && `sur ${formatTnd(stats.expected)} attendus`,
                stats.dons > 0 && `+ ${formatTnd(stats.dons)} de dons`,
              ]
                .filter(Boolean)
                .join(' · ') || 'cotisations saisies'
            }
          />
          <StatCard
            label="Essais 24h"
            value={`${stats.inTrial} / ${stats.expired}`}
            sub="en attente / expirés"
            tone={stats.expired ? 'text-red-600' : 'text-aaj-dark'}
            active={prefs.trial === 'expired'}
            onClick={() => setPref('trial', prefs.trial === 'expired' ? 'all' : 'expired')}
          />
        </div>
      )}

      {!showArchived && (
        <DeclarationsPanel
          membersByUid={membersByUid}
          defaultReceivedBy={currentUserName}
          onApproved={(uid, user) => onPatched(uid, { cotisations: user?.cotisations })}
        />
      )}

      {!showArchived &&
        (() => {
          const due = members.filter((m) => noteDue(m.uid));
          if (!due.length) return null;
          return (
            <div className="border border-red-200 bg-red-50/60 rounded px-4 py-3 flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black uppercase tracking-widest text-red-700 mr-2 inline-flex items-center gap-1">
                <StickyNote size={12} /> Rappels de notes ({due.length})
              </span>
              {due.map((m) => (
                <button
                  key={m.uid}
                  onClick={() => setNoteTarget(m)}
                  className="px-2 py-1 rounded border border-red-200 bg-white text-[10px] font-black uppercase tracking-widest text-red-700 hover:border-red-400"
                  title={notes.get(m.uid)?.note}
                >
                  {m.displayName}
                </button>
              ))}
            </div>
          );
        })()}

      {/* Vues */}
      <div className="flex flex-wrap gap-1 border-b border-aaj-border">
        {(
          [
            ['list', 'Liste'],
            ['history', 'Historique annuel'],
            ['reports', 'Rapports'],
            ['reconcile', 'Rapprochement bancaire'],
            ['duplicates', `Doublons (${duplicateGroups.length})`],
            ['journal', 'Journal'],
            ['tarifs', 'Tarifs'],
            ['templates', 'Modèles e-mails'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            className={`px-4 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 -mb-px transition-colors ${
              view === k
                ? 'border-aaj-royal text-aaj-royal'
                : 'border-transparent text-aaj-gray hover:text-aaj-dark'
            } ${k === 'duplicates' && duplicateGroups.length > 0 && view !== k ? 'text-amber-700' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'history' && (
        <div className="space-y-6">
          <AccountingExport members={allUsers.filter((m) => !NON_MEMBER_ROLES.includes(m.role))} />
          <YearHistory
            members={allUsers.filter(
              (m) => !NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived'
            )}
            onShowLapsed={(y) => {
              setYear(y);
              setPrefs((p) => ({ ...DEFAULT_PREFS, sort: p.sort, cotisation: 'lapsed' }));
              setView('list');
            }}
          />
        </div>
      )}
      {view === 'reports' && (
        <ReportsPanel
          members={allUsers.filter(
            (m) => !NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived'
          )}
          tarifs={tarifs}
          year={year}
          canArchive
          onArchived={(uids) => uids.forEach((uid) => onPatched(uid, { status: 'archived' }))}
        />
      )}
      {view === 'reports' && (
        <div className="mt-6 border border-aaj-border rounded p-4">
          <OnlinePaymentsList title="Paiements en ligne (ClicToPay)" />
        </div>
      )}
      {view === 'reconcile' && (
        <ReconcilePanel
          members={allUsers.filter(
            (m) => !NON_MEMBER_ROLES.includes(m.role) && m.status !== 'archived'
          )}
          year={year}
          tarifs={tarifs}
          onDeclarationApproved={(uid, user) => onPatched(uid, { cotisations: user?.cotisations })}
          onApplyMembers={async (rows) => {
            for (const r of rows) {
              const cotisations = {
                ...(r.member.cotisations || {}),
                [year]: buildPaidEntry(r.member.cotisations?.[year], {
                  amount: r.amount,
                  paidAt: r.paidAt,
                  method: 'virement',
                  reference: r.reference,
                  receivedBy: currentUserName || '',
                }),
              };
              const { item } = await api.update('users', r.member.uid, { cotisations });
              onPatched(r.member.uid, { cotisations: item?.cotisations || cotisations });
            }
          }}
        />
      )}
      {view === 'templates' && <TemplatesPanel canEdit={canManageConfig} />}
      {view === 'tarifs' && (
        <TarifsPanel
          key={JSON.stringify(tarifs)}
          tarifs={tarifs}
          categories={memberTypes.map((t) => t.label)}
          canEdit={canManageConfig}
          onSaved={setTarifs}
        />
      )}
      {view === 'duplicates' && <DuplicatesPanel groups={duplicateGroups} onEdit={onEdit} />}
      {view === 'journal' && <AuditJournal membersByUid={membersByUid} />}

      {view === 'list' && (
        <>
          {/* Recherche, filtres et actions — une seule ligne sur grand écran */}
          <div className="border border-aaj-border rounded p-2.5 bg-slate-50/50 flex flex-wrap xl:flex-nowrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-aaj-gray pointer-events-none"
              />
              <input
                type="text"
                value={prefs.search}
                onChange={(e) => setPref('search', e.target.value)}
                placeholder="Nom, email, matricule, tél…"
                className="w-full pl-9 pr-8 py-2 border border-aaj-border rounded text-xs font-bold tracking-wide bg-white focus:outline-none focus:ring-2 focus:ring-aaj-royal/30 focus:border-aaj-royal placeholder:text-aaj-gray/70"
              />
              {prefs.search && (
                <button
                  onClick={() => setPref('search', '')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-aaj-gray hover:text-aaj-dark"
                  title="Effacer la recherche"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className={`${selectCls} w-[90px]`}
              title="Année de cotisation affichée"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              value={prefs.cotisation}
              onChange={(e) => setPref('cotisation', e.target.value as Prefs['cotisation'])}
              className={`${selectCls} w-[140px]`}
              title="Filtrer par cotisation"
            >
              <option value="all">Cotisation</option>
              <option value="paid">Payée {year}</option>
              <option value="unpaid">Non payée {year}</option>
              <option value="lapsed">
                Payée {Number(year) - 1}, pas {year}
              </option>
            </select>
            <select
              value={prefs.status}
              onChange={(e) => setPref('status', e.target.value as Prefs['status'])}
              className={`${selectCls} w-[110px]`}
              disabled={showArchived}
              title="Filtrer par statut du compte"
            >
              <option value="all">Statut</option>
              <option value="active">Actifs</option>
              <option value="suspended">Suspendus</option>
            </select>
            <select
              value={prefs.trial}
              onChange={(e) => setPref('trial', e.target.value as TrialFilter)}
              className={`${selectCls} w-[125px]`}
              title="Filtrer par essai 24h"
            >
              <option value="all">Essai 24h</option>
              <option value="pre-use">Pas encore connecté</option>
              <option value="in-trial">Essai en cours</option>
              <option value="expired">Essai expiré</option>
              <option value="none">Sans essai</option>
            </select>
            <select
              value={prefs.category}
              onChange={(e) => setPref('category', e.target.value)}
              className={`${selectCls} w-[140px]`}
              title="Filtrer par catégorie"
            >
              <option value="all">Catégorie</option>
              {memberTypes.map((t) => (
                <option key={t.letter} value={t.label}>
                  {t.label}
                </option>
              ))}
            </select>
            {/* Ville : seulement si des fiches en renseignent une. */}
            {(prefs.city !== 'all' || members.some((m) => m.city)) && (
              <select
                value={prefs.city}
                onChange={(e) => setPref('city', e.target.value)}
                className={`${selectCls} w-[120px]`}
                title="Filtrer par ville"
              >
                <option value="all">Ville</option>
                {villes.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            )}
            {filtersActive && (
              <button
                onClick={() => setPrefs((p) => ({ ...DEFAULT_PREFS, sort: p.sort }))}
                className="p-2 rounded text-aaj-royal hover:bg-blue-50"
                title="Réinitialiser les filtres"
                aria-label="Réinitialiser les filtres"
              >
                <X size={14} />
              </button>
            )}
            <div className="flex items-center gap-2 ml-auto">
              {!showArchived && unpaidVisible.length > 0 && (
                <button
                  onClick={() => sendReminder(unpaidVisible)}
                  disabled={!!busy}
                  className={`${toolBtn} border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100`}
                  title={`Rappel e-mail aux adhérents affichés dont la cotisation ${year} n'est pas payée`}
                >
                  {busy === 'remind' ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Bell size={12} />
                  )}
                  Relancer ({unpaidVisible.length})
                </button>
              )}
              {!showArchived && filtered.length > 0 && (
                <button
                  onClick={() =>
                    setEmailTargets(visibleSelected.length > 0 ? visibleSelected : filtered)
                  }
                  className={`${toolBtn} border-aaj-border bg-white text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal`}
                  title="Écrire un e-mail à la sélection, sinon à la liste filtrée"
                >
                  <Mail size={12} /> E-mail (
                  {visibleSelected.length > 0 ? visibleSelected.length : filtered.length})
                </button>
              )}
              {!showArchived && (
                <button
                  onClick={() => setImportOpen(true)}
                  className={`${toolBtn} border-aaj-border bg-white text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal`}
                  title={`Importer des paiements ${year} depuis un fichier Excel ou CSV`}
                >
                  <Upload size={12} /> Importer paiements
                </button>
              )}
              {!showArchived && (
                <button
                  onClick={() => setMembersImportOpen(true)}
                  className={`${toolBtn} border-aaj-border bg-white text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal`}
                  title="Créer des comptes membres en lot depuis des fichiers Excel ou CSV, avec comparaison aux membres du site"
                >
                  <UserPlus size={12} /> Importer des membres
                </button>
              )}
              <button
                onClick={exportCsv}
                disabled={filtered.length === 0}
                className={`${toolBtn} border-aaj-border bg-white text-aaj-dark hover:border-aaj-royal hover:text-aaj-royal`}
                title="Exporter la liste affichée (filtres appliqués) — s'ouvre dans Excel"
              >
                <Download size={12} /> Excel ({filtered.length})
              </button>
            </div>
          </div>

          {/* Compteur + barre d'actions groupées */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <span className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
              {filtered.length} / {members.length}{' '}
              {showArchived ? 'membre(s) archivé(s)' : 'membre(s)'}
            </span>
            <label className="md:hidden flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-aaj-gray">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
                className="w-4 h-4 accent-aaj-royal"
              />
              Tout sélectionner
            </label>
          </div>
          {visibleSelected.length > 0 && (
            <div className="sticky top-20 z-10 flex flex-wrap items-center gap-2 border border-aaj-royal/30 bg-blue-50 rounded px-3 py-2.5 shadow-sm">
              <span className="text-[10px] font-black uppercase tracking-widest text-aaj-royal mr-2">
                {visibleSelected.length} sélectionné(s)
              </span>
              {busy && <Loader2 size={14} className="animate-spin text-aaj-royal" />}
              {!showArchived && (
                <>
                  <button
                    disabled={!!busy}
                    onClick={() => markPaid(visibleSelected)}
                    className="px-3 py-1.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50"
                  >
                    Marquer payée {year}
                  </button>
                  <button
                    disabled={!!busy}
                    onClick={() => sendReminder(visibleSelected)}
                    className="px-3 py-1.5 rounded bg-amber-500 text-white text-[10px] font-black uppercase tracking-widest hover:bg-amber-600 disabled:opacity-50"
                  >
                    Relancer
                  </button>
                  {canEditStatus && (
                    <>
                      <button
                        disabled={!!busy}
                        onClick={() => bulkStatus(visibleSelected, 'suspended')}
                        className="px-3 py-1.5 rounded border border-red-300 bg-white text-red-600 text-[10px] font-black uppercase tracking-widest hover:bg-red-50 disabled:opacity-50"
                      >
                        Suspendre
                      </button>
                      <button
                        disabled={!!busy}
                        onClick={() => bulkStatus(visibleSelected, 'active')}
                        className="px-3 py-1.5 rounded border border-green-300 bg-white text-green-700 text-[10px] font-black uppercase tracking-widest hover:bg-green-50 disabled:opacity-50"
                      >
                        Réactiver
                      </button>
                    </>
                  )}
                  <button
                    disabled={!!busy}
                    onClick={() => bulkStatus(visibleSelected, 'archived')}
                    className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700 text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 disabled:opacity-50"
                  >
                    Archiver
                  </button>
                </>
              )}
              {showArchived && (
                <button
                  disabled={!!busy}
                  onClick={() => bulkStatus(visibleSelected, 'active')}
                  className="px-3 py-1.5 rounded bg-green-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-green-700 disabled:opacity-50"
                >
                  Restaurer
                </button>
              )}
              <button
                onClick={() => setSelected(new Set())}
                className="ml-auto text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark flex items-center gap-1"
              >
                <X size={12} /> Annuler
              </button>
            </div>
          )}

          {/* Mobile : cartes */}
          <div className="md:hidden space-y-3">
            {filtered.length === 0 && (
              <p className="p-8 text-center text-[11px] font-black uppercase tracking-widest text-aaj-gray border border-aaj-border rounded">
                Aucun membre ne correspond aux filtres.
              </p>
            )}
            {filtered.map((m) => (
              <div
                key={m.uid}
                className={`border rounded p-3 space-y-3 ${
                  selected.has(m.uid)
                    ? 'border-aaj-royal bg-blue-50/40'
                    : 'border-aaj-border bg-white'
                } ${m.status === 'archived' ? 'opacity-80' : ''}`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(m.uid)}
                    onChange={() => toggleOne(m.uid)}
                    className="w-4 h-4 mt-2.5 accent-aaj-royal flex-shrink-0"
                    aria-label={`Sélectionner ${m.displayName}`}
                  />
                  <Avatar m={m} />
                  <button
                    type="button"
                    onClick={() => onEdit(m)}
                    className="min-w-0 text-left flex-1"
                  >
                    <p className="text-sm font-black uppercase tracking-tight break-words">
                      {m.displayName}
                    </p>
                    <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest break-all">
                      {m.email}
                    </p>
                    <NoteLine uid={m.uid} />
                    {(m.mobile || m.phone) && (
                      <p className="text-[11px] font-bold text-aaj-dark">{m.mobile || m.phone}</p>
                    )}
                    <p className="text-[10px] font-bold text-aaj-gray">
                      {[m.category, m.city].filter(Boolean).join(' · ')}
                    </p>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge m={m} />
                  <TrialBadge m={m} />
                </div>
                <CotisationCell m={m} />
                <div className="border-t border-aaj-border pt-2">
                  <RowActions m={m} />
                </div>
              </div>
            ))}
          </div>

          {/* Bureau : tableau */}
          <div className="hidden md:block border border-aaj-border rounded overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[900px]">
              <thead className="bg-slate-50 border-b border-aaj-border">
                <tr>
                  <th className="p-4 w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                      className="w-4 h-4 accent-aaj-royal"
                      aria-label="Tout sélectionner"
                    />
                  </th>
                  {(
                    [
                      { key: 'name', label: 'Architecte' },
                      { key: null, label: 'Téléphone' },
                      { key: 'category', label: 'Catégorie · Ville' },
                      { key: 'cotisation', label: 'Cotisation' },
                    ] as const
                  ).map(({ key, label }) => {
                    if (!key)
                      return (
                        <th
                          key={label}
                          className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray"
                        >
                          {label}
                        </th>
                      );
                    const active = prefs.sort.key === key;
                    const Icon = !active
                      ? ArrowUpDown
                      : prefs.sort.dir === 'asc'
                        ? ArrowUp
                        : ArrowDown;
                    return (
                      <th
                        key={key}
                        className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setPref(
                              'sort',
                              prefs.sort.key === key
                                ? { key, dir: prefs.sort.dir === 'asc' ? 'desc' : 'asc' }
                                : { key, dir: 'asc' }
                            )
                          }
                          className={`flex items-center gap-1.5 hover:text-aaj-royal transition-colors ${active ? 'text-aaj-royal' : ''}`}
                          aria-label={`Trier par ${label}`}
                        >
                          <span>{label}</span>
                          <Icon size={12} className={active ? 'opacity-100' : 'opacity-40'} />
                        </button>
                      </th>
                    );
                  })}
                  <th className="p-4 text-[10px] font-black uppercase tracking-widest text-aaj-gray text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-aaj-border">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="p-10 text-center text-[11px] font-black uppercase tracking-widest text-aaj-gray"
                    >
                      Aucun membre ne correspond aux filtres.
                    </td>
                  </tr>
                ) : (
                  filtered.map((m) => (
                    <tr
                      key={m.uid}
                      onClick={() => onEdit(m)}
                      className={`transition-colors cursor-pointer ${
                        selected.has(m.uid)
                          ? 'bg-blue-50/50'
                          : m.status === 'archived'
                            ? 'bg-slate-50/30 opacity-70 hover:opacity-100 hover:bg-slate-100/50'
                            : 'hover:bg-slate-50/50'
                      }`}
                    >
                      <td className="p-4" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selected.has(m.uid)}
                          onChange={() => toggleOne(m.uid)}
                          className="w-4 h-4 accent-aaj-royal"
                          aria-label={`Sélectionner ${m.displayName}`}
                        />
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <Avatar m={m} />
                          <div className="min-w-0">
                            <p className="text-sm font-black uppercase tracking-tight">
                              {m.displayName}
                            </p>
                            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest">
                              {m.email}
                            </p>
                            <NoteLine uid={m.uid} />
                            <div className="flex flex-wrap gap-1.5 mt-1 empty:hidden">
                              <StatusBadge m={m} />
                              <TrialBadge m={m} />
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-4 text-xs font-bold text-aaj-dark whitespace-nowrap">
                        {m.mobile || m.phone || <span className="text-aaj-gray/60">—</span>}
                      </td>
                      <td className="p-4">
                        <p className="text-[11px] font-bold text-aaj-dark">{m.category || '—'}</p>
                        {m.city && <p className="text-[10px] font-bold text-aaj-gray">{m.city}</p>}
                      </td>
                      <td className="p-4" onClick={(e) => e.stopPropagation()}>
                        <CotisationCell m={m} />
                      </td>
                      <td className="p-4" onClick={(e) => e.stopPropagation()}>
                        <RowActions m={m} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {!showArchived && technicalAccounts.length > 0 && (
            <div className="border border-aaj-border rounded p-4 bg-slate-50/50 space-y-3">
              <p className="text-[10px] font-black uppercase tracking-widest text-aaj-gray">
                Comptes techniques — non adhérents, sans cotisation ({technicalAccounts.length})
              </p>
              <ul className="divide-y divide-aaj-border">
                {technicalAccounts.map((acc) => (
                  <li key={acc.uid} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-black uppercase tracking-tight truncate">
                        {acc.displayName}
                      </p>
                      <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-widest truncate">
                        {acc.email} ·{' '}
                        {acc.role === 'super-admin' ? 'Super admin' : "Agent d'administration"}
                      </p>
                    </div>
                    <button
                      onClick={() => onEdit(acc)}
                      className="text-[10px] font-black text-aaj-royal uppercase tracking-widest hover:underline px-3 flex-shrink-0"
                    >
                      Éditer
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {payTargets && (
        <PaymentModal
          title={
            payTargets.length === 1
              ? `Cotisation ${year} — ${payTargets[0].displayName}`
              : `Cotisation ${year} — ${payTargets.length} adhérents`
          }
          suggestedAmount={
            payTargets.length === 1
              ? suggestedFor(payTargets[0])
              : new Set(payTargets.map((m) => tarifFor(tarifs, m.category))).size === 1
                ? tarifFor(tarifs, payTargets[0].category)
                : undefined
          }
          defaultReceivedBy={currentUserName}
          onCancel={() => setPayTargets(null)}
          onConfirm={(p) => {
            const todo = payTargets;
            setPayTargets(null);
            void applyPayment(todo, p);
          }}
        />
      )}
      {editTarget && (
        <PaymentModal
          title={`Corriger la cotisation ${year} — ${editTarget.displayName}`}
          initial={editTarget.cotisations?.[year]}
          defaultReceivedBy={currentUserName}
          onCancel={() => setEditTarget(null)}
          onConfirm={(p) => {
            const m = editTarget;
            setEditTarget(null);
            void applyCorrection(m, p);
          }}
        />
      )}
      {noteTarget && (
        <NoteModal
          member={noteTarget}
          note={notes.get(noteTarget.uid)}
          onCancel={() => setNoteTarget(null)}
          onSaved={(n) => {
            setNotes((prev) => {
              const next = new Map(prev);
              if (n) next.set(noteTarget.uid, n);
              else next.delete(noteTarget.uid);
              return next;
            });
            setNoteTarget(null);
          }}
        />
      )}
      {emailTargets && (
        <GroupEmailModal
          recipients={emailTargets}
          onCancel={() => setEmailTargets(null)}
          onSent={(q) => {
            setEmailTargets(null);
            alert(`${q} e-mail(s) en cours d'envoi.`);
          }}
        />
      )}
      {importOpen && (
        <ImportModal
          members={allUsers.filter((m) => !NON_MEMBER_ROLES.includes(m.role))}
          year={year}
          onCancel={() => setImportOpen(false)}
          onApply={applyImport}
        />
      )}
      {membersImportOpen && (
        <MembersImportModal
          members={allUsers.filter((m) => !NON_MEMBER_ROLES.includes(m.role))}
          memberTypes={memberTypes}
          year={year}
          onCancel={() => setMembersImportOpen(false)}
          onCreated={() => undefined}
        />
      )}
    </div>
  );
}
