import { describe, expect, it } from 'vitest';
import {
  INSTRUMENT_LIST,
  INSTRUMENTS,
  defaultTuningOf,
  findTuningPreset,
  tuningsOf,
} from '../theory/instruments';
import { TUNING_PRESETS } from '../theory/notes';

describe('乐器注册表', () => {
  it('每种乐器的默认调弦都在自己的调弦列表中', () => {
    for (const def of INSTRUMENT_LIST) {
      expect(def.tuningIds).toContain(def.defaultTuningId);
      expect(tuningsOf(def.id).length).toBeGreaterThan(0);
      expect(defaultTuningOf(def.id).id).toBe(def.defaultTuningId);
    }
  });

  it('tuningIds 全部能在 notes.ts 的 TUNING_PRESETS 中解析', () => {
    const ids = new Set(TUNING_PRESETS.map((p) => p.id));
    for (const def of INSTRUMENT_LIST) {
      for (const id of def.tuningIds) expect(ids.has(id)).toBe(true);
    }
  });

  it('findTuningPreset 反查乐器归属', () => {
    expect(findTuningPreset('bass-5')?.instrument.id).toBe('bass');
    expect(findTuningPreset('ukulele-baritone')?.instrument.id).toBe('ukulele');
    expect(findTuningPreset('guitar-drop-d')?.instrument.id).toBe('guitar');
    expect(findTuningPreset('nope')).toBeNull();
  });

  it('乐器 id 完备性', () => {
    expect(Object.keys(INSTRUMENTS).sort()).toEqual(['bass', 'guitar', 'ukulele']);
  });
});
