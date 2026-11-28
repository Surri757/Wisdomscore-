import { useMemo, useState } from 'react';
import { Play, Search } from 'lucide-react';
import Button from '../../../core/ui/Button';
import Input from '../../../core/ui/Input';
import { EmptyState } from '../../../core/ui/States';
import ChordDiagram from '../components/ChordDiagram';
import InstrumentPicker from '../components/InstrumentPicker';
import { strum } from '../components/pluckSynth';
import { useInstrumentId } from '../services/instrumentPrefs';
import {
  defaultTuningOf,
  getInstrument,
  type InstrumentId,
} from '../theory/instruments';
import {
  chordSymbol,
  fretsToMidis,
  getPositions,
  listChordRoots,
  listSuffixes,
  searchChords,
  type ChordPosition,
} from '../theory/chords';

/** 常用后缀优先展示 */
const COMMON_SUFFIXES = ['major', 'minor', '7', 'maj7', 'm7', 'sus2', 'sus4', 'add9', 'm9', '9'];

export default function ChordLibraryPage() {
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [query, setQuery] = useState('');
  const [root, setRoot] = useState('C');
  const [suffix, setSuffix] = useState('major');

  const instrument = getInstrument(instrumentId);
  const roots = useMemo(() => listChordRoots(instrumentId), [instrumentId]);
  const suffixes = useMemo(() => listSuffixes(root, instrumentId), [root, instrumentId]);
  const suggestions = useMemo(() => searchChords(query, 12, instrumentId), [query, instrumentId]);
  const positions = useMemo(
    () => getPositions(root, suffix, instrumentId),
    [root, suffix, instrumentId],
  );

  /** 切换乐器：根音/后缀在新乐器曲库中不存在时回退（root → 第一个，suffix → major） */
  const changeInstrument = (id: InstrumentId) => {
    setInstrumentId(id);
    const nextRoots = listChordRoots(id);
    const nextRoot = nextRoots.includes(root) ? root : nextRoots[0];
    setRoot(nextRoot);
    if (!listSuffixes(nextRoot, id).includes(suffix)) setSuffix('major');
  };

  const pick = (r: string, s: string) => {
    setRoot(r);
    setSuffix(s);
    setQuery('');
  };

  const playPosition = (pos: ChordPosition) => {
    strum(fretsToMidis(pos.frets, defaultTuningOf(instrumentId).tuning));
  };

  const orderedSuffixes = useMemo(() => {
    const common = COMMON_SUFFIXES.filter((s) => suffixes.includes(s));
    const rest = suffixes.filter((s) => !COMMON_SUFFIXES.includes(s));
    return [...common, ...rest];
  }, [suffixes]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-ink-800">和弦词典</h2>
          <p className="text-sm text-ink-500 mt-1">
            搜索或点选和弦，查看{instrument.label}全部把位指法，点击喇叭试听。
          </p>
        </div>
        <InstrumentPicker value={instrumentId} onChange={changeInstrument} />
      </div>

      {/* 搜索 */}
      <div className="relative">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-400" />
          <Input
            className="pl-9"
            placeholder="输入和弦名搜索，如 C、Am、G7、C#maj7……"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {query && suggestions.length > 0 && (
          <div className="absolute z-20 mt-1 w-full card p-2 flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <button
                key={s.symbol}
                type="button"
                className="badge badge-ink hover:bg-ink-700 hover:text-paper-50 cursor-pointer transition-colors"
                onClick={() => pick(s.root, s.suffix)}
              >
                {s.symbol}
              </button>
            ))}
          </div>
        )}
        {query && suggestions.length === 0 && (
          <div className="absolute z-20 mt-1 w-full card p-3 text-sm text-ink-500">
            没有匹配「{query}」的和弦
          </div>
        )}
      </div>

      {/* 根音 */}
      <div className="flex flex-wrap gap-1.5">
        {roots.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => pick(r, listSuffixes(r, instrumentId).includes(suffix) ? suffix : 'major')}
            className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
              r === root
                ? 'bg-ink-800 text-paper-50 border-ink-800'
                : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-500'
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      {/* 后缀 */}
      <div className="flex flex-wrap gap-1.5">
        {orderedSuffixes.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSuffix(s)}
            className={`px-2.5 py-1 text-xs rounded-md border font-mono transition-colors ${
              s === suffix
                ? 'bg-seal-600 text-paper-50 border-seal-600'
                : 'bg-paper-50 text-ink-600 border-ink-200 hover:border-ink-400'
            }`}
          >
            {chordSymbol(root, s).slice(root.length) || 'maj'}
          </button>
        ))}
      </div>

      {/* 把位列表 */}
      <div>
        <div className="flex items-baseline gap-3 mb-3">
          <h3 className="text-2xl font-serif font-black text-ink-900">{chordSymbol(root, suffix)}</h3>
          <span className="text-sm text-ink-500">共 {positions.length} 个把位</span>
        </div>
        {positions.length === 0 ? (
          <EmptyState
            title={`「${chordSymbol(root, suffix)}」在${instrument.label}曲库暂无把位数据`}
            description="换一个根音或后缀试试，例如 C、Am、G7。"
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {positions.map((pos, i) => (
              <div key={i} className="card card-hover p-3 flex flex-col items-center gap-1">
                <ChordDiagram position={pos} width={110} />
                <div className="flex items-center justify-between w-full mt-1">
                  <span className="text-[11px] font-mono text-ink-400">
                    {pos.baseFret > 1 ? `${pos.baseFret} 品把位` : '开放把位'}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => playPosition(pos)}
                    title="试听"
                    aria-label={`试听第 ${i + 1} 把位`}
                    leftIcon={<Play className="w-4 h-4" />}
                    className="p-1.5 text-ink-500 hover:text-seal-600 hover:bg-seal-50"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
