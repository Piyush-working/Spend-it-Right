export type TopicId =
  | 'skincare_uv'
  | 'campus_life'
  | 'hydration_bev'
  | 'minimal_fashion'
  | 'budget_tech'
  | 'fitness_recovery'
  | 'study_desk'
  | 'home_fragrance';

export type ContentFormat = 'tutorial' | 'review' | 'routine' | 'vlog' | 'unboxing';

export type AuditStatus = 'clear' | 'verify' | 'flag';

export type DisagreementPolicy = 'pilot_cap' | 'hold' | 'include_full' | 'exclude';

export type CampaignObjective = 'balanced' | 'views' | 'engagement';

export type RiskTolerance = 'conservative' | 'balanced' | 'growth';

export interface PostRecord {
  postId: string;
  creatorId: string;
  creatorLabel: string;
  postDate: string; // YYYY-MM-DD
  weekIndex: number;
  topic: TopicId;
  format: ContentFormat;
  followersSnapshot: number; // Recorded at snapshot date (leakage caveat disclosed!)
  views: number;
  likes: number;
  comments: number;
  engagements: number;
  isSponsored: boolean;
  durationSec: number;
  commentDiversityRatio: number; // 0-1 proxy for unique non-repetitive comment threads
  estFeeInr: number; // Simulated post rate card
}

export interface CreatorProfile {
  creatorId: string; // e.g. "C-01"
  creatorLabel: string; // e.g. "Creator 01" (anonymized, never real names)
  archetype: string; // e.g. "Skincare Tutorials"
  primaryTopic: TopicId;
  secondaryTopic: TopicId;
  preferredFormat: ContentFormat;
  followersSnapshot: number;
  simulatedFeeInr: number;
  audienceNote: string;
  brandFitTags: string[];
  brandSafetyNote: string;
}

export interface TopicMeta {
  id: TopicId;
  label: string;
  shortLabel: string;
  keywords: string[];
}

export interface TrendForecast {
  topicId: TopicId;
  label: string;
  shortLabel: string;
  currentWeeklyVolume: number;
  forecastGrowthPct: number; // 4-week ahead %
  momentumState: 'rising' | 'steady' | 'cooling';
  accelerationScore: number;
  confidenceLabel: 'High' | 'Moderate' | 'Low';
  historicalWeekly: Array<{ week: number; weekDate: string; index: number }>;
  forecastWeekly: Array<{ week: number; weekDate: string; index: number; low: number; high: number }>;
  note: string;
}

export interface AuditSignal {
  creatorId: string;
  creatorLabel: string;
  archetype: string;
  status: AuditStatus;
  riskScore: number; // 0-100 internal anomaly magnitude
  engViewRatio: number;
  engViewZScore: number;
  spikeKurtosisRatio: number; // max post / median post
  commentDiversity: number;
  burstRatePerWeek: number;
  sponsoredShareRecent: number;
  flags: string[];
  recommendation: string;
  brandSafetyFit: 'high' | 'moderate' | 'review';
}

export interface CreatorPrediction {
  creatorId: string;
  creatorLabel: string;
  archetype: string;
  primaryTopic: TopicId;
  recommendedFormat: ContentFormat;
  followersSnapshot: number;
  simulatedFeeInr: number;
  totalHistoryPosts: number;
  comparableFormatPosts: number;
  usualMedianViews: number;
  usualMedianEngagements: number;
  predictedViewsLow: number;
  predictedViewsPoint: number;
  predictedViewsHigh: number;
  predictedEngLow: number;
  predictedEngPoint: number;
  predictedEngHigh: number;
  liftVsUsualPct: number;
  uncertaintyWidthPct: number;
  certaintyLabel: 'High' | 'Moderate' | 'Low';
  topicMatch: 'core' | 'adjacent' | 'stretch';
  trendGrowthPct: number;
  audit: AuditSignal;
  hasDisagreement: boolean;
  disagreementSummary?: string;
  costPer1kViewsPoint: number;
  expectedEngPer1kInr: number;
  whyLine: string;
  riskLine: string;
}

export interface CampaignIntent {
  rawGoal: string;
  summary: string;
  inferredTopics: TopicId[];
  avoidTopics: string[];
  audienceSummary: string;
  preferredFormats: ContentFormat[];
  budgetInr: number;
  objective: CampaignObjective;
  disagreementPolicy: DisagreementPolicy;
  riskTolerance: RiskTolerance;
  maxPostsPerCreator: number;
  excludedCreatorIds: string[];
  pinnedCreatorIds: string[];
  manualPostCounts?: Record<string, number>;
  clarifyingQuestion?: {
    id: string;
    prompt: string;
    whyItMatters: string;
    options: Array<{
      label: string;
      patch: Partial<CampaignIntent>;
    }>;
  } | null;
}

export interface PlannedCreatorLine {
  creatorId: string;
  creatorLabel: string;
  archetype: string;
  recommendedFormat: ContentFormat;
  topicId: TopicId;
  topicLabel: string;
  postsBooked: number;
  unitFeeInr: number;
  totalSpendInr: number;
  budgetSharePct: number;
  usualMedianViews: number;
  predViewsLow: number;
  predViewsPoint: number;
  predViewsHigh: number;
  predEngLow: number;
  predEngPoint: number;
  predEngHigh: number;
  liftVsUsualPct: number;
  costPer1kViews: number;
  certaintyLabel: 'High' | 'Moderate' | 'Low';
  comparableFormatPosts: number;
  auditStatus: AuditStatus;
  auditFlags: string[];
  hasDisagreement: boolean;
  disagreementNote?: string;
  arbitrationAction?: string;
  rationale: string;
  uncertaintyNote: string;
  roleLabel: string; // e.g., "Anchor reach", "Rising tutorial fit", "Capped pilot"
  shoppableFit: string;
  verificationChecklist?: string[];
}

export interface SkippedCreatorLine {
  creatorId: string;
  creatorLabel: string;
  archetype: string;
  followersSnapshot: number;
  simulatedFeeInr: number;
  predictedViewsPoint: number;
  predictedViewsLow: number;
  predictedViewsHigh: number;
  liftVsUsualPct: number;
  auditStatus: AuditStatus;
  hasDisagreement: boolean;
  skipReason: string;
  unlockHint: string;
}

export interface PlanDisagreement {
  creatorId: string;
  creatorLabel: string;
  trendView: string;
  intelView: string;
  auditorView: string;
  currentResolution: string;
  policyApplied: DisagreementPolicy;
  budgetImpactInr: number;
  verificationChecklist: string[];
  requestMessage: string;
}

export interface RolloutPhase {
  phase: string;
  windowLabel: string;
  focus: string;
  spendInr: number;
  creators: string[];
  postCount: number;
  gateCondition: string;
}

export interface PlanTotals {
  budgetInr: number;
  allocatedInr: number;
  reserveInr: number;
  totalPosts: number;
  creatorCount: number;
  viewsLow: number;
  viewsPoint: number;
  viewsHigh: number;
  engLow: number;
  engPoint: number;
  engHigh: number;
  costPer1kViewsPoint: number;
  costPerEngagementPoint: number;
  weightedLiftPct: number;
  avgCertainty: 'High' | 'Moderate' | 'Low';
}

export interface BaselineComparison {
  strategyLabel: string;
  allocatedInr: number;
  creatorCount: number;
  totalPosts: number;
  predictedViewsPoint: number;
  predictedEngPoint: number;
  costPer1kViews: number;
  creatorsUsed: Array<{
    creatorId: string;
    creatorLabel: string;
    posts: number;
    spendInr: number;
    followers: number;
  }>;
}

export interface CampaignPlan {
  planId: string;
  planSignature?: string;
  generatedAt: string;
  cutoffDate: string;
  dataSourceLabel: string;
  isCustomDataset: boolean;
  intent: CampaignIntent;
  totals: PlanTotals;
  selected: PlannedCreatorLine[];
  skipped: SkippedCreatorLine[];
  disagreements: PlanDisagreement[];
  tradeoffsGivenUp: string[];
  falsificationChecks: string[];
  vsMostFollowed: {
    plan: BaselineComparison;
    mostFollowed: BaselineComparison;
    viewsDeltaPct: number;
    engDeltaPct: number;
    cpmSavingsPct: number;
  };
  agentDigest: {
    trendScoutSummary: string;
    influencerIntelSummary: string;
    campaignAuditorSummary: string;
  };
  rolloutPhases: RolloutPhase[];
  diffFromPrevious?: string[];
  planDelta?: {
    summaryHeadline: string;
    strategyReason: string;
    reserveDeltaInr: number;
    floorDeltaViews: number;
    upsideDeltaViews: number;
    certaintyChange?: string;
    creatorShifts: Array<{
      creatorId: string;
      creatorLabel: string;
      prevPosts: number;
      nextPosts: number;
      spendDeltaInr: number;
      note: string;
    }>;
  };
}

export interface ValidationMetrics {
  cutoffDate: string;
  trainEndDate: string;
  calEndDate: string;
  totalPosts: number;
  trainPosts: number;
  calibrationPosts: number;
  testPosts: number;
  datasetLabel: string;
  isCustomDataset: boolean;
  leakageCaveats: string[];
  modelComparison: Array<{
    name: string;
    kind: 'trained' | 'baseline_recent' | 'baseline_heuristic' | 'baseline_llm';
    maeViews: number;
    rmseViews: number;
    medianApePct: number;
    rSquared: number;
    notes: string;
  }>;
  calibration: {
    targetCoveragePct: number;
    empiricalCoveragePct: number;
    belowLowPct: number;
    aboveHighPct: number;
    avgRelativeWidthPct: number;
    byFormat: Array<{
      format: ContentFormat;
      count: number;
      coveragePct: number;
      maeViews: number;
      statusNote: string;
    }>;
    bySampleTier: Array<{
      tier: string;
      count: number;
      coveragePct: number;
      avgWidthPct: number;
    }>;
  };
  scatterSample: Array<{
    postId: string;
    creatorId: string;
    creatorLabel: string;
    format: ContentFormat;
    topic: TopicId;
    postDate: string;
    actualViews: number;
    predictedLow: number;
    predictedPoint: number;
    predictedHigh: number;
    recentAvgViews: number;
    covered: boolean;
    errorPct: number;
    followersSnapshot: number;
    usualMedianViews: number;
    isSponsored: boolean;
    durationSec: number;
    trendGrowthPct: number;
  }>;
  backtest: {
    budgetInr: number;
    spendItRight: {
      allocatedInr: number;
      posts: number;
      creators: string[];
      realizedViews: number;
      realizedEngagements: number;
      costPer1kViews: number;
    };
    mostFollowed: {
      allocatedInr: number;
      posts: number;
      creators: string[];
      realizedViews: number;
      realizedEngagements: number;
      costPer1kViews: number;
    };
    viewsGainPct: number;
    engGainPct: number;
    cpmReductionPct: number;
    honestNote: string;
  };
  failureModes: Array<{
    title: string;
    metric: string;
    explanation: string;
  }>;
  worstMisses: Array<{
    postId: string;
    creatorLabel: string;
    postDate: string;
    format: ContentFormat;
    topic: TopicId;
    predictedLow: number;
    predictedPoint: number;
    predictedHigh: number;
    actualViews: number;
    errorPct: number;
    direction: 'under_predicted' | 'over_predicted';
    reasonHint: string;
  }>;
  modelWeights: Array<{
    feature: string;
    weight: number;
    interpretation: string;
  }>;
  llmBenchmarkResult?: {
    sampleSize: number;
    llmMaeViews: number;
    trainedMaeViews: number;
    recentAvgMaeViews: number;
    testedAt: string;
    summary: string;
  } | null;
}

export interface MarketBenchmarkTier {
  tierKey: 'nano' | 'micro' | 'mid' | 'macro' | 'mega';
  tierLabel: string;
  followersRange: string;
  medianEngRatePct: number;
  topQuartileEngRatePct: number;
  reelRateInr: number;
  staticPostRateInr: number;
  storyRateInr: number;
  ytIntegrationRateInr: number | null;
  fakeFollowerPrevalencePct: number;
}

export interface MarketBenchmarkSnapshot {
  sourceName: string;
  attribution: string;
  license: string;
  sourceUrl: string;
  hfRepoId: string;
  generatedAt: string;
  totalIndexedCreators: number;
  byPlatform: {
    youtube: number;
    tiktok: number;
    instagram: number;
  };
  tiers: MarketBenchmarkTier[];
  nicheGrowthQoq: Array<{ niche: string; sharePct: number; growthQoqPct: number }>;
  regionalLanguageGrowthQoq: Array<{ language: string; growthQoqPct: number }>;
  topCities: Array<{ city: string; sharePct: number }>;
  mirrorAudit: {
    csvRowCount: number;
    youtubeRows: number;
    tiktokRows: number;
    instagramRows: number;
    minFollowers: number;
    maxFollowers: number;
    explicitIndiaRows: number;
    unspecifiedLocationRows: number;
    engRateCappedAt50Rows: number;
    nonzeroFakePctRows: number;
    hasPostDates: boolean;
    indiaSubsetMedianFollowersM: number;
    indiaSubsetMedianEngPct: number;
    indiaSubsetCappedRows: number;
    summaryNote: string;
  };
}

export interface CsvUploadSummary {
  fileNames: string[];
  mode: 'replace' | 'merge';
  rowsAccepted: number;
  rowsSkipped: number;
  rowsDeduplicated: number;
  detectedColumns: Record<string, string>;
  anonymizedCreatorCount: number;
  dateRange: { start: string; end: string };
}

export interface CreatorHistoryPoint {
  postId: string;
  postDate: string;
  weekIndex: number;
  topic: TopicId;
  format: ContentFormat;
  views: number;
  likes: number;
  comments: number;
  engRatePct: number;
  isSponsored: boolean;
  durationSec: number;
  commentDiversityRatio: number;
  isOutlierSpike: boolean;
}

export interface CreatorHistoryResponse {
  creatorId: string;
  creatorLabel: string;
  archetype: string;
  primaryTopic: TopicId;
  topicLabel: string;
  recommendedFormat: ContentFormat;
  followersSnapshot: number;
  simulatedFeeInr: number;
  usualMedianViews: number;
  comparableFormatPosts: number;
  predictedViewsLow: number;
  predictedViewsPoint: number;
  predictedViewsHigh: number;
  liftVsUsualPct: number;
  certaintyLabel: 'High' | 'Moderate' | 'Low';
  auditStatus: AuditStatus;
  auditFlags: string[];
  cutoffDate: string;
  posts: CreatorHistoryPoint[];
}

export interface FrontierPoint {
  key: 'conservative' | 'balanced' | 'growth' | 'most_followed';
  label: string;
  allocatedInr: number;
  reserveInr: number;
  creatorCount: number;
  totalPosts: number;
  viewsLow: number;
  viewsPoint: number;
  viewsHigh: number;
  engPoint: number;
  costPer1kViews: number;
  avgCertainty?: 'High' | 'Moderate' | 'Low';
  verifiedFlagCount?: number;
}

export interface EngineSnapshot {
  datasetLabel: string;
  isCustomDataset: boolean;
  aiConfigured?: boolean;
  youtubeConfigured?: boolean;
  cutoffDate: string;
  trainEndDate: string;
  calEndDate: string;
  creatorCount: number;
  postCount: number;
  trends: TrendForecast[];
  audits: AuditSignal[];
  validation: ValidationMetrics;
  topics: TopicMeta[];
  predictions: CreatorPrediction[];
  marketBenchmark: MarketBenchmarkSnapshot;
  lastUploadSummary?: CsvUploadSummary | null;
}

export interface CopilotTurn {
  id: string;
  role: 'manager' | 'copilot';
  text: string;
  timestamp: string;
  changes?: string[];
  referencedCreatorIds?: string[];
}
