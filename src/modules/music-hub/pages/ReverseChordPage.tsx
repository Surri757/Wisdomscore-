import { useEffect, useMemo, useState } from 'react';
import { Eraser, Play } from 'lucide-react';
import Button from '../../../core/ui/Button';
import Fretboard, { type FretboardMarker } from '../components/Fretboard';
import InstrumentPicker from '../components/InstrumentPicker';
import { strum } from '../components/pluckSynth';
import {
  detectChord,
  fretsToMidis,
  fretsToNoteNames,
  prettyChordSymbol,
} from '../theory/chords';
import type { FretPosition } from '../theory/notes';
import {
  defaultTuningOf,
  findTuningPreset,
  getInstrument,
  type InstrumentId,
} from '../theory/instruments';
import { getInstrumentId, useInstrumentId } from '../services/instrumentPrefs';
import { takeReversePrefill, type StringState } from '../services/reversePrefill';

/** 各乐器的初始按法：吉他给常用 C 和弦，其余全闷音 */
const INITIAL_FRETS: Record<InstrumentId, StringState> = {
  guitar: ['x', 3, 2, 0, 1, 0],
  bass: ['x', 'x', 'x', 'x'],
  ukulele: ['x', 'x', 'x', 'x'],
};

export default function ReverseChordPage() {
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [tuningId, setTuningId] = useState(() => defaultTuningOf(instrumentId).id);
  const [frets, setFrets] = useState<StringState>(() => INITIAL_FRETS[instrumentId]);

  const tuning = useMemo(
    () => findTuningPreset(tuningId)?.preset.tuning ?? defaultTuningOf(instrumentId).tuning,
    [tuningId, instrumentId],
  );
  const stringCount = tuning.strings.length;

  // 弦数随调弦变化：尽量保留已有按法（索引 0 = 最粗弦的约定对 4/5/6 弦一致），
  // 弦数变少截断、变多补 'x'
  useEffect(() => {
    setFrets((prev) => {
      if (prev.length === stringCount) return prev;
      if (prev.length > stringCount) return prev.slice(0, stringCount);
      return [...prev, ...Array<'x'>(stringCount - prev.length).fill('x')];
    });
  }, [stringCount]);

  // 预填（指法识别兜底跳转）：乐器不同则先切乐器并把调弦重置为该乐器默认
  // 仅在挂载时消费一次。setInstrumentId 来自 services/instrumentPrefs 的模块级
  // 常量（useSyncExternalStore），引用稳定，加入依赖不会引起重复执行；
  // setFrets/setTuningId 是 useState setter，同样稳定。
  useEffect(() => {
    const prefill = takeReversePrefill();
    if (!prefill) return;
    if (prefill.instrumentId && prefill.instrumentId !== getInstrumentId()) {
      setInstrumentId(prefill.instrumentId);
      setTuningId(defaultTuningOf(prefill.instrumentId).id);
    }
    setFrets(prefill.frets);
  }, [setInstrumentId]);

  const handleClick = (pos: FretPosition) => {
    setFrets((prev) => {
      const next = [...prev];
      const cur = next[pos.stringIndex];
      if (pos.fret === 0) {
        // 空弦区域：在 空弦 ↔ 闷音 之间切换
        next[pos.stringIndex] = cur === 0 ? 'x' : 0;
      } else {
        // 再点同一品 → 取消（设为闷音）
        next[pos.stringIndex] = cur === pos.fret ? 'x' : pos.fret;
      }
      return next;
    });
  };

  const detected = useMemo(() => detectChord(frets, tuning), [frets, tuning]);
  const noteNames = useMemo(() => fretsToNoteNames(frets, tuning), [frets, tuning]);
  const midis = useMemo(() => fretsToMidis(frets, tuning), [frets, tuning]);

  const markers = useMemo<FretboardMarker[]>(() => {
    const out: FretboardMarker[] = [];
    frets.forEach((f, stringIndex) => {
      if (f === 'x') {
        out.push({ stringIndex, fret: 0, label: '✕', variant: 'outline' });
      } else if (f === 0) {
        out.push({ stringIndex, fret: 0, label: '○', variant: 'outline' });
      } else {
        out.push({ stringIndex, fret: f, label: noteNames[stringIndex] ?? undefined });
      }
    });
    return out;
  }, [frets, noteNames]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">反查和弦</h2>
        <p className="text-sm text-ink-500 mt-1">
          在指板上点出你的按法（点空弦位切换 空弦/闷音，再点同一品取消），自动识别可能的和弦名。
        </p>
      </div>

      <InstrumentPicker
        value={instrumentId}
        onChange={setInstrumentId}
        tuningId={tuningId}
        onTuningChange={setTuningId}
      />

      <div className="card p-4">
        <Fretboard
          markers={markers}
          onCellClick={handleClick}
          maxFret={getInstrument(instrumentId).maxFret}
          tuning={tuning}
        />
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Eraser className="w-3.5 h-3.5" />}
            onClick={() => setFrets(Array<'x'>(stringCount).fill('x'))}
          >
            清空
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Play className="w-3.5 h-3.5" />}
            onClick={() => strum(midis)}
            disabled={midis.every((m) => m === null)}
          >
            试听
          </Button>
          <span className="text-xs font-mono text-ink-400 ml-auto">
            {frets.map((f) => (f === 'x' ? 'x' : f)).join(' ')}
          </span>
        </div>
      </div>

      <div className="card p-4">
        <h3 className="text-sm font-medium text-ink-700 mb-2">识别结果</h3>
        {detected.length === 0 ? (
          <p className="text-sm text-ink-400">至少按下两根弦后开始识别。</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {detected.slice(0, 6).map((name, i) => (
              <span
                key={name}
                className={`badge ${i === 0 ? 'badge-seal text-base px-3 py-1.5' : 'badge-ink'}`}
                title={i === 0 ? '最可能' : undefined}
              >
                {prettyChordSymbol(name)}
              </span>
            ))}
          </div>
        )}
        <div className="mt-3 text-xs text-ink-500 font-mono">
          发声音（{stringCount}→1 弦）：{noteNames.map((n) => n ?? '—').join(' · ')}
        </div>
        <p className="mt-2 text-[11px] text-ink-400">
          提示：同一组音可能对应多个和弦名，第一个结果已结合最低音（转位）判断，如 D7/F。
        </p>
      </div>

      <div className="text-[11px] text-ink-400 font-mono">
        当前调弦：{tuning.name}
      </div>
    </div>
  );
}
