import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';

export type ThemeId = 'emerald' | 'gold' | 'sapphire' | 'burgundy';

export interface LuxuryTheme {
  id: ThemeId;
  name: string;
  vibe: string;
  primary: string;
  metal: string;
  canvas: string;
  obsidian: string;
}

export const LUXURY_THEMES: LuxuryTheme[] = [
  {
    id: 'emerald',
    name: 'Emerald Vault',
    vibe: 'Private wealth · Forest & gold',
    primary: '#0F5132',
    metal: '#B59254',
    canvas: '#F6F7F4',
    obsidian: '#0C1511',
  },
  {
    id: 'gold',
    name: 'Midnight Gold',
    vibe: 'Quiet luxury · Espresso & brass',
    primary: '#7A5A20',
    metal: '#C9A45C',
    canvas: '#F9F6F0',
    obsidian: '#15120D',
  },
  {
    id: 'sapphire',
    name: 'Sapphire Atelier',
    vibe: 'Swiss editorial · Navy & platinum',
    primary: '#1B3B6F',
    metal: '#8FA8C8',
    canvas: '#F5F7FA',
    obsidian: '#0C1422',
  },
  {
    id: 'burgundy',
    name: 'Burgundy Reserve',
    vibe: 'Wine cellar · Oxblood & bronze',
    primary: '#6E1F2E',
    metal: '#C29274',
    canvas: '#F9F5F4',
    obsidian: '#170E11',
  },
];

const THEME_STORAGE_KEY = 'spend_it_right_theme_v1';

export function getInitialTheme(): ThemeId {
  if (typeof window === 'undefined') return 'emerald';
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
    if (saved && LUXURY_THEMES.some((t) => t.id === saved)) return saved;
  } catch {
    // Ignore storage errors
  }
  return 'emerald';
}

export function applyTheme(theme: ThemeId) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function ThemeSwitcher({
  theme,
  onChange,
}: {
  theme: ThemeId;
  onChange: (next: ThemeId) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = LUXURY_THEMES.find((t) => t.id === theme) || LUXURY_THEMES[0];

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label="Choose color palette"
        aria-expanded={open}
        title={`Palette: ${current.name}`}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#E2E5E0] bg-white/90 px-2.5 text-xs font-medium text-[#111827] shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-[#CBD1C9] hover:shadow-sm active:scale-95"
      >
        <span className="flex items-center -space-x-1" aria-hidden="true">
          <span
            className="h-3.5 w-3.5 rounded-full border border-white shadow-xs"
            style={{ backgroundColor: current.primary }}
          />
          <span
            className="h-3.5 w-3.5 rounded-full border border-white shadow-xs"
            style={{ backgroundColor: current.metal }}
          />
        </span>
        <Palette className="h-3.5 w-3.5 text-[#6B7280] hidden sm:block" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Color palettes"
          className="animate-rise absolute right-0 mt-2 w-60 overflow-hidden rounded-xl border border-[#DCE1DA] bg-white/95 p-1.5 shadow-xl backdrop-blur-md z-50"
        >
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B7280]">
            Luxury palettes
          </p>
          {LUXURY_THEMES.map((t) => {
            const active = t.id === theme;
            return (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onChange(t.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                  active ? 'bg-[#F3F4F2]' : 'hover:bg-[#F7F8F6]'
                }`}
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-inner"
                  style={{
                    background: `linear-gradient(135deg, ${t.obsidian} 0%, ${t.primary} 60%, ${t.metal} 100%)`,
                  }}
                >
                  {active && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-[#111827] leading-tight">
                    {t.name}
                  </span>
                  <span className="block text-[10.5px] text-[#6B7280] truncate">{t.vibe}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
