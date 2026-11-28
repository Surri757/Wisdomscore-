import {
  INSTRUMENT_LIST,
  defaultTuningOf,
  tuningsOf,
  type InstrumentId,
} from '../theory/instruments';

interface InstrumentPickerProps {
  value: InstrumentId;
  onChange: (id: InstrumentId) => void;
  /**
   * 可选的调弦选择：传入时展示该乐器下的调弦下拉。
   * tuningId 为 null 表示「跟随乐器默认」，选中乐器变化时父组件应同步调整。
   */
  tuningId?: string;
  onTuningChange?: (tuningId: string) => void;
}

/**
 * 统一的「乐器 + 调弦」选择器（分段按钮 + 下拉）。
 * 乐器选择一般配合 services/instrumentPrefs 的 useInstrumentId 持久化。
 */
export default function InstrumentPicker({
  value,
  onChange,
  tuningId,
  onTuningChange,
}: InstrumentPickerProps) {
  const showTuning = tuningId !== undefined && onTuningChange !== undefined;
  const tunings = tuningsOf(value);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex gap-1">
        {INSTRUMENT_LIST.map((inst) => (
          <button
            key={inst.id}
            type="button"
            onClick={() => {
              onChange(inst.id);
              // 切乐器时把调弦拉回该乐器默认，避免残留他种乐器的调弦
              if (showTuning) onTuningChange(defaultTuningOf(inst.id).id);
            }}
            className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
              inst.id === value
                ? 'bg-ink-800 text-paper-50 border-ink-800'
                : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-500'
            }`}
          >
            {inst.label}
          </button>
        ))}
      </div>
      {showTuning && (
        <select
          className="input text-sm py-1.5 w-auto"
          value={tuningId}
          onChange={(e) => onTuningChange(e.target.value)}
        >
          {tunings.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
