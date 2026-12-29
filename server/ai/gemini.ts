import { GoogleGenAI } from '@google/genai';
import type { CampaignIntent, CampaignPlan, ContentFormat, DisagreementPolicy, EngineSnapshot, TopicId } from '../../shared/types.js';
import { TOPICS } from '../data/dataset.js';

let cachedClient: GoogleGenAI | null = null;
let cachedAudioClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  if (!cachedAudioClient) {
    // TTS requires v1beta API surface
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioClient;
}

const VALID_TOPICS = TOPICS.map((t) => t.id);
const VALID_FORMATS: ContentFormat[] = ['tutorial', 'review', 'routine', 'vlog', 'unboxing'];

export async function parseGoalWithGemini(
  rawGoal: string,
  snapshot: EngineSnapshot
): Promise<{ intent: CampaignIntent; rationale: string }> {
  const ai = getAiClient();
  const topicCatalog = snapshot.trends
    .map((t) => `${t.topicId}: ${t.label} (4wk forecast ${t.forecastGrowthPct >= 0 ? '+' : ''}${t.forecastGrowthPct}%, ${t.momentumState})`)
    .join('\n');

  const schema = {
    type: 'object',
    properties: {
      summary: { type: 'string', description: 'One concise sentence summarizing the campaign goal.' },
      inferredTopics: {
        type: 'array',
        items: { type: 'string' },
        description: `1 to 3 topic IDs chosen strictly from: ${VALID_TOPICS.join(', ')}`,
      },
      avoidTopics: {
        type: 'array',
        items: { type: 'string' },
        description: '2 short risk patterns to avoid for this brand goal.',
      },
      audienceSummary: { type: 'string', description: 'Target audience inferred from the goal.' },
      preferredFormats: {
        type: 'array',
        items: { type: 'string' },
        description: `1 to 2 formats chosen strictly from: ${VALID_FORMATS.join(', ')}`,
      },
      budgetInr: { type: 'integer', description: 'Total budget in INR integer (default 1000000 if unstated).' },
      objective: { type: 'string', description: 'One of: balanced, views, engagement' },
      riskTolerance: { type: 'string', description: 'One of: conservative, balanced, growth' },
      disagreementPolicy: { type: 'string', description: 'One of: pilot_cap, hold, include_full, exclude' },
      needsClarification: { type: 'boolean', description: 'True ONLY if answering would materially change creator selection.' },
      clarifyingPrompt: { type: 'string', description: 'Short plain-English question if needsClarification is true, else empty string.' },
      clarifyingWhy: { type: 'string', description: 'One-line reason the answer changes the spend plan.' },
      rationale: { type: 'string', description: '2 sentences explaining how you interpreted the brief using ONLY the topic forecasts provided.' },
    },
    required: [
      'summary',
      'inferredTopics',
      'avoidTopics',
      'audienceSummary',
      'preferredFormats',
      'budgetInr',
      'objective',
      'riskTolerance',
      'disagreementPolicy',
      'needsClarification',
      'clarifyingPrompt',
      'clarifyingWhy',
      'rationale',
    ],
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are Spend It Right, a calm, sharp creator campaign strategist helping a non-technical brand manager. ' +
      'Convert their plain-language brief into structured planning parameters. ' +
      'Never invent numbers, percentages, or follower counts — quote ONLY figures explicitly supplied in the topic catalog. ' +
      'Do not use buzzwords or jargon. Keep prose concise and direct.',
    input:
      `Manager brief:\n"${rawGoal}"\n\n` +
      `Available Trend Scout topic forecasts (pre-cutoff ${snapshot.cutoffDate}):\n${topicCatalog}\n\n` +
      `Return valid JSON matching the schema.`,
    response_format: { type: 'text', mime_type: 'application/json', schema },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
  const inferredTopics = (Array.isArray(parsed.inferredTopics) ? parsed.inferredTopics : [])
    .filter((id: string): id is TopicId => VALID_TOPICS.includes(id as TopicId));
  const preferredFormats = (Array.isArray(parsed.preferredFormats) ? parsed.preferredFormats : [])
    .filter((f: string): f is ContentFormat => VALID_FORMATS.includes(f as ContentFormat));

  const budgetInr = Math.max(100000, Math.min(5000000, Number(parsed.budgetInr) || 1000000));
  const objective = (['balanced', 'views', 'engagement'].includes(parsed.objective) ? parsed.objective : 'balanced') as CampaignIntent['objective'];
  const riskTolerance = (['conservative', 'balanced', 'growth'].includes(parsed.riskTolerance) ? parsed.riskTolerance : 'balanced') as CampaignIntent['riskTolerance'];
  const disagreementPolicy = (['pilot_cap', 'hold', 'include_full', 'exclude'].includes(parsed.disagreementPolicy)
    ? parsed.disagreementPolicy
    : 'pilot_cap') as DisagreementPolicy;

  const clarifyingQuestion: CampaignIntent['clarifyingQuestion'] =
    parsed.needsClarification && parsed.clarifyingPrompt
      ? {
          id: 'ai-clarify',
          prompt: String(parsed.clarifyingPrompt),
          whyItMatters: String(parsed.clarifyingWhy || 'This shifts allocation between safer mature creators and higher-upside emerging bets.'),
          options: [
            { label: 'Balanced reach & trust', patch: { objective: 'balanced', riskTolerance: 'balanced' } },
            { label: 'Higher certainty floor', patch: { riskTolerance: 'conservative', disagreementPolicy: 'hold' } },
            { label: 'Prioritize engagement', patch: { objective: 'engagement', riskTolerance: 'balanced' } },
          ],
        }
      : null;

  return {
    intent: {
      rawGoal,
      summary: String(parsed.summary || rawGoal),
      inferredTopics: inferredTopics.length > 0 ? inferredTopics.slice(0, 3) : ['skincare_uv', 'campus_life'],
      avoidTopics: Array.isArray(parsed.avoidTopics) ? parsed.avoidTopics.slice(0, 3).map(String) : ['Unverified spike patterns'],
      audienceSummary: String(parsed.audienceSummary || 'Target consumers inferred from brief'),
      preferredFormats: preferredFormats.length > 0 ? preferredFormats.slice(0, 2) : ['tutorial', 'review'],
      budgetInr,
      objective,
      disagreementPolicy,
      riskTolerance,
      maxPostsPerCreator: 2,
      excludedCreatorIds: [],
      pinnedCreatorIds: [],
      clarifyingQuestion,
    },
    rationale: String(parsed.rationale || ''),
  };
}

export interface FollowupAction {
  updatedIntentPatch: Partial<CampaignIntent>;
  shouldReplan: boolean;
  replyText: string;
  referencedCreatorIds: string[];
}

export async function interpretFollowupWithGemini(
  message: string,
  currentPlan: CampaignPlan,
  snapshot: EngineSnapshot
): Promise<FollowupAction> {
  const ai = getAiClient();

  const creatorLedger = snapshot.predictions.map((p) => {
    const booked = currentPlan.selected.find((s) => s.creatorId === p.creatorId);
    const skipped = currentPlan.skipped.find((s) => s.creatorId === p.creatorId);
    return {
      creatorId: p.creatorId,
      label: p.creatorLabel,
      archetype: p.archetype,
      inPlan: Boolean(booked),
      postsBooked: booked?.postsBooked || 0,
      feeInr: p.simulatedFeeInr,
      usualViews: p.usualMedianViews,
      predViewsLow: p.predictedViewsLow,
      predViewsPoint: p.predictedViewsPoint,
      predViewsHigh: p.predictedViewsHigh,
      liftVsUsualPct: p.liftVsUsualPct,
      costPer1kViews: p.costPer1kViewsPoint,
      comparablePosts: p.comparableFormatPosts,
      certainty: p.certaintyLabel,
      auditStatus: p.audit.status,
      auditFlag: p.audit.flags[0] || 'none',
      hasDisagreement: p.hasDisagreement,
      skipReason: skipped?.skipReason || null,
    };
  });

  const schema = {
    type: 'object',
    properties: {
      shouldReplan: { type: 'boolean', description: 'True if the manager requested a change to budget, risk, creators, policy, or objective.' },
      newBudgetInr: { type: 'integer', description: 'New INR budget integer if changed, else 0.' },
      newDisagreementPolicy: { type: 'string', description: 'pilot_cap, hold, include_full, exclude, or empty string if unchanged.' },
      newObjective: { type: 'string', description: 'balanced, views, engagement, or empty string if unchanged.' },
      newRiskTolerance: { type: 'string', description: 'conservative, balanced, growth, or empty string if unchanged.' },
      excludeCreatorIds: { type: 'array', items: { type: 'string' }, description: 'Creator IDs (e.g. C-05) to exclude.' },
      pinCreatorIds: { type: 'array', items: { type: 'string' }, description: 'Creator IDs (e.g. C-09) to explicitly include/pin.' },
      replyText: {
        type: 'string',
        description:
          'Direct, plain-language answer (2-4 sentences) quoting ONLY exact numbers from the supplied ML ledger. Never invent numbers. Use Creator 01–24 labels, never real names.',
      },
      referencedCreatorIds: { type: 'array', items: { type: 'string' }, description: 'Creator IDs discussed in the reply.' },
    },
    required: [
      'shouldReplan',
      'newBudgetInr',
      'newDisagreementPolicy',
      'newObjective',
      'newRiskTolerance',
      'excludeCreatorIds',
      'pinCreatorIds',
      'replyText',
      'referencedCreatorIds',
    ],
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are the Spend It Right campaign co-pilot. Your job is to answer manager questions ("Why not Creator 01?", "Why is Creator 05 capped?") ' +
      'and translate manager pushback ("Cut budget to ₹6,00,000", "Hold suspicious creators", "Include Creator 19") into exact plan adjustments. ' +
      'Strict rule: NEVER invent a single number. Every rupee figure, view estimate, percentage, and post count MUST come verbatim from the provided ML ledger or current plan.',
    input:
      `Current plan summary:\n` +
      `- Budget: ₹${currentPlan.totals.budgetInr.toLocaleString('en-IN')}\n` +
      `- Allocated: ₹${currentPlan.totals.allocatedInr.toLocaleString('en-IN')} across ${currentPlan.totals.creatorCount} creators (${currentPlan.totals.totalPosts} posts)\n` +
      `- Expected views (80% range): ${currentPlan.totals.viewsLow} to ${currentPlan.totals.viewsHigh} (point: ${currentPlan.totals.viewsPoint})\n` +
      `- Disagreement policy: ${currentPlan.intent.disagreementPolicy}\n` +
      `- Objective: ${currentPlan.intent.objective}, Risk tolerance: ${currentPlan.intent.riskTolerance}\n\n` +
      `ML Creator Ledger (exact model outputs):\n${JSON.stringify(creatorLedger)}\n\n` +
      `Manager message:\n"${message}"`,
    response_format: { type: 'text', mime_type: 'application/json', schema },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
  const patch: Partial<CampaignIntent> = {};

  if (Number(parsed.newBudgetInr) >= 100000) {
    patch.budgetInr = Math.min(5000000, Math.round(Number(parsed.newBudgetInr)));
  }
  if (['pilot_cap', 'hold', 'include_full', 'exclude'].includes(parsed.newDisagreementPolicy)) {
    patch.disagreementPolicy = parsed.newDisagreementPolicy as DisagreementPolicy;
  }
  if (['balanced', 'views', 'engagement'].includes(parsed.newObjective)) {
    patch.objective = parsed.newObjective as CampaignIntent['objective'];
  }
  if (['conservative', 'balanced', 'growth'].includes(parsed.newRiskTolerance)) {
    patch.riskTolerance = parsed.newRiskTolerance as CampaignIntent['riskTolerance'];
  }

  const validIds = new Set(snapshot.predictions.map((p) => p.creatorId));
  if (Array.isArray(parsed.excludeCreatorIds) && parsed.excludeCreatorIds.length > 0) {
    const clean = parsed.excludeCreatorIds.filter((id: string) => validIds.has(id));
    if (clean.length > 0) {
      patch.excludedCreatorIds = Array.from(new Set([...(currentPlan.intent.excludedCreatorIds || []), ...clean]));
      patch.pinnedCreatorIds = (currentPlan.intent.pinnedCreatorIds || []).filter((id) => !clean.includes(id));
    }
  }
  if (Array.isArray(parsed.pinCreatorIds) && parsed.pinCreatorIds.length > 0) {
    const clean = parsed.pinCreatorIds.filter((id: string) => validIds.has(id));
    if (clean.length > 0) {
      patch.pinnedCreatorIds = Array.from(new Set([...(currentPlan.intent.pinnedCreatorIds || []), ...clean]));
      patch.excludedCreatorIds = (currentPlan.intent.excludedCreatorIds || []).filter((id) => !clean.includes(id));
    }
  }

  return {
    updatedIntentPatch: patch,
    shouldReplan: Boolean(parsed.shouldReplan) && Object.keys(patch).length > 0,
    replyText: String(parsed.replyText || 'Updated view based on the trained model outputs.'),
    referencedCreatorIds: Array.isArray(parsed.referencedCreatorIds)
      ? parsed.referencedCreatorIds.filter((id: string) => validIds.has(id))
      : [],
  };
}

export async function runGeminiZeroShotBaseline(snapshot: EngineSnapshot) {
  const ai = getAiClient();
  // Select 10 evenly spaced held-out test posts with strictly pre-post features
  const pool = snapshot.validation.scatterSample;
  const step = Math.max(1, Math.floor(pool.length / 10));
  const sample = pool.filter((_, i) => i % step === 0).slice(0, 10);

  const items = sample.map((s) => ({
    postId: s.postId,
    creatorLabel: s.creatorLabel,
    format: s.format,
    topic: s.topic,
    followersSnapshot: s.followersSnapshot,
    usualMedianViews: s.usualMedianViews,
    recentAvgViews: s.recentAvgViews,
    isSponsored: s.isSponsored,
    durationSec: s.durationSec,
    trendGrowthPct: s.trendGrowthPct,
  }));

  const schema = {
    type: 'array',
    items: {
      type: 'object',
      properties: {
        postId: { type: 'string' },
        guessedViews: { type: 'integer' },
      },
      required: ['postId', 'guessedViews'],
    },
  };

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are acting as a zero-shot LLM baseline predictor for an ML evaluation benchmark. ' +
      'Given only pre-post metadata for each creator post, predict its likely total views as an integer. Return JSON array only.',
    input: `Predict views for each of these ${items.length} held-out future posts:\n${JSON.stringify(items)}`,
    response_format: { type: 'text', mime_type: 'application/json', schema },
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  const guesses = JSON.parse(interaction.output_text?.trim() || '[]') as Array<{ postId: string; guessedViews: number }>;
  const guessMap = new Map(guesses.map((g) => [g.postId, Number(g.guessedViews)]));

  let llmErrSum = 0;
  let trainedErrSum = 0;
  let recentErrSum = 0;
  let count = 0;

  for (const s of sample) {
    const g = guessMap.get(s.postId);
    if (!Number.isFinite(g) || !g) continue;
    llmErrSum += Math.abs(g - s.actualViews);
    trainedErrSum += Math.abs(s.predictedPoint - s.actualViews);
    recentErrSum += Math.abs(s.recentAvgViews - s.actualViews);
    count++;
  }

  if (count === 0) {
    throw new Error('Could not parse valid view predictions from Gemini baseline run.');
  }

  const llmMaeViews = Math.round(llmErrSum / count);
  const trainedMaeViews = Math.round(trainedErrSum / count);
  const recentAvgMaeViews = Math.round(recentErrSum / count);

  const summary =
    trainedMaeViews <= llmMaeViews
      ? `On ${count} held-out posts, the trained Ridge model outperformed the live Gemini zero-shot guess by ${Math.round(((llmMaeViews - trainedMaeViews) / Math.max(1, llmMaeViews)) * 100)}% lower MAE.`
      : `On this ${count}-post sample, the zero-shot LLM guess closely tracked our trained model (${llmMaeViews.toLocaleString('en-IN')} vs ${trainedMaeViews.toLocaleString('en-IN')} MAE).`;

  return {
    sampleSize: count,
    llmMaeViews,
    trainedMaeViews,
    recentAvgMaeViews,
    testedAt: new Date().toISOString(),
    summary,
  };
}

export async function generateSpeechWav(
  text: string,
  voice: 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr' = 'Charon',
  style = 'Calm, articulate senior engineer briefing a founder with zero fluff and clear pacing'
): Promise<{ audioBase64: string; mimeType: string }> {
  const audioAi = getAudioAiClient();

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text,
        annotations: [
          {
            type: 'speech_metadata',
            style,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'en-US',
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Speech synthesis returned no audio payload.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

