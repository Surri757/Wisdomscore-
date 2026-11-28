/**
 * 弦音阁搜谱：多源聚合搜索客户端。
 *
 * 所有请求打同源 `/api/music/*`（Pages Functions 代理层 / dev 时 server 镜像），
 * 前端从不直连上游（Songsterr/IMSLP/Hooktheory 需要服务端补头/鉴权；
 * Open Opus 虽无需鉴权，但无 CORS 头，浏览器直连会被拦截）。
 *
 * 单源失败不拖垮整体（Promise.allSettled），错误按源聚合返回。
 *
 * 鉴权：Hooktheory 端点消耗**部署侧付费** activkey，后端要求私密门 token
 * （`functions/api/music/hooktheory/[[path]].ts` → `requireAiAccess`，审计 02/S2）。
 * 这里复用主站同一套 AI 鉴权头注入（`core/api/authHeaders`，与 `/api/ai/chat` 同源），
 * **不放 URL query**（S4 的已知缺陷就是 token 走 `?gate=`）。
 * 未解锁私密门的用户该源失败并作为「该源不可用」上报，不影响其它源。
 */

import { getAiAuthHeaders } from '../../../core/api/authHeaders';

export type ScoreSource = 'songsterr' | 'openopus' | 'imslp' | 'hooktheory';

export const SOURCE_LABELS: Record<ScoreSource, string> = {
  songsterr: 'Songsterr',
  openopus: 'Open Opus',
  imslp: 'IMSLP',
  hooktheory: 'Hooktheory',
};

export interface ScoreHit {
  /** 唯一 key：source + 源内 id */
  id: string;
  source: ScoreSource;
  title: string;
  artist?: string;
  subtitle?: string;
  /** 各源私有字段（播放/预览所需），由各源解析器约定 */
  extra?: Record<string, unknown>;
}

export interface SearchError {
  source: ScoreSource;
  message: string;
}

export interface SearchResult {
  hits: ScoreHit[];
  errors: SearchError[];
}

/** 解析后端标准错误响应（{ error: { message } }）。 */
async function parseError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: { message?: string } };
    return data?.error?.message || `${fallback} (${res.status})`;
  } catch {
    return `${fallback} (${res.status})`;
  }
}

/**
 * 同源 GET。
 * @param options.auth 该源是否消耗部署侧密钥（需要 AI 鉴权头）。默认 false —— 公开代理源
 *   保持原样（裸 fetch，不发任何多余头）。
 */
async function getJson(path: string, fallback: string, options: { auth?: boolean } = {}): Promise<unknown> {
  const headers = options.auth ? getAiAuthHeaders() : null;
  const res = await fetch(
    path,
    headers && Object.keys(headers).length > 0 ? { headers } : undefined,
  );
  if (!res.ok) {
    const detail = await parseError(res, fallback);
    // 403 = 私密门未解锁 / 已失效（后端 PRIVATE_GATE_* 契约）。这里只做文案补全：
    // 错误照旧抛给调用方（ScalePage 已 catch 并展示为「该源不可用」），不吞不崩。
    if (options.auth && res.status === 403) {
      throw new Error(`${detail}（Hooktheory 源需先通过私密门验证后可用）`);
    }
    throw new Error(detail);
  }
  return res.json();
}

// ---- Songsterr ----

export interface SongsterrTrackMeta {
  partId: string;
  name?: string;
  instrumentId?: number;
  tuning?: unknown;
}

export interface SongsterrPageInfo {
  songId: string;
  revisionId: string;
  image: string;
  tracks: SongsterrTrackMeta[];
}

/** 曲谱页 state JSON → 音符数据直链所需字段（tracks 结构容错）。 */
export function parseSongsterrPageState(state: Record<string, unknown>): SongsterrPageInfo | null {
  const songId = state.songId;
  const revisionId = state.revisionId;
  const image = state.image;
  if (typeof songId !== 'number' && typeof songId !== 'string') return null;
  if (typeof revisionId !== 'number' && typeof revisionId !== 'string') return null;
  const rawTracks = state.tracks;
  if (!Array.isArray(rawTracks) || rawTracks.length === 0) return null;
  const tracks: SongsterrTrackMeta[] = [];
  for (const t of rawTracks) {
    if (!t || typeof t !== 'object') continue;
    const partId = (t as Record<string, unknown>).partId;
    if (typeof partId !== 'string' && typeof partId !== 'number') continue;
    tracks.push({
      partId: String(partId),
      name: typeof (t as Record<string, unknown>).name === 'string'
        ? ((t as Record<string, unknown>).name as string)
        : undefined,
      instrumentId: typeof (t as Record<string, unknown>).instrumentId === 'number'
        ? ((t as Record<string, unknown>).instrumentId as number)
        : undefined,
      tuning: (t as Record<string, unknown>).tuning,
    });
  }
  if (tracks.length === 0) return null;
  return { songId: String(songId), revisionId: String(revisionId), image: String(image), tracks };
}

export async function songsterrSongPage(id: string): Promise<SongsterrPageInfo> {
  const state = (await getJson(`/api/music/songsterr/songpage?id=${encodeURIComponent(id)}`, '曲谱页获取失败')) as Record<string, unknown>;
  const page = parseSongsterrPageState(state);
  if (!page) throw new Error('曲谱页结构无法解析（上游可能变更）');
  return page;
}

/** 音符数据 CDN 直链（经代理拉取，白名单校验在代理端）。 */
export function songsterrNotesUrl(page: SongsterrPageInfo, partId: string): string {
  return `https://dqsljvtekg760.cloudfront.net/${page.songId}/${page.revisionId}/${page.image}/${partId}.json`;
}

export async function fetchSongsterrNotes(url: string): Promise<unknown> {
  return getJson(`/api/music/songsterr/notes?url=${encodeURIComponent(url)}`, '音符数据获取失败');
}

// ---- 各源搜索 ----

async function searchSongsterr(q: string): Promise<ScoreHit[]> {
  const data = (await getJson(`/api/music/songsterr/search?q=${encodeURIComponent(q)}&size=10`, 'Songsterr 搜索失败')) as {
    records?: {
      songId: number;
      artist?: string;
      title?: string;
      tracks?: { name?: string; difficulty?: number; tuning?: unknown }[];
    }[];
  };
  return (data.records || []).map((r) => {
    const trackNames = (r.tracks || []).map((t) => t.name).filter(Boolean);
    const difficulties = (r.tracks || []).map((t) => t.difficulty).filter((d) => d !== undefined);
    const subtitle = [trackNames.length ? trackNames.join(' / ') : '', difficulties.length ? `难度 ${Math.max(...(difficulties as number[]))}` : '']
      .filter(Boolean)
      .join(' · ');
    return {
      id: `songsterr:${r.songId}`,
      source: 'songsterr',
      title: r.title || String(r.songId),
      artist: r.artist,
      subtitle: subtitle || undefined,
      extra: { songId: r.songId, tracks: r.tracks },
    };
  });
}

async function searchOpenOpus(q: string): Promise<ScoreHit[]> {
  // omnisearch 响应（v1.20 实测）：results 是 {composer, work|null} 平铺列表
  const data = (await getJson(`/api/music/openopus/search?q=${encodeURIComponent(q)}`, 'Open Opus 搜索失败')) as {
    status?: Record<string, unknown>;
    results?: {
      composer: { id: number | string; name: string; complete_name?: string; epoch?: string };
      work: { id: number | string; title: string; subtitle?: string; genre?: string } | null;
    }[];
  };
  const success = String(data.status?.success ?? '');
  if (success !== 'true') {
    throw new Error(String(data.status?.error ?? 'Open Opus 未返回结果'));
  }
  const hits: ScoreHit[] = [];
  for (const r of data.results || []) {
    const composerName = r.composer.complete_name || r.composer.name;
    if (r.work) {
      hits.push({
        id: `openopus:${r.work.id}`,
        source: 'openopus',
        title: r.work.title,
        artist: composerName,
        subtitle: r.work.genre,
        extra: { composerId: r.composer.id, workId: r.work.id, composerName },
      });
    } else {
      hits.push({
        id: `openopus:c${r.composer.id}`,
        source: 'openopus',
        title: composerName,
        subtitle: r.composer.epoch ? `作曲家 · ${r.composer.epoch}` : '作曲家',
        extra: { composerId: r.composer.id, composerName },
      });
    }
  }
  return hits;
}

async function searchImslp(q: string): Promise<ScoreHit[]> {
  const data = (await getJson(`/api/music/imslp/search?q=${encodeURIComponent(q)}`, 'IMSLP 搜索失败')) as {
    title?: string;
    pageUrl?: string;
  }[];
  return (Array.isArray(data) ? data : []).map((r, i) => ({
    id: `imslp:${i}:${r.title}`,
    source: 'imslp',
    title: r.title || '未命名作品',
    subtitle: '公有领域 · PDF',
    extra: { pageUrl: r.pageUrl },
  }));
}

export interface HooktheorySong {
  artist: string;
  song: string;
  section?: string;
  url?: string;
}

/**
 * Hooktheory「按和弦进行找歌」（trends/songs?cp=1,5,6,4）。
 * 该 API 没有按歌名搜索的端点（/songs?q= 上游 500），关键词搜谱不含此源。
 *
 * 该源走部署侧 activkey → 必须带鉴权头（私密门 token 优先，其次登录 session）；
 * 都没有时后端 403，前端按「该源不可用」降级（`ScalePage.findSongs` 的 catch）。
 */
export async function hooktheorySongsByProgression(cp: string): Promise<HooktheorySong[]> {
  const data = (await getJson(
    `/api/music/hooktheory/trends?cp=${encodeURIComponent(cp)}`,
    'Hooktheory 查询失败',
    { auth: true },
  )) as HooktheorySong[];
  return Array.isArray(data) ? data : [];
}

/** 多源并发搜索；单源失败聚合到 errors。 */
export async function searchScores(q: string, sources: ScoreSource[]): Promise<SearchResult> {
  const tasks: { source: ScoreSource; run: () => Promise<ScoreHit[]> }[] = [
    { source: 'songsterr' as const, run: () => searchSongsterr(q) },
    { source: 'openopus' as const, run: () => searchOpenOpus(q) },
    { source: 'imslp' as const, run: () => searchImslp(q) },
  ].filter((t) => sources.includes(t.source));

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const hits: ScoreHit[] = [];
  const errors: SearchError[] = [];
  settled.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      hits.push(...r.value);
    } else {
      errors.push({ source: tasks[i].source, message: r.reason instanceof Error ? r.reason.message : '搜索失败' });
    }
  });
  return { hits, errors };
}
