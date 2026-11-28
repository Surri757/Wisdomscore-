import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'wood' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';
/** 强调色：与 variant（角色）正交。全站默认朱砂，非朱砂主题模块按需声明自己的色相。 */
export type ButtonAccent = 'seal' | 'amber' | 'violet';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  accent?: ButtonAccent;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

/**
 * 动效说明（DESIGN_SYSTEM.md v3）：
 * - 时长/缓动统一走 --motion-* token，不写裸 duration-300。
 * - transition-motion 只过渡视觉属性；旧实现用 transition-all，会连带过渡
 *   width/height/padding，在密集列表上引发额外重排。
 * - active 缩放用 --motion-press(120ms)，比进入态快得多：按下必须"立刻"有反应，
 *   跟进入动画同速会让人觉得粘。
 * - loading 时 spinner 常转但按钮内容不闪：isLoading 会禁用按钮，
 *   所以不会出现 hover 态与 loading 态打架。
 */
const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-seal text-paper-50 hover:bg-seal-dark active:bg-seal-800',
  secondary:
    'bg-paper-50 text-ink-700 border border-ink-200 hover:bg-paper-200 hover:border-ink-300 active:bg-paper-300',
  ghost:
    'bg-transparent text-ink-500 hover:bg-paper-100 hover:text-ink-700 active:bg-paper-200',
  wood:
    'bg-wood text-paper-50 hover:bg-wood-dark active:bg-wood-800',
  danger:
    'bg-error text-paper-50 hover:bg-error-dark active:bg-error-800',
};

const sizeStyles: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs gap-1.5 rounded-md',
  md: 'px-5 py-2.5 text-sm gap-2 rounded-lg',
  lg: 'px-6 py-3 text-base gap-2.5 rounded-lg',
};

/**
 * 非朱砂主题模块的色相覆盖。
 *
 * 为什么需要这一层：AI 生图是纯琥珀主题（模块内 amber 用了 6 次、seal 0 次），
 * AI 生视频/灵性指引是紫色主题。它们的主 CTA 原本就是自己的主题色，
 * 统一映射到 variant="primary"（朱砂红）等于抹掉模块身份。
 *
 * 这里是"替换"不是"追加"：Tailwind 的背景色工具类按调色板固定顺序输出，
 * bg-seal 和 bg-amber-700 同时出现在 class 里时谁赢不由书写顺序决定，
 * 所以每个 accent 只产出一条背景色类。
 */
const accentOverrides: Record<Exclude<ButtonAccent, 'seal'>, Partial<Record<ButtonVariant, string>>> = {
  amber: {
    primary: 'bg-amber-700 text-white hover:bg-amber-600 active:bg-amber-800',
    secondary: 'hover:border-amber-300 hover:text-amber-800',
    ghost: 'text-amber-700 hover:text-amber-900',
  },
  violet: {
    primary: 'bg-violet-800 text-paper-50 hover:bg-violet-900 active:bg-violet-950',
    secondary: 'hover:border-violet-300 hover:text-violet-800',
    ghost: 'text-violet-700 hover:text-violet-900',
  },
};

const focusRingStyles: Record<ButtonAccent, string> = {
  seal: 'focus-visible:outline-seal-600/60',
  amber: 'focus-visible:outline-amber-700/60',
  violet: 'focus-visible:outline-violet-600/60',
};

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'secondary',
      size = 'md',
      accent = 'seal',
      isLoading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      className = '',
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || isLoading;
    const roleStyles =
      accent === 'seal'
        ? variantStyles[variant]
        : (accentOverrides[accent][variant] ?? variantStyles[variant]);

    return (
      <button
        ref={ref}
        disabled={isDisabled}
        aria-busy={isLoading || undefined}
        className={[
          'inline-flex items-center justify-center font-medium',
          'transition-motion',
          // 按下反馈：极短时长 + 轻微缩放，与进入动画区分开
          'active:scale-[0.97] motion-press',
          // 保留全局 focus 环的可见性：只改颜色与环宽，不写 outline-none。
          // 旧实现写 focus-visible:outline-none 会把 index.css 的全局焦点环整个
          // 去掉，导致 Button 与全站 935 个裸 <button> 焦点样式不一致。
          'focus-visible:outline-2 focus-visible:outline-offset-2',
          focusRingStyles[accent],
          'disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100',
          // loading 时收起位移反馈，避免内容抖动与 spinner 打架
          isLoading ? 'cursor-wait' : '',
          roleStyles,
          sizeStyles[size],
          fullWidth ? 'w-full' : '',
          className,
        ].join(' ')}
        {...props}
      >
        {isLoading ? (
          <>
            <Loader2 className="w-4 h-4 motion-spin motion-reduce:animate-none" />
            {children}
          </>
        ) : (
          <>
            {leftIcon}
            {children}
            {rightIcon}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';

export default Button;
