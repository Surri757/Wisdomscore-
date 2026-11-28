import { midiToFreq } from '../theory/notes';

/**
 * Karplus-Strong 拨弦合成：噪声脉冲经延迟反馈回路衰减，模拟琴弦拨响。
 * 零依赖，用于和弦试听、训练答题音反馈、调音参考音。
 */

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!sharedCtx) {
    sharedCtx = new AudioContext();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

function makePluckBuffer(ctx: AudioContext, freq: number, durationSec: number, velocity: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(durationSec * sr);
  const period = Math.max(2, Math.round(sr / freq));
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);
  // 初始噪声
  for (let i = 0; i < period && i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * velocity;
  }
  // KS 反馈：y[n] = damp * 0.5 * (y[n-p] + y[n-p+1])
  const damp = 0.996;
  for (let i = period; i < length; i++) {
    data[i] = damp * 0.5 * (data[i - period] + data[i - period + 1]);
  }
  return buffer;
}

/** 拨响一个音（midi 音高）。delaySec 相对当前时刻的延迟。 */
export function pluck(midi: number, delaySec = 0, velocity = 0.9): void {
  try {
    const ctx = getCtx();
    const freq = midiToFreq(midi);
    const duration = freq < 196 ? 1.6 : 1.2; // 低音弦衰减慢
    const source = ctx.createBufferSource();
    source.buffer = makePluckBuffer(ctx, freq, duration, velocity);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 4200;
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    source.connect(lowpass).connect(gain).connect(ctx.destination);
    source.start(ctx.currentTime + delaySec);
  } catch {
    // 无音频环境（如测试）时静默
  }
}

/**
 * 扫弦播放一组音（从低音弦到高音弦依次延迟）。
 * midis 索引 0 = 最粗弦；null 的弦不发声。
 */
export function strum(midis: (number | null)[], strumMs = 45): void {
  midis.forEach((m, i) => {
    if (m !== null) pluck(m, (i * strumMs) / 1000);
  });
}

/** 单音提示（训练答题反馈用）：正确=上行双音，错误=低音闷响 */
export function feedbackTone(correct: boolean): void {
  if (correct) {
    pluck(76, 0, 0.7); // E5
    pluck(83, 0.09, 0.7); // B5
  } else {
    pluck(45, 0, 0.5); // A2
  }
}
