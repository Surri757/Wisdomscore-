import { useSyncExternalStore } from 'react';
import { INSTRUMENTS, type InstrumentId } from '../theory/instruments';

/**
 * 全局乐器选择（吉他/贝斯/尤克里里）持久化：localStorage + 自定义事件。
 * 和弦词典/反查/指法识别/调音器等页面共用同一份选择，跨组件实时同步。
 */

const KEY = 'music-hub:instrument';
const EVENT = 'music-hub:instrument-changed';

export function getInstrumentId(): InstrumentId {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw && raw in INSTRUMENTS) return raw as InstrumentId;
  } catch {
    // ignore（隐私模式等）
  }
  return 'guitar';
}

export function setInstrumentId(id: InstrumentId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  // 其他标签页修改时同步
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

/** 读取并订阅全局乐器选择 */
export function useInstrumentId(): [InstrumentId, (id: InstrumentId) => void] {
  const id = useSyncExternalStore(subscribe, getInstrumentId);
  return [id, setInstrumentId];
}
