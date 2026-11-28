/**
 * 弦音阁 · 生产服务（Node，无额外框架）
 *
 *   npm run build && npm run serve
 *
 * - 静态托管 dist/（public/ 资源已在构建时打进 dist，含 /alphatab、/basic-pitch、/music）
 * - 同端口挂载 /api/music/* 上游代理（server/musicProxy.mjs，与 dev 中间件同一实现）
 * - 环境变量：PORT（默认 4173）、HOOKTHEORY_ACTIVKEY、MUSIC_RATE_LIMIT_PER_MIN
 *
 * 需要 Node 18+（全局 fetch / Request / Response）。
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMusicRequest, createRateLimiter } from './musicProxy.mjs';
import { handleOmrRequest } from './omrProxy.mjs';

const rootDir = join(fileURLToPath(import.meta.url), '..', '..');
const distDir = join(rootDir, 'dist');
const port = Number.parseInt(process.env.PORT || '', 10) || 4173;
const limiter = createRateLimiter();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.sf2': 'application/octet-stream',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

async function serveStatic(pathname, res) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  const rel = normalize(decoded).replace(/^(\.[\\/])+/, '');
  const filePath = join(distDir, rel);
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const candidates = [filePath, join(filePath, 'index.html')];
  for (const candidate of candidates) {
    try {
      const s = await stat(candidate);
      if (!s.isFile()) continue;
      const body = await readFile(candidate);
      res.writeHead(200, {
        'Content-Type': MIME[extname(candidate).toLowerCase()] || 'application/octet-stream',
      });
      res.end(body);
      return;
    } catch {
      // 试下一个候选
    }
  }

  // SPA fallback：其余路径回 index.html
  try {
    const body = await readFile(join(distDir, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('dist/ 不存在，请先执行 npm run build');
  }
}

const server = createServer(async (req, res) => {
  const base = 'http://' + (req.headers.host || '127.0.0.1');
  const url = new URL(req.url || '/', base);

  if (url.pathname.startsWith('/api/music/')) {
    try {
      const request = new Request(url, {
        method: req.method || 'GET',
        headers: req.headers,
      });
      const response = await handleMusicRequest(request, {
        clientIp: req.socket.remoteAddress || 'unknown',
        env: {
          HOOKTHEORY_ACTIVKEY: process.env.HOOKTHEORY_ACTIVKEY,
          MUSIC_RATE_LIMIT_PER_MIN: process.env.MUSIC_RATE_LIMIT_PER_MIN,
        },
        limiter,
      });
      res.statusCode = response.status;
      for (const [k, v] of response.headers) res.setHeader(k, v);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '代理失败', code: 'MUSIC_PROXY_FAIL' } }));
    }
    return;
  }

  // 「图片转谱」同源代理（server/omrProxy.mjs，与 dev 中间件同一实现）
  if (url.pathname.startsWith('/api/omr/')) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const request = new Request(url, {
      method: req.method || 'GET',
      headers: req.headers,
      body: body && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
    });
    try {
      const response = await handleOmrRequest(request);
      res.statusCode = response.status;
      for (const [k, v] of response.headers) res.setHeader(k, v);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: '识谱服务内部错误', code: 'OMR_ENGINE_FAILED' } }));
    }
    return;
  }

  await serveStatic(url.pathname, res);
});

server.listen(port, () => {
  console.log('[弦音阁] http://localhost:' + port + '  （dist/ 静态 + /api/music/* 上游代理）');
  if (!process.env.HOOKTHEORY_ACTIVKEY) {
    console.log('[弦音阁] 未配置 HOOKTHEORY_ACTIVKEY：「按和弦找歌」源不可用（其他源不受影响）');
  }
});
