import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildMidi,
  degreeOfPc,
  foldOctaves,
  locateErrors,
  midiOfDegree,
  multisetStats,
  parseJianpu123,
  parseMusicXmlNotes,
  pitchNameOfMidi,
  toJianpu123,
  type OmrNote,
} from '../services/omrCore.mjs';
import { omrErrorMessage, recognizeImage } from '../services/omr';
import {
  checkDolce,
  isDolceInstallComplete,
  listDolceCandidates,
  OmrError,
  recognizeImageBuffer,
  resolveDolceExecutable,
} from '../../../../server/omrEngine.mjs';

// vitest 的 cwd 即项目根（package.json 所在目录）
const FIXTURES = join(process.cwd(), 'tests/fixtures/omr');
const fixturePath = (name: string) => join(FIXTURES, name);

/** 存档的 dolce CLI 输出（对自造简谱图的识别结果，选型线固化） */
const archivedXml = readFileSync(fixturePath('dolce_jianpu.musicxml'), 'utf-8');
/** 自造素材真值（digit[+|-]\t拍数） */
function loadTruth() {
  return readFileSync(fixturePath('jianpu_fixture.truth.txt'), 'utf-8')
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
        midi: midiOfDegree(degree, 0, octave),
        length: Number(beats),
        alter: 0,
        accidental: '',
        step: degree,
        start: 0,
        voice: 1,
      } as OmrNote;
    });
}

function mk(midi: number, start: number, length: number): OmrNote {
  return {
    midi,
    step: '',
    alter: 0,
    octave: Math.floor(midi / 12) - 1,
    degree: degreeOfPc(((midi % 12) + 12) % 12),
    accidental: '',
    start,
    length,
    voice: 1,
  };
}

afterEach(() => {
  delete process.env.DOLCE_CLI;
});

/* ------------------------------------------------------------------ */
/* 解析                                                                */
/* ------------------------------------------------------------------ */

describe('MusicXML 解析（dolce -f musicxml 输出）', () => {
  const parsed = parseMusicXmlNotes(archivedXml);

  it('解析出 35 个音符与曲名/调号/拍号', () => {
    expect(parsed.notes).toHaveLength(35);
    expect(parsed.title).toBe('识谱测试曲（自造素材）');
    expect(parsed.keyFifths).toBe(0);
    expect(parsed.beats).toBe(4);
    expect(parsed.beatType).toBe(4);
  });

  it('首个音为 C4，起始时间按时值推进', () => {
    expect(parsed.notes[0].midi).toBe(60);
    expect(parsed.notes[0].degree).toBe('1');
    expect(parsed.notes[0].start).toBe(0);
    expect(parsed.notes[0].length).toBe(1);
    expect(parsed.notes[1].midi).toBe(62);
    expect(parsed.notes[1].start).toBe(1);
  });

  it('跳过休止符与和弦附加音', () => {
    const xml = [
      '<score-partwise><part id="P1"><measure number="1">',
      '<attributes><divisions>4</divisions></attributes>',
      '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>',
      '<note><rest/><duration>4</duration><type>quarter</type></note>',
      '<note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>',
      '<note><pitch><step>G</step><octave>4</octave></pitch><duration>4</duration><type>quarter</type></note>',
      '</measure></part></score-partwise>',
    ].join('');
    const r = parseMusicXmlNotes(xml);
    expect(r.notes.map((n) => n.midi)).toEqual([60, 67]); // 休止跳过；和弦附加音跳过、保留主音
    expect(r.notes[1].start).toBe(2); // 休止符推进了时间
  });

  it('空/坏输出返回 0 音符（不抛错）', () => {
    expect(parseMusicXmlNotes('').notes).toHaveLength(0);
    expect(parseMusicXmlNotes('<garbage/>').notes).toHaveLength(0);
  });
});

describe('123 简谱文本解析', () => {
  it('解析字段头、八度点、减时线与增时线', () => {
    const r = parseJianpu123(['X:1', 'T:测试', 'K:1=F', 'M:3/4', 'L:1/4', '5, | 1 - 3_ 1_ | 3 - 2 |', 'w:歌词行跳过'].join('\n'));
    expect(r.key).toBe('F');
    expect(r.beats).toBe(3);
    expect(r.unitBeats).toBe(1);
    expect(r.notes.map((n) => n.degree)).toEqual(['5', '1', '3', '1', '3', '2']);
    expect(r.notes[0].octaveShift).toBe(-1); // 低八度点
    expect(r.notes[1].length).toBe(2); // 增时线 - 加一拍
    expect(r.notes[2].length).toBe(0.5); // 减时线 _ 减半
  });

  it('与 toJianpu123 导出往返一致（度数与时值）', () => {
    const parsed = parseMusicXmlNotes(archivedXml);
    const text = toJianpu123(parsed.notes, { title: '往返', beats: 4, beatType: 4, bpm: 90 });
    const back = parseJianpu123(text);
    expect(back.notes).toHaveLength(parsed.notes.length);
    expect(back.notes.every((n, i) => n.degree === parsed.notes[i].degree)).toBe(true);
    expect(back.notes.every((n, i) => Math.abs(n.length - parsed.notes[i].length) < 1e-9)).toBe(true);
  });

  it('解析 dolce 的 123 输出（35 个音级）', () => {
    const r = parseJianpu123('%123-1.0\n\nT:识谱测试曲（自造素材）\nK:1=C\nM:4/4\n1 2 3 4 5 6 7 1 | 7 6 5 4 3 2 1 5 4 3 2 | 2 3 4 1 5 5 5 6 7 7 1 1 7 6 5 1 |]');
    expect(r.notes).toHaveLength(35);
    expect(r.notes.map((n) => n.degree).join('')).toBe('12345671765432154322341555677117651');
  });
});

/* ------------------------------------------------------------------ */
/* 八度折叠后处理（可解释、可复算）                                       */
/* ------------------------------------------------------------------ */

describe('八度折叠（按简谱音级语义）', () => {
  it('规则1 基线折叠：超出基线 ±1 八度区间的音折回区间并记录理由', () => {
    const { notes, fixes, baselineOctave } = foldOctaves([mk(60, 0, 1), mk(62, 1, 1), mk(84, 2, 1), mk(60, 3, 1)]);
    expect(baselineOctave).toBe(4);
    expect(notes.map((n) => n.midi)).toEqual([60, 62, 72, 60]); // C6 → C5
    expect(fixes).toHaveLength(1);
    expect(fixes[0].from).toBe('C6');
    expect(fixes[0].to).toBe('C5');
    expect(fixes[0].semitones).toBe(-12);
    expect(fixes[0].rule).toBe('baseline-fold');
    expect(fixes[0].reason).toContain('偏高');
    expect(notes[2].folded?.rule).toBe('baseline-fold');
  });

  it('规则2 轮廓修复：>12 半音的孤立跳进且移八度后跳进收敛时折叠', () => {
    const { notes, fixes } = foldOctaves([mk(60, 0, 1), mk(62, 1, 1), mk(76, 2, 1), mk(65, 3, 1)]);
    expect(notes.map((n) => n.midi)).toEqual([60, 62, 64, 65]); // E5 → E4
    expect(fixes).toHaveLength(1);
    expect(fixes[0].rule).toBe('contour-repair');
    expect(fixes[0].reason).toContain('跳进');
  });

  it('合法的八度跳进（=12 半音）不动', () => {
    const { notes, fixes } = foldOctaves([mk(60, 0, 1), mk(72, 1, 1), mk(60, 2, 1)]);
    expect(fixes).toHaveLength(0);
    expect(notes.map((n) => n.midi)).toEqual([60, 72, 60]);
  });

  it('对存档识别结果 0 处折叠（误差是漏识别八度点，不发明八度）', () => {
    const parsed = parseMusicXmlNotes(archivedXml);
    const { fixes } = foldOctaves(parsed.notes);
    expect(fixes).toHaveLength(0);
  });

  it('空输入不抛错', () => {
    expect(foldOctaves([]).fixes).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* multiset 统计（与选型报告口径一致）                                    */
/* ------------------------------------------------------------------ */

describe('multiset 统计与误差定位', () => {
  it('multiset 匹配：recall/precision/missing/extra', () => {
    const s = multisetStats(['C4', 'D4', 'E4'], ['C4', 'D4', 'F4', 'G4']);
    expect(s.matched).toBe(2);
    expect(s.recall).toBeCloseTo(0.5, 6);
    expect(s.precision).toBeCloseTo(2 / 3, 6);
    expect(s.missing).toEqual(['F4', 'G4']);
    expect(s.extra).toEqual(['E4']);
  });

  it('存档识别结果 vs 自造真值：音级 34/36、全音高 26/36、八度点误差 8 处', () => {
    const parsed = parseMusicXmlNotes(archivedXml);
    const gt = loadTruth();
    const loc = locateErrors(parsed.notes, gt);
    expect(loc.degree.matched).toBe(34);
    expect(loc.degree.gtCount).toBe(36);
    expect(loc.degree.recall).toBeCloseTo(34 / 36, 6);
    expect(loc.pitch.matched).toBe(26);
    expect(loc.pitch.recall).toBeCloseTo(26 / 36, 6);
    expect(loc.octaveErrors).toBe(8);
    expect(loc.detected).toBe(35);
    expect(loc.truthCount).toBe(36);
  });
});

/* ------------------------------------------------------------------ */
/* 导出：123 文本 / MIDI                                                */
/* ------------------------------------------------------------------ */

describe('导出', () => {
  it('toJianpu123 输出字段头与小节线', () => {
    const text = toJianpu123([mk(60, 0, 1), mk(62, 1, 1), mk(64, 2, 0.5), mk(65, 2.5, 0.5)], { title: 'T', bpm: 90 });
    expect(text).toContain('X:1');
    expect(text).toContain('K:1=C');
    expect(text).toContain('M:4/4');
    expect(text).toContain('Q:1/4=90');
    expect(text).toContain('1 2 3_ 4_ |');
  });

  it('八度点导出：高八度加引号', () => {
    const text = toJianpu123([mk(60, 0, 1), mk(72, 1, 1)], { beats: 4, beatType: 4 });
    expect(text).toContain("1 1'");
  });

  it('buildMidi 产出合法 SMF（MThd 头、速度与音符事件）', () => {
    const bytes = buildMidi([mk(60, 0, 1), mk(64, 1, 0.5)], { bpm: 120 });
    const arr = Array.from(bytes);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(bytes[8]).toBe(0); // format 高位
    expect(bytes[9]).toBe(0); // format 0
    expect(bytes[10]).toBe(0); // ntrks 高位
    expect(bytes[11]).toBe(1); // ntrks = 1
    expect((bytes[12] << 8) | bytes[13]).toBe(480); // PPQ
    expect(String.fromCharCode(...bytes.slice(14, 18))).toBe('MTrk');
    // 速度事件 0xFF 0x51 0x03 + 24bit 微秒（120bpm = 500000）
    const tempoIndex = bytes.indexOf(0xff);
    expect(bytes[tempoIndex + 1]).toBe(0x51);
    const micros = (bytes[tempoIndex + 3] << 16) | (bytes[tempoIndex + 4] << 8) | bytes[tempoIndex + 5];
    expect(micros).toBe(500000);
    // note-on（C4 力度 80）与 note-off 事件存在
    const hasSeq = (seq: number[]) => {
      for (let i = 0; i + seq.length <= arr.length; i += 1) {
        if (seq.every((v: number, j: number) => arr[i + j] === v)) return true;
      }
      return false;
    };
    expect(hasSeq([0x90, 60, 80])).toBe(true);
    expect(hasSeq([0x80, 60, 0])).toBe(true);
  });

  it('音级/音名换算', () => {
    expect(degreeOfPc(0)).toBe('1');
    expect(degreeOfPc(11)).toBe('7');
    expect(midiOfDegree('1', 0, 4)).toBe(60);
    expect(midiOfDegree('7', 0, 4)).toBe(71);
    expect(pitchNameOfMidi(60)).toBe('C4');
    expect(pitchNameOfMidi(61)).toBe('C#4');
    expect(pitchNameOfMidi(72)).toBe('C5');
  });
});

/* ------------------------------------------------------------------ */
/* 降级路径：工具缺失 / 坏输出（引擎层）                                  */
/* ------------------------------------------------------------------ */

describe('引擎层降级', () => {
  const EXE = process.platform === 'win32' ? 'dolce.exe' : 'dolce';

  const caught = async (p: Promise<unknown>) => {
    try {
      await p;
      return null;
    } catch (e) {
      return e as OmrError;
    }
  };

  it('DOLCE_CLI 指向不存在路径 → 记入 skipped 并继续找其他候选（不静默）', () => {
    process.env.DOLCE_CLI = 'D:\definitely\not\dolce.exe';
    const { skipped } = listDolceCandidates();
    const envSkip = skipped.find((s) => s.source === '环境变量 DOLCE_CLI');
    expect(envSkip?.reason).toContain('不存在');
  });

  it('残缺副本守卫：tools/ 里只有 exe 没有 models/ → 跳过，改选同源完整安装', async () => {
    const base = await mkdtemp(join(tmpdir(), 'xianyin-omr-guard-'));
    try {
      const broken = join(base, 'tools', 'dolce-cli-0.9.0-win32-x64');
      const good = join(base, 'tools', 'dolce-cli-0.9.1-win32-x64');
      await mkdir(broken, { recursive: true });
      await mkdir(join(good, 'models'), { recursive: true });
      await writeFile(join(broken, EXE), ''); // 只拷 exe：复现合并方实测的失败形态
      await writeFile(join(good, EXE), '');
      await writeFile(join(good, 'models', 'ppocrv6_dict.txt'), '');
      const { candidates, skipped } = listDolceCandidates({
        env: {},
        toolsDir: join(base, 'tools'),
        pathLookup: () => null,
        knownDirs: () => [],
      });
      expect(candidates).toHaveLength(1);
      expect(candidates[0].path).toBe(join(good, EXE)); // 选中的是完整副本
      expect(skipped.some((s) => s.path === join(broken, EXE) && s.reason.includes('models/'))).toBe(true);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it('isDolceInstallComplete：exe+非空 models 才算完整；OMR_MODELS 可覆盖', async () => {
    const base = await mkdtemp(join(tmpdir(), 'xianyin-omr-complete-'));
    try {
      const dir = join(base, 'dolce-cli-0.9.0-win32-x64');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, EXE), '');
      expect(isDolceInstallComplete(join(dir, EXE), {})).toBe(false); // 缺 models/
      await mkdir(join(dir, 'models'), { recursive: true });
      expect(isDolceInstallComplete(join(dir, EXE), {})).toBe(false); // models 空目录也不算
      await writeFile(join(dir, 'models', 'ch_PP-OCRv6_small_rec_infer.onnx'), '');
      expect(isDolceInstallComplete(join(dir, EXE), {})).toBe(true);
      expect(isDolceInstallComplete(join(dir, EXE), { OMR_MODELS: join(base, 'elsewhere') })).toBe(false);
      await mkdir(join(base, 'elsewhere'), { recursive: true });
      await writeFile(join(base, 'elsewhere', 'ppocrv6_dict.txt'), '');
      expect(isDolceInstallComplete(join(dir, EXE), { OMR_MODELS: join(base, 'elsewhere') })).toBe(true);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  });

  it('工具缺失（无任何可用候选）→ OMR_TOOL_MISSING，message 含获取/放置/tools/ 与被跳过原因', async () => {
    const e = await caught(
      recognizeImageBuffer(Buffer.alloc(4096, 1), {
        candidates: [],
        skipped: [{ path: 'D:/x/tools/dolce.exe', source: '项目 tools/ 目录', reason: '安装不完整：缺少同目录 models/' }],
      }),
    );
    expect(e).toBeInstanceOf(OmrError);
    expect(e?.code).toBe('OMR_TOOL_MISSING');
    expect(e?.message).toContain('获取');
    expect(e?.message).toContain('放置');
    expect(e?.message).toContain('tools/');
    expect(e?.message).toContain('安装不完整');
  });

  it('图片数据过小 → OMR_BAD_IMAGE（中文提示，与引擎无关不重试）', async () => {
    const e = await caught(recognizeImageBuffer(Buffer.alloc(8, 0), { candidates: [{ path: process.execPath, source: 'test' }] }));
    expect(e?.code).toBe('OMR_BAD_IMAGE');
  });

  it('引擎跑不出谱面（假引擎）→ OMR_BAD_OUTPUT，不假装成功', async () => {
    const run = async () => ({ code: 1, timedOut: false, stdout: '', stderr: '✗ 读 OCR 字典', ms: 5 });
    const e = await caught(
      recognizeImageBuffer(Buffer.from('not an image at all, but big enough to pass the size gate........', 'utf-8'), {
        candidates: [{ path: 'A', source: 'test' }],
        runProcess: run,
      }),
    );
    expect(e?.code).toBe('OMR_BAD_OUTPUT');
    expect(e?.message).toContain('识别失败');
  });

  it('运行时残缺：主候选坏输出 → 跳过它，改用的下一个候选（合并方实测场景）', async () => {
    const run = async (exe: string, args: string[]) => {
      if (exe === 'A') return { code: 1, timedOut: false, stdout: '', stderr: '✗ 读 OCR 字典（…public/redist/ocr）：系统找不到指定的路径', ms: 5 };
      const oi = args.indexOf('-o');
      await writeFile(args[oi + 1], archivedXml); // B 是完整安装：正常产出
      return { code: 0, timedOut: false, stdout: '', stderr: '', ms: 7 };
    };
    const r = await recognizeImageBuffer(readFileSync(fixturePath('jianpu_fixture.png')), {
      candidates: [
        { path: 'A', source: '项目 tools/ 目录' },
        { path: 'B', source: '本机已装位置' },
      ],
      runProcess: run,
    });
    expect(r.executable).toBe('B');
    expect(r.via).toBe('musicxml');
    expect(r.score.notes.length).toBe(35);
  });

  it('全部候选都坏 → 抛错并附「依次尝试 N 个」记录', async () => {
    const run = async () => ({ code: 1, timedOut: false, stdout: '', stderr: 'boom', ms: 5 });
    const e = await caught(
      recognizeImageBuffer(Buffer.alloc(4096, 1), {
        candidates: [
          { path: 'A', source: '项目 tools/ 目录' },
          { path: 'B', source: '系统 PATH' },
        ],
        runProcess: run,
      }),
    );
    expect(e?.code).toBe('OMR_BAD_OUTPUT');
    expect(e?.message).toContain('依次尝试 2 个');
  });

  it('超时不换引擎重试（立即抛出，避免加倍等待）', async () => {
    let calls = 0;
    const run = async () => {
      calls += 1;
      return { code: 0, timedOut: true, stdout: '', stderr: '', ms: 60_000 };
    };
    const e = await caught(
      recognizeImageBuffer(Buffer.alloc(4096, 1), {
        candidates: [
          { path: 'A', source: '项目 tools/ 目录' },
          { path: 'B', source: '系统 PATH' },
        ],
        runProcess: run,
      }),
    );
    expect(e?.code).toBe('OMR_TIMEOUT');
    expect(calls).toBe(1);
  });

  it('checkDolce 无可用候选 → available=false 与 guidance（含被跳过原因）', async () => {
    const s = await checkDolce({
      candidates: [],
      skipped: [{ path: 'D:/x/tools/dolce.exe', source: '项目 tools/ 目录', reason: '安装不完整：缺少同目录 models/' }],
    });
    expect(s.available).toBe(false);
    expect(s.guidance).toContain('npm run omr:check');
    expect(s.guidance).toContain('安装不完整');
  });
});

/* ------------------------------------------------------------------ */
/* 降级路径：服务层错误文案                                              */
/* ------------------------------------------------------------------ */

describe('服务层降级文案', () => {
  it('错误码 → 中文可操作提示', () => {
    expect(omrErrorMessage({ code: 'OMR_TIMEOUT', message: '识谱超时' })).toContain('超时');
    expect(omrErrorMessage({ code: 'OMR_TOOL_MISSING', message: '未找到引擎' })).toContain('指引');
    expect(omrErrorMessage({ code: 'OMR_BAD_OUTPUT', message: '识别失败' })).toContain('录音出谱');
    expect(omrErrorMessage({ code: 'OMR_BUSY', message: '正在识别另一张图片' })).toContain('另一张图片');
    expect(omrErrorMessage(null)).toContain('识谱失败');
  });

  it('recognizeImage：服务端 503 + 错误体 → 抛出带指引的 Error', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ error: { message: '未找到简谱识别引擎。放置：tools/ 目录。', code: 'OMR_TOOL_MISSING' } }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;
    try {
      await expect(recognizeImage(new Blob([new Uint8Array(256)], { type: 'image/png' }))).rejects.toThrow(/tools\//);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('recognizeImage：429 并发 → 明确提示', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: { message: '正在识别另一张图片，请稍候。', code: 'OMR_BUSY' } }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;
    try {
      await expect(recognizeImage(new Blob([new Uint8Array(256)], { type: 'image/png' }))).rejects.toThrow('正在识别另一张图片');
    } finally {
      globalThis.fetch = original;
    }
  });
});

/* ------------------------------------------------------------------ */
/* 端到端：自造图 → 引擎 → 统计（引擎不在场时跳过并说明原因）              */
/* ------------------------------------------------------------------ */

describe('端到端（自造简谱图）', () => {
  const resolved = resolveDolceExecutable();
  const reason = resolved.found ? '' : '本机未定位到 dolce CLI（DOLCE_CLI / tools/ / PATH 均无）；引擎装好后自动参与';

  it('识别自造图：检出 ≥30 音且音级 multiset 召回 ≥90%', async () => {
    if (!resolved.found) {
      console.warn('[skip] ' + reason);
      return;
    }
    const r = await recognizeImageBuffer(readFileSync(fixturePath('jianpu_fixture.png')), { kind: 'jianpu' });
    expect(r.score.notes.length).toBeGreaterThanOrEqual(30);
    const loc = locateErrors(r.score.notes, loadTruth());
    expect(loc.degree.recall).toBeGreaterThanOrEqual(0.9);
    // 123 文本可导出（字段头 + 终止线）
    expect(r.jianpu123).toContain('K:1=C');
    expect(r.jianpu123.trimEnd().endsWith('|]')).toBe(true);
  }, 60_000);
});
