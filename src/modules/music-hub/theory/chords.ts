import { Chord } from 'tonal';
import guitarJson from '@tombatossals/chords-db/lib/guitar.json';
import ukuleleJson from '@tombatossals/chords-db/lib/ukulele.json';
import {
  GUITAR_STANDARD,
  midiPitchClass,
  noteToMidi,
  type Tuning,
} from './notes';
import { generateBassPositions } from './bassChords';

/** chords-db 的单个把位；frets 索引 0 = 最粗弦，-1 = 闷音 */
export interface ChordPosition {
  frets: number[];
  fingers: number[];
  baseFret: number;
  barres: number[];
  capo?: boolean;
  midi?: number[];
}

interface ChordsDbEntry {
  key: string;
  suffix: string;
  positions: ChordPosition[];
}

interface ChordsDb {
  main: { strings: number; fretsOnChord: number; name: string };
  keys: string[];
  suffixes: string[];
  chords: Record<string, ChordsDbEntry[]>;
}

/** 支持和弦词典的乐器：guitar/ukulele 走 chords-db，bass 走算法生成 */
export type ChordInstrumentId = 'guitar' | 'ukulele' | 'bass';

const DBS: Record<'guitar' | 'ukulele', ChordsDb> = {
  guitar: guitarJson as unknown as ChordsDb,
  ukulele: ukuleleJson as unknown as ChordsDb,
};

/**
 * guitar.json 的 chords 键名与 db.keys 不完全一致（'C#'→'Csharp'、'F#'→'Fsharp'），
 * 查询前先做归一化；ukulele.json 键名与 keys 一致，无需映射。
 */
const KEY_ALIAS: Record<'guitar' | 'ukulele', Record<string, string>> = {
  guitar: { 'C#': 'Csharp', 'F#': 'Fsharp' },
  ukulele: {},
};

/** chords-db 后缀 → 通用记谱后缀 */
const SUFFIX_ALIAS: Record<string, string> = {
  major: '',
  minor: 'm',
};

export function chordSymbol(key: string, suffix: string): string {
  return `${key}${SUFFIX_ALIAS[suffix] ?? suffix}`;
}

function findEntry(
  root: string,
  suffix: string,
  instrument: 'guitar' | 'ukulele',
): ChordsDbEntry | undefined {
  const db = DBS[instrument];
  const key = KEY_ALIAS[instrument][root] ?? root;
  return (db.chords[key] ?? []).find((c) => c.suffix === suffix);
}

/** 贝斯后缀集：guitar 后缀中 tonal 能解析的子集（惰性计算并缓存） */
let bassSuffixesCache: string[] | null = null;
function bassSuffixes(): string[] {
  if (!bassSuffixesCache) {
    bassSuffixesCache = DBS.guitar.suffixes.filter(
      (s) => !Chord.get(chordSymbol('C', s)).empty,
    );
  }
  return bassSuffixesCache;
}

export function listChordRoots(instrument: ChordInstrumentId = 'guitar'): string[] {
  // 贝斯无独立数据库，沿用 guitar 的 12 根音表（升号拼写，tonal 可直接解析）
  return DBS[instrument === 'bass' ? 'guitar' : instrument].keys;
}

export function listSuffixes(root: string, instrument: ChordInstrumentId = 'guitar'): string[] {
  if (instrument === 'bass') return bassSuffixes();
  const db = DBS[instrument];
  const key = KEY_ALIAS[instrument][root] ?? root;
  return (db.chords[key] ?? []).map((c) => c.suffix);
}

/** 取某和弦的全部把位（按 baseFret 升序）；贝斯为实时生成（已按推荐度排序） */
export function getPositions(
  root: string,
  suffix: string,
  instrument: ChordInstrumentId = 'guitar',
): ChordPosition[] {
  if (instrument === 'bass') return generateBassPositions(root, suffix);
  const entry = findEntry(root, suffix, instrument);
  if (!entry) return [];
  return [...entry.positions].sort((a, b) => a.baseFret - b.baseFret);
}

export interface ChordSearchHit {
  root: string;
  suffix: string;
  symbol: string;
}

/** 模糊搜索和弦（大小写不敏感），如 "c"、"cm"、"C#maj7"、"g7"；短符号（更精确）排前 */
export function searchChords(
  query: string,
  limit = 24,
  instrument: ChordInstrumentId = 'guitar',
): ChordSearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hits: ChordSearchHit[] = [];
  for (const root of listChordRoots(instrument)) {
    for (const suffix of listSuffixes(root, instrument)) {
      const symbol = chordSymbol(root, suffix);
      if (symbol.toLowerCase().startsWith(q)) {
        hits.push({ root, suffix, symbol });
      }
    }
  }
  hits.sort((a, b) => a.symbol.length - b.symbol.length || a.symbol.localeCompare(b.symbol));
  return hits.slice(0, limit);
}

/**
 * 品位数组 → 实际发声 midi（闷音为 null）。索引 0 = 最粗弦。
 * 输入允许 'x'/'X'/-1 表示闷音。
 */
export function fretsToMidis(
  frets: (number | string)[],
  tuning: Tuning = GUITAR_STANDARD,
): (number | null)[] {
  return frets.map((f, stringIndex) => {
    if (typeof f === 'string' || f < 0) return null;
    const open = tuning.strings[stringIndex];
    if (open === undefined) return null;
    return noteToMidi(open) + f;
  });
}

/** tonal 的和弦符号润色为通用记法：'CM'→'C'、'CM7'→'Cmaj7'、'Dm7'/'Am' 不变 */
export function prettyChordSymbol(sym: string): string {
  return sym
    .replace(/^([A-G][#b]?)M(7|9|11|13)/, '$1maj$2')
    .replace(/^([A-G][#b]?)M(?![a-z])/, '$1');
}

/**
 * 反查和弦：品位数组（索引 0 = 最粗弦，'x'/-1 闷音）→ 候选和弦符号。
 * 按从低音弦到高音弦的顺序构造音列，tonal 会给出含低音的转位判断（如 "D7/F"）。
 */
export function detectChord(
  frets: (number | string)[],
  tuning: Tuning = GUITAR_STANDARD,
): string[] {
  const midis = fretsToMidis(frets, tuning).filter((m): m is number => m !== null);
  if (midis.length < 2) return [];
  const pcs: string[] = [];
  for (const m of midis) {
    const pc = midiPitchClass(m);
    if (!pcs.includes(pc)) pcs.push(pc);
  }
  if (pcs.length < 2) return [];
  return Chord.detect(pcs, { assumePerfectFifth: true });
}

/** 品位数组 → 每根弦的音高类名（闷音为 null），用于展示 */
export function fretsToNoteNames(
  frets: (number | string)[],
  tuning: Tuning = GUITAR_STANDARD,
): (string | null)[] {
  return fretsToMidis(frets, tuning).map((m) => (m === null ? null : midiPitchClass(m)));
}
