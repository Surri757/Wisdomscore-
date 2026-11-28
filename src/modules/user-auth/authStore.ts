/**
 * 可插拔鉴权钩子（最小实现，不引入 zustand，不搬主站登录态逻辑）。
 *
 * 默认无登录态：token = null → getAiAuthHeaders() 返回 {} →
 * 搜谱各源全部按公开源请求（单机自用场景）。
 *
 * 自建部署需要保护「按和弦找歌」等消耗自有密钥的源时：
 *   import { setAuthToken } from './modules/user-auth/authStore';
 *   setAuthToken('你的反代会话 token');
 * 之后该源请求自动带 Authorization: Bearer <token>（由代理端决定是否放行）。
 * token 持久化在 localStorage（键 music-hub:auth-token），传 null 清除。
 *
 * API 形状兼容主站 zustand store 的用法（getState / setState / subscribe），
 * music-hub 的 scoreSearch 测试直接复用同一套调用。
 */

import { useSyncExternalStore } from 'react';

export interface AuthState {
  token: string | null;
  user: unknown | null;
}

const TOKEN_KEY = 'music-hub:auth-token';

function readInitialToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

let state: AuthState = { token: readInitialToken(), user: null };
const listeners = new Set<() => void>();

function persist(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // 隐私模式 / 配额不足：仅内存生效
  }
}

/** 注入或清除鉴权 token（可插拔钩子的入口）。 */
export function setAuthToken(token: string | null): void {
  state = { ...state, token };
  persist(token);
  for (const l of listeners) l();
}

export function getAuthState(): AuthState {
  return state;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface AuthStore {
  (): AuthState;
  getState(): AuthState;
  setState(partial: Partial<AuthState>): void;
  subscribe(listener: () => void): () => void;
}

export const useAuthStore: AuthStore = Object.assign(
  () => useSyncExternalStore(subscribe, getAuthState),
  {
    getState: getAuthState,
    setState(partial: Partial<AuthState>): void {
      const next = { ...state, ...partial };
      state = next;
      persist(next.token ?? null);
      for (const l of listeners) l();
    },
    subscribe,
  },
);
