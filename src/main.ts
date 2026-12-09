import './style.css';
import { App } from './ui/app.ts';

/**
 * エディターを起動する。
 */
const app = new App();
void app.start();

// オフラインでも開けるように Service Worker を登録する（http(s) で開いたときだけ。file:// では使えない）
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  location.protocol.startsWith('http')
) {
  globalThis.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // 登録できなくても、エディターはそのまま使える
    });
  });
}
