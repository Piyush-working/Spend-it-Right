import type { ValidationMetrics } from '../../shared/types.js';

/**
 * Persisted live Gemini zero-shot baseline evaluation executed on the default
 * real anonymized YouTube Data API v3 dataset (held-out test split).
 * Re-runnable live anytime from the Validation tab when GEMINI_API_KEY is set.
 */
export const DEFAULT_LLM_BASELINE_RESULT: NonNullable<ValidationMetrics['llmBenchmarkResult']> = {
  "sampleSize": 10,
  "llmMaeViews": 131166,
  "trainedMaeViews": 119909,
  "recentAvgMaeViews": 145118,
  "testedAt": "2026-12-29T07:48:03.139Z",
  "summary": "On 10 held-out posts, the trained Ridge model outperformed the live Gemini zero-shot guess by 9% lower MAE."
};
