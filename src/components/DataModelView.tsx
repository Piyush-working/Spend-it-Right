import React, { useRef, useState } from 'react';
import { Download, ExternalLink, Loader2, Plus, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import type { EngineSnapshot, TopicId } from '../../shared/types';
import { formatInr, formatSignedPct } from '../lib/format';
import { DivergingWeightBar, Sparkline, TrendForecastChart } from './Charts';

interface DataModelViewProps {
  snapshot: EngineSnapshot;
  onSnapshotUpdated: (next: EngineSnapshot) => void;
}

export function DataModelView({ snapshot, onSnapshotUpdated }: DataModelViewProps) {
  const [selectedTopicId, setSelectedTopicId] = useState<TopicId>(snapshot.trends[0]?.topicId || 'skincare_uv');
  const [uploading, setUploading] = useState(false);
  const [fetchingYt, setFetchingYt] = useState(false);
  const [ytQueryInput, setYtQueryInput] = useState(
    'sunscreen review india college, minimalist skincare routine, cold brew coffee recipe india, budget sneaker review india'
  );
  const [uploadMsg, setUploadMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const uploadModeRef = useRef<'replace' | 'merge'>('replace');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const activeTrend = snapshot.trends.find((t) => t.topicId === selectedTopicId) || snapshot.trends[0];

  const triggerUpload = (mode: 'replace' | 'merge') => {
    uploadModeRef.current = mode;
    fileRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    if (selectedFiles.length === 0) return;
    const mode = uploadModeRef.current;
    setUploading(true);
    setUploadMsg(null);
    try {
      const payloadFiles = await Promise.all(
        selectedFiles.map(async (file) => ({
          fileName: file.name,
          csvText: await file.text(),
        }))
      );
      const res = await fetch('/api/data/upload-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: payloadFiles, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'CSV training failed.');
      onSnapshotUpdated(data.snapshot);
      const summary = data.snapshot.lastUploadSummary;
      const dedupeNote =
        summary && summary.rowsDeduplicated > 0 ? `, ${summary.rowsDeduplicated} duplicate rows removed` : '';
      const skipNote =
        summary && summary.rowsSkipped > 0 ? `, ${summary.rowsSkipped} invalid rows skipped` : '';
      setUploadMsg({
        type: 'ok',
        text: `Retrained Trend Scout, Influencer Intel, and Campaign Auditor on ${data.snapshot.postCount} anonymized posts across ${data.snapshot.creatorCount} creators (${selectedFiles.length} file${selectedFiles.length > 1 ? 's' : ''} ${mode === 'merge' ? 'merged' : 'loaded'}${dedupeNote}${skipNote}).`,
      });
    } catch (err) {
      setUploadMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to parse CSV.',
      });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleFetchYouTube = async (mode: 'replace' | 'merge') => {
    setFetchingYt(true);
    setUploadMsg(null);
    try {
      const queries = ytQueryInput
        .split(',')
        .map((q) => q.trim())
        .filter(Boolean);
      const res = await fetch('/api/data/fetch-youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queries, regionCode: 'IN', maxChannels: 12, videosPerChannel: 12, mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not fetch YouTube data.');
      onSnapshotUpdated(data.snapshot);
      setUploadMsg({
        type: 'ok',
        text: `Fetched ${data.videosFetched} dated public videos across ${data.channelsFetched} anonymized channels (region ${data.regionCode}) and retrained all 3 agents live.`,
      });
    } catch (err) {
      setUploadMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'YouTube Data API fetch failed.',
      });
    } finally {
      setFetchingYt(false);
    }
  };

  const handleResetBenchmark = async () => {
    setUploading(true);
    setUploadMsg(null);
    try {
      const res = await fetch('/api/data/reset', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reset failed.');
      onSnapshotUpdated(data.snapshot);
      setUploadMsg({ type: 'ok', text: 'Restored default 24-creator reproducible benchmark dataset.' });
    } catch (err) {
      setUploadMsg({ type: 'err', text: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setUploading(false);
    }
  };

  const bm = snapshot.marketBenchmark;
  const uploadSummary = snapshot.lastUploadSummary;

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-6 sm:py-10 animate-rise space-y-10 sm:space-y-12">
      {/* Header + CSV Retraining */}
      <div className="flex flex-col gap-5 border-b border-[#E2E5E0] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#6B7280]">
            Active dataset · {snapshot.creatorCount} anonymized creators · {snapshot.postCount} posts
          </p>
          <h1 className="mt-2 font-display text-[clamp(1.9rem,3vw,2.5rem)] leading-[1.12] tracking-[-0.02em] text-[#111827]">
            Inside the three agents & dataset
          </h1>
          <p className="mt-2 text-sm text-[#4B5563]">{snapshot.datasetLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href="/api/data/sample-csv"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:border-[#CBD1C9] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Sample CSV
          </a>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => triggerUpload('replace')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B3D26] disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload CSV(s)
          </button>
          {snapshot.isCustomDataset && (
            <>
              <button
                type="button"
                disabled={uploading}
                onClick={() => triggerUpload('merge')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#0F5132]/30 bg-[#ECF4EF] px-3.5 py-2 text-xs font-medium text-[#0F5132] hover:bg-[#DCECE2] disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                Add & merge CSV(s)
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={handleResetBenchmark}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E2E5E0] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:border-[#CBD1C9] whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore benchmark
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live API Connection & YouTube Data Fetcher */}
      <section className="rounded-xl border border-[#DCE1DA] bg-white p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-[#111827]">Live API data &amp; Gemini status</p>
            <p className="mt-0.5 text-[11.5px] text-[#4B5563]">
              Pull real dated public video posts from YouTube Data API v3 (auto-anonymized to Creator 01–N) and retrain all 3 agents live.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                snapshot.aiConfigured ? 'bg-[#ECF4EF] text-[#0F5132]' : 'bg-[#F1F3F0] text-[#4B5563]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${snapshot.aiConfigured ? 'bg-[#0F5132]' : 'bg-[#6B7280]'}`} />
              Gemini {snapshot.aiConfigured ? 'connected' : 'not set'}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                snapshot.youtubeConfigured ? 'bg-[#ECF4EF] text-[#0F5132]' : 'bg-[#F1F3F0] text-[#4B5563]'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${snapshot.youtubeConfigured ? 'bg-[#0F5132]' : 'bg-[#6B7280]'}`} />
              YouTube Data API {snapshot.youtubeConfigured ? 'connected' : 'not set'}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={ytQueryInput}
            onChange={(e) => setYtQueryInput(e.target.value)}
            placeholder="Comma-separated search topics (e.g. sunscreen review india, cold brew recipe)"
            className="min-w-0 flex-1 rounded-lg border border-[#E2E5E0] bg-[#FAFBF9] px-3 py-2 text-xs text-[#111827] placeholder:text-[#6B7280] focus:border-[#0F5132] focus:bg-white focus:outline-none"
          />
          <button
            type="button"
            disabled={fetchingYt || !snapshot.youtubeConfigured}
            onClick={() => handleFetchYouTube('replace')}
            className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F5132] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B3D26] disabled:opacity-45 whitespace-nowrap"
          >
            {fetchingYt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Pull YouTube posts &amp; retrain
          </button>
        </div>
      </section>

      {uploadMsg && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs leading-relaxed ${
            uploadMsg.type === 'ok'
              ? 'border-[#B6DAC4] bg-[#ECF4EF] text-[#0F5132]'
              : 'border-[#F5C6C6] bg-[#FDF2F2] text-[#991B1B]'
          }`}
        >
          {uploadMsg.text}
        </div>
      )}

      {uploadSummary && snapshot.isCustomDataset && (
        <div className="rounded-xl border border-[#E2E5E0] bg-[#FAFBF9] p-4 sm:p-5 text-xs text-[#4B5563]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium text-[#111827]">
              Merged {uploadSummary.fileNames.length} file{uploadSummary.fileNames.length > 1 ? 's' : ''} ·{' '}
              {uploadSummary.rowsAccepted} unique posts · {uploadSummary.anonymizedCreatorCount} anonymized creators
            </p>
            <span className="font-mono text-[11px] tabular-nums text-[#6B7280]">
              {uploadSummary.dateRange.start} → {uploadSummary.dateRange.end}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-[#6B7280]">
            Files: {uploadSummary.fileNames.join(', ')}
            {Object.keys(uploadSummary.detectedColumns).length > 0 && (
              <>
                {' · '}Auto-mapped columns:{' '}
                {Object.entries(uploadSummary.detectedColumns)
                  .slice(0, 6)
                  .map(([k, v]) => `${v} → ${k}`)
                  .join(', ')}
              </>
            )}
          </p>
        </div>
      )}

      {/* Agent 1: Trend Scout */}
      <section>
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="font-display text-2xl text-[#111827]">Trend Scout · 4-week damped Holt forecast</h2>
          <span className="text-xs text-[#6B7280]">Click any topic to inspect its trajectory and forecast band</span>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 divide-y divide-[#ECEFED] rounded-xl border border-[#E2E5E0] bg-white">
            {snapshot.trends.map((t) => {
              const active = t.topicId === activeTrend?.topicId;
              return (
                <button
                  key={t.topicId}
                  type="button"
                  onClick={() => setSelectedTopicId(t.topicId)}
                  className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors ${
                    active ? 'bg-[#ECF4EF]/65' : 'hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <p className="text-sm font-medium text-[#111827] truncate">{t.label}</p>
                    <p className="text-[11px] text-[#6B7280]">
                      {t.currentWeeklyVolume} pre-cutoff posts · {t.confidenceLabel} confidence
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="hidden sm:block">
                      <Sparkline
                        values={t.historicalWeekly.slice(-10).map((d) => d.index)}
                        tone={t.momentumState === 'rising' ? 'emerald' : t.momentumState === 'cooling' ? 'crimson' : 'slate'}
                        width={54}
                        height={20}
                      />
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums min-w-[54px]">
                      <span
                        className={
                          t.momentumState === 'rising'
                            ? 'font-medium text-[#0F5132]'
                            : t.momentumState === 'cooling'
                              ? 'text-[#991B1B]'
                              : 'text-[#4B5563]'
                        }
                      >
                        {formatSignedPct(t.forecastGrowthPct)}
                      </span>
                      <div className="font-sans text-[11px] capitalize text-[#6B7280]">{t.momentumState}</div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {activeTrend && (
            <div className="lg:col-span-7 rounded-xl border border-[#E2E5E0] bg-white p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-[#111827]">{activeTrend.label}</h3>
                  <p className="mt-0.5 text-xs text-[#6B7280]">Indexed weekly median views (start baseline = 100)</p>
                </div>
                <span
                  className={`font-mono text-sm font-medium tabular-nums ${
                    activeTrend.momentumState === 'rising'
                      ? 'text-[#0F5132]'
                      : activeTrend.momentumState === 'cooling'
                        ? 'text-[#991B1B]'
                        : 'text-[#4B5563]'
                  }`}
                >
                  {formatSignedPct(activeTrend.forecastGrowthPct)} projected (4 wk)
                </span>
              </div>
              <div className="mt-4">
                <TrendForecastChart trend={activeTrend} />
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#4B5563]">{activeTrend.note}</p>
            </div>
          )}
        </div>
      </section>

      {/* Agent 2: Influencer Intel Learned Weights */}
      <section className="border-t border-[#E2E5E0] pt-10">
        <h2 className="font-display text-2xl text-[#111827]">Influencer Intel · Learned Ridge regression weights</h2>
        <p className="mt-1 text-sm text-[#4B5563]">
          Target variable is log-lift over each creator’s prior median views, so the model learns what makes a post beat
          their own baseline rather than simply favoring large follower counts.
        </p>

        <div className="mt-5 overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white card-elevated">
          {(() => {
            const maxAbs = Math.max(...snapshot.validation.modelWeights.map((x) => Math.abs(x.weight)), 0.1);
            return (
              <table className="w-full min-w-[660px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                    <th className="py-3 pl-5 pr-3 font-medium">Pre-post feature</th>
                    <th className="py-3 px-3 text-center font-medium">Direction & magnitude</th>
                    <th className="py-3 px-3 text-right font-medium">Weight</th>
                    <th className="py-3 pl-3 pr-5 font-medium">Plain-language effect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECEFED]">
                  {snapshot.validation.modelWeights.map((w) => (
                    <tr key={w.feature}>
                      <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">{w.feature}</td>
                      <td className="py-2.5 px-3 w-[160px]">
                        <DivergingWeightBar weight={w.weight} maxAbs={maxAbs} />
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                          w.weight > 0.02 ? 'text-[#0F5132]' : w.weight < -0.02 ? 'text-[#991B1B]' : 'text-[#4B5563]'
                        }`}
                      >
                        {w.weight > 0 ? `+${w.weight.toFixed(3)}` : w.weight.toFixed(3)}
                      </td>
                      <td className="py-2.5 pl-3 pr-5 text-[#4B5563]">{w.interpretation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          })()}
        </div>
      </section>

      {/* Agent 3: Campaign Auditor Matrix */}
      <section className="border-t border-[#E2E5E0] pt-10">
        <h2 className="font-display text-2xl text-[#111827]">Campaign Auditor · Pre-booking signal checks</h2>
        <p className="mt-1 text-sm text-[#4B5563]">
          Flags highlight statistical outliers worth verifying before spend is committed—never accusations of misconduct.
        </p>

        <div className="mt-5 md:hidden space-y-3">
          {snapshot.audits.map((a) => (
            <div
              key={a.creatorId}
              className={`rounded-xl border border-[#E2E5E0] p-4 ${
                a.status !== 'clear' ? 'bg-[#FEFBF3]/70' : 'bg-white'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium text-[#111827]">{a.creatorLabel}</div>
                  <div className="text-xs text-[#6B7280]">{a.archetype}</div>
                </div>
                <span
                  className={`text-xs font-medium ${
                    a.status === 'clear'
                      ? 'text-[#0F5132]'
                      : a.status === 'verify'
                        ? 'text-[#92400E]'
                        : 'text-[#991B1B]'
                  }`}
                >
                  {a.status === 'clear' ? 'Clear' : a.status === 'verify' ? 'Verify' : 'Flag'}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 border-t border-[#ECEFED] pt-2.5 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[#6B7280]">Eng</div>
                  <div className="text-[#111827]">{a.engViewRatio}%</div>
                </div>
                <div>
                  <div className="font-sans text-[#6B7280]">MAD Z</div>
                  <div className="text-[#111827]">{a.engViewZScore}</div>
                </div>
                <div>
                  <div className="font-sans text-[#6B7280]">Spike</div>
                  <div className="text-[#111827]">{a.spikeKurtosisRatio}×</div>
                </div>
                <div>
                  <div className="font-sans text-[#6B7280]">Variety</div>
                  <div className="text-[#111827]">{Math.round(a.commentDiversity * 100)}%</div>
                </div>
              </div>
              <p className="mt-2.5 text-xs text-[#4B5563]">
                {a.flags.length > 0 ? a.flags[0] : 'Consistent organic baseline'}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-5 hidden md:block overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                <th className="py-3 pl-5 pr-3 font-medium">Creator</th>
                <th className="py-3 px-3 font-medium">Status</th>
                <th className="py-3 px-3 text-right font-medium">Eng/View</th>
                <th className="py-3 px-3 text-right font-medium">MAD Z</th>
                <th className="py-3 px-3 text-right font-medium">Spike ratio</th>
                <th className="py-3 px-3 text-right font-medium">Comment var.</th>
                <th className="py-3 pl-3 pr-5 font-medium">Signal note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFED]">
              {snapshot.audits.map((a) => (
                <tr key={a.creatorId} className={a.status !== 'clear' ? 'bg-[#FEFBF3]/60' : ''}>
                  <td className="py-3 pl-5 pr-3">
                    <span className="font-medium text-[#111827]">{a.creatorLabel}</span>
                    <div className="text-[11px] text-[#6B7280]">{a.archetype}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={
                        a.status === 'clear'
                          ? 'text-[#0F5132]'
                          : a.status === 'verify'
                            ? 'font-medium text-[#92400E]'
                            : 'font-medium text-[#991B1B]'
                      }
                    >
                      {a.status === 'clear' ? 'Clear' : a.status === 'verify' ? 'Verify' : 'Flag'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111827]">{a.engViewRatio}%</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#4B5563]">{a.engViewZScore}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#4B5563]">{a.spikeKurtosisRatio}×</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#4B5563]">
                    {Math.round(a.commentDiversity * 100)}%
                  </td>
                  <td className="py-3 pl-3 pr-5 text-[#4B5563]">
                    {a.flags.length > 0 ? a.flags[0] : 'Consistent organic baseline'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Public Market Benchmark: Dexfluence Indian Creator Index (CC-BY 4.0) */}
      <section className="border-t border-[#E2E5E0] pt-10 space-y-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-[#6B7280]">
              External reference · {bm.license} · Snapshot {bm.generatedAt}
            </p>
            <h2 className="mt-1 font-display text-2xl text-[#111827]">{bm.sourceName}</h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Real India market rate cards, engagement medians, and fake-follower prevalence across{' '}
              <span className="font-mono tabular-nums text-[#111827]">
                {bm.totalIndexedCreators.toLocaleString('en-IN')}
              </span>{' '}
              indexed accounts ({bm.byPlatform.youtube.toLocaleString('en-IN')} YouTube ·{' '}
              {bm.byPlatform.tiktok.toLocaleString('en-IN')} TikTok · {bm.byPlatform.instagram.toLocaleString('en-IN')}{' '}
              Instagram). Used as a pricing & quality benchmark—never mixed into post-level temporal training splits.
            </p>
          </div>
          <a
            href={bm.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F5132] hover:underline shrink-0"
          >
            Hugging Face source
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        {/* Tier Benchmarks: Mobile Cards */}
        <div className="md:hidden space-y-3">
          {bm.tiers.map((tier) => (
            <div key={tier.tierKey} className="rounded-xl border border-[#E2E5E0] bg-white p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium text-[#111827]">{tier.tierLabel}</span>
                <span className="font-mono text-xs tabular-nums text-[#6B7280]">{tier.followersRange}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#ECEFED] pt-2.5 text-xs font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[11px] text-[#6B7280]">Reel rate</div>
                  <div className="text-[#111827]">{formatInr(tier.reelRateInr)}</div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#6B7280]">YT integration</div>
                  <div className="text-[#111827]">
                    {tier.ytIntegrationRateInr ? formatInr(tier.ytIntegrationRateInr) : '—'}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#6B7280]">Median ER (Top Q)</div>
                  <div className="text-[#0F5132]">
                    {tier.medianEngRatePct.toFixed(1)}% ({tier.topQuartileEngRatePct.toFixed(1)}%)
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-[#6B7280]">Fake-follower prev.</div>
                  <div className="text-[#92400E]">{tier.fakeFollowerPrevalencePct.toFixed(1)}%</div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Tier Benchmarks: Desktop Table */}
        <div className="hidden md:block overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                <th className="py-3 pl-5 pr-3 font-medium">Creator tier</th>
                <th className="py-3 px-3 font-medium">Followers</th>
                <th className="py-3 px-3 text-right font-medium">Reel (INR)</th>
                <th className="py-3 px-3 text-right font-medium">YT integration</th>
                <th className="py-3 px-3 text-right font-medium">Median ER</th>
                <th className="py-3 px-3 text-right font-medium">Top-quartile ER</th>
                <th className="py-3 pl-3 pr-5 text-right font-medium">Fake-follower prev.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFED]">
              {bm.tiers.map((tier) => (
                <tr key={tier.tierKey}>
                  <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">{tier.tierLabel}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-[#4B5563]">{tier.followersRange}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#111827]">
                    {formatInr(tier.reelRateInr)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4B5563]">
                    {tier.ytIntegrationRateInr ? formatInr(tier.ytIntegrationRateInr) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#0F5132]">
                    {tier.medianEngRatePct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#4B5563]">
                    {tier.topQuartileEngRatePct.toFixed(1)}%
                  </td>
                  <td className="py-2.5 pl-3 pr-5 text-right font-mono tabular-nums text-[#92400E]">
                    {tier.fakeFollowerPrevalencePct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Niche, Regional Language & Cities Strip */}
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-[#E2E5E0] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#111827]">Fastest-growing Indian niches (QoQ)</h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">Share of indexed creators & quarterly growth rate</p>
            <div className="mt-4 divide-y divide-[#ECEFED] text-xs">
              {bm.nicheGrowthQoq.slice(0, 7).map((n) => (
                <div key={n.niche} className="flex items-center justify-between py-2">
                  <span className="font-medium text-[#111827]">
                    {n.niche} <span className="font-normal text-[#6B7280]">({n.sharePct}% share)</span>
                  </span>
                  <span className="font-mono tabular-nums text-[#0F5132]">+{n.growthQoqPct}% QoQ</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E5E0] bg-white p-5 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">Regional language growth (QoQ)</h3>
              <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
                {bm.regionalLanguageGrowthQoq.slice(0, 6).map((lang) => (
                  <div key={lang.language} className="flex items-center justify-between border-b border-[#ECEFED] pb-1.5">
                    <span className="text-[#111827]">{lang.language}</span>
                    <span className="font-mono tabular-nums text-[#0F5132]">+{lang.growthQoqPct}%</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">Top creator cities</h3>
              <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
                {bm.topCities.map((c) => (
                  <div key={c.city} className="flex items-center justify-between">
                    <span className="text-[#4B5563]">{c.city}</span>
                    <span className="font-mono tabular-nums text-[#111827]">{c.sharePct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Honest Mirror Quality Audit */}
        <div className="rounded-xl border border-[#E8D5A8] bg-[#FEFBF3] p-5 text-xs leading-relaxed text-[#4B5563]">
          <p className="font-semibold text-[#111827]">
            Why the 5,000-row creators.csv mirror is NOT used to train the forecaster
          </p>
          <p className="mt-1.5">{bm.mirrorAudit.summaryNote}</p>
          <p className="mt-2 text-[11px] text-[#6B7280]">
            Attribution: {bm.attribution} ({bm.license}). Zero real creator handles or names are stored in this app.
          </p>
        </div>
      </section>

      {/* Accepted CSV Formats */}
      <section className="border-t border-[#E2E5E0] pt-10">
        <h2 className="font-display text-2xl text-[#111827]">Accepted CSV formats for retraining</h2>
        <p className="mt-1 text-sm text-[#4B5563]">
          Upload one or more post-level CSV files above. Creator names and handles are automatically anonymized before modeling.
        </p>

        <div className="mt-5 overflow-x-auto rounded-xl border border-[#E2E5E0] bg-white">
          <table className="w-full min-w-[660px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E5E0] bg-[#FAFBF9] text-[#4B5563]">
                <th className="py-3 pl-5 pr-3 font-medium">Required field</th>
                <th className="py-3 px-3 font-medium">Auto-detected column aliases</th>
                <th className="py-3 pl-3 pr-5 font-medium">Example</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFED]">
              <tr>
                <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">Creator identifier</td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-[#4B5563]">
                  creator_id, channel_title, channel_id, handle, username
                </td>
                <td className="py-2.5 pl-3 pr-5 text-[#6B7280]">Anonymized automatically to Creator 01–N</td>
              </tr>
              <tr>
                <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">Post publish date</td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-[#4B5563]">
                  post_date, published_at, publish_time, upload_date, date
                </td>
                <td className="py-2.5 pl-3 pr-5 font-mono text-[11px] text-[#6B7280]">2025-11-14</td>
              </tr>
              <tr>
                <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">Post views</td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-[#4B5563]">
                  views, view_count, statistics.viewCount, plays
                </td>
                <td className="py-2.5 pl-3 pr-5 font-mono text-[11px] text-[#6B7280]">54200</td>
              </tr>
              <tr>
                <td className="py-2.5 pl-5 pr-3 font-medium text-[#111827]">Optional enrichment</td>
                <td className="py-2.5 px-3 font-mono text-[11px] text-[#4B5563]">
                  likes, comments, followers_snapshot, topic, format, title, duration_sec, est_fee_inr
                </td>
                <td className="py-2.5 pl-3 pr-5 text-[#6B7280]">Missing INR fees default to Dexfluence tier medians</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
