/**
 * AI / 成本型端点的鉴权头（本项目自有实现，替代主站的 SecretGate + 登录 session 双通道）。
 *
 * 默认单机自用：无任何 token 时返回 {}，所有搜谱源按公开源处理（不发任何多余头）。
 *
 * 可插拔 token 来源（任一存在即带上 Authorization: Bearer <token>，只走请求头、
 * 不进 URL query——S4 的已知缺陷就是 token 走 ?gate=）：
 *   1. 会话门 token：sessionStorage['__tiange_gate_token__']（需 __tiange_unlocked__ === 'true'）。
 *      兼容主站会话门约定，供自建部署接自己的门禁/网关时使用；本项目不产生它。
 *   2. 注入 token：useAuthStore.setAuthToken(...)（src/modules/user-auth/authStore.ts）。
 */

import { useAuthStore } from '../../modules/user-auth/authStore';

const GATE_TOKEN_KEY = '__tiange_gate_token__';
const GATE_FLAG_KEY = '__tiange_unlocked__';

function readGateToken(): string {
  try {
    if (sessionStorage.getItem(GATE_FLAG_KEY) !== 'true') return '';
    return (sessionStorage.getItem(GATE_TOKEN_KEY) || '').trim();
  } catch {
    // 非浏览器环境（测试 shim）：按无门 token 处理
    return '';
  }
}

export function getAiAuthHeaders(): Record<string, string> {
  const gate = readGateToken();
  if (gate) return { Authorization: 'Bearer ' + gate };

  try {
    const token = useAuthStore.getState().token?.trim();
    if (token) return { Authorization: 'Bearer ' + token };
  } catch {
    // auth store 可能不可用（非浏览器测试环境）——按无鉴权处理
  }
  return {};
}
