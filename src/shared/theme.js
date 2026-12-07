/* src/shared/theme.js —— 扩展界面的浅色配色方案
 *
 * 职责边界：
 *   - 只保存主题 id、校验偏好、把 data-theme 写到 documentElement；
 *   - 颜色本体全部写在 shared/ui.css 的 [data-theme="…"] 令牌块中；
 *   - 不读取页面内容、不联网、不拼 HTML，Node 端可直接 require 测试。
 *
 * 所有方案均为浅色（ui.css 固定 color-scheme: light），不随系统深色模式变化。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  var THEMES = ['classic', 'blue', 'green', 'violet', 'graphite'];
  var DEFAULT_THEME = 'classic';

  function validTheme(v) { return THEMES.indexOf(v) !== -1; }
  function resolve(v) { return validTheme(v) ? v : DEFAULT_THEME; }

  function applyTheme(doc, v) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.documentElement) return DEFAULT_THEME;
    var theme = resolve(v);
    d.documentElement.setAttribute('data-theme', theme);
    return theme;
  }

  var api = {
    THEMES: THEMES,
    DEFAULT_THEME: DEFAULT_THEME,
    validTheme: validTheme,
    resolve: resolve,
    applyTheme: applyTheme
  };
  DC.Theme = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
