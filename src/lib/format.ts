import type { CampaignPlan } from '../../shared/types';

export function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatInrCompact(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)} Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(abs % 100000 === 0 ? 0 : 2)}L`;
  if (abs >= 1000) return `${sign}₹${Math.round(abs / 1000)}K`;
  return `${sign}₹${Math.round(abs)}`;
}

export function formatViews(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}K`;
  return `${Math.round(n)}`;
}

export function formatSignedPct(pct: number): string {
  return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '');
  // Prevent Excel/Sheets formula injection when opening untrusted/edited plan exports
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportPlanToCsv(plan: CampaignPlan) {
  const header = [
    'creator_id',
    'creator_label',
    'archetype',
    'topic',
    'format',
    'posts_booked',
    'unit_fee_inr_simulated',
    'total_spend_inr',
    'budget_share_pct',
    'predicted_views_low_80',
    'predicted_views_point',
    'predicted_views_high_80',
    'predicted_eng_point',
    'lift_vs_usual_pct',
    'certainty',
    'audit_status',
    'arbitration_action',
  ];
  const rows = plan.selected.map((s) =>
    [
      s.creatorId,
      s.creatorLabel,
      s.archetype,
      s.topicLabel,
      s.recommendedFormat,
      s.postsBooked,
      s.unitFeeInr,
      s.totalSpendInr,
      s.budgetSharePct,
      s.predViewsLow,
      s.predViewsPoint,
      s.predViewsHigh,
      s.predEngPoint,
      s.liftVsUsualPct,
      s.certaintyLabel,
      s.auditStatus,
      s.arbitrationAction || 'Standard allocation',
    ].map(escapeCsvCell)
  );
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadTextFile(`${plan.planId.toLowerCase()}_allocation.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportPlanToJson(plan: CampaignPlan) {
  downloadTextFile(`${plan.planId.toLowerCase()}_snapshot.json`, JSON.stringify(plan, null, 2), 'application/json');
}

export function formatPlanBriefText(plan: CampaignPlan): string {
  const mult =
    plan.vsMostFollowed.mostFollowed.predictedViewsPoint > 0
      ? (plan.totals.viewsPoint / plan.vsMostFollowed.mostFollowed.predictedViewsPoint).toFixed(1)
      : null;

  const lines = [
    `Spend It Right — ${plan.planId} (${plan.intent.riskTolerance.toUpperCase()})`,
    `Goal: "${plan.intent.summary}"`,
    `Budget: ${formatInr(plan.totals.allocatedInr)} allocated of ${formatInr(plan.totals.budgetInr)} (${formatInr(plan.totals.reserveInr)} reserve) · ${plan.totals.creatorCount} creators · ${plan.totals.totalPosts} posts`,
    `80% Projected Views: ${formatViews(plan.totals.viewsLow)} – ${formatViews(plan.totals.viewsHigh)} (mid ${formatViews(plan.totals.viewsPoint)})`,
    `Projected Engagements: ${formatViews(plan.totals.engLow)} – ${formatViews(plan.totals.engHigh)} (mid ${formatViews(plan.totals.engPoint)})`,
    `Blended Cost / 1K Views: ${formatInr(plan.totals.costPer1kViewsPoint)}${mult ? ` (${mult}× views vs most-followed baseline)` : ''}`,
    '',
    'Selected Creators (anonymized):',
    ...plan.selected.map(
      (s) =>
        `• ${s.creatorLabel} (${s.recommendedFormat}, ${s.postsBooked} post${s.postsBooked > 1 ? 's' : ''}) — ${formatInrCompact(s.totalSpendInr)} · ${formatViews(s.predViewsLow)}–${formatViews(s.predViewsHigh)} views · ${s.auditStatus === 'clear' ? 'Clear' : 'Verify before booking'}`
    ),
  ];

  if (plan.disagreements.length > 0) {
    lines.push('', `Open Pre-Booking Checks (${plan.disagreements.length}):`);
    for (const d of plan.disagreements) {
      lines.push(`• ${d.creatorLabel}: ${d.currentResolution} (${d.auditorView})`);
    }
  }

  lines.push(
    '',
    `Note: Simulated INR rate cards labeled. Cutoff ${plan.cutoffDate}. Audit flags are checks before booking, never accusations.`
  );
  return lines.join('\n');
}
