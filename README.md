# Spend It Right — AI-Native Creator Campaign Planner

Built for **EnCode (UDGAM ’27, E-Cell IIT Guwahati) × Live2.ai**.

Spend It Right replaces creator search forms and spreadsheets with a goal-first co-pilot. A brand manager describes what they are launching and their budget in plain language (for example, *"We are launching a sunscreen for college students and we have ₹10 lakh."*), and three specialist ML agents return one defensible spending plan they can question, compare, adjust, and approve.

## System Architecture

1. **Trend Scout (`server/ml/engine.ts`)** — Damped Holt linear exponential smoothing over pre-cutoff weekly topic median views (`α=0.48, β=0.24, φ=0.85`) forecasting 4-week growth across 8 campaign topics with uncertainty bands.
2. **Influencer Intel (`server/ml/engine.ts`)** — Ridge regression trained strictly on older posts in log-lift space (`log((views + 1) / (priorMedian + 1))`) using pre-post features (format, Trend Scout growth, recent 3-vs-10 momentum, core topic match, short-reel pacing, sponsored post flag), paired with **split-conformal 80% prediction intervals** scaled by comparable format sample size.
3. **Campaign Auditor (`server/ml/engine.ts`)** — Robust MAD modified Z-score checks across engagement-to-view rate, spike kurtosis ratio, comment diversity proxy, posting bursts, and recent ad load. Flagged items are treated strictly as *checks to run before booking*, never accusations.
4. **Grounded Language Layer (`server/ai/gemini.ts`)** — Optional server-side Gemini (`gemini-helium`) via the `@google/genai` SDK parses plain-English briefs, interprets follow-up pushback (*"Why not Creator 01?"*, *"Cut the budget to ₹6L"*, *"Switch to growth"*), and runs the live zero-shot LLM baseline check. When `GEMINI_API_KEY` is not set, deterministic fallbacks keep every core workflow functional with zero invented numbers.
5. **5-Page PDF Report Generator (`server/pdf/reportPdf.ts`)** — Server-side vector A4 PDF generated via `pdfkit` (`GET /api/report/pdf` and `POST /api/report/pdf`) featuring inline vector comparison charts, an 80% calibration target gauge, segmented active-plan allocation bar, data/splits + market benchmarks, 3-agent architecture & learned weights, validation + real worst misses, active plan snapshot, and a 2-minute demo script.
6. **Interactive Workspace (`src/`)** — Four focused views:
   - **Planner**: Goal-first brief composer with an animated 3-agent pipeline trace, compact **3-Agent Verdict Strip**, distinct **Conservative / Balanced / Growth** strategy postures, clickable **Floor vs Upside Strategy Frontier chart** (`POST /api/plan/frontier`), **sticky pinned Plan A** side-by-side comparison with creator-by-creator shifts, expandable **anonymized pre-cutoff post timeline + 80% conformal forecast band** per creator (`GET /api/creators/:creatorId/history`), inline `−` / `+` post slot steppers, agent disagreement arbitration (`Pilot cap`, `Hold`, `Include full`, `Exclude`), verification brief drawer, **floating robot chat bubble** (`Plan Co-Pilot` with live/deterministic indicator, swaps, relative budget cuts, topic queries, and unread counter), **Copy Executive Brief**, CSV/JSON export, and approval lock (`localStorage`).
   - **Validation**: Interactive backtest budget selector (`₹5L`, `₹7.5L`, `₹10L`, `₹15L`, `₹20L` via `GET /api/validation/backtest`), **Spend It Right vs Most-Followed comparison bars**, format and outcome filters updating the **clickable scatter plot with post inspector card**, coverage gauge + **80% target format/tier bars**, MAE, and **real largest forecast misses table** live, baseline comparisons (plus live Gemini zero-shot benchmark runner), and clear multiplier + raw view math (e.g., `3.1× views · 1.27M vs 408K`).
   - **Data & Model**: Trend Scout forecast curves, learned Ridge regression weights, Campaign Auditor matrix, CC-BY-4.0 **Dexfluence Indian Creator Index** aggregate market benchmarks (`server/data/dexfluence.ts`), and **multi-file CSV upload retraining** (`replace` or `merge` mode with auto-anonymization).
   - **Report**: Web preview of the 5-page report with a direct **Download 5-page PDF** button that exports a standalone `.pdf` file embedding the active plan snapshot.

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/snapshot` | Full ML engine snapshot (trends, audits, weights, validation, market benchmarks, `aiConfigured`) |
| `POST` | `/api/plan/create` | Parse a plain-English campaign brief (Gemini with deterministic fallback) and build initial plan |
| `POST` | `/api/plan/replan` | Deterministically recompute plan for posture, budget, policy, pin/exclude, or manual slot updates |
| `POST` | `/api/plan/frontier` | Compute Conservative, Balanced, Growth, and Most-Followed frontier points at the active budget |
| `GET` | `/api/creators/:creatorId/history` | Fetch anonymized pre-cutoff post timeline + forward 80% conformal band for one creator |
| `POST` | `/api/plan/followup` | Interpret natural-language follow-up pushback (swaps, cuts, slot counts, questions) |
| `GET` | `/api/validation/backtest?budget=1000000` | Recompute historical same-budget backtest vs most-followed creators |
| `POST` | `/api/validation/run-llm-baseline` | Run live Gemini zero-shot baseline across 10 held-out test posts (requires `GEMINI_API_KEY`) |
| `POST` | `/api/data/upload-csv` | Upload one or more post-level CSVs (`replace` or `merge`) to retrain all 3 agents live |
| `POST` | `/api/data/fetch-youtube` | Fetch real dated public videos via YouTube Data API v3 (auto-anonymized) and retrain live (requires `YOUTUBE_API_KEY`) |
| `GET` | `/api/data/sample-csv` | Download a valid sample post-history CSV template |
| `POST` | `/api/data/reset` | Reset to the built-in benchmark dataset |
| `GET` / `POST` | `/api/report/pdf` | Generate and download the standalone 5-page A4 PDF report |

## Data & Privacy Disclosure

- **Default real-post dataset (`server/data/realYoutubeSnapshot.ts`):** Contains **431 real dated public uploads** across **24 anonymized Indian creators (`Creator 01–24`)** spanning `2025-07-12` to `2026-12-29`, collected via the **YouTube Data API v3** (`region IN`) with all channel names, handles, titles, and IDs stripped at ingestion. INR fee rate cards are simulated from Dexfluence Q2 2026 tier medians, `followersSnapshot` is recorded at snapshot date (excluded from Ridge regression to prevent look-ahead bias), and `commentDiversityRatio` is a derived comment-to-like proxy.
- **External market benchmarks (`server/data/dexfluence.ts`):** Aggregate Indian creator rate cards, median engagement rates, and fake-follower prevalence sourced from `Shikha180224/dexfluence-indian-creator-index` (CC-BY-4.0, 142,273 indexed creators). Used strictly as reference context—no real creator names or handles are stored anywhere.
- **Verified cold-start LLM baseline (`server/data/llmBaselineSnapshot.ts`):** Persists the live Gemini zero-shot evaluation executed on 10 held-out real YouTube posts (`119,909` Ridge MAE vs `131,166` Gemini zero-shot MAE vs `145,118` Recent Avg MAE). Re-runnable live anytime from **Validation** when `GEMINI_API_KEY` is configured.
- **Bring your own real post data:** Pull fresh public uploads via **YouTube Data API v3** (`YOUTUBE_API_KEY`) or upload one or more dated, public post-level CSV files in **Data & Model** to retrain Trend Scout, Influencer Intel, and Campaign Auditor live. Uploaded creator IDs are automatically anonymized.

## Configuring API Keys (Server-Side)

The app works without API keys using deterministic brief parsing, replies, optimization, and the built-in real YouTube snapshot. Adding keys enables live Gemini calls and fresh YouTube Data API fetches:

- **`GEMINI_API_KEY`:** Enables live Gemini goal parsing, follow-up answers, and re-running the live LLM zero-shot baseline in **Validation**.
- **`YOUTUBE_API_KEY`:** Enables pulling fresh dated public video posts from YouTube Data API v3 in **Data & Model** (`POST /api/data/fetch-youtube`).
- **Locally / self-hosted:** Copy `.env.example` to `.env`, set `GEMINI_API_KEY` and/or `YOUTUBE_API_KEY`, and restart the server (`dotenv` loads `.env` automatically on boot). Never paste keys into client code or commits.

## Submission Deliverables

| # | Deliverable | Location |
| --- | --- | --- |
| 1 | GitHub repository (documented code, system design, reproducibility) | This repository (`npm run verify` validates all 4 checks in one command) |
| 2 | Live prototype (web app from goal to approved plan) | `npm run dev` / `Dockerfile` ready for one-click deploy |
| 3 | Standalone 5-page PDF report | [docs/Spend-it-Right-5-Page-Report.pdf](docs/Spend-it-Right-5-Page-Report.pdf) (also generated live from the **Report** tab) |
| 4 | 2-minute demo video script | [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) |

## System Design Diagram

```mermaid
flowchart LR
    M["Brand Manager\nPlain-English Goal + Budget"] --> UI["React 19 Web App\nPlanner · Validation · Data & Model · Report"]
    UI --> API["Express API (server.ts)"]
    API --> LLM["Grounded Language Layer\nGemini (optional, deterministic fallback)"]
    API --> ML["Trained ML Engine (server/ml/engine.ts)"]

    subgraph Agents["Three Specialist Agents (Zero Invented Numbers)"]
        TS["1. Trend Scout\nDamped Holt Smoothing"]
        II["2. Influencer Intel\nRidge Log-Lift + 80% Split-Conformal"]
        CA["3. Campaign Auditor\nMAD Modified Z-Score Checks"]
    end

    ML --> TS & II & CA
    TS & II & CA --> OPT["Budget Optimizer & Disagreement Arbiter\nConservative · Balanced · Growth"]
    OPT --> API
    API --> PDF["5-Page Vector A4 PDF (pdfkit)"]
    DATA["Anonymized Public Posts\n431 Real YouTube Uploads (IN)\n+ Dexfluence CC-BY-4.0 Benchmarks\n+ Custom CSV / Live YT API"] --> ML
```

## Reproduce Locally

```bash
npm install --legacy-peer-deps
cp .env.example .env           # Optional: add GEMINI_API_KEY / YOUTUBE_API_KEY in .env
npm run lint                   # TypeScript type-check (tsc --noEmit)
npm run build                  # Production client + server build into dist/
npm run verify                 # Runs all 4 validation checks, anonymization & 5-page PDF test
npm run dev                    # Express API + ML engine + Vite on http://localhost:3000
NODE_ENV=production npm start  # Run production server on port 3000
```

## Deploy with Docker

```bash
docker build -t spend-it-right .
docker run -p 3000:3000 -e GEMINI_API_KEY=your_key -e YOUTUBE_API_KEY=your_key spend-it-right
```

## Security & Privacy Hardening

- **No login wall** by design so judges and non-technical managers can test the live prototype immediately from goal to approved plan.
- **Tamper-evident plans & PDFs (`server/security.ts`):** Every server-computed plan is signed with HMAC-SHA256 (`planSignature`); `/api/report/pdf` rejects tampered payloads (`403`) and recomputes unsigned legacy payloads server-side so edited browser numbers cannot enter exported PDFs.
- **Abuse & browser protection:** Security headers (CSP, `X-Frame-Options: DENY`, `nosniff`, HSTS in production), same-origin CSRF checks on mutations, tight JSON body limits (`120kb` default, `6mb` strictly for CSV upload), per-route rate limiters, PII redaction (emails/phones) before LLM calls, and CSV formula-injection escaping (`=`, `+`, `-`, `@` prefixes).
- **Optional public-deployment locks (`.env.example`):** Set `ADMIN_API_TOKEN` to lock shared dataset mutation routes (`upload-csv`, `fetch-youtube`, `reset`, `run-llm-baseline`) and `PLAN_SIGNING_SECRET` to persist HMAC signatures across server restarts. Leave unset for open demo/reproducibility mode.


