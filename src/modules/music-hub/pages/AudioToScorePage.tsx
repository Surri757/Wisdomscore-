import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CircleDot, Download, Loader2, Mic, Square, Upload } from 'lucide-react';
import Button from '../../../core/ui/Button';
import InstrumentPicker from '../components/InstrumentPicker';
import ScoreView from '../components/ScoreView';
import { useInstrumentId } from '../services/instrumentPrefs';
import { defaultTuningOf, getInstrument, tuningsOf } from '../theory/instruments';
import {
  melodyToAlphaTex,
  quantizeMelody,
  type MelodyNote,
  type RawNote,
} from '../theory/midiToTab';

type Stage =
  | { name: 'idle' }
  | { name: 'busy'; label: string; percent?: number }
  | { name: 'done' }
  | { name: 'error'; message: string };

/** 简谱调号 → 五度圈数（升号正/降号负） */
const KEY_FIFTHS: { label: string; value: number }[] = [
  { label: 'C', value: 0 },
  { label: 'G', value: 1 },
  { label: 'D', value: 2 },
  { label: 'A', value: 3 },
  { label: 'E', value: 4 },
  { label: 'F', value: -1 },
  { label: 'Bb', value: -2 },
  { label: 'Eb', value: -3 },
];

const TIME_SIGS: [number, number][] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [6, 8],
];

/** 重采样到 22050Hz 单声道（basic-pitch 模型输入要求） */
async function resampleTo22050(audio: AudioBuffer): Promise<Float32Array> {
  const targetRate = 22050;
  const length = Math.ceil((audio.duration * targetRate));
  const offline = new OfflineAudioContext(1, length, targetRate);
  const source = offline.createBufferSource();
  const mono = offline.createBuffer(1, audio.length, audio.sampleRate);
  const ch0 = audio.getChannelData(0);
  mono.copyToChannel(ch0, 0);
  source.buffer = mono;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

export default function AudioToScorePage() {
  const [stage, setStage] = useState<Stage>({ name: 'idle' });
  const [recording, setRecording] = useState(false);
  const [bpm, setBpm] = useState(90);
  const [keyFifths, setKeyFifths] = useState(0);
  const [timeSig, setTimeSig] = useState<[number, number]>([4, 4]);
  const [melody, setMelody] = useState<MelodyNote[] | null>(null);
  const [tex, setTex] = useState<string | null>(null);
  const [view, setView] = useState<'jianpu' | 'tab'>('jianpu');
  const [sourceLabel, setSourceLabel] = useState('');
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [tuningId, setTuningId] = useState(() => defaultTuningOf(instrumentId).id);

  // 当前调弦预设：tuningId 不属于当前乐器时（如外部切换乐器）回退该乐器默认
  const tuningPreset = useMemo(
    () => tuningsOf(instrumentId).find((p) => p.id === tuningId) ?? defaultTuningOf(instrumentId),
    [instrumentId, tuningId],
  );
  const instrumentLabel = getInstrument(instrumentId).label;

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const jianpuRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processAudio = useCallback(
    async (blob: Blob, label: string) => {
      setSourceLabel(label);
      setMelody(null);
      setTex(null);
      try {
        setStage({ name: 'busy', label: '解码音频…' });
        const audioCtx = new AudioContext();
        const audio = await audioCtx.decodeAudioData(await blob.arrayBuffer());
        void audioCtx.close().catch(() => undefined);
        const samples = await resampleTo22050(audio);

        setStage({ name: 'busy', label: '加载识别模型（首次约 1MB）…' });
        const bp = await import('@spotify/basic-pitch');
        const basicPitch = new bp.BasicPitch('/basic-pitch/model.json');

        setStage({ name: 'busy', label: '识别音符中…', percent: 0 });
        const frames: number[][] = [];
        const onsets: number[][] = [];
        const contours: number[][] = [];
        await basicPitch.evaluateModel(
          samples,
          (f, o, c) => {
            frames.push(...f);
            onsets.push(...o);
            contours.push(...c);
          },
          (percent) => setStage({ name: 'busy', label: '识别音符中…', percent }),
        );

        const noteEvents = bp.noteFramesToTime(
          bp.addPitchBendsToNoteEvents(
            contours,
            bp.outputToNotesPoly(frames, onsets),
          ),
        );
        const raw: RawNote[] = noteEvents.map((n) => ({
          midi: Math.round(n.pitchMidi),
          startTimeSeconds: n.startTimeSeconds,
          durationSeconds: n.durationSeconds,
        }));
        if (raw.length === 0) {
          setStage({ name: 'error', message: '没有识别到音符。请录更清晰的单声部旋律（哼唱/口哨/单音乐器）。' });
          return;
        }
        const melodyNotes = quantizeMelody(raw, bpm);
        setMelody(melodyNotes);
        setStage({ name: 'done' });
      } catch (e) {
        setStage({
          name: 'error',
          message: e instanceof Error ? e.message : '音频处理失败。',
        });
      }
    },
    [bpm],
  );

  // TAB 文本：旋律 / 记谱参数 / 乐器调弦变化时重新生成（简谱与 MIDI 与乐器无关，不受影响）
  useEffect(() => {
    if (!melody) return;
    setTex(melodyToAlphaTex(melody, { tempo: bpm, timeSig, tuning: tuningPreset.tuning }));
  }, [melody, bpm, timeSig, tuningPreset]);

  // 简谱渲染
  useEffect(() => {
    if (!melody || view !== 'jianpu' || !jianpuRef.current) return;
    let cancelled = false;
    void (async () => {
      const { renderJianpu } = await import('../services/jianpu');
      if (cancelled || !jianpuRef.current) return;
      try {
        await renderJianpu(jianpuRef.current, melody, keyFifths, timeSig);
      } catch (e) {
        setStage({
          name: 'error',
          message: e instanceof Error ? `简谱渲染失败：${e.message}` : '简谱渲染失败。',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [melody, view, keyFifths, timeSig]);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType });
        void processAudio(blob, '麦克风录音');
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (e) {
      setStage({
        name: 'error',
        message: e instanceof Error ? `无法使用麦克风：${e.message}` : '无法使用麦克风。',
      });
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const downloadMidi = async () => {
    if (!melody) return;
    const { Midi } = await import('@tonejs/midi');
    const midi = new Midi();
    midi.header.tempos.push({ ticks: 0, bpm });
    const track = midi.addTrack();
    const secPerBeat = 60 / bpm;
    for (const n of melody) {
      track.addNote({
        midi: n.midi,
        time: n.start * secPerBeat,
        duration: n.length * secPerBeat,
      });
    }
    const blob = new Blob([new Uint8Array(midi.toArray())], { type: 'audio/midi' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'melody.mid';
    a.click();
    URL.revokeObjectURL(url);
  };

  const busy = stage.name === 'busy';

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">录音出谱</h2>
        <p className="text-sm text-ink-500 mt-1">
          哼唱或演奏一段<strong>单声部</strong>旋律，自动识别音符并生成简谱、{instrumentLabel} TAB 与 MIDI 文件。
          模型在浏览器本地运行，音频不会上传。
        </p>
      </div>

      {/* 输入区 */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          {recording ? (
            <Button
              type="button"
              variant="primary"
              leftIcon={<Square className="w-4 h-4" />}
              onClick={stopRecording}
            >
              停止录音
            </Button>
          ) : (
            <Button
              type="button"
              variant="primary"
              leftIcon={<Mic className="w-4 h-4" />}
              onClick={() => void startRecording()}
              disabled={busy}
            >
              开始录音
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            leftIcon={<Upload className="w-4 h-4" />}
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || recording}
          >
            上传音频
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processAudio(f, f.name);
              e.target.value = '';
            }}
          />
          {recording && (
            <span className="text-sm text-seal-600 inline-flex items-center gap-1.5">
              <CircleDot className="w-4 h-4 animate-pulse" /> 录音中…再次点击按钮结束
            </span>
          )}
        </div>

        <div className="flex items-center gap-4 flex-wrap text-sm text-ink-600">
          <label className="inline-flex items-center gap-1.5">
            速度
            <input
              type="number"
              className="input w-20 py-1 px-2 text-sm"
              min={40}
              max={208}
              value={bpm}
              onChange={(e) => setBpm(Math.min(208, Math.max(40, Number(e.target.value) || 90)))}
            />
            BPM
          </label>
          <label className="inline-flex items-center gap-1.5">
            调号
            <select
              className="input py-1 px-2 text-sm w-auto"
              value={keyFifths}
              onChange={(e) => setKeyFifths(Number(e.target.value))}
            >
              {KEY_FIFTHS.map((k) => (
                <option key={k.label} value={k.value}>
                  1 = {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5">
            拍号
            <select
              className="input py-1 px-2 text-sm w-auto"
              value={TIME_SIGS.findIndex((t) => t[0] === timeSig[0] && t[1] === timeSig[1])}
              onChange={(e) => setTimeSig(TIME_SIGS[Number(e.target.value)])}
            >
              {TIME_SIGS.map(([n, d]) => (
                <option key={`${n}/${d}`} value={TIME_SIGS.findIndex((t) => t[0] === n && t[1] === d)}>
                  {n}/{d}
                </option>
              ))}
            </select>
          </label>
          <span className="text-xs text-ink-400">量化到 16 分音符网格；速度/拍号影响记谱</span>
        </div>
      </div>

      {/* 状态 */}
      {busy && (
        <div className="card p-4 flex items-center gap-3">
          <Loader2 className="w-4 h-4 motion-spin text-ink-500" />
          <span className="text-sm text-ink-600">{stage.label}</span>
          {stage.percent !== undefined && (
            <span className="text-xs font-mono text-ink-400">{Math.round(stage.percent * 100)}%</span>
          )}
        </div>
      )}
      {stage.name === 'error' && (
        <div className="card p-3 text-sm text-seal-600 border-seal-300">{stage.message}</div>
      )}

      {/* 结果 */}
      {melody && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-ink-500">
              {sourceLabel} · 识别到 {melody.length} 个音符
            </span>
            <div className="flex gap-1.5 ml-auto">
              <button
                type="button"
                className={`badge cursor-pointer ${view === 'jianpu' ? 'badge-seal' : 'badge-ink'}`}
                onClick={() => setView('jianpu')}
              >
                简谱
              </button>
              <button
                type="button"
                className={`badge cursor-pointer ${view === 'tab' ? 'badge-seal' : 'badge-ink'}`}
                onClick={() => setView('tab')}
              >
                {instrumentLabel} TAB
              </button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={<Download className="w-3.5 h-3.5" />}
                onClick={() => void downloadMidi()}
              >
                下载 MIDI
              </Button>
            </div>
          </div>

          {view === 'jianpu' ? (
            <div className="card p-4 overflow-x-auto">
              <div ref={jianpuRef} />
            </div>
          ) : (
            <div className="space-y-3">
              {/* 乐器 / 调弦只影响 TAB；简谱与 MIDI 与乐器无关 */}
              <InstrumentPicker
                value={instrumentId}
                onChange={setInstrumentId}
                tuningId={tuningPreset.id}
                onTuningChange={setTuningId}
              />
              {tex && <ScoreView tex={tex} height={360} />}
            </div>
          )}

          <p className="text-[11px] text-ink-400">
            自动转谱对单声部效果较好；和弦/多声部会只保留旋律线。时值已按 16 分网格量化，可在 MuseScore 等软件中打开 MIDI 继续编辑。
          </p>
        </div>
      )}
    </div>
  );
}
