import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play } from 'lucide-react';
import Button from '../../../core/ui/Button';
import { pluck } from '../components/pluckSynth';
import { midiToFreq, noteToMidi, type Tuning } from '../theory/notes';
import {
  defaultTuningOf,
  findTuningPreset,
  getInstrument,
  type InstrumentId,
} from '../theory/instruments';
import { useInstrumentId } from '../services/instrumentPrefs';
import InstrumentPicker from '../components/InstrumentPicker';
import { INK, SEAL, WOOD } from '../components/colors';

/** 弦按钮网格列数映射（Tailwind 需要完整字面量，不能动态拼接） */
const GRID_COLS: Record<number, string> = {
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

interface PitchState {
  freq: number;
  noteName: string;
  cents: number;
  stringIndex: number; // 最近的目标弦
}

/** 在指定调弦下找与 freq 最近的空弦，返回弦索引与音分偏差 */
function freqToNearestString(freq: number, tuning: Tuning): { stringIndex: number; cents: number; noteName: string } {
  const midis = tuning.strings.map(noteToMidi);
  let best = 0;
  let bestDiff = Infinity;
  midis.forEach((m, i) => {
    const target = midiToFreq(m);
    const cents = 1200 * Math.log2(freq / target);
    if (Math.abs(cents) < Math.abs(bestDiff)) {
      bestDiff = cents;
      best = i;
    }
  });
  const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const nearestMidi = Math.round(69 + 12 * Math.log2(freq / 440));
  return { stringIndex: best, cents: bestDiff, noteName: noteNames[((nearestMidi % 12) + 12) % 12] };
}

export default function TunerPage() {
  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">调音器 · 节拍器</h2>
        <p className="text-sm text-ink-500 mt-1">麦克风测音高帮你调准每根弦；节拍器带重音与拍号。</p>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <TunerPanel />
        <MetronomePanel />
      </div>
    </div>
  );
}

function TunerPanel() {
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [tuningId, setTuningId] = useState(() => defaultTuningOf(instrumentId).id);
  const [running, setRunning] = useState(false);
  const [pitch, setPitch] = useState<PitchState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  // 当前生效的调弦预设：tuningId 失效或不属于当前乐器时，回落到该乐器默认调弦
  const found = findTuningPreset(tuningId);
  const preset = found && found.instrument.id === instrumentId ? found.preset : defaultTuningOf(instrumentId);
  const tuning = preset.tuning;
  const stringCount = tuning.strings.length;

  const stop = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setRunning(false);
  }, []);

  useEffect(() => () => stop(), [stop]);

  // 切乐器/调弦后 fftSize、频率上下限、目标弦都会变：若正在检测先停止，由用户按新参数重新开始
  const handleInstrumentChange = (id: InstrumentId) => {
    if (running) {
      stop();
      setPitch(null);
    }
    setInstrumentId(id);
  };

  const handleTuningChange = (id: string) => {
    if (running) {
      stop();
      setPitch(null);
    }
    setTuningId(id);
  };

  const start = async () => {
    setError(null);
    try {
      const [{ PitchDetector }, stream] = await Promise.all([
        import('pitchy'),
        navigator.mediaDevices.getUserMedia({ audio: true }),
      ]);
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      // 低频分辨率 = sampleRate / fftSize：贝斯 B0≈30.9Hz 需要 8192，吉他/尤克里里 4096 足够
      analyser.fftSize = instrumentId === 'bass' ? 8192 : 4096;
      source.connect(analyser);
      const detector = PitchDetector.forFloat32Array(analyser.fftSize);
      const input = new Float32Array(detector.inputLength);
      const minFreq = getInstrument(instrumentId).tunerMinFreq;
      const startTuning = tuning;

      let raf = 0;
      const loop = () => {
        analyser.getFloatTimeDomainData(input);
        const [freq, clarity] = detector.findPitch(input, ctx.sampleRate);
        if (clarity > 0.85 && freq > minFreq && freq < 1400) {
          const { stringIndex, cents, noteName } = freqToNearestString(freq, startTuning);
          setPitch({ freq, noteName, cents, stringIndex });
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);

      cleanupRef.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => undefined);
      };
      setRunning(true);
    } catch (e) {
      setError(e instanceof Error ? `无法使用麦克风：${e.message}` : '无法使用麦克风。');
    }
  };

  const inTune = pitch !== null && Math.abs(pitch.cents) <= 5;

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-ink-800">调音器</h3>
        <Button
          type="button"
          variant={running ? 'secondary' : 'primary'}
          size="sm"
          leftIcon={<Mic className="w-3.5 h-3.5" />}
          onClick={() => (running ? stop() : void start())}
        >
          {running ? '停止' : '开始'}
        </Button>
      </div>

      <InstrumentPicker
        value={instrumentId}
        onChange={handleInstrumentChange}
        tuningId={preset.id}
        onTuningChange={handleTuningChange}
      />

      {error && <p className="text-sm text-seal-600">{error}</p>}

      {/* 读数 */}
      <div className="text-center space-y-1">
        <div
          className="text-5xl font-serif font-black transition-colors"
          style={{ color: pitch ? (inTune ? WOOD[600] : SEAL[600]) : INK[300] }}
        >
          {pitch ? pitch.noteName : '—'}
        </div>
        <div className="text-xs font-mono text-ink-400">
          {pitch ? `${pitch.freq.toFixed(1)} Hz · ${pitch.cents >= 0 ? '+' : ''}${pitch.cents.toFixed(0)} cents` : '拨响一根弦'}
        </div>
      </div>

      {/* 指针表 */}
      <svg viewBox="0 0 300 70" className="w-full">
        <line x1={20} y1={50} x2={280} y2={50} stroke={INK[200]} strokeWidth={3} strokeLinecap="round" />
        {[-50, -25, 0, 25, 50].map((c) => (
          <g key={c}>
            <line
              x1={150 + (c / 50) * 120}
              y1={44}
              x2={150 + (c / 50) * 120}
              y2={56}
              stroke={c === 0 ? WOOD[600] : INK[300]}
              strokeWidth={c === 0 ? 3 : 1.5}
            />
            <text x={150 + (c / 50) * 120} y={66} fontSize={9} fill={INK[400]} textAnchor="middle" fontFamily="monospace">
              {c > 0 ? `+${c}` : c}
            </text>
          </g>
        ))}
        {pitch && (
          <polygon
            points={`${150 + Math.max(-1, Math.min(1, pitch.cents / 50)) * 120},14 ${150 + Math.max(-1, Math.min(1, pitch.cents / 50)) * 120 - 7},30 ${150 + Math.max(-1, Math.min(1, pitch.cents / 50)) * 120 + 7},30`}
            fill={inTune ? WOOD[600] : SEAL[600]}
          />
        )}
        <text x={150} y={10} fontSize={10} fill={INK[400]} textAnchor="middle">
          {pitch ? (inTune ? '准了' : pitch.cents < 0 ? '偏低 ↑ 拧紧' : '偏高 ↓ 放松') : ''}
        </text>
      </svg>

      {/* 弦选择 / 参考音（strings[0] = 最粗弦，弦号从 stringCount 倒数；pluck 支持任意 midi，天然适配任意调弦） */}
      <div className={`grid ${GRID_COLS[stringCount] ?? 'grid-cols-6'} gap-1.5`}>
        {tuning.strings.map((open, i) => (
          <button
            key={i}
            type="button"
            onClick={() => pluck(noteToMidi(open), 0, 0.8)}
            className={`py-2 rounded-lg border text-center transition-colors ${
              pitch?.stringIndex === i
                ? 'border-seal-600 bg-seal-50'
                : 'border-ink-200 bg-paper-50 hover:border-ink-400'
            }`}
            title={`播放 ${open} 参考音`}
          >
            <div className="text-sm font-mono font-bold text-ink-800">{open.replace(/\d+$/, '')}</div>
            <div className="text-[10px] font-mono text-ink-400">{stringCount - i} 弦</div>
          </button>
        ))}
      </div>
      <p className="text-[11px] text-ink-400">点弦按钮可播放参考音；指针进入中间刻度即准。</p>
    </div>
  );
}

const TIME_SIG_BEATS: { label: string; beats: number }[] = [
  { label: '4/4', beats: 4 },
  { label: '3/4', beats: 3 },
  { label: '2/4', beats: 2 },
  { label: '6/8', beats: 6 },
];

function MetronomePanel() {
  const [bpm, setBpm] = useState(100);
  const [beatsPerBar, setBeatsPerBar] = useState(4);
  const [running, setRunning] = useState(false);
  const [currentBeat, setCurrentBeat] = useState(-1);

  const ctxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const nextTimeRef = useRef(0);
  const beatRef = useRef(0);
  const bpmRef = useRef(bpm);
  const beatsRef = useRef(beatsPerBar);
  bpmRef.current = bpm;
  beatsRef.current = beatsPerBar;

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    void ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    setRunning(false);
    setCurrentBeat(-1);
  }, []);

  useEffect(() => () => stop(), [stop]);

  const scheduleClick = (ctx: AudioContext, time: number, accent: boolean) => {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = accent ? 1760 : 1175;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
    osc.connect(gain).connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.1);
  };

  const start = () => {
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    nextTimeRef.current = ctx.currentTime + 0.05;
    beatRef.current = 0;
    timerRef.current = window.setInterval(() => {
      // 前瞩调度：把未来 120ms 内的拍点全部排上
      while (nextTimeRef.current < ctx.currentTime + 0.12) {
        const beat = beatRef.current;
        scheduleClick(ctx, nextTimeRef.current, beat === 0);
        // UI 拍点指示与音频对齐
        const delay = Math.max(0, (nextTimeRef.current - ctx.currentTime) * 1000);
        window.setTimeout(() => setCurrentBeat(beat), delay);
        nextTimeRef.current += 60 / bpmRef.current;
        beatRef.current = (beat + 1) % beatsRef.current;
      }
    }, 30);
    setRunning(true);
  };

  return (
    <div className="card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-ink-800">节拍器</h3>
        <Button
          type="button"
          variant={running ? 'secondary' : 'primary'}
          size="sm"
          leftIcon={running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          onClick={() => (running ? stop() : start())}
        >
          {running ? '停止' : '开始'}
        </Button>
      </div>

      {/* 拍点指示 */}
      <div className="flex justify-center gap-2">
        {Array.from({ length: beatsPerBar }, (_, i) => (
          <span
            key={i}
            className="w-3.5 h-3.5 rounded-full border transition-colors"
            style={{
              backgroundColor:
                running && currentBeat === i ? (i === 0 ? SEAL[600] : WOOD[600]) : 'transparent',
              borderColor: INK[300],
            }}
          />
        ))}
      </div>

      <div className="text-center">
        <span className="text-4xl font-serif font-black text-ink-900">{bpm}</span>
        <span className="text-sm text-ink-400 ml-1">BPM</span>
      </div>
      <input
        type="range"
        min={40}
        max={208}
        value={bpm}
        onChange={(e) => setBpm(Number(e.target.value))}
        className="w-full accent-seal-600"
      />
      <div className="flex justify-center gap-1.5">
        {[-5, -1, +1, +5].map((d) => (
          <Button
            key={d}
            type="button"
            variant="secondary"
            size="sm"
            className="px-2"
            onClick={() => setBpm((v) => Math.min(208, Math.max(40, v + d)))}
          >
            {d > 0 ? `+${d}` : d}
          </Button>
        ))}
      </div>

      <div className="flex justify-center gap-1.5">
        {TIME_SIG_BEATS.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => setBeatsPerBar(t.beats)}
            className={`px-3 py-1.5 text-sm rounded-lg border font-mono transition-colors ${
              t.beats === beatsPerBar
                ? 'bg-ink-800 text-paper-50 border-ink-800'
                : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-400'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}
