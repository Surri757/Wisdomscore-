import { Chord, Note } from 'tonal';
import type { TrainerRecord } from './stats';
import {
  DEFAULT_MAX_FRET,
  GUITAR_STANDARD,
  INTERVALS,
  SCALES,
  fretToMidi,
  fretToPitchClass,
  midiPitchClass,
  positionsOfPitchClass,
  samePosition,
  type FretPosition,
  type Tuning,
} from './notes';

export type TrainerKind =
  | 'find-note' // 给音名，指板上点出该音
  | 'name-note' // 给位置，选出音名（选择题）
  | 'interval' // 给根音+音程，点出目标音
  | 'chord-tones' // 给和弦+级数，点出该和弦内音
  | 'scale-degree'; // 给调+音阶+级数，点出该音

export const TRAINER_KIND_LABELS: Record<TrainerKind, string> = {
  'find-note': '找音位置',
  'name-note': '认音名',
  interval: '音程定位',
  'chord-tones': '和弦内音',
  'scale-degree': '音阶级数',
};

export interface TrainerQuestion {
  kind: TrainerKind;
  /** 题目主文案 */
  prompt: string;
  /** 辅助说明（如根音位置提示） */
  sub?: string;
  /** 所有可接受的点击位置（选择题为空数组） */
  targets: FretPosition[];
  /** 选择题选项（仅 name-note） */
  choices?: string[];
  /** 选择题正确答案（仅 name-note） */
  answer?: string;
  /** 需要在指板上高亮的位置（如音程题的根音、认音题的题目位置） */
  focus?: FretPosition;
  /** 统计归类 key（音名/和弦名等） */
  statsKey: string;
}

export interface TrainerOptions {
  maxFret?: number;
  tuning?: Tuning;
  /**
   * 定向出题：限定统计归类（音名/和弦名/音阶等）。
   * 由自适应复习按弱项分组传入；不支持的题型（name-note）自动忽略。
   */
  forceKey?: string;
}

const NATURAL_PCS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ALL_PCS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** 常用三和弦/七和弦（符号 → tonal 查询） */
const TRAINER_CHORDS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Cm', 'Dm', 'Em', 'Fm', 'Gm', 'Am', 'Bm', 'C7', 'G7', 'D7', 'A7', 'E7'];
const DEGREE_NAMES_TRIAD = ['根音', '三音', '五音'];
const DEGREE_NAMES_SEVENTH = ['根音', '三音', '五音', '七音'];

function pick<T>(arr: T[], rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function randomPosition(tuning: Tuning, maxFret: number, rng: () => number): FretPosition {
  return {
    stringIndex: Math.floor(rng() * tuning.strings.length),
    fret: Math.floor(rng() * (maxFret + 1)),
  };
}

export function generateQuestion(
  kind: TrainerKind,
  options: TrainerOptions = {},
  rng: () => number = Math.random,
): TrainerQuestion {
  const tuning = options.tuning ?? GUITAR_STANDARD;
  const maxFret = options.maxFret ?? DEFAULT_MAX_FRET;

  switch (kind) {
    case 'find-note': {
      // 80% 自然音，20% 升降音；forceKey 定向复习指定音
      // （用 chroma 校验：升号/降号拼写都接受，如 F# 与 Gb；非法 key 返回 NaN）
      const forceChroma = options.forceKey ? Note.chroma(options.forceKey) : undefined;
      const validKey = typeof forceChroma === 'number' && !Number.isNaN(forceChroma);
      const pc = validKey ? (options.forceKey as string) : pick(rng() < 0.8 ? NATURAL_PCS : ALL_PCS, rng);
      return {
        kind,
        prompt: `在指板上点出任意一个「${pc}」音`,
        sub: '点击任意弦/品位的该音位置即可',
        targets: positionsOfPitchClass(tuning, pc, maxFret),
        statsKey: pc,
      };
    }

    case 'name-note': {
      const pos = randomPosition(tuning, maxFret, rng);
      const answer = fretToPitchClass(tuning, pos);
      const answerMidi = fretToMidi(tuning, pos);
      // 干扰项：邻近半音 + 随机音
      const distractors = new Set<string>();
      for (const delta of shuffle([1, -1, 2, -2, 3, -3, 5, 7], rng)) {
        if (distractors.size >= 3) break;
        const pc = midiPitchClass(answerMidi + delta);
        if (pc !== answer) distractors.add(pc);
      }
      const stringNo = tuning.strings.length - pos.stringIndex;
      return {
        kind,
        prompt: `第 ${stringNo} 弦第 ${pos.fret} 品是什么音？`,
        sub: '从选项中选出正确音名',
        targets: [],
        choices: shuffle([answer, ...distractors], rng),
        answer,
        focus: pos,
        statsKey: answer,
      };
    }

    case 'interval': {
      let interval = pick(INTERVALS, rng);
      let rootPc = pick(NATURAL_PCS, rng);
      const forced = options.forceKey;
      if (forced) {
        const [root, iname] = forced.split('+');
        const found = INTERVALS.find((i) => i.name === iname);
        if (found && NATURAL_PCS.includes(root)) {
          interval = found;
          rootPc = root;
        }
      }
      const rootMidi = 48 + ALL_PCS.indexOf(rootPc) % 12; // 任意八度，只为算音高类
      const targetPc = midiPitchClass(rootMidi + interval.semitones);
      return {
        kind,
        prompt: `以「${rootPc}」为根音，点出它的${interval.name}音`,
        sub: `提示：${interval.name} = ${interval.semitones} 个半音`,
        targets: positionsOfPitchClass(tuning, targetPc, maxFret),
        statsKey: `${rootPc}+${interval.name}`,
      };
    }

    case 'chord-tones': {
      // forceKey 定向复习：校验符号合法后直接使用
      const symbol =
        options.forceKey && !Chord.get(options.forceKey).empty
          ? options.forceKey
          : pick(TRAINER_CHORDS, rng);
      const chord = Chord.get(symbol);
      // tonal 返回的 notes 可能带八度，统一去掉八度只留音高类
      const tonePcs = chord.notes.map((n) => n.replace(/\d+$/, ''));
      const degreeNames = tonePcs.length >= 4 ? DEGREE_NAMES_SEVENTH : DEGREE_NAMES_TRIAD;
      const degreeIdx = Math.floor(rng() * Math.min(tonePcs.length, degreeNames.length));
      const targetPc = tonePcs[degreeIdx];
      return {
        kind,
        prompt: `点出「${symbol}」和弦的${degreeNames[degreeIdx]}`,
        sub: `构成音共 ${tonePcs.length} 个，请找出指定的那一个`,
        targets: positionsOfPitchClass(tuning, targetPc, maxFret),
        statsKey: symbol,
      };
    }

    case 'scale-degree': {
      let scale = pick(SCALES, rng);
      let rootPc = pick(NATURAL_PCS, rng);
      const forced = options.forceKey;
      if (forced) {
        const [root, ...rest] = forced.split(' ');
        const found = SCALES.find((s) => s.name === rest.join(' '));
        if (found && NATURAL_PCS.includes(root)) {
          scale = found;
          rootPc = root;
        }
      }
      const degreeIdx = Math.floor(rng() * scale.intervals.length);
      const rootMidi = 48 + (ALL_PCS.indexOf(rootPc) % 12);
      const targetPc = midiPitchClass(rootMidi + scale.intervals[degreeIdx]);
      return {
        kind,
        prompt: `点出 ${rootPc} ${scale.name}的「${scale.degrees[degreeIdx]}」`,
        sub: `${scale.name}音阶共 ${scale.intervals.length} 级`,
        targets: positionsOfPitchClass(tuning, targetPc, maxFret),
        statsKey: `${rootPc} ${scale.name}`,
      };
    }
  }
}

/** 位置题的判题 */
export function checkPosition(question: TrainerQuestion, pos: FretPosition): boolean {
  return question.targets.some((t) => samePosition(t, pos));
}

/** 选择题的判题 */
export function checkChoice(question: TrainerQuestion, choice: string): boolean {
  return question.answer !== undefined && choice === question.answer;
}

// ---- 自适应复习（移植自 FretBoard-Trainer 的思路）----

/** 答对/答错的组权重基数（答错 ≈ 3.3 倍于答对的"遗忘压力"） */
const CORRECT_WEIGHT = 0.3;
const WRONG_WEIGHT = 1;
const DEFAULT_DECAY = 0.72;
const DEFAULT_RECENT = 8;

/**
 * 按 (kind, statsKey) 分组的弱点权重。
 * 每组取最近 recent 条记录，权重 = Σ decay^age × (答对 0.3 / 答错 1)，
 * age 0 = 最新一条。权重越高 = 越该复习。
 */
export function adaptiveGroupWeights(
  records: TrainerRecord[],
  kind: TrainerKind,
  recent: number = DEFAULT_RECENT,
  decay: number = DEFAULT_DECAY,
): Map<string, number> {
  const weights = new Map<string, number>();
  const perGroup = new Map<string, { correct: boolean; age: number }[]>();
  const ofKind = records
    .filter((r) => r.kind === kind)
    .sort((a, b) => a.ts - b.ts);
  for (const r of ofKind) {
    const list = perGroup.get(r.statsKey) ?? [];
    list.push({ correct: r.correct, age: 0 });
    perGroup.set(r.statsKey, list);
  }
  for (const [key, list] of perGroup) {
    const recentList = list.slice(-recent);
    let w = 0;
    for (let i = 0; i < recentList.length; i++) {
      const age = recentList.length - 1 - i;
      const base = recentList[i].correct ? CORRECT_WEIGHT : WRONG_WEIGHT;
      w += base * Math.pow(decay, age);
    }
    weights.set(key, w);
  }
  return weights;
}

/**
 * 自适应出题：取当前题型弱点权重最高的 statsKey 定向生成；
 * 无历史记录时退化为普通随机出题。
 */
export function generateAdaptiveQuestion(
  records: TrainerRecord[],
  kind: TrainerKind,
  options: TrainerOptions = {},
  rng: () => number = Math.random,
): TrainerQuestion {
  const weights = adaptiveGroupWeights(records, kind);
  let forceKey: string | undefined;
  if (weights.size > 0) {
    forceKey = [...weights.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return generateQuestion(kind, { ...options, forceKey }, rng);
}
