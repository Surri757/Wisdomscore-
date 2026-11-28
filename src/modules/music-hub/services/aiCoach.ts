import { apiClient } from '../../../core/api/client';
import type { FingeringResult } from './fingeringVision';
import type { TrainerQuestion } from '../theory/trainer';
import { getInstrument, type InstrumentId } from '../theory/instruments';

/**
 * AI 教学助手：识别结果讲解、训练器提示、曲目点评。
 * 复用主站 /api/ai/chat（apiClient.chat），模型由用户在全局 AI 设置里配置。
 */

/** 指法图识别结果 → 谱面描述（6→1 弦品位串） */
function fretsDescription(frets: (number | 'x')[]): string {
  return frets.map((f) => (f === 'x' ? 'x' : String(f))).join(' ');
}

/** 识别出的和弦 → AI 讲解（手型要点/替代按法/常见歌曲）。 */
export async function explainChordFingering(
  result: FingeringResult,
  detectedName: string | null,
  instrumentId: InstrumentId = 'guitar',
): Promise<string> {
  const instrument = getInstrument(instrumentId);
  const stringCount = result.frets.length;
  const frets = fretsDescription(
    result.frets.map((f) => (typeof f === 'string' || f < 0 ? 'x' : f)),
  );
  const name = result.chordName || detectedName || '未知和弦';
  const prompt = [
    `用户识别出一张${instrument.label}和弦指法图：`,
    `- 图上标注和弦名：${result.chordName || '无'}`,
    `- 按位推算：${detectedName || '未匹配'}`,
    `- 品位（${stringCount}→1 弦）：${frets}${result.baseFret > 1 ? `（起始 ${result.baseFret} 品）` : ''}`,
    `- 横按品位：${result.barres.length > 0 ? result.barres.join(', ') : '无'}`,
    ``,
    `请用中文讲解这个${instrument.label}「${name}」和弦：`,
    `1. 左手手型要点（哪些手指按哪些弦、有没有横按、手腕/手指姿势建议）`,
    `2. 是否还有更简单的替代按法（如开放和弦），给出替代的品位串`,
    `3. 这个和弦在流行/摇滚歌曲里常见的使用场景（举 1-2 首著名歌曲）`,
    `4. 如果标注与推算不一致，指出可能的识别问题`,
    `控制在 300 字以内，用简洁的分点，不要用 Markdown 表格。`,
  ].join('\n');
  return apiClient.chat(prompt, {
    system: `你是一位耐心的${instrument.label}老师，讲解要具体、可操作，避免空泛术语。`,
    temperature: 0.6,
    maxTokens: 900,
  });
}

/** 训练器题目提示：答错多次后按已错次数给逐步提示（不直接给答案）。 */
export async function trainerHint(question: TrainerQuestion, attempts: number): Promise<string> {
  const hintLevel = Math.min(3, attempts);
  const prompt = [
    `题目：${question.prompt}`,
    question.sub ? `辅助说明：${question.sub}` : '',
    `已答错 ${attempts} 次。请给第 ${hintLevel} 级提示：`,
    hintLevel === 1
      ? '给一个方向性提示（比如提示区段/范围），不要透露答案。'
      : hintLevel === 2
        ? '再具体一点（比如缩小到某几根弦或某个品位范围），仍不要透露答案。'
        : '给出接近答案的提示（比如指出目标音与某个参考音的关系），但不要把答案直接说出来。',
    '用中文回答，2 句话以内。',
  ].filter(Boolean).join('\n');
  return apiClient.chat(prompt, {
    system: '你是指板训练器的陪练老师，提示要循序渐进，禁止直接给出完整答案。',
    temperature: 0.5,
    maxTokens: 300,
  });
}

/** 曲目点评（搜谱页可选）：调性/结构/难点。 */
export async function explainSong(title: string, artist?: string): Promise<string> {
  const prompt = `请点评这首吉他曲《${title}》${artist ? `（${artist}）` : ''}：`
    + '常见调性/调弦、和弦进行特点、节奏型、对吉他手的难点与练习建议。'
    + '控制在 200 字以内，用简洁分点，不确定的信息请说明是推测。';
  return apiClient.chat(prompt, {
    system: '你是懂乐理的吉他手，点评要具体（可提调性/和弦级数/技巧），不吹捧。',
    temperature: 0.5,
    maxTokens: 600,
  });
}
