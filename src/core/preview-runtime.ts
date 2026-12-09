import { EXTERNAL_BLOCKED_MESSAGE } from './preview.ts';

/**
 * プレビュー（sandbox の iframe）の中で最初に動くスクリプト。
 *
 * - console.log などとエラーを、親（エディター）のコンソール欄に送る
 * - リンク（`<a href="about.html">`）を押したら、親に「このページを開いて」と伝える
 * - 外部のサイトから読み込もうとして止められたら（CSP）、そのことをコンソール欄に出す
 *
 * iframe の中は別の世界なので、バンドルされたコードを直接は使えない。そのため文字列で持つ。 親へは postMessage だけで伝え、外部への通信はしない。
 */
export const PREVIEW_RUNTIME = String.raw`(function () {
  'use strict';
  var KEY = '__webEditorPreview';
  var BLOCKED_MESSAGE = ${JSON.stringify(EXTERNAL_BLOCKED_MESSAGE)};
  function send(message) {
    message[KEY] = true;
    try { parent.postMessage(message, '*'); } catch (_) {}
  }
  function format(value) {
    try {
      if (typeof value === 'string') return value;
      if (value instanceof Error) return value.name + ': ' + value.message;
      if (typeof Element !== 'undefined' && value instanceof Element) {
        return '<' + value.tagName.toLowerCase() + (value.id ? ' id="' + value.id + '"' : '') + '>';
      }
      if (typeof value === 'function') return 'function ' + (value.name || '') + '()';
      if (value === undefined) return 'undefined';
      if (typeof value === 'number' && !isFinite(value)) return String(value);
      var json = JSON.stringify(value);
      return json === undefined ? String(value) : json;
    } catch (_) {
      return String(value);
    }
  }
  ['log', 'info', 'warn', 'error', 'debug'].forEach(function (level) {
    var original = console[level];
    console[level] = function () {
      var args = Array.prototype.slice.call(arguments);
      send({ type: 'console', level: level, text: args.map(format).join(' ') });
      if (original) original.apply(console, arguments);
    };
  });
  function scriptName(filename) {
    if (!filename) return '';
    var scripts = document.scripts;
    for (var i = 0; i < scripts.length; i++) {
      if (scripts[i].src === filename) return scripts[i].getAttribute('data-preview-src') || '';
    }
    if (filename.indexOf('about:srcdoc') === 0) return 'HTML の中の <script>';
    return filename.indexOf('data:') === 0 ? '' : filename;
  }
  window.addEventListener('error', function (event) {
    if (event.target !== window && event.target && event.target.tagName) return;
    var where = scriptName(event.filename);
    var location = where ? where + (event.lineno ? ' の ' + event.lineno + ' 行目' : '') : '';
    send({ type: 'console', level: 'error', text: (event.message || 'エラー') + (location ? '（' + location + '）' : '') });
  });
  var reported = {};
  document.addEventListener('securitypolicyviolation', function (event) {
    var uri = String(event.blockedURI || '');
    // 見つからないファイルの印（about:invalid）や、ページの中の書き方の問題は知らせない
    if (!/^(https?|wss?):/i.test(uri) || reported[uri]) return;
    reported[uri] = true;
    send({ type: 'console', level: 'error', text: BLOCKED_MESSAGE + '（' + uri + '）' });
  });
  window.addEventListener('unhandledrejection', function (event) {
    send({ type: 'console', level: 'error', text: 'Promise のエラー: ' + format(event.reason) });
  });
  document.addEventListener('click', function (event) {
    if (event.defaultPrevented) return;
    var target = event.target;
    var link = target && target.closest ? target.closest('a[href]') : null;
    if (!link) return;
    var href = link.getAttribute('href') || '';
    event.preventDefault();
    if (href.charAt(0) === '#') {
      var id = decodeURIComponent(href.slice(1));
      var element = id ? document.getElementById(id) : null;
      if (element) element.scrollIntoView();
      else if (!id) window.scrollTo(0, 0);
      return;
    }
    send({ type: 'navigate', href: href });
  });
})();`;
