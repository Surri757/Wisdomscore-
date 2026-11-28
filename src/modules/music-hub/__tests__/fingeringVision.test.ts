import { describe, expect, it } from 'vitest';
import {
  extractJson,
  makeFingeringSchema,
  makePrompt,
  normalizeFrets,
  parseFingeringJson,
  recognizeFingering,
} from '../services/fingeringVision';

describe('指法图识别结果解析', () => {
  it('从夹带文字的输出中提取 JSON', () => {
    const text = '好的，这是识别结果：{"chordName":"C","frets":[-1,3,2,0,1,0]} 希望对你有帮助';
    expect(extractJson(text)).toBe('{"chordName":"C","frets":[-1,3,2,0,1,0]}');
  });

  it('无 JSON 时返回 null', () => {
    expect(extractJson('无法识别')).toBeNull();
  });

  it('合法输出通过 schema 校验并补默认值', () => {
    const r = parseFingeringJson('{"frets":["x",3,2,0,1,0],"chordName":"C"}');
    expect(r).not.toBeNull();
    expect(r!.baseFret).toBe(1);
    expect(r!.barres).toEqual([]);
    expect(r!.chordName).toBe('C');
  });

  it('frets 长度不为 6 时拒绝', () => {
    expect(parseFingeringJson('{"frets":[3,2,0,1,0]}')).toBeNull();
  });

  it('normalizeFrets 统一闷音表示', () => {
    expect(normalizeFrets([-1, 'X', 'x', 0, 3, 24])).toEqual(['x', 'x', 'x', 0, 3, 24]);
  });
});

describe('recognizeFingering 重试逻辑', () => {
  it('第一次成功则不重试', async () => {
    let calls = 0;
    const r = await recognizeFingering('data:image/jpeg;base64,xx', async () => {
      calls++;
      return '{"frets":[-1,3,2,0,1,0]}';
    });
    expect(calls).toBe(1);
    expect(r.frets).toEqual([-1, 3, 2, 0, 1, 0]);
  });

  it('第一次失败时自动重试', async () => {
    let calls = 0;
    const r = await recognizeFingering('data:image/jpeg;base64,xx', async () => {
      calls++;
      return calls === 1 ? '看不懂' : '{"frets":[3,5,5,4,3,3],"baseFret":3}';
    });
    expect(calls).toBe(2);
    expect(r.baseFret).toBe(3);
  });

  it('两次都失败时抛出友好错误', async () => {
    await expect(
      recognizeFingering('data:image/jpeg;base64,xx', async () => '这不是JSON'),
    ).rejects.toThrow('无法识别');
  });

  it('按 options.stringCount 校验识别结果', async () => {
    const r = await recognizeFingering(
      'data:image/jpeg;base64,xx',
      async () => '{"frets":[0,2,3,2]}',
      { stringCount: 4 },
    );
    expect(r.frets).toEqual([0, 2, 3, 2]);
  });
});

describe('多乐器 schema', () => {
  it('4 弦 schema 接受长度 4、拒绝长度 6', () => {
    const schema = makeFingeringSchema(4);
    expect(schema.safeParse({ frets: [0, 2, 3, 2] }).success).toBe(true);
    expect(schema.safeParse({ frets: [-1, 3, 2, 0, 1, 0] }).success).toBe(false);
  });

  it('parseFingeringJson 可传 4 弦 schema', () => {
    const schema = makeFingeringSchema(4);
    expect(parseFingeringJson('{"frets":[0,2,3,2]}', schema)).not.toBeNull();
    expect(parseFingeringJson('{"frets":[-1,3,2,0,1,0]}', schema)).toBeNull();
  });
});

describe('makePrompt 按乐器生成提示词', () => {
  it('包含对应乐器的弦序说明', () => {
    expect(
      makePrompt({
        instrumentLabel: '吉他',
        stringDesc: '从左到右依次是吉他 6 弦（最低音 E）到 1 弦（最高音 e）',
      }),
    ).toContain('竖线从左到右依次是吉他 6 弦（最低音 E）到 1 弦（最高音 e）');
    expect(
      makePrompt({ instrumentLabel: '贝斯', stringDesc: '从左到右依次是 E、A、D、G 弦' }),
    ).toContain('竖线从左到右依次是 E、A、D、G 弦');
    expect(
      makePrompt({
        instrumentLabel: '尤克里里',
        stringDesc: '从左到右依次是 G、C、E、A 弦（G 为高音复弦）',
      }),
    ).toContain('竖线从左到右依次是 G、C、E、A 弦（G 为高音复弦）');
  });

  it('角色与 frets 长度说明随乐器变化', () => {
    const p = makePrompt({
      instrumentLabel: '贝斯',
      stringDesc: '从左到右依次是 E、A、D、G 弦',
      stringCount: 4,
    });
    expect(p).toContain('你是贝斯和弦指法图识别器');
    expect(p).toContain('长度 4 的数组');
  });
});
