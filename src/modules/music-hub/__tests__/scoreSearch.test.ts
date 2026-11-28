/**
 * fix-05 · 弦音阁搜谱鉴权接线。
 *
 * Hooktheory 源消耗**部署侧** activkey，后端 2026-10-18 起要求私密门 token
 * （`functions/api/music/hooktheory/[[path]].ts` → `requireAiAccess`，审计 02/S2）。
 * 这里只固化前端一侧的契约：
 *   1. 该源的请求带 AI 鉴权头（与 `/api/ai/chat` 同一套注入），**不带 URL query token**（S4）；
 *   2. 未解锁私密门时该源失败并抛出可读错误（调用方 ScalePage 已 catch → 显示「该源不可用」），
 *      不影响其它搜谱源；
 *   3. 公开源（songsterr / openopus / imslp）保持裸 fetch，不发多余头。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hooktheorySongsByProgression, searchScores } from '../services/scoreSearch';
import { useAuthStore } from '../../user-auth/authStore';

const GATE_TOKEN_KEY = '__tiange_gate_token__';
const GATE_FLAG_KEY = '__tiange_unlocked__';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function gateRequired(): Response {
  return jsonResponse({ error: { message: '请先通过私密问题验证', code: 'PRIVATE_GATE_REQUIRED' } }, 403);
}

function unlockGate(token: string): void {
  sessionStorage.setItem(GATE_FLAG_KEY, 'true');
  sessionStorage.setItem(GATE_TOKEN_KEY, token);
}

function authOf(call: unknown[]): string | undefined {
  const init = call[1] as RequestInit | undefined;
  return (init?.headers as Record<string, string> | undefined)?.Authorization;
}

beforeEach(() => {
  sessionStorage.clear();
  useAuthStore.setState({ token: null, user: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  useAuthStore.setState({ token: null, user: null });
});

describe('Hooktheory 源：带门控头', () => {
  it('已解锁私密门 → 请求头带 Bearer 门 token，且 token 不出现在 URL 里（S4）', async () => {
    unlockGate('gate.payload.sig');
    const fetchMock = vi.fn(async () => jsonResponse([{ artist: 'A', song: 'S' }]));
    vi.stubGlobal('fetch', fetchMock);

    const songs = await hooktheorySongsByProgression('1,4,5');

    expect(songs).toEqual([{ artist: 'A', song: 'S' }]);
    const call = fetchMock.mock.calls[0] as unknown[];
    const url = String(call[0]);
    expect(url).toBe('/api/music/hooktheory/trends?cp=1%2C4%2C5');
    expect(url).not.toContain('gate.payload.sig');
    expect(url).not.toContain('gate=');
    expect(url).not.toContain('token');
    expect(authOf(call)).toBe('Bearer gate.payload.sig');
  });

  it('未解锁私密门但已登录 → 仍带上能带的头（session），由后端决定是否放行', async () => {
    useAuthStore.setState({ token: 'session-token-1' });
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    await hooktheorySongsByProgression('1,4,5');

    expect(authOf(fetchMock.mock.calls[0] as unknown[])).toBe('Bearer session-token-1');
  });

  it('无门 token 也无 session → 请求照发（不带 Authorization），不抛同步异常', async () => {
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    await expect(hooktheorySongsByProgression('1,4,5')).resolves.toEqual([]);

    const call = fetchMock.mock.calls[0] as unknown[];
    expect(authOf(call)).toBeUndefined();
    expect(call[1]).toBeUndefined();
  });

  it('后端 403（未解锁/已失效私密门）→ 抛可读错误并提示该源需解锁私密门', async () => {
    const fetchMock = vi.fn(async () => gateRequired());
    vi.stubGlobal('fetch', fetchMock);

    const err = (await hooktheorySongsByProgression('1,4,5').catch((e: unknown) => e)) as Error;

    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('请先通过私密问题验证');
    expect(err.message).toContain('私密门');
  });

  it('关键词搜谱不请求 Hooktheory 端点（该源未解锁不会拖垮搜谱）', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: { success: 'true' }, results: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await searchScores('t', ['songsterr', 'openopus', 'imslp', 'hooktheory']);

    const urls = fetchMock.mock.calls.map((c) => String((c as unknown[])[0]));
    expect(urls).toHaveLength(3);
    expect(urls.some((u) => u.includes('hooktheory'))).toBe(false);
  });
});

describe('公开源保持原样（不加鉴权头）', () => {
  it('Songsterr 搜索仍是裸 fetch（请求形状不变）', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ records: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await searchScores('t', ['songsterr']);

    const call = fetchMock.mock.calls[0] as unknown[];
    expect(String(call[0])).toContain('/api/music/songsterr/search?q=t');
    expect(call[1]).toBeUndefined();
  });

  it('已解锁私密门时，公开源也不会被塞进 Authorization（最小暴露面）', async () => {
    unlockGate('gate.payload.sig');
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);

    await searchScores('t', ['imslp']);

    const call = fetchMock.mock.calls[0] as unknown[];
    expect(String(call[0])).toContain('/api/music/imslp/search?q=t');
    expect(authOf(call)).toBeUndefined();
  });
});
