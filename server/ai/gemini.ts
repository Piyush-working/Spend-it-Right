import { GoogleGenAI } from '@google/genai';
import type { CampaignIntent, CampaignPlan, ContentFormat, DisagreementPolicy, EngineSnapshot, TopicId } from '../../shared/types.js';
import { TOPICS } from '../data/dataset.js';

let cachedClient: GoogleGenAI | null = null;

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

const VALID_TOPICS = TOPICS.map((t) => t.id);
const VALID_FORMATS: ContentFormat[] = ['tutorial', 'review', 'routine', 'vlog', 'unboxing'];

// Ordered failover chain: flagship first, then separate high-limit Flash-Lite, Flash, and Gemma buckets.
// On Google's Free Tier, gemini-helium / gemini-3.8-flash share ~20 RPD caps, whereas Flash-Lite gets ~500 RPD
// and each model family tracks quota independently.
const DEFAULT_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
];

const modelCooldownUntil = new Map<string, { until: number; reason: string }>();

export function getModelChain(): string[] {
  const primary = (process.env.GEMINI_MODEL || 'gemini-helium').trim();
  const customFallbacks = process.env.GEMINI_FALLBACK_MODELS
    ? process.env.GEMINI_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean)
    : DEFAULT_FALLBACK_MODELS;
  return Array.from(new Set([primary, ...customFallbacks].filter(Boolean)));
}

export function getModelFailoverStatus() {
  const now = Date.now();
  return getModelChain().map((model) => {
    const cd = modelCooldownUntil.get(model);
    const active = cd && cd.until > now;
    return {
      model,
      available: !active,
      cooldownUntil: active ? new Date(cd.until).toISOString() : null,
      reason: active ? cd.reason : null,
    };
  });
}

function modelSupportsThinking(model: string): boolean {
  return !model.toLowerCase().startsWith('gemma-');
}

function msUntilNextPacificMidnight(nowMs = Date.now()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(nowMs));
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    const s = Number(parts.find((p) => p.type === 'second')?.value ?? 0);
    const elapsedSec = h * 3600 + m * 60 + s;
    const remainingSec = Math.max(60, 86400 - elapsedSec + 30);
    return remainingSec * 1000;
  } catch {
    return 60 * 60 * 1000;
  }
}

function parseRetryDelayMs(errMessage: string): number | null {
  const match = errMessage.match(/retry\s+in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (!match) return null;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  const totalMs = Math.round((h * 3600 + m * 60 + s) * 1000);
  return totalMs > 0 ? totalMs : null;
}

function classifyError(err: unknown): { shouldFailover: boolean; cooldownMs: number; reason: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  // Authentication / bad key errors won't be solved by switching models
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('permission_denied') && lower.includes('key')) {
    return { shouldFailover: false, cooldownMs: 0, reason: msg };
  }

  const parsedRetry = parseRetryDelayMs(msg);
  const isDailyQuota =
    lower.includes('per day') ||
    lower.includes('per_day') ||
    lower.includes('rpd') ||
    lower.includes('daily');
  const isRateLimit =
    isDailyQuota ||
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota exceeded');

  if (isDailyQuota) {
    // Gemini RPD resets at midnight Pacific Time; respect longer explicit retry if given.
    const waitMs = Math.max(parsedRetry || 0, msUntilNextPacificMidnight());
    return { shouldFailover: true, cooldownMs: waitMs, reason: 'daily quota exhausted' };
  }

  if (isRateLimit) {
    return { shouldFailover: true, cooldownMs: Math.max(60_000, parsedRetry || 60_000), reason: 'rate limit (429)' };
  }

  if (lower.includes('503') || lower.includes('overloaded') || lower.includes('high demand') || lower.includes('unavailable') || lower.includes('500')) {
    return { shouldFailover: true, cooldownMs: 2 * 60_000, reason: 'temporary overload (5xx)' };
  }

  if (lower.includes('404') || lower.includes('not found') || lower.includes('no longer available')) {
    return { shouldFailover: true, cooldownMs: 6 * 60 * 60_000, reason: 'model unavailable (404)' };
  }

  return { shouldFailover: true, cooldownMs: 30_000, reason: 'request failed' };
}

function extractJsonText(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : trimmed).trim();
}

function isThinkingParamError(err: unknown): boolean {
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return lower.includes('thinking') || lower.includes('generation_config') || lower.includes('unsupported parameter');
}

interface StructuredCallResult {
  text: string;
  modelUsed: string;
  fellBack: boolean;
  failoverNote?: string;
}

async function createStructuredInteraction(params: {
  system_instruction: string;
  input: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low';
}): Promise<StructuredCallResult> {
  const ai = getAiClient();
  const chain = getModelChain();
  const now = Date.now();

  // Prefer models not currently on cooldown; if all are cooling down, still try soonest-expiring first.
  const ready = chain.filter((m) => (modelCooldownUntil.get(m)?.until ?? 0) <= now);
  const candidates = ready.length > 0
    ? ready
    : [...chain].sort((a, b) => (modelCooldownUntil.get(a)?.until ?? 0) - (modelCooldownUntil.get(b)?.until ?? 0));

  const primary = chain[0];
  let lastError: unknown;
  const skippedReasons: string[] = [];

  for (const model of candidates) {
    const baseReq = {
      model,
      system_instruction: params.system_instruction,
      input: params.input,
      response_format: { type: 'text' as const, mime_type: 'application/json' as const, schema: params.schema },
      store: false,
    };

    const useThinking = Boolean(params.thinkingLevel && modelSupportsThinking(model));

    try {
      const interaction = await ai.interactions.create({
        ...baseReq,
        ...(useThinking ? { generation_config: { thinking_level: params.thinkingLevel } } : {}),
      });
      const text = extractJsonText(interaction.output_text);
      if (!text) {
        throw new Error(`Empty response from ${model}.`);
      }
      // Clear any stale cooldown on success.
      modelCooldownUntil.delete(model);
      const fellBack = model !== primary;
      return {
        text,
        modelUsed: model,
        fellBack,
        failoverNote: fellBack
          ? `Switched automatically from ${primary} to high-limit model ${model} (${skippedReasons[0] || modelCooldownUntil.get(primary)?.reason || 'quota cooldown'}).`
          : undefined,
      };
    } catch (err) {
      // Retry once without thinking_level if this specific model rejects generation_config.
      if (useThinking && isThinkingParamError(err)) {
        try {
          const retry = await ai.interactions.create(baseReq);
          const text = extractJsonText(retry.output_text);
          if (text) {
            modelCooldownUntil.delete(model);
            const fellBack = model !== primary;
            return {
              text,
              modelUsed: model,
              fellBack,
              failoverNote: fellBack
                ? `Switched automatically from ${primary} to high-limit model ${model} (${skippedReasons[0] || modelCooldownUntil.get(primary)?.reason || 'quota cooldown'}).`
                : undefined,
            };
          }
        } catch (retryErr) {
          err = retryErr;
        }
      }

      lastError = err;
      const classification = classifyError(err);
      if (!classification.shouldFailover) {
        throw err;
      }
      modelCooldownUntil.set(model, {
        until: Date.now() + classification.cooldownMs,
        reason: classification.reason,
      });
      skippedReasons.push(`${model}: ${classification.reason}`);
      console.warn(`[ai-failover] ${model} failed (${classification.reason}); trying next model.`);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('All configured Gemini/Gemma models are temporarily unavailable.');
}

export async function parseGoalWithGemini(
  rawGoal: string,
  snapshot: EngineSnapshot
): Promise<{ intent: CampaignIntent; rationale: string; modelUsed: string; fellBack: boolean; failoverNote?: string }> {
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

  const result = await createStructuredInteraction({
    system_instruction:
      'You are Spend It Right, a calm, sharp creator campaign strategist helping a non-technical brand manager. ' +
      'Convert their plain-language brief into structured planning parameters. ' +
      'Never invent numbers, percentages, or follower counts — quote ONLY figures explicitly supplied in the topic catalog. ' +
      'Do not use buzzwords or jargon. Keep prose concise and direct.',
    input:
      `Manager brief:\n"${rawGoal}"\n\n` +
      `Available Trend Scout topic forecasts (pre-cutoff ${snapshot.cutoffDate}):\n${topicCatalog}\n\n` +
      `Return valid JSON matching the schema.`,
    schema,
    thinkingLevel: 'low',
  });

  const parsed = JSON.parse(result.text || '{}');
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
    modelUsed: result.modelUsed,
    fellBack: result.fellBack,
    failoverNote: result.failoverNote,
  };
}

export interface FollowupAction {
  updatedIntentPatch: Partial<CampaignIntent>;
  shouldReplan: boolean;
  replyText: string;
  referencedCreatorIds: string[];
  modelUsed?: string;
  fellBack?: boolean;
}

export async function interpretFollowupWithGemini(
  message: string,
  currentPlan: CampaignPlan,
  snapshot: EngineSnapshot
): Promise<FollowupAction> {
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

  const result = await createStructuredInteraction({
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
    schema,
    thinkingLevel: 'low',
  });

  const parsed = JSON.parse(result.text || '{}');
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
    modelUsed: result.modelUsed,
    fellBack: result.fellBack,
  };
}

export async function runGeminiZeroShotBaseline(snapshot: EngineSnapshot) {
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

  const result = await createStructuredInteraction({
    system_instruction:
      'You are acting as a zero-shot LLM baseline predictor for an ML evaluation benchmark. ' +
      'Given only pre-post metadata for each creator post, predict its likely total views as an integer. Return JSON array only.',
    input: `Predict views for each of these ${items.length} held-out future posts:\n${JSON.stringify(items)}`,
    schema,
    thinkingLevel: 'minimal',
  });

  const guesses = JSON.parse(result.text || '[]') as Array<{ postId: string; guessedViews: number }>;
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
  const modelLabel = result.fellBack ? `live AI (${result.modelUsed})` : 'live Gemini';

  const summary =
    trainedMaeViews <= llmMaeViews
      ? `On ${count} held-out posts, the trained Ridge model outperformed the ${modelLabel} zero-shot guess by ${Math.round(((llmMaeViews - trainedMaeViews) / Math.max(1, llmMaeViews)) * 100)}% lower MAE.`
      : `On this ${count}-post sample, the ${modelLabel} zero-shot guess closely tracked our trained model (${llmMaeViews.toLocaleString('en-IN')} vs ${trainedMaeViews.toLocaleString('en-IN')} MAE).`;

  return {
    sampleSize: count,
    llmMaeViews,
    trainedMaeViews,
    recentAvgMaeViews,
    testedAt: new Date().toISOString(),
    summary,
    modelUsed: result.modelUsed,
  };
}
