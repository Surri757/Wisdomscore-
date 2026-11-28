import {
  DEFAULT_MAX_FRET,
  GUITAR_STANDARD,
  midiNoteName,
  noteToMidi,
  type FretPosition,
  type Tuning,
} from './notes';

/** 旋律音符：start/length 单位为拍（四分音符 = 1） */
export interface MelodyNote {
  midi: number;
  start: number;
  length: number;
}

/** basic-pitch 输出的原始音符（秒） */
export interface RawNote {
  midi: number;
  startTimeSeconds: number;
  durationSeconds: number;
}

/** 允许的时值（拍）：16 分 ~ 全音符。不用附点，alphaTex 语法已验证不支持 :4. */
const DURATIONS = [0.25, 0.5, 1, 2, 4] as const;

function nearestDuration(beats: number): number {
  let best: number = DURATIONS[0];
  for (const d of DURATIONS) {
    if (Math.abs(d - beats) < Math.abs(best - beats)) best = d;
  }
  return best;
}

/** 不超过 beats 的最大允许时值（防止小节溢出） */
function floorDuration(beats: number): number {
  let best: number = DURATIONS[0];
  for (const d of DURATIONS) {
    if (d <= beats + 1e-9) best = d;
  }
  return best;
}

/**
 * 把 basic-pitch 的输出量化到节奏网格，并提取单旋律线：
 * 同一网格内多个音取最高音（旋律通常在高声部）。
 */
export function quantizeMelody(
  notes: RawNote[],
  bpm: number,
  gridBeats = 0.25,
): MelodyNote[] {
  const beatOf = (sec: number) => (sec * bpm) / 60;
  const cells = new Map<number, RawNote>();
  const sorted = [...notes].sort((a, b) => a.startTimeSeconds - b.startTimeSeconds);
  for (const n of sorted) {
    if (n.durationSeconds < 0.05) continue; // 过滤过短噪声
    const cell = Math.round(beatOf(n.startTimeSeconds) / gridBeats);
    const prev = cells.get(cell);
    if (!prev || n.midi > prev.midi) cells.set(cell, n);
  }
  return [...cells.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([cell, n]) => ({
      midi: n.midi,
      start: cell * gridBeats,
      length: nearestDuration(Math.max(gridBeats, beatOf(n.durationSeconds))),
    }));
}

/**
 * 简单把位分配：0..12 品内取品位最低的位置，并列时取高音弦（stringIndex 大）。
 */
export function assignPosition(
  midi: number,
  tuning: Tuning = GUITAR_STANDARD,
  maxFret: number = DEFAULT_MAX_FRET,
): FretPosition | null {
  let best: FretPosition | null = null;
  tuning.strings.forEach((open, stringIndex) => {
    const fret = midi - noteToMidi(open);
    if (fret < 0 || fret > maxFret) return;
    if (!best || fret < best.fret || (fret === best.fret && stringIndex > best.stringIndex)) {
      best = { stringIndex, fret };
    }
  });
  return best;
}

export interface AlphaTexOptions {
  title?: string;
  tempo?: number;
  timeSig?: [number, number];
  tuning?: Tuning;
}

/**
 * 旋律 → alphaTex 文本。
 * 语法已用 alphaTab 1.8 实际解析验证：
 *   \title "..." / \tempo 90 / \ts 4 4（两参数，非 4/4）/ 休止符 ":4 r" / | 小节线 / 不支持附点时值
 *   \tuning 指令音名按「1 弦（最高音）→ 最低音弦」顺序（如贝斯 \tuning G2 D2 A1 E1），
 *   也已按 alphaTab 1.8 实测；6 弦吉他标准调弦与 alphaTab 默认一致，省略以保持向后兼容。
 * alphaTex 弦号 1 = 高音弦（与内部 stringIndex 相反）。
 */
export function melodyToAlphaTex(notes: MelodyNote[], options: AlphaTexOptions = {}): string {
  const tuning = options.tuning ?? GUITAR_STANDARD;
  const stringCount = tuning.strings.length;
  const tempo = options.tempo ?? 90;
  const [tsNum, tsDen] = options.timeSig ?? [4, 4];
  const beatsPerBar = tsNum * (4 / tsDen);
  const title = (options.title ?? '录音转谱').replace(/"/g, "'");

  const lines: string[] = [`\\title "${title}"`, `\\tempo ${tempo}`, `\\ts ${tsNum} ${tsDen}`];
  if (!isGuitarStandardTuning(tuning)) lines.push(`\\tuning ${toAlphaTexTuning(tuning)}`);
  lines.push('.');

  const tokens: string[] = [];
  let cursor = 0; // 已发射的总拍数
  let barCursor = 0; // 当前小节已用拍数

  const emitRest = (beats: number) => {
    // 休止符用 ":时值 r" 形式（与音符相同的时长前缀约定；"r:4" 在部分上下文会解析失败）
    tokens.push(`:${texDuration(beats)} r`);
    cursor += beats;
    barCursor += beats;
  };

  for (const note of notes) {
    // 间隙补休止符（不超过小节剩余）
    while (note.start - cursor > 1e-9) {
      if (barCursor >= beatsPerBar - 1e-9) {
        tokens.push('|');
        barCursor = 0;
      }
      emitRest(floorDuration(Math.min(note.start - cursor, beatsPerBar - barCursor)));
    }
    const pos = assignPosition(note.midi, tuning);
    if (!pos) {
      // 超出指板范围的音：跳过，但把游标推进到其结束位置
      cursor = Math.max(cursor, note.start + note.length);
      continue;
    }
    if (barCursor >= beatsPerBar - 1e-9) {
      tokens.push('|');
      barCursor = 0;
    }
    const len = floorDuration(Math.min(note.length, beatsPerBar - barCursor));
    const texString = stringCount - pos.stringIndex;
    tokens.push(`:${texDuration(len)} ${pos.fret}.${texString}`);
    cursor += len;
    barCursor += len;
  }

  lines.push(tokens.join(' '));
  return lines.join('\n');
}

/** 拍 → alphaTex 时值数字（四分音符=4，八分=8……） */
function texDuration(beats: number): number {
  return 4 / beats;
}

/** 是否 6 弦吉他标准调弦（按音高比较，与音名拼写无关） */
function isGuitarStandardTuning(tuning: Tuning): boolean {
  return (
    tuning.strings.length === GUITAR_STANDARD.strings.length &&
    tuning.strings.every((s, i) => noteToMidi(s) === noteToMidi(GUITAR_STANDARD.strings[i]))
  );
}

/**
 * Tuning → alphaTex \tuning 参数：1 弦（最高音）→ 最低音弦。
 * 内部 strings[0] 是最粗弦故需反转；经 midi 归一化为升号拼写（如 Eb3 → D#3）。
 */
function toAlphaTexTuning(tuning: Tuning): string {
  return [...tuning.strings]
    .reverse()
    .map((s) => midiNoteName(noteToMidi(s)))
    .join(' ');
}
