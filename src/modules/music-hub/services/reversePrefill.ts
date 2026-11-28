import { INSTRUMENTS, type InstrumentId } from '../theory/instruments';

/** 每根弦的状态：品位数字或 'x'（闷音）。索引 0 = 最粗弦。 */
export type StringState = (number | 'x')[];

/** 预填载荷：按法 + 来源乐器（可选） */
export interface ReversePrefill {
  frets: StringState;
  instrumentId?: InstrumentId;
}

const PREFILL_KEY = 'music-hub:reverse-prefill';

/** 校验按法数组：4~6 根弦，元素为 number | 'x' */
function isValidFrets(value: unknown): value is StringState {
  return (
    Array.isArray(value) &&
    value.length >= 4 &&
    value.length <= 6 &&
    value.every((f) => f === 'x' || (typeof f === 'number' && Number.isFinite(f)))
  );
}

/** 预填「反查和弦」页的按位（如指法识别兜底跳转） */
export function setReversePrefill(frets: StringState, instrumentId?: InstrumentId): void {
  try {
    localStorage.setItem(PREFILL_KEY, JSON.stringify({ frets, instrumentId }));
  } catch {
    // ignore
  }
}

/** 读取并清除预填值；无、不合法或旧版数组格式均返回 null */
export function takeReversePrefill(): ReversePrefill | null {
  try {
    const raw = localStorage.getItem(PREFILL_KEY);
    if (!raw) return null;
    localStorage.removeItem(PREFILL_KEY);
    const data = JSON.parse(raw) as Partial<ReversePrefill> | unknown;
    // 旧格式直接存数组，一律视为无预填
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
    const { frets, instrumentId } = data as Partial<ReversePrefill>;
    if (!isValidFrets(frets)) return null;
    return {
      frets,
      instrumentId:
        typeof instrumentId === 'string' && instrumentId in INSTRUMENTS
          ? (instrumentId as InstrumentId)
          : undefined,
    };
  } catch {
    return null;
  }
}
