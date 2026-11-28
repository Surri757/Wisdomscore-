import { MusicHubPage } from './modules/music-hub';

/**
 * 独立项目入口：直接挂音乐 hub 主页（无主站外壳，无登录态）。
 * 各子页面经 MusicHubPage 内部 tab 切换；页面间跳转（如指法识别 →
 * 反查和弦）走 window 事件 'music-hub:navigate'（music-hub 内部约定，未改）。
 */
export default function App() {
  return <MusicHubPage />;
}
