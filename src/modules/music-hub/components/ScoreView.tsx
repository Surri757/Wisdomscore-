import { useEffect, useRef, useState } from 'react';
import type * as alphaTab from '@coderline/alphatab';
import { Loader2, Pause, Play, Square } from 'lucide-react';
import Button from '../../../core/ui/Button';

interface ScoreViewProps {
  /** alphaTex 文本（与 fileBytes 二选一） */
  tex?: string | null;
  /** 曲谱文件内容（gp3/4/5/gpx/musicxml） */
  fileBytes?: ArrayBuffer | null;
  /** 选中的音轨索引（多音轨乐谱） */
  activeTrack?: number;
  /** 乐谱载入后回调音轨名列表 */
  onTracks?: (names: string[]) => void;
  /** 载入/解析失败回调 */
  onError?: (message: string) => void;
  /** 视口高度 px */
  height?: number;
  showControls?: boolean;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];

/**
 * alphaTab 封装：渲染 + 播放。
 * 资源走 /alphatab/（public 下，由 scripts/copy-music-assets.mjs 拷贝）；
 * useWorkers:false + ScriptProcessor 输出，避免 worker/worklet 的 URL 解析问题。
 */
export default function ScoreView({
  tex = null,
  fileBytes = null,
  activeTrack = 0,
  onTracks,
  onError,
  height = 480,
  showControls = true,
}: ScoreViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playerReady, setPlayerReady] = useState(false);

  const onTracksRef = useRef(onTracks);
  onTracksRef.current = onTracks;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  // 初始化（一次性）
  useEffect(() => {
    let disposed = false;
    let api: alphaTab.AlphaTabApi | null = null;
    void (async () => {
      try {
        const at = await import('@coderline/alphatab');
        if (disposed || !containerRef.current) return;
        api = new at.AlphaTabApi(containerRef.current, {
          core: {
            useWorkers: false,
            fontDirectory: '/alphatab/font/',
            logLevel: at.LogLevel.Warning,
          },
          display: {
            layoutMode: at.LayoutMode.Page,
          },
          player: {
            enablePlayer: true,
            enableUserInteraction: true,
            // 1.8 的键名是 soundFont（不是旧版的 soundFontSource）
            soundFont: '/alphatab/soundfont/sonivox.sf2',
            // 避免 AudioWorklet 的脚本 URL 解析问题（ScriptProcessor 兼容性最好）
            outputMode: at.PlayerOutputMode.WebAudioScriptProcessor,
            scrollElement: viewportRef.current ?? undefined,
          },
        } as alphaTab.json.SettingsJson);
        apiRef.current = api;
        // 调试钩子：在控制台可直接检查 api 状态
        (window as unknown as Record<string, unknown>).__musicHubAlphaTab = api;

        api.scoreLoaded.on((score) => {
          onTracksRef.current?.(score.tracks.map((t) => t.name));
        });
        api.playerStateChanged.on((s) => setPlaying(s.state === at.synth.PlayerState.Playing));
        api.playerReady.on(() => setPlayerReady(true));
        api.error.on((e) => {
          onErrorRef.current?.(
            e instanceof Error ? e.message : '乐谱载入失败，格式可能不受支持。',
          );
        });
        setReady(true);
      } catch (e) {
        onErrorRef.current?.(
          e instanceof Error ? e.message : 'alphaTab 初始化失败。',
        );
      }
    })();
    return () => {
      disposed = true;
      apiRef.current = null;
      try {
        api?.destroy();
      } catch {
        // ignore
      }
    };
  }, []);

  // 载入内容
  useEffect(() => {
    const api = apiRef.current;
    if (!ready || !api) return;
    try {
      if (tex) {
        api.tex(tex);
      } else if (fileBytes) {
        const ok = api.load(fileBytes);
        if (!ok) onErrorRef.current?.('无法识别的乐谱格式（支持 gp3/gp4/gp5/gp/gpx/musicxml）。');
      }
    } catch (e) {
      onErrorRef.current?.(e instanceof Error ? e.message : '乐谱解析失败。');
    }
  }, [ready, tex, fileBytes]);

  // 音轨切换
  useEffect(() => {
    const api = apiRef.current;
    if (!ready || !api?.score) return;
    const track = api.score.tracks[activeTrack];
    if (track) api.renderTracks([track]);
  }, [ready, activeTrack]);

  return (
    <div className="space-y-2">
      {showControls && (
        <div className="flex items-center gap-2 flex-wrap">
          {!ready && (
            <span className="text-xs text-ink-400 inline-flex items-center gap-1">
              <Loader2 className="w-3.5 h-3.5 motion-spin" /> 初始化播放器…
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!ready || !playerReady}
            onClick={() => apiRef.current?.playPause()}
            leftIcon={playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          >
            {playing ? '暂停' : '播放'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!ready || !playerReady}
            onClick={() => apiRef.current?.stop()}
            leftIcon={<Square className="w-3.5 h-3.5" />}
          >
            停止
          </Button>
          <label className="text-xs text-ink-500 inline-flex items-center gap-1.5 ml-2">
            速度
            <select
              className="input text-xs py-1 px-1.5 w-auto"
              value={speed}
              onChange={(e) => {
                const v = Number(e.target.value);
                setSpeed(v);
                if (apiRef.current) apiRef.current.playbackSpeed = v;
              }}
            >
              {SPEEDS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div
        ref={viewportRef}
        className="border border-ink-200 rounded-lg bg-white overflow-auto"
        style={{ height }}
      >
        <div ref={containerRef} />
      </div>
    </div>
  );
}
