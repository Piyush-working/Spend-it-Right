import PDFDocument from 'pdfkit';
import type { CampaignPlan, EngineSnapshot } from '../../shared/types.js';

function inr(n: number): string {
  return `INR ${Math.round(n).toLocaleString('en-IN')}`;
}

function views(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(Math.round(n));
}

function safePdf(text: string): string {
  return String(text || '')
    .replace(/₹/g, 'INR ')
    .replace(/→/g, '->')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/×/g, 'x')
    .replace(/…/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"');
}

function pageHeader(doc: PDFKit.PDFDocument, subtitle: string, pageNum: number) {
  doc.save();
  doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280');
  doc.text(subtitle, 48, 30, { width: 380 });
  doc.text(`Page ${pageNum} of 5`, 440, 30, { width: 107, align: 'right' });
  doc.moveTo(48, 46).lineTo(547, 46).lineWidth(0.75).strokeColor('#E2E5E0').stroke();
  doc.restore();
}

function pageFooter(doc: PDFKit.PDFDocument, text: string) {
  doc.save();
  doc.moveTo(48, 796).lineTo(547, 796).lineWidth(0.5).strokeColor('#ECEFED').stroke();
  doc.font('Helvetica').fontSize(7.5).fillColor('#6B7280');
  doc.text(text, 48, 804, { width: 499, align: 'left', lineBreak: false });
  doc.restore();
}

function sectionTitle(doc: PDFKit.PDFDocument, title: string, y?: number) {
  if (y !== undefined) doc.y = y;
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#111827').text(title, 48);
  doc.moveDown(0.35);
}

export function buildReportPdfBuffer(snapshot: EngineSnapshot, plan?: CampaignPlan | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 60, bottom: 24, left: 48, right: 48 },
      info: {
        Title: 'Spend It Right — 5-Page Campaign Intelligence Report',
        Author: 'Spend It Right',
        Subject: 'AI-Native Creator Campaign Planning & Model Validation',
      },
      autoFirstPage: true,
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const v = snapshot.validation;
    const bt = v.backtest;
    const viewMult =
      bt.mostFollowed.realizedViews > 0
        ? (bt.spendItRight.realizedViews / bt.mostFollowed.realizedViews).toFixed(1)
        : '1.0';
    const bm = snapshot.marketBenchmark;

    // ==================== PAGE 1: Executive Summary ====================
    pageHeader(doc, 'Spend It Right · EnCode UDGAM ’27 × Live2.ai', 1);

    doc.font('Helvetica').fontSize(9).fillColor('#0F5132').text('EXECUTIVE SUMMARY', 48, 72);
    doc.font('Helvetica-Bold').fontSize(26).fillColor('#111827').text(
      'Spend It Right: AI-Native Creator Campaign Co-Pilot',
      48,
      90,
      { width: 499, lineGap: 3 }
    );

    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(10.5).fillColor('#374151').text(
      'Brand managers typically pick creators by filtering large databases, exporting spreadsheets, and committing budget before knowing whether posts will perform. Spend It Right flips that workflow: the manager states a goal and budget in plain language, and three trained specialist agents forecast rising topics, predict post lift with calibrated 80% uncertainty ranges, flag statistical signals to check, and return a defensible allocation plan.',
      { width: 499, lineGap: 3.5 }
    );

    // 3 Metric Cards
    const cardY = 278;
    const cardW = 158;
    const cards = [
      {
        label: '80% Interval Coverage',
        value: `${v.calibration.empiricalCoveragePct}%`,
        sub: 'Held-out future posts (target 80%)',
        accent: '#0F5132',
      },
      {
        label: bt.viewsGainPct >= 0 ? 'Backtest View Advantage' : 'Backtest Efficiency',
        value: bt.viewsGainPct >= 0 ? `${viewMult}x views` : `${inr(bt.spendItRight.costPer1kViews)}`,
        sub:
          bt.viewsGainPct >= 0
            ? `${views(bt.spendItRight.realizedViews)} vs ${views(bt.mostFollowed.realizedViews)} (+${bt.viewsGainPct}%)`
            : `CPM vs ${inr(bt.mostFollowed.costPer1kViews)} most-followed`,
        accent: '#111827',
      },
      {
        label: bt.cpmReductionPct >= 0 ? 'Cost Per 1K Views Saved' : 'CPM vs Most-Followed',
        value: bt.cpmReductionPct >= 0 ? `${bt.cpmReductionPct}%` : `+${Math.abs(bt.cpmReductionPct)}%`,
        sub: `${inr(bt.spendItRight.costPer1kViews)} vs ${inr(bt.mostFollowed.costPer1kViews)} CPM`,
        accent: '#111827',
      },
    ];
    cards.forEach((c, idx) => {
      const x = 48 + idx * (cardW + 12.5);
      doc.roundedRect(x, cardY, cardW, 84, 6).fillAndStroke('#FAFBF9', '#E2E5E0');
      doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280').text(c.label, x + 12, cardY + 14, { width: cardW - 24 });
      doc.font('Helvetica-Bold').fontSize(20).fillColor(c.accent).text(c.value, x + 12, cardY + 32, { width: cardW - 24 });
      doc.font('Helvetica').fontSize(7.5).fillColor('#4B5563').text(c.sub, x + 12, cardY + 60, { width: cardW - 24 });
    });

    // Clear explanation of backtest comparison + mini vector comparison bar
    doc.roundedRect(48, 382, 499, 82, 6).fillAndStroke('#ECF4EF', '#C7E0D1');
    const p1Headline =
      bt.viewsGainPct >= 0
        ? `What "${viewMult}x more views (+${bt.viewsGainPct}%)" means in plain terms`
        : `Same-budget backtest: ${bt.cpmReductionPct}% lower CPM (${inr(bt.spendItRight.costPer1kViews)} vs ${inr(bt.mostFollowed.costPer1kViews)})`;
    const p1Body =
      bt.viewsGainPct >= 0
        ? `On the exact same ${inr(bt.budgetInr)} budget over unseen future posts, spending on ${bt.spendItRight.posts} targeted mid-tier posts generated ${views(bt.spendItRight.realizedViews)} realized views compared with ${views(bt.mostFollowed.realizedViews)} views from buying ${bt.mostFollowed.posts} mega-creator posts.`
        : `In the unseen future window, Spend It Right deployed ${inr(bt.spendItRight.allocatedInr)} across ${bt.spendItRight.posts} clear posts (${views(bt.spendItRight.realizedViews)} views, ${inr(bt.spendItRight.costPer1kViews)} CPM), while Most-Followed spent ${inr(bt.mostFollowed.allocatedInr)} across ${bt.mostFollowed.posts} posts (${views(bt.mostFollowed.realizedViews)} views, ${inr(bt.mostFollowed.costPer1kViews)} CPM). Per rupee spent, Spend It Right outperformed.`;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F5132').text(p1Headline, 60, 392);
    doc.font('Helvetica').fontSize(8.2).fillColor('#1F2937').text(p1Body, 60, 405, { width: 475, lineGap: 1.8 });
    // Vector horizontal bar comparison
    const p1MaxV = Math.max(bt.spendItRight.realizedViews, bt.mostFollowed.realizedViews, 1);
    const p1BarW = 300;
    const p1SirW = Math.max(8, (bt.spendItRight.realizedViews / p1MaxV) * p1BarW);
    const p1MfW = Math.max(8, (bt.mostFollowed.realizedViews / p1MaxV) * p1BarW);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0F5132').text('Spend It Right', 60, 434);
    doc.roundedRect(128, 434, p1BarW, 7, 3).fill('#D5E6DC');
    doc.roundedRect(128, 434, p1SirW, 7, 3).fill('#0F5132');
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0F5132').text(`${views(bt.spendItRight.realizedViews)} views`, 436, 433.5);
    doc.font('Helvetica').fontSize(7.5).fillColor('#4B5563').text('Most-followed', 60, 446);
    doc.roundedRect(128, 446, p1BarW, 7, 3).fill('#D5E6DC');
    doc.roundedRect(128, 446, p1MfW, 7, 3).fill('#6B7280');
    doc.font('Helvetica').fontSize(7.5).fillColor('#4B5563').text(`${views(bt.mostFollowed.realizedViews)} views`, 436, 445.5);

    sectionTitle(doc, 'Core Design Principles', 484);
    const principles = [
      ['Goal-first workflow', 'Starts from a plain sentence (goal + INR budget). Clarifies only choices that change spend.'],
      ['Zero invented numbers', 'Language models parse intent and explain tradeoffs; every rupee, view range, and % comes from the trained server-side ML engine.'],
      ['Three distinct postures', 'Conservative protects the 80% floor & keeps a 12%+ reserve; Balanced optimizes midpoint efficiency; Growth concentrates up to 3 posts on rising upside bets.'],
      ['Privacy & fairness', 'All creator identities are anonymized (Creator 01-N). Outlier engagement flags are framed strictly as pre-booking verification checks.'],
    ];
    let py = doc.y;
    for (const [k, body] of principles) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text(`${k}: `, 48, py, { continued: true, width: 499 });
      doc.font('Helvetica').fontSize(9.5).fillColor('#4B5563').text(body, { lineGap: 2.5 });
      py = doc.y + 8;
    }

    pageFooter(doc, `Spend It Right · Cutoff ${v.cutoffDate} · Anonymized public-schema dataset & CC-BY-4.0 Dexfluence benchmarks`);

    // ==================== PAGE 2: Data, Splits & Market Benchmarks ====================
    doc.addPage();
    pageHeader(doc, 'Data Provenance, Chronological Splits & Benchmarks', 2);

    sectionTitle(doc, 'Dataset & Strict Temporal Split', 68);
    doc.font('Helvetica').fontSize(9.5).fillColor('#4B5563').text(
      safePdf(`${snapshot.datasetLabel}. The engine treats ${v.cutoffDate} as the planning cutoff date, splitting historical posts strictly forward in time with zero random shuffling so future outcomes never leak into training.`),
      48,
      doc.y,
      { width: 499, lineGap: 2.5 }
    );

    // Split table
    const tY = doc.y + 14;
    doc.rect(48, tY, 499, 24).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#374151');
    doc.text('Split Window', 56, tY + 7);
    doc.text('Posts', 225, tY + 7, { width: 55, align: 'right' });
    doc.text('Role in Pipeline', 298, tY + 7, { width: 240 });

    const splitRows = [
      [`Train (through ${v.trainEndDate})`, String(v.trainPosts), 'Fits Ridge regression coefficients in log-lift space'],
      [`Calibration (through ${v.calEndDate})`, String(v.calibrationPosts), 'Computes finite-sample 80% split-conformal quantile'],
      [`Held-out Test (after ${v.cutoffDate})`, String(v.testPosts), 'Evaluates MAE, RMSE, 80% coverage & same-budget backtest'],
    ];
    let ry = tY + 24;
    splitRows.forEach((r, idx) => {
      if (idx === 2) doc.rect(48, ry, 499, 24).fill('#ECF4EF');
      doc.moveTo(48, ry + 24).lineTo(547, ry + 24).lineWidth(0.5).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(idx === 2 ? '#0F5132' : '#111827').text(r[0], 56, ry + 7);
      doc.font('Helvetica').fontSize(8.5).fillColor('#111827').text(r[1], 225, ry + 7, { width: 55, align: 'right' });
      doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(r[2], 298, ry + 7, { width: 240 });
      ry += 24;
    });

    sectionTitle(doc, 'Leakage & Simulation Disclosures', ry + 22);
    for (const cav of v.leakageCaveats) {
      doc.font('Helvetica').fontSize(9).fillColor('#374151').text(safePdf(`•  ${cav}`), 52, doc.y, { width: 492, lineGap: 2 });
      doc.moveDown(0.35);
    }

    sectionTitle(doc, `External Reference: ${bm.sourceName}`, doc.y + 16);
    doc.font('Helvetica').fontSize(8.8).fillColor('#4B5563').text(
      `Source: ${bm.attribution} (${bm.license}, snapshot ${bm.generatedAt}). Aggregate benchmarks cover ${bm.totalIndexedCreators.toLocaleString('en-IN')} indexed Indian creators (${bm.byPlatform.youtube.toLocaleString('en-IN')} YouTube, ${bm.byPlatform.tiktok.toLocaleString('en-IN')} TikTok, ${bm.byPlatform.instagram.toLocaleString('en-IN')} Instagram).`,
      48,
      doc.y,
      { width: 499, lineGap: 2 }
    );

    const bY = doc.y + 12;
    doc.rect(48, bY, 499, 22).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    doc.text('Tier', 56, bY + 7);
    doc.text('Followers', 120, bY + 7);
    doc.text('Reel (INR)', 200, bY + 7, { width: 70, align: 'right' });
    doc.text('YT Integ.', 280, bY + 7, { width: 75, align: 'right' });
    doc.text('Median ER', 370, bY + 7, { width: 65, align: 'right' });
    doc.text('Fake Prev.', 450, bY + 7, { width: 85, align: 'right' });

    let by = bY + 22;
    for (const tier of bm.tiers) {
      doc.moveTo(48, by + 22).lineTo(547, by + 22).lineWidth(0.5).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#111827').text(tier.tierLabel, 56, by + 6);
      doc.font('Helvetica').fontSize(8.5).fillColor('#4B5563').text(tier.followersRange, 120, by + 6);
      doc.text(inr(tier.reelRateInr), 200, by + 6, { width: 70, align: 'right' });
      doc.text(tier.ytIntegrationRateInr ? inr(tier.ytIntegrationRateInr) : '—', 280, by + 6, { width: 75, align: 'right' });
      doc.fillColor('#0F5132').text(`${tier.medianEngRatePct.toFixed(1)}%`, 370, by + 6, { width: 65, align: 'right' });
      doc.fillColor('#92400E').text(`${tier.fakeFollowerPrevalencePct.toFixed(1)}%`, 450, by + 6, { width: 85, align: 'right' });
      by += 22;
    }

    doc.roundedRect(48, by + 16, 499, 54, 6).fillAndStroke('#FEFBF3', '#E8D5A8');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#92400E').text('Mirror quality note (creators.csv)', 60, by + 26);
    doc.font('Helvetica').fontSize(8).fillColor('#4B5563').text(
      safePdf(bm.mirrorAudit.summaryNote),
      60,
      by + 39,
      { width: 475, lineGap: 1.8 }
    );

    pageFooter(doc, 'Zero real creator names or handles are stored anywhere in this report or application.');

    // ==================== PAGE 3: Three-Agent Architecture & Weights ====================
    doc.addPage();
    pageHeader(doc, 'System Design & Three-Agent Architecture', 3);

    sectionTitle(doc, 'Three Specialist Agents, One Decision', 68);

    const agents = [
      {
        name: '1. Trend Scout — Damped Holt Exponential Smoothing',
        body: 'Aggregates pre-cutoff weekly topic median views, applies damped Holt smoothing (alpha=0.48, beta=0.24, phi=0.85), and projects 4-week growth trajectories with uncertainty bands across 8 campaign categories.',
      },
      {
        name: '2. Influencer Intel — Ridge Regression + Split-Conformal Intervals',
        body: 'Predicts log-lift relative to each creator’s prior median using strictly pre-post features (format, Trend Scout growth, recent 3-vs-10 momentum, core topic match, short-reel pacing, sponsored ad load). Split conformal calibration scales interval width by sqrt(1 + 2.2 / (n_comparable + 1)) so low-history creators transparently show wider bands.',
      },
      {
        name: '3. Campaign Auditor — Robust MAD Anomaly Signals',
        body: 'Computes Modified Z-score on engagement-to-view rate, max-to-median spike ratio, comment diversity, weekly posting bursts, and recent ad saturation. Disagreements between growth forecasts and audit flags are surfaced explicitly via Pilot cap, Hold, Include full, or Exclude.',
      },
    ];

    let ay = doc.y + 4;
    for (const ag of agents) {
      doc.roundedRect(48, ay, 499, 76, 6).fillAndStroke('#FAFBF9', '#E2E5E0');
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#0F5132').text(ag.name, 60, ay + 12, { width: 475 });
      doc.font('Helvetica').fontSize(8.8).fillColor('#374151').text(ag.body, 60, ay + 29, { width: 475, lineGap: 2.2 });
      ay += 88;
    }

    sectionTitle(doc, 'Learned Ridge Regression Coefficients', ay + 10);
    doc.font('Helvetica').fontSize(8.5).fillColor('#6B7280').text(
      'Positive weights lift predicted views above the creator’s prior median; negative weights reflect historical discounts.',
      48,
      doc.y
    );

    const wY = doc.y + 10;
    doc.rect(48, wY, 499, 22).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    doc.text('Feature', 56, wY + 7);
    doc.text('Weight', 210, wY + 7, { width: 55, align: 'right' });
    doc.text('Effect Interpretation', 282, wY + 7, { width: 255 });

    let wy = wY + 22;
    for (const w of v.modelWeights) {
      doc.moveTo(48, wy + 22).lineTo(547, wy + 22).lineWidth(0.4).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827').text(safePdf(w.feature), 56, wy + 7, { width: 150 });
      doc.font('Helvetica-Bold').fontSize(8).fillColor(w.weight > 0.02 ? '#0F5132' : w.weight < -0.02 ? '#991B1B' : '#4B5563')
        .text(w.weight > 0 ? `+${w.weight.toFixed(3)}` : w.weight.toFixed(3), 210, wy + 7, { width: 55, align: 'right' });
      doc.font('Helvetica').fontSize(7.8).fillColor('#4B5563').text(safePdf(w.interpretation), 282, wy + 7, { width: 255 });
      wy += 22;
    }

    pageFooter(doc, 'Features exclude raw snapshot follower count from log-lift regression to avoid look-ahead bias.');

    // ==================== PAGE 4: Validation & Actual Worst Misses ====================
    doc.addPage();
    pageHeader(doc, 'Validation Results, Calibration & Real Miss Audit', 4);

    sectionTitle(doc, 'Baseline Comparison (Unseen Future Test Posts)', 68);
    const mY = doc.y + 4;
    doc.rect(48, mY, 499, 22).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    doc.text('Method', 56, mY + 7);
    doc.text('MAE', 285, mY + 7, { width: 55, align: 'right' });
    doc.text('RMSE', 345, mY + 7, { width: 55, align: 'right' });
    doc.text('Med APE', 410, mY + 7, { width: 55, align: 'right' });
    doc.text('R2', 480, mY + 7, { width: 55, align: 'right' });

    let my = mY + 22;
    v.modelComparison.forEach((m, idx) => {
      if (idx === 0) doc.rect(48, my, 499, 24).fill('#ECF4EF');
      doc.moveTo(48, my + 24).lineTo(547, my + 24).lineWidth(0.5).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#111827').text(m.name, 56, my + 7, { width: 225 });
      doc.font('Helvetica').fontSize(8.2).text(views(m.maeViews), 285, my + 7, { width: 55, align: 'right' });
      doc.text(views(m.rmseViews), 345, my + 7, { width: 55, align: 'right' });
      doc.text(`${m.medianApePct}%`, 410, my + 7, { width: 55, align: 'right' });
      doc.text(String(m.rSquared), 480, my + 7, { width: 55, align: 'right' });
      my += 24;
    });

    sectionTitle(doc, '80% Conformal Calibration Breakdown', my + 20);
    doc.font('Helvetica').fontSize(9).fillColor('#374151').text(
      `Empirical coverage: ${v.calibration.empiricalCoveragePct}% (nominal target 80%). ${v.calibration.belowLowPct}% of test posts landed below the lower bound and ${v.calibration.aboveHighPct}% broke above the upper bound. Average relative band width: ${v.calibration.avgRelativeWidthPct}%.`,
      48,
      doc.y,
      { width: 499, lineGap: 2.2 }
    );

    // Vector 80% coverage gauge bar with target tick
    const gY = doc.y + 8;
    const gW = 499;
    const covFillW = Math.max(4, Math.min(gW, (v.calibration.empiricalCoveragePct / 100) * gW));
    const targetX = 48 + 0.8 * gW;
    doc.roundedRect(48, gY, gW, 9, 4).fill('#ECEFED');
    doc.roundedRect(48, gY, covFillW, 9, 4).fill('#0F5132');
    doc.moveTo(targetX, gY - 3).lineTo(targetX, gY + 12).lineWidth(1.5).strokeColor('#111827').stroke();
    doc.font('Helvetica').fontSize(7.2).fillColor('#6B7280').text('0%', 48, gY + 12);
    doc.font('Helvetica-Bold').fontSize(7.2).fillColor('#111827').text('80% target', targetX - 24, gY + 12, { width: 50, align: 'center' });
    doc.font('Helvetica').fontSize(7.2).fillColor('#6B7280').text('100%', 520, gY + 12, { width: 27, align: 'right' });

    const fmtY = gY + 26;
    doc.rect(48, fmtY, 499, 20).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
    doc.text('Segment / Format', 56, fmtY + 6);
    doc.text('Test Posts', 240, fmtY + 6, { width: 65, align: 'right' });
    doc.text('Coverage', 320, fmtY + 6, { width: 65, align: 'right' });
    doc.text('Status Note', 405, fmtY + 6, { width: 135 });

    let fy = fmtY + 20;
    for (const tier of v.calibration.bySampleTier) {
      doc.moveTo(48, fy + 20).lineTo(547, fy + 20).lineWidth(0.4).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#111827').text(safePdf(tier.tier), 56, fy + 6);
      doc.font('Helvetica').fontSize(8).fillColor('#4B5563').text(String(tier.count), 240, fy + 6, { width: 65, align: 'right' });
      doc.fillColor('#0F5132').text(`${tier.coveragePct}%`, 320, fy + 6, { width: 65, align: 'right' });
      doc.fillColor('#4B5563').text(`Avg width ${tier.avgWidthPct}%`, 405, fy + 6, { width: 135 });
      fy += 20;
    }
    for (const f of v.calibration.byFormat) {
      const note = safePdf(f.statusNote);
      const rowH = note.length > 26 ? 26 : 20;
      doc.moveTo(48, fy + rowH).lineTo(547, fy + rowH).lineWidth(0.4).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica').fontSize(8).fillColor('#374151').text(f.format.charAt(0).toUpperCase() + f.format.slice(1), 56, fy + 6);
      doc.text(String(f.count), 240, fy + 6, { width: 65, align: 'right' });
      doc.text(`${f.coveragePct}%`, 320, fy + 6, { width: 65, align: 'right' });
      doc.fillColor('#6B7280').text(note, 405, fy + 5, { width: 138, lineGap: 1 });
      fy += rowH;
    }

    sectionTitle(doc, 'Largest Individual Forecast Misses (Held-Out Test)', fy + 16);
    doc.font('Helvetica').fontSize(8.2).fillColor('#6B7280').text(
      'Showing the real worst percentage errors on unseen posts so reviewers can inspect where the model falls short.',
      48,
      doc.y
    );

    const wMY = doc.y + 8;
    doc.rect(48, wMY, 499, 20).fill('#FAFBF9');
    doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#374151');
    doc.text('Creator / Date', 56, wMY + 6);
    doc.text('Format', 165, wMY + 6);
    doc.text('Predicted 80%', 225, wMY + 6, { width: 85, align: 'right' });
    doc.text('Actual', 320, wMY + 6, { width: 50, align: 'right' });
    doc.text('Error', 378, wMY + 6, { width: 45, align: 'right' });
    doc.text('Likely Driver', 432, wMY + 6, { width: 112 });

    let wmy = wMY + 20;
    for (const wm of v.worstMisses.slice(0, 6)) {
      doc.moveTo(48, wmy + 26).lineTo(547, wmy + 26).lineWidth(0.4).strokeColor('#ECEFED').stroke();
      doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#111827').text(safePdf(wm.creatorLabel), 56, wmy + 5);
      doc.font('Helvetica').fontSize(7.2).fillColor('#6B7280').text(wm.postDate, 56, wmy + 14);
      doc.font('Helvetica').fontSize(7.8).fillColor('#374151').text(wm.format, 165, wmy + 9);
      doc.text(`${views(wm.predictedLow)}-${views(wm.predictedHigh)}`, 225, wmy + 9, { width: 85, align: 'right' });
      doc.font('Helvetica-Bold').text(views(wm.actualViews), 320, wmy + 9, { width: 50, align: 'right' });
      doc.fillColor(wm.direction === 'under_predicted' ? '#0F5132' : '#991B1B')
        .text(`${wm.errorPct > 0 ? '+' : ''}${wm.errorPct}%`, 378, wmy + 9, { width: 45, align: 'right' });
      doc.font('Helvetica').fontSize(7.1).fillColor('#4B5563').text(safePdf(wm.reasonHint), 432, wmy + 5, { width: 112, lineGap: 1 });
      wmy += 26;
    }

    pageFooter(doc, 'All error counts recompute automatically whenever a custom post-level CSV dataset is uploaded.');

    // ==================== PAGE 5: Active Plan, Rollout & Decision Limits ====================
    doc.addPage();
    pageHeader(doc, 'Active Campaign Plan, Rollout & Decision Limits', 5);

    if (plan) {
      sectionTitle(doc, `Active Plan Snapshot (${plan.planId} · ${plan.intent.riskTolerance.toUpperCase()})`, 68);
      doc.font('Helvetica').fontSize(9).fillColor('#374151').text(
        safePdf(`Goal: "${plan.intent.summary}" — Allocated ${inr(plan.totals.allocatedInr)} of ${inr(plan.totals.budgetInr)} (${inr(plan.totals.reserveInr)} reserve) across ${plan.totals.creatorCount} creators (${plan.totals.totalPosts} posts). Expected views: ${views(plan.totals.viewsLow)}-${views(plan.totals.viewsHigh)} (midpoint ${views(plan.totals.viewsPoint)}).`),
        48,
        doc.y,
        { width: 499, lineGap: 2 }
      );

      // Vector segmented allocation bar
      const allocBarY = doc.y + 8;
      const allocBarW = 499;
      const safeBudget = Math.max(1, plan.totals.budgetInr);
      const palette = ['#0F5132', '#1B6B44', '#2C8256', '#469A6E', '#67B089', '#8CC5A6'];
      let bx = 48;
      plan.selected.forEach((row, idx) => {
        const segW = Math.max(2, (row.totalSpendInr / safeBudget) * allocBarW);
        doc.rect(bx, allocBarY, Math.min(segW - 1, 547 - bx), 8).fill(row.auditStatus !== 'clear' ? '#D97706' : palette[idx % palette.length]);
        bx += segW;
      });
      if (plan.totals.reserveInr > 0 && bx < 547) {
        doc.rect(bx, allocBarY, 547 - bx, 8).fill('#DFE3DE');
      }

      const pY = allocBarY + 18;
      doc.rect(48, pY, 499, 20).fill('#FAFBF9');
      doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#374151');
      doc.text('Creator', 56, pY + 6);
      doc.text('Format', 148, pY + 6);
      doc.text('Posts', 218, pY + 6, { width: 32, align: 'right' });
      doc.text('Spend', 258, pY + 6, { width: 78, align: 'right' });
      doc.text('80% Views Range', 348, pY + 6, { width: 95, align: 'right' });
      doc.text('Check', 460, pY + 6, { width: 80, align: 'right' });

      let rry = pY + 20;
      for (const row of plan.selected.slice(0, 14)) {
        doc.moveTo(48, rry + 18).lineTo(547, rry + 18).lineWidth(0.4).strokeColor('#ECEFED').stroke();
        doc.font('Helvetica-Bold').fontSize(7.8).fillColor('#111827').text(safePdf(row.creatorLabel), 56, rry + 5);
        doc.font('Helvetica').fontSize(7.8).fillColor('#4B5563').text(row.recommendedFormat, 148, rry + 5);
        doc.text(String(row.postsBooked), 218, rry + 5, { width: 32, align: 'right' });
        doc.text(inr(row.totalSpendInr), 258, rry + 5, { width: 78, align: 'right' });
        doc.text(`${views(row.predViewsLow)}-${views(row.predViewsHigh)}`, 348, rry + 5, { width: 95, align: 'right' });
        doc.fillColor(row.auditStatus === 'clear' ? '#0F5132' : '#92400E')
          .text(row.auditStatus === 'clear' ? 'Clear' : 'Verify', 460, rry + 5, { width: 80, align: 'right' });
        rry += 18;
      }

      doc.y = rry + 18;

      if (plan.rolloutPhases.length > 0 && doc.y < 600) {
        sectionTitle(doc, 'Phased Rollout & Gate Conditions', doc.y);
        const phaseStartY = doc.y + 2;
        const boxW = 243;
        plan.rolloutPhases.slice(0, 4).forEach((ph, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          const x = 48 + col * (boxW + 13);
          const y = phaseStartY + row * 68;
          if (y + 62 > 700) return;
          doc.roundedRect(x, y, boxW, 60, 5).fillAndStroke('#FAFBF9', '#E2E5E0');
          doc.font('Helvetica-Bold').fontSize(8.2).fillColor('#111827').text(safePdf(ph.phase), x + 10, y + 8, { width: 145 });
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#0F5132').text(inr(ph.spendInr), x + 158, y + 8, { width: 75, align: 'right' });
          doc.font('Helvetica').fontSize(7.1).fillColor('#6B7280').text(safePdf(`${ph.windowLabel} · ${ph.postCount} posts`), x + 10, y + 20, { width: boxW - 20 });
          doc.font('Helvetica').fontSize(7.3).fillColor('#374151').text(safePdf(ph.focus), x + 10, y + 31, { width: boxW - 20, height: 15, ellipsis: true });
          doc.font('Helvetica').fontSize(6.9).fillColor('#6B7280').text(safePdf(`Gate: ${ph.gateCondition}`), x + 10, y + 45, { width: boxW - 20, height: 12, ellipsis: true });
        });
        doc.y = phaseStartY + Math.ceil(Math.min(plan.rolloutPhases.length, 4) / 2) * 68 + 8;
      }

      if (doc.y < 710) {
        const colY = doc.y + 4;
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text('What Was Traded Off', 48, colY, { width: 240 });
        doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text('What Could Prove This Wrong', 307, colY, { width: 240 });

        let ly = colY + 16;
        for (const item of plan.tradeoffsGivenUp.slice(0, 3)) {
          if (ly > 760) break;
          doc.font('Helvetica').fontSize(7.8).fillColor('#4B5563').text(safePdf(`• ${item}`), 48, ly, { width: 240, lineGap: 1.5 });
          ly = doc.y + 4;
        }
        let ryCol = colY + 16;
        for (const item of plan.falsificationChecks.slice(0, 3)) {
          if (ryCol > 760) break;
          doc.font('Helvetica').fontSize(7.8).fillColor('#4B5563').text(safePdf(`• ${item}`), 307, ryCol, { width: 240, lineGap: 1.5 });
          ryCol = doc.y + 4;
        }
      }
    } else {
      sectionTitle(doc, 'Active Plan & Known Model Limits', 68);
      doc.font('Helvetica').fontSize(9.5).fillColor('#4B5563').text(
        'No campaign plan is currently active. Generate a plan in the Planner tab to embed the creator-by-creator allocation table, rollout gates, and specific tradeoffs here.',
        48,
        doc.y,
        { width: 499, lineGap: 2.5 }
      );
      sectionTitle(doc, 'Known Failure Modes & Limits', doc.y + 20);
      for (const fm of v.failureModes) {
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#111827').text(safePdf(`${fm.title} (${fm.metric})`), 48, doc.y, { width: 499 });
        doc.font('Helvetica').fontSize(8.3).fillColor('#4B5563').text(safePdf(fm.explanation), 48, doc.y + 1, { width: 499, lineGap: 2 });
        doc.moveDown(0.6);
      }
    }

    pageFooter(doc, `Generated ${new Date().toISOString().slice(0, 10)} · Spend It Right · Creator identities anonymized.`);

    doc.end();
  });
}
