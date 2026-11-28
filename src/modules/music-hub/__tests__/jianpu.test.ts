import { describe, expect, it } from 'vitest';

// jsdom 没有 SVG 布局 API，jianpurender 用 getBBox 量文本宽度，补个桩
const svgProto = SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect };
if (!svgProto.getBBox) {
  svgProto.getBBox = () =>
    ({ x: 0, y: 0, width: 10, height: 10 }) as DOMRect;
}

/**
 * jianpurender 冒烟：确认渲染服务能把旋律变成 SVG。
 * （AudioToScorePage 经 services/jianpu.ts 调用，做 UMD/CJS 双形态兼容）
 */
describe('jianpurender 简谱渲染', () => {
  it('渲染 C 大调音阶不抛错且产出 SVG', async () => {
    const { renderJianpu } = await import('../services/jianpu');
    const div = document.createElement('div');
    document.body.appendChild(div);
    await renderJianpu(
      div,
      [60, 62, 64, 65, 67, 69, 71, 72].map((pitch, i) => ({
        start: i,
        length: 1,
        midi: pitch,
      })),
      0,
      [4, 4],
    );
    expect(div.querySelector('svg')).not.toBeNull();
    div.remove();
  });
});
