import type { MarketBenchmarkSnapshot } from '../../shared/types.js';

/**
 * Verified public aggregate market benchmarks & mirror-file quality audit
 * from Hugging Face dataset: Shikha180224/dexfluence-indian-creator-index
 * License: CC-BY-4.0
 * Attribution: Dexfluence (dexfluence.com), Indian Creator Index 2026
 * Snapshot generated_at: 2026-06-05T07:56:44.623Z
 *
 * Privacy compliance: Zero creator handles, usernames, or real names are stored
 * anywhere in this file. Only aggregate market stats and anonymized mirror counts
 * are kept. Because creators.csv is a snapshot-only mega-creator mirror with no
 * post dates, it is strictly used as a market reference benchmark and NOT mixed
 * into post-level temporal training splits.
 */
export const DEXFLUENCE_MARKET_BENCHMARK: MarketBenchmarkSnapshot = {
  sourceName: 'Dexfluence Indian Creator Index (2026)',
  attribution: 'Dexfluence (dexfluence.com), Indian Creator Index 2026',
  license: 'CC-BY-4.0',
  sourceUrl: 'https://huggingface.co/datasets/Shikha180224/dexfluence-indian-creator-index',
  hfRepoId: 'Shikha180224/dexfluence-indian-creator-index',
  generatedAt: '2026-06-05',
  totalIndexedCreators: 142273,
  byPlatform: {
    youtube: 133583,
    tiktok: 7224,
    instagram: 1466,
  },
  tiers: [
    {
      tierKey: 'nano',
      tierLabel: 'Nano',
      followersRange: '<10K',
      medianEngRatePct: 4.9,
      topQuartileEngRatePct: 8.2,
      reelRateInr: 1500,
      staticPostRateInr: 800,
      storyRateInr: 500,
      ytIntegrationRateInr: null,
      fakeFollowerPrevalencePct: 8.2,
    },
    {
      tierKey: 'micro',
      tierLabel: 'Micro',
      followersRange: '10K–100K',
      medianEngRatePct: 2.8,
      topQuartileEngRatePct: 4.5,
      reelRateInr: 12000,
      staticPostRateInr: 8000,
      storyRateInr: 3000,
      ytIntegrationRateInr: 35000,
      fakeFollowerPrevalencePct: 31.4,
    },
    {
      tierKey: 'mid',
      tierLabel: 'Mid',
      followersRange: '100K–500K',
      medianEngRatePct: 1.4,
      topQuartileEngRatePct: 2.3,
      reelRateInr: 65000,
      staticPostRateInr: 40000,
      storyRateInr: 15000,
      ytIntegrationRateInr: 210000,
      fakeFollowerPrevalencePct: 24.1,
    },
    {
      tierKey: 'macro',
      tierLabel: 'Macro',
      followersRange: '500K–1M',
      medianEngRatePct: 0.9,
      topQuartileEngRatePct: 1.6,
      reelRateInr: 240000,
      staticPostRateInr: 160000,
      storyRateInr: 60000,
      ytIntegrationRateInr: 780000,
      fakeFollowerPrevalencePct: 17.6,
    },
    {
      tierKey: 'mega',
      tierLabel: 'Mega',
      followersRange: '1M+',
      medianEngRatePct: 0.4,
      topQuartileEngRatePct: 0.9,
      reelRateInr: 800000,
      staticPostRateInr: 500000,
      storyRateInr: 200000,
      ytIntegrationRateInr: 2500000,
      fakeFollowerPrevalencePct: 11.9,
    },
  ],
  nicheGrowthQoq: [
    { niche: 'Business', sharePct: 1, growthQoqPct: 64 },
    { niche: 'Education', sharePct: 6, growthQoqPct: 41 },
    { niche: 'Finance', sharePct: 7, growthQoqPct: 38 },
    { niche: 'Gaming', sharePct: 2, growthQoqPct: 27 },
    { niche: 'Tech', sharePct: 8, growthQoqPct: 22 },
    { niche: 'Fitness', sharePct: 9, growthQoqPct: 18 },
    { niche: 'Music', sharePct: 5, growthQoqPct: 14 },
    { niche: 'Food', sharePct: 10, growthQoqPct: 12 },
    { niche: 'Travel', sharePct: 4, growthQoqPct: 11 },
    { niche: 'Comedy', sharePct: 6, growthQoqPct: 9 },
    { niche: 'Lifestyle', sharePct: 18, growthQoqPct: 8 },
    { niche: 'Fashion', sharePct: 14, growthQoqPct: 5 },
    { niche: 'Beauty', sharePct: 11, growthQoqPct: 3 },
  ],
  regionalLanguageGrowthQoq: [
    { language: 'Tamil', growthQoqPct: 47 },
    { language: 'Telugu', growthQoqPct: 44 },
    { language: 'Bengali', growthQoqPct: 39 },
    { language: 'Marathi', growthQoqPct: 38 },
    { language: 'Kannada', growthQoqPct: 32 },
    { language: 'Malayalam', growthQoqPct: 29 },
    { language: 'Gujarati', growthQoqPct: 27 },
    { language: 'Punjabi', growthQoqPct: 25 },
  ],
  topCities: [
    { city: 'Mumbai', sharePct: 18.2 },
    { city: 'Delhi NCR', sharePct: 14.7 },
    { city: 'Bangalore', sharePct: 12.3 },
    { city: 'Hyderabad', sharePct: 8.9 },
    { city: 'Chennai', sharePct: 7.4 },
    { city: 'Pune', sharePct: 5.8 },
  ],
  mirrorAudit: {
    csvRowCount: 5000,
    youtubeRows: 4595,
    tiktokRows: 360,
    instagramRows: 45,
    minFollowers: 3460000,
    maxFollowers: 476000000,
    explicitIndiaRows: 58,
    unspecifiedLocationRows: 4862,
    engRateCappedAt50Rows: 2050,
    nonzeroFakePctRows: 0,
    hasPostDates: false,
    indiaSubsetMedianFollowersM: 6.15,
    indiaSubsetMedianEngPct: 19.51,
    indiaSubsetCappedRows: 10,
    summaryNote:
      'Quality audit of creators.csv (5,000-row Hugging Face mirror): snapshot-only with zero post dates, 100% mega-creators (3.46M–476M followers), 4,862 rows missing country codes, 2,050 rows hitting a 50% engagement-rate ceiling, and fake_followers_pct=0 on every row. Used strictly as aggregate market reference—not mixed into post-level model training.',
  },
};
