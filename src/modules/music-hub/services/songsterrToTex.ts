import { Note } from 'tonal';
import { GUITAR_STANDARD, type Tuning } from '../theory/notes';

/**
 * Songsterr 音符 JSON → alphaTex 文本转换器。
 *
 * Songsterr 的 /api/search → songpage(state JSON) → cloudfront 音符 JSON
 * 链路取回的谱面是自有格式（measures/beats/notes，TAB 语义：弦+品），
 * 这里转成 alphaTab 原生 alphaTex 文本，直接喂 ScoreView.tex。
 *
 * alphaTex 语法沿用 midiToTab.ts 中已用 alphaTab 1.8 实际验证的约定：
 *   \title / \artist / \tempo / \ts 分子 分母 / 时值前缀形式 ":4 5.3" / 休止符 ":4 r" / | 小节线
 * alphaTex 弦号 1 = 高音弦；不支持附点时值（dotted 量化到允许时值）。
 * 非 6 弦吉他标准调弦时头部补 \tuning 行（音名顺序：1 弦最高音 → 最低音弦，
 * 如贝斯 \tuning G2 D2 A1 E1），否则 alphaTab 按 6 弦吉他渲染导致错位。
 */

/** Songsterr 音符的最小字段子集（其余技巧字段忽略） */
export interface SongsterrNote {
  fret: number;
  string: number;
  length?: string;
  tie?: boolean;
  ghost?: boolean;
}

export interface SongsterrBeat {
  notes?: SongsterrNote[];
  rest?: boolean;
  /**
   * 时值（拍，相对四分音符）：[分子, 分母] = 分子/分母 拍。
   * 实测 Songsterr 数据（2026-08）：[1,1]=四分、[1,8]=八分、[1,4]=十六分、[1,2]=二分、[3,4]=附点八分。
   * 优先级：duration → note.length（老数据）→ time 秒换算。
   */
  duration?: [number, number];
  /** 时值（秒），与 tempo 配合换算 */
  time?: number;
  tempo?: number;
}

export interface SongsterrMeasure {
  beats?: SongsterrBeat[];
  /**
   * 复音声部（实测 Songsterr 数据走这里）：voices[0].beats 为主声部。
   * 与 beats 二选一；均有时优先 beats。
   */
  voices?: { beats?: SongsterrBeat[]; rest?: boolean }[];
  /** 拍号 [分子, 分母]（实测存在，如 [4,4]）；无则沿用全局/默认 */
  signature?: [number, number];
  time?: number;
  tempo?: number;
}

/** measure 的拍列表：beats 字段优先，兼容 voices[0].beats。 */
export function measureBeats(measure: SongsterrMeasure): SongsterrBeat[] {
  if (Array.isArray(measure.beats)) return measure.beats;
  return measure.voices?.[0]?.beats ?? [];
}

export interface SongsterrTrackData {
  title?: string;
  artist?: string;
  measures?: SongsterrMeasure[];
}

export interface SongsterrTexOptions {
  title?: string;
  artist?: string;
  tempo?: number;
  timeSig?: [number, number];
  tuning?: Tuning;
  /**
   * Songsterr JSON 中 string 0 是否为高音弦（TAB 顶部）。
   * 默认 true（与 TAB 谱面一致）；若实际取到 0 = 低音弦请传 false。
   */
  highStringFirst?: boolean;
}

/** 时值字符串 → 拍（四分音符 = 1） */
const LENGTH_BEATS: Record<string, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  sixteenth: 0.25,
  thirtysecond: 0.125,
  sixtyfourth: 0.0625,
};

/** 允许的时值（拍）：16 分 ~ 全音符（与 midiToTab 一致，alphaTex 不支持附点） */
const ALLOWED = [0.25, 0.5, 1, 2, 4] as const;

function parseLengthBeats(raw: string | undefined): number | null {
  if (!raw) return null;
  let len = raw.trim().toLowerCase();
  let dotted = false;
  if (len.startsWith('dotted')) {
    dotted = true;
    len = len.slice(6).trim();
  } else if (len.endsWith('dotted')) {
    dotted = true;
    len = len.slice(0, -6).trim();
  }
  let beats = LENGTH_BEATS[len];
  if (beats === undefined) return null;
  if (dotted) beats *= 1.5;
  return beats;
}

/** beat 的拍数：duration [分子,分母] → 分子/分母 拍；null 表示缺失 */
function beatBeats(beat: SongsterrBeat, noteLength: string | undefined): number | null {
  if (Array.isArray(beat.duration) && beat.duration.length === 2) {
    const [num, den] = beat.duration;
    if (typeof num === 'number' && typeof den === 'number' && den > 0) return num / den;
  }
  return parseLengthBeats(noteLength);
}

/** 量化到允许时值（不超过给定拍数，防止小节溢出） */
function floorDuration(beats: number): number {
  let best: number = ALLOWED[0];
  for (const d of ALLOWED) {
    if (d <= beats + 1e-9) best = d;
  }
  return best;
}

function texDuration(beats: number): number {
  return 4 / beats;
}

/**
 * Songsterr 谱面 → alphaTex。
 * 转换失败/空谱返回 null（由调用方兜底提示）。
 */
export function songsterrToAlphaTex(
  data: SongsterrTrackData,
  options: SongsterrTexOptions = {},
): string | null {
  const tuning = options.tuning ?? GUITAR_STANDARD;
  const stringCount = tuning.strings.length;
  const highStringFirst = options.highStringFirst ?? true;
  // 拍号：显式参数 → 谱面第一个小节 signature → 默认 4/4
  const firstSignature = (data.measures ?? []).find((m) => Array.isArray(m.signature))?.signature;
  const [tsNum, tsDen] = options.timeSig ?? firstSignature ?? [4, 4];
  const title = (options.title ?? data.title ?? 'Songsterr 曲谱').replace(/"/g, "'");
  const artist = (options.artist ?? data.artist ?? '').replace(/"/g, "'");

  // tempo：显式选项优先，否则取谱面第一个 tempo，兜底 90
  let tempo = options.tempo ?? 90;
  if (!options.tempo) {
    outer: for (const m of data.measures ?? []) {
      for (const b of measureBeats(m)) {
        if (b.tempo && b.tempo > 0) {
          tempo = Math.round(b.tempo);
          break outer;
        }
      }
    }
  }

  const lines: string[] = [`\\title "${title}"`];
  if (artist) lines.push(`\\artist "${artist}"`);
  lines.push(`\\tempo ${tempo}`, `\\ts ${tsNum} ${tsDen}`);
  // 6 弦吉他标准调弦是 alphaTab 默认，可省略 \tuning；其余（贝斯/尤克里里/特殊调弦）必须显式给出
  const std = GUITAR_STANDARD.strings;
  const isGuitarStandard =
    tuning.strings.length === std.length && tuning.strings.every((s, i) => s === std[i]);
  if (!isGuitarStandard) {
    // 内部 strings[0] = 最粗弦，alphaTex \tuning 要求 1 弦（最高音）在前，需反转
    lines.push(`\\tuning ${[...tuning.strings].reverse().join(' ')}`);
  }
  lines.push('.');

  const tokens: string[] = [];

  const stringToTex = (songsterrString: number): number => {
    // Songsterr string 索引 → alphaTex 弦号（1 = 高音弦）
    if (highStringFirst) return songsterrString + 1;
    return stringCount - songsterrString;
  };

  for (const measure of data.measures ?? []) {
    for (const beat of measureBeats(measure)) {
      // 时值：beat.duration [分子,分母] 优先，note.length 字符串次之，beat.time(秒) 兜底
      const firstNoteLength = beat.notes && beat.notes.length > 0 ? beat.notes[0].length : undefined;
      let beats: number | null = beatBeats(beat, firstNoteLength);
      if (beats === null && beat.time && beat.time > 0 && tempo > 0) {
        beats = (beat.time * tempo) / 60;
      }
      if (beats === null) beats = 1;
      const dur = texDuration(floorDuration(beats));

      if (beat.rest) {
        tokens.push(`:${dur} r`);
        continue;
      }

      // tie（延音线）不重复发音；ghost（幽灵音）保留位置
      const notes = (beat.notes ?? []).filter((n) => !n.tie);
      if (notes.length === 0) {
        tokens.push(`:${dur} r`);
        continue;
      }

      const parts = notes.map(
        (n) => `${Math.max(0, Math.min(n.fret, 24))}.${stringToTex(n.string)}`,
      );
      if (parts.length === 1) {
        tokens.push(`:${dur} ${parts[0]}`);
      } else {
        tokens.push(`:${dur} (${parts.join(' ')})`);
      }
    }
    tokens.push('|');
  }

  if (tokens.length === 0) return null;
  lines.push(tokens.join(' '));
  return lines.join('\n');
}

/**
 * Songsterr 调弦字段 → MIDI 列表（1 弦→最低音弦顺序，过滤非法值）。
 * 容错：数组或对象 {string0..} 形式；合法 MIDI 范围 24~96。
 */
function songsterrTuningMidis(raw: unknown): number[] {
  const midis: number[] = [];
  if (Array.isArray(raw)) {
    for (const v of raw) {
      if (typeof v === 'number' && v >= 24 && v <= 96) midis.push(v);
    }
  } else if (raw && typeof raw === 'object') {
    for (let i = 0; i < 12; i++) {
      const v = (raw as Record<string, unknown>)[`string${i}`];
      if (typeof v === 'number' && v >= 24 && v <= 96) midis.push(v);
    }
  }
  return midis;
}

/** Songsterr 调弦字段的弦数；无法解析返回 null。 */
export function songsterrTuningStringCount(raw: unknown): number | null {
  if (!Array.isArray(raw) && !(raw && typeof raw === 'object')) return null;
  const n = songsterrTuningMidis(raw).length;
  return n > 0 ? n : null;
}

/**
 * 由音轨元数据粗判乐器（用于选轨 UI 徽章）：
 * 名称命中 bass/贝斯 → bass；4 弦且最低音 ≤ E1(midi 28)+2 → bass；
 * 6 弦 → guitar；判不出 → unknown。
 */
export function guessTrackInstrument(track: { name?: string; tuning?: unknown }): 'guitar' | 'bass' | 'unknown' {
  if (track.name && /bass|贝斯/i.test(track.name)) return 'bass';
  const midis = songsterrTuningMidis(track.tuning);
  if (midis.length === 4 && Math.min(...midis) <= 28 + 2) return 'bass';
  if (midis.length === 6) return 'guitar';
  return 'unknown';
}

/**
 * Songsterr 调弦字段 → Tuning（容错：对象 {string0..} 或数组）。
 * Songsterr 的 string 0 = 1 弦（最高音），与内部 Tuning.strings[0]=最粗弦 相反，需反转。
 * 无法解析返回 null，调用方回退吉他标准调弦。
 */
export function songsterrTuningToTuning(raw: unknown, stringCount: number): Tuning | null {
  const midis = songsterrTuningMidis(raw);
  if (midis.length !== stringCount) return null;
  midis.reverse(); // 1弦→6弦 → 6弦→1弦（strings[0] = 最粗）
  // MIDI → 音名（升号拼写），与内部 Tuning 约定一致
  const strings = midis.map((m) => Note.fromMidi(m));
  return { name: `Songsterr 调弦（${strings.join(' ')}）`, strings };
}
