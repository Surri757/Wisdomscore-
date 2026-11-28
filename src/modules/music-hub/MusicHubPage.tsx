import { Suspense, lazy, useEffect, useState } from 'react';
import {
  ArrowLeft,
  AudioLines,
  Bookmark,
  Dumbbell,
  FileMusic,
  Gauge,
  Globe,
  Guitar,
  Image as ImageIcon,
  Library,
  Loader2,
  Music2,
  ScanLine,
  Search,
  type LucideIcon,
} from 'lucide-react';

const ChordLibraryPage = lazy(() => import('./pages/ChordLibraryPage'));
const ReverseChordPage = lazy(() => import('./pages/ReverseChordPage'));
const FingeringScanPage = lazy(() => import('./pages/FingeringScanPage'));
const TrainerPage = lazy(() => import('./pages/TrainerPage'));
const ScoreReaderPage = lazy(() => import('./pages/ScoreReaderPage'));
const AudioToScorePage = lazy(() => import('./pages/AudioToScorePage'));
const TunerPage = lazy(() => import('./pages/TunerPage'));
const ScoreSearchPage = lazy(() => import('./pages/ScoreSearchPage'));
const ScalePage = lazy(() => import('./pages/ScalePage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const ImageToScorePage = lazy(() => import('./pages/ImageToScorePage'));

type TabKey = 'chords' | 'reverse' | 'scan' | 'trainer' | 'scale' | 'score' | 'audio' | 'tuner' | 'search' | 'library' | 'image';

const NAV: { group: string; items: { key: TabKey; label: string; icon: LucideIcon }[] }[] = [
  {
    group: '和弦',
    items: [
      { key: 'chords', label: '和弦词典', icon: Library },
      { key: 'reverse', label: '反查和弦', icon: Search },
      { key: 'scan', label: '指法识别', icon: ScanLine },
    ],
  },
  {
    group: '训练',
    items: [
      { key: 'trainer', label: '指板训练', icon: Dumbbell },
      { key: 'scale', label: '音阶 · 进行', icon: Music2 },
    ],
  },
  {
    group: '乐谱',
    items: [
      { key: 'search', label: '搜谱', icon: Globe },
      { key: 'score', label: '曲谱阅读', icon: FileMusic },
      { key: 'audio', label: '录音出谱', icon: AudioLines },
      { key: 'image', label: '图片转谱', icon: ImageIcon },
      { key: 'library', label: '曲谱收藏', icon: Bookmark },
    ],
  },
  {
    group: '工具',
    items: [{ key: 'tuner', label: '调音 · 节拍', icon: Gauge }],
  },
];

const PAGE_COMPONENTS: Record<TabKey, React.ComponentType> = {
  chords: ChordLibraryPage,
  reverse: ReverseChordPage,
  scan: FingeringScanPage,
  trainer: TrainerPage,
  score: ScoreReaderPage,
  audio: AudioToScorePage,
  tuner: TunerPage,
  search: ScoreSearchPage,
  scale: ScalePage,
  library: LibraryPage,
  image: ImageToScorePage,
};

interface MusicHubPageProps {
  onBack?: () => void;
}

export default function MusicHubPage({ onBack }: MusicHubPageProps) {
  const [tab, setTab] = useState<TabKey>('chords');

  // 子页面间的跳转（如指法识别 → 反查和弦手动微调）
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail in PAGE_COMPONENTS) setTab(detail as TabKey);
    };
    window.addEventListener('music-hub:navigate', handler);
    return () => window.removeEventListener('music-hub:navigate', handler);
  }, []);

  const Page = PAGE_COMPONENTS[tab];

  const navButton = (item: { key: TabKey; label: string; icon: LucideIcon }) => {
    const Icon = item.icon;
    const active = item.key === tab;
    return (
      <button
        key={item.key}
        type="button"
        onClick={() => setTab(item.key)}
        className={`flex items-center gap-2 rounded-lg text-sm transition-colors ${
          active
            ? 'bg-ink-800 text-paper-50'
            : 'text-ink-600 hover:bg-paper-100 hover:text-ink-800'
        } px-3 py-2 whitespace-nowrap`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        {item.label}
      </button>
    );
  };

  return (
    <div className="h-screen flex flex-col bg-paper-100">
      {/* 顶栏 */}
      <header className="shrink-0 bg-paper-50 border-b border-ink-200 px-4 py-3 flex items-center gap-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">返回</span>
          </button>
        )}
        <div className="flex items-center gap-2">
          <div className="border border-ink-800 text-ink-800 p-1 rounded-lg">
            <Guitar className="w-4 h-4" />
          </div>
          <h1 className="font-serif font-bold text-ink-900">弦音阁</h1>
          <span className="text-xs text-ink-400 font-mono hidden sm:inline">乐器指法 · 乐谱解析</span>
        </div>
      </header>

      {/* 移动端导航 */}
      <nav className="md:hidden shrink-0 bg-paper-50 border-b border-ink-200 px-2 py-2 flex gap-1 overflow-x-auto">
        {NAV.flatMap((g) => g.items).map(navButton)}
      </nav>

      <div className="flex-1 flex min-h-0">
        {/* 桌面侧边导航 */}
        <aside className="hidden md:flex w-52 shrink-0 flex-col gap-4 bg-paper-50 border-r border-ink-200 p-3 overflow-y-auto">
          {NAV.map((group) => (
            <div key={group.group}>
              <div className="px-3 pb-1.5 text-[10px] font-mono uppercase tracking-widest text-ink-400">
                {group.group}
              </div>
              <div className="flex flex-col gap-0.5">{group.items.map(navButton)}</div>
            </div>
          ))}
        </aside>

        {/* 内容 */}
        <main className="flex-1 min-w-0 overflow-y-auto">
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center text-ink-400 gap-2">
                <Loader2 className="w-5 h-5 motion-spin" />
                <span className="text-sm">加载中…</span>
              </div>
            }
          >
            <Page />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
