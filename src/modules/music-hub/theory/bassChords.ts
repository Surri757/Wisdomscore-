import { Chord, Note } from 'tonal';
import {
  BASS_STANDARD,
  fretToPitchClass,
  type Tuning,
} from './notes';
import type { ChordPosition } from './chords';

/**
 * 贝斯和弦把位生成器。
 *
 * 开源界没有与 @tombatossals/chords-db 同级的贝斯和弦数据库（该库只有
 * guitar/ukulele）；而贝斯 EADG = 吉他最低四弦低八度，把位形状与吉他一致。
 * 但实测 guitar.json 中仅 24/529 个和弦的高两弦全闷音，「截取吉他低四弦」
 * 覆盖率太低，故改为按需算法生成：
 *
 *   tonal 求构成音 → 每根弦枚举构成音位置（0..maxFret）→ DFS 组合 →
 *   约束过滤（根音垫底、含三音、指跨 ≤4）→ 评分排序取前 N。
 *
 * 单和弦枚举量约 10^4，选中时实时生成即可，无需预计算。
 */

/** 品位数组签名（去重用） */
function signature(frets: number[]): string {
  return frets.join(',');
}

interface Candidate {
  fret: number;
  chroma: number;
}

/**
 * 生成某和弦在指定调弦下的贝斯把位（默认 4 弦标准贝斯）。
 * 返回按推荐度排序的至多 limit 个把位；tonal 无法解析的和弦符号返回空数组。
 */
export function generateBassPositions(
  root: string,
  suffix: string,
  tuning: Tuning = BASS_STANDARD,
  maxFret = 12,
  limit = 6,
): ChordPosition[] {
  const alias: Record<string, string> = { major: '', minor: 'm' };
  const symbol = `${root}${alias[suffix] ?? suffix}`;
  const chord = Chord.get(symbol);
  if (chord.empty || !chord.tonic) return [];

  // 构成音用 chroma 数字比较：tonal 和弦构成音用升号拼写（G#），而
  // Note.fromMidi 对部分 midi 给降号拼写（Ab），字符串比较会漏配。
  const toneChromas: number[] = [];
  for (const n of chord.notes) {
    const c = Note.chroma(n.replace(/\d+$/, ''));
    if (c !== undefined && !toneChromas.includes(c)) toneChromas.push(c);
  }
  const tonicChroma = Note.chroma(chord.tonic.replace(/\d+$/, ''))!;
  // 三音（sus 和弦为二/四度音）决定和弦色彩，必须出现；五音可省略
  const colorChroma = toneChromas.length >= 3 ? toneChromas[1] : undefined;
  const minSounding = Math.min(toneChromas.length, 3);

  // 每根弦的候选按位（构成音在 0..maxFret 内的位置）
  const perString: Candidate[][] = tuning.strings.map((_, stringIndex) => {
    const out: Candidate[] = [];
    for (let fret = 0; fret <= maxFret; fret++) {
      const chroma = Note.chroma(fretToPitchClass(tuning, { stringIndex, fret }));
      if (chroma !== undefined && toneChromas.includes(chroma)) out.push({ fret, chroma });
    }
    return out;
  });

  const stringCount = tuning.strings.length;
  const results: { pos: ChordPosition; score: number }[] = [];
  const seen = new Set<string>();

  // DFS：每根弦选一个候选或闷音（-1）
  const chosen: (Candidate | null)[] = new Array(stringCount).fill(null);
  const dfs = (stringIndex: number) => {
    if (stringIndex === stringCount) {
      const sounding = chosen.filter((c): c is Candidate => c !== null);
      if (sounding.length < minSounding) return;
      const chromas = new Set(sounding.map((c) => c.chroma));
      // 根音必须在，且由最低发声弦奏出（贝斯惯例，不生成转位）
      if (!chromas.has(tonicChroma)) return;
      if (sounding[0].chroma !== tonicChroma) return;
      if (colorChroma !== undefined && !chromas.has(colorChroma)) return;
      if (chromas.size < minSounding) return;
      // 指跨：发声的按品（不含空弦）跨度 ≤ 4
      const fretted = sounding.map((c) => c.fret).filter((f) => f > 0);
      if (fretted.length > 1 && Math.max(...fretted) - Math.min(...fretted) > 4) return;

      const frets = chosen.map((c) => (c ? c.fret : -1));
      const sig = signature(frets);
      if (seen.has(sig)) return;
      seen.add(sig);

      const minFretted = fretted.length > 0 ? Math.min(...fretted) : 1;
      // 评分：低把位优先、发声弦多优先、构成音覆盖全优先
      const score =
        minFretted * 10 -
        sounding.length * 3 -
        chromas.size * 2 -
        (fretted.length > 0 ? Math.max(...fretted) - Math.min(...fretted) : 0) * 0.5;
      results.push({
        pos: {
          frets,
          fingers: frets.map(() => 0),
          baseFret: minFretted > 1 ? minFretted : 1,
          barres: [],
        },
        score,
      });
      return;
    }
    // 闷音
    chosen[stringIndex] = null;
    dfs(stringIndex + 1);
    // 候选按位
    for (const cand of perString[stringIndex]) {
      chosen[stringIndex] = cand;
      dfs(stringIndex + 1);
    }
    chosen[stringIndex] = null;
  };
  dfs(0);

  return results
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((r) => r.pos);
}
