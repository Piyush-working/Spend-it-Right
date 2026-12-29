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
  const rows = plan.selected.map((s) => [
    s.creatorId,
    s.creatorLabel,
    `"${s.archetype}"`,
    `"${s.topicLabel}"`,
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
    `"${s.arbitrationAction || 'Standard allocation'}"`,
  ]);
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  downloadTextFile(`${plan.planId.toLowerCase()}_allocation.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportPlanToJson(plan: CampaignPlan) {
  downloadTextFile(`${plan.planId.toLowerCase()}_snapshot.json`, JSON.stringify(plan, null, 2), 'application/json');
}
