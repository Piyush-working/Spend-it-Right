import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  FileText,
  Loader2,
  Minus,
  Pin,
  Plus,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import type {
  CampaignIntent,
  CampaignPlan,
  CopilotTurn,
  CreatorHistoryResponse,
  DisagreementPolicy,
  EngineSnapshot,
  FrontierPoint,
  PlanDisagreement,
} from '../../shared/types';
import {
  exportPlanToCsv,
  exportPlanToJson,
  formatInr,
  formatInrCompact,
  formatPlanBriefText,
  formatSignedPct,
  formatViews,
} from '../lib/format';
import {
  BudgetAllocationBar,
  CalibrationTargetGauge,
  CreatorHistoryChart,
  IntervalBar,
  PortfolioFrontierChart,
  Sparkline,
} from './Charts';
import { TiltSurface } from './MotionPrimitives';

const SAMPLE_BRIEFS = [
  {
    label: 'College sunscreen launch · ₹10L',
    text: 'We are launching a lightweight sunscreen for college students and we have ₹10 lakh.',
  },
  {
    label: 'Zero-sugar cold brew · ₹7.5L',
    text: 'We want to introduce a zero-sugar cold brew drink to campus audiences with ₹7.5 lakh, focused on engagement.',
  },
  {
    label: 'Minimalist sneakers · ₹12L',
    text: 'Launch a minimalist everyday sneaker line for young professionals with ₹12 lakh and prioritize reliable reach.',
  },
];

const QUICK_PUSHBACKS = [
  'Cut the budget to ₹6,00,000',
  'Why not Creator 01?',
  'Swap Creator 01 for Creator 04',
  'Compare postures',
  'What are the rising topics?',
];

const POLICY_OPTIONS: Array<{ value: DisagreementPolicy; label: string }> = [
  { value: 'pilot_cap', label: 'Pilot cap' },
  { value: 'hold', label: 'Hold pending check' },
  { value: 'include_full', label: 'Include full' },
  { value: 'exclude', label: 'Exclude' },
];

const TRACE_STEPS = [
  'Trend Scout forecasting 8 topics (damped Holt)',
  'Influencer Intel scoring creators with 80% conformal ranges',
  'Campaign Auditor running MAD outlier checks',
  'Arbitrating disagreements into one budget plan',
];

interface PlannerViewProps {
  snapshot: EngineSnapshot;
  plan: CampaignPlan | null;
  previousPlan: CampaignPlan | null;
  isPlanAPinned: boolean;
  turns: CopilotTurn[];
  aiWarning?: string;
  approvedAt: string | null;
  isCreating: boolean;
  isReplying: boolean;
  errorMsg: string | null;
  onCreatePlan: (goal: string) => void;
  onReplanDirect: (patch: Partial<CampaignIntent>, noteText?: string) => void;
  onFollowup: (message: string) => void;
  onPinPlanA: () => void;
  onUnpinPlanA: () => void;
  onRevertPlan: () => void;
  onApprovePlan: () => void;
  onResetBrief: () => void;
  onOpenReport: () => void;
  onOpenValidation: () => void;
}

export function PlannerView({
  snapshot,
  plan,
  previousPlan,
  isPlanAPinned,
  turns,
  aiWarning,
  approvedAt,
  isCreating,
  isReplying,
  errorMsg,
  onCreatePlan,
  onReplanDirect,
  onFollowup,
  onPinPlanA,
  onUnpinPlanA,
  onRevertPlan,
  onApprovePlan,
  onResetBrief,
  onOpenReport,
  onOpenValidation,
}: PlannerViewProps) {
  const [briefInput, setBriefInput] = useState(SAMPLE_BRIEFS[0].text);
  const [followupInput, setFollowupInput] = useState('');
  const [expandedCreatorId, setExpandedCreatorId] = useState<string | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [showCompare, setShowCompare] = useState(true);
  const [activeBrief, setActiveBrief] = useState<PlanDisagreement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [seenTurnCount, setSeenTurnCount] = useState(turns.length);
  const [traceStage, setTraceStage] = useState(0);

  // Interactive frontier & creator history cache
  const [frontierPoints, setFrontierPoints] = useState<FrontierPoint[]>([]);
  const [historyCache, setHistoryCache] = useState<Record<string, CreatorHistoryResponse>>({});
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);

  // Smooth debounced budget slider value
  const [draftBudget, setDraftBudget] = useState<number>(plan?.intent.budgetInr ?? 1000000);
  const budgetDebounceRef = useRef<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (plan) setDraftBudget(plan.intent.budgetInr);
  }, [plan?.intent.budgetInr]);

  useEffect(() => {
    return () => {
      if (budgetDebounceRef.current) window.clearTimeout(budgetDebounceRef.current);
    };
  }, []);

  // Animate 4-step pipeline trace during plan creation
  useEffect(() => {
    if (!isCreating) {
      setTraceStage(0);
      return;
    }
    setTraceStage(1);
    const t1 = window.setTimeout(() => setTraceStage(2), 180);
    const t2 = window.setTimeout(() => setTraceStage(3), 380);
    const t3 = window.setTimeout(() => setTraceStage(4), 560);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [isCreating]);

  // Load interactive Risk/Reward Strategy Frontier whenever intent budget/topics/policy change
  const frontierKey = plan
    ? `${plan.intent.budgetInr}|${plan.intent.objective}|${plan.intent.disagreementPolicy}|${plan.intent.inferredTopics.join(',')}|${(plan.intent.excludedCreatorIds || []).join(',')}|${(plan.intent.pinnedCreatorIds || []).join(',')}|${snapshot.postCount}`
    : '';

  useEffect(() => {
    if (!plan) {
      setFrontierPoints([]);
      return;
    }
    const ctrl = new AbortController();
    fetch('/api/plan/frontier', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent: plan.intent }),
      signal: ctrl.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.points) setFrontierPoints(data.points as FrontierPoint[]);
      })
      .catch(() => {
        // Ignore aborted requests
      });
    return () => ctrl.abort();
  }, [frontierKey]);

  // Reset cached creator history if dataset changes
  useEffect(() => {
    setHistoryCache({});
  }, [snapshot.postCount, snapshot.cutoffDate]);

  // Lazy-fetch pre-cutoff history when manager expands a creator row
  useEffect(() => {
    if (!expandedCreatorId || historyCache[expandedCreatorId]) return;
    let active = true;
    setLoadingHistoryId(expandedCreatorId);
    fetch(`/api/creators/${encodeURIComponent(expandedCreatorId)}/history`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.history) {
          setHistoryCache((prev) => ({ ...prev, [expandedCreatorId]: data.history as CreatorHistoryResponse }));
        }
      })
      .finally(() => {
        if (active) setLoadingHistoryId((curr) => (curr === expandedCreatorId ? null : curr));
      });
    return () => {
      active = false;
    };
  }, [expandedCreatorId, historyCache]);

  // Auto-scroll Co-Pilot messages & track unread count
  useEffect(() => {
    if (chatOpen) {
      setSeenTurnCount(turns.length);
      chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [chatOpen, turns.length, isReplying]);

  // Keyboard shortcut: Esc closes open modal/chat drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeBrief) setActiveBrief(null);
        else if (chatOpen) setChatOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeBrief, chatOpen]);

  const unreadCount = chatOpen ? 0 : Math.max(0, turns.length - seenTurnCount);

  const handleBudgetSliderChange = (nextVal: number) => {
    setDraftBudget(nextVal);
    if (budgetDebounceRef.current) window.clearTimeout(budgetDebounceRef.current);
    budgetDebounceRef.current = window.setTimeout(() => {
      onReplanDirect({ budgetInr: nextVal });
    }, 160);
  };

  const handleAdjustCreatorPosts = (creatorId: string, creatorLabel: string, nextCount: number) => {
    if (!plan) return;
    const safeCount = Math.max(0, Math.min(4, nextCount));
    const nextManual = { ...(plan.intent.manualPostCounts || {}), [creatorId]: safeCount };
    onReplanDirect(
      {
        manualPostCounts: nextManual,
        excludedCreatorIds:
          safeCount === 0
            ? Array.from(new Set([...(plan.intent.excludedCreatorIds || []), creatorId]))
            : (plan.intent.excludedCreatorIds || []).filter((id) => id !== creatorId),
      },
      safeCount === 0
        ? `Removed ${creatorLabel} from the plan.`
        : `Adjusted ${creatorLabel} to ${safeCount} post${safeCount === 1 ? '' : 's'}.`
    );
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2200);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleBriefSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!briefInput.trim() || isCreating) return;
    onCreatePlan(briefInput.trim());
  };

  const handleFollowupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!followupInput.trim() || isReplying) return;
    const msg = followupInput.trim();
    setFollowupInput('');
    onFollowup(msg);
  };

  // ---------- STATE A: Goal-First Executive Entry (Zero Forms, Zero Filters) ----------
  if (!plan) {
    const risingTopics = [...snapshot.trends]
      .sort((a, b) => b.forecastGrowthPct - a.forecastGrowthPct)
      .slice(0, 3);
    const bt = snapshot.validation.backtest;

    return (
      <div className="animate-rise">
        {/* Hero Band: Balanced 2-column editorial split */}
        <section className="mx-auto max-w-[1280px] px-4 sm:px-6 pt-8 sm:pt-14 pb-12 sm:pb-16">
          <div className="grid items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Column: Editorial Headline + Brief Composer */}
            <div className="flex flex-col justify-center lg:col-span-7">
              <p className="text-xs font-medium tracking-[0.01em] text-[#4B5563]">
                AI-native creator planning · Planning cutoff {snapshot.cutoffDate} · {snapshot.creatorCount} anonymized accounts
              </p>
              <h1 className="mt-4 font-display text-[clamp(2.2rem,4.4vw,3.65rem)] leading-[1.06] tracking-[-0.025em] text-[#111827] [text-wrap:balance]">
                Decide where the creator budget goes before you spend it.
              </h1>
              <p className="mt-5 max-w-xl text-[15.5px] leading-[1.68] text-[#4B5563]">
                Describe your launch and budget in plain language. Three trained specialist agents forecast rising
                topics, predict post performance with an 80% uncertainty range, and flag signals to check before
                approving a single rupee.
              </p>

              <form
                onSubmit={handleBriefSubmit}
                className="mt-8 rounded-2xl border border-[#DCE1DA] bg-white p-4 sm:p-5 card-elevated"
              >
                <label htmlFor="campaign-goal-input" className="block text-xs font-semibold text-[#111827]">
                  Campaign goal & budget
                </label>
                <textarea
                  id="campaign-goal-input"
                  rows={3}
                  value={briefInput}
                  onChange={(e) => setBriefInput(e.target.value)}
                  placeholder="Example: We are launching a sunscreen for college students and we have ₹10 lakh. (Bonus points for zero guesswork.)"
                  className="mt-2 w-full resize-none rounded-xl border border-[#E2E5E0] bg-[#FAFBF9] px-4 py-3 text-[15px] leading-relaxed text-[#111827] placeholder:text-[#6B7280] focus:border-[#0F5132] focus:bg-white focus:outline-none transition-colors"
                />

                <div className="mt-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-xs text-[#6B7280]">
                    No 14-filter search forms. We’ll skip the spreadsheet therapy and bring the math.
                  </span>
                  <button
                    type="submit"
                    disabled={isCreating || briefInput.trim().length < 6}
                    className="btn-tactile inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F5132] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0B3D26] disabled:opacity-50 whitespace-nowrap"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Building plan…
                      </>
                    ) : (
                      <>
                        Build spending plan
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>

                {isCreating && (
                  <div className="mt-4 rounded-xl border border-[#DCE1DA] bg-[#FAFBF9] p-3.5 space-y-2.5 animate-rise">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2E5E0]">
                      <div
                        className="skeleton-shimmer h-full rounded-full transition-all duration-300 ease-out"
                        style={{
                          width: `${Math.min(100, Math.max(18, (traceStage / TRACE_STEPS.length) * 100))}%`,
                          backgroundImage: 'linear-gradient(90deg, var(--theme-accent), var(--theme-accent-mid), var(--theme-metal))',
                        }}
                      />
                    </div>
                    <p className="text-[11px] italic text-[#6B7280]">
                      Three models are politely debating your rupees…
                    </p>
                    {TRACE_STEPS.map((step, idx) => {
                      const done = traceStage > idx + 1;
                      const active = traceStage === idx + 1;
                      return (
                        <div
                          key={step}
                          className={`flex items-center gap-2.5 text-xs rounded-lg px-2 py-1 transition-all duration-200 ${
                            active ? 'skeleton-shimmer bg-white border border-[#DCE1DA]' : ''
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-transform duration-200 ${
                              done
                                ? 'bg-[#0F5132] text-white scale-100'
                                : active
                                  ? 'border border-[#0F5132] bg-[#ECF4EF] text-[#0F5132] scale-105'
                                  : 'border border-[#CBD1C9] bg-white'
                            }`}
                          >
                            {done ? (
                              <Check className="h-2.5 w-2.5" />
                            ) : active ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : null}
                          </span>
                          <span className={done || active ? 'text-[#111827] font-medium' : 'text-[#6B7280]'}>
                            {step}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {errorMsg && (
                  <p className="mt-3 rounded-lg border border-[#F5C6C6] bg-[#FDF2F2] px-3 py-2 text-sm text-[#991B1B]">
                    {errorMsg}
                  </p>
                )}
              </form>

              {/* Starter briefs */}
              <div className="mt-5">
                <p className="text-xs font-medium text-[#6B7280]">Short on coffee? Pick a starting brief</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SAMPLE_BRIEFS.map((b) => (
                    <button
                      key={b.label}
                      type="button"
                      onClick={() => setBriefInput(b.text)}
                      className="min-h-[38px] rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#0F5132] hover:bg-[#ECF4EF]/40 hover:text-[#0F5132] hover:shadow-sm active:translate-y-0 active:scale-[0.97] whitespace-nowrap"
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Live Data Proof Brief Artifact (3D tilt + cursor spotlight) */}
            <TiltSurface className="flex flex-col justify-between rounded-2xl border border-[#DCE1DA] bg-white p-6 sm:p-7 card-elevated lg:col-span-5">
              <div>
                <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4">
                  <span className="text-xs font-semibold text-[#111827]">Live engine snapshot</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                    {snapshot.postCount} posts
                  </span>
                </div>

                {/* Top rising topics with real sparklines */}
                <div className="mt-5">
                  <p className="text-xs text-[#6B7280]">Fastest-rising topics (4-week Holt forecast)</p>
                  <div className="mt-3 divide-y divide-[#F0F2EF]">
                    {risingTopics.map((t) => (
                      <div key={t.topicId} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#111827] truncate">{t.shortLabel}</p>
                          <p className="text-[11px] text-[#6B7280]">{t.confidenceLabel} confidence</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <Sparkline
                            values={t.historicalWeekly.slice(-10).map((d) => d.index)}
                            tone={t.momentumState === 'rising' ? 'emerald' : 'slate'}
                          />
                          <span className="w-14 text-right font-mono text-xs font-medium tabular-nums text-[#0F5132]">
                            {formatSignedPct(t.forecastGrowthPct)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Live Calibration Gauge */}
                <div className="mt-6 border-t border-[#ECEFED] pt-5">
                  <CalibrationTargetGauge
                    empiricalPct={snapshot.validation.calibration.empiricalCoveragePct}
                    targetPct={80}
                  />
                </div>
              </div>

              {/* Backtest summary strip */}
              <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#ECEFED] pt-5">
                <div>
                  <p className="text-[11px] text-[#6B7280]">Backtest vs most-followed</p>
                  <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#0F5132]">
                    {bt.viewsGainPct >= 0 && bt.mostFollowed.realizedViews > 0
                      ? `${(bt.spendItRight.realizedViews / bt.mostFollowed.realizedViews).toFixed(1)}× views`
                      : `${bt.cpmReductionPct}% lower CPM`}
                  </p>
                  <p className="text-[11px] text-[#4B5563]">
                    {bt.viewsGainPct >= 0
                      ? `${formatViews(bt.spendItRight.realizedViews)} vs ${formatViews(bt.mostFollowed.realizedViews)}`
                      : `${formatInr(bt.spendItRight.costPer1kViews)} vs ${formatInr(bt.mostFollowed.costPer1kViews)}`}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280]">Test-set MAE vs heuristic</p>
                  <p className="mt-1 font-mono text-xl font-medium tabular-nums text-[#111827]">
                    {formatViews(snapshot.validation.modelComparison[0]?.maeViews || 0)}
                  </p>
                  <p className="text-[11px] text-[#4B5563]">
                    vs {formatViews(snapshot.validation.modelComparison[1]?.maeViews || 0)} recent avg
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenValidation}
                className="mt-5 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E2E5E0] bg-[#FAFBF9] px-4 py-2 text-xs font-medium text-[#111827] transition-all duration-150 hover:-translate-y-0.5 hover:border-[#0F5132] hover:bg-[#ECF4EF]/45 hover:text-[#0F5132] active:translate-y-0 active:scale-[0.98]"
              >
                Inspect all 4 validation checks
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </TiltSurface>
          </div>
        </section>

        {/* High-Contrast Dark Obsidian Band: 3 Specialist Agents */}
        <section className="surface-obsidian border-y border-[#1B2B24] text-[#F3F5F4]">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 py-14 sm:py-18">
            <div className="max-w-2xl">
              <p className="text-xs font-medium tracking-[0.02em] text-[#9CC7B0]">
                Behind one clear recommendation
              </p>
              <h2 className="mt-2.5 font-display text-[clamp(1.75rem,3vw,2.4rem)] leading-[1.12] tracking-[-0.02em] text-white [text-wrap:balance]">
                Three specialist agents debate the spend so you do not have to guess.
              </h2>
            </div>

            <div className="mt-10 grid gap-6 md:grid-cols-3">
              <article className="flex flex-col justify-between rounded-2xl border border-[#23332C] bg-[#15211C]/80 p-6">
                <div>
                  <p className="font-mono text-xs text-[#8CC5A6]">01 · Trend Scout</p>
                  <h3 className="mt-2.5 font-display text-xl text-white">Forecasts rising demand</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#B9C5BE]">
                    Applies damped Holt exponential smoothing on weekly pre-cutoff topic medians to separate lasting
                    spring and campus growth from fading hype before you book.
                  </p>
                </div>
                <p className="mt-6 border-t border-[#23332C] pt-3.5 font-mono text-[11px] text-[#8CC5A6]">
                  4-week damped trajectory · {snapshot.trends.length} topics
                </p>
              </article>

              <article className="flex flex-col justify-between rounded-2xl border border-[#23332C] bg-[#15211C]/80 p-6">
                <div>
                  <p className="font-mono text-xs text-[#8CC5A6]">02 · Influencer Intel</p>
                  <h3 className="mt-2.5 font-display text-xl text-white">Predicts lift with range</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#B9C5BE]">
                    Trains Ridge regression on {snapshot.validation.trainPosts} older posts in log-lift space, then
                    calibrates split-conformal 80% intervals so low-sample creators show honestly wider bands.
                  </p>
                </div>
                <p className="mt-6 border-t border-[#23332C] pt-3.5 font-mono text-[11px] text-[#8CC5A6]">
                  {snapshot.validation.calibration.empiricalCoveragePct}% empirical coverage on later posts
                </p>
              </article>

              <article className="flex flex-col justify-between rounded-2xl border border-[#23332C] bg-[#15211C]/80 p-6">
                <div>
                  <p className="font-mono text-xs text-[#8CC5A6]">03 · Campaign Auditor</p>
                  <h3 className="mt-2.5 font-display text-xl text-white">Flags checks before spend</h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#B9C5BE]">
                    Uses robust MAD Z-scores across engagement ratios, spikes, and comment variety. When agents
                    disagree, it surfaces a pilot-cap decision rather than hiding the conflict.
                  </p>
                </div>
                <p className="mt-6 border-t border-[#23332C] pt-3.5 font-mono text-[11px] text-[#8CC5A6]">
                  Signals to verify · Never accusations
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Quiet Methodology & Trust Strip */}
        <section className="mx-auto max-w-[1280px] px-4 sm:px-6 py-12 sm:py-16">
          <div className="grid gap-8 md:grid-cols-3 border-b border-[#E2E5E0] pb-12">
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">Zero invented numbers</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
                Language understanding interprets your brief and plain-language pushback, while every rupee, view range,
                and percentage is computed deterministically by the trained models.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">Adapts when you disagree</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
                Ask why a creator was skipped, cut your budget from ₹10L to ₹6L, or switch audit policy from pilot cap
                to hold—and immediately see the exact plan diff.
              </p>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">Privacy & transparency first</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4B5563]">
                All creator profiles are anonymized (Creator 01–24), simulated INR rates are clearly labeled, and every
                model limitation is published openly in Validation.
              </p>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ---------- STATE B: Active Plan & Replanning Co-Pilot ----------
  const maxBarScale = Math.max(
    ...plan.selected.map((s) => Math.max(s.predViewsHigh, s.usualMedianViews)),
    100000
  );

  const selectedTopicLabels = plan.intent.inferredTopics
    .map((tid) => snapshot.topics.find((t) => t.id === tid)?.shortLabel || tid)
    .join(', ');

  return (
    <div className="mx-auto max-w-[1360px] px-4 sm:px-6 py-6 sm:py-8 animate-rise">
      {/* Header brief summary */}
      <div className="flex flex-col gap-4 border-b border-[#E2E5E0] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
            <span>{plan.planId}</span>
            <span aria-hidden="true">·</span>
            <span>Cutoff {plan.cutoffDate}</span>
            <span aria-hidden="true">·</span>
            <span>Topics: {selectedTopicLabels}</span>
            <span aria-hidden="true">·</span>
            <span>{snapshot.isCustomDataset ? 'Custom uploaded data' : 'Simulated INR rates'}</span>
            {approvedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#0F5132]">Approved {new Date(approvedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </>
            )}
          </div>
          <h1 className="mt-2 font-display text-[clamp(1.6rem,2.6vw,2.2rem)] leading-[1.16] tracking-[-0.015em] text-[#111827] [text-wrap:balance]">
            “{plan.intent.summary}”
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">
            Audience: {plan.intent.audienceSummary} · Preferred formats: {plan.intent.preferredFormats.join(', ')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetBrief}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:border-[#CBD1C9] whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New brief
          </button>
          <button
            type="button"
            onClick={() => handleCopyText(formatPlanBriefText(plan), 'exec-brief')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:border-[#0F5132] hover:text-[#0F5132] whitespace-nowrap"
          >
            {copiedId === 'exec-brief' ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#0F5132]" />
                Copied brief
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy brief
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => exportPlanToCsv(plan)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:border-[#CBD1C9] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={onOpenReport}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:border-[#CBD1C9] whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            5-page report
          </button>
          <button
            type="button"
            onClick={onApprovePlan}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3D26] whitespace-nowrap"
          >
            <Check className="h-3.5 w-3.5" />
            {approvedAt ? 'Re-approve plan' : 'Approve plan'}
          </button>
        </div>
      </div>

      {aiWarning && (
        <div className="mt-4 rounded-lg border border-[#F3D9A4] bg-[#FEF7E6] px-4 py-2.5 text-xs text-[#92400E]">
          {aiWarning}
        </div>
      )}

      {/* Full-width KPI Summary Strip */}
      <div className="mt-6 grid grid-cols-2 gap-x-4 sm:gap-x-8 gap-y-5 border-b border-[#E2E5E0] pb-6 lg:grid-cols-4">
        <div>
          <p className="text-xs text-[#6B7280]">Allocated budget</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#111827]">
            {formatInr(plan.totals.allocatedInr)}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[#4B5563] tabular-nums">
            of {formatInrCompact(plan.totals.budgetInr)} · {plan.totals.totalPosts} posts
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B7280]">Expected views (80%)</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#111827]">
            {formatViews(plan.totals.viewsPoint)}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[#4B5563] tabular-nums">
            {formatViews(plan.totals.viewsLow)} – {formatViews(plan.totals.viewsHigh)}
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B7280]">Expected engagements</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#111827]">
            {formatViews(plan.totals.engPoint)}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[#4B5563] tabular-nums">
            {formatViews(plan.totals.engLow)} – {formatViews(plan.totals.engHigh)}
          </p>
        </div>

        <div>
          <p className="text-xs text-[#6B7280]">Cost per 1K views</p>
          <p className="mt-1 font-mono text-xl sm:text-2xl font-medium tabular-nums text-[#111827]">
            {formatInr(plan.totals.costPer1kViewsPoint)}
          </p>
          <p className="mt-1 text-[11px] sm:text-xs text-[#0F5132] tabular-nums">
            {plan.vsMostFollowed.mostFollowed.predictedViewsPoint > 0
              ? `${(plan.totals.viewsPoint / plan.vsMostFollowed.mostFollowed.predictedViewsPoint).toFixed(1)}× views vs most-followed`
              : `${formatSignedPct(plan.vsMostFollowed.viewsDeltaPct)} vs most-followed`}
          </p>
        </div>

        {/* Full-width CFO visual allocation strip */}
        <div className="col-span-2 lg:col-span-4 pt-2">
          <BudgetAllocationBar
            selected={plan.selected}
            budgetInr={plan.totals.budgetInr}
            reserveInr={plan.totals.reserveInr}
          />
        </div>
      </div>

      {/* 3-Agent Live Verdict Strip */}
      {(() => {
        const bookedTopicIds = Array.from(new Set(plan.selected.map((s) => s.topicId)));
        const bookedTrends = snapshot.trends.filter((t) => bookedTopicIds.includes(t.topicId));
        const avgTrendGrowth =
          bookedTrends.length > 0
            ? bookedTrends.reduce((sum, t) => sum + t.forecastGrowthPct, 0) / bookedTrends.length
            : 0;
        const lowSampleCount = plan.selected.filter((s) => s.comparableFormatPosts < 7).length;
        const clearCount = plan.selected.filter((s) => s.auditStatus === 'clear').length;
        const verifyCount = plan.selected.filter((s) => s.auditStatus !== 'clear').length;
        const heldFlaggedCount = plan.skipped.filter((s) => s.auditStatus === 'flag').length;

        return (
          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E5E0] bg-white px-4 py-3 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-[#0F5132]">01 · Trend Scout</p>
                <p className="mt-0.5 text-xs text-[#374151] truncate">
                  {bookedTrends.map((t) => t.shortLabel).slice(0, 2).join(', ') || 'Matched topics'}
                </p>
              </div>
              <span className="font-mono text-sm font-medium tabular-nums text-[#0F5132] shrink-0">
                {formatSignedPct(avgTrendGrowth)} avg
              </span>
            </div>

            <div className="rounded-xl border border-[#E2E5E0] bg-white px-4 py-3 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-[#0F5132]">02 · Influencer Intel</p>
                <p className="mt-0.5 text-xs text-[#374151] truncate">
                  {snapshot.validation.calibration.empiricalCoveragePct}% coverage · {lowSampleCount} emerging
                </p>
              </div>
              <span className="font-mono text-sm font-medium tabular-nums text-[#111827] shrink-0">
                {formatSignedPct(plan.totals.weightedLiftPct)} lift
              </span>
            </div>

            <div className="rounded-xl border border-[#E2E5E0] bg-white px-4 py-3 flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-[0.04em] text-[#92400E]">03 · Campaign Auditor</p>
                <p className="mt-0.5 text-xs text-[#374151] truncate">
                  {clearCount} clear · {verifyCount} pilot check · {heldFlaggedCount} held
                </p>
              </div>
              <span className={`font-mono text-sm font-medium tabular-nums shrink-0 ${verifyCount > 0 ? 'text-[#92400E]' : 'text-[#0F5132]'}`}>
                {verifyCount > 0 ? `${verifyCount} verify` : 'All clear'}
              </span>
            </div>
          </div>
        );
      })()}

      {/* Plan A vs Plan B Side-by-Side Comparison (shows rich creator-level shifts whenever plans differ) */}
      {previousPlan && previousPlan.planId !== plan.planId && (() => {
        const delta = plan.planDelta;
        const budgetDelta = plan.totals.allocatedInr - previousPlan.totals.allocatedInr;
        const viewsDelta = plan.totals.viewsPoint - previousPlan.totals.viewsPoint;
        const engDelta = plan.totals.engPoint - previousPlan.totals.engPoint;
        const cpmDelta = plan.totals.costPer1kViewsPoint - previousPlan.totals.costPer1kViewsPoint;

        return (
          <section className="mt-6 rounded-xl border border-[#DCE1DA] bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEFED] bg-[#FAFBF9] px-4 sm:px-5 py-3">
              <button
                type="button"
                onClick={() => setShowCompare((v) => !v)}
                className="flex items-center gap-2 text-xs font-semibold text-[#111827] min-h-[32px]"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-[#0F5132]" />
                <span>
                  Compare Plan A ({previousPlan.intent.riskTolerance}) vs Plan B ({plan.intent.riskTolerance})
                </span>
                {isPlanAPinned && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#ECF4EF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#0F5132]">
                    <Pin className="h-2.5 w-2.5" />
                    Pinned
                  </span>
                )}
                {showCompare ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[#6B7280]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
                )}
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {isPlanAPinned && (
                  <button
                    type="button"
                    onClick={onUnpinPlanA}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#6B7280] transition-colors hover:text-[#111827] whitespace-nowrap"
                  >
                    Unpin
                  </button>
                )}
                <button
                  type="button"
                  onClick={onPinPlanA}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#4B5563] transition-colors hover:border-[#0F5132] hover:text-[#0F5132] whitespace-nowrap"
                >
                  <Pin className="h-3 w-3" />
                  Save active as Plan A
                </button>
                <button
                  type="button"
                  onClick={onRevertPlan}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:border-[#0F5132] hover:text-[#0F5132] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Revert to Plan A
                </button>
              </div>
            </div>

            {showCompare && (
              <div className="p-4 sm:p-5 space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  {/* Plan A */}
                  <div className="rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] p-4">
                    <div className="flex items-center justify-between text-xs text-[#6B7280]">
                      <span className="font-semibold capitalize text-[#374151]">
                        Plan A · {previousPlan.intent.riskTolerance} · {formatInrCompact(previousPlan.intent.budgetInr)}
                      </span>
                      <span className="font-mono text-[11px]">{previousPlan.totals.avgCertainty} certainty</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                      <div>
                        <p className="font-sans text-[11px] text-[#6B7280]">Allocated / Reserve</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatInrCompact(previousPlan.totals.allocatedInr)} / {formatInrCompact(previousPlan.totals.reserveInr)}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#6B7280]">80% Views (floor–ceil)</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatViews(previousPlan.totals.viewsLow)}–{formatViews(previousPlan.totals.viewsHigh)}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#6B7280]">Engagements</p>
                        <p className="mt-0.5 text-sm text-[#111827]">{formatViews(previousPlan.totals.engPoint)}</p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#6B7280]">Cost / 1K</p>
                        <p className="mt-0.5 text-sm text-[#111827]">{formatInr(previousPlan.totals.costPer1kViewsPoint)}</p>
                      </div>
                    </div>
                    <p className="mt-3 border-t border-[#ECEFED] pt-2 text-[11px] text-[#6B7280] capitalize">
                      {previousPlan.totals.creatorCount} creators · {previousPlan.totals.totalPosts} posts · Policy: {previousPlan.intent.disagreementPolicy.replace('_', ' ')}
                    </p>
                  </div>

                  {/* Plan B */}
                  <div className="rounded-lg border border-[#0F5132]/30 bg-[#ECF4EF]/30 p-4">
                    <div className="flex items-center justify-between text-xs text-[#0F5132]">
                      <span className="font-semibold capitalize">
                        Plan B · {plan.intent.riskTolerance} · {formatInrCompact(plan.intent.budgetInr)}
                      </span>
                      <span className="font-mono text-[11px]">{plan.totals.avgCertainty} certainty</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                      <div>
                        <p className="font-sans text-[11px] text-[#4B5563]">Allocated / Reserve</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatInrCompact(plan.totals.allocatedInr)} / {formatInrCompact(plan.totals.reserveInr)}
                          {budgetDelta !== 0 && (
                            <span className="ml-1.5 text-[11px] text-[#4B5563]">
                              ({budgetDelta > 0 ? '+' : ''}{formatInrCompact(budgetDelta)})
                            </span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#4B5563]">80% Views (floor–ceil)</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatViews(plan.totals.viewsLow)}–{formatViews(plan.totals.viewsHigh)}
                          {Math.abs(viewsDelta) >= 1000 && (
                            <span className={`ml-1.5 text-[11px] ${viewsDelta >= 0 ? 'text-[#0F5132]' : 'text-[#92400E]'}`}>
                              ({viewsDelta >= 0 ? '+' : ''}{formatViews(viewsDelta)})
                            </span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#4B5563]">Engagements</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatViews(plan.totals.engPoint)}
                          {Math.abs(engDelta) >= 100 && (
                            <span className={`ml-1.5 text-[11px] ${engDelta >= 0 ? 'text-[#0F5132]' : 'text-[#92400E]'}`}>
                              ({engDelta >= 0 ? '+' : ''}{formatViews(engDelta)})
                            </span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="font-sans text-[11px] text-[#4B5563]">Cost / 1K</p>
                        <p className="mt-0.5 text-sm text-[#111827]">
                          {formatInr(plan.totals.costPer1kViewsPoint)}
                          {cpmDelta !== 0 && (
                            <span className={`ml-1.5 text-[11px] ${cpmDelta <= 0 ? 'text-[#0F5132]' : 'text-[#92400E]'}`}>
                              ({cpmDelta > 0 ? '+' : ''}₹{cpmDelta})
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <p className="mt-3 border-t border-[#D1E3D8] pt-2 text-[11px] text-[#374151] capitalize">
                      {plan.totals.creatorCount} creators · {plan.totals.totalPosts} posts · Policy: {plan.intent.disagreementPolicy.replace('_', ' ')}
                    </p>
                  </div>
                </div>

                {/* Rich strategy explanation & per-creator post/spend shifts */}
                {delta && (
                  <div className="rounded-lg border border-[#ECEFED] bg-[#FAFBF9] p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold text-[#111827]">{delta.summaryHeadline}</p>
                      <p className="font-mono text-[11px] tabular-nums text-[#4B5563]">
                        Floor {delta.floorDeltaViews >= 0 ? '+' : ''}{formatViews(delta.floorDeltaViews)} · Ceiling {delta.upsideDeltaViews >= 0 ? '+' : ''}{formatViews(delta.upsideDeltaViews)}
                        {delta.certaintyChange ? ` · Certainty ${delta.certaintyChange}` : ''}
                      </p>
                    </div>
                    <p className="leading-relaxed text-[#4B5563]">{delta.strategyReason}</p>
                    {delta.creatorShifts.length > 0 && (
                      <div className="divide-y divide-[#E6EAE6] border-t border-[#E6EAE6] pt-1">
                        {delta.creatorShifts.slice(0, 8).map((s) => (
                          <div key={s.creatorId} className="grid gap-1 py-2 sm:grid-cols-12 sm:items-baseline">
                            <span className="font-medium text-[#111827] sm:col-span-2">{s.creatorLabel}</span>
                            <span className="font-mono tabular-nums text-[#374151] sm:col-span-3">
                              {s.prevPosts} → {s.nextPosts} post{s.nextPosts === 1 ? '' : 's'}{' '}
                              <span className={s.spendDeltaInr > 0 ? 'text-[#0F5132]' : 'text-[#92400E]'}>
                                ({s.spendDeltaInr > 0 ? '+' : ''}{formatInrCompact(s.spendDeltaInr)})
                              </span>
                            </span>
                            <span className="text-[#4B5563] sm:col-span-7">{s.note}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })()}

      {/* Main 2-column decision workspace */}
      <div className="mt-8 grid items-start gap-10 lg:grid-cols-12">
        {/* LEFT 8 COLUMNS: Plan Table, Disagreements, Tradeoffs */}
        <div className="space-y-8 lg:col-span-8">
          {/* Clarifying question (appears only when genuinely plan-changing) */}
          {plan.intent.clarifyingQuestion && (
            <section className="rounded-xl border border-[#E2E5E0] bg-white p-5">
              <p className="text-xs font-medium text-[#6B7280]">One question that changes the spend</p>
              <h2 className="mt-1 text-[16px] font-medium text-[#111827]">
                {plan.intent.clarifyingQuestion.prompt}
              </h2>
              <p className="mt-1 text-xs text-[#4B5563]">
                {plan.intent.clarifyingQuestion.whyItMatters}
              </p>
              <div className="mt-3.5 flex flex-wrap gap-2">
                {plan.intent.clarifyingQuestion.options.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() =>
                      onReplanDirect(
                        { ...opt.patch, clarifyingQuestion: null },
                        `Switched priority to "${opt.label}".`
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] px-3.5 py-2 text-xs font-medium text-[#111827] transition-colors hover:border-[#0F5132] hover:bg-[#ECF4EF] hover:text-[#0F5132] whitespace-nowrap"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Disagreement Resolution Banner */}
          {plan.disagreements.length > 0 && (
            <section className="rounded-xl border border-[#EBD2A0] bg-[#FEFBF3] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Agents disagree on {plan.disagreements.length} creator{plan.disagreements.length > 1 ? 's' : ''}</span>
                  </div>
                  <p className="mt-1 text-sm text-[#4B5563]">
                    Choose how to handle fast-growing creators with engagement patterns that warrant a check before booking.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F4EAD2] p-1 shrink-0">
                  {POLICY_OPTIONS.map((opt) => {
                    const active = plan.intent.disagreementPolicy === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() =>
                          onReplanDirect(
                            { disagreementPolicy: opt.value },
                            `Applied "${opt.label}" policy to agent disagreements.`
                          )
                        }
                        className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#111827] shadow-xs'
                            : 'text-[#6B4E16] hover:text-[#111827]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 divide-y divide-[#EFE3C8] border-t border-[#EFE3C8]">
                {plan.disagreements.map((d) => (
                  <div key={d.creatorId} className="grid gap-2.5 py-3.5 text-xs sm:grid-cols-12 sm:items-start">
                    <div className="sm:col-span-2 font-medium text-[#111827]">{d.creatorLabel}</div>
                    <div className="sm:col-span-7 space-y-0.5 text-[#4B5563]">
                      <p><span className="font-medium text-[#111827]">Trend Scout:</span> {d.trendView}</p>
                      <p><span className="font-medium text-[#111827]">Influencer Intel:</span> {d.intelView}</p>
                      <p><span className="font-medium text-[#92400E]">Campaign Auditor:</span> {d.auditorView}</p>
                    </div>
                    <div className="sm:col-span-3 flex flex-col gap-2 sm:items-end sm:text-right">
                      <span className="text-[#111827] font-medium">{d.currentResolution}</span>
                      <button
                        type="button"
                        onClick={() => setActiveBrief(d)}
                        className="inline-flex min-h-[34px] w-fit items-center gap-1.5 rounded-lg border border-[#E2CFA3] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#6B4E16] transition-colors hover:border-[#92400E] hover:text-[#111827] whitespace-nowrap"
                      >
                        <ClipboardCheck className="h-3.5 w-3.5" />
                        Verification brief
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recommended Creator Allocation Table */}
          <section>
            <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
              <h2 className="font-display text-2xl text-[#111827]">Recommended allocation</h2>
              <p className="text-xs text-[#6B7280]">
                {plan.selected.length} creators · Click any row for rationale & uncertainty · Bar shows 80% range vs usual tick
              </p>
            </div>

            <div className="mt-4 md:hidden space-y-3">
              {plan.selected.map((row) => {
                const isOpen = expandedCreatorId === row.creatorId;
                return (
                  <div
                    key={row.creatorId}
                    className="rounded-xl border border-[#E2E5E0] bg-white overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedCreatorId(isOpen ? null : row.creatorId)}
                      className="w-full p-4 text-left active:bg-[#FAFBF9]"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium text-[#111827]">{row.creatorLabel}</div>
                          <div className="mt-0.5 text-xs text-[#6B7280] truncate">
                            {row.archetype} · {row.recommendedFormat}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-sm font-medium tabular-nums text-[#111827]">
                            {formatInrCompact(row.totalSpendInr)}
                          </div>
                          <div className="text-[11px] text-[#6B7280] font-mono tabular-nums">
                            {row.postsBooked} post{row.postsBooked > 1 ? 's' : ''} · {row.budgetSharePct}%
                          </div>
                        </div>
                      </div>

                      <div className="mt-3">
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-[#4B5563]">
                          <span>{formatViews(row.predViewsLow)}</span>
                          <span className="font-medium text-[#111827]">
                            {formatViews(row.predViewsPoint)} views
                          </span>
                          <span>{formatViews(row.predViewsHigh)}</span>
                        </div>
                        <div className="mt-0.5">
                          <IntervalBar
                            low={row.predViewsLow}
                            point={row.predViewsPoint}
                            high={row.predViewsHigh}
                            usual={row.usualMedianViews * (row.postsBooked === 1 ? 1 : row.postsBooked === 2 ? 1.92 : 2.76)}
                            maxScale={maxBarScale}
                            tone={row.auditStatus === 'clear' ? 'emerald' : 'amber'}
                          />
                        </div>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className={`font-mono tabular-nums ${row.liftVsUsualPct >= 0 ? 'text-[#0F5132]' : 'text-[#991B1B]'}`}>
                            {formatSignedPct(row.liftVsUsualPct)} vs usual
                          </span>
                          <span className="text-[#CBD1C9]">·</span>
                          <span className={row.auditStatus === 'clear' ? 'text-[#0F5132]' : 'font-medium text-[#92400E]'}>
                            {row.auditStatus === 'clear' ? 'Clear' : 'Verify'}
                          </span>
                        </div>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-[#6B7280]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#6B7280]" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-[#ECEFED] bg-[#FAFBF9] px-4 py-3.5 text-xs leading-relaxed text-[#374151] space-y-3">
                        <p><span className="font-medium text-[#111827]">Why back:</span> {row.rationale}</p>
                        <p className="text-[#4B5563]"><span className="font-medium text-[#111827]">Uncertainty:</span> {row.uncertaintyNote}</p>
                        {row.shoppableFit && (
                          <p className="text-[#0F5132]">
                            <span className="font-medium">Shoppable / rights fit:</span> {row.shoppableFit}
                          </p>
                        )}
                        {row.arbitrationAction && (
                          <p className="font-medium text-[#92400E]">Arbitration: {row.arbitrationAction}</p>
                        )}

                        <div className="rounded-lg border border-[#E2E5E0] bg-white p-3">
                          <p className="mb-1.5 text-[11px] font-medium text-[#111827]">
                            Pre-cutoff post history &amp; 80% forecast
                          </p>
                          {loadingHistoryId === row.creatorId ? (
                            <div className="flex h-24 items-center justify-center gap-2 text-[11px] text-[#6B7280]">
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F5132]" />
                              Loading timeline…
                            </div>
                          ) : historyCache[row.creatorId] ? (
                            <CreatorHistoryChart history={historyCache[row.creatorId]} />
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="inline-flex items-center gap-1 rounded-lg border border-[#E2E5E0] bg-white p-0.5">
                            <button
                              type="button"
                              aria-label={`Decrease posts for ${row.creatorLabel}`}
                              onClick={() => handleAdjustCreatorPosts(row.creatorId, row.creatorLabel, row.postsBooked - 1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#374151] hover:bg-[#F1F3F0]"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-2 font-mono text-[11px] tabular-nums text-[#111827]">
                              {row.postsBooked} post{row.postsBooked > 1 ? 's' : ''}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase posts for ${row.creatorLabel}`}
                              disabled={row.postsBooked >= 4 || plan.totals.reserveInr < row.unitFeeInr}
                              onClick={() => handleAdjustCreatorPosts(row.creatorId, row.creatorLabel, row.postsBooked + 1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#374151] hover:bg-[#F1F3F0] disabled:opacity-35"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onReplanDirect(
                                {
                                  excludedCreatorIds: Array.from(
                                    new Set([...(plan.intent.excludedCreatorIds || []), row.creatorId])
                                  ),
                                  pinnedCreatorIds: (plan.intent.pinnedCreatorIds || []).filter((id) => id !== row.creatorId),
                                },
                                `Removed ${row.creatorLabel} from the plan.`
                              )
                            }
                            className="min-h-[34px] rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B]"
                          >
                            Exclude {row.creatorLabel}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-4 hidden md:block overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
              <table className="w-full min-w-[700px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[12px] font-medium text-[#4B5563]">
                    <th className="py-3 pl-5 pr-3">Creator (anonymized)</th>
                    <th className="py-3 px-3 text-right">Posts</th>
                    <th className="py-3 px-3 text-right">Spend</th>
                    <th className="py-3 px-3">80% views range</th>
                    <th className="py-3 px-3 text-right">vs usual</th>
                    <th className="py-3 px-3">Check</th>
                    <th className="py-3 pl-2 pr-5 text-right" aria-label="Details" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFED] text-sm">
                  {plan.selected.map((row) => {
                    const isOpen = expandedCreatorId === row.creatorId;
                    return (
                      <React.Fragment key={row.creatorId}>
                        <tr
                          onClick={() => setExpandedCreatorId(isOpen ? null : row.creatorId)}
                          className="cursor-pointer transition-colors hover:bg-[#FAFBF9]"
                        >
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="font-medium text-[#111827]">{row.creatorLabel}</div>
                            <div className="mt-0.5 text-xs text-[#6B7280]">
                              {row.archetype} · {row.recommendedFormat} · {row.roleLabel}
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#111827]">
                            {row.postsBooked}
                          </td>
                          <td className="py-3.5 px-3 text-right">
                            <div className="font-mono tabular-nums text-[#111827]">{formatInr(row.totalSpendInr)}</div>
                            <div className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                              {row.budgetSharePct}% · ₹{row.costPer1kViews.toLocaleString('en-IN')}/1K
                            </div>
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums text-[#4B5563]">
                              <span>{formatViews(row.predViewsLow)}</span>
                              <span className="font-medium text-[#111827]">{formatViews(row.predViewsPoint)}</span>
                              <span>{formatViews(row.predViewsHigh)}</span>
                            </div>
                            <IntervalBar
                              low={row.predViewsLow}
                              point={row.predViewsPoint}
                              high={row.predViewsHigh}
                              usual={row.usualMedianViews * (row.postsBooked === 1 ? 1 : row.postsBooked === 2 ? 1.92 : 2.76)}
                              maxScale={maxBarScale}
                              tone={row.auditStatus === 'clear' ? 'emerald' : 'amber'}
                            />
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                            <span className={row.liftVsUsualPct >= 0 ? 'text-[#0F5132]' : 'text-[#991B1B]'}>
                              {formatSignedPct(row.liftVsUsualPct)}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-xs">
                            <span className={row.auditStatus === 'clear' ? 'text-[#0F5132]' : 'font-medium text-[#92400E]'}>
                              {row.auditStatus === 'clear' ? 'Clear' : 'Verify'}
                            </span>
                            <div className="text-[11px] text-[#6B7280]">
                              {row.certaintyLabel} · {row.comparableFormatPosts} posts
                            </div>
                          </td>
                          <td className="py-3.5 pl-2 pr-5 text-right text-[#6B7280]">
                            {isOpen ? <ChevronUp className="ml-auto h-4 w-4" /> : <ChevronDown className="ml-auto h-4 w-4" />}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-[#FAFBF9]">
                            <td colSpan={7} className="px-5 py-4 text-sm text-[#374151]">
                              <div className="space-y-4">
                                <div className="grid gap-4 md:grid-cols-12">
                                  <div className="md:col-span-8 space-y-2">
                                    <p className="leading-relaxed">
                                      <span className="font-medium text-[#111827]">Why back:</span> {row.rationale}
                                    </p>
                                    <p className="text-xs leading-relaxed text-[#4B5563]">
                                      <span className="font-medium text-[#111827]">Uncertainty &amp; checks:</span> {row.uncertaintyNote}
                                    </p>
                                    {row.shoppableFit && (
                                      <p className="text-xs leading-relaxed text-[#0F5132]">
                                        <span className="font-medium">Shoppable / content-rights fit:</span> {row.shoppableFit}
                                      </p>
                                    )}
                                    {row.arbitrationAction && (
                                      <p className="text-xs font-medium text-[#92400E]">
                                        Arbitration applied: {row.arbitrationAction}
                                      </p>
                                    )}
                                  </div>
                                  <div className="md:col-span-4 flex flex-col justify-between gap-3 md:items-end md:text-right">
                                    <div className="font-mono text-xs tabular-nums text-[#4B5563]">
                                      Simulated fee: {formatInr(row.unitFeeInr)} / post
                                      <br />
                                      Expected engagements: {formatViews(row.predEngLow)}–{formatViews(row.predEngHigh)}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2E5E0] bg-white p-0.5">
                                        <button
                                          type="button"
                                          aria-label={`Decrease posts for ${row.creatorLabel}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleAdjustCreatorPosts(row.creatorId, row.creatorLabel, row.postsBooked - 1);
                                          }}
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#374151] hover:bg-[#F1F3F0]"
                                        >
                                          <Minus className="h-3.5 w-3.5" />
                                        </button>
                                        <span className="px-2 font-mono text-[11px] tabular-nums text-[#111827]">
                                          {row.postsBooked} slot{row.postsBooked > 1 ? 's' : ''}
                                        </span>
                                        <button
                                          type="button"
                                          aria-label={`Increase posts for ${row.creatorLabel}`}
                                          disabled={row.postsBooked >= 4 || plan.totals.reserveInr < row.unitFeeInr}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleAdjustCreatorPosts(row.creatorId, row.creatorLabel, row.postsBooked + 1);
                                          }}
                                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#374151] hover:bg-[#F1F3F0] disabled:opacity-35"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onReplanDirect(
                                            {
                                              excludedCreatorIds: Array.from(
                                                new Set([...(plan.intent.excludedCreatorIds || []), row.creatorId])
                                              ),
                                              pinnedCreatorIds: (plan.intent.pinnedCreatorIds || []).filter((id) => id !== row.creatorId),
                                            },
                                            `Removed ${row.creatorLabel} from the plan.`
                                          );
                                        }}
                                        className="rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:border-[#F5C6C6] hover:bg-[#FDF2F2] whitespace-nowrap"
                                      >
                                        Exclude
                                      </button>
                                    </div>
                                  </div>
                                </div>

                                <div className="rounded-xl border border-[#E2E5E0] bg-white p-4">
                                  <div className="mb-2 flex items-baseline justify-between gap-2">
                                    <p className="text-xs font-semibold text-[#111827]">
                                      Pre-cutoff post history &amp; 80% conformal forecast
                                    </p>
                                    <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
                                      Cutoff {snapshot.cutoffDate}
                                    </span>
                                  </div>
                                  {loadingHistoryId === row.creatorId ? (
                                    <div className="flex h-32 items-center justify-center gap-2 text-xs text-[#6B7280]">
                                      <Loader2 className="h-4 w-4 animate-spin text-[#0F5132]" />
                                      Loading anonymized post timeline…
                                    </div>
                                  ) : historyCache[row.creatorId] ? (
                                    <CreatorHistoryChart history={historyCache[row.creatorId]} />
                                  ) : null}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Week 1–3 Phased Rollout & Kill-Switch Schedule */}
          {plan.rolloutPhases && plan.rolloutPhases.length > 0 && (
            <section className="border-t border-[#E2E5E0] pt-8">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                <h3 className="font-display text-2xl text-[#111827]">Phased rollout & kill-switch schedule</h3>
                <p className="text-xs text-[#6B7280]">
                  Stage spend across 3 weeks instead of committing everything on day one
                </p>
              </div>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {plan.rolloutPhases.map((phase) => (
                  <div
                    key={phase.phase}
                    className="flex flex-col justify-between rounded-xl border border-[#E2E5E0] bg-white p-4 sm:p-5"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2 border-b border-[#ECEFED] pb-2.5">
                        <div>
                          <p className="font-mono text-xs font-medium text-[#0F5132]">{phase.phase}</p>
                          <h4 className="text-sm font-semibold text-[#111827]">{phase.windowLabel}</h4>
                        </div>
                        <span className="font-mono text-xs font-medium tabular-nums text-[#111827]">
                          {formatInrCompact(phase.spendInr)}
                        </span>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-[#4B5563]">{phase.focus}</p>
                      <p className="mt-2.5 font-mono text-[11px] text-[#374151]">
                        {phase.postCount} post{phase.postCount === 1 ? '' : 's'} ·{' '}
                        {phase.creators.length > 0 ? phase.creators.join(', ') : 'None assigned'}
                      </p>
                    </div>
                    <p className="mt-4 border-t border-[#ECEFED] pt-2.5 text-[11px] leading-relaxed text-[#6B7280]">
                      {phase.gateCondition}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Tradeoffs, Falsification & Comparison vs Most-Followed */}
          <section className="grid gap-8 border-t border-[#E2E5E0] pt-8 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">What this plan gives up</h3>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#4B5563]">
                {plan.tradeoffsGivenUp.map((t, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#9CA3AF]" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-[#111827]">What could prove it wrong</h3>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-[#4B5563]">
                {plan.falsificationChecks.map((f, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#B45309]" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Considered & Skipped Creators */}
          <section className="border-t border-[#E2E5E0] pt-6">
            <button
              type="button"
              onClick={() => setShowSkipped((v) => !v)}
              className="flex w-full items-center justify-between text-left"
            >
              <div>
                <h3 className="text-sm font-semibold text-[#111827]">
                  Considered & not backed ({plan.skipped.length})
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  See why macro accounts or flagged creators were left out—or pin any creator back into the spend.
                </p>
              </div>
              {showSkipped ? (
                <ChevronUp className="h-4 w-4 text-[#4B5563]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#4B5563]" />
              )}
            </button>

            {showSkipped && (
              <div className="mt-4 divide-y divide-[#ECEFED] rounded-xl border border-[#E2E5E0] bg-white">
                {plan.skipped.slice(0, 12).map((s) => (
                  <div key={s.creatorId} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="max-w-xl">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-medium text-[#111827]">{s.creatorLabel}</span>
                        <span className="text-xs text-[#6B7280]">
                          {s.archetype} · {formatViews(s.followersSnapshot)} followers · {formatInrCompact(s.simulatedFeeInr)}/post
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#4B5563]">{s.skipReason}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onReplanDirect(
                          {
                            pinnedCreatorIds: Array.from(new Set([...(plan.intent.pinnedCreatorIds || []), s.creatorId])),
                            excludedCreatorIds: (plan.intent.excludedCreatorIds || []).filter((id) => id !== s.creatorId),
                          },
                          `Pinned ${s.creatorLabel} into the spending plan.`
                        )
                      }
                      className="shrink-0 rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] px-3 py-1.5 text-xs font-medium text-[#111827] transition-colors hover:border-[#0F5132] hover:text-[#0F5132] whitespace-nowrap"
                    >
                      Include anyway
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT 4 COLUMNS: Clean Executive Budget, Strategy Posture & Agent Summary */}
        <aside className="space-y-6 lg:col-span-4 lg:sticky lg:top-20">
          {/* Quick Direct Levers */}
          <section className="rounded-xl border border-[#E2E5E0] bg-white p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-[#111827]">Adjust budget or posture</h2>
              <span className="font-mono text-sm font-medium tabular-nums text-[#0F5132]">
                {formatInrCompact(draftBudget)}
              </span>
            </div>
            <input
              type="range"
              min={300000}
              max={2000000}
              step={50000}
              value={draftBudget}
              onChange={(e) => handleBudgetSliderChange(Number(e.target.value))}
              aria-label="Campaign budget in INR"
              className="mt-3 w-full accent-[#0F5132]"
            />
            <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-[#6B7280]">
              <span>₹3L</span>
              <span>₹10L</span>
              <span>₹20L</span>
            </div>

            <div className="mt-4">
              <p className="text-xs text-[#6B7280]">Strategy posture</p>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#F1F3F0] p-1">
                {(['conservative', 'balanced', 'growth'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => onReplanDirect({ riskTolerance: level })}
                    className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors ${
                      plan.intent.riskTolerance === level
                        ? 'bg-white text-[#111827] shadow-xs'
                        : 'text-[#4B5563] hover:text-[#111827]'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
              <p className="mt-2.5 text-[11.5px] leading-relaxed text-[#4B5563]">
                {plan.intent.riskTolerance === 'conservative'
                  ? 'Prioritizes reliable 80% lower-bound views, holds unverified creators, caps sparse bets to 1 post, and reserves ≥12% as a buffer.'
                  : plan.intent.riskTolerance === 'growth'
                    ? 'Targets 80% upper-bound upside, backs rising topics & emerging bets, lifts top winners to 3 posts, and deploys the full budget.'
                    : 'Balances midpoint views and engagements across clear creators with a 1-post pilot cap on accounts flagged for review.'}
              </p>
            </div>

            {/* Interactive Strategy Frontier */}
            {frontierPoints.length > 0 && (
              <div className="mt-4 border-t border-[#ECEFED] pt-3.5">
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <p className="text-xs font-medium text-[#111827]">Floor vs upside frontier</p>
                  <span className="text-[10.5px] text-[#6B7280]">Click dot to switch</span>
                </div>
                <PortfolioFrontierChart
                  points={frontierPoints}
                  activePosture={plan.intent.riskTolerance}
                  onSelectPosture={(posture) => onReplanDirect({ riskTolerance: posture })}
                />
              </div>
            )}

            {/* Latest diff summary */}
            {plan.diffFromPrevious && plan.diffFromPrevious.length > 0 && (
              <div className="mt-4 border-t border-[#ECEFED] pt-3">
                <p className="text-xs font-medium text-[#111827]">Latest change</p>
                <ul className="mt-1.5 space-y-1 text-[11.5px] leading-snug text-[#4B5563]">
                  {plan.diffFromPrevious.slice(0, 6).map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {/* Compact Agent Provenance & Proof Link */}
          <section className="rounded-xl border border-[#E2E5E0] bg-white p-5 text-xs text-[#4B5563] space-y-2.5">
            <p className="font-semibold text-[#111827]">Behind this plan</p>
            <p>{plan.agentDigest.trendScoutSummary}</p>
            <p>{plan.agentDigest.influencerIntelSummary}</p>
            <p>{plan.agentDigest.campaignAuditorSummary}</p>
            <div className="flex flex-wrap items-center gap-4 border-t border-[#ECEFED] pt-3">
              <button
                type="button"
                onClick={onOpenValidation}
                className="font-medium text-[#0F5132] underline-offset-4 hover:underline"
              >
                Open Validation explorer
              </button>
              <button
                type="button"
                onClick={() => exportPlanToJson(plan)}
                className="text-[#4B5563] underline-offset-4 hover:underline"
              >
                Export JSON
              </button>
            </div>
          </section>
        </aside>
      </div>

      {/* Floating Plan Co-Pilot Bubble & Chat Drawer */}
      <div className="no-print fixed bottom-[76px] md:bottom-6 right-4 md:right-6 z-40 flex flex-col items-end gap-3">
        {chatOpen && (
          <div
            role="dialog"
            aria-label="Campaign plan assistant"
            className="w-[calc(100vw-2rem)] sm:w-[376px] rounded-2xl border border-[#DCE1DA] bg-white shadow-2xl overflow-hidden flex flex-col max-h-[68vh]"
          >
            <div className="flex items-center justify-between border-b border-[#ECEFED] bg-[#FAFBF9] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/aistudio/chatbot_3649460_c2ecc5c8.png"
                  alt="Plan assistant"
                  className="h-8 w-8 rounded-full object-cover bg-white border border-[#E2E5E0]"
                />
                <div>
                  <p className="text-xs font-semibold text-[#111827]">Plan Co-Pilot</p>
                  <p className="text-[10.5px] text-[#6B7280] flex items-center gap-1.5">
                    <span
                      className={`inline-block h-1.5 w-1.5 rounded-full ${
                        snapshot.aiConfigured ? 'bg-[#0F5132]' : 'bg-[#6B7280]'
                      }`}
                    />
                    {snapshot.aiConfigured ? 'Gemini live · zero invented numbers' : 'Deterministic mode · exact model ledger'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                aria-label="Close assistant"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4B5563] hover:bg-[#ECEFED] hover:text-[#111827]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div ref={chatScrollRef} className="flex-1 space-y-3 overflow-y-auto p-4">
              {turns.length === 0 && (
                <p className="text-xs text-[#6B7280]">
                  Ask anything about your active plan—why a creator was skipped, swaps, budget cuts, or switching strategies.
                </p>
              )}
              {turns.map((turn) => (
                <div
                  key={turn.id}
                  className={
                    turn.role === 'manager'
                      ? 'ml-6 rounded-xl bg-[#0F5132] px-3.5 py-2.5 text-xs leading-relaxed text-white'
                      : 'mr-2 rounded-xl border border-[#ECEFED] bg-[#FAFBF9] px-3.5 py-2.5 text-xs leading-relaxed text-[#374151]'
                  }
                >
                  <p>{turn.text}</p>
                  {turn.changes && turn.changes.length > 0 && (
                    <ul className="mt-2 space-y-0.5 border-t border-[#E2E5E0] pt-1.5 font-mono text-[10.5px] text-[#0F5132]">
                      {turn.changes.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
              {isReplying && (
                <div className="flex items-center gap-2 rounded-xl border border-[#ECEFED] bg-[#FAFBF9] px-3.5 py-2.5 text-xs text-[#4B5563]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F5132]" />
                  Checking the ledger so nobody invents a number…
                </div>
              )}
            </div>

            <div className="border-t border-[#ECEFED] bg-white p-3 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PUSHBACKS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={isReplying}
                    onClick={() => onFollowup(q)}
                    className="rounded-md border border-[#E2E5E0] bg-[#FAFBF9] px-2 py-1 text-[10.5px] text-[#4B5563] transition-colors hover:border-[#0F5132] hover:text-[#0F5132] disabled:opacity-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form onSubmit={handleFollowupSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={followupInput}
                  onChange={(e) => setFollowupInput(e.target.value)}
                  placeholder="Push back like a tough CMO…"
                  className="min-w-0 flex-1 rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] px-3 py-2 text-xs text-[#111827] placeholder:text-[#6B7280] focus:border-[#0F5132] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isReplying || !followupInput.trim()}
                  aria-label="Send message"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F5132] text-white transition-colors hover:bg-[#0B3D26] disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
              {errorMsg && <p className="text-[11px] text-[#991B1B]">{errorMsg}</p>}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2.5">
          {!chatOpen && (
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[#DCE1DA] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] shadow-md transition-colors hover:border-[#0F5132] hover:text-[#0F5132]"
            >
              Challenge the plan
            </button>
          )}
          <button
            type="button"
            onClick={() => setChatOpen((o) => !o)}
            aria-label={chatOpen ? 'Close plan assistant' : 'Ask about this plan'}
            className={`group relative flex h-14 w-14 items-center justify-center rounded-full border-2 border-white bg-[#1D9BF0] shadow-lg transition-transform duration-200 hover:scale-[1.08] active:scale-95 ${
              !chatOpen ? 'copilot-halo' : ''
            }`}
          >
            <img
              src="/assets/aistudio/chatbot_3649460_c2ecc5c8.png"
              alt="Open Plan Co-Pilot"
              className="h-12 w-12 rounded-full object-contain"
            />
            {unreadCount > 0 && (
              <span
                aria-label={`${unreadCount} unread updates`}
                className="absolute -top-0.5 -right-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-white bg-[#0F5132] px-1 font-mono text-[10px] font-semibold text-white"
              >
                {unreadCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Pre-Booking Verification Brief Drawer / Modal */}
      {activeBrief && (() => {
        const checklist = activeBrief.verificationChecklist?.length
          ? activeBrief.verificationChecklist
          : [
              'Request 30-day native Insights screenshots showing organic vs paid reach split.',
              'Confirm whether outlier spike posts involved boosts, giveaways, or collabs.',
              'Confirm written 60-day shoppable-video repurposing rights in the booking brief.',
            ];
        const requestMsg = activeBrief.requestMessage || [
          `Hi ${activeBrief.creatorLabel} team,`,
          '',
          'We are shortlisting creators for an upcoming campaign and would love to complete our standard pre-booking check:',
          ...checklist.map((c, i) => `${i + 1}. ${c}`),
          '',
          'Thank you!',
        ].join('\n');

        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0E1713]/45 backdrop-blur-[2px] p-0 sm:p-4"
            onClick={() => setActiveBrief(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="verification-brief-title"
          >
            <div
              className="w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl border border-[#DCE1DA] bg-white p-5 sm:p-6 shadow-xl max-h-[88vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4 border-b border-[#ECEFED] pb-3.5">
                <div>
                  <p className="text-xs font-medium text-[#92400E]">Pre-booking check · Not an accusation</p>
                  <h3 id="verification-brief-title" className="mt-1 font-display text-xl text-[#111827]">
                    {activeBrief.creatorLabel} verification brief
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveBrief(null)}
                  aria-label="Close verification brief"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E5E0] text-[#4B5563] hover:text-[#111827]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 space-y-4 text-xs text-[#374151]">
                <div className="rounded-lg bg-[#FEFBF3] border border-[#EFE3C8] p-3.5">
                  <p className="font-medium text-[#92400E]">Why flagged for review</p>
                  <p className="mt-1 text-[#4B5563]">{activeBrief.auditorView}</p>
                </div>

                <div>
                  <p className="font-semibold text-[#111827]">Tailored checklist</p>
                  <ul className="mt-2 space-y-2 text-[#4B5563]">
                    {checklist.map((item, idx) => (
                      <li key={idx} className="flex gap-2.5">
                        <span className="font-mono text-[#0F5132] shrink-0">0{idx + 1}.</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-[#111827]">Polite draft message</p>
                    <button
                      type="button"
                      onClick={() => handleCopyText(requestMsg, activeBrief.creatorId)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3 py-1.5 text-[11px] font-medium text-[#111827] hover:border-[#0F5132] hover:text-[#0F5132]"
                    >
                      {copiedId === activeBrief.creatorId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#0F5132]" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy checklist message
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] p-3.5 font-sans text-xs leading-relaxed text-[#374151]">
                    {requestMsg}
                  </pre>
                  <p className="mt-2 text-[11px] text-[#6B7280]">
                    Reminder: Do not contact real creators with prototype data. This template illustrates the workflow after real outreach approval.
                  </p>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
