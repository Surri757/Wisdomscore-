/**
 * 弦音阁「图片转谱」一键复算（npm run omr:accept）。
 *
 * 完整链路（全部可复算）：
 *   1. 定位 dolce CLI（DOLCE_CLI → 项目 tools/ → PATH → 本机已装位置），缺失即退出并给指引；
 *   2. 用 scripts/gen-jianpu-fixture.py 生成自造简谱图 + 真值（TEMP 目录，跑完清理）；
 *   3. 走与页面同一引擎层识别（server/omrEngine.mjs）；
 *   4. 按选型报告口径统计：音级 multiset 召回/精确率、全音高 multiset（八度折叠前后）、
 *      误差定位（八度点误差 / 音级误差 / 漏检 / 多检）、位置级对照；
 *   5. 门槛：音级 multiset 召回 ≥ 90%（选型实测 94.4%，留有余量）。
 *
 * 退出码：0 = 通过；1 = 未达门槛或统计失败；2 = 引擎/素材链缺失（附指引）。
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recognizeImageFile, resolveDolceExecutable, OMR_GUIDANCE } from '../server/omrEngine.mjs';
import { locateErrors, multisetStats, foldOctaves } from '../src/modules/music-hub/services/omrCore.mjs';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEGREE_PC = { '1': 0, '2': 2, '3': 4, '4': 5, '5': 7, '6': 9, '7': 11 };
const THRESHOLD = 0.9;

function pct(x) {
  return (100 * x).toFixed(1) + '%';
}

/** 真值文件（digit[+|-]	拍数）→ 音符序列（基线八度 4 = 中音 C） */
function parseTruth(text) {
  return text
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [token, beats] = line.split('\t');
      const degree = token.replace(/[+-]/, '');
      const octave = 4 + (token.includes('+') ? 1 : token.includes('-') ? -1 : 0);
      return {
        degree,
        octave,
        midi: DEGREE_PC[degree] + 12 * (octave + 1),
        length: Number(beats),
        alter: 0,
        accidental: '',
        step: degree,
        start: 0,
        voice: 1,
      };
    });
}

function findPython() {
  const candidates = [
    { cmd: process.env.OMR_PYTHON, args: [] },
    { cmd: 'py', args: ['-3'] },
    { cmd: 'python', args: [] },
    { cmd: 'python3', args: [] },
  ].filter((c) => c.cmd);
  for (const c of candidates) {
    try {
      execFileSync(c.cmd, [...c.args, '-c', 'import PIL'], { stdio: 'ignore' });
      return c;
    } catch {
      // 试下一个
    }
  }
  return null;
}

async function main() {
  console.log('== 弦音阁「图片转谱」一键复算 ==');

  // 1. 引擎
  const resolved = resolveDolceExecutable();
  if (!resolved.found) {
    console.log('[缺失] 未找到 dolce CLI，无法复算。');
    console.log(OMR_GUIDANCE);
    return 2;
  }

  // 2. 自造素材（TEMP）
  const py = findPython();
  if (!py) {
    console.log('[缺失] 找不到带 Pillow 的 Python（素材生成需要）。可设置 OMR_PYTHON 指向对应解释器，或 pip install Pillow。');
    return 2;
  }
  const work = await mkdtemp(join(tmpdir(), 'xianyin-omr-accept-'));
  try {
    execFileSync(py.cmd, [...py.args, join(rootDir, 'scripts/gen-jianpu-fixture.py'), work], { stdio: 'inherit' });
    const png = join(work, 'jianpu_fixture.png');
    const truthText = await readFile(join(work, 'jianpu_fixture.truth.txt'), 'utf-8');
    const gt = parseTruth(truthText);

    // 3. 识别（与页面同一引擎层）
    const r = await recognizeImageFile(png, { kind: 'jianpu' });
    const raw = r.score.notes;
    const folded = foldOctaves(raw);

    // 4. 统计（选型报告口径）
    const rawLoc = locateErrors(raw, gt);
    const foldLoc = locateErrors(folded.notes, gt);
    const posStats = multisetStats(
      raw.map((n) => n.degree),
      gt.map((n) => n.degree),
    );
    // 位置级（顺次）对照：长度不齐时按较短一方
    const n = Math.min(raw.length, gt.length);
    let posHit = 0;
    for (let i = 0; i < n; i += 1) if (raw[i].degree === gt[i].degree) posHit += 1;

    console.log('');
    console.log('素材：自造简谱（scripts/gen-jianpu-fixture.py 生成，真值 ' + gt.length + ' 音，素材自造无他人作品）');
    console.log('引擎：dolce CLI（' + resolved.source + '：' + resolved.path + '）');
    console.log('路线：' + r.via + ' · ' + r.engineMs + 'ms · 检出 ' + raw.length + '/' + gt.length + ' 音');
    console.log('');
    console.log('音级 multiset：' + rawLoc.degree.matched + '/' + rawLoc.degree.gtCount + ' = ' + pct(rawLoc.degree.recall) + ' recall，precision ' + rawLoc.degree.matched + '/' + rawLoc.degree.gotCount + ' = ' + pct(rawLoc.degree.precision));
    console.log('  位置级（顺次）音级命中：' + posHit + '/' + n);
    console.log('全音高 multiset（八度折叠前）：' + rawLoc.pitch.matched + '/' + rawLoc.pitch.gtCount + ' = ' + pct(rawLoc.pitch.recall) + '，precision ' + pct(rawLoc.pitch.precision));
    console.log('全音高 multiset（八度折叠后）：' + foldLoc.pitch.matched + '/' + foldLoc.pitch.gtCount + ' = ' + pct(foldLoc.pitch.recall) + '，precision ' + pct(foldLoc.pitch.precision) + '（折叠 ' + folded.fixes.length + ' 处，基线八度 ' + folded.baselineOctave + '）');
    console.log('误差定位：全音高未匹配 ' + rawLoc.pitch.missing.length + ' 处中，八度点误差 ' + rawLoc.octaveErrors + ' 处、音级误差 ' + rawLoc.degreeErrors + ' 处');
    if (rawLoc.octaveErrors > 0 && folded.fixes.length === 0) {
      console.log('说明：本图的八度点误差全部是「引擎漏识别八度点」（输出音都落在基线窗口内）——按设计折叠规则不发明八度点，');
      console.log('      此类误差需在页面音符列表里用 ↑/↓ 手工修订；「偏高/偏低超出基线区间」与「>12 半音孤立跳进」两类才自动折叠（见 __tests__/omr.test.ts）。');
    }
    if (rawLoc.pitch.extra.length) console.log('  多检（识别有、真值无）：' + rawLoc.pitch.extra.join(' '));
    if (rawLoc.degree.missing.length) console.log('  音级漏检：' + rawLoc.degree.missing.join(' '));
    if (folded.fixes.length) {
      console.log('八度折叠明细：');
      for (const f of folded.fixes) console.log('  第 ' + (f.index + 1) + ' 音 ' + f.from + ' → ' + f.to + '（' + f.rule + '：' + f.reason + '）');
    }
    console.log('');
    const pass = rawLoc.degree.recall >= THRESHOLD;
    console.log('门槛：音级 multiset 召回 ≥ ' + pct(THRESHOLD) + ' → ' + (pass ? 'PASS（' + pct(rawLoc.degree.recall) + '）' : 'FAIL（' + pct(rawLoc.degree.recall) + '）'));
    console.log('复算口径：multiset = |识别 ∩ 真值|（多重集，允许顺序错位）；八度点误差 = 音级匹配但八度不同的真值音。');
    return pass ? 0 : 1;
  } finally {
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
