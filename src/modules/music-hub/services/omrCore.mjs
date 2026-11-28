/**
 * 弦音阁「图片转谱」纯函数核心（无 Node / 无 DOM 依赖）。
 *
 * 三方共用同一份实现，避免口径分叉：
 *   - 浏览器：services/omr.ts（经 Vite 打包）
 *   - 服务端：server/omrEngine.mjs（sidecar 代理，import 本文件）
 *   - 验收：scripts/omr-accept.mjs（一键复算 multiset 召回/精确率）
 *   - 测试：__tests__/omr.test.ts
 *
 * 内容包括：MusicXML / 123 简谱文本解析、八度折叠后处理、multiset 统计、
 * 123 文本导出、标准 MIDI（SMF）写出。
 *
 * 外部引擎：dolce CLI（MIT，离线，本地外部工具，二进制不入库）。
 */

/* ------------------------------------------------------------------ */
/* 音级与音名基础                                                      */
/* ------------------------------------------------------------------ */

/** 半音 → 简谱音级（1-7） */
const PC_TO_DEGREE = { 0: '1', 2: '2', 4: '3', 5: '4', 7: '5', 9: '6', 11: '7' };
/** 简谱音级 → 半音 */
const DEGREE_TO_PC = { '1': 0, '2': 2, '3': 4, '4': 5, '5': 7, '6': 9, '7': 11 };
/** MusicXML step → 半音 */
const STEP_TO_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 音级（pitch class 0-11）→ 简谱度数 '1'-'7'；非自然音取最近自然音的度数 */
export function degreeOfPc(pc) {
  const norm = ((pc % 12) + 12) % 12;
  return PC_TO_DEGREE[norm] ?? PC_TO_DEGREE[(norm + 1) % 12] ?? '1';
}

/** midi → 八度（科学音高记号，C4 = 60） */
export function octaveOfMidi(midi) {
  return Math.floor(midi / 12) - 1;
}

/** midi → 音名（如 60 → 'C4'，升降号按 #/b 拼写） */
export function pitchNameOfMidi(midi) {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const NAT = { 0: ['C', 0], 1: ['C', 1], 2: ['D', 0], 3: ['D', 1], 4: ['E', 0], 5: ['F', 0], 6: ['F', 1], 7: ['G', 0], 8: ['G', 1], 9: ['A', 0], 10: ['A', 1], 11: ['B', 0] };
  const [step, alter] = NAT[pc];
  return step + (alter === 1 ? '#' : alter === -1 ? 'b' : '') + octave;
}

/** { step, alter, octave } → midi */
export function midiOfStep(step, alter = 0, octave = 4) {
  return STEP_TO_PC[String(step).toUpperCase()] + alter + 12 * (octave + 1);
}

/** { 简谱度数, alter, 八度 } → midi（度数为 '1'-'7'） */
export function midiOfDegree(degree, alter = 0, octave = 4) {
  return (DEGREE_TO_PC[String(degree)] ?? 0) + alter + 12 * (octave + 1);
}

/* ------------------------------------------------------------------ */
/* MusicXML 解析（dolce CLI -f musicxml 的输出）                       */
/* ------------------------------------------------------------------ */

function unescapeXml(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, '&');
}

/** XML type → 拍数（四分音符 = 1 拍）；无 divisions 时的兜底 */
const TYPE_BEATS = { maxima: 32, long: 16, breve: 8, whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125, '64th': 0.0625 };

/**
 * 解析 MusicXML（partwise）为音符序列。
 *
 * 只取第一个 <part>（一期面向单声部简谱旋律）；跳过 <rest> 与 <chord/>
 * （和弦附加音，保留主音）。返回 start/length 单位为拍（四分音符 = 1）。
 */
export function parseMusicXmlNotes(xml) {
  const text = String(xml ?? '');
  const partMatch = text.match(/<part\s[^>]*id="[^"]*"[^>]*>([\s\S]*?)<\/part>/) || text.match(/<part\s[^>]*>([\s\S]*?)<\/part>/);
  const body = partMatch ? partMatch[1] : text;
  const divisionsMatch = body.match(/<divisions>(\d+)<\/divisions>/);
  const divisions = divisionsMatch ? Number(divisionsMatch[1]) : null;

  const titleMatch = text.match(/<work-title>([\s\S]*?)<\/work-title>/) || text.match(/<movement-title>([\s\S]*?)<\/movement-title>/);
  const fifthsMatch = body.match(/<fifths>(-?\d+)<\/fifths>/);
  const beatsMatch = body.match(/<beats>(\d+)<\/beats>/);
  const beatTypeMatch = body.match(/<beat-type>(\d+)<\/beat-type>/);

  const notes = [];
  let time = 0; // 以 divisions 为单位
  const unit = divisions ?? 1;
  const noteRe = /<note[^>]*>([\s\S]*?)<\/note>/g;
  let m;
  while ((m = noteRe.exec(body)) !== null) {
    const b = m[1];
    if (/<rest[^>]*>/.test(b)) {
      // 休止符只推进时间
      const d = b.match(/<duration>(\d+)<\/duration>/);
      if (d) time += Number(d[1]);
      continue;
    }
    if (/<chord[^>]*>/.test(b)) continue; // 和弦附加音：保留主音
    const stepM = b.match(/<step>([A-Ga-g])<\/step>/);
    const octM = b.match(/<octave>(\d+)<\/octave>/);
    if (!stepM || !octM) continue;
    const alterM = b.match(/<alter>(-?\d+)<\/alter>/);
    const durM = b.match(/<duration>(\d+)<\/duration>/);
    const typeM = b.match(/<type>([a-z0-9]+)<\/type>/);
    const voiceM = b.match(/<voice>(\d+)<\/voice>/);
    const step = stepM[1].toUpperCase();
    const alter = alterM ? Number(alterM[1]) : 0;
    const octave = Number(octM[1]);
    let lengthBeats;
    if (durM && divisions) lengthBeats = Number(durM[1]) / divisions;
    else if (typeM && TYPE_BEATS[typeM[1]] !== undefined) lengthBeats = TYPE_BEATS[typeM[1]];
    else lengthBeats = 1;
    const midi = midiOfStep(step, alter, octave);
    notes.push({
      midi,
      step,
      alter,
      octave,
      degree: degreeOfPc(((midi % 12) + 12) % 12),
      accidental: alter === 1 ? '#' : alter === -1 ? 'b' : '',
      start: time / unit,
      length: lengthBeats,
      voice: voiceM ? Number(voiceM[1]) : 1,
    });
    if (durM) time += Number(durM[1]);
    else time += Math.round(lengthBeats * unit);
  }
  const title = titleMatch ? unescapeXml(titleMatch[1].trim()) : '';
  return {
    title,
    keyFifths: fifthsMatch ? Number(fifthsMatch[1]) : 0,
    beats: beatsMatch ? Number(beatsMatch[1]) : 4,
    beatType: beatTypeMatch ? Number(beatTypeMatch[1]) : 4,
    divisions,
    notes,
  };
}

/* ------------------------------------------------------------------ */
/* 123 简谱文本解析（dolce -f 123 的输出；亦为本项目 TXT 导出格式）      */
/* ------------------------------------------------------------------ */

/**
 * 解析 123 简谱文本。
 * 记号约定（ABC 家族方言）：八度点 ' = 高八度、, = 低八度；减时线 _ 时值减半；
 * 增时线 - 加一个默认时值；附点 . 加半；0 = 休止。
 */
export function parseJianpu123(text) {
  const src = String(text ?? '');
  const header = {};
  const bodyLines = [];
  for (const rawLine of src.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('%')) continue;
    const field = line.match(/^([A-Za-z]):(.*)$/);
    if (field && /^[XTCKMLQW]/.test(field[1])) {
      header[field[1].toUpperCase()] = field[2].trim();
      continue;
    }
    if (/^[A-Za-z]:/.test(line)) continue; // 其余字段头（歌词等）跳过
    bodyLines.push(line);
  }
  const keyMatch = /^1\s*=\s*([A-G][#b]?)/.exec(header.K || '') || /^([A-G][#b]?)$/.exec(header.K || '');
  const meter = /^(\d+)\s*\/\s*(\d+)$/.exec(header.M || '');
  const unitMatch = /^(\d+)\s*\/\s*(\d+)$/.exec(header.L || '');
  // L: 的语义是「全音符的几分之几」：L:1/4 = 四分音符 = 1 拍，L:1/8 = 0.5 拍
  const unitBeats = unitMatch ? (Number(unitMatch[1]) * 4) / Number(unitMatch[2]) : 0.5; // 缺省八分音符
  const beats = meter ? Number(meter[1]) : 4;
  const beatType = meter ? Number(meter[2]) : 4;

  const notes = [];
  let start = 0;
  for (const line of bodyLines) {
    const tokens = line.split(/[\s|\]\[:;]+/).filter(Boolean);
    for (const tok of tokens) {
      if (!tok) continue;
      if (/^z/i.test(tok)) {
        start += unitBeats;
        continue;
      }
      // 增时线是独立 token（如 "1 -"）：并回上一个音的时值
      if (/^-+$/.test(tok)) {
        const holds = tok.length;
        if (notes.length > 0) {
          notes[notes.length - 1].length += holds * unitBeats;
          start += holds * unitBeats;
        }
        continue;
      }
      const m = /^([#b]?)([0-7])(['\,]*)(_*)(\.*)(-*)$/.exec(tok);
      if (!m) continue;
      const alter = m[1] === '#' ? 1 : m[1] === 'b' ? -1 : 0;
      const degree = m[2];
      const octShift = (m[3].match(/'/g) || []).length - (m[3].match(/,/g) || []).length;
      const halvings = (m[4].match(/_/g) || []).length;
      const dots = (m[5].match(/\./g) || []).length;
      const holds = (m[6].match(/-/g) || []).length;
      let length = unitBeats / 2 ** halvings;
      if (dots) length *= 2 - 0.5 ** dots;
      length += holds * unitBeats;
      notes.push({
        degree,
        alter,
        accidental: alter === 1 ? '#' : alter === -1 ? 'b' : '',
        octaveShift: octShift,
        start,
        length,
      });
      start += length;
    }
  }
  return {
    title: header.T || '',
    key: keyMatch ? keyMatch[1] : 'C',
    beats,
    beatType,
    unitBeats,
    notes,
  };
}

/* ------------------------------------------------------------------ */
/* 八度折叠后处理                                                      */
/* ------------------------------------------------------------------ */

/**
 * 按简谱音级语义折叠八度（可解释、可复算）：
 *
 * 规则 1「基线折叠」：基线八度 = 时长加权众数八度。任何落在
 *   [基线-1, 基线+1] 之外的音，按 ±12 半音逐八度折叠回该区间
 *   （简谱一个音级行只覆盖一个八度，八度点最多外扩一个八度）。
 * 规则 2「轮廓修复」：与前后邻音的最大跳进 > 12 半音（超过八度）、
 *   且把该音移 ±12 后最大跳进 ≤ 12 且严格更小时，按轮廓折叠
 *   （单音八度错位的典型特征；真实旋律极少有 >12 半音的孤立跳进）。
 *
 * 不满足条件的音一律不动——不 invent 八度点、不粗暴改写原意；
 * 每一处改动都记入 fixes（含原值/新值/半音数/规则/理由），供界面标注。
 */
export function foldOctaves(notes, options = {}) {
  const list = Array.isArray(notes) ? notes : [];
  const maxLeap = options.maxLeapSemitones ?? 12;
  const radius = options.windowRadius ?? 1;
  if (list.length === 0) return { notes: [], fixes: [], baselineOctave: 4 };

  // 基线八度：时长加权众数（并列取较低八度，保证可复算）
  const weights = new Map();
  for (const n of list) {
    const w = Number.isFinite(n.length) && n.length > 0 ? n.length : 1;
    weights.set(n.octave, (weights.get(n.octave) ?? 0) + w);
  }
  let baselineOctave = list[0].octave;
  let bestWeight = -Infinity;
  for (const [oct, w] of [...weights.entries()].sort((a, b) => a[0] - b[0])) {
    if (w > bestWeight) {
      bestWeight = w;
      baselineOctave = oct;
    }
  }

  const fixes = [];
  const out = list.map((n, i) => {
    let octave = n.octave;
    while (octave > baselineOctave + radius) octave -= 1;
    while (octave < baselineOctave - radius) octave += 1;
    if (octave === n.octave) return { ...n };
    const semitones = (octave - n.octave) * 12;
    const dir = semitones < 0 ? '偏高' : '偏低';
    fixes.push({
      index: i,
      from: pitchNameOfMidi(n.midi),
      to: pitchNameOfMidi(n.midi + semitones),
      semitones,
      rule: 'baseline-fold',
      reason: dir + ' ' + Math.abs(semitones) / 12 + ' 个八度，超出基线区间 [' + (baselineOctave - radius) + ', ' + (baselineOctave + radius) + ']，已折叠',
    });
    return { ...n, octave, midi: n.midi + semitones, folded: { semitones, rule: 'baseline-fold' } };
  });

  // 轮廓修复：只看内部音（前后邻音都在）
  for (let i = 1; i < out.length - 1; i += 1) {
    const prev = out[i - 1];
    const cur = out[i];
    const next = out[i + 1];
    const leap = Math.max(Math.abs(cur.midi - prev.midi), Math.abs(next.midi - cur.midi));
    if (leap <= maxLeap) continue;
    let bestDelta = 0;
    let bestCost = leap;
    for (const delta of [-12, 12]) {
      const c = cur.midi + delta;
      const cost = Math.max(Math.abs(c - prev.midi), Math.abs(next.midi - c));
      if (cost < bestCost - 1e-9) {
        bestCost = cost;
        bestDelta = delta;
      }
    }
    if (bestDelta !== 0 && bestCost <= maxLeap) {
      fixes.push({
        index: i,
        from: pitchNameOfMidi(cur.midi),
        to: pitchNameOfMidi(cur.midi + bestDelta),
        semitones: bestDelta,
        rule: 'contour-repair',
        reason: '与前后音跳进 ' + leap + ' 半音（超过八度），移' + (bestDelta > 0 ? '高' : '低') + '一个八度后最大跳进 ' + bestCost + ' 半音，已按旋律轮廓折叠',
      });
      out[i] = {
        ...cur,
        midi: cur.midi + bestDelta,
        octave: cur.octave + bestDelta / 12,
        folded: { semitones: bestDelta, rule: 'contour-repair' },
      };
    }
  }
  return { notes: out, fixes, baselineOctave };
}

/* ------------------------------------------------------------------ */
/* multiset 统计（与选型报告口径一致）                                  */
/* ------------------------------------------------------------------ */

function counter(items) {
  const c = new Map();
  for (const it of items) c.set(it, (c.get(it) ?? 0) + 1);
  return c;
}

/**
 * multiset 匹配：|识别 ∩ 真值|（多重集意义）。
 * recall = matched / |真值|；precision = matched / |识别|。
 */
export function multisetStats(got, gt) {
  const cg = counter(gt);
  const cr = counter(got);
  const missing = [];
  const extra = [];
  let matched = 0;
  const keys = new Set([...cg.keys(), ...cr.keys()]);
  for (const k of keys) {
    const a = cg.get(k) ?? 0;
    const b = cr.get(k) ?? 0;
    matched += Math.min(a, b);
    for (let i = 0; i < a - Math.min(a, b); i += 1) missing.push(k);
    for (let i = 0; i < b - Math.min(a, b); i += 1) extra.push(k);
  }
  return {
    gtCount: gt.length,
    gotCount: got.length,
    matched,
    recall: gt.length ? matched / gt.length : 0,
    precision: got.length ? matched / got.length : 0,
    missing,
    extra,
  };
}

/**
 * 误差定位：把「全音高未匹配」的真值音分成两类——
 *   octaveErrors：音级匹配得上、只错在八度（选型实测的主要误差类型）；
 *   degreeErrors：音级本身就错。
 */
export function locateErrors(gotNotes, gtNotes) {
  const gotDeg = gotNotes.map((n) => n.degree);
  const gtDeg = gtNotes.map((n) => n.degree);
  const degStats = multisetStats(gotDeg, gtDeg);
  const pitchStats = multisetStats(
    gotNotes.map((n) => pitchNameOfMidi(n.midi)),
    gtNotes.map((n) => pitchNameOfMidi(n.midi)),
  );
  const octaveErrors = Math.max(0, pitchStats.missing.length - degStats.missing.length);
  return {
    degree: degStats,
    pitch: pitchStats,
    octaveErrors,
    degreeErrors: degStats.missing.length,
    detected: gotNotes.length,
    truthCount: gtNotes.length,
  };
}

/* ------------------------------------------------------------------ */
/* 导出：123 文本 / 标准 MIDI                                          */
/* ------------------------------------------------------------------ */

/** 基础时值（单位 = 四分音符）→ 123 记号片段（L:1/4 口径） */
function baseDurationToken(units) {
  if (Math.abs(units - 1) < 1e-9) return '';
  if (Math.abs(units - 0.5) < 1e-9) return '_';
  if (Math.abs(units - 0.25) < 1e-9) return '__';
  if (Math.abs(units - 0.75) < 1e-9) return '_.';
  if (Math.abs(units - 0.375) < 1e-9) return '__.';
  return '';
}

/**
 * 音符 → 123 记号（度数 + 变音 + 八度点 + 时值）。
 * 时值口径与 L:1/4（默认音长 = 四分音符）对齐：
 *   裸数字 = 1 单位；_ = 半个单位；. = 1.5 单位；- = 加 1 单位。
 *   网格内精确（16 分 ~ 全音符 + 附点），网格外就近取可表示值。
 */
export function noteTo123Token(note, baselineOctave) {
  let tok = (note.accidental || '') + note.degree;
  const shift = note.octave - baselineOctave;
  if (shift > 0) tok += "'".repeat(Math.min(shift, 2));
  if (shift < 0) tok += ','.repeat(Math.min(-shift, 2));
  const units = Math.max(note.length, 1e-9);
  let best = { tok: '', cost: Infinity };
  for (let holds = 0; holds <= 8; holds += 1) {
    for (const base of [1, 0.5, 0.75, 0.25, 0.375]) {
      const total = base + holds;
      const cost = Math.abs(total - units);
      if (cost < best.cost - 1e-12) {
        best = { tok: baseDurationToken(base) + (holds > 0 ? ' -'.repeat(holds) : ''), cost };
      }
    }
  }
  return tok + best.tok;
}

/** 旋律 → 123 简谱文本（本项目 TXT 导出格式；八度点相对基线八度） */
export function toJianpu123(notes, options = {}) {
  const list = Array.isArray(notes) ? notes : [];
  const beats = options.beats ?? 4;
  const beatType = options.beatType ?? 4;
  const beatsPerBar = beats * (4 / beatType);
  const weights = new Map();
  for (const n of list) weights.set(n.octave, (weights.get(n.octave) ?? 0) + (n.length > 0 ? n.length : 1));
  let baselineOctave = list.length ? list[0].octave : 4;
  let best = -Infinity;
  for (const [oct, w] of [...weights.entries()].sort((a, b) => a[0] - b[0])) {
    if (w > best) {
      best = w;
      baselineOctave = oct;
    }
  }
  const lines = ['X:1', 'L:1/4'];
  if (options.title) lines.push('T:' + options.title);
  lines.push('K:1=' + (options.key ?? 'C'), 'M:' + beats + '/' + beatType);
  if (options.bpm) lines.push('Q:1/4=' + options.bpm);
  const tokens = [];
  let bar = 0;
  for (const n of list) {
    while (bar >= beatsPerBar - 1e-9) {
      tokens.push('|');
      bar = 0;
    }
    tokens.push(noteTo123Token(n, baselineOctave));
    bar += n.length;
  }
  while (bar >= beatsPerBar - 1e-9) {
    tokens.push('|');
    bar = 0;
  }
  tokens.push('|]');
  lines.push(tokens.join(' '));
  return lines.join('\n') + '\n';
}

function vlq(value) {
  const bytes = [value & 0x7f];
  let v = value >> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

/**
 * 旋律 → 标准 MIDI（SMF type 0，单轨，PPQ 480）。
 * 自包含实现（不引第三方库），音符为 midi/start(拍)/length(拍)。
 */
export function buildMidi(notes, options = {}) {
  const bpm = options.bpm ?? 90;
  const ppq = options.ppq ?? 480;
  const list = Array.isArray(notes) ? notes : [];
  const events = [];
  const micros = Math.max(1, Math.round(60_000_000 / Math.max(1, bpm)));
  events.push({ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (micros >> 16) & 0xff, (micros >> 8) & 0xff, micros & 0xff] });
  for (const n of list) {
    const start = Math.max(0, Math.round(n.start * ppq));
    const dur = Math.max(1, Math.round(n.length * ppq));
    const pitch = Math.min(127, Math.max(0, Math.round(n.midi)));
    events.push({ tick: start, order: 1, bytes: [0x90, pitch, 80] });
    events.push({ tick: start + dur, order: 0, bytes: [0x80, pitch, 0] });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track = [];
  let last = 0;
  for (const ev of events) {
    track.push(...vlq(ev.tick - last), ...ev.bytes);
    last = ev.tick;
  }
  track.push(...vlq(0), 0xff, 0x2f, 0x00);
  const header = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
    0x00, 0x00, // format 0
    0x00, 0x01, // 1 track
    (ppq >> 8) & 0xff, ppq & 0xff,
  ];
  const len = track.length;
  const chunkHeader = [0x4d, 0x54, 0x72, 0x6b, (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff];
  return new Uint8Array([...header, ...chunkHeader, ...track]);
}
