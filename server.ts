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

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '6mb' }));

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
app.post('/api/plan/create', async (req, res) => {
  try {
    const rawGoal = String(req.body?.goal || '').trim();
    if (!rawGoal || rawGoal.length < 6) {
      return res.status(400).json({ error: 'Please describe your campaign goal in a sentence or two.' });
    }

    const snapshot = getEngineSnapshot();
    let intent: CampaignIntent;
    let rationale = '';
    let aiMode: 'gemini' | 'deterministic' = 'gemini';
    let aiModel: string | undefined;
    let aiWarning: string | undefined;

    if (process.env.GEMINI_API_KEY) {
      try {
        const parsed = await parseGoalWithGemini(rawGoal, snapshot);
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

    const plan = buildCampaignPlan(intent, null);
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
    if (!intent || typeof intent.budgetInr !== 'number') {
      return res.status(400).json({ error: 'Missing valid campaign intent.' });
    }
    const plan = buildCampaignPlan(intent, previousPlan || null);
    res.json({ plan });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to recompute plan.' });
  }
});

// 4. Plain-language manager pushback / question ("Why not Creator 01?", "Cut budget to ₹6,00,000")
app.post('/api/plan/followup', async (req, res) => {
  try {
    const message = String(req.body?.message || '').trim();
    const currentPlan = req.body?.currentPlan as CampaignPlan | undefined;
    if (!message || !currentPlan) {
      return res.status(400).json({ error: 'Message and active plan are required.' });
    }

    const snapshot = getEngineSnapshot();
    let action: {
      shouldReplan: boolean;
      updatedIntentPatch: Partial<CampaignIntent>;
      replyText: string;
      referencedCreatorIds: string[];
      modelUsed?: string;
    };

    if (process.env.GEMINI_API_KEY) {
      try {
        action = await interpretFollowupWithGemini(message, currentPlan, snapshot);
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
      nextPlan = buildCampaignPlan(mergedIntent, currentPlan);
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
    if (!intent || typeof intent.budgetInr !== 'number') {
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
    const history = getCreatorHistory(String(req.params.creatorId || ''));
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
app.post('/api/validation/run-llm-baseline', async (_req, res) => {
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
app.post('/api/data/upload-csv', (req, res) => {
  try {
    const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
    const incomingFiles = Array.isArray(req.body?.files)
      ? req.body.files
          .map((f: { fileName?: unknown; csvText?: unknown }) => ({
            fileName: String(f?.fileName || 'custom_posts.csv').trim(),
            csvText: String(f?.csvText || ''),
          }))
          .filter((f: { csvText: string }) => f.csvText.trim().length > 0)
      : [];

    if (incomingFiles.length === 0) {
      const csvText = String(req.body?.csvText || '');
      const fileName = String(req.body?.fileName || 'custom_posts.csv').trim();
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
app.post('/api/data/fetch-youtube', async (req, res) => {
  try {
    if (!process.env.YOUTUBE_API_KEY) {
      return res.status(503).json({
        error: 'YOUTUBE_API_KEY is not configured on the server.',
      });
    }
    const mode = req.body?.mode === 'merge' ? 'merge' : 'replace';
    const rawQueries = Array.isArray(req.body?.queries)
      ? req.body.queries.map((q: unknown) => String(q || '').trim()).filter(Boolean)
      : String(req.body?.queries || '')
          .split(',')
          .map((q) => q.trim())
          .filter(Boolean);
    const regionCode = String(req.body?.regionCode || 'IN').toUpperCase();
    const maxChannels = Number(req.body?.maxChannels || 12);
    const videosPerChannel = Number(req.body?.videosPerChannel || 12);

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
app.post('/api/data/reset', (_req, res) => {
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

// 9. Generate real standalone 5-page A4 PDF report
app.post('/api/report/pdf', async (req, res) => {
  try {
    const snapshot = getEngineSnapshot();
    const plan = (req.body?.plan as CampaignPlan | undefined) || null;
    const pdfBuffer = await buildReportPdfBuffer(snapshot, plan);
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

app.get('/api/report/pdf', async (_req, res) => {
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

// Static/Vite serving
async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const bundledDistDir = fs.existsSync(path.join(__dirname, 'index.html'))
    ? __dirname
    : path.resolve(__dirname, 'dist');
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(bundledDistDir, 'index.html'));

  if (isProd) {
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
    console.log(`Spend It Right server listening on http://localhost:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
