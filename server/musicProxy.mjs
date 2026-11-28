/**
 * 弦音阁 · 上游数据代理（本项目自有实现）
 *
 * 四个上游数据源（作为来源出处在代码注释与 README 如实标注；界面文案不替它们宣传）：
 *   - Songsterr（曲谱主源）      search / songpage / notes
 *   - IMSLP（公有领域古典乐谱）   search / pdf
 *   - Open Opus（古典元数据）     search
 *   - Hooktheory（按和弦进行找歌，需 activkey） songs / trends
 *
 * 行为契约（从主站 Pages Functions + server 镜像逐条迁移，全部保留）：
 *   白名单  notes 直链只允许 cloudfront 主机 + 固定路径形状；
 *           IMSLP 作品页只允许 imslp.org / *.imslp.org（URL 解析后判断，
 *           防 imslp.org.evil.com / imslp.org@evil.com 绕过 → SSRF）。
 *   校验    q 必填且 ≤200 字符；cp 只允许数字/逗号/点/空白；id 必须纯数字。
 *   超时    上游统一 10s（AbortController）；超时返回 504 MUSIC_UPSTREAM_TIMEOUT。
 *   降级    IMSLP 搜索：MediaWiki API → cn 镜像 → ISCR 全量分页 + 本地过滤。
 *   缓存    进程内 TTL：songsterr search 1h / imslp search 6h / imslp pdf 24h /
 *           openopus 1h / hooktheory 6h；命中响应带 X-Cache: HIT。
 *   限流    每 IP 每源每动作 30 次/分（MUSIC_RATE_LIMIT_PER_MIN 可调）；
 *           hooktheory 消耗部署侧 activkey，限流器不可用时 fail-closed（429）。
 *   错误    统一 { error: { message, code } }，code 与主站一致（MUSIC_*）。
 *
 * 同一实现被两处挂载：
 *   - dev：vite.config.mjs 的中间件（/api/music/*）
 *   - 生产：server/server.mjs（静态 dist + 同端口代理）
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const SONGSTERR = 'https://www.songsterr.com';
const NOTES_HOST = 'dqsljvtekg760.cloudfront.net';
const IMSLP = 'https://imslp.org';
const HOOK_API = 'https://api.hooktheory.com/v1';
const OPENOPUS = 'https://api.openopus.org';

const UPSTREAM_TIMEOUT_MS = 10_000;
const MAX_Q_LEN = 200;
const DEFAULT_RATE_PER_MIN = 30;

/* ------------------------------------------------------------------ */
/* 基础设施                                                            */
/* ------------------------------------------------------------------ */

/** 上游请求：统一 10s 超时（AbortController），跟随重定向。 */
async function upstreamFetch(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

function jsonError(message, status, code, extraHeaders) {
  const headers = { ...(extraHeaders || {}) };
  return Response.json({ error: { message, code } }, { status, headers });
}

/** 进程内 TTL 缓存（替代主站的 KV withCache）。 */
export function createTtlCache() {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (hit.expires < Date.now()) {
        map.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value, ttlSec) {
      map.set(key, { value, expires: Date.now() + ttlSec * 1000 });
    },
  };
}

/** 进程内滑动窗口限流器（替代主站的 KV checkRateLimit）。 */
export function createRateLimiter() {
  const hits = new Map();
  return {
    check(key, limit, windowSec) {
      const now = Date.now();
      const windowMs = windowSec * 1000;
      const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (arr.length >= limit) {
        hits.set(key, arr);
        const retryAfterSec = Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
        return { allowed: false, retryAfterSec };
      }
      arr.push(now);
      hits.set(key, arr);
      return { allowed: true };
    },
  };
}

const defaultCache = createTtlCache();

/* ------------------------------------------------------------------ */
/* Songsterr（曲谱主源）                                               */
/* ------------------------------------------------------------------ */

function songsterrHeaders() {
  return {
    'User-Agent': UA,
    Referer: SONGSTERR + '/',
    Accept: 'application/json, text/plain, */*',
  };
}

/** 音符数据直链白名单：https + cloudfront 主机 + 纯路径段（防 SSRF）。 */
function isAllowedNotesUrl(raw) {
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      u.hostname === NOTES_HOST &&
      /^\/\d+\/[^/]+\/[^/]+\/[^/]+\.json$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}

/** 从曲谱页 HTML 提取 <script id="state"> JSON。 */
function extractStateJson(html) {
  const m = html.match(/<script id="state"[^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[1]);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * state → 音符数据所需字段。
 * 实测结构（2026-08）：songId/revisionId/tracks 在 state.meta.current 下；
 * tracks[].partId 是数字索引（0..N），tracks[].tuning 为 MIDI 数组（1弦→6弦）。
 */
function normalizeSongPage(state) {
  const meta = state?.meta?.current;
  if (!meta) return null;
  const { songId, revisionId, image } = meta;
  if (songId == null || revisionId == null) return null;
  if (!Array.isArray(meta.tracks) || meta.tracks.length === 0) return null;
  const tracks = [];
  for (const t of meta.tracks) {
    if (!t || typeof t !== 'object') continue;
    if (t.partId === null || t.partId === undefined) continue;
    tracks.push({
      partId: String(t.partId),
      name: t.name,
      instrumentId: t.instrumentId,
      tuning: t.tuning,
    });
  }
  if (tracks.length === 0) return null;
  return { songId: String(songId), revisionId: String(revisionId), image: String(image), tracks };
}

async function songsterrSearch(q, size, cache) {
  const url =
    SONGSTERR +
    '/api/search?pattern=' +
    encodeURIComponent(q) +
    '&size=' +
    size;
  const res = await upstreamFetch(url, songsterrHeaders());
  if (!res.ok) throw new Error('上游搜索失败 (' + res.status + ')');
  return res.json();
}

async function songsterrSongPage(id, slug) {
  const html = await (
    await upstreamFetch(SONGSTERR + '/a/wsa/' + encodeURIComponent(slug || 'tab-s' + id), songsterrHeaders())
  ).text();
  const state = extractStateJson(html);
  const normalized = state ? normalizeSongPage(state) : null;
  if (!normalized) {
    throw new Error('曲谱页解析失败（可能被风控或结构变更）');
  }
  return normalized;
}

async function songsterrNotes(target) {
  const res = await upstreamFetch(target, songsterrHeaders());
  if (!res.ok) throw new Error('音符数据获取失败 (' + res.status + ')');
  return res.json();
}

/* ------------------------------------------------------------------ */
/* IMSLP（公有领域古典乐谱）                                           */
/* ------------------------------------------------------------------ */

/** 作品页归属校验：解析 URL 后按 hostname 判断（防 @ / 子域绕过）。 */
function isAllowedImslpPage(raw) {
  try {
    const u = new URL(String(raw));
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return h === 'imslp.org' || h.endsWith('.imslp.org');
  } catch {
    return false;
  }
}

function extractPdfUrl(html, pageUrl) {
  // 新版（2026-08 实测）：相对路径 /images/.../xxx.pdf（相对当前镜像 host）
  const rel = html.match(/href="(\/images\/[^"'<>]*?\.pdf)"/i);
  if (rel) return new URL(rel[1], pageUrl).href;
  // 旧版：imglnks 绝对直链
  const abs = html.match(
    /https?:\/\/[a-z0-9-]+\.(?:imslp\.org\/files\/imglnks|imglnks\.us\/imglnks)[^"' \s)]+\.pdf/i,
  );
  return abs ? abs[0] : null;
}

async function imslpSearchOn(base, q) {
  const api =
    base +
    '/w/api.php?action=query&list=search&srsearch=' +
    encodeURIComponent(q) +
    '&srlimit=10&format=json&origin=*';
  const res = await upstreamFetch(api, { 'User-Agent': UA, Accept: 'application/json' });
  if (!res.ok) throw new Error('IMSLP 搜索失败 (' + res.status + ')');
  const data = await res.json();
  const hits = data?.query?.search || [];
  return hits.map((hit) => ({
    title: hit.title,
    pageUrl: IMSLP + '/wiki/' + encodeURIComponent(String(hit.title).replace(/ /g, '_')),
  }));
}

async function imslpSearch(q) {
  // 主站 502 时降级到 cn 镜像（实测 imslp.org 302 → cn.imslp.org）
  try {
    return await imslpSearchOn(IMSLP, q);
  } catch {
    return await imslpSearchOn('https://cn.imslp.org', q);
  }
}

/** 降级路径：API.ISCR.php 全量分页 + 本地标题过滤。 */
async function imslpSearchFallback(q) {
  const ql = q.toLowerCase();
  const out = [];
  for (let start = 0; start < 400 && out.length < 10; start += 50) {
    const url =
      IMSLP +
      '/imslpscripts/API.ISCR.php?type=2&retformat=json&sort=id&start=' +
      start +
      '&count=50&disclaimer=accepted';
    const res = await upstreamFetch(url, { 'User-Agent': UA, Accept: 'application/json' });
    if (!res.ok) break;
    const data = await res.json();
    const works = data?.work || [];
    for (const w of works) {
      const t = w.title || '';
      if (t.toLowerCase().includes(ql)) {
        out.push({
          title: t,
          pageUrl: IMSLP + '/wiki/' + encodeURIComponent(t.replace(/ /g, '_')),
        });
        if (out.length >= 10) break;
      }
    }
  }
  return out;
}

async function imslpPdf(page) {
  const html = await (await upstreamFetch(page, { 'User-Agent': UA })).text();
  const pdfUrl = extractPdfUrl(html, page);
  if (!pdfUrl) throw new Error('作品页中未找到 PDF 文件');
  return { pdfUrl, pageUrl: page };
}

/* ------------------------------------------------------------------ */
/* Open Opus（古典元数据）                                             */
/* ------------------------------------------------------------------ */

async function openopusSearch(q) {
  // omnisearch 需要 offset 段（/0.json），响应为 results:[{composer, work|null}]
  const res = await upstreamFetch(OPENOPUS + '/omnisearch/' + encodeURIComponent(q) + '/0.json', {
    'User-Agent': UA,
    Accept: 'application/json',
  });
  if (!res.ok) throw new Error('Open Opus 搜索失败 (' + res.status + ')');
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Hooktheory（按和弦进行找歌；activkey 消耗部署侧配额）               */
/* ------------------------------------------------------------------ */

/** 未配置 activkey → 503 + 引导文案（不影响其他源）。 */
class ProxyUnavailable extends Error {}

function hooktheoryKey(env) {
  return (env.HOOKTHEORY_ACTIVKEY || '').trim();
}

async function hooktheoryRequest(path, env) {
  const key = hooktheoryKey(env);
  if (!key) {
    throw new ProxyUnavailable('未配置 Hooktheory activkey（环境变量 HOOKTHEORY_ACTIVKEY），此源暂不可用');
  }
  const res = await upstreamFetch(HOOK_API + path, {
    Accept: 'application/json',
    Authorization: 'Bearer ' + key,
  });
  if (res.status === 401 || res.status === 403) {
    throw new Error('Hooktheory activkey 无效或已过期');
  }
  if (!res.ok) throw new Error('Hooktheory 上游失败 (' + res.status + ')');
  return res.json();
}

/* ------------------------------------------------------------------ */
/* 路由                                                                */
/* ------------------------------------------------------------------ */

function withCache(cache, key, ttlSec, produce) {
  const hit = cache.get(key);
  if (hit !== undefined) return Promise.resolve({ value: hit, cached: true });
  return produce().then((value) => {
    cache.set(key, value, ttlSec);
    return { value, cached: false };
  });
}

/**
 * 处理 /api/music/* 请求。
 * @param request Web Request（dev 中间件与 Node 服务都构造它）
 * @param ctx { clientIp, env, limiter, cache }
 *   - limiter 传 null 时：hooktheory fail-closed（429 RATE_LIMIT_UNAVAILABLE），
 *     其他源放行（与主站只有 hooktheory failClosed: true 的行为一致）。
 */
export async function handleMusicRequest(request, ctx = {}) {
  const env = ctx.env || {};
  const cache = ctx.cache || defaultCache;
  const limiter = ctx.limiter === undefined ? createRateLimiter() : ctx.limiter;
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'GET') {
    return jsonError('只支持 GET', 405, 'METHOD_NOT_ALLOWED');
  }

  const parts = url.pathname.split('/').filter(Boolean); // ['api','music','songsterr','search']
  const source = parts[2] || '';
  const action = parts[3] || '';
  const ip = ctx.clientIp || 'unknown';

  const perMin = Number.parseInt(env.MUSIC_RATE_LIMIT_PER_MIN || '', 10);
  const limit = Number.isFinite(perMin) && perMin > 0 ? perMin : DEFAULT_RATE_PER_MIN;

  /** 限流门；返回非 null 表示应直接回响应。failClosed 仅 hooktheory 用。 */
  const gate = (failClosed) => {
    if (!limiter) {
      return failClosed
        ? jsonError('限流服务不可用', 429, 'RATE_LIMIT_UNAVAILABLE')
        : null;
    }
    const r = limiter.check('music:' + source + ':' + action + ':' + ip, limit, 60);
    if (r.allowed) return null;
    return jsonError('请求过于频繁，请稍后再试', 429, 'RATE_LIMITED', {
      'Retry-After': String(r.retryAfterSec),
    });
  };

  const respond = (value, cached, extraHeaders) =>
    Response.json(value, {
      headers: { ...(extraHeaders || {}), 'X-Cache': cached ? 'HIT' : 'MISS' },
    });

  try {
    // ---- Songsterr ----
    if (source === 'songsterr') {
      const limited = gate(false);
      if (limited) return limited;

      if (action === 'search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return jsonError('缺少搜索关键词 q', 400, 'MUSIC_Q_MISSING');
        if (q.length > MAX_Q_LEN) return jsonError('搜索词过长', 400, 'MUSIC_Q_TOO_LONG');
        const size = Math.min(20, Math.max(1, Number.parseInt(url.searchParams.get('size') || '10', 10) || 10));
        const { value, cached } = await withCache(
          cache,
          'songsterr/search:' + q + ':' + size,
          3600,
          () => songsterrSearch(q, size, cache),
        );
        return respond(value, cached);
      }

      if (action === 'songpage') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!/^\d+$/.test(id)) return jsonError('无效的歌曲 id', 400, 'MUSIC_ID_INVALID');
        const slug = url.searchParams.get('slug') || 'tab-s' + id;
        // 易变数据不缓存
        return respond(await songsterrSongPage(id, slug), false);
      }

      if (action === 'notes') {
        const target = (url.searchParams.get('url') || '').trim();
        if (!isAllowedNotesUrl(target)) {
          return jsonError('不允许的音符数据地址', 400, 'MUSIC_NOTES_URL_INVALID');
        }
        return respond(await songsterrNotes(target), false);
      }

      return jsonError('未知操作 ' + action, 404, 'MUSIC_ACTION_UNKNOWN');
    }

    // ---- IMSLP ----
    if (source === 'imslp') {
      const limited = gate(false);
      if (limited) return limited;

      if (action === 'search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return jsonError('缺少搜索关键词 q', 400, 'MUSIC_Q_MISSING');
        if (q.length > MAX_Q_LEN) return jsonError('搜索词过长', 400, 'MUSIC_Q_TOO_LONG');
        const { value, cached } = await withCache(
          cache,
          'imslp/search:' + q,
          6 * 3600,
          async () => {
            try {
              return await imslpSearch(q);
            } catch {
              return await imslpSearchFallback(q);
            }
          },
        );
        return respond(value, cached);
      }

      if (action === 'pdf') {
        const page = (url.searchParams.get('page') || '').trim();
        if (!isAllowedImslpPage(page)) {
          return jsonError('不允许的页面地址', 400, 'MUSIC_PDF_URL_INVALID');
        }
        const { value, cached } = await withCache(cache, 'imslp/pdf:' + page, 24 * 3600, () =>
          imslpPdf(page),
        );
        return respond(value, cached);
      }

      return jsonError('未知操作 ' + action, 404, 'MUSIC_ACTION_UNKNOWN');
    }

    // ---- Open Opus ----
    if (source === 'openopus') {
      const limited = gate(false);
      if (limited) return limited;

      if (action === 'search') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return jsonError('缺少搜索关键词 q', 400, 'MUSIC_Q_MISSING');
        if (q.length > MAX_Q_LEN) return jsonError('搜索词过长', 400, 'MUSIC_Q_TOO_LONG');
        const { value, cached } = await withCache(cache, 'openopus/search:' + q, 3600, () =>
          openopusSearch(q),
        );
        return respond(value, cached);
      }

      return jsonError('未知操作 ' + action, 404, 'MUSIC_ACTION_UNKNOWN');
    }

    // ---- Hooktheory ----
    if (source === 'hooktheory') {
      // 先查 activkey：未配置 → 503 引导（不触达限流与上游）
      if (!hooktheoryKey(env)) {
        return jsonError(
          '未配置 Hooktheory activkey（环境变量 HOOKTHEORY_ACTIVKEY），此源暂不可用',
          503,
          'MUSIC_HOOKTHEORY_NO_KEY',
        );
      }
      // 消耗部署侧配额：限流器不可用时 fail-closed
      const limited = gate(true);
      if (limited) return limited;

      if (action === 'songs') {
        const q = (url.searchParams.get('q') || '').trim();
        if (!q) return jsonError('缺少搜索关键词 q', 400, 'MUSIC_Q_MISSING');
        if (q.length > MAX_Q_LEN) return jsonError('搜索词过长', 400, 'MUSIC_Q_TOO_LONG');
        const { value, cached } = await withCache(
          cache,
          'hooktheory/songs:' + q,
          6 * 3600,
          () => hooktheoryRequest('/songs?q=' + encodeURIComponent(q), env),
        );
        return respond(value, cached);
      }

      if (action === 'trends') {
        const cp = (url.searchParams.get('cp') || '').trim();
        if (!cp) return jsonError('缺少和弦进行 cp（如 1,4,5）', 400, 'MUSIC_CP_MISSING');
        if (!/^[\d,.\s]+$/.test(cp)) return jsonError('和弦进行格式不合法', 400, 'MUSIC_CP_INVALID');
        const { value, cached } = await withCache(
          cache,
          'hooktheory/trends:' + cp,
          6 * 3600,
          () => hooktheoryRequest('/trends/songs?cp=' + encodeURIComponent(cp), env),
        );
        return respond(value, cached);
      }

      return jsonError('未知操作 ' + action, 404, 'MUSIC_ACTION_UNKNOWN');
    }

    return jsonError('未知数据源 ' + source, 404, 'MUSIC_SOURCE_UNKNOWN');
  } catch (e) {
    if (e instanceof ProxyUnavailable) {
      return jsonError(e.message, 503, 'MUSIC_HOOKTHEORY_NO_KEY');
    }
    if (e instanceof Error && e.name === 'AbortError') {
      return jsonError('上游超时，请稍后再试', 504, 'MUSIC_UPSTREAM_TIMEOUT');
    }
    return jsonError(
      e instanceof Error ? e.message : '代理失败',
      502,
      'MUSIC_PROXY_FAIL',
    );
  }
}
