import { z } from 'zod';
import { apiClient } from '../../../core/api/client';

/**
 * 指法图识别契约：frets 索引 0 = 最粗弦（吉他 6 弦低 E），'x'/-1 = 闷音，0 = 空弦。
 * 多乐器：frets/fingers 数组长度 = 弦数，由 makeFingeringSchema(stringCount) 生成。
 */
const FretSchema = z.union([
  z.number().int().min(-1).max(24),
  z.literal('x'),
  z.literal('X'),
]);

/** 按弦数生成识别结果 schema：frets/fingers 长度 = stringCount，其余规则不变 */
export function makeFingeringSchema(stringCount: number) {
  return z.object({
    chordName: z.string().max(32).optional(),
    baseFret: z.number().int().min(1).max(20).catch(1).default(1),
    frets: z.array(FretSchema).length(stringCount),
    fingers: z.array(z.number().int().min(0).max(4)).length(stringCount).catch([]).optional(),
    barres: z.array(z.number().int().min(0).max(24)).catch([]).default([]),
  });
}

type FingeringSchema = ReturnType<typeof makeFingeringSchema>;

export type FingeringResult = z.infer<FingeringSchema>;

export interface MakePromptOptions {
  /** 乐器中文名（如「吉他」「贝斯」），用于角色描述 */
  instrumentLabel: string;
  /** 弦序说明（指法图竖线从左到右对应的弦），如「从左到右依次是 E、A、D、G 弦」 */
  stringDesc: string;
  /** 弦数，决定示例与 frets 长度说明；默认 6（吉他） */
  stringCount?: number;
}

/** 按乐器生成识别提示词；吉他（6 弦）输出与原有固定文案一致 */
export function makePrompt({
  instrumentLabel,
  stringDesc,
  stringCount = 6,
}: MakePromptOptions): string {
  // 吉他示例保持原 C 和弦文案；其他弦数按长度生成格式示例
  const exampleFrets =
    stringCount === 6
      ? [-1, 3, 2, 0, 1, 0]
      : Array.from({ length: stringCount }, (_, i) => (i === 0 ? -1 : i));
  const exampleFingers =
    stringCount === 6
      ? [0, 3, 2, 0, 1, 0]
      : Array.from({ length: stringCount }, (_, i) => (i === 0 ? 0 : i));
  const fretsRule =
    stringCount === 6
      ? '长度 6 的数组，索引 0 是 6 弦（最低音），依次到 1 弦'
      : `长度 ${stringCount} 的数组，索引 0 是最左边的弦，依次到最右边`;
  return `你是${instrumentLabel}和弦指法图识别器。分析图片中的和弦指法图，只输出一个 JSON 对象，不要输出任何其他文字。

指法图约定：竖线${stringDesc}；横线是品丝；圆点表示按弦位置，点内数字是手指编号；图上方 O=空弦、X=闷音；图旁如有 "3fr" 之类标记表示起始品位。

输出格式（严格遵守）：
{"chordName":"C","baseFret":1,"frets":${JSON.stringify(exampleFrets)},"fingers":${JSON.stringify(exampleFingers)},"barres":[]}

字段规则：
- frets：${fretsRule}；值为绝对品位数字，闷音用 -1，空弦用 0。
- fingers：对应手指（0=不按/空弦，1=食指，2=中指，3=无名指，4=小指）；图上没有手指数字时全部填 0。
- barres：横按所在的品位数组，没有则为空数组。
- baseFret：指法图显示的起始品位，通常为 1；有高把位标记时填对应数字。
- chordName：图上标注的和弦名，没有标注则省略该字段。

只输出 JSON，不要 Markdown 代码块，不要解释。`;
}

/** 吉他默认提示词（recognizeFingering 未传 prompt 时使用） */
const GUITAR_PROMPT = makePrompt({
  instrumentLabel: '吉他',
  stringDesc: '从左到右依次是吉他 6 弦（最低音 E）到 1 弦（最高音 e）',
});

const RETRY_SUFFIX = '\n\n上次输出无法解析为合法 JSON，请务必只输出上述格式的 JSON，不要任何其他内容。';

/** 从模型输出中提取第一个 JSON 对象文本 */
export function extractJson(text: string): string | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

/** 解析并校验模型输出；不合法返回 null。schema 默认吉他 6 弦 */
export function parseFingeringJson(
  text: string,
  schema: FingeringSchema = makeFingeringSchema(6),
): FingeringResult | null {
  const raw = extractJson(text);
  if (!raw) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 统一成组件可用的品位数组：'x'/'X'/-1 → 'x' */
export function normalizeFrets(frets: (number | string)[]): (number | 'x')[] {
  return frets.map((f) => (typeof f === 'string' || f < 0 ? 'x' : f));
}

type VisionCaller = (prompt: string, imageDataUrl: string) => Promise<string>;

const defaultCaller: VisionCaller = (prompt, imageDataUrl) =>
  apiClient.chatWithImages(prompt, [imageDataUrl], {
    temperature: 0.1,
    maxTokens: 1200,
    timeoutMs: 90_000,
  });

export interface RecognizeFingeringOptions {
  /** 弦数（决定校验 schema 的 frets/fingers 长度），默认 6（吉他） */
  stringCount?: number;
  /** 识别提示词（按乐器用 makePrompt 生成），默认吉他 6 弦文案 */
  prompt?: string;
}

/**
 * 识别指法图。失败自动以更严格的提示重试一次；仍失败抛出带兜底提示的错误。
 * callLLM 可注入以便测试；options 传弦数/提示词以支持吉他以外的乐器。
 */
export async function recognizeFingering(
  imageDataUrl: string,
  callLLM: VisionCaller = defaultCaller,
  options: RecognizeFingeringOptions = {},
): Promise<FingeringResult> {
  const schema = makeFingeringSchema(options.stringCount ?? 6);
  const prompt = options.prompt ?? GUITAR_PROMPT;
  const first = parseFingeringJson(await callLLM(prompt, imageDataUrl), schema);
  if (first) return first;
  const second = parseFingeringJson(await callLLM(prompt + RETRY_SUFFIX, imageDataUrl), schema);
  if (second) return second;
  throw new Error('无法识别这张指法图。请换一张更清晰的图，或到「反查和弦」手动点选。');
}

/** 图片压缩：等比缩放到最长边 1024，转 JPEG dataURL（控制请求体大小） */
export async function compressImage(file: Blob, maxEdge = 1024, quality = 0.85): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器不支持 Canvas');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}
