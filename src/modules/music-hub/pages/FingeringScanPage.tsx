import { useCallback, useRef, useState } from 'react';
import { Camera, MousePointerClick, RefreshCw, Sparkles, Upload } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import Button from '../../../core/ui/Button';
import { EmptyState, LoadingState } from '../../../core/ui/States';
import ChordDiagram from '../components/ChordDiagram';
import InstrumentPicker from '../components/InstrumentPicker';
import { strum } from '../components/pluckSynth';
import {
  detectChord,
  fretsToMidis,
  prettyChordSymbol,
  type ChordPosition,
} from '../theory/chords';
import { defaultTuningOf, getInstrument, type InstrumentId } from '../theory/instruments';
import { useInstrumentId } from '../services/instrumentPrefs';
import {
  compressImage,
  makePrompt,
  normalizeFrets,
  recognizeFingering,
  type FingeringResult,
} from '../services/fingeringVision';
import { setReversePrefill } from '../services/reversePrefill';
import { explainChordFingering } from '../services/aiCoach';

type ScanState =
  | { phase: 'idle' }
  | { phase: 'busy'; label: string }
  | { phase: 'done'; result: FingeringResult; instrumentId: InstrumentId }
  | { phase: 'error'; message: string };

/** 各乐器指法图的弦序说明（喂给识别提示词：竖线从左到右对应的弦） */
const STRING_DESC: Record<InstrumentId, string> = {
  guitar: '从左到右依次是吉他 6 弦（最低音 E）到 1 弦（最高音 e）',
  bass: '从左到右依次是 E、A、D、G 弦',
  ukulele: '从左到右依次是 G、C、E、A 弦（G 为高音复弦）',
};

/** 识别结果 → ChordDiagram 需要的把位结构（绝对品位 → 相对显示由 baseFret 处理） */
function toChordPosition(result: FingeringResult): ChordPosition {
  const norm = normalizeFrets(result.frets);
  return {
    frets: norm.map((f) => (f === 'x' ? -1 : f)),
    fingers: result.fingers ?? norm.map(() => 0),
    baseFret: result.baseFret,
    barres: result.barres,
  };
}

export default function FingeringScanPage() {
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [image, setImage] = useState<string | null>(null);
  const [state, setState] = useState<ScanState>({ phase: 'idle' });
  const [coachText, setCoachText] = useState<string | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const runRecognition = useCallback(
    async (dataUrl: string) => {
      setState({ phase: 'busy', label: 'AI 正在识别指法图…' });
      setCoachText(null);
      try {
        // 按当前乐器生成 schema/提示词（弦数 = 该乐器默认调弦的弦数）
        const stringCount = defaultTuningOf(instrumentId).tuning.strings.length;
        const result = await recognizeFingering(dataUrl, undefined, {
          stringCount,
          prompt: makePrompt({
            instrumentLabel: getInstrument(instrumentId).label,
            stringDesc: STRING_DESC[instrumentId],
            stringCount,
          }),
        });
        setState({ phase: 'done', result, instrumentId });
      } catch (e) {
        setState({
          phase: 'error',
          message: e instanceof Error ? e.message : '识别失败，请重试。',
        });
      }
    },
    [instrumentId],
  );

  const runCoach = useCallback(
    async (result: FingeringResult, detectedName: string | null, instId: InstrumentId) => {
      setCoachLoading(true);
      setCoachText(null);
      try {
        // 讲解提示词带上识别时的乐器视角（品位串方向、老师角色）
        setCoachText(await explainChordFingering(result, detectedName, instId));
      } catch (e) {
        setCoachText(`AI 讲解失败：${e instanceof Error ? e.message : '请检查 AI 设置后重试。'}`);
      } finally {
        setCoachLoading(false);
      }
    },
    [],
  );

  const handleFile = useCallback(
    async (file: Blob) => {
      setState({ phase: 'busy', label: '压缩图片…' });
      try {
        const dataUrl = await compressImage(file);
        setImage(dataUrl);
        await runRecognition(dataUrl);
      } catch (e) {
        setState({
          phase: 'error',
          message: e instanceof Error ? e.message : '图片处理失败。',
        });
      }
    },
    [runRecognition],
  );

  const goManual = (result: FingeringResult | null, instId: InstrumentId = instrumentId) => {
    if (result) {
      // 带上乐器，反查页按对应弦数预填
      setReversePrefill(normalizeFrets(result.frets), instId);
    }
    window.dispatchEvent(new CustomEvent('music-hub:navigate', { detail: 'reverse' }));
  };

  const done = state.phase === 'done' ? state : null;
  const position = done ? toChordPosition(done.result) : null;
  // 反查和弦用识别时的乐器默认调弦（多乐器必须显式传 tuning）
  const doneTuning = done ? defaultTuningOf(done.instrumentId).tuning : null;
  const detectedNames =
    done && doneTuning
      ? detectChord(normalizeFrets(done.result.frets), doneTuning).map(prettyChordSymbol)
      : [];

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">指法图识别</h2>
        <p className="text-sm text-ink-500 mt-1">
          上传一张和弦指法图，AI 会解析出每根弦的按位，重绘成可交互指法图并反查和弦。
          <span className="text-ink-400">（需要当前 AI 配置的模型支持图片输入）</span>
        </p>
      </div>

      {/* 乐器切换（全局共享，见 services/instrumentPrefs） */}
      <InstrumentPicker value={instrumentId} onChange={setInstrumentId} />

      <div className="grid md:grid-cols-2 gap-4">
        {/* 上传区 */}
        <div className="card p-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
          {image ? (
            <div className="space-y-3">
              <img
                src={image}
                alt="待识别指法图"
                className="w-full max-h-72 object-contain rounded-lg border border-ink-200 bg-paper-100"
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<Upload className="w-3.5 h-3.5" />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  换一张
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  isLoading={state.phase === 'busy'}
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  onClick={() => void runRecognition(image)}
                >
                  重新识别
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="w-full h-56 border-2 border-dashed border-ink-200 rounded-xl flex flex-col items-center justify-center gap-2 text-ink-400 hover:border-ink-400 hover:text-ink-600 transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              <Camera className="w-8 h-8" />
              <span className="text-sm">点击上传指法图</span>
              <span className="text-xs">截图 / 拍照均可，越清晰越准</span>
            </button>
          )}
        </div>

        {/* 结果区 */}
        <div className="card p-4 min-h-56">
          {state.phase === 'idle' && (
            <EmptyState
              icon={<Camera className="w-6 h-6" />}
              title="还没有待识别的指法图"
              description="上传一张指法图后，识别结果会显示在这里。"
              className="h-full px-0 py-8"
            />
          )}

          {state.phase === 'busy' && <LoadingState label={state.label} className="h-full" />}

          {state.phase === 'error' && (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-seal-600">{state.message}</p>
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<MousePointerClick className="w-3.5 h-3.5" />}
                onClick={() => goManual(null)}
              >
                去手动点选
              </Button>
            </div>
          )}

          {done && position && (
            <div className="flex gap-4 items-start">
              <div className="shrink-0">
                <ChordDiagram position={position} title={done.result.chordName} width={130} />
              </div>
              <div className="space-y-2 min-w-0">
                {done.result.chordName && (
                  <div className="text-sm">
                    <span className="text-ink-500">图上标注：</span>
                    <span className="font-serif font-bold text-ink-800">{done.result.chordName}</span>
                  </div>
                )}
                <div className="text-sm">
                  <span className="text-ink-500">按位推算：</span>
                  {detectedNames.length > 0 ? (
                    <span className="font-serif font-bold text-seal-600">{detectedNames[0]}</span>
                  ) : (
                    <span className="text-ink-400">未匹配</span>
                  )}
                  {detectedNames.length > 1 && (
                    <span className="text-xs text-ink-400 ml-2">
                      也可能：{detectedNames.slice(1, 4).join(' / ')}
                    </span>
                  )}
                </div>
                {done.result.chordName && detectedNames.length > 0 && (
                  <div className="text-xs">
                    {detectedNames.includes(done.result.chordName) ? (
                      <span className="badge badge-wood">标注与按位一致</span>
                    ) : (
                      <span className="badge badge-seal">标注与按位不一致，请核对</span>
                    )}
                  </div>
                )}
                <div className="text-xs font-mono text-ink-500">
                  品位（{done.result.frets.length}→1 弦）：{normalizeFrets(done.result.frets).join(' ')}
                  {done.result.baseFret > 1 && <span className="ml-2">（{done.result.baseFret} 品起）</span>}
                </div>
                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      strum(fretsToMidis(normalizeFrets(done.result.frets), doneTuning ?? undefined))
                    }
                  >
                    试听
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => goManual(done.result, done.instrumentId)}
                  >
                    在指板上微调
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={coachLoading}
                    leftIcon={<Sparkles className="w-3.5 h-3.5 text-seal-600" />}
                    onClick={() => void runCoach(done.result, detectedNames[0] ?? null, done.instrumentId)}
                  >
                    AI 讲解
                  </Button>
                </div>
                {coachText && (
                  <div className="text-xs text-ink-600 bg-paper-100 border border-ink-100 rounded-lg p-3 space-y-1.5 prose-sm">
                    <ReactMarkdown>{coachText}</ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
