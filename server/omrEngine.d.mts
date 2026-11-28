/**
 * server/omrEngine.mjs 的类型声明（实现为 .mjs；行为由 vitest 覆盖）。
 */

import type { OmrNote, OmrOctaveFix } from '../src/modules/music-hub/services/omrCore.mjs';

export type { OmrNote, OmrOctaveFix };

export declare class OmrError extends Error {
  code: string;
  constructor(code: string, message: string);
}

export interface DolceResolution {
  found: boolean;
  path: string | null;
  source: string | null;
  /** 被跳过的问题安装（残缺副本等，含原因） */
  skipped: SkippedInstall[];
}

export interface SkippedInstall {
  path: string;
  source: string;
  reason: string;
}

export interface DolceCandidate {
  path: string;
  source: string;
}

export interface OmrStatusCheck {
  available: boolean;
  executable: string | null;
  source: string | null;
  version: string | null;
  /** 被跳过的问题安装（残缺副本等） */
  skipped?: SkippedInstall[];
  guidance?: string;
}

export interface OmrScoreShape {
  title: string;
  key: string;
  keyFifths: number;
  beats: number;
  beatType: number;
  bpm: number;
  notes: OmrNote[];
}

export interface OmrRecognizeResult {
  ok: true;
  via: 'musicxml' | '123';
  kind: string;
  engineMs: number;
  executable: string;
  baselineOctave: number;
  octaveFixes: OmrOctaveFix[];
  score: OmrScoreShape;
  jianpu123: string;
}

export declare const OMR_GUIDANCE: string;

export declare function isDolceInstallComplete(exePath: string, env?: Record<string, string | undefined>): boolean;
export declare function listDolceCandidates(options?: {
  env?: Record<string, string | undefined>;
  toolsDir?: string;
  pathLookup?: () => string | null;
  knownDirs?: () => string[];
}): { candidates: DolceCandidate[]; skipped: SkippedInstall[] };
export declare function toolMissingMessage(skipped?: SkippedInstall[]): string;
export declare function resolveDolceExecutable(): DolceResolution;
export declare function checkDolce(options?: { candidates?: DolceCandidate[]; skipped?: SkippedInstall[] }): Promise<OmrStatusCheck>;
export declare function recognizeImageBuffer(
  buf: Buffer,
  options?: {
    mimeType?: string;
    kind?: string;
    timeoutMs?: number;
    /** 测试注入：候选列表与进程执行器 */
    candidates?: DolceCandidate[];
    skipped?: SkippedInstall[];
    runProcess?: (exe: string, args: string[], timeoutMs: number) => Promise<{
      code: number;
      timedOut: boolean;
      stdout: string;
      stderr: string;
      ms: number;
    }>;
  },
): Promise<OmrRecognizeResult>;
export declare function recognizeImageFile(
  filePath: string,
  options?: { kind?: string; timeoutMs?: number },
): Promise<OmrRecognizeResult>;
