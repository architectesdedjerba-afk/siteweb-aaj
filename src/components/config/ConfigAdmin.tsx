/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Onglet « Configuration » (admin) : test d'envoi d'email, connexion par
// carte, notifications, villes, catégories d'actualités, types de membres,
// catégories d'appels, types et couleurs des commissions. Extrait de
// MemberSpace.tsx ; la page parente garde les listes (utilisées par
// d'autres onglets) et leur chargement.

import { useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { CheckCircle2, Loader2, Pencil, Plus, Save, Send, Trash2 } from 'lucide-react';
import { api as apiClient } from '../../lib/api';
import {
  DEFAULT_COMMISSION_COLORS,
  DEFAULT_COMMISSION_TYPES,
  DEFAULT_MEMBER_TYPES,
  DEFAULT_NEWS_CATEGORIES,
  DEFAULT_VILLES,
  saveCommissionColors,
  saveCommissionTypes,
  saveMemberTypes,
  saveNewsCategories,
  saveVilles,
  colorForTown,
  newsCategoryStyle,
  type MemberType,
} from '../../lib/memberConfig';
import { CardLoginSettings } from '../cardLogin/CardLoginSettings';
import { AccessCampaignPanel } from './AccessCampaignPanel';
import { ClicToPaySettings } from '../payments/ClicToPaySettings';
import { SmsSettings } from './SmsSettings';
import { NotificationSettingsPanel } from '../NotificationSettingsPanel';
import { CallCategoriesSettings } from '../calls/CallCategoriesSettings';
import { ModulesSettings } from './ModulesSettings';

interface ConfigAdminProps {
  villesList: string[];
  setVillesList: Dispatch<SetStateAction<string[]>>;
  newsCategoriesList: string[];
  setNewsCategoriesList: Dispatch<SetStateAction<string[]>>;
  memberTypesList: MemberType[];
  setMemberTypesList: Dispatch<SetStateAction<MemberType[]>>;
  commissionTypesList: string[];
  setCommissionTypesList: Dispatch<SetStateAction<string[]>>;
  commissionColors: Record<string, string>;
  setCommissionColors: Dispatch<SetStateAction<Record<string, string>>>;
  can: (key: string) => boolean;
  isSuperAdmin: boolean;
  userEmail: string | null | undefined;
}

export const ConfigAdmin = ({
  villesList,
  setVillesList,
  newsCategoriesList,
  setNewsCategoriesList,
  memberTypesList,
  setMemberTypesList,
  commissionTypesList,
  setCommissionTypesList,
  commissionColors,
  setCommissionColors,
  can,
  isSuperAdmin,
  userEmail,
}: ConfigAdminProps) => {
  const [mailTest, setMailTest] = useState<{
    to: string;
    sending: boolean;
    result: null | {
      ok: boolean;
      tcpOk: boolean | null;
      elapsedMs: number;
      smtp: {
        host: string;
        port: number;
        encryption: string;
        from_email: string;
        from_name: string;
        has_password: boolean;
      };
      log: string[];
    };
    error: string | null;
  }>({ to: '', sending: false, result: null, error: null });
  const [newNewsCategoryInput, setNewNewsCategoryInput] = useState('');
  const [colorDrafts, setColorDrafts] = useState<Record<string, string>>({});
  const [newCommissionTypeInput, setNewCommissionTypeInput] = useState('');
  const [configSaving, setConfigSaving] = useState(false);
  const [newVilleInput, setNewVilleInput] = useState('');
  const [newTypeInput, setNewTypeInput] = useState({ letter: '', label: '' });
  const [editingTypeLetter, setEditingTypeLetter] = useState<string | null>(null);
  const [editTypeInput, setEditTypeInput] = useState({ letter: '', label: '' });
  const [configMessage, setConfigMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const handleAddNewsCategory = async (raw: string) => {
    const cat = raw.trim();
    if (!cat) return;
    if (newsCategoriesList.some((c) => c.toLowerCase() === cat.toLowerCase())) {
      setConfigMessage({ type: 'error', text: 'Cette catégorie existe déjà.' });
      return;
    }
    const next = [...newsCategoriesList, cat];
    setConfigSaving(true);
    try {
      await saveNewsCategories(next);
      setNewsCategoriesList(next);
      setNewNewsCategoryInput('');
      setConfigMessage({ type: 'success', text: `Catégorie "${cat}" ajoutée.` });
    } catch (err) {
      console.error('Error saving news category:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, "Erreur lors de l'enregistrement de la catégorie."),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleRemoveNewsCategory = async (cat: string) => {
    if (!window.confirm(`Supprimer la catégorie "${cat}" ?`)) return;
    const next = newsCategoriesList.filter((c) => c !== cat);
    setConfigSaving(true);
    try {
      await saveNewsCategories(next);
      setNewsCategoriesList(next);
      setConfigMessage({ type: 'success', text: `Catégorie "${cat}" supprimée.` });
    } catch (err) {
      console.error('Error removing news category:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la suppression.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleResetNewsCategories = async () => {
    if (!window.confirm('Réinitialiser la liste des catégories aux valeurs par défaut ?')) return;
    setConfigSaving(true);
    try {
      await saveNewsCategories(DEFAULT_NEWS_CATEGORIES);
      setNewsCategoriesList([...DEFAULT_NEWS_CATEGORIES]);
      setConfigMessage({ type: 'success', text: 'Catégories réinitialisées.' });
    } catch (err) {
      console.error('Error resetting news categories:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la réinitialisation.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleAddCommissionType = async (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    if (commissionTypesList.some((x) => x.toLowerCase() === t.toLowerCase())) {
      setConfigMessage({ type: 'error', text: 'Ce type de commission existe déjà.' });
      return;
    }
    const next = [...commissionTypesList, t];
    setConfigSaving(true);
    try {
      await saveCommissionTypes(next);
      setCommissionTypesList(next);
      setNewCommissionTypeInput('');
      setConfigMessage({ type: 'success', text: `Type "${t}" ajouté.` });
    } catch (err) {
      console.error('Error saving commission type:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, "Erreur lors de l'enregistrement du type."),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleRemoveCommissionType = async (t: string) => {
    if (!window.confirm(`Supprimer le type de commission "${t}" ?`)) return;
    const next = commissionTypesList.filter((x) => x !== t);
    setConfigSaving(true);
    try {
      await saveCommissionTypes(next);
      setCommissionTypesList(next);
      setConfigMessage({ type: 'success', text: `Type "${t}" supprimé.` });
    } catch (err) {
      console.error('Error removing commission type:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la suppression.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleResetCommissionTypes = async () => {
    if (!window.confirm('Réinitialiser les types de commissions aux valeurs par défaut ?')) return;
    setConfigSaving(true);
    try {
      await saveCommissionTypes(DEFAULT_COMMISSION_TYPES);
      setCommissionTypesList([...DEFAULT_COMMISSION_TYPES]);
      setConfigMessage({ type: 'success', text: 'Types de commissions réinitialisés.' });
    } catch (err) {
      console.error('Error resetting commission types:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la réinitialisation.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const describeFirestoreError = (err: unknown, fallback: string): string => {
    const anyErr = err as { code?: string; message?: string } | null;
    if (anyErr?.code === 'permission-denied') {
      return 'Permissions insuffisantes : déployez les règles Firestore (`firebase deploy --only firestore:rules`).';
    }
    if (anyErr?.message) return `${fallback} — ${anyErr.message}`;
    return fallback;
  };

  const handleAddVille = async (raw: string) => {
    const ville = raw.trim();
    if (!ville) return;
    if (villesList.some((v) => v.toLowerCase() === ville.toLowerCase())) {
      setConfigMessage({ type: 'error', text: 'Cette ville existe déjà.' });
      return;
    }
    const next = [...villesList, ville].sort((a, b) => a.localeCompare(b, 'fr'));
    setConfigSaving(true);
    try {
      await saveVilles(next);
      setVillesList(next);
      setNewVilleInput('');
      setConfigMessage({ type: 'success', text: `Ville "${ville}" ajoutée.` });
    } catch (err) {
      console.error('Error saving ville:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, "Erreur lors de l'enregistrement de la ville."),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleRemoveVille = async (ville: string) => {
    if (!window.confirm(`Supprimer la ville "${ville}" de la liste ?`)) return;
    const next = villesList.filter((v) => v !== ville);
    setConfigSaving(true);
    try {
      await saveVilles(next);
      setVillesList(next);
      setConfigMessage({ type: 'success', text: `Ville "${ville}" supprimée.` });
    } catch (err) {
      console.error('Error removing ville:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la suppression.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleResetVilles = async () => {
    if (
      !window.confirm('Réinitialiser la liste des villes avec toutes les délégations tunisiennes ?')
    )
      return;
    setConfigSaving(true);
    try {
      await saveVilles(DEFAULT_VILLES);
      setVillesList(DEFAULT_VILLES);
      setConfigMessage({ type: 'success', text: 'Liste des villes réinitialisée.' });
    } catch (err) {
      console.error('Error resetting villes:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la réinitialisation.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleAddMemberType = async () => {
    const letter = newTypeInput.letter.trim().toUpperCase().slice(0, 1);
    const label = newTypeInput.label.trim();
    if (!letter || !label) {
      setConfigMessage({ type: 'error', text: 'La lettre et le libellé sont requis.' });
      return;
    }
    if (memberTypesList.some((t) => t.letter === letter)) {
      setConfigMessage({ type: 'error', text: `La lettre "${letter}" est déjà utilisée.` });
      return;
    }
    const next = [...memberTypesList, { letter, label }];
    setConfigSaving(true);
    try {
      await saveMemberTypes(next);
      setMemberTypesList(next);
      setNewTypeInput({ letter: '', label: '' });
      setConfigMessage({ type: 'success', text: `Type "${label}" (${letter}) ajouté.` });
    } catch (err) {
      console.error('Error saving member type:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, "Erreur lors de l'enregistrement du type."),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const startEditMemberType = (t: MemberType) => {
    setEditingTypeLetter(t.letter);
    setEditTypeInput({ letter: t.letter, label: t.label });
    setConfigMessage(null);
  };

  const cancelEditMemberType = () => {
    setEditingTypeLetter(null);
    setEditTypeInput({ letter: '', label: '' });
  };

  const handleUpdateMemberType = async () => {
    if (!editingTypeLetter) return;
    const newLetter = editTypeInput.letter.trim().toUpperCase().slice(0, 1);
    const newLabel = editTypeInput.label.trim();
    if (!newLetter || !newLabel) {
      setConfigMessage({ type: 'error', text: 'La lettre et le libellé sont requis.' });
      return;
    }
    if (newLetter !== editingTypeLetter && memberTypesList.some((t) => t.letter === newLetter)) {
      setConfigMessage({ type: 'error', text: `La lettre "${newLetter}" est déjà utilisée.` });
      return;
    }
    const next = memberTypesList.map((t) =>
      t.letter === editingTypeLetter ? { letter: newLetter, label: newLabel } : t
    );
    setConfigSaving(true);
    try {
      await saveMemberTypes(next);
      setMemberTypesList(next);
      setEditingTypeLetter(null);
      setEditTypeInput({ letter: '', label: '' });
      setConfigMessage({
        type: 'success',
        text: `Type "${newLabel}" (${newLetter}) mis à jour.`,
      });
    } catch (err) {
      console.error('Error updating member type:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la mise à jour du type.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleRemoveMemberType = async (letter: string) => {
    const t = memberTypesList.find((x) => x.letter === letter);
    if (!t) return;
    if (!window.confirm(`Supprimer le type "${t.label}" (${letter}) ?`)) return;
    const next = memberTypesList.filter((x) => x.letter !== letter);
    setConfigSaving(true);
    try {
      await saveMemberTypes(next);
      setMemberTypesList(next);
      setConfigMessage({ type: 'success', text: `Type "${t.label}" supprimé.` });
    } catch (err) {
      console.error('Error removing member type:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la suppression.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleResetMemberTypes = async () => {
    if (!window.confirm('Réinitialiser les types de membres par défaut ?')) return;
    setConfigSaving(true);
    try {
      await saveMemberTypes(DEFAULT_MEMBER_TYPES);
      setMemberTypesList(DEFAULT_MEMBER_TYPES);
      setConfigMessage({ type: 'success', text: 'Types de membres réinitialisés.' });
    } catch (err) {
      console.error('Error resetting member types:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la réinitialisation.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleSaveCommissionColors = async () => {
    setConfigSaving(true);
    try {
      // Merge drafts on top of the live colours map.
      const merged: Record<string, string> = { ...commissionColors };
      for (const [town, hex] of Object.entries(colorDrafts)) {
        if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) merged[town] = hex;
      }
      await saveCommissionColors(merged);
      setCommissionColors(merged);
      setColorDrafts({});
      setConfigMessage({
        type: 'success',
        text: 'Couleurs des commissions enregistrées.',
      });
    } catch (err) {
      console.error('Error saving commission colors:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de l’enregistrement des couleurs.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };

  const handleResetCommissionColors = async () => {
    if (!window.confirm('Réinitialiser les couleurs des commissions par défaut ?')) return;
    setConfigSaving(true);
    try {
      await saveCommissionColors({ ...DEFAULT_COMMISSION_COLORS });
      setCommissionColors({ ...DEFAULT_COMMISSION_COLORS });
      setColorDrafts({});
      setConfigMessage({
        type: 'success',
        text: 'Couleurs des commissions réinitialisées.',
      });
    } catch (err) {
      console.error('Error resetting commission colors:', err);
      setConfigMessage({
        type: 'error',
        text: describeFirestoreError(err, 'Erreur lors de la réinitialisation.'),
      });
    } finally {
      setConfigSaving(false);
    }
  };


  const handleTestMail = async () => {
    if (!can('config_manage')) return;
    setMailTest((s) => ({ ...s, sending: true, result: null, error: null }));
    try {
      const target = mailTest.to.trim() || userEmail || '';
      const result = await apiClient.testMail(target || undefined);
      setMailTest({
        to: result.to,
        sending: false,
        result: {
          ok: result.ok,
          tcpOk: result.tcpOk,
          elapsedMs: result.elapsedMs,
          smtp: result.smtp,
          log: result.log,
        },
        error: null,
      });
    } catch (err: any) {
      setMailTest((s) => ({
        ...s,
        sending: false,
        error: err?.message || String(err),
        result: null,
      }));
    }
  };

  return (
    <>
      <div>
        <span className="text-[10px] uppercase tracking-[3px] text-aaj-royal font-black mb-2 block">
          Super Admin
        </span>
        <h2 className="text-2xl font-black uppercase tracking-tighter">Paramètres</h2>
        <p className="text-[11px] text-aaj-gray font-bold uppercase tracking-wider mt-2">
          Configurer les listes utilisées lors de l&apos;ajout des adhérents
        </p>
      </div>

      {configMessage && (
        <div
          className={`p-4 rounded border text-[11px] font-bold uppercase tracking-widest ${
            configMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {configMessage.text}
        </div>
      )}

      <ModulesSettings />

      {isSuperAdmin && <CardLoginSettings />}
      {isSuperAdmin && <AccessCampaignPanel />}
      {isSuperAdmin && <ClicToPaySettings />}
      {isSuperAdmin && <SmsSettings />}

      {/* SMTP diagnostic */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border">
          <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
            Diagnostic SMTP
          </h3>
          <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
            Tester l&apos;envoi d&apos;email (adhésion, mot de passe oublié, compte
            créé)
          </p>
        </div>
        <div className="p-5 space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="email"
              value={mailTest.to}
              onChange={(e) =>
                setMailTest((s) => ({ ...s, to: e.target.value }))
              }
              placeholder={userEmail || 'destinataire@exemple.com'}
              className="flex-1 bg-white border border-aaj-border rounded px-4 py-2 text-xs font-medium focus:outline-none focus:border-aaj-royal"
            />
            <button
              type="button"
              onClick={handleTestMail}
              disabled={mailTest.sending}
              className="bg-aaj-dark text-white px-6 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {mailTest.sending ? (
                <Loader2 className="animate-spin" size={12} />
              ) : (
                <Send size={12} />
              )}
              Envoyer un email de test
            </button>
          </div>

          {mailTest.error && (
            <div className="p-3 rounded border bg-red-50 border-red-200 text-red-700 text-[11px] font-bold uppercase tracking-widest">
              {mailTest.error}
            </div>
          )}

          {mailTest.result && (
            <div
              className={`p-3 rounded border text-[11px] ${
                mailTest.result.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <div className="font-black uppercase tracking-widest mb-2">
                {mailTest.result.ok
                  ? `Email envoyé en ${mailTest.result.elapsedMs} ms`
                  : `Échec d'envoi après ${mailTest.result.elapsedMs} ms`}
              </div>
              <div className="font-mono text-[10px] leading-relaxed">
                host : {mailTest.result.smtp.host}:
                {mailTest.result.smtp.port} ({mailTest.result.smtp.encryption ||
                  'plain'})
                <br />
                from : {mailTest.result.smtp.from_email} (
                {mailTest.result.smtp.from_name})
                <br />
                password :{' '}
                {mailTest.result.smtp.has_password ? 'configuré' : 'VIDE ⚠'}
                <br />
                tcp :{' '}
                {mailTest.result.tcpOk === null
                  ? 'non testé'
                  : mailTest.result.tcpOk
                    ? 'port ouvert ✓'
                    : 'port injoignable ✗'}
              </div>
              {mailTest.result.log.length > 0 && (
                <pre className="mt-2 p-2 bg-white/60 rounded border border-slate-200 text-[10px] overflow-x-auto whitespace-pre-wrap break-all">
                  {mailTest.result.log.join('\n')}
                </pre>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Mails de notifications */}
      <NotificationSettingsPanel />

      {/* Member Types */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
              Types de membres
            </h3>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
              Lettre utilisée dans le matricule AAJ + libellé
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetMemberTypes}
            disabled={configSaving}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
          >
            Réinitialiser
          </button>
        </div>
        <div className="divide-y divide-aaj-border">
          {memberTypesList.map((t) =>
            editingTypeLetter === t.letter ? (
              <div
                key={t.letter}
                className="px-5 py-3 bg-slate-50 grid grid-cols-1 md:grid-cols-[80px_1fr_auto_auto] gap-3 items-center"
              >
                <input
                  type="text"
                  value={editTypeInput.letter}
                  onChange={(e) =>
                    setEditTypeInput({
                      ...editTypeInput,
                      letter: e.target.value.toUpperCase().slice(0, 1),
                    })
                  }
                  placeholder="Lettre"
                  maxLength={1}
                  className="bg-white border border-aaj-border rounded px-3 py-2 text-xs font-black uppercase text-center tracking-widest"
                />
                <input
                  type="text"
                  value={editTypeInput.label}
                  onChange={(e) =>
                    setEditTypeInput({ ...editTypeInput, label: e.target.value })
                  }
                  placeholder="Libellé"
                  className="bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
                />
                <button
                  type="button"
                  onClick={handleUpdateMemberType}
                  disabled={configSaving}
                  className="bg-aaj-dark text-white px-4 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
                >
                  <CheckCircle2 size={12} /> Enregistrer
                </button>
                <button
                  type="button"
                  onClick={cancelEditMemberType}
                  disabled={configSaving}
                  className="border border-aaj-border text-aaj-gray px-4 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-white transition-all"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <div
                key={t.letter}
                className="flex items-center justify-between px-5 py-3"
              >
                <div className="flex items-center gap-4">
                  <span className="w-10 h-10 rounded bg-aaj-dark text-white flex items-center justify-center font-black">
                    {t.letter}
                  </span>
                  <span className="text-xs font-bold text-aaj-dark">{t.label}</span>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => startEditMemberType(t)}
                    disabled={configSaving}
                    className="text-aaj-gray hover:text-aaj-royal transition-colors"
                    title="Modifier"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveMemberType(t.letter)}
                    disabled={configSaving}
                    className="text-red-500 hover:text-red-700 transition-colors"
                    title="Supprimer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            )
          )}
          {memberTypesList.length === 0 && (
            <div className="px-5 py-4 text-[11px] text-aaj-gray italic">
              Aucun type configuré.
            </div>
          )}
        </div>
        <div className="p-5 bg-slate-50 border-t border-aaj-border grid grid-cols-1 md:grid-cols-[80px_1fr_auto] gap-3">
          <input
            type="text"
            value={newTypeInput.letter}
            onChange={(e) =>
              setNewTypeInput({
                ...newTypeInput,
                letter: e.target.value.toUpperCase().slice(0, 1),
              })
            }
            placeholder="Lettre"
            maxLength={1}
            className="bg-white border border-aaj-border rounded px-3 py-2 text-xs font-black uppercase text-center tracking-widest"
          />
          <input
            type="text"
            value={newTypeInput.label}
            onChange={(e) =>
              setNewTypeInput({ ...newTypeInput, label: e.target.value })
            }
            placeholder="Libellé du type (ex: Architecte)"
            className="bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={handleAddMemberType}
            disabled={configSaving}
            className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
          >
            <Plus size={12} /> Ajouter
          </button>
        </div>
      </section>

      {/* Villes / Délégations */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
              Villes / Délégations
            </h3>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
              {villesList.length} délégation{villesList.length > 1 ? 's' : ''}{' '}
              disponible
              {villesList.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetVilles}
            disabled={configSaving}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
          >
            Restaurer liste complète
          </button>
        </div>
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex gap-3">
          <input
            type="text"
            value={newVilleInput}
            onChange={(e) => setNewVilleInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddVille(newVilleInput);
              }
            }}
            placeholder="Ajouter une ville / délégation"
            className="flex-1 bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={() => handleAddVille(newVilleInput)}
            disabled={configSaving}
            className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
          >
            <Plus size={12} /> Ajouter
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto custom-scrollbar divide-y divide-aaj-border">
          {villesList.map((v) => (
            <div key={v} className="flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-bold text-aaj-dark">{v}</span>
              <button
                type="button"
                onClick={() => handleRemoveVille(v)}
                disabled={configSaving}
                className="text-red-500 hover:text-red-700 transition-colors"
                title="Supprimer"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          {villesList.length === 0 && (
            <div className="px-5 py-4 text-[11px] text-aaj-gray italic">
              Aucune ville configurée.
            </div>
          )}
        </div>
      </section>

      {/* Catégories d'annonces */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
              Catégories d&apos;annonces
            </h3>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
              {newsCategoriesList.length} catégorie
              {newsCategoriesList.length > 1 ? 's' : ''} disponible
              {newsCategoriesList.length > 1 ? 's' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetNewsCategories}
            disabled={configSaving}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
          >
            Réinitialiser
          </button>
        </div>
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex gap-3">
          <input
            type="text"
            value={newNewsCategoryInput}
            onChange={(e) => setNewNewsCategoryInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddNewsCategory(newNewsCategoryInput);
              }
            }}
            placeholder="Ajouter une catégorie (ex: Important)"
            className="flex-1 bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={() => handleAddNewsCategory(newNewsCategoryInput)}
            disabled={configSaving}
            className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
          >
            <Plus size={12} /> Ajouter
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto custom-scrollbar divide-y divide-aaj-border">
          {newsCategoriesList.map((cat) => {
            const style = newsCategoryStyle(cat);
            return (
              <div
                key={cat}
                className="flex items-center justify-between px-5 py-2.5"
              >
                <span
                  className="inline-flex items-center text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full"
                  style={{ backgroundColor: style.bg, color: style.text }}
                >
                  {cat}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveNewsCategory(cat)}
                  disabled={configSaving}
                  className="text-red-500 hover:text-red-700 transition-colors"
                  title="Supprimer"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            );
          })}
          {newsCategoriesList.length === 0 && (
            <div className="px-5 py-4 text-[11px] text-aaj-gray italic">
              Aucune catégorie configurée.
            </div>
          )}
        </div>
      </section>

      <CallCategoriesSettings />

      {/* Types de commissions */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
              Types de commissions
            </h3>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
              {commissionTypesList.length} type
              {commissionTypesList.length > 1 ? 's' : ''} disponible
              {commissionTypesList.length > 1 ? 's' : ''} pour les avis de commissions
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetCommissionTypes}
            disabled={configSaving}
            className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
          >
            Réinitialiser
          </button>
        </div>
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex gap-3">
          <input
            type="text"
            value={newCommissionTypeInput}
            onChange={(e) => setNewCommissionTypeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCommissionType(newCommissionTypeInput);
              }
            }}
            placeholder="Ajouter un type (ex: Ordinaire)"
            className="flex-1 bg-white border border-aaj-border rounded px-3 py-2 text-xs font-bold"
          />
          <button
            type="button"
            onClick={() => handleAddCommissionType(newCommissionTypeInput)}
            disabled={configSaving}
            className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all flex items-center justify-center gap-2"
          >
            <Plus size={12} /> Ajouter
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto custom-scrollbar divide-y divide-aaj-border">
          {commissionTypesList.map((t) => (
            <div key={t} className="flex items-center justify-between px-5 py-2.5">
              <span className="text-xs font-bold text-aaj-dark">{t}</span>
              <button
                type="button"
                onClick={() => handleRemoveCommissionType(t)}
                disabled={configSaving}
                className="text-red-500 hover:text-red-700 transition-colors"
                title="Supprimer"
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          {commissionTypesList.length === 0 && (
            <div className="px-5 py-4 text-[11px] text-aaj-gray italic">
              Aucun type configuré.
            </div>
          )}
        </div>
      </section>

      {/* Couleurs des commissions */}
      <section className="border border-aaj-border rounded overflow-hidden">
        <div className="p-5 bg-slate-50 border-b border-aaj-border flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-black uppercase tracking-widest text-aaj-dark">
              Couleurs des commissions
            </h3>
            <p className="text-[10px] text-aaj-gray font-bold uppercase tracking-wider mt-1">
              Couleur affichée sur le calendrier et les cartes de commune
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetCommissionColors}
              disabled={configSaving}
              className="text-[10px] font-black uppercase tracking-widest text-aaj-gray hover:text-aaj-dark border border-aaj-border px-4 py-2 rounded"
            >
              Réinitialiser
            </button>
            <button
              type="button"
              onClick={handleSaveCommissionColors}
              disabled={configSaving || Object.keys(colorDrafts).length === 0}
              className="bg-aaj-dark text-white px-5 py-2 rounded text-[10px] font-black uppercase tracking-widest hover:bg-aaj-royal transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <Save size={12} /> Enregistrer
            </button>
          </div>
        </div>
        <div className="divide-y divide-aaj-border">
          {['Houmt Souk', 'Midoun', 'Ajim'].map((town) => {
            const current =
              colorDrafts[town] ?? colorForTown(town, commissionColors);
            const isDirty = colorDrafts[town] !== undefined;
            return (
              <div
                key={town}
                className="flex items-center justify-between px-5 py-3 gap-4"
              >
                <div className="flex items-center gap-3 flex-1">
                  <span
                    className="w-8 h-8 rounded border border-aaj-border flex-shrink-0"
                    style={{ backgroundColor: current }}
                  />
                  <div>
                    <span className="text-xs font-black uppercase tracking-widest text-aaj-dark block">
                      {town}
                    </span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-aaj-gray">
                      {current}
                      {isDirty && (
                        <span className="ml-2 text-amber-600">· Non enregistré</span>
                      )}
                    </span>
                  </div>
                </div>
                <input
                  type="color"
                  value={current}
                  onChange={(e) =>
                    setColorDrafts((d) => ({ ...d, [town]: e.target.value }))
                  }
                  disabled={configSaving}
                  className="h-9 w-16 cursor-pointer rounded border border-aaj-border bg-white"
                  aria-label={`Couleur pour ${town}`}
                />
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
};
