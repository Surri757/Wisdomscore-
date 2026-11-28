/**
 * AI 代理适配层（本项目自有实现）。
 *
 * 主站里这块是 core/api/client 的多模态 chatWithImages（走主站 /api/ai/chat 代理 +
 * 全局 AI 设置）。独立项目不继承那套设置，改为：
 *
 * - 端点 / 密钥 / 模型全部从环境变量读（Vite：.env 或 .env.local，见 .env.example）：
 *     VITE_AI_BASE_URL    OpenAI 兼容端点 base（如 https://api.openai.com/v1）
 *     VITE_AI_API_KEY     密钥
 *     VITE_AI_MODEL       多模态模型（指法图识别用）
 *     VITE_AI_CHAT_MODEL  纯文本模型（不填复用 VITE_AI_MODEL）
 * - **未配置时不崩**：抛出带可操作指引的错误（见 AI_NOT_CONFIGURED_MESSAGE），
 *   调用方（指法识别页 / AI 讲解）按既有兜底路径处理：识别页展示错误并给出
 *   「去手动点选」入口（services/reversePrefill.ts 的预填机制照常工作）。
 * - 安全提醒：把密钥放前端 env 只适合本地/自用。公网部署请在自己的服务端
 *   加一层转发（VITE_AI_BASE_URL 指向你自己的代理），不要把厂商密钥直接暴露给浏览器。
 */

export interface AiChatOptions {
  /** 系统提示词 */
  system?: string;
  temperature?: number;
  maxTokens?: number;
  /** 请求超时（毫秒），默认 60s；识别类可传 90s */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  /** 多模态模型（chatWithImages 用） */
  model: string;
  /** 纯文本模型（chat 用） */
  chatModel: string;
}

/** 未配置时的统一提示：说清缺什么、能做什么、下一步去哪。 */
export const AI_NOT_CONFIGURED_MESSAGE =
  '未配置 AI 服务：指法图识别不可用。' +
  '请在项目根目录 .env 配置 VITE_AI_BASE_URL / VITE_AI_API_KEY / VITE_AI_MODEL 后重试，' +
  '或前往「反查和弦」手动点选。';

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

interface ChatMessage {
  role: 'system' | 'user';
  content: string | ContentPart[];
}

function envOf(key: string): string {
  // import.meta.env 仅在 Vite/vitest 环境存在；Node 直跑时退回 process.env
  const meta = import.meta as { env?: Record<string, string | undefined> };
  const fromMeta = meta.env?.[key];
  if (typeof fromMeta === 'string' && fromMeta.length > 0) return fromMeta;
  const fromProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[key];
  return typeof fromProcess === 'string' ? fromProcess : '';
}

/** 读取 AI 配置；任何必填项缺失返回 null（调用方按「未配置」处理，不崩）。 */
export function readAiConfig(): AiConfig | null {
  const baseUrl = envOf('VITE_AI_BASE_URL').trim().replace(/\/+$/, '');
  const apiKey = envOf('VITE_AI_API_KEY').trim();
  const model = envOf('VITE_AI_MODEL').trim();
  if (!baseUrl || !apiKey || !model) return null;
  const chatModel = envOf('VITE_AI_CHAT_MODEL').trim() || model;
  return { baseUrl, apiKey, model, chatModel };
}

/** 是否已配置 AI 服务（供 UI 做「不可用」预提示，可选）。 */
export function isAiConfigured(): boolean {
  return readAiConfig() !== null;
}

async function chatCompletion(
  messages: ChatMessage[],
  model: string,
  options: AiChatOptions,
): Promise<string> {
  const config = readAiConfig();
  if (!config) throw new Error(AI_NOT_CONFIGURED_MESSAGE);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  const abort = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', abort, { once: true });
  if (options.signal?.aborted) abort();

  let response: Response;
  try {
    response = await fetch(config.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + config.apiKey,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 4000,
      }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    const suffix = detail ? '：' + detail.slice(0, 200) : '';
    throw new Error('AI 请求失败 (' + response.status + ')' + suffix);
  }
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };
  if (data.error?.message) throw new Error(data.error.message);
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('AI 未返回任何内容。');
  return content;
}

/** 纯文本对话。 */
export async function aiChat(userPrompt: string, options: AiChatOptions = {}): Promise<string> {
  const config = readAiConfig();
  if (!config) throw new Error(AI_NOT_CONFIGURED_MESSAGE);
  const messages: ChatMessage[] = [];
  if (options.system) messages.push({ role: 'system', content: options.system });
  messages.push({ role: 'user', content: userPrompt });
  return chatCompletion(messages, config.chatModel, options);
}

/**
 * 多模态对话：文本 + 图片（dataURL 或可访问的图片 URL）。
 * 是否生效取决于配置的模型是否支持视觉输入（与主站行为一致）。
 */
export async function aiChatWithImages(
  userPrompt: string,
  imageUrls: string[],
  options: AiChatOptions = {},
): Promise<string> {
  const config = readAiConfig();
  if (!config) throw new Error(AI_NOT_CONFIGURED_MESSAGE);
  const content: ContentPart[] = [{ type: 'text', text: userPrompt }];
  for (const url of imageUrls) {
    content.push({ type: 'image_url', image_url: { url } });
  }
  const messages: ChatMessage[] = [];
  if (options.system) messages.push({ role: 'system', content: options.system });
  messages.push({ role: 'user', content });
  return chatCompletion(messages, config.model, options);
}
