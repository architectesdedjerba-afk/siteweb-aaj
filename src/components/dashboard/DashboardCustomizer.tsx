/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Réglage de l'écran d'accueil : widgets affichés, ordre (glisser-déposer
// ou flèches), largeur, et raccourcis du widget « Accès rapides ».
// Sert pour la disposition personnelle (Mon profil) comme pour la
// disposition par défaut fixée par l'administration (Paramètres).

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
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
  type WidgetPlacement,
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
  /** Ligne à mettre en évidence (widget survolé dans l'aperçu). */
  highlightId?: WidgetId | null;
}

export const DashboardCustomizer = ({
  value,
  onChange,
  can,
  quickLinkOptions,
  showAll = false,
  onHighlight,
  highlightId = null,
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
                } ${dragIndex === index ? 'opacity-50' : ''} ${w.visible ? '' : 'bg-slate-50'} ${
                  highlightId === w.id ? 'ring-2 ring-aaj-royal' : ''
                }`}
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
 * tenir dans la place disponible. Le contenu des widgets est inerte ; seules
 * les commandes d'édition sont actives. Expose l'échelle en variables CSS
 * (--pv-scale, --pv-inv) pour afficher ces commandes à taille réelle. Fait
 * défiler jusqu'au widget `scrollToId`.
 */
const ScaledPreview = ({
  children,
  scrollToId,
  maxHeightClass,
}: {
  children: ReactNode;
  scrollToId: WidgetId | null;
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
    if (!outer || !scrollToId) return;
    const el = outer.querySelector<HTMLElement>(`[data-widget-id="${scrollToId}"]`);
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
  }, [scrollToId]);

  return (
    <div
      ref={outerRef}
      className={`relative overflow-y-auto overflow-x-hidden rounded-lg bg-aaj-soft/40 ${maxHeightClass}`}
    >
      <div style={{ height }}>
        <div
          ref={innerRef}
          className="p-6"
          style={
            {
              width: PREVIEW_DESIGN_WIDTH,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
              '--pv-scale': scale,
              '--pv-inv': 1 / scale,
            } as CSSProperties
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};

const SHORT_SIZE_LABELS: Record<WidgetSize, string> = {
  third: '1/3',
  half: '1/2',
  large: '2/3',
  full: '1/1',
};

/**
 * Widget de l'aperçu modifiable : glisser-déposer pour réordonner, barre
 * d'outils (déplacer, largeur, masquer) affichée au survol, au focus ou
 * quand le widget est sélectionné. La barre est contre-réduite pour rester
 * à taille réelle malgré la réduction de l'aperçu.
 */
const EditableWidget = ({
  placement,
  label,
  sizes,
  active,
  dragging,
  dropTarget,
  canMoveBefore,
  canMoveAfter,
  children,
  onSelect,
  onHover,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onMove,
  onResize,
  onHide,
}: {
  placement: WidgetPlacement;
  label: string;
  sizes: WidgetSize[];
  active: boolean;
  dragging: boolean;
  dropTarget: boolean;
  canMoveBefore: boolean;
  canMoveAfter: boolean;
  children: ReactNode;
  onSelect: () => void;
  onHover: (on: boolean) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
  onMove: (dir: -1 | 1) => void;
  onResize: (size: WidgetSize) => void;
  onHide: () => void;
}) => {
  const btn =
    'h-7 min-w-6 px-1 inline-flex items-center justify-center rounded-md text-[11px] font-bold disabled:opacity-30';
  return (
    <div
      className={`group/pv relative h-full rounded-xl cursor-grab active:cursor-grabbing ${
        dragging ? 'opacity-40' : ''
      } ${dropTarget ? 'outline-4 outline-dashed outline-aaj-royal outline-offset-4' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', placement.id);
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
      onDragEnd={onDragEnd}
      onClick={onSelect}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {children}
      <div
        role="toolbar"
        aria-label={`Modifier « ${label} »`}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-0 left-0 z-10 flex justify-end p-1.5 transition-opacity ${
          active
            ? 'opacity-100'
            : 'opacity-0 group-hover/pv:opacity-100 focus-within:opacity-100'
        }`}
        style={{
          width: 'calc(100% * var(--pv-scale, 1))',
          transform: 'scale(var(--pv-inv, 1))',
          transformOrigin: 'top left',
        }}
      >
        <div className="flex flex-wrap items-center justify-end gap-0.5 rounded-lg bg-aaj-dark/95 text-white p-1 shadow-lg max-w-full">
          <span className="basis-full px-1 pb-0.5 text-[11px] font-semibold truncate">
            {label}
          </span>
          <button
            type="button"
            className={`${btn} hover:bg-white/15`}
            disabled={!canMoveBefore}
            onClick={() => onMove(-1)}
            aria-label={`Placer « ${label} » avant`}
            title="Placer avant"
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className={`${btn} hover:bg-white/15`}
            disabled={!canMoveAfter}
            onClick={() => onMove(1)}
            aria-label={`Placer « ${label} » après`}
            title="Placer après"
          >
            <ArrowRight size={14} />
          </button>
          <div
            role="radiogroup"
            aria-label={`Largeur de « ${label} »`}
            className="flex flex-wrap gap-0.5 mx-0.5 px-0.5 border-x border-white/25"
          >
            {sizes.map((sz) => (
              <button
                key={sz}
                type="button"
                role="radio"
                aria-checked={placement.size === sz}
                onClick={() => onResize(sz)}
                title={WIDGET_SIZE_LABELS[sz]}
                className={`${btn} ${
                  placement.size === sz ? 'bg-white text-aaj-dark' : 'hover:bg-white/15'
                }`}
              >
                {SHORT_SIZE_LABELS[sz]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={`${btn} hover:bg-red-500`}
            onClick={onHide}
            aria-label={`Masquer « ${label} »`}
            title="Masquer"
          >
            <EyeOff size={14} />
          </button>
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
  renderPreview?: (
    layout: DashboardLayout,
    highlightId: WidgetId | null,
    decorate: (w: WidgetPlacement, node: ReactNode) => ReactNode
  ) => ReactNode;
}) => {
  const [hovered, setHovered] = useState<WidgetId | null>(null);
  const [changed, setChanged] = useState<WidgetId | null>(null);
  const [showPreview, setShowPreview] = useState(true);
  const [previewHover, setPreviewHover] = useState<WidgetId | null>(null);
  const [selected, setSelected] = useState<WidgetId | null>(null);
  const [dragId, setDragId] = useState<WidgetId | null>(null);
  const [overId, setOverId] = useState<WidgetId | null>(null);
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

  const update = (l: DashboardLayout, id?: WidgetId) => {
    setChanged(id ?? null);
    setDraft(l);
    setStatus(null);
  };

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
            onChange={update}
            can={can}
            quickLinkOptions={quickLinkOptions}
            showAll={showAll}
            onHighlight={setHovered}
            highlightId={previewHover ?? selected}
          />
        );
        if (!renderPreview) return editor;
        const highlightId = changed ?? hovered ?? previewHover ?? selected;
        const isAvailable = (id: WidgetId) => {
          if (showAll) return true;
          const def = CATALOG_BY_ID.get(id);
          return !!def && (!def.available || def.available(can));
        };
        const shown = draft.widgets.filter((w) => w.visible && isAvailable(w.id));
        const hidden = draft.widgets.filter((w) => !w.visible && isAvailable(w.id));
        // Déplace `id` à la place de `targetId` (même logique que la liste).
        const moveTo = (id: WidgetId, targetId: WidgetId) => {
          const from = draft.widgets.findIndex((w) => w.id === id);
          const to = draft.widgets.findIndex((w) => w.id === targetId);
          if (from < 0 || to < 0 || from === to) return;
          const widgets = [...draft.widgets];
          const [w] = widgets.splice(from, 1);
          widgets.splice(to, 0, w);
          update({ ...draft, widgets }, id);
        };
        const patchWidget = (id: WidgetId, p: Partial<WidgetPlacement>) =>
          update(
            { ...draft, widgets: draft.widgets.map((w) => (w.id === id ? { ...w, ...p } : w)) },
            id
          );
        const decorate = (w: WidgetPlacement, node: ReactNode) => {
          const def = CATALOG_BY_ID.get(w.id);
          const pos = shown.findIndex((x) => x.id === w.id);
          return (
            <EditableWidget
              placement={w}
              label={def?.label ?? w.id}
              sizes={def?.sizes ?? [w.size]}
              active={selected === w.id}
              dragging={dragId === w.id}
              dropTarget={!!dragId && overId === w.id && dragId !== w.id}
              canMoveBefore={pos > 0}
              canMoveAfter={pos >= 0 && pos < shown.length - 1}
              onSelect={() => setSelected((s) => (s === w.id ? null : w.id))}
              onHover={(on) => setPreviewHover(on ? w.id : null)}
              onDragStart={() => setDragId(w.id)}
              onDragOver={() => setOverId(w.id)}
              onDrop={() => {
                if (dragId) moveTo(dragId, w.id);
                setDragId(null);
                setOverId(null);
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
              onMove={(dir) => {
                const target = shown[pos + dir];
                if (target) moveTo(w.id, target.id);
              }}
              onResize={(size) => patchWidget(w.id, { size })}
              onHide={() => {
                patchWidget(w.id, { visible: false });
                setSelected(null);
                setPreviewHover(null);
              }}
            >
              {node}
            </EditableWidget>
          );
        };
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
                      <p className="text-[12px] text-aaj-gray px-1 pb-2">
                        Modifiable directement : glissez un bloc pour le déplacer, survolez-le
                        ou touchez-le pour changer sa largeur ou le masquer.
                      </p>
                      <ScaledPreview
                        scrollToId={changed ?? hovered}
                        maxHeightClass="max-h-[45vh] @5xl:max-h-[calc(100vh-17rem)]"
                      >
                        {renderPreview(draft, highlightId, decorate)}
                      </ScaledPreview>
                      {hidden.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 px-1 pt-3">
                          <span className="text-[12px] font-semibold text-aaj-gray mr-1">
                            Masqués :
                          </span>
                          {hidden.map((w) => (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => patchWidget(w.id, { visible: true })}
                              className="h-7 inline-flex items-center gap-1 px-2.5 rounded-full border border-dashed border-aaj-border text-[12px] font-semibold text-aaj-gray hover:border-aaj-royal hover:text-aaj-royal"
                              title="Réafficher"
                            >
                              <Eye size={12} aria-hidden="true" />
                              {CATALOG_BY_ID.get(w.id)?.label ?? w.id}
                            </button>
                          ))}
                        </div>
                      )}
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
