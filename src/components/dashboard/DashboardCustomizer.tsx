/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Réglage de l'écran d'accueil : widgets affichés, ordre (glisser-déposer
// ou flèches), largeur, et raccourcis du widget « Accès rapides ».
// Sert pour la disposition personnelle (Mon profil) comme pour la
// disposition par défaut fixée par l'administration (Paramètres).

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  GripVertical,
  Loader2,
  RotateCcw,
  Save,
} from 'lucide-react';
import {
  WIDGET_CATALOG,
  WIDGET_SIZE_LABELS,
  normalizeLayout,
  type DashboardLayout,
  type WidgetId,
  type WidgetSize,
} from '../../lib/dashboardLayout';
import type { NavItem } from '../memberspace/memberNav';

const CATALOG_BY_ID = new Map(WIDGET_CATALOG.map((w) => [w.id, w]));

interface DashboardCustomizerProps {
  value: DashboardLayout;
  /** `changedId` : le widget concerné par la modification, s'il y en a un. */
  onChange: (layout: DashboardLayout, changedId?: WidgetId) => void;
  can: (key: string) => boolean;
  quickLinkOptions: NavItem[];
  /** Mode administrateur : tous les widgets sont proposés, quels que soient les droits. */
  showAll?: boolean;
  /** Signale le widget survolé / en focus (pour le mettre en évidence dans l'aperçu). */
  onHighlight?: (id: WidgetId | null) => void;
}

export const DashboardCustomizer = ({
  value,
  onChange,
  can,
  quickLinkOptions,
  showAll = false,
  onHighlight,
}: DashboardCustomizerProps) => {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const isAvailable = (id: string) => {
    if (showAll) return true;
    const def = CATALOG_BY_ID.get(id as any);
    return !!def && (!def.available || def.available(can));
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= value.widgets.length || from === to) return;
    const widgets = [...value.widgets];
    const [w] = widgets.splice(from, 1);
    widgets.splice(to, 0, w);
    onChange({ ...value, widgets }, w.id);
  };

  const patch = (index: number, p: Partial<{ visible: boolean; size: WidgetSize }>) => {
    const widgets = value.widgets.map((w, i) => (i === index ? { ...w, ...p } : w));
    onChange({ ...value, widgets }, value.widgets[index].id);
  };

  const toggleQuickLink = (id: string) => {
    const has = value.quickLinks.includes(id);
    onChange(
      {
        ...value,
        quickLinks: has ? value.quickLinks.filter((x) => x !== id) : [...value.quickLinks, id],
      },
      'quickLinks'
    );
  };

  return (
    <div className="space-y-8">
      <div>
        <h3 className="text-[14px] font-bold text-aaj-dark">Widgets</h3>
        <p className="text-[13px] text-aaj-gray mt-1">
          Cochez les blocs à afficher, glissez-les pour changer l&apos;ordre et choisissez leur
          largeur.
        </p>
        <ul className="mt-4 space-y-2">
          {value.widgets.map((w, index) => {
            const def = CATALOG_BY_ID.get(w.id);
            if (!def || !isAvailable(w.id)) return null;
            const inputId = `widget-visible-${w.id}`;
            return (
              <li
                key={w.id}
                draggable
                onDragStart={(e) => {
                  setDragIndex(index);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverIndex(index);
                }}
                onDragLeave={() => setOverIndex((o) => (o === index ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragIndex !== null) move(dragIndex, index);
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setOverIndex(null);
                }}
                onMouseEnter={() => onHighlight?.(w.id)}
                onMouseLeave={() => onHighlight?.(null)}
                onFocus={() => onHighlight?.(w.id)}
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    onHighlight?.(null);
                  }
                }}
                className={`flex flex-wrap items-center gap-3 p-3 rounded-lg border bg-white transition-colors ${
                  overIndex === index && dragIndex !== index
                    ? 'border-aaj-royal bg-aaj-soft/40'
                    : 'border-aaj-border'
                } ${dragIndex === index ? 'opacity-50' : ''} ${w.visible ? '' : 'bg-slate-50'}`}
              >
                <GripVertical
                  size={18}
                  className="text-aaj-gray-light cursor-grab shrink-0"
                  aria-hidden="true"
                />
                <input
                  id={inputId}
                  type="checkbox"
                  checked={w.visible}
                  onChange={(e) => patch(index, { visible: e.target.checked })}
                  className="w-5 h-5 accent-aaj-royal shrink-0"
                />
                <label htmlFor={inputId} className="flex-1 min-w-[160px] cursor-pointer">
                  <span
                    className={`block text-[14px] font-semibold ${w.visible ? 'text-aaj-dark' : 'text-aaj-gray'}`}
                  >
                    {def.label}
                  </span>
                  <span className="block text-[12px] text-aaj-gray">{def.description}</span>
                </label>
                <div
                  role="radiogroup"
                  aria-label={`Largeur de « ${def.label} »`}
                  className="flex rounded-lg border border-aaj-border overflow-hidden"
                >
                  {def.sizes.map((s) => (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={w.size === s}
                      disabled={!w.visible}
                      onClick={() => patch(index, { size: s })}
                      className={`h-8 px-2.5 text-[12px] font-semibold border-l first:border-l-0 border-aaj-border disabled:opacity-40 ${
                        w.size === s
                          ? 'bg-aaj-dark text-white'
                          : 'bg-white text-aaj-gray hover:text-aaj-dark'
                      }`}
                    >
                      {WIDGET_SIZE_LABELS[s]}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => move(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Monter « ${def.label} »`}
                    className="w-8 h-8 rounded-md border border-aaj-border flex items-center justify-center text-aaj-gray hover:text-aaj-royal disabled:opacity-30"
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, index + 1)}
                    disabled={index === value.widgets.length - 1}
                    aria-label={`Descendre « ${def.label} »`}
                    className="w-8 h-8 rounded-md border border-aaj-border flex items-center justify-center text-aaj-gray hover:text-aaj-royal disabled:opacity-30"
                  >
                    <ArrowDown size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div>
        <h3 className="text-[14px] font-bold text-aaj-dark">Accès rapides</h3>
        <p className="text-[13px] text-aaj-gray mt-1">
          Rubriques proposées dans le widget « Accès rapides ».
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {quickLinkOptions.map((it) => {
            const on = value.quickLinks.includes(it.id);
            return (
              <button
                key={it.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleQuickLink(it.id)}
                className={`h-9 inline-flex items-center gap-2 px-3 rounded-full border text-[13px] font-semibold transition-colors ${
                  on
                    ? 'border-aaj-royal bg-aaj-soft text-aaj-royal'
                    : 'border-aaj-border bg-white text-aaj-gray hover:text-aaj-dark'
                }`}
              >
                {on ? (
                  <Check size={14} aria-hidden="true" />
                ) : (
                  <span className="opacity-70">{it.icon}</span>
                )}
                {it.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/** Largeur de référence à laquelle l'accueil est rendu avant réduction. */
const PREVIEW_DESIGN_WIDTH = 1200;

/**
 * Rend `children` à la largeur d'un écran de bureau puis le réduit pour
 * tenir dans la place disponible. Non interactif (inert). Fait défiler
 * jusqu'au widget mis en évidence.
 */
const ScaledPreview = ({
  children,
  highlightId,
  maxHeightClass,
}: {
  children: ReactNode;
  highlightId: WidgetId | null;
  maxHeightClass: string;
}) => {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const update = () => {
      const s = Math.min(1, outer.clientWidth / PREVIEW_DESIGN_WIDTH);
      setScale(s);
      setHeight(inner.offsetHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer || !highlightId) return;
    const el = outer.querySelector<HTMLElement>(`[data-widget-id="${highlightId}"]`);
    if (!el) return;
    const box = outer.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const margin = 16;
    if (r.top < box.top + margin) {
      outer.scrollTo({ top: outer.scrollTop + r.top - box.top - margin, behavior: 'smooth' });
    } else if (r.bottom > box.bottom - margin) {
      const delta = Math.min(r.bottom - box.bottom + margin, r.top - box.top - margin);
      outer.scrollTo({ top: outer.scrollTop + delta, behavior: 'smooth' });
    }
  }, [highlightId]);

  return (
    <div
      ref={outerRef}
      className={`relative overflow-y-auto overflow-x-hidden rounded-lg bg-aaj-soft/40 ${maxHeightClass}`}
    >
      <div style={{ height }} aria-hidden="true">
        <div
          ref={innerRef}
          inert
          className="pointer-events-none select-none p-6"
          style={{
            width: PREVIEW_DESIGN_WIDTH,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};

/**
 * Panneau complet : éditeur + aperçu en temps réel + boutons Enregistrer /
 * Rétablir. Garde un brouillon local jusqu'à l'enregistrement.
 */
export const DashboardSettingsPanel = ({
  title,
  description,
  initial,
  resetTo,
  resetLabel = 'Rétablir la disposition par défaut',
  onSave,
  onSaved,
  can,
  quickLinkOptions,
  showAll,
  renderPreview,
}: {
  title?: string;
  description?: string;
  initial: DashboardLayout;
  resetTo: DashboardLayout;
  resetLabel?: string;
  onSave: (layout: DashboardLayout) => Promise<void>;
  onSaved?: () => void;
  can: (key: string) => boolean;
  quickLinkOptions: NavItem[];
  showAll?: boolean;
  /** Rendu de l'accueil pour une disposition donnée (aperçu en temps réel). */
  renderPreview?: (layout: DashboardLayout, highlightId: WidgetId | null) => ReactNode;
}) => {
  const [hovered, setHovered] = useState<WidgetId | null>(null);
  const [changed, setChanged] = useState<WidgetId | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  useEffect(() => {
    if (!changed) return;
    const t = setTimeout(() => setChanged(null), 1600);
    return () => clearTimeout(t);
  }, [changed]);
  const [draft, setDraft] = useState<DashboardLayout>(() => normalizeLayout(initial));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<null | { ok: boolean; text: string }>(null);
  const initialKey = JSON.stringify(initial);
  useEffect(() => {
    setDraft(normalizeLayout(initial));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey]);
  const dirty = JSON.stringify(normalizeLayout(initial)) !== JSON.stringify(draft);

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      await onSave(draft);
      setStatus({ ok: true, text: 'Disposition enregistrée.' });
      onSaved?.();
    } catch (err) {
      console.error('Dashboard layout save failed:', err);
      setStatus({ ok: false, text: "L'enregistrement a échoué. Réessayez." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {(title || description) && (
        <div>
          {title && (
            <h2 className="text-xl font-extrabold tracking-tight text-aaj-dark">{title}</h2>
          )}
          {description && <p className="text-[13px] text-aaj-gray mt-1">{description}</p>}
        </div>
      )}
      {(() => {
        const editor = (
          <DashboardCustomizer
            value={draft}
            onChange={(l, id) => {
              setChanged(id ?? null);
              setDraft(l);
              setStatus(null);
            }}
            can={can}
            quickLinkOptions={quickLinkOptions}
            showAll={showAll}
            onHighlight={setHovered}
          />
        );
        if (!renderPreview) return editor;
        const highlightId = changed ?? hovered;
        return (
          <div className="@container">
            <div className="flex flex-col-reverse gap-6 @5xl:grid @5xl:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] @5xl:items-start">
              <div className="min-w-0">{editor}</div>
              <div className="min-w-0 @5xl:sticky @5xl:top-28">
                <div className="rounded-xl border border-aaj-border bg-white p-3">
                  <div className="flex items-center justify-between gap-3 px-1 pb-3">
                    <h3 className="text-[14px] font-bold text-aaj-dark flex items-center gap-2">
                      <span className="relative flex w-2.5 h-2.5" aria-hidden="true">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60 animate-ping" />
                        <span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      </span>
                      Aperçu en temps réel
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowPreview((v) => !v)}
                      aria-expanded={showPreview}
                      className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-[12px] font-semibold text-aaj-gray hover:text-aaj-dark hover:bg-slate-100"
                    >
                      {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
                      {showPreview ? 'Masquer' : 'Afficher'}
                    </button>
                  </div>
                  {showPreview && (
                    <>
                      <ScaledPreview
                        highlightId={highlightId}
                        maxHeightClass="max-h-[45vh] @5xl:max-h-[calc(100vh-15rem)]"
                      >
                        {renderPreview(draft, highlightId)}
                      </ScaledPreview>
                      <p className="text-[11px] text-aaj-gray px-1 pt-2">
                        {dirty
                          ? 'Modifications non enregistrées — l’aperçu montre votre brouillon.'
                          : 'Disposition actuellement enregistrée.'}
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
      <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-aaj-border">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="h-11 inline-flex items-center gap-2 px-5 rounded-lg bg-aaj-royal text-white text-[14px] font-semibold hover:bg-aaj-dark disabled:opacity-50"
        >
          {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Enregistrer
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(normalizeLayout(resetTo));
            setStatus(null);
          }}
          className="h-11 inline-flex items-center gap-2 px-4 rounded-lg border border-aaj-border text-[14px] font-semibold text-aaj-gray hover:text-aaj-dark"
        >
          <RotateCcw size={16} />
          {resetLabel}
        </button>
        {status && (
          <span
            className={`text-[13px] font-semibold ${status.ok ? 'text-emerald-700' : 'text-red-700'}`}
            role="status"
          >
            {status.text}
          </span>
        )}
      </div>
    </div>
  );
};
