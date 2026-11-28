/**
 * 弦音阁本地曲谱收藏库（localStorage）。
 *
 * 存元数据 + 可播放的 alphaTex 文本（≤200KB 截断，过大只存元数据）。
 * 带命名空间 `music-hub:library`，最多 200 条（超出丢最旧）。
 */

import type { ScoreSource } from './scoreSearch';

export interface LibraryItem {
  id: string;
  title: string;
  artist?: string;
  source: ScoreSource | 'file' | 'tex';
  /** 可播放的 alphaTex（若超限则为 undefined） */
  tex?: string;
  /** 外部页面（IMSLP 作品页等） */
  pageUrl?: string;
  tags: string[];
  savedAt: number;
}

const KEY = 'music-hub:library';
const MAX_ITEMS = 200;
const MAX_TEX_CHARS = 200_000;

function safeParse(raw: string | null): LibraryItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x) => x && typeof x === 'object' && typeof x.id === 'string') : [];
  } catch {
    return [];
  }
}

function safeWrite(items: LibraryItem[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // 隐私模式/配额不足：静默失败，不阻塞业务
  }
}

export function loadLibrary(): LibraryItem[] {
  try {
    return safeParse(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

export function saveLibrary(items: LibraryItem[]): void {
  safeWrite(items.slice(0, MAX_ITEMS));
}

export function addToLibrary(input: Omit<LibraryItem, 'id' | 'savedAt'>): LibraryItem {
  const items = loadLibrary();
  const item: LibraryItem = {
    ...input,
    tex: input.tex && input.tex.length > MAX_TEX_CHARS ? undefined : input.tex,
    savedAt: Date.now(),
    id: `lib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
  };
  // 同标题同来源视为重复收藏：先删旧的
  const deduped = items.filter((x) => !(x.title === item.title && x.artist === item.artist && x.source === item.source));
  deduped.unshift(item);
  saveLibrary(deduped);
  return item;
}

export function removeFromLibrary(id: string): void {
  saveLibrary(loadLibrary().filter((x) => x.id !== id));
}

export function clearLibrary(): void {
  safeWrite([]);
}

/** 按关键词/标签过滤（标题、艺人、标签）。 */
export function searchLibrary(query: string, items?: LibraryItem[]): LibraryItem[] {
  const list = items ?? loadLibrary();
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter((x) => {
    const haystack = [x.title, x.artist ?? '', ...x.tags].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}
