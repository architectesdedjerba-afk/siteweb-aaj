/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Barre latérale de l'espace adhérent : bascule Membre / Administration,
// rubriques regroupées par thème, recherche, contact du bureau.

import type { ReactNode } from 'react';
import { HelpCircle, Pin, PinOff, Search, X } from 'lucide-react';
import type { NavGroup } from './memberNav';

export type NavMode = 'member' | 'admin';

interface MemberSidebarProps {
  memberGroups: NavGroup[];
  adminGroups: NavGroup[];
  adminBadgeTotal: number;
  mode: NavMode;
  onModeChange: (mode: NavMode) => void;
  activeTab: string;
  onSelect: (id: string) => void;
  pinned: boolean;
  onTogglePinned: () => void;
  /** Affiché quand la barre est en surimpression (mobile ou non épinglée). */
  onClose?: () => void;
  onOpenSearch: () => void;
  onContact: () => void;
  /** Encart publicitaire partenaire, en bas du menu membre. */
  footer?: ReactNode;
}

const Badge = ({ value, active }: { value: number; active: boolean }) =>
  value > 0 ? (
    <span
      className={`ml-auto min-w-5 h-5 px-1.5 rounded-full flex items-center justify-center text-[10px] font-bold tabular-nums ${
        active ? 'bg-white text-aaj-royal' : 'bg-red-600 text-white'
      }`}
    >
      {value > 99 ? '99+' : value}
    </span>
  ) : null;

export const MemberSidebar = ({
  memberGroups,
  adminGroups,
  adminBadgeTotal,
  mode,
  onModeChange,
  activeTab,
  onSelect,
  pinned,
  onTogglePinned,
  onClose,
  onOpenSearch,
  onContact,
  footer,
}: MemberSidebarProps) => {
  const hasAdmin = adminGroups.length > 0;
  const groups = mode === 'admin' && hasAdmin ? adminGroups : memberGroups;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex-1 h-10 flex items-center gap-2 px-3 rounded-lg border border-aaj-border bg-slate-50 text-aaj-gray text-[13px] hover:border-aaj-royal/50 hover:bg-white transition-colors"
        >
          <Search size={15} aria-hidden="true" />
          <span className="flex-1 text-left">Rechercher…</span>
          <kbd className="hidden sm:inline text-[10px] font-semibold border border-aaj-border rounded px-1.5 py-0.5 bg-white">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onTogglePinned}
          title={pinned ? 'Désépingler (masquer automatiquement)' : 'Épingler le menu'}
          aria-label={pinned ? 'Désépingler le menu' : 'Épingler le menu'}
          aria-pressed={pinned}
          className="hidden lg:flex w-10 h-10 items-center justify-center rounded-lg text-aaj-gray hover:text-aaj-royal hover:bg-slate-50"
        >
          {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le menu"
            className="w-10 h-10 flex items-center justify-center rounded-lg text-aaj-gray hover:text-aaj-royal hover:bg-slate-50"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {hasAdmin && (
        <div
          role="tablist"
          aria-label="Menu"
          className="grid grid-cols-2 p-1 rounded-lg bg-slate-100 border border-aaj-border"
        >
          {(
            [
              { id: 'member', label: 'Membre' },
              { id: 'admin', label: 'Administration' },
            ] as { id: NavMode; label: string }[]
          ).map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onModeChange(m.id)}
                className={`h-9 rounded-md text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  active ? 'bg-aaj-dark text-white shadow-sm' : 'text-aaj-gray hover:text-aaj-dark'
                }`}
              >
                {m.label}
                {m.id === 'admin' && adminBadgeTotal > 0 && (
                  <span
                    className={`min-w-4 h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center ${
                      active ? 'bg-white text-aaj-dark' : 'bg-red-600 text-white'
                    }`}
                  >
                    {adminBadgeTotal > 99 ? '99+' : adminBadgeTotal}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <nav
        className="flex flex-col gap-5"
        aria-label={mode === 'admin' ? 'Administration' : 'Espace membre'}
      >
        {groups.map((g) => (
          <div key={g.id} className="flex flex-col gap-0.5">
            {g.label && (
              <h3 className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-aaj-gray">
                {g.label}
              </h3>
            )}
            {g.items.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full min-h-10 flex items-center gap-3 px-3 py-2 rounded-lg text-left text-[14px] transition-colors ${
                    active
                      ? 'bg-aaj-royal text-white font-semibold shadow-sm'
                      : 'text-aaj-gray font-medium hover:bg-aaj-soft/60 hover:text-aaj-dark'
                  }`}
                >
                  <span className={`shrink-0 ${active ? 'text-white' : 'text-aaj-royal/80'}`}>
                    {item.icon}
                  </span>
                  <span className="flex-1 min-w-0 truncate">{item.label}</span>
                  <Badge value={item.badge || 0} active={active} />
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="pt-4 border-t border-aaj-border/70">
        <button
          type="button"
          onClick={onContact}
          className="w-full min-h-10 flex items-center gap-3 px-3 py-2 rounded-lg text-left text-[14px] font-medium text-aaj-gray hover:bg-aaj-soft/60 hover:text-aaj-dark"
        >
          <HelpCircle size={18} className="text-aaj-royal/80 shrink-0" />
          Contacter l&apos;administration
        </button>
      </div>

      {mode === 'member' && footer}
    </div>
  );
};
