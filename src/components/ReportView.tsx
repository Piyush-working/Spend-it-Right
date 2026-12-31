import { useState } from 'react';
import { Download, Loader2, Printer } from 'lucide-react';
import type { CampaignPlan, EngineSnapshot } from '../../shared/types';
import { exportPlanToJson, formatInr, formatSignedPct, formatViews } from '../lib/format';

interface ReportViewProps {
  snapshot: EngineSnapshot;
  plan: CampaignPlan | null;
}

export function ReportView({ snapshot, plan }: ReportViewProps) {
  const v = snapshot.validation;
  const bt = v.backtest;
  const viewMultiple =
    bt.mostFollowed.realizedViews > 0 ? (bt.spendItRight.realizedViews / bt.mostFollowed.realizedViews).toFixed(1) : '1.0';
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const res = await fetch('/api/report/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to generate PDF.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'spend-it-right-5-page-report.pdf';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'PDF download failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="mx-auto max-w-[920px] px-4 sm:px-6 py-6 sm:py-10 animate-rise">
      {/* Screen-only toolbar */}
      <div className="no-print mb-8 flex flex-col gap-3 border-b border-[#E2E5E0] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl text-[#111827]">5-Page Report</h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Download as a standalone A4 PDF covering methodology, validation, real forecast misses, and your active plan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          {plan && (
            <button
              type="button"
              onClick={() => exportPlanToJson(plan)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:border-[#CBD1C9] whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Plan JSON
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:border-[#CBD1C9] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print preview
          </button>
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3D26] disabled:opacity-60 whitespace-nowrap"
          >
            {downloadingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Download 5-page PDF
          </button>
        </div>
      </div>

      {pdfError && (
        <p className="no-print mb-5 rounded-lg border border-[#F5C6C6] bg-[#FDF2F2] px-4 py-2.5 text-xs text-[#991B1B]">
          {pdfError}
        </p>
      )}

      {/* PAGE 1: Executive Summary & Problem Framing */}
      <article className="print-page mb-8 rounded-xl border border-[#E2E5E0] bg-white p-8 sm:p-10">
        <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4 text-xs text-[#6B7280]">
          <span>Spend It Right · EnCode UDGAM ’27 × Live2.ai</span>
          <span className="font-mono">Page 1 of 5</span>
        </div>

        <h2 className="mt-8 font-display text-4xl leading-[1.1] text-[#111827]">
          Spend It Right: An AI-Native Creator Campaign Co-Pilot
        </h2>
        <p className="mt-4 text-[15px] leading-relaxed text-[#4B5563]">
          Brand managers currently pick creators by filtering databases, exporting spreadsheets, and committing ₹10 lakh
          before knowing whether content will perform. Spend It Right flips that workflow: the manager describes a goal
          in plain language, and a three-agent machine learning system forecasts rising topics, predicts post lift with
          calibrated 80% intervals, flags statistical anomalies to verify, and returns a defensible allocation plan they
          can challenge and approve.
        </p>

        <div className="mt-8 grid gap-5 sm:grid-cols-3 border-t border-[#ECEFED] pt-6">
          <div>
            <p className="text-xs text-[#6B7280]">Test-set 80% coverage</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#0F5132]">
              {v.calibration.empiricalCoveragePct}%
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">vs 80% nominal target</p>
          </div>
          <div>
            <p className="text-xs text-[#6B7280]">{bt.viewsGainPct >= 0 ? 'Backtest vs most-followed' : 'Backtest efficiency'}</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#111827]">
              {bt.viewsGainPct >= 0 ? `${viewMultiple}× views` : `${bt.cpmReductionPct}% lower CPM`}
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">
              {bt.viewsGainPct >= 0
                ? `${formatViews(bt.spendItRight.realizedViews)} vs ${formatViews(bt.mostFollowed.realizedViews)} (${formatSignedPct(bt.viewsGainPct)})`
                : `${formatInr(bt.spendItRight.costPer1kViews)} vs ${formatInr(bt.mostFollowed.costPer1kViews)} CPM`}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#6B7280]">{bt.cpmReductionPct >= 0 ? 'Cost per 1K views saved' : 'CPM vs most-followed'}</p>
            <p className="mt-1 font-mono text-2xl font-medium tabular-nums text-[#111827]">
              {bt.cpmReductionPct >= 0 ? `${bt.cpmReductionPct}%` : `+${Math.abs(bt.cpmReductionPct)}%`}
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">
              {formatInr(bt.spendItRight.costPer1kViews)} vs {formatInr(bt.mostFollowed.costPer1kViews)} CPM
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-lg border border-[#C7E0D1] bg-[#ECF4EF]/65 px-4 py-3 text-xs leading-relaxed text-[#1F2937]">
          {bt.viewsGainPct >= 0 ? (
            <>
              <strong>Plain-language math for {viewMultiple}× views ({formatSignedPct(bt.viewsGainPct)}):</strong> On the
              exact same {formatInr(bt.budgetInr)} budget, funding {bt.spendItRight.posts} targeted mid-tier posts delivered{' '}
              <strong>{formatViews(bt.spendItRight.realizedViews)}</strong> realized views vs{' '}
              <strong>{formatViews(bt.mostFollowed.realizedViews)}</strong> from buying {bt.mostFollowed.posts} mega-creator
              posts. Volume and lower cost per 1K views drive the gap.
            </>
          ) : (
            <>
              <strong>Honest efficiency check ({bt.cpmReductionPct}% lower CPM):</strong> In the unseen test window, Spend It Right deployed{' '}
              <strong>{formatInr(bt.spendItRight.allocatedInr)}</strong> across {bt.spendItRight.posts} clear posts (
              <strong>{formatViews(bt.spendItRight.realizedViews)}</strong> views, {formatInr(bt.spendItRight.costPer1kViews)} CPM) while Most-Followed spent{' '}
              <strong>{formatInr(bt.mostFollowed.allocatedInr)}</strong> across {bt.mostFollowed.posts} posts (
              <strong>{formatViews(bt.mostFollowed.realizedViews)}</strong> views, {formatInr(bt.mostFollowed.costPer1kViews)} CPM). Per rupee spent, Spend It Right delivers more views.
            </>
          )}
        </div>

        <div className="mt-8 border-t border-[#ECEFED] pt-6 text-sm text-[#374151] space-y-2.5">
          <h3 className="font-semibold text-[#111827]">Design principles</h3>
          <p>
            <strong>Goal-first, zero filters:</strong> Starts directly from a plain sentence describing the launch and
            INR budget. Asks clarifying questions only when the answer changes spend.
          </p>
          <p>
            <strong>Zero hallucinated numbers:</strong> Language models interpret briefs and questions, while every
            rupee, view range, percentage, and audit score comes strictly from the trained server-side ML engine.
          </p>
          <p>
            <strong>Privacy & fairness by design:</strong> All creators are anonymized as Creator 01–N. Unusual metrics
            are surfaced as pre-booking verification checks, never accusations.
          </p>
        </div>
      </article>

      {/* PAGE 2: Data & Privacy */}
      <article className="print-page mb-8 rounded-xl border border-[#E2E5E0] bg-white p-8 sm:p-10">
        <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4 text-xs text-[#6B7280]">
          <span>Data Provenance, Splits & Leakage Audit</span>
          <span className="font-mono">Page 2 of 5</span>
        </div>

        <h2 className="mt-6 font-display text-2xl text-[#111827]">Dataset & Chronological Split</h2>
        <p className="mt-3 text-sm leading-relaxed text-[#4B5563]">
          {snapshot.datasetLabel}. The prototype treats <strong>{v.cutoffDate}</strong> as the planning date, splitting
          posts strictly forward in time with zero random shuffling:
        </p>

        <table className="mt-5 w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#E2E5E0] text-xs text-[#6B7280]">
              <th className="py-2">Window</th>
              <th className="py-2 text-right">Posts</th>
              <th className="py-2 pl-4">Role in pipeline</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECEFED] text-xs">
            <tr>
              <td className="py-2.5 font-medium text-[#111827]">Train (through {v.trainEndDate})</td>
              <td className="py-2.5 text-right font-mono tabular-nums">{v.trainPosts}</td>
              <td className="py-2.5 pl-4 text-[#4B5563]">Fit Ridge regression coefficients in log-lift space</td>
            </tr>
            <tr>
              <td className="py-2.5 font-medium text-[#111827]">Calibration (through {v.calEndDate})</td>
              <td className="py-2.5 text-right font-mono tabular-nums">{v.calibrationPosts}</td>
              <td className="py-2.5 pl-4 text-[#4B5563]">Compute finite-sample 80% split-conformal residual quantile</td>
            </tr>
            <tr>
              <td className="py-2.5 font-medium text-[#0F5132]">Held-out Test (after {v.cutoffDate})</td>
              <td className="py-2.5 text-right font-mono tabular-nums text-[#0F5132]">{v.testPosts}</td>
              <td className="py-2.5 pl-4 text-[#4B5563]">Report MAE, RMSE, empirical coverage & same-budget backtest</td>
            </tr>
          </tbody>
        </table>

        <h3 className="mt-8 text-sm font-semibold text-[#111827]">Explicit Leakage & Simulation Disclosures</h3>
        <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#4B5563]">
          {v.leakageCaveats.map((c, i) => (
            <li key={i}>• {c}</li>
          ))}
        </ul>
      </article>

      {/* PAGE 3: Architecture & Trained Model */}
      <article className="print-page mb-8 rounded-xl border border-[#E2E5E0] bg-white p-8 sm:p-10">
        <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4 text-xs text-[#6B7280]">
          <span>System Design & Three-Agent Architecture</span>
          <span className="font-mono">Page 3 of 5</span>
        </div>

        <h2 className="mt-6 font-display text-2xl text-[#111827]">Three Specialist Agents, One Decision</h2>
        <div className="mt-4 space-y-4 text-sm text-[#374151]">
          <div className="border-b border-[#ECEFED] pb-4">
            <h3 className="font-semibold text-[#111827]">1. Trend Scout (Damped Holt Exponential Smoothing)</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
              Aggregates pre-cutoff weekly topic median views, applies damped Holt smoothing (α=0.48, β=0.24, φ=0.85),
              and forecasts 4-week growth with uncertainty bands across 8 campaign topics.
            </p>
          </div>
          <div className="border-b border-[#ECEFED] pb-4">
            <h3 className="font-semibold text-[#111827]">2. Influencer Intel (Ridge Regression + Conformal Intervals)</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
              Predicts log-lift relative to each creator’s prior median using strictly pre-post features (format, Trend
              Scout growth, recent 3-vs-10 momentum, core topic match, short-reel pacing, ad load). Split conformal
              calibration scales intervals by √(1 + 2.2 / (n_comparable + 1)) so low-sample creators transparently show
              wider uncertainty ranges.
            </p>
          </div>
          <div className="border-b border-[#ECEFED] pb-4">
            <h3 className="font-semibold text-[#111827]">3. Campaign Auditor (Robust MAD Anomaly Signals)</h3>
            <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">
              Computes Modified Z-score on engagement-to-view rate, max-to-median spike ratio, comment diversity ratio,
              weekly posting bursts, and recent sponsored load. Surface disagreements are settled via transparent policy:
              Pilot cap (1 post), Hold pending check, Include full, or Exclude.
            </p>
          </div>
        </div>

        <h3 className="mt-6 text-sm font-semibold text-[#111827]">Learned Model Coefficients</h3>
        <div className="mt-2 grid grid-cols-2 gap-x-8 gap-y-1.5 text-xs">
          {v.modelWeights.map((w) => (
            <div key={w.feature} className="flex justify-between border-b border-[#F3F4F6] py-1">
              <span className="text-[#4B5563]">{w.feature}</span>
              <span className="font-mono tabular-nums text-[#111827]">
                {w.weight > 0 ? `+${w.weight.toFixed(3)}` : w.weight.toFixed(3)}
              </span>
            </div>
          ))}
        </div>
      </article>

      {/* PAGE 4: Validation & Honest Limits */}
      <article className="print-page mb-8 rounded-xl border border-[#E2E5E0] bg-white p-8 sm:p-10">
        <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4 text-xs text-[#6B7280]">
          <span>Validation Results & Worst Miss Audit</span>
          <span className="font-mono">Page 4 of 5</span>
        </div>

        <h2 className="mt-6 font-display text-2xl text-[#111827]">Baseline Comparison & Calibration</h2>
        <table className="mt-4 w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#E2E5E0] text-[#6B7280]">
              <th className="py-2">Model</th>
              <th className="py-2 text-right">MAE</th>
              <th className="py-2 text-right">RMSE</th>
              <th className="py-2 text-right">Median APE</th>
              <th className="py-2 text-right">R²</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#ECEFED] font-mono tabular-nums">
            {v.modelComparison.map((m) => (
              <tr key={m.name}>
                <td className="py-2.5 font-sans font-medium text-[#111827]">{m.name}</td>
                <td className="py-2.5 text-right">{formatViews(m.maeViews)}</td>
                <td className="py-2.5 text-right">{formatViews(m.rmseViews)}</td>
                <td className="py-2.5 text-right">{m.medianApePct}%</td>
                <td className="py-2.5 text-right">{m.rSquared}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 border-t border-[#ECEFED] pt-5 text-xs">
          <div>
            <p className="font-semibold text-[#111827]">80% Interval Calibration</p>
            <p className="mt-1 text-[#4B5563]">
              Empirical coverage: <strong>{v.calibration.empiricalCoveragePct}%</strong> ({v.calibration.belowLowPct}%
              below low, {v.calibration.aboveHighPct}% above high). Average relative width: {v.calibration.avgRelativeWidthPct}%.
            </p>
          </div>
          <div>
            <p className="font-semibold text-[#111827]">Same-Budget Backtest ({formatInr(bt.budgetInr)})</p>
            <p className="mt-1 text-[#4B5563]">
              Spend It Right: <strong>{formatViews(bt.spendItRight.realizedViews)} views</strong> ({bt.spendItRight.posts} posts,
              CPM {formatInr(bt.spendItRight.costPer1kViews)}) vs Most-Followed:{' '}
              <strong>{formatViews(bt.mostFollowed.realizedViews)} views</strong> ({bt.mostFollowed.posts} posts, CPM{' '}
              {formatInr(bt.mostFollowed.costPer1kViews)}).
            </p>
          </div>
        </div>

        <h3 className="mt-6 text-sm font-semibold text-[#111827]">Largest Individual Forecast Misses (Held-Out Test)</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E5E0] text-[#6B7280]">
                <th className="py-2">Creator · Date</th>
                <th className="py-2">Format</th>
                <th className="py-2 text-right">Predicted 80%</th>
                <th className="py-2 text-right">Actual</th>
                <th className="py-2 text-right">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFED] font-mono tabular-nums">
              {v.worstMisses.slice(0, 5).map((wm) => (
                <tr key={wm.postId}>
                  <td className="py-2 font-sans text-[#111827]">
                    {wm.creatorLabel} <span className="text-[#6B7280]">· {wm.postDate}</span>
                  </td>
                  <td className="py-2 font-sans capitalize text-[#4B5563]">{wm.format}</td>
                  <td className="py-2 text-right text-[#4B5563]">
                    {formatViews(wm.predictedLow)}–{formatViews(wm.predictedHigh)}
                  </td>
                  <td className="py-2 text-right text-[#111827]">{formatViews(wm.actualViews)}</td>
                  <td
                    className={`py-2 text-right ${
                      wm.direction === 'under_predicted' ? 'text-[#0F5132]' : 'text-[#991B1B]'
                    }`}
                  >
                    {formatSignedPct(wm.errorPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>

      {/* PAGE 5: Active Plan Snapshot, Rollout & Decision Limits */}
      <article className="print-page rounded-xl border border-[#E2E5E0] bg-white p-8 sm:p-10">
        <div className="flex items-center justify-between border-b border-[#ECEFED] pb-4 text-xs text-[#6B7280]">
          <span>Active Campaign Plan, Rollout &amp; Decision Limits</span>
          <span className="font-mono">Page 5 of 5</span>
        </div>

        {plan ? (
          <>
            <h2 className="mt-6 font-display text-2xl text-[#111827]">
              Active Plan Snapshot ({plan.planId} · {plan.intent.riskTolerance})
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#4B5563]">
              Goal: “{plan.intent.summary}” — Allocated <strong>{formatInr(plan.totals.allocatedInr)}</strong> of{' '}
              <strong>{formatInr(plan.totals.budgetInr)}</strong> ({formatInr(plan.totals.reserveInr)} reserve) across{' '}
              <strong>{plan.totals.creatorCount}</strong> creators ({plan.totals.totalPosts} posts). Expected 80% views
              range: <strong>{formatViews(plan.totals.viewsLow)}–{formatViews(plan.totals.viewsHigh)}</strong> (midpoint{' '}
              {formatViews(plan.totals.viewsPoint)}).
            </p>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E5E0] text-[#6B7280]">
                    <th className="py-2">Creator</th>
                    <th className="py-2">Format</th>
                    <th className="py-2 text-right">Posts</th>
                    <th className="py-2 text-right">Spend</th>
                    <th className="py-2 text-right">80% Views Range</th>
                    <th className="py-2 text-right">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFED] font-mono tabular-nums">
                  {plan.selected.slice(0, 14).map((row) => (
                    <tr key={row.creatorId}>
                      <td className="py-2 font-sans font-medium text-[#111827]">{row.creatorLabel}</td>
                      <td className="py-2 font-sans capitalize text-[#4B5563]">{row.recommendedFormat}</td>
                      <td className="py-2 text-right">{row.postsBooked}</td>
                      <td className="py-2 text-right">{formatInr(row.totalSpendInr)}</td>
                      <td className="py-2 text-right text-[#4B5563]">
                        {formatViews(row.predViewsLow)}–{formatViews(row.predViewsHigh)}
                      </td>
                      <td
                        className={`py-2 text-right font-sans font-medium ${
                          row.auditStatus === 'clear' ? 'text-[#0F5132]' : 'text-[#92400E]'
                        }`}
                      >
                        {row.auditStatus === 'clear' ? 'Clear' : 'Verify'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {plan.rolloutPhases.length > 0 && (
              <div className="mt-6 border-t border-[#ECEFED] pt-5">
                <h3 className="text-sm font-semibold text-[#111827]">Phased Rollout &amp; Gate Conditions</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {plan.rolloutPhases.slice(0, 4).map((ph) => (
                    <div key={ph.phase} className="rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111827]">{ph.phase}</span>
                        <span className="font-mono text-[#0F5132]">{formatInr(ph.spendInr)}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#6B7280]">{ph.windowLabel} · {ph.postCount} posts</p>
                      <p className="mt-1.5 text-[#374151]">{ph.focus}</p>
                      <p className="mt-1 text-[11px] text-[#6B7280]">Gate: {ph.gateCondition}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 grid gap-5 sm:grid-cols-2 border-t border-[#ECEFED] pt-5 text-xs">
              <div>
                <h3 className="font-semibold text-[#111827]">What Was Traded Off</h3>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-[#4B5563]">
                  {plan.tradeoffsGivenUp.slice(0, 3).map((t, i) => (
                    <li key={i}>• {t}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-[#111827]">What Could Prove This Plan Wrong</h3>
                <ul className="mt-2 space-y-1.5 leading-relaxed text-[#4B5563]">
                  {plan.falsificationChecks.slice(0, 3).map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
            </div>
          </>
        ) : (
          <>
            <h2 className="mt-6 font-display text-2xl text-[#111827]">Active Plan &amp; Known Model Limits</h2>
            <p className="mt-2 text-xs leading-relaxed text-[#4B5563]">
              No campaign plan is currently active. Create a plan in the Planner tab to populate this page with the
              creator-by-creator allocation table, rollout schedule, and specific tradeoffs.
            </p>
            <div className="mt-6 border-t border-[#ECEFED] pt-5">
              <h3 className="text-sm font-semibold text-[#111827]">Known Failure Modes &amp; Limits</h3>
              <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#4B5563]">
                {v.failureModes.map((fm) => (
                  <li key={fm.title}>
                    <strong className="text-[#111827]">{fm.title}</strong> ({fm.metric}): {fm.explanation}
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </article>
    </div>
  );
}
