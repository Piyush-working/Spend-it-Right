import { useMemo, useState } from 'react';
import { Loader2, Play, X } from 'lucide-react';
import type { ContentFormat, EngineSnapshot, ValidationMetrics } from '../../shared/types';
import { formatInr, formatInrCompact, formatSignedPct, formatViews } from '../lib/format';
import {
  BacktestCompareChart,
  CalibrationCoverageBars,
  CalibrationScatterChart,
  CalibrationTargetGauge,
  ModelMaeBarChart,
} from './Charts';

interface ValidationViewProps {
  snapshot: EngineSnapshot;
  onSnapshotUpdated: (next: EngineSnapshot) => void;
}

const BACKTEST_BUDGETS = [500000, 750000, 1000000, 1500000, 2000000];
const FORMAT_FILTERS: Array<'all' | ContentFormat> = ['all', 'tutorial', 'review', 'routine', 'vlog', 'unboxing'];

export function ValidationView({ snapshot, onSnapshotUpdated }: ValidationViewProps) {
  const { validation } = snapshot;
  const [runningLlm, setRunningLlm] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  // Interactive Validation states so the page responds meaningfully to exploration
  const [selectedFormat, setSelectedFormat] = useState<'all' | ContentFormat>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<'all' | 'inside' | 'below' | 'above'>('all');
  const [selectedPost, setSelectedPost] = useState<ValidationMetrics['scatterSample'][number] | null>(null);
  const [btBudget, setBtBudget] = useState<number>(validation.backtest.budgetInr);
  const [dynamicBacktest, setDynamicBacktest] = useState<ValidationMetrics['backtest'] | null>(null);
  const [loadingBt, setLoadingBt] = useState(false);

  const bt = dynamicBacktest && dynamicBacktest.budgetInr === btBudget ? dynamicBacktest : validation.backtest;
  const viewMultiple =
    bt.mostFollowed.realizedViews > 0 ? (bt.spendItRight.realizedViews / bt.mostFollowed.realizedViews).toFixed(1) : '1.0';

  const handleRunLlmBaseline = async () => {
    setRunningLlm(true);
    setLlmError(null);
    try {
      const res = await fetch('/api/validation/run-llm-baseline', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not run live LLM benchmark.');
      onSnapshotUpdated(data.snapshot);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to run LLM baseline.');
    } finally {
      setRunningLlm(false);
    }
  };

  const handleBudgetChange = async (nextBudget: number) => {
    setBtBudget(nextBudget);
    setLoadingBt(true);
    try {
      const res = await fetch(`/api/validation/backtest?budget=${nextBudget}`);
      const data = await res.json();
      if (res.ok && data.backtest) setDynamicBacktest(data.backtest);
    } finally {
      setLoadingBt(false);
    }
  };

  const filteredSample = useMemo(() => {
    return validation.scatterSample.filter((t) => {
      if (selectedFormat !== 'all' && t.format !== selectedFormat) return false;
      if (outcomeFilter === 'inside' && !t.covered) return false;
      if (outcomeFilter === 'below' && t.actualViews >= t.predictedLow) return false;
      if (outcomeFilter === 'above' && t.actualViews <= t.predictedHigh) return false;
      return true;
    });
  }, [validation.scatterSample, selectedFormat, outcomeFilter]);

  const filteredStats = useMemo(() => {
    if (filteredSample.length === 0) return { coveragePct: 0, belowPct: 0, abovePct: 0, mae: 0 };
    const inside = filteredSample.filter((t) => t.covered).length;
    const below = filteredSample.filter((t) => t.actualViews < t.predictedLow).length;
    const above = filteredSample.filter((t) => t.actualViews > t.predictedHigh).length;
    const mae = Math.round(
      filteredSample.reduce((sum, t) => sum + Math.abs(t.predictedPoint - t.actualViews), 0) / filteredSample.length
    );
    return {
      coveragePct: Number(((inside / filteredSample.length) * 100).toFixed(1)),
      belowPct: Number(((below / filteredSample.length) * 100).toFixed(1)),
      abovePct: Number(((above / filteredSample.length) * 100).toFixed(1)),
      mae,
    };
  }, [filteredSample]);

  const filteredWorstMisses = useMemo(() => {
    return [...filteredSample]
      .sort((a, b) => Math.abs(b.errorPct) - Math.abs(a.errorPct))
      .slice(0, 6);
  }, [filteredSample]);

  const maeRows = [
    ...validation.modelComparison.map((m) => ({
      label: m.name,
      mae: m.maeViews,
      highlight: m.kind === 'trained',
    })),
    ...(validation.llmBenchmarkResult
      ? [
          {
            label: `Live Gemini Zero-Shot Guess (${validation.llmBenchmarkResult.sampleSize}-post sample)`,
            mae: validation.llmBenchmarkResult.llmMaeViews,
            highlight: false,
          },
        ]
      : []),
  ];

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-6 sm:py-10 animate-rise">
      <div className="max-w-3xl border-b border-[#E2E5E0] pb-6">
        <p className="text-xs font-medium text-[#6B7280]">
          Honest model evaluation · {validation.totalPosts} posts · Temporal cutoff {validation.cutoffDate}
        </p>
        <h1 className="mt-2 font-display text-[clamp(1.9rem,3vw,2.6rem)] leading-[1.12] tracking-[-0.02em] text-[#111827]">
          Do the predictions actually work on later posts?
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#4B5563]">
          Slice held-out test results by format or outcome, adjust the backtest budget below, and inspect the real
          largest forecast misses across unseen posts.
        </p>
      </div>

      {/* CHECK 1: Temporal Split */}
      <section className="mt-10 border-b border-[#E2E5E0] pb-10">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="font-display text-2xl text-[#111827]">01. Test on later posts (temporal split)</h2>
          <span className="font-mono text-xs text-[#6B7280] tabular-nums">
            Zero shuffling · Expanding pre-post window
          </span>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-[#E2E5E0] bg-white p-5">
            <p className="text-xs text-[#6B7280]">Train split (older posts)</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#111827]">
              {validation.trainPosts} posts
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">Through {validation.trainEndDate} · Fits Ridge weights</p>
          </div>
          <div className="rounded-xl border border-[#E2E5E0] bg-white p-5">
            <p className="text-xs text-[#6B7280]">Calibration split (conformal)</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#111827]">
              {validation.calibrationPosts} posts
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">Through {validation.calEndDate} · Sets 80% quantile</p>
          </div>
          <div className="rounded-xl border border-[#0F5132]/30 bg-[#ECF4EF]/50 p-5">
            <p className="text-xs text-[#0F5132]">Held-out future test split</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F5132]">
              {validation.testPosts} posts
            </p>
            <p className="mt-1 text-xs text-[#374151]">After {validation.cutoffDate} · Never seen during fit</p>
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-[#E2E5E0] bg-white p-5">
          <p className="text-xs font-semibold text-[#111827]">Data provenance & look-ahead leakage audit</p>
          <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[#4B5563]">
            {validation.leakageCaveats.map((c, i) => (
              <li key={i} className="flex gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#9CA3AF]" />
                <span>{c}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* CHECK 2: Compare with Two Baselines (+ Live Gemini Zero-Shot Check) */}
      <section className="mt-10 border-b border-[#E2E5E0] pb-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl text-[#111827]">02. Compare against simple baselines</h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Lower Mean Absolute Error (MAE) and RMSE mean tighter predictions on unseen future posts.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunLlmBaseline}
            disabled={runningLlm}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-2 rounded-lg border border-[#0F5132] bg-white px-4 py-2 text-xs font-medium text-[#0F5132] transition-colors hover:bg-[#ECF4EF] disabled:opacity-50 whitespace-nowrap"
          >
            {runningLlm ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Running Gemini benchmark…
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                {validation.llmBenchmarkResult ? 'Re-run live LLM guess baseline' : 'Run live LLM guess baseline'}
              </>
            )}
          </button>
        </div>

        {llmError && (
          <p className="mt-3 rounded-lg border border-[#F5C6C6] bg-[#FDF2F2] px-3.5 py-2 text-xs text-[#991B1B]">
            {llmError}
          </p>
        )}

        <div className="mt-6 grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-xl border border-[#E2E5E0] bg-white p-6">
            <ModelMaeBarChart rows={maeRows} />
            {validation.llmBenchmarkResult && (
              <div className="mt-5 border-t border-[#ECEFED] pt-4 text-xs leading-relaxed text-[#374151]">
                <p className="font-medium text-[#111827]">
                  Live Gemini zero-shot sample ({validation.llmBenchmarkResult.sampleSize} held-out posts)
                </p>
                <p className="mt-1">{validation.llmBenchmarkResult.summary}</p>
                <p className="mt-1 font-mono tabular-nums text-[#6B7280]">
                  Same-sample MAE — Trained: {formatViews(validation.llmBenchmarkResult.trainedMaeViews)} · Recent Avg:{' '}
                  {formatViews(validation.llmBenchmarkResult.recentAvgMaeViews)} · Gemini Zero-Shot:{' '}
                  {formatViews(validation.llmBenchmarkResult.llmMaeViews)}
                </p>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                  <th className="py-3 pl-4 pr-2 font-medium">Method</th>
                  <th className="py-3 px-2 text-right font-medium">MAE</th>
                  <th className="py-3 px-2 text-right font-medium">RMSE</th>
                  <th className="py-3 px-2 text-right font-medium">Med APE</th>
                  <th className="py-3 pl-2 pr-4 text-right font-medium">R²</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECEFED] font-mono tabular-nums">
                {validation.modelComparison.map((m) => (
                  <tr key={m.name} className={m.kind === 'trained' ? 'bg-[#ECF4EF]/35' : ''}>
                    <td className="py-3 pl-4 pr-2 font-sans text-[#111827] font-medium">{m.name}</td>
                    <td className="py-3 px-2 text-right text-[#111827]">{formatViews(m.maeViews)}</td>
                    <td className="py-3 px-2 text-right text-[#4B5563]">{formatViews(m.rmseViews)}</td>
                    <td className="py-3 px-2 text-right text-[#4B5563]">{m.medianApePct}%</td>
                    <td className="py-3 pl-2 pr-4 text-right text-[#4B5563]">{m.rSquared}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* CHECK 3: Interactive Confidence Interval Calibration */}
      <section className="mt-10 border-b border-[#E2E5E0] pb-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl text-[#111827]">03. Check your confidence (80% interval calibration)</h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              Filter by format or miss type to inspect live coverage across {filteredSample.length} held-out posts (MAE{' '}
              <span className="font-mono text-[#111827]">{formatViews(filteredStats.mae)}</span>).
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FORMAT_FILTERS.map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setSelectedFormat(fmt)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                  selectedFormat === fmt
                    ? 'bg-[#0F5132] text-white'
                    : 'border border-[#E2E5E0] bg-white text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {fmt === 'all' ? 'All formats' : fmt}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {(
            [
              ['all', 'All outcomes'],
              ['inside', 'Inside 80% range'],
              ['below', 'Missed below floor'],
              ['above', 'Broke above ceiling'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setOutcomeFilter(key)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                outcomeFilter === key
                  ? 'bg-[#111827] text-white'
                  : 'border border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-5">
              <CalibrationScatterChart
                sample={filteredSample}
                selectedPostId={selectedPost?.postId}
                onSelectPost={(p) => setSelectedPost(p)}
              />
            </div>

            {selectedPost && (
              <div className="rounded-xl border border-[#DCE1DA] bg-white p-4 text-xs card-elevated animate-rise">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-[#111827]">
                      {selectedPost.creatorLabel} · {selectedPost.postDate} ·{' '}
                      <span className="capitalize font-normal text-[#4B5563]">{selectedPost.format}</span>
                      {selectedPost.isSponsored && (
                        <span className="ml-2 rounded bg-[#F1F3F0] px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563]">
                          Sponsored
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#6B7280]">
                      {selectedPost.covered ? 'Inside 80% conformal prediction band' : 'Outside 80% prediction band'} · Topic trend{' '}
                      {formatSignedPct(selectedPost.trendGrowthPct)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close post inspector"
                    onClick={() => setSelectedPost(null)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F1F3F0] hover:text-[#111827]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-[#ECEFED] pt-3 font-mono tabular-nums">
                  <div>
                    <p className="font-sans text-[10.5px] text-[#6B7280]">Actual views</p>
                    <p className="mt-0.5 text-sm font-medium text-[#111827]">{formatViews(selectedPost.actualViews)}</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#6B7280]">Predicted (80%)</p>
                    <p className="mt-0.5 text-sm text-[#374151]">
                      {formatViews(selectedPost.predictedLow)}–{formatViews(selectedPost.predictedHigh)}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#6B7280]">Recent avg</p>
                    <p className="mt-0.5 text-sm text-[#4B5563]">{formatViews(selectedPost.recentAvgViews)}</p>
                  </div>
                  <div>
                    <p className="font-sans text-[10.5px] text-[#6B7280]">Model error</p>
                    <p className={`mt-0.5 text-sm font-medium ${selectedPost.covered ? 'text-[#0F5132]' : 'text-[#991B1B]'}`}>
                      {formatSignedPct(selectedPost.errorPct)}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-[#E2E5E0] bg-white p-5 card-elevated">
              <CalibrationTargetGauge empiricalPct={filteredStats.coveragePct} targetPct={80} />
              <div className="mt-5 grid grid-cols-3 gap-3 border-t border-[#ECEFED] pt-4 text-center">
                <div>
                  <p className="text-[11px] text-[#6B7280]">Below low</p>
                  <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#111827]">
                    {filteredStats.belowPct}%
                  </p>
                </div>
                <div className="border-x border-[#ECEFED]">
                  <p className="text-[11px] text-[#0F5132]">Inside 80%</p>
                  <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#0F5132]">
                    {filteredStats.coveragePct}%
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#6B7280]">Above high</p>
                  <p className="mt-1 font-mono text-lg font-medium tabular-nums text-[#111827]">
                    {filteredStats.abovePct}%
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2E5E0] bg-white p-5">
              <div className="mb-3 flex items-baseline justify-between gap-2">
                <p className="text-xs font-semibold text-[#111827]">Coverage by history tier &amp; format</p>
                <span className="font-mono text-[10px] text-[#6B7280]">Tick = 80%</span>
              </div>
              <CalibrationCoverageBars
                items={[
                  ...validation.calibration.bySampleTier.map((t) => ({
                    label: t.tier,
                    count: t.count,
                    coveragePct: t.coveragePct,
                    highlight: true,
                  })),
                  ...validation.calibration.byFormat.map((f) => ({
                    label: f.format,
                    count: f.count,
                    coveragePct: f.coveragePct,
                  })),
                ]}
              />
            </div>
          </div>
        </div>
      </section>

      {/* CHECK 4: Dynamic Same-Budget Plan Backtest */}
      <section className="mt-10 border-b border-[#E2E5E0] pb-10">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl text-[#111827]">
              04. Test the plan on future posts ({formatInrCompact(bt.budgetInr)} budget)
            </h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Pick a budget to re-run the same-budget backtest against buying only the most-followed mega-creators.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {BACKTEST_BUDGETS.map((amt) => (
              <button
                key={amt}
                type="button"
                disabled={loadingBt}
                onClick={() => handleBudgetChange(amt)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium tabular-nums transition-colors ${
                  btBudget === amt
                    ? 'bg-[#0F5132] text-white'
                    : 'border border-[#E2E5E0] bg-white text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {formatInrCompact(amt)}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 rounded-xl border border-[#E2E5E0] bg-white p-5 sm:p-6">
          <BacktestCompareChart backtest={bt} />
        </div>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="rounded-xl border border-[#0F5132]/30 bg-white p-6">
            <p className="text-xs font-medium text-[#0F5132]">Spend It Right plan</p>
            <p className="mt-2 font-mono text-3xl font-medium tabular-nums text-[#111827]">
              {formatViews(bt.spendItRight.realizedViews)}{' '}
              <span className="text-sm font-sans font-normal text-[#6B7280]">realized views</span>
            </p>
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-[#ECEFED] pt-3 text-xs font-mono tabular-nums">
              <div>
                <p className="font-sans text-[#6B7280]">Spent</p>
                <p className="mt-0.5 text-[#111827]">{formatInr(bt.spendItRight.allocatedInr)}</p>
              </div>
              <div>
                <p className="font-sans text-[#6B7280]">Engagements</p>
                <p className="mt-0.5 text-[#111827]">{formatViews(bt.spendItRight.realizedEngagements)}</p>
              </div>
              <div>
                <p className="font-sans text-[#6B7280]">Cost / 1K</p>
                <p className="mt-0.5 text-[#0F5132]">{formatInr(bt.spendItRight.costPer1kViews)}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-[#4B5563]">
              {bt.spendItRight.posts} posts across {bt.spendItRight.creators.length} clear creators:{' '}
              {bt.spendItRight.creators.slice(0, 6).join(', ')}
              {bt.spendItRight.creators.length > 6 ? '…' : ''}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E5E0] bg-white p-6">
            <p className="text-xs font-medium text-[#6B7280]">Most-followed baseline</p>
            <p className="mt-2 font-mono text-3xl font-medium tabular-nums text-[#4B5563]">
              {formatViews(bt.mostFollowed.realizedViews)}{' '}
              <span className="text-sm font-sans font-normal text-[#6B7280]">realized views</span>
            </p>
            <div className="mt-3 grid grid-cols-3 gap-3 border-t border-[#ECEFED] pt-3 text-xs font-mono tabular-nums">
              <div>
                <p className="font-sans text-[#6B7280]">Spent</p>
                <p className="mt-0.5 text-[#111827]">{formatInr(bt.mostFollowed.allocatedInr)}</p>
              </div>
              <div>
                <p className="font-sans text-[#6B7280]">Engagements</p>
                <p className="mt-0.5 text-[#111827]">{formatViews(bt.mostFollowed.realizedEngagements)}</p>
              </div>
              <div>
                <p className="font-sans text-[#6B7280]">Cost / 1K</p>
                <p className="mt-0.5 text-[#4B5563]">{formatInr(bt.mostFollowed.costPer1kViews)}</p>
              </div>
            </div>
            <p className="mt-3 text-xs text-[#4B5563]">
              {bt.mostFollowed.posts} posts across {bt.mostFollowed.creators.length} mega creators:{' '}
              {bt.mostFollowed.creators.join(', ')}
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] px-4 py-3 text-xs leading-relaxed text-[#374151]">
          <p className="text-sm text-[#111827]">
            Net result:{' '}
            <span className="font-mono font-medium text-[#0F5132] tabular-nums">
              {bt.viewsGainPct >= 0
                ? `${viewMultiple}× more views (${formatViews(bt.spendItRight.realizedViews)} vs ${formatViews(bt.mostFollowed.realizedViews)}, ${formatSignedPct(bt.viewsGainPct)})`
                : `${formatViews(bt.spendItRight.realizedViews)} vs ${formatViews(bt.mostFollowed.realizedViews)} views (${formatSignedPct(bt.viewsGainPct)})`}
              {' · '}
              {bt.cpmReductionPct >= 0
                ? `${bt.cpmReductionPct}% lower CPM`
                : `${Math.abs(bt.cpmReductionPct)}% higher CPM`}
            </span>
          </p>
          <p className="mt-1 text-[#6B7280]">{bt.honestNote}</p>
        </div>
      </section>

      {/* Dynamic Real Worst Forecast Misses */}
      <section className="mt-10 space-y-5">
        <div>
          <h2 className="font-display text-2xl text-[#111827]">
            Largest forecast misses ({selectedFormat === 'all' ? 'all formats' : selectedFormat})
          </h2>
          <p className="mt-1 text-sm text-[#4B5563]">
            Real individual posts from the held-out future split where the prediction deviated farthest from actual views.
          </p>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                <th className="py-3 pl-5 pr-3 font-medium">Creator · Date</th>
                <th className="py-3 px-3 font-medium">Format</th>
                <th className="py-3 px-3 text-right font-medium">Predicted 80% range</th>
                <th className="py-3 px-3 text-right font-medium">Actual views</th>
                <th className="py-3 px-3 text-right font-medium">Error %</th>
                <th className="py-3 pl-3 pr-5 font-medium">Likely driver</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFED] font-mono tabular-nums">
              {filteredWorstMisses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-6 text-center font-sans text-[#6B7280]">
                    No held-out posts match the active filter.
                  </td>
                </tr>
              ) : (
                filteredWorstMisses.map((t) => {
                  const driver =
                    t.actualViews > t.predictedHigh * 1.2
                      ? 'Breakout spike above upper bound'
                      : t.actualViews > t.predictedPoint
                        ? 'Stronger organic lift than prior baseline'
                        : t.isSponsored
                          ? 'Sponsored post trailed organic median'
                          : 'Abrupt dip below recent momentum';
                  return (
                    <tr key={t.postId}>
                      <td className="py-3 pl-5 pr-3 font-sans text-[#111827]">
                        <span className="font-medium">{t.creatorLabel}</span>
                        <span className="ml-2 text-[#6B7280]">{t.postDate}</span>
                      </td>
                      <td className="py-3 px-3 font-sans capitalize text-[#4B5563]">{t.format}</td>
                      <td className="py-3 px-3 text-right text-[#4B5563]">
                        {formatViews(t.predictedLow)}–{formatViews(t.predictedHigh)}
                      </td>
                      <td className="py-3 px-3 text-right font-medium text-[#111827]">
                        {formatViews(t.actualViews)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-medium ${
                          t.actualViews >= t.predictedPoint ? 'text-[#0F5132]' : 'text-[#991B1B]'
                        }`}
                      >
                        {formatSignedPct(t.errorPct)}
                      </td>
                      <td className="py-3 pl-3 pr-5 font-sans text-[#4B5563]">{driver}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="grid gap-4 md:grid-cols-3 pt-2">
          {validation.failureModes.map((fm) => (
            <div key={fm.title} className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <p className="font-mono text-[11px] text-[#92400E]">{fm.metric}</p>
              <h3 className="mt-1 text-xs font-semibold text-[#111827]">{fm.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4B5563]">{fm.explanation}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
