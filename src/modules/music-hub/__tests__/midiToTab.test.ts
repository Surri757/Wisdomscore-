import { describe, expect, it } from 'vitest';
import { BASS_STANDARD, UKULELE_STANDARD } from '../theory/notes';
import {
  assignPosition,
  melodyToAlphaTex,
  quantizeMelody,
  type RawNote,
} from '../theory/midiToTab';

describe('把位分配', () => {
  it('E4（64）→ 1 弦空弦', () => {
    expect(assignPosition(64)).toEqual({ stringIndex: 5, fret: 0 });
  });

  it('C4（60）→ 2 弦 1 品（低把位优先）', () => {
    expect(assignPosition(60)).toEqual({ stringIndex: 4, fret: 1 });
  });

  it('超出范围的音返回 null', () => {
    expect(assignPosition(30)).toBeNull();
  });
});

describe('旋律量化', () => {
  it('秒 → 拍网格，同格取最高音', () => {
    // 90bpm：1 拍 = 60/90 ≈ 0.667s
    const raw: RawNote[] = [
      { midi: 60, startTimeSeconds: 0, durationSeconds: 0.6 },
      { midi: 72, startTimeSeconds: 0.01, durationSeconds: 0.6 }, // 同格高音覆盖
      { midi: 64, startTimeSeconds: 0.67, durationSeconds: 0.6 },
      { midi: 62, startTimeSeconds: 0.001, durationSeconds: 0.02 }, // 过短噪声被过滤
    ];
    const melody = quantizeMelody(raw, 90);
    expect(melody).toHaveLength(2);
    expect(melody[0].midi).toBe(72);
    expect(melody[0].start).toBe(0);
    expect(melody[1].start).toBe(1);
  });
});

describe('alphaTex 生成', () => {
  it('头部与音符语法', () => {
    const tex = melodyToAlphaTex(
      [
        { midi: 64, start: 0, length: 1 },
        { midi: 65, start: 1, length: 1 },
        { midi: 67, start: 3, length: 1 },
      ],
      { title: '测试', tempo: 90 },
    );
    expect(tex).toContain('\\title "测试"');
    expect(tex).toContain('\\tempo 90');
    expect(tex).toContain('\\ts 4 4');
    // E4 → 1 弦空弦：0.1；start=2 与 start=3 之间 1 拍间隙 → 休止符（":4 r" 形式）
    expect(tex).toContain('0.1');
    expect(tex).toContain(':4 r');
  });

  it('生成的谱面能被 alphaTab 实际解析', async () => {
    const at = await import('@coderline/alphatab');
    const tex = melodyToAlphaTex(
      [
        { midi: 60, start: 0, length: 1 },
        { midi: 62, start: 1, length: 0.5 },
        { midi: 64, start: 1.5, length: 0.5 },
        { midi: 65, start: 2, length: 1 },
        { midi: 67, start: 3, length: 1 },
        { midi: 69, start: 5, length: 2 },
      ],
      { title: '解析验证', tempo: 100 },
    );
    const importer = new at.importer.AlphaTexImporter();
    importer.initFromString(tex, new at.Settings());
    const score = importer.readScore();
    const notes = score.tracks[0].staves[0].bars.flatMap((b) =>
      b.voices.flatMap((v) => v.beats.flatMap((bt) => bt.notes)),
    );
    expect(notes.length).toBe(6);
    expect(score.tempo).toBe(100);
  });

  it('6 弦吉他标准调弦不输出 \\tuning（向后兼容）', () => {
    const tex = melodyToAlphaTex([{ midi: 64, start: 0, length: 1 }]);
    expect(tex).not.toContain('\\tuning');
  });

  it('尤克里里调弦：输出 \\tuning 头且弦号 ≤ 4', () => {
    const tex = melodyToAlphaTex(
      [
        { midi: 69, start: 0, length: 1 }, // A4 → 1 弦空弦
        { midi: 64, start: 1, length: 1 }, // E4 → 2 弦空弦
        { midi: 60, start: 2, length: 1 }, // C4 → 3 弦空弦
        { midi: 67, start: 3, length: 1 }, // G4 → 4 弦空弦
      ],
      { tuning: UKULELE_STANDARD },
    );
    // \tuning 音名顺序：1 弦（最高音）→ 最低音弦
    expect(tex).toContain('\\tuning A4 E4 C4 G4');
    const stringNumbers = [...tex.matchAll(/\.(\d+)/g)].map((m) => Number(m[1]));
    expect(stringNumbers).toHaveLength(4);
    expect(Math.max(...stringNumbers)).toBeLessThanOrEqual(4);
  });

  it('贝斯调弦：输出 \\tuning 头且弦号 ≤ 4', () => {
    const tex = melodyToAlphaTex(
      [
        { midi: 43, start: 0, length: 1 }, // G2 → 1 弦空弦
        { midi: 38, start: 1, length: 1 }, // D2 → 2 弦空弦
        { midi: 33, start: 2, length: 1 }, // A1 → 3 弦空弦
        { midi: 28, start: 3, length: 1 }, // E1 → 4 弦空弦
      ],
      { tuning: BASS_STANDARD },
    );
    expect(tex).toContain('\\tuning G2 D2 A1 E1');
    const stringNumbers = [...tex.matchAll(/\.(\d+)/g)].map((m) => Number(m[1]));
    expect(stringNumbers).toHaveLength(4);
    expect(Math.max(...stringNumbers)).toBeLessThanOrEqual(4);
  });
});
