/**
 * 弦音阁 · 第三方静态资产准备脚本
 *
 * 首次 clone / 升级依赖后执行一次：
 *   npm install && npm run music:assets
 *
 * 搬运内容（全部来自 npm 依赖，随 node_modules 落地，不进入 git 仓库）：
 *
 *   1. alphaTab Bravura 字体（SIL Open Font License 1.1，允许嵌入与再分发）
 *      node_modules/@coderline/alphatab/dist/font/      → public/alphatab/font/
 *      曲谱渲染的音符字形；缺失时曲谱页显示为方块/空白。
 *
 *   2. sonivox 音色库（GeneralUser GS / sonivox，各文件许可见
 *      node_modules/@coderline/alphatab/dist/soundfont/ 内附说明；
 *      alphaTab 分发包内已带上游许可与出处）
 *      node_modules/@coderline/alphatab/dist/soundfont/ → public/alphatab/soundfont/
 *      曲谱播放音源；缺失时播放器 playerReady 不触发，播放不可用（渲染仍可用）。
 *
 *   3. basic-pitch 模型（Apache-2.0，© Spotify 2022-2024）
 *      node_modules/@spotify/basic-pitch/model          → public/basic-pitch/
 *      录音出谱的浏览器内推理模型；缺失时「录音出谱」不可用（其余页不受影响）。
 *
 * public/alphatab/ 与 public/basic-pitch/ 已在 .gitignore 排除（体积大且有独立
 * 许可，按仓库纪律不进仓）；生产构建（npm run build）前必须先跑本脚本，
 * 否则这些资源不会打进 dist。
 *
 * 注：本机环境下 fs.cpSync 曾静默失败（exit 127），故用 readdirSync + copyFileSync
 * 手写递归（与主站脚本同一取舍）。
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');

/** 来源 → 目标；附许可出处说明（与文件头注释一致）。 */
const COPIES = [
  {
    label: 'alphaTab Bravura 字体（SIL OFL 1.1）',
    from: join(nm, '@coderline/alphatab/dist/font'),
    to: join(root, 'public/alphatab/font'),
  },
  {
    label: 'sonivox 音色库（许可见 soundfont/ 内说明）',
    from: join(nm, '@coderline/alphatab/dist/soundfont'),
    to: join(root, 'public/alphatab/soundfont'),
  },
  {
    label: 'basic-pitch 模型（Apache-2.0）',
    from: join(nm, '@spotify/basic-pitch/model'),
    to: join(root, 'public/basic-pitch'),
  },
];

function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from)) {
    const src = join(from, entry);
    const dst = join(to, entry);
    if (statSync(src).isDirectory()) copyDir(src, dst);
    else copyFileSync(src, dst);
  }
}

let failed = false;
for (const { label, from, to } of COPIES) {
  if (!existsSync(from)) {
    console.error(`[music-assets] 缺少源目录：${from}`);
    console.error(`[music-assets] （${label}）请先执行 npm install`);
    failed = true;
    continue;
  }
  copyDir(from, to);
  console.log(`[music-assets] ${label}`);
  console.log(`             ${from}`);
  console.log(`           → ${to}`);
}

if (failed) {
  console.error('[music-assets] 未完成：缺失的资产对应功能不可用（详见 README「第三方资产」一节）');
  process.exitCode = 1;
} else {
  console.log('[music-assets] 完成：曲谱渲染/播放、录音出谱所需资产已就位');
}
