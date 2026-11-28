/**
 * AI 客户端门面（保持主站 apiClient 的调用形状，实现换成本项目自有适配层）。
 *
 * music-hub 内部两处使用（import 路径未改）：
 *   - services/fingeringVision.ts → chatWithImages（指法图识别）
 *   - services/aiCoach.ts         → chat（识别讲解 / 训练提示 / 曲目点评）
 *
 * 真正读配置、发请求的逻辑在 src/services/aiProxy.ts；未配置时抛出带指引的
 * 错误，由页面既有兜底路径处理（识别页 → 「去手动点选」→ reversePrefill 预填）。
 */

import { aiChat, aiChatWithImages, type AiChatOptions } from '../../services/aiProxy';

export interface ApiChatOptions extends AiChatOptions {}

export const apiClient = {
  async chat(userPrompt: string, options: ApiChatOptions = {}): Promise<string> {
    return aiChat(userPrompt, options);
  },

  /**
   * 多模态对话：文本 + 图片（dataURL / 可访问的图片 URL）。
   * 服务端把 messages 原样透传给上游，是否生效取决于配置的模型是否支持视觉输入。
   */
  async chatWithImages(
    userPrompt: string,
    imageUrls: string[],
    options: ApiChatOptions = {},
  ): Promise<string> {
    return aiChatWithImages(userPrompt, imageUrls, options);
  },
};
