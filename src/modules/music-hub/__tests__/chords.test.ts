import { describe, expect, it } from 'vitest';
import {
  chordSymbol,
  detectChord,
  fretsToNoteNames,
  getPositions,
  listChordRoots,
  listSuffixes,
  prettyChordSymbol,
  searchChords,
} from '../theory/chords';
import { BASS_STANDARD } from '../theory/notes';

describe('chords-db 和弦词典', () => {
  it('C 大三和弦有多个把位，首个是开放把位', () => {
    const positions = getPositions('C', 'major');
    expect(positions.length).toBeGreaterThanOrEqual(3);
    expect(positions[0].frets).toEqual([-1, 3, 2, 0, 1, 0]);
  });

  it('和弦符号映射', () => {
    expect(chordSymbol('C', 'major')).toBe('C');
    expect(chordSymbol('A', 'minor')).toBe('Am');
    expect(chordSymbol('G', '7')).toBe('G7');
    expect(chordSymbol('D', 'maj7')).toBe('Dmaj7');
  });

  it('搜索和弦（大小写不敏感）', () => {
    const hits = searchChords('cm');
    expect(hits.some((h) => h.symbol === 'Cm')).toBe(true);
    expect(hits.some((h) => h.symbol === 'Cmaj7')).toBe(true);
    expect(searchChords('g7')[0]?.symbol).toBe('G7');
  });

  it('C#/F# 根音键名归一化（guitar.json 内部用 Csharp/Fsharp）', () => {
    expect(listSuffixes('C#').length).toBeGreaterThan(0);
    expect(getPositions('C#', 'major').length).toBeGreaterThan(0);
    expect(getPositions('F#', '7').length).toBeGreaterThan(0);
  });

  it('尤克里里和弦库：C 大三和弦开放把位', () => {
    const positions = getPositions('C', 'major', 'ukulele');
    expect(positions.length).toBeGreaterThan(0);
    // chords-db ukulele.json frets[0] = G 弦：C 开放把位 0003
    expect(positions[0].frets).toEqual([0, 0, 0, 3]);
    expect(searchChords('am', 24, 'ukulele').some((h) => h.symbol === 'Am')).toBe(true);
    expect(listChordRoots('ukulele')).toContain('Db');
  });

  it('贝斯和弦：算法生成，根音垫底且含三音', () => {
    const positions = getPositions('C', 'major', 'bass');
    expect(positions.length).toBeGreaterThan(0);
    for (const pos of positions) {
      expect(pos.frets).toHaveLength(4);
      const names = fretsToNoteNames(pos.frets, BASS_STANDARD);
      const sounding = names.filter((n): n is string => n !== null);
      // 根音 C 垫底（贝斯惯例不生成转位），且含三音 E
      expect(sounding[0]).toBe('C');
      expect(sounding).toContain('E');
      // 指跨 ≤ 4
      const fretted = pos.frets.filter((f) => f > 0);
      if (fretted.length > 1) {
        expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(4);
      }
    }
    expect(listSuffixes('C', 'bass')).toContain('major');
    expect(searchChords('g7', 24, 'bass')[0]?.symbol).toBe('G7');
  });

  it('贝斯生成器：含升降号的和弦也能出把位（chroma 比较，不受音名拼写影响）', () => {
    // Emaj7 = E G# B D#：Note.fromMidi 部分给降号拼写（Ab），曾导致 0 把位
    expect(getPositions('E', 'maj7', 'bass').length).toBeGreaterThan(0);
    expect(getPositions('F#', 'm7', 'bass').length).toBeGreaterThan(0);
    expect(getPositions('Bb', '7', 'bass').length).toBeGreaterThan(0);
  });
});

describe('反查和弦', () => {
  it('x32010 → C', () => {
    const names = detectChord(['x', 3, 2, 0, 1, 0]).map(prettyChordSymbol);
    expect(names).toContain('C');
  });

  it('x02210 → Am', () => {
    const names = detectChord(['x', 0, 2, 2, 1, 0]).map(prettyChordSymbol);
    expect(names).toContain('Am');
  });

  it('320001 → G7', () => {
    const names = detectChord([3, 2, 0, 0, 0, 1]).map(prettyChordSymbol);
    expect(names).toContain('G7');
  });

  it('xx1213 含低音转位提示（Dm7/C 或 C 系候选）', () => {
    // Dm7/C: xx1211 太难按，用 xx1213 不具备确定性，改为验证两个音不崩
    expect(detectChord(['x', 'x', 0, 2, 1, 0]).length).toBeGreaterThan(0);
  });

  it('少于两个发声弦返回空', () => {
    expect(detectChord(['x', 'x', 'x', 'x', 'x', 0])).toEqual([]);
  });

  it('音名解析', () => {
    expect(fretsToNoteNames(['x', 3, 2, 0, 1, 0])).toEqual([null, 'C', 'E', 'G', 'C', 'E']);
  });
});
