import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  answerFollowupFallback,
  buildCampaignPlan,
  computePortfolioFrontier,
  getBacktestForBudget,
  getCreatorHistory,
  getEngineSnapshot,
  parseIntentHeuristic,
} from '../server/ml/engine';
import { buildReportPdfBuffer } from '../server/pdf/reportPdf';
import { attachPlanSignature, scrubPiiForLlm, verifyPlanSignature } from '../server/security';

function countPdfPages(buf: Buffer): number {
  const latin = buf.toString('latin1');
  const matches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

async function main() {
  const savePdfFlagIdx = process.argv.indexOf('--save-pdf');
  const savePdfPath = savePdfFlagIdx >= 0 ? process.argv[savePdfFlagIdx + 1] : null;

  console.log('Spend It Right — Reproducible Verification Suite');
  console.log('------------------------------------------------');

  // 1. Snapshot & Privacy / Anonymization Checks
  const snapshot = getEngineSnapshot();
  assert.ok(snapshot.creatorCount >= 20, `Expected >=20 creators, got ${snapshot.creatorCount}`);
  assert.ok(snapshot.postCount >= 200, `Expected >=200 posts, got ${snapshot.postCount}`);
  assert.ok(snapshot.trainEndDate <= snapshot.calEndDate, 'trainEndDate must be <= calEndDate');
  assert.ok(snapshot.calEndDate <= snapshot.cutoffDate, 'calEndDate must be <= cutoffDate');

  for (const pred of snapshot.predictions) {
    assert.match(pred.creatorLabel, /^Creator \d{2}$/, `Non-anonymized label leaked: ${pred.creatorLabel}`);
    assert.ok(
      pred.predictedViewsLow <= pred.predictedViewsPoint && pred.predictedViewsPoint <= pred.predictedViewsHigh,
      `Invalid interval for ${pred.creatorLabel}`
    );
  }
  console.log(`[PASS] Snapshot & anonymization: ${snapshot.creatorCount} creators, ${snapshot.postCount} dated posts (cutoff ${snapshot.cutoffDate})`);

  // 2. Check #1 — Strict Temporal Split
  const { trainPosts, calibrationPosts, testPosts } = snapshot.validation;
  assert.ok(trainPosts > 0 && calibrationPosts > 0 && testPosts > 0, 'All chronological splits must be non-empty');
  assert.equal(trainPosts + calibrationPosts + testPosts, snapshot.postCount, 'Split counts must sum to total posts');
  console.log(`[PASS] Temporal split (zero shuffling): ${trainPosts} train / ${calibrationPosts} cal / ${testPosts} held-out test`);

  // 3. Check #2 — Two Baselines + Persisted Live LLM Zero-Shot Baseline
  const model = snapshot.validation.modelComparison[0];
  const recentAvg = snapshot.validation.modelComparison[1];
  const followerRule = snapshot.validation.modelComparison[2];
  assert.ok(model && recentAvg && followerRule, 'Expected 3 model comparison rows');
  assert.ok(model.maeViews < recentAvg.maeViews, `Expected Ridge MAE (${model.maeViews}) < Recent Avg (${recentAvg.maeViews})`);
  assert.ok(model.maeViews < followerRule.maeViews, `Expected Ridge MAE (${model.maeViews}) < Follower Rule (${followerRule.maeViews})`);
  assert.ok(snapshot.validation.llmBenchmarkResult, 'Expected persisted live Gemini zero-shot baseline snapshot');
  console.log(
    `[PASS] Baselines: Ridge MAE ${model.maeViews.toLocaleString('en-IN')} vs Recent Avg ${recentAvg.maeViews.toLocaleString('en-IN')} vs Follower Rule ${followerRule.maeViews.toLocaleString('en-IN')}`
  );
  console.log(
    `[PASS] Live Gemini baseline snapshot: Ridge MAE ${snapshot.validation.llmBenchmarkResult.trainedMaeViews.toLocaleString('en-IN')} vs Gemini zero-shot ${snapshot.validation.llmBenchmarkResult.llmMaeViews.toLocaleString('en-IN')} (n=${snapshot.validation.llmBenchmarkResult.sampleSize})`
  );

  // 4. Check #3 — 80% Split-Conformal Coverage
  const cov = snapshot.validation.calibration.empiricalCoveragePct;
  assert.ok(cov >= 70 && cov <= 90, `Expected 80% nominal coverage near 80%, got ${cov}%`);
  console.log(`[PASS] 80% split-conformal coverage: ${cov}% (avg width ${snapshot.validation.calibration.avgRelativeWidthPct}%)`);

  // 5. Check #4 — Same-Budget Backtest
  const bt = getBacktestForBudget(1_000_000);
  assert.ok(bt.spendItRight.realizedViews > 0 && bt.mostFollowed.realizedViews > 0, 'Backtest realized views must be positive');
  assert.ok(bt.spendItRight.costPer1kViews > 0 && bt.mostFollowed.costPer1kViews > 0, 'Backtest CPM must be positive');
  assert.deepEqual(bt, snapshot.validation.backtest, 'Dynamic backtest at Rs 10L must match snapshot backtest identically');
  console.log(
    `[PASS] Same-budget Rs 10L backtest: Spend It Right CPM Rs ${bt.spendItRight.costPer1kViews} (${bt.spendItRight.realizedViews.toLocaleString('en-IN')} views) vs Most-Followed CPM Rs ${bt.mostFollowed.costPer1kViews} (${bt.mostFollowed.realizedViews.toLocaleString('en-IN')} views)`
  );

  // 6. Goal-First Plan, Frontier, History, and Plain-Language Pushback
  const goal = 'We are launching a lightweight sunscreen for college students and we have Rs 10 lakh.';
  const intent = parseIntentHeuristic(goal);
  assert.equal(intent.budgetInr, 1_000_000, 'Budget parser should extract Rs 10 lakh');

  const plan = buildCampaignPlan(intent);
  assert.ok(plan.selected.length > 0, 'Plan must select at least 1 creator');
  assert.ok(plan.totals.allocatedInr <= plan.totals.budgetInr, 'Plan must respect budget ceiling');

  const frontier = computePortfolioFrontier(intent);
  assert.ok(frontier.length >= 3, `Expected >=3 strategy frontier points, got ${frontier.length}`);

  const sampleCreatorId = plan.selected[0].creatorId;
  const history = getCreatorHistory(sampleCreatorId);
  assert.ok(history && history.posts.length > 0, 'Creator history endpoint must return pre-cutoff posts');

  const followup = answerFollowupFallback('Cut the budget to Rs 6L', plan);
  assert.ok(followup.shouldReplan && followup.updatedIntentPatch.budgetInr === 600_000, `Expected budget cut to Rs 6L, got ${followup.updatedIntentPatch.budgetInr}`);
  const cutPlan = buildCampaignPlan({ ...intent, ...followup.updatedIntentPatch }, plan);
  assert.ok(cutPlan.totals.allocatedInr <= 600_000, 'Replanned budget cut must stay <= Rs 6L');
  console.log(
    `[PASS] Planner workflow: ${plan.totals.creatorCount} creators (${plan.totals.totalPosts} posts, ${plan.disagreements.length} disagreements), frontier=${frontier.length}, Rs 6L replan=Rs ${cutPlan.totals.allocatedInr.toLocaleString('en-IN')}`
  );

  // 7. Security Integrity & PII Redaction Checks
  const signedPlan = attachPlanSignature(plan);
  assert.equal(verifyPlanSignature(signedPlan), true, 'Valid HMAC plan signature must verify');
  const tamperedPlan = { ...signedPlan, totals: { ...signedPlan.totals, viewsPoint: 999_999_999 } };
  assert.equal(verifyPlanSignature(tamperedPlan), false, 'Tampered plan payload must fail HMAC verification');
  const scrubbed = scrubPiiForLlm('Budget Rs 1000000 (Rs 10,00,000) email me at manager@example.com, +91 98765 43210, or 9876543210');
  assert.ok(!scrubbed.includes('manager@example.com'), 'Email must be scrubbed before LLM calls');
  assert.ok(!scrubbed.includes('98765'), 'Phone numbers must be scrubbed before LLM calls');
  assert.ok(scrubbed.includes('1000000') && scrubbed.includes('10,00,000'), 'Plain and comma budget numbers must be preserved');
  console.log('[PASS] Security checks: HMAC signing/tamper rejection & PII redaction verified');

  // 8. Standalone 5-Page PDF Generation
  const pdfBuf = await buildReportPdfBuffer(snapshot, signedPlan);
  const pageCount = countPdfPages(pdfBuf);
  assert.equal(pageCount, 5, `Report PDF must be strictly 5 pages, got ${pageCount}`);
  assert.ok(pdfBuf.length > 5_000, 'Report PDF buffer unexpectedly small');

  if (savePdfPath) {
    const resolved = path.resolve(savePdfPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, pdfBuf);
    console.log(`[PASS] Saved 5-page PDF (${pdfBuf.length.toLocaleString('en-IN')} bytes) -> ${resolved}`);
  } else {
    console.log(`[PASS] Standalone PDF verified: exact ${pageCount} pages (${pdfBuf.length.toLocaleString('en-IN')} bytes)`);
  }

  console.log('------------------------------------------------');
  console.log('ALL CHECKS PASSED.');
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
