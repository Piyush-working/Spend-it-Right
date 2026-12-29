# 2-Minute Demo Video Script — Spend It Right

Aligned with **EnCode (UDGAM ’27, E-Cell IIT Guwahati) × Live2.ai** Deliverable #4:
> *"Demo video of 2 minutes that follows one manager from an unclear goal to a confident decision."*

**Before hitting Record:**
- Start the app with `NODE_ENV=production npm start` (or open your deployed URL) at `1280×720` or `1440×900` full-screen browser window.
- Clear `localStorage` or start from a fresh **Planner** view so no old plan is locked.
- Optional: have `GEMINI_API_KEY` active for the `Gemini live` badge (deterministic mode also runs every step smoothly with zero broken screens).
- Keep your voice calm, concise, and business-focused—treat the app like a working colleague, not a code walkthrough.

---

## Shot-by-Shot Script (2:00 Total)

### 0:00 – 0:25 · From an Unclear Goal to a First Plan
- **On screen:** Start on the **Planner** tab with the plain-English brief box visible.
- **Action:** Type:
  > `We are launching a lightweight sunscreen for college students and we have ₹10 lakh.`
  Click **Build Plan** and let the animated 3-agent trace (`Trend Scout → Influencer Intel → Campaign Auditor`) finish.
- **Say:**
  > *"Most influencer tools make a brand manager filter spreadsheets before knowing what will work. In Spend It Right, I just state the goal and a ₹10 lakh budget in plain English. Behind one clear plan, three trained specialist agents—Trend Scout, Influencer Intel, and Campaign Auditor—forecast rising topics, predict each creator’s next post with an 80% range, and flag signals to check before booking."*

### 0:25 – 0:55 · Strategy Frontier, Disagreements & Uncertainty
- **On screen:** Stay on **Planner**.
- **Action:**
  1. Point at the **3-Agent Verdict Strip** and the **Strategy Frontier chart**.
  2. Click **Conservative** → **Balanced** → **Growth** dots (or tabs) so the allocation and reserve buffer visibly shift.
  3. Expand one creator row to show the **pre-cutoff post timeline + 80% conformal forecast band** and inline `−` / `+` post steppers.
  4. Briefly highlight one disagreement badge (`Pilot cap` / `Verify`).
- **Say:**
  > *"Instead of one opaque score, I can pick my risk posture straight on the Floor-vs-Upside frontier—Conservative protects the 80% downside floor with a reserve buffer, while Growth backs more upside. Every creator shows their historical posts and a calibrated 80% views range. Where growth and audit signals disagree, the system flags it as a check to run before booking—never an accusation—and offers a Pilot cap, Hold, or Exclude."*

### 0:55 – 1:25 · Push Back in Plain English (Floating Co-Pilot)
- **On screen:** Click the floating robot **Plan Co-Pilot** bubble in the bottom-right corner.
- **Action:**
  1. Ask: `Cut the budget to ₹6L` → show the plan recompute from exact ML numbers.
  2. Ask: `Swap Creator 12 for Creator 04` (pick any currently selected vs unselected creator visible in your table) → show the pinned comparison diff update.
  3. Close or minimize the chat bubble and click **Approve Plan** (or show the locked status + **Copy brief** button).
- **Say:**
  > *"When I push back like a real manager—cutting the budget to ₹6 lakh or swapping one creator for another—the co-pilot doesn’t hallucinate numbers. Every rupee, range, and percentage is recomputed by the server-side ML engine, and the side-by-side diff shows exactly what changed."*

### 1:25 – 2:00 · Honest Proof & Standalone 5-Page Report
- **On screen:** Switch to **Validation**, then **Report**.
- **Action:**
  1. On **Validation**, click one dot on the scatter plot to open the post inspector card, and point to the **80% calibration coverage bar** (`83.2%`), **baseline table** (`86K` Ridge MAE vs `113K` Recent Avg vs `948K` Follower Rule, plus persisted **live Gemini zero-shot baseline** beating zero-shot by `9%`), **largest real forecast misses**, and **₹10L same-budget backtest** (`₹975` vs `₹1,231` CPM — **20.8% lower CPM**).
  2. Switch to **Report** and click **Download 5-page PDF**.
- **Say:**
  > *"We prove it honestly on 95 unseen future posts across 431 anonymized real YouTube uploads—no random shuffling. Our 80% bands hit 83.2% coverage, Ridge beats recent average by 24%, the follower heuristic by 91%, and live Gemini zero-shot guesses by 9%. In the same-budget backtest, it delivered 20.8% lower CPM. We even list our biggest real misses and export a standalone 5-page PDF report ready for leadership."*

---

## Recording Checklist
- [ ] Microphone audio clear, ~130–145 words/minute pace
- [ ] Total length strictly ≤ **2:00**
- [ ] Only anonymized `Creator 01–24` labels appear on screen (zero real creator names/handles)
- [ ] Simulated INR rate cards labeled clearly; audit flags described as checks, never accusations
- [ ] Export video in 1080p/720p MP4 or upload unlisted link for submission form
