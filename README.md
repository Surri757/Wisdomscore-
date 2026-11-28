# 智谱（Zhipu）—— 智能乐谱工作台

> 「智谱」取**智能乐谱**之意。项目源自主站全站工作台的「弦音阁 music-hub」模块，现已独立成仓。
> 远端仓库：https://github.com/Surri757/Wisdomscore- （本仓为公开主副本；独立镜像仓 https://github.com/NkAntony777/zhipu）

乐器指法与乐谱解析的独立 Web 应用：和弦词典、点指板反查和弦、指法图识别、指板训练器、
音阶与和弦进行、曲谱搜索与阅读、录音出谱、调音器与节拍器。

本项目从 `lifekline-main`（个人全站工作台）的 `music-hub` 模块整体抽出，**可独立运行、
可独立开发**：不依赖主站任何代码，自带开发/生产两套上游数据代理，乐理与渲染全部在前端完成。

## 从哪来

- 源仓库：`D:\coding\my-website\lifekline-main`（只读引用，未做任何改动）
- 模块：`web/src/modules/music-hub/`（44 个文件，SHA256 逐文件比对一致后迁入，内部相对 import 未改）
- 配套迁入：主站 `core/ui/{Button,Input,States}` 三个 UI 组件（字节级复制）、四个上游代理的行为契约（重写为本项目自己的实现）
- 源码许可随源仓库：**AGPL-3.0-or-later**；第三方依赖与资产许可见下文

## 功能清单

| 页面 | 能力 | 关键依赖 |
| --- | --- | --- |
| 和弦词典 | 吉他/贝斯/尤克里里和弦把位查询、试听 | tonal、@tombatossals/chords-db、svguitar |
| 反查和弦 | 点指板反查和弦名 | tonal（贝斯把位实时生成） |
| 指法识别 | 上传指法图 → AI 解析按位 → 重绘 + 反查 + 试听 + AI 讲解 | 可配置 AI 适配层（未配置走手动兜底） |
| 指板训练 | 音/和弦找位训练，统计存 localStorage | 纯前端 |
| 音阶 · 进行 | 音阶指板图、常用和弦进行 | tonal |
| 搜谱 | 多源聚合搜索（曲谱/古典/元数据） | 本项目上游代理（4 个数据源） |
| 曲谱阅读 | GTP/MusicXML 渲染 + 播放 | @coderline/alphatab |
| 录音出谱 | 录音/上传音频 → MIDI → TAB/简谱，可导出 | @spotify/basic-pitch、jianpurender |
| 图片转谱 | 上传简谱/五线谱照片 → 可编辑简谱初稿 → 导出 MIDI/图片/123 文本 | dolce CLI（本地外部工具，MIT） |
| 调音 · 节拍 | 音高检测调音、节拍器 | pitchy |
| 曲谱收藏 | 本地收藏库（含可播放 alphaTex） | localStorage |

## 怎么跑

环境要求：Node 18+（开发用 v24 验证过）、npm。

```bash
npm install                 # 依赖装在本项目 node_modules（本机 npm cache 在 D 盘）
npm run music:assets        # 准备第三方资产（字体/音色/模型），见下节
npm run dev                 # 开发：http://127.0.0.1:5173（含 /api/music/* 代理中间件）
npm run omr:check           # 「图片转谱」工具自检（dolce CLI 在位/可运行/跑通自造小图）
npm test                    # vitest：11 个测试文件（含 OMR 解析/折叠/降级/端到端）+ 代理行为契约
npm run typecheck           # tsc --noEmit
npm run build               # 产物在 dist/
npm run serve               # 生产：Node 服务托管 dist/ + 同端口代理（PORT 可改，默认 4173）
```

> `npm run music:assets` 只需在首次 install 或升级依赖后跑一次；它把 node_modules 里的
> 资产复制到 `public/`（这两个目录不进 git，构建前必须先生成）。

## 首次运行需要的第三方资产（不进仓库）

| 资产 | 用途 | 许可 | 缺失后果 |
| --- | --- | --- | --- |
| alphaTab Bravura 字体 | 曲谱音符字形 | SIL Open Font License 1.1 | 曲谱渲染异常（方块/空白） |
| sonivox 音色库 | 曲谱播放音源 | 各文件许可见 `node_modules/@coderline/alphatab/dist/soundfont/` 内说明 | 播放不可用（playerReady 不触发），渲染仍可用 |
| basic-pitch 模型 | 录音出谱的浏览器内推理 | Apache-2.0（© Spotify） | 「录音出谱」不可用，其余页面不受影响 |

三者均由 `npm run music:assets` 从 npm 依赖复制到 `public/`，许可与出处见
`scripts/copy-music-assets.mjs` 文件头。**不要把这三个目录提交进 git**（.gitignore 已排除）。

## AI 服务配置（可选）

指法图识别与 AI 讲解需要 OpenAI 兼容的多模态端点。复制 `.env.example` 为 `.env`：

```bash
VITE_AI_BASE_URL=https://api.example.com/v1
VITE_AI_API_KEY=...
VITE_AI_MODEL=your-vision-model
```

- **未配置时不崩**：识别请求抛出带指引的错误（「未配置 AI 服务：指法图识别不可用……或前往「反查和弦」手动点选」），页面按设计好的兜底路径走（`services/reversePrefill.ts` 的预填机制照常工作）。
- 安全：前端 env 只适合本地/自用；公网部署请让 `VITE_AI_BASE_URL` 指向你自己的服务端转发，不要把厂商密钥直接暴露给浏览器。

## 图片转谱（OMR，一期）

上传一张简谱（或五线谱）照片/截图 → 本地引擎识别 → **可编辑的简谱初稿** → 导出
MIDI / 简谱 PNG / 123 文本。识别全程在本机完成，图片不上传。

### 引擎：dolce CLI（本地外部工具，二进制不入库）

| 项 | 说明 |
| --- | --- |
| 是什么 | `dolce` CLI（Rust 编写的简谱/五线谱 OMR 命令行，自带 ONNX 模型，全程离线） |
| 仓库 / 版本 | `lodebar2026/dolce`（GitHub），一期用 0.9.0 的 `dolce-cli-0.9.0-win32-x64` 包 |
| 许可 | **MIT**（仓库 LICENSE 实测）；包内 Bravura 字体 SIL OFL、PaddleOCR 模型 Apache-2.0 |
| 体积 | zip 32.6MB / 解包 66MB，解压即用，不联网、不装依赖、不要 Node |
| 接入形态 | **独立进程**：前端只打同源 `/api/omr/*`，由 dev 中间件 / 生产 serve 同一实现（`server/omrProxy.mjs` → `server/omrEngine.mjs`）spawn 调用；单航班 + 60s 超时（`OMR_TIMEOUT_MS` 可调） |
| 入库纪律 | 二进制**不进 git**：解压到项目 `tools/`（.gitignore 已排除）或用 `DOLCE_CLI` / PATH 指向本机已装位置 |

**获取与放置**（三选一，页面在工具缺失时会展示同样文案）：

1. **设环境变量 `DOLCE_CLI`** 指向一套**完整** dolce 目录里的 `dolce.exe` 绝对路径（当前推荐，最省事）；
2. **用本机已装位置**：引擎会自动在 `D:/music-research/dolce/dolce-cli-*/` 下寻找，无需任何配置；
3. **解压完整包到项目 `tools/`**：从 GitHub Releases 下载 `dolce-cli-0.9.0-win32-x64.zip` 后**整个解压**（如 `tools/dolce-cli-0.9.0-win32-x64/`），`tools/` 已在 .gitignore，不会入库。

**完整包的判定**（实测，2026-11-28）：`dolce.exe` + 同目录的 VC++ 运行库 dll（msvcp140*/vcruntime140*）+ Bravura 字体（Bravura*.otf）+ **`models/` 目录**（两个 ONNX 识别模型 + `ppocrv6_dict.txt`，即报错里说的「OCR 字典」）。资源按 **exe 所在目录**解析，与命令行的工作目录无关；包内 README 另支持 `OMR_MODELS` 指定模型目录。

> **只拷 `dolce.exe`（或只拷 exe+dll）会失败**——识别时报：
> `✗ 读 OCR 字典（…public/redist/ocr）：系统找不到指定的路径。 (os error 3)`
> （`public/redist/ocr` 是引擎编译期路径；运行时实际要的是同目录 `models/`。）

**残缺副本不会把项目带崩**：候选安装先过静态完整性检查（缺 `models/` 即跳过并记录原因），通过了静态检查但运行时仍坏输出的候选也会被跳过、继续试下一个安装（`DOLCE_CLI` → `tools/` → PATH → 本机已装位置）；超时不重试（与引擎无关）。跳过记录进 `/api/omr/status` 的 `skipped` 字段，不静默。

自检：`npm run omr:check`（候选完整性 → `--help` 可运行 → 跑通一张自造简谱小图，缺一步都给中文指引）。

### 八度后处理（可解释、可复算）

选型实测的误差几乎全在**八度点**（音级 multiset 94.4% vs 全音高 72.2%）。服务层
（`src/modules/music-hub/services/omrCore.mjs` 的 `foldOctaves`）按简谱音级语义做两类折叠，
每处改动都记录原值/新值/半音数/规则/理由，界面标注「已按音级折叠八度」：

1. **基线折叠**：基线八度 = 时长加权众数；落在 `[基线-1, 基线+1]` 之外的音按 ±12 半音折回区间；
2. **轮廓修复**：与前后邻音最大跳进 > 12 半音、且移 ±12 后跳进 ≤ 12 且严格更小时，按旋律轮廓折叠。

**不满足条件一律不动**——不发明八度点、不粗暴改写原意。因此「引擎漏识别八度点」这类
信息丢失型误差（本机实测的 8 处全是此类）不会被自动折叠，需在页面音符列表里用 ↑/↓ 手工修订
（折叠过的音带 ⟳ 标记）。规则边界由 `__tests__/omr.test.ts` 锁定。

### 验收口径与实测数字（一键复算）

```bash
npm run omr:accept     # 生成自造素材 → dolce 识别 → 统计 → 判门槛
```

口径与选型报告一致：**multiset**（|识别 ∩ 真值|，多重集、允许顺序错位）+ precision；
误差定位到八度点。素材为 `scripts/gen-jianpu-fixture.py` 自造（36 音真值，无他人作品），
产物在系统 TEMP（跑完清理）。本机实测（dolce 0.9.0，musicxml 路线，约 0.6s）：

| 指标 | 实测 | 门槛 |
| --- | --- | --- |
| 音级 multiset 召回 | **34/36 = 94.4%** | **≥ 90% → PASS** |
| 音级 multiset precision | 34/35 = 97.1% | — |
| 全音高 multiset（折叠前 = 折叠后） | 26/36 = 72.2% | — |
| 误差定位 | 全音高未匹配 10 处中**八度点误差 8 处**、音级误差 2 处 | — |
| 检出 | 35/36 音 | — |

已知引擎误差模式（选型线实测，均已在后处理/编辑路径上给出路）：八度点漏识别（上述）、
八分音符多判成四分（musicxml 输出时值偏大，页面可改时值）。

### 不引入的能力（及理由）

- **`.jcx`（Muse 简谱）不引入**：核实为闭源「Muse」打谱软件的专有脚本格式（ABC 方言），
  属第三方专有格式；本项目只做自有格式与 MusicXML/GP 读取（落谱⑦的搭车项据此放弃）。
- **pti（piano_transcription_inference）不进依赖**：仓库无 LICENSE 文件，许可不可控；
  二期音频侧改用 magenta（Apache-2.0），pti 只作本地实验对照。
- **Audiveris 三期才做**：若将来接入，按独立 sidecar 进程（Java/JRE 在 D 盘），不并进 dev server。

### 来源与许可登记（notice）

- dolce CLI：MIT © lodebar2026（保留版权与许可声明；包内 Bravura 字体 SIL OFL、PaddleOCR Apache-2.0）
- 识谱模型权重：随 dolce 包分发（ch_PP-OCRv4_det / ch_PP-OCRv6_small_rec，Apache-2.0）
- **未来若要分发/开源**：本项目源码为 AGPL-3.0-or-later；dolce 为 MIT（保留声明即可），
  但需按各组件许可证重新过一遍再发布。

## 上游数据源（代理本地化）

搜谱打同源 `/api/music/*`，由本项目代理转发（前端从不直连上游）：

| 源 | 端点 | 说明 |
| --- | --- | --- |
| Songsterr | `/api/music/songsterr/search|songpage|notes` | 曲谱主源；UA/Referer 服务端补；notes 直链白名单（cloudfront 主机 + 路径形状） |
| IMSLP | `/api/music/imslp/search|pdf` | 公有领域古典乐谱；搜索 MediaWiki → cn 镜像 → ISCR 全量分页三级降级；作品页 host 白名单 |
| Open Opus | `/api/music/openopus/search` | 古典元数据（无 CORS 头，故走代理） |
| Hooktheory | `/api/music/hooktheory/songs|trends` | 按和弦进行找歌；需 `HOOKTHEORY_ACTIVKEY`，未配置返回 503 引导（不影响其他源） |

代理行为（从主站 Pages Functions 逐条迁移，测试锁定）：q 必填 ≤200、cp 形状校验、id 纯数字、
上游 10s 超时（504）、搜索缓存（1h/6h/24h，`X-Cache` 头）、每 IP 每源每动作 30 次/分
（hooktheory 限流器缺失时 fail-closed 429）、错误体 `{ error: { message, code } }`。

同一实现两处挂载：

- **dev**：`vite.config.mjs` 的中间件（`npm run dev` 即用）
- **生产**：`server/server.mjs`（`npm run serve`，静态 dist + 同端口代理）

验证方式：`npm test` 覆盖白名单/校验/超时/降级/缓存/限流/密钥不回传；
dev 起来后也可直接 `curl http://127.0.0.1:5173/api/music/openopus/search?q=bach`。

## 目录结构

```
弦音阁/
├── index.html                  # 入口 HTML
├── package.json / tsconfig.json / vite.config.mjs / vitest.config.ts
├── tailwind.config.js / postcss.config.js
├── src/
│   ├── main.tsx / App.tsx      # 应用入口（挂 MusicHubPage）
│   ├── index.css               # 设计 token（纸/墨/朱砂/檀木 + 动效 v3）
│   ├── core/
│   │   ├── ui/                 # 从主站字节级复制的 Button / Input / States
│   │   └── api/
│   │       ├── client.ts       # apiClient 门面（调用形状同主站）
│   │       └── authHeaders.ts  # 鉴权头（默认无登录；可插拔 token）
│   ├── services/aiProxy.ts     # AI 适配层（env 配置；未配置不崩 + 指引）
│   ├── modules/
│   │   ├── music-hub/          # 主体模块（44 文件原样迁入）
│   │   └── user-auth/authStore.ts  # 可插拔鉴权钩子（最小实现）
├── server/
│   ├── musicProxy.mjs          # 四个上游代理（dev 中间件与生产服务共用）
│   ├── musicProxy.test.mjs     # 代理行为契约测试
│   ├── omrEngine.mjs           # 「图片转谱」引擎层：dolce 定位/调用/超时/降级（Node）
│   ├── omrProxy.mjs            # 「图片转谱」同源代理 /api/omr/*（两处挂载共用）
│   └── server.mjs              # 生产 Node 服务（静态 + 代理）
├── scripts/
│   ├── copy-music-assets.mjs   # 第三方资产准备脚本（含许可出处）
│   ├── gen-jianpu-fixture.py   # 自造简谱验收素材生成器（PIL；素材自造）
│   ├── omr-check.mjs           # 工具自检（npm run omr:check）
│   └── omr-accept.mjs          # 一键复算召回/精确率（npm run omr:accept）
├── tests/fixtures/omr/         # 自造素材：简谱图 + 真值 + 存档引擎输出（解析单测用）
├── tools/                      # 本地外部工具（dolce CLI 解压处，.gitignore，不入库）
└── public/                     # 静态资源（alphatab/ 与 basic-pitch/ 由脚本生成，不进 git）
```

## 与主站的差异（解耦说明）

| 主站依赖 | 本项目处理 |
| --- | --- |
| `core/ui/{Button,Input,States}` | 字节级复制到 `src/core/ui/`，行为不变 |
| `core/api/client` 的 `chatWithImages` | `src/services/aiProxy.ts` 自有适配层；env 配置；未配置抛带指引错误并走页面既有兜底 |
| `core/api/authHeaders` + `user-auth/authStore` | `src/core/api/authHeaders.ts` + `src/modules/user-auth/authStore.ts`；默认无登录态；可选 token 来源：会话门 token（sessionStorage `__tiange_gate_token__`，兼容主站约定）或 `setAuthToken()` 注入 |
| Pages Functions 代理 + KV 缓存/限流 | `server/musicProxy.mjs` 自有实现：dev 中间件 + 生产 Node 服务，进程内 TTL 缓存与滑动窗口限流 |
| `web/public/music/`（磁带播放器素材） | **未迁入**：经全量检索，music-hub 对其零引用（属主站另一个模块） |
| Google Fonts 远端字体 | 未引（本地衬线栈等价回落，国内首屏更快） |

## 已知限制

- 上游数据源都是非官方接口，结构变更会导致对应源不可用（代理有解析失败提示与降级）；Songsterr/IMSLP 的页面结构按 2026-08 实测锁定。
- Hooktheory 需自有 activkey（付费）；不配则仅「按和弦进行找歌」不可用。
- AI 识别/讲解依赖所配置模型的多模态能力；识别失败会自动重试一次，仍失败引导手动点选。
- 贝斯和弦把位由 tonal 构成音实时生成（开源界无同级贝斯数据库），非查表。
- 训练统计、收藏库、乐器选择均在浏览器 localStorage，换设备不互通。
- `server/*.mjs` 为 JS，不参与 tsc 类型检查（由 vitest 覆盖行为）。
- 「图片转谱」依赖本机 dolce CLI：未安装时页面给中文指引（不白屏）；多声部/和弦谱只保留主旋律线；八度点漏识别与时值偏大是已知引擎误差模式（前者手工修订、后者改时值，见上节）。

## 后续开发起点（按 用户收益 ÷ 代价 排序）

1. **曲谱搜索来源扩充**（收益高/代价中）
   落点：`server/musicProxy.mjs`（加一个源的 handler + 路由分支）、`src/modules/music-hub/services/scoreSearch.ts`（加 `searchXxx` 与 `SOURCE_LABELS`）、`src/modules/music-hub/pages/ScoreSearchPage.tsx`（源开关）。
   验收：新源进 `searchScores` 聚合；单源失败不拖垮整体（errors 聚合）；`server/musicProxy.test.mjs` 补该源的白名单/校验/超时用例。
2. **录音出谱准确率**（收益高/代价中）
   落点：`src/modules/music-hub/theory/midiToTab.ts`（量化网格/单音轨提取）、`src/modules/music-hub/pages/AudioToScorePage.tsx`（流程）。
   验收：建一个 10~20 条已知旋律的金样本集（录音 → MIDI → TAB），音符级准确率不低于当前基线且不回退；`__tests__/midiToTab.test.ts` 固化边界用例。
3. **新乐器扩展**（收益中/代价低）
   落点：`theory/instruments.ts`（注册表）、`theory/bassChords.ts`（同类生成器可仿写）、`services/instrumentPrefs.ts`、`components/InstrumentPicker.tsx`。
   验收：新乐器出现在选择器；和弦词典/反查/识别/调音四页按新弦数与调弦工作；`__tests__/instruments.test.ts` 补注册表断言。
4. **MIDI / 简谱导出**（收益中/代价中）
   落点：`services/jianpu.ts`（渲染链路）、新增导出 service；MIDI 导出建议复用 `@tonejs/midi`（主站同款，需新增依赖）。
   验收：导出的 .mid/.svg 能被主流软件打开；简谱 SVG 与页面渲染一致。
5. **AI 识谱的提示词与评测**（收益中/代价低）
   落点：`src/modules/music-hub/services/fingeringVision.ts`（`makePrompt`）、`__tests__/fingeringVision.test.ts`。
   验收：建 30~50 张带标准答案的指法图小集，按乐器统计 JSON 合法率与字段一致率；提示词改动必须带来可复现的提升（同图同参跑 3 次取多数）。

## 上游数据源出处

- Songsterr（www.songsterr.com）：曲谱搜索与音符数据
- IMSLP（imslp.org）：公有领域古典乐谱（PDF）
- Open Opus（api.openopus.org）：古典音乐元数据
- Hooktheory（api.hooktheory.com）：按和弦进行找歌

界面文案不替上述服务做宣传；此处与代码注释中仅作为来源出处如实标注。
