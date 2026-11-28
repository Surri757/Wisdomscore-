import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter, createTtlCache, handleMusicRequest } from './musicProxy.mjs';

/**
 * 上游代理行为契约测试（对应主站 Pages Functions 的验证点，按本项目实现重写）：
 *   - 白名单：notes 直链 / IMSLP 作品页的 host 与路径形状
 *   - 校验：q 必填与长度、cp 形状、id 纯数字、未知操作/数据源
 *   - 密钥：未配置 activkey → 503；密钥只出现在服务端→上游，不回传客户端
 *   - 限流：超限 429；hooktheory 限流器缺失 fail-closed
 *   - 缓存：二次请求 X-Cache: HIT
 *   - 降级：IMSLP MediaWiki 失败 → ISCR 全量分页
 *   - 超时：上游 AbortError → 504
 */

const TEST_KEY = 'test-activkey-not-a-real-key';

function req(path, method = 'GET') {
  return new Request('https://xianyin-ge.local' + path, { method });
}

function ctx(extra = {}) {
  return {
    clientIp: '127.0.0.1',
    env: {},
    limiter: createRateLimiter(),
    cache: createTtlCache(),
    ...extra,
  };
}

async function jsonOf(res) {
  return res.json();
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('路由与参数校验', () => {
  it('GET /api/music/songsterr/search 缺少 q → 400 MUSIC_Q_MISSING', async () => {
    const res = await handleMusicRequest(req('/api/music/songsterr/search'), ctx());
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_Q_MISSING');
  });

  it('q 超长 → 400 MUSIC_Q_TOO_LONG', async () => {
    const res = await handleMusicRequest(
      req('/api/music/songsterr/search?q=' + 'a'.repeat(201)),
      ctx(),
    );
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_Q_TOO_LONG');
  });

  it('未知操作 → 404 MUSIC_ACTION_UNKNOWN', async () => {
    const res = await handleMusicRequest(req('/api/music/songsterr/nope'), ctx());
    expect(res.status).toBe(404);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_ACTION_UNKNOWN');
  });

  it('未知数据源 → 404 MUSIC_SOURCE_UNKNOWN', async () => {
    const res = await handleMusicRequest(req('/api/music/whatever/search?q=t'), ctx());
    expect(res.status).toBe(404);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_SOURCE_UNKNOWN');
  });

  it('非 GET → 405', async () => {
    const res = await handleMusicRequest(req('/api/music/openopus/search?q=t', 'POST'), ctx());
    expect(res.status).toBe(405);
  });
});

describe('Songsterr', () => {
  it('search：转发上游（UA + Referer），size 钳制在 1..20', async () => {
    const fetchMock = vi.fn(async () => Response.json({ records: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleMusicRequest(
      req('/api/music/songsterr/search?q=wonderwall&size=99'),
      ctx(),
    );

    expect(res.status).toBe(200);
    const [upstream, init] = fetchMock.mock.calls[0];
    expect(String(upstream)).toContain('https://www.songsterr.com/api/search?pattern=wonderwall&size=20');
    expect(init.headers['User-Agent']).toContain('Chrome/126');
    expect(init.headers.Referer).toBe('https://www.songsterr.com/');
  });

  it('songpage：从 <script id="state"> 归一化曲谱页字段', async () => {
    const html =
      '<html><script id="state">' +
      JSON.stringify({
        meta: {
          current: {
            songId: 123,
            revisionId: 456,
            image: 'img-1',
            tracks: [
              { partId: 0, name: 'Guitar', instrumentId: 1, tuning: [64, 59, 55, 50, 45, 40] },
              { partId: 1, name: 'Bass', instrumentId: 2, tuning: [43, 38, 33, 28] },
            ],
          },
        },
      }) +
      '</script></html>';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { status: 200 })));

    const res = await handleMusicRequest(req('/api/music/songsterr/songpage?id=123'), ctx());

    expect(res.status).toBe(200);
    expect(await jsonOf(res)).toEqual({
      songId: '123',
      revisionId: '456',
      image: 'img-1',
      tracks: [
        { partId: '0', name: 'Guitar', instrumentId: 1, tuning: [64, 59, 55, 50, 45, 40] },
        { partId: '1', name: 'Bass', instrumentId: 2, tuning: [43, 38, 33, 28] },
      ],
    });
  });

  it('songpage：id 非数字 → 400 MUSIC_ID_INVALID', async () => {
    const res = await handleMusicRequest(req('/api/music/songsterr/songpage?id=abc'), ctx());
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_ID_INVALID');
  });

  it('notes：白名单外地址 → 400 MUSIC_NOTES_URL_INVALID', async () => {
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal('fetch', fetchMock);

    const evil = 'https://evil.example.com/123/456/img/0.json';
    const res = await handleMusicRequest(
      req('/api/music/songsterr/notes?url=' + encodeURIComponent(evil)),
      ctx(),
    );

    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_NOTES_URL_INVALID');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('notes：白名单内地址放行并转发', async () => {
    const fetchMock = vi.fn(async () => Response.json({ notes: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const ok = 'https://dqsljvtekg760.cloudfront.net/123/456/img-1/0.json';
    const res = await handleMusicRequest(
      req('/api/music/songsterr/notes?url=' + encodeURIComponent(ok)),
      ctx(),
    );

    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe(ok);
  });

  it('上游 AbortError → 504 MUSIC_UPSTREAM_TIMEOUT', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }));

    const res = await handleMusicRequest(req('/api/music/songsterr/search?q=t'), ctx());
    expect(res.status).toBe(504);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_UPSTREAM_TIMEOUT');
  });
});

describe('IMSLP', () => {
  it('pdf：作品页 host 白名单（防 imslp.org.evil.com / @ 绕过）', async () => {
    for (const page of [
      'https://imslp.org.evil.com/wiki/X',
      'https://imslp.org@evil.com/wiki/X',
      'http://imslp.org/wiki/X',
    ]) {
      const res = await handleMusicRequest(
        req('/api/music/imslp/pdf?page=' + encodeURIComponent(page)),
        ctx(),
      );
      expect(res.status).toBe(400);
      expect((await jsonOf(res)).error.code).toBe('MUSIC_PDF_URL_INVALID');
    }
  });

  it('pdf：合法页面解析出 PDF 直链', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<a href="/images/foo/bar.pdf">pdf</a>', { status: 200 })),
    );

    const res = await handleMusicRequest(
      req('/api/music/imslp/pdf?page=' + encodeURIComponent('https://imslp.org/wiki/Test_Score')),
      ctx(),
    );

    expect(res.status).toBe(200);
    expect((await jsonOf(res)).pdfUrl).toBe('https://imslp.org/images/foo/bar.pdf');
  });

  it('search：MediaWiki 失败 → ISCR 全量分页降级', async () => {
    const calls = [];
    let iscrPages = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        calls.push(String(url));
        if (String(url).includes('/w/api.php')) {
          return new Response('nope', { status: 502 });
        }
        // ISCR 分页：第一页有命中，后续页空（分页到底即停）
        iscrPages += 1;
        return Response.json({
          work:
            iscrPages === 1
              ? [
                  { title: 'Goldberg Variations', id: 1 },
                  { title: 'Something Else', id: 2 },
                ]
              : [],
        });
      }),
    );

    const res = await handleMusicRequest(req('/api/music/imslp/search?q=goldberg'), ctx());

    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body).toEqual([
      { title: 'Goldberg Variations', pageUrl: 'https://imslp.org/wiki/Goldberg_Variations' },
    ]);
    expect(calls.some((u) => u.includes('API.ISCR.php'))).toBe(true);
  });
});

describe('Open Opus', () => {
  it('search：走 omnisearch 端点', async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: { success: 'true' }, results: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleMusicRequest(req('/api/music/openopus/search?q=bach'), ctx());

    expect(res.status).toBe(200);
    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.openopus.org/omnisearch/bach/0.json');
  });
});

describe('Hooktheory', () => {
  it('未配置 activkey → 503 MUSIC_HOOKTHEORY_NO_KEY（不触达上游）', async () => {
    const fetchMock = vi.fn(async () => Response.json({}));
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleMusicRequest(req('/api/music/hooktheory/trends?cp=1,4,5'), ctx());

    expect(res.status).toBe(503);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_HOOKTHEORY_NO_KEY');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cp 形状不合法 → 400 MUSIC_CP_INVALID', async () => {
    const res = await handleMusicRequest(
      req('/api/music/hooktheory/trends?cp=abc'),
      ctx({ env: { HOOKTHEORY_ACTIVKEY: TEST_KEY } }),
    );
    expect(res.status).toBe(400);
    expect((await jsonOf(res)).error.code).toBe('MUSIC_CP_INVALID');
  });

  it('已配置密钥： Bearer 只出现在服务端→上游，不回传客户端', async () => {
    const fetchMock = vi.fn(async () => Response.json([{ artist: 'A', song: 'S' }]));
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleMusicRequest(
      req('/api/music/hooktheory/trends?cp=1,4,5'),
      ctx({ env: { HOOKTHEORY_ACTIVKEY: TEST_KEY } }),
    );

    expect(res.status).toBe(200);
    const body = await jsonOf(res);
    expect(body).toEqual([{ artist: 'A', song: 'S' }]);
    const [upstream, init] = fetchMock.mock.calls[0];
    expect(String(upstream)).toBe('https://api.hooktheory.com/v1/trends/songs?cp=1%2C4%2C5');
    expect(init.headers.Authorization).toBe('Bearer ' + TEST_KEY);
    expect(JSON.stringify(body)).not.toContain(TEST_KEY);
    expect(res.headers.get('Authorization')).toBeNull();
  });

  it('限流器缺失 → fail-closed 429 RATE_LIMIT_UNAVAILABLE（不触达上游）', async () => {
    const fetchMock = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', fetchMock);

    const res = await handleMusicRequest(
      req('/api/music/hooktheory/songs?q=test'),
      ctx({ env: { HOOKTHEORY_ACTIVKEY: TEST_KEY }, limiter: null }),
    );

    expect(res.status).toBe(429);
    expect((await jsonOf(res)).error.code).toBe('RATE_LIMIT_UNAVAILABLE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('限流与缓存', () => {
  it('同 IP 同源同动作超 30 次/分 → 429 RATE_LIMITED', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ records: [] })));
    const c = ctx();
    let last;
    for (let i = 0; i < 31; i++) {
      last = await handleMusicRequest(req('/api/music/songsterr/search?q=t'), c);
    }
    expect(last.status).toBe(429);
    expect((await jsonOf(last)).error.code).toBe('RATE_LIMITED');
  });

  it('二次相同搜索命中缓存：X-Cache HIT 且不再打上游', async () => {
    const fetchMock = vi.fn(async () => Response.json({ records: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const c = ctx();

    const first = await handleMusicRequest(req('/api/music/openopus/search?q=bach'), c);
    const second = await handleMusicRequest(req('/api/music/openopus/search?q=bach'), c);

    expect(first.headers.get('X-Cache')).toBe('MISS');
    expect(second.headers.get('X-Cache')).toBe('HIT');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
