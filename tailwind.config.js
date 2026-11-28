/** @type {import('tailwindcss').Config} */
/**
 * 弦音阁 · Tailwind 配置
 * 色板/字体/圆角/阴影/动效 token 与主站设计系统 v3 一致（值不动，只裁剪了
 * 本项目用不到的插件段）。.card / .badge 等组件类来自下方 addComponents，
 * 与主站定义保持一致。
 */
export default {
  content: {
    relative: true,
    files: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  },
  theme: {
    extend: {
      colors: {
        // === 宣纸色系 (Paper) ===
        // <alpha-value> 使 bg-paper-50/60 等透明度修饰符正常工作
        paper: {
          50: 'rgb(var(--color-paper-50) / <alpha-value>)',
          100: 'rgb(var(--color-paper-100) / <alpha-value>)',
          200: 'rgb(var(--color-paper-200) / <alpha-value>)',
          300: 'rgb(var(--color-paper-300) / <alpha-value>)',
          400: 'rgb(var(--color-paper-400) / <alpha-value>)',
          500: 'rgb(var(--color-paper-500) / <alpha-value>)',
          600: 'rgb(var(--color-paper-600) / <alpha-value>)',
          700: 'rgb(var(--color-paper-700) / <alpha-value>)',
          800: 'rgb(var(--color-paper-800) / <alpha-value>)',
          900: 'rgb(var(--color-paper-900) / <alpha-value>)',
        },
        // === 墨色系 (Ink) ===
        ink: {
          50: 'rgb(var(--color-ink-50) / <alpha-value>)',
          100: 'rgb(var(--color-ink-100) / <alpha-value>)',
          200: 'rgb(var(--color-ink-200) / <alpha-value>)',
          300: 'rgb(var(--color-ink-300) / <alpha-value>)',
          400: 'rgb(var(--color-ink-400) / <alpha-value>)',
          500: 'rgb(var(--color-ink-500) / <alpha-value>)',
          600: 'rgb(var(--color-ink-600) / <alpha-value>)',
          700: 'rgb(var(--color-ink-700) / <alpha-value>)',
          800: 'rgb(var(--color-ink-800) / <alpha-value>)',
          900: 'rgb(var(--color-ink-900) / <alpha-value>)',
          DEFAULT: 'rgb(var(--color-ink-700) / <alpha-value>)',
        },
        // === 朱砂色系 (Seal) ===
        seal: {
          50: 'rgb(var(--color-seal-50) / <alpha-value>)',
          100: 'rgb(var(--color-seal-100) / <alpha-value>)',
          200: 'rgb(var(--color-seal-200) / <alpha-value>)',
          300: 'rgb(var(--color-seal-300) / <alpha-value>)',
          400: 'rgb(var(--color-seal-400) / <alpha-value>)',
          500: 'rgb(var(--color-seal-500) / <alpha-value>)',
          600: 'rgb(var(--color-seal-600) / <alpha-value>)',
          700: 'rgb(var(--color-seal-700) / <alpha-value>)',
          800: 'rgb(var(--color-seal-800) / <alpha-value>)',
          900: 'rgb(var(--color-seal-900) / <alpha-value>)',
          DEFAULT: 'rgb(var(--color-seal-600) / <alpha-value>)',
          light: 'rgb(var(--color-seal-500) / <alpha-value>)',
          dark: 'rgb(var(--color-seal-800) / <alpha-value>)',
        },
        // === 檀木色系 (Wood) ===
        wood: {
          50: 'rgb(var(--color-wood-50) / <alpha-value>)',
          100: 'rgb(var(--color-wood-100) / <alpha-value>)',
          200: 'rgb(var(--color-wood-200) / <alpha-value>)',
          300: 'rgb(var(--color-wood-300) / <alpha-value>)',
          400: 'rgb(var(--color-wood-400) / <alpha-value>)',
          500: 'rgb(var(--color-wood-500) / <alpha-value>)',
          600: 'rgb(var(--color-wood-600) / <alpha-value>)',
          700: 'rgb(var(--color-wood-700) / <alpha-value>)',
          800: 'rgb(var(--color-wood-800) / <alpha-value>)',
          900: 'rgb(var(--color-wood-900) / <alpha-value>)',
          DEFAULT: 'rgb(var(--color-wood-600) / <alpha-value>)',
          light: 'rgb(var(--color-wood-500) / <alpha-value>)',
          dark: 'rgb(var(--color-wood-800) / <alpha-value>)',
        },
        // === 功能色 ===
        success: {
          DEFAULT: 'rgb(var(--color-success) / <alpha-value>)',
          light: 'rgb(var(--color-success-light) / <alpha-value>)',
          dark: 'rgb(var(--color-success-dark) / <alpha-value>)',
        },
        warning: {
          DEFAULT: 'rgb(var(--color-warning) / <alpha-value>)',
          light: 'rgb(var(--color-warning-light) / <alpha-value>)',
          dark: 'rgb(var(--color-warning-dark) / <alpha-value>)',
        },
        error: {
          DEFAULT: 'rgb(var(--color-error) / <alpha-value>)',
          light: 'rgb(var(--color-error-light) / <alpha-value>)',
          dark: 'rgb(var(--color-error-dark) / <alpha-value>)',
        },
      },
      fontFamily: {
        serif: ['"Noto Serif SC"', '"Source Han Serif SC"', '"Songti SC"', '"STSong"', 'SimSun', 'Georgia', 'serif'],
        'serif-sc': ['"Noto Serif SC"', '"Source Han Serif SC"', '"Songti SC"', '"STSong"', 'SimSun', 'Georgia', 'serif'],
        // 全站衬线：sans 故意指向衬线栈（正文用衬线更接近书页；无衬线只留给等宽代码）
        sans: ['"Noto Serif SC"', '"Source Han Serif SC"', '"Songti SC"', '"STSong"', 'SimSun', 'Georgia', 'serif'],
        mono: ['"JetBrains Mono"', '"Fira Code"', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.625rem', { lineHeight: '0.875rem' }],
      },
      spacing: {
        '18': '4.5rem',
        '88': '22rem',
        '128': '32rem',
      },
      borderRadius: {
        'sm': '6px',
        DEFAULT: '8px',
        'md': '10px',
        'lg': '12px',
        'xl': '14px',
        '2xl': '16px',
        '3xl': '16px',
      },
      boxShadow: {
        'none': 'none',
        xs: '0 1px 2px rgba(31, 41, 55, 0.04)',
        sm: '0 1px 3px rgba(31, 41, 55, 0.06), 0 1px 2px rgba(31, 41, 55, 0.04)',
        DEFAULT: '0 4px 6px -1px rgba(31, 41, 55, 0.06), 0 2px 4px -1px rgba(31, 41, 55, 0.04)',
        md: '0 6px 16px -4px rgba(31, 41, 55, 0.08)',
        lg: '0 12px 24px -8px rgba(31, 41, 55, 0.10)',
        xl: '0 8px 20px -6px rgba(31, 41, 55, 0.08)',
        '2xl': '0 12px 28px -8px rgba(31, 41, 55, 0.10)',
        inner: 'inset 0 2px 4px rgba(31, 41, 55, 0.04)',
        'glow-seal': '0 0 20px rgba(168, 57, 57, 0.15)',
        'glow-wood': '0 0 20px rgba(139, 106, 69, 0.15)',
      },
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.19, 1, 0.22, 1)',
        'in-out-quint': 'cubic-bezier(0.86, 0, 0.07, 1)',
      },
      transitionDuration: {
        '400': '400ms',
        '600': '600ms',
        '800': '800ms',
      },
      // 动效 Token v3 —— 全部转发到 index.css 的 --motion-* 变量（单一事实来源）
      transitionProperty: {
        motion: 'color, background-color, border-color, opacity, box-shadow, transform',
      },
      zIndex: {
        sticky: '20',
        overlay: '40',
        modal: '60',
        toast: '80',
      },
    },
  },
  plugins: [
    function ({ addComponents }) {
      // === 设计系统组件类（music-hub 页面在用，定义与主站一致）===
      addComponents({
        '.card': {
          backgroundColor: 'rgb(var(--color-paper-50))',
          borderRadius: '12px',
          borderWidth: '1px',
          borderColor: 'rgb(var(--color-ink-200) / 0.5)',
          padding: '24px',
          transition: 'color, background-color, border-color, opacity, box-shadow, transform 320ms cubic-bezier(0.19, 1, 0.22, 1)',
        },
        '.card-hover': {
          '&:hover': {
            borderColor: 'rgb(var(--color-wood-300) / 0.8)',
            transform: 'translateY(-2px)',
            boxShadow: '0 6px 16px -4px rgba(31, 41, 55, 0.08)',
          },
        },
        '.badge': {
          display: 'inline-flex',
          alignItems: 'center',
          padding: '2px 8px',
          borderRadius: '6px',
          fontSize: '0.625rem',
          fontWeight: '500',
          lineHeight: '0.875rem',
        },
        '.badge-seal': {
          backgroundColor: 'rgb(var(--color-seal-50))',
          color: 'rgb(var(--color-seal-600))',
          border: '1px solid rgb(var(--color-seal-200))',
        },
        '.badge-wood': {
          backgroundColor: 'rgb(var(--color-wood-50))',
          color: 'rgb(var(--color-wood-600))',
          border: '1px solid rgb(var(--color-wood-200))',
        },
        '.badge-ink': {
          backgroundColor: 'rgb(var(--color-ink-50))',
          color: 'rgb(var(--color-ink-600))',
          border: '1px solid rgb(var(--color-ink-200))',
        },
        '.divider': {
          height: '1px',
          backgroundColor: 'rgb(var(--color-ink-200) / 0.5)',
        },
        '.scrollbar-thin': {
          '&::-webkit-scrollbar': { width: '6px' },
          '&::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
          '&::-webkit-scrollbar-thumb': { backgroundColor: 'rgb(var(--color-ink-200))', borderRadius: '9999px' },
          '&::-webkit-scrollbar-thumb:hover': { backgroundColor: 'rgb(var(--color-ink-300))' },
        },
      });
    },
  ],
};
