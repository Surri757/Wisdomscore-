import type { TrainerKind } from './trainer';
import type { FretPosition } from './notes';

/** 单条答题记录 */
export interface TrainerRecord {
  ts: number;
  kind: TrainerKind;
  /** 第一次是否答对 */
  correct: boolean;
  /** 从出题到答对的耗时 */
  timeMs: number;
  /** 统计归类（音名/和弦名/音阶等） */
  statsKey: string;
  /** 错误点击次数 */
  wrongClicks: number;
  /** 点错的位置（用于指板热力图） */
  wrongPositions?: FretPosition[];
}

const STORAGE_KEY = 'music-hub:trainer-records';
const MAX_RECORDS = 2000;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadRecords(): TrainerRecord[] {
  const s = storage();
  if (!s) return [];
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as TrainerRecord[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function appendRecord(rec: TrainerRecord): void {
  const s = storage();
  if (!s) return;
  const all = loadRecords();
  all.push(rec);
  // 只保留最近 MAX_RECORDS 条，避免无限膨胀
  const trimmed = all.slice(-MAX_RECORDS);
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // 存储满时静默失败
  }
}

export function clearRecords(): void {
  storage()?.removeItem(STORAGE_KEY);
}

export interface TrainerSummary {
  total: number;
  correct: number;
  accuracy: number;
  avgTimeMs: number;
  /** 按 statsKey 统计错误次数（含首次答错），用于弱点/热力展示 */
  errorsByKey: Record<string, number>;
  /** 最近 20 条的正确率，用于趋势 */
  recentAccuracy: number;
  /** 按题型分组的正确率/平均反应（训练器"按题型"汇总卡片） */
  perKind: Record<TrainerKind, { total: number; accuracy: number; avgTimeMs: number }>;
}

export function summarize(records: TrainerRecord[]): TrainerSummary {
  const errorsByKey: Record<string, number> = {};
  let correct = 0;
  let timeSum = 0;
  const kindAgg: Record<TrainerKind, { total: number; correct: number; timeSum: number }> = {
    'find-note': { total: 0, correct: 0, timeSum: 0 },
    'name-note': { total: 0, correct: 0, timeSum: 0 },
    interval: { total: 0, correct: 0, timeSum: 0 },
    'chord-tones': { total: 0, correct: 0, timeSum: 0 },
    'scale-degree': { total: 0, correct: 0, timeSum: 0 },
  };
  for (const r of records) {
    if (r.correct) correct++;
    else errorsByKey[r.statsKey] = (errorsByKey[r.statsKey] ?? 0) + 1;
    timeSum += r.timeMs;
    const agg = kindAgg[r.kind];
    if (agg) {
      agg.total++;
      if (r.correct) agg.correct++;
      agg.timeSum += r.timeMs;
    }
  }
  const recent = records.slice(-20);
  const recentCorrect = recent.filter((r) => r.correct).length;
  const perKind: TrainerSummary['perKind'] = {
    'find-note': { total: 0, accuracy: 0, avgTimeMs: 0 },
    'name-note': { total: 0, accuracy: 0, avgTimeMs: 0 },
    interval: { total: 0, accuracy: 0, avgTimeMs: 0 },
    'chord-tones': { total: 0, accuracy: 0, avgTimeMs: 0 },
    'scale-degree': { total: 0, accuracy: 0, avgTimeMs: 0 },
  };
  for (const [kind, agg] of Object.entries(kindAgg) as [TrainerKind, (typeof kindAgg)[TrainerKind]][]) {
    perKind[kind] = {
      total: agg.total,
      accuracy: agg.total ? agg.correct / agg.total : 0,
      avgTimeMs: agg.total ? agg.timeSum / agg.total : 0,
    };
  }
  return {
    total: records.length,
    correct,
    accuracy: records.length ? correct / records.length : 0,
    avgTimeMs: records.length ? timeSum / records.length : 0,
    errorsByKey,
    recentAccuracy: recent.length ? recentCorrect / recent.length : 0,
    perKind,
  };
}
