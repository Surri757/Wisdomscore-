/**
 * 弦音阁 · Vite 配置
 *
 * 与主站（lifekline-main/web）保持一致的两个关键点（都是实测过的行为，别随手改）：
 * 1. @coderline/alphatab 不进依赖预构建（optimizeDeps.exclude）——曲谱播放器
 *    按 node_modules 原路径加载，缺了会导致 playerReady 永不触发；
 * 2. 构建期把 alphaTab.worker.mjs / alphaTab.core.mjs emit 到 assets/，与 chunk
 *    同目录（useWorkers:false 下不会请求它们，但保留源实现的已验证行为）。
 *
 * dev 中间件在这里挂载 /api/music/* 上游代理（server/musicProxy.mjs，
 * 与生产 Node 服务 server/server.mjs 同一实现、同一限流器）。
 */

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { handleMusicRequest, createRateLimiter } from './server/musicProxy.mjs';
import { handleOmrRequest } from './server/omrProxy.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** 进程内限流器：每 IP 每源每动作 30 次/分（dev 中间件与生产服务各自一份） */
const rateLimiter = createRateLimiter();

function musicProxyPlugin() {
  return {
    name: 'music-upstream-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/music/')) return next();
        try {
          const request = new Request(`http://${req.headers.host || '127.0.0.1'}${rawUrl}`, {
            method: req.method || 'GET',
            headers: req.headers,
          });
          const response = await handleMusicRequest(request, {
            clientIp: req.socket.remoteAddress || 'dev',
            env: {
              HOOKTHEORY_ACTIVKEY: process.env.HOOKTHEORY_ACTIVKEY,
              MUSIC_RATE_LIMIT_PER_MIN: process.env.MUSIC_RATE_LIMIT_PER_MIN,
            },
            limiter: rateLimiter,
          });
          res.statusCode = response.status;
          for (const [k, v] of response.headers) res.setHeader(k, v);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

/** 「图片转谱」同源代理：/api/omr/* → server/omrProxy.mjs（与生产 serve 同一实现）。
 *  dolce CLI 是本地外部工具（tools/ 或 DOLCE_CLI 或 PATH），引擎缺失时
 *  status 接口返回中文指引，页面展示而非白屏。 */
function omrProxyPlugin() {
  return {
    name: 'omr-local-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/omr/')) return next();
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const request = new Request(`http://${req.headers.host || '127.0.0.1'}${rawUrl}`, {
            method: req.method || 'GET',
            headers: req.headers,
            body: body && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
          });
          const response = await handleOmrRequest(request);
          res.statusCode = response.status;
          for (const [k, v] of response.headers) res.setHeader(k, v);
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

/** 构建期把 alphaTab 的 worker/core 脚本放进 assets/（与 chunk 同目录） */
function alphatabWorkerPlugin() {
  return {
    name: 'alphatab-worker-assets',
    apply: 'build',
    generateBundle() {
      const distDir = path.join(rootDir, 'node_modules/@coderline/alphatab/dist');
      for (const file of ['alphaTab.worker.mjs', 'alphaTab.core.mjs']) {
        const p = path.join(distDir, file);
        if (!fs.existsSync(p)) {
          this.warn(`[alphatab] 缺少 ${file}，跳过（不影响 useWorkers:false 运行）`);
          continue;
        }
        this.emitFile({ type: 'asset', fileName: `assets/${file}`, source: fs.readFileSync(p) });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), musicProxyPlugin(), omrProxyPlugin(), alphatabWorkerPlugin()],
  css: {
    postcss: {
      plugins: [tailwindcss({ config: path.join(rootDir, 'tailwind.config.js') }), autoprefixer()],
    },
  },
  resolve: {
    // 强制单例 React，避免 lazy/vendor 双实例 → invalid hook call
    dedupe: ['react', 'react-dom', 'scheduler'],
    alias: { '@': path.join(rootDir, 'src') },
  },
  optimizeDeps: {
    // 与主站一致：alphaTab 按 node_modules 原路径服务（播放器 playerReady 依赖）
    exclude: ['@coderline/alphatab'],
  },
  build: {
    outDir: path.join(rootDir, 'dist'),
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const n = id.replace(/\\/g, '/');
          if (n.includes('/node_modules/react') || n.includes('/node_modules/react-dom') || n.includes('/node_modules/scheduler/')) return 'react-vendor';
          if (n.includes('/node_modules/@coderline/alphatab')) return 'alphatab';
          if (n.includes('/node_modules/@tensorflow') || n.includes('/node_modules/@spotify/basic-pitch')) return 'tfjs';
          if (n.includes('/node_modules/tonal') || n.includes('/node_modules/@tombatossals/chords-db')) return 'music-theory';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});
