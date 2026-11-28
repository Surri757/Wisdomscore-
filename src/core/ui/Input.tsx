import React from 'react';

/** 焦点色相：默认朱砂；紫色主题模块（AI 生视频）声明 violet，避免同页两种焦点色。 */
export type InputAccent = 'seal' | 'violet';

const focusTones: Record<InputAccent, string> = {
  seal: 'border-ink-200 focus:border-seal-600/70 focus:ring-seal-600/20',
  violet: 'border-ink-200 focus:border-violet-400 focus:ring-violet-400/15',
};

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  fullWidth?: boolean;
  accent?: InputAccent;
}

/**
 * 动效说明：
 * - 边框/光环过渡走 --motion-fast(200ms)：输入框是高频交互，
 *   慢于这个数会让人感觉"打字跟不上焦点"。
 * - error 态切换时给一个短促的 shake：这是唯一"主动吸引注意"的地方，
 *   平时所有动效都该是背景噪音，校验失败才允许打断。
 * - ring 用 ring-2：Tailwind 只有 ring-0/1/2/4/8，写 ring-3 不会生成
 *   任何 CSS（焦点环会静默失效）。全站曾有 18 处 ring-3，都是这个坑。
 */
const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ label, helperText, error, fullWidth = true, accent = 'seal', className = '', ...props }, ref) => {
    return (
      <div className={fullWidth ? 'w-full' : ''}>
        {label && (
          <label className="block text-xs font-medium text-ink-500 mb-1.5">
            {label}
          </label>
        )}
        <input
          ref={ref}
          aria-invalid={error ? true : undefined}
          className={[
            'px-3.5 py-2.5 bg-paper-50 border rounded-lg text-sm text-ink-800',
            'placeholder:text-ink-300',
            'transition-motion',
            'hover:border-ink-300',
            // ring-2 + ring-offset：给焦点一个明确的"离场感"，
            // 避免只靠边框变色导致键盘用户看不出焦点在哪
            'focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-offset-paper-100',
            'disabled:bg-paper-100 disabled:text-ink-300 disabled:cursor-not-allowed disabled:hover:border-ink-200',
            error
              ? 'border-error bg-error-light/30 focus:border-error focus:ring-error/25 motion-shake'
              : focusTones[accent],
            fullWidth ? 'w-full' : '',
            className,
          ].join(' ')}
          {...props}
        />
        {error && (
          <p className="mt-1.5 text-xs text-error motion-enter-fade">{error}</p>
        )}
        {helperText && !error && (
          <p className="mt-1.5 text-xs text-ink-400">{helperText}</p>
        )}
      </div>
    );
  }
);

Input.displayName = 'Input';

export default Input;
