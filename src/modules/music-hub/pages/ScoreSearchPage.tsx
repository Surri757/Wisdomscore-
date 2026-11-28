import { useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Globe,
  Loader2,
  Play,
  Search,
  TriangleAlert,
} from 'lucide-react';
import ScoreView from '../components/ScoreView';
import Button from '../../../core/ui/Button';
import Input from '../../../core/ui/Input';
import { EmptyState } from '../../../core/ui/States';
import {
  fetchSongsterrNotes,
  searchScores,
  songsterrNotesUrl,
  songsterrSongPage,
  SOURCE_LABELS,
  type ScoreHit,
  type ScoreSource,
  type SongsterrPageInfo,
} from '../services/scoreSearch';
import {
  guessTrackInstrument,
  songsterrToAlphaTex,
  songsterrTuningStringCount,
  songsterrTuningToTuning,
} from '../services/songsterrToTex';
import { addToLibrary } from '../services/library';
import { GUITAR_STANDARD } from '../theory/notes';

const ALL_SOURCES: ScoreSource[] = ['songsterr', 'openopus', 'imslp'];
const DEFAULT_SOURCES: ScoreSource[] = ['songsterr', 'openopus'];

interface PlayingScore {
  title: string;
  artist?: string;
  tex: string;
}

export default function ScoreSearchPage() {
  const [query, setQuery] = useState('');
  const [sources, setSources] = useState<ScoreSource[]>(DEFAULT_SOURCES);
  const [hits, setHits] = useState<ScoreHit[]>([]);
  const [errors, setErrors] = useState<{ source: ScoreSource; message: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);

  // 播放状态
  const [pageInfo, setPageInfo] = useState<SongsterrPageInfo | null>(null);
  const [selectedPart, setSelectedPart] = useState<string | null>(null);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [playing, setPlaying] = useState<PlayingScore | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);

  // IMSLP PDF 预览
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);

  const [savedIds, setSavedIds] = useState<Set<string>>(() => new Set());

  // 仅手动触发搜索（点按钮或回车），不做输入中自动搜索
  const doSearch = async (q: string) => {
    setSearching(true);
    setErrors([]);
    setPlayError(null);
    const result = await searchScores(q, sources);
    setHits(result.hits);
    setErrors(result.errors);
    setSearched(true);
    setSearching(false);
  };

  const toggleSource = (s: ScoreSource) => {
    setSources((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  /** Songsterr：拉曲谱页 → 选轨 → 音符 JSON → alphaTex → 播放 */
  const playSongsterr = async (hit: ScoreHit) => {
    const songId = String((hit.extra as { songId?: number } | undefined)?.songId ?? '');
    if (!songId) return;
    setPlayError(null);
    setPlaying(null);
    setLoadingNotes(true);
    try {
      const page = await songsterrSongPage(songId);
      setPageInfo(page);
      if (page.tracks.length === 1) {
        await loadAndPlay(page, page.tracks[0].partId, hit);
      } else {
        setSelectedPart(null);
        setPlaying(null);
      }
    } catch (e) {
      setPlayError(e instanceof Error ? e.message : '曲谱加载失败');
    } finally {
      setLoadingNotes(false);
    }
  };

  const loadAndPlay = async (page: SongsterrPageInfo, partId: string, hit: ScoreHit) => {
    setLoadingNotes(true);
    setPlayError(null);
    setPlaying(null);
    try {
      const notes = await fetchSongsterrNotes(songsterrNotesUrl(page, partId));
      const track = page.tracks.find((t) => t.partId === partId);
      // 弦数从调弦字段实际解析（贝斯 4 弦等），写死 6 会导致 4 弦调弦被丢弃
      const stringCount = track?.tuning ? songsterrTuningStringCount(track.tuning) : null;
      const tuning = track?.tuning && stringCount ? songsterrTuningToTuning(track.tuning, stringCount) : null;
      const tex = songsterrToAlphaTex(notes as Parameters<typeof songsterrToAlphaTex>[0], {
        title: hit.title,
        artist: hit.artist,
        tuning: tuning ?? GUITAR_STANDARD,
      });
      if (!tex) throw new Error('谱面为空，无法转换');
      setPlaying({ title: hit.title, artist: hit.artist, tex });
    } catch (e) {
      setPlayError(e instanceof Error ? e.message : '音符数据解析失败');
    } finally {
      setLoadingNotes(false);
    }
  };

  /** IMSLP：解析作品页拿 PDF 直链 → 内嵌预览 */
  const previewImslp = async (hit: ScoreHit) => {
    const pageUrl = (hit.extra as { pageUrl?: string } | undefined)?.pageUrl ?? '';
    if (!pageUrl) return;
    setPlayError(null);
    setLoadingPdf(true);
    try {
      const res = await fetch(`/api/music/imslp/pdf?page=${encodeURIComponent(pageUrl)}`);
      if (!res.ok) {
        const data = (await res.json()) as { error?: { message?: string } };
        throw new Error(data?.error?.message || 'PDF 解析失败');
      }
      const data = (await res.json()) as { pdfUrl?: string };
      if (!data.pdfUrl) throw new Error('未找到 PDF 直链');
      setPdfUrl(data.pdfUrl);
      setPlaying(null);
    } catch (e) {
      setPlayError(e instanceof Error ? e.message : 'PDF 解析失败');
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleHitClick = (hit: ScoreHit) => {
    setPlayError(null);
    setPdfUrl(null);
    if (hit.source === 'songsterr') {
      void playSongsterr(hit);
    } else if (hit.source === 'imslp') {
      void previewImslp(hit);
    }
  };

  const handleSave = (hit: ScoreHit) => {
    const tex = playing && playing.title === hit.title ? playing.tex : undefined;
    addToLibrary({
      title: hit.title,
      artist: hit.artist,
      source: hit.source,
      tex,
      pageUrl: (hit.extra as { pageUrl?: string } | undefined)?.pageUrl,
      tags: [SOURCE_LABELS[hit.source]],
    });
    setSavedIds((prev) => new Set(prev).add(hit.id));
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h2 className="text-xl font-serif font-bold text-ink-800">搜谱</h2>
        <p className="text-sm text-ink-500 mt-1">
          聚合搜索 Songsterr / Open Opus / IMSLP。输入关键词后点搜索（或回车）；点击 Songsterr 结果可直接播放 TAB，IMSLP 结果可预览公有领域 PDF。
        </p>
      </div>

      {/* 搜索区 */}
      <div className="card p-4 space-y-3">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <Input
              className="pl-9"
              placeholder="搜索歌曲 / 艺人 / 作曲家，如 smells like teen spirit"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && query.trim()) void doSearch(query.trim());
              }}
            />
          </div>
          <Button
            type="button"
            variant="primary"
            className="shrink-0"
            disabled={!query.trim()}
            isLoading={searching}
            onClick={() => void doSearch(query.trim())}
          >
            搜索
          </Button>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs text-ink-400">数据源：</span>
          {ALL_SOURCES.map((s) => {
            const on = sources.includes(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => toggleSource(s)}
                aria-pressed={on}
                className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                  on
                    ? 'bg-seal-600 text-paper-50 border-seal-600'
                    : 'bg-paper-50 text-ink-500 border-ink-200 hover:border-ink-400'
                }`}
              >
                {SOURCE_LABELS[s]}
              </button>
            );
          })}
        </div>
        {errors.length > 0 && (
          <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              {errors.map((e) => (
                <div key={e.source}>
                  {SOURCE_LABELS[e.source]}：{e.message}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] gap-5 items-start">
        {/* 结果列表 */}
        <div className="card p-4 min-h-32">
          <h3 className="text-sm font-medium text-ink-700 mb-3">
            搜索结果
            {searched && <span className="text-xs text-ink-400 font-normal ml-2">共 {hits.length} 条</span>}
          </h3>
          {searching ? (
            <div className="flex items-center gap-2 text-sm text-ink-400">
              <Loader2 className="w-4 h-4 motion-spin" /> 搜索中…
            </div>
          ) : hits.length === 0 ? (
            searched ? (
              <EmptyState
                icon={<Search className="w-6 h-6" />}
                title="没有搜到匹配的曲谱"
                description="换个关键词，或勾选更多数据源后再试一次。"
                className="px-0 py-8"
              />
            ) : (
              <p className="text-sm text-ink-400">输入关键词开始搜索。</p>
            )
          ) : (
            <ul className="divide-y divide-ink-100">
              {hits.map((hit) => (
                <li key={hit.id} className="py-2.5 flex items-start gap-2">
                  <button
                    type="button"
                    className="flex-1 min-w-0 text-left group px-2 py-1 -my-1 -mx-2 rounded-lg hover:bg-paper-100 transition-colors"
                    onClick={() => handleHitClick(hit)}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="badge badge-ink text-[10px] shrink-0">{SOURCE_LABELS[hit.source]}</span>
                      <span className="text-sm font-medium text-ink-800 truncate group-hover:text-seal-700">
                        {hit.title}
                      </span>
                    </div>
                    <div className="text-xs text-ink-500 truncate mt-0.5">
                      {[hit.artist, hit.subtitle].filter(Boolean).join(' · ') || '—'}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary text-xs shrink-0"
                    title={savedIds.has(hit.id) ? '已收藏' : '收藏'}
                    onClick={() => handleSave(hit)}
                  >
                    {savedIds.has(hit.id) ? (
                      <BookmarkCheck className="w-3.5 h-3.5 text-seal-600" />
                    ) : (
                      <Bookmark className="w-3.5 h-3.5" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 详情/播放区 */}
        <div className="card p-4 space-y-3">
          <h3 className="text-sm font-medium text-ink-700">谱面</h3>

          {loadingNotes && (
            <div className="flex items-center gap-2 text-sm text-ink-400">
              <Loader2 className="w-4 h-4 motion-spin" /> 拉取谱面数据…
            </div>
          )}
          {loadingPdf && (
            <div className="flex items-center gap-2 text-sm text-ink-400">
              <Loader2 className="w-4 h-4 motion-spin" /> 解析 IMSLP 作品页…
            </div>
          )}
          {playError && (
            <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg p-2.5">{playError}</div>
          )}

          {playing && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="text-sm font-medium text-ink-800 truncate">
                  {playing.title}
                  {playing.artist ? ` — ${playing.artist}` : ''}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-ink-400">
                  <Play className="w-3 h-3" /> TAB 可播放
                </div>
              </div>
              <ScoreView tex={playing.tex} height={420} />
            </div>
          )}

          {/* Songsterr 多轨选择 */}
          {pageInfo && pageInfo.tracks.length > 1 && !playing && (
            <div className="space-y-2">
              <div className="text-xs text-ink-500">该曲有 {pageInfo.tracks.length} 个音轨，选择要播放的：</div>
              <div className="flex flex-wrap gap-2">
                {pageInfo.tracks.map((t, i) => (
                  <Button
                    key={t.partId}
                    type="button"
                    variant={selectedPart === t.partId ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => {
                      setSelectedPart(t.partId);
                      const hit = hits.find((h) => h.extra && (h.extra as { songId?: number }).songId === Number(pageInfo.songId));
                      void loadAndPlay(pageInfo, t.partId, hit ?? { id: `songsterr:${pageInfo.songId}`, source: 'songsterr', title: '未知曲目', extra: { songId: pageInfo.songId } });
                    }}
                  >
                    {i + 1}. {t.name || `音轨 ${i + 1}`}
                    {guessTrackInstrument(t) === 'bass' && (
                      <span className="badge badge-ink text-[10px] ml-1">贝斯</span>
                    )}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* IMSLP PDF 预览 */}
          {pdfUrl && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs text-ink-500">PDF 预览（公有领域）</div>
                <a className="text-xs text-seal-700 inline-flex items-center gap-1" href={pdfUrl} target="_blank" rel="noreferrer">
                  <ExternalLink className="w-3 h-3" /> 新窗口打开
                </a>
              </div>
              <iframe src={pdfUrl} title="IMSLP PDF 预览" className="w-full h-[480px] border border-ink-200 rounded-lg bg-white" />
            </div>
          )}

          {/* Hooktheory 和弦序列 */}
          {!playing && !pdfUrl && !loadingNotes && !loadingPdf && (
            <p className="text-sm text-ink-400">
              点击左侧结果查看谱面：
              <span className="block mt-1 text-xs text-ink-500">
                Songsterr → TAB 渲染 + 播放；IMSLP → PDF 预览；Open Opus → 元数据（可在 IMSLP 搜同名作品）。
              </span>
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 text-[11px] text-ink-400">
        <Globe className="w-3 h-3" />
        Songsterr/IMSLP/Open Opus 数据经本站代理转发；个人自用请遵守各站条款。
      </div>
    </div>
  );
}
