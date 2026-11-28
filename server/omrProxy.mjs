/**
 * 弦音阁「图片转谱」同源代理（本项目自有实现）。
 *
 * 路由（前端只打同源 /api/omr/*，从不直连引擎进程）：
 *   GET  /api/omr/status     → 工具自检（存在/版本/来源/缺失指引）
 *   POST /api/omr/recognize  → { imageBase64, mimeType?, kind? } → 可编辑谱数据
 *
 * 行为契约：
 *   错误   统一 { error: { message, code } }，message 为明确中文文案；
 *          code → HTTP：TOOL_MISSING 503 / TIMEOUT 504 / BAD_OUTPUT 422 /
 *          BAD_IMAGE|BAD_REQUEST 400 / BUSY 429 / ENGINE_FAILED 502；
 *   并发   识别是 CPU 重活，进程内单航班（busy 时 429，不排队不白屏）；
 *   挂载   dev：vite.config.mjs 中间件；生产：server/server.mjs（同一实现）。
 */

import { checkDolce, recognizeImageBuffer, OmrError } from './omrEngine.mjs';

/** 单航班：同一时刻只允许一个识别任务 */
let busy = false;

const STATUS_BY_CODE = {
  OMR_TOOL_MISSING: 503,
  OMR_TIMEOUT: 504,
  OMR_BAD_OUTPUT: 422,
  OMR_BAD_IMAGE: 400,
  OMR_BAD_REQUEST: 400,
  OMR_BUSY: 429,
  OMR_ENGINE_FAILED: 502,
};

function jsonError(message, status, code) {
  return Response.json({ error: { message, code } }, { status });
}

function omrErrorResponse(err) {
  if (err instanceof OmrError) {
    return jsonError(err.message, STATUS_BY_CODE[err.code] ?? 502, err.code);
  }
  return jsonError('识谱服务内部错误：' + (err && err.message ? err.message : String(err)), 502, 'OMR_ENGINE_FAILED');
}

export async function handleOmrRequest(request) {
  const url = new URL(request.url, 'http://127.0.0.1');
  const path = url.pathname;

  if (path === '/api/omr/status') {
    try {
      return Response.json(await checkDolce());
    } catch (err) {
      return omrErrorResponse(err);
    }
  }

  if (path === '/api/omr/recognize' && request.method === 'POST') {
    if (busy) {
      return jsonError('正在识别另一张图片，请等当前识别完成后再试。', 429, 'OMR_BUSY');
    }
    busy = true;
    try {
      const body = await request.json().catch(() => null);
      const imageBase64 = body && typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
      if (!imageBase64) {
        return jsonError('请求缺少图片数据（imageBase64）。', 400, 'OMR_BAD_REQUEST');
      }
      let buf;
      try {
        buf = Buffer.from(imageBase64, 'base64');
      } catch {
        return jsonError('图片数据不是合法的 base64。', 400, 'OMR_BAD_REQUEST');
      }
      if (buf.length < 64) {
        return jsonError('图片数据过小，请重新选择一张清晰的简谱/五线谱图片。', 400, 'OMR_BAD_IMAGE');
      }
      const result = await recognizeImageBuffer(buf, {
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
        kind: typeof body.kind === 'string' ? body.kind : undefined,
      });
      return Response.json(result);
    } catch (err) {
      return omrErrorResponse(err);
    } finally {
      busy = false;
    }
  }

  return jsonError('未知的 OMR 接口：' + path, 404, 'OMR_NOT_FOUND');
}
