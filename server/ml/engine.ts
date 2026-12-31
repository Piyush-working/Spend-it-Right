import {
  AuditSignal,
  BaselineComparison,
  CampaignIntent,
  CampaignPlan,
  ContentFormat,
  CreatorHistoryResponse,
  CreatorPrediction,
  CreatorProfile,
  CsvUploadSummary,
  DisagreementPolicy,
  EngineSnapshot,
  FrontierPoint,
  PlanDisagreement,
  PlannedCreatorLine,
  PostRecord,
  RolloutPhase,
  SkippedCreatorLine,
  TopicId,
  TrendForecast,
  ValidationMetrics,
} from '../../shared/types.js';
import {
  CAL_END_WEEK,
  CUTOFF_DATE,
  TOPICS,
  TRAIN_END_DATE,
  TRAIN_END_WEEK,
  weekToDateString,
} from '../data/dataset.js';
import { DEXFLUENCE_MARKET_BENCHMARK } from '../data/dexfluence.js';
import {
  REAL_YOUTUBE_CREATORS,
  REAL_YOUTUBE_FETCHED_AT,
  REAL_YOUTUBE_POSTS,
} from '../data/realYoutubeSnapshot.js';
import { DEFAULT_LLM_BASELINE_RESULT } from '../data/llmBaselineSnapshot.js';

// ---------- Linear Algebra Helpers (Ridge Regression via Gauss-Jordan) ----------
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    const tmp = M[col];
    M[col] = M[pivot];
    M[pivot] = tmp;

    const div = Math.abs(M[col][col]) < 1e-10 ? 1e-10 : M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= div;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }
  return M.map((row) => row[n]);
}

function fitRidge(X: number[][], y: number[], lambda = 3.0): number[] {
  const p = X[0].length;
  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty: number[] = Array(p).fill(0);

  for (let i = 0; i < X.length; i++) {
    const xi = X[i];
    for (let j = 0; j < p; j++) {
      Xty[j] += xi[j] * y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += xi[j] * xi[k];
      }
    }
  }
  // Do not penalize intercept (index 0)
  for (let j = 1; j < p; j++) {
    XtX[j][j] += lambda;
  }
  return solveLinearSystem(XtX, Xty);
}

function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

// ---------- Specialist Agent 1: Trend Scout (Damped Holt Exponential Smoothing) ----------
function runTrendScout(postsPreCutoff: PostRecord[], maxWeek: number): TrendForecast[] {
  const alpha = 0.48;
  const beta = 0.24;
  const phi = 0.85; // damping factor for realistic 4-week projection

  return TOPICS.map((topicMeta) => {
    const weeklyEngagement: number[] = [];
    for (let w = 0; w <= maxWeek; w++) {
      const wPosts = postsPreCutoff.filter((p) => p.topic === topicMeta.id && p.weekIndex === w);
      const val = wPosts.length > 0 ? median(wPosts.map((p) => p.views)) : 0;
      weeklyEngagement.push(val);
    }
    // Fill missing weeks with prior non-zero mean
    const nonzero = weeklyEngagement.filter((v) => v > 0);
    const fallback = nonzero.length > 0 ? mean(nonzero) : 35000;
    const filled = weeklyEngagement.map((v, i) => (v > 0 ? v : i > 0 ? weeklyEngagement[i - 1] || fallback : fallback));
    const baseRef = mean(filled.slice(0, Math.max(3, Math.floor(filled.length * 0.25)))) || fallback;
    const indexed = filled.map((v) => Number(((v / baseRef) * 100).toFixed(1)));

    // Holt's damped linear smoothing
    let level = indexed[0] ?? 100;
    let trend = indexed.length > 2 ? (indexed[2] - indexed[0]) / 2 : 0;
    for (let i = 1; i < indexed.length; i++) {
      const prevLevel = level;
      level = alpha * indexed[i] + (1 - alpha) * (prevLevel + phi * trend);
      trend = beta * (level - prevLevel) + (1 - beta) * phi * trend;
    }

    const historicalWeekly = indexed.map((idx, w) => ({
      week: w + 1,
      weekDate: weekToDateString(w),
      index: idx,
    }));

    const residualStd =
      indexed.length > 4
        ? Math.sqrt(
            mean(
              indexed.slice(2).map((v, i) => {
                const diff = v - indexed[i + 1];
                return diff * diff;
              })
            )
          )
        : 12;

    const forecastWeekly = [1, 2, 3, 4].map((h) => {
      const dampedSum = (phi * (1 - Math.pow(phi, h))) / (1 - phi);
      const fVal = Math.max(40, level + dampedSum * trend);
      const band = 1.28 * residualStd * Math.sqrt(h * 0.6);
      return {
        week: maxWeek + 1 + h,
        weekDate: weekToDateString(maxWeek + h),
        index: Number(fVal.toFixed(1)),
        low: Number(Math.max(35, fVal - band).toFixed(1)),
        high: Number((fVal + band).toFixed(1)),
      };
    });

    const latestLevel = level;
    const endForecast = forecastWeekly[forecastWeekly.length - 1].index;
    // Blend smoothed 4-week projection with recent slope momentum
    const earlyWindow = mean(indexed.slice(Math.max(0, indexed.length - 10), Math.max(1, indexed.length - 5))) || latestLevel;
    const recentWindow = mean(indexed.slice(-5)) || latestLevel;
    const observedSlopePct = ((recentWindow - earlyWindow) / Math.max(1, earlyWindow)) * 100;
    const rawGrowthPct = 0.55 * (((endForecast - latestLevel) / Math.max(1, latestLevel)) * 100) + 0.45 * observedSlopePct;
    const forecastGrowthPct = Number(Math.max(-45, Math.min(65, rawGrowthPct)).toFixed(1));

    const momentumState: TrendForecast['momentumState'] =
      forecastGrowthPct >= 6 ? 'rising' : forecastGrowthPct <= -4 ? 'cooling' : 'steady';

    const topicPostCount = postsPreCutoff.filter((p) => p.topic === topicMeta.id).length;
    const confidenceLabel: TrendForecast['confidenceLabel'] =
      topicPostCount >= 75 && residualStd < 16 ? 'High' : topicPostCount >= 35 ? 'Moderate' : 'Low';

    const note =
      momentumState === 'rising'
        ? `Damped forecast points to +${forecastGrowthPct.toFixed(1)}% category attention over the next 4 weeks based on ${topicPostCount} pre-cutoff posts.`
        : momentumState === 'cooling'
          ? `Category momentum is easing (${forecastGrowthPct.toFixed(1)}%); back only standout formats with clear cost efficiency.`
          : `Category volume is holding steady (${forecastGrowthPct >= 0 ? '+' : ''}${forecastGrowthPct.toFixed(1)}%). Format choice matters more than timing.`;

    return {
      topicId: topicMeta.id,
      label: topicMeta.label,
      shortLabel: topicMeta.shortLabel,
      currentWeeklyVolume: topicPostCount,
      forecastGrowthPct,
      momentumState,
      accelerationScore: Number(trend.toFixed(2)),
      confidenceLabel,
      historicalWeekly,
      forecastWeekly,
      note,
    };
  });
}

// ---------- Specialist Agent 2: Campaign Auditor (Robust MAD Anomaly Detection) ----------
function runCampaignAuditor(
  creators: CreatorProfile[],
  postsPreCutoff: PostRecord[]
): AuditSignal[] {
  const globalEngRates = postsPreCutoff.map((p) => p.engagements / Math.max(1, p.views));
  const medRate = median(globalEngRates) || 0.05;
  const madRate = median(globalEngRates.map((r) => Math.abs(r - medRate))) || 0.015;

  return creators.map((creator) => {
    const cPosts = postsPreCutoff.filter((p) => p.creatorId === creator.creatorId);
    const ratios = cPosts.map((p) => p.engagements / Math.max(1, p.views));
    const creatorMedRatio = median(ratios) || medRate;
    const viewsArr = cPosts.map((p) => p.views);
    const medViews = median(viewsArr) || 1;
    const maxViews = Math.max(...viewsArr, 1);
    const spikeKurtosisRatio = Number((maxViews / medViews).toFixed(2));
    const engViewZScore = Number(((0.6745 * (creatorMedRatio - medRate)) / madRate).toFixed(2));
    const commentDiversity = Number((mean(cPosts.map((p) => p.commentDiversityRatio)) || 0.8).toFixed(2));

    // Max weekly posting burst
    const weekCounts = new Map<number, number>();
    for (const p of cPosts) weekCounts.set(p.weekIndex, (weekCounts.get(p.weekIndex) || 0) + 1);
    const maxBurst = Math.max(...Array.from(weekCounts.values()), 1);

    const recent5 = cPosts.slice(-5);
    const sponsoredShareRecent =
      recent5.length > 0 ? Number((recent5.filter((p) => p.isSponsored).length / recent5.length).toFixed(2)) : 0;

    const flags: string[] = [];
    let riskScore = 0;

    if (engViewZScore > 2.1) {
      flags.push(`Engagement rate is ${engViewZScore.toFixed(1)} MAD above peer median — verify audience authenticity`);
      riskScore += 32;
    }
    if (spikeKurtosisRatio > 4.2) {
      flags.push(`Single-post spike reached ${spikeKurtosisRatio}× median views — check for paid boosts or giveaways`);
      riskScore += 28;
    }
    if (commentDiversity < 0.56) {
      flags.push(`Comment threads show lower diversity (${Math.round(commentDiversity * 100)}%) — sample replies manually`);
      riskScore += 34;
    }
    if (maxBurst >= 4) {
      flags.push(`Sudden posting burst (${maxBurst} posts in one week) differs from normal cadence`);
      riskScore += 18;
    }
    if (sponsoredShareRecent >= 0.6) {
      flags.push(`High recent ad load (${Math.round(sponsoredShareRecent * 100)}% of last 5 posts sponsored)`);
      riskScore += 12;
    }

    riskScore = Math.min(100, riskScore);
    const status: AuditSignal['status'] =
      riskScore >= 75 ? 'flag' : riskScore >= 32 ? 'verify' : 'clear';

    const brandSafetyFit: AuditSignal['brandSafetyFit'] =
      status === 'flag' ? 'review' : status === 'verify' ? 'moderate' : 'high';

    const recommendation =
      status === 'clear'
        ? 'No unusual engagement patterns detected prior to cutoff.'
        : status === 'verify'
          ? 'Keep on shortlist with a pilot cap or request raw audience-retention screenshots before full commitment.'
          : 'Pause full spend until comment quality and boost history are reviewed — treated as a check, not an accusation.';

    return {
      creatorId: creator.creatorId,
      creatorLabel: creator.creatorLabel,
      archetype: creator.archetype,
      status,
      riskScore,
      engViewRatio: Number((creatorMedRatio * 100).toFixed(2)),
      engViewZScore,
      spikeKurtosisRatio,
      commentDiversity,
      burstRatePerWeek: maxBurst,
      sponsoredShareRecent,
      flags,
      recommendation,
      brandSafetyFit,
    };
  });
}

// ---------- Feature Engineering (Strictly Pre-Post, Zero Outcome Leakage) ----------
const FEATURE_NAMES = [
  'Intercept',
  'Format: Tutorial',
  'Format: Review',
  'Format: Routine',
  'Format: Vlog',
  'Topic Forecast Growth',
  'Recent 3-vs-10 Momentum',
  'Core Topic Match',
  'Short Reel (≤52s)',
  'Sponsored Post Flag',
  'Log Prior Scale',
];

const FEATURE_INTERPRETATIONS: Record<string, string> = {
  Intercept: 'Baseline log-lift relative to each creator’s historical median',
  'Format: Tutorial': 'Step-by-step teaching format lift vs unboxing baseline',
  'Format: Review': 'Comparison/evaluation format lift vs unboxing baseline',
  'Format: Routine': 'Daily-habit integration format lift vs unboxing baseline',
  'Format: Vlog': 'General lifestyle vlog adjustment vs unboxing baseline',
  'Topic Forecast Growth': 'Trend Scout 4-week category growth tailwind',
  'Recent 3-vs-10 Momentum': 'Creator’s recent 3-post velocity vs trailing 10-post median',
  'Core Topic Match': 'Lift when posting inside creator’s primary niche',
  'Short Reel (≤52s)': 'Retention benefit for concise short-form pacing',
  'Sponsored Post Flag': 'Typical audience discount on disclosed ad posts',
  'Log Prior Scale': 'Mean-reversion adjustment for very large vs rising channels',
};

function buildFeatureVector(params: {
  format: ContentFormat;
  topicGrowthPct: number;
  recentMomentumLog: number;
  isCoreTopic: boolean;
  durationSec: number;
  isSponsored: boolean;
  priorMedianViews: number;
}): number[] {
  const { format, topicGrowthPct, recentMomentumLog, isCoreTopic, durationSec, isSponsored, priorMedianViews } = params;
  return [
    1.0,
    format === 'tutorial' ? 1 : 0,
    format === 'review' ? 1 : 0,
    format === 'routine' ? 1 : 0,
    format === 'vlog' ? 1 : 0,
    Math.max(-0.5, Math.min(0.8, topicGrowthPct / 100)),
    Math.max(-0.8, Math.min(0.8, recentMomentumLog)),
    isCoreTopic ? 1 : 0,
    durationSec <= 52 ? 1 : 0,
    isSponsored ? 1 : 0,
    (Math.log(Math.max(1000, priorMedianViews)) - 10.7) / 0.8,
  ];
}

// Compute strictly pre-post creator history stats before a given post index/date
function getPriorCreatorStats(history: PostRecord[]) {
  if (history.length === 0) {
    return {
      medianViews: 40000,
      medianEngRate: 0.05,
      recentAvgViews: 40000,
      recentMomentumLog: 0,
      totalCount: 0,
    };
  }
  const allViews = history.map((p) => p.views);
  const medViews = median(allViews);
  const recent5 = history.slice(-5);
  const recent3 = history.slice(-3);
  const recent10 = history.slice(-10);
  const recentAvgViews = mean(recent5.map((p) => p.views));
  const m3 = median(recent3.map((p) => p.views));
  const m10 = median(recent10.map((p) => p.views));
  const recentMomentumLog = Math.log((m3 + 1) / (m10 + 1));
  const medianEngRate = median(history.map((p) => p.engagements / Math.max(1, p.views)));
  return {
    medianViews: medViews,
    medianEngRate,
    recentAvgViews,
    recentMomentumLog,
    totalCount: history.length,
  };
}

// ---------- In-Memory Active Engine State ----------
interface TrainedModelState {
  creators: CreatorProfile[];
  posts: PostRecord[];
  testPosts: PostRecord[];
  datasetLabel: string;
  isCustomDataset: boolean;
  cutoffDate: string;
  trainEndDate: string;
  calEndDate: string;
  maxPreCutoffWeek: number;
  trends: TrendForecast[];
  audits: AuditSignal[];
  weights: number[];
  conformalQuantile80: number;
  validation: ValidationMetrics;
  predictions: CreatorPrediction[];
  llmBenchmarkResult: ValidationMetrics['llmBenchmarkResult'];
  lastUploadSummary?: CsvUploadSummary | null;
}

interface RawUploadedRow {
  creatorId: string;
  postDate: string;
  topic: TopicId;
  format: ContentFormat;
  followers: number;
  views: number;
  likes: number;
  comments: number;
  isSponsored: boolean;
  durationSec: number;
  fee: number;
  commentDiv: number;
}

let activeState: TrainedModelState | null = null;
let activeCustomRawRows: RawUploadedRow[] = [];
let activeCustomFileNames: string[] = [];

function trainPipeline(
  creators: CreatorProfile[],
  allPosts: PostRecord[],
  datasetLabel: string,
  isCustomDataset: boolean,
  useQuantileSplit = isCustomDataset
): TrainedModelState {
  const sorted = [...allPosts].sort((a, b) => a.postDate.localeCompare(b.postDate));
  const minWeek = Math.min(...sorted.map((p) => p.weekIndex));

  let trainPostsList: PostRecord[];
  let calPostsList: PostRecord[];
  let testPosts: PostRecord[];
  let trainEndWeek = TRAIN_END_WEEK;
  let calEndWeek = CAL_END_WEEK;

  if (useQuantileSplit && sorted.length >= 10) {
    // Exact chronological 60% / 18% / 22% split ensures balanced train, cal, and test even on bursty YouTube uploads
    const trainEndIdx = Math.max(4, Math.floor(sorted.length * 0.6));
    const calEndIdx = Math.max(trainEndIdx + 3, Math.min(sorted.length - 3, Math.floor(sorted.length * 0.78)));
    trainPostsList = sorted.slice(0, trainEndIdx);
    calPostsList = sorted.slice(trainEndIdx, calEndIdx);
    testPosts = sorted.slice(calEndIdx);
    trainEndWeek = Math.max(minWeek, trainPostsList[trainPostsList.length - 1]?.weekIndex ?? minWeek);
    calEndWeek = Math.max(trainEndWeek, calPostsList[calPostsList.length - 1]?.weekIndex ?? trainEndWeek);
  } else {
    trainPostsList = sorted.filter((p) => p.weekIndex <= TRAIN_END_WEEK);
    calPostsList = sorted.filter((p) => p.weekIndex > TRAIN_END_WEEK && p.weekIndex <= CAL_END_WEEK);
    testPosts = sorted.filter((p) => p.weekIndex > CAL_END_WEEK);
  }

  const trainEndDate = trainPostsList[trainPostsList.length - 1]?.postDate || TRAIN_END_DATE;
  const calEndDate = calPostsList[calPostsList.length - 1]?.postDate || CUTOFF_DATE;

  const postsPreCutoff = [...trainPostsList, ...calPostsList];
  const creatorMap = new Map(creators.map((c) => [c.creatorId, c]));

  // Agent 1: Trend Scout (strictly pre-cutoff)
  const trends = runTrendScout(postsPreCutoff, calEndWeek);
  const trendMap = new Map(trends.map((t) => [t.topicId, t]));

  // Agent 2: Campaign Auditor (strictly pre-cutoff)
  const audits = runCampaignAuditor(creators, postsPreCutoff);
  const auditMap = new Map(audits.map((a) => [a.creatorId, a]));

  // Build strict expanding-window feature matrices (zero future leakage)
  const XTrain: number[][] = [];
  const yTrain: number[] = [];

  const calRecords: Array<{
    normResidual: number;
    absLogResidual: number;
    post: PostRecord;
  }> = [];

  const rollingByCreator = new Map<string, PostRecord[]>();

  // Pass 1: Fit Ridge Regression on TRAIN split strictly using prior posts
  for (const post of trainPostsList) {
    const history = rollingByCreator.get(post.creatorId) || [];
    if (history.length >= 3) {
      const stats = getPriorCreatorStats(history);
      const creator = creatorMap.get(post.creatorId);
      const topicGrowthPct = trendMap.get(post.topic)?.forecastGrowthPct ?? 0;
      const feat = buildFeatureVector({
        format: post.format,
        topicGrowthPct,
        recentMomentumLog: stats.recentMomentumLog,
        isCoreTopic: creator ? post.topic === creator.primaryTopic : true,
        durationSec: post.durationSec,
        isSponsored: post.isSponsored,
        priorMedianViews: stats.medianViews,
      });
      const targetLogLift = Math.log((post.views + 1) / (stats.medianViews + 1));
      // Winsorize extreme training target outliers so Ridge weights reflect typical dynamics
      const clippedTarget = Math.max(-1.4, Math.min(1.4, targetLogLift));
      XTrain.push(feat);
      yTrain.push(clippedTarget);
    }
    history.push(post);
    rollingByCreator.set(post.creatorId, history);
  }

  const weights = XTrain.length > 15 ? fitRidge(XTrain, yTrain, 4.5) : FEATURE_NAMES.map(() => 0);

  // Pass 2: Conformal calibration on CAL split (normalized by sample-size uncertainty factor)
  for (const post of calPostsList) {
    const history = rollingByCreator.get(post.creatorId) || [];
    const stats = getPriorCreatorStats(history);
    const comparableCount = history.filter((p) => p.format === post.format).length;
    const scaleFactor = Math.sqrt(1 + 2.2 / Math.max(2, comparableCount + 1));
    const creator = creatorMap.get(post.creatorId);
    const topicGrowthPct = trendMap.get(post.topic)?.forecastGrowthPct ?? 0;
    const feat = buildFeatureVector({
      format: post.format,
      topicGrowthPct,
      recentMomentumLog: stats.recentMomentumLog,
      isCoreTopic: creator ? post.topic === creator.primaryTopic : true,
      durationSec: post.durationSec,
      isSponsored: post.isSponsored,
      priorMedianViews: stats.medianViews,
    });
    const predLogLift = dot(weights, feat);
    const actualLogLift = Math.log((post.views + 1) / (stats.medianViews + 1));
    const absErr = Math.abs(actualLogLift - predLogLift);
    calRecords.push({ normResidual: absErr / scaleFactor, absLogResidual: absErr, post });
    history.push(post);
    rollingByCreator.set(post.creatorId, history);
  }

  // Finite-sample conformal quantile at nominal (1 - alpha) = 0.80
  const calScores = calRecords.map((r) => r.normResidual).sort((a, b) => a - b);
  const nCal = calScores.length;
  const kIndex = Math.min(nCal - 1, Math.max(0, Math.ceil((nCal + 1) * 0.82) - 1));
  const conformalQuantile80 = nCal > 0 ? calScores[kIndex] * 1.08 : 0.4;

  // Pass 3: Evaluate strictly on held-out TEST split ("Test on later posts")
  const testResults: ValidationMetrics['scatterSample'] = [];
  const trainedErrors: number[] = [];
  const recentErrors: number[] = [];
  const heuristicErrors: number[] = [];
  const actuals: number[] = [];
  const trainedPreds: number[] = [];
  const recentPreds: number[] = [];
  const heuristicPreds: number[] = [];

  for (const post of testPosts) {
    const history = rollingByCreator.get(post.creatorId) || [];
    const stats = getPriorCreatorStats(history);
    const comparableCount = history.filter((p) => p.format === post.format).length;
    const scaleFactor = Math.sqrt(1 + 2.2 / Math.max(2, comparableCount + 1));
    const creator = creatorMap.get(post.creatorId);
    const topicGrowthPct = trendMap.get(post.topic)?.forecastGrowthPct ?? 0;

    const feat = buildFeatureVector({
      format: post.format,
      topicGrowthPct,
      recentMomentumLog: stats.recentMomentumLog,
      isCoreTopic: creator ? post.topic === creator.primaryTopic : true,
      durationSec: post.durationSec,
      isSponsored: post.isSponsored,
      priorMedianViews: stats.medianViews,
    });

    const predLogLift = dot(weights, feat);
    const predViews = Math.max(1000, Math.round(stats.medianViews * Math.exp(predLogLift)));
    const halfBand = conformalQuantile80 * scaleFactor;
    const predLow = Math.max(500, Math.round(stats.medianViews * Math.exp(predLogLift - halfBand)));
    const predHigh = Math.round(stats.medianViews * Math.exp(predLogLift + halfBand));

    const recentAvg = Math.max(1000, Math.round(stats.recentAvgViews));
    // Naive follower-based heuristic baseline (what managers often guess without a trained model)
    const heuristicViews = Math.max(1000, Math.round(post.followersSnapshot * 0.28));

    const covered = post.views >= predLow && post.views <= predHigh;
    const errorPct = Number((((predViews - post.views) / Math.max(1, post.views)) * 100).toFixed(1));

    actuals.push(post.views);
    trainedPreds.push(predViews);
    recentPreds.push(recentAvg);
    heuristicPreds.push(heuristicViews);
    trainedErrors.push(Math.abs(predViews - post.views));
    recentErrors.push(Math.abs(recentAvg - post.views));
    heuristicErrors.push(Math.abs(heuristicViews - post.views));

    testResults.push({
      postId: post.postId,
      creatorId: post.creatorId,
      creatorLabel: post.creatorLabel,
      format: post.format,
      topic: post.topic,
      postDate: post.postDate,
      actualViews: post.views,
      predictedLow: predLow,
      predictedPoint: predViews,
      predictedHigh: predHigh,
      recentAvgViews: recentAvg,
      covered,
      errorPct,
      followersSnapshot: post.followersSnapshot,
      usualMedianViews: Math.round(stats.medianViews),
      isSponsored: post.isSponsored,
      durationSec: post.durationSec,
      trendGrowthPct: topicGrowthPct,
    });

    history.push(post);
    rollingByCreator.set(post.creatorId, history);
  }

  const rmse = (errs: number[]) => Math.round(Math.sqrt(mean(errs.map((e) => e * e))));
  const medApe = (preds: number[], acts: number[]) =>
    Number(median(preds.map((p, i) => (Math.abs(p - acts[i]) / Math.max(1, acts[i])) * 100)).toFixed(1));
  const r2 = (preds: number[], acts: number[]) => {
    const yMean = mean(acts);
    const ssTot = acts.reduce((acc, y) => acc + Math.pow(y - yMean, 2), 0) || 1;
    const ssRes = acts.reduce((acc, y, i) => acc + Math.pow(y - preds[i], 2), 0);
    return Number((1 - ssRes / ssTot).toFixed(2));
  };

  // Generate forward-looking creator predictions as of CUTOFF_DATE for campaign planning
  const preCutoffHistoryMap = new Map<string, PostRecord[]>();
  for (const p of postsPreCutoff) {
    const arr = preCutoffHistoryMap.get(p.creatorId) || [];
    arr.push(p);
    preCutoffHistoryMap.set(p.creatorId, arr);
  }

  const predictions: CreatorPrediction[] = creators.map((creator) => {
    const history = preCutoffHistoryMap.get(creator.creatorId) || [];
    const stats = getPriorCreatorStats(history);
    const recommendedFormat = creator.preferredFormat;
    const comparableFormatPosts = history.filter((p) => p.format === recommendedFormat).length;
    const scaleFactor = Math.sqrt(1 + 2.2 / Math.max(2, comparableFormatPosts + 1));
    const trendObj = trendMap.get(creator.primaryTopic)!;
    const topicGrowthPct = trendObj?.forecastGrowthPct ?? 0;

    const feat = buildFeatureVector({
      format: recommendedFormat,
      topicGrowthPct,
      recentMomentumLog: stats.recentMomentumLog,
      isCoreTopic: true,
      durationSec: recommendedFormat === 'tutorial' ? 42 : recommendedFormat === 'vlog' ? 74 : 46,
      isSponsored: true, // Planning for a sponsored brand post!
      priorMedianViews: stats.medianViews,
    });

    const predLogLift = dot(weights, feat);
    const predictedViewsPoint = Math.max(1000, Math.round(stats.medianViews * Math.exp(predLogLift)));
    const halfBand = conformalQuantile80 * scaleFactor;
    const predictedViewsLow = Math.max(500, Math.round(stats.medianViews * Math.exp(predLogLift - halfBand)));
    const predictedViewsHigh = Math.round(stats.medianViews * Math.exp(predLogLift + halfBand));

    const engRate = Math.max(0.015, Math.min(0.18, stats.medianEngRate * 0.85)); // sponsored engagement adjustment
    const predictedEngPoint = Math.round(predictedViewsPoint * engRate);
    const predictedEngLow = Math.round(predictedViewsLow * engRate * 0.9);
    const predictedEngHigh = Math.round(predictedViewsHigh * engRate * 1.1);

    const liftVsUsualPct = Number((((predictedViewsPoint - stats.medianViews) / Math.max(1, stats.medianViews)) * 100).toFixed(1));
    const uncertaintyWidthPct = Number((((predictedViewsHigh - predictedViewsLow) / Math.max(1, predictedViewsPoint)) * 100).toFixed(0));
    const certaintyLabel: CreatorPrediction['certaintyLabel'] =
      comparableFormatPosts >= 11 && uncertaintyWidthPct <= 95
        ? 'High'
        : comparableFormatPosts >= 6 && uncertaintyWidthPct <= 135
          ? 'Moderate'
          : 'Low';

    const audit = auditMap.get(creator.creatorId)!;
    // Key Hackathon Requirement: explicit agent disagreement!
    const hasDisagreement =
      (trendObj.momentumState === 'rising' || liftVsUsualPct > -5) && audit.status !== 'clear';
    const disagreementSummary = hasDisagreement
      ? `Trend Scout sees ${trendObj.shortLabel} at ${topicGrowthPct >= 0 ? '+' : ''}${topicGrowthPct.toFixed(1)}% and Influencer Intel forecasts ${Math.round(predictedViewsPoint / 1000)}K views, but Campaign Auditor flagged ${audit.flags.length} check${audit.flags.length > 1 ? 's' : ''} before full booking.`
      : undefined;

    const costPer1kViewsPoint = Math.round((creator.simulatedFeeInr / Math.max(1, predictedViewsPoint)) * 1000);
    const expectedEngPer1kInr = Number(((predictedEngPoint / Math.max(1, creator.simulatedFeeInr)) * 1000).toFixed(1));

    const formatName = recommendedFormat.charAt(0).toUpperCase() + recommendedFormat.slice(1);
    const whyLine = `${formatName} posts are projected ${liftVsUsualPct >= 0 ? `+${liftVsUsualPct}% above` : `${liftVsUsualPct}% vs`} their usual baseline (${Math.round(stats.medianViews / 1000)}K median views), with ${trendObj.shortLabel} trending ${topicGrowthPct >= 0 ? '+' : ''}${topicGrowthPct.toFixed(1)}%.`;
    const riskLine =
      comparableFormatPosts < 7
        ? `Lower certainty on reach: only ${comparableFormatPosts} comparable ${recommendedFormat} posts in pre-cutoff history (80% interval spans ±${Math.round(uncertaintyWidthPct / 2)}%).`
        : audit.status !== 'clear'
          ? `Auditor recommends verifying: ${audit.flags[0]}`
          : `Based on ${comparableFormatPosts} comparable ${recommendedFormat} posts prior to ${calEndDate}.`;

    return {
      creatorId: creator.creatorId,
      creatorLabel: creator.creatorLabel,
      archetype: creator.archetype,
      primaryTopic: creator.primaryTopic,
      recommendedFormat,
      followersSnapshot: creator.followersSnapshot,
      simulatedFeeInr: creator.simulatedFeeInr,
      totalHistoryPosts: history.length,
      comparableFormatPosts,
      usualMedianViews: Math.round(stats.medianViews),
      usualMedianEngagements: Math.round(stats.medianViews * stats.medianEngRate),
      predictedViewsLow,
      predictedViewsPoint,
      predictedViewsHigh,
      predictedEngLow,
      predictedEngPoint,
      predictedEngHigh,
      liftVsUsualPct,
      uncertaintyWidthPct,
      certaintyLabel,
      topicMatch: 'core',
      trendGrowthPct: topicGrowthPct,
      audit,
      hasDisagreement,
      disagreementSummary,
      costPer1kViewsPoint,
      expectedEngPer1kInr,
      whyLine,
      riskLine,
    };
  });

  // Calibration metrics
  const empiricalCoveragePct = Number(
    ((testResults.filter((t) => t.covered).length / Math.max(1, testResults.length)) * 100).toFixed(1)
  );
  const belowLowPct = Number(
    ((testResults.filter((t) => t.actualViews < t.predictedLow).length / Math.max(1, testResults.length)) * 100).toFixed(1)
  );
  const aboveHighPct = Number(
    ((testResults.filter((t) => t.actualViews > t.predictedHigh).length / Math.max(1, testResults.length)) * 100).toFixed(1)
  );
  const avgRelativeWidthPct = Number(
    mean(testResults.map((t) => ((t.predictedHigh - t.predictedLow) / Math.max(1, t.predictedPoint)) * 100)).toFixed(0)
  );

  const formats: ContentFormat[] = ['tutorial', 'review', 'routine', 'vlog', 'unboxing'];
  const byFormat = formats.map((fmt) => {
    const subset = testResults.filter((t) => t.format === fmt);
    const cov = subset.length > 0 ? Number(((subset.filter((t) => t.covered).length / subset.length) * 100).toFixed(1)) : 0;
    const maeV = subset.length > 0 ? Math.round(mean(subset.map((t) => Math.abs(t.predictedPoint - t.actualViews)))) : 0;
    const statusNote =
      subset.length === 0
        ? 'No held-out posts'
        : Math.abs(cov - 80) <= 6
          ? 'Well-calibrated'
          : cov < 74
            ? 'Slightly narrow — viral spikes exceed upper bound'
            : 'Conservative — wider than required';
    return { format: fmt, count: subset.length, coveragePct: cov, maeViews: maeV, statusNote };
  });

  const sparseCreators = new Set(predictions.filter((p) => p.comparableFormatPosts < 7).map((p) => p.creatorId));
  const sparseTests = testResults.filter((t) => sparseCreators.has(t.creatorId));
  const matureTests = testResults.filter((t) => !sparseCreators.has(t.creatorId));

  const bySampleTier = [
    {
      tier: 'Sparse (<7 comparable posts)',
      count: sparseTests.length,
      coveragePct: sparseTests.length ? Number(((sparseTests.filter((t) => t.covered).length / sparseTests.length) * 100).toFixed(1)) : 0,
      avgWidthPct: sparseTests.length ? Math.round(mean(sparseTests.map((t) => ((t.predictedHigh - t.predictedLow) / Math.max(1, t.predictedPoint)) * 100))) : 0,
    },
    {
      tier: 'Mature (≥7 comparable posts)',
      count: matureTests.length,
      coveragePct: matureTests.length ? Number(((matureTests.filter((t) => t.covered).length / matureTests.length) * 100).toFixed(1)) : 0,
      avgWidthPct: matureTests.length ? Math.round(mean(matureTests.map((t) => ((t.predictedHigh - t.predictedLow) / Math.max(1, t.predictedPoint)) * 100))) : 0,
    },
  ];

  // Plan Backtest on held-out TEST posts with exact ₹10,00,000 budget
  const backtest = computePlanBacktest(creators, predictions, testPosts, 1000000);

  // Honest failure modes derived directly from real residuals
  const viralMisses = testResults.filter((t) => t.actualViews > t.predictedHigh * 1.35);
  const declinerMisses = testResults.filter((t) => t.errorPct > 45);
  const failureModes: ValidationMetrics['failureModes'] = [
    {
      title: 'Viral breakout posts exceed the upper bound',
      metric: `${viralMisses.length} of ${testResults.length} test posts (${Math.round((viralMisses.length / Math.max(1, testResults.length)) * 100)}%)`,
      explanation: 'Sudden algorithmic pushes are not predictable from pre-post metadata alone. The 80% range intentionally treats viral upside as bonus rather than planned budget.',
    },
    {
      title: 'Sparse creators carry wide uncertainty bands',
      metric: sparseTests.length > 0 ? `${bySampleTier[0].avgWidthPct}% avg interval width` : 'No sparse creators in custom upload',
      explanation: 'When a creator has fewer than 7 comparable posts, the conformal scale factor widens the range so the manager knows reach is less certain before booking.',
    },
    {
      title: 'Over-prediction during abrupt audience shifts',
      metric: `${declinerMisses.length} test posts over-predicted by >45%`,
      explanation: 'Rapidly fading formats or unannounced topic pivots take 2–3 posts to register inside the creator momentum feature.',
    },
  ];

  // Top 8 actual worst misses from held-out future test posts
  const worstMisses: ValidationMetrics['worstMisses'] = [...testResults]
    .sort((a, b) => Math.abs(b.errorPct) - Math.abs(a.errorPct))
    .slice(0, 8)
    .map((t) => {
      const direction: 'under_predicted' | 'over_predicted' =
        t.actualViews >= t.predictedPoint ? 'under_predicted' : 'over_predicted';
      const reasonHint =
        direction === 'under_predicted'
          ? t.actualViews > t.predictedHigh * 1.2
            ? 'Breakout viral spike above 80% upper bound'
            : 'Stronger-than-usual organic lift'
          : t.isSponsored
            ? 'Sponsored post underperformed organic baseline'
            : 'Sudden audience dip below recent momentum';
      return {
        postId: t.postId,
        creatorLabel: t.creatorLabel,
        postDate: t.postDate,
        format: t.format,
        topic: t.topic,
        predictedLow: t.predictedLow,
        predictedPoint: t.predictedPoint,
        predictedHigh: t.predictedHigh,
        actualViews: t.actualViews,
        errorPct: t.errorPct,
        direction,
        reasonHint,
      };
    });

  const validation: ValidationMetrics = {
    cutoffDate: calEndDate,
    trainEndDate,
    calEndDate,
    totalPosts: sorted.length,
    trainPosts: trainPostsList.length,
    calibrationPosts: calRecords.length,
    testPosts: testPosts.length,
    datasetLabel,
    isCustomDataset,
    leakageCaveats: [
      'Follower counts are recorded at snapshot date (YouTube Data API v3) rather than historically per post; our trained model deliberately excludes raw follower count from its log-lift regression to avoid look-ahead bias.',
      isCustomDataset
        ? 'Custom CSV / live YouTube upload: creator INR fee cards default to Dexfluence India tier medians and comment diversity uses a public ratio proxy.'
        : `Default dataset contains real dated public uploads collected via YouTube Data API v3 (region IN, snapshot ${REAL_YOUTUBE_FETCHED_AT}); INR fee rate cards are simulated from Dexfluence Q2 2026 tier medians and comment diversity is a public comment-to-like ratio proxy.`,
      'All creator identities are anonymized (Creator 01–N) with real names, handles, titles, and channel IDs stripped at ingestion. Suspicious signals are checks before booking, never accusations.',
    ],
    modelComparison: [
      {
        name: 'Spend It Right (Ridge + Conformal)',
        kind: 'trained',
        maeViews: Math.round(mean(trainedErrors)),
        rmseViews: rmse(trainedErrors),
        medianApePct: medApe(trainedPreds, actuals),
        rSquared: r2(trainedPreds, actuals),
        notes: 'Trained strictly on pre-cutoff posts with format, trend, momentum, ad-load, and duration features.',
      },
      {
        name: 'Baseline 1: Creator Recent Avg (Last 5)',
        kind: 'baseline_recent',
        maeViews: Math.round(mean(recentErrors)),
        rmseViews: rmse(recentErrors),
        medianApePct: medApe(recentPreds, actuals),
        rSquared: r2(recentPreds, actuals),
        notes: 'Simple rolling average ignoring format lift, sponsored discount, and topic trend.',
      },
      {
        name: 'Baseline 2: Follower-Rule Heuristic (28% Reach)',
        kind: 'baseline_heuristic',
        maeViews: Math.round(mean(heuristicErrors)),
        rmseViews: rmse(heuristicErrors),
        medianApePct: medApe(heuristicPreds, actuals),
        rSquared: r2(heuristicPreds, actuals),
        notes: 'Traditional agency rule-of-thumb assuming views scale linearly with follower count. Live Gemini zero-shot benchmark can be run below.',
      },
    ],
    calibration: {
      targetCoveragePct: 80,
      empiricalCoveragePct,
      belowLowPct,
      aboveHighPct,
      avgRelativeWidthPct,
      byFormat,
      bySampleTier,
    },
    scatterSample: testResults.slice(0, 120),
    backtest,
    failureModes,
    worstMisses,
    modelWeights: FEATURE_NAMES.map((feature, i) => ({
      feature,
      weight: Number(weights[i].toFixed(3)),
      interpretation: FEATURE_INTERPRETATIONS[feature] || 'Learned feature coefficient',
    })),
    llmBenchmarkResult: null,
  };

  return {
    creators,
    posts: sorted,
    testPosts,
    datasetLabel,
    isCustomDataset,
    cutoffDate: calEndDate,
    trainEndDate,
    calEndDate,
    maxPreCutoffWeek: calEndWeek,
    trends,
    audits,
    weights,
    conformalQuantile80,
    validation,
    predictions,
    llmBenchmarkResult: null,
  };
}

function computePlanBacktest(
  creators: CreatorProfile[],
  predictions: CreatorPrediction[],
  testPosts: PostRecord[],
  budgetInr: number
): ValidationMetrics['backtest'] {
  // Realized average future views & engagements per creator on held-out test posts
  const realizedByCreator = new Map<string, { views: number; engagements: number; count: number }>();
  for (const p of testPosts) {
    const prev = realizedByCreator.get(p.creatorId) || { views: 0, engagements: 0, count: 0 };
    prev.views += p.views;
    prev.engagements += p.engagements;
    prev.count += 1;
    realizedByCreator.set(p.creatorId, prev);
  }

  // Strategy A: Spend It Right (clear creators ranked by predicted views per rupee, max 2 posts each)
  const sortedSir = [...predictions]
    .filter((p) => p.audit.status === 'clear')
    .sort((a, b) => b.predictedViewsPoint / b.simulatedFeeInr - a.predictedViewsPoint / a.simulatedFeeInr);

  let sirRem = budgetInr;
  let sirPosts = 0;
  let sirViews = 0;
  let sirEng = 0;
  const sirCreators: string[] = [];

  for (const c of sortedSir) {
    const realized = realizedByCreator.get(c.creatorId);
    if (!realized || realized.count === 0) continue;
    let booked = 0;
    while (booked < 2 && sirRem >= c.simulatedFeeInr) {
      sirRem -= c.simulatedFeeInr;
      sirPosts += 1;
      booked += 1;
      sirViews += Math.round(realized.views / realized.count);
      sirEng += Math.round(realized.engagements / realized.count);
    }
    if (booked > 0) sirCreators.push(c.creatorLabel);
  }

  // Strategy B: Most-Followed Creators (traditional manager pick, max 2 posts each)
  const sortedFollowers = [...creators].sort((a, b) => b.followersSnapshot - a.followersSnapshot);
  let mfRem = budgetInr;
  let mfPosts = 0;
  let mfViews = 0;
  let mfEng = 0;
  const mfCreators: string[] = [];

  for (const c of sortedFollowers) {
    const realized = realizedByCreator.get(c.creatorId);
    if (!realized || realized.count === 0) continue;
    let booked = 0;
    while (booked < 2 && mfRem >= c.simulatedFeeInr) {
      mfRem -= c.simulatedFeeInr;
      mfPosts += 1;
      booked += 1;
      mfViews += Math.round(realized.views / realized.count);
      mfEng += Math.round(realized.engagements / realized.count);
    }
    if (booked > 0) mfCreators.push(c.creatorLabel);
  }

  const sirSpend = budgetInr - sirRem;
  const mfSpend = budgetInr - mfRem;
  const sirCpm = sirViews > 0 ? Math.round((sirSpend / sirViews) * 1000) : 0;
  const mfCpm = mfViews > 0 ? Math.round((mfSpend / mfViews) * 1000) : 0;

  const viewsGainPct = mfViews > 0 ? Number((((sirViews - mfViews) / mfViews) * 100).toFixed(1)) : 0;
  const engGainPct = mfEng > 0 ? Number((((sirEng - mfEng) / mfEng) * 100).toFixed(1)) : 0;
  const cpmReductionPct = mfCpm > 0 ? Number((((mfCpm - sirCpm) / mfCpm) * 100).toFixed(1)) : 0;

  return {
    budgetInr,
    spendItRight: {
      allocatedInr: sirSpend,
      posts: sirPosts,
      creators: sirCreators,
      realizedViews: sirViews,
      realizedEngagements: sirEng,
      costPer1kViews: sirCpm,
    },
    mostFollowed: {
      allocatedInr: mfSpend,
      posts: mfPosts,
      creators: mfCreators,
      realizedViews: mfViews,
      realizedEngagements: mfEng,
      costPer1kViews: mfCpm,
    },
    viewsGainPct,
    engGainPct,
    cpmReductionPct,
    honestNote:
      viewsGainPct >= 0
        ? `On this ₹${(budgetInr / 100000).toFixed(0)}L budget, Spend It Right funds ${sirPosts} targeted clear posts (₹${sirSpend.toLocaleString('en-IN')}) vs ${mfPosts} mega-creator posts (₹${mfSpend.toLocaleString('en-IN')}) — volume & lower CPM drive the realized view gap. INR fee cards are simulated from Dexfluence tier medians.`
        : `On this ₹${(budgetInr / 100000).toFixed(0)}L cap, Spend It Right deployed ₹${sirSpend.toLocaleString('en-IN')} across ${sirPosts} clear posts (${sirCpm > 0 ? `₹${sirCpm.toLocaleString('en-IN')} CPM` : '—'}) because fewer clear creators appeared in the unseen test window, while Most-Followed spent ₹${mfSpend.toLocaleString('en-IN')} (${mfCpm > 0 ? `₹${mfCpm.toLocaleString('en-IN')} CPM` : '—'}). ${sirCpm <= mfCpm ? 'Per rupee spent, Spend It Right stayed more efficient.' : 'On this window, Most-Followed achieved lower CPM.'}`,
  };
}

const DEFAULT_REAL_LABEL = `Real public YouTube uploads (region IN, snapshot ${REAL_YOUTUBE_FETCHED_AT}) — 24 anonymized creators, 431 dated posts, simulated INR rates`;

export function getEngineState(): TrainedModelState {
  if (!activeState) {
    activeState = trainPipeline(
      REAL_YOUTUBE_CREATORS,
      REAL_YOUTUBE_POSTS,
      DEFAULT_REAL_LABEL,
      false,
      true
    );
    activeState.llmBenchmarkResult = DEFAULT_LLM_BASELINE_RESULT;
    activeState.validation.llmBenchmarkResult = DEFAULT_LLM_BASELINE_RESULT;
  }
  return activeState;
}

export function resetToBenchmarkDataset(): EngineSnapshot {
  activeCustomRawRows = [];
  activeCustomFileNames = [];
  activeState = trainPipeline(
    REAL_YOUTUBE_CREATORS,
    REAL_YOUTUBE_POSTS,
    DEFAULT_REAL_LABEL,
    false,
    true
  );
  activeState.llmBenchmarkResult = DEFAULT_LLM_BASELINE_RESULT;
  activeState.validation.llmBenchmarkResult = DEFAULT_LLM_BASELINE_RESULT;
  activeState.lastUploadSummary = null;
  return getEngineSnapshot();
}

export function getEngineSnapshot(): EngineSnapshot {
  const state = getEngineState();
  return {
    datasetLabel: state.datasetLabel,
    isCustomDataset: state.isCustomDataset,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    youtubeConfigured: Boolean(process.env.YOUTUBE_API_KEY),
    cutoffDate: state.cutoffDate,
    trainEndDate: state.trainEndDate,
    calEndDate: state.calEndDate,
    creatorCount: state.creators.length,
    postCount: state.posts.length,
    trends: state.trends,
    audits: state.audits,
    validation: {
      ...state.validation,
      llmBenchmarkResult: state.llmBenchmarkResult,
    },
    topics: TOPICS,
    predictions: state.predictions,
    marketBenchmark: DEXFLUENCE_MARKET_BENCHMARK,
    lastUploadSummary: state.lastUploadSummary || null,
  };
}

export function getCreatorHistory(creatorId: string): CreatorHistoryResponse | null {
  const state = getEngineState();
  const normalized = creatorId.toUpperCase();
  const pred = state.predictions.find((p) => p.creatorId === normalized);
  if (!pred) return null;

  const preCutoffPosts = state.posts
    .filter((p) => p.creatorId === normalized && p.weekIndex <= state.maxPreCutoffWeek)
    .sort((a, b) => a.postDate.localeCompare(b.postDate));

  const medViews = median(preCutoffPosts.map((p) => p.views)) || pred.usualMedianViews || 1;
  const globalEngMed = median(
    state.posts
      .filter((p) => p.weekIndex <= state.maxPreCutoffWeek)
      .map((p) => p.engagements / Math.max(1, p.views))
  ) || 0.05;
  const trendObj = state.trends.find((t) => t.topicId === pred.primaryTopic);

  return {
    creatorId: pred.creatorId,
    creatorLabel: pred.creatorLabel,
    archetype: pred.archetype,
    primaryTopic: pred.primaryTopic,
    topicLabel: trendObj?.shortLabel || pred.primaryTopic,
    recommendedFormat: pred.recommendedFormat,
    followersSnapshot: pred.followersSnapshot,
    simulatedFeeInr: pred.simulatedFeeInr,
    usualMedianViews: pred.usualMedianViews,
    comparableFormatPosts: pred.comparableFormatPosts,
    predictedViewsLow: pred.predictedViewsLow,
    predictedViewsPoint: pred.predictedViewsPoint,
    predictedViewsHigh: pred.predictedViewsHigh,
    liftVsUsualPct: pred.liftVsUsualPct,
    certaintyLabel: pred.certaintyLabel,
    auditStatus: pred.audit.status,
    auditFlags: pred.audit.flags,
    cutoffDate: state.cutoffDate,
    posts: preCutoffPosts.map((p) => {
      const engRate = p.engagements / Math.max(1, p.views);
      const isOutlierSpike = p.views > medViews * 2.4 || engRate > globalEngMed * 2.3;
      return {
        postId: p.postId,
        postDate: p.postDate,
        weekIndex: p.weekIndex,
        topic: p.topic,
        format: p.format,
        views: p.views,
        likes: p.likes,
        comments: p.comments,
        engRatePct: Number((engRate * 100).toFixed(2)),
        isSponsored: p.isSponsored,
        durationSec: p.durationSec,
        commentDiversityRatio: p.commentDiversityRatio,
        isOutlierSpike,
      };
    }),
  };
}

export function getBacktestForBudget(budgetInr: number): ValidationMetrics['backtest'] {
  const state = getEngineState();
  const safeBudget = Math.max(200000, Math.min(3000000, Math.round(budgetInr)));
  return computePlanBacktest(state.creators, state.predictions, state.testPosts, safeBudget);
}

export function setLlmBenchmarkResult(result: ValidationMetrics['llmBenchmarkResult']) {
  const state = getEngineState();
  state.llmBenchmarkResult = result;
  state.validation.llmBenchmarkResult = result;
}

// RFC-4180 compliant single CSV row parser (handles commas inside quoted fields)
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

const COLUMN_ALIASES: Record<string, string[]> = {
  creator_id: [
    'creator_id',
    'channel_id',
    'channel_title',
    'channel_info',
    'handle',
    'username',
    'creator',
    'creator_name',
    'author',
    'account',
    'snippet.channeltitle',
    'snippet.channelid',
  ],
  post_date: [
    'post_date',
    'published_at',
    'publish_time',
    'publishedat',
    'upload_date',
    'date',
    'timestamp',
    'trending_date',
    'snippet.publishedat',
  ],
  views: [
    'views',
    'view_count',
    'viewcount',
    'statistics.viewcount',
    'video_views',
    'plays',
    'reach',
  ],
  likes: ['likes', 'like_count', 'likecount', 'statistics.likecount', 'avg_likes'],
  comments: ['comments', 'comment_count', 'commentcount', 'statistics.commentcount'],
  followers_snapshot: [
    'followers_snapshot',
    'followers',
    'follower_count',
    'subscribers',
    'subscriber_count',
    'statistics.subscribercount',
  ],
  topic: ['topic', 'niche', 'category', 'category_name', 'category_id'],
  format: ['format', 'content_type', 'post_type'],
  title: ['title', 'video_title', 'snippet.title', 'caption'],
  duration_sec: ['duration_sec', 'duration', 'video_duration', 'contentdetails.duration'],
  is_sponsored: ['is_sponsored', 'sponsored', 'paid_promo', 'ad'],
  est_fee_inr: ['est_fee_inr', 'fee_inr', 'rate_inr', 'fee'],
  comment_diversity: ['comment_diversity', 'comment_diversity_ratio'],
};

function mapExternalTopic(rawTopic: string): TopicId {
  const lower = rawTopic.toLowerCase();
  if (TOPICS.some((t) => t.id === lower)) return lower as TopicId;
  if (/beauty|skin|spf|sunscreen|derma|makeup|cosmetic/.test(lower)) return 'skincare_uv';
  if (/tech|gadget|phone|laptop|science|software|electron/.test(lower)) return 'budget_tech';
  if (/fit|gym|sport|health|workout|wellness|yoga/.test(lower)) return 'fitness_recovery';
  if (/fashion|style|apparel|cloth|ootd/.test(lower)) return 'minimal_fashion';
  if (/food|drink|bev|recipe|coffee|hydration|cook/.test(lower)) return 'hydration_bev';
  if (/edu|study|desk|book|how.?to|productivity|finance|business/.test(lower)) return 'study_desk';
  if (/home|decor|fragrance|candle|interior|living/.test(lower)) return 'home_fragrance';
  return 'campus_life';
}

function inferFormat(rawFormat: string, titleHint: string): ContentFormat {
  const validFormats = new Set<string>(['tutorial', 'review', 'routine', 'vlog', 'unboxing']);
  const f = rawFormat.toLowerCase();
  if (validFormats.has(f)) return f as ContentFormat;
  const t = titleHint.toLowerCase();
  if (/tutorial|how to|guide|step|tips|learn|demo/.test(t)) return 'tutorial';
  if (/review|vs\b|compar|test|honest|worth/.test(t)) return 'review';
  if (/routine|morning|night|daily|habit|day in/.test(t)) return 'routine';
  if (/unbox|haul|first look|open/.test(t)) return 'unboxing';
  return 'vlog';
}

function parseFlexibleDate(raw: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  // Handle Kaggle YouTube trending format YY.DD.MM (e.g. 17.14.11)
  const ytMatch = clean.match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
  if (ytMatch) {
    const iso = `20${ytMatch[1]}-${ytMatch[3]}-${ytMatch[2]}`;
    if (Number.isFinite(new Date(iso).getTime())) return iso;
  }
  const isoMatch = clean.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch && Number.isFinite(new Date(isoMatch[1]).getTime())) return isoMatch[1];
  const dt = new Date(clean);
  if (Number.isFinite(dt.getTime())) return dt.toISOString().slice(0, 10);
  return null;
}

function estimateTierFeeInr(followers: number): number {
  // Grounded in Dexfluence India Q2 2026 Reel rate-card benchmarks by tier
  if (followers < 10000) return 1500;
  if (followers < 100000) return 12000;
  if (followers < 500000) return 65000;
  if (followers < 1000000) return 240000;
  return 800000;
}

export interface UploadedCsvFile {
  fileName: string;
  csvText: string;
}

export function trainFromCustomCsvBatch(
  files: UploadedCsvFile[],
  mode: 'replace' | 'merge' = 'replace'
): EngineSnapshot {
  if (!files || files.length === 0) {
    throw new Error('Please choose at least one CSV file.');
  }

  const detectedColumns: Record<string, string> = {};
  const newlyParsed: RawUploadedRow[] = [];
  let rowsSkipped = 0;

  for (const file of files) {
    const lines = file.csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length < 2) {
      throw new Error(`"${file.fileName}" has no data rows.`);
    }

    const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/^\uFEFF/, ''));
    const findCol = (canonical: string): number => {
      const aliases = COLUMN_ALIASES[canonical] || [canonical];
      for (const a of aliases) {
        const i = header.indexOf(a);
        if (i !== -1) {
          detectedColumns[canonical] = header[i];
          return i;
        }
      }
      return -1;
    };

    const iCreator = findCol('creator_id');
    const iDate = findCol('post_date');
    const iViews = findCol('views');

    const missing: string[] = [];
    if (iCreator === -1) missing.push('creator_id / channel_title / handle');
    if (iDate === -1) missing.push('post_date / published_at / publish_time');
    if (iViews === -1) missing.push('views / view_count / statistics.viewCount');

    if (missing.length > 0) {
      const looksLikeSnapshot =
        header.some((h) => ['followers', 'avg_likes', 'avg_engagement_rate', 'influence_score'].includes(h)) &&
        iDate === -1;
      if (looksLikeSnapshot) {
        throw new Error(
          `"${file.fileName}" is a creator-profile snapshot (no post dates or post views). Spend It Right needs post-level dated rows (${missing.join(', ')}) so it can test predictions on future posts without cheating.`
        );
      }
      throw new Error(
        `"${file.fileName}" is missing required columns: ${missing.join(', ')}. Download the Sample CSV template to see accepted headers.`
      );
    }

    const iTopic = findCol('topic');
    const iFormat = findCol('format');
    const iTitle = findCol('title');
    const iFollowers = findCol('followers_snapshot');
    const iLikes = findCol('likes');
    const iComments = findCol('comments');
    const iSponsored = findCol('is_sponsored');
    const iDuration = findCol('duration_sec');
    const iFee = findCol('est_fee_inr');
    const iCommentDiv = findCol('comment_diversity');

    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const creatorId = (cols[iCreator] || '').trim();
      const postDate = parseFlexibleDate(cols[iDate] || '');
      const views = Number((cols[iViews] || '').replace(/,/g, ''));
      if (!creatorId || !postDate || !Number.isFinite(views) || views <= 0) {
        rowsSkipped++;
        continue;
      }

      const rawTopic = iTopic >= 0 ? cols[iTopic] || '' : '';
      const rawFormat = iFormat >= 0 ? cols[iFormat] || '' : '';
      const rawTitle = iTitle >= 0 ? cols[iTitle] || '' : '';
      const followersRaw = iFollowers >= 0 ? Number((cols[iFollowers] || '').replace(/,/g, '')) : NaN;
      const followers = Number.isFinite(followersRaw) && followersRaw > 0 ? followersRaw : 100000;
      const likesRaw = iLikes >= 0 ? Number((cols[iLikes] || '').replace(/,/g, '')) : NaN;
      const likes = Number.isFinite(likesRaw) && likesRaw >= 0 ? likesRaw : Math.round(views * 0.045);
      const commentsRaw = iComments >= 0 ? Number((cols[iComments] || '').replace(/,/g, '')) : NaN;
      const comments = Number.isFinite(commentsRaw) && commentsRaw >= 0 ? commentsRaw : Math.round(views * 0.005);
      const isSponsored =
        iSponsored >= 0
          ? ['true', '1', 'yes', 'y', 'sponsored'].includes((cols[iSponsored] || '').toLowerCase())
          : false;
      const durationRaw = iDuration >= 0 ? Number((cols[iDuration] || '').replace(/[^\d.]/g, '')) : NaN;
      const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : 45;
      const feeRaw = iFee >= 0 ? Number((cols[iFee] || '').replace(/,/g, '')) : NaN;
      const fee = Number.isFinite(feeRaw) && feeRaw > 0 ? Math.round(feeRaw) : estimateTierFeeInr(followers);
      const divRaw = iCommentDiv >= 0 ? Number(cols[iCommentDiv] || '') : NaN;
      const commentDiv =
        Number.isFinite(divRaw) && divRaw > 0 ? Math.min(1, Math.max(0.1, divRaw)) : 0.78;

      newlyParsed.push({
        creatorId,
        postDate,
        topic: mapExternalTopic(rawTopic || rawTitle),
        format: inferFormat(rawFormat, rawTitle),
        followers,
        views,
        likes,
        comments,
        isSponsored,
        durationSec,
        fee,
        commentDiv,
      });
    }
  }

  const baseRows = mode === 'merge' && activeState?.isCustomDataset ? activeCustomRawRows : [];
  const combinedInput = [...baseRows, ...newlyParsed];

  // Deduplicate identical posts so merging the same CSV twice doesn't double-count
  const seenKeys = new Set<string>();
  const dedupedRows: RawUploadedRow[] = [];
  let rowsDeduplicated = 0;
  for (const r of combinedInput) {
    const key = `${r.creatorId.toLowerCase()}|${r.postDate}|${Math.round(r.views)}`;
    if (seenKeys.has(key)) {
      rowsDeduplicated++;
      continue;
    }
    seenKeys.add(key);
    dedupedRows.push(r);
  }

  if (dedupedRows.length < 30) {
    throw new Error(
      `Only ${dedupedRows.length} unique dated post rows parsed across ${files.length} file${files.length > 1 ? 's' : ''}. Upload at least 30–40 historical posts (across one or more CSVs) so the model can run a real temporal train, calibration, and future test split.`
    );
  }

  const dates = dedupedRows.map((r) => new Date(r.postDate).getTime()).filter((t) => Number.isFinite(t));
  const minTime = Math.min(...dates);
  const maxTime = Math.max(...dates);
  const startStr = new Date(minTime).toISOString().slice(0, 10);
  const endStr = new Date(maxTime).toISOString().slice(0, 10);

  // Anonymize creator IDs automatically (respecting hackathon privacy requirement)
  const uniqueCreators = Array.from(new Set(dedupedRows.map((r) => r.creatorId)));
  const anonMap = new Map<string, { id: string; label: string }>();
  uniqueCreators.forEach((rawId, i) => {
    const num = String(i + 1).padStart(2, '0');
    anonMap.set(rawId, { id: `C-${num}`, label: `Creator ${num}` });
  });

  const posts: PostRecord[] = dedupedRows.map((r, i) => {
    const anon = anonMap.get(r.creatorId)!;
    const t = new Date(r.postDate).getTime();
    const weekIndex = Number.isFinite(t) ? Math.max(0, Math.floor((t - minTime) / (7 * 24 * 60 * 60 * 1000))) : 0;
    return {
      postId: `U-${String(i + 1).padStart(4, '0')}`,
      creatorId: anon.id,
      creatorLabel: anon.label,
      postDate: r.postDate.slice(0, 10),
      weekIndex,
      topic: r.topic,
      format: r.format,
      followersSnapshot: r.followers,
      views: Math.round(r.views),
      likes: Math.round(r.likes),
      comments: Math.round(r.comments),
      engagements: Math.round(r.likes + r.comments),
      isSponsored: r.isSponsored,
      durationSec: r.durationSec,
      commentDiversityRatio: r.commentDiv,
      estFeeInr: r.fee,
    };
  });

  const creators: CreatorProfile[] = uniqueCreators.map((rawId) => {
    const anon = anonMap.get(rawId)!;
    const cPosts = posts.filter((p) => p.creatorId === anon.id);
    const topicCounts = new Map<TopicId, number>();
    const fmtCounts = new Map<ContentFormat, number>();
    for (const p of cPosts) {
      topicCounts.set(p.topic, (topicCounts.get(p.topic) || 0) + 1);
      fmtCounts.set(p.format, (fmtCounts.get(p.format) || 0) + 1);
    }
    const primaryTopic = Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'skincare_uv';
    const secondaryTopic = Array.from(topicCounts.entries()).sort((a, b) => b[1] - a[1])[1]?.[0] || primaryTopic;
    const preferredFormat = Array.from(fmtCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || 'tutorial';
    const tLabel = TOPICS.find((t) => t.id === primaryTopic)?.shortLabel || primaryTopic;

    return {
      creatorId: anon.id,
      creatorLabel: anon.label,
      archetype: `${tLabel} · ${preferredFormat.charAt(0).toUpperCase() + preferredFormat.slice(1)}`,
      primaryTopic,
      secondaryTopic,
      preferredFormat,
      followersSnapshot: cPosts[cPosts.length - 1]?.followersSnapshot || 100000,
      simulatedFeeInr: cPosts[cPosts.length - 1]?.estFeeInr || 65000,
      audienceNote: 'Uploaded custom public post history (auto-anonymized)',
      brandFitTags: [primaryTopic, preferredFormat],
      brandSafetyNote: 'Evaluated by Campaign Auditor on uploaded ratios',
    };
  });

  const incomingNames = files.map((f) => f.fileName);
  const allNames =
    mode === 'merge' && activeState?.isCustomDataset
      ? Array.from(new Set([...activeCustomFileNames, ...incomingNames]))
      : incomingNames;

  activeCustomRawRows = dedupedRows;
  activeCustomFileNames = allNames;

  const labelFiles =
    allNames.length <= 2 ? allNames.join(' + ') : `${allNames[0]} + ${allNames.length - 1} more files`;

  activeState = trainPipeline(
    creators,
    posts,
    `Custom CSV${allNames.length > 1 ? 's' : ''}: ${labelFiles} (${creators.length} anonymized creators, ${posts.length} posts)`,
    true
  );
  activeState.lastUploadSummary = {
    fileNames: allNames,
    mode,
    rowsAccepted: dedupedRows.length,
    rowsSkipped,
    rowsDeduplicated,
    detectedColumns,
    anonymizedCreatorCount: creators.length,
    dateRange: { start: startStr, end: endStr },
  };
  return getEngineSnapshot();
}

// ---------- Deterministic Commerce Fit, Verification Brief & Rollout Helpers ----------
function buildShoppableFit(format: ContentFormat, topicId: TopicId): string {
  const topicReuse: Partial<Record<TopicId, string>> = {
    skincare_uv: 'PDP demo tile & dermatology Q&A carousel',
    hydration_bev: 'quick-commerce banner & story sticker loop',
    minimal_fashion: 'lookbook social wall & size-guide clip',
    budget_tech: 'spec-comparison tab & checkout FAQ video',
    campus_life: 'back-to-campus social wall & reel remix',
    fitness_recovery: 'bundle landing page & routine card',
    study_desk: 'workspace setup gallery & pinned reel',
    home_fragrance: 'gift-guide landing strip & unboxing clip',
  };
  const dest = topicReuse[topicId] || 'shoppable web gallery & social wall';
  if (format === 'tutorial') {
    return `High shoppable fit — rights-clear for ${dest} as a step-by-step product explainer.`;
  }
  if (format === 'review') {
    return `Strong trust clip — repurpose near checkout & ${dest} after 60-day usage sign-off.`;
  }
  if (format === 'routine') {
    return `Lifestyle anchor — ideal for repeat-exposure retargeting and ${dest}.`;
  }
  if (format === 'unboxing') {
    return `Fast hook clip — cut first 6 seconds for paid-social testing and ${dest}.`;
  }
  return `Top-of-funnel story asset — best paired with creator link tagging on ${dest}.`;
}

function buildVerificationBrief(
  creatorLabel: string,
  flags: string[],
  status: AuditSignal['status']
): { checklist: string[]; requestMessage: string } {
  const joined = flags.join(' ').toLowerCase();
  const checklist: string[] = [];

  if (joined.includes('mad above peer median') || joined.includes('engagement rate')) {
    checklist.push('Request 30-day native Insights screenshots showing organic vs paid reach split on the last 5 posts.');
  }
  if (joined.includes('spike reached') || joined.includes('boost')) {
    checklist.push('Ask whether the highest-performing outlier post had paid promotion, a giveaway, or a collab tag.');
  }
  if (joined.includes('comment')) {
    checklist.push('Manually scan 25 recent comments for product-specific questions vs generic emoji replies.');
  }
  if (joined.includes('burst')) {
    checklist.push('Confirm the posting burst was part of a planned series rather than bulk scheduled reposts.');
  }
  if (joined.includes('ad load') || joined.includes('sponsored')) {
    checklist.push('Verify category exclusivity window (at least 14 days clear of competing brand ads).');
  }
  if (checklist.length === 0) {
    checklist.push('Request standard 30-day audience geography and 3-second retention screenshots before locking dates.');
  }
  checklist.push('Confirm written 60-day shoppable-video repurposing rights in the booking brief.');

  const askLine =
    status === 'flag'
      ? 'As part of our standard brand-side pre-booking review before confirming a full slot,'
      : 'Before we lock in our pilot slot,';

  const requestMessage = [
    `Hi ${creatorLabel} team,`,
    '',
    `We are shortlisting creators for an upcoming campaign and loved your recent format consistency.`,
    `${askLine} could you please share:`,
    ...checklist.slice(0, 3).map((item, idx) => `${idx + 1}. ${item.replace(/^Request |^Ask |^Confirm /, '')}`),
    '',
    `This is our routine check for all shortlisted accounts so we can set fair expectations and finalize quickly. Thank you!`,
  ].join('\n');

  return { checklist, requestMessage };
}

function buildRolloutPhases(
  selected: PlannedCreatorLine[],
  totals: { allocatedInr: number; reserveInr: number; viewsLow: number; totalPosts: number }
): RolloutPhase[] {
  const perPostFloorK = Math.max(10, Math.round((totals.viewsLow / Math.max(1, totals.totalPosts)) / 1000));
  let pilotLines = selected.filter((s) => s.auditStatus !== 'clear' || s.certaintyLabel === 'Low');
  let coreLines = selected.filter((s) => !pilotLines.includes(s));

  // When every creator carries wide uncertainty (common on real public YouTube uploads),
  // split into two genuine waves (clear creators held for Week 2, verify/pilot capped in Week 1)
  // so Week 1's kill-switch gate always protects roughly half the campaign spend.
  if (coreLines.length === 0 && selected.length >= 3) {
    const clearLines = selected.filter((s) => s.auditStatus === 'clear');
    const flaggedLines = selected.filter((s) => s.auditStatus !== 'clear');
    if (clearLines.length >= 2 && flaggedLines.length >= 1) {
      pilotLines = flaggedLines;
      coreLines = clearLines;
    } else {
      const half = Math.ceil(selected.length / 2);
      pilotLines = selected.slice(0, half);
      coreLines = selected.slice(half);
    }
  }

  const w1Creators: string[] = [];
  let w1Spend = 0;
  let w1Posts = 0;

  // All pilot/verify creators go into Week 1 (1 post), plus top 1-2 clear anchors to benchmark
  for (const s of pilotLines) {
    w1Creators.push(s.creatorLabel);
    w1Spend += s.unitFeeInr;
    w1Posts += 1;
  }
  const anchorSeed = coreLines.length >= 3 ? coreLines.slice(0, 1) : coreLines.length === 2 ? [] : coreLines.slice(0, 1);
  for (const s of anchorSeed) {
    if (!w1Creators.includes(s.creatorLabel)) {
      w1Creators.push(s.creatorLabel);
      w1Spend += s.unitFeeInr;
      w1Posts += 1;
    }
  }

  // Week 2: Remaining first-wave clear creators
  const w2Creators: string[] = [];
  let w2Spend = 0;
  let w2Posts = 0;
  for (const s of coreLines) {
    if (anchorSeed.includes(s)) continue;
    w2Creators.push(s.creatorLabel);
    w2Spend += s.unitFeeInr;
    w2Posts += 1;
  }

  // Week 3: Repeat posts (2nd/3rd booked slots) & commerce repurposing
  const w3Creators: string[] = [];
  let w3Spend = 0;
  let w3Posts = 0;
  for (const s of selected) {
    const seededInW1 = w1Creators.includes(s.creatorLabel);
    const seededInW2 = w2Creators.includes(s.creatorLabel);
    const alreadyUsed = seededInW1 || seededInW2 ? 1 : 0;
    const remPosts = Math.max(0, s.postsBooked - alreadyUsed);
    if (remPosts > 0) {
      w3Creators.push(s.creatorLabel);
      w3Spend += remPosts * s.unitFeeInr;
      w3Posts += remPosts;
    }
  }

  return [
    {
      phase: 'Week 1',
      windowLabel: 'Pilot & check',
      focus: 'Publish benchmark anchors alongside capped pilot slots to verify live retention and comment quality early.',
      spendInr: w1Spend,
      creators: w1Creators,
      postCount: w1Posts,
      gateCondition: `Kill-switch: pause second waves if avg views after 48h pace below ${perPostFloorK}K/post (80% lower bound) or pilot Insights screenshots are missing.`,
    },
    {
      phase: 'Week 2',
      windowLabel: 'Scale core fit',
      focus: 'Release remaining first-wave clear creators using the strongest opening hooks observed in Week 1.',
      spendInr: w2Spend,
      creators: w2Creators,
      postCount: w2Posts,
      gateCondition: `Hold gate: keep ${totals.reserveInr > 0 ? `₹${totals.reserveInr.toLocaleString('en-IN')} reserve` : 'spare slots'} ready to double down on creators beating their usual median.`,
    },
    {
      phase: 'Week 3',
      windowLabel: 'Reinforce & repurpose',
      focus: 'Run booked follow-up posts with winning creators and clear top clips for shoppable PDP tiles & social walls.',
      spendInr: w3Spend,
      creators: w3Creators,
      postCount: w3Posts,
      gateCondition: 'Activation check: convert top 2–3 performing clips into 60-day rights-cleared shoppable video placements.',
    },
  ];
}

// ---------- Deterministic Budget Optimizer & Plan Builder ----------
export function buildCampaignPlan(
  intent: CampaignIntent,
  previousPlan?: CampaignPlan | null
): CampaignPlan {
  const state = getEngineState();
  const trendMap = new Map(state.trends.map((t) => [t.topicId, t]));
  const creatorMap = new Map(state.creators.map((c) => [c.creatorId, c]));
  const targetTopics = new Set<TopicId>(intent.inferredTopics.length > 0 ? intent.inferredTopics : ['skincare_uv', 'campus_life']);

  const posture = intent.riskTolerance;
  const maxPostsDefault =
    posture === 'growth' ? 3 : posture === 'conservative' ? 2 : Math.max(1, Math.min(3, intent.maxPostsPerCreator || 2));
  const targetSpendBudget =
    posture === 'conservative' ? Math.round(intent.budgetInr * 0.88) : Math.round(intent.budgetInr);

  // Score every creator strictly from deterministic ML outputs + intent fit + risk posture
  const evaluated = state.predictions.map((pred) => {
    const creator = creatorMap.get(pred.creatorId)!;
    const isPrimaryMatch = targetTopics.has(creator.primaryTopic);
    const isSecondaryMatch = targetTopics.has(creator.secondaryTopic);
    const topicMatch: CreatorPrediction['topicMatch'] = isPrimaryMatch ? 'core' : isSecondaryMatch ? 'adjacent' : 'stretch';
    const matchMult = isPrimaryMatch ? 1.18 : isSecondaryMatch ? 0.96 : 0.58;

    const formatBoost = intent.preferredFormats.includes(pred.recommendedFormat) ? 1.12 : 1.0;

    // Distinct optimization objective per risk posture:
    // - conservative: maximize reliable 80% LOWER-BOUND floor; heavily penalize low-history sparse creators
    // - balanced: maximize expected midpoint views & engagements evenly
    // - growth: maximize UPSIDE (blend of point + 80% upper bound) and boost fast-rising topic trends
    const valueNumerator =
      intent.objective === 'engagement'
        ? posture === 'conservative'
          ? pred.predictedEngLow
          : posture === 'growth'
            ? pred.predictedEngPoint * 0.45 + pred.predictedEngHigh * 0.55
            : pred.predictedEngPoint
        : intent.objective === 'views'
          ? posture === 'conservative'
            ? pred.predictedViewsLow
            : posture === 'growth'
              ? pred.predictedViewsPoint * 0.4 + pred.predictedViewsHigh * 0.6
              : pred.predictedViewsPoint
          : posture === 'conservative'
            ? pred.predictedViewsLow * 0.65 + pred.predictedEngLow * 10
            : posture === 'growth'
              ? (pred.predictedViewsPoint * 0.4 + pred.predictedViewsHigh * 0.6) * 0.7 + pred.predictedEngHigh * 7.5
              : pred.predictedViewsPoint * 0.65 + pred.predictedEngPoint * 9.5;

    const certaintyMult =
      posture === 'conservative'
        ? pred.comparableFormatPosts >= 10
          ? 1.2
          : pred.comparableFormatPosts >= 7
            ? 1.0
            : 0.58
        : posture === 'growth'
          ? pred.trendGrowthPct >= 5
            ? 1.22
            : pred.comparableFormatPosts < 7
              ? 1.14
              : 1.0
          : 1.0;

    const auditPenalty =
      pred.audit.status === 'flag'
        ? intent.disagreementPolicy === 'include_full' ? 0.85 : 0.1
        : pred.audit.status === 'verify'
          ? intent.disagreementPolicy === 'include_full' ? 0.98
            : intent.disagreementPolicy === 'pilot_cap' ? (posture === 'conservative' ? 0.0 : posture === 'growth' ? 1.06 : 0.92)
            : 0.0
          : 1.0;

    const efficiencyScore = (valueNumerator * matchMult * formatBoost * certaintyMult * auditPenalty) / Math.max(1000, pred.simulatedFeeInr);

    return {
      pred,
      creator,
      topicMatch,
      efficiencyScore,
    };
  });

  const excludedSet = new Set(intent.excludedCreatorIds || []);
  const pinnedSet = new Set(intent.pinnedCreatorIds || []);
  const manualOverrides = intent.manualPostCounts || {};

  const bookings = new Map<string, number>();
  let spendPool = Math.max(50000, targetSpendBudget);

  // Step 0: Honor explicit manual slot adjustments from the manager (e.g., +/- buttons in table)
  let manualSpend = 0;
  for (const [creatorId, reqCount] of Object.entries(manualOverrides)) {
    if (excludedSet.has(creatorId)) continue;
    const clampedCount = Math.max(0, Math.min(4, Math.floor(Number(reqCount) || 0)));
    if (clampedCount === 0) {
      excludedSet.add(creatorId);
      continue;
    }
    const item = evaluated.find((e) => e.pred.creatorId === creatorId);
    if (!item) continue;
    let booked = 0;
    while (booked < clampedCount && item.pred.simulatedFeeInr <= Math.max(50000, intent.budgetInr) - manualSpend) {
      booked++;
      manualSpend += item.pred.simulatedFeeInr;
      spendPool = Math.max(0, spendPool - item.pred.simulatedFeeInr);
    }
    if (booked > 0) bookings.set(creatorId, booked);
  }

  // Step 1: Respect pinned creators explicitly requested by manager
  let pinnedSpend = manualSpend;
  for (const creatorId of pinnedSet) {
    if (excludedSet.has(creatorId) || bookings.has(creatorId)) continue;
    const item = evaluated.find((e) => e.pred.creatorId === creatorId);
    if (item && item.pred.simulatedFeeInr <= Math.max(50000, intent.budgetInr) - pinnedSpend) {
      bookings.set(creatorId, 1);
      pinnedSpend += item.pred.simulatedFeeInr;
      spendPool = Math.max(0, spendPool - item.pred.simulatedFeeInr);
    }
  }

  // Step 2: Sort candidates by posture-specific marginal value-per-rupee across core/adjacent creators
  const ranked = [...evaluated]
    .filter((e) => !excludedSet.has(e.pred.creatorId))
    .filter((e) => e.topicMatch !== 'stretch' || pinnedSet.has(e.pred.creatorId) || bookings.has(e.pred.creatorId))
    .sort((a, b) => b.efficiencyScore - a.efficiencyScore);

  const policyAllowedCap = (pred: CreatorPrediction): number => {
    if (pred.creatorId in manualOverrides && manualOverrides[pred.creatorId] > 0) {
      return Math.min(4, manualOverrides[pred.creatorId]);
    }
    if (pred.audit.status === 'flag') {
      if (intent.disagreementPolicy === 'include_full') return 1;
      return 0;
    }
    if (pred.audit.status === 'verify') {
      if (intent.disagreementPolicy === 'exclude' || intent.disagreementPolicy === 'hold') return 0;
      if (posture === 'conservative') return 0; // Conservative holds unverified accounts even under pilot cap
      if (intent.disagreementPolicy === 'pilot_cap') return 1;
      return maxPostsDefault;
    }
    if (posture === 'conservative' && pred.comparableFormatPosts < 7) return 1; // Cap sparse creators under Conservative
    return maxPostsDefault;
  };

  // Growth mode intentionally concentrates 2nd & 3rd slots on top 4 highest-upside creators
  // BEFORE dipping into lower-ranked tail creators, so Conservative / Balanced / Growth
  // produce genuinely different portfolios on the same budget.
  if (posture === 'growth') {
    for (const item of ranked.slice(0, 4)) {
      const cap = policyAllowedCap(item.pred);
      if (cap <= 0) continue;
      const targetCap = Math.min(cap, Math.max(2, maxPostsDefault));
      while ((bookings.get(item.pred.creatorId) || 0) < targetCap) {
        if (spendPool < item.pred.simulatedFeeInr) break;
        bookings.set(item.pred.creatorId, (bookings.get(item.pred.creatorId) || 0) + 1);
        spendPool -= item.pred.simulatedFeeInr;
      }
    }
  }

  // Diversification pass: 1 post each across eligible creators with remaining budget
  for (const item of ranked) {
    const cap = policyAllowedCap(item.pred);
    if (cap <= 0) continue;
    if (bookings.has(item.pred.creatorId)) continue;
    if (spendPool >= item.pred.simulatedFeeInr) {
      bookings.set(item.pred.creatorId, 1);
      spendPool -= item.pred.simulatedFeeInr;
    }
  }

  let addedAny = true;
  let guard = 0;
  while (addedAny && guard < 20) {
    addedAny = false;
    guard++;
    for (const item of ranked) {
      const cap = policyAllowedCap(item.pred);
      const curr = bookings.get(item.pred.creatorId) || 0;
      if (curr === 0 || curr >= cap) continue;
      if (spendPool >= item.pred.simulatedFeeInr) {
        bookings.set(item.pred.creatorId, curr + 1);
        spendPool -= item.pred.simulatedFeeInr;
        addedAny = true;
      }
    }
  }

  const totalCommitted = Array.from(bookings.entries()).reduce((acc, [cid, cnt]) => {
    const item = evaluated.find((e) => e.pred.creatorId === cid);
    return acc + (item ? item.pred.simulatedFeeInr * cnt : 0);
  }, 0);
  let remainingBudget = Math.max(0, Math.round(intent.budgetInr) - totalCommitted);

  // Build selected lines
  const allocatedInr = intent.budgetInr - remainingBudget;
  const selected: PlannedCreatorLine[] = [];
  for (const item of ranked) {
    const postsBooked = bookings.get(item.pred.creatorId) || 0;
    if (postsBooked === 0) continue;
    const { pred } = item;
    const totalSpendInr = postsBooked * pred.simulatedFeeInr;
    const trendObj = trendMap.get(pred.primaryTopic)!;

    // Slight diminishing return on 2nd/3rd post from same creator (realistic audience overlap)
    const repeatFactor = postsBooked === 1 ? 1 : postsBooked === 2 ? 1.92 : 2.76;

    const arbitrationAction = pred.hasDisagreement
      ? intent.disagreementPolicy === 'pilot_cap'
        ? 'Capped to 1 pilot post pending screenshot check'
        : intent.disagreementPolicy === 'include_full'
          ? 'Included without cap (manager override)'
          : 'Held from spend'
      : undefined;

    const roleLabel = pred.hasDisagreement
      ? 'Pilot check'
      : pred.comparableFormatPosts < 7
        ? 'Emerging bet'
        : pred.costPer1kViewsPoint <= 1850
          ? 'High efficiency'
          : 'Category anchor';

    selected.push({
      creatorId: pred.creatorId,
      creatorLabel: pred.creatorLabel,
      archetype: pred.archetype,
      recommendedFormat: pred.recommendedFormat,
      topicId: pred.primaryTopic,
      topicLabel: trendObj.shortLabel,
      postsBooked,
      unitFeeInr: pred.simulatedFeeInr,
      totalSpendInr,
      budgetSharePct: Number(((totalSpendInr / Math.max(1, intent.budgetInr)) * 100).toFixed(1)),
      usualMedianViews: pred.usualMedianViews,
      predViewsLow: Math.round(pred.predictedViewsLow * repeatFactor),
      predViewsPoint: Math.round(pred.predictedViewsPoint * repeatFactor),
      predViewsHigh: Math.round(pred.predictedViewsHigh * repeatFactor),
      predEngLow: Math.round(pred.predictedEngLow * repeatFactor),
      predEngPoint: Math.round(pred.predictedEngPoint * repeatFactor),
      predEngHigh: Math.round(pred.predictedEngHigh * repeatFactor),
      liftVsUsualPct: pred.liftVsUsualPct,
      costPer1kViews: Math.round((totalSpendInr / Math.max(1, pred.predictedViewsPoint * repeatFactor)) * 1000),
      certaintyLabel: pred.certaintyLabel,
      comparableFormatPosts: pred.comparableFormatPosts,
      auditStatus: pred.audit.status,
      auditFlags: pred.audit.flags,
      hasDisagreement: pred.hasDisagreement,
      disagreementNote: pred.disagreementSummary,
      arbitrationAction,
      rationale: `Back for ${postsBooked} ${pred.recommendedFormat} post${postsBooked > 1 ? 's' : ''}. ${pred.whyLine}`,
      uncertaintyNote: pred.riskLine,
      roleLabel,
      shoppableFit: buildShoppableFit(pred.recommendedFormat, pred.primaryTopic),
      verificationChecklist:
        pred.audit.status !== 'clear'
          ? buildVerificationBrief(pred.creatorLabel, pred.audit.flags, pred.audit.status).checklist
          : undefined,
    });
  }

  // Also include pinned stretch creators if they were booked
  for (const [cid, postsBooked] of bookings.entries()) {
    if (selected.some((s) => s.creatorId === cid)) continue;
    const item = evaluated.find((e) => e.pred.creatorId === cid);
    if (!item) continue;
    const { pred } = item;
    const totalSpendInr = postsBooked * pred.simulatedFeeInr;
    const trendObj = trendMap.get(pred.primaryTopic)!;
    selected.push({
      creatorId: pred.creatorId,
      creatorLabel: pred.creatorLabel,
      archetype: pred.archetype,
      recommendedFormat: pred.recommendedFormat,
      topicId: pred.primaryTopic,
      topicLabel: trendObj.shortLabel,
      postsBooked,
      unitFeeInr: pred.simulatedFeeInr,
      totalSpendInr,
      budgetSharePct: Number(((totalSpendInr / Math.max(1, intent.budgetInr)) * 100).toFixed(1)),
      usualMedianViews: pred.usualMedianViews,
      predViewsLow: pred.predictedViewsLow,
      predViewsPoint: pred.predictedViewsPoint,
      predViewsHigh: pred.predictedViewsHigh,
      predEngLow: pred.predictedEngLow,
      predEngPoint: pred.predictedEngPoint,
      predEngHigh: pred.predictedEngHigh,
      liftVsUsualPct: pred.liftVsUsualPct,
      costPer1kViews: pred.costPer1kViewsPoint,
      certaintyLabel: pred.certaintyLabel,
      comparableFormatPosts: pred.comparableFormatPosts,
      auditStatus: pred.audit.status,
      auditFlags: pred.audit.flags,
      hasDisagreement: pred.hasDisagreement,
      disagreementNote: pred.disagreementSummary,
      arbitrationAction: 'Pinned by manager override',
      rationale: `Included at your request for ${postsBooked} post. ${pred.whyLine}`,
      uncertaintyNote: pred.riskLine,
      roleLabel: 'Manager pick',
      shoppableFit: buildShoppableFit(pred.recommendedFormat, pred.primaryTopic),
      verificationChecklist:
        pred.audit.status !== 'clear'
          ? buildVerificationBrief(pred.creatorLabel, pred.audit.flags, pred.audit.status).checklist
          : undefined,
    });
  }

  // Build skipped list with crisp, honest reasons
  const skipped: SkippedCreatorLine[] = evaluated
    .filter((e) => !bookings.has(e.pred.creatorId))
    .sort((a, b) => b.pred.followersSnapshot - a.pred.followersSnapshot)
    .map(({ pred, topicMatch }) => {
      let skipReason = '';
      let unlockHint = '';
      if (excludedSet.has(pred.creatorId)) {
        skipReason = 'Excluded by your instruction in this planning session.';
        unlockHint = `Ask "Include ${pred.creatorLabel}" to re-add.`;
      } else if (pred.audit.status === 'flag') {
        skipReason = `Held by Campaign Auditor: ${pred.audit.flags[0] || 'Multiple unusual engagement signals require review.'}`;
        unlockHint = 'Request raw retention & comment audit before reconsidering.';
      } else if (pred.audit.status === 'verify' && (intent.disagreementPolicy === 'hold' || intent.disagreementPolicy === 'exclude')) {
        skipReason = `Agents disagree — held under "${intent.disagreementPolicy}" policy (${pred.audit.flags[0] || 'verify engagement spike'}).`;
        unlockHint = 'Switch policy to "Pilot cap" to test 1 post.';
      } else if (topicMatch === 'stretch') {
        const tLabel = trendMap.get(pred.primaryTopic)?.shortLabel || pred.primaryTopic;
        skipReason = `Audience niche (${tLabel}) is outside the inferred campaign topics.`;
        unlockHint = `Ask "Include ${pred.creatorLabel}" to test crossover reach.`;
      } else if (pred.simulatedFeeInr > remainingBudget && pred.costPer1kViewsPoint > 2400) {
        skipReason = `Lower efficiency (₹${pred.costPer1kViewsPoint.toLocaleString('en-IN')}/1K predicted views) and high fee (₹${(pred.simulatedFeeInr / 100000).toFixed(2)}L) vs selected creators.`;
        unlockHint = 'Higher budget or switching to raw follower reach would bring them back.';
      } else if (pred.simulatedFeeInr > remainingBudget) {
        skipReason = `Remaining unallocated buffer (₹${remainingBudget.toLocaleString('en-IN')}) is below single-post fee (₹${pred.simulatedFeeInr.toLocaleString('en-IN')}).`;
        unlockHint = `Increase budget by ₹${(pred.simulatedFeeInr - remainingBudget).toLocaleString('en-IN')} or swap a slot.`;
      } else {
        skipReason = `Outperformed on predicted value per rupee by shortlisted creators for this goal.`;
        unlockHint = `Ask "Swap in ${pred.creatorLabel}" to compare directly.`;
      }

      return {
        creatorId: pred.creatorId,
        creatorLabel: pred.creatorLabel,
        archetype: pred.archetype,
        followersSnapshot: pred.followersSnapshot,
        simulatedFeeInr: pred.simulatedFeeInr,
        predictedViewsPoint: pred.predictedViewsPoint,
        predictedViewsLow: pred.predictedViewsLow,
        predictedViewsHigh: pred.predictedViewsHigh,
        liftVsUsualPct: pred.liftVsUsualPct,
        auditStatus: pred.audit.status,
        hasDisagreement: pred.hasDisagreement,
        skipReason,
        unlockHint,
      };
    });

  // Explicit agent disagreements surfaced in the workspace
  const disagreements: PlanDisagreement[] = evaluated
    .filter((e) => e.pred.hasDisagreement && (e.topicMatch !== 'stretch' || bookings.has(e.pred.creatorId)))
    .map(({ pred }) => {
      const tObj = trendMap.get(pred.primaryTopic)!;
      const booked = bookings.get(pred.creatorId) || 0;
      const currentResolution =
        intent.disagreementPolicy === 'pilot_cap'
          ? pred.audit.status === 'flag'
            ? 'Excluded — multiple anomaly checks triggered'
            : booked > 0
              ? `Capped at 1 pilot post (₹${pred.simulatedFeeInr.toLocaleString('en-IN')}) pending screenshot verification`
              : 'Kept out of spend under budget cap'
          : intent.disagreementPolicy === 'hold'
            ? 'Held from spend pending manual check'
            : intent.disagreementPolicy === 'exclude'
              ? 'Removed from plan'
              : booked > 0
                ? `Included for ${booked} post${booked > 1 ? 's' : ''} (₹${(booked * pred.simulatedFeeInr).toLocaleString('en-IN')})`
                : 'Not selected on cost efficiency';

      const brief = buildVerificationBrief(pred.creatorLabel, pred.audit.flags, pred.audit.status);

      return {
        creatorId: pred.creatorId,
        creatorLabel: pred.creatorLabel,
        trendView: `${tObj.shortLabel} forecast ${tObj.forecastGrowthPct >= 0 ? '+' : ''}${tObj.forecastGrowthPct.toFixed(1)}% (4 wk)`,
        intelView: `${Math.round(pred.predictedViewsPoint / 1000)}K predicted views (${pred.liftVsUsualPct >= 0 ? '+' : ''}${pred.liftVsUsualPct}% vs usual)`,
        auditorView: pred.audit.flags[0] || 'Unusual engagement signal detected',
        currentResolution,
        policyApplied: intent.disagreementPolicy,
        budgetImpactInr: booked * pred.simulatedFeeInr,
        verificationChecklist: brief.checklist,
        requestMessage: brief.requestMessage,
      };
    });

  // Totals
  const viewsLow = selected.reduce((s, x) => s + x.predViewsLow, 0);
  const viewsPoint = selected.reduce((s, x) => s + x.predViewsPoint, 0);
  const viewsHigh = selected.reduce((s, x) => s + x.predViewsHigh, 0);
  const engLow = selected.reduce((s, x) => s + x.predEngLow, 0);
  const engPoint = selected.reduce((s, x) => s + x.predEngPoint, 0);
  const engHigh = selected.reduce((s, x) => s + x.predEngHigh, 0);
  const totalPosts = selected.reduce((s, x) => s + x.postsBooked, 0);

  const weightedLiftPct =
    allocatedInr > 0
      ? Number(
          (
            selected.reduce((s, x) => s + x.liftVsUsualPct * x.totalSpendInr, 0) / allocatedInr
          ).toFixed(1)
        )
      : 0;

  const avgCertaintyScore =
    selected.length > 0
      ? mean(selected.map((s) => (s.certaintyLabel === 'High' ? 3 : s.certaintyLabel === 'Moderate' ? 2 : 1)))
      : 2;

  const totals = {
    budgetInr: intent.budgetInr,
    allocatedInr,
    reserveInr: Math.max(0, intent.budgetInr - allocatedInr),
    totalPosts,
    creatorCount: selected.length,
    viewsLow,
    viewsPoint,
    viewsHigh,
    engLow,
    engPoint,
    engHigh,
    costPer1kViewsPoint: viewsPoint > 0 ? Math.round((allocatedInr / viewsPoint) * 1000) : 0,
    costPerEngagementPoint: engPoint > 0 ? Math.round(allocatedInr / engPoint) : 0,
    weightedLiftPct,
    avgCertainty: (avgCertaintyScore >= 2.4 ? 'High' : avgCertaintyScore >= 1.7 ? 'Moderate' : 'Low') as 'High' | 'Moderate' | 'Low',
  };

  // Compare with naive "Most-Followed Creators" allocation at same budget
  const mfSorted = [...state.creators].sort((a, b) => b.followersSnapshot - a.followersSnapshot);
  let mfRem = intent.budgetInr;
  let mfViews = 0;
  let mfEng = 0;
  let mfPosts = 0;
  const mfUsed: BaselineComparison['creatorsUsed'] = [];
  for (const c of mfSorted) {
    const p = state.predictions.find((x) => x.creatorId === c.creatorId)!;
    let cnt = 0;
    while (cnt < 2 && mfRem >= c.simulatedFeeInr) {
      mfRem -= c.simulatedFeeInr;
      cnt++;
      mfPosts++;
    }
    if (cnt > 0) {
      const rf = cnt === 1 ? 1 : 1.92;
      mfViews += Math.round(p.predictedViewsPoint * rf);
      mfEng += Math.round(p.predictedEngPoint * rf);
      mfUsed.push({
        creatorId: c.creatorId,
        creatorLabel: c.creatorLabel,
        posts: cnt,
        spendInr: cnt * c.simulatedFeeInr,
        followers: c.followersSnapshot,
      });
    }
  }
  const mfSpend = intent.budgetInr - mfRem;
  const mfCpm = mfViews > 0 ? Math.round((mfSpend / mfViews) * 1000) : 0;

  // Honest Tradeoffs & Falsification Criteria
  const topSkippedMacro = skipped.find((s) => s.followersSnapshot >= 500000);
  const tradeoffsGivenUp: string[] = [
    topSkippedMacro
      ? `Single-post celebrity/macro reach: skipped ${topSkippedMacro.creatorLabel} (${topSkippedMacro.followersSnapshot >= 1_000_000 ? `${(topSkippedMacro.followersSnapshot / 1_000_000).toFixed(1)}M` : `${Math.round(topSkippedMacro.followersSnapshot / 1000)}K`} followers) to buy more targeted tutorial impressions at lower cost per 1K views.`
      : 'Concentrated mega-creator reach in favor of diversified mid-tier and rising voices.',
    remainingBudget > 0
      ? `₹${remainingBudget.toLocaleString('en-IN')} kept unallocated as a buffer because no remaining creator matched both cost efficiency and audit checks below that price.`
      : 'Full budget committed; little reserve left for mid-campaign reactive boosts.',
    intent.disagreementPolicy === 'hold' || intent.disagreementPolicy === 'exclude'
      ? 'Potential fast-rising viral reach from audited-check creators was given up to protect brand trust.'
      : 'Accepting pilot-level monitoring overhead on creators where Trend Scout and Campaign Auditor disagreed.',
  ];

  const falsificationChecks: string[] = [
    `If realized views on the first 2 posts fall below ${Math.round((viewsLow / Math.max(1, totalPosts)) / 1000)}K avg/post (the 80% lower bound), re-check creative hook and seasonal timing.`,
    'If pilot-capped creators fail to provide organic audience-retention screenshots within 48 hours, reallocate their slot to reserve or the top backup creator.',
    'If sponsored posts show >35% lower saves or comments than the creator’s organic median, tighten the brief to reduce overt ad scripting.',
  ];

  // Rich, detailed diff vs previous plan (creator-by-creator post & spend shifts + strategy rationale)
  let diffFromPrevious: string[] | undefined;
  let planDelta: CampaignPlan['planDelta'];
  if (previousPlan) {
    diffFromPrevious = [];
    const prevById = new Map(previousPlan.selected.map((s) => [s.creatorId, s]));
    const nextById = new Map(selected.map((s) => [s.creatorId, s]));
    const allIds = Array.from(new Set([...prevById.keys(), ...nextById.keys()]));

    const creatorShifts: NonNullable<CampaignPlan['planDelta']>['creatorShifts'] = [];
    for (const cid of allIds) {
      const p = prevById.get(cid);
      const n = nextById.get(cid);
      const prevPosts = p?.postsBooked || 0;
      const nextPosts = n?.postsBooked || 0;
      const spendDeltaInr = (n?.totalSpendInr || 0) - (p?.totalSpendInr || 0);
      if (prevPosts === nextPosts && spendDeltaInr === 0) continue;

      const label = n?.creatorLabel || p?.creatorLabel || cid;
      let note = '';
      if (prevPosts === 0) {
        note =
          posture === 'growth'
            ? `Added for upside (${n?.certaintyLabel.toLowerCase()} certainty, ${n?.liftVsUsualPct && n.liftVsUsualPct >= 0 ? '+' : ''}${n?.liftVsUsualPct}% vs usual)`
            : posture === 'conservative'
              ? `Added for reliable 80% floor (${n?.comparableFormatPosts} comparable posts)`
              : `Added on balanced cost efficiency (₹${n?.costPer1kViews}/1K)`;
      } else if (nextPosts === 0) {
        note =
          p?.auditStatus !== 'clear' && posture === 'conservative'
            ? 'Held back under Conservative posture (audit check active)'
            : p?.auditStatus !== 'clear' && (intent.disagreementPolicy === 'hold' || intent.disagreementPolicy === 'exclude')
              ? 'Removed under disagreement policy'
              : remainingBudget > 0 && posture === 'conservative'
                ? 'Freed up to keep safety reserve buffer'
                : 'Reallocated to higher-scoring slot under new strategy';
      } else if (nextPosts > prevPosts) {
        note = `Scaled up ${prevPosts} → ${nextPosts} posts to concentrate spend on higher-scoring fit`;
      } else {
        note = `Trimmed ${prevPosts} → ${nextPosts} posts to reduce concentration risk or preserve reserve`;
      }

      creatorShifts.push({
        creatorId: cid,
        creatorLabel: label,
        prevPosts,
        nextPosts,
        spendDeltaInr,
        note,
      });
    }

    const budgetChanged = previousPlan.intent.budgetInr !== intent.budgetInr;
    const postureChanged = previousPlan.intent.riskTolerance !== intent.riskTolerance;
    const policyChanged = previousPlan.intent.disagreementPolicy !== intent.disagreementPolicy;

    if (budgetChanged) {
      diffFromPrevious.push(
        `Budget: ₹${previousPlan.intent.budgetInr.toLocaleString('en-IN')} → ₹${intent.budgetInr.toLocaleString('en-IN')}`
      );
    }
    if (postureChanged) {
      diffFromPrevious.push(
        `Strategy posture: ${previousPlan.intent.riskTolerance} → ${intent.riskTolerance}`
      );
    }
    if (policyChanged) {
      diffFromPrevious.push(
        `Disagreement policy: ${previousPlan.intent.disagreementPolicy.replace('_', ' ')} → ${intent.disagreementPolicy.replace('_', ' ')}`
      );
    }
    for (const s of creatorShifts.slice(0, 6)) {
      const sign = s.spendDeltaInr >= 0 ? '+' : '-';
      diffFromPrevious.push(
        `${s.creatorLabel}: ${s.prevPosts} → ${s.nextPosts} post${s.nextPosts === 1 ? '' : 's'} (${sign}₹${Math.abs(s.spendDeltaInr).toLocaleString('en-IN')})`
      );
    }
    const vDelta = viewsPoint - previousPlan.totals.viewsPoint;
    if (Math.abs(vDelta) >= 1000) {
      diffFromPrevious.push(
        `Expected views: ${vDelta >= 0 ? '+' : ''}${Math.round(vDelta / 1000)}K (${Math.round(previousPlan.totals.viewsPoint / 1000)}K → ${Math.round(viewsPoint / 1000)}K)`
      );
    }

    const reserveDeltaInr = totals.reserveInr - previousPlan.totals.reserveInr;
    const floorDeltaViews = totals.viewsLow - previousPlan.totals.viewsLow;
    const upsideDeltaViews = totals.viewsHigh - previousPlan.totals.viewsHigh;

    const strategyReason = postureChanged
      ? posture === 'conservative'
        ? 'Conservative mode shifted budget to mature, verified creators (≥7 comparable posts), held back unverified accounts, capped sparse bets to 1 post, and reserved ≥12% as a safety buffer.'
        : posture === 'growth'
          ? 'Growth mode maximized upside potential (weighted toward the 80% ceiling and rising topics), lifted the repeat-post cap to 3 slots on top winners, and deployed the full budget.'
          : 'Balanced mode optimizes midpoint views and engagements evenly across clear creators with a 1-post pilot cap on accounts flagged for review.'
      : policyChanged
        ? `Updated handling of flagged creator disagreements to "${intent.disagreementPolicy.replace('_', ' ')}".`
        : budgetChanged
          ? 'Re-optimized creator counts and repeat slots across the updated INR ceiling.'
          : creatorShifts.length > 0
            ? 'Updated slot allocation after manual creator include/exclude instruction.'
            : 'No allocation change needed under the selected settings.';

    const summaryHeadline =
      creatorShifts.length === 0
        ? 'Allocation unchanged'
        : `${creatorShifts.length} creator slot${creatorShifts.length === 1 ? '' : 's'} changed · Reserve ${reserveDeltaInr >= 0 ? '+' : '-'}₹${Math.abs(reserveDeltaInr).toLocaleString('en-IN')}`;

    planDelta = {
      summaryHeadline,
      strategyReason,
      reserveDeltaInr,
      floorDeltaViews,
      upsideDeltaViews,
      certaintyChange:
        previousPlan.totals.avgCertainty !== totals.avgCertainty
          ? `${previousPlan.totals.avgCertainty} → ${totals.avgCertainty}`
          : undefined,
      creatorShifts,
    };

    if (diffFromPrevious.length === 0) diffFromPrevious.push('No allocation changes needed under the updated constraint.');
  }

  const risingNames = state.trends
    .filter((t) => targetTopics.has(t.topicId))
    .map((t) => `${t.shortLabel} (${t.forecastGrowthPct >= 0 ? '+' : ''}${t.forecastGrowthPct.toFixed(1)}%)`);

  return {
    planId: `PLAN-${Date.now().toString(36).toUpperCase()}`,
    generatedAt: new Date().toISOString(),
    cutoffDate: state.cutoffDate,
    dataSourceLabel: state.datasetLabel,
    isCustomDataset: state.isCustomDataset,
    intent,
    totals,
    selected,
    skipped,
    disagreements,
    tradeoffsGivenUp,
    falsificationChecks,
    vsMostFollowed: {
      plan: {
        strategyLabel: 'Spend It Right Plan',
        allocatedInr,
        creatorCount: selected.length,
        totalPosts,
        predictedViewsPoint: viewsPoint,
        predictedEngPoint: engPoint,
        costPer1kViews: totals.costPer1kViewsPoint,
        creatorsUsed: selected.map((s) => ({
          creatorId: s.creatorId,
          creatorLabel: s.creatorLabel,
          posts: s.postsBooked,
          spendInr: s.totalSpendInr,
          followers: state.creators.find((c) => c.creatorId === s.creatorId)?.followersSnapshot || 0,
        })),
      },
      mostFollowed: {
        strategyLabel: 'Most-Followed Creators',
        allocatedInr: mfSpend,
        creatorCount: mfUsed.length,
        totalPosts: mfPosts,
        predictedViewsPoint: mfViews,
        predictedEngPoint: mfEng,
        costPer1kViews: mfCpm,
        creatorsUsed: mfUsed,
      },
      viewsDeltaPct: mfViews > 0 ? Number((((viewsPoint - mfViews) / mfViews) * 100).toFixed(1)) : 0,
      engDeltaPct: mfEng > 0 ? Number((((engPoint - mfEng) / mfEng) * 100).toFixed(1)) : 0,
      cpmSavingsPct: mfCpm > 0 ? Number((((mfCpm - totals.costPer1kViewsPoint) / mfCpm) * 100).toFixed(1)) : 0,
    },
    agentDigest: {
      trendScoutSummary: `Tracking ${risingNames.join(', ')} using damped 4-week Holt forecasting on pre-cutoff data.`,
      influencerIntelSummary: `Ridge regression + conformal 80% intervals trained on ${state.validation.trainPosts} posts and calibrated on ${state.validation.calibrationPosts} posts (${state.validation.calibration.empiricalCoveragePct}% empirical coverage on future test).`,
      campaignAuditorSummary: `${disagreements.length} disagreement${disagreements.length === 1 ? '' : 's'} surfaced for review; ${skipped.filter((s) => s.auditStatus === 'flag').length} heavily flagged account held out from spend.`,
    },
    rolloutPhases: buildRolloutPhases(selected, totals),
    diffFromPrevious,
    planDelta,
  };
}

// ---------- Portfolio Strategy Frontier (Conservative / Balanced / Growth / Most-Followed) ----------
export function computePortfolioFrontier(intent: CampaignIntent): FrontierPoint[] {
  const postures: Array<{ key: 'conservative' | 'balanced' | 'growth'; label: string }> = [
    { key: 'conservative', label: 'Conservative' },
    { key: 'balanced', label: 'Balanced' },
    { key: 'growth', label: 'Growth' },
  ];

  const points: FrontierPoint[] = postures.map(({ key, label }) => {
    const p = buildCampaignPlan({ ...intent, riskTolerance: key, clarifyingQuestion: null }, null);
    return {
      key,
      label,
      allocatedInr: p.totals.allocatedInr,
      reserveInr: p.totals.reserveInr,
      creatorCount: p.totals.creatorCount,
      totalPosts: p.totals.totalPosts,
      viewsLow: p.totals.viewsLow,
      viewsPoint: p.totals.viewsPoint,
      viewsHigh: p.totals.viewsHigh,
      engPoint: p.totals.engPoint,
      costPer1kViews: p.totals.costPer1kViewsPoint,
      avgCertainty: p.totals.avgCertainty,
      verifiedFlagCount: p.selected.filter((s) => s.auditStatus !== 'clear').length,
    };
  });

  // Compute Most-Followed baseline 80% interval on the exact same budget
  const state = getEngineState();
  const mfSorted = [...state.creators].sort((a, b) => b.followersSnapshot - a.followersSnapshot);
  let mfRem = intent.budgetInr;
  let mfLow = 0;
  let mfPoint = 0;
  let mfHigh = 0;
  let mfEng = 0;
  let mfPosts = 0;
  let mfCreators = 0;
  for (const c of mfSorted) {
    const pred = state.predictions.find((x) => x.creatorId === c.creatorId);
    if (!pred) continue;
    let cnt = 0;
    while (cnt < 2 && mfRem >= c.simulatedFeeInr) {
      mfRem -= c.simulatedFeeInr;
      cnt++;
      mfPosts++;
    }
    if (cnt > 0) {
      const rf = cnt === 1 ? 1 : 1.92;
      mfCreators++;
      mfLow += Math.round(pred.predictedViewsLow * rf);
      mfPoint += Math.round(pred.predictedViewsPoint * rf);
      mfHigh += Math.round(pred.predictedViewsHigh * rf);
      mfEng += Math.round(pred.predictedEngPoint * rf);
    }
  }
  const mfAlloc = Math.max(0, intent.budgetInr - mfRem);
  points.push({
    key: 'most_followed',
    label: 'Most-followed',
    allocatedInr: mfAlloc,
    reserveInr: Math.max(0, mfRem),
    creatorCount: mfCreators,
    totalPosts: mfPosts,
    viewsLow: mfLow,
    viewsPoint: mfPoint,
    viewsHigh: mfHigh,
    engPoint: mfEng,
    costPer1kViews: mfPoint > 0 ? Math.round((mfAlloc / mfPoint) * 1000) : 0,
  });

  return points;
}

// Deterministic fallback responder for floating plan chatbot when GEMINI_API_KEY is absent
export function answerFollowupFallback(
  message: string,
  currentPlan: CampaignPlan
): {
  shouldReplan: boolean;
  updatedIntentPatch: Partial<CampaignIntent>;
  replyText: string;
  referencedCreatorIds: string[];
} {
  const lower = message.toLowerCase();
  const state = getEngineState();

  // Check for swap ("swap Creator 01 for Creator 04", "replace Creator 05 with Creator 07")
  const swapMatch = lower.match(/(?:swap|replace)\s+creator\s*(\d{1,2})\s+(?:for|with)\s+creator\s*(\d{1,2})/);
  if (swapMatch) {
    const outId = `C-${swapMatch[1].padStart(2, '0')}`;
    const inId = `C-${swapMatch[2].padStart(2, '0')}`;
    const outPred = state.predictions.find((p) => p.creatorId === outId);
    const inPred = state.predictions.find((p) => p.creatorId === inId);
    if (outPred && inPred) {
      const nextExcluded = Array.from(new Set([...(currentPlan.intent.excludedCreatorIds || []).filter((x) => x !== inId), outId]));
      const nextPinned = Array.from(new Set([...(currentPlan.intent.pinnedCreatorIds || []).filter((x) => x !== outId), inId]));
      return {
        shouldReplan: true,
        updatedIntentPatch: { excludedCreatorIds: nextExcluded, pinnedCreatorIds: nextPinned },
        replyText: `Swapped ${outPred.creatorLabel} out and pinned ${inPred.creatorLabel} in (fee ₹${inPred.simulatedFeeInr.toLocaleString('en-IN')}/post, projected ${Math.round(inPred.predictedViewsLow / 1000)}K–${Math.round(inPred.predictedViewsHigh / 1000)}K views, CPM ₹${inPred.costPer1kViewsPoint.toLocaleString('en-IN')}).`,
        referencedCreatorIds: [outId, inId],
      };
    }
  }

  // Check for explicit post count ("set Creator 04 to 3 posts", "give Creator 06 2 posts")
  const postCountMatch = lower.match(/(?:set|give|book)\s+creator\s*(\d{1,2})\s+(?:to|for)?\s*(\d)\s*post/);
  if (postCountMatch) {
    const cid = `C-${postCountMatch[1].padStart(2, '0')}`;
    const count = Math.max(0, Math.min(4, parseInt(postCountMatch[2], 10)));
    const pred = state.predictions.find((p) => p.creatorId === cid);
    if (pred) {
      const nextManual = { ...(currentPlan.intent.manualPostCounts || {}), [cid]: count };
      return {
        shouldReplan: true,
        updatedIntentPatch: {
          manualPostCounts: nextManual,
          excludedCreatorIds: (currentPlan.intent.excludedCreatorIds || []).filter((x) => x !== cid),
        },
        replyText: `Updated ${pred.creatorLabel} to ${count} post${count === 1 ? '' : 's'} (₹${(count * pred.simulatedFeeInr).toLocaleString('en-IN')}) and re-balanced remaining budget.`,
        referencedCreatorIds: [cid],
      };
    }
  }

  // Check for relative budget change ("cut budget by 20%", "increase budget by 2 lakh")
  const pctMatch = lower.match(/(cut|reduce|lower|drop|increase|raise|bump).*?(\d{1,2})\s*%/);
  if (pctMatch) {
    const isCut = /(cut|reduce|lower|drop)/.test(pctMatch[1]);
    const pct = parseInt(pctMatch[2], 10) / 100;
    const rawNext = currentPlan.intent.budgetInr * (isCut ? 1 - pct : 1 + pct);
    const clamped = Math.max(100000, Math.min(5000000, Math.round(rawNext / 10000) * 10000));
    return {
      shouldReplan: true,
      updatedIntentPatch: { budgetInr: clamped },
      replyText: `${isCut ? 'Reduced' : 'Increased'} campaign budget by ${pctMatch[2]}% to ₹${clamped.toLocaleString('en-IN')} and re-optimized slots.`,
      referencedCreatorIds: [],
    };
  }

  // Check for budget change ("cut budget to 6 lakh", "₹8,00,000", "12L")
  const lakhMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l\b)/);
  const numMatch = message.match(/₹?\s*(\d{1,3}(?:,\d{2,3})+|\d{5,8})/);
  if (/(budget|cut|increase|raise|lower|spend|change to|set to)/.test(lower) && (lakhMatch || numMatch)) {
    const nextBudget = lakhMatch
      ? Math.round(parseFloat(lakhMatch[1]) * 100000)
      : parseInt(numMatch![1].replace(/,/g, ''), 10);
    const clamped = Math.max(100000, Math.min(5000000, nextBudget));
    return {
      shouldReplan: true,
      updatedIntentPatch: { budgetInr: clamped },
      replyText: `Updated campaign budget to ₹${clamped.toLocaleString('en-IN')} and re-optimized slots from the trained model ledger.`,
      referencedCreatorIds: [],
    };
  }

  // Check for format / objective shifts
  if (/(only tutorial|focus on tutorial|more tutorial)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { preferredFormats: ['tutorial'] },
      replyText: 'Prioritized Tutorial format creators based on Trend Scout and Ridge format-lift coefficients.',
      referencedCreatorIds: [],
    };
  }
  if (/(only review|focus on review|more review)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { preferredFormats: ['review'] },
      replyText: 'Prioritized Review format creators and re-ranked marginal value per rupee.',
      referencedCreatorIds: [],
    };
  }
  if (/(focus on engagement|maximize engagement|more engagement|high engagement)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { objective: 'engagement' },
      replyText: 'Switched campaign objective to Engagement — reallocating toward higher expected engagements per rupee.',
      referencedCreatorIds: [],
    };
  }
  if (/(focus on views|maximize views|max views|more reach)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { objective: 'views' },
      replyText: 'Switched campaign objective to Views — maximizing total projected reach per rupee.',
      referencedCreatorIds: [],
    };
  }

  // Check for rising topics / Trend Scout question
  if (/(rising|trending|trend scout|which topic|growing topic)/.test(lower)) {
    const top3 = [...state.trends].sort((a, b) => b.forecastGrowthPct - a.forecastGrowthPct).slice(0, 3);
    const bottom = [...state.trends].sort((a, b) => a.forecastGrowthPct - b.forecastGrowthPct)[0];
    return {
      shouldReplan: false,
      updatedIntentPatch: {},
      replyText: `Trend Scout's top 4-week Holt forecasts (cutoff ${state.cutoffDate}): ${top3.map((t) => `${t.shortLabel} (${t.forecastGrowthPct >= 0 ? '+' : ''}${t.forecastGrowthPct}%)`).join(', ')}. Coolest category: ${bottom.shortLabel} (${bottom.forecastGrowthPct}%).`,
      referencedCreatorIds: [],
    };
  }

  // Check for posture comparison question
  if (/(compare.*posture|conservative.*growth|difference between|tradeoff)/.test(lower)) {
    const frontier = computePortfolioFrontier(currentPlan.intent);
    const c = frontier.find((f) => f.key === 'conservative')!;
    const b = frontier.find((f) => f.key === 'balanced')!;
    const g = frontier.find((f) => f.key === 'growth')!;
    return {
      shouldReplan: false,
      updatedIntentPatch: {},
      replyText: `At ₹${(currentPlan.intent.budgetInr / 100000).toFixed(2).replace(/\.00$/, '')}L — Conservative: ${Math.round(c.viewsLow / 1000)}K–${Math.round(c.viewsHigh / 1000)}K views, ₹${Math.round(c.reserveInr / 1000)}K reserve (${c.creatorCount} creators). Balanced: ${Math.round(b.viewsLow / 1000)}K–${Math.round(b.viewsHigh / 1000)}K views (${b.creatorCount} creators). Growth: ${Math.round(g.viewsLow / 1000)}K–${Math.round(g.viewsHigh / 1000)}K views (${g.totalPosts} posts across ${g.creatorCount} creators). Click any dot on the Portfolio Frontier chart to switch.`,
      referencedCreatorIds: [],
    };
  }

  // Check for posture change
  if (/(conservative|safer|safe mode|low risk)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { riskTolerance: 'conservative' },
      replyText: 'Switched to Conservative posture: prioritizes reliable 80% lower-bound views, holds unverified creators, caps sparse bets to 1 post, and reserves ≥12% buffer.',
      referencedCreatorIds: [],
    };
  }
  if (/(growth|aggressive|upside|viral|max reach)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { riskTolerance: 'growth' },
      replyText: 'Switched to Growth posture: maximizes upside toward the 80% ceiling, lifts top winners to 3 posts, and deploys the full budget.',
      referencedCreatorIds: [],
    };
  }
  if (/(balanced)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { riskTolerance: 'balanced' },
      replyText: 'Switched to Balanced posture: optimizes midpoint views and engagements evenly with a 1-post pilot cap on accounts flagged for review.',
      referencedCreatorIds: [],
    };
  }

  // Check for policy change
  if (/(hold|exclude flag|no risky|clean only|remove flag)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { disagreementPolicy: 'hold' },
      replyText: 'Held all creators with open audit checks from the active spend plan.',
      referencedCreatorIds: [],
    };
  }
  if (/(pilot)/.test(lower)) {
    return {
      shouldReplan: true,
      updatedIntentPatch: { disagreementPolicy: 'pilot_cap' },
      replyText: 'Applied 1-post pilot cap to creators where Trend Scout and Campaign Auditor disagreed.',
      referencedCreatorIds: [],
    };
  }

  // Check for specific creator inquiry ("Creator 01", "Creator 05", "Why is Creator 19 uncertain?")
  const creatorMatch = lower.match(/creator\s*(\d{1,2})/);
  if (creatorMatch) {
    const padded = creatorMatch[1].padStart(2, '0');
    const cid = `C-${padded}`;
    const label = `Creator ${padded}`;
    const sel = currentPlan.selected.find((s) => s.creatorId === cid);
    const skip = currentPlan.skipped.find((s) => s.creatorId === cid);
    const pred = state.predictions.find((p) => p.creatorId === cid);

    if (/(include|add|pin|put back)/.test(lower) && pred) {
      return {
        shouldReplan: true,
        updatedIntentPatch: {
          pinnedCreatorIds: Array.from(new Set([...(currentPlan.intent.pinnedCreatorIds || []), cid])),
          excludedCreatorIds: (currentPlan.intent.excludedCreatorIds || []).filter((x) => x !== cid),
        },
        replyText: `Pinned ${label} into the spending plan (fee ₹${pred.simulatedFeeInr.toLocaleString('en-IN')}/post, projected ${Math.round(pred.predictedViewsLow / 1000)}K–${Math.round(pred.predictedViewsHigh / 1000)}K views).`,
        referencedCreatorIds: [cid],
      };
    }
    if (/(exclude|remove|drop|skip)/.test(lower) && pred) {
      return {
        shouldReplan: true,
        updatedIntentPatch: {
          excludedCreatorIds: Array.from(new Set([...(currentPlan.intent.excludedCreatorIds || []), cid])),
          pinnedCreatorIds: (currentPlan.intent.pinnedCreatorIds || []).filter((x) => x !== cid),
        },
        replyText: `Excluded ${label} and reallocated their budget across the remaining shortlisted creators.`,
        referencedCreatorIds: [cid],
      };
    }
    if (/(uncertain|range|wide|confidence|certainty|sure)/.test(lower) && pred) {
      return {
        shouldReplan: false,
        updatedIntentPatch: {},
        replyText: `${label} has ${pred.certaintyLabel} certainty (80% band: ${Math.round(pred.predictedViewsLow / 1000)}K–${Math.round(pred.predictedViewsHigh / 1000)}K, ±${Math.round(pred.uncertaintyWidthPct / 2)}% spread) because there are ${pred.comparableFormatPosts} comparable ${pred.recommendedFormat} posts before cutoff. Split-conformal scaling widens intervals automatically when sample size is small.`,
        referencedCreatorIds: [cid],
      };
    }
    if (sel) {
      return {
        shouldReplan: false,
        updatedIntentPatch: {},
        replyText: `${label} is booked for ${sel.postsBooked} ${sel.recommendedFormat} post${sel.postsBooked > 1 ? 's' : ''} (₹${sel.totalSpendInr.toLocaleString('en-IN')}). Projected ${Math.round(sel.predViewsLow / 1000)}K–${Math.round(sel.predViewsHigh / 1000)}K views (${sel.liftVsUsualPct >= 0 ? '+' : ''}${sel.liftVsUsualPct}% vs usual). ${sel.auditStatus !== 'clear' ? `Note: ${sel.arbitrationAction || 'flagged for pre-booking check'}.` : 'Audit status: Clear.'}`,
        referencedCreatorIds: [cid],
      };
    }
    if (skip) {
      return {
        shouldReplan: false,
        updatedIntentPatch: {},
        replyText: `${label} was skipped: ${skip.skipReason} Projected ${Math.round(skip.predictedViewsLow / 1000)}K–${Math.round(skip.predictedViewsHigh / 1000)}K views at ₹${skip.simulatedFeeInr.toLocaleString('en-IN')}/post. ${skip.unlockHint}`,
        referencedCreatorIds: [cid],
      };
    }
  }

  // Generic helpful summary grounded in active plan numbers
  const bt = state.validation.backtest;
  const mult = bt.mostFollowed.realizedViews > 0 ? (bt.spendItRight.realizedViews / bt.mostFollowed.realizedViews).toFixed(1) : '1.0';
  const backtestSentence =
    bt.viewsGainPct >= 0
      ? `On the historical ₹10L backtest, this approach reached ${mult}× as many views as buying only mega-creators (${Math.round(bt.spendItRight.realizedViews / 1000)}K vs ${Math.round(bt.mostFollowed.realizedViews / 1000)}K).`
      : `On the historical ₹10L backtest, this approach delivered ${bt.cpmReductionPct >= 0 ? `${bt.cpmReductionPct}% lower` : `${Math.abs(bt.cpmReductionPct)}% higher`} CPM (₹${bt.spendItRight.costPer1kViews.toLocaleString('en-IN')} vs ₹${bt.mostFollowed.costPer1kViews.toLocaleString('en-IN')}) across clear posts (${Math.round(bt.spendItRight.realizedViews / 1000)}K vs ${Math.round(bt.mostFollowed.realizedViews / 1000)}K views).`;
  return {
    shouldReplan: false,
    updatedIntentPatch: {},
    replyText: `Active plan (${currentPlan.intent.riskTolerance}): ₹${currentPlan.totals.allocatedInr.toLocaleString('en-IN')} across ${currentPlan.totals.creatorCount} creators (${currentPlan.totals.totalPosts} posts), reserve ₹${currentPlan.totals.reserveInr.toLocaleString('en-IN')}, expected ${Math.round(currentPlan.totals.viewsLow / 1000)}K–${Math.round(currentPlan.totals.viewsHigh / 1000)}K views. ${backtestSentence} Try "Swap Creator 01 for Creator 04", "Cut budget by 20%", "Compare postures", or "What are the rising topics?".`,
    referencedCreatorIds: [],
  };
}

// Deterministic fallback intent parser (used when parsing quick edits or verifying budget strings)
export function parseIntentHeuristic(rawGoal: string): CampaignIntent {
  const lower = rawGoal.toLowerCase();

  // Extract INR budget (handles "10 lakh", "₹6,00,000", "6L", "12 lakhs", "500000")
  let budgetInr = 1000000;
  const lakhMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l\b)/);
  const croreMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:crore|cr)/);
  const numMatch = rawGoal.match(/₹?\s*(\d{1,3}(?:,\d{2,3})+|\d{5,8})/);
  if (croreMatch) {
    budgetInr = Math.round(parseFloat(croreMatch[1]) * 10000000);
  } else if (lakhMatch) {
    budgetInr = Math.round(parseFloat(lakhMatch[1]) * 100000);
  } else if (numMatch) {
    budgetInr = parseInt(numMatch[1].replace(/,/g, ''), 10);
  }
  budgetInr = Math.max(100000, Math.min(5000000, budgetInr));

  // Match inferred topics from keywords
  const matchedTopics: TopicId[] = [];
  for (const t of TOPICS) {
    if (t.keywords.some((kw) => lower.includes(kw))) {
      matchedTopics.push(t.id);
    }
  }
  if (matchedTopics.length === 0) {
    matchedTopics.push('skincare_uv', 'campus_life');
  }

  const preferredFormats: ContentFormat[] = [];
  if (lower.includes('tutorial') || lower.includes('how to') || lower.includes('demo')) preferredFormats.push('tutorial');
  if (lower.includes('review') || lower.includes('swatch') || lower.includes('compare')) preferredFormats.push('review');
  if (lower.includes('routine') || lower.includes('daily') || lower.includes('morning')) preferredFormats.push('routine');
  if (preferredFormats.length === 0) preferredFormats.push('tutorial', 'review');

  const objective: CampaignIntent['objective'] =
    lower.includes('engage') || lower.includes('comment') || lower.includes('community') || lower.includes('trust')
      ? 'engagement'
      : lower.includes('reach') || lower.includes('awareness') || lower.includes('views')
        ? 'views'
        : 'balanced';

  const riskTolerance: CampaignIntent['riskTolerance'] =
    lower.includes('safe') || lower.includes('certain') || lower.includes('conservative') || lower.includes('reliable')
      ? 'conservative'
      : lower.includes('bold') || lower.includes('aggressive') || lower.includes('growth') || lower.includes('viral')
        ? 'growth'
        : 'balanced';

  const disagreementPolicy: DisagreementPolicy =
    lower.includes('exclude flag') || lower.includes('no risky') || lower.includes('clean only')
      ? 'hold'
      : 'pilot_cap';

  const hasClearGoal =
    lower.includes('awareness') || lower.includes('reach') || lower.includes('engagement') || lower.includes('sales') || lower.includes('trust');

  const clarifyingQuestion: CampaignIntent['clarifyingQuestion'] = !hasClearGoal
    ? {
        id: 'objective-choice',
        prompt: 'Should this launch prioritize maximum reach or high-certainty engagement?',
        whyItMatters: 'Optimizing for lower-bound certainty shifts budget away from low-sample emerging creators toward mature reviewers.',
        options: [
          { label: 'Balanced reach & trust', patch: { objective: 'balanced', riskTolerance: 'balanced' } },
          { label: 'Safer guaranteed floor', patch: { riskTolerance: 'conservative', disagreementPolicy: 'hold' } },
          { label: 'Maximize engagement', patch: { objective: 'engagement', riskTolerance: 'balanced' } },
        ],
      }
    : null;

  return {
    rawGoal,
    summary: rawGoal.trim().slice(0, 140),
    inferredTopics: matchedTopics.slice(0, 3),
    avoidTopics: ['Unverified giveaway spikes', 'Heavy recent ad saturation'],
    audienceSummary: lower.includes('college') || lower.includes('student')
      ? 'College students & young adults (18–24), value-conscious and format-driven'
      : 'Digitally native young consumers discovering products through short-form demonstrations',
    preferredFormats,
    budgetInr,
    objective,
    disagreementPolicy,
    riskTolerance,
    maxPostsPerCreator: 2,
    excludedCreatorIds: [],
    pinnedCreatorIds: [],
    clarifyingQuestion,
  };
}
