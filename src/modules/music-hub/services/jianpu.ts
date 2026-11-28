import type { MelodyNote } from '../theory/midiToTab';

/**
 * jianpurender 的浏览器打包（esbuild 处理 UMD）只暴露 default 命名空间，
 * 而 Node/vitest 下是命名导出 —— 这里做双形态兼容。
 */
interface JianpuRenderInput {
  notes: { start: number; length: number; pitch: number; intensity: number }[];
  keySignatures: { start: number; key: number }[];
  timeSignatures: { start: number; numerator: number; denominator: number }[];
}

interface JianpuCtor {
  new (
    score: JianpuRenderInput,
    config: { noteHeight?: number },
    div: HTMLDivElement,
  ): unknown;
}

async function loadCtor(): Promise<JianpuCtor> {
  const mod = (await import('jianpurender')) as Record<string, unknown>;
  const ns = (mod.default ?? mod) as Record<string, unknown>;
  const Ctor = ns.JianpuSVGRender as JianpuCtor | undefined;
  if (!Ctor) throw new Error('简谱渲染库加载失败');
  return Ctor;
}

/** 把旋律渲染为简谱 SVG（会清空容器） */
export async function renderJianpu(
  div: HTMLDivElement,
  melody: MelodyNote[],
  keyFifths: number,
  timeSig: [number, number],
): Promise<void> {
  const Ctor = await loadCtor();
  div.innerHTML = '';
  new Ctor(
    {
      notes: melody.map((n) => ({
        start: n.start,
        length: n.length,
        pitch: n.midi,
        intensity: 100,
      })),
      keySignatures: [{ start: 0, key: keyFifths }],
      timeSignatures: [{ start: 0, numerator: timeSig[0], denominator: timeSig[1] }],
    },
    { noteHeight: 24 },
    div,
  );
}
