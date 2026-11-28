import { useCallback, useMemo, useRef, useState } from 'react';
import { Flame, Play, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import Button from '../../../core/ui/Button';
import { EmptyState } from '../../../core/ui/States';
import Fretboard, { type FretboardMarker } from '../components/Fretboard';
import InstrumentPicker from '../components/InstrumentPicker';
import { feedbackTone, pluck } from '../components/pluckSynth';
import { trainerHint } from '../services/aiCoach';
import { useInstrumentId } from '../services/instrumentPrefs';
import {
  TRAINER_KIND_LABELS,
  checkChoice,
  checkPosition,
  generateAdaptiveQuestion,
  generateQuestion,
  type TrainerKind,
  type TrainerQuestion,
} from '../theory/trainer';
import { defaultTuningOf, tuningsOf } from '../theory/instruments';
import {
  DEFAULT_MAX_FRET,
  fretToMidi,
  positionKey,
  type FretPosition,
  type Tuning,
} from '../theory/notes';
import {
  appendRecord,
  loadRecords,
  summarize,
  type TrainerRecord,
} from '../theory/stats';

type Phase =
  | { name: 'setup' }
  | { name: 'running' }
  | { name: 'finished' };

const KINDS = Object.keys(TRAINER_KIND_LABELS) as TrainerKind[];

export default function TrainerPage() {
  const [kind, setKind] = useState<TrainerKind>('find-note');
  const [totalQuestions, setTotalQuestions] = useState(10);
  const [showNotes, setShowNotes] = useState(false);
  const [instrumentId, setInstrumentId] = useInstrumentId();
  const [tuningId, setTuningId] = useState(() => defaultTuningOf(instrumentId).id);
  const [adaptive, setAdaptive] = useState(true);
  const [phase, setPhase] = useState<Phase>({ name: 'setup' });
  const [question, setQuestion] = useState<TrainerQuestion | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [statsVersion, setStatsVersion] = useState(0);
  const [hintReady, setHintReady] = useState(false);
  const [hintLoading, setHintLoading] = useState(false);
  const [hintText, setHintText] = useState<string | null>(null);

  // 当前调弦预设：tuningId 不属于当前乐器时（如外部切换乐器）回退该乐器默认
  const tuningPreset = useMemo(
    () => tuningsOf(instrumentId).find((p) => p.id === tuningId) ?? defaultTuningOf(instrumentId),
    [instrumentId, tuningId],
  );
  const tuning = tuningPreset.tuning;

  const sessionRef = useRef<TrainerRecord[]>([]);
  const questionStartRef = useRef(0);
  const wrongClicksRef = useRef(0);
  const wrongPositionsRef = useRef<FretPosition[]>([]);
  // 防止连点同一题重复记录
  const answeredRef = useRef(false);

  // statsVersion 驱动历史统计刷新（每轮结束后）
  const cumulative = useMemo(() => {
    void statsVersion;
    return summarize(loadRecords());
  }, [statsVersion]);

  const nextQuestion = useCallback(
    (k: TrainerKind) => {
      const opts = { tuning };
      // 自适应复习：按弱点分组定向出题；无历史时退化为随机
      const q = adaptive ? generateAdaptiveQuestion(loadRecords(), k, opts) : generateQuestion(k, opts);
      setQuestion(q);
      questionStartRef.current = performance.now();
      wrongClicksRef.current = 0;
      wrongPositionsRef.current = [];
      answeredRef.current = false;
      setHintReady(false);
      setHintText(null);
      setHintLoading(false);
      // 题目相关音提示：认音题播放该音（用当前调弦）
      if (q.kind === 'name-note' && q.focus) {
        pluck(fretToMidi(tuning, q.focus), 0, 0.5);
      }
    },
    [tuning, adaptive],
  );

  const start = () => {
    sessionRef.current = [];
    setQuestionIndex(0);
    setPhase({ name: 'running' });
    nextQuestion(kind);
  };

  const finishQuestion = (correct: boolean) => {
    if (!question) return;
    const rec: TrainerRecord = {
      ts: Date.now(),
      kind: question.kind,
      correct,
      timeMs: performance.now() - questionStartRef.current,
      statsKey: question.statsKey,
      wrongClicks: wrongClicksRef.current,
      wrongPositions: wrongPositionsRef.current,
    };
    sessionRef.current.push(rec);
    appendRecord(rec);
    feedbackTone(true);
    if (questionIndex + 1 >= totalQuestions) {
      setStatsVersion((v) => v + 1);
      setPhase({ name: 'finished' });
    } else {
      setQuestionIndex(questionIndex + 1);
      nextQuestion(kind);
    }
  };

  const handleCellClick = (pos: FretPosition) => {
    if (!question || answeredRef.current || question.kind === 'name-note') return;
    if (checkPosition(question, pos)) {
      answeredRef.current = true;
      finishQuestion(true);
    } else {
      wrongClicksRef.current++;
      wrongPositionsRef.current.push(pos);
      feedbackTone(false);
      setWrongFlash(true);
      setTimeout(() => setWrongFlash(false), 300);
      if (wrongClicksRef.current >= 2) setHintReady(true);
    }
  };

  const handleChoice = (choice: string) => {
    if (!question || answeredRef.current) return;
    if (checkChoice(question, choice)) {
      answeredRef.current = true;
      finishQuestion(true);
    } else {
      wrongClicksRef.current++;
      feedbackTone(false);
      setWrongFlash(true);
      setTimeout(() => setWrongFlash(false), 300);
      if (wrongClicksRef.current >= 2) setHintReady(true);
    }
  };

  /** AI 提示：按已错次数给逐步提示（不直接给答案） */
  const askHint = async () => {
    if (!question) return;
    setHintLoading(true);
    try {
      setHintText(await trainerHint(question, wrongClicksRef.current));
    } catch (e) {
      setHintText(`提示获取失败：${e instanceof Error ? e.message : '请检查 AI 设置后重试。'}`);
    } finally {
      setHintLoading(false);
    }
  };

  // 指板标记：认音题高亮题目位置
  const markers = useMemo<FretboardMarker[]>(() => {
    if (!question) return [];
    if (question.kind === 'name-note' && question.focus) {
      return [{ ...question.focus, label: '?', variant: 'seal' }];
    }
    return [];
  }, [question]);

  const session = summarize(sessionRef.current);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-xl font-serif font-bold text-ink-800">指板训练器</h2>
          <p className="text-sm text-ink-500 mt-1">
            五种题型训练指板熟悉度；答错继续作答直到答对才进入下一题，记录会保存在本机。
          </p>
        </div>
        {cumulative.total > 0 && (
          <div className="text-xs font-mono text-ink-500 text-right">
            <div>历史 {cumulative.total} 题 · 首答正确率 {(cumulative.accuracy * 100).toFixed(0)}%</div>
            <div>平均反应 {(cumulative.avgTimeMs / 1000).toFixed(1)}s</div>
          </div>
        )}
      </div>

      {phase.name === 'setup' && (
        <div className="card p-5 space-y-4">
          <div>
            <div className="text-sm text-ink-600 mb-2">题型</div>
            <div className="flex flex-wrap gap-2">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`px-3 py-2 text-sm rounded-lg border transition-colors ${
                    k === kind
                      ? 'bg-ink-800 text-paper-50 border-ink-800'
                      : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-500'
                  }`}
                >
                  {TRAINER_KIND_LABELS[k]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-sm text-ink-600 mb-2">题数</div>
            <div className="flex gap-2">
              {[10, 20, 30].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTotalQuestions(n)}
                  className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                    n === totalQuestions
                      ? 'bg-seal-600 text-paper-50 border-seal-600'
                      : 'bg-paper-50 text-ink-700 border-ink-200 hover:border-ink-400'
                  }`}
                >
                  {n} 题
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-sm text-ink-600 mb-2">乐器 / 调弦</div>
            <InstrumentPicker
              value={instrumentId}
              onChange={setInstrumentId}
              tuningId={tuningPreset.id}
              onTuningChange={setTuningId}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <input
                type="checkbox"
                checked={showNotes}
                onChange={(e) => setShowNotes(e.target.checked)}
                className="accent-seal-600"
              />
              显示音名提示（作弊模式）
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-600">
              <input
                type="checkbox"
                checked={adaptive}
                onChange={(e) => setAdaptive(e.target.checked)}
                className="accent-seal-600"
              />
              自适应复习（优先出历史弱项，答错权重更高）
            </label>
          </div>
          <Button type="button" variant="primary" leftIcon={<Play className="w-4 h-4" />} onClick={start}>
            开始训练
          </Button>
        </div>
      )}

      {phase.name === 'running' && question && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-ink-500">
              第 {questionIndex + 1} / {totalQuestions} 题
            </span>
            <button
              type="button"
              className="text-xs text-ink-400 hover:text-ink-700"
              onClick={() => setPhase({ name: 'setup' })}
            >
              结束本轮
            </button>
          </div>

          <div className={`card p-5 transition-colors ${wrongFlash ? 'border-seal-400 bg-seal-50' : ''}`}>
            <div className="text-lg font-serif font-bold text-ink-900">{question.prompt}</div>
            {question.sub && <div className="text-xs text-ink-400 mt-1">{question.sub}</div>}
            {wrongClicksRef.current > 0 && (
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className="text-xs text-seal-600">已错 {wrongClicksRef.current} 次，继续试！</span>
                {hintReady && !hintText && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    isLoading={hintLoading}
                    leftIcon={<Sparkles className="w-3.5 h-3.5 text-seal-600" />}
                    onClick={() => void askHint()}
                  >
                    AI 提示
                  </Button>
                )}
              </div>
            )}
            {hintText && (
              <div className="mt-2 text-xs text-ink-600 bg-paper-100 border border-ink-100 rounded-lg p-3 space-y-1">
                <ReactMarkdown>{hintText}</ReactMarkdown>
              </div>
            )}
          </div>

          {question.kind === 'name-note' ? (
            <>
              <div className="card p-4 pointer-events-none">
                <Fretboard
                  tuning={tuning}
                  markers={markers}
                  maxFret={DEFAULT_MAX_FRET}
                  showNoteNames={showNotes}
                />
              </div>
              <div className="grid grid-cols-4 gap-2">
                {question.choices!.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="btn-secondary text-base font-mono py-3"
                    onClick={() => handleChoice(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="card p-4">
              <Fretboard
                tuning={tuning}
                markers={markers}
                onCellClick={handleCellClick}
                maxFret={DEFAULT_MAX_FRET}
                showNoteNames={showNotes}
              />
            </div>
          )}
        </div>
      )}

      {phase.name === 'finished' && (
        <div className="space-y-4">
          <div className="card p-5 text-center space-y-2">
            <Trophy className="w-8 h-8 text-wood-600 mx-auto" />
            <div className="text-2xl font-serif font-black text-ink-900">
              首答正确率 {(session.accuracy * 100).toFixed(0)}%
            </div>
            <div className="text-sm text-ink-500">
              {session.correct} / {session.total} 题 · 平均反应 {(session.avgTimeMs / 1000).toFixed(1)}s ·{' '}
              {tuning.name}
            </div>
            <Button
              type="button"
              variant="primary"
              className="mt-2"
              leftIcon={<RotateCcw className="w-4 h-4" />}
              onClick={() => setPhase({ name: 'setup' })}
            >
              再来一轮
            </Button>
          </div>

          <PerKindCard records={sessionRef.current} />
          <SessionHeatmap records={sessionRef.current} tuning={tuning} />
        </div>
      )}
    </div>
  );
}

/** 本轮错误位置热力图 + 弱项列表 */
function SessionHeatmap({ records, tuning }: { records: TrainerRecord[]; tuning: Tuning }) {
  const heat = useMemo(() => {
    const h: Record<string, number> = {};
    for (const r of records) {
      for (const p of r.wrongPositions ?? []) {
        const k = positionKey(p);
        h[k] = (h[k] ?? 0) + 1;
      }
    }
    return h;
  }, [records]);

  const weakKeys = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of records) {
      if (!r.correct) counts[r.statsKey] = (counts[r.statsKey] ?? 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [records]);

  if (Object.keys(heat).length === 0 && weakKeys.length === 0) {
    return (
      <EmptyState
        icon={<Trophy className="w-6 h-6" />}
        title="本轮全部首答正确，没有弱项"
        description="指板掌握得很稳，继续保持。"
        className="px-0 py-6"
      />
    );
  }

  return (
    <div className="card p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-medium text-ink-700">
        <Flame className="w-4 h-4 text-seal-600" /> 本轮弱项
      </div>
      {weakKeys.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {weakKeys.map(([key, count]) => (
            <span key={key} className="badge badge-seal">
              {key} × {count}
            </span>
          ))}
        </div>
      )}
      {Object.keys(heat).length > 0 && (
        <Fretboard heat={heat} tuning={tuning} maxFret={DEFAULT_MAX_FRET} />
      )}
    </div>
  );
}

/** 本轮按题型汇总（正确率 + 平均反应） */
function PerKindCard({ records }: { records: TrainerRecord[] }) {
  const rows = useMemo(() => {
    const s = summarize(records);
    return (Object.keys(s.perKind) as TrainerKind[])
      .map((k) => ({ kind: k, ...s.perKind[k] }))
      .filter((r) => r.total > 0);
  }, [records]);

  if (rows.length <= 1) return null;
  return (
    <div className="card p-4 space-y-2">
      <div className="text-sm font-medium text-ink-700">按题型</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {rows.map((r) => (
          <div key={r.kind} className="flex items-center justify-between text-xs text-ink-600">
            <span>{TRAINER_KIND_LABELS[r.kind]}</span>
            <span className="font-mono text-ink-500">
              {(r.accuracy * 100).toFixed(0)}% · {(r.avgTimeMs / 1000).toFixed(1)}s
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
