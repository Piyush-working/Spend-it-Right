import { useEffect, useRef, useState } from 'react';
import type { HTMLAttributes, ReactNode } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';

const SPLASH_QUIPS = [
  'Replacing 47 spreadsheet tabs with one calm decision',
  'Politely double-checking vibes with actual math',
  'Where follower counts stop getting all the credit',
];

/**
 * 3D Spatial Opening Reveal — pure CSS preserve-3d orbital system representing
 * Trend Scout, Influencer Intel, and Campaign Auditor converging into one plan.
 * Skippable immediately on click or Esc, disabled under prefers-reduced-motion.
 */
export function OpeningSplash({
  ready,
  offline,
  onComplete,
}: {
  ready: boolean;
  offline: boolean;
  onComplete: () => void;
}) {
  const [minElapsed, setMinElapsed] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [progress, setProgress] = useState(18);
  const [quip] = useState(() => SPLASH_QUIPS[Math.floor(Math.random() * SPLASH_QUIPS.length)]);

  useEffect(() => {
    const t1 = setTimeout(() => setProgress(54), 260);
    const t2 = setTimeout(() => setProgress(82), 680);
    const minTimer = setTimeout(() => setMinElapsed(true), 1250);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(minTimer);
    };
  }, []);

  useEffect(() => {
    if (ready || offline) {
      setProgress(100);
    }
  }, [ready, offline]);

  useEffect(() => {
    if (minElapsed && (ready || offline) && !exiting) {
      setExiting(true);
      const doneTimer = setTimeout(onComplete, 480);
      return () => clearTimeout(doneTimer);
    }
  }, [minElapsed, ready, offline, exiting, onComplete]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        setExiting(true);
        setTimeout(onComplete, 260);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onComplete]);

  const dismissNow = () => {
    if (exiting) return;
    setExiting(true);
    setTimeout(onComplete, 280);
  };

  return (
    <div
      role="status"
      aria-label="Opening Spend It Right"
      onClick={dismissNow}
      style={{ backgroundColor: 'var(--theme-splash-bg)' }}
      className={`no-print fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden text-white cursor-pointer select-none transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        exiting ? 'opacity-0 scale-[1.045] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Drifting luxury aurora glow */}
      <div
        className="splash-aurora pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 52% 42% at 50% 42%, rgba(var(--theme-glow-rgb), 0.24), transparent 68%), radial-gradient(ellipse 35% 30% at 32% 65%, rgba(var(--theme-accent-rgb), 0.4), transparent 70%), radial-gradient(ellipse 32% 28% at 70% 30%, var(--theme-metal-soft), transparent 68%)',
        }}
      />

      {/* Scrolling 3D perspective horizon grid */}
      <div className="splash-grid-floor pointer-events-none absolute inset-x-0 bottom-0 h-[62%]" />

      {/* 3D Orbital Agent Stage */}
      <div className="prism-stage relative flex h-56 w-56 sm:h-64 sm:w-64 items-center justify-center">
        {/* Ring A — Trend Scout */}
        <div className="orbit-ring-a absolute h-44 w-44 sm:h-52 sm:w-52 rounded-full border">
          <span
            className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-3 w-3 rounded-full"
            style={{ backgroundColor: 'var(--theme-accent-bright)', boxShadow: '0 0 16px rgba(var(--theme-halo-rgb), 0.95)' }}
          />
        </div>

        {/* Ring B — Influencer Intel */}
        <div className="orbit-ring-b absolute h-36 w-36 sm:h-44 sm:w-44 rounded-full border">
          <span className="absolute top-1/2 -right-1.5 -translate-y-1/2 h-2.5 w-2.5 rounded-full bg-white shadow-[0_0_14px_rgba(255,255,255,0.9)]" />
        </div>

        {/* Ring C — Campaign Auditor */}
        <div
          className="orbit-ring-c absolute h-52 w-52 sm:h-60 sm:w-60 rounded-full border border-dashed"
          style={{ borderColor: 'var(--theme-metal-soft)' }}
        >
          <span
            className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: 'var(--theme-metal)', boxShadow: '0 0 14px var(--theme-metal)' }}
          />
        </div>

        {/* Center 3D sculpted prism badge */}
        <div className="prism-core relative flex h-20 w-20 sm:h-24 sm:w-24 items-center justify-center rounded-2xl border">
          <svg viewBox="0 0 40 40" className="h-10 w-10 sm:h-12 sm:w-12" fill="none" aria-hidden="true">
            <path d="M20 5L34 13V27L20 35L6 27V13L20 5Z" stroke="var(--theme-metal)" strokeWidth="1.6" strokeLinejoin="round" opacity="0.85" />
            <path d="M12 24L18 18L22 22L28 14" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="28" cy="14" r="2.6" fill="var(--theme-accent-bright)" />
          </svg>
        </div>
      </div>

      {/* Wordmark & Live Boot Progress Rail */}
      <div className="relative z-10 mt-2 text-center px-6">
        <h1 className="splash-word font-display text-3xl sm:text-5xl font-semibold text-white">
          Spend It Right
        </h1>
        <p className="splash-sub mt-2.5 text-xs sm:text-sm text-white/75 tracking-wide">
          {quip}
        </p>

        <div className="splash-sub mx-auto mt-6 w-56 sm:w-64">
          <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-500 ease-out"
              style={{
                width: `${progress}%`,
                backgroundImage: 'linear-gradient(90deg, var(--theme-accent-mid), var(--theme-accent-bright), var(--theme-metal))',
              }}
            />
          </div>
          <p className="mt-2.5 font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/50">
            {ready ? 'Engine ready — no spreadsheets harmed' : offline ? 'Offline mode' : 'Briefing three agents'}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * 3D Floating Disconnected Signal Scene — shown when offline at boot or server unreachable.
 */
export function OfflineScene({
  title,
  message,
  isOffline,
  onRetry,
}: {
  title: string;
  message: string;
  isOffline: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center animate-rise">
      <div className="prism-stage relative flex h-40 w-40 items-center justify-center">
        {/* Expanding pulsing signal rings */}
        <span
          className={`offline-pulse-ring absolute h-32 w-32 rounded-full border ${
            isOffline ? 'border-amber-500/45' : 'border-[#0F5132]/35'
          }`}
        />
        <span
          className={`offline-pulse-ring absolute h-40 w-40 rounded-full border border-dashed ${
            isOffline ? 'border-amber-500/25' : 'border-[#0F5132]/20'
          }`}
          style={{ animationDelay: '0.65s' }}
        />
        {/* Tilted orbital arc */}
        <div
          className={`orbit-ring-c absolute h-36 w-36 rounded-full border border-dashed ${
            isOffline ? 'border-amber-600/40' : 'border-[#0F5132]/30'
          }`}
        >
          <span
            className={`absolute -top-1 left-1/2 -translate-x-1/2 h-2.5 w-2.5 rounded-full ${
              isOffline ? 'bg-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.8)]' : 'bg-[#0F5132]'
            }`}
          />
        </div>
        {/* Floating 3D signal puck */}
        <div
          className={`offline-float relative flex h-20 w-20 items-center justify-center rounded-2xl border shadow-xl ${
            isOffline
              ? 'border-amber-200 bg-gradient-to-br from-amber-50 via-white to-amber-100/70 text-amber-700'
              : 'border-[#DCE1DA] bg-gradient-to-br from-white via-[#FAFBF9] to-[#ECF4EF] text-[#0F5132]'
          }`}
        >
          <WifiOff className="h-9 w-9" />
        </div>
      </div>

      <h1 className="mt-4 font-display text-2xl sm:text-3xl text-[#111827]">{title}</h1>
      <p className="mt-2.5 text-sm leading-relaxed text-[#4B5563]">{message}</p>

      <div className="mt-4 w-48 h-1 overflow-hidden rounded-full bg-[#E2E5E0]">
        <div
          className={`loading-rail-bar h-full w-1/2 rounded-full ${
            isOffline ? 'bg-amber-500' : 'bg-[#0F5132]'
          }`}
        />
      </div>
      <p className="mt-2 font-mono text-[11px] text-[#6B7280]">
        {isOffline ? 'Twiddling regression weights until you’re back…' : 'Check that the server is awake and caffeinated'}
      </p>

      <button
        type="button"
        onClick={onRetry}
        className="btn-tactile mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F5132] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0B3D26]"
      >
        <RefreshCw className="h-4 w-4" />
        Try reconnecting
      </button>
    </div>
  );
}

/**
 * Compact floating toast banner when internet drops or reconnects mid-session.
 * Preserves the user's loaded plan in place without wiping the screen.
 */
export function OfflineToastBanner({
  isOffline,
  justReconnected,
}: {
  isOffline: boolean;
  justReconnected: boolean;
}) {
  if (!isOffline && !justReconnected) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed top-[68px] left-1/2 z-40 -translate-x-1/2 animate-rise pointer-events-none"
    >
      <div
        className={`flex items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-medium shadow-lg backdrop-blur-md ${
          isOffline
            ? 'border-amber-300/70 bg-[#1B160C]/92 text-amber-100'
            : 'border-white/25 text-white'
        }`}
        style={!isOffline ? { backgroundColor: 'var(--theme-obsidian)' } : undefined}
      >
        <span className="relative flex h-2.5 w-2.5">
          <span
            className="absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping"
            style={{ backgroundColor: isOffline ? '#FBBF24' : 'var(--theme-accent-bright)' }}
          />
          <span
            className="relative inline-flex h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: isOffline ? '#FBBF24' : 'var(--theme-accent-bright)' }}
          />
        </span>
        {isOffline ? (
          <>
            <WifiOff className="h-3.5 w-3.5 text-amber-300" />
            <span>Wi-Fi went for chai — your saved plan is safe right here</span>
          </>
        ) : (
          <>
            <Wifi className="h-3.5 w-3.5" style={{ color: 'var(--theme-accent-bright)' }} />
            <span>Back online — spreadsheet-free planning resumed</span>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Razor-thin animated luxury progress beam running beneath the sticky header during active requests.
 */
export function TopProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div aria-hidden="true" className="no-print pointer-events-none fixed inset-x-0 top-[52px] md:top-16 z-40 h-[2.5px] overflow-hidden bg-black/5">
      <div
        className="loading-rail-bar h-full w-1/2 rounded-full"
        style={{ backgroundImage: 'linear-gradient(90deg, transparent, var(--theme-accent), var(--theme-metal))' }}
      />
    </div>
  );
}

/**
 * Global lightweight click shockwave ring for interactive controls (buttons, links).
 */
export function ClickRippleLayer() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('button, a, [role="button"]')) return;
      const ring = document.createElement('span');
      ring.className = 'click-ripple-ring no-print';
      ring.style.left = `${e.clientX}px`;
      ring.style.top = `${e.clientY}px`;
      document.body.appendChild(ring);
      window.setTimeout(() => ring.remove(), 480);
    };

    document.addEventListener('pointerdown', handlePointerDown, { passive: true });
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  return null;
}

/**
 * 3D perspective tilt + cursor specular spotlight surface (zero React re-renders per pixel).
 */
export function TiltSurface({
  children,
  className = '',
  maxTilt = 4.5,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { children: ReactNode; maxTilt?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== 'mouse') return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * maxTilt * 2;
    const ry = (px - 0.5) * maxTilt * 2;
    el.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    el.style.setProperty('--spot', '1');
  };

  const handleLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--spot', '0');
  };

  return (
    <div
      ref={ref}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      className={`tilt-card ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}
