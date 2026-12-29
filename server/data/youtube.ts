import type { UploadedCsvFile } from '../ml/engine.js';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

export interface YouTubeFetchOptions {
  queries?: string[];
  regionCode?: string;
  maxChannels?: number;
  videosPerChannel?: number;
  mode?: 'replace' | 'merge';
}

interface YtSearchItem {
  snippet?: {
    channelId?: string;
  };
}

interface YtChannelItem {
  id: string;
  statistics?: {
    subscriberCount?: string;
  };
  contentDetails?: {
    relatedPlaylists?: {
      uploads?: string;
    };
  };
}

interface YtPlaylistItem {
  contentDetails?: {
    videoId?: string;
  };
}

interface YtVideoItem {
  id: string;
  snippet?: {
    channelId?: string;
    publishedAt?: string;
    title?: string;
    categoryId?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
  };
  contentDetails?: {
    duration?: string;
  };
}

function parseIsoDurationSec(iso?: string): number {
  if (!iso) return 60;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 60;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return Math.max(5, h * 3600 + m * 60 + s);
}

function csvCell(value: string | number | boolean): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function inferTopicFromQueryOrTitle(queryHint: string, title: string): string {
  const combined = `${queryHint} ${title}`.toLowerCase();
  if (/sunscreen|spf|skincare|skin|derma|serum|moisturizer|beauty|acne|uv/.test(combined)) return 'skincare_uv';
  if (/cold brew|coffee|drink|beverage|hydration|matcha|tea|soda|electrolyte/.test(combined)) return 'hydration_bev';
  if (/sneaker|shoe|fashion|outfit|wardrobe|minimal|style|linen/.test(combined)) return 'minimal_fashion';
  if (/tech|earbud|headphone|audio|gadget|laptop|phone|keyboard/.test(combined)) return 'budget_tech';
  if (/fitness|gym|workout|protein|run|recovery|training/.test(combined)) return 'fitness_recovery';
  if (/study|desk|notes|stationery|book|productivity/.test(combined)) return 'study_desk';
  if (/candle|fragrance|perfume|decor|home|room/.test(combined)) return 'home_fragrance';
  return 'campus_life';
}

function detectSponsored(title: string): boolean {
  return /\b(ad|sponsored|paid partnership|collab|promo|discount code|use code|#ad|#sponsored)\b/i.test(title);
}

async function ytGet<T>(endpoint: string, params: Record<string, string>, apiKey: string): Promise<T> {
  const url = new URL(`${YT_API_BASE}/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString(), {
    headers: { 'x-goog-api-key': apiKey },
  });
  const text = await res.text();
  if (!res.ok) {
    let reason = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } };
      if (parsed.error?.message) reason = parsed.error.message;
    } catch {
      // Keep generic HTTP status
    }
    throw new Error(`YouTube Data API error: ${reason}`);
  }
  return JSON.parse(text) as T;
}

export const DEFAULT_YOUTUBE_QUERIES = [
  'sunscreen review india college',
  'minimalist skincare routine shorts',
  'cold brew coffee recipe india',
  'budget sneaker review india',
  'student desk setup tech india',
];

/**
 * Fetches real dated public video statistics from YouTube Data API v3,
 * immediately discards real channel names/handles, and formats rows as a
 * post-level CSV batch ready for strict temporal ML retraining.
 */
export async function fetchYouTubePostsAsCsv(
  options: YouTubeFetchOptions
): Promise<{ file: UploadedCsvFile; channelsFetched: number; videosFetched: number; regionCode: string }> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    throw new Error('YOUTUBE_API_KEY is not configured on the server.');
  }

  const queries = (options.queries && options.queries.length > 0 ? options.queries : DEFAULT_YOUTUBE_QUERIES)
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 6);
  const regionCode = /^[A-Z]{2}$/.test((options.regionCode || 'IN').toUpperCase())
    ? (options.regionCode || 'IN').toUpperCase()
    : 'IN';
  const maxChannels = Math.max(3, Math.min(20, Math.floor(Number(options.maxChannels) || 12)));
  const videosPerChannel = Math.max(5, Math.min(25, Math.floor(Number(options.videosPerChannel) || 12)));

  // Step 1: Discover unique public channel IDs across search queries (mapped strictly to ephemeral topic hints)
  const channelTopicHint = new Map<string, string>();
  for (const query of queries) {
    if (channelTopicHint.size >= maxChannels) break;
    const searchData = await ytGet<{ items?: YtSearchItem[] }>(
      'search',
      {
        part: 'snippet',
        type: 'video',
        maxResults: '15',
        q: query,
        regionCode,
        relevanceLanguage: 'en',
        order: 'relevance',
      },
      apiKey
    );
    for (const item of searchData.items || []) {
      const chId = item.snippet?.channelId;
      if (chId && !channelTopicHint.has(chId)) {
        channelTopicHint.set(chId, query);
        if (channelTopicHint.size >= maxChannels) break;
      }
    }
  }

  const channelIds = Array.from(channelTopicHint.keys());
  if (channelIds.length === 0) {
    throw new Error('No public channels found for those search queries.');
  }

  // Step 2: Fetch channel subscriber snapshots and uploads playlists
  const channelsResp = await ytGet<{ items?: YtChannelItem[] }>(
    'channels',
    {
      part: 'statistics,contentDetails',
      id: channelIds.join(','),
      maxResults: String(Math.min(50, channelIds.length)),
    },
    apiKey
  );

  const channelSubs = new Map<string, number>();
  const videoIds: string[] = [];
  const videoQueryHint = new Map<string, string>();

  for (const ch of channelsResp.items || []) {
    const subs = Math.max(1000, Number(ch.statistics?.subscriberCount || 50000));
    channelSubs.set(ch.id, subs);
    const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) continue;

    try {
      const pl = await ytGet<{ items?: YtPlaylistItem[] }>(
        'playlistItems',
        {
          part: 'contentDetails',
          playlistId: uploadsId,
          maxResults: String(videosPerChannel),
        },
        apiKey
      );
      const hint = channelTopicHint.get(ch.id) || '';
      for (const item of pl.items || []) {
        const vid = item.contentDetails?.videoId;
        if (vid && !videoQueryHint.has(vid)) {
          videoIds.push(vid);
          videoQueryHint.set(vid, hint);
        }
      }
    } catch {
      // Skip inaccessible uploads playlist gracefully
    }
  }

  if (videoIds.length < 30) {
    throw new Error(
      `Only ${videoIds.length} public videos fetched across ${channelIds.length} channels. Increase channels/videos or try broader queries.`
    );
  }

  // Step 3: Batch fetch dated video statistics (50 IDs per request)
  const allVideos: YtVideoItem[] = [];
  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    const vidResp = await ytGet<{ items?: YtVideoItem[] }>(
      'videos',
      {
        part: 'snippet,statistics,contentDetails',
        id: chunk.join(','),
        maxResults: '50',
      },
      apiKey
    );
    if (vidResp.items) allVideos.push(...vidResp.items);
  }

  // Step 4: Anonymize channel IDs immediately (zero real IDs or titles exported)
  const anonIdMap = new Map<string, string>();
  let nextAnonIdx = 1;
  const header =
    'creator_id,post_date,topic,format,followers_snapshot,views,likes,comments,is_sponsored,duration_sec,comment_diversity';
  const rows: string[] = [];

  for (const v of allVideos) {
    const chId = v.snippet?.channelId || '';
    const pubDate = (v.snippet?.publishedAt || '').slice(0, 10);
    const views = Number(v.statistics?.viewCount || 0);
    if (!chId || !/^\d{4}-\d{2}-\d{2}$/.test(pubDate) || !Number.isFinite(views) || views <= 0) continue;

    if (!anonIdMap.has(chId)) {
      anonIdMap.set(chId, `yt_acct_${String(nextAnonIdx++).padStart(2, '0')}`);
    }
    const anonCreatorId = anonIdMap.get(chId)!;
    const title = v.snippet?.title || '';
    const qHint = videoQueryHint.get(v.id) || '';
    const topic = inferTopicFromQueryOrTitle(qHint, title);
    const format = /tutorial|how to|guide|step|tips|demo/i.test(title)
      ? 'tutorial'
      : /review|vs\b|compar|test|honest|worth/i.test(title)
        ? 'review'
        : /routine|morning|night|daily|day in/i.test(title)
          ? 'routine'
          : /unbox|haul|first look/i.test(title)
            ? 'unboxing'
            : 'vlog';

    const followers = channelSubs.get(chId) || 50000;
    const likes = Math.max(0, Number(v.statistics?.likeCount || Math.round(views * 0.04)));
    const comments = Math.max(0, Number(v.statistics?.commentCount || Math.round(views * 0.004)));
    const isSponsored = detectSponsored(title);
    const durationSec = parseIsoDurationSec(v.contentDetails?.duration);

    rows.push(
      [
        csvCell(anonCreatorId),
        csvCell(pubDate),
        csvCell(topic),
        csvCell(format),
        csvCell(followers),
        csvCell(Math.round(views)),
        csvCell(Math.round(likes)),
        csvCell(Math.round(comments)),
        csvCell(isSponsored),
        csvCell(durationSec),
        csvCell('0.80'),
      ].join(',')
    );
  }

  if (rows.length < 30) {
    throw new Error(`Only ${rows.length} valid dated video rows had public view counts (need at least 30).`);
  }

  return {
    file: {
      fileName: `youtube_api_${regionCode.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`,
      csvText: [header, ...rows].join('\n'),
    },
    channelsFetched: anonIdMap.size,
    videosFetched: rows.length,
    regionCode,
  };
}
