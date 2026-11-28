import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';

declare global {
  interface Window {
    /** 单例 React root，防止 entry 被不同 module URL 二次求值时重复 createRoot */
    __XIANYIN_REACT_ROOT__?: ReturnType<typeof ReactDOM.createRoot>;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

/**
 * createRoot 永远只建一次（主站曾因入口被两种 module URL 二次求值，
 * 堆叠出「上下两页」；这里保留同样的单 root 守卫）。
 * Vite HMR：允许对已有 root 再 render。
 */
const existing = window.__XIANYIN_REACT_ROOT__;
if (!existing) {
  if (rootElement.childElementCount > 0) {
    rootElement.replaceChildren();
  }
  const root = ReactDOM.createRoot(rootElement);
  window.__XIANYIN_REACT_ROOT__ = root;
  root.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
} else if (import.meta.hot) {
  existing.render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}
