/**
 * 弦音阁「图片转谱」浏览器侧服务层。
 *
 * 职责：把「上传图片 → 同源 /api/omr/recognize → 可编辑谱数据」封成前端可用的调用，
 * 并把服务端错误码翻成明确可操作的中文提示（工具缺失/超时/坏输出/并发）。
 * 纯函数（解析/八度折叠/统计/导出）复用 services/omrCore.mjs（与服务端同一份）。
 *
 * 外部引擎：dolce CLI（MIT，本地外部工具）——浏览器从不直连引擎进程，
 * 一律走同源代理（dev 中间件 / 生产 serve 同一实现）。
 */

import type { OmrNote, OmrOctaveFix } from './omrCore.mjs';
import {
  buildMidi,
  degreeOfPc,
  locateErrors,
  multisetStats,
  parseJianpu123,
  parseMusicXmlNotes,
  pitchNameOfMidi,
  toJianpu123,
} from './omrCore.mjs';

export type {
  OmrNote,
  OmrOctaveFix,
  MultisetStats,
  LocateErrorsResult,
  MusicXmlParseResult,
  Jianpu123ParseResult,
  FoldResult,
} from './omrCore.mjs';
export {
  buildMidi,
  degreeOfPc,
  locateErrors,
  multisetStats,
  parseJianpu123,
  parseMusicXmlNotes,
  pitchNameOfMidi,
  toJianpu123,
};

/** 工具自检结果（/api/omr/status） */
export interface OmrStatus {
  available: boolean;
  executable: string | null;
  source: string | null;
  version: string | null;
  /** 不可用时的中文指引（去哪拿、怎么放、怎么自检） */
  guidance?: string;
}

/** 识别结果（/api/omr/recognize） */
export interface OmrScore {
  title: string;
  key: string;
  keyFifths: number;
  beats: number;
  beatType: number;
  bpm: number;
  notes: OmrNote[];
}

export interface OmrResult {
  ok: true;
  /** 识别走的路线：musicxml（主）或 123（兜底） */
  via: 'musicxml' | '123';
  kind: string;
  engineMs: number;
  executable: string;
  baselineOctave: number;
  octaveFixes: OmrOctaveFix[];
  score: OmrScore;
  /** 123 简谱文本（TXT 导出的内容） */
  jianpu123: string;
}

export type OmrKind = 'auto' | 'jianpu' | 'staff';

/** 同源 JSON 请求；非 2xx 时按 { error: { message, code } } 抛错 */
async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as T | { error?: { message?: string; code?: string } } | null;
  if (!res.ok) {
    const err = data as { error?: { message?: string; code?: string } } | null;
    const e = new Error(err?.error?.message || ('识谱请求失败（HTTP ' + res.status + '）'));
    (e as Error & { code?: string }).code = err?.error?.code;
    throw e;
  }
  return data as T;
}

/** 工具自检（页面加载时调用；不可用时返回中文指引） */
export async function fetchOmrStatus(): Promise<OmrStatus> {
  const res = await fetch('/api/omr/status');
  if (!res.ok) throw new Error('识谱自检失败（HTTP ' + res.status + '）');
  return (await res.json()) as OmrStatus;
}

/** File/Blob → base64（不含 data: 前缀） */
function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 上传识别一张图片 → 可编辑谱数据。
 * 失败时抛出带中文可操作文案的 Error（code 见服务端 OMR_*）。
 */
export async function recognizeImage(file: Blob, options: { kind?: OmrKind } = {}): Promise<OmrResult> {
  const imageBase64 = await toBase64(file);
  return postJson<OmrResult>('/api/omr/recognize', {
    imageBase64,
    mimeType: file.type || undefined,
    kind: options.kind ?? 'auto',
  });
}

/**
 * 错误码 → 补充中文提示（服务端 message 已是中文；这里对常见码补「下一步」）。
 * 页面直接展示 omrErrorMessage(err)。
 */
export function omrErrorMessage(err: unknown): string {
  const e = err as (Error & { code?: string }) | null;
  const base = e?.message || '识谱失败，请重试。';
  const code = e?.code;
  if (code === 'OMR_TOOL_MISSING') {
    return base + '\n（按上方指引放置引擎后，刷新页面即可）';
  }
  if (code === 'OMR_TIMEOUT') {
    return base + '\n（识别超时多因图片过大或机器正忙；换一张更小的图通常即可）';
  }
  if (code === 'OMR_BUSY') {
    return base;
  }
  if (code === 'OMR_BAD_OUTPUT') {
    return base + '\n（也可以改用「录音出谱」：哼唱旋律由 basic-pitch 在浏览器本地识别）';
  }
  return base;
}

/** 下载辅助：Blob → 浏览器下载 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 导出 MIDI（标准 SMF，omrCore 自包含实现） */
export function exportMidi(result: OmrResult, bpm: number): Blob {
  const bytes = buildMidi(result.score.notes, { bpm });
  return new Blob([bytes as BlobPart], { type: 'audio/midi' });
}

/** 导出 123 简谱文本 */
export function exportJianpuText(result: OmrResult): Blob {
  return new Blob([result.jianpu123], { type: 'text/plain;charset=utf-8' });
}

/**
 * 导出简谱图片（PNG）：把渲染出的简谱 SVG 序列化后画到 canvas 再导出。
 * 仅在浏览器可用（jsdom 无 canvas 布局）。
 */
export async function exportSvgPng(svg: SVGSVGElement, filename: string, scale = 2): Promise<void> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const source = new XMLSerializer().serializeToString(clone);
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(source);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('简谱图片导出失败：SVG 无法栅格化'));
    img.src = url;
  });
  const w = (svg.viewBox?.baseVal?.width || img.width || 800) * scale;
  const h = (svg.viewBox?.baseVal?.height || img.height || 200) * scale;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('简谱图片导出失败：当前环境不支持 canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) throw new Error('简谱图片导出失败：PNG 编码失败');
  downloadBlob(blob, filename);
}
