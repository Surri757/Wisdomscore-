import { useMemo, useRef, useState } from 'react';
import { ExternalLink, ListMusic, Music, Play, Square } from 'lucide-react';
import Button from '../../../core/ui/Button';
import { EmptyState } from '../../../core/ui/States';
import Fretboard, { type FretboardMarker } from '../components/Fretboard';
import InstrumentPicker from '../components/InstrumentPicker';
import { pluck } from '../components/pluckSynth';
import { useInstrumentId } from '../services/instrumentPrefs';
import { hooktheorySongsByProgression, type HooktheorySong } from '../services/scoreSearch';
import { defaultTuningOf, tuningsOf } from '../theory/instruments';
import {
  SCALES,
  fretToPitchClass,
  noteToMidi,
  positionsOfPitchClass,
  type FretPosition,
} from '../theory/notes';
import {
  PROGRESSION_TEMPLATES,
  progressionChords,
  scheduleProgression,
} from '../theory/progressions';

const ROOT_PCS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const BMPS = [60, 80, 100, 120, 140];

export default function ScalePage() {
  const [root, setRoot] = useState('C');
  const [scaleIdx, setScaleIdx] = useState(0);
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [tuningId, setTuningId] = useState(() => defaultTuningOf(instrumentId).id);
  const [maxFret, setMaxFret] = useState(12);
  const [progIdx, setProgIdx] = useState(1); // 默认 I–V–vi–IV
  const [bpm, setBpm] = useState(80);
  const [playing, setPlaying] = useState(false);
  const [selected, setSelected] = useState<FretPosition | null>(null);
  // Hooktheory「按进行找歌」
  const [songsLoading, setSongsLoading] = useState(false);
  const [songs, setSongs] = useState<HooktheorySong[] | null>(null);
  const [songsError, setSongsError] = useState<string | null>(null);

  const playingRef = useRef(false);
  const stopTimerRef = useRef<number | null>(null);

  // 当前调弦预设：tuningId 不属于当前乐器时（如外部切换乐器）回退该乐器默认
  const tuningPreset = useMemo(
    () => tuningsOf(instrumentId).find((p) => p.id === tuningId) ?? defaultTuningOf(instrumentId),
    [instrumentId, tuningId],
  );
  const tuning = tuningPreset.tuning;
  const scale = SCALES[scaleIdx];

  /** 音阶音在指板上的全部位置 + 级数 */
  const markers = useMemo<FretboardMarker[]>(() => {
    const out: FretboardMarker[] = [];
    // 用 midi 推算：root 的 chroma + interval
    for (let i = 0; i < scale.intervals.length; i++) {
      const semi = scale.intervals[i];
      const rootIdx = ROOT_PCS.indexOf(root);
      const targetPc = ROOT_PCS[(rootIdx + semi) % 12];
      for (const pos of positionsOfPitchClass(tuning, targetPc, maxFret)) {
        out.push({
          ...pos,
          label: String(i + 1),
          variant: i === 0 ? 'wood' : 'seal',
        });
      }
    }
    return out;
  }, [scale, root, tuning, maxFret]);

  /** 点击指板：显示该位置音名与级数；音阶音会发声 */
  const handleCellClick = (pos: FretPosition) => {
    setSelected(pos);
    const pc = fretToPitchClass(tuning, pos);
    const rootChroma = (ROOT_PCS.indexOf(root) + 12) % 12;
    const pcChroma = (ROOT_PCS.indexOf(pc) + 12) % 12;
    const semi = ((pcChroma - rootChroma) % 12 + 12) % 12;
    const degreeIdx = scale.intervals.indexOf(semi);
    if (degreeIdx >= 0) {
      pluck(noteToMidi(tuning.strings[pos.stringIndex]) + pos.fret, 0, 0.8);
    }
  };

  const selectedInfo = useMemo(() => {
    if (!selected) return null;
    const pc = fretToPitchClass(tuning, selected);
    const rootChroma = (ROOT_PCS.indexOf(root) + 12) % 12;
    const pcChroma = (ROOT_PCS.indexOf(pc) + 12) % 12;
    const semi = ((pcChroma - rootChroma) % 12 + 12) % 12;
    const degreeIdx = scale.intervals.indexOf(semi);
    return {
      pc,
      degree: degreeIdx >= 0 ? scale.degrees[degreeIdx] : '（非音阶音）',
      degreeNum: degreeIdx >= 0 ? degreeIdx + 1 : null,
    };
  }, [selected, root, scale, tuning]);

  const progression = useMemo(
    () => progressionChords(root, PROGRESSION_TEMPLATES[progIdx].degrees),
    [root, progIdx],
  );

  const playProgression = () => {
    if (playingRef.current) return;
    playingRef.current = true;
    setPlaying(true);
    const total = scheduleProgression(progression, (m, d, v) => pluck(m, d, v), { bpm });
    stopTimerRef.current = window.setTimeout(() => {
      playingRef.current = false;
      setPlaying(false);
    }, total * 1000 + 200);
  };

  const stopProgression = () => {
    playingRef.current = false;
    setPlaying(false);
    if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
  };

  /** Hooktheory：查使用了当前进行（度数序列）的歌曲 */
  const findSongs = async () => {
    setSongsLoading(true);
    setSongsError(null);
    setSongs(null);
    try {
      const cp = PROGRESSION_TEMPLATES[progIdx].degrees.join(',');
      setSongs(await hooktheorySongsByProgression(cp));
    } catch (e) {
      setSongsError(e instanceof Error ? e.message : '查询失败');
    } finally {
      setSongsLoading(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">音阶 · 和弦进行</h2>
        <p className="text-sm text-ink-500 mt-1">
          在指板上浏览任意调式音阶，点击指板查看音名与级数；下方按调性生成常用和弦进行并试听。
        </p>
      </div>

      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <div className="text-sm text-ink-600 mb-1.5">主音</div>
            <div className="flex flex-wrap gap-1">
              {ROOT_PCS.map((pc) => (
                <button
                  key={pc}
                  type="button"
                  onClick={() => setRoot(pc)}
                  className={`w-9 h-8 text-sm rounded-lg border font-mono transition-colors ${
                    pc === root
                      ? 'bg-ink-800 text-paper-50 border-ink-800'
                      : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-500'
                  }`}
                >
                  {pc}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-sm text-ink-600 mb-1.5">音阶</div>
            <select className="input text-sm" value={scaleIdx} onChange={(e) => setScaleIdx(Number(e.target.value))}>
              {SCALES.map((s, i) => (
                <option key={s.name} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="text-sm text-ink-600 mb-1.5">乐器 / 调弦</div>
            <InstrumentPicker
              value={instrumentId}
              onChange={setInstrumentId}
              tuningId={tuningPreset.id}
              onTuningChange={setTuningId}
            />
          </div>
          <div>
            <div className="text-sm text-ink-600 mb-1.5">显示品位</div>
            <select className="input text-sm" value={maxFret} onChange={(e) => setMaxFret(Number(e.target.value))}>
              <option value={12}>1–12 品</option>
              <option value={15}>1–15 品</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-sm text-ink-700">
            {root} {scale.name} · 共 {scale.intervals.length} 级
            {selectedInfo && (
              <span className="ml-2 text-xs text-seal-700 font-mono">
                选中：{selectedInfo.pc} = {selectedInfo.degree}
                {selectedInfo.degreeNum ? `（第 ${selectedInfo.degreeNum} 级）` : ''}
              </span>
            )}
          </div>
          <div className="text-[11px] text-ink-400 font-mono">深色圆点 = 主音，其余为音阶音</div>
        </div>

        <Fretboard
          tuning={tuning}
          markers={markers}
          onCellClick={handleCellClick}
          maxFret={maxFret}
        />
      </div>

      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Music className="w-4 h-4 text-seal-600" />
          <h3 className="text-sm font-medium text-ink-700">和弦进行（{root} 大调）</h3>
        </div>
        <div className="flex flex-wrap gap-2">
          {PROGRESSION_TEMPLATES.map((p, i) => (
            <button
              key={p.name}
              type="button"
              onClick={() => {
                setProgIdx(i);
                setSongs(null);
                setSongsError(null);
              }}
              className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                i === progIdx
                  ? 'bg-seal-600 text-paper-50 border-seal-600'
                  : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-400'
              }`}
              title={p.description}
            >
              {p.name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {progression.map((c, i) => (
            <span key={`${c.chord}-${i}`} className="badge badge-ink font-mono text-sm">
              {c.chord}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <label className="text-xs text-ink-500 inline-flex items-center gap-1.5">
            速度
            <select className="input text-xs py-1 px-1.5 w-auto" value={bpm} onChange={(e) => setBpm(Number(e.target.value))}>
              {BMPS.map((b) => (
                <option key={b} value={b}>
                  {b} BPM
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={playing ? stopProgression : playProgression}
            leftIcon={playing ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          >
            {playing ? '停止' : '播放进行'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={songsLoading}
            leftIcon={<ListMusic className="w-3.5 h-3.5" />}
            onClick={() => void findSongs()}
            title="用 Hooktheory 数据库找使用了这个进行的歌曲"
          >
            哪些歌用过
          </Button>
          <span className="text-[11px] text-ink-400">每个和弦按低→高琶音，循环弹完一轮</span>
        </div>

        {songsError && (
          <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{songsError}</div>
        )}
        {songs && (
          <div>
            <div className="text-xs text-ink-500 mb-1.5">
              使用 {PROGRESSION_TEMPLATES[progIdx].name} 进行的歌曲（Hooktheory 收录，共 {songs.length} 条）
            </div>
            {songs.length === 0 ? (
              <EmptyState
                title="没有收录使用此进行的歌曲"
                description="换个和弦进行试试，Hooktheory 只收录了部分常见进行。"
                className="px-0 py-6"
              />
            ) : (
              <ul className="divide-y divide-ink-100">
                {songs.map((s, i) => (
                  <li key={`${s.artist}-${s.song}-${i}`} className="py-1.5 flex items-center gap-2 text-sm">
                    <span className="text-ink-800 truncate">
                      {s.artist} — {s.song}
                    </span>
                    {s.section && <span className="badge badge-ink shrink-0">{s.section}</span>}
                    {s.url && (
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto text-seal-700 hover:text-seal-800 shrink-0"
                        title="查看 TheoryTab"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
