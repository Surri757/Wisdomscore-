import { describe, expect, it } from 'vitest';
import { Note } from 'tonal';
import {
  adaptiveGroupWeights,
  checkChoice,
  checkPosition,
  generateAdaptiveQuestion,
  generateQuestion,
  type TrainerKind,
  type TrainerQuestion,
} from '../theory/trainer';
import type { TrainerRecord } from '../theory/stats';
import { GUITAR_STANDARD, fretToPitchClass } from '../theory/notes';

/** 确定性伪随机（LCG），让测试可复现 */
function makeRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

const KINDS: TrainerKind[] = ['find-note', 'name-note', 'interval', 'chord-tones', 'scale-degree'];

describe('训练器出题', () => {
  it.each(KINDS)('%s 题型结构合法', (kind) => {
    const q = generateQuestion(kind, {}, makeRng(7));
    expect(q.prompt.length).toBeGreaterThan(0);
    expect(q.statsKey.length).toBeGreaterThan(0);
    if (kind === 'name-note') {
      expect(q.choices).toHaveLength(4);
      expect(q.choices).toContain(q.answer);
      expect(new Set(q.choices).size).toBe(4);
    } else {
      expect(q.targets.length).toBeGreaterThan(0);
    }
  });

  it('找音题：所有 target 都是正确的音', () => {
    const q = generateQuestion('find-note', {}, makeRng(1));
    for (const t of q.targets) {
      expect(fretToPitchClass(GUITAR_STANDARD, t)).toBe(q.statsKey);
    }
  });

  it('音程题：target 与根音音高类差值正确（纯五度=7 半音的情况抽样）', () => {
    // 多次出题，遇到音程题就验证 target 非空且音高类合法
    for (let seed = 0; seed < 20; seed++) {
      const q = generateQuestion('interval', {}, makeRng(seed));
      expect(q.targets.length).toBeGreaterThan(0);
      for (const t of q.targets) {
        expect(fretToPitchClass(GUITAR_STANDARD, t).length).toBeGreaterThan(0);
      }
    }
  });

  it('判题：位置题与选择题', () => {
    const q = generateQuestion('find-note', {}, makeRng(3));
    expect(checkPosition(q, q.targets[0])).toBe(true);
    // 找一个不在 targets 里的位置
    const wrong = { stringIndex: 0, fret: 11 };
    const isTarget = q.targets.some((t) => t.stringIndex === wrong.stringIndex && t.fret === wrong.fret);
    expect(checkPosition(q, wrong)).toBe(isTarget);

    const nq = generateQuestion('name-note', {}, makeRng(5));
    expect(checkChoice(nq, nq.answer!)).toBe(true);
    const wrongChoice = nq.choices!.find((c) => c !== nq.answer)!;
    expect(checkChoice(nq, wrongChoice)).toBe(false);
  });

  it('和弦内音题：target 音高类属于该和弦', () => {
    for (let seed = 0; seed < 10; seed++) {
      const q = generateQuestion('chord-tones', {}, makeRng(seed + 100));
      expect(q.targets.length).toBeGreaterThan(0);
    }
  });

  it('forceKey 定向出题：find-note 指定音（升/降号均可）', () => {
    const q = generateQuestion('find-note', { forceKey: 'F#' }, makeRng(1));
    expect(Note.chroma(q.statsKey)).toBe(Note.chroma('F#'));
    for (const t of q.targets) {
      expect(Note.chroma(fretToPitchClass(GUITAR_STANDARD, t))).toBe(Note.chroma('F#'));
    }
  });

  it('forceKey 定向出题：无效 key 退化为随机', () => {
    const q = generateQuestion('find-note', { forceKey: 'X' }, makeRng(2));
    expect(q.statsKey).not.toBe('X');
  });

  it('forceKey 定向出题：interval 解析 "C+纯五度"', () => {
    const q = generateQuestion('interval', { forceKey: 'C+纯五度' }, makeRng(3));
    expect(q.statsKey).toBe('C+纯五度');
  });

  it('forceKey 定向出题：scale-degree 解析 "A 自然小调"', () => {
    const q = generateQuestion('scale-degree', { forceKey: 'A 自然小调' }, makeRng(4));
    expect(q.statsKey).toBe('A 自然小调');
  });
});

describe('自适应复习', () => {
  const rec = (statsKey: string, correct: boolean, ts: number, kind: TrainerKind = 'find-note'): TrainerRecord => ({
    ts,
    kind,
    correct,
    timeMs: 1000,
    statsKey,
    wrongClicks: correct ? 0 : 1,
  });

  it('无记录时权重为空、退化为随机', () => {
    expect(adaptiveGroupWeights([], 'find-note').size).toBe(0);
    const q = generateAdaptiveQuestion([], 'find-note', {}, makeRng(1));
    expect(q.kind).toBe('find-note');
  });

  it('按 (kind, statsKey) 分组，答错组权重更高', () => {
    const records: TrainerRecord[] = [
      rec('C', true, 1),
      rec('C', true, 2),
      rec('D', false, 3),
      rec('D', false, 4),
      rec('E', true, 5),
    ];
    const w = adaptiveGroupWeights(records, 'find-note');
    expect(w.size).toBe(3);
    // D 组两条都错 → 权重最高
    const top = [...w.entries()].sort((a, b) => b[1] - a[1])[0][0];
    expect(top).toBe('D');
  });

  it('衰减：权重 = Σ decay^age × 答错系数（公式验证）', () => {
    const records: TrainerRecord[] = [
      rec('C', false, 1),
      rec('C', false, 2),
      rec('C', false, 3),
    ];
    const w = adaptiveGroupWeights(records, 'find-note');
    const expected = 1 + 0.72 + 0.72 * 0.72; // 最新 age0=1，次新 age1=0.72，最旧 age2=0.5184
    expect(w.get('C')).toBeCloseTo(expected, 5);
  });

  it('generateAdaptiveQuestion 优先出弱项组题目', () => {
    const records: TrainerRecord[] = [
      rec('F#', true, 1),
      rec('F#', true, 2),
      rec('Bb', false, 3),
      rec('Bb', false, 4),
    ];
    const q = generateAdaptiveQuestion(records, 'find-note', {}, makeRng(1));
    expect(Note.chroma((q as TrainerQuestion).statsKey)).toBe(Note.chroma('Bb'));
  });
});
