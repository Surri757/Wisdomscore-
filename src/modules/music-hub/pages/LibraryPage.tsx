import { useMemo, useState } from 'react';
import { Bookmark, Play, Square, Trash2, TriangleAlert } from 'lucide-react';
import Button from '../../../core/ui/Button';
import Input from '../../../core/ui/Input';
import { EmptyState } from '../../../core/ui/States';
import ScoreView from '../components/ScoreView';
import {
  clearLibrary,
  loadLibrary,
  removeFromLibrary,
  searchLibrary,
  type LibraryItem,
} from '../services/library';
import { SOURCE_LABELS } from '../services/scoreSearch';

function sourceLabel(source: LibraryItem['source']): string {
  if (source === 'file') return '本地上传';
  if (source === 'tex') return 'alphaTex';
  return SOURCE_LABELS[source];
}

export default function LibraryPage() {
  const [items, setItems] = useState<LibraryItem[]>(() => loadLibrary());
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<{ tex: string; title: string; artist?: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => searchLibrary(query, items), [query, items]);

  const handleRemove = (id: string) => {
    removeFromLibrary(id);
    setItems(loadLibrary());
    if (playing && items.find((x) => x.id === id)?.tex === playing.tex) setPlaying(null);
  };

  const handleClear = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    clearLibrary();
    setItems([]);
    setPlaying(null);
    setConfirmClear(false);
  };

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl font-serif font-bold text-ink-800">曲谱收藏</h2>
          <p className="text-sm text-ink-500 mt-1">
            搜谱/阅读时收藏的曲谱保存在本机浏览器，最多 200 条。含谱面数据的可直接播放。
          </p>
        </div>
        {items.length > 0 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<TriangleAlert className="w-3.5 h-3.5" />}
            className={confirmClear ? 'text-red-600 border-red-300' : ''}
            onClick={handleClear}
          >
            {confirmClear ? '确认清空全部？' : '清空收藏'}
          </Button>
        )}
      </div>

      <div className="card p-4">
        <Input
          placeholder="按标题 / 艺人 / 标签筛选…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="w-6 h-6" />}
          title="还没有收藏的曲谱"
          description="去「搜谱」页搜索歌曲，点结果右侧的书签按钮收藏。含谱面数据的收藏可以直接播放。"
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="没有匹配的收藏"
          description={`「${query}」没有匹配到任何收藏，试试换个关键词。`}
          action={
            <Button type="button" variant="secondary" size="sm" onClick={() => setQuery('')}>
              清除筛选
            </Button>
          }
        />
      ) : (
        <ul className="divide-y divide-ink-100 card">
          {filtered.map((item) => (
            <li key={item.id} className="p-3.5 flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="badge badge-ink text-[10px] shrink-0">{sourceLabel(item.source)}</span>
                  <span className="text-sm font-medium text-ink-800 truncate">{item.title}</span>
                </div>
                <div className="text-xs text-ink-500 truncate mt-0.5">
                  {[item.artist, item.tags.join(' · '), new Date(item.savedAt).toLocaleString()].filter(Boolean).join(' · ')}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {item.tex && (
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() => setPlaying({ tex: item.tex!, title: item.title, artist: item.artist })}
                    title={playing?.title === item.title ? '当前播放中' : '播放'}
                  >
                    {playing?.title === item.title ? (
                      <Square className="w-3.5 h-3.5" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                {item.pageUrl && (
                  <a
                    className="btn-secondary text-xs"
                    href={item.pageUrl}
                    target="_blank"
                    rel="noreferrer"
                    title="打开原页面"
                  >
                    原页
                  </a>
                )}
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => handleRemove(item.id)}
                  title="删除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {playing && (
        <div className="card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-ink-800 truncate">
              {playing.title}
              {playing.artist ? ` — ${playing.artist}` : ''}
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => setPlaying(null)}>
              关闭
            </Button>
          </div>
          <ScoreView tex={playing.tex} height={400} />
        </div>
      )}
    </div>
  );
}
