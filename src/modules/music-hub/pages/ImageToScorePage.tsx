import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, RefreshCw, Trash2, Upload } from 'lucide-react';
import Button from '../../../core/ui/Button';
import {
  downloadBlob,
  exportMidi,
  exportSvgPng,
  fetchOmrStatus,
  omrErrorMessage,
  recognizeImage,
  toJianpu123,
  type OmrKind,
  type OmrNote,
  type OmrResult,
  type OmrStatus,
} from '../services/omr';
import { renderJianpu } from '../services/jianpu';
import { noteTo123Token } from '../services/omrCore.mjs';

type Stage =
  | { name: 'idle' }
  | { name: 'busy'; label: string }
  | { name: 'done' }
  | { name: 'error'; message: string };

/** 可编辑时值（拍）：16 分 ~ 全音符，与既有 midiToTab 管线口径一致 */
const DURATIONS: { label: string; value: number }[] = [
  { label: '16 分', value: 0.25 },
  { label: '8 分', value: 0.5 },
  { label: '4 分', value: 1 },
  { label: '2 分', value: 2 },
  { label: '全音符', value: 4 },
];

const DEGREE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

/** 度数 ±1（7→1 进高八度、1→7 退低八度；保留变音） */
function shiftDegree(note: OmrNote, delta: number): OmrNote {
  let deg = Number(note.degree) + delta;
  let octave = note.octave;
  if (deg > 7) {
    deg = 1;
    octave += 1;
  }
  if (deg < 1) {
    deg = 7;
    octave -= 1;
  }
  const midi = DEGREE_SEMITONES[deg - 1] + note.alter + 12 * (octave + 1);
  return { ...note, degree: String(deg), octave, midi, folded: undefined };
}

/** 八度点切换（±12 半音；用户手工接管后清除自动折叠标记） */
function shiftOctave(note: OmrNote, delta: number): OmrNote {
  const octave = note.octave + delta;
  return { ...note, octave, midi: note.midi + delta * 12, folded: undefined };
}

export default function ImageToScorePage() {
  const [status, setStatus] = useState<OmrStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [stage, setStage] = useState<Stage>({ name: 'idle' });
  const [result, setResult] = useState<OmrResult | null>(null);
  const [notes, setNotes] = useState<OmrNote[]>([]);
  const [bpm, setBpm] = useState(90);
  const [kind, setKind] = useState<OmrKind>('auto');
  const [sourceLabel, setSourceLabel] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const jianpuRef = useRef<HTMLDivElement>(null);

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      setStatus(await fetchOmrStatus());
    } catch (e) {
      setStatus({ available: false, executable: null, source: null, version: null, guidance: '识谱自检失败：' + omrErrorMessage(e) });
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const runRecognize = useCallback(
    async (file: File) => {
      setSourceLabel(file.name);
      setResult(null);
      setNotes([]);
      setStage({ name: 'busy', label: '正在识别简谱（本地引擎，首次约数秒）…' });
      try {
        const r = await recognizeImage(file, { kind });
        setResult(r);
        setNotes(r.score.notes);
        setBpm(r.score.bpm);
        setStage({ name: 'done' });
      } catch (e) {
        setStage({ name: 'error', message: omrErrorMessage(e) });
      }
    },
    [kind],
  );

  // 简谱渲染：音符 / 调号 / 拍号变化时重画
  useEffect(() => {
    if (notes.length === 0 || !jianpuRef.current) return;
    let cancelled = false;
    void (async () => {
      try {
        if (cancelled || !jianpuRef.current) return;
        await renderJianpu(
          jianpuRef.current,
          notes.map((n) => ({ midi: n.midi, start: n.start, length: n.length })),
          result?.score.keyFifths ?? 0,
          [result?.score.beats ?? 4, result?.score.beatType ?? 4],
        );
      } catch (e) {
        if (!cancelled) setStage({ name: 'error', message: '简谱渲染失败：' + (e instanceof Error ? e.message : String(e)) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notes, result]);

  const foldedCount = useMemo(() => notes.filter((n) => n.folded).length, [notes]);

  const patchNote = (index: number, next: OmrNote) => {
    setNotes((prev) => prev.map((n, i) => (i === index ? next : n)));
  };

  const removeNote = (index: number) => {
    setNotes((prev) => prev.filter((_, i) => i !== index));
  };

  const handleExportPng = async () => {
    const svg = jianpuRef.current?.querySelector('svg');
    if (!svg) {
      setStage({ name: 'error', message: '尚未渲染出简谱，无法导出图片。' });
      return;
    }
    setExporting(true);
    try {
      await exportSvgPng(svg as SVGSVGElement, (result?.score.title || '简谱') + '.png');
    } catch (e) {
      setStage({ name: 'error', message: e instanceof Error ? e.message : '导出图片失败。' });
    } finally {
      setExporting(false);
    }
  };

  const handleExportMidi = () => {
    if (!result) return;
    downloadBlob(exportMidi(result, bpm), (result.score.title || '简谱') + '.mid');
  };

  const handleExportTxt = () => {
    if (!result) return;
    const text = toJianpu123(notes, {
      title: result.score.title,
      key: result.score.key,
      beats: result.score.beats,
      beatType: result.score.beatType,
      bpm,
    });
    downloadBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), (result.score.title || '简谱') + '.123');
  };

  const busy = stage.name === 'busy';

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">图片转谱</h2>
        <p className="text-sm text-ink-500 mt-1">
          上传一张<strong>简谱（或五线谱）</strong>照片/截图 → 本地引擎识别 → 得到可编辑的简谱初稿，可导出 MIDI / 简谱图片 / 123 文本。
          识别在本地完成，图片不上传。
        </p>
      </div>

      {/* 工具自检：缺失时给明确指引，不白屏 */}
      {statusLoading && (
        <div className="card p-4 flex items-center gap-3 text-sm text-ink-500">
          <Loader2 className="w-4 h-4 motion-spin" /> 正在自检识谱引擎…
        </div>
      )}
      {!statusLoading && status && !status.available && (
        <div className="card p-4 border-seal-300 space-y-2" data-testid="omr-missing-guidance">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-seal-700">识谱引擎未就绪</h3>
            <Button type="button" variant="ghost" size="sm" leftIcon={<RefreshCw className="w-3.5 h-3.5" />} onClick={() => void refreshStatus()}>
              重新自检
            </Button>
          </div>
          <p className="text-sm text-ink-600 whitespace-pre-wrap leading-relaxed">{status.guidance}</p>
        </div>
      )}
      {!statusLoading && status && status.available && (
        <p className="text-[11px] text-ink-400 font-mono">
          引擎 dolce CLI {status.version} · {status.source} · {status.executable}
        </p>
      )}

      {/* 上传区 */}
      <div
        className={'card p-4 space-y-3 transition-colors ' + (dragOver ? 'border-seal-400 bg-seal-50/40' : '')}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void runRecognize(f);
        }}
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="primary"
            leftIcon={<Upload className="w-4 h-4" />}
            onClick={() => fileInputRef.current?.click()}
            disabled={busy || !status?.available}
          >
            选择图片
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void runRecognize(f);
              e.target.value = '';
            }}
          />
          <label className="inline-flex items-center gap-1.5 text-sm text-ink-600">
            识别路线
            <select
              className="input py-1 px-2 text-sm w-auto"
              value={kind}
              onChange={(e) => setKind(e.target.value as OmrKind)}
              disabled={busy}
            >
              <option value="auto">自动（推荐）</option>
              <option value="jianpu">简谱</option>
              <option value="staff">五线谱</option>
            </select>
          </label>
          <span className="text-xs text-ink-400">也可以把图片文件拖到这张卡片上</span>
        </div>
      </div>

      {/* 状态 */}
      {busy && (
        <div className="card p-4 flex items-center gap-3">
          <Loader2 className="w-4 h-4 motion-spin text-ink-500" />
          <span className="text-sm text-ink-600">{stage.label}</span>
        </div>
      )}
      {stage.name === 'error' && <div className="card p-3 text-sm text-seal-600 border-seal-300 whitespace-pre-wrap">{stage.message}</div>}

      {/* 结果 */}
      {result && notes.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm text-ink-500">
              {sourceLabel || result.score.title} · 识别到 {notes.length} 个音符 · 耗时 {(result.engineMs / 1000).toFixed(2)}s · 路线 {result.via}
            </span>
            <div className="flex gap-1.5 ml-auto flex-wrap">
              <Button type="button" variant="secondary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={handleExportMidi}>
                MIDI
              </Button>
              <Button type="button" variant="secondary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={() => void handleExportPng()} isLoading={exporting}>
                简谱图片
              </Button>
              <Button type="button" variant="secondary" size="sm" leftIcon={<Download className="w-3.5 h-3.5" />} onClick={handleExportTxt}>
                123 文本
              </Button>
            </div>
          </div>

          {/* 八度折叠标注（有修正才出现） */}
          {foldedCount > 0 && (
            <div className="card p-3 border-amber-300 bg-amber-50/50 text-sm text-amber-800 space-y-1" data-testid="octave-fold-banner">
              <div className="font-semibold">已按音级折叠八度：{foldedCount} 处</div>
              <ul className="text-xs text-amber-700 space-y-0.5">
                {result.octaveFixes.map((f, i) => (
                  <li key={i}>
                    第 {f.index + 1} 个音：{f.from} → {f.to}（{f.reason}）
                  </li>
                ))}
              </ul>
            </div>
          )}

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
            <span className="text-xs text-ink-400">识别为初稿：下方列表可直接改音高/八度/时值，改动即时反映到谱面与导出</span>
          </div>

          {/* 简谱渲染 */}
          <div className="card p-4 overflow-x-auto">
            <div ref={jianpuRef} data-testid="jianpu-render" />
          </div>

          {/* 可编辑音符表 */}
          <div className="card p-2 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ink-400 border-b border-ink-100">
                  <th className="px-2 py-1.5 w-10">#</th>
                  <th className="px-2 py-1.5">音级</th>
                  <th className="px-2 py-1.5">音名</th>
                  <th className="px-2 py-1.5">八度点</th>
                  <th className="px-2 py-1.5">时值</th>
                  <th className="px-2 py-1.5 w-10" />
                </tr>
              </thead>
              <tbody>
                {notes.map((n, i) => (
                  <tr key={i} className="border-b border-ink-50 last:border-0">
                    <td className="px-2 py-1 text-ink-400 font-mono text-xs">{i + 1}</td>
                    <td className="px-2 py-1">
                      <span className="inline-flex items-center gap-1">
                        <button type="button" className="badge badge-ink cursor-pointer" onClick={() => patchNote(i, shiftDegree(n, -1))} title="降低一个音级">
                          −
                        </button>
                        <span className="font-mono w-10 text-center">
                          {noteTo123Token(n, result.baselineOctave)}
                          {n.folded && (
                            <span className="text-amber-600 ml-0.5" title={n.folded.rule === 'contour-repair' ? '已按旋律轮廓折叠八度' : '已折叠到基线八度区间'}>
                              ⟳
                            </span>
                          )}
                        </span>
                        <button type="button" className="badge badge-ink cursor-pointer" onClick={() => patchNote(i, shiftDegree(n, 1))} title="升高一个音级">
                          +
                        </button>
                      </span>
                    </td>
                    <td className="px-2 py-1 font-mono text-xs text-ink-500">{midiLabel(n)}</td>
                    <td className="px-2 py-1">
                      <span className="inline-flex items-center gap-1">
                        <button type="button" className="badge badge-ink cursor-pointer" onClick={() => patchNote(i, shiftOctave(n, -1))} title="降低一个八度">
                          ↓
                        </button>
                        <span className="text-xs text-ink-500 w-8 text-center">{n.octave}</span>
                        <button type="button" className="badge badge-ink cursor-pointer" onClick={() => patchNote(i, shiftOctave(n, 1))} title="升高一个八度">
                          ↑
                        </button>
                      </span>
                    </td>
                    <td className="px-2 py-1">
                      <select
                        className="input py-0.5 px-1 text-xs w-auto"
                        value={String(n.length)}
                        onChange={(e) => patchNote(i, { ...n, length: Number(e.target.value) })}
                      >
                        {DURATIONS.map((d) => (
                          <option key={d.value} value={String(d.value)}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-1">
                      <button type="button" className="text-ink-400 hover:text-seal-600" onClick={() => removeNote(i)} title="删除该音">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-ink-400">
            自动识谱对清晰的单声部简谱效果较好；八度点与时值是已知的误差高发处（列表里带 ⟳ 的音为自动折叠结果，可再手工微调）。
            导出 MIDI 后可在 MuseScore 等软件中继续编辑。
          </p>
        </div>
      )}
    </div>
  );
}

/** 音名列展示（midi → 音名） */
function midiLabel(note: OmrNote): string {
  const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  return NAMES[((note.midi % 12) + 12) % 12] + note.octave;
}
