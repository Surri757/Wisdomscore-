/**
 * 状态组件 —— EmptyState / LoadingState
 *
 * 为什么单独建这个文件：
 * 审计发现全站 50+ 模块里，「空结果」的处理只有 7 处命中，且每处都是
 * 手写 `if (!list.length) return <div>没有数据</div>` —— 文案、图标、
 * 留白各不相同。这正是 motion-web 说的「像 demo」的最常见成因：
 * 组件有了 happy path，但没有 off-happy-path 的状态。
 *
 * 动效原则（DESIGN_SYSTEM.md v3）：
 * - 空状态**入场要有**,因为它往往是一段等待结束后的第一次出现;
 * - 但用 --motion-slow 而不是 --motion-story:它不该抢戏;
 * - 图标用无限循环的 motion-loop + 低幅度呼吸,给"这里是空的,但系统是活的"
 *   一个信号,幅度必须小到不引人烦。
 */

import React from 'react';
import { Loader2 } from 'lucide-react';

interface EmptyStateProps {
  /** 主文案。写「没有匹配的结果」而不是「暂无数据」——说清楚是哪种空。 */
  title: string;
  /** 补充说明为什么空、下一步能做什么。可选。 */
  description?: string;
  icon?: React.ReactNode;
  /** 恢复动作的出口。没有出口的空状态是死胡同。 */
  action?: React.ReactNode;
  /**
   * 尺寸。full 适合整页空态，compact 适合嵌在面板/卡片内部。
   * 之所以要分档而不是靠 className 覆盖：EmptyState 自身的 py-* 写在
   * 组件类里，而 Tailwind 输出顺序由类名决定，后传的 className 未必
   * 能赢 —— 这个「传了不生效」的坑已经踩过一次。分档是确定性的。
   */
  size?: 'full' | 'compact';
  className?: string;
}

const emptySizeStyles: Record<'full' | 'compact', string> = {
  full: 'px-6 py-16',
  compact: 'px-4 py-8',
};

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon,
  action,
  size = 'full',
  className = '',
}) => (
  <div
    className={`flex flex-col items-center justify-center text-center motion-enter-fade ${emptySizeStyles[size]} ${className}`}
  >
    {icon && (
      <div
        className={`mb-5 rounded-full bg-paper-200/50 flex items-center justify-center text-ink-400 motion-breathe ${size === 'compact' ? 'w-10 h-10' : 'w-14 h-14'}`}
        aria-hidden="true"
      >
        {icon}
      </div>
    )}
    <p className={`font-serif text-ink-700 ${size === 'compact' ? 'text-base mb-1' : 'text-lg mb-2'}`}>
      {title}
    </p>
    {description && (
      <p
        className={`text-sm text-ink-400 leading-relaxed ${size === 'compact' ? 'mb-4' : 'max-w-sm mb-6'}`}
      >
        {description}
      </p>
    )}
    {action}
  </div>
);

interface LoadingStateProps {
  /** 一行说明正在做什么,别只转圈不给上下文。 */
  label?: string;
  /** 撑起的高度,避免内容出现时页面高度突变。 */
  minHeight?: number;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = '加载中…',
  minHeight = 160,
  className = '',
}) => (
  <div
    className={`flex flex-col items-center justify-center gap-3 motion-enter-fade ${className}`}
    style={{ minHeight }}
    role="status"
    aria-live="polite"
  >
    <Loader2
      className="w-5 h-5 text-ink-400 motion-spin"
      aria-hidden="true"
    />
    <p className="text-sm text-ink-400">{label}</p>
  </div>
);
