import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { defineConfig } from 'vitest/config';

/**
 * このアプリのフォルダ。
 */
const root = fileURLToPath(new URL('.', import.meta.url));

/**
 * dist/index.html（すべて入りの1ファイル）を、file:// でも使える予備として dist-single/web-editor.html にも出す。 公開サイトからそのままダウンロードできるよう、同じものを dist/web-editor.html にも置く。 1ファイル版では、横に置かれないマニフェストへのリンクを外し、アイコンは中に埋め込む。
 *
 * @returns Vite プラグイン
 */
function singleFileCopy(): Plugin {
  return {
    name: 'web-editor:single-file-copy',
    apply: 'build',
    closeBundle() {
      const html = readFileSync(`${root}dist/index.html`, 'utf8');
      const icon = readFileSync(`${root}public/icon.svg`);
      const iconUrl = `data:image/svg+xml;base64,${icon.toString('base64')}`;
      const single = html
        .replace(/<link rel="manifest"[^>]*>\s*/u, '')
        .replace(/<link rel="apple-touch-icon"[^>]*>\s*/u, '')
        .replace(/(<link rel="icon" href=")[^"]*(")/u, `$1${iconUrl}$2`);
      mkdirSync(`${root}dist-single`, { recursive: true });
      writeFileSync(`${root}dist-single/web-editor.html`, single);
      writeFileSync(`${root}dist/web-editor.html`, single);
    },
  };
}

/**
 * Vite（ビルド）と Vitest（単体テスト）の設定。 サブパス（https://example.github.io/repo/ など）でも動くよう、base は相対パスにする。
 */
export default defineConfig({
  base: './',
  build: {
    target: ['safari16', 'chrome110'],
  },
  plugins: [viteSingleFile({ removeViteModuleLoader: true }), singleFileCopy()],
  test: {
    include: ['src/**/*.test.ts'],
  },
});
