/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Recherche rapide (Ctrl K / ⌘K) : retrouve une rubrique de l'espace
// adhérent ou une action, au clavier.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search } from 'lucide-react';

export interface PaletteEntry {
  id: string;
  label: string;
  section: string;
  icon?: ReactNode;
  badge?: number;
  run: () => void;
}

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export const CommandPalette = ({
  open,
  onClose,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  entries: PaletteEntry[];
}) => {
  const [q, setQ] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setCursor(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const results = useMemo(() => {
    const terms = normalize(q).split(/\s+/).filter(Boolean);
    if (terms.length === 0) return entries;
    return entries.filter((e) => {
      const hay = normalize(`${e.label} ${e.section}`);
      return terms.every((t) => hay.includes(t));
    });
  }, [q, entries]);

  useEffect(() => {
    setCursor((c) => Math.min(c, Math.max(0, results.length - 1)));
  }, [results.length]);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${cursor}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!open || typeof document === 'undefined') return null;

  const choose = (e?: PaletteEntry) => {
    if (!e) return;
    onClose();
    e.run();
  };

  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setCursor((c) => Math.min(results.length - 1, c + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      choose(results[cursor]);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose();
    }
  };

  let lastSection = '';

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-start justify-center p-4 pt-[12vh]">
      <div
        className="absolute inset-0 bg-aaj-dark/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide"
        className="relative w-full max-w-xl bg-white rounded-xl shadow-2xl overflow-hidden border border-aaj-border"
        onKeyDown={onKeyDown}
      >
        <label className="flex items-center gap-3 px-4 h-14 border-b border-aaj-border">
          <Search size={18} className="text-aaj-gray" aria-hidden="true" />
          <span className="sr-only">Rechercher une rubrique</span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setCursor(0);
            }}
            placeholder="Rechercher une rubrique, une action…"
            className="flex-1 bg-transparent outline-none text-[15px] text-aaj-dark placeholder:text-aaj-gray-light"
            aria-controls="aaj-palette-list"
            aria-activedescendant={results[cursor] ? `aaj-palette-${cursor}` : undefined}
          />
          <kbd className="text-[10px] font-semibold text-aaj-gray border border-aaj-border rounded px-1.5 py-0.5">
            Échap
          </kbd>
        </label>
        <ul
          id="aaj-palette-list"
          ref={listRef}
          role="listbox"
          className="max-h-[50vh] overflow-y-auto py-2"
        >
          {results.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-aaj-gray">Aucun résultat</li>
          )}
          {results.map((e, i) => {
            const header = e.section !== lastSection ? e.section : null;
            lastSection = e.section;
            const active = i === cursor;
            return (
              <li key={`${e.section}-${e.id}`} role="presentation">
                {header && (
                  <div className="px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-aaj-gray">
                    {header}
                  </div>
                )}
                <button
                  type="button"
                  id={`aaj-palette-${i}`}
                  role="option"
                  aria-selected={active}
                  data-idx={i}
                  onMouseMove={() => setCursor(i)}
                  onClick={() => choose(e)}
                  className={`w-full flex items-center gap-3 px-4 h-11 text-left text-[14px] ${
                    active ? 'bg-aaj-soft text-aaj-dark' : 'text-aaj-dark'
                  }`}
                >
                  <span className="text-aaj-royal shrink-0">{e.icon}</span>
                  <span className="flex-1 truncate font-medium">{e.label}</span>
                  {!!e.badge && (
                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                      {e.badge}
                    </span>
                  )}
                  {active && (
                    <CornerDownLeft size={14} className="text-aaj-gray" aria-hidden="true" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>,
    document.body
  );
};
