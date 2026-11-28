/**
 * 弦音阁「图片转谱」引擎层（Node sidecar，仅服务端/脚本使用）。
 *
 * 外部引擎：dolce CLI（lodebar2026/dolce，MIT，自包含离线可执行，约 66MB）。
 * 接入纪律（合并方已裁）：
 *   - 二进制**不入库**：解压完整包到项目 tools/（.gitignore）或用 DOLCE_CLI / PATH 指向本机已装位置；
 *   - 独立进程调用，不与前端 dev server 耦合（dev 中间件与生产 serve 同一实现）；
 *   - 工具缺失 / 超时 / 坏输出都走明确中文降级提示，不白屏、不假装成功。
 *
 * 残缺副本守卫（2026-11-28 返工，合并方实测教训）：
 *   dolce 需要「exe + VC++ dll + Bravura 字体 + 同目录 models/（识别模型 + OCR 字典）」
 *   才跑得起来，只拷 exe 会在识别时报「读 OCR 字典…系统找不到指定的路径」。
 *   因此候选安装先过**静态完整性检查**（缺 models/ 即跳过并记录原因），
 *   通过了静态检查但**运行时仍坏输出**的候选也会被跳过、继续试下一个
 *   （超时不重试：与引擎无关，重试只会加倍等待）。任何跳过都进 status/skipped，不静默。
 *
 * 纯函数（解析/折叠/统计/导出）在 src/modules/music-hub/services/omrCore.mjs，
 * 浏览器与服务端共用同一份，避免口径分叉。
 */

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const toolsDir = join(rootDir, 'tools');

const CORE_URL = pathToFileURL(join(rootDir, 'src/modules/music-hub/services/omrCore.mjs')).href;
let corePromise = null;
function core() {
  if (!corePromise) corePromise = import(CORE_URL);
  return corePromise;
}

/** 工具缺失时给用户的明确指引（界面直接展示） */
export const OMR_GUIDANCE = [
  '未找到可用的简谱识别引擎（dolce CLI，本地外部工具，二进制不入库）。',
  '获取：GitHub Releases 下载 dolce-cli-0.9.0-win32-x64.zip（lodebar2026/dolce，MIT 许可，约 66MB，解压即用、全程离线）。',
  '放置（三选一）：',
  '1) 设置环境变量 DOLCE_CLI 指向一套**完整** dolce 目录里的 dolce.exe 绝对路径（当前推荐，最省事）；',
  '2) 用本机已装位置：引擎会自动在 D:/music-research/dolce/dolce-cli-*/ 下寻找，无需任何配置；',
  '3) 把**完整包**解压到本项目的 tools/ 目录（tools/ 已在 .gitignore，不会入库）——必须包含同目录的 models/（识别模型与 OCR 字典），只拷 dolce.exe 会报「读 OCR 字典…系统找不到指定的路径」。',
  '放好后运行 npm run omr:check 自检（它会验证引擎存在、可运行、并能跑通一张自造简谱）。',
].join('\n');

const OMR_KINDS = ['auto', 'jianpu', 'staff'];
const MAX_CAPTURE = 64 * 1024; // stdout/stderr 截断上限

/** OMR 领域错误（带稳定 code，代理层映射 HTTP 状态与中文文案） */
export class OmrError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'OmrError';
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* 可执行文件定位                                                      */
/* ------------------------------------------------------------------ */

const IS_WIN = process.platform === 'win32';
const EXE_NAME = IS_WIN ? 'dolce.exe' : 'dolce';

/** 本机已装位置（选型期安装，仅本机便利；README 有说明） */
const KNOWN_LOCAL_PATTERNS = IS_WIN
  ? ['D:/music-research/dolce/dolce-cli-*/' + EXE_NAME]
  : [];

/** 从 PATH 找可执行文件（win: where.exe；其余: which） */
function fromPath() {
  try {
    const cmd = IS_WIN ? 'where.exe' : 'which';
    const out = execFileSync(cmd, ['dolce'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first && existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

/** tools/ 目录下所有约定位置（tools/dolce.exe 与 tools/<dolce*>/dolce.exe，按名排序保证可复算） */
function toolsCandidates(dir = toolsDir) {
  const out = [];
  const direct = join(dir, EXE_NAME);
  if (existsSync(direct)) out.push(direct);
  try {
    const dirs = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^dolce/i.test(d.name))
      .map((d) => d.name)
      .sort();
    for (const name of dirs) out.push(join(dir, name, EXE_NAME));
  } catch {
    // 目录不存在或读不了：只有 direct 一个候选（也可能没有）
  }
  return out;
}

/** 本机已装位置的所有匹配（多个版本按名倒序，新的优先） */
function knownLocalCandidates() {
  const out = [];
  for (const pattern of KNOWN_LOCAL_PATTERNS) {
    // 简易 glob：只展开一层 *
    const star = pattern.indexOf('*');
    if (star < 0) {
      out.push(pattern);
      continue;
    }
    const prefix = pattern.slice(0, star);
    const suffix = pattern.slice(star + 1);
    const dir = dirname(prefix);
    const namePrefix = prefix.slice(dir.length + 1);
    try {
      const hits = readdirSync(dir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name.startsWith(namePrefix))
        .map((d) => join(dir, d.name) + suffix)
        .sort()
        .reverse();
      out.push(...hits);
    } catch {
      // 目录不存在
    }
  }
  return out;
}

/**
 * 一套 dolce 安装是否完整可用（静态检查，不启动进程）。
 *
 * 实测（2026-11-28）：exe + VC++ dll + Bravura 字体 + **同目录 models/**（两个 ONNX
 * 模型 + ppocrv6_dict.txt，即报错里说的「OCR 字典」）才能跑通 omr；资源按 exe 所在
 * 目录解析，与 cwd 无关。包内 README 另支持 OMR_MODELS 指定模型目录。
 */
export function isDolceInstallComplete(exePath, env = process.env) {
  if (!exePath || !existsSync(exePath)) return false;
  const modelsDir = env.OMR_MODELS && env.OMR_MODELS.trim() ? env.OMR_MODELS.trim() : join(dirname(exePath), 'models');
  try {
    if (!existsSync(modelsDir)) return false;
    return readdirSync(modelsDir).length > 0;
  } catch {
    return false;
  }
}

/**
 * 列出全部候选安装（顺序：DOLCE_CLI → 项目 tools/ → PATH → 本机已装位置）。
 * 每个候选先过静态完整性检查；不完整/不存在的进 skipped（含原因），不当成可用。
 * options 供测试注入（env / toolsDir / pathLookup / knownDirs）。
 */
export function listDolceCandidates(options = {}) {
  const env = options.env ?? process.env;
  const pathLookup = options.pathLookup ?? fromPath;
  const knownDirs = options.knownDirs ?? knownLocalCandidates;
  const candidates = [];
  const skipped = [];
  const consider = (path, source) => {
    if (!path) return;
    if (!existsSync(path)) {
      skipped.push({ path, source, reason: '文件不存在' });
      return;
    }
    if (!isDolceInstallComplete(path, env)) {
      skipped.push({ path, source, reason: '安装不完整：缺少同目录 models/（识别模型与 OCR 字典），只拷 exe/dll 跑不了 omr' });
      return;
    }
    candidates.push({ path, source });
  };

  const fromEnv = env.DOLCE_CLI && String(env.DOLCE_CLI).trim();
  if (fromEnv) consider(fromEnv.trim(), '环境变量 DOLCE_CLI');
  for (const p of toolsCandidates(options.toolsDir ?? toolsDir)) consider(p, '项目 tools/ 目录');
  consider(pathLookup(), '系统 PATH');
  for (const p of knownDirs()) consider(p, '本机已装位置');
  return { candidates, skipped };
}

/** 工具缺失时的中文提示（附上被跳过的问题安装，不静默） */
export function toolMissingMessage(skipped = []) {
  let msg = OMR_GUIDANCE;
  if (skipped.length > 0) {
    msg += '\n\n本次跳过的问题安装：\n' + skipped.map((s) => '- ' + s.source + '：' + s.path + '（' + s.reason + '）').join('\n');
  }
  return msg;
}

/**
 * 定位 dolce 可执行文件（兼容旧形状）。顺序：DOLCE_CLI → tools/ → PATH → 本机已装位置；
 * 返回 { found, path, source, skipped }。残缺副本被跳过并记入 skipped。
 */
export function resolveDolceExecutable() {
  const { candidates, skipped } = listDolceCandidates();
  if (candidates.length === 0) return { found: false, path: null, source: null, skipped };
  return { found: true, path: candidates[0].path, source: candidates[0].source, skipped };
}

/** 从引擎包内 README 读版本（# dolce-cli 0.9.0），失败时从目录名推断 */
function detectVersion(exePath) {
  try {
    const readme = join(dirname(exePath), 'README.md');
    if (existsSync(readme)) {
      const m = readFileSync(readme, 'utf8').match(/dolce-cli\s+([0-9][\w.+-]*)/i);
      if (m) return m[1];
    }
  } catch {
    // 忽略
  }
  const m = /dolce-cli-([0-9][\w.+-]*)/i.exec(exePath);
  return m ? m[1] : '未知版本';
}

/** 工具自检：候选完整性 + 版本 + 能否跑通 --help（跳过残缺副本，见文件头说明） */
export async function checkDolce(options = {}) {
  const { candidates, skipped } = options.candidates
    ? { candidates: options.candidates, skipped: options.skipped ?? [] }
    : listDolceCandidates();
  if (candidates.length === 0) {
    return {
      available: false,
      executable: null,
      source: null,
      version: null,
      skipped,
      guidance: toolMissingMessage(skipped),
    };
  }
  const cand = candidates[0];
  const version = detectVersion(cand.path);
  let runnable = false;
  let runDetail = '';
  try {
    const run = await runProcess(cand.path, ['--help'], 15_000);
    runnable = run.code === 0 && /dolce omr/.test(run.stdout + run.stderr);
    if (!runnable) runDetail = 'dolce --help 未按预期返回（exit=' + run.code + '）';
  } catch (e) {
    runDetail = e instanceof Error ? e.message : String(e);
  }
  return {
    available: runnable,
    executable: cand.path,
    source: cand.source,
    version,
    skipped,
    guidance: runnable ? undefined : '引擎存在但无法运行：' + runDetail + '\n' + OMR_GUIDANCE,
  };
}

/* ------------------------------------------------------------------ */
/* 进程执行（超时 / 输出截断）                                          */
/* ------------------------------------------------------------------ */

function runProcess(exe, args, timeoutMs) {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const child = spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code,
        timedOut,
        stdout: stdout.slice(0, MAX_CAPTURE),
        stderr: stderr.slice(0, MAX_CAPTURE),
        ms: Date.now() - started,
      });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // 已退出
      }
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // 已退出
        }
      }, 2000).unref?.();
    }, timeoutMs);
    child.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('error', (err) => {
      stderr += '\n[spawn] ' + (err && err.message ? err.message : String(err));
      finish(-1);
    });
    child.on('close', (code) => finish(code ?? -1));
  });
}

/* ------------------------------------------------------------------ */
/* 识别主流程                                                          */
/* ------------------------------------------------------------------ */

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
  'image/tiff': '.tif',
  'application/pdf': '.pdf',
};

/** 调号 fifths → 调名（简谱 K: 用） */
function keyNameOfFifths(fifths) {
  const map = { '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#' };
  return map[String(fifths)] ?? 'C';
}

/**
 * 识别一张图片（Buffer）→ 可编辑谱数据。
 *
 * 候选遍历（残缺副本守卫，见文件头）：静态完整的候选依次尝试；某个候选跑不出谱面
 * （退出码非 0 / 缺输出 / 0 音符）时**跳过它继续下一个**，全部失败才抛错（附尝试记录）。
 * 超时（OMR_TIMEOUT）与图片过小（OMR_BAD_IMAGE）与具体引擎无关，立即抛出、不重试。
 *
 * options.candidates / options.runProcess 仅供测试注入。
 */
export async function recognizeImageBuffer(buf, options = {}) {
  const kind = OMR_KINDS.includes(options.kind) ? options.kind : 'auto';
  const timeoutMs = Math.max(1000, options.timeoutMs ?? Number(process.env.OMR_TIMEOUT_MS || 60_000));
  const { candidates, skipped } = options.candidates
    ? { candidates: options.candidates, skipped: options.skipped ?? [] }
    : listDolceCandidates();
  if (candidates.length === 0) throw new OmrError('OMR_TOOL_MISSING', toolMissingMessage(skipped));
  if (!buf || buf.length < 64) throw new OmrError('OMR_BAD_IMAGE', '图片数据为空或过小，请重新选择一张清晰的简谱/五线谱图片。');
  const run = options.runProcess ?? runProcess;

  const work = await mkdtemp(join(tmpdir(), 'xianyin-omr-'));
  try {
    const ext = EXT_BY_MIME[String(options.mimeType || '').toLowerCase()] ?? '.png';
    const input = join(work, 'input' + ext);
    await writeFile(input, buf);

    let firstError = null;
    for (const cand of candidates) {
      try {
        return await recognizeWithCandidate(cand, input, work, kind, timeoutMs, run);
      } catch (e) {
        // 超时/图片问题与引擎无关：立即抛出（不换引擎重试，避免加倍等待）
        if (e instanceof OmrError && (e.code === 'OMR_TIMEOUT' || e.code === 'OMR_BAD_IMAGE')) throw e;
        if (!firstError) firstError = e;
        // 其余（坏输出/ spawn 失败）：记下，换下一个候选
      }
    }
    const tried = candidates.map((c) => c.source + '：' + c.path).join('；');
    throw new OmrError(
      firstError?.code ?? 'OMR_BAD_OUTPUT',
      (firstError?.message ?? '识别失败。') + '\n（已依次尝试 ' + candidates.length + ' 个引擎安装全部失败：' + tried + '；可运行 npm run omr:check 排查）',
    );
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** 用单个候选跑识别：musicxml 主路线 → 123 兜底 → 都空则抛 OMR_BAD_OUTPUT */
async function recognizeWithCandidate(cand, input, work, kind, timeoutMs, run) {
  // 主路线：musicxml（含完整音高与八度）
  const outXml = join(work, 'out.musicxml');
  const r1 = await run(cand.path, ['omr', input, '--kind=' + kind, '-f', 'musicxml', '-o', outXml], timeoutMs);
  if (r1.timedOut) {
    throw new OmrError('OMR_TIMEOUT', '识谱超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒）。可换一张更小/更清晰的图片，或调大环境变量 OMR_TIMEOUT_MS 后重试。');
  }
  if (r1.code === 0 && existsSync(outXml)) {
    const c = await core();
    const parsed = c.parseMusicXmlNotes(await readFile(outXml, 'utf-8'));
    if (parsed.notes.length > 0) return finalize(c, parsed, 'musicxml', r1.ms, kind, cand);
  }

  // 兜底路线：123 文本
  const out123 = join(work, 'out.123');
  const r2 = await run(cand.path, ['omr', input, '--kind=' + kind, '-f', '123', '-o', out123], timeoutMs);
  if (r2.timedOut) {
    throw new OmrError('OMR_TIMEOUT', '识谱超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒）。可换一张更小/更清晰的图片，或调大环境变量 OMR_TIMEOUT_MS 后重试。');
  }
  if (r2.code === 0 && existsSync(out123)) {
    const c = await core();
    const parsed = c.parseJianpu123(await readFile(out123, 'utf-8'));
    if (parsed.notes.length > 0) {
      // 123 只有相对八度点：以首个音为 C4 基准展开为绝对音高
      const notes = parsed.notes.map((n) => {
        const octave = 4 + n.octaveShift;
        const midi = c.midiOfDegree(n.degree, n.alter, octave);
        return {
          midi,
          step: n.degree,
          alter: n.alter,
          octave,
          degree: n.degree,
          accidental: n.accidental,
          start: n.start,
          length: n.length,
          voice: 1,
        };
      });
      return finalize(c, { title: parsed.title, keyFifths: 0, beats: parsed.beats, beatType: parsed.beatType, notes }, '123', r2.ms, kind, cand);
    }
  }

  const detail = (r1.stderr || r2.stderr || r1.stdout || '').trim().split(/\r?\n/).slice(0, 3).join('；');
  throw new OmrError(
    'OMR_BAD_OUTPUT',
    '识别失败：引擎没有产出可用谱面（可能不是简谱/五线谱图片，或拍摄过于模糊）。' + (detail ? '引擎输出：' + detail : ''),
  );
}

/** 组装最终结果：八度折叠 + 123 文本 + 诊断信息（cand = 实际跑通的候选安装） */
function finalize(c, parsed, via, engineMs, kind, cand) {
  const folded = c.foldOctaves(parsed.notes);
  const score = {
    title: parsed.title || '未命名曲谱',
    key: keyNameOfFifths(parsed.keyFifths ?? 0),
    keyFifths: parsed.keyFifths ?? 0,
    beats: parsed.beats ?? 4,
    beatType: parsed.beatType ?? 4,
    bpm: 90,
    notes: folded.notes,
  };
  const jianpu123 = c.toJianpu123(folded.notes, {
    title: score.title,
    key: score.key,
    beats: score.beats,
    beatType: score.beatType,
    bpm: score.bpm,
  });
  return {
    ok: true,
    via,
    kind,
    engineMs,
    executable: cand.path,
    baselineOctave: folded.baselineOctave,
    octaveFixes: folded.fixes,
    score,
    jianpu123,
  };
}

/** 便捷入口：识别文件路径（验收脚本用） */
export async function recognizeImageFile(filePath, options = {}) {
  const { readFile: rf } = await import('node:fs/promises');
  const buf = await rf(filePath);
  const mime = EXT_BY_MIME['.' + String(filePath).toLowerCase().split('.').pop()] ?? 'image/png';
  return recognizeImageBuffer(buf, { ...options, mimeType: mime });
}
