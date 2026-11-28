/**
 * omrCore.mjs 的类型声明（实现是 .mjs，类型在此维护；
 * 实现细节以 vitest 用例为准，这里只描述对外契约）。
 */

/** 解析出的音符（MusicXML 路线带 step/alter；123 路线 degree 即唱名） */
export interface OmrNote {
  midi: number;
  /** 音名（C/D/E/F/G/A/B）；123 路线为度数 */
  step: string;
  alter: number;
  octave: number;
  /** 简谱音级 '1'-'7' */
  degree: string;
  /** '' | '#' | 'b' */
  accidental: string;
  /** 起始拍（四分音符 = 1 拍） */
  start: number;
  /** 时值（拍） */
  length: number;
  voice: number;
  /** 八度折叠命中时记录（界面标注用） */
  folded?: { semitones: number; rule: 'baseline-fold' | 'contour-repair' };
}

export interface OmrOctaveFix {
  index: number;
  from: string;
  to: string;
  semitones: number;
  rule: 'baseline-fold' | 'contour-repair';
  reason: string;
}

export interface FoldResult {
  notes: OmrNote[];
  fixes: OmrOctaveFix[];
  baselineOctave: number;
}

export interface MultisetStats {
  gtCount: number;
  gotCount: number;
  matched: number;
  recall: number;
  precision: number;
  missing: string[];
  extra: string[];
}

export interface LocateErrorsResult {
  degree: MultisetStats;
  pitch: MultisetStats;
  octaveErrors: number;
  degreeErrors: number;
  detected: number;
  truthCount: number;
}

export function degreeOfPc(pc: number): string;
export function octaveOfMidi(midi: number): number;
export function pitchNameOfMidi(midi: number): string;
export function midiOfStep(step: string, alter?: number, octave?: number): number;
export function midiOfDegree(degree: string, alter?: number, octave?: number): number;

export interface MusicXmlParseResult {
  title: string;
  keyFifths: number;
  beats: number;
  beatType: number;
  divisions: number | null;
  notes: OmrNote[];
}

export function parseMusicXmlNotes(xml: string): MusicXmlParseResult;

export interface Jianpu123Note {
  degree: string;
  alter: number;
  accidental: string;
  octaveShift: number;
  start: number;
  length: number;
}

export interface Jianpu123ParseResult {
  title: string;
  key: string;
  beats: number;
  beatType: number;
  unitBeats: number;
  notes: Jianpu123Note[];
}

export function parseJianpu123(text: string): Jianpu123ParseResult;

export function foldOctaves(notes: OmrNote[], options?: { maxLeapSemitones?: number; windowRadius?: number }): FoldResult;
export function multisetStats(got: string[], gt: string[]): MultisetStats;
export function locateErrors(gotNotes: OmrNote[], gtNotes: OmrNote[]): LocateErrorsResult;
export function noteTo123Token(note: OmrNote, baselineOctave: number): string;
export function toJianpu123(notes: OmrNote[], options?: { title?: string; key?: string; beats?: number; beatType?: number; bpm?: number }): string;
export function buildMidi(notes: Array<{ midi: number; start: number; length: number }>, options?: { bpm?: number; ppq?: number }): Uint8Array;
