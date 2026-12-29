import type { ContentFormat, CreatorProfile, PostRecord, TopicId, TopicMeta } from '../../shared/types.js';

export const TOPICS: TopicMeta[] = [
  {
    id: 'skincare_uv',
    label: 'UV & Summer Skincare',
    shortLabel: 'UV Skincare',
    keywords: ['sunscreen', 'spf', 'skincare', 'skin', 'uv', 'tan', 'moisturizer', 'serum', 'glow', 'derma', 'face', 'acne', 'humidity', 'sweat'],
  },
  {
    id: 'campus_life',
    label: 'College & Hostel Life',
    shortLabel: 'Campus Life',
    keywords: ['college', 'student', 'students', 'campus', 'hostel', 'dorm', 'freshers', 'exam', 'uni', 'university', 'gen z', 'youth', 'pocket'],
  },
  {
    id: 'hydration_bev',
    label: 'Zero-Sugar & Clean Drinks',
    shortLabel: 'Clean Drinks',
    keywords: ['drink', 'beverage', 'coffee', 'cold brew', 'soda', 'sugar', 'hydration', 'electrolyte', 'tea', 'matcha', 'energy', 'bottle', 'refresh'],
  },
  {
    id: 'minimal_fashion',
    label: 'Minimalist Everyday Wear',
    shortLabel: 'Everyday Wear',
    keywords: ['sneaker', 'sneakers', 'shoe', 'shoes', 'fashion', 'apparel', 'outfit', 'style', 'minimal', 'streetwear', 'wardrobe', 'denim', 'linen', 'basics'],
  },
  {
    id: 'budget_tech',
    label: 'Student Tech & Audio',
    shortLabel: 'Budget Tech',
    keywords: ['tech', 'earbuds', 'headphones', 'audio', 'laptop', 'gadget', 'phone', 'app', 'charger', 'keyboard', 'productivity', 'desk'],
  },
  {
    id: 'fitness_recovery',
    label: 'Fitness & Recovery',
    shortLabel: 'Fitness',
    keywords: ['gym', 'workout', 'fitness', 'protein', 'run', 'running', 'recovery', 'sport', 'training', 'health', 'wellness'],
  },
  {
    id: 'study_desk',
    label: 'Study & Desk Setups',
    shortLabel: 'Study Setups',
    keywords: ['study', 'notes', 'stationery', 'desk', 'journal', 'planner', 'book', 'reading', 'routine'],
  },
  {
    id: 'home_fragrance',
    label: 'Home Fragrance & Decor',
    shortLabel: 'Home & Scent',
    keywords: ['candle', 'fragrance', 'perfume', 'scent', 'home', 'room', 'decor', 'lamp', 'diffuser', 'aesthetic'],
  },
];

// Deterministic PRNG (Mulberry32) so every run and evaluation is 100% reproducible
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalSample(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-7);
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// 24 anonymized public-schema creator archetypes (NO real creator names)
export const BENCHMARK_CREATORS: CreatorProfile[] = [
  // High-follower vanity anchors (declining attention vs follower base)
  { creatorId: 'C-01', creatorLabel: 'Creator 01', archetype: 'Macro Lifestyle & Beauty', primaryTopic: 'skincare_uv', secondaryTopic: 'minimal_fashion', preferredFormat: 'vlog', followersSnapshot: 920000, simulatedFeeInr: 340000, audienceNote: 'Broad metro audience, heavy ad load', brandFitTags: ['high-reach', 'metro'], brandSafetyNote: 'Clean history; high sponsored frequency' },
  { creatorId: 'C-02', creatorLabel: 'Creator 02', archetype: 'Mega Fashion & Campus', primaryTopic: 'minimal_fashion', secondaryTopic: 'campus_life', preferredFormat: 'vlog', followersSnapshot: 760000, simulatedFeeInr: 295000, audienceNote: 'Older legacy follower base', brandFitTags: ['high-reach', 'lifestyle'], brandSafetyNote: 'Clean history; declining view-to-follower ratio' },
  { creatorId: 'C-03', creatorLabel: 'Creator 03', archetype: 'Macro Fitness & Nutrition', primaryTopic: 'fitness_recovery', secondaryTopic: 'hydration_bev', preferredFormat: 'routine', followersSnapshot: 640000, simulatedFeeInr: 245000, audienceNote: 'Urban fitness enthusiasts', brandFitTags: ['fitness', 'high-reach'], brandSafetyNote: 'Clean history; slowing niche growth' },

  // Strong rising mid-tier & micro creators (hidden gems that ML catches!)
  { creatorId: 'C-04', creatorLabel: 'Creator 04', archetype: 'Skincare Formulation Tutorials', primaryTopic: 'skincare_uv', secondaryTopic: 'campus_life', preferredFormat: 'tutorial', followersSnapshot: 118000, simulatedFeeInr: 85000, audienceNote: 'College-age skincare learners, high save intent', brandFitTags: ['educational', 'gen-z', 'skincare'], brandSafetyNote: 'Clear; consistent organic discussion' },
  { creatorId: 'C-05', creatorLabel: 'Creator 05', archetype: 'Viral UV Routine Reels', primaryTopic: 'skincare_uv', secondaryTopic: 'campus_life', preferredFormat: 'tutorial', followersSnapshot: 185000, simulatedFeeInr: 120000, audienceNote: 'Fast-growing summer skincare audience', brandFitTags: ['trending', 'gen-z', 'skincare'], brandSafetyNote: 'Verify engagement burst spikes before full booking' }, // DISAGREEMENT #1
  { creatorId: 'C-06', creatorLabel: 'Creator 06', archetype: 'Hostel Morning Routines', primaryTopic: 'campus_life', secondaryTopic: 'skincare_uv', preferredFormat: 'routine', followersSnapshot: 94000, simulatedFeeInr: 70000, audienceNote: 'Tier-1 & Tier-2 campus students', brandFitTags: ['student', 'authentic', 'daily-use'], brandSafetyNote: 'Clear; balanced comment diversity' },
  { creatorId: 'C-07', creatorLabel: 'Creator 07', archetype: 'Dermatology Explainer Shorts', primaryTopic: 'skincare_uv', secondaryTopic: 'hydration_bev', preferredFormat: 'review', followersSnapshot: 142000, simulatedFeeInr: 110000, audienceNote: 'Trust-seeking ingredient readers', brandFitTags: ['trust', 'ingredient-led'], brandSafetyNote: 'Clear; low ad saturation' },
  { creatorId: 'C-08', creatorLabel: 'Creator 08', archetype: 'Clean Beverage & Coffee Lab', primaryTopic: 'hydration_bev', secondaryTopic: 'campus_life', preferredFormat: 'tutorial', followersSnapshot: 86000, simulatedFeeInr: 65000, audienceNote: 'Young professionals & students', brandFitTags: ['beverage', 'recipe'], brandSafetyNote: 'Clear; strong organic shares' },
  { creatorId: 'C-09', creatorLabel: 'Creator 09', archetype: 'Everyday Sneaker Reviews', primaryTopic: 'minimal_fashion', secondaryTopic: 'campus_life', preferredFormat: 'review', followersSnapshot: 164000, simulatedFeeInr: 115000, audienceNote: 'Style-conscious buyers, 18–26', brandFitTags: ['fashion', 'review'], brandSafetyNote: 'Clear; steady retention' },
  { creatorId: 'C-10', creatorLabel: 'Creator 10', archetype: 'Budget Student Tech Picks', primaryTopic: 'budget_tech', secondaryTopic: 'study_desk', preferredFormat: 'review', followersSnapshot: 210000, simulatedFeeInr: 135000, audienceNote: 'Hostel & campus gadget shoppers', brandFitTags: ['tech', 'value'], brandSafetyNote: 'Clear; reliable tutorial baseline' },
  { creatorId: 'C-11', creatorLabel: 'Creator 11', archetype: 'Campus Street Interviews', primaryTopic: 'campus_life', secondaryTopic: 'hydration_bev', preferredFormat: 'vlog', followersSnapshot: 245000, simulatedFeeInr: 140000, audienceNote: 'High share volume on short clips', brandFitTags: ['viral', 'campus'], brandSafetyNote: 'Verify abrupt view jump & repetitive comment pattern' }, // DISAGREEMENT #2
  { creatorId: 'C-12', creatorLabel: 'Creator 12', archetype: 'Minimalist Capsule Wardrobe', primaryTopic: 'minimal_fashion', secondaryTopic: 'home_fragrance', preferredFormat: 'tutorial', followersSnapshot: 128000, simulatedFeeInr: 95000, audienceNote: 'Design-minded urban audience', brandFitTags: ['minimal', 'visual'], brandSafetyNote: 'Clear; low ad load' },
  { creatorId: 'C-13', creatorLabel: 'Creator 13', archetype: 'Affordable Sunscreen Swatches', primaryTopic: 'skincare_uv', secondaryTopic: 'minimal_fashion', preferredFormat: 'review', followersSnapshot: 68000, simulatedFeeInr: 55000, audienceNote: 'High conversion intent on budget picks', brandFitTags: ['budget', 'skincare', 'swatches'], brandSafetyNote: 'Clear; strong repeat commenters' },
  { creatorId: 'C-14', creatorLabel: 'Creator 14', archetype: 'Zero-Sugar Taste Tests', primaryTopic: 'hydration_bev', secondaryTopic: 'fitness_recovery', preferredFormat: 'unboxing', followersSnapshot: 112000, simulatedFeeInr: 82000, audienceNote: 'Active snack & drink explorers', brandFitTags: ['beverage', 'taste-test'], brandSafetyNote: 'Clear; consistent posting rhythm' },
  { creatorId: 'C-15', creatorLabel: 'Creator 15', archetype: 'Outdoor Run & Sweat-Proof Gear', primaryTopic: 'fitness_recovery', secondaryTopic: 'skincare_uv', preferredFormat: 'routine', followersSnapshot: 132000, simulatedFeeInr: 92000, audienceNote: 'Morning runners & cyclists', brandFitTags: ['outdoor', 'sweat-proof'], brandSafetyNote: 'Clear; high authentic comment length' },
  { creatorId: 'C-16', creatorLabel: 'Creator 16', archetype: 'Dorm Desk & Study Essentials', primaryTopic: 'study_desk', secondaryTopic: 'budget_tech', preferredFormat: 'unboxing', followersSnapshot: 158000, simulatedFeeInr: 98000, audienceNote: 'Exam-prep students, cooling trend', brandFitTags: ['study', 'student'], brandSafetyNote: 'Clear; declining topic tailwind' },
  { creatorId: 'C-17', creatorLabel: 'Creator 17', archetype: 'Home Scent & Ambient Living', primaryTopic: 'home_fragrance', secondaryTopic: 'minimal_fashion', preferredFormat: 'vlog', followersSnapshot: 146000, simulatedFeeInr: 105000, audienceNote: 'First-apartment 23–30 audience', brandFitTags: ['home', 'aesthetic'], brandSafetyNote: 'Clear; steady baseline' },
  { creatorId: 'C-18', creatorLabel: 'Creator 18', archetype: 'Quick Skincare Layering Demos', primaryTopic: 'skincare_uv', secondaryTopic: 'study_desk', preferredFormat: 'tutorial', followersSnapshot: 79000, simulatedFeeInr: 60000, audienceNote: 'Fast-rising humid-weather skincare niche', brandFitTags: ['skincare', 'tutorial', 'budget'], brandSafetyNote: 'Clear; steady acceleration' },
  // Low-sample emerging creator (honest wide 80% prediction interval!)
  { creatorId: 'C-19', creatorLabel: 'Creator 19', archetype: 'Emerging SPF Wear-Tests', primaryTopic: 'skincare_uv', secondaryTopic: 'campus_life', preferredFormat: 'tutorial', followersSnapshot: 48000, simulatedFeeInr: 42000, audienceNote: 'Newer account, strong early tutorials but limited post count', brandFitTags: ['emerging', 'skincare', 'gen-z'], brandSafetyNote: 'Clear; fewer comparable tutorials increases uncertainty' },
  // Heavily flagged outlier creator (suspicious signals to check)
  { creatorId: 'C-20', creatorLabel: 'Creator 20', archetype: 'Flash Giveaway & Beauty Deals', primaryTopic: 'skincare_uv', secondaryTopic: 'budget_tech', preferredFormat: 'unboxing', followersSnapshot: 310000, simulatedFeeInr: 110000, audienceNote: 'Heavy giveaway cadence', brandFitTags: ['deals', 'promo'], brandSafetyNote: 'Multiple anomaly flags — engagement spike and low comment variety warrant check' },
  { creatorId: 'C-21', creatorLabel: 'Creator 21', archetype: 'Audio & Wireless Unboxing', primaryTopic: 'budget_tech', secondaryTopic: 'minimal_fashion', preferredFormat: 'unboxing', followersSnapshot: 175000, simulatedFeeInr: 125000, audienceNote: 'Tech buyers comparing specs', brandFitTags: ['tech', 'audio'], brandSafetyNote: 'Clear; predictable review performance' },
  { creatorId: 'C-22', creatorLabel: 'Creator 22', archetype: 'Cold Brew & Cafes on Campus', primaryTopic: 'hydration_bev', secondaryTopic: 'campus_life', preferredFormat: 'routine', followersSnapshot: 104000, simulatedFeeInr: 74000, audienceNote: 'Student cafe & beverage community', brandFitTags: ['coffee', 'campus'], brandSafetyNote: 'Clear; organic community engagement' },
  { creatorId: 'C-23', creatorLabel: 'Creator 23', archetype: 'Clean Linen & Summer Outfits', primaryTopic: 'minimal_fashion', secondaryTopic: 'skincare_uv', preferredFormat: 'routine', followersSnapshot: 192000, simulatedFeeInr: 132000, audienceNote: 'Metro college & early career', brandFitTags: ['summer', 'fashion'], brandSafetyNote: 'Clear; solid format consistency' },
  { creatorId: 'C-24', creatorLabel: 'Creator 24', archetype: 'Gym Hydration & Pre-Workout', primaryTopic: 'fitness_recovery', secondaryTopic: 'hydration_bev', preferredFormat: 'review', followersSnapshot: 92000, simulatedFeeInr: 68000, audienceNote: 'Strength & conditioning beginners', brandFitTags: ['fitness', 'beverage'], brandSafetyNote: 'Clear; reliable review lift' },
];

// Weekly base topic trajectory over 26 weeks (0..25)
// Weeks 0..15 = Train | Weeks 16..19 = Calibration | Weeks 20..25 = Strictly Held-out Test
export const START_DATE = new Date('2025-10-06T00:00:00Z');
export const TRAIN_END_WEEK = 15; // 2026-01-19
export const CAL_END_WEEK = 19; // 2026-02-16
export const TOTAL_WEEKS = 26;

export function weekToDateString(weekIdx: number): string {
  const d = new Date(START_DATE.getTime() + weekIdx * 7 * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export const CUTOFF_DATE = weekToDateString(CAL_END_WEEK); // "2026-02-16" treated as planning "today"
export const TRAIN_END_DATE = weekToDateString(TRAIN_END_WEEK);

function topicTrajectory(topic: TopicId, week: number): number {
  const t = week / (TOTAL_WEEKS - 1);
  switch (topic) {
    case 'skincare_uv':
      return 1.0 + 0.68 * Math.pow(t, 1.35); // steep seasonal spring/summer ramp
    case 'campus_life':
      return 1.0 + 0.36 * t + 0.08 * Math.sin(week * 0.6);
    case 'hydration_bev':
      return 1.0 + 0.44 * Math.pow(t, 1.2);
    case 'minimal_fashion':
      return 1.0 + 0.09 * t + 0.05 * Math.cos(week * 0.5);
    case 'budget_tech':
      return 1.0 + 0.16 * t;
    case 'fitness_recovery':
      return 1.12 - 0.18 * t;
    case 'study_desk':
      return 1.18 - 0.30 * t;
    case 'home_fragrance':
      return 1.08 - 0.24 * t;
  }
}

export function generateBenchmarkDataset(): {
  creators: CreatorProfile[];
  posts: PostRecord[];
  datasetLabel: string;
} {
  const rng = createRng(20270109);
  const posts: PostRecord[] = [];
  const formats: ContentFormat[] = ['tutorial', 'review', 'routine', 'vlog', 'unboxing'];

  let postCounter = 1;

  for (const creator of BENCHMARK_CREATORS) {
    // Low-sample emerging creator gets fewer posts so uncertainty is authentically wider
    const isSparse = creator.creatorId === 'C-19';
    const isVanityDecliner = creator.creatorId === 'C-01' || creator.creatorId === 'C-02' || creator.creatorId === 'C-03';
    const isAuditDisagreement1 = creator.creatorId === 'C-05';
    const isAuditDisagreement2 = creator.creatorId === 'C-11';
    const isHeavilyFlagged = creator.creatorId === 'C-20';

    // Realistic organic reach baseline (deliberately decoupled from raw follower count!)
    let baseViews: number;
    if (creator.creatorId === 'C-01') baseViews = 158000;
    else if (creator.creatorId === 'C-02') baseViews = 134000;
    else if (creator.creatorId === 'C-03') baseViews = 118000;
    else if (creator.creatorId === 'C-04') baseViews = 52000;
    else if (creator.creatorId === 'C-05') baseViews = 64000;
    else if (creator.creatorId === 'C-06') baseViews = 41000;
    else if (creator.creatorId === 'C-07') baseViews = 54000;
    else if (creator.creatorId === 'C-08') baseViews = 38000;
    else if (creator.creatorId === 'C-09') baseViews = 49000;
    else if (creator.creatorId === 'C-10') baseViews = 62000;
    else if (creator.creatorId === 'C-11') baseViews = 68000;
    else if (creator.creatorId === 'C-12') baseViews = 43000;
    else if (creator.creatorId === 'C-13') baseViews = 34000;
    else if (creator.creatorId === 'C-14') baseViews = 40000;
    else if (creator.creatorId === 'C-15') baseViews = 44000;
    else if (creator.creatorId === 'C-16') baseViews = 47000;
    else if (creator.creatorId === 'C-17') baseViews = 36000;
    else if (creator.creatorId === 'C-18') baseViews = 39000;
    else if (creator.creatorId === 'C-19') baseViews = 27000;
    else if (creator.creatorId === 'C-20') baseViews = 51000;
    else if (creator.creatorId === 'C-21') baseViews = 48000;
    else if (creator.creatorId === 'C-22') baseViews = 38000;
    else if (creator.creatorId === 'C-23') baseViews = 52000;
    else baseViews = 35000;

    // Weekly schedule with varied cadence
    for (let w = 0; w < TOTAL_WEEKS; w++) {
      // Sparse creator only starts posting frequently around week 11
      if (isSparse && w < 10 && rng() < 0.72) continue;
      const postsThisWeek =
        isSparse
          ? rng() < 0.65 ? 1 : 0
          : isHeavilyFlagged && (w === 12 || w === 17)
            ? 4 // suspicious posting burst
            : rng() < 0.36
              ? 2
              : 1;

      for (let p = 0; p < postsThisWeek; p++) {
        const dayOffset = Math.min(6, Math.floor(rng() * 6));
        const postDateObj = new Date(START_DATE.getTime() + (w * 7 + dayOffset) * 24 * 60 * 60 * 1000);
        const postDate = postDateObj.toISOString().slice(0, 10);

        const isCoreTopic = rng() < 0.78;
        const topic: TopicId = isCoreTopic ? creator.primaryTopic : creator.secondaryTopic;

        // Format selection biased toward preferred format
        const format: ContentFormat =
          rng() < 0.56
            ? creator.preferredFormat
            : formats[Math.floor(rng() * formats.length)];

        // High ad saturation for vanity & flagged creators
        const sponsoredProb =
          creator.creatorId === 'C-01' ? 0.52 :
          creator.creatorId === 'C-02' ? 0.44 :
          isHeavilyFlagged ? 0.62 : 0.14;
        const isSponsored = rng() < sponsoredProb;

        // Signal components learned by our Ridge Regression model:
        const topicMult = topicTrajectory(topic, w);
        const formatMult =
          format === 'tutorial' ? 1.24 :
          format === 'review' ? 1.15 :
          format === 'routine' ? 1.06 :
          format === 'unboxing' ? 0.94 : 0.86;
        const sponsoredMult = isSponsored ? 0.79 : 1.0;
        const coreMult = isCoreTopic ? 1.08 : 0.90;
        const creatorDrift = isVanityDecliner
          ? 1.14 - 0.36 * (w / (TOTAL_WEEKS - 1)) // decaying audience attention
          : creator.creatorId === 'C-04' || creator.creatorId === 'C-13' || creator.creatorId === 'C-18' || creator.creatorId === 'C-19'
            ? 0.92 + 0.38 * (w / (TOTAL_WEEKS - 1)) // genuinely rising attention
            : creator.creatorId === 'C-05'
              ? 0.95 + 0.40 * (w / (TOTAL_WEEKS - 1))
              : 1.0 + 0.08 * Math.sin(w * 0.4 + parseInt(creator.creatorId.slice(2), 10));

        const durationSec =
          format === 'tutorial' ? 38 + Math.floor(rng() * 32) :
          format === 'vlog' ? 68 + Math.floor(rng() * 55) :
          30 + Math.floor(rng() * 38);
        const shortReelMult = durationSec <= 52 ? 1.09 : 0.94;

        // Realistic heteroskedastic noise (larger for sparse & viral-prone creators)
        const noiseStd = isSparse ? 0.33 : isAuditDisagreement1 || isAuditDisagreement2 ? 0.27 : 0.18;
        let noise = normalSample(rng) * noiseStd;

        // Rare genuine viral outlier (~2.5% of posts) so our honest error analysis reflects reality!
        if (rng() < 0.026 && !isVanityDecliner) {
          noise += 0.95 + rng() * 0.55;
        }

        // Synthetic anomaly spike for disagreement & flagged creators (pre-cutoff so auditor catches them)
        const isUnusualSpike =
          (isAuditDisagreement1 && (w === 14 || w === 18)) ||
          (isAuditDisagreement2 && (w === 13 || w === 17)) ||
          (isHeavilyFlagged && (w === 10 || w === 15 || w === 18));

        const spikeMult = isUnusualSpike ? (isHeavilyFlagged ? 3.8 : 2.9) : 1.0;

        const views = Math.max(
          4200,
          Math.round(baseViews * topicMult * formatMult * sponsoredMult * coreMult * creatorDrift * shortReelMult * Math.exp(noise) * spikeMult)
        );

        // Engagement rate dynamics
        let baseEngRate =
          format === 'tutorial' ? 0.068 :
          format === 'review' ? 0.056 :
          format === 'routine' ? 0.052 : 0.041;
        if (isVanityDecliner) baseEngRate *= 0.62;
        if (isSponsored) baseEngRate *= 0.78;
        if (isAuditDisagreement1) baseEngRate *= isUnusualSpike ? 2.65 : 1.55; // unusually elevated eng/view
        if (isAuditDisagreement2) baseEngRate *= isUnusualSpike ? 2.45 : 1.48;
        if (isHeavilyFlagged) baseEngRate *= isUnusualSpike ? 3.1 : 1.85;

        const engRate = Math.max(0.014, Math.min(0.32, baseEngRate * (0.85 + rng() * 0.30)));
        const engagements = Math.round(views * engRate);
        const likes = Math.round(engagements * (0.84 + rng() * 0.08));
        const comments = Math.max(8, engagements - likes);

        // Comment diversity (proxy for non-repetitive organic discussions)
        const commentDiversityRatio = isHeavilyFlagged
          ? Number((0.28 + rng() * 0.16).toFixed(2))
          : isAuditDisagreement1
            ? Number((0.46 + rng() * 0.14).toFixed(2))
            : isAuditDisagreement2
              ? Number((0.41 + rng() * 0.15).toFixed(2))
              : Number((0.76 + rng() * 0.18).toFixed(2));

        posts.push({
          postId: `P-${String(postCounter++).padStart(4, '0')}`,
          creatorId: creator.creatorId,
          creatorLabel: creator.creatorLabel,
          postDate,
          weekIndex: w,
          topic,
          format,
          followersSnapshot: creator.followersSnapshot,
          views,
          likes,
          comments,
          engagements,
          isSponsored,
          durationSec,
          commentDiversityRatio,
          estFeeInr: creator.simulatedFeeInr,
        });
      }
    }
  }

  posts.sort((a, b) => a.postDate.localeCompare(b.postDate));

  return {
    creators: BENCHMARK_CREATORS,
    posts,
    datasetLabel: 'Anonymized public-schema benchmark (24 creators, 6-month post history, simulated INR rates)',
  };
}
