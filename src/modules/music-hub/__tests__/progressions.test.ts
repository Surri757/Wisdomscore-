import { describe, expect, it } from 'vitest';
import {
  PROGRESSION_TEMPLATES,
  progressionChords,
  scheduleProgression,
} from '../theory/progressions';

describe('progressionChords', () => {
  it('C 大调 I–V–vi–IV → C G Am F', () => {
    const chords = progressionChords('C', [1, 5, 6, 4]);
    expect(chords.map((c) => c.chord)).toEqual(['C', 'G', 'Am', 'F']);
  });

  it('C 大调 ii–V–I → Dm G C', () => {
    const chords = progressionChords('C', [2, 5, 1]);
    expect(chords.map((c) => c.chord)).toEqual(['Dm', 'G', 'C']);
  });

  it('G 大调 I–IV–V → G C D', () => {
    const chords = progressionChords('G', [1, 4, 5]);
    expect(chords.map((c) => c.chord)).toEqual(['G', 'C', 'D']);
  });

  it('12 小节布鲁斯生成 12 个和弦，每个三和弦 3 个 midi', () => {
    const template = PROGRESSION_TEMPLATES.find((t) => t.name.includes('布鲁斯'))!;
    const chords = progressionChords('E', template.degrees);
    expect(chords).toHaveLength(12);
    for (const c of chords) {
      expect(c.midis.length).toBe(3);
    }
  });

  it('度数回绕：8 → 1', () => {
    const chords = progressionChords('C', [8]);
    expect(chords[0].chord).toBe('C');
  });

  it('非法根音返回空数组', () => {
    expect(progressionChords('Hx', [1, 4, 5])).toEqual([]);
  });
});

describe('scheduleProgression', () => {
  it('返回总时长且按序调用 pluck', () => {
    const calls: { midi: number; delaySec: number }[] = [];
    const pluckFn = (m: number, d: number) => calls.push({ midi: m, delaySec: d });
    const chords = progressionChords('C', [1, 4, 5]);
    const total = scheduleProgression(chords, pluckFn, { bpm: 120, arpMs: 100 });
    // 3 个和弦 × 0.5s/拍
    expect(total).toBeCloseTo(1.5, 5);
    expect(calls.length).toBe(9);
    // 第一个和弦的低音 midi < 高音 midi（低→高琶音）
    expect(calls[0].midi).toBeLessThan(calls[2].midi);
    // 和弦之间按拍间隔
    expect(calls[3].delaySec).toBeCloseTo(0.5, 5);
  });
});
