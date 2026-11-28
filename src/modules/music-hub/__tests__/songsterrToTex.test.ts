import { describe, expect, it } from 'vitest';
import {
  guessTrackInstrument,
  songsterrToAlphaTex,
  songsterrTuningStringCount,
  songsterrTuningToTuning,
  type SongsterrMeasure,
} from '../services/songsterrToTex';
import { BASS_STANDARD } from '../theory/notes';

/** 构造一个小节：numBeats 个四分音符（第 string 弦第 fret 品） */
function barOfQuarters(numBeats: number, note: { string: number; fret: number } = { string: 5, fret: 3 }): SongsterrMeasure {
  return {
    beats: Array.from({ length: numBeats }, () => ({
      notes: [{ ...note, length: 'quarter' }],
    })),
  };
}

describe('songsterrToAlphaTex', () => {
  it('基础 4/4 两小节输出结构正确', () => {
    const tex = songsterrToAlphaTex({
      title: 'Test Song',
      artist: 'Test Artist',
      measures: [barOfQuarters(4), barOfQuarters(4)],
    });
    expect(tex).not.toBeNull();
    expect(tex).toContain('\\title "Test Song"');
    expect(tex).toContain('\\artist "Test Artist"');
    expect(tex).toContain('\\tempo 90');
    expect(tex).toContain('\\ts 4 4');
    // 8 个四分音符 + 2 个小节线
    expect((tex!.match(/:4 3\.6/g) || []).length).toBe(8);
    expect((tex!.match(/\|/g) || []).length).toBe(2);
  });

  it('多音 beat 生成和弦括号', () => {
    const tex = songsterrToAlphaTex({
      measures: [
        {
          beats: [
            { notes: [{ string: 5, fret: 3, length: 'quarter' }, { string: 4, fret: 2, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
          ],
        },
      ],
    });
    expect(tex).toContain(':4 (3.6 2.5)');
  });

  it('休止符生成 :时值 r', () => {
    const tex = songsterrToAlphaTex({
      measures: [{ beats: [{ rest: true }, { notes: [{ string: 5, fret: 0, length: 'quarter' }] }, { rest: true }, { notes: [{ string: 5, fret: 0, length: 'quarter' }] }] }],
    });
    expect(tex).toContain(':4 r');
    expect((tex!.match(/:4 r/g) || []).length).toBe(2);
  });

  it('tie 延音音符不重复发音', () => {
    const tex = songsterrToAlphaTex({
      measures: [
        {
          beats: [
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter', tie: true }] },
            { notes: [{ string: 5, fret: 3, length: 'half' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
          ],
        },
      ],
    });
    // tie 音被跳过 → 该拍变休止符
    expect((tex!.match(/:4 r/g) || []).length).toBe(1);
  });

  it('附点时值量化到允许时值（dotted eighth → 八分）', () => {
    const tex = songsterrToAlphaTex({
      measures: [
        {
          beats: [
            { notes: [{ string: 5, fret: 3, length: 'dotted eighth' }] },
            { notes: [{ string: 5, fret: 3, length: 'dotted eighth' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'quarter' }] },
            { notes: [{ string: 5, fret: 3, length: 'eighth' }] },
            { notes: [{ string: 5, fret: 3, length: 'eighth' }] },
            { notes: [{ string: 5, fret: 3, length: 'eighth' }] },
            { notes: [{ string: 5, fret: 3, length: 'eighth' }] },
          ],
        },
      ],
    });
    // dotted eighth(0.75)→八分(0.5)；2 个 dotted + 4 个 eighth = 6 个八分，2 个四分
    // 小节线按 Songsterr measure 结构输出（此处 1 个小节）
    expect((tex!.match(/:8 3\.6/g) || []).length).toBe(6);
    expect((tex!.match(/:4 3\.6/g) || []).length).toBe(2);
    expect((tex!.match(/\|/g) || []).length).toBe(1);
  });

  it('beat.time 秒换算兜底（100bpm 0.5s = 八分）', () => {
    const tex = songsterrToAlphaTex(
      {
        measures: [{ beats: [{ time: 0.5, notes: [{ string: 5, fret: 3 }] }] }],
      },
      { tempo: 100 },
    );
    expect(tex).toContain('\\tempo 100');
    expect(tex).toContain(':8 3.6');
  });

  it('空谱返回 null', () => {
    expect(songsterrToAlphaTex({ measures: [] })).toBeNull();
    expect(songsterrToAlphaTex({})).toBeNull();
  });

  it('自定义拍号 3/4 与调弦生效', () => {
    const tex = songsterrToAlphaTex(
      { measures: [barOfQuarters(3)] },
      { timeSig: [3, 4], tuning: { name: 'test', strings: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] } },
    );
    expect(tex).toContain('\\ts 3 4');
    expect((tex!.match(/\|/g) || []).length).toBe(1);
  });

  it('highStringFirst=false 时弦号翻转', () => {
    // 6 弦吉他有 6 弦：string=0（低 E）→ alphaTex 6 弦
    const tex = songsterrToAlphaTex(
      { measures: [{ beats: [{ notes: [{ string: 0, fret: 3, length: 'quarter' }] }] }] },
      { highStringFirst: false },
    );
    expect(tex).toContain(':4 3.6');
  });

  it('标题引号转义', () => {
    const tex = songsterrToAlphaTex({ title: 'He said "hi"', measures: [barOfQuarters(4)] });
    expect(tex).toContain('\\title "He said \'hi\'"');
  });

  it('4 弦贝斯轨：头部补 \\tuning 行，弦号按 4 弦映射', () => {
    // BASS_STANDARD strings = ['E1','A1','D2','G2']（strings[0] 最粗弦）
    const tex = songsterrToAlphaTex(
      {
        measures: [
          {
            beats: [
              { notes: [{ string: 3, fret: 3, length: 'quarter' }] }, // 最粗弦（E1）
              { notes: [{ string: 0, fret: 2, length: 'quarter' }] }, // 最高弦（G2）
            ],
          },
        ],
      },
      { tuning: BASS_STANDARD },
    );
    // \tuning 音名顺序：1 弦最高音 → 最低音弦
    expect(tex).toContain('\\tuning G2 D2 A1 E1');
    expect(tex).toContain(':4 3.4'); // Songsterr string 3 → alphaTex 4 弦
    expect(tex).toContain(':4 2.1'); // Songsterr string 0 → alphaTex 1 弦
  });

  it('6 弦吉他标准调弦省略 \\tuning 行', () => {
    const tex = songsterrToAlphaTex({ measures: [barOfQuarters(4)] });
    expect(tex).not.toContain('\\tuning');
  });
});

describe('songsterrTuningToTuning', () => {
  it('对象形式 string0..string5（MIDI，0=1弦）→ 音名调弦', () => {
    // Songsterr 惯例：string0 = 1 弦（最高音）
    const tuning = songsterrTuningToTuning({ string0: 64, string1: 59, string2: 55, string3: 50, string4: 45, string5: 40 }, 6);
    expect(tuning).not.toBeNull();
    expect(tuning!.strings).toEqual(['E2', 'A2', 'D3', 'G3', 'B3', 'E4']);
  });

  it('数组形式（1弦→6弦）→ 音名调弦', () => {
    const tuning = songsterrTuningToTuning([64, 59, 55, 50, 45, 40], 6);
    expect(tuning!.strings[0]).toBe('E2');
    expect(tuning!.strings[5]).toBe('E4');
  });

  it('弦数不匹配返回 null', () => {
    expect(songsterrTuningToTuning({ string0: 40, string1: 45 }, 6)).toBeNull();
    expect(songsterrTuningToTuning(undefined, 6)).toBeNull();
  });

  it('4 弦贝斯调弦（对象/数组）→ 音名调弦', () => {
    // 贝斯标准 EADG：E1=28 A1=33 D2=38 G2=43；Songsterr 惯例 string0 = 1 弦（最高音）
    const fromObj = songsterrTuningToTuning({ string0: 43, string1: 38, string2: 33, string3: 28 }, 4);
    expect(fromObj!.strings).toEqual(['E1', 'A1', 'D2', 'G2']);
    const fromArr = songsterrTuningToTuning([43, 38, 33, 28], 4);
    expect(fromArr!.strings).toEqual(['E1', 'A1', 'D2', 'G2']);
  });
});

describe('songsterrTuningStringCount', () => {
  it('数组/对象形式返回弦数，无法解析返回 null', () => {
    expect(songsterrTuningStringCount([43, 38, 33, 28])).toBe(4);
    expect(songsterrTuningStringCount({ string0: 43, string1: 38, string2: 33, string3: 28 })).toBe(4);
    expect(songsterrTuningStringCount(undefined)).toBeNull();
    expect(songsterrTuningStringCount([])).toBeNull();
  });
});

describe('guessTrackInstrument', () => {
  it('名称命中 bass/贝斯 → bass', () => {
    expect(guessTrackInstrument({ name: 'Bass' })).toBe('bass');
    expect(guessTrackInstrument({ name: 'Electric Bass (finger)' })).toBe('bass');
    expect(guessTrackInstrument({ name: '电贝斯' })).toBe('bass');
  });

  it('4 弦且最低音 ≤ E1(midi 28)+2 → bass', () => {
    // Songsterr 调弦顺序 1弦→最粗弦：[G2, D2, A1, E1]
    expect(guessTrackInstrument({ tuning: [43, 38, 33, 28] })).toBe('bass');
    expect(guessTrackInstrument({ tuning: { string0: 43, string1: 38, string2: 33, string3: 28 } })).toBe('bass');
  });

  it('6 弦 → guitar', () => {
    expect(guessTrackInstrument({ tuning: [64, 59, 55, 50, 45, 40] })).toBe('guitar');
  });

  it('判不出 → unknown', () => {
    expect(guessTrackInstrument({})).toBe('unknown');
    expect(guessTrackInstrument({ name: 'Solo Guitar' })).toBe('unknown');
    // 4 弦但最低音高于 E1+2（如尤克里里）不判贝斯
    expect(guessTrackInstrument({ tuning: [69, 64, 60, 67] })).toBe('unknown');
  });
});
