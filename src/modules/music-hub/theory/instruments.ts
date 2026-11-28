import { TUNING_PRESETS, type Tuning } from './notes';

/**
 * 乐器注册表：吉他 / 贝斯 / 尤克里里。
 * 页面级「乐器切换」统一走这里取乐器元数据；调弦预设数据仍在 notes.ts，
 * 本文件按乐器分组引用（tuningIds 显式列举，避免按前缀猜）。
 */

export type InstrumentId = 'guitar' | 'bass' | 'ukulele';

export interface TuningPreset {
  id: string;
  label: string;
  tuning: Tuning;
}

export interface InstrumentDef {
  id: InstrumentId;
  /** 中文名：吉他 / 贝斯 / 尤克里里 */
  label: string;
  /** 默认调弦预设 id（必须出现在 tuningIds 中） */
  defaultTuningId: string;
  /** 训练/展示的默认品位上限（尤克里里品位少，12 品足够） */
  maxFret: number;
  /** 该乐器可选的调弦预设 id 列表（顺序 = 展示顺序） */
  tuningIds: string[];
  /**
   * 和弦数据来源：
   * - 'guitar-db'：@tombatossals/chords-db guitar.json
   * - 'ukulele-db'：同包 ukulele.json
   * - 'generated'：tonal 构成音 + 指板搜索实时生成（贝斯，见 theory/bassChords.ts）
   */
  chordSource: 'guitar-db' | 'ukulele-db' | 'generated';
  /** 调音器最低检测频率（Hz）：贝斯 B0 ≈ 30.9Hz，吉他 E2 ≈ 82.4Hz */
  tunerMinFreq: number;
}

export const INSTRUMENTS: Record<InstrumentId, InstrumentDef> = {
  guitar: {
    id: 'guitar',
    label: '吉他',
    defaultTuningId: 'guitar-standard',
    maxFret: 12,
    tuningIds: ['guitar-standard', 'guitar-drop-d', 'guitar-eb'],
    chordSource: 'guitar-db',
    tunerMinFreq: 70,
  },
  bass: {
    id: 'bass',
    label: '贝斯',
    defaultTuningId: 'bass-standard',
    maxFret: 12,
    tuningIds: ['bass-standard', 'bass-5'],
    chordSource: 'generated',
    tunerMinFreq: 28,
  },
  ukulele: {
    id: 'ukulele',
    label: '尤克里里',
    defaultTuningId: 'ukulele-standard',
    maxFret: 12,
    tuningIds: ['ukulele-standard', 'ukulele-baritone'],
    chordSource: 'ukulele-db',
    tunerMinFreq: 55,
  },
};

export const INSTRUMENT_LIST: InstrumentDef[] = [
  INSTRUMENTS.guitar,
  INSTRUMENTS.bass,
  INSTRUMENTS.ukulele,
];

export function getInstrument(id: InstrumentId): InstrumentDef {
  return INSTRUMENTS[id];
}

const presetById = new Map(TUNING_PRESETS.map((p) => [p.id, p]));

/** 按乐器取调弦预设（保持 tuningIds 顺序；id 失效时静默跳过） */
export function tuningsOf(instrumentId: InstrumentId): TuningPreset[] {
  return INSTRUMENTS[instrumentId].tuningIds
    .map((id) => presetById.get(id))
    .filter((p): p is TuningPreset => p !== undefined);
}

/** 乐器的默认调弦预设 */
export function defaultTuningOf(instrumentId: InstrumentId): TuningPreset {
  const def = INSTRUMENTS[instrumentId];
  return presetById.get(def.defaultTuningId) ?? tuningsOf(instrumentId)[0];
}

/** 全局 tuningId → 所属乐器 + 预设（如 'bass-5' → bass）；未知返回 null */
export function findTuningPreset(
  tuningId: string,
): { instrument: InstrumentDef; preset: TuningPreset } | null {
  const preset = presetById.get(tuningId);
  if (!preset) return null;
  for (const def of INSTRUMENT_LIST) {
    if (def.tuningIds.includes(tuningId)) return { instrument: def, preset };
  }
  return null;
}
