# Spend It Right — AI-Native Creator Campaign Planner

Built for **EnCode (UDGAM ’27, E-Cell IIT Guwahati) × Live2.ai**.

Spend It Right replaces creator search forms and spreadsheets with a goal-first co-pilot. A brand manager describes what they are launching and their budget in plain language (for example, *"We are launching a sunscreen for college students and we have ₹10 lakh."*), and three specialist ML agents return one defensible spending plan they can question, compare, adjust, and approve.

## System Architecture

1. **Trend Scout (`server/ml/engine.ts`)** — Damped Holt linear exponential smoothing over pre-cutoff weekly topic median views (`α=0.48, β=0.24, φ=0.85`) forecasting 4-week growth across 8 campaign topics with uncertainty bands.
2. **Influencer Intel (`server/ml/engine.ts`)** — Ridge regression trained strictly on older posts in log-lift space (`log((views + 1) / (priorMedian + 1))`) using pre-post features (format, Trend Scout growth, recent 3-vs-10 momentum, core topic match, short-reel pacing, sponsored post flag), paired with **split-conformal 80% prediction intervals** scaled by comparable format sample size.
3. **Campaign Auditor (`server/ml/engine.ts`)** — Robust MAD modified Z-score checks across engagement-to-view rate, spike kurtosis ratio, comment diversity proxy, posting bursts, and recent ad load. Flagged items are treated strictly as *checks to run before booking*, never accusations.
4. **Grounded Language Layer (`server/ai/gemini.ts`)** — Optional server-side Gemini (`gemini-helium`) via the `@google/genai` SDK parses plain-English briefs, interprets follow-up pushback (*"Why not Creator 01?"*, *"Cut the budget to ₹6L"*, *"Switch to growth"*), and runs the live zero-shot LLM baseline check. When `GEMINI_API_KEY` is not set, deterministic fallbacks keep every core workflow functional with zero invented numbers.
5. **5-Page PDF Report Generator (`server/pdf/reportPdf.ts`)** — Server-side vector A4 PDF generated via `pdfkit` (`GET /api/report/pdf` and `POST /api/report/pdf`) covering executive summary, data/splits + market benchmarks, 3-agent architecture & learned weights, validation + real worst misses, active plan snapshot, and a 2-minute demo script.
6. **Interactive Workspace (`src/`)** — Four focused views:
   - **Planner**: Goal-first brief composer, distinct **Conservative / Balanced / Growth** strategy postures (with genuine reserve, repeat-post cap, and concentration differences on the same budget), **Save active as Plan A** side-by-side comparison with creator-by-creator shifts, 80% interval bars vs baseline ticks, agent disagreement arbitration (`Pilot cap`, `Hold`, `Include full`, `Exclude`), verification brief drawer, **floating robot chat bubble** (`Plan Co-Pilot`), CSV/JSON export, and approval lock (`localStorage`).
   - **Validation**: Interactive backtest budget selector (`₹5L`, `₹7.5L`, `₹10L`, `₹15L`, `₹20L` via `GET /api/validation/backtest`), format and outcome filters updating the scatter plot, coverage gauge, MAE, and **real largest forecast misses table** live, baseline comparisons (plus live Gemini zero-shot benchmark runner), and clear multiplier + raw view math (e.g., `3.1× views · 1.27M vs 408K`).
   - **Data & Model**: Trend Scout forecast curves, learned Ridge regression weights, Campaign Auditor matrix, CC-BY-4.0 **Dexfluence Indian Creator Index** aggregate market benchmarks (`server/data/dexfluence.ts`), and **multi-file CSV upload retraining** (`replace` or `merge` mode with auto-anonymization).
   - **Report**: Web preview of the 5-page report with a direct **Download 5-page PDF** button that exports a standalone `.pdf` file embedding the active plan snapshot.

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/snapshot` | Full ML engine snapshot (trends, audits, weights, validation, market benchmarks) |
| `POST` | `/api/plan/parse` | Parse a plain-English campaign brief (Gemini with deterministic fallback) |
| `POST` | `/api/plan/build` | Generate a budget-constrained campaign plan + rich `planDelta` vs Plan A |
| `POST` | `/api/plan/followup` | Interpret natural-language follow-up pushback and return grounded reply or replan patch |
| `GET` | `/api/validation/backtest?budget=1000000` | Recompute historical same-budget backtest vs most-followed creators |
| `POST` | `/api/validation/run-llm-baseline` | Run live Gemini zero-shot baseline across 10 held-out test posts (requires `GEMINI_API_KEY`) |
| `POST` | `/api/data/upload-csv` | Upload one or more post-level CSVs (`replace` or `merge`) to retrain all 3 agents live |
| `GET` | `/api/data/sample-csv` | Download a valid sample post-history CSV template |
| `POST` | `/api/data/reset` | Reset to the built-in benchmark dataset |
| `GET` / `POST` | `/api/report/pdf` | Generate and download the standalone 5-page A4 PDF report |

## Data & Privacy Disclosure

- **Default benchmark (`server/data/dataset.ts`):** All creators are anonymized as **Creator 01–24**. The built-in 6-month post history and INR rate cards are simulated public-schema benchmark data and explicitly labeled as such across the UI, exports, and PDF.
- **External market benchmarks (`server/data/dexfluence.ts`):** Aggregate Indian creator rate cards, median engagement rates, and fake-follower prevalence sourced from `Shikha180224/dexfluence-indian-creator-index` (CC-BY-4.0, 142,273 indexed creators). Used strictly as reference context—no real creator names or handles are stored anywhere.
- **Bring your own real post data:** Upload one or more dated, public post-level CSV files in **Data & Model** (see the accepted column formats table in that tab) to retrain Trend Scout, Influencer Intel, and Campaign Auditor on real post histories. Uploaded creator IDs are automatically anonymized.

## Configuring `GEMINI_API_KEY` (Server-Side)

The app works without a key using deterministic parsing, replies, and optimization, but adding `GEMINI_API_KEY` enables live Gemini goal parsing, richer follow-up answers, and the **live LLM zero-shot baseline** check in **Validation**.

- **In AI Studio:** Open **Settings → Secrets**, add a secret named `GEMINI_API_KEY` with your key value, and restart/reload the preview. The server reads `process.env.GEMINI_API_KEY` automatically—never paste keys into client code or chat UI.
- **Locally / self-hosted:** Copy `.env.example` to `.env`, set `GEMINI_API_KEY="your_actual_key"`, and restart the server (`dotenv` loads `.env` automatically on boot).

## Reproduce Locally

```bash
npm install
cp .env.example .env    # Optional: add GEMINI_API_KEY in .env
npm run dev             # Express API + ML engine + Vite on http://localhost:3000
npm run lint            # TypeScript type-check
npm run build           # Production client + server build into dist/
npm start               # Run production server on port 3000
```
