/**
 * 弦音阁「图片转谱」工具自检（npm run omr:check）。
 *
 * 检查项：
 *   1. dolce CLI 是否定位得到（DOLCE_CLI → 项目 tools/ → PATH → 本机已装位置）；
 *   2. 能否运行（--help 退出码与输出特征）；
 *   3. 能否跑通一张自造简谱小图（tests/fixtures/omr/jianpu_fixture.png；
 *      不存在且有 Pillow 时先用 scripts/gen-jianpu-fixture.py 生成）。
 *
 * 缺失时打印明确中文指引（去哪拿、怎么放、放哪），退出码 1；全部通过退出码 0。
 */

import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDolce, recognizeImageFile, OMR_GUIDANCE } from '../server/omrEngine.mjs';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const fixturePng = join(rootDir, 'tests/fixtures/omr/jianpu_fixture.png');

/** 找 Python（环境变量 OMR_PYTHON → py -3 → python），确认 Pillow 可用 */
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
  console.log('== 弦音阁「图片转谱」工具自检 ==');
  const status = await checkDolce();
  if (!status.available) {
    console.log('[失败] 引擎不可用');
    console.log(status.guidance || OMR_GUIDANCE);
    return 1;
  }
  console.log('[通过] 引擎可运行');
  console.log('  路径：' + status.executable);
  console.log('  来源：' + status.source);
  console.log('  版本：dolce CLI ' + status.version);

  // 冒烟：跑一张自造简谱
  let png = fixturePng;
  if (!existsSync(png)) {
    const py = findPython();
    if (!py) {
      console.log('[跳过] 冒烟识别：找不到带 Pillow 的 Python（可设 OMR_PYTHON），且 fixtures 里没有现成图');
      return 0;
    }
    console.log('[信息] fixtures 里没有现成图，先用 gen-jianpu-fixture.py 生成…');
    execFileSync(py.cmd, [...py.args, join(rootDir, 'scripts/gen-jianpu-fixture.py'), join(rootDir, 'tests/fixtures/omr')], { stdio: 'inherit' });
  }
  if (!existsSync(png)) {
    console.log('[失败] 冒烟图不存在：' + png);
    return 1;
  }
  try {
    const r = await recognizeImageFile(png, { kind: 'jianpu' });
    console.log('[通过] 冒烟识别：' + png);
    console.log('  路线 ' + r.via + ' · ' + r.engineMs + 'ms · 识别到 ' + r.score.notes.length + ' 个音符 · 八度折叠 ' + r.octaveFixes.length + ' 处');
    if (r.score.notes.length === 0) {
      console.log('[失败] 引擎跑通但 0 音符');
      return 1;
    }
    return 0;
  } catch (e) {
    console.log('[失败] 冒烟识别出错：' + (e instanceof Error ? e.message : String(e)));
    return 1;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
