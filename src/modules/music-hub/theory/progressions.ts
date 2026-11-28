import { Chord, Note } from 'tonal';

/**
 * 和弦进行生成器：大调调内和弦（按罗马数字度数）→ 具体和弦名。
 *
 * 规则库覆盖常见流行/摇滚/布鲁斯进行，供音阶页「和弦进行」练习播放。
 * 调内和弦性质（大调）：I 大 / ii 小 / iii 小 / IV 大 / V 大 / vi 小 / vii°。
 */

export interface ProgressionTemplate {
  name: string;
  /** 罗马数字度数（1..7），可重复；如卡农进行 1,5,6,3,4,1,4,5 */
  degrees: number[];
  description?: string;
}

export const PROGRESSION_TEMPLATES: ProgressionTemplate[] = [
  { name: 'I–IV–V', degrees: [1, 4, 5], description: '最基础的和声骨架' },
  { name: 'I–V–vi–IV', degrees: [1, 5, 6, 4], description: '流行歌曲万能和弦' },
  { name: 'vi–IV–I–V', degrees: [6, 4, 1, 5], description: '伤感流行动作' },
  { name: '卡农进行', degrees: [1, 5, 6, 3, 4, 1, 4, 5], description: 'Pachelbel 卡农' },
  { name: 'ii–V–I', degrees: [2, 5, 1], description: '爵士基本终止式' },
  { name: '12 小节布鲁斯', degrees: [1, 1, 1, 1, 4, 4, 1, 1, 5, 4, 1, 5], description: 'I 调 12 小节' },
];

/** 大调音阶音程（度 → 半音） */
const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
/** 大调音阶各级和弦性质 */
const MAJOR_QUALITIES = ['', 'm', 'm', '', '', 'm', 'dim'];

export interface ProgressionChord {
  /** 原度数（1..7） */
  degree: number;
  /** 和弦名（如 C、Am、G7 风格；大调三和弦） */
  chord: string;
  /** 和弦的构成音 midi（用于播放/指板展示） */
  midis: number[];
}

/**
 * 根音 + 度数序列 → 调内和弦序列。
 * root 接受任意音高类（C/C#/Bb 等）；度数超出 1..7 时按八度回绕。
 */
export function progressionChords(root: string, degrees: number[]): ProgressionChord[] {
  const rootChroma = Note.chroma(root);
  if (typeof rootChroma !== 'number' || Number.isNaN(rootChroma)) return [];
  const rootMidi = 60 + rootChroma; // 中央 C 附近，只为取音高类
  return degrees.map((d) => {
    const idx = ((d - 1) % 7 + 7) % 7;
    const chordRootPc = Note.pitchClass(Note.fromMidi(rootMidi + MAJOR_INTERVALS[idx]));
    const quality = MAJOR_QUALITIES[idx];
    const symbol = `${chordRootPc}${quality}`;
    const chord = Chord.get(symbol);
    // Note.midi 对不带八度的音名返回 null，统一补 4 八度（音高类不变，足够琶音播放/相对展示）
    const midis = chord.notes
      .map((n) => Note.midi(/\d/.test(n) ? n : `${n}4`))
      .filter((m): m is number => typeof m === 'number');
    return { degree: d, chord: symbol, midis };
  });
}

/** 播放一个进行：按和弦逐个琶音（低→高），和弦间隔可调。 */
export function scheduleProgression(
  chords: ProgressionChord[],
  pluckFn: (midi: number, delaySec: number, velocity: number) => void,
  { bpm = 80, arpMs = 90 }: { bpm?: number; arpMs?: number } = {},
): number {
  const beatSec = 60 / bpm;
  let cursor = 0;
  for (const c of chords) {
    const sorted = [...c.midis].sort((a, b) => a - b);
    const base = cursor;
    sorted.forEach((m, i) => {
      pluckFn(m, base + (i * arpMs) / 1000, 0.8);
    });
    cursor += beatSec;
  }
  return cursor;
}
