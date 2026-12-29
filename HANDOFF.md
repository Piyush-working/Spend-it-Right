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
server/data/realYoutubeSnapshot.ts # Default anonymized 24-creator real YouTube dataset (431 dated posts, simulated INR fees)
server/data/llmBaselineSnapshot.ts # Persisted live Gemini zero-shot baseline evaluation (10 held-out real posts)
server/data/youtube.ts             # Live YouTube Data API v3 fetcher with immediate anonymization
server/data/dataset.ts             # Legacy synthetic benchmark retained as fallback reference
server/data/dexfluence.ts          # CC-BY-4.0 Dexfluence Indian Creator Index aggregate market benchmarks (142,273 creators)
server/ml/engine.ts                # Trend Scout + Influencer Intel (Ridge + Split Conformal) + Campaign Auditor + Optimizer + CSV batch trainer + follow-up fallback
server/ai/gemini.ts                # Optional Gemini goal parser, follow-up interpreter, zero-shot LLM baseline runner
server/pdf/reportPdf.ts            # Standalone 5-page A4 PDF report generator (WinAnsi-safe ASCII text)
scripts/verify.ts                  # One-command verification suite (4 checks, anonymization, replan, 5-page PDF)
docs/DEMO_SCRIPT.md                # Timed 2-minute demo video script (Deliverable #4)
docs/Spend-it-Right-5-Page-Report.pdf # Generated standalone 5-page PDF report (Deliverable #3)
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

1. **Default real anonymized dataset (`server/data/realYoutubeSnapshot.ts`)**
   - 24 anonymized Indian creators (`Creator 01`–`Creator 24`), 431 real dated public YouTube uploads (`2025-07-12` → `2026-12-29`, cutoff `2026-12-24`, split `258` train / `78` calibration / `95` held-out test), simulated Dexfluence-tier INR fee cards.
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

## Current Verified Metrics (Real Anonymized YouTube Dataset)

- **Default dataset (`server/data/realYoutubeSnapshot.ts`):** `24` anonymized Indian creators (`Creator 01–24`), `431` real dated public YouTube uploads (`2025-07-12` → `2026-12-29`, region IN), all 8 campaign topics covered, simulated Dexfluence-tier INR fees labeled.
- **Chronological split:** `258` train → `78` calibration → `95` held-out test posts (cutoff `2026-12-24`, zero shuffling).
- **80% interval empirical coverage:** `83.2%` on unseen future YouTube posts (target `80%`).
- **Full test set baseline comparison (95 unseen posts):**
  - Spend It Right (Ridge + Conformal): MAE `85,651` · RMSE `245,349` · Med APE `68.8%` · R² `0.18`
  - Baseline 1 (Creator Recent Avg, Last 5): MAE `112,929` · RMSE `260,464` · Med APE `86.1%` · R² `0.08` (**24% lower MAE**)
  - Baseline 2 (Follower-Rule Heuristic): MAE `948,117` · RMSE `1,589,617` · Med APE `454.2%` · R² `-33.31` (**91% lower MAE**)
- **Persisted live Gemini zero-shot baseline (`server/data/llmBaselineSnapshot.ts`, 10 held-out real posts):**
  - Trained Ridge MAE `119,909` vs Live Gemini Zero-Shot MAE `131,166` (**9% lower error**) vs Recent Avg MAE `145,118`.
  - Loaded automatically on cold start; re-runnable live anytime in **Validation** when `GEMINI_API_KEY` is set.
- **Same-budget ₹10L backtest (unseen future window):**
  - Spend It Right: `₹6.58L` deployed across `8` clear posts → **675K realized views** (**`₹975` CPM**)
  - Most-followed baseline: `₹9.95L` deployed across `4` mega posts → **809K realized views** (**`₹1,231` CPM**)
  - Per rupee spent, Spend It Right achieves **20.8% lower CPM**.

## User Preferences & Strict Constraints

- **Never put explanations meant for the builder/owner inside the app UI** — communicate builder explanations in chat only.
- **Do NOT re-add the Audio Guide** (explicitly removed; dead TTS helper removed from `server/ai/gemini.ts`).
- **Keep the floating chatbot bubble** using `/assets/aistudio/chatbot_3649460_c2ecc5c8.png` — do not move it back inline into the middle of the planner.
- **Keep all creator identities anonymized** (`Creator 01–N`), label simulated INR fees clearly, and frame suspicious metrics as *checks before booking*, never accusations.
- **Keep the 5-page PDF standalone** (`server/pdf/reportPdf.ts` must stay strictly 5 pages and pass dynamic text through `safePdf()` for WinAnsi safety).

## Manual Submission Steps Remaining (PDF Page 9)

1. **Confirm GitHub repository visibility** (Deliverable #1) — repository link must be accessible for judging.
2. **Download final 5-page PDF** (Deliverable #3) from the **Report** tab after any dataset update.
3. **Record the 2-minute demo video** (Deliverable #4) following the script on Page 5 of the PDF.
4. **Optional live hosting** (Deliverable #2) — deploy to a public host if judges need a clickable URL.
