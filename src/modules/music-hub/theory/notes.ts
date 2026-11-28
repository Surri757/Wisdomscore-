import { Note } from 'tonal';

/**
 * 调弦定义：strings[0] 是最粗（最低音）弦。
 * 吉他标准调弦 strings = ['E2','A2','D3','G3','B3','E4']（6 弦 → 1 弦）。
 * 预留自定义调弦（贝斯/尤克里里二期只改数据层）。
 */
export interface Tuning {
  name: string;
  strings: string[];
}

export const GUITAR_STANDARD: Tuning = {
  name: '吉他标准调弦 EADGBE',
  strings: ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'],
};

export const BASS_STANDARD: Tuning = {
  name: '贝斯标准调弦 EADG',
  strings: ['E1', 'A1', 'D2', 'G2'],
};

/** 尤克里里为标准 high-G 复弦调弦：G4 高于 C4/E4，strings[0] = G 弦（与 chords-db ukulele.json frets[0] 一致） */
export const UKULELE_STANDARD: Tuning = {
  name: '尤克里里标准调弦 GCEA',
  strings: ['G4', 'C4', 'E4', 'A4'],
};

/** 常用乐器调弦预设（训练器/音阶浏览可选）；strings[0] 一律是最粗弦（尤克里里为 G 弦）。 */
export const TUNING_PRESETS: { id: string; label: string; tuning: Tuning }[] = [
  { id: 'guitar-standard', label: '吉他 · 标准 EADGBE', tuning: GUITAR_STANDARD },
  { id: 'guitar-drop-d', label: '吉他 · Drop D', tuning: { name: 'Drop D 调弦 DADGBE', strings: ['D2', 'A2', 'D3', 'G3', 'B3', 'E4'] } },
  { id: 'guitar-eb', label: '吉他 · 半音降调 Eb', tuning: { name: '半音降调 Eb', strings: ['Eb2', 'Ab2', 'Db3', 'Gb3', 'Bb3', 'Eb4'] } },
  { id: 'bass-standard', label: '贝斯 · 标准 EADG', tuning: BASS_STANDARD },
  { id: 'bass-5', label: '贝斯 · 五弦 Low-B', tuning: { name: '五弦贝斯 BEADG', strings: ['B0', 'E1', 'A1', 'D2', 'G2'] } },
  { id: 'ukulele-standard', label: '尤克里里 · 标准 GCEA', tuning: UKULELE_STANDARD },
  { id: 'ukulele-baritone', label: '尤克里里 · Baritone DGBE', tuning: { name: '中音尤克里里 DGBE', strings: ['D3', 'G3', 'B3', 'E4'] } },
];

/** 训练/展示的默认品位上限 */
export const DEFAULT_MAX_FRET = 12;

/** 指板上的一个位置；stringIndex 0 = 最粗弦（6 弦） */
export interface FretPosition {
  stringIndex: number;
  fret: number;
}

export function noteToMidi(note: string): number {
  return Note.midi(note) ?? -1;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** 音名（含八度），升号拼写，如 "C#4" */
export function midiNoteName(midi: number): string {
  return Note.fromMidi(midi);
}

/** 音高类（不含八度），升号拼写，如 "F#" */
export function midiPitchClass(midi: number): string {
  return Note.pitchClass(Note.fromMidi(midi));
}

export function fretToMidi(tuning: Tuning, pos: FretPosition): number {
  return noteToMidi(tuning.strings[pos.stringIndex]) + pos.fret;
}

export function fretToPitchClass(tuning: Tuning, pos: FretPosition): string {
  return midiPitchClass(fretToMidi(tuning, pos));
}

/** 找出某 midi 音在指板上的所有位置（0..maxFret） */
export function positionsOfMidi(
  tuning: Tuning,
  midi: number,
  maxFret: number = DEFAULT_MAX_FRET,
): FretPosition[] {
  const out: FretPosition[] = [];
  tuning.strings.forEach((open, stringIndex) => {
    const fret = midi - noteToMidi(open);
    if (fret >= 0 && fret <= maxFret) out.push({ stringIndex, fret });
  });
  return out;
}

/** 找出某音高类（如 "C"、"F#"）在指板上的所有位置 */
export function positionsOfPitchClass(
  tuning: Tuning,
  pc: string,
  maxFret: number = DEFAULT_MAX_FRET,
): FretPosition[] {
  const target = Note.chroma(pc);
  if (target === undefined) return [];
  const out: FretPosition[] = [];
  tuning.strings.forEach((open, stringIndex) => {
    const openMidi = noteToMidi(open);
    for (let fret = 0; fret <= maxFret; fret++) {
      if (Note.chroma(Note.fromMidi(openMidi + fret)) === target) {
        out.push({ stringIndex, fret });
      }
    }
  });
  return out;
}

export function samePosition(a: FretPosition, b: FretPosition): boolean {
  return a.stringIndex === b.stringIndex && a.fret === b.fret;
}

export function positionKey(pos: FretPosition): string {
  return `${pos.stringIndex}:${pos.fret}`;
}

/** 常用音程（半音数 → 中文名），训练器出题用 */
export const INTERVALS: { semitones: number; name: string }[] = [
  { semitones: 1, name: '小二度' },
  { semitones: 2, name: '大二度' },
  { semitones: 3, name: '小三度' },
  { semitones: 4, name: '大三度' },
  { semitones: 5, name: '纯四度' },
  { semitones: 6, name: '三全音' },
  { semitones: 7, name: '纯五度' },
  { semitones: 8, name: '小六度' },
  { semitones: 9, name: '大六度' },
  { semitones: 10, name: '小七度' },
  { semitones: 11, name: '大七度' },
  { semitones: 12, name: '纯八度' },
];

/** 音阶库：音程（相对主音半音数）+ 级数中文名 */
export const SCALES: { name: string; intervals: number[]; degrees: string[] }[] = [
  {
    name: '自然大调',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音', '七音'],
  },
  {
    name: '自然小调',
    intervals: [0, 2, 3, 5, 7, 8, 10],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音', '七音'],
  },
  {
    name: '和声小调',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音', '七音'],
  },
  {
    name: '五声音阶',
    intervals: [0, 2, 4, 7, 9],
    degrees: ['主音', '二音', '三音', '五音', '六音'],
  },
  {
    name: '小调五声',
    intervals: [0, 3, 5, 7, 10],
    degrees: ['主音', '三音', '四音', '五音', '七音'],
  },
  {
    name: '布鲁斯音阶',
    intervals: [0, 3, 5, 6, 7, 10],
    degrees: ['主音', '三音', '四音', '降五音', '五音', '七音'],
  },
  {
    name: '多利亚调式',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音', '七音'],
  },
  {
    name: '混合利底亚调式',
    intervals: [0, 2, 4, 5, 7, 9, 10],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音', '七音'],
  },
  {
    name: '全音阶',
    intervals: [0, 2, 4, 6, 8, 10],
    degrees: ['主音', '二音', '三音', '四音', '五音', '六音'],
  },
];
