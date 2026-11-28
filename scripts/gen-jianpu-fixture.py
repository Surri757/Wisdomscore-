# -*- coding: utf-8 -*-
"""弦音阁「图片转谱」自造验收素材生成器（素材全部自造，不含任何他人作品）。

从选型线的 gen2.py 摘出简谱部分：同一段自造 C 大调 8 小节旋律（36 个音事件，
含一组八分音符与高音区跳进），用系统字体绘制成清晰简谱 PNG，并写出真值文件
（digit[+|-]\t拍数，'+' = 高八度点，'-' = 低八度点）。

用法：
    python gen-jianpu-fixture.py [输出目录]
输出：
    jianpu_fixture.png   自造简谱图（清晰版）
    jianpu_fixture.truth.txt   36 音真值（音级 + 八度点 + 时值）

依赖：Pillow（PIL）。许可：本脚本与产物均为本项目自造内容。
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

# 自造旋律（半音, 八度偏移, 拍数）——与选型实测同一段，保证口径可比
MEL = [
    (0, 0, 1), (2, 0, 1), (4, 0, 1), (5, 0, 1),
    (7, 0, 1), (9, 0, 1), (11, 0, 1), (0, 1, 1),
    (0, 1, 1), (11, 0, 1), (9, 0, 1), (7, 0, 1),
    (5, 1, 1), (4, 1, 1), (2, 1, 1), (0, 1, 1),
    (7, 0, 1), (5, 0, 1), (4, 0, 1), (2, 0, 1),
    (0, 0, 1), (2, 0, 1), (4, 0, 1), (5, 0, 1),
    (7, 0, 0.5), (7, 0, 0.5), (9, 0, 0.5), (9, 0, 0.5), (11, 0, 0.5), (11, 0, 0.5), (0, 1, 0.5), (0, 1, 0.5),
    (11, 0, 1), (9, 0, 1), (7, 0, 1), (0, 1, 1),
]
DIGIT = {0: '1', 2: '2', 4: '3', 5: '4', 7: '5', 9: '6', 11: '7'}
TITLE = '识谱测试曲（自造素材）'


def font(path, size):
    return ImageFont.truetype(path, size)


def make_jianpu(arial, yahei):
    note_w, eighth_w = 80, 44
    width = int(110 + sum(note_w if b == 1 else eighth_w for _, _, b in MEL) + 160)
    height = 470
    img = Image.new('RGB', (width, height), 'white')
    d = ImageDraw.Draw(img)
    f_title = font(yahei, 32)
    f_meta = font(arial, 26)
    f_note = font(arial, 62)
    d.text((60, 30), TITLE, font=f_title, fill='black')
    d.text((60, 88), '1=C    4/4', font=f_meta, fill='black')
    y = 300
    x = 110.0
    for i, (step, octv, beats) in enumerate(MEL):
        d.text((x, y), DIGIT[step], font=f_note, fill='black', anchor='ma')
        if octv > 0:
            d.ellipse([x - 8, y - 88, x + 8, y - 72], fill='black')   # 高八度点
        elif octv < 0:
            d.ellipse([x - 8, y + 34, x + 8, y + 50], fill='black')   # 低八度点
        if beats == 0.5:
            d.rectangle([x - 26, y + 16, x + 26, y + 21], fill='black')  # 减时线
        x += note_w if beats == 1 else eighth_w
        if (i + 1) % 4 == 0:
            d.rectangle([x - 10, y - 96, x - 6, y + 66], fill='black')   # 小节线
    d.rectangle([x - 10, y - 96, x - 6, y + 66], fill='black')
    d.rectangle([x + 8, y - 112, x + 12, y + 66], fill='black')          # 终止线
    return img


def main():
    out_dir = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests', 'fixtures', 'omr')
    out_dir = os.path.abspath(out_dir)
    os.makedirs(out_dir, exist_ok=True)

    arial = 'C:/Windows/Fonts/arial.ttf'
    yahei = 'C:/Windows/Fonts/msyh.ttc'
    for f in (arial, yahei):
        if not os.path.exists(f):
            sys.stderr.write('缺少系统字体 %s（简谱图绘制需要）\n' % f)
            return 2

    img = make_jianpu(arial, yahei)
    png_path = os.path.join(out_dir, 'jianpu_fixture.png')
    img.save(png_path)

    truth_path = os.path.join(out_dir, 'jianpu_fixture.truth.txt')
    with open(truth_path, 'w', encoding='utf-8') as fh:
        for step, octv, beats in MEL:
            fh.write('%s%s\t%s\n' % (DIGIT[step], '+' if octv > 0 else ('-' if octv < 0 else ''), beats))

    print('生成：%s（%dx%d）' % (png_path, img.size[0], img.size[1]))
    print('生成：%s（%d 音）' % (truth_path, len(MEL)))
    return 0


if __name__ == '__main__':
    sys.exit(main())
