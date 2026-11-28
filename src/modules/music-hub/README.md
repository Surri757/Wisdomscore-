# 弦音阁（music-hub）

乐器指法与乐谱解析 hub 应用：和弦词典（吉他/贝斯/尤克里里）、点指板反查和弦、指法图 AI 识别、指板训练器、曲谱阅读器（GTP/MusicXML）、录音出谱（简谱/TAB/MIDI）、调音器与节拍器。

## 首次使用 / 升级依赖后

```bash
npm run music:assets
```

把 alphaTab 的 Bravura 字体与 sonivox 音色库拷到 `public/alphatab/`，把 basic-pitch 模型拷到 `public/basic-pitch/`。这两个目录需要提交到仓库（生产构建直接带走）。

## 技术要点

- **零专用后端**：乐理计算（tonal）、和弦数据（@tombatossals/chords-db）、指法图渲染（svguitar）、曲谱渲染播放（@coderline/alphatab）、音频转 MIDI（@spotify/basic-pitch，tfjs 浏览器内推理）、简谱渲染（jianpurender）、音高检测（pitchy）全部在前端完成。
- **指法图识别**：`services/fingeringVision.ts` 走主站 `/api/ai/chat` 代理的多模态消息（`core/api/client.ts` 的 `chatWithImages`），要求当前配置的模型支持图片输入；输出经 zod 校验，失败自动重试一次，仍失败可跳「反查和弦」手动点选（`services/reversePrefill.ts` 预填）。
- **alphaTab 运行方式**：`useWorkers: false` + `PlayerOutputMode.WebAudioScriptProcessor`，规避 worker/worklet 脚本在 Vite 打包后的 URL 解析问题；alphaTex 语法已按 alphaTab 1.8 实测（见 `theory/midiToTab.ts` 头注释）。
- **训练统计**：只存本机 localStorage（`music-hub:trainer-records`），最多保留 2000 条。
- **乐器范围**：吉他（chords-db guitar.json）、贝斯（`theory/bassChords.ts` 按 tonal 构成音实时生成把位——开源界无同级贝斯数据库，实测 guitar.json 高两弦全闷音的把位仅 24/529，截取派生不可行）、尤克里里（chords-db ukulele.json）。乐器注册表在 `theory/instruments.ts`（调弦预设/默认品位/调音器频率下限/和弦来源），全局乐器选择经 `services/instrumentPrefs.ts` 持久化并在各页面同步；`components/InstrumentPicker.tsx` 是统一的乐器+调弦选择器。非吉他调弦的 alphaTex 输出会补 `\tuning` 指令（1 弦最高音→最低音，alphaTab 1.8 实测）。

## 测试

```bash
npx vitest run src/modules/music-hub/__tests__
```
