# Antigravity Handoff — Spend It Right

Context file for continuing development of **Spend It Right** (**EnCode UDGAM ’27, E-Cell IIT Guwahati × Live2.ai**) in Antigravity or any other IDE/agent.

## Quick Start (Local / Antigravity)

```bash
npm install
cp .env.example .env      # Add GEMINI_API_KEY="your_key" (never commit .env)
npm run dev               # Express API + ML engine + Vite on http://localhost:3000
npm run lint              # TypeScript type-check (tsc --noEmit)
npm run build             # Production build into dist/
npm start                 # Serve built app on port 3000
```

- **Important:** Do **not** paste secrets into code or commits. `.gitignore` already ignores `.env*` while keeping `.env.example`.
- The app runs cleanly **without** `GEMINI_API_KEY` (using deterministic parsing, follow-up replies, and budget optimization). Adding `GEMINI_API_KEY` enables live Gemini goal parsing, richer chat replies, and the live **Gemini zero-shot baseline** comparison in **Validation**.

## Tech Stack & Entry Points

- **Frontend:** React 19, Vite 8, Tailwind CSS v4, TypeScript, `lucide-react`
- **Backend:** Express 4 (`server.ts` serving both `/api/*` and Vite middleware in dev / `dist/` in prod), `dotenv`
- **AI SDK:** `@google/genai` (`server/ai/gemini.ts`, model `gemini-helium`)
- **PDF Generation:** `pdfkit` (`server/pdf/reportPdf.ts` → vector A4 5-page PDF download)
- **State Persistence:** Browser `localStorage` (`spend_it_right_session_v2`) + in-memory trained ML state on boot (retrains live whenever CSVs are uploaded)

## Complete File Map

```text
server.ts                          # Express entry point, API routes, Vite/static wiring
shared/types.ts                    # Shared TypeScript interfaces (Intent, Plan, Validation, Benchmarks)
server/data/dataset.ts             # Built-in 24-creator anonymized benchmark (831 dated posts, simulated INR fees)
server/data/dexfluence.ts          # CC-BY-4.0 Dexfluence Indian Creator Index aggregate market benchmarks (142,273 creators)
server/ml/engine.ts                # Trend Scout + Influencer Intel (Ridge + Split Conformal) + Campaign Auditor + Optimizer + CSV batch trainer + follow-up fallback
server/ai/gemini.ts                # Optional Gemini goal parser, follow-up interpreter, zero-shot LLM baseline runner
server/pdf/reportPdf.ts            # Standalone 5-page A4 PDF report generator (WinAnsi-safe ASCII text)
src/App.tsx                        # Top-level app shell, tabs (Planner / Validation / Data & Model / Report), Plan A vs Plan B diff guards
src/components/PlannerView.tsx     # Goal-first brief, Conservative/Balanced/Growth postures, Plan A/B table, verification briefs, floating chat bubble
src/components/ValidationView.tsx  # Interactive backtest budget selector (₹5L–₹20L), format/outcome filters, real largest forecast misses table, LLM baseline trigger
src/components/DataModelView.tsx   # Trend Scout curves, Ridge weights, Auditor matrix, Dexfluence benchmarks, multi-file CSV upload retraining
src/components/ReportView.tsx      # 5-page report preview + real Download 5-page PDF button
src/components/Charts.tsx          # SVG chart components
src/lib/format.ts                  # INR, view count, and percentage formatting helpers
public/assets/aistudio/            # Runtime icon + original user reference files (see Data Inventory below)
```

## Data Inventory & Reference Files

1. **Built-in training dataset (`server/data/dataset.ts`)**
   - 24 anonymized creators (`Creator 01`–`Creator 24`), 831 total posts (`501` train / `131` calibration / `199` held-out test, cutoff `2026-02-21`), simulated INR fee cards.
2. **External market benchmarks (`server/data/dexfluence.ts`)**
   - Source: `Shikha180224/dexfluence-indian-creator-index` (CC-BY-4.0, snapshot covering **142,273** indexed Indian creators).
   - Contains **aggregate** tier rates (INR), median ER, and fake-follower prevalence—zero real creator names or handles stored.
3. **Runtime asset (`public/assets/aistudio/chatbot_3649460_c2ecc5c8.png`)**
   - Referenced as `/assets/aistudio/chatbot_3649460_c2ecc5c8.png` in the floating `Plan Co-Pilot` chat bubble & drawer. **Keep this file.**
4. **Original reference attachments kept in `public/assets/aistudio/`**
   - `6b2c02fe29abf_encode_problem_statement_spend_it_right_final_5445fe27.pdf` — Original 9-page EnCode × Live2.ai problem statement.
   - `youtube-data-api_4458509f.ipynb` — Reference notebook for YouTube Data API collection.
   - `instagram-influencers-eda-100_d5c88ecd.ipynb` — Reference Instagram EDA notebook.
   - `Paste_December_29__2026_-_12_24AM_cefd7aba.txt` — Reference Dexfluence notes.

## Current Verified Metrics (Default Benchmark Dataset)

- **Temporal split:** `501` train → `131` calibration → `199` held-out test posts (cutoff `2026-02-21`).
- **80% interval empirical coverage:** `77.9%` on unseen test posts (target `80%`).
- **Full test set baseline comparison (199 posts):**
  - Spend It Right (Ridge + Conformal): MAE `21,707` · RMSE `42,013` · Med APE `19.4%` · R² `0.42`
  - Baseline 1 (Creator Recent Avg, Last 5): MAE `28,012` · RMSE `45,700` · Med APE `25.6%` · R² `0.31`
  - Baseline 2 (Follower-Rule Heuristic): MAE `47,314` · RMSE `70,158` · Med APE `50.6%` · R² `-0.63`
- **Live Gemini zero-shot baseline run (10 held-out posts, requires `GEMINI_API_KEY`):**
  - Trained Ridge MAE `15,286` vs Live Gemini zero-shot MAE `23,834` (**36% lower error**) vs Recent Avg MAE `27,417`.
  - Stored in server memory for the session; click **Run live LLM baseline** in **Validation** after restarting to refresh.
- **Same-budget ₹10L backtest (unseen test posts):**
  - Spend It Right: `₹9.74L`, `14` mid-tier posts → **1.27M realized views** (`₹768` CPM)
  - Most-followed baseline: `₹9.75L`, `3` mega posts → **408K realized views** (`₹2,392` CPM)
  - Advantage: **3.1× views (`+211.2%`)**, `67.9%` lower CPM.
- **Same-budget ₹10L posture differentiation:**
  - **Conservative:** 10 creators, 12 posts, `₹8.70L` spent, **`₹1.30L` reserve**, `512K–1.06M` views.
  - **Balanced:** 11 creators, 13 posts, `₹9.90L` spent, `₹10K` reserve, `588K–1.22M` views.
  - **Growth:** 7 creators, 15 posts (top 4 concentrated at 3 posts each), `₹9.81L` spent, `₹19K` reserve, `663K–1.37M` views.

## User Preferences & Strict Constraints

- **Never put explanations meant for the builder/owner inside the app UI** — communicate builder explanations in chat only.
- **Do NOT re-add the Audio Guide** (explicitly removed per user request).
- **Keep the floating chatbot bubble** using `/assets/aistudio/chatbot_3649460_c2ecc5c8.png` — do not move it back inline into the middle of the planner.
- **Keep all creator identities anonymized** (`Creator 01–N`), label simulated INR fees clearly, and frame suspicious metrics as *checks before booking*, never accusations.
- **Keep plain-English multiplier math** alongside percentages (e.g., `3.1× views · 1.27M vs 408K (+211.2%)`).
- **Keep the 5-page PDF standalone** (`server/pdf/reportPdf.ts` must stay exactly 5 pages and avoid non-WinAnsi glyphs like `₹`, `→`, `≥` in Helvetica).

## Top Remaining Tasks for Hackathon Submission

1. **Replace the default simulated post dataset with real dated public posts (PDF Page 6):**
   - Collect real dated public post metrics (e.g., YouTube Data API script based on `youtube-data-api_4458509f.ipynb`), anonymize creator IDs, and either upload via **Data & Model** or replace `server/data/dataset.ts`. Keep `simulatedFeeInr` clearly labeled.
2. **Persist the live Gemini zero-shot baseline result** (optional):
   - Currently kept in server memory until restart; save a snapshot JSON if you want judges to see it instantly without clicking the button on cold start.
3. **Final polish & submission:**
   - Visually inspect all 5 pages of the downloaded PDF after swapping in real data.
   - Record the **2-minute demo video** (PDF Deliverable #4) following the script on Page 5 of the PDF.
   - Confirm the GitHub repository link is public/accessible for judging (PDF Deliverable #1).
