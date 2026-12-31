import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { CampaignIntent, CampaignPlan } from './shared/types.js';
import {
  interpretFollowupWithGemini,
  parseGoalWithGemini,
  runGeminiZeroShotBaseline,
} from './server/ai/gemini.js';
import {
  answerFollowupFallback,
  buildCampaignPlan,
  computePortfolioFrontier,
  getBacktestForBudget,
  getCreatorHistory,
  getEngineSnapshot,
  parseIntentHeuristic,
  resetToBenchmarkDataset,
  setLlmBenchmarkResult,
  trainFromCustomCsvBatch,
} from './server/ml/engine.js';
import { fetchYouTubePostsAsCsv } from './server/data/youtube.js';
import { buildReportPdfBuffer } from './server/pdf/reportPdf.js';
import {
  attachPlanSignature,
  createRateLimiter,
  requireOptionalAdminToken,
  sameOriginGuard,
  scrubPiiForLlm,
  securityHeadersMiddleware,
  verifyPlanSignature,
} from './server/security.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bundledDistDir = fs.existsSync(path.join(__dirname, 'index.html'))
  ? __dirname
  : path.resolve(__dirname, 'dist');
const isProdBuild = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(bundledDistDir, 'index.html'));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware(isProdBuild));
app.use('/api', sameOriginGuard);

// Keep default JSON body limit tight (120kb); allow 6mb strictly for CSV batch uploads.
const defaultJsonParser = express.json({ limit: '120kb' });
const csvJsonParser = express.json({ limit: '6mb' });
app.use((req, res, next) => {
  if (req.path === '/api/data/upload-csv') {
    return csvJsonParser(req, res, next);
  }
  return defaultJsonParser(req, res, next);
});

const apiLimiter = createRateLimiter({ name: 'API', windowMs: 60_000, max: 120 });
const aiLimiter = createRateLimiter({ name: 'AI planner', windowMs: 60_000, max: 20 });
const heavyLimiter = createRateLimiter({ name: 'data/benchmark', windowMs: 60_000, max: 10 });
const pdfLimiter = createRateLimiter({ name: 'PDF export', windowMs: 60_000, max: 15 });
app.use('/api', apiLimiter);

// Warm up deterministic ML pipeline on server boot
getEngineSnapshot();

// 1. Engine snapshot (trends, audits, trained model validation, creator predictions)
app.get('/api/snapshot', (_req, res) => {
  try {
    res.json(getEngineSnapshot());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load model snapshot.' });
  }
});

// 2. Create initial spending plan from plain-English brief
app.post('/api/plan/create', aiLimiter, async (req, res) => {
  try {
    const rawGoal = String(req.body?.goal || '').trim();
    if (!rawGoal || rawGoal.length < 6) {
      return res.status(400).json({ error: 'Please describe your campaign goal in a sentence or two.' });
    }
    if (rawGoal.length > 800) {
      return res.status(400).json({ error: 'Please keep your campaign brief under 800 characters.' });
    }

    const snapshot = getEngineSnapshot();
    const safeGoalForLlm = scrubPiiForLlm(rawGoal);
    let intent: CampaignIntent;
    let rationale = '';
    let aiMode: 'gemini' | 'deterministic' = 'gemini';
    let aiModel: string | undefined;
    let aiWarning: string | undefined;

    if (process.env.GEMINI_API_KEY) {
      try {
        const parsed = await parseGoalWithGemini(safeGoalForLlm, snapshot);
        intent = parsed.intent;
        rationale = parsed.rationale;
        aiModel = parsed.modelUsed;
        if (parsed.fellBack && parsed.failoverNote) {
          aiWarning = parsed.failoverNote;
        }
      } catch (err) {
        aiMode = 'deterministic';
        aiWarning = err instanceof Error ? err.message : 'Language model call unavailable; parsed using deterministic rules.';
        intent = parseIntentHeuristic(rawGoal);
      }
    } else {
      aiMode = 'deterministic';
      aiWarning = 'GEMINI_API_KEY not configured on server; using deterministic brief parser.';
      intent = parseIntentHeuristic(rawGoal);
    }

    const plan = attachPlanSignature(buildCampaignPlan(intent, null));
    res.json({ plan, rationale, aiMode, aiModel, aiWarning });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not build campaign plan.' });
  }
});

// 3. Direct deterministic replan (policy toggle, clarifying option click, budget slider)
app.post('/api/plan/replan', (req, res) => {
  try {
    const intent = req.body?.intent as CampaignIntent | undefined;
    const previousPlan = req.body?.previousPlan as CampaignPlan | undefined;
    if (!intent || typeof intent.budgetInr !== 'number' || !Number.isFinite(intent.budgetInr)) {
      return res.status(400).json({ error: 'Missing valid campaign intent.' });
    }
    const safeIntent: CampaignIntent = {
      ...intent,
      budgetInr: Math.max(100000, Math.min(5000000, Math.round(intent.budgetInr))),
      maxPostsPerCreator: Math.max(1, Math.min(5, Number(intent.maxPostsPerCreator) || 2)),
    };
    const plan = attachPlanSignature(buildCampaignPlan(safeIntent, previousPlan || null));
    res.json({ plan });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to recompute plan.' });
  }
});

// 4. Plain-language manager pushback / question ("Why not Creator 01?", "Cut budget to ₹6,00,000")
app.post('/api/plan/followup', aiLimiter, async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    const currentPlan = req.body?.currentPlan as CampaignPlan | undefined;
    if (!message || !currentPlan) {
      return res.status(400).json({ error: 'Message and active plan are required.' });
    }
    if (message.length > 800) {
      return res.status(400).json({ error: 'Please keep follow-up questions under 800 characters.' });
    }

    const snapshot = getEngineSnapshot();
    const safeMessageForLlm = scrubPiiForLlm(message);
    let action: {
      shouldReplan: boolean;
      updatedIntentPatch: Partial<CampaignIntent>;
      replyText: string;
      referencedCreatorIds: string[];
      modelUsed?: string;
    };

    if (process.env.GEMINI_API_KEY) {
      try {
        action = await interpretFollowupWithGemini(safeMessageForLlm, currentPlan, snapshot);
      } catch {
        action = answerFollowupFallback(message, currentPlan);
      }
    } else {
      action = answerFollowupFallback(message, currentPlan);
    }

    let nextPlan = currentPlan;
    if (action.shouldReplan && Object.keys(action.updatedIntentPatch).length > 0) {
      const mergedIntent: CampaignIntent = {
        ...currentPlan.intent,
        ...action.updatedIntentPatch,
        clarifyingQuestion: null,
      };
      nextPlan = attachPlanSignature(buildCampaignPlan(mergedIntent, currentPlan));
    } else if (!currentPlan.planSignature && currentPlan.intent && typeof currentPlan.intent.budgetInr === 'number') {
      nextPlan = attachPlanSignature(buildCampaignPlan(currentPlan.intent, null));
    }

    res.json({
      plan: nextPlan,
      replanned: action.shouldReplan,
      replyText: action.replyText,
      referencedCreatorIds: action.referencedCreatorIds,
      changes: action.shouldReplan ? nextPlan.diffFromPrevious || [] : [],
      aiModel: action.modelUsed || null,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Could not process follow-up question.',
    });
  }
});

// 4b. Portfolio strategy frontier (Conservative / Balanced / Growth / Most-Followed at exact same budget)
app.post('/api/plan/frontier', (req, res) => {
  try {
    const intent = req.body?.intent as CampaignIntent | undefined;
    if (!intent || typeof intent.budgetInr !== 'number' || !Number.isFinite(intent.budgetInr)) {
      return res.status(400).json({ error: 'Missing valid campaign intent.' });
    }
    res.json({ points: computePortfolioFrontier(intent) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute frontier.' });
  }
});

// 4c. Anonymized pre-cutoff post history for a single creator + forward 80% conformal band
app.get('/api/creators/:creatorId/history', (req, res) => {
  try {
    const creatorId = String(req.params.creatorId || '').slice(0, 32);
    const history = getCreatorHistory(creatorId);
    if (!history) {
      return res.status(404).json({ error: 'Creator not found.' });
    }
    res.json({ history });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load creator history.' });
  }
});

// 4d. Dynamic same-budget backtest across held-out test posts
app.get('/api/validation/backtest', (req, res) => {
  try {
    const rawBudget = Number(req.query?.budget || 1000000);
    if (!Number.isFinite(rawBudget) || rawBudget <= 0) {
      return res.status(400).json({ error: 'Provide a valid budget in INR.' });
    }
    res.json({ backtest: getBacktestForBudget(rawBudget) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute backtest.' });
  }
});

// 5. Run live Gemini zero-shot baseline comparison on 10 held-out test posts
app.post('/api/validation/run-llm-baseline', heavyLimiter, requireOptionalAdminToken, async (_req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to run the live LLM zero-shot benchmark.',
      });
    }
    const snapshot = getEngineSnapshot();
    const result = await runGeminiZeroShotBaseline(snapshot);
    setLlmBenchmarkResult(result);
    res.json({ result, snapshot: getEngineSnapshot() });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Live LLM baseline run failed.',
    });
  }
});

// 6. Upload one or more custom public post CSVs (replace or append/merge) & retrain all 3 agents live
app.post('/api/data/upload-csv', heavyLimiter, requireOptionalAdminToken, (req, res) => {
  try {
    const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
    const incomingFiles = Array.isArray(req.body?.files)
      ? req.body.files
          .map((f: { fileName?: unknown; csvText?: unknown }) => ({
            fileName: String(f?.fileName || 'custom_posts.csv').trim().slice(0, 120),
            csvText: String(f?.csvText || ''),
          }))
          .filter((f: { csvText: string }) => f.csvText.trim().length > 0)
      : [];

    if (incomingFiles.length === 0) {
      const csvText = String(req.body?.csvText || '');
      const fileName = String(req.body?.fileName || 'custom_posts.csv').trim().slice(0, 120);
      if (!csvText.trim()) {
        return res.status(400).json({ error: 'CSV file content is empty.' });
      }
      incomingFiles.push({ fileName, csvText });
    }

    if (incomingFiles.length > 20) {
      return res.status(400).json({ error: 'Please upload up to 20 CSV files at once.' });
    }

    const snapshot = trainFromCustomCsvBatch(incomingFiles, mode);
    res.json({ snapshot });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid CSV format.' });
  }
});

// 6b. Pull real dated public posts via YouTube Data API v3 (anonymized immediately) & retrain live
app.post('/api/data/fetch-youtube', heavyLimiter, requireOptionalAdminToken, async (req, res) => {
  try {
    if (!process.env.YOUTUBE_API_KEY) {
      return res.status(503).json({
        error: 'YOUTUBE_API_KEY is not configured on the server.',
      });
    }
    const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
    const rawQueries = (Array.isArray(req.body?.queries)
      ? req.body.queries.map((q: unknown) => String(q || '').trim().slice(0, 80)).filter(Boolean)
      : String(req.body?.queries || '')
          .split(',')
          .map((q) => q.trim().slice(0, 80))
          .filter(Boolean)
    ).slice(0, 8);
    const regionCandidate = String(req.body?.regionCode || 'IN').toUpperCase();
    const regionCode = /^[A-Z]{2}$/.test(regionCandidate) ? regionCandidate : 'IN';
    const maxChannels = Math.max(1, Math.min(25, Math.round(Number(req.body?.maxChannels || 12))));
    const videosPerChannel = Math.max(1, Math.min(30, Math.round(Number(req.body?.videosPerChannel || 12))));

    const fetched = await fetchYouTubePostsAsCsv({
      queries: rawQueries,
      regionCode,
      maxChannels,
      videosPerChannel,
      mode,
    });
    const snapshot = trainFromCustomCsvBatch([fetched.file], mode);
    res.json({
      snapshot,
      channelsFetched: fetched.channelsFetched,
      videosFetched: fetched.videosFetched,
      regionCode: fetched.regionCode,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to fetch YouTube data.' });
  }
});

// 7. Reset to default benchmark dataset
app.post('/api/data/reset', heavyLimiter, requireOptionalAdminToken, (_req, res) => {
  try {
    const snapshot = resetToBenchmarkDataset();
    res.json({ snapshot });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Reset failed.' });
  }
});

// 8. Export sample CSV template so judges/users can test live retraining
app.get('/api/data/sample-csv', (_req, res) => {
  const header = 'creator_id,post_date,topic,format,followers_snapshot,views,likes,comments,is_sponsored,duration_sec,est_fee_inr,comment_diversity';
  const rows = [
    'acct_a,2025-10-08,skincare_uv,tutorial,120000,54000,3200,310,false,42,80000,0.84',
    'acct_a,2025-10-15,skincare_uv,review,120000,48000,2600,250,false,48,80000,0.82',
    'acct_b,2025-10-09,campus_life,routine,95000,39000,2100,190,false,39,65000,0.88',
  ];
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="spend_it_right_template.csv"');
  res.send([header, ...rows].join('\n'));
});

// 9. Generate real standalone 5-page A4 PDF report (HMAC-verified against DevTools tampering)
app.post('/api/report/pdf', pdfLimiter, async (req, res) => {
  try {
    const snapshot = getEngineSnapshot();
    const rawPlan = (req.body?.plan as CampaignPlan | undefined) || null;
    let verifiedPlan: CampaignPlan | null = null;

    if (rawPlan) {
      if (rawPlan.planSignature) {
        if (!verifyPlanSignature(rawPlan)) {
          return res.status(403).json({
            error: 'Plan payload failed integrity verification. Please recompute the plan and download again.',
          });
        }
        verifiedPlan = rawPlan;
      } else if (rawPlan.intent && typeof rawPlan.intent.budgetInr === 'number' && Number.isFinite(rawPlan.intent.budgetInr)) {
        // Legacy unsigned plan (e.g., pre-upgrade localStorage): recompute server-side so no client-edited figures enter the PDF.
        verifiedPlan = buildCampaignPlan(rawPlan.intent, null);
      }
    }

    const pdfBuffer = await buildReportPdfBuffer(snapshot, verifiedPlan);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="spend-it-right-5-page-report.pdf"');
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate PDF report.',
    });
  }
});

app.get('/api/report/pdf', pdfLimiter, async (_req, res) => {
  try {
    const snapshot = getEngineSnapshot();
    const pdfBuffer = await buildReportPdfBuffer(snapshot, null);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="spend-it-right-5-page-report.pdf"');
    res.setHeader('Content-Length', String(pdfBuffer.length));
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate PDF report.',
    });
  }
});

// Handle malformed / oversized JSON payloads cleanly without leaking stack traces
app.use((err: { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err?.status === 400 && err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }
  next(err);
});

// Static/Vite serving
async function startServer() {
  const port = Number(process.env.PORT || 3000);

  if (isProdBuild) {
    app.use(express.static(bundledDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(bundledDistDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Spend It Right server listening on http://localhost:${port} (${isProdBuild ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
