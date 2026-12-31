import type {
  CreatorHistoryResponse,
  FrontierPoint,
  PlannedCreatorLine,
  TrendForecast,
  ValidationMetrics,
} from '../../shared/types';
import { formatInr, formatInrCompact, formatSignedPct, formatViews } from '../lib/format';

/**
 * Compact inline range bar showing a creator's 80% predicted views interval
 * compared against their usual historical median baseline (vertical tick).
 */
export function IntervalBar({
  low,
  point,
  high,
  usual,
  maxScale,
  tone = 'emerald',
}: {
  low: number;
  point: number;
  high: number;
  usual: number;
  maxScale: number;
  tone?: 'emerald' | 'amber';
}) {
  const safeMax = Math.max(maxScale, high, usual, 1);
  const pct = (v: number) => `${Math.max(2, Math.min(98, (v / safeMax) * 100)).toFixed(1)}%`;
  const left = Math.max(0, Math.min(96, (low / safeMax) * 100));
  const width = Math.max(3, Math.min(100 - left, ((high - low) / safeMax) * 100));

  const barBg = tone === 'amber' ? 'bg-[#D97706]/30' : 'bg-[#0F5132]/20';
  const dotBg = tone === 'amber' ? 'bg-[#B45309]' : 'bg-[#0F5132]';

  return (
    <div
      className="relative h-5 w-full min-w-[110px]"
      aria-label={`80% interval from ${formatViews(low)} to ${formatViews(high)}, point forecast ${formatViews(point)}, usual baseline ${formatViews(usual)}`}
    >
      <div className="absolute top-1/2 left-0 right-0 h-[1px] -translate-y-1/2 bg-[#E2E5E0]" />
      <div
        className={`absolute top-1/2 h-2.5 -translate-y-1/2 rounded-[2px] ${barBg}`}
        style={{ left: `${left}%`, width: `${width}%` }}
      />
      <div
        className="absolute top-0.5 bottom-0.5 w-[1.5px] bg-[#6B7280]"
        style={{ left: pct(usual) }}
        title={`Usual median: ${formatViews(usual)}`}
      />
      <div
        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white ${dotBg}`}
        style={{ left: pct(point) }}
        title={`Predicted: ${formatViews(point)}`}
      />
    </div>
  );
}

/**
 * Crisp inline mini-sparkline for Trend Scout topic rows and executive hero preview.
 */
export function Sparkline({
  values,
  tone = 'emerald',
  width = 68,
  height = 24,
}: {
  values: number[];
  tone?: 'emerald' | 'slate' | 'crimson';
  width?: number;
  height?: number;
}) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const pad = 2.5;
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (width - pad * 2);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return { x, y };
  });
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  const color = tone === 'emerald' ? 'var(--theme-accent)' : tone === 'crimson' ? '#991B1B' : '#64748B';

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" aria-hidden="true">
      <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2" fill={color} />
    </svg>
  );
}

/**
 * Editorial segmented horizontal CFO bar showing how budget is allocated across
 * selected creators, pilot checks, and unallocated reserve.
 */
export function BudgetAllocationBar({
  selected,
  budgetInr,
  reserveInr,
}: {
  selected: PlannedCreatorLine[];
  budgetInr: number;
  reserveInr: number;
}) {
  const safeBudget = Math.max(1, budgetInr);
  const clearPalette = [
    'var(--theme-accent)',
    'rgba(var(--theme-accent-rgb), 0.86)',
    'rgba(var(--theme-accent-rgb), 0.72)',
    'rgba(var(--theme-accent-rgb), 0.58)',
    'rgba(var(--theme-accent-rgb), 0.44)',
    'rgba(var(--theme-accent-rgb), 0.32)',
  ];

  const segments = selected.map((s, idx) => ({
    key: s.creatorId,
    label: s.creatorLabel,
    amount: s.totalSpendInr,
    pct: (s.totalSpendInr / safeBudget) * 100,
    color: s.auditStatus !== 'clear' ? '#D97706' : clearPalette[idx % clearPalette.length],
    note: s.auditStatus !== 'clear' ? 'Pilot check' : `${s.postsBooked} post${s.postsBooked > 1 ? 's' : ''}`,
  }));

  if (reserveInr > 0) {
    segments.push({
      key: 'reserve',
      label: 'Unallocated reserve',
      amount: reserveInr,
      pct: (reserveInr / safeBudget) * 100,
      color: '#DFE3DE',
      note: 'Buffer',
    });
  }

  return (
    <div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-[#ECEFED] gap-[2px]">
        {segments.map((seg) => (
          <div
            key={seg.key}
            style={{ width: `${Math.max(1.2, seg.pct)}%`, backgroundColor: seg.color }}
            className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300"
            title={`${seg.label}: ${formatInrCompact(seg.amount)} (${seg.pct.toFixed(1)}%) · ${seg.note}`}
          />
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#4B5563]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-[2px] bg-[#0F5132]" />
          Clear specialists ({selected.filter((s) => s.auditStatus === 'clear').length})
        </span>
        {selected.some((s) => s.auditStatus !== 'clear') && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[#D97706]" />
            Pilot-capped verification ({selected.filter((s) => s.auditStatus !== 'clear').length})
          </span>
        )}
        {reserveInr > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[#CBD1C9]" />
            Reserve ({formatInrCompact(reserveInr)})
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Trend Scout multi-week damped Holt exponential smoothing forecast chart
 * with subtle area gradient fill.
 */
export function TrendForecastChart({ trend }: { trend: TrendForecast }) {
  const width = 640;
  const height = 230;
  const pad = { top: 22, right: 20, bottom: 32, left: 42 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const hist = trend.historicalWeekly;
  const fcast = trend.forecastWeekly;
  const totalPoints = hist.length + fcast.length;

  const allVals = [
    ...hist.map((d) => d.index),
    ...fcast.map((d) => d.low),
    ...fcast.map((d) => d.high),
  ];
  const minVal = Math.max(20, Math.floor((Math.min(...allVals) - 10) / 10) * 10);
  const maxVal = Math.ceil((Math.max(...allVals) + 10) / 10) * 10;

  const xPos = (i: number) => pad.left + (i / Math.max(1, totalPoints - 1)) * innerW;
  const yPos = (v: number) => pad.top + ((maxVal - v) / Math.max(1, maxVal - minVal)) * innerH;

  const histPath = hist
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(d.index).toFixed(1)}`)
    .join(' ');

  const lastHistIdx = hist.length - 1;
  const lastHist = hist[lastHistIdx];

  const histAreaPath = `${histPath} L ${xPos(lastHistIdx).toFixed(1)} ${yPos(minVal).toFixed(1)} L ${xPos(0).toFixed(1)} ${yPos(minVal).toFixed(1)} Z`;

  const fcastPath = [
    `M ${xPos(lastHistIdx).toFixed(1)} ${yPos(lastHist.index).toFixed(1)}`,
    ...fcast.map((d, i) => `L ${xPos(hist.length + i).toFixed(1)} ${yPos(d.index).toFixed(1)}`),
  ].join(' ');

  const bandPoints = [
    `${xPos(lastHistIdx).toFixed(1)},${yPos(lastHist.index).toFixed(1)}`,
    ...fcast.map((d, i) => `${xPos(hist.length + i).toFixed(1)},${yPos(d.high).toFixed(1)}`),
    ...[...fcast].reverse().map((d, i) => `${xPos(hist.length + fcast.length - 1 - i).toFixed(1)},${yPos(d.low).toFixed(1)}`),
  ].join(' ');

  const strokeColor =
    trend.momentumState === 'rising' ? 'var(--theme-accent)' : trend.momentumState === 'cooling' ? '#991B1B' : '#4B5563';
  const fillBand =
    trend.momentumState === 'rising'
      ? 'rgba(var(--theme-accent-rgb), 0.14)'
      : trend.momentumState === 'cooling'
        ? 'rgba(153,27,27,0.12)'
        : 'rgba(75,85,99,0.12)';
  const gradId = `trend-grad-${trend.topicId}`;

  const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];
  const cutoffX = xPos(lastHistIdx);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Trend forecast for ${trend.label}`}>
      <defs>
        <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.14" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {yTicks.map((t) => (
        <g key={t}>
          <line x1={pad.left} x2={width - pad.right} y1={yPos(t)} y2={yPos(t)} stroke="#ECEFED" strokeWidth="1" />
          <text x={pad.left - 8} y={yPos(t) + 4} textAnchor="end" className="fill-[#6B7280] text-[10px] font-mono tabular-nums">
            {t}
          </text>
        </g>
      ))}

      <line x1={cutoffX} x2={cutoffX} y1={pad.top} y2={height - pad.bottom} stroke="#CBD1C9" strokeDasharray="3 3" strokeWidth="1" />
      <text x={cutoffX} y={pad.top - 7} textAnchor="middle" className="fill-[#6B7280] text-[9.5px] font-mono">
        Planning cutoff
      </text>

      <path d={histAreaPath} fill={`url(#${gradId})`} />
      <polygon points={bandPoints} fill={fillBand} />
      <path d={histPath} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <path d={fcastPath} fill="none" stroke={strokeColor} strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" />
      <circle cx={xPos(totalPoints - 1)} cy={yPos(fcast[fcast.length - 1].index)} r="3.8" fill={strokeColor} stroke="#FFFFFF" strokeWidth="1.5" />

      <text x={pad.left} y={height - 10} textAnchor="start" className="fill-[#6B7280] text-[10px] font-mono">
        {hist[0]?.weekDate.slice(5)}
      </text>
      <text x={cutoffX} y={height - 10} textAnchor="middle" className="fill-[#4B5563] text-[10px] font-mono">
        {lastHist?.weekDate.slice(5)}
      </text>
      <text x={width - pad.right} y={height - 10} textAnchor="end" className="fill-[#6B7280] text-[10px] font-mono">
        {fcast[fcast.length - 1]?.weekDate.slice(5)} (+4w)
      </text>
    </svg>
  );
}

/**
 * Calibration target gauge comparing empirical coverage against the exact 80% target line.
 */
export function CalibrationTargetGauge({
  empiricalPct,
  targetPct = 80,
}: {
  empiricalPct: number;
  targetPct?: number;
}) {
  const clamped = Math.max(0, Math.min(100, empiricalPct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-[#4B5563]">Empirical 80% coverage</span>
        <span className="font-mono font-medium tabular-nums text-[#0F5132]">
          {empiricalPct}% <span className="font-sans font-normal text-[#6B7280]">(target {targetPct}%)</span>
        </span>
      </div>
      <div className="relative h-3 w-full rounded-full bg-[#ECEFED]">
        <div
          className="h-full rounded-full bg-[#0F5132] transition-all duration-500"
          style={{ width: `${clamped}%` }}
        />
        <div
          className="absolute -top-1 -bottom-1 w-[2px] bg-[#111827]"
          style={{ left: `${targetPct}%` }}
          title={`Nominal target: ${targetPct}%`}
        />
      </div>
      <div className="flex justify-between font-mono text-[10px] text-[#6B7280] tabular-nums">
        <span>0%</span>
        <span>50%</span>
        <span className="text-[#111827] font-medium">80% target</span>
        <span>100%</span>
      </div>
    </div>
  );
}

/**
 * Economist-style diverging horizontal bar for Ridge regression weights.
 */
export function DivergingWeightBar({ weight, maxAbs }: { weight: number; maxAbs: number }) {
  const safeMax = Math.max(maxAbs, 0.1);
  const pct = Math.min(100, (Math.abs(weight) / safeMax) * 100);
  const isPos = weight >= 0;

  return (
    <div className="relative flex h-4 w-full min-w-[110px] items-center">
      {/* Left half (negative) */}
      <div className="flex h-2.5 w-1/2 justify-end pr-[1px]">
        {!isPos && (
          <div
            className="h-full rounded-l-[2px] bg-[#B91C1C]/80"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
      {/* Center zero axis */}
      <div className="h-4 w-[1.5px] shrink-0 bg-[#9CA3AF]" />
      {/* Right half (positive) */}
      <div className="flex h-2.5 w-1/2 justify-start pl-[1px]">
        {isPos && (
          <div
            className="h-full rounded-r-[2px] bg-[#0F5132]/85"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Scatter plot of Actual vs Predicted Views on strictly held-out test posts,
 * showing horizontal 80% conformal prediction intervals and interactive point inspection.
 */
export function CalibrationScatterChart({
  sample,
  selectedPostId,
  onSelectPost,
}: {
  sample: ValidationMetrics['scatterSample'];
  selectedPostId?: string | null;
  onSelectPost?: (post: ValidationMetrics['scatterSample'][number]) => void;
}) {
  const width = 640;
  const height = 278;
  const pad = { top: 20, right: 20, bottom: 40, left: 54 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const trimmed = sample.slice(0, 120);
  const allVals = trimmed.flatMap((s) => [s.actualViews, s.predictedPoint]);
  const sortedVals = [...allVals].sort((a, b) => a - b);
  const p98 = sortedVals[Math.floor(sortedVals.length * 0.98)] || 180000;
  const maxRaw = Math.max(140000, p98 * 1.12);
  const cap = Math.ceil(maxRaw / 20000) * 20000;
  const clippedCount = trimmed.filter((s) => s.actualViews > cap || s.predictedPoint > cap).length;

  const xPos = (v: number) => pad.left + (Math.min(cap, Math.max(0, v)) / cap) * innerW;
  const yPos = (v: number) => pad.top + (1 - Math.min(cap, Math.max(0, v)) / cap) * innerH;

  const ticks = [0, Math.round(cap * 0.25), Math.round(cap * 0.5), Math.round(cap * 0.75), cap];

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Actual versus predicted views with 80% prediction intervals">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={yPos(t)} y2={yPos(t)} stroke="#ECEFED" strokeWidth="1" />
            <text x={pad.left - 8} y={yPos(t) + 3.5} textAnchor="end" className="fill-[#6B7280] text-[10px] font-mono tabular-nums">
              {formatViews(t)}
            </text>
            <text x={xPos(t)} y={height - 20} textAnchor="middle" className="fill-[#6B7280] text-[10px] font-mono tabular-nums">
              {formatViews(t)}
            </text>
          </g>
        ))}

        <text x={pad.left + innerW / 2} y={height - 4} textAnchor="middle" className="fill-[#4B5563] text-[10px]">
          Predicted views (pre-post model) · Click any dot to inspect
        </text>
        <text
          x={14}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${pad.top + innerH / 2})`}
          className="fill-[#4B5563] text-[10px]"
        >
          Actual views
        </text>

        <line x1={xPos(0)} y1={yPos(0)} x2={xPos(cap)} y2={yPos(cap)} stroke="#9CA3AF" strokeDasharray="4 4" strokeWidth="1" />

        {trimmed.map((s) => {
          const cx = xPos(s.predictedPoint);
          const cy = yPos(s.actualViews);
          const isSelected = selectedPostId === s.postId;
          return (
            <g
              key={s.postId}
              className={onSelectPost ? 'cursor-pointer' : undefined}
              onClick={() => onSelectPost?.(s)}
            >
              <line
                x1={xPos(s.predictedLow)}
                x2={xPos(s.predictedHigh)}
                y1={cy}
                y2={cy}
                stroke={
                  isSelected
                    ? s.covered
                      ? 'var(--theme-accent)'
                      : '#991B1B'
                    : s.covered
                      ? 'rgba(var(--theme-accent-rgb), 0.22)'
                      : 'rgba(153,27,27,0.30)'
                }
                strokeWidth={isSelected ? 2.6 : 1.4}
              />
              {isSelected && (
                <circle
                  cx={cx}
                  cy={cy}
                  r="8"
                  fill={s.covered ? 'rgba(var(--theme-accent-rgb), 0.14)' : 'rgba(185,28,28,0.14)'}
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isSelected ? 5 : 3.5}
                fill={s.covered ? 'var(--theme-accent)' : '#B91C1C'}
                stroke={isSelected ? '#FFFFFF' : 'none'}
                strokeWidth={isSelected ? 1.5 : 0}
                fillOpacity={isSelected ? 1 : s.covered ? 0.8 : 0.92}
              >
                <title>
                  {`${s.creatorLabel} · ${s.format} · Actual ${formatViews(s.actualViews)} vs Predicted ${formatViews(s.predictedPoint)} (80%: ${formatViews(s.predictedLow)}–${formatViews(s.predictedHigh)})`}
                </title>
              </circle>
            </g>
          );
        })}
      </svg>
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#0F5132]" />
            Inside 80% interval
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#B91C1C]" />
            Outside 80% interval
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-[#9CA3AF]" />
            Ideal line
          </span>
        </div>
        {clippedCount > 0 && (
          <span className="text-[11px] text-[#6B7280]">
            {clippedCount} breakout post{clippedCount > 1 ? 's' : ''} pinned at top edge ({formatViews(cap)}+)
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Horizontal comparison bars for MAE across models (lower is better).
 */
export function ModelMaeBarChart({
  rows,
}: {
  rows: Array<{ label: string; mae: number; highlight?: boolean }>;
}) {
  const maxMae = Math.max(...rows.map((r) => r.mae), 1);
  return (
    <div className="space-y-4">
      {rows.map((row) => {
        const widthPct = Math.max(4, (row.mae / maxMae) * 100);
        return (
          <div key={row.label} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className={row.highlight ? 'font-medium text-[#111827]' : 'text-[#4B5563]'}>
                {row.label}
              </span>
              <span className="font-mono text-xs tabular-nums text-[#111827]">
                {formatViews(row.mae)} avg error
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#EEF0EC]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  row.highlight ? 'bg-[#0F5132]' : 'bg-[#9CA3AF]'
                }`}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Interactive Portfolio Strategy Frontier plotting 80% Floor (x) vs 80% Upside Ceiling (y)
 * for Conservative, Balanced, Growth, and Most-Followed at the exact same INR budget.
 * Clicking a strategy node switches the active posture immediately.
 */
export function PortfolioFrontierChart({
  points,
  activePosture,
  onSelectPosture,
}: {
  points: FrontierPoint[];
  activePosture: 'conservative' | 'balanced' | 'growth';
  onSelectPosture: (posture: 'conservative' | 'balanced' | 'growth') => void;
}) {
  if (points.length === 0) return null;
  const width = 340;
  const height = 192;
  const pad = { top: 20, right: 26, bottom: 34, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const xs = points.map((p) => p.viewsLow);
  const ys = points.map((p) => p.viewsHigh);
  const xMin = Math.max(0, Math.floor((Math.min(...xs) * 0.8) / 50000) * 50000);
  const xMax = Math.ceil((Math.max(...xs) * 1.14) / 50000) * 50000;
  const yMin = Math.max(0, Math.floor((Math.min(...ys) * 0.8) / 100000) * 100000);
  const yMax = Math.ceil((Math.max(...ys) * 1.12) / 100000) * 100000;

  const xPos = (v: number) => pad.left + ((v - xMin) / Math.max(1, xMax - xMin)) * innerW;
  const yPos = (v: number) => pad.top + (1 - (v - yMin) / Math.max(1, yMax - yMin)) * innerH;

  const orderedSir = ['conservative', 'balanced', 'growth']
    .map((k) => points.find((p) => p.key === k))
    .filter((p): p is FrontierPoint => Boolean(p));

  const frontierLine = orderedSir
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(p.viewsLow).toFixed(1)} ${yPos(p.viewsHigh).toFixed(1)}`)
    .join(' ');

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Portfolio floor versus upside frontier chart">
        {/* Grid */}
        {[0, 0.5, 1].map((t) => {
          const yv = yMin + (yMax - yMin) * t;
          const xv = xMin + (xMax - xMin) * t;
          return (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={yPos(yv)} y2={yPos(yv)} stroke="#ECEFED" strokeWidth="1" />
              <text x={pad.left - 6} y={yPos(yv) + 3.5} textAnchor="end" className="fill-[#6B7280] text-[9.5px] font-mono tabular-nums">
                {formatViews(yv)}
              </text>
              <text x={xPos(xv)} y={height - 17} textAnchor="middle" className="fill-[#6B7280] text-[9.5px] font-mono tabular-nums">
                {formatViews(xv)}
              </text>
            </g>
          );
        })}

        <text x={pad.left + innerW / 2} y={height - 3} textAnchor="middle" className="fill-[#4B5563] text-[9.5px]">
          Safer 80% floor (views) →
        </text>
        <text
          x={12}
          y={pad.top + innerH / 2}
          textAnchor="middle"
          transform={`rotate(-90 12 ${pad.top + innerH / 2})`}
          className="fill-[#4B5563] text-[9.5px]"
        >
          80% upside
        </text>

        {/* Connecting curve through the 3 AI strategies */}
        <path d={frontierLine} fill="none" stroke="var(--theme-accent)" strokeOpacity="0.32" strokeWidth="2" strokeDasharray="3 3" />

        {points.map((p) => {
          const cx = xPos(p.viewsLow);
          const cy = yPos(p.viewsHigh);
          const isMf = p.key === 'most_followed';
          const isActive = p.key === activePosture;
          const labelY = p.key === 'conservative' ? cy + 16 : cy - 10;
          const labelAnchor = cx > width - 85 ? 'end' : cx < pad.left + 32 ? 'start' : 'middle';

          return (
            <g
              key={p.key}
              className={!isMf ? 'cursor-pointer' : undefined}
              onClick={() => {
                if (!isMf) onSelectPosture(p.key as 'conservative' | 'balanced' | 'growth');
              }}
            >
              {isActive && <circle cx={cx} cy={cy} r="10.5" fill="rgba(var(--theme-accent-rgb), 0.16)" />}
              <circle
                cx={cx}
                cy={cy}
                r={isActive ? 6 : isMf ? 4.5 : 5}
                fill={isMf ? '#9CA3AF' : isActive ? 'var(--theme-accent)' : '#FFFFFF'}
                stroke={isMf ? '#6B7280' : 'var(--theme-accent)'}
                strokeWidth="2"
              >
                <title>
                  {`${p.label}: ${formatViews(p.viewsLow)}–${formatViews(p.viewsHigh)} views · ${formatInr(p.costPer1kViews)}/1K · ${p.creatorCount} creators (${p.totalPosts} posts)`}
                </title>
              </circle>
              <text
                x={cx}
                y={labelY}
                textAnchor={labelAnchor}
                className={`text-[9.5px] ${
                  isActive ? 'fill-[#0F5132] font-semibold' : isMf ? 'fill-[#6B7280]' : 'fill-[#374151]'
                }`}
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Creator-level historical pre-cutoff post timeline with median line, outlier spike markers,
 * and forward 80% split-conformal forecast band plotted past the cutoff divider.
 */
export function CreatorHistoryChart({ history }: { history: CreatorHistoryResponse }) {
  const width = 560;
  const height = 166;
  const pad = { top: 20, right: 20, bottom: 26, left: 44 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const posts = history.posts.slice(-24);
  if (posts.length === 0) return null;

  const allVals = [
    ...posts.map((p) => p.views),
    history.usualMedianViews,
    history.predictedViewsLow,
    history.predictedViewsHigh,
  ];
  const maxVal = Math.max(20000, Math.ceil((Math.max(...allVals) * 1.1) / 10000) * 10000);
  const histW = innerW * 0.78;
  const xPos = (i: number) => pad.left + (i / Math.max(1, posts.length - 1)) * histW;
  const yPos = (v: number) => pad.top + (1 - Math.min(maxVal, Math.max(0, v)) / maxVal) * innerH;

  const cutoffX = pad.left + histW + 10;
  const fcastCenterX = cutoffX + (width - pad.right - cutoffX) * 0.52;
  const yTicks = [0, Math.round(maxVal / 2), maxVal];

  const linePath = posts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xPos(i).toFixed(1)} ${yPos(p.views).toFixed(1)}`)
    .join(' ');

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label={`Historical post views and 80% forecast band for ${history.creatorLabel}`}>
        {yTicks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={yPos(t)} y2={yPos(t)} stroke="#ECEFED" strokeWidth="1" />
            <text x={pad.left - 6} y={yPos(t) + 3.5} textAnchor="end" className="fill-[#6B7280] text-[9.5px] font-mono tabular-nums">
              {formatViews(t)}
            </text>
          </g>
        ))}

        {/* Usual median horizontal line */}
        <line
          x1={pad.left}
          x2={width - pad.right}
          y1={yPos(history.usualMedianViews)}
          y2={yPos(history.usualMedianViews)}
          stroke="#6B7280"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text x={pad.left + 4} y={Math.max(pad.top + 8, yPos(history.usualMedianViews) - 4)} className="fill-[#4B5563] text-[9px] font-mono">
          median {formatViews(history.usualMedianViews)}
        </text>

        {/* Cutoff divider */}
        <line x1={cutoffX} x2={cutoffX} y1={pad.top} y2={height - pad.bottom} stroke="#CBD1C9" strokeDasharray="3 2" strokeWidth="1" />
        <text x={cutoffX} y={pad.top - 6} textAnchor="middle" className="fill-[#6B7280] text-[9px] font-mono">
          cutoff
        </text>
        <text x={fcastCenterX} y={pad.top - 6} textAnchor="middle" className="fill-[#0F5132] text-[9px] font-mono font-medium">
          80% forecast
        </text>

        {/* Historical trend path */}
        <path d={linePath} fill="none" stroke="#9CA3AF" strokeOpacity="0.6" strokeWidth="1.4" />

        {/* Historical post dots */}
        {posts.map((p, i) => {
          const cx = xPos(i);
          const cy = yPos(p.views);
          const isSpike = p.isOutlierSpike;
          const color = isSpike ? '#B45309' : p.isSponsored ? '#64748B' : 'var(--theme-accent)';
          return (
            <circle
              key={p.postId}
              cx={cx}
              cy={cy}
              r={isSpike ? 4.4 : 3.2}
              fill={p.isSponsored && !isSpike ? '#FFFFFF' : color}
              stroke={color}
              strokeWidth={p.isSponsored || isSpike ? 1.8 : 0}
            >
              <title>
                {`${p.postDate} · ${p.format}${p.isSponsored ? ' (sponsored)' : ''} · ${formatViews(p.views)} views · ${p.engRatePct}% ER${isSpike ? ' · Outlier check' : ''}`}
              </title>
            </circle>
          );
        })}

        {/* Forward 80% split-conformal forecast interval bar */}
        <rect
          x={fcastCenterX - 18}
          y={yPos(history.predictedViewsHigh)}
          width={36}
          height={Math.max(4, yPos(history.predictedViewsLow) - yPos(history.predictedViewsHigh))}
          rx={4}
          fill={history.auditStatus === 'clear' ? 'rgba(var(--theme-accent-rgb), 0.18)' : 'rgba(217,119,6,0.20)'}
          stroke={history.auditStatus === 'clear' ? 'var(--theme-accent)' : '#B45309'}
          strokeWidth="1"
          strokeOpacity="0.55"
        />
        <line
          x1={fcastCenterX - 18}
          x2={fcastCenterX + 18}
          y1={yPos(history.predictedViewsPoint)}
          y2={yPos(history.predictedViewsPoint)}
          stroke={history.auditStatus === 'clear' ? 'var(--theme-accent)' : '#B45309'}
          strokeWidth="2.4"
        />
        <text x={fcastCenterX} y={height - 10} textAnchor="middle" className="fill-[#0F5132] text-[9.5px] font-mono">
          {formatViews(history.predictedViewsPoint)}
        </text>
        <text x={pad.left} y={height - 10} textAnchor="start" className="fill-[#6B7280] text-[9.5px] font-mono">
          {posts[0].postDate.slice(5)}
        </text>
        <text x={pad.left + histW} y={height - 10} textAnchor="end" className="fill-[#6B7280] text-[9.5px] font-mono">
          {posts[posts.length - 1].postDate.slice(5)}
        </text>
      </svg>

      <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[10.5px] text-[#6B7280]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#0F5132]" />
          Organic post
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full border-[1.5px] border-[#64748B] bg-white" />
          Sponsored post
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[#B45309]" />
          Outlier spike
        </span>
        <span className="ml-auto font-mono text-[10.5px] tabular-nums text-[#374151]">
          {posts.length} pre-cutoff posts · {history.comparableFormatPosts} comparable {history.recommendedFormat}s
        </span>
      </div>
    </div>
  );
}

/**
 * Side-by-side comparison bars for Same-Budget Historical Backtest (Spend It Right vs Most-Followed).
 */
export function BacktestCompareChart({ backtest }: { backtest: ValidationMetrics['backtest'] }) {
  const rows = [
    {
      label: 'Realized views (higher is better)',
      sirVal: backtest.spendItRight.realizedViews,
      mfVal: backtest.mostFollowed.realizedViews,
      sirText: formatViews(backtest.spendItRight.realizedViews),
      mfText: formatViews(backtest.mostFollowed.realizedViews),
      badge:
        backtest.mostFollowed.realizedViews > 0
          ? `${(backtest.spendItRight.realizedViews / backtest.mostFollowed.realizedViews).toFixed(1)}× views`
          : formatSignedPct(backtest.viewsGainPct),
    },
    {
      label: 'Realized engagements (higher is better)',
      sirVal: backtest.spendItRight.realizedEngagements,
      mfVal: backtest.mostFollowed.realizedEngagements,
      sirText: formatViews(backtest.spendItRight.realizedEngagements),
      mfText: formatViews(backtest.mostFollowed.realizedEngagements),
      badge:
        backtest.mostFollowed.realizedEngagements > 0
          ? `${(backtest.spendItRight.realizedEngagements / backtest.mostFollowed.realizedEngagements).toFixed(1)}× eng.`
          : formatSignedPct(backtest.engGainPct),
    },
    {
      label: 'Cost per 1K views / CPM (lower is better)',
      sirVal: backtest.spendItRight.costPer1kViews,
      mfVal: backtest.mostFollowed.costPer1kViews,
      sirText: formatInr(backtest.spendItRight.costPer1kViews),
      mfText: formatInr(backtest.mostFollowed.costPer1kViews),
      badge:
        backtest.cpmReductionPct >= 0
          ? `${backtest.cpmReductionPct}% lower`
          : `${Math.abs(backtest.cpmReductionPct)}% higher`,
    },
  ];

  return (
    <div className="space-y-4">
      {rows.map((r) => {
        const maxV = Math.max(r.sirVal, r.mfVal, 1);
        const sirPct = Math.max(4, (r.sirVal / maxV) * 100);
        const mfPct = Math.max(4, (r.mfVal / maxV) * 100);
        return (
          <div key={r.label} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-[#111827]">{r.label}</span>
              <span className="rounded bg-[#ECF4EF] px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-[#0F5132]">
                {r.badge}
              </span>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2.5 text-[11px]">
                <span className="w-24 shrink-0 text-[#0F5132] font-medium">Spend It Right</span>
                <div className="flex-1 h-2.5 rounded-full bg-[#EEF0EC]">
                  <div className="h-full rounded-full bg-[#0F5132] transition-all duration-500" style={{ width: `${sirPct}%` }} />
                </div>
                <span className="w-16 shrink-0 text-right font-mono tabular-nums text-[#111827]">{r.sirText}</span>
              </div>
              <div className="flex items-center gap-2.5 text-[11px]">
                <span className="w-24 shrink-0 text-[#6B7280]">Most-followed</span>
                <div className="flex-1 h-2.5 rounded-full bg-[#EEF0EC]">
                  <div className="h-full rounded-full bg-[#9CA3AF] transition-all duration-500" style={{ width: `${mfPct}%` }} />
                </div>
                <span className="w-16 shrink-0 text-right font-mono tabular-nums text-[#4B5563]">{r.mfText}</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Horizontal coverage bars comparing each format & sample tier against the 80% target line.
 */
export function CalibrationCoverageBars({
  items,
  targetPct = 80,
}: {
  items: Array<{ label: string; count: number; coveragePct: number; highlight?: boolean }>;
  targetPct?: number;
}) {
  return (
    <div className="space-y-2.5">
      {items.map((item) => {
        const clamped = Math.max(0, Math.min(100, item.coveragePct));
        const isGood = Math.abs(item.coveragePct - targetPct) <= 8;
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-[11.5px]">
              <span className={item.highlight ? 'font-medium text-[#111827]' : 'capitalize text-[#374151]'}>
                {item.label} <span className="font-mono text-[10.5px] text-[#6B7280]">(n={item.count})</span>
              </span>
              <span className={`font-mono tabular-nums ${isGood ? 'text-[#0F5132]' : 'text-[#92400E]'}`}>
                {item.coveragePct}%
              </span>
            </div>
            <div className="relative h-2 w-full rounded-full bg-[#ECEFED]">
              <div
                className={`h-full rounded-full transition-all duration-500 ${isGood ? 'bg-[#0F5132]' : 'bg-[#D97706]'}`}
                style={{ width: `${clamped}%` }}
              />
              <div
                className="absolute -top-0.5 -bottom-0.5 w-[1.5px] bg-[#111827]/70"
                style={{ left: `${targetPct}%` }}
                title={`Target ${targetPct}%`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
